// Native code calls a function by its bare name, and a prop, a store key or a model key keeps the name its author gave
// it. Inside the type that has it, the two meet: Swift calls a function of the platform through its module there, and a
// function of a runtime that nothing reaches any more stops the build, with both names. A call of the member itself, and
// a member under any other name of a function, is as it was.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { EmitTarget } from '../emit-context'
import { isKotlincAvailable, isSwiftUIAvailable } from '../validate'
import { transform, validateKotlin } from './first-party-plugins'
import { typecheckAgainstRealRuntime } from './real-runtime-swift'

const TARGETS: readonly EmitTarget[] = ['swift', 'kotlin']
const canTypecheck = process.env.PYREON_SKIP_NATIVE_VALIDATE !== '1' && isSwiftUIAvailable()

const IMPORTS = `import { Button, Stack, Text } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Axis, Chart, Line, compact as short } from '@pyreon/charts'
interface Row { name: string; v: number }
const ROWS: Row[] = [{ name: 'a', v: 1200 }]
`

const emit = (source: string, target: EmitTarget): string => {
  const { code, warnings } = transform(IMPORTS + source, { target, filename: '/app/App.tsx' })
  expect(warnings).toEqual([])

  return code
}

/** A component with a chart whose axis has the format of the framework. */
const withChart = (parameter: string, use: string, given: string): string => `export function Card(${parameter}) {
  return <Stack><Chart data={ROWS} x="name" height={200}><Line y="v" /><Axis y format={short} /></Chart><Text>{${use}}</Text></Stack>
}
export function App() { return <Card compact={${given}} /> }
`

describe('a prop or a key that hides a function of a runtime', () => {
  const CARDS = [
    withChart('props: { compact: boolean }', "props.compact ? 'a' : 'b'", 'true'),
    withChart('{ compact }: { compact: boolean }', "compact ? 'a' : 'b'", 'true'),
    withChart('props: { compact: (n: number) => string }', 'props.compact(1)', "(n) => 'own' + n"),
  ]

  it('stops the build for iOS where the component uses the function', () => {
    for (const source of CARDS) expect(() => emit(source, 'swift')).toThrow('The prop `compact` of `Card` hides the function `short` that it uses')
  })

  it('leaves Kotlin the function that is handed on, which no prop is', () => {
    for (const source of CARDS) expect(emit(source, 'kotlin')).toMatch(/::compact\b(?!_)/)
  })

  it.skipIf(!isKotlincAvailable())('compiles for Android where it is handed on beside the prop', () => {
    for (const source of CARDS) {
      const result = validateKotlin(emit(source, 'kotlin'))
      expect(result.ok, result.ok ? '' : String(result.error)).toBe(true)
    }
  })

  const STORE = `const useCart = defineStore('cart', () => {
  const compact = signal(2)
  const label = (n: number): string => short(n)
  return { compact, label }
})
export function App() { const { store } = useCart(); return <Text>{store.label(1200) + store.compact()}</Text> }
`
  const MODEL = `const cart = model({ state: { compact: 2 } }).views((self) => ({ label: () => short(self.compact()) })).create()
export function App() { return <Text>{cart.label()}</Text> }
`

  it('stops the build for iOS where a store or a model uses the function', () => {
    expect(() => emit(STORE, 'swift')).toThrow('The key `compact` of `cart` hides the function `short` that it uses')
    expect(() => emit(MODEL, 'swift')).toThrow('The key `compact` of `cart` hides the function `short` that it uses')
  })

  it('is no function for Kotlin where it holds a number, so the call is still the one of the runtime', () => {
    expect(emit(STORE, 'kotlin')).toMatch(/fun label\(n: Long\): String = compact\(n\)/)
    expect(emit(MODEL, 'kotlin')).toMatch(/\bcompact\(compact\b/)
  })

  it.each(TARGETS)('keeps its name where nothing uses the function [%s]', (target) => {
    const code = emit(`export function Day({ date, step }: { date: string; step: number }) { return <Text>{date + step}</Text> }
export function App() { return <Day date="a" step={1} /> }
`, target)
    expect(code).toMatch(target === 'swift' ? /let date: String\n\s*let step: Int/ : /fun Day\(date: String, step: Long\)/)
    expect(code).not.toMatch(/\b(?:date|step)_/)
  })
})

const PROPS = `export function Bar(props: { max: number; min?: number; print: (text: string) => void; run: () => void; delay: () => void; onDispose: () => void }) {
  const at = signal(props.max)
  return <Stack>
    <Button onPress={props.run}>{Math.max(props.max, props.min ?? 0)}</Button>
    <Button onPress={() => { console.log('log'); props.print('own'); props.delay(); props.onDispose(); at.set(Math.min(at(), 2)) }}>{at()}</Button>
  </Stack>
}
export function App() { return <Bar max={3} print={(text) => console.log(text)} run={() => {}} delay={() => {}} onDispose={() => {}} /> }
`

const STORE = `export const useCart = defineStore('cart', () => {
  const max = signal(5)
  const print = (n: number) => { console.log('max'); max.set(Math.min(max(), n)) }
  const twice = () => { print(1); print(2) }
  const top = computed(() => Math.max(max(), 1))
  return { max, print, twice, top }
})
export function App() { const { store } = useCart(); return <Button onPress={() => store.twice()}>{store.max() + store.top()}</Button> }
`

const MODEL = `const cart = model({ state: { max: 5, min: 0 } })
  .views((self) => ({ top: () => Math.max(self.max(), self.min()) }))
  .actions((self) => ({ print: (n: number) => { console.log('max'); self.max.set(Math.min(self.max(), n)) }, twice: () => { self.print(1) } }))
  .create()
export function App() { return <Button onPress={() => cart.twice()}>{cart.max() + cart.top()}</Button> }
`

describe('a prop or a key that hides a function of the platform', () => {
  it('leaves Swift the function of the module', () => {
    const props = emit(PROPS, 'swift')
    expect(props).toMatch(/\bSwift\.max\((?:Double\()?max\b/)
    expect(props).toContain('Swift.print("log")')
    expect(props).toMatch(/(?<!\.)\bprint\("own"\)/)
    for (const code of [emit(STORE, 'swift'), emit(MODEL, 'swift')]) {
      expect(code).toMatch(/\bSwift\.max\(max\b/)
      expect(code).toContain('Swift.print("max")')
      expect(code).toMatch(/(?<!\.)\bprint\(1\)/)
    }
  })

  it('leaves Kotlin the function, which the member cannot be called as', () => {
    const props = emit(PROPS, 'kotlin')
    expect(props).toContain('Math.max(max')
    expect(props).toContain('println("log")')
    expect(props).toContain('print("own")')
    expect(props).toMatch(/\brun\b(?!_)/)
    for (const code of [emit(STORE, 'kotlin'), emit(MODEL, 'kotlin')]) expect(code).toContain('println("max")')
  })

  it('stops the build for Android where the member takes a block, as the function does', () => {
    const source = (run: string, given: string): string => `export function Bar(props: { text: string; run: ${run} }) {
  return <Button onPress={() => { if (props.text.startsWith('b', 1)) console.log('b') }}>{props.text}</Button>
}
export function App() { return <Bar text="abc" run={${given}} /> }
`
    expect(() => emit(source('(work: () => void) => void', '(work) => work()'), 'kotlin')).toThrow('The prop `run` of `Bar` hides the function `run` that it uses')
    expect(emit(source('(text: string) => void', '(text) => console.log(text)'), 'kotlin')).toContain('run { val __pyRecv = text;')
  })

  it('counts the block after the arguments of a call for Android', () => {
    const source = (remember: string, given: string): string => `export function Bar(props: { remember: ${remember} }) {
  const seen = new Map<string, number>()
  const known = computed(() => seen.has('a'))
  return <Text>{known() ? 'a' : 'b'}</Text>
}
export function App() { return <Bar remember={${given}} /> }
`
    expect(() => emit(source('(key: string, make: () => void) => void', '(key) => console.log(key)'), 'kotlin')).toThrow('The prop `remember` of `Bar` hides the function `remember` that it uses')
    for (const [remember, given] of [['(key: string) => void', '(key) => console.log(key)'], ['(key: string, times: number) => void', '(key, times) => console.log(key)']] as const) {
      expect(emit(source(remember, given), 'kotlin')).toContain('by remember(seen) { derivedStateOf {')
    }
  })

  it.skipIf(!canTypecheck)('compiles beside the runtime for iOS', () => {
    for (const source of [PROPS, STORE, MODEL]) expect(typecheckAgainstRealRuntime([{ name: 'App.swift', code: emit(source, 'swift') }])).toBeNull()
  }, 300_000)

  it.skipIf(!isKotlincAvailable())('compiles for Android', () => {
    for (const source of [PROPS, STORE, MODEL]) {
      const result = validateKotlin(emit(source, 'kotlin'))
      expect(result.ok, result.ok ? '' : String(result.error)).toBe(true)
    }
  })
})

describe("a function of the app under the name of the platform's", () => {
  const OWN = `function max(a: number, b: number): number { return Math.max(a, b) }
function abs(n: number): number { return Math.abs(n) }
function print(text: string): void { console.log(text) }
function println(text: string): void { console.log(text) }
function listOf(n: number): number[] { return [n] }
function remember(text: string): string { return text }
`
  const APP = `${OWN}export function App() {
  const rows = signal<number[]>([1, 2])
  return <Button onPress={() => { print('a'); println('b') }}>{remember('a') + listOf(1).length + rows().length + max(1, 2) + abs(-1)}</Button>
}
`

  it.each(TARGETS)('is another one than the one it calls [%s]', (target) => {
    const code = emit(APP, target)
    const [keyword, log] = target === 'swift' ? ['func', 'print'] : ['fun', 'println']
    for (const name of ['max', 'abs', 'print', 'println', 'listOf', 'remember']) expect(code).toMatch(new RegExp(`\\b${keyword} ${name}_\\(`))
    expect(code).toMatch(target === 'swift' ? /func max_\(.*\{ max\(a, b\) \}/ : /fun max_\(.* = Math\.max\(a, b\)/)
    expect(code).toMatch(new RegExp(`${keyword} print_\\(.*\\{\\s*${log}\\(text\\)`))
    expect(code).toMatch(target === 'swift' ? /@State private var rows: \[Int\] = \[1, 2\]/ : /var rows by remember \{ mutableStateOf\(listOf\(1L, 2L\)\) \}/)
  })

  it.skipIf(!canTypecheck)('ends when it runs', () => {
    const functions = emit(OWN, 'swift')
    const folder = mkdtempSync(join(tmpdir(), 'pyreon-own-max-'))
    try {
      writeFileSync(join(folder, 'main.swift'), `import Foundation\n${functions}\nprint_("\\(max_(1, 2)) \\(abs_(-3)) \\(listOf_(4)) \\(remember_("a"))")\nprintln_("b")\n`)
      const built = spawnSync('swiftc', ['-o', 'own', 'main.swift'], { cwd: folder, encoding: 'utf8', timeout: 120_000 })
      expect(built.status, built.stderr).toBe(0)
      const run = spawnSync(join(folder, 'own'), { encoding: 'utf8', timeout: 10_000 })
      expect(run.stdout).toBe('2 3 [4] a\nb\n')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 180_000)

  it.skipIf(!canTypecheck)('compiles beside the runtime for iOS', () => {
    expect(typecheckAgainstRealRuntime([{ name: 'App.swift', code: emit(APP, 'swift') }])).toBeNull()
  }, 300_000)

  it.skipIf(!isKotlincAvailable())('compiles for Android', () => {
    const result = validateKotlin(emit(APP, 'kotlin'))
    expect(result.ok, result.ok ? '' : String(result.error)).toBe(true)
  })
})

describe('a prop under the name of a method', () => {
  it.each([
    ['reverse', '() => void', ''],
    ['join', '() => void', ''],
    ['peek', '() => void', ''],
    ['push', '(n: number) => void', '1'],
    ['fill', '(n: number) => void', '0'],
    ['flat', '() => void', ''],
  ])('is what the component calls: %s', (name, type, argument) => {
    for (const parameter of [`props: { ${name}: ${type} }`, `{ ${name} }: { ${name}: ${type} }`]) {
      const read = parameter.startsWith('props') ? `props.${name}` : name
      const source = `export function Card(${parameter}) { return <Button onPress={() => ${read}(${argument})}>a</Button> }\n`
      expect(emit(source, 'swift')).toContain(`{ ${name}(${argument}) }`)
      expect(emit(source, 'kotlin')).toContain(`{ ${name}(${argument === '' ? '' : `${argument}L`}) }`)
    }
  })
})

// The type of a place reaches the function or the value written there (#5446, #5318, #5366, #5241), as in TypeScript.
//
// `fixtures/place-type-cases.ts.txt` is one module of pure logic: it runs on the web, in Swift and in Kotlin, and every
// case must give the web's text. The components below it have such functions and operators in every place a component
// has for them, and are compiled for both targets.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const CASES = readFileSync(join(__dirname, 'fixtures/place-type-cases.ts.txt'), 'utf8')
const NAMES = caseNames(CASES)

const emit = (source: string, target: Target): string => {
  const { code, warnings } = transform(source, { target })
  expect(warnings, target).toEqual([])

  return code
}

describe('functions, methods after `?.` and `&&` / `||`', () => {
  it('the web gives the answers this table is about', () => {
    const web = runWeb(CASES)
    const at = (name: string): string | undefined => web[NAMES.indexOf(name)]
    expect(at('c_callback_text')).toBe('x1')
    expect(at('c_text_method_length')).toBe('2-1')
    expect(at('c_and_number')).toBe('0572')
    expect(at('c_called_once')).toBe('a22')
    expect(at('c_union_as_text')).toBe('grid|list-view|grid|no|yes|list-view')
  })

  it('every case lowers without a warning', () => {
    for (const target of TARGETS) expect(emitCorpus(CASES, target).warnings, target).toEqual([])
  })

  it.runIf(canRunSwift())('Swift gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runSwift(CASES))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlin())('Kotlin gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runKotlin(CASES))).toEqual([])
  }, 900_000)
})

const HEAD = `import { effect, signal } from '@pyreon/reactivity'
import { Button, For, Stack, Text } from '@pyreon/primitives'
`

const FUNCTIONS = `${HEAD}
type Mode = 'list-view' | 'grid'
type Row = { id: number; name: string; tag?: string }
type Fmt = (n: number) => string
type Act = { label: string; run: (n: number) => void }
const FMTS: Fmt[] = [(n) => 'a' + n, () => 'b']
const BY: Record<string, Fmt> = { a: (n) => 'a' + n }
function textFor(f: (m: Mode) => string): string { return f('grid') }
export function Line(props: { row: Row; format: Fmt; onPick: (id: number, name: string) => void; onMode: (m: Mode) => void; onLabel: (m: Mode) => string; onDone?: () => void }) {
  return <Button onPress={() => { props.onPick(props.row.id, props.row.name); props.onMode('grid') }}>{props.format(props.row.id)}{props.onLabel('grid')}</Button>
}
export function List() {
  const rows = signal<Row[]>([{ id: 1, name: 'a' }])
  const last = signal('')
  const mode = signal<Mode>('list-view')
  const how = signal<Fmt>((n) => 'a' + n)
  const chosen = signal<Fmt | undefined>(undefined)
  const all = signal<Fmt[]>([(n) => 's' + n])
  const own: Fmt[] = [(n) => 'c' + n]
  const by: Record<string, Fmt> = { x: (n) => 'x' + n }
  const acts: Act[] = [{ label: 'add', run: (n) => last.set('add' + n) }, { label: 'none', run: () => last.set('') }]
  const write: (a: string, b: number) => void = (a) => how.set((n) => a + n)
  const labelOf = (m: Mode): string => (m === 'grid' ? 'G' : 'L')

  return (
    <Stack>
      <For each={rows()} by={(row) => row.id}>
        {(row) => <Line row={row} format={(n) => 'nr ' + n} onPick={(id) => last.set('p' + id)} onMode={(m) => mode.set(m)} onLabel={(m) => m} onDone={() => last.set('')} />}
      </For>
      <Line row={rows()[0]!} format={(n) => { const size = n > 1 ? 'big' : 'small'; return size + n }} onPick={() => last.set('none')} onMode={() => mode.set('grid')} onLabel={(m) => { if (m === 'grid') { return m } return 'none' }} />
      <For each={acts} by={(act) => act.label}>{(act) => <Button onPress={() => act.run(2)}>{act.label}</Button>}</For>
      <Button onPress={() => { write('z', 1); chosen.set((n) => 'w' + n) }}>write</Button>
      <Text>{own[0]!(1) + FMTS[1]!(2) + BY['a']!(3) + by['x']!(1) + all()[0]!(4) + how()(2)}</Text>
      <Text>{chosen()?.(2)}</Text>
      <Text>{textFor((m) => m)}{last()}{mode()}{labelOf('grid')}</Text>
    </Stack>
  )
}`

const OPERATORS = `${HEAD}
type State = '' | 'done'
type Kind = 'a' | 'b'
function say(s: string): void { console.log(s) }
export function Actions(props: { onDone?: () => void; onPick?: (n: number) => void }) {
  const on = signal(true)
  const busy = signal<boolean | undefined>(undefined)
  const name = signal('')
  const count = signal(0)
  const found = signal<string | undefined>(undefined)
  const state = signal<State>('')
  const kind = signal<Kind>('a')
  const go = () => {
    on() && name.set('a')
    on() || say('b')
    on() ? say('c') : name.set('d')
    found() ?? say('e')
    on() && count() > 1 && say('f')
    if (state()) state.set('')
    if (kind()) kind.set('b')
  }
  const pick = (id: number) => on() && name.set('p' + id)
  effect(() => { on() && say(name()) })

  return (
    <Stack>
      <Text>{on() && 'open'}</Text>
      <Text>{count() && 'some'}</Text>
      <Text>{found() && 'found'}</Text>
      <Text>{found() || 'none'} and {on() && 'open'}</Text>
      <Text>{state() ? 'on' : 'off'}{kind() ? 'on' : 'off'}</Text>
      {state() && <Text>done</Text>}
      <Button disabled={busy() && on()} onPress={() => on() && name.set('q')}>one</Button>
      <Button disabled={busy()} onPress={() => { count() && say('t'); go(); pick(2) }}>two</Button>
      <Button disabled={name()} onPress={() => found() && say(found()!)}>three</Button>
      <Button onPress={() => props.onDone && props.onDone()}>four</Button>
      <Button onPress={() => props.onPick && props.onPick(1)}>five</Button>
    </Stack>
  )
}`

describe('a component with functions and operators in every place', () => {
  it('a function has the parameters and the result of its place, and is called with what the place takes', () => {
    const swift = emit(FUNCTIONS, 'swift')
    for (const text of [
      'let FMTS: [(Int) -> String] = [{ n in "a" + String(n) }, { _ in "b" }]', 'f(.grid)', 'onMode(.grid)', 'format: { n in "nr " + String(n) }', 'onPick: { id, _ in last = "p" + String(id) }', 'onLabel: { m in m.rawValue }',
      'run: { n in last = "add" + String(n) }', 'labelOf(.grid)', 'textFor({ m in m.rawValue })', 'chosen = { n in "w" + String(n) }',
    ]) expect(swift).toContain(text)
    const kotlin = emit(FUNCTIONS, 'kotlin')
    for (const text of [
      'val FMTS: List<(Long) -> String> = listOf({ n -> "a" + (n).toString() }, { _ -> "b" })', 'f(Mode.grid)', 'onMode(Mode.grid)', 'format = { n -> "nr " + (n).toString() }',
      'onPick = { id, _ -> last = "p" + (id).toString() }', 'onLabel = { m -> m.rawValue }', 'run = { n -> last = "add" + (n).toString() }', 'labelOf(Mode.grid)', 'textFor({ m -> m.rawValue })', 'chosen = { n -> "w" + (n).toString() }',
    ]) expect(kotlin).toContain(text)
  })

  it('an operator gives an operand, or runs one', () => {
    const swift = emit(OPERATORS, 'swift')
    for (const text of ['Text(verbatim: "\\((on ? "open" : ""))")', 'Text(verbatim: "\\((count != 0 ? "some" : String(count)))")', 'if !(state.rawValue).isEmpty {', 'if let onDone {\n            onDone()', 'if !on {\n      say("b")']) expect(swift).toContain(text)
    const kotlin = emit(OPERATORS, 'kotlin')
    for (const text of ['Text(text = "${(if (on) "open" else "")}")', 'Text(text = "${(if (count != 0L) "some" else (count).toString())}")', 'if ((state.rawValue).isNotEmpty()) {', 'if (!on) {\n      say("b")']) expect(kotlin).toContain(text)
  })

  for (const [name, source] of [['functions', FUNCTIONS], ['operators', OPERATORS]] as const) {
    it.runIf(isSwiftcAvailable())(`${name} compile for iOS`, () => {
      expect(validateSwiftWithStubs(emit(source, 'swift'))).toMatchObject({ ok: true })
    }, 600_000)

    it.runIf(isKotlincAvailable())(`${name} compile for Android`, () => {
      expect(validateKotlin(emit(source, 'kotlin'))).toMatchObject({ ok: true })
    }, 600_000)
  }
})

describe('a place in another file', () => {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-place-types-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  const FILES = {
    'Shared.tsx': `import { Button } from '@pyreon/primitives'
export type Mode = 'list-view' | 'grid'
export function textFor(f: (n: number, m: Mode) => string): string { return f(1, 'grid') }
export function Pick(props: { format: (n: number) => string; onPick: (m: Mode, at: number) => void }) {
  return <Button onPress={() => props.onPick('grid', 1)}>{props.format(1)}</Button>
}
`,
    'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { Pick, textFor } from './Shared'
import type { Mode } from './Shared'
export function App() {
  const mode = signal<Mode>('list-view')
  return <Stack><Pick format={(n) => 'nr ' + n} onPick={(m) => mode.set(m)} /><Text>{textFor((n, m) => m + n)}{textFor((n) => 'x' + n)}{mode()}</Text></Stack>
}
`,
  }

  const compile = (target: Target): string[] => {
    for (const [name, text] of Object.entries(FILES)) writeFileSync(join(root, name), text)
    const compiledModules = Object.keys(FILES).map((name) => join(root, name))

    return Object.entries(FILES).map(([name, source]) => {
      const { code, warnings } = transform(source, { target, filename: join(root, name), compiledModules })
      expect(warnings, `${name}, ${target}`).toEqual([])

      return code
    })
  }

  it('an imported function and an imported component give their types too', () => {
    const [, swift] = compile('swift')
    for (const text of ['format: { n in "nr " + String(n) }', 'onPick: { m, _ in mode = m }', 'textFor({ n, m in m.rawValue + String(n) })', 'textFor({ n, _ in "x" + String(n) })']) expect(swift).toContain(text)
    const [, kotlin] = compile('kotlin')
    for (const text of ['format = { n -> "nr " + (n).toString() }', 'onPick = { m, _ -> mode = m }', 'textFor({ n, m -> m.rawValue + (n).toString() })', 'textFor({ n, _ -> "x" + (n).toString() })']) expect(kotlin).toContain(text)
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftFilesWithStubs(compile('swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', async () => {
    expect(await validateKotlinFiles(compile('kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})

describe('a place without one type', () => {
  const warningsOf = (body: string, target: Target): string[] => transform(`${HEAD}${body}`, { target }).warnings

  it('a function for one of two function types is named, unless it says its own', () => {
    const VARIABLE = "type F = ((n: number) => string) | ((s: string) => string)\nconst f: F = (n) => 'a' + n\nexport function A() { return <Text>{f(1 as never)}</Text> }"
    const ARGUMENT = "function textFor(f: ((n: number) => string) | ((s: string) => string)): string { return typeof f }\nexport function A() { return <Text>{textFor((n) => 'a' + n)}</Text> }"
    for (const target of TARGETS) {
      expect(warningsOf(VARIABLE, target).join('\n'), target).toContain('the type of `f` is not one function type. Write the types on the function: `(n: …) =>`.')
      expect(warningsOf(ARGUMENT, target).join('\n'), target).toContain('takes functions of 2 types, so `n` has no type natively. Write it on the parameter: `(n: …) =>`.')
      for (const place of [VARIABLE, ARGUMENT]) {
        expect(warningsOf(place.replace('(n) =>', '(n: number) =>'), target).join('\n'), target).not.toMatch(/has no type natively|have no type natively/)
      }
    }
  })

  it('an operator whose value no native type holds is named', () => {
    for (const target of TARGETS) {
      expect(warningsOf('export function A() { const on = signal(true); const row = signal({ n: 1 }); const x = on() && row(); return <Text>{String(x)}</Text> }', target).join('\n'), target).toMatch(/does NOT lower to iOS or Android/)
    }
  })
})

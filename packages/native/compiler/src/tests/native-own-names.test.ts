// An app may call anything of its own like an export of the framework: a prop `effect`, a constant `signal`, a function
// `announce`. The name says nothing about whose it is; the scope does. So what an app declares lowers as it would under
// any other name, and an export it imports under an alias stays the export. Only where a native runtime has a function of
// that name too, native code has another one for the app's (`compact_`).
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { EmitTarget } from '../emit-context'
import { kotlinIdent, swiftIdent } from '../identifier-safety'
import { parsePyreon } from '../index'
import { KOTLIN_RESERVED_NAMES } from '../kotlin-reserved-names'
import { createModuleIndex } from '../module-index'
import { parseModule } from '../module-language'
import { nameTable } from '../name-table'
import { isRuntimeName } from '../own-names'
import { RUNTIME_NAMES } from '../runtime-names'
import { swiftCode } from '../swift-source'
import { isSwiftReservedName } from '../swift-reserved-rename'
import { SWIFTUI_VIEW_MEMBERS } from '../swiftui-view-members'
import { isKotlincAvailable, isSwiftUIAvailable } from '../validate'
import { firstPartyCompiler, transform, validateKotlinFiles } from './first-party-plugins'
import { typecheckAgainstRealRuntime } from './real-runtime-swift'

const REPO = resolve(import.meta.dirname, '../../../../..')
const TARGETS: readonly EmitTarget[] = ['swift', 'kotlin']
const PRIMITIVES = "import { Button, Stack, Text } from '@pyreon/primitives'\n"
const REACTIVITY = "import { signal } from '@pyreon/reactivity'\n"
const PLAIN = `'use plain'\nimport { derived, state } from '@pyreon/core/plain'\n${PRIMITIVES}`

type Files = Readonly<Record<string, string>>

interface Output {
  readonly code: string
  readonly messages: string
}

/** What the compiler makes of `App.tsx`, or another file, of an app with these files. */
function compile(files: Files, target: EmitTarget, name = 'App.tsx'): Output {
  const paths: Record<string, string> = Object.fromEntries(Object.entries(files).map(([name, source]) => [`/app/${name}`, source]))
  const moduleIndex = createModuleIndex({ readModule: (path) => paths[path], compiledModules: Object.keys(paths).filter((path) => path.endsWith('.tsx')) })
  const { code, warnings } = transform(files[name]!, { target, filename: `/app/${name}`, moduleIndex })

  return { code, messages: warnings.join('\n') }
}

/** Everything the compiler says about a file. */
const emit = (files: Files, target: EmitTarget, name?: string): string => Object.values(compile(files, target, name)).join('\n//// ')

/** What an app calls something of its own, as a value and as a key: a prop, a key of a store, a type. */
interface Called {
  readonly value: string
  readonly key: string
}

/** `{ effect }`, or `{ effectKey: effectValue }`. */
const taken = ({ key, value }: Called): string => (key === value ? key : `${key}: ${value}`)

const calledBoth = (name: string): Called => ({ value: name, key: name })

/** The names of the same app where nobody else has them. A value that native code keeps apart does not meet a key of its name there. */
const free = (name: string): Called => (isRuntimeName(name) ? { value: `${name}Zq7`, key: `${name}Zk7` } : calledBoth(`${name}Zp7`))

/** The code that an app with free names has when it has the others: exactly these, so that two things under one name are a difference. A type begins with a capital, and is named after what the author wrote. */
const withOwnNames = (code: string): string => code.replace(/\b([A-Z]\w*?)Zq7/g, '$1').replaceAll('Zq7', '_').replace(/Z[pk]7/g, '')

/** The names in `code` that stand for themselves: no member, no label, no text. */
function bareNames(code: string, target: EmitTarget): Set<string> {
  const text =
    target === 'swift' ? swiftCode(code).replaceAll('some View', 'View') : code.replace(/\/\/.*$/gm, '').replace(/"(?:\\.|[^"\\])*"/g, (string) => [...string.matchAll(/\$\{?([^}"]*)/g)].map(([, inside]) => inside).join(' '))

  return new Set([...text.matchAll(/(?<![\w$.])[a-z_]\w*(?!\w|\s*[:=](?![:=]))/g)].map(([name]) => name))
}

/** The tag of a file is made of its text. */
const untagged = (text: string): string => text.replace(/_[a-z0-9]{3,7}(?![a-z0-9_])/g, '_tag')

/** What an app that has the name of an export for itself imports the export as. */
const aliasOf = (n: number): string => `theirs${n}`

/** The output for `app(names)`, which has to be the output of the same app where the names are nobody else's. */
function likeFreeNames(names: readonly string[], target: EmitTarget, app: (names: readonly Called[]) => string | Files): string {
  const filesOf = (called: readonly Called[]): Files => {
    const made = app(called)

    return typeof made === 'string' ? { 'App.tsx': made } : made
  }
  const files = filesOf(names.map(calledBoth))
  const freeFiles = filesOf(names.map(free))
  const outputs = Object.keys(files)
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => {
      const { code, messages } = compile(files, target, file)
      const like = compile(freeFiles, target, file)
      expect(untagged(code)).toBe(untagged(withOwnNames(like.code)))
      expect(untagged(messages)).toBe(untagged(like.messages.replace(/Z[qpk]7/g, '')))
      // What is not the app's in the code has none of the names that the app's own things have there.
      const others = bareNames(like.code, target)
      // An export without a lowering stays as it is written, and a message has the name it is imported under.
      const isReported = (name: string, n: number): boolean => like.messages.includes(name) || like.messages.includes(aliasOf(n))
      expect(names.filter((name, n) => others.has(isRuntimeName(name) ? `${name}_` : name) && !isReported(name, n))).toEqual([])
      // A file that takes something from another one is not parsed alone.
      if (!files[file]!.includes("from './")) expect(hasOwnMark(parsePyreon(files[file]!, `/app/${file}`, { registries: firstPartyCompiler.registries }))).toBe(false)

      return `${code}\n//// ${messages}`
    })

  return outputs.join('\n')
}

/** Whether a text anywhere in `value` has the end of a name that only the compiler uses, as it is or in another spelling. */
function hasOwnMark(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === 'string') return /py_?own/i.test(value)
  if (typeof value !== 'object' || value === null || seen.has(value)) return false
  seen.add(value)

  return (value instanceof Map ? [...value].flat() : value instanceof Set ? [...value] : Object.values(value)).some((part) => hasOwnMark(part, seen))
}

/** For a name that no runtime has: there an own thing and a free one differ in nothing. */
function likeAFreeName(name: string, target: EmitTarget, app: (name: string) => string | Files): string {
  expect(isRuntimeName(name)).toBe(false)

  return likeFreeNames([name], target, ([called]) => app(called!.value))
}

describe.each(TARGETS)('what an app declares under the name of an export [%s]', (target) => {
  const isSwift = target === 'swift'

  it('leaves the alias of the export what it is', () => {
    const app = (name: string): string => `${PRIMITIVES}import { signal as cell } from '@pyreon/reactivity'
const ${name} = cell(0)
export function App() { return <Button onPress={() => ${name}.set(1)}>{${name}()}</Button> }
`
    const code = likeAFreeName('signal', target, app)
    expect(code).not.toMatch(/\bcell\b/)
    expect(code).toContain(isSwift ? '@Observable' : 'mutableStateOf')
  })

  it('may be a handle, a collection, a list, or a function that returns one or views', () => {
    const sources: readonly ((name: string) => string)[] = [
      (name) => `import { useLatest as newest } from '@pyreon/hooks'
export function App() { const ${name} = newest(0); return <Button onPress={() => { ${name}.current = 1 }}>a</Button> }
`,
      (name) => `const ${name} = new Map<string, number>()
function add(key: string): number { ${name}.set(key, 1); return ${name}.size }
export function App() { return <Text>{add('a')}</Text> }
`,
      (name) => `function ${name}(): Map<string, number> { return new Map<string, number>() }
function count(): number { const all = ${name}(); all.set('a', 1); return all.size }
export function App() { return <Text>{count()}</Text> }
`,
      (name) => `function count(): number { const ${name}: number[] = [1]; ${name}.push(2); return ${name}.length }
export function App() { return <Text>{count()}</Text> }
`,
      (name) => `function ${name}() { return ['a', 'b'].map((title) => <Text>{title}</Text>) }
export function App() { return <Stack>{${name}()}</Stack> }
`,
    ]
    // `last` is an export of `@pyreon/rx`, `compact` a function of the native runtimes too.
    for (const name of ['last', 'compact', 'signal']) {
      for (const source of sources) expect(likeFreeNames([name], target, ([called]) => PRIMITIVES + source(called!.value))).not.toContain('is not proven')
    }
  })

  it('may be a type', () => {
    const code = likeAFreeName('useOnline', target, (name) => `${PRIMITIVES}import { useOnline as useNet } from '@pyreon/hooks'
export type ${name} = { title: string }
export function App(props: { one: ${name} }) { const on = useNet(); return <Text>{on() ? props.one.title : 'offline'}</Text> }
`)
    expect(code).not.toContain('useNet')
    expect(code).not.toContain('NO native lowering')
  })

  it('may be a local function, which is called and not the export', () => {
    const code = likeAFreeName('announce', target, (name) => `${PRIMITIVES}import { announce as say } from '@pyreon/a11y'
export function App() {
  const ${name} = (message: string) => { console.log(message) }
  return <Button onPress={() => { ${name}('own'); say('framework') }}>a</Button>
}
`)
    expect(code).toMatch(/\bannounce\("own"\)/)
    expect(code).not.toMatch(/\bannounce\("framework"\)/)
    expect(code).not.toMatch(/\bsay\(/)
  })

  it('may be a prop that the component calls', () => {
    const code = likeAFreeName('effect', target, (name) => `${PRIMITIVES}export function Card({ ${name}, title }: { ${name}: () => void; title: string }) { return <Button onPress={() => ${name}()}>{title}</Button> }
export function App() { return <Card ${name}={() => { console.log('own') }} title="t" /> }
`)
    expect(code).toContain(isSwift ? 'let effect: () -> Void' : 'effect: () -> Unit')
    expect(code).toContain(isSwift ? 'Card(effect: {' : 'Card(effect = {')
    expect(code).not.toContain('effect_')
  })

  it('may be a key of a store', () => {
    const code = likeAFreeName('batch', target, (name) => `${PRIMITIVES}import { batch as run, defineStore, signal } from '@pyreon/store'
const useLot = defineStore('lot', () => {
  const ${name} = signal(0)
  const next = () => run(() => ${name}.set(${name}() + 1))
  return { ${name}, next }
})
export function App() { const { store } = useLot(); return <Button onPress={() => store.next()}>{store.${name}()}</Button> }
`)
    expect(code).toMatch(/\bvar batch\b/)
    expect(code).not.toContain('batch_')
  })

  it('may be state of the Plain Mode, in a file and in a component', () => {
    const module = likeAFreeName('signal', target, (name) => `${PLAIN}let ${name} = state('green')
export function App() { return <Button onPress={() => { ${name} = 'red' }}>{${name}}</Button> }
`)
    expect(module).not.toMatch(/\bstate\(/)
    const local = likeAFreeName('signal', target, (name) => `${PLAIN}export function App() {
  let ${name} = state('green')
  const computed = derived(${name} + '!')
  return <Button onPress={() => { ${name} = 'red' }}>{computed}</Button>
}
`)
    expect(local).toContain(isSwift ? '@State private var signal: String = "green"' : 'var signal by remember { mutableStateOf("green") }')
    expect(local).toMatch(isSwift ? /var computed: String/ : /val computed by remember/)
  })

  it('has its own name in a message', () => {
    const files = {
      'own.ts': 'export function announce(message: string): void { console.log(message) }',
      'App.tsx': `${PRIMITIVES}import { announce as say } from '@pyreon/a11y'
import { announce } from './own'
export function App() { return <Button onPress={() => { announce('own'); say('framework') }}>a</Button> }
`,
    }
    let message = ''
    expect(() => {
      try {
        emit(files, target)
      } catch (error) {
        message = String(error)
        throw error
      }
    }).toThrow("`announce` is imported from './own'")
    expect(message).not.toMatch(/py_?own/i)
  })

  it('may come from another file, with the props, the keys and the state it has there', () => {
    const app = (name: string): Files => ({
      'own.tsx': `${PRIMITIVES}${REACTIVITY}import { defineStore } from '@pyreon/store'
export function ${name}(k: number): number { return k + 1 }
export function Card({ ${name}, title }: { ${name}: () => void; title: string }) { return <Button onPress={() => ${name}()}>{title}</Button> }
export const useLot = defineStore('lot', () => { const ${name} = signal(0); return { ${name} } })
`,
      'App.tsx': `${PRIMITIVES}import { Card, ${name}, useLot } from './own'
import { batch as run } from '@pyreon/reactivity'
export function App() {
  const { store } = useLot()
  return <Stack><Card ${name}={() => run(() => store.${name}.set(${name}(1)))} title="t" /><Text>{store.${name}()}</Text></Stack>
}
`,
    })
    const code = likeAFreeName('batch', target, app)
    expect(code).toContain(isSwift ? 'Card(batch: {' : 'Card(batch = {')
  })

  it.each(['useParams', 'compact'])('has a suffix in native code where a native runtime declares the name: %s', (name) => {
    const code = emit({ 'App.tsx': `${PRIMITIVES}function ${name}(k: number): number { return k + 1 }
export function App() { return <Text>{${name}(1) + 1}</Text> }
` }, target)
    expect(code).toMatch(new RegExp(`\\b${name}_\\(`))
    expect(code).not.toMatch(new RegExp(`\\b${name}\\(`))
  })

  it('has another suffix where the app has the name with one as well', () => {
    const code = emit({ 'App.tsx': `${PRIMITIVES}const compact = 1
const compact_ = 2
export function App() { return <Text>{compact + compact_}</Text> }
` }, target)
    expect(code).toMatch(/\bcompact_ = 1/)
    expect(code).toMatch(/\bcompact__ = 2/)
    expect(code).toContain('pyreonAdd(compact_, compact__)')
  })

  it('keeps an end that is the name of an export', () => {
    const files = {
      'own.tsx': `import { enum_ as oneOf } from '@pyreon/validate/mini'
export function enum_(n: number): number { return n + 1 }
`,
      'App.tsx': `${PRIMITIVES}import { enum_ } from './own'
export function App() { return <Text>{enum_(1)}</Text> }
`,
    }
    expect(emit(files, target)).toMatch(/\benum_\(1L?\)/)
    expect(emit(files, target, 'own.tsx')).toMatch(/\benum_\(/)
  })

  it('is written as a keyword where it is one', () => {
    const word = isSwift ? 'init' : 'object'
    const { code } = compile({ 'App.tsx': `${PRIMITIVES}import { For } from '@pyreon/core'
import { ${word} as theirs } from '@pyreon/validate/mini'
export function App() { return <For each={[1, 2]} by={(${word}) => ${word}}>{(${word}) => <Text>{${word}}</Text>}</For> }
` }, target)
    expect(code).toContain(`\`${word}\``)
    expect(code).not.toMatch(new RegExp(`(?<![\\w\`])${word}(?![\\w\`(])`))
  })

  it('names the type of its value, in this file and in another one', () => {
    const files = {
      'own.tsx': `${REACTIVITY}export const batch = signal<{ id: number; title: string }>({ id: 1, title: 'a' })
export function effect(n: number): { double: number } { return { double: n * 2 } }
`,
      'App.tsx': `${PRIMITIVES}import { batch, effect } from './own'
export function App() { return <Text>{batch().title + effect(1).double}</Text> }
`,
    }
    const code = `${emit(files, target)}\n${emit(files, target, 'own.tsx')}`
    expect(code).toMatch(/\bBatchType\b/)
    expect(code).toMatch(/\bEffectResult\b/)
    expect(hasOwnMark(code)).toBe(false)
  })

  it('is called, where a file does not import the export: a router, a mount, a plan of a chart', () => {
    const router = likeAFreeName('createRouter', target, (name) => `${PRIMITIVES}function ${name}(): number { return 3 }
export function App() { const made = ${name}(); return <Text>{made}</Text> }
`)
    expect(router).not.toContain('PyreonRouter')
    likeAFreeName('onMount', target, (name) => `${PRIMITIVES}function ${name}(run: () => void): void { run() }
export function App() { ${name}(() => { console.log('own') }); return <Text>a</Text> }
`)
    const indices = emit({ 'App.tsx': `${PRIMITIVES}function lttbIndices(a: number[], b: number[]): number { return a.length + b.length }
export function App() { return <Text>{lttbIndices([1], [2])}</Text> }
` }, target)
    expect(indices).toMatch(/\blttbIndices_\(/)
    expect(indices).not.toContain('pyreonChartDouble')
  })

  it('has no suffix as a key of a store and as a type, which other files read', () => {
    const files = {
      'own.tsx': `import { defineStore, signal } from '@pyreon/store'
export type useParams = { title: string }
export const useLot = defineStore('lot', () => { const useParams = signal(0); const add = () => useParams.set(useParams() + 1); return { useParams, add } })
`,
      'App.tsx': `${PRIMITIVES}import { type useParams, useLot } from './own'
export function App(props: { one: useParams }) { const { store } = useLot(); return <Text>{store.useParams() + props.one.title}</Text> }
`,
    }
    const code = `${emit(files, target)}\n${emit(files, target, 'own.tsx')}`
    expect(code).toMatch(isSwift ? /struct useParams\b/ : /data class useParams\b/)
    expect(code).toMatch(/\bvar useParams\b/)
    expect(code).toMatch(/\.useParams\b/)
    expect(code).not.toContain('useParams_')
  })
})

/** An own `compact` for one axis, and the one of the charts for the other. */
const TWO_FORMATS = `${PRIMITIVES}import { Axis, Chart, Line, compact as short } from '@pyreon/charts'
interface Row { name: string; v: number }
const ROWS: Row[] = [{ name: 'a', v: 1200 }]
function compact(v: number): string { return v + ' items' }
export function App() { return <Stack><Chart data={ROWS} x="name" height={200}><Line y="v" /><Axis x format={compact} /><Axis y format={short} /></Chart><Text>{compact(1)}</Text></Stack> }
`

/** The app's `compact` in one file and the one of the charts in another. */
const TWO_FILES: Files = {
  'Own.tsx': `${PRIMITIVES}function compact(v: number): string { return v + ' items' }
export function Own() { return <Text>{compact(1)}</Text> }
`,
  'App.tsx': `${PRIMITIVES}import { Axis, Chart, Line, compact } from '@pyreon/charts'
import { Own } from './Own'
interface Row { name: string; v: number }
const ROWS: Row[] = [{ name: 'a', v: 1200 }]
export function App() { return <Stack><Own /><Chart data={ROWS} x="name" height={200}><Line y="v" /><Axis y format={compact} /></Chart></Stack> }
`,
}

describe('a function of the app and one of a native runtime under one name', () => {
  it.each(TARGETS)('are two in the code [%s]', (target) => {
    const names = bareNames(compile({ 'App.tsx': TWO_FORMATS }, target).code, target)
    expect([...names].filter((name) => /^(compact|short)/.test(name)).sort()).toEqual(['compact', 'compact_'])
    expect(bareNames(compile(TWO_FILES, target, 'Own.tsx').code, target)).toContain('compact_')
    expect(bareNames(compile(TWO_FILES, target).code, target)).not.toContain('compact_')
  })

  it.skipIf(process.env.PYREON_SKIP_NATIVE_VALIDATE === '1' || !isSwiftUIAvailable())('compile beside the runtime for iOS', () => {
    const one = [{ name: 'App.swift', code: compile({ 'App.tsx': TWO_FORMATS }, 'swift').code }]
    const two = Object.keys(TWO_FILES).map((name) => ({ name: name.replace('.tsx', '.swift'), code: compile(TWO_FILES, 'swift', name).code }))
    for (const files of [one, two]) expect(typecheckAgainstRealRuntime(files)).toBeNull()
  }, 300_000)

  it.skipIf(!isKotlincAvailable())('compile for Android', () => {
    const one = [compile({ 'App.tsx': TWO_FORMATS }, 'kotlin').code]
    const two = Object.keys(TWO_FILES).map((name) => compile(TWO_FILES, 'kotlin', name).code)
    for (const files of [one, two]) {
      const result = validateKotlinFiles(files)
      expect(result.ok, result.ok ? '' : String(result.error)).toBe(true)
    }
  })
})

describe('what a component takes from its props under the name of an import', () => {
  /** A component with the props `batch` and `title`, in a file that imports a `batch`. */
  const card = (parameter: string, props: string, inside = ''): Files => ({
    'lib.tsx': 'export function batch(k: number): number { return k + 1 }\n',
    'App.tsx': `${PRIMITIVES}import { batch } from './lib'
export function Card(${parameter}) {
  ${inside}
  return <Text>{${props}title + ${props}batch}</Text>
}
export function App() { return <Stack><Card batch={2} title="a" /><Text>{batch(1)}</Text></Stack> }
`,
  })
  const TYPE = '{ batch: number; title: string }'

  it.each(TARGETS)('is the prop, also where something inside has the name again [%s]', (target) => {
    for (const inside of ['', 'const twice = (batch: number) => batch * 2', 'const all = [1, 2].map((batch) => batch + 1)']) {
      const { code, messages } = compile(card(`{ batch, title }: ${TYPE}`, '', inside), target)
      expect(code).toMatch(target === 'swift' ? /let batch: Int/ : /batch: Long/)
      expect(messages).toBe('')
      expect(untagged(code)).toBe(untagged(compile(card(`props: ${TYPE}`, 'props.', inside), target).code))
    }
  })

  it.each(TARGETS)('needs a type to be a prop [%s]', (target) => {
    const { code, messages } = compile(card('{ batch, title }', ''), target)
    expect(code).toMatch(target === 'swift' ? /struct Card: View \{\n {2}var body/ : /fun Card\(\)/)
    expect(messages).toContain('its destructured props parameter has no type annotation')
  })
})

it('an error about a file, for a tool, has the names of its author', () => {
  const source = `${PRIMITIVES}import { createRouter } from '@pyreon/router'
async function batch() { return true }
export function App() { const router = createRouter({ routes: [{ path: '/', component: App, beforeEnter: batch }] }); return <Text>a</Text> }
`
  expect(() => parsePyreon(source, 'App.tsx', { registries: firstPartyCompiler.registries })).toThrow(/`batch`/)
})

it('the parse of a file, for a tool, has the names of its author', () => {
  const { components, ownNames } = parsePyreon(`${PRIMITIVES}${REACTIVITY}export function App() { const batch = signal(0); return <Text>{batch()}</Text> }`, 'App.tsx', { registries: firstPartyCompiler.registries })
  expect(components[0]!.decls).toEqual([expect.objectContaining({ kind: 'signal', name: 'batch' })])
  expect([...ownNames!]).toEqual(['batch'])
})

describe('the package a message names for a built-in element', () => {
  const app = (tag: string): string => `import { ${tag} } from '@pyreon/ui-components'\nexport function App() { return <${tag} /> }`

  it.each(['Button', 'CanvasRect', 'ErrorBoundary', 'For', 'RouterView', 'Show', 'Suspense', 'Text', 'Transition', 'TransitionGroup', 'WebView'])('exports <%s>', (tag) => {
    let message = ''
    try {
      transform(app(tag), { target: 'swift' })
    } catch (error) {
      message = String(error)
    }
    const [, name] = message.match(new RegExp(`Import \`${tag}\` from @pyreon/([\\w-]+) for iOS and Android`)) ?? []
    const entry = globSync(`packages/core/${name}/src/index.ts`, { cwd: REPO })
    expect(entry, message).toHaveLength(1)
    expect(readFileSync(join(REPO, entry[0]!), 'utf8')).toMatch(new RegExp(`(?<!type )\\b${tag}\\b`))
  })

  it('is none for <KeepAlive>: a file for all targets does not import the renderer', () => {
    expect(() => transform(app('KeepAlive'), { target: 'swift' })).toThrow(/the built-in `KeepAlive` in its place\. Put this element in `<Web>`\.$/)
  })
})

// ─── Every export ────────────────────────────────────────────────────────────

const PROBE_IMPORTS = `import { Button as OwnButton, Stack as OwnStack, Text as OwnText } from '@pyreon/primitives'
import { signal as ownSignal } from '@pyreon/reactivity'
import { For as OwnFor } from '@pyreon/core'
import { defineStore as ownStore } from '@pyreon/store'
`

/** What an app declares under a name, one source for each thing that a file can have only one of. `n` tells several names of a file apart. */
type Probe = (name: Called, n: number) => string

/** `unique` begins a type of the language. */
const typeName = ({ key }: Called): string => key.replace('unique', 'Unique')

/** `{ effect = 3 }`, or `{ effectKey: effectValue = 3 }`. */
const takenOr3 = (name: Called): string => `${taken(name)} = 3`

const FUNCTION: Probe = (name, n) => {
  const { key, value } = name

  return `function ownLater${n}(ownK: number): number { return ${value}(ownK) }
function ${value}(ownK: number): number { return ownK + 1 }
function OwnCard${n}({ ${taken(name)}, ownTitle }: { ${key}: () => void; ownTitle: string }) { return <OwnButton onPress={() => ${value}()}>{ownTitle}</OwnButton> }
function OwnTile${n}(props: { ${key}: number }) { return <OwnText>{props.${key} + ${value}(1)}</OwnText> }
export function OwnProbe${n}() {
  const ownEach = (${value}: number) => ${value} + 1
  const ownMade = ${value}(3)
  return <OwnStack><OwnCard${n} ${key}={() => { console.log('own') }} ownTitle="t" /><OwnTile${n} ${key}={2} /><OwnText>{${value}(1) + ownEach(2) + ownMade + ownLater${n}(4)}</OwnText></OwnStack>
}
`
}

const CONSTANT: Probe = (name, n) => {
  const { key, value } = name

  return `const ${value} = 5
const useOwnLot${n} = ownStore('ownLot${n}', () => { const ${key} = ownSignal(0); const ownAdd = () => ${key}.set(${key}() + 1); return { ${key}, ownAdd } })
function ownPlaces${n}(ownList: number[], ownOptions: { ${key}?: number }): number {
  let ownSum = 0
  for (const ${value} of ownList) { ownSum += ${value} }
  try { ownSum += 1 } catch (${value}) { console.log(${value}) }
  const { ${takenOr3(name)} } = ownOptions
  return ownSum + ${value}
}
export function OwnRows${n}() { return <OwnFor each={[1, 2]} by={(${value}) => ${value}}>{(${value}) => <OwnText>{${value}}</OwnText>}</OwnFor> }
export function OwnProbe${n}() { const { store } = useOwnLot${n}(); return <OwnButton onPress={() => store.ownAdd()}>{store.${key}() + ${value} + ownPlaces${n}([1], {})}</OwnButton> }
`
}

const PROBES: Readonly<Record<string, Probe>> = {
  'function, prop and parameter': FUNCTION,
  'constant, key of a store, row and local value': CONSTANT,
  'type, local state, and state that begins with a prop': (name, n) => `type ${typeName(name)} = { ownTitle: string }
export function OwnProbe${n}(props: { one: ${typeName(name)} }) { const ${name.value} = ownSignal(0); return <OwnButton onPress={() => ${name.value}.set(1)}>{props.one.ownTitle + ${name.value}()}</OwnButton> }
export function OwnSeed${n}(props: { ${name.key}: number }) { const ${name.value} = ownSignal(props.${name.key}); return <OwnButton onPress={() => ${name.value}.set(2)}>{${name.value}()}</OwnButton> }
`,
  'state with an unnamed type': ({ value }, n) => `const ${value} = ownSignal<{ ownA${n}: number }>({ ownA${n}: 1 })
export function OwnProbe${n}() { return <OwnButton onPress={() => ${value}.set({ ownA${n}: 2 })}>{${value}().ownA${n}}</OwnButton> }
`,
  'function with unnamed types': ({ value }, n) => `function ${value}(ownWhat: { ownB${n}: number }): { ownC${n}: number } { return { ownC${n}: ownWhat.ownB${n} } }
export function OwnProbe${n}() { return <OwnText>{${value}({ ownB${n}: 1 }).ownC${n}}</OwnText> }
`,
  'function that is called for what it does': ({ value }, n) => `function ${value}(ownRun: () => void): void { ownRun() }
export function OwnProbe${n}() { ${value}(() => { console.log('own') }); return <OwnText>a</OwnText> }
`,
}

const PLAIN_PROBES: Readonly<Record<string, Probe>> = {
  'state of a file': ({ value }, n) => `let ${value} = state(1)
export function OwnProbe${n}() { return <Button onPress={() => { ${value} = 2 }}>{${value}}</Button> }
`,
  'state and a derived value of a component': ({ value }, n) => `export function OwnProbe${n}() { let ${value} = state(1); return <Button onPress={() => { ${value} = 2 }}>{${value}}</Button> }
export function OwnDouble${n}() { const ownN = state(1); const ${value} = derived(ownN * 2); return <Text>{${value}}</Text> }
`,
}

/** An app with functions, or constants, of another file. */
const twoFiles =
  (declaration: (name: string) => string, use: (name: string) => string, source = '') =>
  (called: readonly Called[]): Files => ({
    'own.tsx': called.map(({ value }) => `export ${declaration(value)}\n`).join(''),
    'App.tsx': `${source}\n${PROBE_IMPORTS}import { ${called.map(({ value }) => value).join(', ')} } from './own'
${called.map(({ value }, n) => `export function OwnProbe${n}() { return <OwnText>{${use(value)}}</OwnText> }\n`).join('')}`,
  })

const functionsOfAnotherFile = (source?: string) => twoFiles((name) => `function ${name}(ownK: number): number { return ownK + 1 }`, (name) => `${name}(1)`, source)
const constantsOfAnotherFile = twoFiles((name) => `const ${name} = 5`, (name) => `${name} + 1`)

/** `source` with its import of `name` under the alias `alias`. */
function importedAs(source: string, name: string, alias: string): string {
  const table = nameTable(parseModule('App.tsx', source).program)
  const declaration = [...table.declarations.keys()].find((d) => d.kind === 'import' && d.id.name === name)!
  const edits = table.references
    .filter((r) => r.declaration === declaration)
    .map(({ node }) => ({ start: node.start, end: node.end, text: table.around(node)?.shorthand === true ? `${name}: ${alias}` : alias }))
  edits.push({ start: declaration.id.start, end: declaration.id.end, text: `${name} as ${alias}` })

  return edits.sort((a, b) => b.start - a.start).reduce((text, { start, end, text: written }) => text.slice(0, start) + written + text.slice(end), source)
}

const DEVICE_HOOKS = ['useAppState', 'useAudioRecorder', 'useBiometrics', 'useBluetooth', 'useColorScheme', 'useCrashReporter', 'useDeviceInfo', 'useDeviceMotion', 'useFilePicker', 'useGeolocation', 'useHaptics', 'useImagePicker', 'useLinking', 'useNotifications', 'usePush', 'useReducedMotion', 'useSafeArea', 'useScreenOrientation', 'useShare', 'useSizeClass', 'useSpeech', 'useWakeLock']

/** What only the long golden sources use. */
const SHORT_SOURCES = [
  `import { attrs } from '@pyreon/attrs'
import { rocketstyle } from '@pyreon/rocketstyle'
import { defineTheme, styled } from '@pyreon/styler'
import { Button, Stack, Text } from '@pyreon/primitives'
export const theme = defineTheme({ colors: { accent: '#0a84ff' } })
const Hint = attrs({ name: 'Hint', component: Text }).attrs({ color: 'red' })
const Chip = rocketstyle()({ name: 'Chip', component: Button }).states({ on: { color: 'blue' } })
const Padded = styled(Stack)\`padding: 8px;\`
export function App() { return <Padded><Hint>a</Hint><Chip state="on">b</Chip></Padded> }
`,
  `import { ${DEVICE_HOOKS.join(', ')} } from '@pyreon/hooks'
import { Text } from '@pyreon/primitives'
export function App() {
${DEVICE_HOOKS.map((hook, n) => `  const device${n} = ${hook}()`).join('\n')}
  return <Text>a</Text>
}
`,
]

/** Longer sources add no export, and most of the time. */
const LONGEST = 8000

/** Whether both targets have an output for `source`. Some golden sources hold what is refused. */
function isLowered(source: string): boolean {
  try {
    for (const target of TARGETS) transform(source, { target })

    return true
  } catch {
    return false
  }
}

/** The functions that the golden sources import from Pyreon's packages, by a short source that has each. The Plain Mode's own are no names to have beside it. */
function exportsInUse(): Map<string, Set<string>> {
  const golden = globSync('packages/*/*/native-golden/*.tsx', { cwd: REPO })
    .map((file) => readFileSync(join(REPO, file), 'utf8'))
    .filter((source) => source.length < LONGEST && !/^['"]use plain/.test(source))
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
  const seen = new Set<string>()
  const bySource = new Map<string, Set<string>>()
  for (const source of [...SHORT_SOURCES, ...golden]) {
    const imports = [...source.matchAll(/^import \{([^}]*)\} from '(@pyreon\/[^']+)'/gm)].filter(([, , module]) => module !== '@pyreon/core/plain')
    const names = imports
      .flatMap(([, list, module]) => list!.split(',').map((name) => ({ name: name.trim(), key: `${module} ${name.trim()}` })))
      .filter(({ name, key }) => /^[a-z]\w*$/.test(name) && !seen.has(key))
    if (names.length === 0 || !isLowered(source)) continue
    for (const { key } of names) seen.add(key)
    bySource.set(source, new Set(names.map(({ name }) => name)))
  }

  return bySource
}

const EXPORTS = [...exportsInUse()].map(([source, names]) => ({ names: [...names].sort(), source })).sort((a, b) => (a.names[0]! < b.names[0]! ? -1 : 1))

describe('an app that has the name of an export for its own things', () => {
  it('is tried with every export the golden sources use', () => {
    expect(EXPORTS.flatMap(({ names }) => names).length).toBeGreaterThan(150)
  })

  it.each(EXPORTS)('keeps $names apart', ({ names, source }) => {
    const uses = names.reduce((text, name, n) => importedAs(text, name, aliasOf(n)), source)
    for (const target of TARGETS) {
      for (const probe of Object.values(PROBES)) likeFreeNames(names, target, (called) => `${uses}\n${PROBE_IMPORTS}${called.map(probe).join('')}`)
      likeFreeNames(names, target, functionsOfAnotherFile(uses))
      for (const probe of Object.values(PLAIN_PROBES)) likeFreeNames(names, target, (called) => `${PLAIN}${called.map(probe).join('')}`)
    }
  })
})

/** What the compiler and the plugins look for by its name, and what the native runtimes declare, in groups that one file can have. */
const TAKEN_NAMES = (() => {
  const { calls, exprs, exportRoles, serviceTables, unlowered } = firstPartyCompiler.registries
  const exports = [
    ...serviceTables.hooks,
    ...calls.names,
    ...calls.tier2Calls.keys(),
    ...exprs.functions.keys(),
    ...[...exportRoles.values()].flatMap((roles) => [...roles.keys()]),
    ...[...unlowered.values()].flatMap(({ supported }) => [...(supported ?? [])]),
  ]
  // A keyword, a member of a SwiftUI view, a type of the Swift runtime and a name of Kotlin's platform have a rule of their own, which a free name does not meet.
  const isLikeAFreeName = (name: string): boolean => swiftIdent(name) === name && kotlinIdent(name) === name && !SWIFTUI_VIEW_MEMBERS.has(name) && !isSwiftReservedName(name) && !KOTLIN_RESERVED_NAMES.has(name)
  // The output of the probes calls some of the `pyreon…` functions, where a prop of that name stops the build.
  const names = [...new Set([...exports, ...RUNTIME_NAMES])].filter((name) => /^(?!_?pyreon)[a-z_]\w*$/i.test(name) && isLikeAFreeName(name)).sort()

  return Array.from({ length: Math.ceil(names.length / 50) }, (_, n) => names.slice(n * 50, (n + 1) * 50))
})()

describe('an app that has, without an import, a name that the compiler or a native runtime knows', () => {
  it('is tried with all of them', () => {
    expect(TAKEN_NAMES.flat().length).toBeGreaterThan(800)
  })

  it.each(TAKEN_NAMES.map((names) => ({ from: names[0], to: names.at(-1), names })))('has its own things: $from to $to', ({ names }) => {
    for (const target of TARGETS) {
      for (const probe of [FUNCTION, CONSTANT]) likeFreeNames(names, target, (called) => `${PROBE_IMPORTS}${called.map(probe).join('')}`)
      for (const app of [functionsOfAnotherFile(), constantsOfAnotherFile]) likeFreeNames(names, target, app)
    }
  })
})

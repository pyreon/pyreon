// An app may call anything of its own like an export of the framework: a prop `effect`, a constant `signal`, a function
// `announce`. The name says nothing about whose it is; the scope does. So what an app declares lowers as it would under
// any other name, and an export it imports under an alias stays the export.
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parsePyreon } from '../index'
import { createModuleIndex } from '../module-index'
import { parseModule } from '../module-language'
import { nameTable } from '../name-table'
import { NATIVE_HOOKS } from '../own-names'
import { packageOfBuiltIn } from '../refused-elements'
import type { EmitTarget } from '../types'
import { transform } from './first-party-plugins'

const REPO = resolve(import.meta.dirname, '../../../../..')
const TARGETS: readonly EmitTarget[] = ['swift', 'kotlin']
const PRIMITIVES = "import { Button, Stack, Text } from '@pyreon/primitives'\n"
const REACTIVITY = "import { signal } from '@pyreon/reactivity'\n"
const PLAIN = `'use plain'\nimport { derived, state } from '@pyreon/core/plain'\n${PRIMITIVES}`

type Files = Readonly<Record<string, string>>

/** Everything the compiler says about `App.tsx`, or another file, of an app with these files. */
function emit(files: Files, target: EmitTarget, name = 'App.tsx'): string {
  const paths: Record<string, string> = Object.fromEntries(Object.entries(files).map(([name, source]) => [`/app/${name}`, source]))
  const moduleIndex = createModuleIndex({ readModule: (path) => paths[path], compiledModules: Object.keys(paths).filter((path) => path.endsWith('.tsx')) })
  const { code, warnings } = transform(files[name]!, { target, filename: `/app/${name}`, moduleIndex })

  return [code, ...warnings].join('\n//// ')
}

const FREE = 'Zq7'

/** The output for `app(names)`, which has to be the output of the same app where the names are nobody else's. */
function likeFreeNames(names: readonly string[], target: EmitTarget, app: (names: readonly string[]) => string | Files): string {
  const output = (called: readonly string[]): string => {
    const made = app(called)

    return emit(typeof made === 'string' ? { 'App.tsx': made } : made, target)
  }
  // The tag of a file is made of its text.
  const untagged = (text: string): string => text.replace(/_[a-z0-9]{3,7}(?![a-z0-9_])/g, '_tag')
  const own = output(names)
  const inNative = own.replace(NATIVE_NAME, '$1')
  expect(untagged(inNative)).toBe(untagged(output(names.map((name) => `${name}${FREE}`))).replaceAll(FREE, ''))

  return own
}

/** An own name that native code keeps apart from a hook of the router. */
const NATIVE_NAME = new RegExp(`(?<![\\w$])(${[...NATIVE_HOOKS].join('|')})_(?![\\w$])`, 'g')

const likeAFreeName = (name: string, target: EmitTarget, app: (name: string) => string | Files): string => likeFreeNames([name], target, ([called]) => app(called!))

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
    expect(message).not.toContain('__pyOwn')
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

  it('has a suffix in native code where the native router declares the name', () => {
    const code = emit({ 'App.tsx': `${PRIMITIVES}function useParams(k: number): number { return k + 1 }
export function App() { return <Text>{useParams(1) + 1}</Text> }
` }, target)
    expect(code).toMatch(/\buseParams_\(/)
    expect(code).not.toMatch(/\buseParams\(/)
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

it('the parse of a file, for a tool, has the names of its author', () => {
  const { components, ownNames } = parsePyreon(`${PRIMITIVES}${REACTIVITY}export function App() { const batch = signal(0); return <Text>{batch()}</Text> }`)
  expect(components[0]!.decls).toEqual([expect.objectContaining({ kind: 'signal', name: 'batch' })])
  expect([...ownNames!]).toEqual(['batch'])
})

/** The hooks that a source of the native router declares. */
const declaredHooks = (path: string, declaration: RegExp): string[] => [...new Set([...readFileSync(join(REPO, path), 'utf8').matchAll(declaration)].map(([, name]) => name!))].sort()

describe('the hooks that keep a name of the app apart', () => {
  it('are those of the native routers', () => {
    const hooks = [...NATIVE_HOOKS].sort()
    expect(declaredHooks('packages/native/router-swift/Sources/PyreonRouter/Hooks.swift', /^\s*public func (use\w+)/gm)).toEqual(hooks)
    expect(declaredHooks('packages/native/router-kotlin/src/main/kotlin/com/pyreon/router/Hooks.kt', /^\s*(?:public )?(?:inline )?fun (?:<[^>]*> )?(use\w+)/gm)).toEqual(hooks)
  })
})

describe('the package a message names for an element that no import has', () => {
  it.each(['Button', 'ErrorBoundary', 'For', 'KeepAlive', 'RouterView', 'Show', 'Suspense', 'Text'])('exports <%s>', (tag) => {
    const [, ...path] = packageOfBuiltIn(tag).split('/')
    const entry = globSync(`packages/{core,fundamentals}/${path[0]}/src/index.ts`, { cwd: REPO })
    expect(readFileSync(join(REPO, entry[0]!), 'utf8')).toMatch(new RegExp(`(?<!type )\\b${tag}\\b`))
  })
})

// ─── Every export ────────────────────────────────────────────────────────────

const PROBE_IMPORTS = `import { Button as OwnButton, Stack as OwnStack, Text as OwnText } from '@pyreon/primitives'
import { signal as ownSignal } from '@pyreon/reactivity'
import { For as OwnFor } from '@pyreon/core'
import { defineStore as ownStore } from '@pyreon/store'
`

/** What an app declares under `name`, one source for each kind that a file can have only one of. `n` tells several names of a file apart. */
type Probe = (name: string, n: number) => string

/** `unique` begins a type of the language. */
const typeName = (name: string): string => name.replace('unique', 'Unique')

const PROBES: Readonly<Record<string, Probe>> = {
  'function, prop and parameter': (name, n) => `function ${name}(k: number): number { return k + 1 }
function OwnCard${n}({ ${name}, title }: { ${name}: () => void; title: string }) { return <OwnButton onPress={() => ${name}()}>{title}</OwnButton> }
export function OwnProbe${n}() {
  const each = (${name}: number) => ${name} + 1
  return <OwnStack><OwnCard${n} ${name}={() => { console.log('own') }} title="t" /><OwnText>{${name}(1) + each(2)}</OwnText></OwnStack>
}
`,
  'constant, key of a store and row': (name, n) => `const ${name} = 5
const useOwnLot${n} = ownStore('ownLot${n}', () => { const ${name} = ownSignal(0); const add = () => ${name}.set(${name}() + 1); return { ${name}, add } })
export function OwnRows${n}() { return <OwnFor each={[1, 2]} by={(${name}) => ${name}}>{(${name}) => <OwnText>{${name}}</OwnText>}</OwnFor> }
export function OwnProbe${n}() { const { store } = useOwnLot${n}(); return <OwnButton onPress={() => store.add()}>{store.${name}() + ${name}}</OwnButton> }
`,
  'type and local state': (name, n) => `type ${typeName(name)} = { title: string }
export function OwnProbe${n}(props: { one: ${typeName(name)} }) { const ${name} = ownSignal(0); return <OwnButton onPress={() => ${name}.set(1)}>{props.one.title + ${name}()}</OwnButton> }
`,
}

const PLAIN_PROBES: Readonly<Record<string, Probe>> = {
  'state of a file': (name, n) => `let ${name} = state(1)
export function OwnProbe${n}() { return <Button onPress={() => { ${name} = 2 }}>{${name}}</Button> }
`,
  'state and a derived value of a component': (name, n) => `export function OwnProbe${n}() { let ${name} = state(1); return <Button onPress={() => { ${name} = 2 }}>{${name}}</Button> }
export function OwnDouble${n}() { const n = state(1); const ${name} = derived(n * 2); return <Text>{${name}}</Text> }
`,
}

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
    const uses = names.reduce((text, name, n) => importedAs(text, name, `theirs${n}`), source)
    for (const target of TARGETS) {
      for (const probe of Object.values(PROBES)) {
        likeFreeNames(names, target, (called) => `${uses}\n${PROBE_IMPORTS}${called.map(probe).join('')}`)
      }
      for (const probe of Object.values(PLAIN_PROBES)) likeFreeNames(names, target, (called) => `${PLAIN}${called.map(probe).join('')}`)
    }
  })
})

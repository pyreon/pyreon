// A declaration one app file exports, used by another (module-index.ts). PMTC compiles one file at a time, but the
// app's files compile into ONE Swift module and ONE Kotlin package, so what a sibling declares is a name every file
// can use natively — what a file could not do was KNOW it:
//
//   #4969 — an imported component lost its `on*` callbacks (`Panel(label: …)`, missing `onDone`), and its arguments
//           kept the author's order where Swift's memberwise init needs declaration order;
//   #4968 — an exported module const was emitted `private`, so the importing file could not see it;
//   #4953 — a store imported from a sibling was read as `useAuth.store.token()`, a name that exists nowhere natively,
//           both in a component and inside a `bearer(() => …)` token closure.
//
// Each project below is written to disk and compiled the way `pyreon-native build` compiles it (one transform per
// file, with its real path), then EVERY file of it is compiled together as one module with swiftc and kotlinc.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isSwiftUIAvailable } from '../validate'
import { transformOrRefusal, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'
import { runtimeSwiftSources, swiftErrorLines, typecheckAgainstRealRuntime } from './real-runtime-swift'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-decls-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

type Target = 'swift' | 'kotlin'

interface Built {
  readonly code: Record<string, Record<Target, string>>
  readonly warnings: Record<string, Record<Target, string[]>>
}

/** Write `files`, compile every `.tsx` one for both targets with ONE module index (as the CLI does). */
function build(files: Record<string, string>): Built {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const code: Built['code'] = {}
  const warnings: Built['warnings'] = {}
  const compiled = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => join(dir, n))
  for (const target of ['swift', 'kotlin'] as const) {
    const moduleIndex = createModuleIndex({ compiledModules: compiled })
    for (const name of Object.keys(files).filter((n) => n.endsWith('.tsx'))) {
      // A file can be refused (a read of an import nothing declares natively): its reasons are its warnings.
      const r = transformOrRefusal(files[name]!, { target, filename: join(dir, name), moduleIndex })
      code[name] ??= { swift: '', kotlin: '' }
      warnings[name] ??= { swift: [], kotlin: [] }
      code[name]![target] = r.code
      warnings[name]![target] = r.warnings
    }
  }

  return { code, warnings }
}

/** Every emitted file of the project compiled together, on both targets — and on macOS against the REAL SDK + runtime. */
function expectModuleCompiles(built: Built): void {
  const swift = validateSwiftFilesWithStubs(Object.values(built.code).map((c) => c.swift))
  expect(swift.ok, swift.error).toBe(true)
  const kotlin = validateKotlinFiles(Object.values(built.code).map((c) => c.kotlin))
  expect(kotlin.ok, kotlin.error).toBe(true)
  if (!isSwiftUIAvailable()) return
  const diagnostics = typecheckAgainstRealRuntime(
    Object.entries(built.code).map(([name, c]) => ({ name: name.replace(/\//g, '_').replace(/\.tsx$/, '.swift'), code: c.swift })),
    { sources: runtimeSwiftSources(), isolatedModuleCache: true },
  )
  if (diagnostics !== null) expect.fail(`real-SDK typecheck failed:\n${swiftErrorLines(diagnostics) || diagnostics.slice(0, 2000)}`)
}

const PANEL = `import { Button, Stack, Text } from '@pyreon/primitives'

export function Panel(props: { label: string; onDone: () => void }) {
  return <Button onPress={() => props.onDone()}>{props.label}</Button>
}

export function PlainPanel(props: { label: string; done: () => void }) {
  return <Button onPress={() => props.done()}>{props.label}</Button>
}

// Every other prop kind: a value accessor, an optional prop with a default, a render prop and a children function.
export function Rich(props: {
  title: string
  count: () => number
  hint?: string
  onPick: (id: string) => void
  row: (id: string) => JSX.Element
  children: (n: number) => JSX.Element
}) {
  return (
    <Stack>
      <Text>{props.title + (props.hint ?? '')}</Text>
      <Button onPress={() => props.onPick('x')}>{String(props.count())}</Button>
      {props.row('r1')}
      {props.children(props.count())}
    </Stack>
  )
}

export default function Card(props: { heading: string; onClose: () => void }) {
  return <Button onPress={() => props.onClose()}>{props.heading}</Button>
}
`

// Each project spawns swiftc (stubs, and the real SDK on macOS) and kotlinc.
const TOOLCHAIN_TIMEOUT = 300_000

describe('#4969: props passed to a component imported from another file', () => {
  it('passes on* callbacks, in declaration order, and every other prop kind — compiled as one module', () => {
    const built = build({
      'Panel.tsx': PANEL,
      'components/index.ts': `export { Panel } from '../Panel'\nexport * from '../Panel'\n`,
      'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { PlainPanel, Rich } from './Panel'
import { Panel } from './components'
import Card from './Panel'

function LocalPanel(props: { label: string; onDone: () => void }) {
  return <Text>{props.label}</Text>
}

export function App() {
  const picked = signal('none')
  const n = signal(2)
  const extra = { label: 'spread' }
  return (
    <Stack>
      <Text>{picked()}</Text>
      <Panel onDone={() => picked.set('a')} label="imported, on-prefixed, author order reversed" />
      <PlainPanel label="imported, plain name" done={() => picked.set('b')} />
      <LocalPanel label="same file" onDone={() => picked.set('c')} />
      <Panel {...extra} onDone={() => picked.set('d')} />
      <Card onClose={() => picked.set('e')} heading="default export" />
      <Rich onPick={(id) => picked.set(id)} title="rich" count={n} row={(id) => <Text>{id}</Text>}>
        {(k) => <Text>{String(k)}</Text>}
      </Rich>
    </Stack>
  )
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built.warnings['App.tsx']![target]).toEqual([])
    const swift = built.code['App.tsx']!.swift
    expect(swift).toContain('Panel(label: "imported, on-prefixed, author order reversed", onDone: { picked = "a" })')
    expect(swift).toContain('Card(heading: "default export", onClose: { picked = "e" })')
    expect(swift).toMatch(/Panel\(label: extra\.label, onDone: \{ picked = "d" \}\)/)
    expect(built.code['App.tsx']!.kotlin).toContain('Panel(onDone = { picked = "a" }, label = "imported, on-prefixed, author order reversed")')
    // The sibling's own declaration is the only one: an imported component is never declared again.
    expect(swift).not.toMatch(/struct (Panel|Rich|Card)\b/)
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)

  it('names an import that binds a component under another name instead of emitting an unknown type', () => {
    const built = build({
      'Panel.tsx': PANEL,
      'App.tsx': `import { Stack } from '@pyreon/primitives'
import { Panel as Box } from './Panel'
export function App() {
  return <Stack><Box label="x" onDone={() => {}} /></Stack>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      // `<Box>` is read and natively has no declaration under that name: the file is refused with this reason.
      expect(built.code['App.tsx']![target]).toBe('')
      expect(built.warnings['App.tsx']![target].some((w) => w.startsWith("`Box` is imported from './Panel' under another name than the component `Panel`")), built.warnings['App.tsx']![target].join('\n')).toBe(true)
    }
  })
})

// Path aliases: nothing in PMTC read `tsconfig` `paths` / `baseUrl`, so through `@/components/Panel` the original
// #4969 was unchanged (`onDone` dropped, no warning). Resolution now lives in ONE place (module-resolve.ts) that every
// cross-file pass shares: an alias that resolves to an app file behaves exactly like the relative import.
describe('path aliases and namespace imports of app modules', () => {
  const TSCONFIG = `{
  "extends": "./tsconfig.base.json",
  "compilerOptions": { "baseUrl": "." }
}
`
  const BASE = '{ "compilerOptions": { "paths": { "@/*": ["./src/*"], "@app/*": ["./src/*"] } } }'

  it('#4969 through `@/components/Panel` (paths from an `extends`d config): callbacks kept, compiled as one module', () => {
    const built = build({
      'tsconfig.json': TSCONFIG,
      'tsconfig.base.json': BASE,
      'src/components/Panel.tsx': PANEL,
      'src/App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { Panel } from '@/components/Panel'

export function App() {
  const picked = signal('none')
  return (
    <Stack>
      <Text>{picked()}</Text>
      <Panel onDone={() => picked.set('a')} label="through an alias" />
    </Stack>
  )
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built.warnings['src/App.tsx']![target]).toEqual([])
    expect(built.code['src/App.tsx']!.swift).toContain('Panel(label: "through an alias", onDone: { picked = "a" })')
    expect(built.code['src/App.tsx']!.kotlin).toContain('Panel(onDone = { picked = "a" }, label = "through an alias")')
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)

  it('a Swift-reserved type name through a custom alias (`@app/models`) is renamed like the relative import', () => {
    const built = build({
      'tsconfig.json': TSCONFIG,
      'tsconfig.base.json': BASE,
      'src/models.tsx': `import { Text } from '@pyreon/primitives'
export interface Task {
  title: string
}
export function TaskRow(props: { task: Task }) {
  return <Text>{props.task.title}</Text>
}
`,
      'src/App.tsx': `import { Stack } from '@pyreon/primitives'
import type { Task } from '@app/models'
import { TaskRow } from '@app/models'

const first: Task = { title: 'one' }

export function App() {
  return <Stack><TaskRow task={first} /></Stack>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built.warnings['src/App.tsx']![target]).toEqual([])
    expect(built.code['src/App.tsx']!.swift).toContain('Task_')
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)

  it('names a namespace import read as `<UI.Panel>` instead of emitting `UI_Panel(…)`', () => {
    const built = build({
      'Panel.tsx': PANEL,
      'App.tsx': `import { Stack } from '@pyreon/primitives'
import * as UI from './Panel'
export function App() {
  return <Stack><UI.Panel label="x" onDone={() => {}} /></Stack>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      const named = built.warnings['App.tsx']![target].filter((w) => w.startsWith('`UI` is a namespace import'))
      expect(named, target).toHaveLength(1)
      expect(named[0]).toContain("import { Panel } from './Panel'")
    }
  })

  it('names an alias no config resolves without claiming more than it knows', () => {
    const built = build({
      'App.tsx': `import { Stack } from '@pyreon/primitives'
import { GATE } from '@/config'
export function App() {
  return <Stack>{GATE}</Stack>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      const named = built.warnings['App.tsx']![target].filter((w) => w.startsWith("`GATE` is imported from '@/config', a path alias PMTC could not resolve"))
      expect(named, target).toHaveLength(1)
    }
  })
})

describe('#4968: an exported module binding is visible to the file that imports it', () => {
  it('declares exported consts, lets and helpers module-visible and types them in the importer', () => {
    const built = build({
      'gateway.tsx': `export const GATEWAY = 'https://example.test'
export const RATE = 0.5
export const RETRIES = 3
export const DEBUG = false
export const TAGS = ['a', 'b']
export let hits = 0
const LOCAL_ONLY = 'kept private'
const ALIASED = 'listed'
export { ALIASED }
export function scale(n: number): number {
  return n * RATE
}
export const stamp = (s: string): string => s + LOCAL_ONLY
export function strict(n: number): number {
  if (n < 0) throw new Error('negative')
  return n
}
`,
      'consts.tsx': `export { GATEWAY as GATEWAY2 } from './gateway'\nexport * from './gateway'\n`,
      'Screen.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { ALIASED, DEBUG, GATEWAY, RATE, RETRIES, TAGS, scale, stamp, strict } from './gateway'
import { hits } from './consts'

export function Screen() {
  const n = signal(4)
  return (
    <Stack>
      <Text>{'Status from ' + GATEWAY}</Text>
      <Text>{String(n() * RATE)}</Text>
      <Text>{String(RETRIES + n())}</Text>
      <Text>{DEBUG ? 'debug' : TAGS.join(',')}</Text>
      <Text>{ALIASED + stamp('!')}</Text>
      <Text>{String(scale(n()))}</Text>
      <Text>{String(strict(n()))}</Text>
      <Text>{String(hits)}</Text>
    </Stack>
  )
}
`,
    })
    const swift = built.code['gateway.tsx']!.swift
    const kotlin = built.code['gateway.tsx']!.kotlin
    expect(swift).toMatch(/^let GATEWAY = "https:\/\/example\.test"$/m)
    expect(swift).toMatch(/^let ALIASED = "listed"$/m)
    expect(swift).toMatch(/^private let LOCAL_ONLY = "kept private"$/m)
    expect(kotlin).toMatch(/^internal val GATEWAY = "https:\/\/example\.test"$/m)
    expect(kotlin).toMatch(/^internal var hits = 0L$/m)
    expect(kotlin).toMatch(/^private val LOCAL_ONLY = "kept private"$/m)
    // A helper that throws is known to throw in the importing file, as in its own: Swift calls it with `try!` in a
    // closure that cannot throw, and both targets name the uncaught call (the only warning).
    expect(built.code['Screen.tsx']!.swift).toContain('try! strict(')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built.warnings['Screen.tsx']![target].map((w) => w.slice(0, 32))).toEqual(['The call to `strict()`, which ca'])
    }
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)

  it('names a binding imported from a module the native build does not compile (.ts)', () => {
    const built = build({
      'config.ts': `export const API = 'https://api.example.test'\n`,
      'Screen.tsx': `import { Text } from '@pyreon/primitives'
import { API } from './config'
export function Screen() {
  return <Text>{API}</Text>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      // `{API}` is read, and nothing declares it natively: the file is refused with that reason.
      expect(built.code['Screen.tsx']![target]).toBe('')
      expect(built.warnings['Screen.tsx']![target].some((w) => w.startsWith("`API` is imported from './config', which the native build does not compile"))).toBe(true)
    }
  })
})

const SHARED_STORE = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { Text } from '@pyreon/primitives'

export const useAuth = defineStore('auth', () => {
  const token = signal('')
  const signIn = (t: string) => token.set(t)
  return { token, signIn }
})

export function Hello() {
  return <Text>{useAuth().store.token()}</Text>
}
`

// A zero-argument call of a sibling's function or closure const keeps its call: `label()` was emitted as the bare
// closure `label` (`stamp() + label` — a String plus a closure, which compiles on neither target), as it was for a
// same-file closure const too. A call of a module closure is a call on both targets.
describe('zero-argument calls of an imported (or same-file) function and closure const', () => {
  it('lower with their call, and the project compiles as one module', () => {
    const built = build({
      'Util.tsx': `export function useNow(): number {
  return Date.now()
}
export function stamp(): string {
  return 'at'
}
export const label = (): string => 'L'
`,
      'App.tsx': `import { Button, Stack, Text } from '@pyreon/primitives'
import { label, stamp, useNow } from './Util'

const local = (): string => 'here'

export function App() {
  return (
    <Stack>
      <Text>{String(useNow())}</Text>
      <Text>{stamp() + label() + local()}</Text>
      <Button onPress={() => console.log(useNow(), label())}>go</Button>
    </Stack>
  )
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built.warnings['App.tsx']![target]).toEqual([])
      expect(built.code['App.tsx']![target]).toContain('stamp() + label() + local()')
    }
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)

  // #4990, same file: a typed arrow const that calls another arrow const, called in JSX. Main emitted `f + "!"` and
  // `"a" + n` (the closures, not their results) and the module compiled on neither target, with no warning.
  it('#4990: a same-file closure const calling another closure const keeps both calls', () => {
    const built = build({
      'App.tsx': `import { Text } from '@pyreon/primitives'
const n = (): string => 'n'
const f = (): string => 'a' + n()
export function App() {
  return <Text>{f() + '!'}</Text>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built.warnings['App.tsx']![target]).toEqual([])
      expect(built.code['App.tsx']![target]).toContain('"a" + n()')
      expect(built.code['App.tsx']![target]).toContain('f() + "!"')
    }
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)
})

// Review of #4994 (5a): a hook from a `.ts` module that reads `LIMIT` from `config.tsx` brings that import into the
// file it is inlined into. Visibility and typing were read from the ORIGINAL imports, so `LIMIT` stayed private (and
// untyped, `Any`) and the build failed with no warning. Both now read the file as hook inlining leaves it.
describe('an export reached through an inlined hook from another module', () => {
  it('is module-visible and typed in the file the hook is inlined into, compiled as one module', () => {
    const built = build({
      'config.tsx': `export const LIMIT = 3\n`,
      'hooks.ts': `import { signal } from '@pyreon/reactivity'
import { LIMIT } from './config'
export function useLimited() {
  const n = signal(LIMIT)
  return n
}
`,
      'App.tsx': `import { Text } from '@pyreon/primitives'
import { useLimited } from './hooks'
export function App() {
  const n = useLimited()
  return <Text>{String(n())}</Text>
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built.warnings['App.tsx']![target]).toEqual([])
    expect(built.code['config.tsx']!.swift).toMatch(/^let LIMIT/m)
    expect(built.code['App.tsx']!.swift).toContain('@State private var n: Int = LIMIT')
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)
})

describe('#4953: a store defined in another file', () => {
  it('lowers to the declaring file’s singleton in a component and inside a bearer token closure', () => {
    const built = build({
      'Shared.tsx': SHARED_STORE,
      'App.tsx': `import { createHttp } from '@pyreon/http'
import { bearer } from '@pyreon/http/middleware'
import { useQuery } from '@pyreon/query'
import { Button, Stack, Text } from '@pyreon/primitives'
import { useAuth } from './Shared'

type Me = { name: string }

const api = createHttp({ baseUrl: 'https://api.example.com', use: [bearer(() => useAuth().store.token())] })
const getMe = api.endpoint('GET /v1/me')

export function App() {
  const me = useQuery<Me>(() => getMe.query())
  return (
    <Stack>
      <Text>{me.data()?.name ?? ''}</Text>
      <Text>{useAuth().store.token()}</Text>
      <Button onPress={() => useAuth().store.token.set('t')}>set</Button>
      <Button onPress={() => useAuth().store.signIn('u')}>sign in</Button>
    </Stack>
  )
}
`,
    })
    for (const target of ['swift', 'kotlin'] as const) expect(built.warnings['App.tsx']![target]).toEqual([])
    const swift = built.code['App.tsx']!.swift
    expect(swift).toContain('token: { PyreonStore_auth.shared.token }')
    expect(swift).toContain('Text(verbatim: "\\(PyreonStore_auth.shared.token)")')
    expect(built.code['App.tsx']!.kotlin).toContain('token = { PyreonStore_auth.token }')
    // Declared once, by the file that defines it.
    expect(swift).not.toContain('class PyreonStore_auth')
    expect(built.code['App.tsx']!.kotlin).not.toContain('object PyreonStore_auth')
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)
})

describe('a component that another file makes with a factory', () => {
  const FACTORIES = {
    '@pyreon/attrs': `import { attrs } from '@pyreon/attrs'\nexport const Panel = attrs({ name: 'Panel', component: Stack }).attrs({ gap: 8 })`,
    '@pyreon/styler': `import { styled } from '@pyreon/styler'\nexport const Panel = styled(Stack)\`background: #ffffff;\``,
    '@pyreon/rocketstyle': `import { rocketstyle } from '@pyreon/rocketstyle'\nexport const Panel = rocketstyle()({ name: 'Panel', component: Stack }).theme({ backgroundColor: '#ffffff' })`,
  }
  const app = (view: string): string => `import { Stack, Text, Web } from '@pyreon/primitives'\nimport { Panel } from './ui'\nexport function App() { return ${view} }\n`

  it.each(Object.entries(FACTORIES))('%s: the build stops with the place of the import and what to write', (factory, made) => {
    const ui = `import { Stack } from '@pyreon/primitives'\n${made}\n`
    const { warnings } = build({ 'ui.tsx': ui, 'App.tsx': app('<Panel><Text>a</Text></Panel>') })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(warnings['App.tsx']![target]).toEqual([expect.stringContaining(`[2:10] \`Panel\` is imported from './ui', which makes it with ${factory}. Native code has such a component only in that file.`)])
    }
  })

  it('the message has the name of the author where native code has another one', () => {
    const { warnings } = build({
      'ui.tsx': `import { Stack } from '@pyreon/primitives'\n${FACTORIES['@pyreon/attrs'].replaceAll('Panel', 'Button')}\n`,
      'App.tsx': app('<Panel><Text>a</Text></Panel>').replaceAll('Panel', 'Button'),
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(warnings['App.tsx']![target].join('\n')).toContain('`export function Wrapped(props: { children?: VNodeChild }) { return <Button>{props.children}</Button> }`')
      expect(warnings['App.tsx']![target].join('\n')).not.toContain('Button_')
    }
  })

  it('builds where the file that makes it exports a component that renders it, or where only the web build reads it', () => {
    const ui = `import type { VNodeChild } from '@pyreon/core'\nimport { Stack } from '@pyreon/primitives'\n${FACTORIES['@pyreon/attrs']}\nexport function PanelBox(props: { children?: VNodeChild }) { return <Panel>{props.children}</Panel> }\n`
    const built = build({
      'ui.tsx': ui,
      'App.tsx': app('<PanelBox><Text>a</Text></PanelBox>').replace('{ Panel }', '{ PanelBox }'),
      'OnWeb.tsx': app('<Stack><Text>a</Text><Web><Panel /></Web></Stack>').replace('App()', 'OnWeb()'),
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built.code['App.tsx']![target]).toContain('PanelBox')
      expect(built.warnings['App.tsx']![target]).toEqual([])
      expect(built.code['OnWeb.tsx']![target]).not.toContain('Panel')
    }
    expectModuleCompiles(built)
  }, TOOLCHAIN_TIMEOUT)
})

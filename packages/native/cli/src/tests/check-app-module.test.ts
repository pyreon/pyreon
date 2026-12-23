// `check --typecheck` over an app compiles the app's Swift MODULE: every file's emit, the base runtime and router,
// and every installed package's co-located Swift, in one compile against the iOS simulator SDK — what the Xcode
// build compiles.
//
// #4944: `useFetch` lowers to `PyreonFetch`, which ships co-located in `@pyreon/hooks`; the per-file typecheck saw
// only the base helpers and failed with "cannot find 'PyreonFetch' in scope", so `--typecheck` could not gate an app
// that fetches. #4949: a type is declared once, by the file that declares it, so a per-file check of the file that
// uses it cannot find it. The duplicate-declaration warning (a `.ts` types module imported by two files) needs no SDK.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompiler } from '@pyreon/native-compiler'
import { isSwiftUIAvailable } from '@pyreon/native-compiler/validators'
import { check } from '../check'
import { discoverPlugins } from '../discover-plugins'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const root = mkdtempSync(join(tmpdir(), 'pyreon-check-app-module-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** The installed packages, linked from the workspace as an app's `node_modules` would hold them. */
const PACKAGES: Record<string, string> = {
  '@pyreon/core': 'packages/core/core',
  '@pyreon/reactivity': 'packages/core/reactivity',
  '@pyreon/primitives': 'packages/core/primitives',
  '@pyreon/hooks': 'packages/fundamentals/hooks',
  '@pyreon/native-runtime-swift': 'packages/native/runtime-swift',
  '@pyreon/native-router-swift': 'packages/native/router-swift',
}

let seq = 0

interface AppShape {
  /** Declared packages to leave out of the app entirely. */
  omit?: string[]
  /** Packages installed (linked into `node_modules`) because a declared one depends on them, but not declared. */
  installed?: Record<string, string>
}

/** An app with the workspace packages linked in; `runtime: false` leaves the Swift runtime out (hand-wired apps). */
function app(files: Record<string, string>, runtime = true, shape: AppShape = {}): string {
  const dir = join(root, `app${seq++}`)
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'node_modules', '@pyreon'), { recursive: true })
  const linked = Object.entries(PACKAGES).filter(([n]) => (runtime || !n.startsWith('@pyreon/native-')) && !shape.omit?.includes(n))
  for (const [name, path] of [...linked, ...Object.entries(shape.installed ?? {})]) symlinkSync(join(REPO, path), join(dir, 'node_modules', name))
  const deps = Object.fromEntries(linked.map(([n]) => [n, '*']))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', private: true, type: 'module', dependencies: deps }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'src', name), text)

  return dir
}

async function checkApp(dir: string, typecheck: boolean, source = 'src'): Promise<ReturnType<typeof check>> {
  const compiler = createCompiler({ discovered: (await discoverPlugins(dir)).map((d) => d.plugin) })
  return check({ source: join(dir, source), targets: ['swift', 'kotlin'], typecheck, compiler })
}

const FETCH = `import { useFetch } from '@pyreon/hooks'
import { Stack, Text } from '@pyreon/primitives'

type Item = { name: string }
type Items = { items: Item[] }

const URL_ = 'https://example.com/items.json'

export function App() {
  const items = useFetch<Items>(URL_)
  return (
    <Stack>
      <Text>{() => \`\${items.data()?.items.length ?? 0} items\`}</Text>
    </Stack>
  )
}
`

// `<WebView>`, `<Video>` and `<Audio>` lower to hosts `@pyreon/primitives` ships use-gated (`swiftOptIn`), #5174.
const MEDIA = `import { Audio, Stack, Video, WebView } from '@pyreon/primitives'

export function App() {
  return (
    <Stack>
      <WebView src="https://example.com" />
      <Video src="https://example.com/a.mp4" />
      <Audio src="https://example.com/a.mp3" />
    </Stack>
  )
}
`

// `useSecureStorage` is exported by `@pyreon/hooks`; its runtime `PyreonSecureStorage` ships in `@pyreon/storage`, which
// installing hooks installs and the app does not declare.
const SECRET = `import { useSecureStorage } from '@pyreon/hooks'
import { Stack, Text } from '@pyreon/primitives'

export function App() {
  const secrets = useSecureStorage()
  return (
    <Stack>
      <Text>{secrets.read('k') ?? 'none'}</Text>
    </Stack>
  )
}
`

describe('check --typecheck compiles the app module', () => {
  it.skipIf(!isSwiftUIAvailable())('WebView, Video and Audio typecheck in an app that declares only @pyreon/primitives (#5174)', async () => {
    const res = await checkApp(app({ 'App.tsx': MEDIA }, true, { omit: ['@pyreon/hooks'] }), true)
    expect(res.findings).toEqual([])
    expect(res.errorCount).toBe(0)
  }, 300_000)

  it.skipIf(!isSwiftUIAvailable())('a runtime a declared library brings (hooks → storage) is in the typechecked module, as in wire', async () => {
    const res = await checkApp(app({ 'App.tsx': SECRET }, true, { installed: { '@pyreon/storage': 'packages/fundamentals/storage' } }), true)
    expect(res.findings).toEqual([])
    expect(res.errorCount).toBe(0)
  }, 300_000)

  it.skipIf(!isSwiftUIAvailable())('a co-located capability (useFetch → PyreonFetch) typechecks (#4944)', async () => {
    const res = await checkApp(app({ 'App.tsx': FETCH }), true)
    expect(res.findings).toEqual([])
    expect(res.errorCount).toBe(0)
  }, 300_000)

  it.skipIf(!isSwiftUIAvailable())('a type declared by a sibling file typechecks in the file that uses it (#4949)', async () => {
    const res = await checkApp(
      app({
        'Shared.tsx': `import { Text } from '@pyreon/primitives'
export type Item = { id: string; name: string }
export function ItemRow(props: { item: Item }) { return <Text>{props.item.name}</Text> }
`,
        'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import type { Item } from './Shared'
const first = (items: Item[]): string => (items.length > 0 ? items[0].name : '')
export function App() { return <Stack><Text>{first([])}</Text></Stack> }
`,
      }),
      true,
    )
    expect(res.findings).toEqual([])
  }, 300_000)

  it.skipIf(!isSwiftUIAvailable())('a real type error is still reported, on the file it is in', async () => {
    const res = await checkApp(
      app({
        'App.tsx': FETCH,
        'Bad.tsx': `import { Stack, Text } from '@pyreon/primitives'
export type Mode = 'on' | 'off'
const costs: Record<Mode, number> = { on: 1, off: 2 }
export function Bad() {
  const m: Mode = 'off'
  return <Stack><Text>{String(costs[m])}</Text></Stack>
}
`,
      }),
      true,
    )
    const errors = res.findings.filter((f) => f.kind === 'typecheck-error')
    expect(errors.map((f) => f.file.split('/').pop())).toEqual(['Bad.tsx'])
    // #4989 made the previous fixture (`show(m)` with `const m: Mode = 'off'`) compile, so it is no longer an error.
    // `Record<Mode, number>` on Swift is a documented gap that fails on main and after #4989 alike (its literal is `[Any]`).
    expect(errors[0]!.message).toContain("cannot convert value of type '[Any]'")
  }, 300_000)

  const use = (name: string): string => `import { Text } from '@pyreon/primitives'
import type { Item } from './types'
const f${name} = (x: Item): string => x.id
export function ${name}() { return <Text>{f${name}({ id: 'a' })}</Text> }
`
  const SHARED = {
    'Shared.tsx': `import { Text } from '@pyreon/primitives'
export type Item = { id: string; name: string }
export function ItemRow(props: { item: Item }) { return <Text>{props.item.name}</Text> }
`,
    'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import type { Item } from './Shared'
const first = (items: Item[]): string => (items.length > 0 ? items[0].name : '')
export function App() { return <Stack><Text>{first([])}</Text></Stack> }
`,
  }

  it('a `.ts` types module imported by two files is declared once: no duplicate, and it typechecks', async () => {
    const res = await checkApp(app({ 'types.ts': 'export type Item = { id: string }\n', 'A.tsx': use('A'), 'B.tsx': use('B') }), isSwiftUIAvailable())
    expect(res.findings).toEqual([])
  }, 300_000)

  it('names two files that each declare their OWN type of one name, with advice for that case', async () => {
    const own = (name: string): string => `import { Text } from '@pyreon/primitives'
type Row = { id: string }
const g${name} = (r: Row): string => r.id
export function ${name}() { return <Text>{g${name}({ id: 'a' })}</Text> }
`
    const res = await checkApp(app({ 'A.tsx': own('A'), 'B.tsx': own('B') }), false)
    const w = res.findings.filter((f) => f.kind === 'warning').map((f) => `${f.target}: ${f.message}`)
    expect(w).toHaveLength(2)
    for (const target of ['swift', 'kotlin']) {
      const m = w.find((x) => x.startsWith(`${target}: \`Row\` is declared by 2 files`))
      expect(m).toContain('Each of these files declares its own type of that name')
      expect(m).not.toContain('does not compile')
    }
  })

  it.skipIf(!isSwiftUIAvailable())('a single-file check (--source=src/App.tsx --typecheck) declares the types it imports', async () => {
    const res = await checkApp(app(SHARED), true, 'src/App.tsx')
    expect(res.findings).toEqual([])
  }, 300_000)

  it.skipIf(!isSwiftUIAvailable())('the file-by-file typecheck (no runtime installed) declares the types each file imports', async () => {
    const res = await checkApp(app(SHARED, false), true)
    expect(res.findings.filter((f) => f.kind === 'typecheck-error')).toEqual([])
  }, 300_000)
})

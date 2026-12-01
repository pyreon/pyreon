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
import { createCompiler, isSwiftUIAvailable } from '@pyreon/native-compiler'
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

function app(files: Record<string, string>): string {
  const dir = join(root, `app${seq++}`)
  mkdirSync(join(dir, 'src'), { recursive: true })
  mkdirSync(join(dir, 'node_modules', '@pyreon'), { recursive: true })
  for (const [name, path] of Object.entries(PACKAGES)) symlinkSync(join(REPO, path), join(dir, 'node_modules', name))
  const deps = Object.fromEntries(Object.keys(PACKAGES).map((n) => [n, '*']))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', private: true, type: 'module', dependencies: deps }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'src', name), text)

  return dir
}

async function checkApp(dir: string, typecheck: boolean): Promise<ReturnType<typeof check>> {
  const compiler = createCompiler({ discovered: (await discoverPlugins(dir)).map((d) => d.plugin) })
  return check({ source: join(dir, 'src'), targets: ['swift', 'kotlin'], typecheck, compiler })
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

describe('check --typecheck compiles the app module', () => {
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
const show = (m: Mode): string => (m === 'on' ? 'yes' : 'no')
export function Bad() {
  const m: Mode = 'off'
  return <Stack><Text>{show(m)}</Text></Stack>
}
`,
      }),
      true,
    )
    const errors = res.findings.filter((f) => f.kind === 'typecheck-error')
    expect(errors.map((f) => f.file.split('/').pop())).toEqual(['Bad.tsx'])
    expect(errors[0]!.message).toContain("cannot convert value of type 'String' to expected argument type 'Mode'")
  }, 300_000)

  it('names a type two files declare (a `.ts` types module imported twice)', async () => {
    const use = (name: string): string => `import { Text } from '@pyreon/primitives'
import type { Item } from './types'
const f = (x: Item): string => x.id
export function ${name}() { return <Text>{f({ id: 'a' })}</Text> }
`
    const res = await checkApp(app({ 'types.ts': 'export type Item = { id: string }\n', 'A.tsx': use('A'), 'B.tsx': use('B') }), false)
    const w = res.findings.filter((f) => f.kind === 'warning').map((f) => `${f.target}: ${f.message}`)
    expect(w).toHaveLength(2)
    for (const target of ['swift', 'kotlin']) {
      expect(w.some((m) => m.startsWith(`${target}: \`Item\` is declared by 2 files`))).toBe(true)
    }
  })
})

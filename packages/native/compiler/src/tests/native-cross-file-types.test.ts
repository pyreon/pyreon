// #4949: a type one source file imports from another was COPIED into the importer's output, so both files declared
// it — in one Swift module / one Kotlin package that is "invalid redeclaration of 'Item'" / "Redeclaration". A type
// from a compiled sibling (`.tsx`) now types the importer (its fields are known) but is declared once, by the file
// that declares it. Covered with it: interfaces, string unions, TS enums, re-exports through a barrel, a type the
// imported type names in turn, an import cycle, the same type imported by two files, a render callback's untyped
// parameters on a sibling's component, an import under another name, and a `.ts` types module (still declared by its one
// importer). Every project is compiled as ONE module on both toolchains, as an app builds it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-types-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

/**
 * Write a project and compile its `.tsx` files for `target`, each from its own path. `build` is the set of files this
 * build compiles (`EmitOptions.compiledModules`, default: every `.tsx`); only those are compiled and returned.
 */
function compile(
  files: Record<string, string>,
  target: 'swift' | 'kotlin',
  build?: readonly string[],
): { file: string; code: string; warnings: string[] }[] {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const compiled = (build ?? Object.keys(files).filter((f) => f.endsWith('.tsx'))).slice().sort()
  const compiledModules = compiled.map((f) => join(dir, f))

  return compiled.map((f) => {
      const r = transform(files[f]!, { target, filename: join(dir, f), compiledModules })
      return { file: f, code: r.code, warnings: r.warnings }
    })
}

const declares = (code: string, name: string): boolean =>
  new RegExp(`^(?:struct|enum|data class|enum class) ${name}\\b`, 'm').test(code)

async function compilesTogether(files: Record<string, string>): Promise<void> {
  const swift = compile(files, 'swift')
  const kotlin = compile(files, 'kotlin')
  expect(swift.flatMap((o) => o.warnings)).toEqual([])
  expect(kotlin.flatMap((o) => o.warnings)).toEqual([])
  const s = validateSwiftFilesWithStubs(swift.map((o) => o.code))
  expect(s.ok ? [] : [s.error]).toEqual([])
  const k = await validateKotlinFiles(kotlin.map((o) => o.code))
  expect(k.ok ? [] : [k.error]).toEqual([])
}

const ISSUE = {
  'Shared.tsx': `import { Text } from '@pyreon/primitives'

export type Item = { id: string; name: string }

export function ItemRow(props: { item: Item }) {
  return <Text>{props.item.name}</Text>
}
`,
  'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import type { Item } from './Shared'

const first = (items: Item[]): string => (items.length > 0 ? items[0].name : '')

export function App() {
  return (
    <Stack>
      <Text>{first([])}</Text>
    </Stack>
  )
}
`,
}

describe('a type imported from a sibling source file (#4949)', () => {
  it('is declared once, by the file that declares it', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const [app, shared] = compile(ISSUE, target)
      expect(declares(shared!.code, 'Item'), target).toBe(true)
      expect(declares(app!.code, 'Item'), target).toBe(false)
    }
  })

  it('the issue project compiles as one module on both targets', async () => {
    await compilesTogether(ISSUE)
  })

  it('interfaces, unions, TS enums, a barrel re-export, a named type in turn, a cycle and two importers', async () => {
    await compilesTogether({
      'Shared.tsx': `import { Text } from '@pyreon/primitives'
import type { Tag } from './Tags'
type Double = number
export type Item = { id: string; name: string; score: Double; tag: Tag }
export interface Box { label: string; items: Item[] }
export type Filter = 'all' | 'done'
export enum Kind { A = 'a', B = 'b' }
export function ItemRow(props: { item: Item }) { return <Text>{props.item.name}</Text> }
`,
      'Tags.tsx': `import { Text } from '@pyreon/primitives'
import type { Filter } from './Shared'
export type Tag = { name: string; filter: Filter }
export function TagView(props: { tag: Tag }) { return <Text>{props.tag.name}</Text> }
`,
      'index.ts': `export type { Box } from './Shared'
export * from './Tags'
`,
      'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import { Kind, type Item } from './Shared'
import type { Box, Tag } from './index'
const best = (items: Item[]): string => {
  const sorted = items.filter((x) => x.score > 0).sort((a, b) => a.score - b.score)
  return sorted.length > 0 ? sorted[0].name + sorted[0].tag.name : ''
}
const label = (b: Box, t: Tag): string => b.label + (t.filter === 'all' ? 'a' : 'd') + t.name
const kindName = (k: Kind): string => (k === Kind.B ? 'B' : 'A')
export function App() {
  return (
    <Stack>
      <Text>{best([])}</Text>
      <Text>{label({ label: 'b', items: [{ id: 'i', name: 'n', score: 1.5, tag: { name: 't', filter: 'all' } }] }, { name: 't', filter: 'done' })}</Text>
      <Text>{kindName(Kind.A)}</Text>
    </Stack>
  )
}
`,
      'Other.tsx': `import { Text } from '@pyreon/primitives'
import { type Item } from './Shared'
const count = (xs: Item[]): number => xs.length
export function Other() { return <Text>{String(count([]))}</Text> }
`,
    })
  })

  it("types a render callback's parameters from a sibling component's declaration", async () => {
    const files = {
      'Data.tsx': `import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Stack } from '@pyreon/primitives'
type Double = number
type Item = { id: string; score: Double }
export function Items(props: { children: (items: Item[]) => VNodeChild }) {
  const list = signal<Item[]>([{ id: 'a', score: 2.5 }])
  return <Stack>{props.children(list())}</Stack>
}
`,
      'App.tsx': `import { For } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
import { Items } from './Data'
export function App() {
  return (
    <Stack>
      <Items>
        {(items) => (
          <For each={items.filter((x) => x.score > 0).sort((a, b) => a.score - b.score)} by={(x) => x.id}>
            {(x) => <Text>{x.id}</Text>}
          </For>
        )}
      </Items>
    </Stack>
  )
}
`,
    }
    // Untyped, Kotlin sorted a Double field with `Comparator { a, b -> a.score - b.score }`, which does not compile.
    const app = compile(files, 'kotlin').find((o) => o.file === 'App.tsx')!
    expect(app.code).toContain('(a.score - b.score).compareTo(0.0)')
    await compilesTogether(files)
  })

  it('a type imported under another name is the type', async () => {
    const files = { ...ISSUE, 'App.tsx': ISSUE['App.tsx'].replace('import type { Item }', 'import type { Item as Row }').replace('items: Item[]', 'items: Row[]') }
    for (const target of ['swift', 'kotlin'] as const) expect(compile(files, target), target).toEqual(compile(ISSUE, target))
    await compilesTogether(files)
  })

  it('still declares a type from a module the build does not compile (a `.ts` file)', () => {
    const files = {
      'types.ts': 'export type Item = { id: string }\n',
      'App.tsx': `import { Text } from '@pyreon/primitives'
import type { Item } from './types'
const f = (x: Item): string => x.id
export function App() { return <Text>{f({ id: 'a' })}</Text> }
`,
    }
    for (const target of ['swift', 'kotlin'] as const) expect(declares(compile(files, target)[0]!.code, 'Item'), target).toBe(true)
  })
})

// Review of #4967: who declares a copied type is decided by what the BUILD compiles, not by the home file's name.
describe('a cross-file type is declared exactly once per build (#4949 review)', () => {
  const MODELS = 'export type Item = { id: string; name: string }\n'
  const app = (spec: string, name = 'App'): string => `import { Text } from '@pyreon/primitives'
import type { Item } from '${spec}'
const first${name} = (items: Item[]): string => (items.length > 0 ? items[0].name : '')
export function ${name}() { return <Text>{first${name}([])}</Text> }
`

  it('a `.tsx` home OUTSIDE the build (`../shared/Models.tsx`) is declared by the importer, and compiles alone', async () => {
    const files = { 'shared/Models.tsx': MODELS, 'src/App.tsx': app('../shared/Models') }
    const swift = compile(files, 'swift', ['src/App.tsx'])
    const kotlin = compile(files, 'kotlin', ['src/App.tsx'])
    expect(declares(swift[0]!.code, 'Item')).toBe(true)
    expect(declares(kotlin[0]!.code, 'Item')).toBe(true)
    const s = validateSwiftFilesWithStubs(swift.map((o) => o.code))
    expect(s.ok ? [] : [s.error]).toEqual([])
    const k = await validateKotlinFiles(kotlin.map((o) => o.code))
    expect(k.ok ? [] : [k.error]).toEqual([])
  })

  it('a home INSIDE the build declares it; the importer only uses it', () => {
    const files = { 'shared/Models.tsx': MODELS, 'src/App.tsx': app('../shared/Models') }
    const [models, appOut] = compile(files, 'swift', ['shared/Models.tsx', 'src/App.tsx'])
    expect(declares(models!.code, 'Item')).toBe(true)
    expect(declares(appOut!.code, 'Item')).toBe(false)
  })

  it('an outside type imported by two compiled files is declared by ONE of them; the pair compiles as one module', async () => {
    const files = { 'types.ts': MODELS, 'A.tsx': app('./types', 'A'), 'B.tsx': app('./types', 'B') }
    for (const target of ['swift', 'kotlin'] as const) {
      const out = compile(files, target)
      expect(out.filter((o) => declares(o.code, 'Item')).map((o) => o.file), target).toEqual(['A.tsx'])
    }
    await compilesTogether(files)
  })

  it('a file compiled on its own (no input set) declares what it imports, as before', () => {
    const files = { 'Shared.tsx': MODELS, 'App.tsx': app('./Shared') }
    const dir = join(root, `p${seq++}`)
    mkdirSync(dir, { recursive: true })
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    for (const target of ['swift', 'kotlin'] as const) {
      expect(declares(transform(files['App.tsx'], { target, filename: join(dir, 'App.tsx') }).code, 'Item'), target).toBe(true)
    }
  })
})

// Review of the consolidation: #4967 chose ONE owner per imported MODULE, so when `A` imported the type `Tag` and `Z`
// the type `Item` of one shared `models.ts`, `A` (the module's owner) declared only `Tag` and nothing declared `Item`
// (`cannot find type 'Item'`, no warning; main compiled it). Ownership is per TYPE now: the first compiled file, in
// case-insensitive POSIX path order, whose own compile copies that very type in.
describe('an outside type is owned per TYPE, deterministically (#4949, consolidation)', () => {
  const MODELS = 'export type Tag = { label: string }\nexport type Item = { id: string; name: string }\n'
  const uses = (type: 'Tag' | 'Item', name: string, spec = './models'): string => `import { Text } from '@pyreon/primitives'
import type { ${type} } from '${spec}'
const pick${name} = (xs: ${type}[]): number => xs.length
export function ${name}() { return <Text>{String(pick${name}([]))}</Text> }
`
  const owners = (out: { file: string; code: string }[], type: string): string[] => out.filter((o) => declares(o.code, type)).map((o) => o.file)

  it('two files importing DIFFERENT types of one module each declare their own; the pair compiles as one module', async () => {
    const files = { 'models.ts': MODELS, 'A.tsx': uses('Tag', 'A'), 'Z.tsx': uses('Item', 'Z') }
    for (const target of ['swift', 'kotlin'] as const) {
      const out = compile(files, target)
      expect(owners(out, 'Tag'), target).toEqual(['A.tsx'])
      expect(owners(out, 'Item'), target).toEqual(['Z.tsx'])
    }
    await compilesTogether(files)
  })

  it('the owner is the first file that copies the type, not the first that imports the module', async () => {
    const files = { 'models.ts': MODELS, 'A.tsx': uses('Tag', 'A'), 'M.tsx': uses('Item', 'M'), 'Z.tsx': uses('Item', 'Z') }
    for (const target of ['swift', 'kotlin'] as const) {
      const out = compile(files, target)
      expect(owners(out, 'Tag'), target).toEqual(['A.tsx'])
      expect(owners(out, 'Item'), target).toEqual(['M.tsx'])
    }
    await compilesTogether(files)
  })

  it('the ranking is case-insensitive, so it is the same on every filesystem', () => {
    // A byte-order sort puts `B.tsx` before `a.tsx`; the build ranks `a.tsx` first everywhere.
    const files = { 'models.ts': MODELS, 'B.tsx': uses('Item', 'B'), 'a.tsx': uses('Item', 'Ay') }
    for (const target of ['swift', 'kotlin'] as const) expect(owners(compile(files, target), 'Item'), target).toEqual(['a.tsx'])
  })

  it('separate one-file builds (each its own input set) never leave a type undeclared', () => {
    const files = { 'models.ts': MODELS, 'A.tsx': uses('Tag', 'A'), 'Z.tsx': uses('Item', 'Z') }
    for (const target of ['swift', 'kotlin'] as const) {
      const a = compile(files, target, ['A.tsx'])
      const z = compile(files, target, ['Z.tsx'])
      expect(owners(a, 'Tag'), target).toEqual(['A.tsx'])
      expect(owners(z, 'Item'), target).toEqual(['Z.tsx'])
    }
  })
})

// Review of #4994: which compiled file declares an outside type is read by running the pass over the other files once
// per build (memoized). That run must not depend on WHICH file asked first (its imported-items context is the
// sibling's own), so the build's output is the same in any compile order.
describe('the build output does not depend on the order files are compiled in', () => {
  it('three orders of one project emit identical code per file', () => {
    const files = {
      'models.ts': 'export type Tag = { label: string }\nexport type Item = { id: string; name: string }\n',
      'Store.tsx': "import { signal } from '@pyreon/reactivity'\nimport { defineStore } from '@pyreon/store'\nexport const useAuth = defineStore('auth', () => {\n  const token = signal('')\n  return { token }\n})\n",
      'A.tsx': "import { Text } from '@pyreon/primitives'\nimport type { Tag } from './models'\nimport { useAuth } from './Store'\nconst t = (xs: Tag[]): number => xs.length\nexport function A() { return <Text>{useAuth().store.token() + String(t([]))}</Text> }\n",
      'M.tsx': "import { Text } from '@pyreon/primitives'\nimport type { Item, Tag } from './models'\nconst m = (xs: Item[], ys: Tag[]): number => xs.length + ys.length\nexport function M() { return <Text>{String(m([], []))}</Text> }\n",
      'Z.tsx': "import { Text } from '@pyreon/primitives'\nimport type { Item } from './models'\nconst z = (xs: Item[]): number => xs.length\nexport function Z() { return <Text>{String(z([]))}</Text> }\n",
    }
    const dir = join(root, `p${seq++}`)
    for (const [name, text] of Object.entries(files)) writeFileSync(join(mkdirSync(dir, { recursive: true }) ?? dir, name), text)
    const tsx = Object.keys(files).filter((f) => f.endsWith('.tsx'))
    const compiledModules = tsx.map((f) => join(dir, f))
    for (const target of ['swift', 'kotlin'] as const) {
      const runs = [tsx, [...tsx].reverse(), ['M.tsx', 'Z.tsx', 'Store.tsx', 'A.tsx']].map((order) => {
        const moduleIndex = createModuleIndex({ compiledModules })
        const out: Record<string, string> = {}
        for (const f of order) out[f] = transform(files[f as keyof typeof files], { target, filename: join(dir, f), moduleIndex }).code

        return out
      })
      expect(runs[1], target).toEqual(runs[0])
      expect(runs[2], target).toEqual(runs[0])
    }
  })
})

describe('a store of another file brings the types of its signals', () => {
  const STORE = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
type Mode = 'light' | 'dark'
interface Row { id: string; size: number }
export const useView = defineStore('view', () => {
  const mode = signal<Mode>('light')
  const last = signal<Mode | null>(null)
  const rows = signal<Row[]>([])
  return { mode, last, rows }
})
`
  const APP = `import { Button, Stack, Text } from '@pyreon/primitives'
import { useView } from './Store'
export function App() {
  const view = useView()
  const toggle = () => { view.store.mode.update((mode) => (mode === 'dark' ? 'light' : 'dark')) }
  const reset = () => { view.store.mode.set('light'); view.store.last.set('dark'); view.store.rows.set([{ id: 'a', size: 1 }]) }
  return (
    <Stack>
      <Text>{view.store.mode() === 'dark' ? 'D' : 'L'}</Text>
      <Button onPress={toggle}>toggle</Button>
      <Button onPress={reset}>reset</Button>
    </Stack>
  )
}
`
  const FILES = { 'Store.tsx': STORE, 'App.tsx': APP }

  it('a component sets and compares them without an import of the types', () => {
    const app = (target: 'swift' | 'kotlin'): string => compile(FILES, target).find(({ file }) => file === 'App.tsx')!.code
    expect(app('kotlin')).toContain('PyreonStore_view.mode = Mode.light')
    expect(app('kotlin')).toContain('PyreonStore_view.mode == Mode.dark')
    expect(app('kotlin')).toContain('listOf(Row(id = "a", size = 1L))')
    expect(app('swift')).toContain('PyreonStore_view.shared.mode = .light')
    expect(app('swift')).toContain('PyreonStore_view.shared.mode == .dark')
    expect(app('swift')).toContain('[Row(id: "a", size: 1)]')
    for (const target of ['swift', 'kotlin'] as const) for (const name of ['Mode', 'Row']) expect(declares(app(target), name)).toBe(false)
  })

  it('both files build together', () => compilesTogether(FILES), 180_000)
})

// #4949: a type one source file imports from another was COPIED into the importer's output, so both files declared
// it — in one Swift module / one Kotlin package that is "invalid redeclaration of 'Item'" / "Redeclaration". A type
// from a compiled sibling (`.tsx`) now types the importer (its fields are known) but is declared once, by the file
// that declares it. Covered with it: interfaces, string unions, TS enums, re-exports through a barrel, a type the
// imported type names in turn, an import cycle, the same type imported by two files, a render callback's untyped
// parameters on a sibling's component, an aliased import (named), and a `.ts` types module (still declared by its one
// importer). Every project is compiled as ONE module on both toolchains, as an app builds it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-types-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

/** Write a project and compile every `.tsx` file of it for `target`, each from its own path. */
function compile(files: Record<string, string>, target: 'swift' | 'kotlin'): { file: string; code: string; warnings: string[] }[] {
  const dir = join(root, `p${seq++}`)
  mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)

  return Object.keys(files)
    .filter((f) => f.endsWith('.tsx'))
    .sort()
    .map((f) => {
      const r = transform(files[f]!, { target, filename: join(dir, f) })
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

  it('names an aliased type import instead of leaving the alias unresolved', () => {
    const [app] = compile(
      { ...ISSUE, 'App.tsx': ISSUE['App.tsx'].replace('import type { Item }', 'import type { Item as Row }').replace('items: Item[]', 'items: Row[]') },
      'swift',
    )
    expect(app!.warnings.join('\n')).toContain("The type `Item` is imported from './Shared' as `Row`")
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

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { asyncAccessorWarning, blockAccessorWarning } from '../block-accessor-lift'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * Review of #4950: the class is "an arrow that carries `stmts` reaching any reader that takes `body` from a
 * zero-parameter arrow". Every such reader now goes through ONE helper (`accessorBody`), which names an unlifted
 * block (and an `async` accessor) instead of reading the empty-literal sentinel; the lift itself refuses a block
 * that has a path returning nothing. Each shape the review found silent is checked on both targets, and the sources
 * are held to the one-helper rule so a new reader cannot bypass it.
 */
const wrap = (imports: string, body: string): string => `
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { ${imports} } from '@pyreon/primitives'
type Item = { id: string; day: string }
export function App() {
  const list = signal<Item[]>([])
  const d = signal('x')
  const v = signal('')
  return (
    <Stack>
      ${body}
    </Stack>
  )
}
`

const NAMED: readonly [string, string, string, string][] = [
  ['a bare `return;` path in `when`', 'Stack, Text', '<Show when={() => { if (list().length === 0) return; return true }}><Text>a</Text></Show>', blockAccessorWarning()],
  ['a path that returns nothing in `when`', 'Stack, Text', '<Show when={() => { if (list().length > 0) return true }}><Text>b</Text></Show>', blockAccessorWarning()],
  ['an `async` `each`', 'Stack, Text', '<For each={async () => { const k = list(); return k }} by={(x) => x.id}>{(x) => <Text>{x.id}</Text>}</For>', asyncAccessorWarning()],
  ['a text child returning JSX on one path', 'Stack, Text', "<Text>{() => { const c = list().length; if (c > 1) return <Text>big</Text>; return 'small' }}</Text>", blockAccessorWarning()],
  ['a `<Field kind="date" min>` block in a `<For>` row', 'Stack, Field', '<For each={list} by={(x) => x.id}>{(x) => <Field kind="date" value={v} min={() => { const m = x.day; return m }} />}</For>', blockAccessorWarning()],
  ['a block text child in a `<For>` row', 'Stack, Text', '<For each={list} by={(x) => x.id}>{(x) => <Text>{() => { const n = x.id.length; return `${n}` }}</Text>}</For>', blockAccessorWarning()],
]

describe('every reader of an accessor names a block it cannot lower', () => {
  for (const [what, imports, body, warning] of NAMED) {
    it(what, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(transform(wrap(imports, body), { target }).warnings, target).toContain(warning)
      }
    })
  }

  it('a `<WebView src>` block at the component level is lifted and compiles', async () => {
    const src = wrap('Stack, WebView', "<WebView grow src={() => { const b = 'https://example.com/'; return b + d() }} />")
    const swift = transform(src, { target: 'swift' })
    const kotlin = transform(src, { target: 'kotlin' })
    expect(swift.code).toContain('PyreonWebView(src: __pyAccessor0')
    expect(kotlin.code).toContain('PyreonWebView(src = __pyAccessor0')
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    const s = validateSwiftWithStubs(swift.code)
    expect(s.ok ? [] : [s.error]).toEqual([])
    const k = await validateKotlin(kotlin.code)
    expect(k.ok ? [] : [k.error]).toEqual([])
  })
})

describe('a lifted block over props recomputes on Android when a prop changes', () => {
  const SRC = `
import { For } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
type Item = { id: string; score: number }
export function List(props: { items: Item[]; min: number }) {
  return (
    <Stack>
      <For each={() => { const k = props.items.filter((x) => x.score > props.min); return k }} by={(x) => x.id}>
        {(x) => <Text>{x.id}</Text>}
      </For>
    </Stack>
  )
}
`
  it('keys the remember on the props the block reads, and compiles', async () => {
    const kotlin = transform(SRC, { target: 'kotlin' }).code
    expect(kotlin).toContain('val __pyAccessor0 by remember(items, min) { derivedStateOf {')
    const k = await validateKotlin(kotlin)
    expect(k.ok ? [] : [k.error]).toEqual([])
  })

  it('a user-written computed over a prop is keyed the same way', () => {
    const src = `
import { computed } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
export function Label(props: { name: string }) {
  const upper = computed(() => props.name.toUpperCase())
  return <Stack><Text>{upper()}</Text></Stack>
}
`
    expect(transform(src, { target: 'kotlin' }).code).toContain('val upper by remember(name) { derivedStateOf {')
  })
})

describe('no reader takes `.body` of a zero-parameter arrow itself', () => {
  it('every unwrap goes through accessorBody (block-accessor-lift.ts)', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..')
    // A zero-parameter test followed by a `.body` read, as a ternary or a return (`… params.length === 0 ? v.body`,
    // `… params.length === 0) return v.body`). A guard that also excludes `stmts` is a different, safe reader.
    const bypass = /params\.length === 0\s*(?:\?\s*\w+\.body|\)\s*return\s+\w+\.body)/
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && f !== 'block-accessor-lift.ts')
      .filter((f) => bypass.test(readFileSync(join(dir, f), 'utf8')))
    expect(offenders).toEqual([])
  })
})

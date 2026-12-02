import { describe, expect, it } from 'vitest'
import { blockAccessorWarning } from '../block-accessor-lift'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * #4950: a reactive accessor written with a BLOCK body — `each={() => { const kept = …; return kept }}` — reached
 * every accessor position as the parser's empty-literal sentinel, so it lowered to `""` on both targets with no
 * warning: `ForEach("", id: \.id)`, `items("", …)`, a `<Show>` that read `!("").isEmpty`, a text printing nothing.
 *
 * At the component's own JSX scope such a block is lifted into a synthetic `computed` (the multi-statement computed
 * lowering both targets already had); anywhere it cannot be lifted (inside a `<For>` row, where it may read the row
 * parameter) it is named, never emitted as `""` in silence. Every emit is compiled with swiftc and kotlinc.
 */
const SRC = `
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Stack, Text, Image } from '@pyreon/primitives'

type Item = { id: string; score: number }

export function App() {
  const list = signal<Item[]>([{ id: 'a', score: 2.5 }])
  return (
    <Stack>
      <For each={() => { const kept = list().filter((x) => x.score > 0); return kept }} by={(x) => x.id}>
        {(x) => <Text>{x.id}</Text>}
      </For>
      <For each={() => { const kept = list().filter((x) => x.score > 1); if (kept.length === 0) return list(); return kept }} by={(x) => x.id}>
        {(x) => { const label = x.id; return <Text>{label}</Text> }}
      </For>
      <Show when={() => { const n = list().length; return n > 0 }}>
        <Text>has items</Text>
      </Show>
      <Text>{() => { const n = list().length; return \`\${n} items\` }}</Text>
      <Text>{(() => { const n = list().length; return \`\${n} again\` })()}</Text>
      <Image src={() => { const base = 'https://example.com/'; return base + list().length }} />
    </Stack>
  )
}
`

describe('a block-bodied accessor (#4950)', () => {
  const swift = transform(SRC, { target: 'swift' })
  const kotlin = transform(SRC, { target: 'kotlin' })

  it('never lowers to the empty-string sentinel', () => {
    expect(swift.code).not.toContain('ForEach("",')
    expect(swift.code).not.toContain('("").isEmpty')
    expect(swift.code).not.toContain('"\\("")"')
    expect(kotlin.code).not.toContain('items("",')
    expect(kotlin.code).not.toContain('("").isNotEmpty()')
    expect(kotlin.code).not.toContain('"${""}"')
  })

  it('lifts each block into a component computed and reads it', () => {
    expect(swift.code).toContain('private var __pyAccessor0: [Item] {')
    expect(swift.code).toContain('ForEach(__pyAccessor0, id: \\.id)')
    expect(swift.code).toContain('if __pyAccessor2 {')
    expect(kotlin.code).toContain('val __pyAccessor0 by remember { derivedStateOf {')
    expect(kotlin.code).toContain('items(__pyAccessor0, key = { it.id })')
    expect(kotlin.code).toContain('if (__pyAccessor2) {')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it('the emitted Swift type-checks', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('the emitted Kotlin compiles', async () => {
    const r = await validateKotlin(kotlin.code)
    expect(r.ok ? [] : [r.error]).toEqual([])
  })

  it('names a block accessor it cannot lift (inside a <For> row) on both targets', () => {
    const src = `
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
type Row = { id: string; tags: string[] }
export function App() {
  const rows = signal<Row[]>([])
  return (
    <Stack>
      <For each={rows} by={(r) => r.id}>
        {(r) => <Text>{() => { const n = r.tags.length; return \`\${n}\` }}</Text>}
      </For>
    </Stack>
  )
}
`
    expect(transform(src, { target: 'swift' }).warnings).toContain(blockAccessorWarning())
    expect(transform(src, { target: 'kotlin' }).warnings).toContain(blockAccessorWarning())
  })

  it('leaves a user component prop and an action handler alone', () => {
    const src = `
import { signal } from '@pyreon/reactivity'
import { Stack, Text, Button } from '@pyreon/primitives'
function Label(props: { text: string }) { return <Text>{props.text}</Text> }
export function App() {
  const n = signal(0)
  return (
    <Stack>
      <Label text="x" />
      <Button onPress={() => { const next = n() + 1; n.set(next) }}>Add</Button>
    </Stack>
  )
}
`
    const out = transform(src, { target: 'swift' })
    expect(out.code).not.toContain('__pyAccessor')
    expect(out.warnings).not.toContain(blockAccessorWarning())
  })
})

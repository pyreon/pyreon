// #4970: `pyreon-native check` warned about a `<For>` inside `<Scroll>` (Android: a LazyColumn inside
// `Column(Modifier.verticalScroll())` throws "measured with an infinity maximum height" at MEASURE time) only where a
// static walk of the `<Scroll>`'s CHILDREN saw it: through `<Stack>`s and fragments. The same `<For>` inside a
// render-prop callback (`<RowsData>{(list) => <For/>}</RowsData>`) emitted the identical crashing nesting with no
// warning, and the app crashed the moment the data arrived (API 35 emulator).
//
// The class is "a scrollable of the same axis emitted inside an unbounded scroller", so it is now checked where the
// inner scroller is EMITTED, against the scrollers around it: every position is covered (a render-prop callback, a
// conditional, a slot argument, a same-file component or view helper that renders one), a `<For>` inside another
// `<For>`'s row and a vertical `<Scroll>` inside another are the same crash, and a fixed-size element between them
// bounds the inner one. One warning per outer scroller. The emit itself is unchanged; SwiftUI has no such rule.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const HEADER = `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
`

const nested = (ws: readonly string[]): string[] => ws.filter((w) => w.includes(' is rendered inside '))
const kotlinWarnings = (src: string): string[] => nested(transform(HEADER + src, { target: 'kotlin', filename: 'S.tsx' }).warnings)
const swiftWarnings = (src: string): string[] => nested(transform(HEADER + src, { target: 'swift', filename: 'S.tsx' }).warnings)

const FOR = `<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`

describe('#4970: a scroller nested in an unbounded scroller is named wherever it sits (Kotlin)', () => {
  it('the issue: a <For> inside a render-prop callback inside <Scroll>', () => {
    const src = `function RowsData(props: { children: (list: Row[] | undefined) => VNodeChild }) {
  return props.children([{ id: 'a' }])
}
export function ViaRenderProp() {
  return (
    <Scroll>
      <Stack>
        <RowsData>
          {(list: Row[] | undefined) =>
            list === undefined ? <Text>none</Text> : <For each={list} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>
          }
        </RowsData>
      </Stack>
    </Scroll>
  )
}`
    const ws = kotlinWarnings(src)
    expect(ws).toHaveLength(1)
    expect(ws[0]).toMatch(/^a <For> \(a LazyColumn\) is rendered inside a <Scroll> \(Column\(Modifier\.verticalScroll\(\)\)\)/)
    expect(swiftWarnings(src)).toEqual([])
  })

  it.each([
    ['a ternary', `{show() ? ${FOR} : <Text>none</Text>}`],
    ['a logical &&', `{show() && ${FOR}}`],
    ['a render-prop attribute', `<Slot render={(xs: Row[]) => <For each={xs} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>} />`],
  ])('a <For> reached through %s', (_label, child) => {
    const src = `function Slot(props: { render: (xs: Row[]) => VNodeChild }) {
  return <Stack>{props.render([])}</Stack>
}
export function S() {
  const rows = signal<Row[]>([])
  const show = signal(true)
  return (
    <Scroll>
      <Text>header</Text>
      ${child}
    </Scroll>
  )
}`
    expect(kotlinWarnings(src)).toHaveLength(1)
  })

  it('a same-file component that renders a <For>, directly and through another component', () => {
    const src = `function Rows() {
  const rows = signal<Row[]>([])
  return ${FOR}
}
function Panel() {
  return <Stack><Text>panel</Text><Rows /></Stack>
}
export function S() {
  return (
    <Scroll>
      <Text>header</Text>
      <Panel />
    </Scroll>
  )
}`
    const ws = kotlinWarnings(src)
    expect(ws).toHaveLength(1)
    expect(ws[0]).toMatch(/^<Panel>, a component that renders a <For> or a <Scroll>, is rendered inside a <Scroll>/)
  })

  it('a module view helper that renders a <For>', () => {
    const src = `const rowsView = (rows: Row[]) => ${FOR}
export function S() {
  const rows = signal<Row[]>([])
  return (
    <Scroll>
      <Text>header</Text>
      {rowsView(rows())}
    </Scroll>
  )
}`
    expect(kotlinWarnings(src)).toHaveLength(1)
  })

  it('a <For> inside another <For>’s row, and a vertical <Scroll> inside another', () => {
    const forInFor = `export function S() {
  const groups = signal<{ id: string; rows: Row[] }[]>([])
  return (
    <For each={groups} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text><For each={g.rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For></Stack>}</For>
  )
}`
    const fw = kotlinWarnings(forInFor)
    expect(fw).toHaveLength(1)
    expect(fw[0]).toContain('inside a <For> row (a LazyColumn item, measured with an unbounded height)')
    const scrollInScroll = `export function S() {
  return (
    <Scroll>
      <Text>header</Text>
      <Stack><Scroll><Text>inner</Text></Scroll></Stack>
    </Scroll>
  )
}`
    expect(kotlinWarnings(scrollInScroll).map((w) => w.slice(0, 32))).toEqual(['another vertical <Scroll> is ren'])
  })

  it('says nothing where Compose is fine: a fixed-size bound, a lone list, a horizontal scroller, a sibling list', () => {
    const src = `export function S() {
  const rows = signal<Row[]>([])
  return (
    <Stack>
      <Scroll>
        <Text>header</Text>
        <Stack style={{ height: 64 }}><Scroll><Text>bounded</Text></Scroll></Stack>
        <Stack height={120}>{rows().length > 0 && ${FOR}}</Stack>
      </Scroll>
      <Scroll>${FOR}</Scroll>
      <Scroll axis="horizontal"><Text>a</Text>${FOR}</Scroll>
      ${FOR}
    </Stack>
  )
}`
    expect(kotlinWarnings(src)).toEqual([])
  })

  it('names each outer scroller once, however many scrollers it holds', () => {
    const src = `export function S() {
  const rows = signal<Row[]>([])
  const show = signal(true)
  return (
    <Scroll>
      <Text>header</Text>
      {show() && ${FOR}}
      {show() && ${FOR}}
    </Scroll>
  )
}`
    expect(kotlinWarnings(src)).toHaveLength(1)
  })
})

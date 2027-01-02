// #4970: `pyreon-native check` warned about a `<For>` inside `<Scroll>` (Android: a LazyColumn inside
// `Column(Modifier.verticalScroll())` throws "measured with an infinity maximum height" at MEASURE time) only where a
// static walk of the `<Scroll>`'s CHILDREN saw it: through `<Stack>`s and fragments. The same `<For>` inside a
// render-prop callback (`<RowsData>{(list) => <For/>}</RowsData>`) emitted the identical crashing nesting with no
// warning, and the app crashed the moment the data arrived (API 35 emulator).
//
// The rule is Compose's: a scrollable (a lazy `<For>`, a kept `<Scroll>`) must be measured with a BOUNDED maximum
// along its own axis. A kept `<Scroll>`'s content is unbounded along its axis, a `<For>` row vertically; an element
// with a `height` / `maxHeight` (`width` / `maxWidth`) style bounds it again; the other axis passes through. It is
// applied where each element is EMITTED (any position), and a same-file component or view helper carries the same
// facts in its summary — the axis of each scroller it renders, lazy or eager, bounded inside it or not — so the call
// site is judged exactly like the inline twin. Content passed INTO a same-file component (`children`, a view slot, a
// render prop) is emitted at the call site, so it is judged inside the frames that component puts around that slot. The table below asserts each layout both ways: the warning it gets
// and, for the shapes Compose lays out fine, silence. SwiftUI has no such rule.
//
// Since #5919 a `<For>` directly in the `<Scroll>` is one list with the other children
// (`native-scroll-one-list.test.ts`). One deeper in the content, or in a `<For>` row, lays its rows out where it is, in
// the same component. A list that a component or a view helper renders there stops the build.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const HEADER = `import { signal } from '@pyreon/reactivity'
import { For, Show } from '@pyreon/core'
import { List } from '@pyreon/elements'
import { Modal, Scroll, Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
type Row = { id: string }
const rows: Row[] = [{ id: 'a' }]
`

// Every measure-time crash the compiler names, whichever check wrote it, and the rows that are all built at once. A
// refusal is marked.
const CRASH = /infinity maximum (height|width)|builds all its rows at once/

const crashes = (src: string, target: 'swift' | 'kotlin', filename = 'S.tsx'): string[] => {
  try {
    return transform(src, { target, filename }).warnings.filter((w) => CRASH.test(w))
  } catch (cause) {
    const message = (cause as Error).message
    if (!CRASH.test(message)) throw cause

    return [`REFUSED: ${message.slice(message.lastIndexOf('[Pyreon] ') + '[Pyreon] '.length)}`]
  }
}

const kotlinCrashes = (src: string): string[] => crashes(HEADER + src, 'kotlin')

const FOR = `<For each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`
const CAROUSEL = `<Scroll axis="horizontal"><Text>a</Text><Text>b</Text></Scroll>`
const INNER_SCROLL = `<Scroll><Text>inner</Text><Text>more</Text></Scroll>`

const screen = (body: string, extra = ''): string => `${extra}
export function S() {
  const show = signal(true)
  return (
    ${body}
  )
}`

/** `S` renders `child` inside a vertical <Scroll> that keeps its verticalScroll when `child` is no <For>. */
const inScroll = (child: string, extra = ''): string => screen(`<Scroll><Text>header</Text>${child}</Scroll>`, extra)

/** `S` renders `child` inside a <For> row (a LazyColumn item). */
const inRow = (child: string, extra = ''): string =>
  screen(`<For each={rows} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text>${child}</Stack>}</For>`, extra)

const RENDER_PROP = `function RowsData(props: { children: (list: Row[] | undefined) => VNodeChild }) {
  return props.children([{ id: 'a' }])
}`

const SLOT = `function Slot(props: { render: (xs: Row[]) => VNodeChild }) {
  return <Stack>{props.render([])}</Stack>
}`

const comp = (name: string, view: string): string => `function ${name}() {
  return ${view}
}`

const CLAMP = 'function Clamp(props: { children?: VNodeChild }) { return <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> }'
const BOX = 'function Box(props: { children?: VNodeChild }) { return <Stack style={{ height: 200 }}>{props.children}</Stack> }'
const NARROW = 'function Narrow(props: { children?: VNodeChild }) { return <Stack style={{ maxWidth: 200 }}>{props.children}</Stack> }'
const PAGE = 'function Page(props: { children?: VNodeChild }) { return <Scroll><Text>title</Text>{props.children}</Scroll> }'

const CARD = `function Card(props: { header: VNodeChild; children?: VNodeChild }) {
  return <Stack><Stack style={{ height: 120 }}>{props.header}</Stack>{props.children}</Stack>
}`

const PANE = 'function Pane(props: { render: (xs: Row[]) => VNodeChild }) { return <Stack style={{ maxHeight: 200 }}>{props.render(rows)}</Stack> }'
const FEED = 'function Feed(props: { render: (xs: Row[]) => VNodeChild }) { return <Scroll><Text>title</Text>{props.render(rows)}</Scroll> }'

const MAYBE = `function Maybe(props: { tight: boolean; children?: VNodeChild }) {
  return props.tight ? <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> : <Stack>{props.children}</Stack>
}`

const EITHER = `function Either(props: { tight: boolean; children?: VNodeChild }) {
  return props.tight ? <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> : <Stack style={{ height: 300 }}>{props.children}</Stack>
}`

const FRAMED = `function Framed(props: { children?: VNodeChild }) {
  const frame = () => <Stack style={{ height: 200 }}>{props.children}</Stack>
  return <Stack>{frame()}</Stack>
}`

const RV = 'const rowsView = (xs: Row[]) => <For each={xs} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>'
const HELPER_IN_SCROLL = /^REFUSED: rowsView\(…\), a view helper that renders a <For>, is rendered inside a <Scroll> that keeps/
const HELPER_IN_ROW = /^REFUSED: rowsView\(…\), a view helper that renders a <For>, is rendered inside a <For> row/

/** A `<For>` in the content of a `<Scroll>`: its rows are laid out where it is, and a warning says that all are built. */
const IN_PLACE = /^A <For> that is not directly in its <Scroll> builds all its rows at once on Android\./
/** A `<For>` in a `<For>` row: its rows are laid out in the row, which is no news. */
const IN_ROW = 'in the row'
/** A component that renders a `<Scroll>` does not know what is around it, so it still has its scroll modifier there. */
const INNER_IN_SCROLL = /^<Inner>, a component that renders a vertical <Scroll>, is rendered inside a <Scroll> that keeps its Column/
const INNER_IN_HSCROLL = /^<Inner>, a component that renders a horizontal <Scroll>, is rendered inside a horizontal <Scroll>/

// [layout, source, the warning or refusal it must get — or null: Compose lays it out, so nothing]
const TABLE: [string, string, RegExp | typeof IN_ROW | null][] = [
  // ── a list or a scroller where nothing limits its height (or width), every position ──
  ['the issue: a <For> in a render-prop callback in <Scroll>', inScroll(`<Stack><RowsData>{(list: Row[] | undefined) => list === undefined ? <Text>none</Text> : <For each={list} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>}</RowsData></Stack>`, RENDER_PROP), IN_PLACE],
  ['a <For> in a ternary in <Scroll>', inScroll(`{show() ? ${FOR} : <Text>none</Text>}`), IN_PLACE],
  ['a <For> in && in <Scroll>', inScroll(`{show() && ${FOR}}`), IN_PLACE],
  ['a <For> in a render-prop attribute in <Scroll>', inScroll(`<Slot render={(xs: Row[]) => <For each={xs} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>} />`, SLOT), IN_PLACE],
  ['a <For> two <Stack>s down in <Scroll>', inScroll(`<Stack><Stack>${FOR}</Stack></Stack>`), IN_PLACE],
  ['a <For> in <Scroll> through a horizontal <Scroll> (the other axis passes the height through)', inScroll(`<Scroll axis="horizontal"><Text>x</Text>${FOR}</Scroll>`), IN_PLACE],
  ['a <For> under a <Stack> whose height is a percentage (lowers to nothing)', inScroll(`<Stack style={{ height: '100%' }}>${FOR}</Stack>`), IN_PLACE],
  ['a <For> under a <Stack> with a height PROP (not a native size)', inScroll(`<Stack height={120}>${FOR}</Stack>`), IN_PLACE],
  ['a <For> under a <Stack> with a maxHeight in the second style branch only (the emit takes the one of the first)', inScroll(`<Stack style={show() ? { padding: 4 } : { maxHeight: 200 }}>${FOR}</Stack>`), IN_PLACE],
  ['a <For> in a <For> row (the form fixture)', inRow(FOR), IN_ROW],
  ['a component rendering a <Scroll> sized across its axis, in <Scroll>', inScroll('<Inner />', comp('Inner', `<Scroll style={{ width: 200 }}><Text>x</Text></Scroll>`)), INNER_IN_SCROLL],
  ['a component rendering a <Scroll>, in a <For> row', inRow('<Inner />', comp('Inner', INNER_SCROLL)), /^<Inner>, a component that renders a vertical <Scroll>, is rendered inside a <For> row/],
  ['a component rendering a horizontal <Scroll>, in a horizontal <Scroll>', screen('<Scroll axis="horizontal"><Text>a</Text><Inner /></Scroll>', comp('Inner', CAROUSEL)), INNER_IN_HSCROLL],
  ['a <For> in a <Scroll> without a height in a <Scroll>', inScroll(`<Scroll>${FOR}</Scroll>`), IN_PLACE],
  ['a <For> in a <Scroll> in a <For> row', inRow(`<Scroll>${FOR}</Scroll>`), IN_ROW],
  ['a same-file component rendering a <For>, in <Scroll>', inScroll('<Rows />', comp('Rows', FOR)), /^REFUSED: <Rows>, a component that renders a <For>, is rendered inside a <Scroll> that keeps/],
  ['a component rendering a component rendering a <For>, in <Scroll>', inScroll('<Panel />', `${comp('Rows', FOR)}\n${comp('Panel', '<Stack><Text>p</Text><Rows /></Stack>')}`), /^REFUSED: <Panel>, a component that renders a <For>,/],
  ['a component rendering a <For>, in a <For> row', inRow('<Rows />', comp('Rows', FOR)), /^REFUSED: <Rows>, a component that renders a <For>, is rendered inside a <For> row/],
  ['a component rendering a vertical <Scroll>, in <Scroll>', inScroll('<Inner />', comp('Inner', INNER_SCROLL)), INNER_IN_SCROLL],
  ['a component rendering a carousel, in a horizontal <Scroll>', screen(`<Scroll axis="horizontal"><Text>a</Text><Carousel /></Scroll>`, comp('Carousel', CAROUSEL)), /^<Carousel>, a component that renders a horizontal <Scroll>, is rendered inside a horizontal <Scroll>/],
  ['a module view helper rendering a <For>, in <Scroll>', inScroll('{rowsView(rows)}', RV), HELPER_IN_SCROLL],
  // A view-helper call is checked wherever it is EMITTED, not only as a direct child (#4985 review).
  ['a view helper in a ternary branch, in <Scroll>', inScroll('{show() ? rowsView(rows) : null}', RV), HELPER_IN_SCROLL],
  ['a view helper under <Show>, in <Scroll>', inScroll('<Show when={() => show()}>{rowsView(rows)}</Show>', RV), HELPER_IN_SCROLL],
  ['a view helper as a <For> row body', screen('<For each={rows} by={(g) => g.id}>{(g) => rowsView(rows)}</For>', RV), HELPER_IN_ROW],
  ['a view helper called in a render prop, in <Scroll>', inScroll('<Slot render={(xs: Row[]) => rowsView(xs)} />', `${SLOT}\n${RV}`), HELPER_IN_SCROLL],
  ['a view helper passed by reference as a render prop, in <Scroll>', inScroll('<Slot render={rowsView} />', `${SLOT}\n${RV}`), HELPER_IN_SCROLL],
  ['a view helper passed by reference into a render prop the component caps, in a <For> row', inRow('<Pane render={rowsView} />', `${PANE}\n${RV}`), null],

  // ── Compose lays these out: the four false positives of the first cut, and their inline twins ──
  ['a carousel component in a <For> row', inRow('<Carousel />', comp('Carousel', CAROUSEL)), null],
  ['  inline twin: a carousel in a <For> row', inRow(CAROUSEL), null],
  ['a carousel component in a vertical <Scroll>', inScroll('<Carousel />', comp('Carousel', CAROUSEL)), null],
  ['  inline twin: a carousel in a vertical <Scroll>', inScroll(CAROUSEL), null],
  ['a component whose <For> sits under style={{ height: 200 }}, in <Scroll>', inScroll('<Rows />', comp('Rows', `<Stack style={{ height: 200 }}>${FOR}</Stack>`)), null],
  ['  inline twin: a <For> under style={{ height: 200 }} in <Scroll>', inScroll(`<Stack style={{ height: 200 }}>${FOR}</Stack>`), null],
  ['a component whose <For> sits under style={{ maxHeight: 300 }}, in a <For> row', inRow('<Rows />', comp('Rows', `<Stack style={{ maxHeight: 300 }}>${FOR}</Stack>`)), null],
  ['  inline twin: a <For> under maxHeight: "300px" in <Scroll>', inScroll(`<Stack style={{ maxHeight: '300px' }}>${FOR}</Stack>`), null],
  ['  a <For> under a <Stack> bounded in every style branch', inScroll(`<Stack style={show() ? { height: 200 } : { maxHeight: 120 }}>${FOR}</Stack>`), null],
  // The emit writes a height that one branch has for both states, so the list must scroll in it.
  ['  a <For> under a <Stack> with a height in the first style branch only', inScroll(`<Stack style={show() ? { height: 200 } : { padding: 4 }}>${FOR}</Stack>`), null],
  ['  a <For> under a <Stack> with a height in the second style branch only', inScroll(`<Stack style={show() ? {} : { height: 200 }}>${FOR}</Stack>`), null],
  ['  a <For> under a <Stack> with a height in one branch of a deeper condition', inScroll(`<Stack style={show() ? { padding: 4 } : rows.length > 9 ? { height: 200 } : {}}>${FOR}</Stack>`), null],
  ['  a <For> under a <Stack> with a maxHeight in the first style branch only', inScroll(`<Stack style={show() ? { maxHeight: 200 } : {}}>${FOR}</Stack>`), null],
  ['  a lone-<For> <Scroll> with a height in only one style branch in <Scroll>', inScroll(`<Scroll style={show() ? { height: 200 } : { padding: 4 }}>${FOR}</Scroll>`), null],
  ['  a lone-<For> <Scroll> sized by its own style (its wrapper is a plain Column) in <Scroll>', inScroll(`<Scroll style={{ height: 200 }}>${FOR}</Scroll>`), null],
  // `Column(Modifier.height(300.dp).verticalScroll(…))`: the size stands before the scroll node. It bounds the <Scroll>,
  // wherever that stands, and its content is as high as it is.
  // Without a size along its axis it is as long as its content there, on every target: a plain Column or Row.
  ['a vertical <Scroll> in a kept <Scroll>', inScroll(`<Stack>${INNER_SCROLL}</Stack>`), null],
  ['  sized across its axis', inScroll(`<Scroll style={{ width: 200 }}><Text>x</Text><Text>y</Text></Scroll>`), null],
  ['  in a <For> row', inRow(INNER_SCROLL), null],
  ['  a horizontal one in a horizontal <Scroll>', screen(`<Scroll axis="horizontal"><Text>a</Text>${CAROUSEL}</Scroll>`), null],
  ['  passed into a wrapper that caps only its HEIGHT, in a horizontal <Scroll>', screen(`<Scroll axis="horizontal"><Text>a</Text><Clamp>${CAROUSEL}</Clamp></Scroll>`, CLAMP), null],
  ['a <Scroll> sized by its own style in a kept <Scroll>', inScroll(`<Scroll style={{ height: 200 }}><Text>x</Text><Text>y</Text></Scroll>`), null],
  ['  sized by maxHeight, in a <For> row', inRow(`<Scroll style={{ maxHeight: 200 }}><Text>x</Text></Scroll>`), null],
  ['  a horizontal one sized by width, in a horizontal <Scroll>', screen(`<Scroll axis="horizontal"><Text>a</Text><Scroll axis="horizontal" style={{ width: 200 }}><Text>x</Text></Scroll></Scroll>`), null],
  ['  in a component, in a kept <Scroll>', inScroll('<Inner />', comp('Inner', `<Scroll style={{ height: 200 }}><Text>x</Text></Scroll>`)), null],
  ['a <For> in the content of a <Scroll> sized by its own style', screen(`<Stack><Scroll style={{ height: 300 }}><Text>h</Text><Stack>${FOR}</Stack></Scroll></Stack>`), IN_PLACE],
  ['  in a kept <Scroll>', inScroll(`<Scroll style={{ height: 300 }}><Text>h</Text><Stack>${FOR}</Stack></Scroll>`), IN_PLACE],
  ['  the same <Scroll> sized by maxHeight', screen(`<Stack><Scroll style={{ maxHeight: 300 }}><Text>h</Text><Stack>${FOR}</Stack></Scroll></Stack>`), IN_PLACE],
  ['  sized only by width: one list with the header (#5919)', screen(`<Stack><Scroll style={{ width: 300 }}><Text>h</Text>${FOR}</Scroll></Stack>`), null],
  ['  the list deeper in it: the height is still unbounded', screen(`<Stack><Scroll style={{ width: 300 }}><Stack>${FOR}</Stack></Scroll></Stack>`), IN_PLACE],
  ['a component rendering an eager <For>, in <Scroll>', inScroll('<Rows />', comp('Rows', `<For pyreonEager each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`)), null],
  ['  inline twin: an eager <For> in <Scroll>', inScroll(`<For pyreonEager each={rows} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>`), null],
  ['a component rendering an elements <List> (eager), in a <For> row', inRow('<Tags />', comp('Tags', `<List data={rows} component={Tag} by="id" />`) + `\nfunction Tag(props: { id: string }) { return <Text>{props.id}</Text> }`), null],
  ['a component whose <Scroll> is bounded inside it, in <Scroll>', inScroll('<Inner />', comp('Inner', `<Stack style={{ height: 64 }}>${INNER_SCROLL}</Stack>`)), null],
  ['  inline twin: the counter example (a <Scroll> under height: 64) in <Scroll>', inScroll(`<Stack style={{ height: 64 }}>${INNER_SCROLL}</Stack>`), null],
  ['a list and a <Scroll> in a <Modal open> (a Dialog: a window of its own) inside <Scroll>', inScroll(`<Modal open={show()}><Text>m</Text>${FOR}${INNER_SCROLL}</Modal>`), null],
  ['a lone <Scroll><For/></Scroll> (it unwraps to the LazyColumn)', screen(`<Stack><Scroll>${FOR}</Scroll></Stack>`), null],
  ['a horizontal <Scroll> holding a list, at the root', screen(`<Stack><Scroll axis="horizontal"><Text>a</Text>${FOR}</Scroll></Stack>`), null],
  ['a list beside a <Scroll>, not in it', screen(`<Stack><Scroll><Text>a</Text></Scroll>${FOR}</Stack>`), null],
  ['a component rendering a <For>, at the root', screen('<Stack><Rows /></Stack>', comp('Rows', FOR)), null],

  // ── content passed INTO a same-file component: judged inside the frames the component puts around that slot ──
  ['a <For> passed into a wrapper that caps its children (maxHeight), in a <For> row', inRow(`<Clamp>${FOR}</Clamp>`, CLAMP), null],
  ['a <For> passed into a wrapper sized height: 200, in a kept <Scroll>', inScroll(`<Box>${FOR}</Box>`, BOX), null],
  ['a <For> passed into a wrapper that caps only its WIDTH, in a <For> row', inRow(`<Narrow>${FOR}</Narrow>`, NARROW), IN_ROW],
  ['a <For> passed into a wrapper that scrolls its children, at the root', screen(`<Stack><Page>${FOR}</Page></Stack>`, PAGE), IN_PLACE],
  ['  the same wrapper given plain content', screen('<Stack><Page><Text>a</Text></Page></Stack>', PAGE), null],
  ['a <For> through a wrapper that forwards its children into the capping wrapper, in a <For> row', inRow(`<Outer>${FOR}</Outer>`, `${CLAMP}\nfunction Outer(props: { children?: VNodeChild }) { return <Stack><Clamp>{props.children}</Clamp></Stack> }`), null],
  ['a <For> through a wrapper that forwards its children into the scrolling wrapper, at the root', screen(`<Stack><Shell>${FOR}</Shell></Stack>`, `${PAGE}\nfunction Shell(props: { children?: VNodeChild }) { return <Stack><Page>{props.children}</Page></Stack> }`), IN_PLACE],
  ['a <For> in a view slot the component sizes, in a <For> row', inRow(`<Card header={${FOR}}><Text>body</Text></Card>`, CARD), null],
  ['  the same component given the <For> as its unsized children', inRow(`<Card header={<Text>h</Text>}>${FOR}</Card>`, CARD), IN_ROW],
  ['a <For> in a render prop the component caps, in a <For> row', inRow(`<Pane render={(xs: Row[]) => <For each={xs} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>} />`, PANE), null],
  ['a <For> in a render prop the component scrolls, at the root', screen(`<Stack><Feed render={(xs: Row[]) => <For each={xs} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For>} /></Stack>`, FEED), IN_PLACE],
  ['a <For> in a wrapper that caps its children in only ONE branch, in a <For> row', inRow(`<Maybe tight={true}>${FOR}</Maybe>`, MAYBE), IN_ROW],
  ['a <For> in a wrapper that caps its children in EVERY branch, in a <For> row', inRow(`<Either tight={true}>${FOR}</Either>`, EITHER), null],
  ['a <For> in a wrapper that caps its children through its own local view function, in a <For> row', inRow(`<Framed>${FOR}</Framed>`, FRAMED), null],
]

describe('#4970: a scroller nested in an unbounded scroller of its axis is named wherever it sits (Kotlin)', () => {
  it.each(TABLE)('%s', (_label, src, expected) => {
    const ws = kotlinCrashes(src)
    if (expected === IN_PLACE || expected === IN_ROW) {
      expect(transform(HEADER + src, { target: 'kotlin', filename: 'S.tsx' }).code).toMatch(/for \(r in \w+\) \{\n\s+key\(r\.id\)/)
    }
    if (expected === null || expected === IN_ROW) {
      expect(ws).toEqual([])
    } else {
      expect(ws).toHaveLength(1)
      expect(ws[0]).toMatch(expected)
    }
    // SwiftUI has no such rule: nothing on iOS, either way.
    expect(crashes(HEADER + src, 'swift')).toEqual([])
  })

  it('the advice fits the place', () => {
    const height = 'Or give the list a fixed height (style={{ height: 240 }} or maxHeight on a <Stack> around it).'
    const direct = 'rite the <For> directly in t'
    const rowsComponent = comp('Rows', FOR)
    // In a row a <Scroll> in the component would end the app too, so the message does not name it.
    const [row] = kotlinCrashes(inRow('<Rows />', rowsComponent))
    expect(row).toContain(`the moment it renders. Write the <For> in the row itself. ${height}`)
    const [content] = kotlinCrashes(inScroll('<Rows />', rowsComponent))
    expect(content).toContain('Put the <Scroll> into that component or helper, with the <For> directly in it, instead of around it.')
    expect(content).toContain(direct)
    expect(content).toContain(height)
    const [item] = kotlinCrashes(inScroll(`<Rows />${FOR}`, rowsComponent))
    expect(item).toContain(direct)
    expect(item).toContain(height)
    expect(item).not.toContain('into that component')
    const [place] = kotlinCrashes(inScroll(`{show() && ${FOR}}`))
    expect(place).toContain('Written directly in the <Scroll>, beside its other children, it builds only the visible ones. A condition around it goes into the list (each={show() ? rows() : []}).')
    const [h] = kotlinCrashes(screen('<Scroll axis="horizontal"><Text>a</Text><Inner /></Scroll>', comp('Inner', CAROUSEL)))
    expect(h).toContain('measured with an infinity maximum width')
    expect(h).toContain('style={{ width: 240 }} or maxWidth')
  })

  it('names each outer scroller once, however many scrollers it holds', () => {
    expect(kotlinCrashes(inScroll(`<Inner /><Scroll><Inner /></Scroll>`, comp('Inner', INNER_SCROLL)))).toHaveLength(1)
    expect(kotlinCrashes(inScroll(`<Inner />{show() && <Inner />}`, comp('Inner', INNER_SCROLL)))).toHaveLength(1)
  })

  it('a scroller that only warns does not keep a list after it from stopping the build, nor a list the warning', () => {
    expect(kotlinCrashes(inScroll(`<Inner />{show() && <Rows />}`, `${comp('Inner', INNER_SCROLL)}\n${comp('Rows', FOR)}`))[0]).toMatch(/^REFUSED: <Rows>/)
    expect(kotlinCrashes(inScroll(`{show() && ${FOR}}<Inner />`, comp('Inner', INNER_SCROLL)))).toEqual([expect.stringMatching(IN_PLACE), expect.stringMatching(INNER_IN_SCROLL)])
  })
})

// A component imported from another compiled file: the module index hands this file its IR, so the frames it puts
// around the content it is given are known and judged exactly like a same-file twin's. Main's direct walk named a
// <For> inside an imported capping wrapper in a kept <Scroll> (a false positive) and missed every other position.
describe('#4970: content passed into a component from another file is judged by its real frames', () => {
  const CLAMP_FILE = `import { For } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
import type { VNodeChild } from '@pyreon/core'
export function Clamp(props: { children?: VNodeChild }) { return <Stack style={{ maxHeight: 200 }}>{props.children}</Stack> }
export function Card(props: { children?: VNodeChild }) { return <Stack>{props.children}</Stack> }
export function RowsData(props: { children: (list: { id: string }[]) => VNodeChild }) { return <Stack>{props.children([{ id: 'a' }])}</Stack> }
export function Names() { return <For each={['a', 'b']} by={(n) => n}>{(n) => <Text>{n}</Text>}</For> }
`
  const project = (app: string): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-4970-'))
    try {
      writeFileSync(join(dir, 'Clamp.tsx'), CLAMP_FILE)
      writeFileSync(join(dir, 'App.tsx'), app)
      return crashes(app, 'kotlin', join(dir, 'App.tsx'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const app = (body: string, extra = ''): string => `${HEADER}import { Card, Clamp, Names, RowsData } from './Clamp'
${extra}
export function App() {
  return (
    ${body}
  )
}
`

  it.each<[string, string]>([
    ['a <For> inside the imported Clamp inside a <For> row (the review probe)', app(`<For each={rows} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text><Clamp>${FOR}</Clamp></Stack>}</For>`)],
    ['a <For> passed to the imported Clamp as a render callback, in a <For> row', app(`<For each={rows} by={(g) => g.id}>{(g) => <Clamp>{() => ${FOR}}</Clamp>}</For>`)],
    ['a same-file component wrapping a <For> in the imported Clamp, in a kept <Scroll>', app('<Scroll><Text>h</Text><Panel /></Scroll>', `function Panel() { return <Clamp>${FOR}</Clamp> }`)],
  ])('%s: silent', (_label, src) => {
    expect(project(src)).toEqual([])
  })

  it('the same-file twin is judged by its frames, and a scroller outside the imported component still is', () => {
    expect(kotlinCrashes(inRow(`<Clamp>${FOR}</Clamp>`, CLAMP))).toEqual([])
    expect(project(app(`<Scroll><Clamp><Text>c</Text></Clamp><Stack>${FOR}</Stack></Scroll>`))).toHaveLength(1)
  })

  it('inside a kept <Scroll>, a <For> in the imported Clamp is silent (main named it: a false positive)', () => {
    expect(project(app(`<Scroll><Text>h</Text><Clamp>${FOR}</Clamp></Scroll>`))).toEqual([])
  })

  it.each<[string, string]>([
    ['a <For> in the imported Card (no bound) in a kept <Scroll>', app(`<Scroll><Text>h</Text><Card>${FOR}</Card></Scroll>`)],
    ['a <For> in the imported Card behind a conditional in a kept <Scroll>', app(`<Scroll><Text>h</Text>{rows.length > 0 && <Card>${FOR}</Card>}</Scroll>`)],
    ['a <For> returned by the imported RowsData render prop in a kept <Scroll> (the issue screen)', app(`<Scroll><Stack><RowsData>{(list: { id: string }[]) => ${FOR}}</RowsData></Stack></Scroll>`)],
  ])('%s: named, as its same-file twin is', (_label, src) => {
    const w = project(src)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatch(IN_PLACE)
  })

  it('a component from another file that renders a <For> stops the build, in a <Scroll> and in a <For> row', () => {
    expect(project(app('<Scroll><Text>h</Text><Names /></Scroll>'))[0]).toMatch(/^REFUSED: <Names>, a component that renders a <For>, is rendered inside a <Scroll>/)
    expect(project(app('<For each={rows} by={(g) => g.id}>{(g) => <Stack><Text>{g.id}</Text><Names /></Stack>}</For>'))[0]).toMatch(/^REFUSED: <Names>, a component that renders a <For>, is rendered inside a <For> row/)
  })
})

// The summary walk followed a component's local view functions with a path-only guard, so a chain of functions each
// rendering the next twice was walked 2^depth times (depth 20: 880 ms against 19 ms on main). Each (function, frames)
// is now walked once per walk.
describe('#4970: the slot-frame walk is linear in a component\'s local view functions', () => {
  const chain = (depth: number, calls: number): string => {
    let locals = ''
    for (let i = 0; i < depth - 1; i++) locals += `  const f${i} = () => <Stack>${`{f${i + 1}()}`.repeat(calls)}</Stack>\n`
    locals += `  const f${depth - 1} = () => <Stack>{props.children}</Stack>\n`

    return `function W(props: { children?: VNodeChild }) {\n${locals}  return <Stack>{f0()}</Stack>\n}\nexport function App() { return <Stack><W><Text>x</Text></W></Stack> }\n`
  }
  const time = (src: string): number => {
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      transform(HEADER + src, { target: 'kotlin', filename: 'W.tsx' })
      best = Math.min(best, performance.now() - t0)
    }

    return best
  }

  it('a doubling chain 20 deep costs about what a single chain does', () => {
    const single = time(chain(20, 1))
    const doubling = time(chain(20, 2))
    // Exponential is 2^20 ≈ 10^6 walks; linear is twice the single chain's calls. Generous: 10x the baseline + 50 ms.
    expect(doubling).toBeLessThan(single * 10 + 50)
  }, 120_000)
})

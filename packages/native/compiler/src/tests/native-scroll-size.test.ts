// A `<Scroll>` with a size of its own is a window of that size, and its content scrolls in it. In Compose a modifier wraps
// the ones after it, so what belongs to the window (size, background, corners) stands before the scroll modifier, and the
// padding, which scrolls with the content, after it. Written the other way round the size was the one of the content:
// what did not fit was cut off, and nothing scrolled.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const HEADER = `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Scroll, Stack, Text } from '@pyreon/primitives'
`

/** The modifier of the container that scrolls, and the warnings. */
const scrolls = (attrs: string, around: (scroll: string) => string = (scroll) => `<Stack>${scroll}</Stack>`) => {
  const source = `${HEADER}export function S(props: { rows: string[] }) { const size = signal(300); const open = signal(true); return ${around(`<Scroll${attrs}><Text>a</Text><Text>b</Text></Scroll>`)} }`
  const { code, warnings } = transform(source, { target: 'kotlin', filename: 'S.tsx' })

  return { chain: code.split('\n').find((line) => /(?:vertical|horizontal)Scroll\(/.test(line))?.trim(), warnings }
}

const V = '.verticalScroll(rememberScrollState())'
const H = '.horizontalScroll(rememberScrollState())'

describe('the size of a <Scroll> on Android is the one of its window', () => {
  it.each([
    ['a height', ' style={{ height: 300 }}', `.height(300.dp)${V}`],
    ['a greatest height', ' style={{ maxHeight: 300 }}', `.heightIn(max = 300.dp)${V}`],
    ['a smallest height', ' style={{ minHeight: 300 }}', `.heightIn(min = 300.dp)${V}`],
    ['a width', ' style={{ width: 300 }}', `.width(300.dp)${V}`],
    ['a width and a height', ' style={{ height: 300, width: 200 }}', `.width(200.dp).height(300.dp)${V}`],
  ])('%s', (_what, attrs, chain) => {
    expect(scrolls(attrs)).toEqual({ chain: `Column(modifier = Modifier${chain}) {`, warnings: [] })
  })

  it.each([
    ['a width', ' style={{ width: 300 }}', `.width(300.dp)${H}`],
    ['a greatest width', ' style={{ maxWidth: 300 }}', `.widthIn(max = 300.dp)${H}`],
    ['a height', ' style={{ height: 300 }}', `.height(300.dp)${H}`],
  ])('across the screen: %s', (_what, attrs, chain) => {
    expect(scrolls(` axis="horizontal"${attrs}`)).toEqual({ chain: `Row(modifier = Modifier${chain}) {`, warnings: [] })
  })

  it('a size that depends on a condition, and one that only a signal knows, which has no native form', () => {
    expect(scrolls(' style={open() ? { height: 300 } : { height: 100 }}').chain).toBe(`Column(modifier = Modifier.height((if (open) 300 else 100).dp)${V}) {`)
    const { chain, warnings } = scrolls(' style={{ height: size() }}')
    expect(chain).toBe(`Column(modifier = Modifier${V}) {`)
    expect(warnings).toEqual([expect.stringContaining('<Scroll style={…}>: inline-style value(s) [height] are not literal')])
  })

  it.each(['open() ? { height: 300 } : { padding: 4 }', 'open() ? { padding: 4 } : { height: 300 }', 'open() ? { padding: 4 } : size() > 9 ? { height: 300 } : { padding: 8 }', 'open() ? { maxHeight: 300 } : { padding: 4 }'])(
    'a size that only one branch has is written for both, so it is a window in another <Scroll> too: %s',
    (style) => {
      const { code, warnings } = transform(`${HEADER}export function S() { const size = signal(9); const open = signal(true); return <Scroll><Text>top</Text><Scroll style={${style}}><Text>a</Text></Scroll></Scroll> }`, { target: 'kotlin', filename: 'S.tsx' })
      expect(code).toMatch(/Modifier\.height(?:\(|In\(max = )300\.dp\)\.verticalScroll\(/)
      expect(warnings).toEqual([expect.stringContaining('exist in only one branch')])
    },
  )

  // The background fills the window and stays where it is, and the padding goes with the content, as on the web.
  it.each([
    ['in the style', ' style={{ height: 300, padding: 16, backgroundColor: "#ffffff", borderRadius: 8 }}', `.height(300.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFFFFFFFF))${V}.padding(16.dp)`],
    ['as tokens', ' padding={4} background="surface" radius="md" style={{ height: 300 }}', `.height(300.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFFFFFFFF))${V}.padding(16.dp)`],
    ['a token beside the style', ' background="surface" style={{ height: 300, padding: 12, opacity: 0.5 }}', `.height(300.dp).alpha(0.5f).background(Color(0xFFFFFFFF))${V}.padding(12.dp)`],
    ['a margin stays outside', ' margin={2} padding={4} style={{ height: 300 }}', `.padding(8.dp).height(300.dp)${V}.padding(16.dp)`],
    ['a name for tests', ' padding={4} data-testid="list"', `${V}.padding(16.dp).testTag("list")`],
    ['no size', ' padding={4}', `${V}.padding(16.dp)`],
  ])('padding and background: %s', (_what, attrs, chain) => {
    expect(scrolls(attrs).chain).toBe(`Column(modifier = Modifier${chain}) {`)
  })

  it('an empty one keeps its size', () => {
    const { code } = transform(`${HEADER}export function S() { return <Stack><Scroll style={{ height: 300 }}></Scroll></Stack> }`, { target: 'kotlin', filename: 'S.tsx' })
    expect(code).toContain(`Column(modifier = Modifier.height(300.dp)${V}) {}`)
  })

  it.each([
    ['in a <Scroll>', (scroll: string) => `<Scroll><Text>top</Text><Stack>${scroll}</Stack></Scroll>`],
    ['in a row of a list', (scroll: string) => `<For each={props.rows} by={(r) => r}>{(r) => ${scroll}}</For>`],
  ])('%s one with a height is no scroller without an end', (_where, around) => {
    const { code, warnings } = transform(`${HEADER}export function S(props: { rows: string[] }) { return ${around('<Scroll style={{ height: 300 }}><Text>a</Text></Scroll>')} }`, { target: 'kotlin', filename: 'S.tsx' })
    expect(code).toContain(`Column(modifier = Modifier.height(300.dp)${V}) {`)
    expect(warnings).toEqual([])
  })

  it('kotlinc and swiftc take every one of them', () => {
    const windows = [
      `<Scroll style={{ height: 300, padding: 16, backgroundColor: '#ffffff', borderRadius: 8 }}><Text>a</Text></Scroll>`,
      `<Scroll axis="horizontal" background="surface" padding={4} style={{ maxWidth: 200 }}><Text>a</Text></Scroll>`,
      `<Scroll style={open() ? { height: 300 } : { height: 100 }}><Stack><Text>a</Text></Stack></Scroll>`,
      `<Scroll style={{ maxHeight: 120 }}><Text>title</Text><For each={props.rows} by={(r) => r}>{(r) => <Text>{r}</Text>}</For></Scroll>`,
    ]
    const source = `${HEADER}export function S(props: { rows: string[] }) { const open = signal(true); return <Scroll><Text>top</Text>${windows.join('')}</Scroll> }`
    for (const [target, validate] of [['kotlin', validateKotlin], ['swift', validateSwiftWithStubs]] as const) {
      const { code, warnings } = transform(source, { target, filename: 'S.tsx' })
      expect(warnings).toEqual([])
      const result = validate(code)
      expect(result.ok, result.error).toBe(true)
    }
  })
})

describe('a <Scroll> in another one of its direction, without a size, is as long as its content on Android', () => {
  const emit = (view: string, extra = '') => {
    const { code, warnings } = transform(`${HEADER}import type { VNodeChild } from '@pyreon/core'\n${extra}\nexport function S(props: { rows: string[]; wide: boolean }) { return ${view} }`, { target: 'kotlin', filename: 'S.tsx' })
    const result = validateKotlin(code)
    expect(result.ok, result.error).toBe(true)

    return { lines: code.split('\n').map((line) => line.trim()), scrolls: code.match(/(?:vertical|horizontal)Scroll\(/g), warnings }
  }
  const TEXT = '<Text>a</Text>'

  it.each([
    ['in a <Scroll>', `<Scroll><Text>top</Text><Scroll>${TEXT}</Scroll></Scroll>`, 'Column {', ['verticalScroll(']],
    ['two deep', `<Scroll><Scroll><Stack><Scroll padding={4}>${TEXT}</Scroll></Stack></Scroll></Scroll>`, 'Column(modifier = Modifier.padding(16.dp)) {', ['verticalScroll(']],
    ['with its own look', `<Scroll><Scroll background="surface" padding={4} style={{ width: 200 }}>${TEXT}</Scroll></Scroll>`, 'Column(modifier = Modifier.width(200.dp).background(Color(0xFFFFFFFF)).padding(16.dp)) {', ['verticalScroll(']],
    ['in a row of a list', `<For each={props.rows} by={(r) => r}>{(r) => <Scroll><Text>{r}</Text></Scroll>}</For>`, 'Column {', null],
    ['beside a list', `<Scroll><Scroll>${TEXT}</Scroll><For each={props.rows} by={(r) => r}>{(r) => <Text>{r}</Text>}</For></Scroll>`, 'item(key = 1) {', null],
    ['across the screen', `<Scroll axis="horizontal"><Scroll axis="horizontal" padding={4}>${TEXT}</Scroll></Scroll>`, 'Row(modifier = Modifier.padding(16.dp)) {', ['horizontalScroll(']],
    ['the other direction scrolls by itself', `<Scroll><Scroll axis="horizontal">${TEXT}</Scroll></Scroll>`, `Row(modifier = Modifier${H}) {`, ['verticalScroll(', 'horizontalScroll(']],
    ['an empty one', `<Scroll>${TEXT}<Scroll></Scroll></Scroll>`, 'Column {}', ['verticalScroll(']],
  ])('%s', (_where, view, line, scrolling) => {
    const { lines, scrolls: found, warnings } = emit(view)
    expect(lines).toContain(line)
    expect(found === null ? null : [...found]).toEqual(scrolling)
    expect(warnings).toEqual([])
  })

  it('given to a component that puts it into a <Scroll> or a <Stack>: a warning says what to write, and a height is that', () => {
    const PAGE = 'function Page(props: { wide: boolean; children?: VNodeChild }) { return props.wide ? <Scroll>{props.children}</Scroll> : <Stack>{props.children}</Stack> }'
    const page = (attrs: string) => emit(`<Page wide={props.wide}><Scroll${attrs}>${TEXT}</Scroll></Page>`, PAGE)
    expect(page('').warnings).toEqual([
      expect.stringMatching(/^A vertical <Scroll> inside another one does not scroll by itself on Android: .* the one <Page> puts around its children\. .* give this <Scroll> a height \(style=\{\{ height: 240 \}\}\), and it scrolls in both\.$/),
    ])
    expect(page('').scrolls).toHaveLength(1)
    expect(page(' style={{ height: 240 }}').warnings).toEqual([])
    expect(page(' style={{ height: 240 }}').scrolls).toHaveLength(2)
    const across = emit(`<Strip wide={props.wide}><Scroll axis="horizontal">${TEXT}</Scroll></Strip>`, 'function Strip(props: { wide: boolean; children?: VNodeChild }) { return props.wide ? <Stack>{props.children}</Stack> : <Scroll axis="horizontal">{props.children}</Scroll> }')
    expect(across.warnings).toEqual([expect.stringMatching(/^A horizontal <Scroll> inside another one .* give this <Scroll> a width \(style=\{\{ width: 240 \}\}\)/)])
  })

  const COMPONENT = (name: string, view: string) => `function ${name}(props: { wide: boolean; children?: VNodeChild }) { return ${view} }`
  const WINDOW = COMPONENT('Page', '<Scroll style={{ height: 400 }}>{props.children}</Scroll>')
  const EITHER = COMPONENT('Page', 'props.wide ? <Scroll>{props.children}</Scroll> : <Stack>{props.children}</Stack>')
  const SHELL = COMPONENT('Shell', '<Stack><Page wide={props.wide}>{props.children}</Page></Stack>')
  const given = (name: string, child = `<Scroll>${TEXT}</Scroll>`) => `<${name} wide={props.wide}>${child}</${name}>`

  // The one that scrolls is around every place of the children, so nothing gets lost and there is nothing to say.
  it.each([
    ['its only place scrolls', given('Page'), WINDOW],
    ['both of its places scroll', given('Page'), COMPONENT('Page', 'props.wide ? <Scroll>{props.children}</Scroll> : <Stack><Scroll padding={4}>{props.children}</Scroll></Stack>')],
    ['through a second component', given('Shell'), `${WINDOW}\n${SHELL}`],
    ['a row of its list', given('Page'), COMPONENT('Page', "<For each={['a']} by={(r) => r}>{() => <Stack>{props.children}</Stack>}</For>")],
    ['across the screen', given('Page', `<Scroll axis="horizontal">${TEXT}</Scroll>`), COMPONENT('Page', '<Scroll axis="horizontal">{props.children}</Scroll>')],
  ])('given to a component, no warning: %s', (_which, view, components) => {
    expect(emit(view, components).warnings).toEqual([])
  })

  it.each([
    ['through a second component', given('Shell'), `${EITHER}\n${SHELL}`, 'Shell'],
    ['its other place is in a second component', given('Shell'), `${WINDOW}\n${COMPONENT('Shell', 'props.wide ? <Page wide={props.wide}>{props.children}</Page> : <Stack>{props.children}</Stack>')}`, 'Shell'],
    ['three places', given('Page'), COMPONENT('Page', '<Stack><Scroll>{props.children}</Scroll><Stack>{props.children}</Stack><Scroll>{props.children}</Scroll></Stack>'), 'Page'],
    ['its other place has a height', given('Page'), COMPONENT('Page', 'props.wide ? <Scroll>{props.children}</Scroll> : <Stack style={{ height: 200 }}>{props.children}</Stack>'), 'Page'],
  ])('given to a component that scrolls only one of its places, a warning: %s', (_which, view, components, name) => {
    expect(emit(view, components).warnings).toEqual([expect.stringContaining(`the one <${name}> puts around its children. Where that component puts them into something else`)])
  })
})

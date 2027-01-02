// What stands inside a `<Text>` or a `<Heading>`: words, values and other `<Text>`, written as one text on both platforms. An
// element that has no place in a text stops the build.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'

const app = (jsx: string): string => `import { Button, Heading, Icon, Image, Inline, Link, NativeAndroid, NativeIOS, Text, Web } from '@pyreon/primitives'
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function Badge() {
  return <Text>new</Text>
}

export function App() {
  const on = signal(true)
  const n = signal(2)
  const name = signal<string | null>(null)
  const xs = signal(['a', 'b'])
  const word = signal('')
  const flag = signal<boolean | null>(null)
  const user = signal<{ name: string } | null>(null)

  return (
    ${jsx}
  )
}`

/** The text of the emit from the line of the element on, in one line. */
const emitted = (jsx: string, target: 'swift' | 'kotlin'): string => {
  const { code, warnings } = transform(app(jsx), { target })
  expect(warnings).toEqual([])
  const start = target === 'swift' ? code.indexOf('var body: some View {', code.indexOf('struct App')) : code.lastIndexOf('Text(text = ')

  return code.slice(start).replace(/\s+/g, ' ')
}

/** The colours of the default theme in Swift. */
const DANGER = 'Color(red: 0.8627450980392157, green: 0.14901960784313725, blue: 0.14901960784313725)'
const PRIMARY = 'Color(red: 0.1450980392156863, green: 0.38823529411764707, blue: 0.9215686274509803)'

const RUNS: readonly [name: string, jsx: string, swift: string, kotlin: string][] = [
  ['a text without props joins the words around it', '<Text>a <Text>b</Text> c</Text>', 'Text(verbatim: "a b c")', 'Text(text = "a b c")'],
  ['so does a fragment', '<Text>a <>b {n()}</></Text>', 'Text(verbatim: "a b \\(n)")', 'Text(text = "a b ${n}")'],
  ['<Web> holds nothing here', '<Text>a<Web><Text>b</Text></Web></Text>', 'Text(verbatim: "a")', 'Text(text = "a")'],
  ['what holds nothing leaves the text empty', '<Text><Web>b</Web></Text>', 'Text("")', 'Text(text = "")'],
  [
    'a colour',
    '<Text>a <Text color="danger">b</Text> c</Text>',
    `Text("\\(Text(verbatim: "a "))\\(Text(verbatim: "b").foregroundColor(${DANGER}))\\(Text(verbatim: " c"))")`,
    'Text(text = AnnotatedString.Builder().also { __pyreonRuns -> __pyreonRuns.append("a ") run { __pyreonRuns.pushStyle(SpanStyle(color = Color(0xFFDC2626))) __pyreonRuns.append("b") __pyreonRuns.pop() } __pyreonRuns.append(" c") }.toAnnotatedString())',
  ],
  [
    'a weight, in a heading',
    '<Heading level={2}>a <Text weight="regular">b</Text></Heading>',
    'Text("\\(Text(verbatim: "a "))\\(Text(verbatim: "b").fontWeight(.regular))").font(.title).bold()',
    'Text(text = AnnotatedString.Builder().also { __pyreonRuns -> __pyreonRuns.append("a ") run { __pyreonRuns.pushStyle(SpanStyle(fontWeight = FontWeight.Normal)) __pyreonRuns.append("b") __pyreonRuns.pop() } }.toAnnotatedString(), style = MaterialTheme.typography.h5, fontWeight = FontWeight.Bold)',
  ],
  [
    'a size keeps the weight of the text around it',
    '<Text weight="bold">a <Text size="sm">b</Text></Text>',
    'Text("\\(Text(verbatim: "a "))\\(Text(verbatim: "b").font(.system(size: 14, weight: .bold)))").font(.system(size: 16, weight: .bold))',
    'Text(text = AnnotatedString.Builder().also { __pyreonRuns -> __pyreonRuns.append("a ") run { __pyreonRuns.pushStyle(SpanStyle(fontSize = 14.sp)) __pyreonRuns.append("b") __pyreonRuns.pop() } }.toAnnotatedString(), fontWeight = FontWeight.Bold)',
  ],
  [
    'and that of a style',
    '<Text style={{ fontSize: 20, fontWeight: "bold" }}>a <Text size="sm">b</Text></Text>',
    '\\(Text(verbatim: "b").font(.system(size: 14, weight: .bold)))").font(.system(size: 20, weight: .bold))',
    '__pyreonRuns.pushStyle(SpanStyle(fontSize = 14.sp))',
  ],
  [
    'a run in a run',
    '<Text>a <Text weight="bold">b <Text size="lg" color="danger">c</Text></Text></Text>',
    `Text("\\(Text(verbatim: "a "))\\(Text("\\(Text(verbatim: "b "))\\(Text(verbatim: "c").foregroundColor(${DANGER}).font(.system(size: 20, weight: .bold)))").fontWeight(.bold))")`,
    '__pyreonRuns.append("a ") run { __pyreonRuns.pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) __pyreonRuns.append("b ") run { __pyreonRuns.pushStyle(SpanStyle(color = Color(0xFFDC2626), fontSize = 20.sp)) __pyreonRuns.append("c") __pyreonRuns.pop() } __pyreonRuns.pop() }',
  ],
  [
    'a prop that follows a signal',
    '<Text>a <Text color={on() ? "danger" : "primary"}>b</Text></Text>',
    `.foregroundColor((on ? ${DANGER} : ${PRIMARY}))`,
    '__pyreonRuns.pushStyle(SpanStyle(color = (if (on) Color(0xFFDC2626) else Color(0xFF2563EB))))',
  ],
  [
    'a condition',
    '<Text>a {on() ? <Text weight="bold">{name()}</Text> : "none"}</Text>',
    '\\(on ? Text(verbatim: "\\(pyreonOptionalText(name, ""))").fontWeight(.bold) : Text(verbatim: "none"))',
    'if (on) run { __pyreonRuns.pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) __pyreonRuns.append("${pyreonOptionalText(name, "")}") __pyreonRuns.pop() } else __pyreonRuns.append("none")',
  ],
  ['&& gives nothing when the left side is false', '<Text>a {on() && <Text>b</Text>}</Text>', '\\(on ? Text(verbatim: "b") : Text(""))', 'if (on) __pyreonRuns.append("b") else __pyreonRuns.append("")'],
  ['&& gives the 0 on its left side, as the web does', '<Text>a {n() && <Text>b</Text>}</Text>', ' ? Text(verbatim: "b") : Text(verbatim: "\\(n)"))', '__pyreonRuns.append("b") else __pyreonRuns.append("${n}")'],
  ['?? gives the left side unless it is missing', '<Text>a {name() ?? <Text>none</Text>}</Text>', '\\((name.map { name in Text(verbatim: "\\(name)") } ?? Text(verbatim: "none")))', 'when (val name = name) { null -> __pyreonRuns.append("none") else -> __pyreonRuns.append("${name}") }'],
  ['|| gives the left side unless it is empty', '<Text>a {word() || <Text>none</Text>}</Text>', '\\(!(word).isEmpty ? Text(verbatim: "\\(word)") : Text(verbatim: "none"))', 'if ((word).isNotEmpty()) __pyreonRuns.append("${word}") else __pyreonRuns.append("none")'],
  ['|| gives no word for true', '<Text>a {n() > 1 || <Text>b</Text>}</Text>', '\\(n > 1 ? Text("") : Text(verbatim: "b"))', 'if (n > 1L) __pyreonRuns.append("") else __pyreonRuns.append("b")'],
  ['nor does ??', '<Text>a {flag() ?? <Text>b</Text>}</Text>', '\\(flag == nil ? Text(verbatim: "b") : Text(""))', 'if (flag == null) __pyreonRuns.append("b") else __pyreonRuns.append("")'],
  ['what is for the page alone is left out, as on a text of its own', '<Text>a <Text key="k" class="c" id="i" lang="cs" title="t" data-x="1" aria-hidden="true">b</Text></Text>', 'Text(verbatim: "a b")', 'Text(text = "a b")'],
  ['<Show> with a fallback', '<Text>a <Show when={() => on()} fallback={<Text>c</Text>}>b</Show></Text>', '\\(on ? Text(verbatim: "b") : Text(verbatim: "c"))', 'if (on) __pyreonRuns.append("b") else __pyreonRuns.append("c")'],
  [
    'no character is read as Markdown',
    '<Text>*a* _b_ [c](d) <Text weight="bold">*e*</Text></Text>',
    'Text("\\(Text(verbatim: "*a* _b_ [c](d) "))\\(Text(verbatim: "*e*").fontWeight(.bold))")',
    '__pyreonRuns.append("*a* _b_ [c](d) ") run { __pyreonRuns.pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) __pyreonRuns.append("*e*") __pyreonRuns.pop() }',
  ],
  [
    'the text is one element for a screen reader, and its label covers every run',
    '<Text accessibilityLabel="total">a <Text weight="bold">b</Text></Text>',
    '\\(Text(verbatim: "b").fontWeight(.bold))").accessibilityLabel("total")',
    'pop() } }.toAnnotatedString(), modifier = Modifier.semantics { contentDescription = "total" })',
  ],
]

const STOPS: readonly [name: string, jsx: string, says: RegExp][] = [
  ['an image', '<Heading>t<Image src="https://e.com/a.png" alt="a" /></Heading>', /input\.tsx:19:15: .*`<Image>` stands inside a text.*beside the text in an `<Inline>`/],
  ['an icon in a condition', '<Text>a {on() ? <Icon name="check" /> : null}</Text>', /`<Icon>` stands inside a text/],
  ['a link', '<Text>see <Link to="/x">docs</Link></Text>', /`<Link>` stands inside a text.*does not wrap like a text/],
  ['a component', '<Text>a <Badge /></Text>', /`<Badge>` stands inside a text/],
  ['a list', '<Text>{xs().map((x) => <Text>{x}</Text>)}</Text>', /input\.tsx:19:12: .*A list of elements.*\.join\(', '\)/],
  ['<For>', '<Text><For each={xs()} by={(x) => x}>{(x) => <Text>{x}</Text>}</For></Text>', /`<For>` stands inside a text.*\.join\(', '\)/],
  ['<b>', '<Text>a <b>c</b></Text>', /`<b>` stands inside a text.*`<Text weight="bold">`/],
  ['a function of <Show>', '<Text>a <Show when={user()}>{(u) => <Text>{u.name}</Text>}</Show></Text>', /a function or an operator gives stands inside a text.*Write it as a choice: `\{user\(\) \? /],
  ['a function with a body', '<Text>a {() => { const x = n(); return x > 1 ? <Text>{x}</Text> : null }}</Text>', /Write it as a choice/],
  ['a fallback that is no element', '<Text>a <Show when={on()} fallback="c">b</Show></Text>', /Write the fallback as an element/],
  ['an <Inline>', '<Text>a <Inline><Text>b</Text></Inline></Text>', /`<Inline>` stands inside a text.*Write what it holds into the text itself/],
  ['a prop of the whole text', '<Text>a <Text truncate>b</Text></Text>', /`truncate` on a `<Text>` stands inside a text.*Give the prop to the text around it/],
  ['a spread', '<Text>a <Text {...{ size: "sm" }}>b</Text></Text>', /on a `<Text>` stands inside a text/],
]

describe('the runs of a text', () => {
  it.each(RUNS)('%s', (_name, jsx, swift, kotlin) => {
    expect(emitted(jsx, 'swift')).toContain(swift)
    expect(emitted(jsx, 'kotlin')).toContain(kotlin)
  })

  const ALL = app(`<Inline>\n${RUNS.map(([, jsx]) => jsx).join('\n')}\n</Inline>`)

  it.runIf(isSwiftcAvailable())('Swift accepts all of them', { timeout: 120_000 }, () => {
    expect(validateSwiftWithStubs(transform(ALL, { target: 'swift' }).code)).toMatchObject({ ok: true })
  })
  it.runIf(isSwiftUIAvailable())('so does SwiftUI', { timeout: 120_000 }, () => {
    expect(validateSwiftTypecheck(transform(ALL, { target: 'swift' }).code)).toMatchObject({ ok: true })
  })
  it.runIf(isKotlincAvailable())('Kotlin accepts all of them', { timeout: 120_000 }, () => {
    expect(validateKotlin(transform(ALL, { target: 'kotlin' }).code)).toMatchObject({ ok: true })
  })
})

describe('the app has the names that the runs use', () => {
  // `{length}` read the length of the builder, and an own `append` was called in the place of the builder's.
  it('Android calls the builder by a name of its own', () => {
    const source = `import { Text } from '@pyreon/primitives'
const length = 7
function append(s: string) { return s + '!' }
export function App() {
  const pop = () => append('p')
  const pushStyle = (s: string) => append(s)
  return <Text>{append('x')} <Text weight="bold">{length}{pop()}{pushStyle('y')}</Text></Text>
}`
    const { code, warnings } = transform(source, { target: 'kotlin' })
    expect(warnings).toEqual([])
    const text = code.slice(code.indexOf('Text(text = ')).replace(/\s+/g, ' ')
    expect(text).toContain(
      'AnnotatedString.Builder().also { __pyreonRuns -> __pyreonRuns.append("${append("x")} ") run { __pyreonRuns.pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) __pyreonRuns.append("${length}${pop()}${pushStyle("y")}") __pyreonRuns.pop() } }.toAnnotatedString()',
    )
  })

  it('a run with a size of its own keeps the font of the app', () => {
    const source = `import { Text } from '@pyreon/primitives'
export const App = () => <Text font="Brand">a<Text size="xl">b</Text><Text weight="bold">c<Text size="sm">d</Text></Text></Text>`
    const { code } = transform(source, { target: 'swift', fonts: { Brand: 'Brand-Regular' } })
    expect(code).toContain('Text(verbatim: "b").font(.custom("Brand-Regular", size: 24))')
    expect(code).toContain('Text(verbatim: "d").font(.custom("Brand-Regular", size: 14).weight(.bold))')
    expect(code).toContain('.font(.custom("Brand-Regular", size: 17))')
  })
})

describe('an element that has no place in a text stops the build', () => {
  it.each(STOPS)('%s', (_name, jsx, says) => {
    for (const target of ['swift', 'kotlin'] as const) expect(() => transform(app(jsx), { target }), target).toThrow(says)
  })

  it('only where the platform gets it', () => {
    const jsx = '<Inline><NativeIOS><Text>a <Icon name="check" /></Text></NativeIOS></Inline>'
    expect(() => transform(app(jsx), { target: 'swift' })).toThrow(/`<Icon>` stands inside a text/)
    expect(transform(app(jsx), { target: 'kotlin' }).warnings).toEqual([])
  })
})

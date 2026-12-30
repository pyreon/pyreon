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
    'Text(text = buildAnnotatedString { append("a ") run { pushStyle(SpanStyle(color = MaterialTheme.colors.error)) append("b") pop() } append(" c") })',
  ],
  [
    'a weight, in a heading',
    '<Heading level={2}>a <Text weight="regular">b</Text></Heading>',
    'Text("\\(Text(verbatim: "a "))\\(Text(verbatim: "b").fontWeight(.regular))").font(.title).bold()',
    'Text(text = buildAnnotatedString { append("a ") run { pushStyle(SpanStyle(fontWeight = FontWeight.Normal)) append("b") pop() } }, style = MaterialTheme.typography.h5, fontWeight = FontWeight.Bold)',
  ],
  [
    'a size keeps the weight of the text around it',
    '<Text weight="bold">a <Text size="sm">b</Text></Text>',
    'Text("\\(Text(verbatim: "a "))\\(Text(verbatim: "b").font(.system(size: 14, weight: .bold)))").font(.system(size: 16, weight: .bold))',
    'Text(text = buildAnnotatedString { append("a ") run { pushStyle(SpanStyle(fontSize = 14.sp)) append("b") pop() } }, fontWeight = FontWeight.Bold)',
  ],
  [
    'a run in a run',
    '<Text>a <Text weight="bold">b <Text size="lg" color="danger">c</Text></Text></Text>',
    `Text("\\(Text(verbatim: "a "))\\(Text("\\(Text(verbatim: "b "))\\(Text(verbatim: "c").foregroundColor(${DANGER}).font(.system(size: 20, weight: .bold)))").fontWeight(.bold))")`,
    'append("a ") run { pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) append("b ") run { pushStyle(SpanStyle(color = MaterialTheme.colors.error, fontSize = 20.sp)) append("c") pop() } pop() }',
  ],
  [
    'a prop that follows a signal',
    '<Text>a <Text color={on() ? "danger" : "primary"}>b</Text></Text>',
    `.foregroundColor((on ? ${DANGER} : ${PRIMARY}))`,
    'pushStyle(SpanStyle(color = (if (on) MaterialTheme.colors.error else MaterialTheme.colors.primary)))',
  ],
  [
    'a condition',
    '<Text>a {on() ? <Text weight="bold">{name()}</Text> : "none"}</Text>',
    '\\(on ? Text(verbatim: "\\(pyreonOptionalText(name, ""))").fontWeight(.bold) : Text(verbatim: "none"))',
    'if (on) run { pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) append("${pyreonOptionalText(name, "")}") pop() } else append("none")',
  ],
  ['&& gives nothing when the left side is false', '<Text>a {on() && <Text>b</Text>}</Text>', '\\(on ? Text(verbatim: "b") : Text(""))', 'if (on) append("b") else append("")'],
  ['&& gives the 0 on its left side, as the web does', '<Text>a {n() && <Text>b</Text>}</Text>', ' ? Text(verbatim: "b") : Text(verbatim: "\\(n)"))', 'append("b") else append("${n}")'],
  ['<Show> with a fallback', '<Text>a <Show when={() => on()} fallback={<Text>c</Text>}>b</Show></Text>', '\\(on ? Text(verbatim: "b") : Text(verbatim: "c"))', 'if (on) append("b") else append("c")'],
  [
    'no character is read as Markdown',
    '<Text>*a* _b_ [c](d) <Text weight="bold">*e*</Text></Text>',
    'Text("\\(Text(verbatim: "*a* _b_ [c](d) "))\\(Text(verbatim: "*e*").fontWeight(.bold))")',
    'append("*a* _b_ [c](d) ") run { pushStyle(SpanStyle(fontWeight = FontWeight.Bold)) append("*e*") pop() }',
  ],
  [
    'the text is one element for a screen reader, and its label covers every run',
    '<Text accessibilityLabel="total">a <Text weight="bold">b</Text></Text>',
    '\\(Text(verbatim: "b").fontWeight(.bold))").accessibilityLabel("total")',
    'pop() } }, modifier = Modifier.semantics { contentDescription = "total" })',
  ],
]

const STOPS: readonly [name: string, jsx: string, says: RegExp][] = [
  ['an image', '<Heading>t<Image src="https://e.com/a.png" alt="a" /></Heading>', /input\.tsx:16:15: .*`<Image>` stands inside a text.*beside the text in an `<Inline>`/],
  ['an icon in a condition', '<Text>a {on() ? <Icon name="check" /> : null}</Text>', /`<Icon>` stands inside a text/],
  ['a link', '<Text>see <Link to="/x">docs</Link></Text>', /`<Link>` stands inside a text.*does not wrap like a text/],
  ['a component', '<Text>a <Badge /></Text>', /`<Badge>` stands inside a text/],
  ['a list', '<Text>{xs().map((x) => <Text>{x}</Text>)}</Text>', /input\.tsx:16:12: .*A list of elements.*\.join\(', '\)/],
  ['<For>', '<Text><For each={xs()} by={(x) => x}>{(x) => <Text>{x}</Text>}</For></Text>', /`<For>` stands inside a text.*\.join\(', '\)/],
  ['<b>', '<Text>a <b>c</b></Text>', /`<b>` stands inside a text.*`<Text weight="bold">`/],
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

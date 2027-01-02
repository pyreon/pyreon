// The text in a link has the color and the font of the link's `style`, as the text in an `<a>` does on the web. SwiftUI and
// Compose hand both down from an element to the text in it, so a text with its own keeps its own.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const app = (jsx: string): string => `import { signal } from '@pyreon/reactivity'
import { Heading, Icon, Link, Stack, Text } from '@pyreon/primitives'
export function App() {
  const on = signal(true)
  const shade = signal('#000000')
  return ${jsx}
}`

const emitted = (jsx: string, target: 'swift' | 'kotlin', warned: readonly unknown[] = []): string => {
  const { code, warnings } = transform(app(jsx), { target })
  expect(warnings).toEqual(warned)

  return code
}

/** The link on one line, from its name to its end. */
const link = (style: string, target: 'swift' | 'kotlin', warned?: readonly unknown[]): string =>
  emitted(`<Link to="/a"${style && ` style={${style}}`}>Home</Link>`, target, warned)
    .replaceAll(/\n\s*/g, ' ')
    .replace(/^.*?PyreonLink\("\/a"\) /, '')
    .replace(target === 'swift' ? / \} \}$/ : / \}$/, '')

const GREEN = 'Color(.sRGB, red: 0.000, green: 0.667, blue: 0.000, opacity: 1.000)'
const LOCAL = 'CompositionLocalProvider(LocalContentColor provides '

/** The color of a side without one is that of the text in the link: the tint on an iPhone, where it would be black around the link. */
const open = (color: string): string => `.foregroundStyle(${color}.map { AnyShapeStyle($0) } ?? AnyShapeStyle(HierarchicalShapeStyle.primary))`

/** A style, the modifiers on iOS (with `inside`, those of what the link holds), and what stands around the box of the link on Android. */
const ROWS: readonly [name: string, style: string, swift: string | { readonly inside: string; readonly around: string }, kotlin: readonly string[]][] = [
  ['a color', `{ color: '#00aa00' }`, `.foregroundColor(${GREEN})`, [`${LOCAL}Color(0xFF00AA00), LocalContentAlpha provides 1f)`]],
  [
    'a color that lets half of the light through',
    `{ color: 'rgba(0, 170, 0, 0.5)' }`,
    `.foregroundColor(${GREEN.replace('1.000', '0.500')})`,
    [`${LOCAL}Color(0x8000AA00), LocalContentAlpha provides 0.5f)`],
  ],
  ['a size', '{ fontSize: 20 }', '.font(.system(size: 20))', ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontSize = 20.sp))']],
  ['a size with a unit', `{ fontSize: '20px' }`, '.font(.system(size: 20))', ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontSize = 20.sp))']],
  ['a weight', `{ fontWeight: 'bold' }`, '.fontWeight(.bold)', ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontWeight = FontWeight.Bold))']],
  ['a weight as a number, in parentheses', '({ fontWeight: 600 })', '.fontWeight(.semibold)', ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontWeight = FontWeight.SemiBold))']],
  [
    'italic and spaced letters',
    `{ fontStyle: 'italic', letterSpacing: 2 }`,
    '.italic(true).tracking(2)',
    ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontStyle = FontStyle.Italic, letterSpacing = 2.sp))'],
  ],
  [
    'a color and a font',
    `{ fontWeight: 'bold', color: '#00aa00', fontSize: 20 }`,
    `.foregroundColor(${GREEN}).font(.system(size: 20)).fontWeight(.bold)`,
    [`${LOCAL}Color(0xFF00AA00), LocalContentAlpha provides 1f)`, 'ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold))'],
  ],
  [
    'a style that follows a signal, as the link to the page that is open has',
    `on() ? { fontWeight: 'bold', color: '#00aa00' } : { fontWeight: 'normal' }`,
    { inside: open(`((on) ? ${GREEN} : nil)`), around: '.fontWeight(((on) ? .bold : .regular))' },
    [
      `${LOCAL}(if (on) Color(0xFF00AA00) else LocalContentColor.current), LocalContentAlpha provides (if (on) 1f else LocalContentAlpha.current))`,
      'ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontWeight = (if (on) FontWeight.Bold else FontWeight.Normal)))',
    ],
  ],
  [
    'a color or none',
    `{ color: on() ? undefined : '#00aa00' }`,
    { inside: open(`((on) ? nil : ${GREEN})`), around: '' },
    [`${LOCAL}(if (on) LocalContentColor.current else Color(0xFF00AA00)), LocalContentAlpha provides (if (on) LocalContentAlpha.current else 1f))`],
  ],
  [
    'values that follow a signal',
    `{ fontWeight: on() ? 'bold' : undefined, fontSize: on() ? 20 : 14, fontStyle: on() ? 'italic' : 'normal', letterSpacing: on() ? 2 : undefined }`,
    '.font(((on) ? .system(size: 20) : .system(size: 14))).fontWeight(((on) ? .bold : nil)).italic(((on) ? true : false)).tracking(((on) ? 2 : 0))',
    [
      'ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontSize = (if (on) 20.sp else 14.sp), fontWeight = (if (on) FontWeight.Bold else null), fontStyle = (if (on) FontStyle.Italic else FontStyle.Normal), letterSpacing = (if (on) 2.sp else TextUnit.Unspecified)))',
    ],
  ],
  [
    'a color in each branch',
    `{ color: on() ? '#00aa00' : '#000000' }`,
    `.foregroundColor(((on) ? ${GREEN} : Color(.sRGB, red: 0.000, green: 0.000, blue: 0.000, opacity: 1.000)))`,
    [`${LOCAL}(if (on) Color(0xFF00AA00) else Color(0xFF000000)), LocalContentAlpha provides 1f)`],
  ],
  [
    'a condition in a condition, and the same in both branches',
    `on() ? (shade() === '#000000' ? { fontSize: 20 } : { fontSize: 14 }) : { fontSize: 14 }`,
    '.font(((on) ? ((shade == "#000000") ? .system(size: 20) : .system(size: 14)) : .system(size: 14)))',
    ['ProvideTextStyle(androidx.compose.ui.text.TextStyle(fontSize = (if (on) (if (shade == "#000000") 20.sp else 14.sp) else 14.sp)))'],
  ],
]

const PLAIN_SWIFT = '{ Text("Home") }'
const PLAIN_KOTLIN = 'Box(modifier = Modifier.clickable { navigate() }) { Text(text = "Home") }'

describe('the text in a link', () => {
  it.each(ROWS)('iOS: %s', (_name, style, swift) =>
    expect(link(style, 'swift')).toBe(typeof swift === 'string' ? `${PLAIN_SWIFT}${swift}` : `{ Group ${PLAIN_SWIFT}${swift.inside} }${swift.around}`))
  it.each(ROWS)('Android: %s', (_name, style, _swift, kotlin) =>
    expect(link(style, 'kotlin')).toBe(`{ navigate -> ${kotlin.map((call) => `${call} { `).join('')}${PLAIN_KOTLIN}${' }'.repeat(kotlin.length)} }`))

  it('a link without them is as it was', () => {
    expect(link('', 'swift')).toBe(PLAIN_SWIFT)
    expect(link('', 'kotlin')).toBe(`{ navigate -> ${PLAIN_KOTLIN} }`)
  })

  it('the rest of the style stays on the box of the link', () => {
    const style = `{ padding: 8, color: '#00aa00', background: '#eeeeee' }`
    expect(link(style, 'swift')).toBe(`${PLAIN_SWIFT}.foregroundColor(${GREEN}).padding(8).background(Color(.sRGB, red: 0.933, green: 0.933, blue: 0.933, opacity: 1.000))`)
    expect(link(style, 'kotlin')).toContain('1f) { Box(modifier = Modifier.clickable { navigate() }.background(Color(0xFFEEEEEE)).padding(8.dp)) {')
  })

  it.each([
    [`{ color: 'red' }`, '[color] could not be parsed'],
    [`on() ? { color: 'red' } : { color: 'blue' }`, '[color] could not be parsed'],
    [`{ color: shade() }`, '[color] are not literal'],
    [`{ color: on() ? '#00aa00' : shade() }`, '[color] are not literal'],
    [`{ fontWeight: 800 }`, '[fontWeight]'],
    [`{ fontSize: '2em' }`, '[fontSize]'],
    [`{ fontStyle: 'oblique' }`, '[fontStyle]'],
    [`{ letterSpacing: 'normal' }`, '[letterSpacing]'],
    [`{ textDecoration: 'none' }`, '[textDecoration]'],
  ])('%s is named and nothing of it is written', (style, named) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const code = link(style, target, expect.arrayContaining([expect.stringContaining(named)]) as never)
      expect(code).toBe(target === 'swift' ? PLAIN_SWIFT : `{ navigate -> ${PLAIN_KOTLIN} }`)
    }
  })
})

describe('the platforms take it', () => {
  const ALL = `<Stack>
    ${ROWS.map(([, style]) => `<Link to="/a" style={${style}}>Home</Link>`).join('\n    ')}
    <Link to="/a" style={{ color: '#00aa00', fontWeight: 'bold' }}><Heading>a</Heading><Icon name="check" /><Text color="danger" weight="medium">b</Text></Link>
    <Link to="/a" style={{ color: on() ? '#00aa00' : undefined }}><Heading>a</Heading><Icon name="check" /><Text color="danger">b</Text>{on() && <Text>c</Text>}</Link>
    <Link to="/a" style={{ color: '#00aa00' }} />
    <Link to="/a" style={{ color: on() ? '#00aa00' : undefined }} />
  </Stack>`

  it('Swift', () => expect(validateSwiftWithStubs(emitted(ALL, 'swift'))).toMatchObject({ ok: true }))
  it('Kotlin', () => expect(validateKotlin(emitted(ALL, 'kotlin'))).toMatchObject({ ok: true }))
  it('Kotlin, in an app with a `TextStyle` of its own', () => {
    const own = `interface TextStyle { size: number }
export function Title(props: { look: TextStyle }) { return <Link to="/a" style={{ fontSize: 20 }}>{props.look.size}</Link> }`
    const { code } = transform(`${app('<Title look={{ size: 2 }} />')}\n${own}`, { target: 'kotlin' })
    expect(code).toContain('data class TextStyle(')
    expect(validateKotlin(code)).toMatchObject({ ok: true })
  })

  const routerSource = readFileSync(join(__dirname, '../../../router-swift/Sources/PyreonRouter/Link.swift'), 'utf8')
  /** The link of the router, with as much of a router as it asks for. */
  const LINK = `import SwiftUI
public final class Router { public func push(_ path: String) {} }
extension EnvironmentValues { public var pyreonRouter: Router? { nil } }
${routerSource.replaceAll(/^import .*$/gm, '')}`
  it('SwiftUI', () => expect(validateSwiftTypecheck(`${LINK}\n${emitted(ALL, 'swift')}`)).toMatchObject({ ok: true }))

  it.runIf(isSwiftUIAvailable())('SwiftUI draws the text in the color and the font', { timeout: 180_000 }, () => {
    const WORDS = 'iiiiWWWWmmmm'
    const RED = '.foregroundColor(Color(.sRGB, red: 1, green: 0, blue: 0, opacity: 1))'
    /** What stands in the link, its style, the same drawn as a text of SwiftUI, the color of the `<Stack>` around the link, and the style of its button. */
    const drawn: readonly [name: string, content: string, style: string, as: string, around?: string | undefined, button?: string][] = [
      ['plain', WORDS, '{ padding: 0 }', ''],
      ['a color', WORDS, `{ color: '#00aa00' }`, '.foregroundColor(Color(.sRGB, red: 0, green: 0.667, blue: 0, opacity: 1))'],
      ['a size', WORDS, '{ fontSize: 30 }', '.font(.system(size: 30))'],
      ['a weight', WORDS, `{ fontWeight: 'bold' }`, '.fontWeight(.bold)'],
      ['a size and a weight', WORDS, `{ fontSize: 30, fontWeight: 'bold' }`, '.font(.system(size: 30, weight: .bold))'],
      ['italic', WORDS, `{ fontStyle: 'italic' }`, '.italic()'],
      ['spaced letters', WORDS, '{ letterSpacing: 4 }', '.tracking(4)'],
      ['the branch that is on', WORDS, `on() ? { fontWeight: 'bold' } : { fontSize: 30 }`, '.fontWeight(.bold)'],
      ['the branch that is off', WORDS, `on() ? { padding: 0 } : { padding: 0, fontSize: 30, fontWeight: 'bold', color: '#00aa00' }`, ''],
      ['no color in the branch that is on', WORDS, `{ color: on() ? undefined : '#00aa00' }`, ''],
      ['no color in the branch that is on, in a red stack', WORDS, `{ color: on() ? undefined : '#00aa00' }`, RED, '#ff0000'],
      ['no color in two branches, in a red stack', WORDS, `on() ? (shade() === '#111111' ? { padding: 0, color: '#00aa00' } : { padding: 0 }) : { padding: 0 }`, RED, '#ff0000'],
      ['a color in the branch that is on, in a red stack', WORDS, `{ color: on() ? '#00aa00' : undefined }`, '.foregroundColor(Color(.sRGB, red: 0, green: 0.667, blue: 0, opacity: 1))', '#ff0000'],
      ['no style, in a red stack', WORDS, '{ padding: 0 }', RED, '#ff0000'],
      ['a text with its own color, no color in the branch that is on', `<Text style={{ color: '#0000ff' }}>${WORDS}</Text>`, `{ color: on() ? undefined : '#00aa00' }`, '.foregroundColor(Color(.sRGB, red: 0, green: 0, blue: 1, opacity: 1))', '#ff0000'],
      ['a text with its own color', `<Text style={{ color: '#0000ff' }}>${WORDS}</Text>`, `{ color: '#00aa00' }`, '.foregroundColor(Color(.sRGB, red: 0, green: 0, blue: 1, opacity: 1))'],
      ['a text with its own slant', `<Text style={{ fontStyle: 'italic' }}>${WORDS}</Text>`, `{ fontStyle: 'normal' }`, '.italic()'],
      ['a text with its own size', `<Text size="lg">${WORDS}</Text>`, '{ fontSize: 30 }', '.font(.system(size: 20))'],
      // In a button that gives its text a tint itself. That of an iPhone takes the color from around it first, and no Mac draws that one.
      ['alone with a tint, no color in the branch that is on', WORDS, `{ color: on() ? undefined : '#00aa00' }`, '', undefined, 'Tinted()'],
      ['alone with a tint, a color in the branch that is on', WORDS, `{ color: on() ? '#00aa00' : undefined }`, '.foregroundColor(Color(.sRGB, red: 0, green: 0.667, blue: 0, opacity: 1))', undefined, 'Tinted()'],
      ['a text with a size in a bold link', `<Text size="lg">${WORDS}</Text>`, `{ fontWeight: 'bold' }`, '.font(.system(size: 20, weight: .bold))'],
    ]
    const inStack = (jsx: string, color?: string): string => (color ? `<Stack style={{ color: '${color}' }}>${jsx}</Stack>` : jsx)
    // A Mac draws a frame around a button, iOS does not: `.plain` leaves it out, and `Tinted` too.
    const program = `${LINK}
struct Tinted: ButtonStyle { func makeBody(configuration: Configuration) -> some View { configuration.label.foregroundStyle(.tint) } }
@MainActor func drawn<V: View>(_ view: V) -> Data { ImageRenderer(content: view.fixedSize()).cgImage!.dataProvider!.data! as Data }
${drawn.map(([, content, style, , around], i) => `enum Row${i} {\n${emitted(inStack(`<Link to="/a" style={${style}}>${content}</Link>`, around), 'swift')}\n}`).join('\n')}
@main struct Main {
  @MainActor static func main() {
    let named: [Data] = [${drawn.map(([, , , as, , button = '.plain']) => `drawn(Button(action: {}) { Text(verbatim: "${WORDS}")${as} }.buttonStyle(${button}))`).join(', ')}]
    let written: [Data] = [${drawn.map(([, , , , , button = '.plain'], i) => `drawn(Row${i}.App().buttonStyle(${button}))`).join(', ')}]
    for i in named.indices { print(named[i] == written[i] ? "same" : "different") }
    print(Set(named).count)
  }
}
`
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-link-text-'))
    try {
      writeFileSync(join(dir, 'rows.swift'), program)
      execFileSync('swiftc', ['-parse-as-library', '-suppress-warnings', '-target', 'arm64-apple-macosx14.0', '-o', join(dir, 'rows'), join(dir, 'rows.swift')], { stdio: 'pipe' })
      const lines = execFileSync(join(dir, 'rows'), { encoding: 'utf8' }).trim().split('\n')
      expect(Object.fromEntries(drawn.map(([name], i) => [name, lines[i]]))).toEqual(Object.fromEntries(drawn.map(([name]) => [name, 'same'])))
      // Rows that differ are drawn differently, or the comparison would say nothing.
      expect(Number(lines.at(-1))).toBe(new Set(drawn.map(([, , , as, , button]) => as || button)).size)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

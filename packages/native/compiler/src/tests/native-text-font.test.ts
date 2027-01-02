// The font and the color of a `<Text>`: its props, and the same in its `style`, which wins. The web sets each of them by itself,
// and so does Compose. SwiftUI has ONE font for a text, and of two `.font(…)` or two colors it draws the first. So the same rows
// are read on all three, and iOS draws them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Heading } from '../../../../core/primitives/src/web/Heading'
import { Icon } from '../../../../core/primitives/src/web/Icon'
import { Text } from '../../../../core/primitives/src/web/Text'
import type { TextProps } from '../../../../core/primitives/src/types/content'
import { isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/** What a text says about its font and its color. What it does not say is the platform's own. */
interface Said {
  readonly size?: number
  readonly weight?: 'regular' | 'medium' | 'semibold' | 'bold'
  readonly family?: string
  /** `#rrggbb`. */
  readonly color?: string
}

const RED = '#dc2626'
const BLUE = '#0000ff'

const ROWS: readonly [name: string, props: Omit<TextProps, 'children'>, said: Said][] = [
  ['a size', { size: 'lg' }, { size: 20 }],
  ['a weight', { weight: 'bold' }, { weight: 'bold' }],
  ['a size and a weight', { size: 'lg', weight: 'medium' }, { size: 20, weight: 'medium' }],
  ['the size of a style', { style: { fontSize: 20 } }, { size: 20 }],
  ['the weight of a style', { style: { fontWeight: 'bold' } }, { weight: 'bold' }],
  ['the weight of a style as a number', { style: { fontWeight: 600 } }, { weight: 'semibold' }],
  ['both of a style', { style: { fontSize: 20, fontWeight: 'bold' } }, { size: 20, weight: 'bold' }],
  ['a weight, and the size of a style', { weight: 'bold', style: { fontSize: 20 } }, { size: 20, weight: 'bold' }],
  ['a size, and the weight of a style', { size: 'lg', style: { fontWeight: 'bold' } }, { size: 20, weight: 'bold' }],
  ['a style wins over the props', { size: 'xl', weight: 'bold', style: { fontSize: 14, fontWeight: 'normal' } }, { size: 14, weight: 'regular' }],
  ['a font', { font: 'Brand' }, { family: 'Brand' }],
  ['a font and a size', { font: 'Brand', size: 'lg' }, { family: 'Brand', size: 20 }],
  ['a font and a weight', { font: 'Brand', weight: 'bold' }, { family: 'Brand', weight: 'bold' }],
  ['a font, and the size of a style', { font: 'Brand', style: { fontSize: 20 } }, { family: 'Brand', size: 20 }],
  ['a font, and both of a style', { font: 'Brand', style: { fontSize: 20, fontWeight: 'bold' } }, { family: 'Brand', size: 20, weight: 'bold' }],
  ['a font and a weight, and the size of a style', { font: 'Brand', weight: 'bold', style: { fontSize: 20 } }, { family: 'Brand', size: 20, weight: 'bold' }],
  ['a color', { color: 'danger' }, { color: RED }],
  ['the color of a style', { style: { color: BLUE } }, { color: BLUE }],
  ['a color, and the color of a style', { color: 'danger', style: { color: BLUE } }, { color: BLUE }],
  ['a color, and the size of a style', { color: 'danger', style: { fontSize: 20 } }, { size: 20, color: RED }],
]

const WORDS = 'iiiiWWWWmmmm'
/** A font that every Mac has stands in for the one of the app. */
const BRAND = 'Helvetica'
/** The size that iOS gets for a font of the app without one. The font of the system needs none. */
const APP_FONT_SIZE = 17

const jsxOf = (props: object): string =>
  `<Text${Object.entries(props)
    .map(([name, value]) => (typeof value === 'string' ? ` ${name}="${value}"` : ` ${name}={${JSON.stringify(value)}}`))
    .join('')}>${WORDS}</Text>`

const emitted = (jsx: string, target: 'swift' | 'kotlin', head = ''): string => {
  const source = `import { signal } from '@pyreon/reactivity'\nimport { Stack, Text } from '@pyreon/primitives'\nexport function App() {\n  ${head}\n  return ${jsx}\n}`
  const { code, warnings } = transform(source, { target, fonts: { Brand: BRAND } })
  expect(warnings).toEqual([])

  return code
}

const WEIGHTS: Readonly<Record<string, Said['weight']>> = { '400': 'regular', '500': 'medium', '600': 'semibold', '700': 'bold', normal: 'regular', bold: 'bold' }

/** What was found, without what is missing. */
const said = (size: string | undefined, weight: Said['weight'], family: string | undefined, color: string | undefined): Said => ({
  ...(size === undefined ? {} : { size: Number(size) }),
  ...(weight === undefined ? {} : { weight }),
  ...(family === undefined ? {} : { family }),
  ...(color === undefined ? {} : { color }),
})

/** The color that SwiftUI draws: the first. Each part of it is a number from 0 to 1. */
const firstColor = (line: string): string | undefined => {
  const parts = /\.foregroundColor\(Color\((?:\.sRGB, )?red: ([\d.]+), green: ([\d.]+), blue: ([\d.]+)/.exec(line)?.slice(1)

  return parts && `#${parts.map((part) => Math.round(Number(part) * 255).toString(16).padStart(2, '0')).join('')}`
}

const styleOnTheWeb = (drawn: unknown): Record<string, string | number> => {
  const { style } = (drawn as { props: { style: unknown } }).props

  return (typeof style === 'function' ? style() : style) as Record<string, string | number>
}

const onTheWeb = (props: object): Said => {
  const read = styleOnTheWeb(Text({ ...props, children: WORDS } as TextProps))
  const of = (css: string, js: string): string | undefined => (read[js] ?? read[css])?.toString()

  return said(of('font-size', 'fontSize')?.replace('px', ''), WEIGHTS[of('font-weight', 'fontWeight') ?? ''], of('font-family', 'fontFamily'), of('color', 'color'))
}

const onIOS = (props: object): Said => {
  const line = emitted(jsxOf(props), 'swift').split('\n').find((l) => l.includes(WORDS))!
  for (const name of ['.font(', '.fontWeight(']) expect(line.split(name).length, line).toBeLessThan(3)
  const family = line.includes(`.custom("${BRAND}", `) ? 'Brand' : undefined
  const size = /\.(?:system\(|custom\("[^"]+", )size: (\d+)/.exec(line)?.[1]
  expect(size !== undefined, `${line}: a font of SwiftUI has a size`).toBe(line.includes('.font('))

  return said(family && Number(size) === APP_FONT_SIZE ? undefined : size, /weight(?:: |\()\.(\w+)/i.exec(line)?.[1] as Said['weight'], family, firstColor(line))
}

const onAndroid = (props: object): Said => {
  const line = emitted(jsxOf(props), 'kotlin').split('\n').find((l) => l.includes(WORDS))!
  for (const name of ['fontSize', 'fontWeight', 'fontFamily', 'color']) expect(line.split(`${name} = `).length, line).toBeLessThan(3)
  const weight = /fontWeight = FontWeight\.(\w+)/.exec(line)?.[1]?.toLowerCase()

  return said(/fontSize = (\d+)\.sp/.exec(line)?.[1], (weight === 'normal' ? 'regular' : weight) as Said['weight'], line.includes('fontFamily = pyreonFont("brand")') ? 'Brand' : undefined, /color = Color\(0xFF(\w{6})\)/.exec(line)?.[1]?.toLowerCase().replace(/^/, '#'))
}

describe('the font and the color of a text', () => {
  it.each(ROWS)('the web: %s', (_name, props, expected) => expect(onTheWeb(props)).toEqual(expected))
  it.each(ROWS)('iOS: %s', (_name, props, expected) => expect(onIOS(props)).toEqual(expected))
  it.each(ROWS)('Android: %s', (_name, props, expected) => expect(onAndroid(props)).toEqual(expected))
})

describe('a color beside the color of a style, on other elements', () => {
  const both = { color: 'danger', style: { color: BLUE } } as const
  const jsx = (element: string): string => `<${element} color="danger" style={{ color: '${BLUE}' }}`
  const lineOf = (code: string, has: string): string => code.split('\n').find((l) => l.includes(has))!

  it('a heading: the style wins', () => {
    expect(styleOnTheWeb(Heading({ ...both, children: WORDS })).color).toBe(BLUE)
    expect(firstColor(lineOf(emitted(`${jsx('Heading')}>${WORDS}</Heading>`, 'swift'), WORDS))).toBe(BLUE)
  })
  // A `<Heading>` on Android takes no color from a style.
  it.each([['Text', 'swift'], ['Text', 'kotlin'], ['Heading', 'swift']] as const)('%s, %s: a style in parentheses is the same style', (element, target) => {
    const line = (style: string): string => lineOf(emitted(`<${element} color="danger" style={${style}}>${WORDS}</${element}>`, target, 'const on = signal(true)'), WORDS)
    for (const style of [`{ color: '${BLUE}', padding: 4 }`, `on() ? { color: '${BLUE}' } : { color: '#00ff00' }`]) expect(line(`(${style})`)).toBe(line(style))
    if (target === 'swift') expect(firstColor(line(`({ color: '${BLUE}' })`))).toBe(BLUE)
  })
  it('an icon: the prop wins, it is the fill', () => {
    expect(styleOnTheWeb(Icon({ ...both, name: 'check' }))).toMatchObject({ fill: RED, color: BLUE })
    expect(firstColor(lineOf(emitted(`${jsx('Icon')} name="check" />`, 'swift'), 'Image('))).toBe(RED)
  })
})

describe('the platforms take it', () => {
  const ALL = `<Stack>
    ${ROWS.map(([, props]) => jsxOf(props)).join('\n    ')}
    <Text weight={on() ? 'bold' : 'regular'} style={{ fontSize: 20 }}>a</Text>
    <Text size={on() ? 'sm' : 'lg'} style={{ fontWeight: 'bold' }}>b</Text>
    <Text font="Brand" size={on() ? 'sm' : 'lg'} weight={on() ? 'bold' : 'regular'}>c</Text>
    <Text color="danger" style={on() ? { color: '${BLUE}' } : { color: '#00ff00' }}>d</Text>
    <Text weight={on() ? 'bold' : 'regular'}>e</Text>
    <Text weight="bold" truncate>f</Text>
  </Stack>`
  const code = (target: 'swift' | 'kotlin'): string => emitted(ALL, target, 'const on = signal(true)')

  it('a prop that follows a signal stands in the same font', () => {
    expect(code('swift')).toContain('Text("a").font(.system(size: 20)).fontWeight((on ? .bold : .regular))')
    expect(code('swift')).toContain('Text("b").font(.system(size: (on ? 14 : 20))).fontWeight(.bold)')
    expect(code('swift')).toContain(`Text("c").font(.custom("${BRAND}", size: (on ? 14 : 20))).fontWeight((on ? .bold : .regular))`)
    expect(code('swift')).toMatch(/Text\("d"\)\.foregroundColor\(\(\(on\) \? Color\(\.sRGB, red: 0\.000, green: 0\.000, blue: 1\.000[^?]+: Color\(\.sRGB, red: 0\.000, green: 1\.000, blue: 0\.000[^.]+\.000\)\)\)$/m)
    expect(code('swift')).toContain('Text("e").fontWeight((on ? .bold : .regular))')
    expect(code('kotlin')).toContain('Text(text = "a", fontSize = 20.sp, fontWeight = (if (on) FontWeight.Bold else FontWeight.Normal))')
  })
  it('Swift', () => expect(validateSwiftWithStubs(code('swift'))).toMatchObject({ ok: true }))
  it('Kotlin', () => expect(validateKotlin(code('kotlin'))).toMatchObject({ ok: true }))
  it('SwiftUI', () => expect(validateSwiftTypecheck(code('swift'))).toMatchObject({ ok: true }))

  it.runIf(isSwiftUIAvailable())('SwiftUI draws each row with the font and the color that it names', { timeout: 180_000 }, () => {
    const rows: (readonly [name: string, props: object, around: string, as: Said])[] = [
      ...ROWS.map(([name, props, as]) => [name, props, '', as] as const),
      ['a weight keeps the size around it', { weight: 'bold' }, '.font(.system(size: 20))', { size: 20, weight: 'bold' }],
      // What stands around the text is a link or a container with a weight.
      ['its own weight in a bold one', { weight: 'medium' }, '.fontWeight(.bold)', { weight: 'medium' }],
      ['its own size and weight in a bold one', { size: 'lg', weight: 'medium' }, '.fontWeight(.bold)', { size: 20, weight: 'medium' }],
      ['the same in its style', { style: { fontSize: 20, fontWeight: 'normal' } }, '.fontWeight(.bold)', { size: 20, weight: 'regular' }],
      ['bold with a size in a light one', { size: 'lg', weight: 'bold' }, '.fontWeight(.light)', { size: 20, weight: 'bold' }],
      ['a font of the app, regular in a bold one', { font: 'Brand', size: 'lg', weight: 'regular' }, '.fontWeight(.bold)', { family: 'Brand', size: 20, weight: 'regular' }],
      ['a size and no weight in a bold one', { size: 'lg' }, '.fontWeight(.bold)', { size: 20, weight: 'bold' }],
      ['nothing of its own in a bold one', {}, '.fontWeight(.bold)', { weight: 'bold' }],
      ['a weight of a text that is cut', { weight: 'bold', truncate: true }, '', { weight: 'bold' }],
      ['a size and a weight of a text that is cut', { size: 'lg', weight: 'bold', truncate: true }, '', { size: 20, weight: 'bold' }],
    ]
    const program = `import SwiftUI
@MainActor func drawn<V: View>(_ view: V) -> Data { ImageRenderer(content: view.fixedSize()).cgImage!.dataProvider!.data! as Data }
${rows.map(([, props], i) => `enum Row${i} {\n${emitted(jsxOf(props), 'swift')}\n}`).join('\n')}
@main struct Main {
  @MainActor static func main() {
    let named: [Data] = [${rows.map(([, , , as]) => `drawn(Text(verbatim: "${WORDS}")${named(as)})`).join(', ')}]
    let written: [Data] = [${rows.map(([, , around], i) => `drawn(Row${i}.App()${around})`).join(', ')}]
    for i in named.indices { print(named[i] == written[i] ? "same" : "different") }
    print(Set(named).count)
  }
}
`
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-text-font-'))
    try {
      writeFileSync(join(dir, 'rows.swift'), program)
      execFileSync('swiftc', ['-parse-as-library', '-suppress-warnings', '-target', 'arm64-apple-macosx14.0', '-o', join(dir, 'rows'), join(dir, 'rows.swift')], { stdio: 'pipe' })
      const lines = execFileSync(join(dir, 'rows'), { encoding: 'utf8' }).trim().split('\n')
      expect(Object.fromEntries(rows.map(([name], i) => [name, lines[i]]))).toEqual(Object.fromEntries(rows.map(([name]) => [name, 'same'])))
      // Rows that differ are drawn differently, or the comparison would say nothing.
      expect(Number(lines.at(-1))).toBe(new Set(rows.map(([, , , as]) => named(as))).size)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/** The font of a row by its name on the Mac, and its color, without the modifiers that the emit writes. */
function named({ size, weight, family, color }: Said): string {
  const face = `Font(CTFontCreateWithName("${BRAND}${weight === 'bold' ? '-Bold' : ''}" as CFString, ${size ?? APP_FONT_SIZE}, nil))`
  const system = size === undefined ? '.body' : `.system(size: ${size})`
  const font = family === undefined ? `${system}.weight(.${weight ?? 'regular'})` : face
  const parts = color && [1, 3, 5].map((at) => `${parseInt(color.slice(at, at + 2), 16)} / 255`)

  return `${(family ?? size ?? weight) === undefined ? '' : `.font(${font})`}${parts ? `.foregroundColor(Color(red: ${parts[0]}, green: ${parts[1]}, blue: ${parts[2]}))` : ''}`
}

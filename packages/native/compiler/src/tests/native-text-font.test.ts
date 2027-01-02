// The font of a `<Text>`: its `font`, `size` and `weight`, and the `fontSize` and `fontWeight` of its `style`. The web sets each
// of them by itself, and so does Compose. SwiftUI has ONE font for a text, and a second `.font(…)` replaces the first. So the
// same rows are read on all three, and iOS draws them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Text } from '../../../../core/primitives/src/web/Text'
import type { TextProps } from '../../../../core/primitives/src/types/content'
import { isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/** What a text says about its font. What it does not say is the platform's own. */
interface Said {
  readonly size?: number
  readonly weight?: 'regular' | 'medium' | 'semibold' | 'bold'
  readonly family?: string
}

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
]

const WORDS = 'iiiiWWWWmmmm'
/** A font that every Mac has stands in for the one of the app. */
const BRAND = 'Helvetica'
/** The sizes that iOS gets for a text without one: the system's font, and a font of the app. */
const NO_SIZE = { system: 16, app: 17 }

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
const said = (size: string | undefined, weight: Said['weight'], family: string | undefined): Said => ({
  ...(size === undefined ? {} : { size: Number(size) }),
  ...(weight === undefined ? {} : { weight }),
  ...(family === undefined ? {} : { family }),
})

const onTheWeb = (props: object): Said => {
  const { style } = (Text({ ...props, children: WORDS } as TextProps) as unknown as { props: { style: unknown } }).props
  const read = (typeof style === 'function' ? style() : style) as Record<string, string | number>
  const of = (css: string, js: string): string | undefined => (read[js] ?? read[css])?.toString()

  return said(of('font-size', 'fontSize')?.replace('px', ''), WEIGHTS[of('font-weight', 'fontWeight') ?? ''], of('font-family', 'fontFamily'))
}

const onIOS = (props: object): Said => {
  const line = emitted(jsxOf(props), 'swift').split('\n').find((l) => l.includes(WORDS))!
  expect(line.match(/\.font\(/g), line).toHaveLength(1)
  const family = line.includes(`.custom("${BRAND}", `) ? 'Brand' : undefined
  const size = /\.(?:system\(|custom\("[^"]+", )size: (\d+)/.exec(line)?.[1]
  expect(size, `${line}: a font of SwiftUI has a size`).toBeDefined()

  return said(Number(size) === (family ? NO_SIZE.app : NO_SIZE.system) ? undefined : size, /weight(?:: |\()\.(\w+)/.exec(line)?.[1] as Said['weight'], family)
}

const onAndroid = (props: object): Said => {
  const line = emitted(jsxOf(props), 'kotlin').split('\n').find((l) => l.includes(WORDS))!
  for (const name of ['fontSize', 'fontWeight', 'fontFamily']) expect(line.split(`${name} = `).length, line).toBeLessThan(3)
  const weight = /fontWeight = FontWeight\.(\w+)/.exec(line)?.[1]?.toLowerCase()

  return said(/fontSize = (\d+)\.sp/.exec(line)?.[1], (weight === 'normal' ? 'regular' : weight) as Said['weight'], line.includes('fontFamily = pyreonFont("brand")') ? 'Brand' : undefined)
}

describe('the font of a text', () => {
  it.each(ROWS)('the web: %s', (_name, props, expected) => expect(onTheWeb(props)).toEqual(expected))
  it.each(ROWS)('iOS: %s', (_name, props, expected) => expect(onIOS(props)).toEqual(expected))
  it.each(ROWS)('Android: %s', (_name, props, expected) => expect(onAndroid(props)).toEqual(expected))
})

describe('the platforms take it', () => {
  const ALL = `<Stack>
    ${ROWS.map(([, props]) => jsxOf(props)).join('\n    ')}
    <Text weight={on() ? 'bold' : 'regular'} style={{ fontSize: 20 }}>a</Text>
    <Text size={on() ? 'sm' : 'lg'} style={{ fontWeight: 'bold' }}>b</Text>
    <Text font="Brand" size={on() ? 'sm' : 'lg'} weight={on() ? 'bold' : 'regular'}>c</Text>
  </Stack>`
  const code = (target: 'swift' | 'kotlin'): string => emitted(ALL, target, 'const on = signal(true)')

  it('a prop that follows a signal stands in the same font', () => {
    expect(code('swift')).toContain('Text("a").font(.system(size: 20, weight: (on ? .bold : .regular)))')
    expect(code('swift')).toContain('Text("b").font(.system(size: (on ? 14 : 20), weight: .bold))')
    expect(code('swift')).toContain(`Text("c").font(.custom("${BRAND}", size: (on ? 14 : 20)).weight((on ? .bold : .regular)))`)
    expect(code('kotlin')).toContain('Text(text = "a", fontSize = 20.sp, fontWeight = (if (on) FontWeight.Bold else FontWeight.Normal))')
  })
  it('Swift', () => expect(validateSwiftWithStubs(code('swift'))).toMatchObject({ ok: true }))
  it('Kotlin', () => expect(validateKotlin(code('kotlin'))).toMatchObject({ ok: true }))
  it('SwiftUI', () => expect(validateSwiftTypecheck(code('swift'))).toMatchObject({ ok: true }))

  it.runIf(isSwiftUIAvailable())('SwiftUI draws each row as the font that it names', { timeout: 180_000 }, () => {
    const names = ROWS.map(([name]) => name)
    const program = `import SwiftUI
@MainActor func drawn<V: View>(_ view: V) -> Data { ImageRenderer(content: view.fixedSize()).cgImage!.dataProvider!.data! as Data }
${ROWS.map(([, props], i) => `enum Row${i} {\n${emitted(jsxOf(props), 'swift')}\n}`).join('\n')}
@main struct Main {
  @MainActor static func main() {
    let named: [Data] = [${ROWS.map(([, , s]) => `drawn(Text(verbatim: "${WORDS}").font(${referenceFont(s)}))`).join(', ')}]
    let written: [Data] = [${ROWS.map((_, i) => `drawn(Row${i}.App())`).join(', ')}]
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
      expect(Object.fromEntries(names.map((name, i) => [name, lines[i]]))).toEqual(Object.fromEntries(names.map((name) => [name, 'same'])))
      // Fonts that differ are drawn differently, or the comparison would say nothing.
      expect(Number(lines.at(-1))).toBe(new Set(ROWS.map(([, , s]) => referenceFont(s))).size)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/** The font of a row by its name on the Mac, without the modifiers that the emit writes. */
function referenceFont({ size, weight = 'regular', family }: Said): string {
  return family === undefined
    ? `.system(size: ${size ?? NO_SIZE.system}, weight: .${weight})`
    : `Font(CTFontCreateWithName("${BRAND}${weight === 'bold' ? '-Bold' : ''}" as CFString, ${size ?? NO_SIZE.app}, nil))`
}

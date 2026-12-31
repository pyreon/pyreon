/** 0.63: the keys for the sides of a border have the CSS names. */
import { describe, expect, it } from 'vitest'
import { unistyleCssNames } from '../codemods/unistyle-css-names'

type Files = Record<string, string>

const run = (files: Files) => unistyleCssNames.transformProject('/app', Object.entries(files).map(([path, source]) => ({ path, source })), 'pyreon upgrade')

/** The files after the change, and what is listed as `file:line first words`. A second run changes nothing. */
function migrate(files: Files): { files: Files; listed: string[] } {
  const found = run(files)
  const next = { ...files, ...Object.fromEntries(found.files.map((f) => [f.path, f.next])) }
  expect(run(next).files).toEqual([])

  return { files: next, listed: found.byHand.map(({ path, line, message }) => `${path}:${line} ${message.split(/[:.] /)[0]}`) }
}

/** One file with one definition. */
const one = (code: string): string => {
  const { files, listed } = migrate({ 'src/a.ts': code })
  expect(listed).toEqual([])

  return files['src/a.ts']!
}

const ELSEWHERE = 'if this is a style of Pyreon'

describe('unistyle-css-names renames', () => {
  it.each([
    ['borderWidthTop', 'borderTopWidth'],
    ['borderStyleRight', 'borderRightStyle'],
    ['borderColorBottom', 'borderBottomColor'],
    ['borderWidthX', 'borderXWidth'],
    ['borderColorY', 'borderYColor'],
    ['borderRadiusTop', 'borderTopRadius'],
    ['borderRadiusTopLeft', 'borderTopLeftRadius'],
    ['borderRadiusBottomRight', 'borderBottomRightRadius'],
  ])('%s to %s', (old, name) => {
    expect(one(`export const A = el.theme({ ${old}: 1 })\n`)).toBe(`export const A = el.theme({ ${name}: 1 })\n`)
  })

  it('a chain, with its callbacks, groups, values per breakpoint and dimensions of the app', () => {
    const source = `export const A = el
  .config({ name: 'A' })
  .theme((t, m) => ({
    borderWidthTop: { xs: 1, md: 2 }, // the line on top
    'borderColorTop': m('red', 'blue'),
    hover: { borderColorTop: t.accent },
  }))
  .states((t) => {
    if (t.flat) return { error: { borderWidthTop: 0 } }
    return { error: { borderStyleTop: 'dashed' }, ok: null }
  })
  .tones(({ tones }) => Object.fromEntries(tones.map((tone) => [tone, { borderColorTop: tone }])))
  .params({ line: (n) => ({ borderWidthBottom: n }) })
  .theme({ ...(flat ? { borderWidthLeft: 0 } : null), nested: { borderRadiusLeft: 4 } })
`
    expect(one(source)).toBe(
      source.replaceAll(/border(Width|Color|Style|Radius)(Top|Bottom|Left)/g, 'border$2$1'),
    )
  })

  it('what a definition gets from a constant, a function, another file and a list', () => {
    const { files, listed } = migrate({
      'src/card.ts': `import { bottom, looks, topLine } from './lines'
const own = { borderWidthLeft: 1 } as const
export const Card = el.theme((t) => ({ ...topLine(t), ...own, ...bottom })).states(() => looks).multiple({ a: [own, looks.on][0] })
`,
      'src/lines.ts': `import { line } from './more'
export const topLine = (t: Theme) => ({ borderWidthTop: 1, borderColorTop: t.border })
export function never() { return 1 }
export { line as bottom }
export const looks = { on: { borderStyleX: 'solid' } }
`,
      'src/more.ts': `export const line = Object.assign({}, { borderWidthBottom: 1 })\n`,
    })
    expect(listed).toEqual([])
    expect(files['src/card.ts']).toContain('own = { borderLeftWidth: 1 }')
    expect(files['src/lines.ts']).toContain('({ borderTopWidth: 1, borderTopColor: t.border })')
    expect(files['src/lines.ts']).toContain("{ borderXStyle: 'solid' }")
    expect(files['src/more.ts']).toContain('{ borderBottomWidth: 1 }')
  })

  it('what a helper of the project hands on', () => {
    const source = `const variant = (style: (tone: Tone) => Style) => cached((t) => style(tonesOf(t)))
const pick = (style: Style) => ({ ...style, color: 'red' })
el.variants((t) => ({ solid: variant((tone) => ({ borderWidthLeft: 0, focus: { borderColorLeft: tone.fill } })), flat: pick({ borderWidthTop: 0 }) }))
`
    expect(one(source)).toBe(source.replaceAll(/border(Width|Color)(Top|Left)/g, 'border$2$1'))
  })

  it('what `styles()` gets, and a value with the type of a style', () => {
    const source = `import { type ITheme as Look, styles as draw } from '@pyreon/unistyle'
draw({ theme: { borderWidthTop: 1 }, css })
const a: Look = { borderWidthTop: 1 }
const b = { borderWidthTop: 1 } satisfies Look
const c: Record<string, Look> = { on: { borderWidthTop: 1 } }
const d = (): Look => ({ borderWidthTop: 1 })
`
    expect(one(source)).toBe(source.replaceAll('borderWidthTop', 'borderTopWidth'))
  })

  it('a short key keeps its variable, and a value that was renamed is read by its new name', () => {
    expect(one("const borderWidthTop = 1\nexport const A = el.theme({ borderWidthTop, color: 'red' })\n")).toBe(
      "const borderWidthTop = 1\nexport const A = el.theme({ borderTopWidth: borderWidthTop, color: 'red' })\n",
    )
    expect(one('const line = { borderWidthTop: 1 }\nexport const A = el.theme(line)\nexport const height = 40 + line.borderWidthTop\n')).toBe(
      'const line = { borderTopWidth: 1 }\nexport const A = el.theme(line)\nexport const height = 40 + line.borderTopWidth\n',
    )
  })

  it('keeps comments and line ends', () => {
    expect(one('el.theme({\r\n  // top\r\n  borderWidthTop: 1, /* why */\r\n})\r\n')).toBe('el.theme({\r\n  // top\r\n  borderTopWidth: 1, /* why */\r\n})\r\n')
  })
})

describe('unistyle-css-names lists', () => {
  it('what it cannot tell from a style, and changes none of it', () => {
    const source = `interface Tokens { borderWidthTop: number }
const { borderWidthTop, borderColorTop: top } = tokens
const keys = ['borderStyleTop']
const props = { borderWidthTop: 1 }
export const read = (t: Tokens) => t.borderWidthTop + t['borderWidthLeft'] + borderWidthTop
const line = ({ borderWidthTop: size }: Tokens) => ({ paddingTop: size })
el.theme({ ...line({ borderWidthTop: 1 }) })
`
    const { files, listed } = migrate({ 'src/a.ts': source })
    expect(files['src/a.ts']).toBe(source)
    expect(listed).toEqual([1, 2, 2, 3, 4, 5, 5, 6, 7].map((line) => `src/a.ts:${line} ${ELSEWHERE}`))
  })

  it.each([
    // 0.62 wrote the old names where the first of them, or the whole, stands
    ['{ borderWidthTop: 1, borderTopWidth: 2 }', 'borderTopWidth'],
    ['{ borderTopWidth: 2, borderWidthTop: 1 }', 'borderWidthTop'],
    ['{ borderWidth: 3, borderTopWidth: 2, borderWidthTop: 1 }', 'borderTopWidth'],
    ['{ borderWidthLeft: 3, borderTopWidth: 2, borderWidthTop: 1 }', 'borderTopWidth'],
  ])('a style with both names, with the one that 0.62 drew: %s', (style, name) => {
    const { files, byHand } = run({ 'src/a.ts': `el.theme(${style})\n` })
    expect(byHand).toHaveLength(1)
    expect(byHand[0]!.message).toContain(`with the value of \`${name}\``)
    expect(files.map((f) => f.next).join('')).not.toContain('borderWidthTop: 1, borderWidthTop')
  })

  it('a side that wins now over a whole written behind it, only where 0.62 drew both', () => {
    const { listed } = migrate({
      'src/a.ts': `el.theme({ borderTopWidth: 0, borderWidth: 1 })
el.theme({ borderWidth: 1, borderTopWidth: 0 })
el.theme({ borderTopLeftRadius: 0, borderRadius: 4 })
el.theme({ borderLeftColor: 'red', borderColorX: 'blue' })
el.theme({ borderXWidth: 0, borderWidth: 1 })
el.theme({ borderTopWidth: 0, borderColor: 'red' })
`,
    })
    expect(listed).toEqual([
      'src/a.ts:1 `borderTopWidth` wins over `borderWidth` now, also where it is written first, as `paddingTop` does',
      'src/a.ts:3 `borderTopLeftRadius` wins over `borderRadius` now, also where it is written first, as `paddingTop` does',
      'src/a.ts:4 `borderLeftColor` wins over `borderXColor` now, also where it is written first, as `paddingTop` does',
    ])
  })

  it('nothing in a project without such names', () => {
    expect(run({ 'src/a.ts': 'el.theme({ borderWidth: 1, borderTop: 0 })\nconst borderWidthTop = 1\n' })).toEqual({ files: [], byHand: [] })
  })
})

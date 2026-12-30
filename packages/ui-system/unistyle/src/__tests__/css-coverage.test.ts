import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { css } from '@pyreon/styler'
import { describe, expect, it } from 'vitest'
import { makeItResponsive } from '../responsive'
import { enrichTheme } from '../enrichTheme'
import styles from '../styles/styles'
import propertyMap from '../styles/styles/propertyMap'
import type { ITheme } from '../styles/styles/types'

const render = (theme: Record<string, unknown>): string =>
  String(styles({ theme, css, rootSize: 16 }))
    .replace(/;\s*/g, '; ')
    .replace(/\s+/g, ' ')
    .trim()

const mapKeys = propertyMap.flatMap((d): string[] => {
  if (d.kind === 'simple' || d.kind === 'convert') return [d.key]
  if (d.kind === 'special') return [d.id, ...(d.keys ?? [])]

  return Object.values(d.keys)
})

describe('the property list and the ITheme type', () => {
  it('name the same keys', () => {
    // The types are gone at runtime, so this reads the source.
    const source = readFileSync(resolve(import.meta.dirname, '../styles/styles/types.ts'), 'utf8')
    const start = source.indexOf('interface ITheme')
    const body = source.slice(start, source.indexOf('\n}\n', start))
    const typed = [...body.matchAll(/^ {2}(\w+)\?:/gm)].map((m) => m[1]!)

    expect(typed.length).toBeGreaterThan(500)
    expect(new Set(typed).size).toBe(typed.length)
    expect([...new Set(mapKeys)].sort()).toEqual([...typed].sort())
  })
})

describe('a plain number', () => {
  it.each([
    // lengths
    [{ letterSpacing: 1 }, 'letter-spacing: 0.0625rem;'],
    [{ flexBasis: 200 }, 'flex-basis: 12.5rem;'],
    [{ outlineOffset: 2 }, 'outline-offset: 0.125rem;'],
    [{ scrollMarginTop: 80 }, 'scroll-margin-top: 5rem;'],
    [{ borderTopLeftRadius: 8 }, 'border-top-left-radius: 0.5rem;'],
    [{ columnWidth: 200 }, 'column-width: 12.5rem;'],
    [{ r: 8 }, 'r: 0.5rem;'],
    // the width of a line stays in px, as `borderWidth` does
    [{ borderTopWidth: 1 }, 'border-top-width: 1px;'],
    [{ borderInlineWidth: 2 }, 'border-inline-width: 2px;'],
    [{ outlineWidth: 2 }, 'outline-width: 2px;'],
    [{ columnRuleWidth: 1 }, 'column-rule-width: 1px;'],
    // numbers without a unit
    [{ gridColumnStart: 2 }, 'grid-column-start: 2;'],
    [{ fontSizeAdjust: 0.5 }, 'font-size-adjust: 0.5;'],
    [{ strokeWidth: 2 }, 'stroke-width: 2;'],
    [{ zoom: 1.5 }, 'zoom: 1.5;'],
    // words stay words
    [{ borderTopWidth: 'thin' }, 'border-top-width: thin;'],
    [{ letterSpacing: 'normal' }, 'letter-spacing: normal;'],
  ])('%o', (theme, expected) => {
    expect(render(theme)).toBe(expected)
  })
})

describe('CSS variables', () => {
  const values = [
    'var(--x)',
    'var(--x, 8px)',
    'calc(var(--x) * 2)',
    'clamp(1rem, var(--x), 3rem)',
    'env(safe-area-inset-top)',
  ]
  // These write CSS of their own instead of a value.
  const flags = new Set(['fullScreen', 'hideEmpty', 'clearFix', 'extendCss'])
  const keys = [...new Set(mapKeys)].filter((key) => !flags.has(key))

  it.each(values)('%s is written unchanged for every key', (value) => {
    const changed = keys.filter((key) => {
      // a math function is no image, so there it is taken for a path
      if (key === 'backgroundImage' && /^(calc|clamp)/.test(value)) return false
      return !render({ [key]: value }).includes(`: ${value};`)
    })
    expect(changed).toEqual([])
  })

  it('are set by their name, with the value as given', () => {
    expect(render({ '--gap': '8px', '--columns': 3 })).toBe('--gap: 8px; --columns: 3;')
    expect(render({ '--gap': 'var(--space)', padding: 'var(--gap)' })).toBe(
      '--gap: var(--space); padding: var(--gap);',
    )
  })

  it('can differ per breakpoint', () => {
    const theme = enrichTheme({ rootSize: 16, breakpoints: { xs: 0, md: 768 } })
    const out = makeItResponsive({ key: '$x', css, styles })({
      theme,
      $x: { '--gap': ['8px', '16px'], color: 'red' },
    } as never)
    const text = (out as unknown[]).map(String).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('--gap: 8px; color: red;')
    expect(text).toMatch(/min-width: 48em\) \{ --gap: 16px;/)
  })

  it('a missing value writes nothing', () => {
    expect(render({ '--gap': undefined, '--row': null })).toBe('')
  })
})

describe('a key with a hyphen', () => {
  it('writes a vendor property', () => {
    expect(render({ '-webkit-line-clamp': 3, display: '-webkit-box' })).toBe(
      '-webkit-line-clamp: 3; display: -webkit-box;',
    )
  })

  it('is only a CSS name, never a selector or more than one declaration', () => {
    expect(render({ 'a-b: c; color': 'red', '&:focus-visible': 'x', '.a-b': 'x' })).toBe('')
    expect(render({ 'data-state': { color: 'red' }, 'on-click': () => 'x' })).toBe('')
  })
})

describe('properties Safari knows under the prefixed name', () => {
  it.each(['userSelect', 'boxDecorationBreak', 'textSizeAdjust', 'initialLetter'])('%s', (key) => {
    const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
    expect(render({ [key]: 'none' })).toBe(`-webkit-${name}: none; ${name}: none;`)
  })
})

describe('the order of the declarations', () => {
  // A variant or a state is merged in after the base look: its keys come later.
  it('is the order of the keys, so what comes later wins', () => {
    const base = { backgroundColor: 'red' }
    expect(render({ ...base, background: 'none' })).toBe('background-color: red; background: none;')
    expect(render({ background: 'red', backgroundColor: 'transparent' })).toBe(
      'background: red; background-color: transparent;',
    )
  })

  it('a variant replaces what the base look wrote with extendCss, and the other way round', () => {
    expect(render({ extendCss: 'background: red;', backgroundColor: 'transparent' })).toBe(
      'background: red; background-color: transparent;',
    )
    expect(render({ color: 'red', extendCss: 'color: blue;' })).toBe('color: red; color: blue;')
  })

  it('keeps a key with a hyphen in its place', () => {
    expect(render({ mask: 'none', '-webkit-mask-size': '8px', maskSize: '4px', '--gap': 1 })).toBe(
      'mask: none; -webkit-mask-size: 8px; mask-size: 4px; --gap: 1;',
    )
  })

  it('writes a declaration once, however many keys it reads', () => {
    expect(render({ paddingY: 8, paddingX: 16, padding: 0 })).toBe('padding: 0.5rem 1rem;')
  })
})

describe('the sides of a border and the corners of a radius', () => {
  it.each([
    [{ borderWidth: 1, borderTopWidth: 0 }, 'border-width: 0 1px 1px 1px;'],
    [{ borderYStyle: 'solid', borderLeftStyle: 'none', borderXStyle: 'dotted' }, 'border-style: solid dotted solid none;'],
    [{ borderColor: 'red', borderBottomColor: 'blue' }, 'border-color: red red blue;'],
    [{ borderTopRadius: 8, borderTopLeftRadius: 4 }, 'border-top-left-radius: 0.25rem; border-top-right-radius: 0.5rem;'],
    [{ borderRadius: 8, borderBottomRadius: 0 }, 'border-radius: 0.5rem 0.5rem 0 0;'],
    [{ paddingTop: 0, padding: 8 }, 'padding: 0 0.5rem 0.5rem 0.5rem;'],
  ])('%o: the side wins over the whole, in any order', (theme, expected) => {
    const reversed = Object.fromEntries(Object.entries(theme).reverse())
    const sorted = (css: string) => css.split('; ').map((d) => d.replace(/;$/, '')).sort()

    expect(sorted(render(theme))).toEqual(sorted(expected))
    expect(sorted(render(reversed))).toEqual(sorted(expected))
  })

  it('every key stands where CSS puts the side', () => {
    expect(mapKeys.filter((key) => /^border(?:Width|Style|Color|Radius)./.test(key))).toEqual([])
  })

  it('a key is the name of a CSS property, but for the short forms', () => {
    // Short forms and flags of our own. A new one belongs in the docs of `styles()`.
    const own = /^(?:(?:inset|margin|padding)[XY]|border[XY](?:Width|Style|Color)|size|minSize|maxSize|keyframe|fullScreen|hideEmpty|clearFix|extendCss)$/
    const drawn = new Set(
      propertyMap.flatMap((d): string[] => (d.kind === 'simple' || d.kind === 'convert' || d.kind === 'convert_fallback' ? [d.css] : [])),
    )
    const others = mapKeys.filter((key) => !own.test(key) && !drawn.has(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)))
    // What is left is written by a shorthand: draw it, and its name is in the text.
    const missing = others.filter((key) => !render({ [key]: 'x' }).includes(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)))
    // the two corners of a side: `border-top-radius` is a draft, so both are written
    expect([...new Set(missing)].sort()).toEqual(['borderBottomRadius', 'borderLeftRadius', 'borderRightRadius', 'borderTopRadius'])
  })
})

describe('a key that is no property', () => {
  it('writes nothing: it is a value for the own styles of the component', () => {
    expect(render({ toneFill: 'red', hover: { color: 'red' }, compact: true })).toBe('')
    expect(render({ toneFill: 'red', color: 'blue' })).toBe('color: blue;')
  })
})

// Compiled, not run: what the type of a theme accepts.
export const accepted: ITheme[] = [
  { '--gap': '8px', '--columns': 3, '-webkit-line-clamp': 3 },
  { order: 'var(--order)', flexGrow: 'var(--grow)', padding: 'clamp(1rem, 2vw, 2rem)' },
  { letterSpacing: 1, gridRowStart: 2, aspectRatio: 16 / 9, borderTopWidth: 1 },
]

// @ts-expect-error — a misspelt key is still an error
export const refused: ITheme = { paddng: 8 }
// @ts-expect-error — `borderTopWidth` is the key
export const refusedOrder: ITheme = { borderWidthTop: 1 }
// @ts-expect-error — `'-webkit-line-clamp'` is the key
export const refusedPrefix: ITheme = { WebkitLineClamp: 3 }
// @ts-expect-error — no browser has it
export const refusedClamp: ITheme = { lineClamp: 3 }

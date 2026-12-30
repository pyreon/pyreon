import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSheet } from '../sheet'

// Dev-mode resolved-CSS validator — the safety net for CSS-variable themes.
// Var-leaf tokens are plain strings, so the two legacy hazards produce
// silently-invalid CSS the browser drops:
//   1. JS arithmetic:  t.spacing.small * 2  →  'NaN' / 'NaNrem'
//   2. string concat:  t.color.x + '99'     →  'var(--px-…)99'
// The validator warns ONCE per unique finding, naming the declaration.

describe('styler dev CSS validator', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('warns on NaN values (legacy arithmetic on a var token)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('padding: NaNrem;')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'NaN' value"))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Pyreon]'))
  })

  it('warns on undefined/null values', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('color: undefined;')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("'undefined'/'null' value"))
  })

  it('warns on malformed var() concatenation (alpha-suffix hack)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('background: var(--px-color-primary)99;')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('malformed var() concatenation'))
  })

  it('does NOT warn on valid var()/calc() usage', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('padding: var(--px-spacing-small);')
    sheet.insert('width: calc(var(--px-spacing-small) * var(--px-ratio-medium));')
    sheet.insert('background: color-mix(in srgb, var(--px-c) 50%, transparent);')
    sheet.insert('font-family: Banana, sans-serif;') // 'Nan' inside a word must not match
    expect(warn).not.toHaveBeenCalled()
  })

  it('dedupes — the same offending declaration warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('margin: NaNpx; color: red;')
    // different cssText, same shape → still a distinct finding (different snippet)
    sheet.insert('margin: NaNpx; color: red;')
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

// CLS footgun: `content-visibility: auto` reserves no box without
// `contain-intrinsic-size` — the runtime safety net complementing the static
// `pyreon/content-visibility-needs-intrinsic-size` lint rule (catches the
// case where the CSS is computed at runtime, which the static rule can't see).
describe('styler dev CSS validator — content-visibility CLS', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('warns on content-visibility:auto without contain-intrinsic-size', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('display: block; content-visibility: auto;')
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("'content-visibility: auto' without 'contain-intrinsic-size'"),
    )
  })

  it('does NOT warn when contain-intrinsic-size is in the same rule', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('content-visibility: auto; contain-intrinsic-size: auto 800px;')
    expect(warn).not.toHaveBeenCalled()
  })

  it('does NOT warn when a contain-intrinsic-* longhand is present', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('content-visibility: auto; contain-intrinsic-height: 800px;')
    expect(warn).not.toHaveBeenCalled()
  })

  it('does NOT warn on content-visibility: hidden / visible', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sheet = createSheet()
    sheet.insert('content-visibility: hidden;')
    sheet.insert('content-visibility: visible;')
    expect(warn).not.toHaveBeenCalled()
  })
})

// Browsers ignore some at-rules inside a style rule, without a message. That they
// do is checked in `ignored-at-rules.browser.test.ts`.
describe('styler dev CSS validator — at-rules that count only at the top level', () => {
  const warningsFor = (cssText: string): string[] => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    createSheet().insert(cssText)
    const texts = warn.mock.calls.map(([text]) => String(text))
    warn.mockRestore()

    return texts
  }

  it.each([
    ['at the start', '@keyframes a { to { opacity: 0; } } animation: a 1s;'],
    ['after a declaration', 'animation: a 1s;\n  @keyframes a { to { opacity: 0; } }'],
    ['in a nested rule', '&:hover { @keyframes a { to { opacity: 0; } } }'],
    ['after a nested rule', '&:hover { color: red; } @keyframes a { to { opacity: 0; } }'],
    ['in a breakpoint', '@media (min-width: 1px) { @keyframes a { to { opacity: 0; } } }'],
    ['with a prefix', '@-webkit-keyframes a { to { opacity: 0; } }'],
  ])('names keyframes() for @keyframes %s', (_where, cssText) => {
    const [text, ...more] = warningsFor(cssText)
    expect(text).toMatch(/\[Pyreon\] styler: .*'@(-webkit-)?keyframes'.* keyframes`…`/)
    expect(more).toEqual([])
  })

  it('names createGlobalStyle for the others', () => {
    const [text] = warningsFor('@font-face { font-family: A; src: url(a.woff2); }')
    expect(text).toMatch(/'@font-face'.* createGlobalStyle`…`/)
  })

  it.each([
    ['at-rules that work in a rule', '@media print { color: red; } @supports (color: red) { color: red; }'],
    ['containers, layers and start styles', '@container (width > 1px) { color: red; } @starting-style { opacity: 0; }'],
    ['a text that only names one', 'content: "@keyframes";'],
    ['another name that starts the same', '@page-of-mine { color: red; }'],
    ['the name of an animation', 'animation: pyr-kf-1 1s;'],
  ])('says nothing about %s', (_what, cssText) => {
    expect(warningsFor(cssText)).toEqual([])
  })
})

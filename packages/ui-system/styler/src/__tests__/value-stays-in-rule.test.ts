// @vitest-environment node
//
// An interpolated value stays in the CSS rule of its component. The sheet wraps
// the text in `.pyr-x{…}`, and on the server that goes into the page's <style>
// as it is, so the text has to be closed: a `}` that closes nothing is dropped
// with its declaration, and what the text leaves open is closed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { css } from '../css'
import { keyframes } from '../keyframes'
import { type CSSResult, clearNormCache } from '../resolve'
import { createSheet, sheet, splitTopLevelRules } from '../sheet'
import { splitAtRules } from '../split-at-rules'
import { styled } from '../styled'
import { useCSS } from '../useCSS'

const v = (p: any): any => p.v

let warn: ReturnType<typeof vi.spyOn>
const warnings = (): string[] => warn.mock.calls.map((call: unknown[]) => String(call[0]))

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  clearNormCache()
  sheet.reset()
})

afterEach(() => {
  warn.mockRestore()
})

const LAYER_ORDER = '@layer elements, rocketstyle, instance;'

/** What a server render writes for a component, with its class name shortened to `.c`. */
const serverCss = (value: unknown, template: CSSResult = css`color: ${v}; padding: 1px;`): string => {
  const name = useCSS(template, { v: value })

  return sheet.getStyles().replaceAll(`.${name}`, '.c').replace(LAYER_ORDER, '')
}

describe('a `}` that closes nothing is dropped with its declaration', () => {
  it.each([
    ['red}', '.c{padding: 1px;}'],
    ['red}p{margin:0}q{}', '.c{p{margin:0}q{} padding: 1px;}'],
    ['red;}p{margin:0}q{', '.c{color: red; p{margin:0}q{; padding: 1px;}}'],
    ['}}p{margin:0}q{r{', '.c{p{margin:0}q{r{; padding: 1px;}}}'],
    // Strings, escapes, parentheses and url() are read as a browser reads them.
    ['"{"}', '.c{padding: 1px;}'],
    ['\\{}', '.c{padding: 1px;}'],
    ['(})}', '.c{padding: 1px;}'],
    ['url({)}', '.c{padding: 1px;}'],
    ['\\75rl({)}', '.c{padding: 1px;}'],
    ['<!--url({)}', '.c{padding: 1px;}'],
  ])('%s', (value, expected) => {
    expect(serverCss(value).replace('q{ ', 'q{; ').replace('r{ ', 'r{; ')).toBe(expected)
    expect(warnings().at(-1)).toMatch(/^\[Pyreon\] styler: dropped ".*\}", it would end the rule early\.\n {2}in: color: /)
    expect(warnings().at(-1)).toContain('`style` prop or a CSS variable')
  })

  it('inside nested blocks and at-rules', () => {
    expect(serverCss('red}', css`&:hover { color: ${v}; } padding: 1px;`)).toBe('.c{&:hover { color: red} padding: 1px;}')
    sheet.reset()
    expect(serverCss('red}', css`top: 0; @media print { color: ${v}; } padding: 1px;`)).toBe(
      '.c{top: 0; padding: 1px;}@media print{.c{color: red}}',
    )
    sheet.reset()
    expect(serverCss('(x})', css`@media ${v} { color: red; } top: 0;`)).toBe('.c{top: 0;}@media (x}){.c{color: red;}}')
    sheet.reset()
    expect(serverCss('x } y', css`@media ${v} { color: red; } top: 0;`)).toBe('.c{y { color: red; } top: 0;}')
  })
})

describe('what the text leaves open is closed', () => {
  it.each([
    ['red{', '.c{color: red{ padding: 1px;}}', '}'],
    ['rgb(1, 2, 3', '.c{color: rgb(1, 2, 3; padding: 1px;)}', ')'],
    ['[a', '.c{color: [a; padding: 1px;]}', ']'],
    ['{[(', '.c{color: {[(; padding: 1px;)]}}', ')]}'],
    ['"Inter', '.c{color: "Inter; padding: 1px;"}', '"'],
    ["it's", ".c{color: it's; padding: 1px;'}", "'"],
    ['url(a.png', '.c{color: url(a.png; padding: 1px;)}', ')'],
    ['\\75 \\72 \\6c(x")', '.c{color: \\75 \\72 \\6c(x"); padding: 1px;}', ''],
    ['\\61 url(x")', '.c{color: \\61 url(x"); padding: 1px;")}', '")'],
    ['\u00a0url(x")', '.c{color: \u00a0url(x"); padding: 1px;")}', '")'],
    ['image-url(x")', '.c{color: image-url(x"); padding: 1px;")}', '")'],
    ['@url(x")', '.c{color: @url(x"); padding: 1px;")}', '")'],
  ])('%s', (value, expected, closer) => {
    expect(serverCss(value)).toBe(expected)
    expect(warnings()).toHaveLength(closer ? 1 : 0)
    if (closer) expect(warnings()[0]).toContain(`closed CSS that ends early with ${JSON.stringify(closer)}.`)
  })

  it('a text that ends in an escape, a string, a comment or an at-rule', () => {
    expect(serverCss('red\\', css`color: ${v}`)).toBe('.c{color: red\\ }')
    sheet.reset()
    expect(serverCss('"a\\', css`content: ${v}`)).toBe('.c{content: "a\\""}')
    sheet.reset()
    expect(serverCss('red\\ ', css`@media print { color: ${v}} top: 0;`)).toBe('.c{top: 0;}@media print{.c{color: red\\ }}')
    sheet.reset()
    expect(serverCss('red', css`top: 0; @media print { color: ${v};`)).toBe('.c{top: 0;}@media print{.c{color: red;}}')
    expect(createSheet().prepare('color: red; /* note').rules).toMatch(/^\.pyr-[0-9a-z]+\{color: red; \/\* note\*\/\}$/)
  })

  it('a text whose url() ends at different places in different browsers is dropped', () => {
    expect(serverCss('url(a \\)b)')).toBe('')
    expect(warnings()).toHaveLength(1)
  })
})

describe('every way a component writes CSS', () => {
  it('styled() with function and plain values, useCSS(), keyframes, sheet.insert(), sheet.prepare()', () => {
    const value = 'red}}p{margin:0}q{r{'
    const Dynamic = styled('div')`color: ${v}; padding: 1px;` as any
    const Static = styled('div')`color: ${value}; padding: 2px;` as any
    const own = createSheet()
    const rules = [
      () => void Dynamic({ v: value }),
      () => void Static({}),
      () => void useCSS(css`color: ${v}; padding: 3px;`, { v: value }),
      () => void keyframes`from { color: ${value}; }`,
      () => void sheet.insert(`color: ${value}; padding: 4px;`),
    ].map((write) => {
      write()
      return sheet.getStyles()
    })
    rules.push(own.prepare(`color: ${value}; padding: 5px;`).rules)

    for (const text of rules) {
      // Outside every block there is nothing but the rules of the sheet itself.
      const top = splitTopLevelRules(text).filter((rule) => rule !== LAYER_ORDER)
      expect(top.length).toBeGreaterThan(0)
      for (const rule of top) expect(rule).toMatch(/^(?:\.pyr-|@keyframes pyr-kf-)[0-9a-z]+\{/)
    }
  })

  it('the class name does not depend on the repair, so server and client agree', () => {
    const text = 'color: red}; padding: 1px;'
    expect(createSheet().prepare(text).className).toBe(createSheet().getClassName(text))
  })
})

describe('closed CSS is unchanged', () => {
  it.each([
    'color: red; padding: 1px;',
    'width: calc(100% - (2 * var(--x, 1px)));',
    'font-family: "Inter", \'Fira Code\', Fira\\ Code;',
    'background: url(a.png), url("b}.png"), url( \'c{.png\' ), URL(d}.png);',
    "background: url('data:image/svg+xml;utf8,<svg viewBox=%220 0 1 1%22/>');",
    'background: url(a\\)b.png);',
    'content: "}"; content: "a\\"b{"; content: "\\201C";',
    'grid-template-columns: [a b] 1fr [c];',
    '&:hover { color: blue; &::before { content: "{"; } }',
    '.md\\:w-\\[calc\\(100\\%\\)\\] & { top: 0; }',
    '.a\\:hover\\(b & { top: 0; }',
    '@media print; top: 0;',
    'top: 0; @font-face { src: url(a.woff2); }',
    '',
  ])('%s', (text) => {
    expect(splitAtRules(text, '.c')).toEqual({ base: text, atRules: [], layered: [] })
    expect(warnings()).toEqual([])
  })
})

describe('at-rules are found where a browser finds them', () => {
  it('an at-rule ended by `;` is not the start of the next block', () => {
    expect(splitAtRules('@media print; @media all { left: 0; } top: 0;', '.c')).toEqual({
      base: '@media print; top: 0;',
      atRules: ['@media all{.c{left: 0;}}'],
      layered: [],
    })
  })

  it.each([
    '.a\\{b { top: 0; }',
    'a: url(x\\)});',
    'a: (});',
    'a: #url(b;);',
    '--x: [@media print { left: 1px; }];',
  ])('after %s', (before) => {
    expect(splitAtRules(`${before} @media print { left: 0; }`, '.c')).toEqual({
      base: before,
      atRules: ['@media print{.c{left: 0;}}'],
      layered: [],
    })
  })

  it('splitTopLevelRules reads escapes and parentheses the same way', () => {
    expect(splitTopLevelRules('.a\\{b{top:0}.c{a:(})}.d{left:0}')).toEqual(['.a\\{b{top:0}', '.c{a:(})}', '.d{left:0}'])
  })
})

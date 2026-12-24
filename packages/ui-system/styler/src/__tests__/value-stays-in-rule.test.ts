// @vitest-environment node
//
// An interpolated value stays in the CSS rule of its component. The sheet writes
// the text as `.pyr-x{…}`, and on the server that goes into the page's <style>
// as it is, so the text has to end inside that rule: a bracket that is open at
// the end is closed, and `!!` makes the declaration invalid that would end the
// rule. Browsers skip it and read on, so the other declarations stay.
// `value-stays-in-rule.browser.test.ts` checks the same with Chromium's parser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { css } from '../css'
import { keyframes } from '../keyframes'
import { type CSSResult, clearNormCache } from '../resolve'
import { createSheet, sheet, splitTopLevelRules } from '../sheet'
import { closeCSS, scan, splitAtRules } from '../split-at-rules'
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

describe('a value that does not fit into its declaration', () => {
  it.each([
    // A `}` that closes nothing.
    ['red}', '.c{color: red!!; padding: 1px;}'],
    ['red;}', '.c{color: red;!!; padding: 1px;}'],
    ['red}p{margin:0}q{}', '.c{color: red!!;p{margin:0}q{} padding: 1px;}'],
    ['"{"}', '.c{color: "{"!!; padding: 1px;}'],
    ['\\{}', '.c{color: \\{!!; padding: 1px;}'],
    ['(})}', '.c{color: (})!!; padding: 1px;}'],
    ['url({)}', '.c{color: url({)!!; padding: 1px;}'],
    ['<!--url({)}', '.c{color: <!--url({)!!; padding: 1px;}'],
    // A quote without its pair.
    ['"Inter', '.c{color: ""!!Inter; padding: 1px;}'],
    ["it's", ".c{color: it''!!s; padding: 1px;}"],
    ['url("a.png)', '.c{color: url(""!!a.png); padding: 1px;}'],
    // A bracket that stays open holds what follows, as in a browser, and ends with the text.
    ['red{', '.c{color: red{; padding: 1px;}}'],
    ['rgb(1, 2, 3', '.c{color: rgb(1, 2, 3; padding: 1px;)}'],
    ['[a', '.c{color: [a; padding: 1px;]}'],
    ['{[(', '.c{color: {[(; padding: 1px;)]}}'],
  ])('%s', (value, expected) => {
    expect(serverCss(value).replace('{ padding', '{; padding')).toBe(expected)
    expect(warnings()).toHaveLength(1)
    expect(warnings()[0]).toMatch(/^\[Pyreon\] styler: CSS that does not end where its rule ends .*\n {2}in: color: /)
    expect(warnings()[0]).toContain('`style` prop or a CSS variable')
  })

  it('at the end of the text: an escape, a url() and a comment without an end', () => {
    const end = css`top: 0; color: ${v}`
    expect(serverCss('red\\', end)).toBe('.c{top: 0; color: !!}')
    sheet.reset()
    expect(serverCss('url(a.png', end)).toBe('.c{top: 0; color: !!}')
    // The whole name in front of the escape goes with it.
    expect(closeCSS('color: a-b\\')).toBe('color: !!')
    expect(closeCSS('color: ab\u00e9\\')).toBe('color: !!')
    expect(closeCSS('color: a#b\\')).toBe('color: a!!')
    expect(closeCSS('<!--\\')).toBe('<!--!!')
    expect(closeCSS('color: red /* note')).toBe('color: red ')
  })

  it('inside nested blocks and at-rules', () => {
    expect(serverCss('red}', css`&:hover { color: ${v}; } padding: 1px;`)).toBe('.c{&:hover { color: red} !!; padding: 1px;}')
    sheet.reset()
    expect(serverCss('red}', css`top: 0; @media print { color: ${v}; } padding: 1px;`)).toBe(
      '.c{top: 0; !!; padding: 1px;}@media print{.c{color: red}}',
    )
    sheet.reset()
    expect(serverCss('(x})', css`@media ${v} { color: red; } top: 0;`)).toBe('.c{top: 0;}@media (x}){.c{color: red;}}')
    sheet.reset()
    expect(serverCss('x } y', css`@media ${v} { color: red; } top: 0;`)).toBe('.c{@media x !!; y { color: red; } top: 0;}')
    sheet.reset()
    expect(serverCss('red', css`top: 0; @media print { color: ${v};`)).toBe('.c{top: 0;}@media print{.c{color: red;}}')
  })

  it('an escape at the end of a block keeps its space', () => {
    expect(serverCss('red\\ ', css`@media print { color: ${v}} top: 0;`)).toBe('.c{top: 0;}@media print{.c{color: red\\ }}')
    sheet.reset()
    // Without the second space the escape would join `\6` and `url` to one name.
    expect(serverCss('\\6 ', css`left: ${v} @media print { top: 0; } url(a)`)).toBe('.c{left: \\6  url(a)}@media print{.c{top: 0;}}')
  })
})

describe('text is read as a browser reads it', () => {
  it.each([
    // `url(` starts a raw token only when `url` is the whole name.
    ['color: red url(x"); top: 0;', 'color: red url(x"); top: 0;'],
    ['color: image-url(x"); top: 0;', 'color: image-url(x""!!); top: 0;'],
    ['color: #url(x"); top: 0;', 'color: #url(x""!!); top: 0;'],
    ['color: @url(x"); top: 0;', 'color: @url(x""!!); top: 0;'],
    ['color: 1url(x"); top: 0;', 'color: 1url(x""!!); top: 0;'],
    ['color: \\61:url(x"); top: 0;', 'color: \\61:url(x"); top: 0;'],
    // Not every browser reads these names as `url`, or as another name.
    ['color: \\75rl(x"); top: 0;', 'color: \\75rl!!(x""!!); top: 0;'],
    ['color: \\61 url(x"); top: 0;', 'color: \\61 url!!(x""!!); top: 0;'],
    ['color: \u00a0url(x"); top: 0;', 'color: \u00a0url!!(x""!!); top: 0;'],
    ['color: \0url(x"); top: 0;', 'color: \0url!!(x""!!); top: 0;'],
    ['color: u+aurl(x"); top: 0;', 'color: u+aurl!!(x""!!); top: 0;'],
    // Browsers disagree on where this url ends. Only its own declaration goes.
    ['color: u+u+url(x"); top: 0;', 'color: u+u+url(x"); top: 0;'],
    ['background: url( a b), url(x"); top: 0;', 'background: url( a b), url(x"); top: 0;'],
    ['left: 0; background: url(a \\)b.png) 0 0; top: 0;', 'left: 0; background: !! 0 0; top: 0;'],
    ['left: 0; &:hover { background: url(a \\)b); top: 0; }', 'left: 0; &:hover { background: !!; top: 0; }'],
    // Line ends: one of any kind ends a string and an escape.
    ['content: "a\n}"; top: 0;', 'content: ""!!a\n!!;""!!; top: 0;'],
    ['content: "a\r}"; top: 0;', 'content: ""!!a\n!!;""!!; top: 0;'],
    ['content: "a\f}"; top: 0;', 'content: ""!!a\n!!;""!!; top: 0;'],
    ['color: \\75\r\nrl(x"); top: 0;', 'color: \\75\nrl!!(x""!!); top: 0;'],
    ['content: "\\41\r\n}"; top: 0;', 'content: "\\41\n}"; top: 0;'],
    ['color: \\\nurl(x"); top: 0;', 'color: \\\nurl(x"); top: 0;'],
  ])('%j', (text, expected) => {
    expect(closeCSS(text)).toBe(expected)
    // What is written once is not changed by reading it again.
    expect(closeCSS(expected)).toBe(expected)
  })

  it('the server and the client write the same rules', () => {
    const text = 'color: red}; @media print { top: 0; '
    const server = createSheet()
    const name = server.insert(text)
    expect(server.prepare(text)).toEqual({ className: name, rules: server.getStyles() })
    // The class name comes from the text as it was written.
    expect(server.getClassName(text)).toBe(name)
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

  it('global CSS ends before the rules after it', () => {
    sheet.insertGlobal('body { margin: 0')
    const name = sheet.insert('top: 0;')
    expect(sheet.getStyles()).toBe(`body { margin: 0}.${name}{top: 0;}`)
    sheet.reset()
    // Written as the rules the client inserts: the `}` does not take the next rule with it.
    sheet.insertGlobal('.a { top: 0 } } .b { left: 0 }')
    expect(sheet.getStyles()).toBe('.a { top: 0 }.b { left: 0 }')
    sheet.reset()
    sheet.insertGlobal('.a { top: 0 }  .b { left: 0 }')
    expect(sheet.getStyles()).toBe('.a { top: 0 }  .b { left: 0 }')
  })
})

describe('closed CSS is unchanged', () => {
  it.each([
    'color: red; padding: 1px;',
    'width: calc(100% - (2 * var(--x, 1px)));',
    'font-family: "Inter", \'Fira Code\', Fira\\ Code;',
    'background: url(a.png), url("b}.png"), url( \'c{.png\' ), URL(d}.png);',
    'padding: 8px; background: url(photo\\ \\(1\\).png); color: red;',
    'background: url( \\61.png );',
    'background: url(photo\\20 \\(1\\).png);',
    'background: url(\\\\ );',
    'background: \\75rl(a.png);',
    "background: url('data:image/svg+xml;utf8,<svg viewBox=%220 0 1 1%22/>');",
    'background: url(data:image/png;base64,iVBORw0KGgo=);',
    'background: url(a\\)b.png);',
    'content: "}"; content: "a\\"b{"; content: "\\201C";',
    'content: "a\\\nb";',
    'grid-template-columns: [a b] 1fr [c];',
    '&:hover { color: blue; &::before { content: "{"; } }',
    '.md\\:w-\\[calc\\(100\\%\\)\\] & { top: 0; }',
    '.a\\:hover\\(b & { top: 0; }',
    '.größe &:not(.b, :is(.c)) { top: 0; }',
    '--größe: (1 + (2)); --x: {a:b}; --j: {"a":[1,2]};',
    '/* it\'s } a "note */ top: 0;',
    '@media print; top: 0;',
    'top: 0; @font-face { src: url(a.woff2); }',
    '',
  ])('%j', (text) => {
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

describe('long and deep texts', () => {
  // Safari and Bun return no match for a part with several 100,000 repeats. Node reads it.
  it('a part that the engine gives up on is an error that shows it', () => {
    const text = `${'margin: 0; '.repeat(9)}content: "x x`
    const exec = RegExp.prototype.exec
    vi.spyOn(RegExp.prototype, 'exec').mockImplementation(function (this: RegExp, css) {
      return css[this.lastIndex] === '"' ? null : exec.call(this, css)
    })
    // With the declaration it is in, and not from the start of the text.
    expect(() => scan(text)).toThrow(/^\[Pyreon\] styler: a part of this CSS is too long .* missing\?.*\n {2}at: .{0,60}content: "x x/)
    vi.restoreAllMocks()
    expect(scan('color: red')).toBe('color: red')
  })

  const nested = (levels: number): string => `${'@layer a{'.repeat(levels)}top: 0;${'}'.repeat(levels)}`

  it('nested layers become sublayers for nine levels, deeper ones stay nested', () => {
    expect(splitAtRules(nested(9), '.c').layered).toEqual([{ name: 'a.a.a.a.a.a.a.a.a', rule: '.c{top: 0;}' }])
    expect(splitAtRules(nested(11), '.c').layered).toEqual([
      { name: 'a.a.a.a.a.a.a.a.a', rule: '.c{@layer a{@layer a{top: 0;}}}' },
    ])
  })

  it.each([
    ['open layers', '@layer a{'],
    ['closed layers', nested(5000)],
    ['open at-rules', '@media x{@layer a{'],
    ['closed at-rules', '@media x{@layer a{top:0}}'],
    ['braces', '{'],
    ['closing braces', 'a}'],
    ['open parentheses', 'a('],
    ['open urls', 'url('],
    ['urls with spaces', 'url(a \\'],
    ['quotes and escapes', '"\\"\\\\abcdef'],
    ['escapes', '\\61 '],
    ['comments', '/*'],
    ['spaces', ' '],
    ['names', 'é-a'],
    ['dashes', '-'],
  ])('%s: 100,000 characters', (_, piece) => {
    const text = piece.repeat(Math.ceil(100_000 / piece.length))
    const started = performance.now()
    const { base, atRules, layered } = splitAtRules(text, '.c')
    // About 10 to 60 ms; a scan that grows with the square of the length takes many seconds.
    expect(performance.now() - started).toBeLessThan(3000)
    for (const rule of [`.c{${base}}`, ...atRules, ...layered.map((l) => l.rule)]) {
      expect(splitTopLevelRules(`${rule}.d{}`).at(-1)).toBe('.d{}')
    }
  })
})

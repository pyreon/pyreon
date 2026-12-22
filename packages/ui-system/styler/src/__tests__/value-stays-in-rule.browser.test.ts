// The browser is the judge here: whatever value an interpolation returns, the
// CSS a server render writes for a component parses in Chromium to rules of
// that component's class only, and the rule after it is still there.
// `value-stays-in-rule.test.ts` holds the exact outputs.
import { afterAll, describe, expect, it, vi } from 'vitest'
import { css } from '../css'
import { type CSSResult, normalizeCSS, resolve } from '../resolve'
import { createSheet } from '../sheet'

type Props = { v: string; w: string }
const v = (p: any): string => p.v
const w = (p: any): string => p.w

const TEMPLATES: CSSResult[] = [
  css`color: ${v}; margin: ${w}; padding: 1px;`,
  css`color: ${v}`,
  css`content: "${v}"; padding: ${w};`,
  css`background: url(${v}); color: ${w}`,
  css`background: url("${v}"); color: ${w};`,
  css`width: calc(${v}*${w}); height: 1px`,
  css`&:hover { color: ${v}; } margin: ${w};`,
  css`@media (min-width: 1px) { color: ${v}; } margin: ${w};`,
  css`@media ${v} { color: red; } ${w}`,
  css`@layer instance { ${v} } color: ${w}`,
  css`content: "\\${v}"; color: ${w}; /* ${v} */`,
]

const PIECES = [
  'red', 'a', '{', '}', '(', ')', '[', ']', '"', "'", '\\', '/', '*', '/*', '*/', '//', ';', ':', ',', ' ', '\n',
  'url(', 'URL( ', '#url(', '@url(', '\\75rl(', '\\61 url(', '\u00a0url(', '<!--', '-->', '\\"', '\\}', '\\)', '\\@media all',
  'p{', '}q{', 'a:b', '@media all', '@media x;', '@layer x', '@import "data:text/css,";', '&', '1/',
]

/** A repeatable pseudo-random sequence. */
const sequence = (seed: number) => (below: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0

  return Math.floor((seed / 4294967296) * below)
}

// A sheet that writes text, as on a server.
const sheet = createSheet()
;(sheet as unknown as { isSSR: boolean }).isSSR = true

const style = document.createElement('style')
document.head.append(style)
afterAll(() => style.remove())

/** Selectors of the style rules at the top of the sheet, conditional groups and layers opened. */
const selectors = (rules: CSSRuleList): string[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return rule.selectorText
    if (rule instanceof CSSLayerStatementRule) return []
    if (rule instanceof CSSMediaRule || rule instanceof CSSLayerBlockRule) return selectors(rule.cssRules)

    return rule.constructor.name
  })

describe('an interpolated value in the CSS of a server render, parsed by Chromium', () => {
  it('leaves only rules of the component class, and the next rule intact', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const next = sequence(1)
    const value = () => Array.from({ length: 1 + next(8) }, () => PIECES[next(PIECES.length)]).join('')
    const wrong: { props: Props; text: string; found: string[] }[] = []
    let withRules = 0

    for (let n = 0; n < 6000; n++) {
      const template = TEMPLATES[n % TEMPLATES.length]!
      const props = { v: value(), w: next(2) ? value() : '2px' }
      sheet.reset()
      const text = normalizeCSS(resolve(template.strings, template.values, props))
      const name = sheet.insert(text, next(3) ? undefined : 'elements')
      style.textContent = `${sheet.getStyles()}.after{color:blue}`
      const found = selectors(style.sheet!.cssRules)

      if (found.pop() !== '.after' || found.some((selector) => selector !== `.${name}`)) {
        wrong.push({ props, text: style.textContent, found })
      }
      if (found.length > 0) withRules++
    }
    warn.mockRestore()

    expect(wrong.slice(0, 3)).toEqual([])
    // The sample does produce component rules, so the check above has work to do.
    expect(withRules).toBeGreaterThan(4000)
  })
})

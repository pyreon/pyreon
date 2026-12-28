// Chromium is the judge here: whatever value an interpolation returns, the CSS a
// server render writes for a component parses to the same rules the client sheet
// inserts one by one, all of them of that component's class, and the rule after
// it is still there. `value-stays-in-rule.test.ts` holds the exact outputs.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { css } from '../css'
import { type CSSResult, normalizeCSS, resolve } from '../resolve'
import { createSheet } from '../sheet'

type Props = { v: string; w: string }
const v = (p: any): string => p.v
const w = (p: any): string => p.w

const TEMPLATES: CSSResult[] = [
  css`left: 1px; color: ${v}; margin: ${w}; padding: 1px;`,
  css`left: 1px; color: ${v}`,
  css`left: 1px; content: "${v}"; padding: ${w};`,
  css`left: 1px; background: url(${v}); color: ${w}`,
  css`left: 1px; background: url("${v}"); color: ${w};`,
  css`left: 1px; width: calc(${v}*${w}); height: 1px`,
  css`left: 1px; --x: ${v}; margin: ${w};`,
  css`left: 1px; &:hover { color: ${v}; } margin: ${w};`,
  css`left: 1px; @media (min-width: 1px) { color: ${v}; } margin: ${w};`,
  css`left: 1px; @media ${v} { color: red; } ${w}`,
  css`left: 1px; @layer instance { ${v} } color: ${w}`,
  css`left: 1px; content: "\\${v}"; color: ${w}; /* ${v} */`,
]

const PIECES = [
  'red', 'a', '{', '}', '(', ')', '[', ']', '"', "'", '\\', '/', '*', '/*', '*/', '//', ';', ':', ',', ' ', '\n',
  '\r\n', '\r', '\f', '\t', '\0', '\x7f', '\u0080', '\u00b7', '\ufeff', '\ud83d\ude00', '\ud83d',
  'url(', 'URL( ', '#url(', '@url(', '-url(', '1url(', '%url(', '\\75rl(', 'u\\rl(', '\\75\r\nrl(', '\\000075rl(',
  '\\61 url(', '\u00a0url(', '\0url(', 'u+aurl(', 'url("x")', 'url(a.png)', 'image-set(', '<!--', '-->', '<!-', '--',
  '\\"', '\\}', '\\)', '\\\n', '\\\r\n', '\\@media all', 'p{', '}q{', 'a:b', '@media all', '@media x;', '@layer x',
  '@layer x{', '@supports (a:b){', '@font-face{', '@import "data:text/css,";', '&', '1/', '</style>', '!important', '--x:',
]

/** Plain CSS, which has to come out as it is: every declaration in it stays. */
const ORDINARY = [
  'padding: 8px; background: url(photo\\ \\(1\\).png); color: red;',
  'background: url( \\61.png ); color: red;',
  'background: url("a}b.png"), url(c\\)d.png); color: red;',
  'width: calc(100% - (2 * var(--x, 1px))); --y: {a:b;c:{d:e}}; --z: [1,2]; color: red;',
  '&:hover { content: "}"; } .md\\:w-\\[1px\\] & { top: 0; } color: red;',
  'top: 0; @media (min-width: 1px) { left: 0; @layer instance { right: 0; } } color: red;',
]

/** A repeatable pseudo-random sequence. */
const sequence = (seed: number) => (below: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0

  return Math.floor((seed / 4294967296) * below)
}

// One sheet that writes text, as on a server, and one that inserts rules.
const server = createSheet()
;(server as unknown as { isSSR: boolean }).isSSR = true
const client = createSheet()
const clientRules = (client as unknown as { sheet: CSSStyleSheet }).sheet.cssRules

const style = document.createElement('style')
document.head.append(style)
let warn: ReturnType<typeof vi.spyOn>

beforeAll(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterAll(() => {
  style.remove()
  client.clearAll()
  warn.mockRestore()
})

/** The rules of a list as text, without the statement that orders the layers. */
const texts = (rules: CSSRuleList): string[] =>
  [...rules].filter((rule) => !(rule instanceof CSSLayerStatementRule)).map((rule) => rule.cssText)

/** Selectors of the style rules at the top of the sheet, conditional groups and layers opened. */
const selectors = (rules: CSSRuleList): string[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSStyleRule) return rule.selectorText
    if (rule instanceof CSSLayerStatementRule) return []
    if (rule instanceof CSSGroupingRule) return selectors(rule.cssRules)

    return rule.constructor.name
  })

/** Write one text both ways. */
const write = (text: string, layer?: string) => {
  server.reset()
  client.clearAll()
  const name = server.insert(text, layer)
  client.insert(text, layer)
  style.textContent = `${server.getStyles()}.after{color:blue}`
  const rules = style.sheet!.cssRules

  return { name, found: selectors(rules), server: texts(rules), client: texts(clientRules) }
}

describe('the CSS of a server render, parsed by Chromium', () => {
  it('holds only rules of the component class, the ones the client inserts, and the next rule intact', () => {
    const next = sequence(1)
    const value = () => Array.from({ length: 1 + next(8) }, () => PIECES[next(PIECES.length)]).join('')
    const wrong: { props: Props; raw: boolean; text: string; found: string[] }[] = []

    for (let n = 0; n < 12_000; n++) {
      const template = TEMPLATES[n % TEMPLATES.length]!
      const props = { v: value(), w: next(2) ? value() : '2px' }
      const raw = next(3) === 0
      const resolved = resolve(template.strings, template.values, props)
      const rules = write(raw ? resolved : normalizeCSS(resolved), next(3) ? undefined : 'elements')
      const after = rules.server.pop()

      if (
        after !== '.after { color: blue; }' ||
        rules.found.pop() !== '.after' ||
        rules.found.some((selector) => selector !== `.${rules.name}`) ||
        // The declaration in front of the value stays.
        !rules.server.some((rule) => rule.includes('left: 1px;')) ||
        rules.server.join('\n') !== rules.client.join('\n')
      ) {
        wrong.push({ props, raw, text: style.textContent, found: rules.found })
      }
    }

    expect(wrong.slice(0, 3)).toEqual([])
  })

  it('a value that does not fit takes only its own declaration', () => {
    for (const value of ['red}', 'red;}', "it's", '"Inter', 'url(a \\)b.png)', 'url(a "b.png)', '\\75rl(x")', '\0url(x")']) {
      const { server: rules, client: inserted } = write(`left: 1px; background: ${value}; top: 2px;`)
      expect([value, rules[0]!.replace(/pyr-\w+/, 'c').replace(' background: red;', '')]).toEqual([
        value,
        '.c { left: 1px; top: 2px; }',
      ])
      expect(inserted).toEqual(rules.slice(0, 1))
    }
  })

  it.each(ORDINARY)('ordinary CSS keeps every declaration: %s', (text) => {
    const { server: rules, client: inserted, name } = write(text)
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining(text))
    expect(inserted).toEqual(rules.slice(0, -1))

    // The browser's own reading of the text, as nested CSS, has the same declarations.
    style.textContent = `.${name}{${text}}`
    const names = (list: string[]) => [...list.join(' ').matchAll(/(?<=[{};]\s+)[-\w]+(?=: )/g)].map((m) => m[0]).sort()
    const own = names(texts(style.sheet!.cssRules))
    expect(own).toContain('color')
    expect(names(rules.slice(0, -1))).toEqual(own)
  })
})

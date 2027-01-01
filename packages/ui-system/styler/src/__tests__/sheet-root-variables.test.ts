/**
 * `setRootVariables` — the ONE owned, replaceable block of root variables (the
 * cssVariables `:root { --px-… }`). It has an element of its own in front of the
 * rules, and the client takes over the one of the server, a `<style>` or a link.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, type StyleSheetOptions } from '../sheet'

const STYLES = '[data-pyreon-vars], [data-pyreon-styler]'
const styles = () => [...document.querySelectorAll<HTMLStyleElement>(STYLES)]

/** The rules of the page that set a variable, in the order of the cascade. */
const rootRules = (): CSSStyleRule[] =>
  styles()
    .flatMap((el) => [...(el.sheet?.cssRules ?? [])] as CSSStyleRule[])
    .filter((rule) => rule.cssText.includes('--'))

const rootTexts = (): string[] => rootRules().map((rule) => rule.cssText)

/**
 * What the last `:root` rule says. Not `getComputedStyle`: happy-dom keeps its
 * answer for an element. `root-variables.browser.test.ts` asks a browser.
 */
const rootVariable = (name: string): string =>
  rootRules()
    .map((rule) => rule.style.getPropertyValue(name))
    .findLast((value) => value !== '') ?? ''

const clear = () => {
  for (const el of styles()) el.remove()
}

function makeSSRSheet(): StyleSheet {
  const originalDoc = globalThis.document
  Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true, writable: true })
  const sheet = new StyleSheet()
  Object.defineProperty(globalThis, 'document', { value: originalDoc, configurable: true, writable: true })

  return sheet
}

/** Starts a client on a page from the server. */
const hydrate = (render: (server: StyleSheet) => void, options?: StyleSheetOptions): StyleSheet => {
  const server = makeSSRSheet()
  render(server)
  document.head.insertAdjacentHTML('beforeend', server.getStyleTag())

  return new StyleSheet(options)
}

beforeEach(clear)

afterEach(() => {
  vi.restoreAllMocks()
  clear()
  document.adoptedStyleSheets = []
})

describe('StyleSheet.setRootVariables — client', () => {
  it('replaces the block: one rule, latest content wins, A -> B -> A shows A', () => {
    const s = new StyleSheet()
    for (const value of ['1px', '2px', '1px']) {
      s.setRootVariables(`:root{--v:${value}}`)
      expect(rootTexts()).toHaveLength(1)
      expect(rootVariable('--v')).toBe(value)
    }
  })

  it('the same text is a no-op, and an empty string removes the block', () => {
    const s = new StyleSheet()
    s.setRootVariables(':root{--v:1px}')
    const rule = styles()[0]?.sheet?.cssRules[0]
    s.setRootVariables(':root{--v:1px}')
    expect(styles()[0]?.sheet?.cssRules[0]).toBe(rule)
    s.setRootVariables('')
    expect(rootTexts()).toEqual([])
  })

  it('is in front of every rule, whenever it is set, so a global style can change a variable', () => {
    const s = new StyleSheet()
    s.insertGlobal(':root{--v:7px}', true)
    for (const value of ['1px', '2px']) {
      s.setRootVariables(`:root{--v:${value}; --other:${value}}`)
      expect([rootVariable('--v'), rootVariable('--other')]).toEqual(['7px', value])
    }
  })

  it('a page without root variables has no element for them', () => {
    new StyleSheet().insert('color: red;')
    expect(styles().map((el) => el.outerHTML)).toEqual(['<style data-pyreon-styler=""></style>'])
  })

  it('clearAll() (HMR purge) keeps the current block', () => {
    const s = new StyleSheet()
    s.setRootVariables(':root{--v:3px}')
    s.clearAll()
    expect(rootTexts()).toHaveLength(1)
    expect(rootVariable('--v')).toBe('3px')
  })

  it('replaces cleanly when something else removed the rule', () => {
    const s = new StyleSheet()
    s.setRootVariables(':root{--v:1px}')
    styles()[0]?.sheet?.deleteRule(0)
    s.setRootVariables(':root{--v:2px}')
    expect(rootTexts()).toHaveLength(1)
    expect(rootVariable('--v')).toBe('2px')
  })

  it('writes every rule of the text, and skips one that the browser rejects with a warning (dev)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = new StyleSheet()
    s.setRootVariables(':root{--v:1px}')
    const sheet = styles()[0]?.sheet as CSSStyleSheet
    const { insertRule } = sheet
    vi.spyOn(sheet, 'insertRule').mockImplementation((rule, at) => {
      if (rule.startsWith('::')) throw new Error('bad rule')

      return insertRule.call(sheet, rule, at)
    })
    s.setRootVariables(':root{--v:2px} ::no{--v:3px} [data-theme=dark]{--v:4px}')
    expect(rootTexts().map((text) => text.replace(/\s/g, ''))).toEqual([
      ':root{--v:2px;}',
      '[data-theme=dark]{--v:4px;}',
    ])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('the element has the nonce of the sheet', () => {
    new StyleSheet({ nonce: 'abc' }).setRootVariables(':root{--v:1px}')
    expect(styles().map((el) => el.getAttribute('nonce'))).toEqual(['abc', 'abc'])
  })

  it('does not throw when its element is not on the page', () => {
    const s = new StyleSheet()
    clear()
    expect(() => s.setRootVariables(':root{--v:1px}')).not.toThrow()
  })
})

describe('StyleSheet.setRootVariables — on a page from the server', () => {
  const page = (server: StyleSheet) => {
    server.setRootVariables(':root{--v:1px; --gone:1px}')
    server.insertGlobal('.card{color:red}')
  }

  it('the block is there once, and a change leaves no variable of the old theme', () => {
    const s = hydrate(page)
    s.setRootVariables(':root{--v:1px; --gone:1px}')
    expect(rootTexts()).toHaveLength(1)
    s.setRootVariables(':root{--v:2px}')
    expect(rootTexts()).toHaveLength(1)
    expect([rootVariable('--v'), rootVariable('--gone')]).toEqual(['2px', ''])
  })

  it.each([
    ['another theme on the client', ':root{--v:2px}', '2px'],
    ['a theme without variables on the client', '', ''],
  ])('%s takes the place of the one on the server', (_, css, value) => {
    hydrate(page).setRootVariables(css)
    expect([rootVariable('--v'), rootVariable('--gone')]).toEqual([value, ''])
  })

  it('the server may have sent variables without any rule', () => {
    const s = hydrate((server) => server.setRootVariables(':root{--v:1px}'))
    s.insertGlobal(':root{--v:7px}')
    s.setRootVariables(':root{--v:2px}')
    expect(rootTexts()).toHaveLength(2)
    expect(rootVariable('--v')).toBe('7px')
  })

  it('a second sheet has a block of its own, and leaves the one of the first alone', () => {
    const first = hydrate(page)
    first.setRootVariables(':root{--v:2px}')
    const second = new StyleSheet()
    second.setRootVariables(':root{--w:1px}')
    second.setRootVariables(':root{--w:2px}')
    expect([rootVariable('--v'), rootVariable('--w')]).toEqual(['2px', '2px'])
    first.setRootVariables('')
    expect(rootTexts()).toHaveLength(1)
  })
})

describe('StyleSheet.setRootVariables — on a static page with the CSS in files', () => {
  /** The links of the page. happy-dom loads no file, so the sheet is given. */
  const serveLinks = (sheet: () => CSSStyleSheet | null): StyleSheet => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<link rel="stylesheet" data-pyreon-vars><link rel="stylesheet" data-pyreon-styler>',
    )
    const [vars, rules] = document.head.querySelectorAll('link')
    Object.defineProperty(vars, 'sheet', { get: sheet })
    const global = new CSSStyleSheet()
    global.insertRule(':root{--brand:7px}')
    Object.defineProperty(rules, 'sheet', { value: global })

    return new StyleSheet()
  }

  const loaded = (): CSSStyleSheet => {
    const sheet = new CSSStyleSheet()
    sheet.insertRule(':root{--v:1px; --gone:1px; --brand:1px}')

    return sheet
  }

  const unreadable = () =>
    ({
      get cssRules() {
        throw new DOMException('another origin', 'SecurityError')
      },
    }) as unknown as CSSStyleSheet

  /** What a CSP does to a `<style>` without a nonce. */
  const refuseStyles = () => vi.spyOn(HTMLStyleElement.prototype, 'sheet', 'get').mockReturnValue(null)

  const tags = () => styles().map((el) => el.localName)
  const look = () => ['--v', '--gone', '--brand'].map(rootVariable)

  it('changes the rules of the link, also where a <style> is refused', () => {
    const sheet = loaded()
    const s = serveLinks(() => sheet)
    const refused = refuseStyles()
    s.setRootVariables(':root{--v:2px; --brand:2px}')
    expect(look()).toEqual(['2px', '', '7px'])
    s.setRootVariables(':root{--v:3px; --brand:3px}')
    expect(look()).toEqual(['3px', '', '7px'])
    refused.mockRestore()
    expect(tags()).toEqual(['link', 'link', 'style'])
  })

  it.each([
    ['is on another origin', unreadable],
    ['did not load', () => null],
  ])('puts a <style> in the place of a link whose file %s', (_, sheet) => {
    const s = serveLinks(sheet)
    s.setRootVariables(':root{--v:2px; --brand:2px}')
    expect(look()).toEqual(['2px', '', '7px'])
    s.setRootVariables(':root{--v:3px; --brand:3px}')
    expect(look()).toEqual(['3px', '', '7px'])
    expect(tags()).toEqual(['style', 'link', 'style'])
  })

  // happy-dom knows no `@layer`: `refused-styles.browser.test.ts` has the values.
  it('takes the link away where a <style> is refused, and makes one sheet without an element', () => {
    const s = serveLinks(unreadable)
    const refused = refuseStyles()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    s.setRootVariables(':root{--v:2px}')
    s.setRootVariables(':root{--v:3px}')
    warn.mockRestore()
    refused.mockRestore()
    expect(tags()).toEqual(['link', 'style'])
    expect(document.adoptedStyleSheets).toHaveLength(1)
  })
})

describe('StyleSheet.setRootVariables — SSR', () => {
  it('holds ONE block, emitted ahead of every other rule; reset() clears it', () => {
    const s = makeSSRSheet()
    s.injectRules(['.pyr-x{color:red}'], 'x')
    s.setRootVariables(':root{--v:1px}')
    s.setRootVariables(':root{--v:2px}')
    expect(s.getStyleRules()).toEqual([':root{--v:2px}', '.pyr-x{color:red}'])
    expect(s.getStyles()).toBe(':root{--v:2px}.pyr-x{color:red}')
    s.reset()
    expect(s.getStyleRules()).toEqual([])
  })

  it('getStyleTag() writes it in a tag of its own, in front of the rules', () => {
    const s = makeSSRSheet()
    s.setRootVariables(':root{--v:"</style>"}')
    const vars = '<style data-pyreon-vars="" nonce="n0">:root{--v:"<\\/style>"}</style>'
    // Without a rule there is no second tag: an empty one means a page without styles.
    expect(s.getStyleTag('n0')).toBe(vars)
    s.injectRules(['.pyr-x{color:red}'], 'x')
    expect(s.getStyleTag('n0')).toBe(
      `${vars}<style data-pyreon-styler="" nonce="n0">.pyr-x{color:red}</style>`,
    )
    s.setRootVariables('')
    expect(s.getStyleTag()).toBe('<style data-pyreon-styler="">.pyr-x{color:red}</style>')
  })

  it('streaming: emitted on the first flush and again only when it changes', () => {
    const s = makeSSRSheet()
    s.setRootVariables(':root{--v:1px}')
    expect(s.flushSSRPending()).toBe(':root{--v:1px}')
    expect(s.flushSSRPending()).toBe('')
    s.setRootVariables(':root{--v:2px}')
    s.injectRules(['.pyr-y{color:blue}'], 'y')
    expect(s.flushSSRPending()).toBe(':root{--v:2px}.pyr-y{color:blue}')
  })
})

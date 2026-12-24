// A page from the server brings its rules along. The client takes them over and
// writes only what is new, whatever block a rule is in: `@layer`, `@media`, both.
// A streamed page has them in several tags, in front of the one of the styler.
// In Chromium, because happy-dom has no `@layer`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSheet, type StyleSheet, type StyleSheetOptions } from '../sheet'

const ORDER = '@layer elements, rocketstyle, instance;'
const FRAMES = ['pyr-kf-turn', 'to{rotate: 1turn;}'] as const

/** CSS and layer of each component on the page. */
const PAGE: [css: string, layer?: string][] = [
  ['color: rgb(1, 1, 1);'],
  ['color: rgb(2, 2, 2);', 'elements'],
  ['color: rgb(3, 3, 3); @media (min-width: 1px){width: 30px;}', 'elements'],
  ['@media (min-width: 1px){width: 40px;}', 'rocketstyle'],
  ['color: rgb(5, 5, 5); @supports (color: red){@media (min-width: 1px){width: 50px;}}', 'rocketstyle'],
  ['color: rgb(6, 6, 6); @container (min-width: 1px){width: 60px;}'],
  ['color: rgb(7, 7, 7); @layer instance{width: 70px;}', 'elements'],
  ['color: rgb(8, 8, 8); &:hover{color: rgb(0, 0, 0);}', 'rocketstyle'],
]

/**
 * Global styles: a list of rules, inside blocks, without a selector, a rule that
 * is there twice, and values that the browser writes back in another form.
 */
const GLOBALS = [
  '.card{color: rgb(1, 2, 3);} .card:hover, .tile{top: 1px;}',
  '@layer base{.card{width: 1px;} @media (min-width: 1px){.card{width: 2px;}}}',
  '@font-face{font-family: Own; src: local("Arial");} @layer base, theme;',
  '.tile::before{content: "</style>";}',
  '.card{color: rgb(3, 2, 1);} .card{color: rgb(1, 2, 3);}',
  ':root{--brand: #FFF; --gap:  4px;--empty:;} :root[data-theme=dark]{--brand: #000;}',
  '.short{margin: 0 0 0 0; color: #0F0; background: url(a.png) no-repeat 0 0; font: bold 12px/1.5 "A B", serif;}',
  'A:HOVER>B , .x::AFTER{transition: all .3s; inset: 0; border: 0; color: RED !important}',
  '@font-face{font-family: "Other"; src: url(b.woff2) format("woff2"); unicode-range: U+000-5FF;}',
  `:root{--icon: url("data:image/svg+xml,<svg xmlns='x'><style></style></svg>"); --less: 1<a;}`,
]

/** The colour of each element: a global style before the component, one after it, and one that is dynamic. */
const winners = (component: string) =>
  ['early', 'late', 'live'].map((name) => style(`${name} ${component}`).color)

let own: StyleSheet
let names: string[]

const tags = () => document.querySelectorAll<HTMLStyleElement>('style[data-pyreon-stream], style[data-pyreon-styler]')

const removeTags = () => {
  for (const tag of tags()) tag.remove()
}

const written = () => [...tags()].flatMap((tag) => [...tag.sheet!.cssRules]).map((rule) => rule.cssText)

/** The rules of the page. The order of the layers comes first, once: a stream declares it, and the client again. */
const rules = () => {
  const all = written()

  return all.includes(ORDER) ? [ORDER, ...all.filter((rule) => rule !== ORDER)] : all
}

const insertPage = (sheet: StyleSheet) => PAGE.map(([css, layer]) => sheet.insert(css, layer))

/** CSS as `@pyreon/runtime-server` writes it into a stream: no `<` opens a tag, in a string and outside one. */
const escaped = (css: string): string =>
  css.replace(/"[^"]*"/g, (text) => text.replace(/<(?=[a-z/])/gi, '\\3c ')).replace(/<(?=[a-z/])/gi, '< ')

/** What the server sends: one tag, or one for each part of a stream. */
const SENT = {
  'in one tag': (server: StyleSheet) => server.getStyleTag(),
  'of a stream': (server: StyleSheet) => {
    const sent = [...server.getStyleRules()]
    if (sent.some((rule) => rule.startsWith('@layer '))) sent[0] = ORDER + sent[0]
    const parts = sent.map((rule, i) => `<style data-pyreon-stream="${i}">${escaped(rule)}</style>`)

    return `${parts.join('')}<style data-pyreon-styler></style>`
  },
}

let sent: keyof typeof SENT = 'in one tag'

/** Puts the styles of a server page into the document. */
const serve = (render: (server: StyleSheet) => void): void => {
  removeTags()
  const server = createSheet()
  ;(server as unknown as { isSSR: boolean }).isSSR = true
  render(server)
  removeTags()
  document.head.insertAdjacentHTML('beforeend', SENT[sent](server))
}

/** Renders the page on the server, then starts the client on it. */
const open = (options?: StyleSheetOptions, globals: string[] = []): void => {
  serve((server) => {
    server.insertKeyframes(...FRAMES)
    for (const css of globals) server.insertGlobal(css)
    names = insertPage(server)
  })
  own = createSheet(options)
}

const style = (className: string): CSSStyleDeclaration => {
  const el = document.body.appendChild(document.createElement('i'))
  el.className = className
  el.dataset.probe = ''

  return getComputedStyle(el)
}

const cleanUp = () => {
  for (const el of document.querySelectorAll('[data-probe]')) el.remove()
  removeTags()
}

describe.each(['in one tag', 'of a stream'] as const)('the rules of a server page %s, in Chromium', (kind) => {
  beforeEach(() => {
    sent = kind
    open()
  })
  afterEach(cleanUp)

  it('the client does not write a rule again that is there', () => {
    const before = rules()
    own.insertKeyframes(...FRAMES)
    expect(insertPage(own)).toEqual(names)
    expect(rules()).toEqual(before)
  })

  it('the order of the layers is declared before every rule, and once in a tag', () => {
    const first = written()
    expect(first.map((rule) => rule === ORDER).slice(0, -1)).toEqual([true, ...first.slice(2).map(() => false)])
    expect(first.filter((rule) => rule === ORDER)).toHaveLength(kind === 'in one tag' ? 1 : 2)
  })

  it('a rule that is new on the client lands in its own layer', () => {
    const low = own.insert('color: rgb(9, 9, 9); display: block;', 'elements')
    expect(rules().at(-1)).toMatch(new RegExp(`^@layer elements \\{\\s*\\.${low} `))
    // `elements` loses to the server's `rocketstyle`, though it is written later.
    expect(style(`${low} ${names[4]}`).color).toBe('rgb(5, 5, 5)')
    const high = own.insert('color: rgb(9, 9, 9);', 'instance')
    expect(style(`${names[4]} ${high}`).color).toBe('rgb(9, 9, 9)')
  })

  it('eviction removes the rules of the server too, and they come back when they are used', async () => {
    open({ maxCacheSize: PAGE.length + 1 })
    const inUse = style(names[1] as string)
    for (let n = 0; n < 40; n++) own.insert(`top: ${n}px;`)
    await Promise.resolve()

    const text = rules().join('\n')
    for (const [n, name] of names.entries()) {
      expect([own.isLive(name), text.includes(name)], PAGE[n]?.[0]).toEqual([n === 1, n === 1])
    }
    expect(inUse.color).toBe('rgb(2, 2, 2)')
    // An animation has no class on an element: its keyframes stay.
    expect(text).toContain(FRAMES[0])

    expect(insertPage(own)).toEqual(names)
    expect(style(names[4] as string).color).toBe('rgb(5, 5, 5)')
  })

  it('a rule of a block that holds other classes too is not removed with its class', async () => {
    removeTags()
    document.head.insertAdjacentHTML(
      'beforeend',
      '<style data-pyreon-styler>@layer elements{.pyr-one{color: rgb(1, 2, 3);}.pyr-two{color: rgb(3, 2, 1);}}</style>',
    )
    own = createSheet({ maxCacheSize: 2 })
    const two = style('pyr-two')
    for (let n = 0; n < 9; n++) own.insert(`top: ${n}px;`)
    await Promise.resolve()
    expect([own.isLive('pyr-one'), own.isLive('pyr-two')]).toEqual([false, true])
    expect(two.color).toBe('rgb(3, 2, 1)')
  })

  it('a second sheet on the page leaves the rules of the first one alone', async () => {
    const second = createSheet({ maxCacheSize: 2 })
    expect(names.map((name) => second.has(name))).toEqual(names.map(() => true))
    for (let n = 0; n < 40; n++) second.insert(`top: ${n}px;`)
    await Promise.resolve()

    expect(names.map((name) => second.has(name))).toEqual(names.map(() => false))
    expect(style(names[4] as string).color).toBe('rgb(5, 5, 5)')
    expect(own.isLive(names[4] as string)).toBe(true)
  })

  it('after clearCache() a rule is written again, after clearAll() only once', () => {
    own.clearCache()
    expect(names.map((name) => own.has(name))).toEqual(names.map(() => false))
    const before = rules().length
    insertPage(own)
    expect(rules().length).toBeGreaterThan(before)

    own.clearAll()
    expect(rules()).toHaveLength(2)
    insertPage(own)
    expect(rules()).toHaveLength(before)
  })

  it('the client does not write a global style again that is there', () => {
    open({}, GLOBALS)
    const before = rules()
    expect(before.length).toBeGreaterThan(PAGE.length + GLOBALS.length)
    // Not in the order of the server, as with a module that loads later.
    for (const css of [...GLOBALS].reverse()) own.insertGlobal(css, true)
    expect(rules()).toEqual(before)

    // A new one is written at the end, also when it repeats a rule that is taken.
    own.insertGlobal('.card{color: rgb(1, 2, 3);}')
    expect(rules()).toEqual([...before, '.card { color: rgb(1, 2, 3); }'])
  })

  it.each([
    ['plain rules', ''],
    ['a value that the browser writes in another form', 'margin: 0 0 0 0; background: url(a.png); color: #FFF; '],
  ])('the same rule wins on every page: %s', (_, more) => {
    const css = (name: string, n: number) => `.${name}{${more}color: rgb(0, 0, ${n});}`
    /** Defined in this order: a global style, the component, a global style. Then a dynamic one renders. */
    const define = (sheet: StyleSheet) => {
      sheet.insertGlobal(css('early', 1), true, 1)
      const component = sheet.insert(`${more}color: rgb(0, 0, 2);`, undefined, false)
      sheet.insertGlobal(css('late', 3), true, 3)
      sheet.markUsed(component, 2)
      sheet.insertGlobal(css('live', 4))

      return component
    }
    const expected = [2, 3, 4].map((n) => `rgb(0, 0, ${n})`)
    removeTags()
    const alone = define(createSheet())
    expect(winners(alone), 'client only').toEqual(expected)

    serve(define)
    expect(winners(alone), 'server page').toEqual(expected)

    const before = rules()
    expect(define(createSheet())).toBe(alone)
    expect(winners(alone), 'after hydration').toEqual(expected)
    expect(rules()).toEqual([ORDER, ...before])
  })

  it('an @import of the server page stays, once', async () => {
    const css = '@import url("data:text/css,.far{top: 1px;}"); .near{top: 2px;}'
    serve((server) => server.insertGlobal(css, true))
    // Firefox gives a tag its `sheet` when the import is there. A script of the page waits for that too.
    await vi.waitFor(() => expect([...tags()].filter((tag) => !tag.sheet)).toEqual([]))
    const before = rules()
    expect(before).toEqual([expect.stringMatching(/^@import/), '.near { top: 2px; }'])
    own = createSheet()
    own.insertGlobal(css, true)
    expect(rules()).toEqual([ORDER, ...before])
  })

  it('a layer that the page declares in front of the sheet stays below the ones of the framework', () => {
    const order = document.createElement('style')
    order.textContent = '@layer reset, elements, rocketstyle, instance;'
    document.head.prepend(order)
    open({}, ['@layer reset{.card{color: rgb(1, 2, 3);}}'])
    const component = own.insert('color: rgb(9, 9, 9);', 'elements')
    expect(style(`card ${component}`).color).toBe('rgb(9, 9, 9)')
    order.remove()

    // Without it, `reset` is declared last and wins.
    expect(style(`card ${component}`).color).toBe('rgb(1, 2, 3)')
  })

  it('a global style from the server is removed like one of the client', async () => {
    open({ maxCacheSize: PAGE.length + 3 }, GLOBALS)
    const inUse = own.insertGlobal(GLOBALS[0] as string)
    own.retain(inUse)
    const dropped = own.insertGlobal(GLOBALS[4] as string)
    expect(rules().join().match(/rgb\(3, 2, 1\)/g)).toHaveLength(1)
    for (let n = 0; n < 40; n++) own.insert(`top: ${n}px;`)
    await Promise.resolve()
    expect([own.isLive(inUse), own.isLive(dropped)]).toEqual([true, false])
    expect(rules().join()).not.toContain('rgb(3, 2, 1)')
    expect(style('card').color).toBe('rgb(1, 2, 3)')

    own.insertGlobal(GLOBALS[4] as string)
    expect(rules().slice(-2)).toEqual(['.card { color: rgb(3, 2, 1); }', '.card { color: rgb(1, 2, 3); }'])
  })

  it('after clearAll() a global style is written, and a second sheet writes its own', () => {
    open({}, GLOBALS)
    const second = createSheet()
    const before = rules()
    second.insertGlobal(GLOBALS[0] as string)
    expect(rules()).toHaveLength(before.length + 2)

    own.clearAll()
    own.insertGlobal(GLOBALS[0] as string)
    expect(style('card').color).toBe('rgb(1, 2, 3)')
  })

  it('a global rule that names a generated class does not stand in for it', () => {
    removeTags()
    const [css, layer] = PAGE[1] as [string, string]
    const name = names[1] as string
    document.head.insertAdjacentHTML(
      'beforeend',
      `<style data-pyreon-styler>.${name}.open{top: 0px;}@layer base{.${name} b{top: 0px;}.card{.${name}{top: 0px;}}}</style>`,
    )
    own = createSheet()
    expect(own.has(name)).toBe(false)
    own.insert(css, layer)
    expect(style(name).color).toBe('rgb(2, 2, 2)')
  })
})

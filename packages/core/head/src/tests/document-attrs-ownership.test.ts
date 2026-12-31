/**
 * #5002 review — the server and the client must agree on which `<html>` /
 * `<body>` attributes and class tokens the HEAD owns.
 *
 * The client removes only what it owns (`data-pyreon-head-attrs`,
 * `data-pyreon-head-class`). A server that writes attributes WITHOUT those
 * markers hands the client tokens it can never remove: template `base`, server
 * head class `light`, client theme `dark` → `base light dark` forever. So the
 * server writes the same markers, and every test here goes through the real
 * server half (`renderWithHead` + `applyDocumentAttrs`) and then the real
 * client half (`mount` → `syncDom`) over the document the server produced.
 *
 * Also locked here: the value rule (`null`/`undefined`/`false` skipped, `true`
 * a bare attribute, anything else `String()`-ed — the element renderer's rule)
 * on both halves, and that only the document's REAL `<html>` / `<body>` start
 * tags are rewritten (never one inside a comment, a script, a style, a
 * textarea or a title).
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '../index'
import { applyDocumentAttrs, prepareDocumentAttrs, renderWithHead } from '../ssr'

const TEMPLATE = `<!doctype html>
<html class="base" lang="en">
  <head><!--pyreon-head--></head>
  <body class="page"><div id="app"><!--pyreon-app--></div></body>
</html>`

/** Render `input` on the server and return the finished document. */
async function serverDocument(input: () => UseHeadInput, template = TEMPLATE): Promise<string> {
  function Page() {
    useHead(input)
    return h('div', null)
  }
  const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(h(Page, null))

  return applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
    .replace('<!--pyreon-head-->', () => head)
    .replace('<!--pyreon-app-->', () => html)
}

/** Make the live document's `<html>` / `<body>` attributes the server's. */
function loadIntoDocument(doc: string): void {
  const parsed = new DOMParser().parseFromString(doc, 'text/html')
  const pairs: Array<[Element, Element]> = [
    [document.documentElement, parsed.documentElement],
    [document.body, parsed.body],
  ]
  for (const [live, src] of pairs) {
    for (const a of [...live.attributes]) live.removeAttribute(a.name)
    for (const a of [...src.attributes]) live.setAttribute(a.name, a.value)
  }
}

let container: HTMLElement
let dispose: (() => void) | undefined

/** Hydrate a client page whose head comes from `input`. */
function mountClient(input: () => UseHeadInput): void {
  function Page() {
    useHead(input)
    return h('div', null)
  }
  dispose = mount(h(HeadProvider, { context: createHeadContext(), children: h(Page, null) }), container)
}

const classes = (el: Element) => [...el.classList]

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  container.remove()
  for (const el of [document.documentElement, document.body]) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
  }
})

describe('server writes the ownership markers the client reads', () => {
  it('server head class light, client theme dark: hydration swaps it, navigation removes it', async () => {
    loadIntoDocument(await serverDocument(() => ({ htmlAttrs: { class: 'light' } })))
    expect(classes(document.documentElement)).toEqual(['base', 'light'])

    // The client reads the theme from localStorage: `dark`, not the server's `light`.
    const route = signal<'themed' | 'plain'>('themed')
    mountClient(() => (route() === 'themed' ? { htmlAttrs: { class: 'dark' } } : {}))
    expect(classes(document.documentElement)).toEqual(['base', 'dark'])

    route.set('plain') // navigate to a page that sets no head class
    expect(classes(document.documentElement)).toEqual(['base'])
  })

  it('a page with no head class on the client removes the server head class on hydration', async () => {
    loadIntoDocument(await serverDocument(() => ({ htmlAttrs: { class: 'light' } })))
    mountClient(() => ({}))
    expect(classes(document.documentElement)).toEqual(['base'])
  })

  it('a template token the head also sets is never removed (the template owns it)', async () => {
    loadIntoDocument(await serverDocument(() => ({ htmlAttrs: { class: 'base light' } })))
    const route = signal(true)
    mountClient(() => (route() ? { htmlAttrs: { class: 'base light' } } : {}))
    expect(classes(document.documentElement)).toEqual(['base', 'light'])
    route.set(false)
    expect(classes(document.documentElement)).toEqual(['base'])
  })

  it('a class the APP toggles on <html> at runtime survives head updates and navigations', async () => {
    loadIntoDocument(await serverDocument(() => ({ htmlAttrs: { class: 'light' } })))
    const route = signal<'a' | 'b' | 'none'>('a')
    mountClient(() =>
      route() === 'a' ? { htmlAttrs: { class: 'light' } } : route() === 'b' ? { htmlAttrs: { class: 'sepia' } } : {},
    )
    // A theme switcher writes the class list directly (as ThemeToggle does).
    document.documentElement.classList.add('user-dark')
    route.set('b')
    expect(classes(document.documentElement)).toEqual(['base', 'user-dark', 'sepia'])
    route.set('none')
    expect(classes(document.documentElement)).toEqual(['base', 'user-dark'])
    route.set('a')
    expect(classes(document.documentElement)).toEqual(['base', 'user-dark', 'light'])
  })

  it('attributes other than class: a server-written one the client page does not set is removed', async () => {
    loadIntoDocument(
      await serverDocument(() => ({ htmlAttrs: { 'data-theme': 'light' }, bodyAttrs: { 'data-page': 'home' } })),
    )
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    mountClient(() => ({ htmlAttrs: { lang: 'cs' } }))
    expect(document.documentElement.getAttribute('data-theme')).toBeNull()
    expect(document.body.getAttribute('data-page')).toBeNull()
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
  })

  it('the server document carries the markers', async () => {
    const doc = await serverDocument(() => ({ htmlAttrs: { class: 'base light', lang: 'cs' } }))
    expect(doc).toContain('<html class="base light" lang="cs" data-pyreon-head-attrs="class,lang" data-pyreon-head-class="light">')
  })
})

describe('non-string values: one rule on the server and the client', () => {
  // `htmlAttrs` is typed `Record<string, string>`, but JS callers (and loose
  // configs) pass numbers, booleans and undefined. This used to throw inside
  // the server serializer — a 500 in SSR, a failed page in SSG.
  const loose = { lang: undefined, 'data-v': 2, hidden: true, 'data-off': false, 'data-null': null } as unknown as Record<string, string>

  it('the server skips null / undefined / false, writes true bare, String()s the rest', async () => {
    const doc = await serverDocument(() => ({ htmlAttrs: loose, bodyAttrs: loose }))
    expect(doc).toContain('<html class="base" lang="en" data-v="2" hidden data-pyreon-head-attrs="data-v,hidden">')
    expect(doc).toContain('<body class="page" data-v="2" hidden data-pyreon-head-attrs="data-v,hidden">')
  })

  it('applyDocumentAttrs called directly applies the same rule', () => {
    expect(applyDocumentAttrs('<html><body>', loose, {})).toBe(
      '<html data-v="2" hidden data-pyreon-head-attrs="data-v,hidden"><body>',
    )
  })

  it('the client applies the same rule', () => {
    mountClient(() => ({ htmlAttrs: loose }))
    const el = document.documentElement
    expect(el.getAttribute('data-v')).toBe('2')
    expect(el.getAttribute('hidden')).toBe('')
    expect(el.hasAttribute('lang')).toBe(false)
    expect(el.hasAttribute('data-off')).toBe(false)
    expect(el.hasAttribute('data-null')).toBe(false)
  })
})

describe('only the real <html> / <body> start tags are rewritten', () => {
  it('skips a commented-out tag', () => {
    expect(applyDocumentAttrs('<html><!-- <body class="old"> --><body>', {}, { id: 'b' })).toBe(
      '<html><!-- <body class="old"> --><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('skips tag text inside <script>, <style>, <textarea> and <title>', () => {
    const doc
      = '<html><head><title>a <body> b</title><style>p::after{content:"<body>"}</style>'
        + '<script>var s = "<body>"; var t = "<html>"</script></head><body><textarea><body></textarea></body></html>'
    expect(applyDocumentAttrs(doc, { lang: 'cs' }, { class: 'dark' })).toBe(
      doc
        .replace('<html><head>', '<html lang="cs" data-pyreon-head-attrs="lang"><head>')
        .replace('</head><body>', '</head><body class="dark" data-pyreon-head-attrs="class" data-pyreon-head-class="dark">'),
    )
  })

  it('a <script> whose text holds </scrip but not </script> does not end early', () => {
    const doc = '<html><script>var a = "</scrip" + "t>"; var b = "<body>"</script><body>'
    expect(applyDocumentAttrs(doc, {}, { id: 'b' })).toBe(
      '<html><script>var a = "</scrip" + "t>"; var b = "<body>"</script><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('IE conditional comments: the uncommented <html> is the one rewritten, deterministically', () => {
    const doc = '<!--[if IE]><html class="ie"><![endif]--><!--[if !IE]><!--><html class="x"><!--<![endif]--><body>'
    expect(applyDocumentAttrs(doc, { lang: 'cs' }, {})).toBe(
      '<!--[if IE]><html class="ie"><![endif]--><!--[if !IE]><!--><html class="x" lang="cs" data-pyreon-head-attrs="lang"><!--<![endif]--><body>',
    )
  })

  it('an unterminated comment or raw-text element hides everything after it', () => {
    expect(applyDocumentAttrs('<!-- <html>', { lang: 'cs' }, {})).toBe('<!-- <html>')
    expect(applyDocumentAttrs('<script> <body>', {}, { id: 'b' })).toBe('<script> <body>')
  })
})

describe('<template> content is inert: its <html> / <body> are not the document\'s', () => {
  it('skips a <body> inside a <template>, nested templates included', () => {
    const doc = '<html><head><template><body class="t"><template><body></template><body></template></head><body>'
    expect(applyDocumentAttrs(doc, {}, { id: 'b' })).toBe(
      '<html><head><template><body class="t"><template><body></template><body></template></head><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('a template closed with an upper-case end tag still ends', () => {
    expect(applyDocumentAttrs('<TEMPLATE><body></TEMPLATE ><body>', {}, { id: 'b' })).toBe(
      '<TEMPLATE><body></TEMPLATE ><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('an unclosed <template> hides the rest (a browser never leaves it either)', () => {
    expect(applyDocumentAttrs('<html><template><body>', { lang: 'cs' }, { id: 'b' })).toBe(
      '<html lang="cs" data-pyreon-head-attrs="lang"><template><body>',
    )
  })
})

describe('attribute names are case-insensitive: one rule on the server and the client', () => {
  it('the server merges a key spelled Class as tokens and writes the name lower-cased', async () => {
    const doc = await serverDocument(() => ({ htmlAttrs: { Class: 'light', LANG: 'cs' } }))
    expect(doc).toContain('<html class="base light" lang="cs" data-pyreon-head-attrs="class,lang" data-pyreon-head-class="light">')
    expect(applyDocumentAttrs('<html class="a"><body>', { Class: 'b' }, {})).toBe(
      '<html class="a b" data-pyreon-head-attrs="class" data-pyreon-head-class="b"><body>',
    )
  })

  it('the client merges a key spelled Class as tokens too, and removes only its token', () => {
    document.documentElement.setAttribute('class', 'theme')
    const on = signal(true)
    mountClient(() => (on() ? { htmlAttrs: { Class: 'light' } } : {}))
    expect(classes(document.documentElement)).toEqual(['theme', 'light'])
    on.set(false)
    expect(classes(document.documentElement)).toEqual(['theme'])
  })

  it('Lang and lang from two entries are one attribute, the later wins', async () => {
    function A() {
      useHead({ htmlAttrs: { Lang: 'en' } })
      return h(B, null)
    }
    function B() {
      useHead({ htmlAttrs: { lang: 'cs' } })
      return h('div', null)
    }
    const { htmlAttrs } = await renderWithHead(h(A, null))
    expect(htmlAttrs).toEqual({ lang: 'cs' })
  })
})

describe('prepareDocumentAttrs: locate once, render per request', () => {
  it('renders the same tags applyDocumentAttrs writes, at the located range', () => {
    const doc = prepareDocumentAttrs(TEMPLATE)
    const html = doc.html
    const body = doc.body
    if (html === null || body === null) throw new Error('tags not found')
    expect(TEMPLATE.slice(html.start, html.end)).toBe('<html class="base" lang="en">')
    expect(TEMPLATE.slice(body.start, body.end)).toBe('<body class="page">')
    const attrs = { lang: 'cs', class: 'x' }
    const tag = html.render(attrs)
    expect(TEMPLATE.slice(0, html.start) + tag + TEMPLATE.slice(html.end)).toBe(applyDocumentAttrs(TEMPLATE, attrs, {}))
    expect(html.render({})).toBeNull()
    expect(html.render(undefined)).toBeNull()
    expect(prepareDocumentAttrs('<p>no document</p>')).toEqual({ html: null, body: null })
  })
})

// Every arm of the start-tag reader and the tokenizer, each with the output it
// must produce (#5009 review: 100% coverage floor of @pyreon/head).
describe('start-tag reader and tokenizer edge cases', () => {
  const lang = { lang: 'cs' }
  const marker = 'data-pyreon-head-attrs="lang"'

  it('unquoted values, bare attributes and duplicate names keep their source text', () => {
    expect(applyDocumentAttrs('<html data-x=1 hidden lang=en lang="dup"><body>', lang, {})).toBe(
      `<html data-x=1 hidden lang="cs" lang="dup" ${marker}><body>`,
    )
    // An unquoted value running to the closing `>`.
    expect(applyDocumentAttrs('<html dir=ltr>', lang, {})).toBe(`<html dir=ltr lang="cs" ${marker}>`)
  })

  it('a start tag that never closes is not rewritten', () => {
    for (const doc of ['<html lang=en', '<html lang', '<html ', '<html lang="en', "<html lang='en"]) {
      expect(applyDocumentAttrs(doc, lang, {}), doc).toBe(doc)
    }
  })

  it('an unterminated declaration or end tag, or a <plaintext>, ends the scan', () => {
    expect(applyDocumentAttrs('<html></p <body>', lang, { id: 'b' })).toBe(`<html lang="cs" ${marker}></p <body>`)
    expect(applyDocumentAttrs('<html></p', lang, { id: 'b' })).toBe(`<html lang="cs" ${marker}></p`)
    expect(applyDocumentAttrs('<html><!doctype', lang, { id: 'b' })).toBe(`<html lang="cs" ${marker}><!doctype`)
    expect(applyDocumentAttrs('<html><plaintext><body>', lang, { id: 'b' })).toBe(`<html lang="cs" ${marker}><plaintext><body>`)
    expect(applyDocumentAttrs('<html> no more tags', lang, { id: 'b' })).toBe(`<html lang="cs" ${marker}> no more tags`)
  })

  it('a < that opens no tag is text', () => {
    expect(applyDocumentAttrs('<html><p>1 < 2</p><body>', {}, { id: 'b' })).toBe(
      '<html><p>1 < 2</p><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('a raw-text end tag must be name-bounded; whitespace may follow the name', () => {
    expect(applyDocumentAttrs('<html><script>"</scriptx><body>"</script ><body>', {}, { id: 'b' })).toBe(
      '<html><script>"</scriptx><body>"</script ><body id="b" data-pyreon-head-attrs="id">',
    )
    expect(applyDocumentAttrs('<html><style>a{}</style/><body>', {}, { id: 'b' })).toBe(
      '<html><style>a{}</style/><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('other end tags inside a <template> do not close it', () => {
    expect(applyDocumentAttrs('<template><div></div><body></template><body>', {}, { id: 'b' })).toBe(
      '<template><div></div><body></template><body id="b" data-pyreon-head-attrs="id">',
    )
  })

  it('a class with no tokens adds no class attribute and owns no token', () => {
    expect(applyDocumentAttrs('<html><body>', { class: '  ' }, {})).toBe('<html data-pyreon-head-attrs="class"><body>')
  })
})


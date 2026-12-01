/**
 * #5002 — `useHead({ htmlAttrs, bodyAttrs })` must reach the document's own
 * `<html>` / `<body>` tags on the server (`applyDocumentAttrs`) and merge with
 * the template's attributes by one rule on BOTH halves: the head's value wins
 * per attribute, `class` is merged (a theme class on `<html>` survives).
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHeadContext, HeadProvider, useHead } from '../index'
import { applyDocumentAttrs, renderWithHead } from '../ssr'

const TEMPLATE = `<!doctype html>
<html class="dark no-js" lang="en" data-x='1'>
  <head><meta charset="UTF-8" /><!--pyreon-head--></head>
  <body class="page"><div id="app"><!--pyreon-app--></div></body>
</html>`

describe('applyDocumentAttrs', () => {
  it('returns the input unchanged when nothing is set', () => {
    expect(applyDocumentAttrs(TEMPLATE, {}, {})).toBe(TEMPLATE)
    expect(applyDocumentAttrs(TEMPLATE, undefined, undefined)).toBe(TEMPLATE)
  })

  it('writes attributes into <html> and <body>: head wins per attribute, class merges', () => {
    const out = applyDocumentAttrs(TEMPLATE, { lang: 'cs', class: 'dark theme-x', dir: 'ltr' }, { class: 'docs', 'data-page': 'home' })
    expect(out).toContain(`<html class="dark no-js theme-x" lang="cs" data-x='1' dir="ltr" data-pyreon-head-attrs="lang,class,dir" data-pyreon-head-class="theme-x">`)
    expect(out).toContain(`<body class="page docs" data-page="home" data-pyreon-head-attrs="class,data-page" data-pyreon-head-class="docs">`)
    // Nothing else moved.
    expect(out.replace(/<html[^>]*>/, '').replace(/<body[^>]*>/, '')).toBe(
      TEMPLATE.replace(/<html[^>]*>/, '').replace(/<body[^>]*>/, ''),
    )
  })

  it('adds attributes to a bare tag and matches tag and attribute names case-insensitively', () => {
    expect(applyDocumentAttrs('<!DOCTYPE html><HTML LANG="en"><BODY>', { lang: 'de' }, { id: 'b' })).toBe(
      '<!DOCTYPE html><HTML lang="de" data-pyreon-head-attrs="lang"><BODY id="b" data-pyreon-head-attrs="id">',
    )
    expect(applyDocumentAttrs('<html><body>', { lang: 'cs' }, {})).toBe('<html lang="cs" data-pyreon-head-attrs="lang"><body>')
  })

  it('never matches the doctype, a longer tag name, or a quoted > inside the tag', () => {
    expect(applyDocumentAttrs('<!doctype html><htmlx><html data-a="1>2">', { lang: 'cs' }, {})).toBe(
      '<!doctype html><htmlx><html data-a="1>2" lang="cs" data-pyreon-head-attrs="lang">',
    )
  })

  it('escapes values and drops names the head guard refuses', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = applyDocumentAttrs(
      '<html><body>',
      { lang: '"><script>alert(1)</script>', onclick: 'alert(1)', 'a b': 'x' },
      { class: '"evil' },
    )
    expect(out).toBe('<html lang="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;" data-pyreon-head-attrs="lang"><body class="&quot;evil" data-pyreon-head-attrs="class" data-pyreon-head-class="&quot;evil">')
    warn.mockRestore()
  })

  it('leaves a fragment without the tag alone (compiled-template parts)', () => {
    expect(applyDocumentAttrs('<div id="app">', { lang: 'cs' }, { id: 'b' })).toBe('<div id="app">')
  })
})

describe('renderWithHead → applyDocumentAttrs', () => {
  it('a page that sets htmlAttrs produces a document with that <html lang>', async () => {
    function Page() {
      useHead({ title: 'Home', htmlAttrs: { lang: 'cs' }, bodyAttrs: { class: 'home' } })
      return h('h1', null, 'Home')
    }
    const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(h(Page, null))
    const doc = applyDocumentAttrs(TEMPLATE, htmlAttrs, bodyAttrs)
      .replace('<!--pyreon-head-->', () => head)
      .replace('<!--pyreon-app-->', () => html)
    expect(doc).toMatch(/<html class="dark no-js" lang="cs" data-x='1' data-pyreon-head-attrs="lang">/)
    expect(doc).toContain('<body class="page home" data-pyreon-head-attrs="class" data-pyreon-head-class="home">')
    expect(doc).toContain('<title>Home</title>')
  })
})

describe('client: class on <html> / <body> is merged, not replaced', () => {
  let container: HTMLElement
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    document.documentElement.setAttribute('class', 'dark')
    document.documentElement.removeAttribute('lang')
    document.documentElement.removeAttribute('data-pyreon-head-attrs')
    document.documentElement.removeAttribute('data-pyreon-head-class')
  })
  afterEach(() => {
    container.remove()
    document.documentElement.removeAttribute('class')
  })

  it('keeps the template class, and removes only its own tokens when a route stops setting them', () => {
    const route = signal<'cs' | 'en' | 'none'>('cs')
    function Page() {
      useHead(() =>
        route() === 'cs'
          ? { htmlAttrs: { lang: 'cs', class: 'theme-cs' } }
          : route() === 'en'
            ? { htmlAttrs: { lang: 'en', class: 'theme-en' } }
            : {},
      )

      return h('div', null)
    }
    mount(h(HeadProvider, { context: createHeadContext(), children: h(Page, null) }), container)
    const el = document.documentElement
    expect(el.getAttribute('lang')).toBe('cs')
    expect([...el.classList]).toEqual(['dark', 'theme-cs'])

    route.set('en') // client navigation to a route in another language
    expect(el.getAttribute('lang')).toBe('en')
    expect([...el.classList]).toEqual(['dark', 'theme-en'])

    route.set('none')
    expect(el.getAttribute('lang')).toBeNull()
    expect([...el.classList]).toEqual(['dark'])
  })

  it('hydrating a server-merged class changes nothing', () => {
    document.documentElement.setAttribute('class', 'dark theme-cs')
    function Page() {
      useHead({ htmlAttrs: { class: 'theme-cs' } })
      return h('div', null)
    }
    mount(h(HeadProvider, { context: createHeadContext(), children: h(Page, null) }), container)
    expect(document.documentElement.getAttribute('class')).toBe('dark theme-cs')
  })
})

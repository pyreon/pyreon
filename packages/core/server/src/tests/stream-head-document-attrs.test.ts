// @vitest-environment happy-dom
/**
 * #5011 follow-up to #5009 — `htmlAttrs` / `bodyAttrs` in STREAMED documents.
 *
 * - Attributes registered before the shell's first flush point are written
 *   into the shell's own `<html>` / `<body>` start tags (the string-mode rule,
 *   `prepareDocumentAttrs`, with the ownership markers), so crawlers that run
 *   no scripts see them and a page that only sets `lang` needs no update script.
 * - Attributes that change AFTER the shell go out through the stream applier,
 *   which follows the same class-token rule and markers as the client
 *   (`dom.ts`), so a client navigation to a page without the head class removes
 *   exactly head's tokens: the template's and the app's stay.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { createHandler } from '../handler'

const TEMPLATE
  = '<!DOCTYPE html><html class="base" lang="en"><head><!--pyreon-head--></head>'
    + '<body class="page"><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App = () => h(RouterView, null)

async function streamed(routes: RouteRecord[], template = TEMPLATE): Promise<string[]> {
  const handler = createHandler({ App, routes, mode: 'stream', template, clientEntry: false })
  const res = await handler(new Request('http://x/'))
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  const out: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out.push(decoder.decode(value))
  }
}

function startTag(html: string, name: 'html' | 'body'): string {
  const at = html.search(new RegExp(`<${name}[\\s>]`))
  return html.slice(at, html.indexOf('>', at) + 1)
}

/** Load a streamed document into the live one the way a browser parses it: attributes, then each inline head update in order. */
function loadStreamed(html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  for (const [live, src] of [[document.documentElement, parsed.documentElement], [document.body, parsed.body]] as const) {
    for (const a of [...live.attributes]) live.removeAttribute(a.name)
    for (const a of [...src.attributes]) live.setAttribute(a.name, a.value)
  }
  for (const s of parsed.querySelectorAll('script[data-pyreon-head-stream]')) new Function(s.textContent as string)()
}

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  for (const el of [document.documentElement, document.body]) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
  }
  document.body.innerHTML = ''
  delete (window as { __PHS?: unknown }).__PHS
})

describe('stream mode writes htmlAttrs / bodyAttrs into the shell tags', () => {
  it('the first chunk carries them on <html> / <body> with the ownership markers; no update script', async () => {
    function Page() {
      useHead({ htmlAttrs: { class: 'dark', lang: 'cs' }, bodyAttrs: { class: 'home page' } })
      return h('p', null, 'x')
    }
    const parts = await streamed([{ path: '/', component: Page }])
    const first = parts[0] as string
    expect(startTag(first, 'html')).toBe(
      '<html class="base dark" lang="cs" data-pyreon-head-attrs="class,lang" data-pyreon-head-class="dark">',
    )
    expect(startTag(first, 'body')).toBe('<body class="page home" data-pyreon-head-attrs="class" data-pyreon-head-class="home">')
    expect(parts.join('')).not.toContain('data-pyreon-head-stream')
  })

  it('a page that sets no attributes keeps the template tags byte-for-byte', async () => {
    function Page() {
      useHead({ title: 'T' })
      return h('p', null, 'x')
    }
    const html = (await streamed([{ path: '/', component: Page }])).join('')
    expect(startTag(html, 'html')).toBe('<html class="base" lang="en">')
    expect(startTag(html, 'body')).toBe('<body class="page">')
    expect(html).not.toContain('data-pyreon-head-stream')
  })

  it('a template whose <body> tag comes after the app slot still gets the attributes, by the update script', async () => {
    function Page() {
      useHead({ htmlAttrs: { lang: 'cs' }, bodyAttrs: { 'data-page': 'home' } })
      return h('p', null, 'x')
    }
    const template = '<!DOCTYPE html><html><head><!--pyreon-head--></head><!--pyreon-app--><body><!--pyreon-scripts--></body></html>'
    const html = (await streamed([{ path: '/', component: Page }], template)).join('')
    expect(startTag(html, 'html')).toBe('<html lang="cs" data-pyreon-head-attrs="lang">')
    expect(startTag(html, 'body')).toBe('<body>')
    const script = html.slice(html.indexOf('data-pyreon-head-stream'))
    expect(script).toContain('"b":{"data-page":"home"}')
    expect(script).not.toContain('"a":')
  })
})

describe('stream mode + client navigation: head removes only its own class tokens', () => {
  it('shell class + a late boundary class, then a client page without them: template and app classes stay', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const Late = (async () => {
      await gate
      function Wide() {
        useHead({ htmlAttrs: { class: 'dark wide' } })
        return h('p', null, 'late')
      }

      return h(Wide, null)
    }) as unknown as ComponentFn
    function Page() {
      useHead({ htmlAttrs: { class: 'dark', lang: 'cs' }, bodyAttrs: { class: 'home' } })
      return h('div', null, h(Suspense, { fallback: h('i', null, '…') }, h(Late, null)))
    }
    setTimeout(release, 10)
    const html = (await streamed([{ path: '/', component: Page }])).join('')
    expect(startTag(html, 'html')).toContain('class="base dark"')
    expect(html).toContain('data-pyreon-head-stream')

    loadStreamed(html)
    const root = document.documentElement
    expect([...root.classList]).toEqual(['base', 'dark', 'wide'])
    expect(root.getAttribute('data-pyreon-head-class')).toBe('dark wide')
    expect([...document.body.classList]).toEqual(['page', 'home'])

    // The app's own theme switcher.
    root.classList.add('user-theme')
    const route = signal<'themed' | 'plain'>('themed')
    const container = document.createElement('div')
    document.body.appendChild(container)
    function ClientPage() {
      useHead((): UseHeadInput =>
        route() === 'themed' ? { htmlAttrs: { class: 'dark wide', lang: 'cs' }, bodyAttrs: { class: 'home' } } : {},
      )

      return h('div', null)
    }
    dispose = mount(h(HeadProvider, { context: createHeadContext(), children: h(ClientPage, null) }), container)
    expect([...root.classList]).toEqual(['base', 'dark', 'wide', 'user-theme'])

    route.set('plain') // navigate to a page that sets no head class
    await Promise.resolve()
    expect([...root.classList]).toEqual(['base', 'user-theme'])
    expect([...document.body.classList]).toEqual(['page'])
    expect(root.hasAttribute('data-pyreon-head-class')).toBe(false)
    expect(root.hasAttribute('data-pyreon-head-attrs')).toBe(false)
  })
})

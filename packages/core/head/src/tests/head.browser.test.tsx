import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import type { HeadContextValue, HeadTag, UseHeadInput } from '../context'
import { createHeadContext } from '../context'
import { syncDom } from '../dom'
import { HeadProvider } from '../provider'
import { applyDocumentAttrs, serializeHead } from '../serialize'
import { useHead } from '../use-head'

// Real-Chromium smoke suite for @pyreon/head.
//
// happy-dom mutates a fake `document.head`, but its serialization,
// attribute order, and `querySelector` semantics differ subtly from
// real browsers — and several head consumers care about exactly those
// things (favicon swap on color scheme, dedup by `name`/`property`,
// `<script type="application/ld+json">` content). This suite exercises
// the wiring under a real DOM.

const Page = (props: { setup: () => void; children?: unknown }) => {
  props.setup()
  return h('div', { id: 'page' }, 'page mounted')
}

describe('head in real browser', () => {
  afterEach(() => {
    // Clean up any tags this run added — head mutations are global.
    for (const el of document.head.querySelectorAll('[data-pyreon-head]')) {
      el.remove()
    }
    document.title = ''
  })

  // happy-dom's <meta>/<link> do not define `onload`; Chromium's do, and a
  // `<link onload>` really runs — so the refusal is asserted here too, where
  // the premise is real.
  it('syncDom refuses onload/onerror on head tags (engine-defined handlers)', () => {
    const tags = [
      { tag: 'meta', props: { name: 'guard-probe', onload: 'window.__headPwn = 1' }, key: 'meta:g' },
      { tag: 'link', props: { rel: 'preload', href: '/x.css', onerror: 'window.__headPwn = 1' }, key: 'link:g' },
    ] as unknown as HeadTag[]
    const ctx = {
      resolve: () => tags,
      resolveTitleTemplate: () => undefined,
      resolveHtmlAttrs: () => ({}),
      resolveBodyAttrs: () => ({}),
    } as unknown as HeadContextValue
    const meta = document.createElement('meta')
    expect('onload' in meta, 'premise: Chromium defines onload on <meta>').toBe(true)
    syncDom(ctx)
    const m = document.head.querySelector('meta[name="guard-probe"]')!
    const l = document.head.querySelector('link[href="/x.css"]')!
    expect(m.hasAttribute('onload')).toBe(false)
    expect(l.hasAttribute('onerror')).toBe(false)
    expect(l.getAttribute('rel')).toBe('preload')
    // This head is made by hand, so no component of it unmounts. As long as it says something, its tags come back.
    Object.assign(ctx, { resolve: () => [], empty: () => true })
    syncDom(ctx)
    expect([m.isConnected, l.isConnected]).toEqual([false, false])
  })

  it('useHead({ title }) writes document.title', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, { setup: () => useHead({ title: 'Hello Browser' }) }),
      ),
    )
    expect(document.title).toBe('Hello Browser')
    unmount()
  })

  it('useHead({ meta }) inserts a real <meta> element with attribute correctness', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, {
          setup: () =>
            useHead({
              meta: [
                { name: 'description', content: 'Pyreon framework' },
                { property: 'og:type', content: 'website' },
              ],
            }),
        }),
      ),
    )
    const desc = document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
    const og = document.head.querySelector<HTMLMetaElement>('meta[property="og:type"]')

    expect(desc?.getAttribute('content')).toBe('Pyreon framework')
    expect(og?.getAttribute('content')).toBe('website')
    unmount()
  })

  it('reactive useHead getter updates the title when the signal changes', async () => {
    const counter = signal(0)
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, { setup: () => useHead(() => ({ title: `Items: ${counter()}` })) }),
      ),
    )
    expect(document.title).toBe('Items: 0')

    counter.set(7)
    await flush()
    expect(document.title).toBe('Items: 7')

    counter.set(42)
    await flush()
    expect(document.title).toBe('Items: 42')
    unmount()
  })

  it('removes head tags when the providing component unmounts', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, {
          setup: () => useHead({ link: [{ rel: 'canonical', href: 'https://example.com/x' }] }),
        }),
      ),
    )
    expect(document.head.querySelector('link[rel="canonical"]')).not.toBeNull()

    unmount()
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
  })

  it('htmlAttrs / bodyAttrs are written to <html> and <body>', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, {
          setup: () =>
            useHead({
              htmlAttrs: { lang: 'en', dir: 'ltr' },
              bodyAttrs: { class: 'theme-dark' },
            }),
        }),
      ),
    )
    expect(document.documentElement.getAttribute('lang')).toBe('en')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
    expect(document.body.getAttribute('class')).toBe('theme-dark')
    unmount()
    // After unmount the helpers remove the contributed attrs.
    expect(document.documentElement.getAttribute('lang')).toBeNull()
  })

  it('titleTemplate wraps the resolved title', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, {
          setup: () => useHead({ title: 'Dashboard', titleTemplate: '%s | MyApp' }),
        }),
      ),
    )
    expect(document.title).toBe('Dashboard | MyApp')
    unmount()
  })

  it('jsonLd convenience emits a <script type="application/ld+json"> with stringified content', () => {
    const ld = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Pyreon' }
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, { setup: () => useHead({ jsonLd: ld }) }),
      ),
    )
    const script = document.head.querySelector<HTMLScriptElement>(
      'script[type="application/ld+json"]',
    )
    expect(script).not.toBeNull()
    expect(JSON.parse(script!.textContent ?? '{}')).toEqual(ld)
    unmount()
  })

  it('innermost useHead wins when multiple components contribute the same key', async () => {
    const Inner = () => {
      useHead({ title: 'Inner Wins' })
      return h('div', { id: 'inner' }, 'inner')
    }
    const Outer = () => {
      useHead({ title: 'Outer Loses' })
      return h('div', { id: 'outer' }, h(Inner, {}))
    }
    const { unmount } = mountInBrowser(h(HeadProvider, null, h(Outer, {})))
    await flush()
    // Innermost component's title takes precedence.
    expect(document.title).toBe('Inner Wins')
    unmount()
  })

  it('script tags inserted with src + async + defer attributes', () => {
    const { unmount } = mountInBrowser(
      h(
        HeadProvider,
        null,
        h(Page, {
          setup: () =>
            useHead({
              script: [{ src: 'https://example.com/analytics.js', async: '', defer: '' }],
            }),
        }),
      ),
    )
    const s = document.head.querySelector<HTMLScriptElement>(
      'script[src="https://example.com/analytics.js"]',
    )
    expect(s).not.toBeNull()
    expect(s?.async).toBe(true)
    expect(s?.defer).toBe(true)
    unmount()
  })

  // E12 — Speculation Rules. Kill-criterion #2: real Chromium must PARSE
  // and ACCEPT the emitted block. happy-dom can't validate this — only a
  // real browser runs the Speculation Rules parser and emits a console
  // error on a malformed block. We assert: (a) the script lands in <head>
  // with the exact type, (b) its body is valid JSON, (c) the browser
  // raises NO "speculation rules" parse error, (d) HTMLScriptElement
  // recognises the type. Whether Chromium then prefetches/prerenders is
  // browser-discretionary (heuristic + headless-flag dependent) and is
  // intentionally NOT asserted — the framework's contract is "emit a
  // correct, valid declarative hint", same as `<link rel=prefetch>`.
  it('emits a real <script type="speculationrules"> Chromium parses without error', () => {
    const specErrors: string[] = []
    const origErr = console.error
    console.error = (...a: unknown[]) => {
      const msg = a.map(String).join(' ')
      if (/speculation\s*rules/i.test(msg)) specErrors.push(msg)
    }
    try {
      const { unmount } = mountInBrowser(
        h(
          HeadProvider,
          null,
          h(Page, {
            setup: () =>
              useHead({
                speculationRules: {
                  prefetch: [
                    {
                      source: 'document',
                      where: { selector_matches: 'a[data-spec]' },
                      eagerness: 'moderate',
                    },
                  ],
                  prerender: [{ source: 'list', urls: ['/about'], eagerness: 'conservative' }],
                },
              }),
          }),
        ),
      )
      const el = document.head.querySelector<HTMLScriptElement>(
        'script[type="speculationrules"]',
      )
      expect(el).not.toBeNull()
      // (b) body is valid JSON and round-trips.
      const parsed = JSON.parse(el?.textContent ?? '')
      expect(parsed.prerender[0].urls).toEqual(['/about'])
      expect(parsed.prefetch[0].where).toEqual({ selector_matches: 'a[data-spec]' })
      // (d) real HTMLScriptElement carries the exact type the spec requires.
      expect(el?.type).toBe('speculationrules')
      // (c) Chromium parsed it WITHOUT raising a speculation-rules error.
      expect(specErrors).toEqual([])
      unmount()
    } finally {
      console.error = origErr
    }
  })
})

// A server-rendered page already carries one of each head tag. Hydration must
// ADOPT those, not append a second copy. The client syncer seeds its managed
// set from `[data-pyreon-head]`, and the serializer never wrote that marker,
// so every hydrated page (pyreon.dev included) ended up with each <meta>,
// <link> and JSON-LD <script> twice. The server markup here is the real
// serializer's output for the real `useHead` tags; only the transport (an HTML
// string written into <head>) stands in for the HTTP response.
describe('hydrating over server-rendered head tags', () => {
  const input: UseHeadInput = {
    title: 'Docs',
    meta: [
      { name: 'description', content: 'Server description' },
      { property: 'og:title', content: 'Docs' },
    ],
    link: [{ rel: 'canonical', href: 'https://pyreon.dev/docs' }],
    jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Docs' },
  }
  const App = () => h(Page, { setup: () => useHead(input) })

  /** The tags `useHead` resolves for `input` — what the server serializes. */
  function serverHead(): string {
    const ctx = createHeadContext()
    const { unmount } = mountInBrowser(h(HeadProvider, { context: ctx }, h(App, null)))
    const html = serializeHead(ctx.resolve())
    unmount()
    expect(
      document.head.querySelectorAll('[data-pyreon-head]').length,
      'probe mount cleaned up',
    ).toBe(0)

    return html
  }

  afterEach(() => {
    for (const el of document.head.querySelectorAll(
      '[data-pyreon-head], meta[name="description"], meta[property="og:title"], link[rel="canonical"], script[type="application/ld+json"]',
    )) {
      el.remove()
    }
  })

  it('adopts each server tag instead of appending a duplicate', () => {
    document.head.insertAdjacentHTML('beforeend', serverHead())
    const serverDesc = document.head.querySelector('meta[name="description"]')
    expect(serverDesc, 'premise: the server markup is in <head>').not.toBeNull()

    const { unmount } = mountInBrowser(h(HeadProvider, null, h(App, null)))

    expect(document.head.querySelectorAll('meta[name="description"]').length).toBe(1)
    expect(document.head.querySelectorAll('meta[property="og:title"]').length).toBe(1)
    expect(document.head.querySelectorAll('link[rel="canonical"]').length).toBe(1)
    expect(document.head.querySelectorAll('script[type="application/ld+json"]').length).toBe(1)
    // The SAME node the server sent, now managed — not a replacement.
    expect(document.head.querySelector('meta[name="description"]')).toBe(serverDesc)
    unmount()
  })

  it('patches an adopted tag when the client value differs, still one copy', () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      serverHead().replace('Server description', 'Stale description'),
    )
    const { unmount } = mountInBrowser(h(HeadProvider, null, h(App, null)))
    const desc = document.head.querySelectorAll('meta[name="description"]')
    expect(desc.length).toBe(1)
    expect(desc[0]!.getAttribute('content')).toBe('Server description')
    unmount()
  })
})

// #5011 review — a streamed page with a CSP nonce and an inline head script.
// The first stream-head design compared the live tag's `outerHTML` with the
// server's; a browser hides the nonce on live elements (`nonce=""`), so every
// nonce'd tag looked changed and each update script re-created (and re-ran)
// the inline script: `__runs === 3`. The delta design never reads the DOM:
// an update carries only keys that changed. This runs the real streamed
// document shape (shell head + update scripts in the app container) in a
// real Chromium iframe under a nonce policy. The live nonce is blanked by
// hand as well, since a meta-delivered policy may not trigger nonce hiding.
describe('streamed head updates under a CSP nonce (real Chromium)', () => {
  it('an inline head script runs exactly once across late updates', async () => {
    const { createStreamHead } = await import('../stream')
    const sh = createStreamHead({ nonce: 'n0nce' })
    const id = Symbol('page')
    const analytics: HeadTag = { tag: 'script', key: 'analytics', children: 'window.__runs=(window.__runs||0)+1' }
    sh.context.add(id, { tags: [{ tag: 'title', key: 'title', children: 'Shell' }, analytics], htmlAttrs: { lang: 'cs' } })
    const shell = sh.shell()
    const afterShell = sh.update()
    sh.context.add(id, {
      tags: [{ tag: 'title', key: 'title', children: 'Late' }, analytics, { tag: 'meta', key: 'description', props: { name: 'description', content: 'late' } }],
      htmlAttrs: { lang: 'cs' },
    })
    const late = sh.update()
    expect(sh.update(), 'nothing changed: no third script').toBe('')

    const doc = '<!doctype html><html><head>'
      + `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-n0nce'">${shell}</head>`
      + '<body><div id="app"><p>shell</p>'
      + afterShell
      // What header-delivered CSP does to the live element: the nonce is hidden.
      + '<script nonce="n0nce">document.querySelector("script[data-pyreon-head]").setAttribute("nonce","")</script>'
      + `<p>late</p>${late}</div></body></html>`
    const iframe = document.createElement('iframe')
    const loaded = new Promise<void>((resolve) => {
      iframe.onload = () => resolve()
    })
    iframe.srcdoc = doc
    document.body.appendChild(iframe)
    await loaded
    const win = iframe.contentWindow as Window & { __runs?: number }
    const idoc = iframe.contentDocument as Document
    expect(win.__runs).toBe(1)
    expect(idoc.title).toBe('Late')
    expect(idoc.head.querySelectorAll('meta[name="description"]').length).toBe(1)
    expect(idoc.documentElement.getAttribute('lang')).toBe('cs')
    expect(idoc.querySelectorAll('script[data-pyreon-head-stream]').length, 'update scripts removed themselves').toBe(0)
    expect(idoc.querySelectorAll('script[data-pyreon-head="analytics"]').length).toBe(1)
    iframe.remove()
  })
})

// #5002 review: the server writes the ownership markers the client reads, so a
// server class the client replaces is removed, and a class the APP writes on
// <html> (a theme switcher) is never touched. Real Chromium: real classList,
// real DOMParser over the server writer's output.
describe('server-written <html> class ownership, hydrated in a real browser', () => {
  afterEach(() => {
    for (const a of [...document.documentElement.attributes]) document.documentElement.removeAttribute(a.name)
  })

  it('server light → client dark → navigation away; the app class survives', async () => {
    const doc = applyDocumentAttrs('<!doctype html><html class="base"><head></head><body></body></html>', { class: 'light' }, {})
    const server = new DOMParser().parseFromString(doc, 'text/html').documentElement
    const el = document.documentElement
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
    for (const a of [...server.attributes]) el.setAttribute(a.name, a.value)

    const route = signal<'themed' | 'plain'>('themed')
    const { unmount } = mountInBrowser(
      h(HeadProvider, null, h(Page, { setup: () => useHead(() => (route() === 'themed' ? { htmlAttrs: { class: 'dark' } } : {})) })),
    )
    expect([...el.classList]).toEqual(['base', 'dark'])
    el.classList.add('user-theme') // the app's own theme switcher
    route.set('plain')
    await flush()
    expect([...el.classList]).toEqual(['base', 'user-theme'])
    unmount()
  })
})

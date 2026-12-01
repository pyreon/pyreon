// @vitest-environment node
/**
 * #5011 — `createHandler({ mode: 'stream' })` dropped everything a page
 * registered with `useHead()`: the stream ran with no head context, so the
 * title, `robots` / `description` / OpenGraph meta never reached `<head>`,
 * while `mode: 'string'` had them. Crawlers and link previews saw the
 * template's head on every streamed production page.
 *
 * The contract now:
 * - The handler holds the document's first bytes until the SHELL has rendered
 *   (everything outside pending Suspense boundaries, including awaited async
 *   components), so every `useHead()` registered there is in `<head>` of the
 *   FIRST chunk.
 * - A `useHead()` inside a Suspense boundary that resolves after the shell
 *   left cannot change the sent `<head>`: an inline script follows that
 *   boundary's chunk and applies the head on the client (nonce honoured).
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'

const TEMPLATE
  = '<!DOCTYPE html><html><head><title>Static</title><!--pyreon-head--></head>'
    + '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const App = () => h(RouterView, null)

function headOf(html: string): string {
  return html.slice(0, html.indexOf('</head>'))
}

async function chunks(res: Response): Promise<string[]> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  const out: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out.push(decoder.decode(value))
  }
}

describe('stream mode writes useHead() into <head> (#5011)', () => {
  // The issue's repro, ported: same page, both modes.
  it('string and stream modes both carry the page title and robots meta in <head>', async () => {
    function Page() {
      useHead({ title: 'From useHead', meta: [{ name: 'robots', content: 'noindex' }] })
      return h('p', null, 'hello')
    }
    const routes = [{ path: '/', component: Page }]
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App, routes, mode, template: TEMPLATE, clientEntry: false })
      const html = await (await handler(new Request('http://x/'))).text()
      expect(headOf(html), mode).toContain('<title>From useHead</title>')
      expect(headOf(html), mode).toContain('content="noindex"')
    }
  })

  it('the FIRST chunk already holds the synchronous head', async () => {
    function Page() {
      useHead({ title: 'First', meta: [{ name: 'description', content: 'd1' }] })
      return h('p', null, 'body')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const [first] = await chunks(await handler(new Request('http://x/')))
    expect(headOf(first as string)).toContain('<title>First</title>')
    expect(headOf(first as string)).toContain('content="d1"')
  })

  it('an awaited async page component outside Suspense is part of the shell: its head is in <head>', async () => {
    const Page = (async () => {
      await new Promise((r) => setTimeout(r, 5))
      useHead({ title: 'Async page', meta: [{ property: 'og:title', content: 'OG' }] })
      return h('p', null, 'loaded')
    }) as unknown as ComponentFn
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(headOf(html)).toContain('<title>Async page</title>')
    expect(headOf(html)).toContain('content="OG"')
  })

  it('a useHead() inside a late Suspense boundary is delivered by an inline script after that boundary (nonce honoured)', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    function Article() {
      useHead({ title: 'Late title', meta: [{ name: 'description', content: 'late' }] })
      return h('p', null, 'late content')
    }
    const Late = (async () => {
      await gate
      return h(Article, null)
    }) as unknown as ComponentFn
    function Page() {
      useHead({ title: 'Shell title' })
      return h('div', null, h(Suspense, { fallback: h('i', null, 'loading') }, h(Late, null)))
    }
    const setNonce: Middleware = (ctx) => {
      ctx.locals.cspNonce = 'n0nce'
    }
    const handler = createHandler({
      App,
      routes: [{ path: '/', component: Page }],
      mode: 'stream',
      template: TEMPLATE,
      clientEntry: false,
      middleware: [setNonce],
    })
    const res = await handler(new Request('http://x/'))
    setTimeout(release, 10)
    const parts = await chunks(res)
    const html = parts.join('')
    // The shell went out with the head known at that point.
    expect(headOf(parts[0] as string)).toContain('<title>Shell title</title>')
    expect(headOf(html)).not.toContain('Late title')
    // The late head follows the boundary's swap, as a nonce'd inline script.
    const swap = html.indexOf('late content')
    const script = html.indexOf('<script nonce="n0nce" data-pyreon-head-stream>')
    expect(swap).toBeGreaterThan(0)
    expect(script).toBeGreaterThan(swap)
    const tail = html.slice(script)
    expect(tail).toContain('Late title')
    expect(tail).toContain('late')
  })

  it('an async component in a late boundary that calls useHead() after its await is delivered too', async () => {
    const Late = (async () => {
      await new Promise((r) => setTimeout(r, 5))
      useHead({ title: 'After await' })
      return h('p', null, 'x')
    }) as unknown as ComponentFn
    const Page = () => h('div', null, h(Suspense, { fallback: 'fb' }, h(Late, null)))
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html.slice(html.indexOf('data-pyreon-head-stream'))).toContain('After await')
  })

  it('htmlAttrs / bodyAttrs registered in the shell reach the client before the entry script', async () => {
    function Page() {
      useHead({ htmlAttrs: { lang: 'cs' }, bodyAttrs: { 'data-page': 'home' } })
      return h('p', null, 'x')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: '/entry.js' })
    const html = await (await handler(new Request('http://x/'))).text()
    const script = html.indexOf('data-pyreon-head-stream')
    expect(script).toBeGreaterThan(html.indexOf('<body'))
    expect(script).toBeLessThan(html.indexOf('/entry.js'))
    expect(html.slice(script)).toContain('"lang":"cs"')
    expect(html.slice(script)).toContain('"data-page":"home"')
  })

  it('the 404 page streams its head too, with status 404', async () => {
    const NotFound: ComponentFn = () => {
      useHead({ title: 'Not found', meta: [{ name: 'robots', content: 'noindex' }] })
      return h('p', null, 'missing')
    }
    const routes: RouteRecord[] = [
      { path: '/', component: RouterView, notFoundComponent: NotFound, children: [{ path: '', component: () => h('p', null, 'home') }] },
    ]
    const handler = createHandler({ App, routes, mode: 'stream', template: TEMPLATE, clientEntry: false })
    const res = await handler(new Request('http://x/nope'))
    expect(res.status).toBe(404)
    const html = await res.text()
    expect(headOf(html)).toContain('<title>Not found</title>')
    expect(headOf(html)).toContain('content="noindex"')
  })

  it('a page with no useHead() streams the template unchanged (no script, no extra bytes)', async () => {
    const handler = createHandler({ App, routes: [{ path: '/', component: () => h('p', null, 'plain') }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(headOf(html)).toBe('<!DOCTYPE html><html><head><title>Static</title>')
    expect(html).toContain('<p>plain</p>')
    expect(html).not.toContain('data-pyreon-head-stream')
  })
})

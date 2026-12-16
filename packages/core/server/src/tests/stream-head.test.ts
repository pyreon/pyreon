// @vitest-environment node
/**
 * #5011 — `createHandler({ mode: 'stream' })` dropped everything a page
 * registered with `useHead()`: the stream ran with no head context, so the
 * title, `robots` / `description` / OpenGraph meta never reached `<head>`,
 * while `mode: 'string'` had them. Crawlers and link previews saw the
 * template's head on every streamed production page.
 *
 * The contract now:
 * - The document's head goes out at the render's FIRST flush point: the
 *   shell's first real wait, its first 4 KB batch, or the end of the shell,
 *   whichever comes first. A synchronous shell therefore has every
 *   `useHead()` in `<head>` of the first chunk; a shell that awaits sends the
 *   template head (stylesheets, preloads) and the head registered so far
 *   exactly when main flushed, never later than the synchronous render up to
 *   that point (review of #5013: progressive streaming must survive).
 * - Anything registered after that is delivered as a DELTA by an inline
 *   script (nonce honoured) after the shell, after each Suspense swap and at
 *   the end; no script when nothing changed.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { vi } from 'vitest'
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

  it('an async page component that registers its head AFTER its await delivers it by script, not in the first chunk', async () => {
    function Loaded() {
      useHead({ title: 'Async page', meta: [{ property: 'og:title', content: 'OG' }] })
      return h('p', null, 'loaded')
    }
    const Page = (async () => {
      await Promise.resolve()
      return h(Loaded, null)
    }) as unknown as ComponentFn
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(headOf(html)).not.toContain('Async page')
    const script = html.slice(html.indexOf('data-pyreon-head-stream'))
    expect(script).toContain('Async page')
    expect(script).toContain('"og:title"')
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

  it('#5046: keyed inline scripts in the shell and in a late boundary are both kept, without a key attribute', async () => {
    function Article() {
      useHead({ script: [{ key: 'analytics', children: 'window.analytics = 1' }] })
      return h('p', null, 'late content')
    }
    const Late = (async () => {
      await new Promise((r) => setTimeout(r, 5))
      return h(Article, null)
    }) as unknown as ComponentFn
    function Page() {
      useHead({ script: [{ key: 'consent', children: 'window.consent = 1' }] })
      return h('div', null, h(Suspense, { fallback: 'fb' }, h(Late, null)))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(headOf(html)).toContain('window.consent = 1')
    const update = html.slice(html.indexOf('data-pyreon-head-stream'))
    expect(update).toContain('window.analytics = 1')
    // The late boundary's script is an addition: the shell's is not replaced.
    expect(update).not.toContain('consent')
    expect(html).not.toMatch(/<script[^>]*\skey=/)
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

  it('htmlAttrs / bodyAttrs registered in the shell are in the first chunk\'s <html> / <body> tags, with no update script', async () => {
    function Page() {
      useHead({ htmlAttrs: { lang: 'cs' }, bodyAttrs: { 'data-page': 'home' } })
      return h('p', null, 'x')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: '/entry.js' })
    const [first, ...rest] = await chunks(await handler(new Request('http://x/')))
    expect(first).toContain('<html lang="cs" data-pyreon-head-attrs="lang">')
    expect(first).toContain('<body data-page="home" data-pyreon-head-attrs="data-page">')
    expect([first, ...rest].join('')).not.toContain('data-pyreon-head-stream')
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

  it('a late boundary that does not change the head emits no script; one that does carries only its delta', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const Quiet = (async () => {
      await gate
      return h('p', null, 'quiet')
    }) as unknown as ComponentFn
    function Page() {
      useHead({ title: 'Shell', meta: [{ name: 'robots', content: 'index' }] })
      return h('div', null, h(Suspense, { fallback: 'fb' }, h(Quiet, null)))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const res = await handler(new Request('http://x/'))
    release()
    const html = await res.text()
    expect(html).toContain('quiet')
    expect(html).not.toContain('data-pyreon-head-stream')

    let release2!: () => void
    const gate2 = new Promise<void>((r) => {
      release2 = r
    })
    function Description() {
      useHead({ meta: [{ name: 'description', content: 'late' }] })
      return h('p', null, 'loud')
    }
    const Loud = (async () => {
      await gate2
      return h(Description, null)
    }) as unknown as ComponentFn
    function Page2() {
      useHead({ title: 'Shell', meta: [{ name: 'robots', content: 'index' }] })
      return h('div', null, h(Suspense, { fallback: 'fb' }, h(Loud, null)))
    }
    const handler2 = createHandler({ App, routes: [{ path: '/', component: Page2 }], mode: 'stream', template: TEMPLATE, clientEntry: false })
    const res2 = await handler2(new Request('http://x/'))
    const reader = (res2.body as ReadableStream<Uint8Array>).getReader()
    const decoder = new TextDecoder()
    // The shell goes out first; only then does the boundary resolve.
    let html2 = decoder.decode((await reader.read()).value)
    release2()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      html2 += decoder.decode(value)
    }
    expect(headOf(html2)).not.toContain('"description"')
    const scripts = html2.match(/<script data-pyreon-head-stream>.*?<\/script>/g) ?? []
    expect(scripts).toHaveLength(1)
    expect(scripts[0]).toContain('"description"')
    expect(scripts[0]).not.toContain('robots')
    expect(scripts[0]).not.toContain('"t":')
  })

  it('a throwing head serializer still serves the intact template document, logged with [Pyreon]', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    function Page() {
      useHead({
        title: 'T',
        titleTemplate: () => {
          throw new Error('titleTemplate boom')
        },
      })

      return h('p', null, 'body')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: '/entry.js' })
    const res = await handler(new Request('http://x/'))
    const html = await res.text()
    // The handler logs with a constant format string: read the whole call.
    const logged = error.mock.calls.map((c) => c.map(String).join(' '))
    error.mockRestore()
    expect(res.status).toBe(200)
    expect(html.startsWith('<!DOCTYPE html><html><head><title>Static</title></head><body><div id="app">')).toBe(true)
    expect(html).toContain('<p>body</p>')
    expect(html).toContain('/entry.js')
    expect(html.endsWith('</body></html>')).toBe(true)
    expect(html).not.toContain('data-pyreon-head-stream')
    expect(logged.some((m) => m.startsWith('[Pyreon]') && m.includes('useHead'))).toBe(true)
  })

  it('a boundary that times out after registering its head: the fallback stays and its head is retracted', async () => {
    function Titled() {
      useHead({ title: 'Stuck' })
      return h(Never, null)
    }
    const Never = (async () => {
      await new Promise(() => {})
      return h('p', null, 'never')
    }) as unknown as ComponentFn
    const Stuck = (async () => {
      await Promise.resolve()
      return h(Titled, null)
    }) as unknown as ComponentFn
    function Page() {
      useHead({ title: 'Shell' })
      return h('div', null, h(Suspense, { fallback: h('i', null, 'still loading') }, h(Stuck, null)))
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: TEMPLATE, clientEntry: false, suspenseTimeoutMs: 20 })
    const html = await (await handler(new Request('http://x/'))).text()
    warn.mockRestore()
    expect(html).toContain('still loading')
    expect(html).not.toContain('never')
    // Delivered while the boundary was pending, then retracted at the timeout: the title goes back to the shell's.
    expect(html.lastIndexOf('"t":"Shell"')).toBeGreaterThan(html.lastIndexOf('Stuck'))
  })
})

/**
 * Chunk timing through the real `createHandler`, with controlled promises.
 * main sent the template head (stylesheet + preloads) before rendering, then
 * the app in 4 KB batches and at every wait. The head must not cost that.
 */
describe('stream mode keeps progressive streaming (#5013 review)', () => {
  const CSS_TEMPLATE
    = '<!DOCTYPE html><html><head><link rel="stylesheet" href="/app.css"><!--pyreon-head--></head>'
      + '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

  async function* read(res: Response): AsyncGenerator<string> {
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const decoder = new TextDecoder()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield decoder.decode(value)
    }
  }

  it('a synchronous shell: one first chunk with the template head, the page head and the shell', async () => {
    function Page() {
      useHead({ title: 'Sync' })
      return h('main', null, 'shell content')
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: CSS_TEMPLATE, clientEntry: false })
    const parts: string[] = []
    for await (const c of read(await handler(new Request('http://x/')))) parts.push(c)
    expect(parts[0]).toContain('/app.css')
    expect(parts[0]).toContain('<title>Sync</title>')
    expect(parts[0]).toContain('shell content')
  })

  it('a shell that awaits outside Suspense: the head and everything before the await go out at the await', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    function Done() {
      useHead({ meta: [{ name: 'description', content: 'after the await' }] })
      return h('p', null, 'slow-done')
    }
    const Slow = (async () => {
      await gate
      return h(Done, null)
    }) as unknown as ComponentFn
    function Page() {
      useHead({ title: 'T' })
      return h('main', null, h('header', null, 'HEADER'), h(Slow, null), h('footer', null, 'FOOTER'))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: CSS_TEMPLATE, clientEntry: false })
    const chunks = read(await handler(new Request('http://x/')))
    // Read the first chunk while Slow is still parked on the gate.
    const first = (await chunks.next()).value as string
    expect(first).toContain('/app.css')
    expect(first).toContain('<title>T</title>')
    expect(first).toContain('HEADER')
    expect(first).not.toContain('slow-done')
    release()
    let rest = ''
    for await (const c of chunks) rest += c
    expect(rest).toContain('slow-done')
    expect(rest).toContain('FOOTER')
    // Registered after the head left: delivered by the delta script, title not re-sent.
    const script = rest.slice(rest.indexOf('data-pyreon-head-stream'))
    expect(script).toContain('after the await')
    expect(script).not.toContain('"t":')
  })

  it('a shell over 4 KB: the head goes out with the first 4 KB batch, not with the whole shell', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => h('p', null, `row ${i} ${'x'.repeat(500)}`))
    function Page() {
      useHead({ title: 'Big' })
      return h('main', null, ...rows, h('footer', null, 'END'))
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: Page }], mode: 'stream', template: CSS_TEMPLATE, clientEntry: false })
    const parts: string[] = []
    for await (const c of read(await handler(new Request('http://x/')))) parts.push(c)
    expect(parts.length).toBeGreaterThan(2)
    expect(parts[0]).toContain('/app.css')
    expect(parts[0]).toContain('<title>Big</title>')
    expect(parts[0]).not.toContain('END')
    expect((parts[0] as string).length).toBeLessThan(6_000)
  })
})

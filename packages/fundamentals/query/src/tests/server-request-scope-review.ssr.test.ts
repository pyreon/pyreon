// @vitest-environment node
//
// #5012 review round. Running a request in ONE scope from middleware to
// response opened new ways for one visitor's data to reach a browser, and
// changed what reactivity created after a response does. Each test below
// reproduces one finding through the real `createHandler` / `createServer`.
import { h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { createRouter, RouterView } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { createHandler, renderPage } from '@pyreon/server'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '../index'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const storeState = (html: string): string => html.match(/__PYREON_STORE_STATE__=([^<]*)/)?.[1] ?? '(none)'
const App = () => h(RouterView, null)

// Cookie-auth middleware, the common shape: fills a session store for the
// visitor and (a typical ISR setup) marks pages publicly cacheable.
const useSession = defineStore('review-5012-session', () => ({ user: signal<string | null>(null) }))

const auth: Middleware = (ctx: MiddlewareContext) => {
  const sid = ctx.req.headers.get('x-sid')
  if (sid) useSession().store.user.set(`user-of-${sid}`)
  ctx.headers.set('Cache-Control', 'public, max-age=0, s-maxage=60')
}

const PublicPage = () => h('p', null, 'blog post')
const Greeting = () => h('p', null, `hello ${useSession().store.user() ?? 'guest'}`)

const routes = [
  { path: '/blog', component: PublicPage },
  { path: '/me', component: Greeting },
]

const as = (path: string, sid?: string) =>
  new Request(`http://x${path}`, sid ? { headers: { 'x-sid': sid } } : {})

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => warn.mockRestore())

describe('B1: request state written before the render', () => {
  it('a store only middleware touched is not serialised; an ISR HIT carries no foreign state', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [auth] })
    const alice = await handler(as('/blog', 'alice'))
    const aliceHtml = await alice.text()
    expect(alice.headers.get('x-isr-cache')).toBe('MISS')
    expect(storeState(aliceHtml)).toBe('(none)')
    const anon = await handler(as('/blog'))
    expect(anon.headers.get('x-isr-cache')).toBe('HIT')
    expect(await anon.text()).not.toContain('alice')
  })

  it('a page whose render reads a middleware-written store hydrates with it and is NOT cached', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [auth] })
    const alice = await handler(as('/me', 'alice'))
    const html = await alice.text()
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(html).toContain('hello user-of-alice')
    // The client needs it to hydrate consistently with the HTML.
    expect(storeState(html)).toContain('user-of-alice')
    expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes('[Pyreon ISR] Not caching'))).toBe(true)
    const anon = await handler(as('/me'))
    expect(anon.headers.get('x-isr-cache')).not.toBe('HIT')
    const anonHtml = await anon.text()
    expect(anonHtml).toContain('hello guest')
    expect(anonHtml).not.toContain('alice')
  })

  it('a background revalidation (run with the trigger visitor headers) never caches a per-visitor page', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 0 } }, middleware: [auth] })
    expect((await handler(as('/me'))).headers.get('x-isr-cache')).toBe('MISS') // anonymous: public, cached
    await sleep(5)
    await (await handler(as('/me', 'alice'))).text() // stale: revalidates as alice
    await sleep(30)
    const anon = await handler(as('/me'))
    const html = await anon.text()
    expect(html).not.toContain('alice')
    expect(html).toContain('hello guest')
  })

  it('a module-level QueryClient middleware filled, read by the render: the page is not cached', async () => {
    const client = new QueryClient()
    const fill: Middleware = (ctx) => {
      const sid = ctx.req.headers.get('x-sid')
      if (sid) client.setQueryData(['me'], `q-${sid}`)
    }
    const Me = () => h('p', null, `q=${String(client.getQueryData(['me']) ?? 'none')}`)
    const handler = createServer({
      routes: [{ path: '/q', component: Me }],
      config: { mode: 'isr', isr: { revalidate: 60 } },
      middleware: [fill],
    })
    const alice = await handler(as('/q', 'alice'))
    expect(await alice.text()).toContain('q=q-alice')
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    const anon = await handler(as('/q'))
    expect(await anon.text()).toContain('q=none')
  })
})

describe('B2: work that outlives the response', () => {
  const price = signal(1)
  function sse(): Response {
    let stop: (() => void) | undefined
    const body = new ReadableStream<Uint8Array>({
      start(ctl) {
        const e = effect(() => ctl.enqueue(new TextEncoder().encode(`data: ${price()}\n`)))
        stop = () => e.dispose()
      },
      cancel() {
        stop?.()
      },
    })

    return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  }
  async function readFor(res: Response, ms: number): Promise<string> {
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    const dec = new TextDecoder()
    let out = ''
    const end = Date.now() + ms
    while (Date.now() < end) {
      const r = await Promise.race([reader.read(), sleep(end - Date.now()).then(() => null)])
      if (r === null || r.done) break
      out += dec.decode(r.value)
    }
    await reader.cancel()

    return out.trim().split('\n').join(' ')
  }

  it.each([
    ['createHandler', () => createHandler({ App, routes, middleware: [(ctx) => (ctx.url.pathname === '/api/sse' ? sse() : undefined)] })],
    ['zero', () => createServer({ routes, apiRoutes: [{ pattern: '/api/sse', module: { GET: () => sse() } }] })],
  ])('%s: an SSE body whose effect pushes after the handler returned keeps pushing until the client leaves', async (_name, make) => {
    price.set(1)
    const res = await make()(new Request('http://x/api/sse'))
    const got = readFor(res, 80)
    await sleep(15)
    price.set(2)
    await sleep(15)
    price.set(3)
    expect(await got).toBe('data: 1 data: 2 data: 3')
  })

  it('a client disconnect (cancel) ends the request: its effect stops, its stores are disposed', async () => {
    const disposed = vi.fn()
    const useHeld = defineStore('review-5012-held', () => ({ n: signal(0) }))
    let runs = 0
    const handler = createHandler({
      App,
      routes,
      middleware: [
        () => {
          const api = useHeld()
          const dispose = api.dispose.bind(api)
          api.dispose = () => {
            disposed()
            dispose()
          }

          return new Response(
            new ReadableStream({
              start() {
                effect(() => {
                  price()
                  runs++
                })
              },
            }),
          )
        },
      ],
    })
    const res = await handler(new Request('http://x/api/held'))
    const reader = (res.body as ReadableStream<Uint8Array>).getReader()
    price.set(10)
    expect(runs).toBe(2) // alive while the body is open
    expect(disposed).not.toHaveBeenCalled()
    await reader.cancel()
    expect(disposed).toHaveBeenCalledTimes(1)
    price.set(11)
    expect(runs).toBe(2)
  })

  it('a request abort (request.signal) releases a body nobody reads', async () => {
    const disposed = vi.fn()
    const useHeld = defineStore('review-5012-aborted', () => ({ n: signal(0) }))
    const handler = createHandler({
      App,
      routes,
      middleware: [
        () => {
          const api = useHeld()
          const dispose = api.dispose.bind(api)
          api.dispose = () => {
            disposed()
            dispose()
          }

          return new Response(new ReadableStream({ start() {} }))
        },
      ],
    })
    const gone = new AbortController()
    await handler(new Request('http://x/api/held', { signal: gone.signal }))
    expect(disposed).not.toHaveBeenCalled()
    gone.abort()
    expect(disposed).toHaveBeenCalledTimes(1)
  })

  it('a timer scheduled by middleware runs after the response with released state, never another request', async () => {
    const useTimed = defineStore('review-5012-timer', () => ({ user: signal<string | null>(null) }))
    const reads: Array<string | null> = []
    const handler = createHandler({
      App,
      routes,
      middleware: [
        (ctx) => {
          const who = ctx.req.headers.get('x-sid')
          useTimed().store.user.set(who)
          if (who === 'alice') setTimeout(() => reads.push(useTimed().store.user()), 20)
          if (ctx.url.pathname === '/api') return new Response('ok')
        },
      ],
    })
    await (await handler(as('/api', 'alice'))).text()
    // bob's request is in flight when alice's timer fires.
    const bob = handler(
      new Request('http://x/api', { headers: { 'x-sid': 'bob' } }),
    ).then(async (r) => {
      await sleep(40)
      return r.text()
    })
    await sleep(30)
    await bob
    expect(reads).toEqual([null])
  })
})

describe('B3: renderPage for ANOTHER request or user context', () => {
  it('an API route previewing a page for someone else never renders the requester state', async () => {
    const useProbe = defineStore('review-5012-preview', () => ({ email: signal<string | null>(null) }))
    const Page = () => h('p', null, `viewer=${useProbe().store.email() ?? 'none'}`)
    const pageRoutes = [{ path: '/p', component: Page }]
    const handler = createHandler({
      App,
      routes: pageRoutes,
      middleware: [
        (ctx) => {
          useProbe().store.email.set(ctx.req.headers.get('x-email'))
        },
        async (ctx) => {
          if (ctx.url.pathname !== '/api/preview') return undefined
          const router = createRouter({ routes: pageRoutes, mode: 'history', url: '/p' })
          const result = await renderPage(App, router as never, '/p', { locals: { user: 'carol' } })
          if (result.kind !== 'html') return new Response('no page', { status: 500 })

          return new Response(`${result.appHtml}|${result.loaderScript}`)
        },
      ],
    })
    const out = await (await handler(new Request('http://x/api/preview', { headers: { 'x-email': 'admin@x' } }))).text()
    expect(out).toContain('viewer=none')
    expect(out).not.toContain('admin@x')
  })
})

describe('B4: a store shared across requests on purpose', () => {
  it('a rate limiter kept in a shareAcrossRequests store counts every request, and is never serialised', async () => {
    const useLimits = defineStore('review-5012-limits', () => ({ hits: signal(0) }), { shareAcrossRequests: true })
    const limiter: Middleware = () => {
      const hits = useLimits().store.hits
      hits.set(hits() + 1)
      if (hits() > 2) return new Response('slow down', { status: 429 })

      return undefined
    }
    const Counter = () => h('p', null, `hits=${useLimits().store.hits()}`)
    const handler = createHandler({ App, routes: [{ path: '/', component: Counter }], middleware: [limiter] })
    const first = await (await handler(new Request('http://x/'))).text()
    expect(first).toContain('hits=1')
    expect(storeState(first)).toBe('(none)')
    expect((await handler(new Request('http://x/'))).status).toBe(200)
    expect((await handler(new Request('http://x/'))).status).toBe(429)
  })
})

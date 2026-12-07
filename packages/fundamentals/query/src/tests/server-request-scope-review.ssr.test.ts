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
import { dehydrate, QueryClient } from '../index'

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
  it('a page whose middleware created a store is neither cached nor sent it; an anonymous HIT carries no foreign state', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [auth] })
    const alice = await handler(as('/blog', 'alice'))
    const aliceHtml = await alice.text()
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(storeState(aliceHtml)).toBe('(none)')
    // The app's `public` is downgraded: a CDN must not replay it either.
    expect(alice.headers.get('cache-control')).toBe('private, max-age=0')
    expect((await handler(as('/blog'))).headers.get('x-isr-cache')).toBe('MISS')
    const anon = await handler(as('/blog'))
    expect(anon.headers.get('x-isr-cache')).toBe('HIT')
    expect(anon.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60')
    expect(await anon.text()).not.toContain('alice')
  })

  it('deny by default: a render reading a middleware-filled store renders it, never serialises it, warns, is not cached', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [auth] })
    const alice = await handler(as('/me', 'alice'))
    const html = await alice.text()
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(html).toContain('hello user-of-alice')
    expect(storeState(html)).toBe('(none)')
    const says = (text: string) => warn.mock.calls.some((c: unknown[]) => String(c[0]).includes(text))
    expect(says('Store "review-5012-session" was created before the page render')).toBe(true)
    // The app's `public` became `private` (so ISR's own check refuses it too).
    expect(alice.headers.get('cache-control')).toBe('private, max-age=0')
    const anon = await handler(as('/me'))
    expect(anon.headers.get('x-isr-cache')).not.toBe('HIT')
    const anonHtml = await anon.text()
    expect(anonHtml).toContain('hello guest')
    expect(anonHtml).not.toContain('alice')
  })

  it('finding 4: createHandler downgrades an app-set public Cache-Control for a per-visitor request, string AND stream', async () => {
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App, routes, middleware: [auth], mode })
      const alice = await handler(as('/blog', 'alice'))
      await alice.text()
      expect(alice.headers.get('cache-control')).toBe('private, max-age=0')
      const anon = await handler(as('/blog'))
      await anon.text()
      expect(anon.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60')
    }
  })

  it('review #2 (A1): only the sendToPage fields of a middleware-filled store reach the page; the token never does', async () => {
    const useAuth = defineStore(
      'review-5012-auth',
      () => ({ user: signal<string | null>(null), accessToken: signal<string | null>(null) }),
      { sendToPage: ['user'] },
    )
    const useLeaky = defineStore('review-5012-leaky', () => ({ email: signal<string | null>(null), token: signal<string | null>(null) }))
    const fill: Middleware = (ctx) => {
      const email = ctx.req.headers.get('x-sid')
      useAuth().store.user.set(email)
      useAuth().store.accessToken.set(`SECRET-TOKEN-${email}`)
      useLeaky().store.email.set(email)
      useLeaky().store.token.set(`SECRET-LEAKY-${email}`)
    }
    const Page = () => h('p', null, `Hello ${useAuth().store.user() ?? 'guest'} ${useLeaky().store.email() ?? ''}`)
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App, routes: [{ path: '/', component: Page }], middleware: [fill], mode })
      const html = await (await handler(as('/', 'alice@x'))).text()
      expect(html).toContain('Hello alice@x alice@x')
      // Stream mode writes no store state at all (as on main).
      expect(storeState(html)).toBe(mode === 'string' ? '{"review-5012-auth":{"user":"alice@x"}}' : '(none)')
      expect(html).not.toContain('SECRET')
    }
  })

  it('review #2 (A2): the documented dehydrate(client) recipe in the render never serialises a middleware-only query', async () => {
    const client = new QueryClient()
    const warm: Middleware = (ctx) => {
      client.setQueryData(['internal'], { serviceKey: `SECRET-SVC-${ctx.req.headers.get('x-sid')}` })
      client.setQueryData(['viewer'], { name: 'alice' })
      client.setQueryData(['refetched'], 'stale-from-middleware')
    }
    const pages = (dehydrateOptions: Parameters<typeof dehydrate>[1]) => {
      const QueryState = () => h('pre', null, JSON.stringify(dehydrate(client, dehydrateOptions)))
      const Page = () => {
        client.setQueryData(['public'], 'hello') // the render's own data
        client.setQueryData(['refetched'], 'fresh-from-render')
        return h('div', null, h('p', null, String(client.getQueryData(['internal']) !== undefined)), h(QueryState, null))
      }

      return createHandler({ App, routes: [{ path: '/', component: Page }], middleware: [warm] })
    }
    const keys = (html: string) =>
      (JSON.parse(html.match(/<pre>([^<]*)<\/pre>/)![1]!.replace(/&quot;/g, '"')) as { queries: { queryHash: string }[] }).queries
        .map((q) => q.queryHash)
        .sort()
    const denied = await (await pages({})(as('/', 'alice'))).text()
    expect(denied).not.toContain('SECRET-SVC')
    // A query middleware created stays denied even when the render sets it again (#5031 round 4).
    expect(keys(denied)).toEqual(['["public"]'])
    // Explicit opt-in for one query filled before the render.
    const opted = await (
      await pages({ shouldDehydrateBeforeRender: (q) => q.queryKey[0] === 'viewer' })(as('/', 'alice'))
    ).text()
    expect(keys(opted)).toEqual(['["public"]', '["viewer"]'])
    expect(opted).not.toContain('SECRET-SVC')
  })

  it('finding 1: a custom cacheKey (per locale) keeps the per-visitor refusal unless it is declared per visitor', async () => {
    const useSid = defineStore('review-5012-sid', () => ({ user: signal<string | null>(null), token: signal<string | null>(null) }))
    const cookieAuth: Middleware = (ctx) => {
      const m = /sid=(\w+)/.exec(ctx.req.headers.get('cookie') ?? '')
      if (m) {
        useSid().store.user.set(m[1]!)
        useSid().store.token.set(`TOKEN-${m[1]}`)
      }
    }
    const Hello = () => h('p', null, `Hello ${useSid().store.user() ?? 'guest'}`)
    const byLocale = (req: Request) => `${new URL(req.url).pathname}|${req.headers.get('accept-language') ?? ''}`
    const visit = (sid: string) => new Request('http://x/', { headers: { cookie: `sid=${sid}`, 'accept-language': 'en' } })
    const shared = createServer({
      routes: [{ path: '/', component: Hello }],
      config: { mode: 'isr', isr: { revalidate: 60, cacheKey: byLocale } },
      middleware: [cookieAuth],
    })
    const a = await shared(visit('alice'))
    expect(a.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(await a.text()).toContain('Hello alice')
    const b = await shared(visit('bob'))
    expect(b.headers.get('x-isr-cache')).not.toBe('HIT')
    const bt = await b.text()
    expect(bt).toContain('Hello bob')
    expect(bt).not.toContain('alice')
    // Declared per visitor (the key includes the session): cached per visitor.
    const perVisitor = createServer({
      routes: [{ path: '/', component: Hello }],
      config: {
        mode: 'isr',
        isr: { revalidate: 60, cacheKeyPerVisitor: true, cacheKey: (req) => `${byLocale(req)}|${req.headers.get('cookie')}` },
      },
      middleware: [cookieAuth],
    })
    expect((await perVisitor(visit('alice'))).headers.get('x-isr-cache')).toBe('MISS')
    expect((await perVisitor(visit('bob'))).headers.get('x-isr-cache')).toBe('MISS')
    const again = await perVisitor(visit('alice'))
    expect(again.headers.get('x-isr-cache')).toBe('HIT')
    expect(await again.text()).toContain('Hello alice')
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
            { headers: { 'content-type': 'text/event-stream' } },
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

          return new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
        },
      ],
    })
    const gone = new AbortController()
    await handler(new Request('http://x/api/held', { signal: gone.signal }))
    expect(disposed).not.toHaveBeenCalled()
    gone.abort()
    expect(disposed).toHaveBeenCalledTimes(1)
  })

  it('finding 6: an SSE body dropped unread is released when it is garbage (backstop), and a JSON answer holds nothing', async () => {
    const gc = (globalThis as { gc?: () => void }).gc
    expect(gc, 'run with --expose-gc (packages/fundamentals/query/vitest.config.ts)').toBeTypeOf('function')
    const disposed = vi.fn()
    const useDropped = defineStore('review-5012-dropped', () => ({ n: signal(0) }))
    const watch = (): void => {
      const api = useDropped()
      const dispose = api.dispose.bind(api)
      api.dispose = () => {
        disposed()
        dispose()
      }
    }
    const handler = createHandler({
      App,
      routes,
      middleware: [
        (ctx) => {
          watch()
          if (ctx.url.pathname === '/api/json') return Response.json({ ok: true })
          return new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
        },
      ],
    })
    await handler(new Request('http://x/api/json'))
    expect(disposed).toHaveBeenCalledTimes(1) // released with the response: nothing held
    await (async () => {
      await handler(new Request('http://x/api/sse'))
    })()
    expect(disposed).toHaveBeenCalledTimes(1) // held: nobody read or cancelled it
    for (let i = 0; i < 20 && disposed.mock.calls.length < 2; i++) {
      gc!()
      await sleep(10)
    }
    expect(disposed).toHaveBeenCalledTimes(2)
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

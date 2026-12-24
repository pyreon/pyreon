/**
 * A page's `Cache-Control` is decided ONCE, on the FINAL response
 * (`page-cache-control.ts`). Two columns, each in three topologies (the zero
 * handler with a built config, a hand-written `createServer({ config })`, one
 * with a function of the app around it, `wrapServer`):
 *
 * - DEFAULT (no `isr.sharedCache`): the in-process ISR cache stores and
 *   serves (MISS, HIT, STALE) and NO response gets shared-cache permission:
 *   every page is `private, no-cache` unless the app set its own header.
 * - OPT-IN (`isr.sharedCache`): `public, max-age=0, s-maxage=<time left>`
 *   only for a page the ISR cache served fresh or stored, under a URL-derived
 *   key, for a request without Cookie/Authorization, for which no route
 *   middleware ran, not per-visitor, with no Set-Cookie / Vary on
 *   Cookie|Authorization|* and no app Cache-Control / CDN-Cache-Control /
 *   Surrogate-Control.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { wrapServer } from '@pyreon/server'
import type { RouteMiddlewareEntry } from '../types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import { sharedWindow } from '../page-cache-control'

const g = globalThis as { __ZERO_SERVER_CONFIG__?: unknown }

afterEach(() => {
  delete g.__ZERO_SERVER_CONFIG__
  vi.useRealTimers()
})

const PUBLIC_60 = 'public, max-age=0, s-maxage=60'
const PRIVATE = 'private, no-cache'

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- the router's 404 is one of the paths under test
const routes: RouteRecord[] = [
  { path: '/', component: () => h('p', null, 'home') },
  { path: '/news', component: () => h('p', null, 'news') },
  { path: '/boom', component: () => { throw new Error('boom') } },
  { path: '/short', component: () => h('p', null, 'short'), meta: { revalidate: 10 } },
]

const NotFound = () => h('p', null, 'not found')

type Handler = (req: Request) => Promise<Response>
type Wiring = { middleware?: Middleware[]; routeMiddleware?: RouteMiddlewareEntry[] }
type Topology = [string, (isr: Record<string, unknown>, wiring?: Middleware[] | Wiring) => Handler]
const wiringOf = (w: Middleware[] | Wiring | undefined): Wiring => (Array.isArray(w) ? { middleware: w } : (w ?? {}))
const API = [{ pattern: '/api/x', module: { GET: () => Response.json({ ok: 1 }) } }]

const TOPOLOGIES: Topology[] = [
  ['zero handler (built config)', (isr, w) => {
    g.__ZERO_SERVER_CONFIG__ = { mode: 'isr', ssr: { mode: 'string' }, isr }
    return createServer({ routes, notFoundComponent: NotFound, ...wiringOf(w), apiRoutes: API })
  }],
  ['hand-written createServer({ config })', (isr, w) =>
    createServer({ routes, notFoundComponent: NotFound, config: { mode: 'isr', ssr: { mode: 'string' }, isr: isr as never }, ...wiringOf(w), apiRoutes: API })],
  ['wrapServer(createServer({ config }))', (isr, w) => {
    const server = createServer({ routes, notFoundComponent: NotFound, config: { mode: 'isr', ssr: { mode: 'string' }, isr: isr as never }, ...wiringOf(w), apiRoutes: API })

    return wrapServer(server, (req) => server(req))
  }],
]

async function get(handler: Handler, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await handler(new Request(`http://localhost${path}`, { headers }))
  await res.text()

  return res
}

const show = (r: Response) => [r.headers.get('x-isr-cache'), r.headers.get('cache-control')]

describe.each(TOPOLOGIES)('DEFAULT (no sharedCache) — %s', (_name, make) => {
  it('the in-process cache stores and serves; nothing is shared', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const s = make({ revalidate: 60 })
    expect(show(await get(s, '/news'))).toEqual(['MISS', PRIVATE])
    expect(show(await get(s, '/news'))).toEqual(['HIT', PRIVATE])
    vi.setSystemTime(Date.now() + 61_000)
    expect(show(await get(s, '/news'))).toEqual(['STALE', PRIVATE])
  })

  it('an app-wide X-Api-Key gate: the key holder\'s page is private', async () => {
    const keyGate: Middleware = (ctx) =>
      ctx.url.pathname === '/news' && ctx.req.headers.get('x-api-key') !== 'k1' ? new Response('no', { status: 401 }) : undefined
    const s = make({ revalidate: 60 }, [keyGate])
    expect(show(await get(s, '/news', { 'x-api-key': 'k1' }))[1]).toBe(PRIVATE)
  })
})

describe.each(TOPOLOGIES)('OPT-IN (isr.sharedCache) — %s', (_name, make) => {
  it('route middleware ran (an IP allow-list): the admitted visitor\'s page is private, MISS and HIT', async () => {
    const RA = Symbol.for('pyreon.remoteAddress')
    const ipGate: Middleware = (ctx) =>
      (ctx.req as unknown as Record<symbol, unknown>)[RA] === '10.0.0.1' ? undefined : new Response('forbidden', { status: 403 })
    const s = make({ sharedCache: {}, revalidate: 60 }, { routeMiddleware: [{ pattern: '/news', middleware: ipGate }] })
    const office = () => {
      const req = new Request('http://localhost/news')
      ;(req as unknown as Record<symbol, unknown>)[RA] = '10.0.0.1'
      return req
    }
    const first = await s(office())
    await first.text()
    const second = await s(office())
    await second.text()
    expect([show(first), show(second)]).toEqual([['MISS', PRIVATE], ['HIT', PRIVATE]])
    expect((await get(s, '/news')).status).toBe(403)
  })

  it('an app-wide X-Api-Key gate is the documented residual risk: shared (the warning names it)', async () => {
    const keyGate: Middleware = (ctx) =>
      ctx.url.pathname === '/news' && ctx.req.headers.get('x-api-key') !== 'k1' ? new Response('no', { status: 401 }) : undefined
    const s = make({ sharedCache: {}, revalidate: 60 }, [keyGate])
    expect(show(await get(s, '/news', { 'x-api-key': 'k1' }))[1]).toBe(PUBLIC_60)
  })

  it('an app CDN-Cache-Control / Surrogate-Control is the app deciding: not granted', async () => {
    for (const name of ['CDN-Cache-Control', 'Surrogate-Control']) {
      const own: Middleware = (ctx) => void ctx.headers.set(name, 'no-store')
      const s = make({ sharedCache: {}, revalidate: 60 }, [own])
      expect(show(await get(s, '/news'))[1], name).toBe(PRIVATE)
    }
  })

  it('MISS stored, then HIT: shared for the remaining window', async () => {
    const s = make({ sharedCache: {}, revalidate: 60 })
    expect(show(await get(s, '/news'))).toEqual(['MISS', PUBLIC_60])
    expect(show(await get(s, '/news'))).toEqual(['HIT', PUBLIC_60])
  })

  it('a HIT 20 s old is shared for the 40 s left, never a fresh full window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const s = make({ sharedCache: {}, revalidate: 60 })
    await get(s, '/news')
    vi.setSystemTime(Date.now() + 20_000)
    expect(show(await get(s, '/news'))).toEqual(['HIT', 'public, max-age=0, s-maxage=40'])
  })

  it('STALE is never given a shared window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const s = make({ sharedCache: {}, revalidate: 60 })
    await get(s, '/news')
    vi.setSystemTime(Date.now() + 61_000)
    expect(show(await get(s, '/news'))).toEqual(['STALE', PRIVATE])
  })

  it('a coalesced follower is shared like the leader', async () => {
    const s = make({ sharedCache: {}, revalidate: 60 })
    const [a, b] = await Promise.all([get(s, '/news'), get(s, '/news')])
    expect([show(a), show(b)]).toEqual([['MISS', PUBLIC_60], ['MISS', PUBLIC_60]])
  })

  it('a credentialed visitor served the shared entry gets private (MISS refused, then HIT)', async () => {
    const s = make({ sharedCache: {}, revalidate: 60 })
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['BYPASS', PRIVATE])
    await get(s, '/news')
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['HIT', PRIVATE])
  })

  it('#2: middleware Set-Cookie on a HIT makes it private', async () => {
    // An A/B-bucket middleware: a new visitor gets a cookie (no locals, so not per-visitor).
    const ab: Middleware = (ctx) => {
      if (ctx.req.headers.get('x-seed') === null) ctx.headers.append('set-cookie', 'ab=B; Path=/')
    }
    const s = make({ sharedCache: {}, revalidate: 60 }, [ab])
    expect(show(await get(s, '/news', { 'x-seed': '1' }))).toEqual(['MISS', PUBLIC_60])
    const hit = await get(s, '/news')
    expect([...show(hit), hit.headers.get('set-cookie')]).toEqual(['HIT', PRIVATE, 'ab=B; Path=/'])
  })

  it('#2: a credentialed visitor\'s per-request middleware header never rides a shared HIT', async () => {
    const tag: Middleware = (ctx) => {
      const sid = ctx.req.headers.get('cookie')?.match(/sid=(\w+)/)?.[1]
      if (sid) ctx.headers.set('x-user-id', sid)
    }
    const s = make({ sharedCache: {}, revalidate: 60 }, [tag])
    await get(s, '/news')
    const hit = await get(s, '/news', { cookie: 'sid=alice' })
    expect([...show(hit), hit.headers.get('x-user-id')]).toEqual(['HIT', PRIVATE, 'alice'])
  })

  it('#1: a cacheKey FUNCTION never makes a page shared (a CDN keys by URL)', async () => {
    const s = make({ sharedCache: {}, revalidate: 60, cacheKey: (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}` })
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))[1]).toBe(PRIVATE)
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['HIT', PRIVATE])
    expect(show(await get(s, '/news'))[1]).toBe(PRIVATE)
  })

  it("'path-only' is URL-derived: shared", async () => {
    const s = make({ sharedCache: {}, revalidate: 60, cacheKey: 'path-only' })
    await get(s, '/news?a=1')
    expect(show(await get(s, '/news?b=2'))).toEqual(['HIT', PUBLIC_60])
  })

  it('a Cache-Control the app sets wins', async () => {
    const own: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, max-age=0, must-revalidate')
    const s = make({ sharedCache: {}, revalidate: 60 }, [own])
    await get(s, '/news')
    expect(show(await get(s, '/news'))).toEqual(['HIT', 'public, max-age=0, must-revalidate'])
  })

  it('sharedCache.staleWhileRevalidate is added when configured', async () => {
    const s = make({ revalidate: 60, sharedCache: { staleWhileRevalidate: 30 } })
    expect(show(await get(s, '/news'))[1]).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=30')
  })

  it('a 404 page is private; a non-HTML error answer is left alone', async () => {
    const s = make({ sharedCache: {}, revalidate: 60 })
    const err = await get(s, '/boom')
    // The render error answers text/plain: not a page, left as it is (the
    // handler's own `no-store`, #5106: a failed render is never cached).
    expect([err.status, err.headers.get('content-type')?.startsWith('text/html'), err.headers.get('cache-control')]).toEqual([500, false, 'no-store'])
    const nf = await get(s, '/nope')
    expect([nf.status, nf.headers.get('cache-control')]).toEqual([404, PRIVATE])
  })

  it('a middleware redirect, the data endpoint and an API route keep their own headers', async () => {
    const redirect: Middleware = (ctx) => (ctx.url.pathname === '/go' ? Response.redirect('http://localhost/news', 302) : undefined)
    const s = make({ sharedCache: {}, revalidate: 60 }, [redirect])
    const go = await get(s, '/go')
    // A redirect has no HTML body: the decision leaves it as the middleware made it.
    expect([go.status, go.headers.get('cache-control')]).toEqual([302, null])
    const data = await get(s, '/_pyreon/data?path=/news')
    expect(data.headers.get('cache-control')).toBe('private, no-store')
    const api = await get(s, '/api/x')
    expect([api.status, api.headers.get('cache-control')]).toEqual([200, null])
  })
})

describe('#1: an outer cache keeps its own credential guard', () => {
  it('around a function that calls a server with isr + a cacheKey function: Alice\'s inner render does not lift the outer refusal', async () => {
    const inner = createServer({
      routes,
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, cacheKey: (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}` } },
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const outer = createISRHandler((req) => inner(req), { revalidate: 60 })
    const alice = await get(outer, '/news', { cookie: 'sid=alice' })
    expect(show(alice)).toEqual(['BYPASS', PRIVATE])
    // The inner server keeps its pages itself and answers `private`, so the
    // outer cache stores none: not Alice's, and not the one for everyone.
    expect(show(await get(outer, '/news'))).toEqual(['BYPASS', PRIVATE])
    expect(show(await get(outer, '/news'))).toEqual(['BYPASS', PRIVATE])
  })
})

describe('#3/#4: the shared window', () => {
  it('is the remaining revalidation window, capped so a CDN copy dies before its island signatures would be refused', () => {
    expect(sharedWindow({ ttl: 60, age: 0, swr: 0 })).toEqual({ maxAge: 60, swr: 0 })
    expect(sharedWindow({ ttl: 60, age: 59, swr: 30 })).toEqual({ maxAge: 1, swr: 30 })
    expect(sharedWindow({ ttl: 60, age: 61, swr: 30 })).toBeNull()
    // A negative age (clocks differ across instances sharing a store) never extends the window.
    expect(sharedWindow({ ttl: 60, age: -30, swr: 0 })).toEqual({ maxAge: 60, swr: 0 })
    // Signatures expire at now+100 s, minted 200 s ago (lifetime 300 s): the
    // server re-renders once 150 s remain, so the CDN copy may live 0 s more.
    const now = 1_000_000
    expect(sharedWindow({ ttl: 60, age: 0, swr: 30, islandExpiresAt: now + 100_000, storedAt: now - 200_000, now })).toBeNull()
    // Lifetime 300 s, 280 s left: 130 s until the half-life — 60 + 30 fit.
    expect(sharedWindow({ ttl: 60, age: 0, swr: 30, islandExpiresAt: now + 280_000, storedAt: now - 20_000, now })).toEqual({ maxAge: 60, swr: 30 })
    // 70 s until the half-life: 60 s fresh, 10 s of stale-while-revalidate.
    expect(sharedWindow({ ttl: 60, age: 0, swr: 30, islandExpiresAt: now + 220_000, storedAt: now - 80_000, now })).toEqual({ maxAge: 60, swr: 10 })
  })

  it("#4: a route's own `revalidate` sets its window, in process and for a CDN", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    g.__ZERO_SERVER_CONFIG__ = { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, sharedCache: {} } }
    const s = createServer({ routes })
    expect(show(await get(s, '/short'))).toEqual(['MISS', 'public, max-age=0, s-maxage=10'])
    vi.setSystemTime(Date.now() + 11_000)
    expect(show(await get(s, '/short'))[0]).toBe('STALE')
  })
})

describe('the SPA shell', () => {
  it('is private like every page (no shared permission by default)', async () => {
    const template = '<html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'
    const s = createServer({
      routes: [...routes.slice(0, 2), { path: '/app', component: () => h('p', null, 'app'), meta: { renderMode: 'spa' } }],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      template,
      clientEntry: false,
    })
    expect((await get(s, '/app')).headers.get('cache-control')).toBe(PRIVATE)
  })
})

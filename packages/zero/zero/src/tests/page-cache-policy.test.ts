/**
 * The shared-cache permission of a page is decided ONCE, on the FINAL
 * response (#5083 review). `public, max-age=0, s-maxage=…` only when ALL hold:
 *
 * - the response came from, or was stored by, the ISR cache, fresh;
 * - the cache key is URL-derived (no `cacheKey` function: a CDN keys by URL,
 *   so it cannot keep apart what a key function keeps apart);
 * - the request carries no credentials (`Cookie` / `Authorization`): headers
 *   its middleware added cannot be proven visitor-independent;
 * - the request is not per-visitor (locals carrying visitor data);
 * - the final response has no `Set-Cookie` and no `Vary` on Cookie /
 *   Authorization / `*`;
 * - the app set no `Cache-Control` of its own (the app's header wins).
 *
 * Otherwise an HTML page is `private, no-cache`. The table runs every path in
 * each topology: the zero handler (config as a build injects it), a
 * hand-written `createServer({ config })`, and an outer
 * `createISRHandler(createServer(...))`.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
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
type Topology = [string, (isr: Record<string, unknown>, middleware?: Middleware[]) => Handler]

const TOPOLOGIES: Topology[] = [
  ['zero handler (built config)', (isr, middleware) => {
    g.__ZERO_SERVER_CONFIG__ = { mode: 'isr', ssr: { mode: 'string' }, isr }
    return createServer({ routes, notFoundComponent: NotFound, ...(middleware ? { middleware } : {}), apiRoutes: [{ pattern: '/api/x', module: { GET: () => Response.json({ ok: 1 }) } }] })
  }],
  ['hand-written createServer({ config })', (isr, middleware) =>
    createServer({ routes, notFoundComponent: NotFound, config: { mode: 'isr', ssr: { mode: 'string' }, isr: isr as never }, ...(middleware ? { middleware } : {}), apiRoutes: [{ pattern: '/api/x', module: { GET: () => Response.json({ ok: 1 }) } }] })],
  ['outer createISRHandler(createServer(...))', (isr, middleware) =>
    createISRHandler(
      createServer({ routes, notFoundComponent: NotFound, config: { mode: 'ssr', ssr: { mode: 'string' } }, ...(middleware ? { middleware } : {}), apiRoutes: [{ pattern: '/api/x', module: { GET: () => Response.json({ ok: 1 }) } }] }),
      isr as never,
    )],
]

async function get(handler: Handler, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const res = await handler(new Request(`http://localhost${path}`, { headers }))
  await res.text()

  return res
}

const show = (r: Response) => [r.headers.get('x-isr-cache'), r.headers.get('cache-control')]

describe.each(TOPOLOGIES)('%s', (_name, make) => {
  it('MISS stored, then HIT: shared for the remaining window', async () => {
    const s = make({ revalidate: 60 })
    expect(show(await get(s, '/news'))).toEqual(['MISS', PUBLIC_60])
    expect(show(await get(s, '/news'))).toEqual(['HIT', PUBLIC_60])
  })

  it('a HIT 20 s old is shared for the 40 s left, never a fresh full window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const s = make({ revalidate: 60 })
    await get(s, '/news')
    vi.setSystemTime(Date.now() + 20_000)
    expect(show(await get(s, '/news'))).toEqual(['HIT', 'public, max-age=0, s-maxage=40'])
  })

  it('STALE is never given a shared window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const s = make({ revalidate: 60 })
    await get(s, '/news')
    vi.setSystemTime(Date.now() + 61_000)
    expect(show(await get(s, '/news'))).toEqual(['STALE', PRIVATE])
  })

  it('a coalesced follower is shared like the leader', async () => {
    const s = make({ revalidate: 60 })
    const [a, b] = await Promise.all([get(s, '/news'), get(s, '/news')])
    expect([show(a), show(b)]).toEqual([['MISS', PUBLIC_60], ['MISS', PUBLIC_60]])
  })

  it('a credentialed visitor served the shared entry gets private (MISS refused, then HIT)', async () => {
    const s = make({ revalidate: 60 })
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['BYPASS', PRIVATE])
    await get(s, '/news')
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['HIT', PRIVATE])
  })

  it('#2: middleware Set-Cookie on a HIT makes it private', async () => {
    // An A/B-bucket middleware: a new visitor gets a cookie (no locals, so not per-visitor).
    const ab: Middleware = (ctx) => {
      if (ctx.req.headers.get('x-seed') === null) ctx.headers.append('set-cookie', 'ab=B; Path=/')
    }
    const s = make({ revalidate: 60 }, [ab])
    expect(show(await get(s, '/news', { 'x-seed': '1' }))).toEqual(['MISS', PUBLIC_60])
    const hit = await get(s, '/news')
    expect([...show(hit), hit.headers.get('set-cookie')]).toEqual(['HIT', PRIVATE, 'ab=B; Path=/'])
  })

  it('#2: a credentialed visitor\'s per-request middleware header never rides a shared HIT', async () => {
    const tag: Middleware = (ctx) => {
      const sid = ctx.req.headers.get('cookie')?.match(/sid=(\w+)/)?.[1]
      if (sid) ctx.headers.set('x-user-id', sid)
    }
    const s = make({ revalidate: 60 }, [tag])
    await get(s, '/news')
    const hit = await get(s, '/news', { cookie: 'sid=alice' })
    expect([...show(hit), hit.headers.get('x-user-id')]).toEqual(['HIT', PRIVATE, 'alice'])
  })

  it('#1: a cacheKey FUNCTION never makes a page shared (a CDN keys by URL)', async () => {
    const s = make({ revalidate: 60, cacheKey: (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}` })
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))[1]).toBe(PRIVATE)
    expect(show(await get(s, '/news', { cookie: 'sid=alice' }))).toEqual(['HIT', PRIVATE])
    expect(show(await get(s, '/news'))[1]).toBe(PRIVATE)
  })

  it("'path-only' is URL-derived: shared", async () => {
    const s = make({ revalidate: 60, cacheKey: 'path-only' })
    await get(s, '/news?a=1')
    expect(show(await get(s, '/news?b=2'))).toEqual(['HIT', PUBLIC_60])
  })

  it('a Cache-Control the app sets wins', async () => {
    const own: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, max-age=0, must-revalidate')
    const s = make({ revalidate: 60 }, [own])
    await get(s, '/news')
    expect(show(await get(s, '/news'))).toEqual(['HIT', 'public, max-age=0, must-revalidate'])
  })

  it('sharedStaleWhileRevalidate is added when configured', async () => {
    const s = make({ revalidate: 60, sharedStaleWhileRevalidate: 30 })
    expect(show(await get(s, '/news'))[1]).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=30')
  })

  it('an error and a 404 are private', async () => {
    const s = make({ revalidate: 60 })
    const err = await get(s, '/boom')
    expect([err.status, err.headers.get('cache-control')]).toEqual([500, PRIVATE])
    const nf = await get(s, '/nope')
    expect([nf.status, nf.headers.get('cache-control')]).toEqual([404, PRIVATE])
  })

  it('a middleware redirect is private; the data endpoint and an API route keep their own headers', async () => {
    const redirect: Middleware = (ctx) => (ctx.url.pathname === '/go' ? Response.redirect('http://localhost/news', 302) : undefined)
    const s = make({ revalidate: 60 }, [redirect])
    const go = await get(s, '/go')
    expect([go.status, go.headers.get('cache-control')]).toEqual([302, PRIVATE])
    const data = await get(s, '/_pyreon/data?path=/news')
    expect(data.headers.get('cache-control')).toBe('no-store')
    const api = await get(s, '/api/x')
    expect([api.status, api.headers.get('cache-control')]).toEqual([200, null])
  })
})

describe('#1: an outer cache keeps its own credential guard', () => {
  it('createISRHandler(createServer(isr + cacheKey function)): Alice\'s inner render does not lift the outer refusal', async () => {
    const inner = createServer({
      routes,
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, cacheKey: (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}` } },
    })
    const outer = createISRHandler(inner, { revalidate: 60 })
    const alice = await get(outer, '/news', { cookie: 'sid=alice' })
    expect(show(alice)).toEqual(['BYPASS', PRIVATE])
    // Nothing was stored for everyone: the next anonymous visitor renders.
    expect(show(await get(outer, '/news'))[0]).toBe('MISS')
  })
})

describe('#3/#4: the shared window', () => {
  it('is the remaining revalidation window, capped so a CDN copy dies before its island signatures would be refused', () => {
    expect(sharedWindow({ ttl: 60, age: 0, swr: 0 })).toEqual({ maxAge: 60, swr: 0 })
    expect(sharedWindow({ ttl: 60, age: 59, swr: 30 })).toEqual({ maxAge: 1, swr: 30 })
    expect(sharedWindow({ ttl: 60, age: 61, swr: 30 })).toBeNull()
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
    g.__ZERO_SERVER_CONFIG__ = { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } }
    const s = createServer({ routes })
    expect(show(await get(s, '/short'))).toEqual(['MISS', 'public, max-age=0, s-maxage=10'])
    vi.setSystemTime(Date.now() + 11_000)
    expect(show(await get(s, '/short'))[0]).toBe('STALE')
  })
})

describe('the SPA shell (identical for every visitor)', () => {
  it('is storable by shared caches but always revalidated (no-cache): it names the deploy’s hashed entry', async () => {
    const template = '<html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'
    const s = createServer({
      routes: [...routes.slice(0, 2), { path: '/app', component: () => h('p', null, 'app'), meta: { renderMode: 'spa' } }],
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      template,
      clientEntry: false,
    })
    expect((await get(s, '/app')).headers.get('cache-control')).toBe('no-cache')
    expect((await get(s, '/app', { cookie: 'sid=1' })).headers.get('cache-control')).toBe(PRIVATE)
  })
})

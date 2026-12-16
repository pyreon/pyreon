/**
 * #5083 review round 2: shared-cache permission is opt-in, and the trap the
 * old opt-out advice walked into is closed in the in-process cache.
 */
import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { securityHeaders, varyEncoding } from '../cache'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import { _resetSharedCacheMiddlewareWarning, isHeaderOnlyMiddleware } from '../shared-cache-gate'
import { sharedCacheMiddlewareRisk } from '../ssr-plugin'

function Dash() {
  const data = useLoaderData<{ who: string }>()

  return h('p', null, () => `hello ${data().who}`)
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- one page under test; unmatched URLs are not
const routes: RouteRecord[] = [
  {
    path: '/dash',
    component: Dash,
    loader: ({ request }: { request?: Request }) => ({ who: request?.headers.get('cookie')?.match(/sid=(\w+)/)?.[1] ?? 'anon' }),
  },
  // Reads nothing of the visitor: the page ISR may store.
  { path: '/plain', component: Dash, loader: () => ({ who: 'everyone' }) },
]

afterEach(() => {
  _resetSharedCacheMiddlewareWarning()
})

describe('a `public` set by MIDDLEWARE never lifts the ISR credential guard (review 2)', () => {
  it('Alice\'s page is not stored for anonymous visitors and Bob', async () => {
    const publicEverywhere: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, max-age=0, must-revalidate')
    const s = createServer({ routes, middleware: [publicEverywhere], config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } } })
    const seen: string[] = []
    for (const cookie of ['sid=alice', null, 'sid=bob']) {
      const res = await s(new Request('http://localhost/dash', cookie ? { headers: { cookie } } : {}))
      seen.push(`${res.headers.get('x-isr-cache')} ${(await res.text()).match(/hello \w+/)?.[0]}`)
    }
    // The loader reads the request, so every render is per-visitor (#5132):
    // the anonymous render is not stored either, and Bob gets his own page,
    // never the anonymous one as a HIT.
    expect(seen).toEqual(['BYPASS hello alice', 'BYPASS hello anon', 'BYPASS hello bob'])
  })
})

describe('sharedCache + app-wide middleware is warned about (it cannot be proven safe)', () => {
  it('at server start, once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const mw: Middleware = () => undefined
      createServer({ routes, middleware: [mw], config: { mode: 'isr', isr: { revalidate: 60, sharedCache: {} } } })
      createServer({ routes, middleware: [mw], config: { mode: 'isr', isr: { revalidate: 60, sharedCache: {} } } })
      const hits = warn.mock.calls.filter((c) => String(c[0]).includes('isr.sharedCache is on and the app has app-wide middleware'))
      expect(hits).toHaveLength(1)
      createServer({ routes, middleware: [mw], config: { mode: 'isr', isr: { revalidate: 60 } } })
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('isr.sharedCache'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('at build time, from the config or the server entry source', () => {
    const on = { isr: { revalidate: 60, sharedCache: {} } }
    expect(sharedCacheMiddlewareRisk(on, 'export default createServer({ routes, middleware: [gate] })')).toBe(true)
    expect(sharedCacheMiddlewareRisk(on, 'export default createServer({ routes })')).toBe(false)
    expect(sharedCacheMiddlewareRisk(on, undefined)).toBe(false)
    expect(sharedCacheMiddlewareRisk({ isr: { revalidate: 60 } }, 'createServer({ routes, middleware })')).toBe(false)
    // sharedCache in the entry itself (createServer config, or an outer createISRHandler).
    expect(sharedCacheMiddlewareRisk({}, 'createISRHandler(createServer({ routes, middleware: [keyGate] }), { revalidate: 60, sharedCache: {} })')).toBe(true)
    // The scaffold's header-only middleware is not a gate.
    expect(sharedCacheMiddlewareRisk(on, 'createServer({ routes, middleware: [securityHeaders(), varyEncoding()] })')).toBe(false)
    expect(sharedCacheMiddlewareRisk({ isr: { revalidate: 60, sharedCache: {} }, middleware: [securityHeaders(), varyEncoding()] }, undefined)).toBe(false)
    expect(sharedCacheMiddlewareRisk({ isr: { revalidate: 60, sharedCache: {} }, middleware: [() => undefined] }, undefined)).toBe(true)
  })

  it('on an OUTER createISRHandler with sharedCache around a server with app-wide middleware (review 3)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const keyGate: Middleware = (ctx) => (ctx.req.headers.get('x-api-key') === 'k1' ? undefined : new Response('no', { status: 401 }))
      createISRHandler(createServer({ routes, middleware: [keyGate], config: { mode: 'ssr', ssr: { mode: 'string' } } }), { revalidate: 60, sharedCache: {} })
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('isr.sharedCache is on'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('never for zero\'s header-only middleware (securityHeaders, varyEncoding): they cannot be gates', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const config = { mode: 'isr' as const, isr: { revalidate: 60, sharedCache: {} } }
      createServer({ routes, middleware: [securityHeaders(), varyEncoding()], config })
      createISRHandler(createServer({ routes, middleware: [securityHeaders()], config: { mode: 'ssr' } }), { revalidate: 60, sharedCache: {} })
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('isr.sharedCache is on'))).toHaveLength(0)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('ISR config is validated at startup with [Pyreon] errors (review 3)', () => {
  it.each([
    ['sharedCache: null', { revalidate: 60, sharedCache: null }],
    ['sharedCache.staleWhileRevalidate: Infinity', { revalidate: 60, sharedCache: { staleWhileRevalidate: Number.POSITIVE_INFINITY } }],
    ['sharedCache.staleWhileRevalidate: -5', { revalidate: 60, sharedCache: { staleWhileRevalidate: -5 } }],
    ["sharedCache.staleWhileRevalidate: '30'", { revalidate: 60, sharedCache: { staleWhileRevalidate: '30' } }],
    ['sharedCache: true', { revalidate: 60, sharedCache: true }],
    ['revalidate: NaN', { revalidate: Number.NaN }],
    ['revalidate: -1', { revalidate: -1 }],
    ['revalidate: Infinity', { revalidate: Number.POSITIVE_INFINITY }],
  ])('%s', (_label, isr) => {
    expect(() => createServer({ routes, config: { mode: 'isr', isr: isr as never } })).toThrow(/^\[Pyreon\] Invalid isr config/)
    expect(() => createISRHandler(async () => new Response('x'), isr as never)).toThrow(/^\[Pyreon\] Invalid isr config/)
  })
})

describe('revalidate has ONE meaning at both levels (review 3)', () => {
  const page: RouteRecord[] = [{ path: '/p', component: () => h('p', null, 'p') }]
  const state = async (s: (req: Request) => Promise<Response>) => {
    const res = await s(new Request('http://localhost/p'))
    await res.text()
    return [res.headers.get('x-isr-cache'), res.headers.get('cache-control')]
  }

  it('app-wide `isr.revalidate: 0` = never cached (BYPASS every request)', async () => {
    const s = createServer({ routes: page, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 0 } } })
    expect([(await state(s))[0], (await state(s))[0]]).toEqual(['BYPASS', 'BYPASS'])
  })

  it('app-wide `isr.revalidate: false` = never stale; with sharedCache a fixed window from now, however old the entry (nit a)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = createServer({ routes: page, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: false, sharedCache: {} } } })
      expect(await state(s)).toEqual(['MISS', 'public, max-age=0, s-maxage=60'])
      vi.setSystemTime(Date.now() + 10 * 86_400_000)
      expect(await state(s)).toEqual(['HIT', 'public, max-age=0, s-maxage=60'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('a route `revalidate = false` under an app window shares the app window from now (nit a)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = createServer({
        routes: [{ path: '/p', component: () => h('p', null, 'p'), meta: { revalidate: false } }],
        config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 30, sharedCache: {} } },
      })
      await state(s)
      vi.setSystemTime(Date.now() + 10 * 86_400_000)
      expect(await state(s)).toEqual(['HIT', 'public, max-age=0, s-maxage=30'])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('review 4 nits', () => {
  it('an isr block without revalidate gets the default window (it used to throw)', async () => {
    const s = createServer({ routes, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { cacheKey: 'path-only' } as never } })
    const states: Array<string | null> = []
    for (let i = 0; i < 2; i++) {
      const res = await s(new Request('http://localhost/plain'))
      await res.text()
      states.push(res.headers.get('x-isr-cache'))
    }
    expect(states).toEqual(['MISS', 'HIT'])
  })

  it('zero() names the value the user wrote (Infinity would arrive as null through JSON)', async () => {
    const { validateZeroConfig } = await import('../config-validation')
    expect(() => validateZeroConfig({ mode: 'isr', isr: { revalidate: Number.POSITIVE_INFINITY } })).toThrow(/`isr`: revalidate .* got Infinity/)
    expect(() => validateZeroConfig({ mode: 'isr', isr: { revalidate: 60, sharedCache: null } })).toThrow(/`isr`: sharedCache .* got null/)
  })

  it('a commented-out middleware list does not hide the real one in the build check', () => {
    const source = 'createServer({\n  // middleware: [],\n  /* middleware: [securityHeaders()], */\n  middleware: [gate],\n  config: { isr: { revalidate: 60, sharedCache: {} } },\n})'
    expect(sharedCacheMiddlewareRisk({}, source)).toBe(true)
    // And a commented-out gate is not one: only header-only middleware is configured.
    const quiet = 'createServer({\n  // middleware: [gate],\n  middleware: [securityHeaders()],\n  config: { isr: { revalidate: 60, sharedCache: {} } },\n})'
    expect(sharedCacheMiddlewareRisk({}, quiet)).toBe(false)
    // Every list counts, not only the first one.
    expect(sharedCacheMiddlewareRisk({}, 'const a = createServer({ middleware: [securityHeaders()] })\nconst b = createServer({ middleware: [gate], config: { isr: { revalidate: 60, sharedCache: {} } } })')).toBe(true)
  })

  it('the header-only brand does not travel with Object.assign or a spread', () => {
    const gate: Middleware = () => undefined
    const assigned = Object.assign(gate, securityHeaders())
    expect(isHeaderOnlyMiddleware(assigned)).toBe(false)
    expect(isHeaderOnlyMiddleware(securityHeaders())).toBe(true)
  })

  it('a report-only CSP nonce is per response too: never stored or shared', async () => {
    const csp: Middleware = (ctx) => void ctx.headers.set('content-security-policy-report-only', "script-src 'nonce-abc'")
    const s = createServer({ routes, middleware: [csp], config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } } })
    const states: Array<string | null> = []
    for (let i = 0; i < 2; i++) {
      const res = await s(new Request('http://localhost/dash'))
      await res.text()
      states.push(res.headers.get('x-isr-cache'))
    }
    expect(states).toEqual(['BYPASS', 'BYPASS'])
  })
})

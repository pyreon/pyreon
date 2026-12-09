/**
 * #5083 review round 2: shared-cache permission is opt-in, and the trap the
 * old opt-out advice walked into is closed in the in-process cache.
 */
import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _resetSharedCacheMiddlewareWarning, createServer } from '../entry-server'
import { sharedCacheMiddlewareRisk } from '../ssr-plugin'

function Dash() {
  const data = useLoaderData<{ who: string }>()

  return h('p', null, () => `hello ${data().who}`)
}

const routes: RouteRecord[] = [
  {
    path: '/dash',
    component: Dash,
    loader: ({ request }: { request?: Request }) => ({ who: request?.headers.get('cookie')?.match(/sid=(\w+)/)?.[1] ?? 'anon' }),
  },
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
    expect(seen).toEqual(['BYPASS hello alice', 'MISS hello anon', 'HIT hello anon'])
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
  })
})

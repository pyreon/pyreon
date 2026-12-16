/**
 * #5176 review: the request's cookies and the cached render modes.
 *
 * - An answer that grants shared caching itself (an OG image, a public API
 *   feed) never carries the request's cookies: a locale or A/B cookie must
 *   not turn the CDN off. It stays exactly as it was.
 * - Two cookies on one answer both go out (ISR's BYPASS and unstored MISS
 *   answers kept only the last one), and a form re-render sends each once.
 * - A stale-while-revalidate regeneration whose middleware sets a cookie
 *   never stores it, and the next visitor never receives it.
 * - SSG and SPA routes in a server app carry the cookie like any page.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Form } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'
import type { ZeroConfig } from '../types'

const ORIGIN = 'http://localhost'
const Page: ComponentFn = () => h('p', null, 'page')

/** Sets a locale cookie for a visitor who has none, as locale negotiation does. */
const locale: Middleware = (ctx) => {
  if (!/(^|; )locale=/.test(ctx.req.headers.get('cookie') ?? '')) ctx.headers.append('Set-Cookie', 'locale=en; Path=/')
}

/** Two cookies on one answer: a session and an A/B bucket. */
const two: Middleware = (ctx) => {
  ctx.headers.append('Set-Cookie', 'sid=s1; Path=/; HttpOnly')
  ctx.headers.append('Set-Cookie', 'ab=b; Path=/')
}

const names = (res: Response): string[] => res.headers.getSetCookie().map((c) => c.split(';')[0]!)

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  _resetActions()
})

describe('an answer that grants shared caching itself never carries the request’s cookies', () => {
  const og = async () => () => h('svg', { width: 10, height: 10 }, h('text', null, 'x'))
  const feed: Middleware = (ctx) =>
    ctx.url.pathname === '/api/feed.json'
      ? new Response('{"items":[]}', { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' } })
      : undefined
  const config: ZeroConfig = { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, sharedCache: { staleWhileRevalidate: 5 } } }
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
  const routes = [{ path: '/p', component: Page, loader: () => 1, og }] as unknown as RouteRecord[]

  for (const [label, path] of [['an OG image', '/_zero/og/p.png'], ['a public API feed', '/api/feed.json']] as const) {
    it(label, async () => {
      const server = createServer({ routes, middleware: [locale, feed], config })
      const res = await server(new Request(`${ORIGIN}${path}`))
      expect(res.status).toBe(200)
      expect(res.headers.getSetCookie()).toEqual([])
      expect(res.headers.get('cache-control')).toMatch(/^public/)
      expect(res.headers.get('x-pyreon-per-visitor')).toBeNull()
      await res.arrayBuffer()
    })
  }

  it('the page itself still gets the cookie, and stays private', async () => {
    const server = createServer({ routes, middleware: [locale, feed], config })
    const res = await server(new Request(`${ORIGIN}/p`))
    expect(names(res)).toEqual(['locale=en'])
    expect(res.headers.get('cache-control')).toMatch(/private/)
    await res.text()
  })
})

describe('every cookie of one answer goes out, once', () => {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
  const routes: RouteRecord[] = [{ path: '/p', component: Page }]

  for (const ssr of ['string', 'stream'] as const) {
    it(`ISR BYPASS (${ssr})`, async () => {
      const server = createServer({ routes, middleware: [two], config: { mode: 'isr', ssr: { mode: ssr }, isr: { revalidate: 60 } } })
      const res = await server(new Request(`${ORIGIN}/p`))
      expect(res.headers.get('x-isr-cache')).toBe('BYPASS')
      expect(names(res)).toEqual(['sid=s1', 'ab=b'])
      await res.text()
    })
  }

  it('ISR BYPASS for an answer responseFilter refuses', async () => {
    const server = createServer({
      routes,
      middleware: [two],
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60, responseFilter: () => null } },
    })
    const res = await server(new Request(`${ORIGIN}/p`))
    expect(res.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(names(res)).toEqual(['sid=s1', 'ab=b'])
    await res.text()
  })

  it('a no-JS form re-render sends a middleware cookie once', async () => {
    const act = _defineActionWithId('cookies_once', async () => ({ ok: true }))
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const formRoutes: RouteRecord[] = [{ path: '/f', component: () => h(Form, { action: act }, h('p', null, 'f')) }]
    // The same cookie set twice in the chain (two middleware that each ensure it).
    const again: Middleware = (ctx) => {
      ctx.headers.append('Set-Cookie', 'locale=en; Path=/')
    }
    const server = createServer({ routes: formRoutes, middleware: [locale, two, again], config: { mode: 'ssr', ssr: { mode: 'string' } } })
    const res = await server(
      new Request(`${ORIGIN}/f?_action=cookies_once`, {
        method: 'POST',
        body: new URLSearchParams({ x: '1' }),
        headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
      }),
    )
    expect(res.status).toBe(200)
    // Once each; a cookie set again moves to where it was last set.
    expect(names(res)).toEqual(['sid=s1', 'ab=b', 'locale=en'])
    await res.text()
  })
})

describe('a stale-while-revalidate regeneration whose middleware sets a cookie', () => {
  it('never stores the cookie; the next visitor gets the page without it', async () => {
    let renders = 0
    const Counting: ComponentFn = () => {
      renders++
      return h('p', null, `render ${renders}`)
    }
    // The regeneration re-renders as the requester who hit the stale entry
    // (their headers forwarded): this one gets a cookie from middleware.
    const tagged: Middleware = (ctx) => {
      if (ctx.req.headers.get('x-tag') !== null) ctx.headers.append('Set-Cookie', 'tag=1; Path=/')
    }
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const routes: RouteRecord[] = [{ path: '/n', component: Counting }]
    const server = createServer({ routes, middleware: [tagged], config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 0.001 } } })
    const first = await server(new Request(`${ORIGIN}/n`))
    expect(first.headers.get('x-isr-cache')).toBe('MISS')
    await first.text()
    await new Promise((r) => setTimeout(r, 10))
    const stale = await server(new Request(`${ORIGIN}/n`, { headers: { 'x-tag': '1' } }))
    // The tagged visitor's own answer carries their cookie...
    expect(names(stale)).toEqual(['tag=1'])
    await stale.text()
    await vi.waitFor(() => expect(renders).toBe(2))
    await new Promise((r) => setTimeout(r, 10))
    // ...and the next visitor never does.
    const next = await server(new Request(`${ORIGIN}/n`))
    expect(names(next)).toEqual([])
    await next.text()
  })
})

describe('SSG and SPA routes in a server app', () => {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const routes = [
    { path: '/static', component: Page, meta: { renderMode: 'ssg' } },
    { path: '/app', component: Page, meta: { renderMode: 'spa' } },
  ] as unknown as RouteRecord[]

  for (const path of ['/static', '/app']) {
    it(`${path} carries a middleware cookie once and stays private`, async () => {
      const server = createServer({ routes, middleware: [locale], config: { mode: 'ssr', ssr: { mode: 'string' } } })
      const res = await server(new Request(`${ORIGIN}${path}`))
      expect(names(res)).toEqual(['locale=en'])
      expect(res.headers.get('cache-control') ?? '').not.toMatch(/public/)
      await res.text()
    })
  }
})

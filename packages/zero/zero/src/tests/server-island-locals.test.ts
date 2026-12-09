/**
 * `ctx.islandLocals`: data middleware hands to server-island fragments ONLY
 * (#5067 review, probe A4). A cached page shell with a personalised island is
 * what server islands are for; `ctx.locals` reaches the page and makes it
 * per-visitor, so per-visitor data an island alone needs goes in
 * `ctx.islandLocals`: kept out of the page's snapshot and out of the presence
 * check, provided only to the fragment render (`useIslandLocals()`), whose
 * response is then `private`. All through the real `createServer`.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { serverIsland, useIslandLocals, useRequestLocals } from '@pyreon/server'
import { _resetServerIslands } from '@pyreon/server/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'

const ORIGIN = 'http://localhost'
const SECRET = 's'.repeat(32)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const req = (path: string, headers?: Record<string, string>) => new Request(`${ORIGIN}${path}`, headers ? { headers } : undefined)

const unescape = (v: string) =>
  v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The fragment path of the page's first island marker. */
function fragmentOf(html: string): string {
  const m = /<pyreon-server-island([^>]*)>/.exec(html)
  expect(m).not.toBeNull()
  const attr = (n: string) => unescape(new RegExp(`${n}="([^"]*)"`).exec(m![1]!)?.[1] ?? '')
  const q = [`props=${encodeURIComponent(attr('data-props'))}`, `page=${encodeURIComponent(attr('data-page'))}`, `sig=${encodeURIComponent(attr('data-sig'))}`]

  return `/_pyreon/fragment/${encodeURIComponent(attr('data-name'))}?${q.join('&')}`
}

/** The documented shape: the cart count goes to islands only, and only for a visitor who has one. */
const cart: Middleware = async (ctx) => {
  const count = ctx.req.headers.get('x-cart')
  const delay = Number(ctx.req.headers.get('x-delay') ?? 0)
  if (delay > 0) await sleep(delay)
  if (count !== null) ctx.islandLocals.cartCount = Number(count)
}

/** What the page can see of the request: every API a page has. */
let pageSaw: string[] = []

function app(island: ComponentFn = () => h('b', null, `cart ${String(useIslandLocals().cartCount ?? 0)}`)) {
  const Cart = serverIsland(async () => island, { name: 'Cart', cache: 'public, max-age=60' })
  const Pricing: ComponentFn = () => {
    pageSaw.push(JSON.stringify({ island: useIslandLocals(), page: useRequestLocals() }))
    return h('div', null, h('p', null, 'Pricing'), h(Cart as ComponentFn, {}))
  }
  const routes: RouteRecord[] = [{ path: '/pricing', component: Pricing }]

  return createServer({
    routes,
    middleware: [cart],
    // sharedCache: the shell must stay shareable (not per-visitor) for a
    // visitor whose middleware put data in islandLocals only.
    config: { mode: 'isr', isr: { revalidate: 60, sharedCache: {} } },
    serverIslands: { secret: SECRET },
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  _resetServerIslands()
  pageSaw = []
})

describe('ctx.islandLocals reaches the island fragment, never the page', () => {
  it('the shell stays cacheable for a visitor with island data: MISS then HIT, shared headers', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const server = app()
    const first = await server(req('/pricing', { 'x-cart': '3' }))
    const second = await server(req('/pricing', { 'x-cart': '5' }))
    const anon = await server(req('/pricing'))
    expect([first, second, anon].map((r) => r.headers.get('x-isr-cache'))).toEqual(['MISS', 'HIT', 'HIT'])
    for (const r of [first, second, anon]) {
      expect(r.headers.get('x-pyreon-per-visitor')).toBeNull()
      expect(r.headers.get('cache-control') ?? '').not.toContain('private')
      const html = await r.text()
      expect(html).not.toContain('cart 3')
      expect(html).toContain('<pyreon-server-island')
    }
  })

  it('the fragment sees the data and answers private; so does an anonymous render of an island that reads island locals (#5067 review 3)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const server = app()
    const path = fragmentOf(await (await server(req('/pricing'))).text())
    const mine = await server(req(path, { 'x-cart': '3' }))
    expect(mine.status).toBe(200)
    expect(await mine.text()).toBe('<b>cart 3</b>')
    expect(mine.headers.get('cache-control')).toBe('private, no-store')
    const anon = await server(req(path))
    expect(await anon.text()).toBe('<b>cart 0</b>')
    // Not the island's `cache`: the same URL is fetched next by a visitor
    // who has a cart, and a browser or CDN would replay `cart 0` to them.
    expect(anon.headers.get('cache-control')).toBe('private, no-store')
  })

  it('an island that never reads island locals keeps its own cache for an anonymous visitor', async () => {
    const server = app(() => h('b', null, 'static'))
    const path = fragmentOf(await (await server(req('/pricing'))).text())
    const seen: (string | null)[][] = []
    for (const headers of [undefined, { 'x-cart': '3' }]) {
      const res = await server(req(path, headers))
      seen.push([await res.text(), res.headers.get('cache-control')])
    }
    expect(seen).toEqual([['<b>static</b>', 'public, max-age=60'], ['<b>static</b>', 'private, no-store']])
  })

  it('the page cannot read it by any API: useIslandLocals() is {} (dev warns) and useRequestLocals() has no key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const server = app()
    await (await server(req('/pricing', { 'x-cart': '3' }))).text()
    expect(pageSaw).toEqual(['{"island":{},"page":{}}'])
    expect(warn.mock.calls.some((c) => String(c[0]).includes('[Pyreon] useIslandLocals() was read outside a server-island fragment'))).toBe(true)
  })

  it('a write to the island snapshot throws a [Pyreon] error (dev)', async () => {
    let error: unknown
    const server = app(() => {
      try {
        ;(useIslandLocals() as Record<string, unknown>).cartCount = 9
      } catch (err) {
        error = err
      }

      return h('b', null, 'x')
    })
    const path = fragmentOf(await (await server(req('/pricing'))).text())
    await (await server(req(path, { 'x-cart': '3' }))).text()
    expect(String(error)).toContain('[Pyreon] useIslandLocals() is read-only: the island fragment cannot change ctx.islandLocals[cartCount]')
  })

  it('nothing crosses requests under interleaving: each fragment renders its own visitor’s data', async () => {
    const server = app()
    const path = fragmentOf(await (await server(req('/pricing'))).text())
    const visitors = Array.from({ length: 24 }, (_, i) => ({ cart: i % 3 === 0 ? null : String(i), delay: (i * 7) % 5 }))
    const got = await Promise.all(
      visitors.map(async (v) => {
        const headers: Record<string, string> = { 'x-delay': String(v.delay) }
        if (v.cart !== null) headers['x-cart'] = v.cart
        const res = await server(req(path, headers))

        return [await res.text(), res.headers.get('cache-control')]
      }),
    )
    expect(got).toEqual(visitors.map((v) => [`<b>cart ${v.cart ?? 0}</b>`, 'private, no-store']))
  })
})

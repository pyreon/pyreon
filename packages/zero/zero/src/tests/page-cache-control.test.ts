import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'
import { _grantSharedCache, _markLocaleNegotiated, decidePageCacheControl, SERVER_RENDERED_CACHE_CONTROL, withPageCacheControl } from '../page-cache-control'
import { withResponseHooks } from '../response-hooks'

const html = (headers: Record<string, string> = {}) =>
  new Response('<p>x</p>', { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } })

describe('decidePageCacheControl', () => {
  it('shares only what a cache vouched for', () => {
    const req = new Request('http://x/news')
    _grantSharedCache(req, { maxAge: 30, swr: 0 })
    expect(decidePageCacheControl(html(), req).headers.get('cache-control')).toBe('public, max-age=0, s-maxage=30')
    expect(decidePageCacheControl(html(), new Request('http://x/news')).headers.get('cache-control')).toBe(SERVER_RENDERED_CACHE_CONTROL)
  })

  it('never shares a response with Set-Cookie or Vary: Cookie / Authorization / *', () => {
    for (const extra of [{ 'set-cookie': 'a=1' }, { vary: 'Cookie' }, { vary: 'Accept-Encoding, authorization' }, { vary: '*' }]) {
      const req = new Request('http://x/news')
      _grantSharedCache(req, { maxAge: 30, swr: 0 })
      expect(decidePageCacheControl(html(extra), req).headers.get('cache-control'), JSON.stringify(extra)).toBe(SERVER_RENDERED_CACHE_CONTROL)
    }
  })

  it('never shares for a request with credentials', () => {
    for (const h of [{ cookie: 'a=1' }, { authorization: 'Bearer x' }]) {
      const req = new Request('http://x/news', { headers: h })
      _grantSharedCache(req, { maxAge: 30, swr: 0 })
      expect(decidePageCacheControl(html(), req).headers.get('cache-control')).toBe(SERVER_RENDERED_CACHE_CONTROL)
    }
  })
})

describe('Vary: Cookie', () => {
  /** What a page that says `own` is sent with, for a request with `sent`. */
  const answer = (own: Record<string, string> = {}, sent: Record<string, string> = { cookie: 'who=ada' }) => {
    const req = new Request('http://x/account', { headers: sent })
    _grantSharedCache(req, { maxAge: 30, swr: 0 })
    const { headers } = decidePageCacheControl(html(own), req)

    return [headers.get('cache-control'), headers.get('vary')]
  }

  it('goes with the private label, so that going back asks again when the cookies changed', () => {
    expect(answer()).toEqual(['private, no-cache', 'Cookie'])
  })

  it('goes with the label of a page whose policy has a nonce', () => {
    expect(answer({ 'content-security-policy': "script-src 'nonce-x'" })).toEqual(['private, no-cache', 'Cookie'])
  })

  it('is added to what the page varies by, once', () => {
    expect(answer({ vary: 'Accept-Language, Accept-Encoding' })[1]).toBe('Accept-Language, Accept-Encoding, Cookie')
    expect(answer({ vary: 'cookie, Accept-Encoding' })[1]).toBe('cookie, Accept-Encoding')
    expect(answer({ vary: '*' })[1]).toBe('*')
  })

  it('goes with the same label when the renderer has set it, for a page that read the request', async () => {
    const routes: RouteRecord[] = [
      { path: '/loader', component: () => h('p', null, 'of ada'), loader: ({ request }) => request!.headers.get('cookie') },
      { path: '/locals', component: () => h('p', null, 'of ada') },
      { path: '/nobody', component: () => h('p', null, 'of all') },
    ]
    for (const mode of ['ssr', 'isr'] as const) {
      const server = createServer({
        // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- every path asked for is one of these
        routes,
        config: { mode, ssr: { mode: 'string' }, ...(mode === 'isr' ? { isr: { revalidate: 60 } } : {}) },
        middleware: [(ctx) => void (ctx.path === '/locals' && (ctx.locals.user = 'ada'))],
      })
      for (const { path } of routes) {
        const { headers } = await server(new Request(`http://x${path}`, { headers: { cookie: 'who=ada' } }))
        expect([path, headers.get('cache-control'), headers.get('vary')?.includes('Cookie')]).toEqual([path, 'private, no-cache', true])
      }
    }
  })

  it('is left to a page with a Cache-Control of its own', () => {
    expect(answer({ 'cache-control': 'private, max-age=60' })).toEqual(['private, max-age=60', null])
    expect(answer({ 'cache-control': 'private, max-age=60', vary: 'Origin' })[1]).toBe('Origin')
  })

  it('is not said to a visitor without a cookie: a cache may keep that page, or the label is all it needs', () => {
    expect(answer({}, {})).toEqual(['public, max-age=0, s-maxage=30', null])
    const req = new Request('http://x/account')
    expect(decidePageCacheControl(html({ vary: 'Origin' }), req).headers.get('vary')).toBe('Origin')
  })

  it.each([
    ['', 'Accept-Language, Cookie'],
    ['Origin, accept-language', 'Origin, accept-language, Cookie'],
    ['*', '*'],
  ])('a start page whose language was negotiated, with `Vary: %s` of its own, names both once', (own, all) => {
    const req = new Request('http://x/', { headers: { cookie: 'locale=de' } })
    _markLocaleNegotiated(req)
    expect(decidePageCacheControl(html({ vary: own }), req).headers.get('vary')).toBe(all)
  })
})

describe('withPageCacheControl', () => {
  // The decision is a response hook: it runs at the outermost entry that claims the hooks.
  const wrap = (res: () => Response) =>
    withResponseHooks(withPageCacheControl(async () => res(), (p) => p.startsWith('/_pyreon/')))

  it('makes a page without a Cache-Control private, and keeps one the app set', async () => {
    expect((await wrap(html)(new Request('http://x/about'))).headers.get('cache-control')).toBe(SERVER_RENDERED_CACHE_CONTROL)
    const own = await wrap(() => html({ 'cache-control': 'public, s-maxage=9' }))(new Request('http://x/about'))
    expect(own.headers.get('cache-control')).toBe('public, s-maxage=9')
  })

  it('leaves endpoints and non-GET/HEAD requests alone', async () => {
    expect((await wrap(html)(new Request('http://x/_pyreon/data'))).headers.get('cache-control')).toBeNull()
    expect((await wrap(html)(new Request('http://x/about', { method: 'POST' }))).headers.get('cache-control')).toBeNull()
  })

  it('labels nothing when no outer entry runs the hooks (a cache rendering for itself)', async () => {
    const res = await withPageCacheControl(async () => html(), () => false)(new Request('http://x/about'))
    expect(res.headers.get('cache-control')).toBeNull()
  })

  it('labels an HTML page whose headers are immutable (a copy), and leaves a redirect alone', async () => {
    const page = await withResponseHooks(withPageCacheControl(async () => fetch('data:text/html,<p>x</p>'), () => false))(new Request('http://x/'))
    expect([page.headers.get('cache-control'), await page.text()]).toEqual([SERVER_RENDERED_CACHE_CONTROL, '<p>x</p>'])
    const go = await withResponseHooks(withPageCacheControl(async () => Response.redirect('http://x/a', 302), () => false))(new Request('http://x/'))
    expect([go.status, go.headers.get('cache-control')]).toEqual([302, null])
  })
})

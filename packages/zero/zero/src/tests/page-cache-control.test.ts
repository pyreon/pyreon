import { describe, expect, it } from 'vitest'
import { _grantSharedCache, decidePageCacheControl, SERVER_RENDERED_CACHE_CONTROL, withPageCacheControl } from '../page-cache-control'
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

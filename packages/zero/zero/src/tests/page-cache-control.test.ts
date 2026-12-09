import { describe, expect, it } from 'vitest'
import { isrCacheControl, SERVER_RENDERED_CACHE_CONTROL, withPageCacheControl } from '../page-cache-control'

describe('isrCacheControl', () => {
  it('shares the page with CDNs for the revalidation window, never with browsers', () => {
    expect(isrCacheControl(60)).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=60')
    expect(isrCacheControl(12.7)).toBe('public, max-age=0, s-maxage=12, stale-while-revalidate=12')
    expect(isrCacheControl(-5)).toBe('public, max-age=0, s-maxage=0, stale-while-revalidate=0')
  })

  it('falls back to the default 60 s window for a non-number', () => {
    expect(isrCacheControl(Number.NaN)).toBe(isrCacheControl(60))
    expect(isrCacheControl(undefined as unknown as number)).toBe(isrCacheControl(60))
  })
})

describe('withPageCacheControl', () => {
  const html = (headers: Record<string, string> = {}) =>
    new Response('<p>x</p>', { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } })
  const wrap = (res: () => Response) => withPageCacheControl(async () => res(), (p) => p.startsWith('/_pyreon/'))

  it('makes an HTML page without a Cache-Control private', async () => {
    const res = await wrap(html)(new Request('http://x/about'))
    expect(res.headers.get('cache-control')).toBe(SERVER_RENDERED_CACHE_CONTROL)
  })

  it('keeps a Cache-Control the app or the ISR cache set', async () => {
    const res = await wrap(() => html({ 'cache-control': 'public, s-maxage=9' }))(new Request('http://x/about'))
    expect(res.headers.get('cache-control')).toBe('public, s-maxage=9')
  })

  it('leaves endpoints, non-HTML responses and non-GET/HEAD requests alone', async () => {
    expect((await wrap(html)(new Request('http://x/_pyreon/data'))).headers.get('cache-control')).toBeNull()
    const json = await wrap(() => Response.json({}))(new Request('http://x/about'))
    expect(json.headers.get('cache-control')).toBeNull()
    const post = await wrap(html)(new Request('http://x/about', { method: 'POST' }))
    expect(post.headers.get('cache-control')).toBeNull()
  })

  it('copies a response whose headers are immutable', async () => {
    const immutable = async () => {
      const r = await fetch('data:text/html,<p>x</p>')
      return r
    }
    const res = await withPageCacheControl(immutable, () => false)(new Request('http://x/'))
    expect(res.headers.get('cache-control')).toBe(SERVER_RENDERED_CACHE_CONTROL)
    expect(await res.text()).toBe('<p>x</p>')
  })
})

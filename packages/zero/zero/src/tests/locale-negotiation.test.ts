/**
 * Locale negotiation at the site root (#5086).
 *
 * A visitor landing on `/` is sent to the locale their cookie or browser asks
 * for. It is the one part of the i18n stack that reads UNTRUSTED request
 * headers, and every branch decides a redirect — so a mistake here does not
 * throw, it sends the visitor to the wrong language, loops, or (behind a
 * shared cache) pins one visitor's language for everyone.
 *
 * It used to be a Vite dev-server middleware of `i18nRouting()`, so the
 * production server never ran it: `GET /` from a German visitor was a 302 to
 * `/de/` in dev and the English page in production. It is now a step of the
 * shared request pipeline, configured by `zero({ i18n })`; these specs drive
 * the PRODUCTION handler (`createServer`, config delivered as a zero build
 * delivers it). The dev server half is in `integration/dev-404-i18n.test.ts`,
 * the real-build half in `integration/isr-locale-build.test.ts`.
 *
 * The loop worth naming: under `prefix-except-default` the default locale is
 * served UNPREFIXED, so redirecting a default preference to `/en/` targets a
 * URL that does not exist — and `/` → `/en/` → `/` would bounce forever.
 * Cookie-over-header is the other contract: the cookie is the choice the
 * visitor made in the switcher; `Accept-Language` is what their OS says.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'
import type { I18nRoutingConfig } from '../i18n-routing'
import { LOCALE_VARY, negotiateRootLocale } from '../locale-negotiation'

const SHARED_60 = 'public, max-age=0, s-maxage=60'

const base: I18nRoutingConfig = { locales: ['en', 'de', 'fr'], defaultLocale: 'en' }

const g = globalThis as { __ZERO_SERVER_CONFIG__?: unknown }

afterEach(() => {
  delete g.__ZERO_SERVER_CONFIG__
})

/** The locale-expanded routes a `prefix-except-default` build ships. */
const routes: RouteRecord[] = [
  { path: '/', component: () => h('p', null, 'home en') },
  { path: '/about', component: () => h('p', null, 'about en') },
  { path: '/de', component: () => h('p', null, 'home de') },
  { path: '/fr', component: () => h('p', null, 'home fr') },
  { path: '*', component: () => h('p', null, 'not found') },
]

/** The production handler, with the built config a `zero({ i18n, ... })` build injects. */
function server(i18n: I18nRoutingConfig, extra: Record<string, unknown> = {}) {
  g.__ZERO_SERVER_CONFIG__ = { mode: 'ssr', ssr: { mode: 'string' }, i18n, ...extra }

  return createServer({ routes })
}

async function get(
  handler: (req: Request) => Promise<Response>,
  path: string,
  headers: Record<string, string> = {},
  method = 'GET',
): Promise<Response> {
  const res = await handler(new Request(`http://localhost${path}`, { headers, method }))
  await res.text()

  return res
}

describe('production redirects the root like dev did (the #5086 repro)', () => {
  it.each([
    ['Accept-Language: de', { 'accept-language': 'de-DE,de;q=0.9' }],
    ['the locale cookie', { cookie: 'locale=de' }],
  ])('%s: GET / is a 302 to /de/', async (_label, headers) => {
    const res = await get(server(base), '/', headers)
    expect([res.status, res.headers.get('location')]).toEqual([302, '/de/'])
  })
})

describe('only the ROOT is ever redirected', () => {
  it('passes a non-root page straight through', async () => {
    // Redirecting `/about` would strand every deep link on the site.
    const res = await get(server(base), '/about', { 'accept-language': 'de' })
    expect([res.status, res.headers.get('location')]).toEqual([200, null])
  })

  it.each([
    ['a data request', '/_pyreon/data?path=/'],
    ['an asset', '/assets/app-CaXpCjZF.js'],
    ['an API-shaped path', '/api/x'],
  ])('passes %s through', async (_label, path) => {
    const res = await get(server(base), path, { 'accept-language': 'de' })
    expect(res.status, path).not.toBe(302)
  })

  it('does not redirect a POST', async () => {
    const s = server(base)
    expect((await get(s, '/', { 'accept-language': 'de' }, 'POST')).status).not.toBe(302)
  })

  it('DOES redirect a prefetch (review #5): an un-redirected prefetch of / would be reused by the navigation', async () => {
    // `<Link>` prefetches documents (`Sec-Purpose: prefetch`); the browser
    // follows the redirect with the same cookie and Accept-Language.
    const s = server(base)
    for (const headers of [{ 'sec-purpose': 'prefetch' }, { purpose: 'prefetch' }]) {
      const res = await get(s, '/', { 'accept-language': 'de', ...headers })
      expect([res.status, res.headers.get('location')]).toEqual([302, '/de/'])
    }
  })

  it('#5092-proof: only the REQUEST url is negotiated, never a page an endpoint presents as ctx.url', async () => {
    // Whatever the data endpoint's gate shows as `ctx.url` (#5092 shows the
    // target page), a data request for `/` is never answered with a redirect.
    // Simulated here with an app middleware that presents the target page as
    // `ctx.url` before the locale step, as #5092's gate phase does.
    g.__ZERO_SERVER_CONFIG__ = { mode: 'ssr', ssr: { mode: 'string' }, i18n: base }
    const asTargetPage = (ctx: { url: URL }) => {
      const target = ctx.url.pathname === '/_pyreon/data' ? ctx.url.searchParams.get('path') : null
      if (target !== null) ctx.url = new URL(target, ctx.url)
    }
    const s = createServer({ routes, middleware: [asTargetPage] })
    for (const path of ['/_pyreon/data?path=/', '/_pyreon/data?path=%2F']) {
      const res = await get(s, path, { 'accept-language': 'de' })
      expect([res.status === 302, res.headers.get('location')], path).toEqual([false, null])
    }
  })

  it('does not redirect when detection is off', async () => {
    // The opt-out: a site that routes locale itself.
    const res = await get(server({ ...base, detectLocale: false }), '/', { 'accept-language': 'de' })
    expect(res.status).toBe(200)
  })

  it('keeps the query string, and the base', async () => {
    const res = await get(server(base, { base: '/app/' }), '/app/?utm=x', { 'accept-language': 'de' })
    expect(res.headers.get('location')).toBe('/app/de/?utm=x')
    const bare = await get(server(base, { base: '/app/' }), '/app', { 'accept-language': 'de' })
    expect(bare.headers.get('location')).toBe('/app/de/')
  })
})

describe('the default locale is NOT redirected under prefix-except-default', () => {
  it('serves / directly when the preference IS the default', async () => {
    const res = await get(server(base), '/', { 'accept-language': 'en-US,en;q=0.9' })
    expect([res.status, res.headers.get('location')]).toEqual([200, null])
  })

  it('a crawler (no cookie, no Accept-Language) gets the default page, not a redirect', async () => {
    const res = await get(server(base), '/', { 'user-agent': 'Googlebot/2.1' })
    expect(res.status).toBe(200)
  })

  it('DOES redirect the default locale under the prefix strategy (/ has no page there)', () => {
    expect(negotiateRootLocale(null, 'en-US,en;q=0.9', { ...base, strategy: 'prefix' })).toBe('en')
    expect(negotiateRootLocale(null, null, { ...base, strategy: 'prefix' })).toBe('en')
  })
})

describe('an explicit cookie beats the browser header', () => {
  it('honours the cookie over Accept-Language', () => {
    expect(negotiateRootLocale('locale=fr', 'de-DE,de;q=0.9', base)).toBe('fr')
  })

  it('a cookie choosing the DEFAULT keeps the visitor at / (the switcher back to English)', () => {
    expect(negotiateRootLocale('locale=en', 'de-DE,de;q=0.9', base)).toBeNull()
  })

  it('ignores a cookie naming a locale the site does not have', () => {
    expect(negotiateRootLocale('locale=zz', 'de', base)).toBe('de')
  })

  it('reads a custom cookie name', () => {
    expect(negotiateRootLocale('lang=fr', null, { ...base, cookieName: 'lang' })).toBe('fr')
  })

  it('matches the configured spelling case-insensitively', () => {
    expect(negotiateRootLocale('locale=DE', null, base)).toBe('de')
  })
})

describe('no shared cache can pin one visitor’s locale', () => {
  it('the redirect is private, no-store and varies by cookie and Accept-Language', async () => {
    const res = await get(server(base), '/', { 'accept-language': 'de' })
    expect([res.headers.get('cache-control'), res.headers.get('vary')]).toEqual(['private, no-store', LOCALE_VARY])
  })

  it('the root page served without a redirect grants no shared-cache permission', async () => {
    const res = await get(server(base), '/', { 'accept-language': 'en' })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toMatch(/^private/)
    expect(res.headers.get('vary')).toContain('Accept-Language')
    expect(res.headers.get('vary')).toContain('Cookie')
    expect(res.headers.get('x-pyreon-per-visitor')).toBe('locale')
  })

  it('a prefixed page is unaffected (its URL names the locale)', async () => {
    const res = await get(server(base), '/de', { 'accept-language': 'en' })
    expect(res.headers.get('vary') ?? '').not.toContain('Cookie')
    expect(res.headers.get('x-pyreon-per-visitor')).toBeNull()
  })
})

describe('ISR: a cached root is never served in the wrong locale', () => {
  it('the cache sits after negotiation: a cached default root does not answer a German visitor', async () => {
    const s = server(base, { mode: 'isr', isr: { revalidate: 60 } })
    const first = await get(s, '/', { 'accept-language': 'en' })
    const second = await get(s, '/', { 'accept-language': 'en' })
    expect([first.headers.get('x-isr-cache'), second.headers.get('x-isr-cache')]).toEqual(['MISS', 'HIT'])
    // In-process it is cached; to a CDN it stays private.
    expect(second.headers.get('cache-control')).toMatch(/^private/)

    const german = await get(s, '/', { 'accept-language': 'de' })
    expect([german.status, german.headers.get('location'), german.headers.get('x-isr-cache')]).toEqual([302, '/de/', null])
  })

  it('a prefixed ISR page keeps the ISR policy (shared only with isr.sharedCache)', async () => {
    const s = server(base, { mode: 'isr', isr: { revalidate: 60, sharedCache: {} } })
    await get(s, '/de')
    const hit = await get(s, '/de')
    expect([hit.headers.get('x-isr-cache'), hit.headers.get('cache-control')]).toEqual(['HIT', SHARED_60])
  })
})

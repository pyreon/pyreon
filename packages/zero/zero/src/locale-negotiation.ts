/**
 * Locale negotiation (#5086): the ONE implementation `zero dev` and the
 * production `createServer` both run, as a step of the shared request
 * pipeline (`createRequestPipeline`), configured from `zero({ i18n })` (which
 * reaches the server through `__ZERO_SERVER_CONFIG__`).
 *
 * It used to be a Vite `configureServer` middleware of the `i18nRouting()`
 * plugin, so it ran only under `vite dev`: the same app redirected a German
 * visitor from `/` to `/de/` in dev and served them the default-locale page in
 * production.
 *
 * What it does, for a GET/HEAD of the site root (`/` under `base`) when
 * `detectLocale` is on (the default):
 *
 * - picks the visitor's locale: the locale cookie (an explicit choice made in
 *   the switcher) over `Accept-Language` (what the OS is set to), a cookie
 *   naming no configured locale ignored;
 * - redirects (302) to `<base>/<locale>/` (query kept), unless that locale is
 *   served at the root itself: the default locale under
 *   `prefix-except-default`, which therefore cannot loop. Under `prefix` every
 *   locale is prefixed, so the root always redirects;
 * - redirects a prefetch too (speculation rules, `<link rel="prefetch">`; zero's
 *   own `<Link>` fetches no document): the browser
 *   follows the redirect with the same cookie and `Accept-Language`, and an
 *   un-redirected prefetch would be reused by the navigation.
 *
 * Every answer for the root varies by visitor, so none may be stored by a
 * shared cache under the URL alone (a CDN would pin the first visitor's
 * locale for everyone): the redirect is `private, no-store` with
 * `Vary: Accept-Language, Cookie`, and the root page served without a
 * redirect leaves the server with no shared-cache permission and the same
 * `Vary` (decided on the final response by `page-cache-control.ts`, so it
 * applies to an ISR HIT too and never reaches the ISR store: the in-process
 * cache sits AFTER this step, so it may keep the default page for the
 * visitors who are not redirected).
 *
 * Crawlers are not special-cased: a request with no cookie and no
 * `Accept-Language` (how most crawlers fetch) gets the default locale, which
 * under `prefix-except-default` means no redirect. Every locale stays
 * crawlable at its own prefixed URL, which hreflang links point to.
 */
import { _noteAppMiddleware } from '@pyreon/runtime-server/internal'
import type { Middleware } from '@pyreon/server'
import { matchLocale } from './i18n-locale-guards'
import type { I18nRoutingConfig } from './i18n-routing'
import { detectLocaleFromHeader } from './i18n-routing'
import { _markLocaleNegotiated, LOCALE_VARY } from './page-cache-control'
import { cookiePairs } from './utils/cookie-pairs'

export { LOCALE_VARY } from './page-cache-control'

/**
 * The locale a visitor at the root should be sent to, or `null` when the root
 * itself serves them (no redirect). Pure: the cookie header, the
 * `Accept-Language` header and the config decide.
 */
export function negotiateRootLocale(
  cookieHeader: string | null,
  acceptLanguage: string | null,
  config: I18nRoutingConfig,
): string | null {
  const fromCookie = matchLocale(parseCookies(cookieHeader)[config.cookieName ?? 'locale'], config.locales)
  const preferred = fromCookie ?? detectLocaleFromHeader(acceptLanguage, config.locales, config.defaultLocale)
  const strategy = config.strategy ?? 'prefix-except-default'

  return strategy === 'prefix' || preferred !== config.defaultLocale ? preferred : null
}

/**
 * The pipeline step for `i18n` (undefined when there is no i18n config, no
 * locale, or `detectLocale: false`). `prefix` is the route base without its
 * trailing slash (`''` at the domain root, `/app` under `base: '/app/'`).
 */
export function createLocaleMiddleware(i18n: I18nRoutingConfig | undefined, prefix: string): Middleware | undefined {
  if (!i18n || i18n.locales.length === 0 || i18n.detectLocale === false) return undefined

  return (ctx) => {
    const method = ctx.req.method
    if (method !== 'GET' && method !== 'HEAD') return undefined
    // The REQUEST's own URL, never `ctx.url`: an endpoint can present its
    // target page there (a data request for `/` is gated as `/`), and only a
    // document request for the root is negotiated.
    const url = new URL(ctx.req.url)
    if (url.pathname !== `${prefix}/` && !(prefix !== '' && url.pathname === prefix)) return undefined

    // A prefetch is negotiated too: it follows the same-origin redirect with
    // the same cookie and Accept-Language, and an un-redirected prefetch of
    // `/` would be reused by the navigation (the wrong locale for minutes).
    const headers = ctx.req.headers
    const target = negotiateRootLocale(headers.get('cookie'), headers.get('accept-language'), i18n)
    if (target !== null) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: `${prefix}/${target}/${url.search}`,
          Vary: LOCALE_VARY,
          'Cache-Control': 'private, no-store',
        },
      })
    }
    // Served here, to the visitors negotiation keeps at the root: no shared
    // cache may answer the root for anyone else (decided on the final
    // response, `page-cache-control.ts`).
    _markLocaleNegotiated(ctx.req)
    _noteAppMiddleware()

    return undefined
  }
}

/**
 * Cookie header → name/value record. Null-prototype: cookie NAMES are
 * client-controlled, so `__proto__` / `constructor` must be plain own
 * properties. Splits on the FIRST `=` (base64 values end in `=`); the
 * first cookie of a name wins, as in every other reader of a `Cookie` header,
 * except that an empty or undecodable value (no preference) is skipped and the
 * next cookie of that name counts.
 */
export function parseCookies(header: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  for (const [name, value] of cookiePairs(header)) {
    if (!name || !value || name in result) continue
    try {
      result[name] = decodeURIComponent(value)
    } catch {
      // A malformed escape (`%E0%A4%A`) is not a preference.
    }
  }

  return result
}

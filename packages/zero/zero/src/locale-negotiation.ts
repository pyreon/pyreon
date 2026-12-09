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
 * - never redirects a prefetch (`Sec-Purpose` / `Purpose: prefetch`): a
 *   speculative request must not decide a navigation.
 *
 * Every answer for the root varies by visitor, so none may be stored by a
 * shared cache under the URL alone (a CDN would pin the first visitor's
 * locale for everyone): the redirect is `private, no-store` with
 * `Vary: Accept-Language, Cookie`, and the root page served without a
 * redirect leaves the server with no shared-cache permission and the same
 * `Vary` (a response hook, so it applies to an ISR HIT too and never reaches
 * the ISR store: the in-process cache sits AFTER this step, so it may keep the
 * default page for the visitors who are not redirected).
 *
 * Crawlers are not special-cased: a request with no cookie and no
 * `Accept-Language` (how most crawlers fetch) gets the default locale, which
 * under `prefix-except-default` means no redirect. Every locale stays
 * crawlable at its own prefixed URL, which hreflang links point to.
 */
import { _privateHeaders } from '@pyreon/runtime-server/internal'
import type { Middleware } from '@pyreon/server'
import { matchLocale } from './i18n-locale-guards'
import type { I18nRoutingConfig } from './i18n-routing'
import { detectLocaleFromHeader } from './i18n-routing'
import { onResponse } from './response-hooks'

/** What the root answer varies by. */
export const LOCALE_VARY = 'Accept-Language, Cookie'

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
    const pathname = ctx.url.pathname
    if (pathname !== `${prefix}/` && !(prefix !== '' && pathname === prefix)) return undefined

    const headers = ctx.req.headers
    const purpose = `${headers.get('sec-purpose') ?? ''} ${headers.get('purpose') ?? ''}`.toLowerCase()
    const target = purpose.includes('prefetch') ? null : negotiateRootLocale(headers.get('cookie'), headers.get('accept-language'), i18n)
    if (target !== null) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: `${prefix}/${target}/${ctx.url.search}`,
          Vary: LOCALE_VARY,
          'Cache-Control': 'private, no-store',
        },
      })
    }
    // Served here, to the visitors negotiation keeps at the root: no shared
    // cache may answer the root for anyone else.
    onResponse(ctx, keepRootPrivate)

    return undefined
  }
}

/** The root page as it leaves the server: no shared-cache permission, varying by what negotiation read. */
function keepRootPrivate(response: Response): Response {
  const headers = new Headers(response.headers)
  _privateHeaders(headers, 'locale')
  const vary = headers.get('vary')
  const have = new Set((vary ?? '').split(',').map((t) => t.trim().toLowerCase()))
  const missing = LOCALE_VARY.split(', ').filter((name) => !have.has(name.toLowerCase()))
  if (missing.length > 0) headers.set('vary', vary ? `${vary}, ${missing.join(', ')}` : missing.join(', '))

  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * Cookie header → name/value record. Null-prototype: cookie NAMES are
 * client-controlled, so `__proto__` / `constructor` must be plain own
 * properties. Splits on the FIRST `=` (base64 values end in `=`); an
 * undecodable value is skipped rather than failing the request.
 */
export function parseCookies(header: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  if (!header) return result
  for (const pair of header.split(';')) {
    const trimmed = pair.trim()
    const idx = trimmed.indexOf('=')
    if (idx <= 0) continue
    const value = trimmed.slice(idx + 1)
    if (!value) continue
    try {
      result[trimmed.slice(0, idx)] = decodeURIComponent(value)
    } catch {
      // A malformed escape (`%E0%A4%A`) is not a preference.
    }
  }

  return result
}

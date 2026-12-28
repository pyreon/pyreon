/**
 * Who decides a page's `Cache-Control` (#5083): ONE function,
 * {@link decidePageCacheControl}, on the FINAL HTML response of a page
 * request, right before the handler scope's per-visitor exit
 * (`_privateResponse`, #5067), which still runs last.
 *
 * DEFAULT: every page is `private, no-cache` (unless the app set its own
 * header). The in-process ISR cache still stores and serves it: this label is
 * applied after the store decision, on the way out. When the request had a
 * `Cookie`, it also says `Vary: Cookie`: a browser shows the page it kept when
 * the visitor goes back, without asking, and only `Vary` makes it ask when
 * somebody else is signed in by then. A page with another `Cache-Control` of
 * its own says that itself.
 *
 * A shared cache (a CDN) sits IN FRONT of the gates: it answers later
 * visitors without running app or route middleware. The framework cannot
 * know what app-wide middleware decided per request (an IP list, an API key,
 * a geo or proxy header), so handing pages to shared caches is OPT-IN:
 * `isr: { sharedCache: {...} }`. Only then does the ISR cache record a
 * "grant" (a page it served fresh or stored, under a URL-derived key), and
 * only then is the answer `public, max-age=0, s-maxage=<time left>`, when
 * ALL also hold:
 *
 * - no route middleware ran and no `Cookie` / `Authorization` came with the
 *   request (`gateOrCredentialsDecided`, the predicate the OG image and
 *   server-island endpoints use too);
 * - the request is not per-visitor (`ctx.locals` carrying visitor data);
 * - the final response has no `Set-Cookie` and no `Vary` on `Cookie`,
 *   `Authorization` or `*`;
 * - the app set no `Cache-Control`, `CDN-Cache-Control` or
 *   `Surrogate-Control` of its own.
 *
 * The site root negotiated by `zero({ i18n })` is always private with
 * `Vary: Accept-Language, Cookie`. A page whose Content-Security-Policy names
 * a nonce is always private too, whatever the app set, because a nonce belongs
 * to one answer. Non-HTML responses (a feed, a stream) are left as they are.
 *
 * It is a response hook so it sees the final response: after the ISR cache
 * applied this request's middleware headers to a HIT, and at the OUTERMOST
 * entry, so a cache wrapped around `createServer` stores the render
 * unlabelled, and a background revalidation, whose hooks never run, stores it
 * unlabelled too.
 */
import { _privateHeaders, _requestPerVisitor, _sessionAnswer } from '@pyreon/runtime-server/internal'
import { mergeVary } from './answer-headers'
import { onResponse } from './response-hooks'
import { gateOrCredentialsDecided } from './shared-cache-gate'

/** `Cache-Control` of a page no shared cache may store. */
export const SERVER_RENDERED_CACHE_CONTROL = 'private, no-cache'

/** What the root locale negotiation varies by. */
export const LOCALE_VARY = 'Accept-Language, Cookie'

/** The label of a page no shared cache may store (see DEFAULT in the module comment). */
function labelPrivate(headers: Headers, req: Request): void {
  headers.set('cache-control', SERVER_RENDERED_CACHE_CONTROL)
  if (req.headers.has('cookie')) headers.set('vary', mergeVary(headers.get('vary'), 'Cookie'))
}

/** What a cache vouched for, per request. Seconds. */
export type SharedGrant = { maxAge: number; swr: number }

/** Registry-keyed so every bundled copy of zero shares them (the dev SSR graph, a server bundle). */
export function registry<T extends object>(key: string, make: () => T): T {
  const g = globalThis as unknown as Record<symbol, T | undefined>
  const sym = Symbol.for(key)

  return (g[sym] ??= make())
}

const grants = (): WeakMap<Request, SharedGrant> => registry('pyreon.zero.sharedGrant', () => new WeakMap())
const negotiated = (): WeakSet<Request> => registry('pyreon.zero.localeNegotiated', () => new WeakSet())

/** @internal The ISR cache / SPA shell vouches that `req`'s page is the same for everyone. */
export function _grantSharedCache(req: Request, grant: SharedGrant): void {
  grants().set(req, grant)
}

/** @internal The locale step answered `req` (the site root) from the visitor's cookie / `Accept-Language`. */
export function _markLocaleNegotiated(req: Request): void {
  negotiated().add(req)
}

export interface SharedWindowInput {
  /** The entry's revalidation window (s). */
  ttl: number
  /** The entry's age (s). */
  age: number
  /** Configured `isr.sharedCache.staleWhileRevalidate` (s). */
  swr: number
  /** `x-pyreon-island-expires` of the entry (epoch ms), when it signs server islands. */
  islandExpiresAt?: number
  /** When the entry was rendered (epoch ms). */
  storedAt?: number
  now?: number
}

/**
 * How long a CDN may keep the entry: what is left of its window (never a
 * fresh full window for an old entry, none for a stale one), and, when the
 * page signs server islands, at most until half their lifetime is gone (the
 * point where the ISR cache itself stops serving it): `s-maxage + swr` ends
 * there. `null` when nothing is left.
 */
export function sharedWindow(input: SharedWindowInput): { maxAge: number; swr: number } | null {
  // Clamped to [0, ttl]: a negative age (a store shared across instances whose clocks differ) never extends it.
  let maxAge = Math.min(Math.floor(input.ttl), Math.floor(input.ttl) - Math.floor(input.age))
  let swr = Math.max(0, Math.floor(input.swr))
  const { islandExpiresAt, storedAt } = input
  if (islandExpiresAt !== undefined && islandExpiresAt > 0 && storedAt !== undefined) {
    const now = input.now ?? Date.now()
    const budget = Math.floor((islandExpiresAt - now - (islandExpiresAt - storedAt) / 2) / 1000)
    maxAge = Math.min(maxAge, budget)
    swr = Math.min(swr, Math.max(0, budget - maxAge))
  }
  if (!(maxAge > 0)) return null

  return { maxAge, swr }
}

function variesPerVisitor(headers: Headers): boolean {
  const vary = headers.get('vary')
  if (vary === null) return false

  return vary
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .some((t) => t === 'cookie' || t === 'authorization' || t === '*')
}

/** The app said something to caches itself: browsers / any cache, or a CDN (RFC 9213 / vendor headers). */
function appDecided(headers: Headers): boolean {
  return headers.has('cache-control') || headers.has('cdn-cache-control') || headers.has('surrogate-control')
}

function isHtml(headers: Headers): boolean {
  const type = headers.get('content-type')

  return type !== null && type.trimStart().toLowerCase().startsWith('text/html')
}

let warnedSharedNonce = false

/** `cacheMiddleware` (or a page) shared a nonce-carrying page: say so once, in production too. */
function warnSharedNonce(control: string): void {
  if (warnedSharedNonce || !/\bpublic\b|\bs-maxage\b/i.test(control)) return
  warnedSharedNonce = true
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] A page with a CSP nonce asked a shared cache to keep it (Cache-Control: ${control}). A nonce protects ` +
      'only when each response has its own, so the page is sent `private`. For a page a CDN may keep, use a policy ' +
      'without a nonce: hashes (cspHashForInlineScript) or `zero({ security: { csp } })`.',
  )
}

/** @internal Test reset. */
export function _resetSharedNonceWarning(): void {
  warnedSharedNonce = false
}

/** Whether a policy (enforced or report-only) names a nonce. Shared with the ISR cache's own refusal. */
export function hasCspNonce(headers: Headers): boolean {
  return ['content-security-policy', 'content-security-policy-report-only'].some((name) =>
    headers.get(name)?.includes("'nonce-"),
  )
}

/**
 * The ONE decision (see the module comment). HTML only: a feed, a file or a
 * stream answered on a page path keeps what it had. Headers are set in
 * place, so a held body (an event stream) is never re-wrapped; a copy is
 * made only when they are immutable.
 */
export function decidePageCacheControl(res: Response, req: Request): Response {
  if (!isHtml(res.headers)) return res

  // First: an answer that used the session gets no default of a page.
  return withHeaders(_sessionAnswer(res), (headers) => {
    const label = headers.get('cache-control')
    // The renderer says the same of a page that read the request (`_privateHeaders`), before this runs.
    const isDefault = label === null || label === SERVER_RENDERED_CACHE_CONTROL
    if (negotiated().has(req)) {
      if (!headers.has('cache-control')) headers.set('cache-control', SERVER_RENDERED_CACHE_CONTROL)
      _privateHeaders(headers, 'locale')
      headers.set('vary', mergeVary(headers.get('vary'), LOCALE_VARY))

      return
    }
    if (hasCspNonce(headers)) {
      warnSharedNonce(label ?? '')
      if (isDefault) labelPrivate(headers, req)
      _privateHeaders(headers, null)

      return
    }
    if (label !== null) {
      if (isDefault) labelPrivate(headers, req)

      return
    }
    const grant = grants().get(req)
    const shareable =
      grant !== undefined &&
      !gateOrCredentialsDecided(req) &&
      !_requestPerVisitor() &&
      !headers.has('set-cookie') &&
      !variesPerVisitor(headers) &&
      !appDecided(headers)
    if (shareable) {
      const swr = grant.swr > 0 ? `, stale-while-revalidate=${grant.swr}` : ''
      headers.set('cache-control', `public, max-age=0, s-maxage=${grant.maxAge}${swr}`)
    } else {
      labelPrivate(headers, req)
    }
  })
}

/** Apply `change` to `res`'s headers in place, or to a copy when they are immutable (a `Response.redirect`, a proxied `fetch`). */
function withHeaders(res: Response, change: (headers: Headers) => void): Response {
  try {
    change(res.headers)

    return res
  } catch {
    const headers = new Headers(res.headers)
    change(headers)
    // The copy READS the original body through a pipe, which locks it: a held
    // body (`holdUntilBodyEnds`) is then neither cancelled by the hook runner
    // (it releases only an unread body it sees replaced) nor re-read, and its
    // request scope ends when the copy's body ends.
    const body = res.body === null ? null : res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>())

    return new Response(body, { status: res.status, statusText: res.statusText, headers })
  }
}

type RequestHandler = (req: Request) => Promise<Response>

const registered = (): WeakSet<Request> => registry('pyreon.zero.pageCacheDecision', () => new WeakSet())

/**
 * Register {@link decidePageCacheControl} as a response hook for `req` when
 * it is a page request (GET/HEAD, not an endpoint), once per request. It runs
 * on the final response at the outermost entry that claims the request's
 * hooks.
 */
function registerPageCacheDecision(req: Request, isEndpoint: (pathname: string) => boolean): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return
  const seen = registered()
  if (seen.has(req) || isEndpoint(new URL(req.url).pathname)) return
  seen.add(req)
  onResponse({ req }, (res) => decidePageCacheControl(res, req))
}

/** `handler` with {@link registerPageCacheDecision} for every request. */
export function withPageCacheControl(handler: RequestHandler, isEndpoint: (pathname: string) => boolean): RequestHandler {
  return (req) => {
    registerPageCacheDecision(req, isEndpoint)

    return handler(req)
  }
}

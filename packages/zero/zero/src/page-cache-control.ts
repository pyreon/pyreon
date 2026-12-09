/**
 * Who decides a page's `Cache-Control` (#5083): ONE function,
 * {@link decidePageCacheControl}, on the FINAL response of a page request,
 * right before the handler scope's per-visitor exit (`_privateResponse`,
 * #5067), which still runs last.
 *
 * A shared cache (a CDN, a reverse proxy) keys by URL (+ `Vary`). A page may
 * be shared only when nothing about the visitor can be in it, and the only
 * pages zero can vouch for are those its ISR cache serves to everyone. So the
 * answer is `public, max-age=0, s-maxage=<remaining>` only when ALL hold:
 *
 * 1. the ISR cache served the page fresh, or stored it, for THIS request (a
 *    "grant", recorded by the ISR handler; a STALE answer gets none);
 * 2. that cache's key is URL-derived (no `cacheKey` function: a CDN cannot
 *    keep apart what a key function keeps apart);
 * 3. the request carries no `Cookie` / `Authorization`: the headers its
 *    middleware added to the response cannot be proven visitor-independent;
 * 4. the request is not per-visitor (`ctx.locals` carrying visitor data);
 * 5. the final response has no `Set-Cookie` and no `Vary` on `Cookie`,
 *    `Authorization` or `*`;
 * 6. the app set no `Cache-Control` of its own (the app's header wins).
 *
 * Every other page response (SSR, a refused or per-visitor render, STALE, an
 * error, a 404, a middleware redirect) is `private, no-cache`. The SPA shell
 * (identical for everyone) is `no-cache` under the same conditions 3-6: it
 * names the deploy's hashed entry and has no validator, so a shared copy must
 * be revalidated rather than kept. The site root negotiated by
 * `zero({ i18n })` is always private with `Vary: Accept-Language, Cookie`.
 *
 * It is a response hook so it sees the final response: after the ISR cache
 * applied this request's middleware headers to a HIT, and at the OUTERMOST
 * entry, so a cache wrapped around `createServer` stores the render
 * unlabelled (a `private` set inside would make it refuse every page, a
 * `public` would lift its credential guard), and a background revalidation,
 * whose hooks never run, stores it unlabelled too.
 */
import { _privateHeaders, _requestPerVisitor } from '@pyreon/runtime-server/internal'
import { onResponse } from './response-hooks'

/** `Cache-Control` of a page no shared cache may store. */
export const SERVER_RENDERED_CACHE_CONTROL = 'private, no-cache'

/** What the root locale negotiation varies by. */
export const LOCALE_VARY = 'Accept-Language, Cookie'

/** What a cache vouched for, per request. Seconds. */
export type SharedGrant = { kind: 'isr'; maxAge: number; swr: number } | { kind: 'shell' }

/** Registry-keyed so every bundled copy of zero shares them (the dev SSR graph, a server bundle). */
function registry<T extends object>(key: string, make: () => T): T {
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
  /** Configured `sharedStaleWhileRevalidate` (s). */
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
  let maxAge = Math.floor(input.ttl) - Math.floor(input.age)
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

function hasCredentials(req: Request): boolean {
  return req.headers.has('cookie') || req.headers.has('authorization')
}

function variesPerVisitor(res: Response): boolean {
  const vary = res.headers.get('vary')
  if (vary === null) return false

  return vary
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .some((t) => t === 'cookie' || t === 'authorization' || t === '*')
}

/** The ONE decision (see the module comment). Returns `res` (headers set in place) or a copy when they are immutable. */
export function decidePageCacheControl(res: Response, req: Request): Response {
  const headers = new Headers(res.headers)
  if (negotiated().has(req)) {
    _privateHeaders(headers, 'locale')
    const have = new Set((headers.get('vary') ?? '').split(',').map((t) => t.trim().toLowerCase()))
    const missing = LOCALE_VARY.split(', ').filter((name) => !have.has(name.toLowerCase()))
    const vary = headers.get('vary')
    if (missing.length > 0) headers.set('vary', vary ? `${vary}, ${missing.join(', ')}` : missing.join(', '))

    return withHeaders(res, headers)
  }
  if (headers.has('cache-control')) return res
  const grant = grants().get(req)
  const shareable =
    grant !== undefined &&
    !hasCredentials(req) &&
    !_requestPerVisitor() &&
    !headers.has('set-cookie') &&
    !variesPerVisitor(res)
  if (shareable && grant.kind === 'isr') {
    const swr = grant.swr > 0 ? `, stale-while-revalidate=${grant.swr}` : ''
    headers.set('cache-control', `public, max-age=0, s-maxage=${grant.maxAge}${swr}`)
  } else if (shareable) {
    headers.set('cache-control', 'no-cache')
  } else {
    headers.set('cache-control', SERVER_RENDERED_CACHE_CONTROL)
  }

  return withHeaders(res, headers)
}

function withHeaders(res: Response, headers: Headers): Response {
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

type RequestHandler = (req: Request) => Promise<Response>

const registered = (): WeakSet<Request> => registry('pyreon.zero.pageCacheDecision', () => new WeakSet())

/**
 * Register {@link decidePageCacheControl} as a response hook for `req` when
 * it is a page request (GET/HEAD, not an endpoint), once per request. It runs
 * on the final response at the outermost entry that claims the request's
 * hooks. `createServer` calls it from its handler AND from its cache front, so
 * an outer `createISRHandler(createServer(...))` answering a HIT (which never
 * calls the server) is decided too.
 */
export function registerPageCacheDecision(req: Request, isEndpoint: (pathname: string) => boolean): void {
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

/**
 * The ONE predicate every zero response that may grant a SHARED cache (a CDN)
 * permission asks first: the OG image endpoint, server-island fragments and
 * ISR pages (`page-cache-control.ts`).
 *
 * A shared cache sits IN FRONT of the origin's gates: it answers later
 * visitors without running any middleware. So a response may be shared only
 * when nothing decided it for this requester: no route middleware ran for it
 * (an IP allow-list, a role check) and the request carried no credentials
 * (`Cookie` / `Authorization`, which a loader or a gate may have read). It
 * cannot see app-wide middleware that gates by anything else (an API-key
 * header, a geo or proxy header): that is why handing pages to shared caches
 * is opt-in (`isr.sharedCache`) and documented as such.
 */
import type { Middleware } from '@pyreon/server'

/**
 * `ctx.locals` flag the route-middleware dispatcher (`pipeline.ts`) sets when
 * any route middleware matched the request's routing path — for the OG
 * endpoint and a fragment, the target page's.
 * @internal
 */
export const ROUTE_MIDDLEWARE_RAN = 'zero:routeMiddlewareRan'

function gatedRequests(): WeakSet<Request> {
  const g = globalThis as unknown as Record<symbol, WeakSet<Request> | undefined>
  const key = Symbol.for('pyreon.zero.routeMiddlewareRan')

  return (g[key] ??= new WeakSet())
}

/** @internal The dispatcher ran route middleware for `ctx` (sets the locals flag AND marks the request). */
export function _markRouteMiddlewareRan(ctx: { req: Request; locals: Record<string, unknown> }): void {
  ctx.locals[ROUTE_MIDDLEWARE_RAN] = true
  gatedRequests().add(ctx.req)
}

/**
 * Whether a shared cache must NOT be given `req`'s response: route middleware
 * ran for it (flag in `locals`, or the request's mark when only the Request
 * is at hand), or it carries `Cookie` / `Authorization`.
 */
export function gateOrCredentialsDecided(req: Request, locals?: Record<string, unknown>): boolean {
  return (
    locals?.[ROUTE_MIDDLEWARE_RAN] === true ||
    gatedRequests().has(req) ||
    req.headers.has('cookie') ||
    req.headers.has('authorization')
  )
}

/** The `[Pyreon]` text of the shared-cache + app-wide middleware warning (also used by the build). */
export function sharedCacheMiddlewareWarning(): string {
  return (
    '[Pyreon] isr.sharedCache is on and the app has app-wide middleware. A CDN copy of an ISR page is served ' +
    'WITHOUT running middleware, and zero cannot see what app-wide middleware decided (an IP allow-list, an ' +
    'API-key or geo header, an A/B or geo redirect). Check every app-wide middleware: if it gates or personalises ' +
    'a page by anything other than Cookie/Authorization, have it set Cache-Control (e.g. private, no-cache) on ' +
    'those responses, or turn sharedCache off.'
  )
}

const HEADER_ONLY: unique symbol = Symbol.for('pyreon.zero.headerOnlyMiddleware') as never

/**
 * A zero middleware that only ADDS response headers that are the same for
 * every request (`securityHeaders()`, `varyEncoding()`): it never answers,
 * never reads the request to decide anything, so it cannot be a gate. The
 * brand is set by the factory itself; a name proves nothing.
 */
export type HeaderOnlyMiddleware = Middleware & { readonly [HEADER_ONLY]: true }

/**
 * Non-enumerable: `Object.assign(myGate, securityHeaders())` or a spread does
 * not carry the brand onto someone else's function.
 */
const brand = (mw: Middleware, name: symbol): Middleware => Object.defineProperty(mw, name, { value: true, enumerable: false })

/** @internal Brand `mw` as header-only (only zero's own factories call this). */
export const _headerOnly = (mw: Middleware): HeaderOnlyMiddleware => brand(mw, HEADER_ONLY) as HeaderOnlyMiddleware

/** Whether `mw` carries the header-only brand. */
export function isHeaderOnlyMiddleware(mw: Middleware): mw is HeaderOnlyMiddleware {
  return (mw as Partial<HeaderOnlyMiddleware>)[HEADER_ONLY] === true
}

const DOES_NOT_PROTECT = Symbol.for('pyreon.zero.doesNotProtect')

/**
 * @internal Brand `mw` as one an app is no less protected without: a log line,
 * a smaller answer, a cross-origin permission the browser then refuses. Not
 * for `securityHeaders()`, whose headers nothing else sets. Only zero's own
 * factories call this.
 */
export const _doesNotProtect = <M extends Middleware>(mw: M): M => brand(mw, DOES_NOT_PROTECT) as M

/** Whether `mw` carries that brand. */
export function doesNotProtect(mw: Middleware): boolean {
  return (mw as { [DOES_NOT_PROTECT]?: true })[DOES_NOT_PROTECT] === true
}

const APP_MIDDLEWARE: unique symbol = Symbol.for('pyreon.zero.appMiddleware') as never

/** @internal Record on a cache front the app-wide middleware its entry runs (read by an outer `createISRHandler`). */
export function _tagAppMiddleware<F extends object>(front: F, middleware: readonly Middleware[]): F {
  return Object.assign(front, { [APP_MIDDLEWARE]: middleware })
}

/** @internal The app-wide middleware a cache front's entry runs, when the entry recorded it. */
export function _appMiddlewareOf(front: object | undefined): readonly Middleware[] {
  return (front as { [APP_MIDDLEWARE]?: readonly Middleware[] } | undefined)?.[APP_MIDDLEWARE] ?? []
}

const ROUTE_REVALIDATE: unique symbol = Symbol.for('pyreon.zero.routeRevalidate') as never

/** A route's own revalidation window for a URL (`undefined`: the cache's own `revalidate` applies). */
export type RouteRevalidateResolver = (url: URL) => number | false | undefined

/**
 * @internal Record on a cache front how its entry resolves a route's own
 * `export const revalidate`, so an outer `createISRHandler(createServer(...))`
 * honours it exactly as `mode: 'isr'` does.
 */
export function _tagRouteRevalidate<F extends object>(front: F, resolve: RouteRevalidateResolver | undefined): F {
  return resolve === undefined ? front : Object.assign(front, { [ROUTE_REVALIDATE]: resolve })
}

/** @internal The route-revalidate resolver a cache front's entry recorded, if any. */
export function _routeRevalidateOf(front: object | undefined): RouteRevalidateResolver | undefined {
  return (front as { [ROUTE_REVALIDATE]?: RouteRevalidateResolver } | undefined)?.[ROUTE_REVALIDATE]
}

let warnedSharedCacheMiddleware = false

/**
 * `isr.sharedCache` lets a CDN answer without running middleware. Route
 * middleware and credentials are seen per request; app-wide middleware that
 * gates by anything else is not. Warn (once per process, in production too:
 * a live configuration risk) when sharing is on and app-wide middleware other
 * than zero's header-only ones runs. Called by `createServer` (its own
 * `isr.sharedCache`) and by `createISRHandler` (its `sharedCache`, with the
 * wrapped entry's middleware).
 */
export function warnSharedCacheWithAppMiddleware(sharedCache: boolean, middleware: readonly Middleware[]): void {
  if (warnedSharedCacheMiddleware || !sharedCache) return
  if (!middleware.some((mw) => !isHeaderOnlyMiddleware(mw))) return
  warnedSharedCacheMiddleware = true
  // oxlint-disable-next-line no-console
  console.warn(sharedCacheMiddlewareWarning())
}

/** @internal Test reset. */
export function _resetSharedCacheMiddlewareWarning(): void {
  warnedSharedCacheMiddleware = false
}

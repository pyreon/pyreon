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

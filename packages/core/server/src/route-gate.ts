import type { ResolvedRoute, RouteRecord, Router } from '@pyreon/router'
import { _markPerVisitor } from '@pyreon/runtime-server/internal'

/**
 * Whether a route decides on each navigation who may see it: it has a guard
 * (`beforeEnter`, zero's `guard` export) or route `middleware`. As in the
 * router, an empty list, `null` and `false` decide nothing.
 */
export function hasRouteGate(record: RouteRecord): boolean {
  return [record.beforeEnter, record.middleware].some((gate) => (Array.isArray(gate) ? gate.length > 0 : Boolean(gate)))
}

/**
 * Mark the request per-visitor when the page at the router's path is behind a
 * {@link hasRouteGate} route. Called BEFORE the preload, so it covers whatever
 * comes out of it (the page, a redirect, a not-found page): the answer is for
 * this request only, and no cache stores or shares it.
 */
export function markGatedPage(router: Router): void {
  const atPath = (router as unknown as { _routeAtPath?: () => ResolvedRoute })._routeAtPath?.()
  if (atPath?.matched.some(hasRouteGate)) _markPerVisitor()
}

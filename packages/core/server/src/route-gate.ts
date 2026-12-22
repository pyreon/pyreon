import type { RouteRecord } from '@pyreon/router'

/**
 * Whether a route decides on each navigation who may see it: it has a guard
 * (`beforeEnter`, zero's `guard` export) or route `middleware`. An empty list
 * decides nothing. A page behind such a route is the answer to ONE request:
 * it is rendered for every request and never stored or shared (`renderPage`
 * and `createHandler` mark the request per-visitor, zero's ISR skips its
 * cache for the path).
 */
export function hasRouteGate(record: RouteRecord): boolean {
  return [record.beforeEnter, record.middleware].some((gate) => (Array.isArray(gate) ? gate.length > 0 : gate !== undefined))
}

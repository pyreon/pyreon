import type { ResolvedRoute, RouteRecord, Router } from '@pyreon/router'
import { _privateHeaders, _requestFallbackStatus, _requestShowedFallback } from '@pyreon/runtime-server/internal'
import { routeChainApproved } from './transfer-script'

/** What the navigation to a page came to (see {@link navigationAnswer}). */
export interface NavigationAnswer {
  readonly status: 200 | 403 | 404
  /**
   * A guard or route middleware decided it: the page it refused, or the
   * not-found page of its `notFound()`. An answer for this visitor and this
   * moment, so nobody stores it.
   */
  readonly denied: boolean
}

/**
 * What the navigation to a page came to, once `preloadRoute` is done and
 * before anything renders. The one place that decides it, for string and
 * stream mode, dev and the static build.
 *
 * - `403`, denied: a guard or route middleware refused the page (`false`).
 * - `404`, denied: it threw `notFound()`, and the app's not-found page above
 *   it renders (#5114).
 * - `404`: no route has the address, with or without a not-found page to show
 *   for it, or a loader answered `notFound()`.
 * - `200`: the page. Also every address of an app without routes, whose `App`
 *   does not ask the router.
 *
 * A redirect, an error and a guard's `notFound()` without a page to show for
 * it end the preload: they never get here.
 */
export function navigationAnswer(router: Router): NavigationAnswer {
  if (!routeChainApproved(router)) return { status: 403, denied: true }
  const { matched, isNotFound } = router.currentRoute() as ResolvedRoute
  const { routes, _guardNotFound } = router as unknown as { routes: readonly RouteRecord[]; _guardNotFound?: object | undefined }
  const missing = isNotFound === true || (matched.length === 0 && routes.length > 0)

  return { status: missing ? 404 : 200, denied: _guardNotFound !== undefined }
}

/**
 * The page's status once it rendered: that of its navigation, raised by a
 * boundary that showed its fallback and asks for one (a route's error page 500,
 * a `NotFoundBoundary` 404).
 */
export function pageStatus(navigation: number): number {
  const fallback = _requestFallbackStatus()

  return fallback !== undefined && fallback > navigation ? fallback : navigation
}

/**
 * Whether everything on the page rendered and the visitor gets it as a normal
 * answer: status 200, and no boundary showed its fallback, failed or timed
 * out. Ask once the render is done. What a component read before it failed, or
 * a loader fetched before it answered `notFound()`, is not on the page, so
 * query data goes out only with a whole page (`TransferPage.complete`).
 */
export function pageRenderedWhole(navigation: number): boolean {
  return pageStatus(navigation) === 200 && !_requestShowedFallback()
}

/** `headers` for a page, `no-store` when it is one a guard decided ({@link NavigationAnswer}). */
export function pageHeaders(headers: Headers, denied: boolean): Headers {
  if (!denied) return headers
  const own = new Headers(headers)
  _privateHeaders(own, null, true)

  return own
}

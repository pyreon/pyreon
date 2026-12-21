import type { ResolvedRoute, RouteRecord, RouterInstance } from './types'

/**
 * Store a loader result together with the loader key it was loaded FOR.
 *
 * A navigation writes the next page's data before the route switches (and,
 * under a View Transition, the switch waits for the transition callback). A
 * reader keyed only on "the record at this depth" would see that data on the
 * page still on screen. RouterView's data cell accepts a stored value only when
 * its key matches the key of the route it is showing (#4814).
 */
export function setLoaderData(
  router: RouterInstance,
  record: RouteRecord,
  route: Pick<ResolvedRoute, 'params' | 'query'>,
  value: unknown,
): void {
  router._loaderData.set(record, value)
  router._loaderDataKeys.set(record, router._loaderKeyOf(record, route))
}

/**
 * Whether a prefetch or preload of `route` may store `record`'s data (#5261).
 * The store holds what the router shows: a record on screen keeps the data it
 * shows (a sibling `/items/2` shares the record of `/items/1`), and the other
 * page's data stays in the loader cache, where its navigation finds it. A
 * record not on screen is stored, so a host that preloads a path renders it.
 */
export function mayStorePrefetched(
  router: RouterInstance,
  record: RouteRecord,
  route: Pick<ResolvedRoute, 'params' | 'query'>,
): boolean {
  const shown = router.currentRoute()

  return !shown.matched.includes(record) || router._loaderKeyOf(record, route) === router._loaderKeyOf(record, shown)
}

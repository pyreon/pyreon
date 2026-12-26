import { _jsxPath } from '@pyreon/core/internal'
import type { ResolvedRoute, RouteRecord, RouterInstance } from './types'

// What a record's loader came to is told by the two maps, never by the value (#5408):
//
//   in `_loaderData`            it loaded, also when it returned nothing
//   only in `_loaderDataKeys`   it failed
//   in neither                  it has not answered yet

/** Whether `record` has a loader. */
export const hasLoader = (record: RouteRecord): boolean => !!(record.loader || record.serverLoader || record.hasServerLoader)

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
  route: Pick<ResolvedRoute, 'path' | 'params' | 'query'>,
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
  route: Pick<ResolvedRoute, 'path' | 'params' | 'query'>,
): boolean {
  const shown = router.currentRoute()

  return !shown.matched.includes(record) || router._loaderKeyOf(record, route) === router._loaderKeyOf(record, shown)
}

/**
 * Development: `route`'s loader returned JSX, and the data is about to be sent
 * to the browser as JSON. Names the route and the field: in the browser the
 * object is plain data again, and nothing there knows where it came from.
 */
export function warnJsxLoaderData(route: string, data: unknown): void {
  if (process.env.NODE_ENV !== 'production') {
    const at = _jsxPath(data)
    if (at === undefined) return
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon Router] The loader of "${route}" returned JSX${at && ` at "${at}" (and possibly other places)`}. Loader data reaches the browser as JSON, ` +
        'which cannot carry JSX, so it does not render there. Return the data and create the JSX where you render it.',
    )
  }
}

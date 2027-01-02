import { _jsxPath } from '@pyreon/core/internal'
import { untrack } from '@pyreon/reactivity'
import type { LoaderAnswer, ResolvedRoute, RouteRecord, RouterInstance } from './types'

// What a record's loader came to is told by the two maps, never by the value (#5408):
//
//   in `_loaderData`            it loaded, also when it returned nothing
//   only in `_loaderDataKeys`   it failed
//   in neither                  it has not answered yet

/** Whether `record` has a loader. */
export const hasLoader = (record: RouteRecord): boolean => !!(record.loader || record.serverLoader || record.hasServerLoader)

/** Whether a loader of the page at the path has not answered. */
export const lacksData = (router: RouterInstance): boolean =>
  (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false &&
  untrack(router._routeAtPath).matched.some((record) => hasLoader(record) && !router._loaderDataKeys.has(record))

/**
 * Keep what the loader of `record` came to, together with the loader key it was
 * loaded FOR: RouterView's data cell accepts a stored value only when its key
 * matches the key of the route it is showing (#4814).
 *
 * A navigation has the answers of its loaders to itself (`_loaded`) until it
 * commits: the page on screen keeps its own data as long as it is on screen,
 * and for good when the navigation ends without a commit.
 */
export function setLoaderData(
  router: RouterInstance,
  record: RouteRecord,
  route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | '_loaded'>,
  value: unknown,
  hasFailed = false,
): void {
  const answer = { key: router._loaderKeyOf(record, route), value, hasFailed }
  if (route._loaded) route._loaded.set(record, answer)
  else storeAnswer(router, record, answer)
}

/** Put an answer where the views read it. */
export function storeAnswer(router: RouterInstance, record: RouteRecord, { key, value, hasFailed }: LoaderAnswer): void {
  router._loaderDataKeys.set(record, key)
  if (hasFailed) router._loaderData.delete(record)
  else router._loaderData.set(record, value)
}

export type LoaderView = 'page' | 'error' | undefined

/**
 * What a route shows for what its loader came to (#5408): its page, or its
 * `errorComponent` when the loader failed. `undefined`: it has not answered
 * for `route`, so what is on screen stays.
 */
export function viewOf(router: RouterInstance, rec: RouteRecord, route: ResolvedRoute): LoaderView {
  const key = router._loaderDataKeys.get(rec)
  if (key === undefined || key !== router._loaderKeyOf(rec, route)) return undefined

  return router._loaderData.has(rec) || !rec.errorComponent ? 'page' : 'error'
}

/** Whether `record` shows an error in the place of its page, because its code or its data did not come. */
export const showsError = (router: RouterInstance, record: RouteRecord, route: ResolvedRoute): boolean =>
  router._erroredChunks.has(record) || viewOf(router, record, route) === 'error'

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

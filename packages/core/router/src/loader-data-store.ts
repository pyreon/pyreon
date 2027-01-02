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
 *
 * Everything else (a prefetch, a preload, a refresh whose page has left
 * meanwhile) never takes the data of the page on screen away (#5261): a sibling
 * `/items/2` shares the record of `/items/1`. Its data is in the loader cache,
 * where its navigation finds it. For a record that is not on screen it is
 * stored, so a host that preloads a path renders it.
 */
export function setLoaderData(
  router: RouterInstance,
  record: RouteRecord,
  route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search' | '_loaded' | '_since'>,
  value: unknown,
  hasFailed = false,
): void {
  const answer = { key: router._loaderKeyOf(record, route), value, hasFailed, since: route._since }
  if (route._loaded) return void route._loaded.set(record, answer)
  const shown = router.currentRoute()
  if (!shown.matched.includes(record) || answer.key === router._loaderKeyOf(record, shown)) storeAnswer(router, record, answer)
}

/** Put an answer where the views read it. Not one for the same address whose load started before the one of what is there. */
export function storeAnswer(router: RouterInstance, record: RouteRecord, { key, value, hasFailed, since }: LoaderAnswer): void {
  if (router._loaderDataKeys.get(record) === key && since! < router._loaderDataSince.get(record)!) return
  router._loaderDataSince.set(record, since)
  router._loaderDataKeys.set(record, key)
  if (hasFailed) router._loaderData.delete(record)
  else router._loaderData.set(record, value)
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

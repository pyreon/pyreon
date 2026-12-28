/** Which page file serves a concrete URL path, for the steps after a prerender. */
import { resolveRoute, type RouteRecord } from '@pyreon/router'

/** The fields of a `FileRoute` that say whether it is a page, and where. */
interface PageLike {
  urlPath: string
  isLayout: boolean
  isError: boolean
  isLoading: boolean
  isNotFound: boolean
}

/**
 * Find the page that serves a path. Several patterns can match (`/docs` and
 * `/docs/:slug*`), and which one wins is the router's rule, so the router
 * decides: it resolves the path against one flat record per page.
 */
export function createPageFinder<T extends PageLike>(routes: readonly T[]): (path: string) => T | undefined {
  const pages = new Map<RouteRecord, T>()
  for (const route of routes) {
    if (route.isLayout || route.isError || route.isLoading || route.isNotFound) continue
    pages.set({ path: route.urlPath, component: () => null }, route)
  }
  const records = [...pages.keys()]

  return (path) => {
    const page = resolveRoute(path, records).matched.at(-1)

    return page && pages.get(page)
  }
}

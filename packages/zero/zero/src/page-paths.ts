/** Which page file serves a concrete URL path, for the steps after a prerender. */

/** The fields of a `FileRoute` that say whether it is a page, and where. */
interface PageLike {
  urlPath: string
  isLayout: boolean
  isError: boolean
  isLoading: boolean
  isNotFound: boolean
}

/** Split a urlPath into segments (filter blanks). */
const segmentsOf = (urlPath: string): string[] => urlPath.split('/').filter((segment) => segment.length > 0)

/**
 * A predicate for the concrete paths a page's urlPath pattern matches
 * (`/about`, `/posts/:id`, `/blog/:slug*`). Mirrors the router's `:param`
 * (one segment) and `:param*` (zero or more).
 */
function patternMatcher(urlPath: string): (path: string) => boolean {
  if (!/[:*]/.test(urlPath)) return (path) => path === urlPath
  // `:name*` has to be replaced before `:name`.
  const regex = urlPath
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\/:[A-Za-z_$][\w$-]*\*/g, '(?:/.*)?')
    .replace(/:[A-Za-z_$][\w$-]*/g, '[^/]+')
  const pattern = new RegExp(`^${regex}$`)

  return (path) => pattern.test(path)
}

/**
 * Find the page that serves a path. Several patterns can match
 * (`/blog/special` and `/blog/:slug*`): as in the router, the one with the
 * most static segments wins, then the one with the most segments.
 */
export function createPageFinder<T extends PageLike>(routes: readonly T[]): (path: string) => T | undefined {
  const pages = routes
    .filter((route) => !route.isLayout && !route.isError && !route.isLoading && !route.isNotFound)
    .map((route) => {
      const segments = segmentsOf(route.urlPath)

      return {
        route,
        matches: patternMatcher(route.urlPath),
        fixed: segments.filter((segment) => !/[:*]/.test(segment)).length,
        length: segments.length,
      }
    })
    .sort((a, b) => b.fixed - a.fixed || b.length - a.length)

  return (path) => pages.find((page) => page.matches(path))?.route
}

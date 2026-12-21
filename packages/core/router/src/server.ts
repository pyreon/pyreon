/**
 * `@pyreon/router/server` — server-only router helpers. Nothing here ships to
 * a browser: a host that renders pages or answers data requests imports it.
 */
import type { GuardNotFoundPages, ResolvedRoute } from './types'

/**
 * The not-found page for a route whose GUARD (`beforeEnter`, route middleware
 * or a global `beforeEach`) threw `notFound()` (#5114), as the path it is
 * looked up for: the browser looks it up for the same path (the loader-data
 * blob carries it), so it hydrates the same chain without carrying this
 * selection. `step` is the function that threw: its record is the denier (a
 * global guard sits above every record; the shallowest record wins when the
 * same function guards several).
 *
 * The page is the one a loader's `notFound()` renders (the deepest
 * `notFoundComponent`, inside its layouts; catch-all routes are not chosen),
 * looked up for the path of the deepest layout ABOVE the denier that gives a
 * chain made only of layouts above the denier, then for `/`. Nothing of the
 * denied route renders and none of its meta or loaders apply.
 *
 * `null` (the host answers a bare 404) when no such path exists: the app has
 * no not-found page above the denier, or a layout at the same path that is
 * not above it (a pathless group that denies and has its own
 * `notFoundComponent`) shadows it.
 *
 * `pageAt(path)` is the not-found route the browser renders for `path`. In
 * its chain every record but the last is a layout (it has children) or the
 * synthetic default chrome around a layout-less page's not-found page (it
 * has none); the last is the synthetic leaf rendering the page.
 */
function guardNotFoundPath(
  route: ResolvedRoute,
  step: unknown,
  pageAt: (path: string) => ResolvedRoute,
): string | null {
  const at = route.matched.findIndex((r) => [r.beforeEnter, r.middleware].flat().includes(step as never))
  const above = route.matched.slice(0, Math.max(at, 0))
  // Each layout's full path, as the not-found lookup keys it.
  const paths: string[] = []
  let parent = ''
  for (const r of above) {
    parent = r.path.startsWith('/') ? r.path : `${parent}/${r.path}`.replace(/\/+/g, '/')
    paths.unshift(parent)
  }
  for (const path of [...paths, '/']) {
    const chain = pageAt(path).matched
    if (chain.length > 0 && chain.slice(0, -1).every((r) => !r.children || above.includes(r))) return path
  }

  return null
}

/**
 * The router's `guardNotFound` option for a server render or data request:
 * a guard's or route middleware's `notFound()` renders the app's own
 * not-found page (status 404) inside the layouts above the record that denied
 * it, instead of a bare 404. `@pyreon/server` and `@pyreon/zero` pass it; a
 * host that creates its own server router passes it too:
 *
 * @example
 * import { guardNotFoundPages } from '@pyreon/router/server'
 * const router = createRouter({ routes, url, guardNotFound: guardNotFoundPages() })
 */
export function guardNotFoundPages(): GuardNotFoundPages {
  return guardNotFoundPath
}

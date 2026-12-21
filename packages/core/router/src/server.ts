/**
 * `@pyreon/router/server` — server-only router helpers. Nothing here ships to
 * a browser: a host that renders pages or answers data requests imports it.
 */
import type { GuardNotFoundPages, ResolvedRoute, RouteRecord } from './types'

type FlatEntry = { readonly matchedChain: readonly RouteRecord[] }

const isCatchAll = (r: RouteRecord | undefined): boolean => r?.path === '(.*)' || r?.path === '*'

/**
 * The not-found page for a route whose GUARD (`beforeEnter`, route middleware
 * or a global `beforeEach`) threw `notFound()` (#5114). `step` is the function
 * that threw: its record is the denier (a global guard sits above every
 * record). Only records ABOVE the denier are candidates, so nothing of the
 * denied route renders and none of its meta applies:
 *
 * 1. the first catch-all (`(.*)`) in route-tree order (what an unmatched URL
 *    renders) whose layouts all sit above the denier: `[n]`, its position in
 *    `flat`;
 * 2. else the deepest `notFoundComponent` of the layouts above the denier,
 *    inside those layouts: `[~n]`, the layout's position;
 * 3. else the app's top-level `notFoundComponent` on its own: `[]`.
 *
 * `null` when the app has none of these: the host answers a bare 404. The
 * browser only decodes the answer (`resolveGuardNotFound`).
 */
function guardNotFoundChain(route: ResolvedRoute, step: unknown, flat: readonly FlatEntry[]): [] | [number] | null {
  const at = route.matched.findIndex((r) => [r.beforeEnter, r.middleware].flat().includes(step as never))
  const above = route.matched.slice(0, Math.max(at, 0))
  const under = (c: readonly RouteRecord[]): boolean => c.length - 1 <= above.length && c.slice(0, -1).every((r, i) => r === above[i])
  const catchAll = flat.findIndex((f) => isCatchAll(f.matchedChain.at(-1)) && under(f.matchedChain) && f.matchedChain.at(-1) !== route.matched[at])
  if (catchAll >= 0) return [catchAll]
  for (let d = above.length - 1; d >= 0; d--) {
    if (above[d]!.notFoundComponent) return [~flat.findIndex((f) => f.matchedChain.at(-1) === above[d])]
  }
  // A top-level record's entry is a chain of one.
  return flat.some((f) => f.matchedChain.length === 1 && f.matchedChain[0]!.notFoundComponent) ? [] : null
}

/**
 * The router's `guardNotFound` option for a server render or data request:
 * a guard's or route middleware's `notFound()` renders the app's own
 * not-found page (status 404) with the layouts above the record that denied
 * it, instead of a bare 404. `@pyreon/server` and `@pyreon/zero` pass it; a
 * host that creates its own server router passes it too:
 *
 * @example
 * import { guardNotFoundPages } from '@pyreon/router/server'
 * const router = createRouter({ routes, url, guardNotFound: guardNotFoundPages() })
 */
export function guardNotFoundPages(): GuardNotFoundPages {
  return guardNotFoundChain
}

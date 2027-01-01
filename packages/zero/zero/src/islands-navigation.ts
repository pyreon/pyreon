// ─── islands-navigation.ts ─────────────────────────────────────────────────
//
// Internal: the navigation guard an islands-only page installs: a route
// change becomes a full document load. Split out of the public entry
// `client.ts`, which imports from here, so these helpers are not public API;
// their unit tests reach them through `@pyreon/zero/internal`.

import { stringifyQuery, type ResolvedRoute } from '@pyreon/router'
import { _asDocument } from '@pyreon/router/internal'

/**
 * The navigation guard that sends a client-side navigation TO an islands-only
 * route (`meta.hydrate === 'islands'`) to the server as a full page load.
 * Exported for its unit test.
 * @internal
 */
export function islandsOnlyNavigation(base: string): (to: ResolvedRoute, from: ResolvedRoute) => string | false | undefined {
  return (to, from) => {
    if ((to.meta as { hydrate?: unknown }).hydrate !== 'islands') return undefined
    // The route the app is already on (a cold start re-running loaders for
    // the current URL) is rendered here, never reloaded: reloading it would
    // loop when a static host served this app's shell at that URL.
    if (to.path === from.path) return undefined

    return _asDocument(`${base}${to.path}${stringifyQuery(to.query as Record<string, string>)}${to.hash ? `#${to.hash}` : ''}`)
  }
}

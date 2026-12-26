/**
 * Shared between the route-module codegen (`fs-router.ts`) and the request
 * gate (`pipeline.ts`). Kept dependency-free so the server pipeline does not
 * import the build-time route scanner.
 */

/**
 * Symbol-keyed tag on every generated RECORD whose route file has route
 * middleware: a `_layout` that exports `middleware`, a page that exports
 * `middleware` or `action` (pages: in the server's routes module only). The
 * value is that file's gate id, the same id the generated route-middleware
 * entry carries (`RouteMiddlewareEntry.gate`).
 *
 * A URL pattern cannot say which record the router picks: it runs a layout's
 * loaders for a URL that matches NO page (the not-found chain
 * `[...ancestor layouts, <404 leaf>]`), serves `/it/admin` from
 * `it/admin.tsx` even when `it` is also a locale, and `/users/new` from
 * `users/new.tsx`, never `users/[id].tsx`. The request gate reads these tags
 * off the chain the router actually resolves, so a file's middleware runs
 * whenever its page or layout is served, and its `action` only then. A symbol
 * key survives the record spreads of locale expansion and is invisible to
 * `Object.keys` / JSON.
 */
export const ROUTE_GATE_TAG = 'pyreon.zero.routeGate'

/**
 * A short, stable id for a route file — not the path itself, which would
 * otherwise ship to the client inside the routes module. FNV-1a (32-bit) in
 * base 36; a collision only makes one gate also run another route file's
 * middleware, never fewer.
 */
export function routeGateId(filePath: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < filePath.length; i++) {
    h ^= filePath.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return `g${h.toString(36)}`
}

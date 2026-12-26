/**
 * PZ-11 — does `url` fall under one of the configured `server.proxy`
 * context keys? Mirrors Vite's own `doesProxyContextMatchUrl` semantics
 * exactly (vite/src/node/server/middlewares/proxy.ts): a context starting
 * with `^` is a RegExp tested against the URL; any other context is a
 * plain prefix match. Vite matches on `req.url` — the FULL url INCLUDING
 * the query string — so callers must pass `req.url`, not a stripped
 * pathname, or the guard and the downstream proxy middleware could
 * disagree on ownership.
 *
 * The one deliberate divergence: an invalid `^…` RegExp is treated as
 * non-matching instead of throwing — a throw here would 500 the request
 * from INSIDE zero's middleware, pointing the stack at the wrong owner
 * (the config error is the user's proxy key, which Vite's own middleware
 * will surface on its first matching request).
 */
export function matchesProxyContext(url: string, contexts: readonly string[]): boolean {
  for (const context of contexts) {
    if (context[0] === '^') {
      try {
        if (new RegExp(context).test(url)) return true
      } catch {
        // Invalid RegExp context — see JSDoc.
      }
    } else if (url.startsWith(context)) {
      return true
    }
  }

  return false
}

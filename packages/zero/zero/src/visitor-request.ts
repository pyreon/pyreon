// ─── visitor-request.ts ─────────────────────────────────────────────────────
//
// Internal. State zero keeps per visitor request is keyed by the `Request`
// object the middleware saw (`ctx.req`): the session (`getSession`), the
// verified preview mark (`isPreview`). Some requests a loader receives are
// not that object but one the framework BUILT for the same visitor:
//
//   - the data endpoint's page request (`/_pyreon/data`, #5143: the loader
//     sees the page's URL, as on a full page load);
//   - a form action's re-render GET (the page rendered with the action's
//     result).
//
// Each such Request is linked here, when the framework builds it, to the
// visitor's own request, and the per-visitor lookups resolve through
// `visitorRequest()` (#5173). One link, so a new lookup or a new derived
// request cannot miss the other half.
//
// Only framework code links, and only a Request it just built (never seen by
// app code before) to the `ctx.req` of the request it serves: nothing a
// visitor sends can create or redirect a link. A link is set once; a second
// link for the same Request is refused, so a link cannot be re-pointed.
//
// Weak: an entry goes with its derived Request. Registry-keyed on
// `globalThis` so every bundled copy of zero shares it (in dev the pipeline
// that builds the data request runs in the config graph, the session module
// in Vite's SSR graph).

const links = (): WeakMap<Request, Request> => {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, Request> | undefined>

  return (g[Symbol.for('pyreon.zero.visitorRequest')] ??= new WeakMap())
}

/**
 * @internal Link `derived` (a Request the framework just built for the
 * visitor of `from`) to that visitor's own request. Chains collapse: the link
 * always points at the request the middleware saw.
 */
export function _linkVisitorRequest(derived: Request, from: Request): void {
  const map = links()
  const root = map.get(from) ?? from
  if (derived === root || map.has(derived)) return
  map.set(derived, root)
}

/**
 * @internal The request the middleware saw for `req`'s visitor: `req` itself,
 * or the request a framework-built `req` was derived from. Per-visitor state
 * keyed by a Request is looked up under this.
 */
export function visitorRequest(req: Request): Request {
  return links().get(req) ?? req
}

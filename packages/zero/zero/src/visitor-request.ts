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
 * The other direction, strong: the visitor's request holds the ones built from
 * it. On Node the signal of a Request made with another's follows it only
 * while the new Request is alive, and a loader that waits for nothing but that
 * signal keeps nothing alive. The server holds the visitor's request until its
 * answer is out; an entry goes with it.
 */
const built = new WeakMap<Request, Request[]>()

/** The client's socket address, set on the Request by the node and bun adapters and `zero dev` (`remoteAddress()` in `@pyreon/server`). */
const REMOTE_ADDRESS: unique symbol = Symbol.for('pyreon.remoteAddress') as never

/**
 * @internal Carry what a runtime attached to `from` onto `derived`, a Request
 * the framework built from it: `new Request(url, init)` keeps none of it.
 * The list is every such property a deploy target gives a Request:
 *
 *   - `Symbol.for('pyreon.remoteAddress')`: the socket address (node, bun,
 *     `zero dev`), read with `remoteAddress(request)`;
 *   - `cf`: Cloudflare Workers' request metadata (country, colo, ASN, …).
 *
 * The other targets attach nothing to the Request (Deno's `remoteAddr`,
 * Netlify's and Vercel's context come as a separate argument). Without
 * this, a loader reading them got a value on a full page load and
 * `undefined` on a client navigation.
 */
export function _carryPlatformProperties(derived: Request, from: Request): void {
  const source = from as unknown as Record<PropertyKey, unknown>
  const target = derived as unknown as Record<PropertyKey, unknown>
  const remote = source[REMOTE_ADDRESS]
  if (remote !== undefined) target[REMOTE_ADDRESS] = remote
  const cf = source.cf
  if (cf !== undefined && target.cf === undefined) {
    Object.defineProperty(derived, 'cf', { value: cf, configurable: true, enumerable: false, writable: false })
  }
}

/**
 * @internal Link `derived` (a Request the framework just built for the
 * visitor of `from`) to that visitor's own request, and carry what the
 * runtime attached to it ({@link _carryPlatformProperties}). Chains collapse:
 * the link always points at the request the middleware saw.
 */
export function _linkVisitorRequest(derived: Request, from: Request): void {
  _carryPlatformProperties(derived, from)
  const map = links()
  const root = map.get(from) ?? from
  if (derived === root || map.has(derived)) return
  map.set(derived, root)
  const others = built.get(root)
  if (others === undefined) built.set(root, [derived])
  else others.push(derived)
}

/**
 * @internal The request the middleware saw for `req`'s visitor: `req` itself,
 * or the request a framework-built `req` was derived from. Per-visitor state
 * keyed by a Request is looked up under this.
 */
export function visitorRequest(req: Request): Request {
  return links().get(req) ?? req
}

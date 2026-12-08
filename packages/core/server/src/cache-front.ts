/**
 * How a cache wrapped AROUND a server entry runs the entry's middleware in
 * front of it (#5067, #5072). Server only.
 *
 * zero's `createISRHandler(handler)` caches what `handler` answers. When the
 * handler runs middleware itself (`createHandler`, zero's `createServer`), a
 * cache in front of it would decide before any middleware ran: a visitor
 * whose middleware puts data in `ctx.locals` could be served the shared
 * entry, and a HIT would carry the headers another visitor's middleware set.
 * So such an entry exposes its middleware phase as a {@link CacheFront}, and
 * the cache asks for it: the front runs the chain for every request that
 * reaches the cache, marks the request per-visitor when the page will receive
 * visitor data, and carries what the chain produced to the entry, which
 * restores it instead of running the chain again (middleware runs once per
 * request).
 */

type RequestHandler = (req: Request) => Promise<Response>

/** A server entry's middleware phase, run in front of a cache that wraps the entry. */
export interface CacheFront {
  /**
   * `cached` with the entry's middleware in front of it. Call it inside the
   * request's handler scope, and claim the response hooks outside it (the
   * hooks middleware registers then run on every response, a HIT's too). A
   * middleware answer is returned at once and never reaches `cached`; a
   * response `cached` serves without rendering (a HIT) gets THIS request's
   * middleware headers on top.
   */
  wrap(cached: RequestHandler): RequestHandler
  /** The names of the headers the middleware of `req` set (a cache stores a page without them). */
  middlewareHeaders(req: Request): ReadonlySet<string> | undefined
}

const CACHE_FRONT: unique symbol = Symbol.for('pyreon.server.cacheFront') as never

type FrontedHandler = RequestHandler & { [CACHE_FRONT]?: CacheFront }

/** @internal Expose `front` as the middleware phase of `handler`; returns `handler`. */
export function _setCacheFront<H extends RequestHandler>(handler: H, front: CacheFront): H {
  ;(handler as FrontedHandler)[CACHE_FRONT] = front

  return handler
}

/** @internal The middleware phase `handler` exposes, if any (see {@link CacheFront}). */
export function _cacheFront(handler: RequestHandler): CacheFront | undefined {
  return (handler as FrontedHandler)[CACHE_FRONT]
}

/** @internal The names of the headers in `headers`. */
export function _headerNames(headers: Headers): ReadonlySet<string> {
  const names = new Set<string>()
  headers.forEach((_v, k) => names.add(k))

  return names
}

/**
 * @internal Apply the headers middleware set for THIS request to a response
 * rendered for another one (a cache HIT). The stored content type wins
 * (middleware does not choose a page's type; the context starts with the
 * HTML default); `Set-Cookie` is replaced, never merged.
 */
export function _applyMiddlewareHeaders(res: Response, headers: Headers): Response {
  const out = new Headers(res.headers)
  let changed = false
  for (const [key, value] of headers) {
    if (key === 'content-type' || key === 'set-cookie') continue
    out.set(key, value)
    changed = true
  }
  const cookies = headers.getSetCookie()
  if (cookies.length > 0) {
    out.delete('set-cookie')
    for (const c of cookies) out.append('set-cookie', c)
    changed = true
  }
  if (!changed) return res

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out })
}

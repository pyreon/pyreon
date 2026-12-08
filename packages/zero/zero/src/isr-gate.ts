/**
 * Run the request pipeline BEFORE the ISR cache is consulted.
 *
 * `createISRHandler` wraps a whole page handler, and the page handler is where
 * the middleware ran — so a cache HIT returned without running any of it. A
 * page rendered for a request that app-wide or route middleware ADMITTED was
 * then served to every later request for the same key: an IP allow-list or a
 * geo gate never ran again under the default key, and under a custom
 * `cacheKey` function (the init warning's own suggestion) neither did a
 * cookie / Authorization gate. A cache must sit after the gates, never in
 * front of them.
 *
 * The split:
 *
 * - {@link PipelineGate.wrapCache} runs the middleware chain for every request
 *   that reaches the cache. A middleware `Response` answers immediately (never
 *   cached). Otherwise the request's middleware results (`ctx.locals`,
 *   `ctx.headers`) are carried to the render through a `WeakMap<Request>`, and
 *   the cache runs.
 * - {@link PipelineGate.pageMiddleware} is the page handler's ONLY middleware.
 *   For a carried request (a MISS, a preview bypass, a non-GET) it restores
 *   that state instead of running the chain again — middleware runs exactly
 *   once per request (rate limiters count once). For any other request it runs
 *   the chain itself: the endpoint paths routed around the cache, and the
 *   cache's own background REVALIDATION, which re-renders on behalf of the
 *   original requester (`createISRHandler` forwards their headers and socket
 *   address) and so passes the same gates that requester passed.
 * - A HIT / STALE / coalesced response was rendered for someone else: this
 *   request's middleware headers are applied on top of it, so security
 *   headers, cookies and per-request headers set by middleware reach it too.
 */
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _localsCarryVisitorData } from '@pyreon/server/internal'
import { _holdEventStream, _markPerVisitor } from '@pyreon/runtime-server/internal'
import { recordResponseError } from './response-hooks'

/**
 * The NAMES of the headers the app and route middleware set for a request,
 * recorded when its chain finished (in front of the cache, or in the page
 * handler). Names, not the live object: the render adds headers to the same
 * object afterwards (a server-island signature's expiry), and those are the
 * page's. Weak: an entry lives as long as its `Request`.
 */
const _middlewareHeaders = new WeakMap<Request, ReadonlySet<string>>()

function headerNames(headers: Headers): ReadonlySet<string> {
  const names = new Set<string>()
  headers.forEach((_v, k) => names.add(k))
  return names
}

/**
 * `res`'s headers as ISR stores them (and shares them with coalesced
 * requests). Behind the gate (`gated`): WITHOUT the ones the middleware of
 * `req` set (#5012 review H4). Without a gate in front, every header (nothing
 * would put the middleware's back on a cached response).
 * Those belong to that visitor (`x-user: alice`, a rate-limit counter); the
 * gate applies each later request's own middleware headers on top of a
 * cached response. The content type stays (the page's).
 */
export function storedHeaders(res: Response, req: Request, gated: boolean): Record<string, string> {
  const own = gated ? _middlewareHeaders.get(req) : undefined
  const out: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    if (own !== undefined && k !== 'content-type' && own.has(k)) return
    out[k] = v
  })

  return out
}

type RequestHandler = (req: Request) => Promise<Response>

interface CarriedState {
  locals: Record<string, unknown>
  headers: Headers
  /** Set when the page handler rendered with this state (a MISS). */
  rendered: boolean
}

export interface PipelineGate {
  /** The page handler's only middleware — restore the carried state, or run the chain. */
  pageMiddleware: Middleware
  /** Put the middleware chain in front of a cache wrapping a `pageMiddleware` handler. */
  wrapCache(cached: RequestHandler): RequestHandler
}

/** Log line + body match `@pyreon/server`'s `createHandler` for a throwing middleware. */
function middlewareFailed(path: string, err: unknown): Response {
  // oxlint-disable-next-line no-console
  console.error(`[Pyreon] Middleware failed for ${path}:`, err)
  return new Response('Internal Server Error', {
    status: 500,
    headers: { 'Content-Type': 'text/plain' },
  })
}

/**
 * Apply the headers middleware set for THIS request to a response rendered
 * for another one. The stored content type wins (middleware does not choose a
 * page's type; the context starts with the HTML default).
 */
function applyMiddlewareHeaders(res: Response, headers: Headers): Response {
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

export function createPipelineGate(middleware: readonly Middleware[]): PipelineGate {
  const carried = new WeakMap<Request, CarriedState>()

  const pageMiddleware: Middleware = async (ctx) => {
    const state = carried.get(ctx.req)
    if (state) {
      state.rendered = true
      // The SAME objects the chain populated: the render reads exactly what
      // one middleware pass produced.
      ctx.locals = state.locals
      ctx.headers = state.headers
      return
    }
    for (const mw of middleware) {
      const result = await mw(ctx)
      if (result instanceof Response) return result
    }
    _middlewareHeaders.set(ctx.req, headerNames(ctx.headers))
  }

  const wrapCache = (cached: RequestHandler): RequestHandler => async (req) => {
    const url = new URL(req.url)
    const ctx: MiddlewareContext = {
      req,
      url,
      path: url.pathname + url.search,
      headers: new Headers({ 'Content-Type': 'text/html; charset=utf-8' }),
      locals: {},
      islandLocals: {},
    }
    try {
      for (const mw of middleware) {
        const result = await mw(ctx)
        if (result instanceof Response) return _holdEventStream(result, req)
      }
      // The page will receive visitor data through `ctx.locals`: mark the
      // request now, so the cache neither serves it a shared entry nor stores
      // or shares its render (the same rule `provideRequestLocals` applies).
      // Inside the try: a throwing getter answers 500 with its `[Pyreon]` error.
      if (_localsCarryVisitorData(ctx.locals)) _markPerVisitor()
    } catch (err) {
      recordResponseError(req, err)
      return middlewareFailed(ctx.path, err)
    }
    _middlewareHeaders.set(req, headerNames(ctx.headers))
    const state: CarriedState = { locals: ctx.locals, headers: ctx.headers, rendered: false }
    carried.set(req, state)
    const res = await cached(req)
    return state.rendered ? res : applyMiddlewareHeaders(res, ctx.headers)
  }

  return { pageMiddleware, wrapCache }
}

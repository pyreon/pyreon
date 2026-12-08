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
 * - {@link PipelineGate.wrap} runs the middleware chain for every request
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
 *
 * The gate is also `createServer`'s {@link CacheFront}: an outer
 * `createISRHandler(createServer(...))` runs it in front of its cache the
 * same way (#5072).
 */
import type { Middleware, MiddlewareContext, ServerErrorHandler } from '@pyreon/server'
import type { CacheFront } from '@pyreon/server/internal'
import { _applyMiddlewareHeaders, _callOnError, _headerNames, _localsCarryVisitorData, _newLocals } from '@pyreon/server/internal'
import { _holdEventStream, _markPerVisitor } from '@pyreon/runtime-server/internal'
import { recordResponseError } from './response-hooks'

/**
 * `res`'s headers as ISR stores them (and shares them with coalesced
 * requests). With a front (`front`, the middleware phase in front of the
 * cache): WITHOUT the ones the middleware of `req` set (#5012 review H4) —
 * those belong to that visitor (`x-user: alice`, a rate-limit counter), and
 * the front applies each later request's own on top of a cached response.
 * Names, recorded when the chain finished: the render adds headers to the
 * same object afterwards (a server-island signature's expiry), and those are
 * the page's. Without a front, every header (nothing would put the
 * middleware's back on a cached response). The content type stays (the
 * page's).
 */
export function storedHeaders(res: Response, req: Request, front: CacheFront | undefined): Record<string, string> {
  const own = front?.middlewareHeaders(req)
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

/** zero's middleware phase as a {@link CacheFront}, shared by every page handler of one `createServer`. */
export interface PipelineGate extends CacheFront {
  /** The page handler's only middleware — restore the carried state, or run the chain. */
  pageMiddleware: Middleware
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

export function createPipelineGate(middleware: readonly Middleware[], onError?: ServerErrorHandler): PipelineGate {
  const carried = new WeakMap<Request, CarriedState>()
  const middlewareHeaders = new WeakMap<Request, ReadonlySet<string>>()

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
    middlewareHeaders.set(ctx.req, _headerNames(ctx.headers))
  }

  const wrap = (cached: RequestHandler): RequestHandler => async (req) => {
    // An outer front of this gate (`createISRHandler(createServer(...))`)
    // already ran the chain for this request and applies its headers.
    if (carried.has(req)) return cached(req)
    const url = new URL(req.url)
    const ctx: MiddlewareContext = {
      req,
      url,
      path: url.pathname + url.search,
      headers: new Headers({ 'Content-Type': 'text/html; charset=utf-8' }),
      locals: _newLocals(),
      islandLocals: {},
      // As `createHandler` sets it: a reported error reaches the hooks and `onError`.
      reportError: (err, phase) => {
        recordResponseError(req, err, true)
        _callOnError(onError, err, req, phase)
      },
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
      const res = middlewareFailed(ctx.path, err)
      _callOnError(onError, err, req, 'middleware')

      return res
    }
    middlewareHeaders.set(req, _headerNames(ctx.headers))
    const state: CarriedState = { locals: ctx.locals, headers: ctx.headers, rendered: false }
    carried.set(req, state)
    const res = await cached(req)
    return state.rendered ? res : _applyMiddlewareHeaders(res, ctx.headers)
  }

  return { pageMiddleware, wrap, middlewareHeaders: (req) => middlewareHeaders.get(req) }
}

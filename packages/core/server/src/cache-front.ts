/**
 * How a page cache runs a server entry's middleware in front of itself (#5067,
 * #5072). Server only.
 *
 * zero's `createISRHandler(handler)` caches what `handler` answers. When the
 * handler runs middleware itself (`createHandler`), a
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
import type { RouteRecord } from '@pyreon/router'
import { _contextOfRequest, _holdEventStream, _markPerVisitor, _noteReported } from '@pyreon/runtime-server/internal'
import { _localsCarryVisitorData, _newLocals } from './locals'
import type { Middleware, MiddlewareContext, ServerErrorHandler, ServerErrorInfo } from './middleware'
import { _isRefusedAnswer, _logRefusedAnswer, _noteRefusedAnswer } from './middleware-answer'
import { _withRequestCookies } from './request-cookies'
import { recordResponseError } from './response-hooks'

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
  /**
   * The pages of the entry: what a cache needs to know which of them an address
   * gets. Stated by every front: one that lost them would store pages under
   * another key than the one they are looked up by. `undefined`: it has none.
   */
  readonly pages: { readonly routes: RouteRecord[]; readonly base: string } | undefined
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

/**
 * @internal Call `onError` without letting it change the response. The hook
 * must never turn one failed request into a second failure (or an unhandled
 * rejection that exits a Node server), so a throw or a rejection is caught
 * and logged. Not awaited on the response path: a slow error shipper must
 * not delay the 500.
 */
export function _callOnError(
  onError: ServerErrorHandler | undefined,
  err: unknown,
  info: ServerErrorInfo,
): void {
  _noteReported(err)
  if (!onError) return
  const report = (hookErr: unknown): void => {
    // oxlint-disable-next-line no-console
    console.error('[Pyreon] The onError hook itself failed:', hookErr)
  }
  try {
    const result = onError(err, info)
    if (result && typeof (result as Promise<void>).then === 'function') {
      ;(result as Promise<void>).then(undefined, report)
    }
  } catch (hookErr) {
    report(hookErr)
  }
}

/** A server entry's middleware phase: a {@link CacheFront} that has no pages yet, plus what the entry itself runs. */
export interface MiddlewareFront extends Omit<CacheFront, 'pages'> {
  /**
   * The entry's own middleware phase for `req`: what a front carried for it
   * (the entry then counts as having rendered), else one run of the chain.
   * The populated context, or the answer (a middleware's, or a 500).
   */
  enter(req: Request): Promise<MiddlewareContext | Response>
}

/**
 * @internal The ONE middleware phase of a server entry (`createHandler`,
 * zero's pipeline gate): runs `middleware` once per request, either in front
 * of a cache (`wrap`) or in the entry (`enter`), which restores what the
 * front carried instead of running it again.
 */
export function _createMiddlewareFront(
  middleware: readonly Middleware[],
  onError: ServerErrorHandler | undefined,
): MiddlewareFront {
  const carried = new WeakMap<Request, { ctx: MiddlewareContext; rendered: boolean }>()
  const names = new WeakMap<Request, ReadonlySet<string>>()
  // Every Request middleware puts in `ctx.req` lives as long as the visitor's:
  // on Node each one's signal follows the one before it only while both are
  // alive, so a client that left is reported through all of them.
  const replacements = new WeakMap<Request, Request[]>()

  /**
   * One run of the chain: the populated context, or the answer. In front of
   * a cache, the request is also marked per-visitor when its page will
   * receive visitor data, inside the same try (a throwing getter answers 500).
   */
  async function run(req: Request, inFront: boolean): Promise<MiddlewareContext | Response> {
    const url = new URL(req.url)
    let current = req
    const ctx: MiddlewareContext = {
      get req() {
        return current
      },
      set req(next) {
        const all = replacements.get(req)
        if (all === undefined) replacements.set(req, [next])
        else all.push(next)
        current = next
      },
      url,
      path: url.pathname + url.search,
      headers: new Headers({ 'Content-Type': 'text/html; charset=utf-8' }),
      locals: _newLocals(),
      islandLocals: {},
      // Also without an `onError`: a response hook (a request logger) sees a
      // reported error, marked as reported, on a request that still succeeded.
      reportError: (err, phase) => {
        recordResponseError(req, err, true)
        _callOnError(onError, err, { request: req, phase })
      },
    }
    _contextOfRequest(ctx)
    // A throwing middleware (an API route calling `req.json()` on a bad body)
    // must cost ONE request a 500, not take the process down.
    try {
      for (const mw of middleware) {
        const result = await mw(ctx)
        // The cookies earlier middleware set go out with it (#5176).
        if (result instanceof Response) return _withRequestCookies(_holdEventStream(result, req), ctx.headers)
      }
      if (inFront && _localsCarryVisitorData(ctx.locals)) _markPerVisitor()
    } catch (err) {
      if (_isRefusedAnswer(err)) {
        _noteRefusedAnswer(req, err)
        _logRefusedAnswer(err)
      } else {
        // oxlint-disable-next-line no-console
        console.error('[Pyreon] Middleware failed for %s:', ctx.path, err)
      }
      recordResponseError(req, err)
      _callOnError(onError, err, { request: req, phase: 'middleware' })

      const failed = new Response('Internal Server Error', { status: 500, headers: { 'Content-Type': 'text/plain' } })

      return _withRequestCookies(failed, ctx.headers)
    }
    names.set(req, _headerNames(ctx.headers))

    return ctx
  }

  return {
    wrap: (cached) => async (req) => {
      const ctx = await run(req, true)
      if (ctx instanceof Response) return ctx
      const state = { ctx, rendered: false }
      carried.set(req, state)
      try {
        const res = await cached(req)

        return state.rendered ? res : _applyMiddlewareHeaders(res, ctx.headers)
      } finally {
        // Only for this pass: the same Request handled again (a retry) runs
        // the chain again.
        carried.delete(req)
      }
    },
    middlewareHeaders: (req) => names.get(req),
    enter(req) {
      const state = carried.get(req)
      if (state !== undefined) {
        state.rendered = true

        return Promise.resolve(state.ctx)
      }

      return run(req, false)
    },
  }
}

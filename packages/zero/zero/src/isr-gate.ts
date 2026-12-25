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
 *   once per request (rate limiters count once). For any other request, the
 *   endpoint paths routed around the cache, it runs the chain itself.
 * - The cache's own background REVALIDATION goes through the same `wrap`
 *   ({@link backgroundFront}): it re-renders on behalf of the original
 *   requester (their headers and socket address) and so passes the same gates
 *   that requester passed.
 * - A HIT / STALE / coalesced response was rendered for someone else: this
 *   request's middleware headers are applied on top of it, so security
 *   headers, cookies and per-request headers set by middleware reach it too.
 */
import type { Middleware, ServerErrorHandler } from '@pyreon/server'
import type { CacheFront } from '@pyreon/server/internal'
import { _withHandlerScope } from '@pyreon/runtime-server/internal'
import { _bringsOwnPageGates, _createMiddlewareFront } from '@pyreon/server/internal'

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
    // A cookie is never stored (`isCacheable` refuses a response with one).
    if (k === 'set-cookie') return
    if (own !== undefined && k !== 'content-type' && own.has(k)) return
    out[k] = v
  })

  return out
}

/**
 * A background render runs the middleware of the app where a visitor's request
 * runs it: in front of the cache, before the render. `null` when it answers
 * itself (a rate limit, a gate): that says nothing about the page, so the
 * stored one stays.
 */
export function backgroundFront(front: CacheFront | undefined): <T>(req: Request, render: () => Promise<T>) => Promise<T | null> {
  // One line in the log per status, so at most as many as there are statuses.
  const refusedWith = new Set<number>()

  return async <T>(req: Request, render: () => Promise<T>): Promise<T | null> => {
    if (front === undefined) return render()
    let page: T | null = null
    let isLetIn = false
    const answer = await _withHandlerScope(front.wrap(async () => {
      isLetIn = true
      // Middleware that took longer than a render may: nobody waits for the page.
      if (!req.signal.aborted) page = await render()

      return new Response(null)
    }))(req)
    if (!isLetIn) {
      answer.body?.cancel().catch(() => {})
      if (!refusedWith.has(answer.status)) {
        refusedWith.add(answer.status)
        // oxlint-disable-next-line no-console
        console.warn(`[Pyreon ISR] The middleware answered ${answer.status} to the background render of ${new URL(req.url).pathname}, so the stored page stays. By default that request has the headers of the visitor who found the page old; \`isr.revalidateRequest\` makes another one.`)
      }
    }

    return page
  }
}

const REDIRECTS = [301, 302, 303, 307, 308]

/**
 * The answer of a render says that the page is gone: its loader answered
 * `notFound()` or `redirect()`, or no route has the address any more. A server
 * error says nothing about the page. Nor does a redirect that no page handler
 * had a part in (`isOfHandler`): the function in `createISRHandler()` may send
 * this one visitor elsewhere (to a sign-in or a maintenance page).
 */
export function saysGone({ status }: Response, isOfHandler: boolean): boolean {
  return status === 404 || status === 410 || (isOfHandler && REDIRECTS.includes(status))
}

/** zero's middleware phase as a {@link CacheFront}, shared by every page handler of one `createServer`. */
export interface PipelineGate extends CacheFront {
  /** The page handler's only middleware — restore the carried state, or run the chain. */
  pageMiddleware: Middleware
}

/**
 * The gate: `@pyreon/server`'s one middleware front over zero's chain, plus
 * the page handlers' only middleware, which hands them what the front
 * produced for the request (carried, or one run of the chain).
 */
export function createPipelineGate(
  middleware: readonly Middleware[],
  onError: ServerErrorHandler | undefined,
  pages: CacheFront['pages'],
): PipelineGate {
  const front = _createMiddlewareFront(middleware, onError)
  const pageMiddleware = _bringsOwnPageGates(async (ctx) => {
    const ran = await front.enter(ctx.req)
    if (ran instanceof Response) return ran
    // The SAME objects the chain populated: the render reads exactly what one
    // middleware pass produced.
    ctx.locals = ran.locals
    ctx.islandLocals = ran.islandLocals
    ctx.headers = ran.headers
  })

  return { wrap: front.wrap, middlewareHeaders: front.middlewareHeaders, pages, pageMiddleware }
}

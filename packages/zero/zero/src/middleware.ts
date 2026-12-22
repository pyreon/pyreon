import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _readMiddlewareAnswer } from '@pyreon/server/internal'

// Middleware can run for more than one URL of a request; this one runs once.
export { oncePerRequest } from '@pyreon/server'

// ─── Middleware composition ─────────────────────────────────────────────────
//
// Chains multiple middleware functions into a single middleware.
// Each middleware runs in order. If any returns a Response, the chain
// short-circuits and that Response is returned. If all return void,
// the composed middleware returns void (continues to rendering).

/**
 * Compose multiple middleware into a single middleware function.
 * Middleware runs sequentially — if any returns a Response, the chain stops.
 *
 * @example
 * import { compose } from "@pyreon/zero/middleware"
 * import { corsMiddleware } from "@pyreon/zero/cors"
 * import { rateLimitMiddleware } from "@pyreon/zero/rate-limit"
 *
 * const combined = compose(
 *   corsMiddleware({ origin: "*" }),
 *   rateLimitMiddleware({ max: 100 }),
 *   cacheMiddleware(),
 * )
 */
export function compose(...middlewares: Middleware[]): Middleware {
  return async (ctx: MiddlewareContext) => {
    for (const mw of middlewares) {
      const result = _readMiddlewareAnswer(await mw(ctx), mw)
      if (result !== undefined) return result
    }
  }
}

// ─── Shared request context ─────────────────────────────────────────────────
//
// A context bag middleware share without coupling, kept OUT of `ctx.locals`:
// every locals key reaches the page and makes it per-visitor (#5012), and
// this bag is middleware-only. Keyed by the Request (the ISR gate and the
// page handler build different contexts for one request). Weak: collected
// with the request.

const _zeroCtx = new WeakMap<Request, Record<string, unknown>>()

/**
 * Get the shared Zero context from a middleware context. Creates one if it
 * doesn't exist. Middleware can use this to pass data to downstream
 * middleware; the page never sees it (use `ctx.locals` for that).
 *
 * @example
 * const authMiddleware: Middleware = (ctx) => {
 *   const zctx = getContext(ctx)
 *   zctx.userId = "user_123"
 * }
 *
 * const loggingMiddleware: Middleware = (ctx) => {
 *   const zctx = getContext(ctx)
 *   console.log("User:", zctx.userId)
 * }
 */
export function getContext(ctx: MiddlewareContext): Record<string, unknown> {
  let zctx = _zeroCtx.get(ctx.req)
  if (!zctx) {
    zctx = {}
    _zeroCtx.set(ctx.req, zctx)
  }

  return zctx
}

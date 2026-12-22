import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _onEveryAnswer } from './answer-headers'
import { matchGlob } from './cache-glob'
import type { HeaderOnlyMiddleware } from './shared-cache-gate'
import { _doesNotProtect, _headerOnly } from './shared-cache-gate'

export type { HeaderOnlyMiddleware } from './shared-cache-gate'

// ─── Cache control middleware ───────────────────────────────────────────────
//
// A page's `Cache-Control` comes from its render mode (`page-cache-control.ts`,
// #5083): an ISR page is shared-cacheable for its revalidation window, every
// other server-rendered page is `private, no-cache`. Static assets never reach
// the server entry: the deploy adapters serve them with an immutable policy
// for `<base><assetsDir>/` (`adapters/cache-headers.ts`). What is left for this
// middleware is the one thing neither knows: an explicit per-path override.
//
// It used to stamp every page `no-cache` by default (`pages: 0`), which the
// ISR cache reads as "do not store", so the scaffold's entry turned ISR off;
// its immutable branch matched `name.<hex>.js`, a file name Vite never emits,
// and could not run anyway because asset requests are answered before any
// middleware.

export interface CacheConfig {
  /**
   * `Cache-Control` per URL pattern, first match wins. A matching request's
   * response gets exactly this value; anything else keeps the render-mode
   * policy. A rule is an explicit choice: one that sends `private`,
   * `no-store` or `no-cache` to an ISR page also stops the ISR cache from
   * storing it.
   */
  rules?: CacheRule[]
}

/** Options removed in 0.57 (see the module comment); passing one warns. */
const REMOVED_OPTIONS = ['pages', 'immutable', 'static', 'staleWhileRevalidate'] as const

export interface CacheRule {
  /** URL pattern to match (glob-style, `*` matches anything including `/`). e.g. "/blog/*" */
  match: string
  /** Cache-Control header value. */
  control: string
}

/**
 * Set `Cache-Control` for the paths `config.rules` names. Pages it does not
 * name keep the policy of their render mode.
 *
 * @example
 * import { cacheMiddleware } from "@pyreon/zero/cache"
 *
 * export default createServer({
 *   routes,
 *   middleware: [
 *     cacheMiddleware({
 *       rules: [{ match: "/docs/*", control: "public, max-age=0, s-maxage=300" }],
 *     }),
 *   ],
 * })
 */
export function cacheMiddleware(config: CacheConfig = {}): Middleware {
  const rules = config.rules ?? []
  const removed = REMOVED_OPTIONS.filter((key) => key in config)
  if (removed.length > 0) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] cacheMiddleware: ${removed.join(', ')} no longer exist and are ignored. Pages are now ` +
        '`private, no-cache` by default (ISR still caches them in process; letting a CDN keep them is the opt-in ' +
        '`isr.sharedCache`) and the deploy adapter caches static assets. Remove them; for a per-path override ' +
        'use `rules`.',
    )
  }

  return (ctx: MiddlewareContext) => {
    const path = ctx.url.pathname
    for (const rule of rules) {
      if (matchGlob(rule.match, path)) {
        ctx.headers.set('Cache-Control', rule.control)
        return
      }
    }
  }
}

const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['X-XSS-Protection', '1; mode=block'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
]

/**
 * Security headers middleware.
 * Adds common security headers to every answer: a rendered page, zero's own
 * endpoints and an API route's own Response (a header the answer sets itself
 * wins).
 */
export function securityHeaders(): HeaderOnlyMiddleware {
  return _headerOnly((ctx: MiddlewareContext) => {
    const add = new Headers()
    for (const [name, value] of SECURITY_HEADERS) {
      ctx.headers.set(name, value)
      add.set(name, value)
    }
    _onEveryAnswer(ctx, add)
  })
}

/**
 * Compression detection middleware.
 * Sets `Vary: Accept-Encoding` on every answer (a page, an API route's own
 * Response) so caches can serve compressed variants.
 * Actual compression is handled by the runtime (Bun/Node) or reverse proxy.
 */
export function varyEncoding(): HeaderOnlyMiddleware {
  const mw = _headerOnly((ctx: MiddlewareContext) => {
    const existing = ctx.headers.get('Vary')
    if (!existing?.includes('Accept-Encoding')) {
      ctx.headers.set('Vary', existing ? `${existing}, Accept-Encoding` : 'Accept-Encoding')
    }
    _onEveryAnswer(ctx, new Headers({ Vary: 'Accept-Encoding' }))
  })

  return _doesNotProtect(mw)
}

import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _onEveryAnswer } from './answer-headers'
import { _doesNotProtect } from './shared-cache-gate'

// ─── CORS middleware ────────────────────────────────────────────────────────

export interface CorsConfig {
  /** Allowed origins. Use `"*"` for any origin. Default: `"*"` */
  origin?: string | string[] | ((origin: string) => boolean)
  /** Allowed HTTP methods. Default: `["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]` */
  methods?: string[]
  /** Allowed request headers. Default: `["Content-Type", "Authorization"]` */
  allowedHeaders?: string[]
  /** Headers exposed to the client. Default: `[]` */
  exposedHeaders?: string[]
  /** Allow credentials (cookies, auth headers). Default: `false` */
  credentials?: boolean
  /** Preflight cache duration in seconds. Default: `86400` (24 hours) */
  maxAge?: number
}

const DEFAULT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
const DEFAULT_HEADERS = ['Content-Type', 'Authorization']

/**
 * CORS middleware — handles preflight requests and sets the Access-Control
 * headers on EVERY answer to the request: a rendered page, zero's own
 * endpoints, and an API route's own Response (its 2xx, 4xx, redirects and the
 * 500 of a throwing handler). An answer that sets its own
 * `Access-Control-Allow-Origin` handles CORS itself and gets none of them.
 *
 * `credentials: true` needs an allow-list or a predicate for `origin`: with
 * `"*"` (the default) it throws, because answering any caller's origin with
 * credentials would let every site make requests with the visitor's cookies
 * (and browsers refuse a literal `*` with credentials). Whenever the answer
 * depends on the caller's `Origin` it carries `Vary: Origin`, so a shared
 * cache never hands one origin's answer to another.
 *
 * @example
 * import { corsMiddleware } from "@pyreon/zero/cors"
 *
 * corsMiddleware({ origin: "https://example.com", credentials: true })
 *
 * // Allow any origin
 * corsMiddleware({ origin: "*" })
 *
 * // Multiple origins
 * corsMiddleware({ origin: ["https://app.com", "https://admin.com"] })
 */
export function corsMiddleware(config: CorsConfig = {}): Middleware {
  const {
    origin = '*',
    methods = DEFAULT_METHODS,
    allowedHeaders = DEFAULT_HEADERS,
    exposedHeaders = [],
    credentials = false,
    maxAge = 86400,
  } = config
  if (credentials && origin === '*') {
    throw new Error(
      '[Pyreon] corsMiddleware({ credentials: true }) needs the origins it may answer: pass `origin` as an allow-list (["https://app.example.com"]) or a predicate ((origin) => boolean). With "*" (the default) any site could make credentialed requests with the visitor\'s cookies, and browsers refuse "*" with credentials.',
    )
  }

  return _doesNotProtect((ctx: MiddlewareContext) => {
    const requestOrigin = ctx.req.headers.get('origin') ?? ''
    const allowOrigin = resolveOrigin(origin, requestOrigin)
    // Every answer whose CORS headers depend on the caller's Origin (allowed
    // or not) varies by it.
    const answer = new Headers()
    if (origin !== '*') answer.set('Vary', 'Origin')

    if (allowOrigin !== null) {
      answer.set('Access-Control-Allow-Origin', allowOrigin)
      if (credentials) answer.set('Access-Control-Allow-Credentials', 'true')
      if (exposedHeaders.length > 0) answer.set('Access-Control-Expose-Headers', exposedHeaders.join(', '))

      // A rendered page and zero's own answers read `ctx.headers`.
      ctx.headers.set('Access-Control-Allow-Origin', allowOrigin)
      if (credentials) ctx.headers.set('Access-Control-Allow-Credentials', 'true')
      if (exposedHeaders.length > 0) ctx.headers.set('Access-Control-Expose-Headers', exposedHeaders.join(', '))
      if (allowOrigin !== '*') ctx.headers.append('Vary', 'Origin')
    }
    // Every other answer (an API route's own Response) gets them from here.
    _onEveryAnswer(ctx, answer, ownsCors)

    // Handle preflight
    if (allowOrigin !== null && ctx.req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': allowOrigin,
          'Access-Control-Allow-Methods': methods.join(', '),
          'Access-Control-Allow-Headers': allowedHeaders.join(', '),
          'Access-Control-Max-Age': String(maxAge),
          ...(credentials ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
          // It sets its own CORS headers, so the hook above leaves it alone.
          ...(answer.has('vary') ? { Vary: 'Origin' } : {}),
        },
      })
    }
  })
}

/** An answer that sets its own `Access-Control-Allow-Origin` handles CORS itself. */
function ownsCors(headers: Headers): boolean {
  return headers.has('access-control-allow-origin')
}

function resolveOrigin(config: CorsConfig['origin'], requestOrigin: string): string | null {
  if (config === '*') return '*'
  if (typeof config === 'string') {
    return config === requestOrigin ? config : null
  }
  if (typeof config === 'function') {
    return config(requestOrigin) ? requestOrigin : null
  }
  if (Array.isArray(config)) {
    return config.includes(requestOrigin) ? requestOrigin : null
  }
  return null
}

import type { MiddlewareContext } from '@pyreon/server'
import { _canCopyResponse, _copyResponse } from '@pyreon/server/internal'
import { onResponse } from './response-hooks'

// ─── answer-headers.ts ──────────────────────────────────────────────────────
//
// A header middleware (`corsMiddleware`, `securityHeaders`, the rate limiter)
// sets its headers on `ctx.headers`, which reaches what the FRAMEWORK builds:
// a rendered page and zero's own JSON answers (`frameworkAnswer`). An API
// route, a middleware that answers early, `Response.redirect()` or a proxied
// `fetch()` answers with a Response the app built, which `ctx.headers` never
// reaches, so a cross-origin caller of an API route got no CORS headers and
// the browser blocked it (#5179). These middlewares now also hand their
// headers to the request's FINAL response through a response hook, which runs
// on every answer: a page, an API route's (200, 4xx, a redirect), the 500 of a
// throwing handler, a stream, in `zero dev` as in production.

/**
 * `response` with `add`'s headers that it does not set itself (the answer's
 * own value always wins), and `add`'s `Vary` tokens merged into its own.
 * `response` itself when nothing changes; otherwise a COPY, body untouched,
 * never an edit in place: an app may answer every visitor with one
 * module-level Response (`const NO_CONTENT = new Response(null, { status: 204 })`),
 * and editing it would hand one visitor's CORS origin and rate-limit count to
 * the next. A protocol switch (`101`, a Cloudflare `webSocket` answer) and a
 * network error (`Response.error()`) cannot be rebuilt and pass through
 * untouched.
 *
 * @internal
 */
export function withAnswerHeaders(response: Response, add: Headers): Response {
  if (!_canCopyResponse(response)) return response
  let headers: Headers | undefined
  add.forEach((value, name) => {
    const current = (headers ?? response.headers).get(name)
    if (name !== 'vary' && current !== null) return
    const next = name === 'vary' ? mergeVary(current, value) : value
    if (next === current) return
    headers ??= new Headers(response.headers)
    headers.set(name, next)
  })

  return headers === undefined ? response : _copyResponse(response, headers)
}

/** @internal `existing` with the `Vary` tokens of `add` it lacks (case-insensitive); `*` stays `*`. */
export function mergeVary(existing: string | null, add: string): string {
  if (existing === null || existing.trim() === '') return add
  const tokens = existing.split(',').map((t) => t.trim()).filter((t) => t !== '')
  if (tokens.includes('*')) return existing
  const seen = new Set(tokens.map((t) => t.toLowerCase()))
  for (const token of add.split(',')) {
    const t = token.trim()
    if (t !== '' && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase())
      tokens.push(t)
    }
  }

  return tokens.join(', ')
}

/**
 * Give EVERY answer to `ctx`'s request the headers `add` holds (see the module
 * comment): through a response hook, so the request's final response gets
 * them whoever built it, unless it sets them itself. `skip` names a response
 * that gets none of them: one that takes care of the whole set itself (an API
 * route with its own CORS headers), or one the headers must not reach.
 *
 * @internal
 */
export function _onEveryAnswer(
  ctx: Pick<MiddlewareContext, 'req'>,
  add: Headers,
  skip?: (headers: Headers) => boolean,
): void {
  onResponse(ctx, (response) => (skip?.(response.headers) === true ? response : withAnswerHeaders(response, add)))
}

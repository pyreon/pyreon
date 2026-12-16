import type { MiddlewareContext } from '@pyreon/server'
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
 * own value always wins), and `add`'s `Vary` tokens merged into its own. The
 * same object when nothing changes or its headers are mutable; a copy, body
 * untouched, when they are immutable (`Response.redirect()`, a `fetch()`
 * response passed through).
 *
 * @internal
 */
export function withAnswerHeaders(response: Response, add: Headers): Response {
  const changes: Array<[string, string]> = []
  add.forEach((value, name) => {
    if (name === 'vary') {
      const merged = mergeVary(response.headers.get('vary'), value)
      if (merged !== response.headers.get('vary')) changes.push([name, merged])
    } else if (!response.headers.has(name)) {
      changes.push([name, value])
    }
  })
  if (changes.length === 0) return response
  try {
    for (const [name, value] of changes) response.headers.set(name, value)

    return response
  } catch {
    // Immutable headers: the first `set` threw, so nothing was changed.
    const headers = new Headers(response.headers)
    for (const [name, value] of changes) headers.set(name, value)

    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
}

/** `existing` with the `Vary` tokens of `add` it lacks (case-insensitive); `*` stays `*`. */
function mergeVary(existing: string | null, add: string): string {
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
 * them whoever built it, unless it sets them itself. `owns` names a response
 * that takes care of the whole set itself (an API route with its own CORS
 * headers): it then gets none of them.
 *
 * @internal
 */
export function _onEveryAnswer(
  ctx: Pick<MiddlewareContext, 'req'>,
  add: Headers,
  owns?: (headers: Headers) => boolean,
): void {
  onResponse(ctx, (response) => (owns?.(response.headers) === true ? response : withAnswerHeaders(response, add)))
}

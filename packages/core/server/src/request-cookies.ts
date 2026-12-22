/**
 * The cookies a request's middleware and loaders set (`ctx.headers`), on
 * whatever answers the request (#5176). Server only.
 *
 * A page the handler renders is built with `ctx.headers`, so it always
 * carried them. Every other answer did not: a middleware's own Response (a
 * gate's 302 or 401, an API route, a server action, a form action's 303),
 * and the handler's own answers (a loader's redirect, a failed render, a
 * guard's `notFound()`, the 405). A session a middleware rotated, or a login
 * loader wrote before `throw redirect()`, was then lost.
 *
 * Only `Set-Cookie` is carried onto a Response that something returned:
 * its other headers are its own, and nothing that apps return today changes
 * in any other way. zero's JSON answers to a framework caller (the data
 * endpoint, the action answer) carry the middleware's other headers too,
 * through their own envelope.
 *
 * Never carried (the Response is returned untouched):
 * - onto an answer that grants a shared cache permission itself (`public`,
 *   `s-maxage`, a CDN header such as `CDN-Cache-Control`): an OG image, a
 *   public API feed. A locale or A/B cookie must not turn the CDN off, and a
 *   cookie must never be stored with a shared answer. Such an answer never
 *   carries the request's cookies; its own `Set-Cookie` keeps today's rules.
 * - onto an answer that cannot be rebuilt: a protocol switch (`101`, or a
 *   Cloudflare `webSocket` answer) or a network error (`Response.error()`,
 *   status 0).
 *
 * The answer is COPIED, never edited in place: an app may return one
 * module-level Response to every visitor (a `const DENIED = new Response(…)`),
 * and editing it would hand one visitor's cookie to the next. The copy keeps
 * Cloudflare's `encodeBody`.
 */
import { _carryHeldBody, _isSharedCacheHeader, _markPerVisitor } from '@pyreon/runtime-server/internal'

const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t'

/**
 * `text` without the spaces and tabs around it: all a browser strips from a
 * name, an attribute or a value (RFC 6265 §5.2). `trim()` strips more, so it
 * would give two cookies the browser keeps apart one identity and lose one.
 */
function stripBlanks(text: string): string {
  let start = 0
  let end = text.length
  while (isBlank(text[start])) start++
  while (end > start && isBlank(text[end - 1])) end--

  return text.slice(start, end)
}

/**
 * A cookie's identity in the browser's jar: name, domain and path (RFC 6265
 * §5.3), and whether it is `Partitioned` (CHIPS keeps a partitioned cookie
 * apart from an unpartitioned one of the same name).
 */
function cookieKey(cookie: string): string {
  const parts = cookie.split(';')
  const first = parts[0] ?? ''
  const eq = first.indexOf('=')
  const name = stripBlanks(eq === -1 ? first : first.slice(0, eq))
  let domain = ''
  let path = ''
  let partitioned = false
  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i] ?? ''
    const at = attr.indexOf('=')
    const key = stripBlanks(at === -1 ? attr : attr.slice(0, at)).toLowerCase()
    const value = at === -1 ? '' : stripBlanks(attr.slice(at + 1))
    if (key === 'domain') domain = value.toLowerCase().replace(/^\./, '')
    else if (key === 'path') path = value
    else if (key === 'partitioned') partitioned = true
  }

  return `${name}\u0000${domain}\u0000${path}\u0000${partitioned ? 'p' : ''}`
}

/**
 * `response` with the `Set-Cookie` values of `headers` (the request's
 * `ctx.headers`) it does not set itself: each cookie once (the last one
 * set for a name, domain and path), and a cookie the response sets itself
 * wins over an earlier one with the same name, domain and path. Returns
 * `response` itself when there is nothing to add (a page rendered with
 * `ctx.headers`, a request whose middleware set no cookie); otherwise a copy,
 * so immutable headers (`Response.redirect()`, a `fetch` result) work too.
 *
 * A response that gains a cookie this way marks its request per-visitor: its
 * handler scope's exit makes it private and drops every shared-cache
 * permission, and ISR does not store it.
 *
 * @internal
 */
export function _withRequestCookies(response: Response, headers: Headers): Response {
  const carried = headers.getSetCookie()
  if (carried.length === 0 || !carriesCookies(response)) return response
  const own = response.headers.getSetCookie()
  const taken = new Set(own.map(cookieKey))
  const latest = new Map<string, string>()
  for (const cookie of carried) {
    const key = cookieKey(cookie)
    if (taken.has(key)) continue
    // The last value set for an identity is the one the request meant.
    latest.delete(key)
    latest.set(key, cookie)
  }
  if (latest.size === 0) return response
  const out = new Headers(response.headers)
  out.delete('set-cookie')
  for (const cookie of latest.values()) out.append('set-cookie', cookie)
  for (const cookie of own) out.append('set-cookie', cookie)
  _markPerVisitor()

  return _copyResponse(response, out)
}

/** Cloudflare's extensions of a Response and its init (absent elsewhere). */
interface PlatformResponse extends Response {
  readonly webSocket?: unknown
  readonly encodeBody?: 'automatic' | 'manual'
}

interface PlatformResponseInit extends ResponseInit {
  encodeBody?: 'automatic' | 'manual'
}

/** Whether `response` may carry the request's cookies (see the module doc). */
function carriesCookies(response: Response): boolean {
  return _canCopyResponse(response) && !_grantsSharedCache(response.headers)
}

/**
 * Whether `response` can be rebuilt with other headers: not a protocol switch
 * (`101`, a Cloudflare `webSocket` answer) and not a network error
 * (`Response.error()`, status 0). `new Response()` refuses those statuses.
 *
 * @internal
 */
export function _canCopyResponse(response: Response): boolean {
  return response.status >= 200 && (response as PlatformResponse).webSocket == null
}

/**
 * `public` or `s-maxage` in `Cache-Control`, or a CDN header that does not
 * forbid storing. `no-store` anywhere (in `Cache-Control` or a CDN header)
 * wins: such an answer grants nothing, carries the cookie and goes out private.
 *
 * @internal
 */
export function _grantsSharedCache(headers: Headers): boolean {
  const directives = (headers.get('cache-control') ?? '').toLowerCase().split(',').map((d) => d.trim().split('=')[0])
  if (directives.includes('no-store')) return false
  let grants = directives.includes('public') || directives.includes('s-maxage')
  let forbids = false
  headers.forEach((value, name) => {
    // Headers iterate with lowercase names.
    if (!_isSharedCacheHeader(name)) return
    if (/no-store/i.test(value)) forbids = true
    else if (!/private|^\s*0\s*$/i.test(value)) grants = true
  })

  return grants && !forbids
}

/**
 * `response` with `headers`, its body, status and Cloudflare's `encodeBody`
 * kept. Only for a response `_canCopyResponse` accepts.
 *
 * A response without a `Content-Type` header may still have a type: Bun keeps
 * the implicit type of a string or untyped `Blob` body OUTSIDE `headers` and
 * adds it when it sends the answer (`text/plain;charset=utf-8`). A copy built
 * on `response.body` (a stream) loses it, and Bun then sends
 * `application/octet-stream` (#5229). Such a response is copied with
 * `clone()`, which keeps the body as it is (and its type), and gets the new
 * headers; the original's half of the body is cancelled, so a streamed body is
 * never buffered for a response nobody sends. A response that names its type
 * (and one whose clone refuses the headers: a `fetch()` result) is rebuilt on
 * its body.
 *
 * @internal
 */
export function _copyResponse(response: Response, headers: Headers): Response {
  const copy = (response.headers.has('content-type') ? undefined : cloneWithHeaders(response, headers)) ?? rebuild(response, headers)
  // A held body (a server-sent-events answer) is now the copy's: replacing
  // the original with it must not cancel it.
  _carryHeldBody(response, copy)

  return copy
}

/** `response` rebuilt on its body with `headers`. */
function rebuild(response: Response, headers: Headers): Response {
  const init: PlatformResponseInit = { status: response.status, statusText: response.statusText, headers }
  const encodeBody = (response as PlatformResponse).encodeBody
  if (encodeBody !== undefined) init.encodeBody = encodeBody

  return new Response(response.body, init)
}

/** `response.clone()` carrying exactly `headers`, or `undefined` when its headers are immutable. */
function cloneWithHeaders(response: Response, headers: Headers): Response | undefined {
  const copy = response.clone()
  try {
    for (const name of Array.from(copy.headers.keys())) copy.headers.delete(name)
    headers.forEach((value, name) => {
      if (name !== 'set-cookie') copy.headers.set(name, value)
    })
    for (const cookie of headers.getSetCookie()) copy.headers.append('set-cookie', cookie)
  } catch {
    // Immutable headers (the first `delete` threw): drop the clone's half.
    copy.body?.cancel().catch(() => {})

    return undefined
  }
  // The copy answers; the original's half of a teed body must not buffer.
  response.body?.cancel().catch(() => {})

  return copy
}

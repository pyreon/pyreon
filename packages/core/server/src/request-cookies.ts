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
 */
import { _markPerVisitor } from '@pyreon/runtime-server/internal'

/** A cookie's identity in the browser's jar: name, domain and path (RFC 6265 §5.3). */
function cookieKey(cookie: string): string {
  const parts = cookie.split(';')
  const first = parts[0] ?? ''
  const eq = first.indexOf('=')
  const name = (eq === -1 ? first : first.slice(0, eq)).trim()
  let domain = ''
  let path = ''
  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i] ?? ''
    const at = attr.indexOf('=')
    const key = (at === -1 ? attr : attr.slice(0, at)).trim().toLowerCase()
    const value = at === -1 ? '' : attr.slice(at + 1).trim()
    if (key === 'domain') domain = value.toLowerCase().replace(/^\./, '')
    else if (key === 'path') path = value
  }

  return `${name}\u0000${domain}\u0000${path}`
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
  if (carried.length === 0) return response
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

  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: out })
}

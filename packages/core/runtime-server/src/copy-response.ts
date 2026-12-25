/** A `Response` with other headers, for every body and every runtime. An app's own Response is never edited: it may give one to every visitor. */
import { _carryHeldBody } from './request-scope'

/** Cloudflare's extensions of a Response and its init (absent elsewhere). */
interface PlatformResponse extends Response {
  readonly webSocket?: unknown
  readonly encodeBody?: 'automatic' | 'manual'
}

interface PlatformResponseInit extends ResponseInit {
  encodeBody?: 'automatic' | 'manual'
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

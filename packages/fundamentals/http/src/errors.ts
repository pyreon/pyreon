/**
 * Typed error hierarchy.
 *
 * Every message is `[Pyreon]`-prefixed per the framework convention.
 * `RequestError` is the common base so `catch (e) { if (e instanceof
 * RequestError) … }` covers the whole family without listing members.
 *
 * The class that matters most is {@link AbortError}: it must stay
 * DISTINGUISHABLE from a real failure. The hand-rolled call sites this
 * package replaces all collapse cancellation into the error channel
 * (`@pyreon/feature`'s `catch (e)` even swallows JSON parse failures),
 * which makes "user navigated away" indistinguishable from "the API is
 * down" in every error reporter downstream.
 */

import type { HttpRequest, HttpResponse } from './types'

/**
 * The URL as it may appear in a MESSAGE: no query string, no fragment, no
 * userinfo.
 *
 * Error messages travel — into error reporters, logs, toasts, crash dumps —
 * and a query string is where signed-URL signatures, API keys and one-time
 * tokens live (`?token=…`, `?X-Amz-Signature=…`). The full URL stays
 * available on `error.request.url` for code that genuinely needs it; only
 * the human-readable string is redacted.
 */
export function redactUrl(url: string): string {
  let end = url.length
  const q = url.indexOf('?')
  if (q !== -1) end = q
  const h = url.indexOf('#')
  if (h !== -1 && h < end) end = h
  const base = end === url.length ? url : url.slice(0, end)
  // `scheme://user:pass@host` → `scheme://host`
  return base.replace(/^([a-z][a-z\d+\-.]*:\/\/)[^/@]*@/i, '$1')
}

/** `METHOD url` for a message, with the URL redacted. */
export function describeRequest(request: HttpRequest): string {
  return `${request.method} ${redactUrl(request.url)}`
}

/** Base class for every error this package throws. */
export class RequestError extends Error {
  /** The request that failed. `undefined` if it failed before being built. */
  readonly request: HttpRequest | undefined

  constructor(message: string, request?: HttpRequest) {
    super(message)
    this.name = 'RequestError'
    this.request = request
  }
}

/**
 * A non-2xx response. Thrown by default (`throwHttpErrors: false` opts out).
 *
 * Throwing is the right default because `@pyreon/query` needs a REJECTED
 * promise to enter its error state — a non-throwing client makes every
 * `queryFn` a manual `if (!res.ok) throw`, which is precisely the
 * boilerplate repeated across the examples today.
 */
export class HttpError extends RequestError {
  readonly response: HttpResponse
  readonly status: number
  /**
   * The decoded error body: parsed JSON when it parses, the raw text when it
   * does not (an HTML error page is more useful as its text than as a parse
   * failure), `undefined` when empty or unreadable. Read from a CLONE, so
   * `response.raw` can still be read by the caller.
   *
   * Typed `unknown` here; an endpoint that declares `errors` narrows it --
   * see {@link HttpError.matched} and `HttpErrorOf`.
   */
  readonly body: unknown
  /**
   * The `errors` key {@link HttpError.body} validated against -- `'404'`, a
   * range such as `'4XX'`, or `'default'` -- so the body has that schema's
   * type. `undefined` when nothing was declared for the status or the body
   * did not match; the body is then the raw decoded value.
   *
   * It discriminates the typed union exactly, where `status` cannot: a
   * `default` schema covers every undeclared status, so `status === 404`
   * alone still admits it.
   *
   * @example
   * ```ts
   * getUser({ params: { id } }).catch((err: EndpointError<typeof getUser>) => {
   *   if (err.matched === '404') console.log(err.body.message)
   * })
   * ```
   */
  readonly matched: string | undefined

  constructor(response: HttpResponse, body?: unknown, matched?: string) {
    super(
      `[Pyreon] ${describeRequest(response.request)} — HTTP ${response.status}`,
      response.request,
    )
    this.name = 'HttpError'
    this.response = response
    this.status = response.status
    this.body = body
    this.matched = matched
  }
}

/** A 4xx response. */
export class ClientError extends HttpError {
  constructor(response: HttpResponse, body?: unknown, matched?: string) {
    super(response, body, matched)
    this.name = 'ClientError'
  }
}

/** A 5xx response. */
export class ServerError extends HttpError {
  constructor(response: HttpResponse, body?: unknown, matched?: string) {
    super(response, body, matched)
    this.name = 'ServerError'
  }
}

/** Build the most specific `HttpError` subclass for a status. */
export function httpErrorFor(response: HttpResponse, body?: unknown, matched?: string): HttpError {
  if (response.status >= 500) return new ServerError(response, body, matched)
  if (response.status >= 400) return new ClientError(response, body, matched)
  return new HttpError(response, body, matched)
}

/** The request exceeded its `timeout`. */
export class TimeoutError extends RequestError {
  readonly timeout: number

  constructor(timeout: number, request?: HttpRequest) {
    super(
      `[Pyreon] ${request ? `${describeRequest(request)} ` : ''}timed out after ${timeout}ms. ` +
        `Pass \`timeout\` to raise it, or \`timeout: false\` to disable.`,
      request,
    )
    this.name = 'TimeoutError'
    this.timeout = timeout
  }
}

/**
 * The caller (or a consumer such as `@pyreon/query`) cancelled.
 *
 * NEVER retry this, and never report it as a failure — it is the expected
 * outcome of navigating away mid-flight.
 */
export class AbortError extends RequestError {
  constructor(request?: HttpRequest) {
    super(`[Pyreon] ${request ? `${describeRequest(request)} ` : ''}was aborted.`, request)
    this.name = 'AbortError'
  }
}

/** The transport failed before any response arrived (DNS, offline, CORS). */
export class NetworkError extends RequestError {
  override readonly cause: unknown

  constructor(cause: unknown, request?: HttpRequest) {
    super(
      `[Pyreon] ${request ? `${describeRequest(request)} ` : ''}failed before a response was received: ` +
        `${cause instanceof Error ? cause.message : String(cause)}`,
      request,
    )
    this.name = 'NetworkError'
    this.cause = cause
  }
}

/** The body did not decode as the requested type (e.g. HTML where JSON was expected). */
export class ParseError extends RequestError {
  override readonly cause: unknown

  constructor(as: string, cause: unknown, request?: HttpRequest) {
    super(
      `[Pyreon] ${request ? `${describeRequest(request)} — ` : ''}response body could not be read as ${as}: ` +
        `${cause instanceof Error ? cause.message : String(cause)}`,
      request,
    )
    this.name = 'ParseError'
    this.cause = cause
  }
}

/** The response body did not match the supplied schema / parse function. */
export class ResponseValidationError extends RequestError {
  override readonly cause: unknown
  /** The raw, unvalidated body — so a reporter can show what actually arrived. */
  readonly value: unknown

  constructor(cause: unknown, value: unknown, request?: HttpRequest) {
    super(
      `[Pyreon] ${request ? `${describeRequest(request)} — ` : ''}response did not match the expected schema: ` +
        `${cause instanceof Error ? cause.message : String(cause)}`,
      request,
    )
    this.name = 'ResponseValidationError'
    this.cause = cause
    this.value = value
  }
}

/**
 * The error an ABORTED request settles with, read from its signal's reason.
 *
 * The request's own timeout aborts the signal with its {@link TimeoutError},
 * so that same object comes back: a middleware, the transport and the caller
 * all see one timeout. Any other reason is a cancellation — the caller's own
 * reason (whatever it is: a string, an `Error`, `AbortSignal.timeout()`'s
 * `DOMException`) stays on `signal.reason` untouched, and the request settles
 * with an {@link AbortError}. Never a {@link NetworkError}: the transport
 * failing BECAUSE the signal aborted is the abort, not a network failure.
 */
export function abortErrorFor(signal: AbortSignal | undefined, request?: HttpRequest): RequestError {
  const reason: unknown = signal?.reason
  if (reason instanceof TimeoutError) return reason
  return new AbortError(request)
}

/**
 * True when `value` is a DOM abort — either our own {@link AbortError} or
 * the platform's `DOMException { name: 'AbortError' }`, which is what
 * `fetch` rejects with. Both must be treated as cancellation.
 */
export function isAbortError(value: unknown): boolean {
  if (value instanceof AbortError) return true
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { name?: unknown }).name === 'AbortError'
  )
}

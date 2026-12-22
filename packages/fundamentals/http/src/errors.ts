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

/** `@pyreon/validation`'s field-issue protocol key; a global symbol, so http imports nothing for it. */
const FIELD_ISSUES: unique symbol = Symbol.for('pyreon.fieldIssues') as never

/** A 4xx response. */
export class ClientError extends HttpError {
  constructor(response: HttpResponse, body?: unknown, matched?: string) {
    super(response, body, matched)
    this.name = 'ClientError'
  }

  /**
   * The field-issue protocol: a 400 or 422 whose body is `{ issues: [...] }`
   * carries those issues (`fieldIssuesOf(err)` from `@pyreon/validation/issues`
   * checks and bounds them). Any other status, 401 / 403 / 404 / 409 included,
   * or any other body carries none.
   */
  [FIELD_ISSUES](): unknown {
    // `fieldIssuesOf` accepts only an array, so any other body answers nothing.
    return this.status === 400 || this.status === 422 ? (this.body as { issues?: unknown } | null | undefined)?.issues : undefined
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

/**
 * The request exceeded its deadline: the client's `timeout`, or a timeout on
 * the caller's own signal (`AbortSignal.timeout(ms)` — any abort whose reason
 * is named `TimeoutError`).
 */
export class TimeoutError extends RequestError {
  /**
   * The client's `timeout` in ms. `undefined` when the deadline was the
   * caller's own signal (its reason is on {@link TimeoutError.cause}).
   */
  readonly timeout: number | undefined

  constructor(timeout: number | undefined, request?: HttpRequest, options?: { cause?: unknown }) {
    super(
      timeout === undefined
        ? `[Pyreon] ${request ? `${describeRequest(request)} ` : ''}timed out: its signal aborted with a TimeoutError ` +
            `(e.g. \`AbortSignal.timeout()\`). Raise that signal's timeout, or use the client's \`timeout\` option.`
        : `[Pyreon] ${request ? `${describeRequest(request)} ` : ''}timed out after ${timeout}ms. ` +
            `Pass \`timeout\` to raise it, or \`timeout: false\` to disable.`,
      request,
    )
    this.name = 'TimeoutError'
    this.timeout = timeout
    if (options && 'cause' in options) this.cause = options.cause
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
 * True when an abort `reason` is a TIMEOUT: the client's own
 * {@link TimeoutError}, or anything named `TimeoutError` — what
 * `AbortSignal.timeout()` aborts with (a `DOMException`).
 */
export function isTimeoutReason(reason: unknown): boolean {
  return (
    reason instanceof TimeoutError ||
    (typeof reason === 'object' && reason !== null && (reason as { name?: unknown }).name === 'TimeoutError')
  )
}

/**
 * The error an ABORTED request settles with, read from its signal's reason.
 *
 * - The client's own timeout aborts the signal with its {@link TimeoutError},
 *   so that same object comes back: a middleware, the transport and the
 *   caller all see one timeout.
 * - Any other timeout reason (`AbortSignal.timeout()` on the caller's signal)
 *   is a timeout too: a new {@link TimeoutError} whose `cause` is that reason.
 *   A timeout must never end as a silent cancellation.
 * - Any other reason (a string, an `Error`, an object) is a cancellation: it
 *   stays on `signal.reason` untouched, and the request settles with an
 *   {@link AbortError}.
 *
 * Callers use it only for the failure the abort itself caused (see
 * `settledFailure` in `client.ts`); an error a middleware threw for its own
 * reasons passes through unchanged.
 */
export function abortErrorFor(signal: AbortSignal | undefined, request?: HttpRequest): RequestError {
  const reason: unknown = signal?.reason
  if (reason instanceof TimeoutError) return reason
  if (isTimeoutReason(reason)) return new TimeoutError(undefined, request, { cause: reason })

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

/** Node's network error codes (`ECONNRESET`, …) and undici's (`UND_ERR_*`). */
const NODE_NETWORK_CODE = /^(?:E(?:CONNRESET|CONNREFUSED|NOTFOUND|TIMEDOUT|AI_AGAIN|PIPE)$|UND_ERR_)/

/**
 * The messages platform fetch implementations put on a PLAIN `Error` for a
 * lost connection, case-insensitive, whole message (surrounding space and a
 * trailing period allowed), except `NetworkError…` (Firefox: "NetworkError
 * when attempting to fetch resource."), which is a prefix.
 */
const TRANSPORT_MESSAGE =
  /^\s*(?:(?:network connection lost|fetch failed|failed to fetch|load failed|socket hang up|terminated)\.?\s*$|networkerror)/i

/**
 * Whether a rejection is a TRANSPORT failure (no answer came back), as opposed
 * to an error the app threw (#5195). The fetch transport wraps only transport
 * failures in a `NetworkError`, and `retry()` replays only those; anything
 * else passes through untouched and is never retried. Transport failures:
 * - a `TypeError` (what `fetch` rejects with) whose constructor is exactly
 *   `TypeError`, from any realm (a subclass the app wrote passes through);
 * - an error named `FetchError` (node-fetch) or `NetworkError`;
 * - a Node network `code` (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`,
 *   `ETIMEDOUT`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_*`);
 * - a `DOMException` named `NetworkError` or `TimeoutError` (not an abort,
 *   not `SecurityError` or the others);
 * - a plain `Error` (constructor exactly `Error`) whose message is one of the
 *   platform transport messages, case-insensitive: "network connection lost",
 *   "fetch failed", "failed to fetch", "load failed", "NetworkError…",
 *   "socket hang up", "terminated";
 * - anything with `status: 0`, and a thrown non-object (a string).
 * Every other error, a plain `Error('name_taken')` included, passes through.
 * The rule never inspects own properties, so it decides the same on V8 and
 * JSC. To classify an error yourself, rethrow it from the `fetch`
 * implementation: `throw new NetworkError(cause)` marks a transport failure,
 * any other error passes through.
 */
export function isTransportFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return true
  const e = error as { name?: unknown; code?: unknown; status?: unknown; message?: unknown; constructor?: { name?: unknown } }
  const name = e.name
  const ctor = e.constructor?.name
  if (e.status === 0) return true
  // A DOMException is decided by its name alone: not an abort, not `SecurityError`.
  if (typeof DOMException === 'function' && error instanceof DOMException) {
    return name === 'NetworkError' || name === 'TimeoutError'
  }

  return (
    (name === 'TypeError' && ctor === 'TypeError') ||
    name === 'FetchError' ||
    name === 'NetworkError' ||
    (typeof e.code === 'string' && NODE_NETWORK_CODE.test(e.code)) ||
    (ctor === 'Error' && name === 'Error' && typeof e.message === 'string' && TRANSPORT_MESSAGE.test(e.message))
  )
}

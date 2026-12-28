/**
 * `@pyreon/http/mock` — testing without touching the network.
 *
 * Because middleware can SHORT-CIRCUIT (return without calling `next`),
 * mocking needs no MSW, no service worker, and no `globalThis.fetch`
 * monkey-patch — which also means it cannot leak between test files the way
 * a patched global does.
 *
 * ```ts
 * const api = createHttp({ use: [mock([
 *   { path: '/users/1', json: { id: '1', name: 'Ada' } },
 *   { method: 'POST', path: '/users', status: 201, json: { id: '2' } },
 * ])] })
 * ```
 */

import { abortErrorFor } from './errors'
import type { HttpMethod, HttpMiddleware, HttpRequest } from './types'
import { stringifyJsonLossless } from './json-lossless'
import { toHttpResponse } from './transport'

/** One stubbed exchange. */
export interface MockRoute {
  /** Defaults to `GET`. */
  method?: HttpMethod | undefined
  /**
   * Matched against the request URL. A string matches when the URL's
   * path+query ENDS WITH it (so `baseUrl` need not be repeated); a RegExp
   * is tested against the whole URL.
   */
  path: string | RegExp
  /**
   * Only match a request whose `Accept` header names this media type — so one
   * URL can answer JSON to a plain call and a stream to a streaming one (an
   * operation offering both). Compared case-insensitively, parameters
   * ignored. Order routes with `accept` BEFORE the unconditional route for
   * the same path: the first match wins.
   */
  accept?: string | undefined
  /** Defaults to 200, or 204 when there is no body. */
  status?: number | undefined
  headers?: Record<string, string> | undefined
  /** Serialized as JSON with `Content-Type: application/json`. */
  json?: unknown
  /**
   * Raw body — mutually exclusive with `json`. A function computes it from
   * the request, e.g. a Server-Sent Events mock that resumes after the
   * `last-event-id` header. A `ReadableStream` is streamed as it is read, so a
   * mock can deliver events over time or ERROR mid-body -- a dropped
   * connection, for testing a stream's reconnect.
   */
  body?:
    | string
    | ReadableStream<Uint8Array>
    | ((call: MockCall) => string | ReadableStream<Uint8Array>)
    | undefined
  /** Simulated latency, in ms. */
  delayMs?: number | undefined
  /** Reject with this instead of responding. */
  error?: unknown
}

/** A recorded request, for assertions. */
export interface MockCall {
  method: HttpMethod
  url: string
  headers: Record<string, string>
  body: BodyInit | null
}

/** The middleware plus its recorded calls. */
export interface MockHandle {
  middleware: HttpMiddleware
  /** Every request that reached the mock, in order. */
  calls: MockCall[]
  reset(): void
}

/** Does an `Accept` header list this media type (ignoring parameters and q-values)? */
function accepts(header: string | null, media: string): boolean {
  if (header === null) return false
  const want = media.toLowerCase()
  return header.split(',').some((part) => (part.split(';')[0] ?? '').trim().toLowerCase() === want)
}

function matches(route: MockRoute, request: HttpRequest): boolean {
  const method = route.method ?? 'GET'
  if (method !== request.method) return false
  if (route.accept !== undefined && !accepts(request.headers.get('accept'), route.accept)) return false
  if (route.path instanceof RegExp) return route.path.test(request.url)
  return request.url.endsWith(route.path)
}

/**
 * Abort-aware delay.
 *
 * A mock whose latency ignores the signal is a mock that cannot reproduce
 * a timeout or a cancellation — the two behaviours most worth testing. So
 * the wait rejects the way the default transport does (`abortErrorFor`),
 * and releases both the timer and the listener on every
 * path (leak classes I and D).
 */
function delayOrAbort(ms: number, request: HttpRequest): Promise<void> {
  const signal = request.signal
  return new Promise<void>((resolve, reject) => {
    // What the default transport rejects with for the same abort: the
    // request's own `TimeoutError` on a timeout, an `AbortError` on a
    // cancellation (the caller's reason stays on `signal.reason`).
    const fail = (): void => reject(abortErrorFor(signal, request))
    if (signal?.aborted) {
      fail()
      return
    }
    let onAbort: (() => void) | undefined
    const timer = setTimeout(() => {
      if (onAbort && signal) signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    if (signal) {
      onAbort = () => {
        clearTimeout(timer)
        fail()
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

function record(request: HttpRequest): MockCall {
  const headers: Record<string, string> = {}
  request.headers.forEach((value, key) => {
    headers[key] = value
  })
  return { method: request.method, url: request.url, headers, body: request.body }
}

/**
 * Build a mock middleware.
 *
 * A request matching no route falls through to `next()`, so you can stub a
 * couple of endpoints and let the rest hit a real (or a second, stricter)
 * transport.
 */
export function createMock(routes: readonly MockRoute[]): MockHandle {
  const calls: MockCall[] = []

  const middleware: HttpMiddleware = async (request, next) => {
    const route = routes.find((candidate) => matches(candidate, request))
    if (!route) return next()

    const call = record(request)
    calls.push(call)

    if (route.delayMs) await delayOrAbort(route.delayMs, request)
    if (route.error) throw route.error

    const headers = new Headers(route.headers)
    let body: string | ReadableStream<Uint8Array> | null = null
    if (route.json !== undefined) {
      // Lossless: a `bigint` fixture (an int64 id) is written as JSON number
      // text rather than throwing; any other value is exactly `JSON.stringify`.
      body = stringifyJsonLossless(route.json)
      if (!headers.has('content-type')) headers.set('content-type', 'application/json')
    } else if (route.body !== undefined) {
      body = typeof route.body === 'function' ? route.body(call) : route.body
    }

    const status = route.status ?? (body === null ? 204 : 200)
    // 204/205/304 must be constructed with a null body or `Response` throws.
    const raw = new Response(status === 204 || status === 205 || status === 304 ? null : body, {
      status,
      headers,
    })
    return toHttpResponse(raw, request)
  }

  return {
    middleware,
    calls,
    reset: () => {
      calls.length = 0
    },
  }
}

/** Shorthand when you do not need the recorded calls. */
export function mock(routes: readonly MockRoute[]): HttpMiddleware {
  return createMock(routes).middleware
}

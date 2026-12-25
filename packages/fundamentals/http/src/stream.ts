/**
 * `@pyreon/http/stream` — Server-Sent Events and NDJSON over ANY transport.
 *
 * ## Why not `EventSource`
 *
 * `EventSource` is GET-only, cannot send headers (so no `Authorization`),
 * cannot carry a request body, and cannot be pointed at a mock transport.
 * Every streaming API worth consuming — an LLM completion, a log tail behind
 * auth, a job-progress feed — hits at least one of those. So this module
 * parses the WIRE FORMAT from a plain `ReadableStream<Uint8Array>`, which
 * every transport can produce (`fetch`'s `res.body`, an endpoint declared
 * with `responseType: 'stream'`, a generated axios/ky client).
 *
 * The transport is a function, `connect(ctx)`, not a URL. That is what lets
 * one implementation reconnect with `Last-Event-ID`, cancel through an
 * `AbortSignal`, and still know nothing about which HTTP library is under it.
 *
 * ## Zero dependencies
 *
 * Like the rest of `@pyreon/http`. Event validation takes a plain parse
 * function; a generated client passes one built from its own schema
 * resolver.
 *
 * @example
 * ```ts
 * import { openEventStream } from '@pyreon/http/stream'
 *
 * const tail = api.endpoint('GET /logs/tail', { responseType: 'stream' })
 *
 * for await (const ev of openEventStream((ctx) => tail({ signal: ctx.signal, headers: ctx.headers }), {
 *   parse: (v) => LogLine.parse(v),
 * })) {
 *   console.log(ev.type, ev.data.message)
 * }
 * ```
 */

import { abortErrorFor, isTimeoutReason } from './errors'
import { endWithReset } from './in-flight'

// ─── Wire decoding ───────────────────────────────────────────────────────────

/**
 * Split a byte stream into lines, exactly as the SSE grammar defines them:
 * `\r\n`, `\n` or a lone `\r` ends a line, and a chunk boundary may fall
 * ANYWHERE — between the `\r` and `\n` of one CRLF, inside a multi-byte
 * UTF-8 character, or mid-field. A trailing line without a terminator is
 * yielded at the end, flagged `final`, so each format decides what an
 * unterminated tail means (SSE discards it, NDJSON parses it).
 */
async function* readLines(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<{ line: string; final: boolean }> {
  const reader = stream.getReader()
  // `ignoreBOM: true` keeps the decoder from consuming a BOM itself, so the
  // strip below is the ONLY one. With the default, the decoder ate the first
  // BOM and the check below ate a second — a stream opening with two lost a
  // content character, where the spec strips exactly one.
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  let fragments: string[] = []
  // A `\r` that ended the previous chunk: its line is already yielded, and a
  // `\n` opening the next chunk belongs to it rather than ending an empty line.
  let pendingCr = false
  let first = true
  // Cancelling the reader settles read() even if connect ignored its signal.
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined)
  }
  signal?.addEventListener('abort', cancel, { once: true })
  if (signal?.aborted) cancel()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      let text = decoder.decode(value, { stream: true })
      if (first && text.length > 0) {
        // A leading U+FEFF is a BOM, not content (both formats allow one).
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
        first = false
      }
      // A chunk that decodes to NOTHING (an empty chunk, or the first bytes of
      // a split character) must leave a pending CR pending — resetting it here
      // made the `\n` that follows read as a second terminator, i.e. a blank
      // line, which in SSE dispatches the event early.
      if (text.length === 0) continue
      if (pendingCr && text.startsWith('\n')) text = text.slice(1)
      pendingCr = false
      let start = 0
      // Scan ONLY this chunk; a long unfinished row must not be scanned or
      // copied again on each read. Join its fragments once at the terminator.
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        if (c !== 10 && c !== 13) continue
        fragments.push(text.slice(start, i))
        const line = fragments.join('')
        fragments = []
        yield { line, final: false }
        if (c === 13) {
          if (i + 1 === text.length) pendingCr = true
          else if (text.charCodeAt(i + 1) === 10) i++
        }
        start = i + 1
      }
      if (start < text.length) fragments.push(text.slice(start))
    }
    fragments.push(decoder.decode())
    const tail = fragments.join('')
    if (tail.length > 0) yield { line: tail, final: true }
  } finally {
    // Cancelling (rather than only releasing) tells the transport the body
    // is abandoned, so a consumer that `break`s out of a live stream closes
    // the socket instead of leaving the server writing into nothing.
    signal?.removeEventListener('abort', cancel)
    // The underlying cancel hook can itself be asynchronous. Releasing the
    // lock and finishing iteration must not wait for a stalled transport.
    cancel()
    reader.releaseLock()
  }
}

/** One dispatched Server-Sent Event, before its `data` is decoded. */
export interface SseMessage {
  /** The `event:` field, or `'message'` when the event did not name one. */
  type: string
  /** Every `data:` line of the event, joined with `\n`. */
  data: string
  /** The last event id seen on this stream (`''` until one arrives). */
  id: string
  /**
   * The reconnection time the server last set with `retry:`, in ms. Sticky
   * across events, as in `EventSource`: a `retry:` line on an event with no
   * `data` still takes effect.
   */
  retry: number | undefined
}

/**
 * Parse a `text/event-stream` body into messages, per the WHATWG grammar.
 *
 * Comments (`:keep-alive`) are skipped, a field without a colon is a field
 * with an empty value, one leading space after the colon is dropped, an `id`
 * containing NUL is ignored, `retry` is honoured only when it is all digits,
 * and an event with no `data` is not dispatched. An event still being built
 * when the stream ends is DISCARDED — the spec's rule, and the right one:
 * without its terminating blank line there is no way to know it was complete.
 *
 * @example
 * ```ts
 * for await (const msg of readEventStream(response.body)) {
 *   if (msg.type === 'done') break
 *   render(JSON.parse(msg.data))
 * }
 * ```
 */
export function readEventStream(
  stream: ReadableStream<Uint8Array>,
  initialLastEventId = '',
): AsyncGenerator<SseMessage> {
  return parseEventStream(stream, initialLastEventId)
}

async function* parseEventStream(
  stream: ReadableStream<Uint8Array>,
  initialLastEventId: string,
  signal?: AbortSignal,
  onId?: (id: string) => void,
  onRetry?: (delay: number) => void,
): AsyncGenerator<SseMessage> {
  let data: string[] = []
  let type = ''
  let id = initialLastEventId
  let retry: number | undefined
  for await (const { line, final } of readLines(stream, signal)) {
    if (final) break
    if (line === '') {
      // The id buffer commits at every blank line, including id-only blocks.
      onId?.(id)
      if (data.length > 0) {
        yield { type: type || 'message', data: data.join('\n'), id, retry }
      }
      data = []
      type = ''
      continue
    }
    if (line.charCodeAt(0) === 58 /* ':' */) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.charCodeAt(0) === 32 /* ' ' */) value = value.slice(1)
    switch (field) {
      case 'data':
        data.push(value)
        break
      case 'event':
        type = value
        break
      case 'id':
        if (!value.includes('\0')) id = value
        break
      case 'retry':
        if (/^\d+$/.test(value)) {
          retry = Number(value)
          onRetry?.(retry)
        }
        break
      default:
        // Unknown fields are ignored, per spec.
        break
    }
  }
}

/** A line of an NDJSON body that is not valid JSON. */
export class StreamParseError extends Error {
  /** 1-based line number within the stream. */
  readonly line: number
  /** The offending text. */
  readonly text: string
  override readonly cause: unknown

  constructor(line: number, text: string, cause: unknown) {
    super(
      `[Pyreon] http/stream: NDJSON line ${line} is not valid JSON (${
        cause instanceof Error ? cause.message : String(cause)
      }): ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`,
    )
    this.name = 'StreamParseError'
    this.line = line
    this.text = text
    this.cause = cause
  }
}

/**
 * Parse an NDJSON / JSON Lines body into values, one per line.
 *
 * Blank lines are skipped (servers pad heartbeats with them); a final line
 * with no trailing newline is still a value. A line that is not JSON throws
 * a {@link StreamParseError} naming its line number.
 *
 * @example
 * ```ts
 * for await (const row of readNdjson(response.body)) rows.push(row)
 * ```
 */
export function readNdjson(
  stream: ReadableStream<Uint8Array>,
  parseJson: (text: string) => unknown = JSON.parse,
): AsyncGenerator<unknown> {
  return parseNdjson(stream, parseJson)
}

async function* parseNdjson(
  stream: ReadableStream<Uint8Array>,
  parseJson: (text: string) => unknown = JSON.parse,
  signal?: AbortSignal,
): AsyncGenerator<unknown> {
  let n = 0
  for await (const { line } of readLines(stream, signal)) {
    n++
    if (line.trim() === '') continue
    let value: unknown
    try {
      value = parseJson(line)
    } catch (cause) {
      throw new StreamParseError(n, line, cause)
    }
    yield value
  }
}

// ─── Connections ─────────────────────────────────────────────────────────────

/** The item type of a stream — `StreamItem<ReturnType<typeof chatStream>>`. */
export type StreamItem<S> = S extends AsyncIterable<infer E> ? E : never

/**
 * Merge a call's own headers with the ones a stream needs (`accept`,
 * `last-event-id`), in any of the shapes an HTTP client accepts — a `Headers`,
 * an entry list, or a record whose `null` / `undefined` values mean "omit".
 * The stream's headers win: resuming with the right id is not optional.
 *
 * @example
 * ```ts
 * openEventStream((ctx) => ep({ ...args, signal: ctx.signal, headers: streamHeaders(args.headers, ctx.headers) }))
 * ```
 */
export function streamHeaders(
  base:
    | HeadersInit
    | Readonly<Record<string, string | number | bigint | boolean | null | undefined>>
    | undefined,
  extra: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {}
  if (base instanceof Headers) {
    base.forEach((v, k) => {
      out[k] = v
    })
  } else if (Array.isArray(base)) {
    for (const [k, v] of base) out[String(k).toLowerCase()] = String(v)
  } else if (base) {
    for (const [k, v] of Object.entries(base)) {
      if (v !== null && v !== undefined) out[k.toLowerCase()] = String(v)
    }
  }
  for (const [k, v] of Object.entries(extra)) out[k.toLowerCase()] = v
  return out
}

/** Lifecycle of a streaming connection. */
export type StreamStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'error'

/** What `connect` receives on every (re)connection attempt. */
export interface StreamContext {
  /** Aborts when the consumer stops iterating or its own signal aborts. */
  signal: AbortSignal
  /**
   * Headers the stream needs: `accept`, and `last-event-id` when resuming an
   * SSE stream. Merge them into the request.
   */
  headers: Record<string, string>
  /** The last event id received, or `undefined` before any. */
  lastEventId: string | undefined
  /** 0 for the first connection, then 1, 2, … for reconnections. */
  attempt: number
}

/**
 * Open the response body. Resolve to `null`/`undefined` for "no body" (a 204),
 * which ends the stream; reject with an HTTP error to fail (or retry) it.
 */
export type StreamConnect = (
  ctx: StreamContext,
) => Promise<ReadableStream<Uint8Array> | null | undefined>

/** When and how an SSE stream reconnects. */
export interface ReconnectPolicy {
  /** Reconnection attempts before giving up; resets once an event arrives. Default 5. */
  attempts?: number | undefined
  /** First delay in ms; doubles per attempt. A server `retry:` replaces it. Default 1000. */
  delayMs?: number | undefined
  /** Ceiling for the doubled delay, in ms. Default 30000. */
  maxDelayMs?: number | undefined
  /**
   * Also reconnect when the server ENDS the stream cleanly — what
   * `EventSource` does. Off by default: for a request/response stream (an LLM
   * completion) a clean end means "done", and reconnecting would replay it.
   */
  onEnd?: boolean | undefined
  /**
   * Decide whether a failure is worth retrying. The default retries network
   * failures, 408, 429 and 5xx, and gives up on any other 4xx — a 401 does
   * not fix itself on the fifth try.
   */
  shouldRetry?: ((error: unknown) => boolean) | undefined
}

/** A decode/validate step applied to each event's payload. */
export type StreamParse<T> = (value: unknown) => T | Promise<T>

interface BaseOptions<T> {
  /**
   * Validate / transform each payload. A plain parse function (throw to
   * reject) — `Schema.parse`, or the generated client's `streamEvent(Schema)`.
   * Without it the payload is passed through as `unknown` JSON (or the raw
   * string, for an SSE stream read with `data: 'text'`).
   */
  parse?: StreamParse<T> | undefined
  /**
   * How each payload's JSON text is decoded, BEFORE `parse`. Defaults to
   * `JSON.parse`; `parseJsonLossless` from `@pyreon/http/json` keeps an
   * integer past 2^53 - 1 exact as a `bigint`.
   */
  parseJson?: ((text: string) => unknown) | undefined
  /** Stop the stream from outside, in addition to `close()` and `break`. */
  signal?: AbortSignal | undefined
  /** Called on every status change — what `useStream` renders from. */
  onStatus?: ((status: StreamStatus) => void) | undefined
}

/** Options for {@link openEventStream}. */
export interface EventStreamOptions<T> extends BaseOptions<T> {
  /** `json` (default) parses each event's `data`; `text` passes it through as a string. */
  data?: 'json' | 'text' | undefined
  /** Only yield these event types. Default: every event. */
  events?: readonly string[] | undefined
  /** Resume from this id — sent as `Last-Event-ID` on the FIRST request too. */
  lastEventId?: string | undefined
  /** `false` disables reconnection. Default: a {@link ReconnectPolicy} with its defaults. */
  reconnect?: boolean | ReconnectPolicy | undefined
}

/** Options for {@link openNdjsonStream}. NDJSON has no resume id, so no reconnection. */
export type NdjsonStreamOptions<T> = BaseOptions<T>

/** A decoded Server-Sent Event. */
export interface SseEvent<T> {
  type: string
  data: T
  id: string
}

/** A live stream: async-iterable, closable, resumable. */
export interface EventStream<E> extends AsyncIterable<E> {
  /** Stop the stream and release the connection. Idempotent. */
  close(): void
  /** The last SSE event id received — persist it to resume later. */
  lastEventId(): string | undefined
}

/** A payload that failed its `parse` step. */
export class StreamEventError extends Error {
  /** The raw payload, before `parse`. */
  readonly value: unknown
  override readonly cause: unknown

  constructor(value: unknown, cause: unknown) {
    super(
      `[Pyreon] http/stream: a streamed event did not match its schema: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    )
    this.name = 'StreamEventError'
    this.value = value
    this.cause = cause
  }
}

/** The status of an error, whatever library produced it. */
function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const e = error as { status?: unknown; response?: { status?: unknown } }
  if (typeof e.status === 'number') return e.status
  if (typeof e.response?.status === 'number') return e.response.status
  return undefined
}

/** Default {@link ReconnectPolicy.shouldRetry}. */
export function isRetryableStreamError(error: unknown): boolean {
  if (error instanceof StreamEventError || error instanceof StreamParseError) return false
  const status = statusOf(error)
  if (status === undefined) return true
  return status === 408 || status === 429 || status >= 500
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

/** The reason a stream's connection is aborted with when the stream closes. */
function streamClosed(): unknown {
  return typeof DOMException === 'function'
    ? new DOMException('The stream was closed', 'AbortError')
    : Object.assign(new Error('The stream was closed'), { name: 'AbortError' })
}

/** A delay that ends early (and cleanly) on abort — no orphaned timer. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** Await user work without retaining an abort listener after either result. */
function abortable<T>(
  work: Promise<T>,
  signal: AbortSignal,
  onLateValue?: (value: T) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let aborted = false
    const onAbort = (): void => {
      aborted = true
      signal.removeEventListener('abort', onAbort)
      reject(signal.reason)
    }
    // Observe both settlements even after abort: a late rejection must not
    // become unhandled, and a late response body still needs cancellation.
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        if (aborted) onLateValue?.(value)
        else resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        if (!aborted) reject(error)
      },
    )
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function decodePayload<T>(value: unknown, parse: StreamParse<T> | undefined): Promise<T> {
  if (!parse) return value as T
  try {
    return await parse(value)
  } catch (cause) {
    throw new StreamEventError(value, cause)
  }
}

interface ResolvedPolicy {
  attempts: number
  delay: number
  maxDelay: number
  onEnd: boolean
  shouldRetry: (error: unknown) => boolean
}

interface Driver<E> {
  format: 'sse' | 'ndjson'
  accept: string
  policy: ResolvedPolicy | null
  read(
    body: ReadableStream<Uint8Array>,
    state: { lastEventId: string | undefined; delay: number; received: boolean },
    signal: AbortSignal,
  ): AsyncGenerator<E>
}

function createStream<E>(
  connect: StreamConnect,
  options: BaseOptions<unknown> & { lastEventId?: string | undefined },
  driver: Driver<E>,
): EventStream<E> {
  const controller = new AbortController()
  const external = options.signal
  const state = {
    lastEventId: options.lastEventId,
    delay: driver.policy?.delay ?? 0,
    received: false,
  }
  let started = false
  let iterator: AsyncGenerator<E> | undefined
  let terminal = false
  const emit = (s: StreamStatus): void => {
    if (terminal) return
    if (s === 'closed' || s === 'error') terminal = true
    options.onStatus?.(s)
  }
  // Every abort of the connection carries a reason: an external abort passes
  // ITS reason through (so `connect`'s request settles the way the caller
  // asked), and closing — `close()`, `break`, the end of iteration — aborts
  // with an `AbortError`. An external TIMEOUT (`AbortSignal.timeout()`) is not
  // a close: the stream ends in `error` and iteration throws a TimeoutError.
  const stopWith = (reason: unknown): void => {
    if (controller.signal.aborted) return
    external?.removeEventListener('abort', onExternalAbort)
    controller.abort(reason)
    emit(isTimeoutReason(reason) ? 'error' : 'closed')
    // A timeout must reach the consumer as a throw. `return()` on a generator
    // suspended at a `yield` (the consumer is busy inside its loop body)
    // finishes it there, before `run()` can throw, and the next `next()` would
    // report a normal end. So a timeout leaves the generator alone: the aborted
    // signal ends the connection loop on the consumer's next pull, and `run()`
    // throws the TimeoutError then.
    if (iterator && !isTimeoutReason(reason)) void iterator.return(undefined).catch(() => undefined)
  }
  const onExternalAbort = (): void => stopWith(external?.reason)
  const close = (): void => stopWith(streamClosed())
  if (external?.aborted) onExternalAbort()
  else external?.addEventListener('abort', onExternalAbort, { once: true })

  // The connection loop ends quietly on any abort; a timeout then surfaces
  // here, as the TimeoutError, so a deadline never ends as silence.
  async function* run(): AsyncGenerator<E> {
    yield* connectLoop()
    if (controller.signal.aborted && isTimeoutReason(controller.signal.reason)) {
      throw abortErrorFor(controller.signal)
    }
  }

  async function* connectLoop(): AsyncGenerator<E> {
    let attempt = 0
    let failures = 0
    // Also between two connections: a reset closes the stream for good.
    const settled = endWithReset(stopWith)
    try {
      for (;;) {
        if (controller.signal.aborted) return
        emit(attempt === 0 ? 'connecting' : 'reconnecting')
        if (controller.signal.aborted) return
        const headers: Record<string, string> = { accept: driver.accept }
        if (driver.format === 'sse' && state.lastEventId)
          headers['last-event-id'] = state.lastEventId
        state.received = false
        let error: unknown
        let ended = false
        try {
          const body = await abortable(
            connect({
              signal: controller.signal,
              headers,
              lastEventId: state.lastEventId,
              attempt,
            }),
            controller.signal,
            (late) => {
              void late?.cancel().catch(() => undefined)
            },
          )
          // A no-body response (204) is terminal even with onEnd enabled.
          if (!body) return
          if (controller.signal.aborted) {
            void body.cancel().catch(() => undefined)
            return
          }
          emit('open')
          for await (const event of driver.read(body, state, controller.signal)) {
            if (controller.signal.aborted) return
            if (state.received) failures = 0
            yield event
          }
          ended = true
        } catch (e) {
          if (controller.signal.aborted || isAbort(e)) return
          error = e
        }
        // A valid event counts even when filtered out before the first yield.
        if (state.received) failures = 0
        if (controller.signal.aborted) return
        const policy = driver.policy
        if (ended && !(policy?.onEnd ?? false)) {
          emit('closed')
          return
        }
        if (error !== undefined) {
          if (!policy || !policy.shouldRetry(error) || failures >= policy.attempts) {
            emit('error')
            throw error
          }
          failures++
        }
        // A clean end with `onEnd` waits the base delay; a failure backs off.
        const wait =
          error === undefined
            ? state.delay
            : Math.min(state.delay * 2 ** (failures - 1), policy?.maxDelay ?? 0)
        attempt++
        await sleep(wait, controller.signal)
      }
    } finally {
      settled()
      external?.removeEventListener('abort', onExternalAbort)
      if (!controller.signal.aborted) controller.abort(streamClosed())
      emit('closed')
    }
  }

  return {
    [Symbol.asyncIterator](): AsyncIterator<E> {
      if (started) {
        throw new Error(
          '[Pyreon] http/stream: a stream can be iterated once. Open a new one (call the stream function again) to read it again.',
        )
      }
      started = true
      iterator = run()
      return iterator
    },
    close,
    lastEventId: () => state.lastEventId,
  }
}

function resolvePolicy(
  reconnect: EventStreamOptions<unknown>['reconnect'],
): Driver<unknown>['policy'] {
  if (reconnect === false) return null
  const p: ReconnectPolicy = reconnect === true || reconnect === undefined ? {} : reconnect
  return {
    attempts: p.attempts ?? 5,
    delay: p.delayMs ?? 1000,
    maxDelay: p.maxDelayMs ?? 30_000,
    onEnd: p.onEnd ?? false,
    shouldRetry: p.shouldRetry ?? isRetryableStreamError,
  }
}

/**
 * Open a Server-Sent Events stream over any transport, with typed events and
 * `Last-Event-ID` reconnection.
 *
 * The returned object is an async iterable of {@link SseEvent}s. Breaking out
 * of the loop, calling `close()`, or aborting `options.signal` cancels the
 * request. A failed connection (network error, 408/429/5xx) is retried with
 * exponential backoff, resuming from the last event id; a server `retry:`
 * field sets the base delay, as in `EventSource`.
 *
 * @example
 * ```ts
 * const stream = openEventStream(
 *   (ctx) => fetch('/api/events', { headers: ctx.headers, signal: ctx.signal }).then((r) => r.body),
 *   { parse: (v) => Update.parse(v), events: ['update'] },
 * )
 * for await (const ev of stream) apply(ev.data)
 * ```
 */
export function openEventStream(
  connect: StreamConnect,
  options: EventStreamOptions<string> & { data: 'text'; parse?: undefined },
): EventStream<SseEvent<string>>
export function openEventStream<T = unknown>(
  connect: StreamConnect,
  options?: EventStreamOptions<T>,
): EventStream<SseEvent<T>>
export function openEventStream<T = unknown>(
  connect: StreamConnect,
  options: EventStreamOptions<T> = {},
): EventStream<SseEvent<T>> {
  const allowed = options.events ? new Set(options.events) : undefined
  const asText = options.data === 'text'
  const policy = resolvePolicy(options.reconnect)
  return createStream<SseEvent<T>>(connect, options, {
    format: 'sse',
    accept: 'text/event-stream',
    policy,
    async *read(body, state, signal) {
      for await (const msg of parseEventStream(
        body,
        state.lastEventId ?? '',
        signal,
        (id) => {
          state.lastEventId = id === '' ? undefined : id
        },
        (delay) => {
          if (policy) state.delay = delay
        },
      )) {
        state.received = true
        if (allowed && !allowed.has(msg.type)) continue
        let value: unknown = msg.data
        if (!asText) {
          try {
            value = options.parseJson ? options.parseJson(msg.data) : JSON.parse(msg.data)
          } catch (cause) {
            throw new StreamEventError(msg.data, cause)
          }
        }
        yield {
          type: msg.type,
          data: await abortable(decodePayload(value, options.parse), signal),
          id: msg.id,
        }
      }
    },
  })
}

/**
 * Open an NDJSON (JSON Lines) stream over any transport, one validated value
 * per line.
 *
 * NDJSON has no event ids, so a dropped connection cannot be resumed without
 * replaying — a failure ends the stream with the error rather than silently
 * re-requesting.
 *
 * @example
 * ```ts
 * const rows = openNdjsonStream((ctx) => exportRows({ signal: ctx.signal, headers: ctx.headers }), {
 *   parse: (v) => Row.parse(v),
 * })
 * for await (const row of rows) table.push(row)
 * ```
 */
export function openNdjsonStream<T = unknown>(
  connect: StreamConnect,
  options: NdjsonStreamOptions<T> = {},
): EventStream<T> {
  return createStream<T>(connect, options, {
    format: 'ndjson',
    accept: 'application/x-ndjson',
    policy: null,
    async *read(body, state, signal) {
      for await (const value of parseNdjson(body, options.parseJson, signal)) {
        state.received = true
        yield await abortable(decodePayload(value, options.parse), signal)
      }
    },
  })
}

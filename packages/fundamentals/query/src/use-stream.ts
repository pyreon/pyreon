import { onUnmount } from '@pyreon/core'
import type { Signal } from '@pyreon/reactivity'
import { batch, computed, effect, isServer, runUntracked, signal } from '@pyreon/reactivity'
import { _holdsUntil, _lasting } from '@pyreon/reactivity/internal'
import type { QueryClient } from './client'
import { useQueryClient } from './query-client'

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Where a {@link useStream} is in its lifecycle. `idle` = not started (the
 * source returned `undefined`, or the hook is disabled / aborted).
 */
export type StreamState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' | 'error'

/** What a stream source receives each time the hook (re)starts it. */
export interface StreamSourceContext {
  /** Aborts on unmount, `abort()`, `restart()`, or when a tracked input changes. */
  signal: AbortSignal
  /**
   * Report finer lifecycle states (`open`, `reconnecting`). Optional — a
   * plain async iterable that never calls it still gets `connecting` →
   * `closed` / `error`. `@pyreon/http/stream`'s `onStatus` fits it exactly.
   */
  onStatus: (status: Exclude<StreamState, 'idle'>) => void
}

/**
 * Opens the stream. Called inside a tracking scope, so a signal read here
 * re-starts the stream when it changes. The returned iterable's FIRST step
 * (its creation and first `next()`, up to the first `await`) runs in the same
 * scope — which is where `openEventStream`'s `connect` runs — so a prop or
 * signal read inside `connect` for the first connection is tracked too.
 * Return `undefined` while the inputs are not ready — the hook stays `idle`
 * instead of opening a half-formed request.
 */
export type StreamSource<T> = (ctx: StreamSourceContext) => AsyncIterable<T> | undefined

export interface UseStreamOptions<T> {
  /** Whether the stream runs. Default: true. */
  enabled?: boolean | (() => boolean) | undefined
  /**
   * How many events `events()` keeps — the oldest are dropped. Default 1000.
   * A stream can run for hours, and an unbounded buffer is a memory leak
   * with a delay; pass `Infinity` only for a stream you know ends.
   */
  maxEvents?: number | undefined
  /** Called for every event — write it into the query cache, append to a log, … */
  onEvent?: ((event: T, queryClient: QueryClient) => void) | undefined
}

export interface UseStreamResult<T> {
  /** Events received since the stream (re)started, oldest first, bounded by `maxEvents`. */
  events: () => readonly T[]
  /** The most recent event, or `undefined` before the first. */
  latest: () => T | undefined
  /** Lifecycle state. */
  status: () => StreamState
  /** The error that ended the stream, or `undefined`. */
  error: () => unknown
  /** Stop the stream. A later input change does NOT restart it — call `restart()`. */
  abort: () => void
  /** Start a fresh stream (events cleared), undoing an `abort()`. */
  restart: () => void
}

// ─── useStream ───────────────────────────────────────────────────────────────

/**
 * Consume any async-iterable stream as signals — Server-Sent Events, NDJSON,
 * an LLM token stream — with cancellation tied to the component.
 *
 * Unlike {@link useSSE} (which wraps the browser's `EventSource`), the source
 * is a function returning an async iterable, so it can be a POST, send auth
 * headers, validate every event, and run through a mock transport. A
 * generated client's `use<Op>Stream` hooks are built on this.
 *
 * @example
 * ```ts
 * import { openEventStream } from '@pyreon/http/stream'
 *
 * const feed = useStream((ctx) =>
 *   openEventStream((c) => tail({ params: { room: room() }, signal: c.signal, headers: c.headers }), {
 *     signal: ctx.signal,
 *     onStatus: ctx.onStatus,
 *   }),
 * )
 * // feed.events() / feed.latest() / feed.status() / feed.error()
 * ```
 */
export function useStream<T>(
  source: StreamSource<T>,
  options: UseStreamOptions<T> = {},
): UseStreamResult<T> {
  return _lasting(useStream, { source, options }, makeStream<T>)
}

function makeStream<T>(now: () => { source: StreamSource<T>; options: UseStreamOptions<T> }): UseStreamResult<T> {
  const given = () => runUntracked(now)
  const queryClient = useQueryClient()
  const events: Signal<readonly T[]> = signal<readonly T[]>([])
  const latest = signal<T | undefined>(undefined)
  const status = signal<StreamState>('idle')
  const error = signal<unknown>(undefined)

  let controller: AbortController | null = null
  // A newer run supersedes an older one, whose late events must not land
  // (a slow stream finishing after an input change would clobber the new one).
  let generation = 0
  let aborted = false
  const restartTick = signal(0)

  function stop(): void {
    generation++
    controller?.abort()
    controller = null
  }

  function clear(next: StreamState): void {
    batch(() => {
      events.set([])
      latest.set(undefined)
      error.set(undefined)
      status.set(next)
    })
  }

  // Gated: the next run of a React component brings other options, often for the same stream.
  const isEnabled = computed(
    () => {
      const { enabled = true } = now().options

      return typeof enabled === 'function' ? enabled() : enabled
    },
    { equals: Object.is },
  )

  async function consume(iterable: AsyncIterable<T>, gen: number): Promise<void> {
    const live = (): boolean => gen === generation
    try {
      for await (const event of iterable) {
        if (!live()) return
        const { maxEvents: max = 1000, onEvent } = given().options
        batch(() => {
          const prev = events.peek()
          const next =
            prev.length >= max ? [...prev.slice(prev.length - max + 1), event] : [...prev, event]
          events.set(max <= 0 ? [] : next)
          latest.set(event)
          if (status.peek() !== 'open') status.set('open')
        })
        onEvent?.(event, queryClient)
      }
      if (live()) status.set('closed')
    } catch (e) {
      // A superseded or aborted run bumped `generation` first, so its abort
      // rejection lands here as not-live and is dropped: `abort()` reads as
      // `closed`, never as an error.
      if (!live()) return
      batch(() => {
        error.set(e)
        status.set('error')
      })
    }
  }

  function start(ctxSource: () => AsyncIterable<T> | undefined, gen: number): void {
    const iterable = ctxSource()
    if (!iterable) {
      status.set('idle')
      return
    }
    clear('connecting')
    // TRACKED, like the source call above. `consume` is async, so the
    // iterator's creation and its FIRST `next()` run synchronously right here,
    // inside the effect — and for `openEventStream` / `openNdjsonStream` that
    // first step is where `connect` runs. The documented shape reads its
    // inputs there (`(c) => ep({ params: { room: props.room }, … })`), so those
    // reads ARE this stream's inputs: a change must abort this request and
    // open a new one, exactly as the native harness does (its key carries the
    // URL and the body). Everything after the first `await` — later events,
    // reconnection attempts — runs outside the effect and tracks nothing, so
    // a reconnect simply reads the current value.
    //
    // The browser streams. The server only says what the browser starts with:
    // it stops the source before the first step, so nothing is opened. It
    // still takes that step, because a source that began at once now fails,
    // and in Node an error nobody reads ends the process.
    if (isServer) stop()
    void consume(iterable, gen)
  }

  effect(() => {
    restartTick()
    const enabled = isEnabled()
    if (aborted) return
    stop()
    if (!enabled) {
      status.set('idle')
      return
    }
    const gen = generation
    const ac = new AbortController()
    controller = ac
    const ctx: StreamSourceContext = {
      signal: ac.signal,
      onStatus: (s) => {
        if (gen === generation) status.set(s)
      },
    }
    // The source call is TRACKED: its signal reads are this stream's inputs.
    const { source } = given()
    start(() => source(ctx), gen)
  })

  const restart = (): void => {
    aborted = false
    // Through the effect, not a direct call: the source must run TRACKED
    // again, or an input change after a restart would be ignored.
    restartTick.set(restartTick.peek() + 1)
  }

  // The stream runs as the signed-in user: `resetScope()` ends it and drops
  // its events, and where the component stays on the page it starts again for
  // the next one.
  const forget = _holdsUntil(() => {
    const again = aborted ? () => {} : restart
    aborted = true
    stop()
    clear('closed')

    return again
  }, 'page')

  onUnmount(() => {
    forget()
    aborted = true
    stop()
  })

  return {
    events: () => events(),
    latest: () => latest(),
    status: () => status(),
    error: () => error(),
    abort: () => {
      aborted = true
      stop()
      status.set('closed')
    },
    restart,
  }
}

/**
 * The abort-reason contract (#4936).
 *
 * - A timeout aborts the request signal with the request's own `TimeoutError`,
 *   and the caller receives THAT object — so a middleware sees a timeout as a
 *   timeout (error and `signal.reason`), not as a cancellation.
 * - A caller's cancellation passes the caller's reason through the signal
 *   unchanged; the caller receives an `AbortError`.
 * - No layer (fetch transport, retry, dedupe, mock delay, error-body read,
 *   stream) collapses the reason or re-labels it as a network failure.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { AbortError, HttpError, NetworkError, TimeoutError, isAbortError } from '../errors'
import { createMock } from '../mock'
import { dedupe } from '../middleware/dedupe'
import { retry } from '../middleware/retry'
import { openNdjsonStream } from '../stream'
import { linkSignals } from '../signal'
import { createFetchTransport } from '../transport'
import type { HttpMiddleware, HttpRequest, Transport } from '../types'

/** Settles only when the request's signal aborts — with the signal's reason, as `fetch` does. */
const hang: Transport = (req) =>
  new Promise((_, reject) => {
    req.signal?.addEventListener('abort', () => reject(req.signal?.reason), { once: true })
  })

/** A `fetch` that never answers and rejects with `signal.reason` on abort (WHATWG Fetch). */
const hangingFetch = ((_url: string, init?: RequestInit) =>
  new Promise((_, reject) => {
    const signal = init?.signal
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
  })) as typeof fetch

interface Seen {
  error: unknown
  reason: unknown
}

function observer(): { use: HttpMiddleware; seen: Seen[] } {
  const seen: Seen[] = []
  const use: HttpMiddleware = async (req, next) => {
    try {
      return await next(req)
    } catch (error) {
      seen.push({ error, reason: req.signal?.reason })
      throw error
    }
  }

  return { use, seen }
}

describe('abort reason — timeout vs cancellation, seen from a middleware', () => {
  it('a timeout aborts the signal with the TimeoutError the caller receives', async () => {
    const { use, seen } = observer()
    const http = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [use], transport: hang })

    const error = await http.get('/slow').json().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen).toHaveLength(1)
    expect(seen[0]?.reason).toBe(error)
    expect(seen[0]?.error).toBe(error)
  })

  it('a middleware that maps a timeout to its own error is not overridden', async () => {
    class NoAnswer extends Error {}
    const map: HttpMiddleware = async (req, next) => {
      try {
        return await next(req)
      } catch (error) {
        if (error instanceof TimeoutError) throw new NoAnswer('no answer')
        throw error
      }
    }
    const http = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [map], transport: hang })
    await expect(http.get('/slow')).rejects.toBeInstanceOf(NoAnswer)
  })

  it("a caller's cancellation passes the caller's reason through unchanged", async () => {
    const { use, seen } = observer()
    const http = createHttp({ baseUrl: 'http://example.test', timeoutMs: 5000, use: [use], transport: hang })
    const controller = new AbortController()
    const reason = { why: 'navigated away' }

    const promise = http.get('/slow', { signal: controller.signal }).catch((e: unknown) => e)
    controller.abort(reason)
    const error = await promise

    expect(error).toBeInstanceOf(AbortError)
    expect(error).not.toBeInstanceOf(TimeoutError)
    expect(seen[0]?.reason).toBe(reason)
  })
})

describe('abort reason — linkSignals', () => {
  it('a timeout never aborts with no reason: without a factory it is a TimeoutError DOMException', async () => {
    const link = linkSignals(undefined, 5)
    await new Promise((r) => setTimeout(r, 20))
    expect(link.timedOut()).toBe(true)
    expect((link.signal?.reason as { name?: string } | undefined)?.name).toBe('TimeoutError')
    link.cleanup()
  })
})

describe('abort reason — the fetch transport', () => {
  it('a timeout reaches the middleware as the TimeoutError, not a NetworkError', async () => {
    const { use, seen } = observer()
    const http = createHttp({
      baseUrl: 'http://example.test',
      timeoutMs: 20,
      use: [use],
      transport: createFetchTransport(hangingFetch),
    })

    const error = await http.get('/slow').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen[0]?.error).toBe(error)
    expect(seen[0]?.reason).toBe(error)
  })

  it('a cancellation with a custom reason is an AbortError, not a NetworkError', async () => {
    const { use, seen } = observer()
    const http = createHttp({
      baseUrl: 'http://example.test',
      use: [use],
      transport: createFetchTransport(hangingFetch),
    })
    const controller = new AbortController()

    const promise = http.get('/slow', { signal: controller.signal }).catch((e: unknown) => e)
    controller.abort('user left')
    const error = await promise

    expect(error).toBeInstanceOf(AbortError)
    expect(seen[0]?.error).toBeInstanceOf(AbortError)
    expect(seen[0]?.reason).toBe('user left')
  })

  it("a caller's own AbortSignal.timeout() is a timeout: a TimeoutError whose cause is the signal's reason", async () => {
    const { use, seen } = observer()
    const http = createHttp({ baseUrl: 'http://example.test', use: [use], transport: createFetchTransport(hangingFetch) })
    const signal = AbortSignal.timeout(10)

    const error = await http.get('/slow', { signal }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TimeoutError)
    expect((error as TimeoutError).timeoutMs).toBeUndefined()
    expect((error as TimeoutError).cause).toBe(signal.reason)
    expect((error as TimeoutError).message).toMatch(/^\[Pyreon\] GET http:\/\/example\.test\/slow timed out/)
    expect(seen[0]?.error).toBe(error)
  })

  it('a caller timeout reason is a TimeoutError through a transport that rejects with the raw reason', async () => {
    const controller = new AbortController()
    const http = createHttp({ baseUrl: 'http://example.test', transport: hang })
    const promise = http.get('/slow', { signal: controller.signal }).catch((e: unknown) => e)
    const reason = new DOMException('The operation timed out.', 'TimeoutError')

    controller.abort(reason)
    const error = await promise

    expect(error).toBeInstanceOf(TimeoutError)
    expect((error as TimeoutError).cause).toBe(reason)
  })

  it('a custom transport that rejects with its own NetworkError during an abort passes through unchanged', async () => {
    const own: Transport = (req) =>
      new Promise((_, reject) => {
        req.signal?.addEventListener('abort', () => reject(new NetworkError(new Error('socket closed'), req)), { once: true })
      })
    const controller = new AbortController()
    const http = createHttp({ baseUrl: 'http://example.test', transport: own })
    const promise = http.get('/slow', { signal: controller.signal }).catch((e: unknown) => e)

    controller.abort()
    expect(await promise).toBeInstanceOf(NetworkError)
  })

  it('an error body cut off by the timeout reports the timeout, not an unreadable body', async () => {
    const errorBodyFetch = ((_url: string, init?: RequestInit) => {
      const signal = init?.signal
      // Headers arrive, the body never finishes; aborting the signal errors
      // the body with the signal's reason, as a real fetch does.
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"partial":'))
          signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true })
        },
      })

      return Promise.resolve(new Response(body, { status: 500 }))
    }) as typeof fetch
    const http = createHttp({
      baseUrl: 'http://example.test',
      timeoutMs: 20,
      transport: createFetchTransport(errorBodyFetch),
    })

    const error = await http.get('/x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect(error).not.toBeInstanceOf(HttpError)
  })
})

describe('abort reason — retry', () => {
  it('a timeout during the backoff surfaces as the TimeoutError, not the earlier network error', async () => {
    let attempts = 0
    const flaky: Transport = (req) => {
      attempts++
      return Promise.reject(new NetworkError(new Error('offline'), req))
    }
    const http = createHttp({
      baseUrl: 'http://example.test',
      timeoutMs: 30,
      use: [retry({ limit: 3, backoff: () => 10_000 })],
      transport: flaky,
    })

    const error = await http.get('/x').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect(attempts).toBe(1)
  })

  it('never retries a request the client timed out', async () => {
    let attempts = 0
    const counting: Transport = (req) => {
      attempts++
      return hang(req)
    }
    const http = createHttp({
      baseUrl: 'http://example.test',
      timeoutMs: 20,
      use: [retry({ limit: 3, backoff: () => 1 })],
      transport: counting,
    })

    await expect(http.get('/x')).rejects.toBeInstanceOf(TimeoutError)
    expect(attempts).toBe(1)
  })

  it('never retries a cancelled request whatever its reason', async () => {
    let attempts = 0
    const counting: Transport = (req) => {
      attempts++
      return hang(req)
    }
    const http = createHttp({
      baseUrl: 'http://example.test',
      use: [retry({ limit: 3, backoff: () => 1 })],
      transport: counting,
    })
    const controller = new AbortController()
    const promise = http.get('/x', { signal: controller.signal }).catch((e: unknown) => e)
    controller.abort(new Error('custom reason'))

    expect(await promise).toBeInstanceOf(AbortError)
    expect(attempts).toBe(1)
  })
  it("never retries a request the caller's own AbortSignal.timeout() ended, and reports the timeout", async () => {
    let attempts = 0
    const counting: Transport = (req) => {
      attempts++
      return hang(req)
    }
    const http = createHttp({
      baseUrl: 'http://example.test',
      use: [retry({ limit: 3, backoff: () => 1 })],
      transport: counting,
    })
    const controller = new AbortController()
    const promise = http.get('/x', { signal: controller.signal }).catch((e: unknown) => e)

    controller.abort(new DOMException('The operation timed out.', 'TimeoutError'))
    expect(await promise).toBeInstanceOf(TimeoutError)
    expect(attempts).toBe(1)
  })
})

/** A middleware that maps every failure to the app's own error, as an app's error layer does. */
class AppError extends Error {
  constructor(readonly kind: 'timeout' | 'cancelled' | 'other') {
    super(kind)
  }
}

const mapErrors: HttpMiddleware = async (req, next) => {
  try {
    return await next(req)
  } catch (error) {
    if (error instanceof TimeoutError) throw new AppError('timeout')
    if (isAbortError(error)) throw new AppError('cancelled')
    throw new AppError('other')
  }
}

// The oracle the native runtimes follow (#4978): PyreonHttpDeadlineTests.swift and PyreonHttpTest.kt's `testDeadline*`
// assert the same timeline and the same message on iOS and Android.
describe('the timeout covers the whole call — the contract the native runtimes reproduce', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('attempts and backoff waits count against ONE deadline, and the attempt in flight is aborted at it', async () => {
    vi.useFakeTimers()
    const attempts: AbortSignal[] = []
    // Each attempt fails after 300 ms unless its signal aborts first (then it rejects with the reason, as fetch does).
    const slow: Transport = (req) =>
      new Promise((_, reject) => {
        attempts.push(req.signal as AbortSignal)
        const t = setTimeout(() => reject(new NetworkError(new Error('offline'), req)), 300)
        req.signal?.addEventListener('abort', () => { clearTimeout(t); reject(req.signal?.reason) }, { once: true })
      })
    const http = createHttp({
      baseUrl: 'https://a.dev',
      timeoutMs: 1000,
      use: [retry({ limit: 5, backoff: () => 200 })],
      transport: slow,
    })
    const settled = http.get('/x').catch((e: unknown) => e)
    // 300 fail, 200 wait, 300 fail (800), 200 wait (1000): the deadline passes as attempt 3 would start.
    await vi.advanceTimersByTimeAsync(999)
    expect(attempts).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    const error = await settled
    expect(error).toBeInstanceOf(TimeoutError)
    expect(attempts).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an attempt in flight at the deadline is aborted with the TimeoutError', async () => {
    vi.useFakeTimers()
    const attempts: AbortSignal[] = []
    let n = 0
    const transport: Transport = (req) =>
      new Promise((_, reject) => {
        attempts.push(req.signal as AbortSignal)
        // Attempt 1 fails at 300; attempt 2 would take 5000.
        const t = setTimeout(() => reject(new NetworkError(new Error('offline'), req)), ++n === 1 ? 300 : 5000)
        req.signal?.addEventListener('abort', () => { clearTimeout(t); reject(req.signal?.reason) }, { once: true })
      })
    const http = createHttp({
      baseUrl: 'https://a.dev',
      timeoutMs: 2000,
      use: [retry({ limit: 5, backoff: () => 750 })],
      transport,
    })
    const settled = http.get('/x').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(2000)
    const error = await settled
    expect(error).toBeInstanceOf(TimeoutError)
    expect(attempts).toHaveLength(2)
    expect(attempts[1]!.aborted).toBe(true)
    expect(attempts[1]!.reason).toBe(error)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('names the request the way PyreonHttpTimeoutError does', async () => {
    const http = createHttp({ baseUrl: 'https://u:p@a.dev', timeoutMs: 25, transport: hang })
    const error = (await http.get('/x', { query: { token: 's' } }).catch((e: unknown) => e)) as TimeoutError
    expect(error).toBeInstanceOf(TimeoutError)
    expect(error.name).toBe('TimeoutError')
    expect(error.message).toBe(
      '[Pyreon] GET https://a.dev/x timed out after 25ms. Pass `timeoutMs` to raise it, or `timeoutMs: false` to disable.',
    )
    expect(String(error)).toBe(`TimeoutError: ${error.message}`)
  })
})

describe('abort reason — a mapper and retry(), in either order', () => {
  for (const [label, use] of [
    ['[mapErrors, retry()]', [mapErrors, retry({ limit: 2, backoff: () => 1 })]],
    ['[retry(), mapErrors]', [retry({ limit: 2, backoff: () => 1 }), mapErrors]],
  ] as const) {
    it(`${label}: a timeout reaches the caller as the mapped error, sent once`, async () => {
      let attempts = 0
      const http = createHttp({
        baseUrl: 'http://example.test',
        timeoutMs: 20,
        use: [...use],
        transport: (req) => {
          attempts++
          return hang(req)
        },
      })

      const error = await http.get('/x').catch((e: unknown) => e)
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).kind).toBe('timeout')
      expect(attempts).toBe(1)
    })

    it(`${label}: a cancellation reaches the caller as the mapped error, sent once`, async () => {
      let attempts = 0
      const http = createHttp({
        baseUrl: 'http://example.test',
        use: [...use],
        transport: (req) => {
          attempts++
          return hang(req)
        },
      })
      const controller = new AbortController()
      const promise = http.get('/x', { signal: controller.signal }).catch((e: unknown) => e)

      controller.abort()
      const error = await promise
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).kind).toBe('cancelled')
      expect(attempts).toBe(1)
    })
  }
})

describe('abort reason — dedupe', () => {
  it('a timed-out caller sees its TimeoutError above dedupe; the shared request aborts with an AbortError', async () => {
    const { use, seen } = observer()
    let shared: HttpRequest | undefined
    const capture: Transport = (req) => {
      shared = req
      return hang(req)
    }
    const http = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [use, dedupe()], transport: capture })

    const error = await http.get('/x').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen[0]?.error).toBe(error)
    expect(shared?.signal?.aborted).toBe(true)
    expect(shared?.signal?.reason).toBeInstanceOf(AbortError)
  })

  it("a caller's own AbortSignal.timeout() leaves dedupe as a TimeoutError", async () => {
    const http = createHttp({ baseUrl: 'http://example.test', use: [dedupe()], transport: hang })
    const controller = new AbortController()
    const promise = http.get('/x', { signal: controller.signal }).catch((e: unknown) => e)

    controller.abort(new DOMException('The operation timed out.', 'TimeoutError'))
    expect(await promise).toBeInstanceOf(TimeoutError)
  })

  it('a mapper ABOVE dedupe() maps a timeout; one below it never sees the caller leave', async () => {
    const above = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [mapErrors, dedupe()], transport: hang })
    const mapped = await above.get('/x').catch((e: unknown) => e)
    expect(mapped).toBeInstanceOf(AppError)
    expect((mapped as AppError).kind).toBe('timeout')

    // dedupe() settles each caller itself, on that caller's own signal: the
    // shared request below it did not fail, so a mapper there has nothing to map.
    const below = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [dedupe(), mapErrors], transport: hang })
    expect(await below.get('/x').catch((e: unknown) => e)).toBeInstanceOf(TimeoutError)
  })
})

describe('abort reason — mock delay', () => {
  it("a delayed mock rejects with the signal's reason", async () => {
    const { use, seen } = observer()
    const mock = createMock([{ path: '/slow', delayMs: 5000, json: {} }])
    const http = createHttp({ baseUrl: 'http://example.test', timeoutMs: 20, use: [use, mock.middleware] })

    const error = await http.get('/slow').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen[0]?.error).toBe(error)
  })

  it("a delayed mock ended by the caller's own timeout signal rejects with a TimeoutError", async () => {
    const mock = createMock([{ path: '/slow', delayMs: 5000, json: {} }])
    const http = createHttp({ baseUrl: 'http://example.test', use: [mock.middleware] })
    const controller = new AbortController()
    const promise = http.get('/slow', { signal: controller.signal }).catch((e: unknown) => e)

    controller.abort(new DOMException('The operation timed out.', 'TimeoutError'))
    expect(await promise).toBeInstanceOf(TimeoutError)
  })
})

describe('abort reason — streams', () => {
  function capturingConnect(): { connect: Parameters<typeof openNdjsonStream>[0]; signals: AbortSignal[] } {
    const signals: AbortSignal[] = []
    return {
      signals,
      connect: (ctx) => {
        signals.push(ctx.signal)
        return new Promise(() => {})
      },
    }
  }

  it('close() aborts the connection with an AbortError', async () => {
    const { connect, signals } = capturingConnect()
    const stream = openNdjsonStream(connect)
    const it = stream[Symbol.asyncIterator]()
    const next = it.next()
    await Promise.resolve()
    stream.close()
    await next
    expect(signals[0]?.aborted).toBe(true)
    expect((signals[0]?.reason as { name?: string } | undefined)?.name).toBe('AbortError')
  })

  it("an external abort passes its reason through to the connection's signal", async () => {
    const { connect, signals } = capturingConnect()
    const external = new AbortController()
    const stream = openNdjsonStream(connect, { signal: external.signal })
    const it = stream[Symbol.asyncIterator]()
    const next = it.next()
    await Promise.resolve()
    const reason = { why: 'route changed' }
    external.abort(reason)
    await next
    expect(signals[0]?.reason).toBe(reason)
  })

  it("an external timeout (AbortSignal.timeout()) ends the stream with a TimeoutError, not silence", async () => {
    const { connect } = capturingConnect()
    const external = new AbortController()
    const statuses: string[] = []
    const stream = openNdjsonStream(connect, { signal: external.signal, onStatus: (s) => statuses.push(s) })
    const it = stream[Symbol.asyncIterator]()
    const next = it.next().catch((e: unknown) => e)
    await Promise.resolve()
    const reason = new DOMException('The operation timed out.', 'TimeoutError')
    external.abort(reason)

    const error = await next
    expect(error).toBeInstanceOf(TimeoutError)
    expect((error as TimeoutError).cause).toBe(reason)
    expect(statuses.at(-1)).toBe('error')
  })

  // The consumer is inside its loop body (the generator is suspended at a
  // `yield`) when the deadline passes. Its next pull must throw, not report a
  // normal end.
  it('an external timeout that fires while the consumer is busy still throws on the next pull', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"n":1}\n{"n":2}\n'))
      },
    })
    const external = new AbortController()
    const statuses: string[] = []
    const stream = openNdjsonStream<{ n: number }>(() => Promise.resolve(body), {
      signal: external.signal,
      onStatus: (s) => statuses.push(s),
    })
    const it = stream[Symbol.asyncIterator]()

    const first = await it.next()
    expect(first.value).toEqual({ n: 1 })

    const reason = new DOMException('The operation timed out.', 'TimeoutError')
    external.abort(reason)

    const error = await it.next().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect((error as TimeoutError).cause).toBe(reason)
    expect(statuses.at(-1)).toBe('error')
  })
})

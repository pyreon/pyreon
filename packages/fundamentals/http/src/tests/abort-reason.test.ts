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
import { describe, expect, it } from 'vitest'
import { createHttp } from '../client'
import { AbortError, HttpError, NetworkError, TimeoutError } from '../errors'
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
    const http = createHttp({ baseUrl: 'http://example.test', timeout: 20, use: [use], transport: hang })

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
    const http = createHttp({ baseUrl: 'http://example.test', timeout: 20, use: [map], transport: hang })
    await expect(http.get('/slow')).rejects.toBeInstanceOf(NoAnswer)
  })

  it("a caller's cancellation passes the caller's reason through unchanged", async () => {
    const { use, seen } = observer()
    const http = createHttp({ baseUrl: 'http://example.test', timeout: 5000, use: [use], transport: hang })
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
      timeout: 20,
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

  it("a caller's own AbortSignal.timeout() is a cancellation, not a NetworkError", async () => {
    const http = createHttp({ baseUrl: 'http://example.test', transport: createFetchTransport(hangingFetch) })
    const signal = AbortSignal.timeout(10)
    await expect(http.get('/slow', { signal })).rejects.toBeInstanceOf(AbortError)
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
      timeout: 20,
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
      timeout: 30,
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
      timeout: 20,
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
})

describe('abort reason — dedupe', () => {
  it('a timed-out caller sees its TimeoutError above dedupe; the shared request aborts with an AbortError', async () => {
    const { use, seen } = observer()
    let shared: HttpRequest | undefined
    const capture: Transport = (req) => {
      shared = req
      return hang(req)
    }
    const http = createHttp({ baseUrl: 'http://example.test', timeout: 20, use: [use, dedupe()], transport: capture })

    const error = await http.get('/x').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen[0]?.error).toBe(error)
    expect(shared?.signal?.aborted).toBe(true)
    expect(shared?.signal?.reason).toBeInstanceOf(AbortError)
  })
})

describe('abort reason — mock delay', () => {
  it("a delayed mock rejects with the signal's reason", async () => {
    const { use, seen } = observer()
    const mock = createMock([{ path: '/slow', delay: 5000, json: {} }])
    const http = createHttp({ baseUrl: 'http://example.test', timeout: 20, use: [use, mock.middleware] })

    const error = await http.get('/slow').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect(seen[0]?.error).toBe(error)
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
})

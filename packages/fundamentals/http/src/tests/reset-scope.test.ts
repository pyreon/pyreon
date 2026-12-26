/**
 * `resetScope('user')` ends what this package has in flight: every request
 * settles with an AbortError, none is sent again, and nothing of one user's
 * request is shared with the next user's.
 */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { AbortError, TimeoutError } from '../errors'
import { inFlight } from '../in-flight'
import { bearer, dedupe, refresh, retry } from '../middleware'
import { openEventStream, type StreamStatus } from '../stream'
import { toHttpResponse } from '../transport'
import type { HttpRequest, HttpResponse, Transport } from '../types'

const answer = (body: string, request: HttpRequest, status = 200): HttpResponse =>
  toHttpResponse(new Response(body, { status }), request)

/** Answers when told to, and pays no attention to the signal: the worst case. */
function slowServer() {
  const waiting: { url: string; send: (body: string, status?: number) => void }[] = []
  const transport: Transport = (request) =>
    new Promise((resolve) => {
      waiting.push({ url: request.url, send: (body, status) => resolve(answer(body, request, status)) })
    })

  return { transport, waiting }
}

/** Like `fetch`: rejects as soon as the signal aborts. */
const hanging: Transport = (request) =>
  new Promise((_, reject) => {
    request.signal!.addEventListener('abort', () => reject(request.signal!.reason))
  })

const outcome = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => 'answered',
    (err: unknown) => err,
  )

describe('requests in flight at a reset', () => {
  it('settle with an AbortError, reads and writes, also without a timeout or a signal', async () => {
    const api = createHttp({ transport: hanging, timeoutMs: false })
    const all = [api.get('/me'), api.post('/save', { json: {} }), api.get('/x').json((v) => v)].map(outcome)
    await vi.waitFor(() => expect(inFlight().size).toBe(3))
    await resetScope('user')

    for (const settled of await Promise.all(all)) expect(settled).toBeInstanceOf(AbortError)
    expect(inFlight().size).toBe(0)
  })

  it('are cancelled while the body is still being read', async () => {
    let push!: ReadableStreamDefaultController<Uint8Array>
    const transport: Transport = async (request) =>
      toHttpResponse(new Response(new ReadableStream({ start: (c) => void (push = c) })), request)
    const read = outcome(createHttp({ transport }).get('/me').json((v) => v))
    await vi.waitFor(() => expect(push).toBeDefined())
    push.enqueue(new TextEncoder().encode('{"name":'))
    await new Promise((r) => setTimeout(r, 5))
    await resetScope('user')

    expect(await read).toBeInstanceOf(AbortError)
  })

  it('drop an answer that still arrives, from a transport that ignores the signal', async () => {
    const { transport, waiting } = slowServer()
    const got = outcome(createHttp({ transport }).get('/me'))
    await vi.waitFor(() => expect(waiting).toHaveLength(1))
    await resetScope('user')
    waiting[0]!.send('Ada')

    expect(await got).toBeInstanceOf(AbortError)
  })

  it('are not retried', async () => {
    const calls = vi.fn(hanging)
    const got = outcome(createHttp({ transport: calls, use: [retry({ limit: 3, backoff: () => 0 })] }).get('/me'))
    await vi.waitFor(() => expect(calls).toHaveBeenCalledTimes(1))
    await resetScope('user')

    expect(await got).toBeInstanceOf(AbortError)
    await new Promise((r) => setTimeout(r, 10))
    expect(calls).toHaveBeenCalledTimes(1)
  })

  it('leave nothing behind when they settle on their own', async () => {
    const api = createHttp({ transport: async (request) => answer('{}', request) })
    await api.get('/a').json((v) => v)
    await api.get('/b')
    expect(inFlight().size).toBe(0)
  })
})

describe('what requests share', () => {
  it("dedupe() does not give the next user the last one's answer", async () => {
    const { transport, waiting } = slowServer()
    const api = createHttp({ transport, use: [dedupe()] })
    const ada = outcome(api.get('/me').text())
    await vi.waitFor(() => expect(waiting).toHaveLength(1))
    await resetScope('user')
    const bob = api.get('/me').text()
    await vi.waitFor(() => expect(waiting).toHaveLength(2))
    waiting[0]!.send('Ada')
    waiting[1]!.send('Bob')

    expect(await ada).toBeInstanceOf(AbortError)
    expect(await bob).toBe('Bob')
  })

  it("refresh() does not let the next user join the last one's refresh", async () => {
    const refreshed: ((ok: boolean) => void)[] = []
    let token = 'ada-old'
    const sent: (string | null)[] = []
    const api = createHttp({
      transport: async (request) => {
        sent.push(request.headers.get('authorization'))
        return answer('ok', request, sent.at(-1)?.endsWith('-old') ? 401 : 200)
      },
      use: [refresh({ refresh: () => new Promise((r) => refreshed.push(r)) }), bearer(() => token)],
    })
    const ada = outcome(api.get('/me'))
    await vi.waitFor(() => expect(refreshed).toHaveLength(1))
    await resetScope('user')
    token = 'bob-old'
    const bob = api.get('/me')
    await vi.waitFor(() => expect(refreshed).toHaveLength(2))
    refreshed[0]!(true)

    expect(await ada).toBeInstanceOf(AbortError)
    token = 'bob-new'
    refreshed[1]!(true)
    expect((await bob).status).toBe(200)
    expect(sent).toEqual(['Bearer ada-old', 'Bearer bob-old', 'Bearer bob-new'])
  })
})

it("refresh() ends its own request too, so a token that comes later is not stored, and nothing is sent again", async () => {
  let stored = ''
  let arrive!: (token: string) => void
  let ends!: AbortSignal
  const send = vi.fn(async (request: HttpRequest) => answer('', request, 401))
  const api = createHttp({
    transport: send,
    use: [
      refresh({
        refresh: async (signal) => {
          ends = signal
          const token = await new Promise<string>((r) => (arrive = r))
          signal.throwIfAborted()
          stored = token
        },
      }),
    ],
  })
  const ada = outcome(api.get('/me'))
  await vi.waitFor(() => expect(ends).toBeDefined())
  await resetScope('user')
  expect(ends.aborted).toBe(true)
  arrive('of Ada')
  expect(await ada).toBeInstanceOf(AbortError)
  await new Promise((r) => setTimeout(r, 5))
  expect([stored, send.mock.calls.length, inFlight().size]).toEqual(['', 1, 0])
})

const line = new TextEncoder().encode('data: 1\n\n')

describe('streams at a reset', () => {
  it('end, and do not connect again', async () => {
    const connect = vi.fn(async () => new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(line) }))
    const seen: unknown[] = []
    const status: StreamStatus[] = []
    const reading = (async () => {
      for await (const event of openEventStream(connect, { reconnect: { delayMs: 1 }, onStatus: (s) => void status.push(s) })) {
        seen.push(event.data)
      }
    })()
    await vi.waitFor(() => expect(seen).toEqual([1]))
    await resetScope('user')
    await reading
    await new Promise((r) => setTimeout(r, 10))

    expect(status).toEqual(['connecting', 'open', 'closed'])
    expect(connect).toHaveBeenCalledTimes(1)
    expect(inFlight().size).toBe(0)
  })

  it('leave nothing behind when they end on their own, or the reader stops', async () => {
    const twice = async () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(line)
          c.enqueue(line)
          c.close()
        },
      })
    let read = 0
    for await (const _ of openEventStream(twice, { reconnect: false })) read++
    expect(read).toBe(2)
    expect(inFlight().size).toBe(0)
    for await (const _ of openEventStream(twice, { reconnect: false })) {
      expect(inFlight().size).toBe(1)
      break
    }
    expect(inFlight().size).toBe(0)
  })

  it('end while they wait to connect again', async () => {
    const connect = vi.fn(async () => {
      throw Object.assign(new Error('down'), { status: 503 })
    })
    const status: StreamStatus[] = []
    const reading = (async () => {
      const stream = openEventStream(connect, { reconnect: { delayMs: 20, shouldRetry: () => true }, onStatus: (s) => void status.push(s) })
      for await (const _ of stream);
    })()
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(1))
    await resetScope('user')
    await reading
    await new Promise((r) => setTimeout(r, 40))

    expect(status.at(-1)).toBe('closed')
    expect(connect).toHaveBeenCalledTimes(1)
  })
})

describe('in a build that knows of no users', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('nothing waits for a reset, and the caller, a timeout and close() end things as ever', async () => {
    vi.stubGlobal('__PYREON_USERS__', false)
    const api = createHttp({ transport: hanging, timeoutMs: false })
    const caller = new AbortController()
    const stopped = outcome(api.get('/a', { signal: caller.signal }))
    const late = outcome(api.get('/b', { timeoutMs: 5 }))
    const stream = openEventStream(async () => new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(line) }))
    const events = stream[Symbol.asyncIterator]()
    expect((await events.next()).value?.data).toBe(1)
    expect(inFlight().size).toBe(0)
    caller.abort()
    stream.close()

    expect(await stopped).toBeInstanceOf(AbortError)
    expect(await late).toBeInstanceOf(TimeoutError)
    expect((await events.next()).done).toBe(true)
  })
})

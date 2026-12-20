/**
 * The DEFAULT transport — the code path every real consumer takes.
 *
 * Every other suite runs against mock middleware, which short-circuits
 * before `fetch` is ever reached. That makes this file load-bearing: without
 * it, the one component that ships to production would be the one component
 * with no coverage.
 */

import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { AbortError, NetworkError } from '../errors'
import { createFetchTransport, fetchTransport, toHttpResponse } from '../transport'
import type { HttpRequest } from '../types'

const request = (overrides: Partial<HttpRequest> = {}): HttpRequest => ({
  method: 'GET',
  url: 'https://api.test/x',
  headers: new Headers({ 'x-t': 'v' }),
  body: null,
  signal: undefined,
  credentials: undefined,
  meta: {},
  ...overrides,
})

describe('createFetchTransport', () => {
  it('passes method, url, headers and body through to fetch', async () => {
    const impl = vi.fn(async () => new Response('{}', { status: 200 }))
    const transport = createFetchTransport(impl as unknown as typeof fetch)

    await transport(request({ method: 'POST', body: '{"a":1}' }))

    const [url, init] = impl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.test/x')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"a":1}')
    expect(new Headers(init.headers).get('x-t')).toBe('v')
  })

  it('omits signal and credentials when unset rather than sending undefined', async () => {
    const impl = vi.fn(async () => new Response('{}'))
    await createFetchTransport(impl as unknown as typeof fetch)(request())

    const [, init] = impl.mock.calls[0] as unknown as [string, RequestInit]
    expect('signal' in init).toBe(false)
    expect('credentials' in init).toBe(false)
  })

  it('forwards signal and credentials when set', async () => {
    const impl = vi.fn(async () => new Response('{}'))
    const controller = new AbortController()
    await createFetchTransport(impl as unknown as typeof fetch)(
      request({ signal: controller.signal, credentials: 'include' }),
    )

    const [, init] = impl.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBe(controller.signal)
    expect(init.credentials).toBe('include')
  })

  it('maps a fetch rejection to NetworkError — not a bare TypeError', async () => {
    const impl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const error = await createFetchTransport(impl as unknown as typeof fetch)(request()).catch(
      (e: unknown) => e,
    )

    expect(error).toBeInstanceOf(NetworkError)
    expect((error as NetworkError).cause).toBeInstanceOf(TypeError)
    expect((error as NetworkError).message).toContain('https://api.test/x')
  })

  it('passes a fetch implementation’s error that carries a `status` through unchanged (#5195)', async () => {
    // A fetcher that read a 409 and threw its own typed error had a response:
    // it is not a transport failure, and must not be relabelled as one.
    class Conflict extends Error {
      readonly status = 409
      readonly code = 'name_taken'
    }
    const thrown = new Conflict('name_taken')
    const impl = vi.fn(async () => {
      throw thrown
    })
    const error = await createFetchTransport(impl as unknown as typeof fetch)(request()).catch(
      (e: unknown) => e,
    )

    expect(error).toBe(thrown)
    expect(error).not.toBeInstanceOf(NetworkError)
  })

  it.each([
    ['node-fetch FetchError', Object.assign(new Error('request failed, reason: ECONNRESET'), { name: 'FetchError', type: 'system' })],
    ['a fetcher’s own timeout', new DOMException('The operation timed out.', 'TimeoutError')],
    ['a plain Error', new Error('Network connection lost.')],
    ['a non-Error value', 'nope'],
    ['a TypeError from another realm', runInNewContext("new TypeError('Failed to fetch')")],
  ])('any other rejection is a NetworkError with the original as cause: %s', async (_label, thrown) => {
    const error = await createFetchTransport((async () => {
      throw thrown
    }) as unknown as typeof fetch)(request()).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(NetworkError)
    expect((error as NetworkError).cause).toBe(thrown)
  })

  it('maps a DOMException abort to AbortError, keeping it out of NetworkError', async () => {
    const impl = vi.fn(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError')
    })
    const error = await createFetchTransport(impl as unknown as typeof fetch)(request()).catch(
      (e: unknown) => e,
    )

    expect(error).toBeInstanceOf(AbortError)
    expect(error).not.toBeInstanceOf(NetworkError)
  })

  it('reports a missing global fetch as a NetworkError with a readable message', async () => {
    const original = globalThis.fetch
    // @ts-expect-error — deliberately removing the global to model a
    // runtime (an older Node, a stripped worker) that has no fetch.
    delete globalThis.fetch

    const error = await fetchTransport(request()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NetworkError)
    expect((error as NetworkError).message).toContain('no global `fetch`')

    globalThis.fetch = original
  })

  it('preserves a non-2xx response instead of rejecting — the client decides', async () => {
    const impl = vi.fn(async () => new Response('{}', { status: 500 }))
    const response = await createFetchTransport(impl as unknown as typeof fetch)(request())

    expect(response.status).toBe(500)
    expect(response.ok).toBe(false)
  })
})

describe('toHttpResponse', () => {
  it('mirrors the WHATWG response and links back to the request', () => {
    const raw = new Response('{}', { status: 201, headers: { 'x-r': '1' } })
    const req = request()
    const response = toHttpResponse(raw, req)

    expect(response.raw).toBe(raw)
    expect(response.status).toBe(201)
    expect(response.ok).toBe(true)
    expect(response.headers.get('x-r')).toBe('1')
    expect(response.request).toBe(req)
  })
})

describe('end-to-end through the default transport', () => {
  it('runs a real client against an injected fetch', async () => {
    const impl = vi.fn(async () => new Response(JSON.stringify({ id: '1' }), { status: 200 }))
    const api = createHttp({
      baseUrl: 'https://api.test',
      transport: createFetchTransport(impl as unknown as typeof fetch),
    })

    expect(await api.get('/users/:id', { params: { id: '1' } }).json()).toEqual({ id: '1' })
    expect((impl.mock.calls[0] as unknown as [string])[0]).toBe('https://api.test/users/1')
  })

  it('defaults to the shared fetch transport when none is configured', async () => {
    const original = globalThis.fetch
    const impl = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
    globalThis.fetch = impl as unknown as typeof fetch

    const api = createHttp({ baseUrl: 'https://api.test' })
    expect(await api.get('/x').json()).toEqual({ ok: true })

    globalThis.fetch = original
  })
})

describe('body wiring mark (fetchTransport → readUnderSignal)', () => {
  it('marks a fetch-produced body as wired to the request signal, and a swapped body as not', async () => {
    const { bodySignalOf, createFetchTransport } = await import('../transport')
    const controller = new AbortController()
    const transport = createFetchTransport(async () => new Response('{"a":1}'))
    const req = {
      method: 'GET', url: 'https://x.test/a', baseUrl: undefined, headers: new Headers(), body: null,
      signal: controller.signal, credentials: undefined, meta: {},
    } as unknown as Parameters<typeof transport>[0]
    const res = await transport(req)
    expect(bodySignalOf(res)).toBe(controller.signal)
    // A middleware that swaps the body (dedupe's clone) carries the marks over
    // with the spread — they must no longer match, so the read keeps its race.
    expect(bodySignalOf({ ...res, raw: res.raw.clone() })).toBeUndefined()
    // No signal on the request → nothing to be wired to.
    const bare = await transport({ ...req, signal: undefined } as typeof req)
    expect(bodySignalOf(bare)).toBeUndefined()
  })
})

/**
 * #5195, the rule for what a rejection from an injected `fetch` means. Only a
 * transport failure (no answer came back) becomes a `NetworkError` and is
 * replayed by `retry()`; an error the app clearly typed passes through
 * untouched and is never retried. Each shape is checked through the real fetch
 * transport AND through `retry()`, in both directions.
 */
import { describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { NetworkError, isTransportFailure } from '../errors'
import { retry } from '../middleware/retry'
import { createFetchTransport } from '../transport'

class AppError extends Error {}
const withFields = (fields: Record<string, unknown>) => Object.assign(new Error('failed'), fields)

const TRANSPORT: [string, unknown][] = [
  ['a TypeError', new TypeError('Failed to fetch')],
  ['a TypeError from another realm', { name: 'TypeError', message: 'Failed to fetch' }],
  ['an error named FetchError', withFields({ name: 'FetchError', type: 'system' })],
  ['an error named NetworkError', withFields({ name: 'NetworkError' })],
  ...['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'EPIPE', 'UND_ERR_SOCKET'].map(
    (code): [string, unknown] => [`code ${code}`, withFields({ code })],
  ),
  ['a non-abort DOMException', new DOMException('The operation timed out.', 'TimeoutError')],
  ['a bare Error', new Error('Network connection lost.')],
  ['a bare Error with a cause', new Error('fetch failed', { cause: new Error('socket') })],
  ['status: 0', withFields({ status: 0 })],
  ['a thrown string', 'nope'],
]

const TYPED: [string, unknown][] = [
  ['a custom error class', new AppError('name_taken')],
  ["code: 'name_taken'", withFields({ code: 'name_taken' })],
  ['statusCode: 409', withFields({ statusCode: 409 })],
  ["status: '409'", withFields({ status: '409' })],
  ['status: 409', withFields({ status: 409 })],
  ['a ky-style response', withFields({ response: { status: 409 } })],
  ['a plain object with data', { code: 'name_taken' }],
]

const failingFetch = (thrown: unknown) =>
  vi.fn(async () => {
    throw thrown
  })

describe('isTransportFailure', () => {
  it.each(TRANSPORT)('%s is a transport failure', (_label, error) => {
    expect(isTransportFailure(error)).toBe(true)
  })
  it.each(TYPED)('%s is an error the app typed', (_label, error) => {
    expect(isTransportFailure(error)).toBe(false)
  })
})

describe('the fetch transport', () => {
  it.each(TRANSPORT)('wraps %s in a NetworkError with it as cause', async (_label, thrown) => {
    const error = await createFetchTransport(failingFetch(thrown) as unknown as typeof fetch)({
      method: 'GET',
      url: 'https://api.test/x',
      headers: new Headers(),
      body: null,
      signal: undefined,
      credentials: undefined,
      meta: {},
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(NetworkError)
    expect((error as NetworkError).cause).toBe(thrown)
  })

  it.each(TYPED)('passes %s through untouched', async (_label, thrown) => {
    const error = await createFetchTransport(failingFetch(thrown) as unknown as typeof fetch)({
      method: 'GET',
      url: 'https://api.test/x',
      headers: new Headers(),
      body: null,
      signal: undefined,
      credentials: undefined,
      meta: {},
    }).catch((e: unknown) => e)
    expect(error).toBe(thrown)
  })
})

describe('retry()', () => {
  const api = (impl: ReturnType<typeof failingFetch>) =>
    createHttp({
      transport: createFetchTransport(impl as unknown as typeof fetch),
      use: [retry({ limit: 2, backoff: () => 0 })],
    })

  it.each(TRANSPORT)('replays %s', async (_label, thrown) => {
    const impl = failingFetch(thrown)
    await expect(api(impl).get('/x')).rejects.toBeInstanceOf(NetworkError)
    expect(impl).toHaveBeenCalledTimes(3)
  })

  it.each(TYPED)('never replays %s', async (_label, thrown) => {
    const impl = failingFetch(thrown)
    const error = await api(impl)
      .get('/x')
      .catch((e: unknown) => e)
    expect(error).toBe(thrown)
    expect(impl).toHaveBeenCalledTimes(1)
  })
})

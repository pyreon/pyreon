/**
 * The browser half of the query transfer in a PRODUCTION build: it takes the
 * page's data as in dev (`query-transfer.test.tsx`). `NODE_ENV` is set before
 * the package loads, because its dev-only tables are made (or not) at load.
 */
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { QueryClient } from '../index'

const before = vi.hoisted(() => {
  const { NODE_ENV } = process.env
  process.env.NODE_ENV = 'production'

  return NODE_ENV
})

afterAll(() => {
  process.env.NODE_ENV = before ?? 'test'
})

const g = globalThis as { __PYREON_TRANSFER__?: unknown[] }

afterEach(() => {
  delete g.__PYREON_TRANSFER__
  vi.restoreAllMocks()
})

it('a client takes the data, and a second one starts empty, silently', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  g.__PYREON_TRANSFER__ = [{ k: 'query', v: { '["me"]': { d: 'ann', t: 1000 } } }]
  expect(new QueryClient().getQueryData(['me'])).toBe('ann')
  expect(new QueryClient().getQueryData(['me'])).toBeUndefined()
  expect(warn).not.toHaveBeenCalled()
})

it('a query that cannot be applied is reported by its hash, and the others arrive', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  g.__PYREON_TRANSFER__ = [{ k: 'query', v: { '["bad"]': { d: '{', t: 1000 }, '["good"]': { d: '1', t: 1000 } } }]
  const client = new QueryClient({ defaultOptions: { hydrate: { deserializeData: (d: string) => JSON.parse(d) as unknown } } })
  expect(client.getQueryData(['good'])).toBe(1)
  expect(client.getQueryData(['bad'])).toBeUndefined()
  expect(error.mock.calls).toEqual([['[Pyreon] query ["bad"]:', expect.any(SyntaxError)]])
})

// @vitest-environment node
//
// A seed made BEFORE `@pyreon/runtime-server` is loaded (startup code imported
// ahead of the server) is kept, and a browser does not keep a second copy of
// seeded data: with no request reader, `mount()` moves the seed into the
// client and drops it. This file imports `@pyreon/runtime-server` only after
// the seeding, so it must not import anything that loads it statically.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { QueryClient } from '../index'

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

// Runs first: no request reader is installed yet (a browser looks the same).
it('with no request reader: the data reads through, and mount() moves it in and drops the seed', async () => {
  const client = new QueryClient()
  await client.prefetchForEveryRequest({ queryKey: ['cfg'], queryFn: async () => ({ site: 'public' }) })
  expect(client.getQueryData(['cfg'])).toEqual({ site: 'public' })
  client.mount()
  try {
    // A cache-level clear drops the client's copy; only a seed still held would bring it back.
    client.getQueryCache().clear()
    expect(client.getQueryData(['cfg']), 'the seed was dropped at mount').toBeUndefined()
    // After mount it is an ordinary write.
    await client.prefetchForEveryRequest({ queryKey: ['later'], queryFn: async () => 'l' })
    expect(client.getQueryCache().getAll().map((q) => q.state.data)).toEqual(['l'])
  } finally {
    client.unmount()
  }
})

it('seeded before @pyreon/runtime-server is loaded: every request still starts from it', async () => {
  const client = new QueryClient()
  await client.prefetchForEveryRequest({ queryKey: ['cfg'], queryFn: async () => ({ site: 'public' }) })
  const { runWithRequestContext } = await import('@pyreon/runtime-server')
  expect(await runWithRequestContext(async () => client.getQueryData(['cfg']))).toEqual({ site: 'public' })
  expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => /did not get the data/.test(m))).toEqual([])
})

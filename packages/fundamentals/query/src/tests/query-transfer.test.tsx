/**
 * The browser half of the query transfer (`receive` in `client.ts`): a
 * `QueryClient` starts with the query data the page carries, as if it had
 * fetched each query when the server did. What the server sends is
 * `query-transfer.ssr.test.ts`; a real page in real Chromium is
 * `query-transfer.browser.test.ts`.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useInfiniteQuery, useQuery } from '../index'

const g = globalThis as { __PYREON_TRANSFER__?: unknown[] }
const HASH = '["me"]'
const queued = (v: Record<string, unknown>, k = 'query') => ({ k, v: v as unknown })

let unmount: (() => void) | undefined

beforeEach(() => {
  delete g.__PYREON_TRANSFER__
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Mount a component that shows `['me']`; the text of its first render and the fetches it made. */
function show(client: QueryClient, staleTime: number): { first: string; text: () => string; queryFn: ReturnType<typeof vi.fn> } {
  const queryFn = vi.fn(async () => 'from the browser')
  const el = document.createElement('div')
  const Me = () => {
    const me = useQuery(() => ({ queryKey: ['me'], queryFn, staleTime }))

    return h('p', null, () => me.data() ?? 'pending')
  }
  unmount = mount(h(QueryClientProvider, { client }, h(Me, null)), el)

  return { first: el.textContent!, text: () => el.textContent!, queryFn }
}

describe('a client starts with the data of the page', () => {
  it('the first render has it, and fresh data is not fetched again', async () => {
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 'from the server', t: Date.now() - 1000 } })]
    const { first, queryFn } = show(new QueryClient(), 60_000)
    expect(first).toBe('from the server')
    await new Promise((r) => setTimeout(r, 10))
    expect(queryFn).not.toHaveBeenCalled()
  })

  it('`staleTime` counts from when the SERVER fetched it: stale data shows, then is fetched again', async () => {
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 'from the server', t: Date.now() - 10_000 } })]
    const { first, text, queryFn } = show(new QueryClient(), 5_000)
    expect(first).toBe('from the server')
    expect(queryFn).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(text()).toBe('from the browser'))
  })

  it('a server clock ahead of this one counts as now', () => {
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 1, t: Date.now() + 3_600_000 } })]
    const client = new QueryClient()
    expect(client.getQueryState(['me'])!.dataUpdatedAt).toBeLessThanOrEqual(Date.now())
    expect(client.getQueryState(['me'])!.data).toBe(1)
  })

  it('newer data the client already has stays; older data gives way', () => {
    g.__PYREON_TRANSFER__ = []
    const client = new QueryClient()
    client.setQueryData(['new'], 'mine', { updatedAt: 2000 })
    client.setQueryData(['old'], 'mine', { updatedAt: 500 })
    g.__PYREON_TRANSFER__.push(queued({ '["new"]': { d: 'page', t: 1000 }, '["old"]': { d: 'page', t: 1000 } }))
    expect(client.getQueryData(['new'])).toBe('mine')
    expect(client.getQueryData(['old'])).toBe('page')
  })

  it('a query with a hash of its own is found by that hash', () => {
    g.__PYREON_TRANSFER__ = [queued({ mine: { d: 1, t: 1000, k: ['me', 1] } })]
    const query = new QueryClient().getQueryCache().get('mine')!
    expect(query.queryKey).toEqual(['me', 1])
    expect(query.state.data).toBe(1)
  })

  it('an infinite query goes on from its last page', async () => {
    g.__PYREON_TRANSFER__ = [queued({ '["pages"]': { d: { pages: ['p0'], pageParams: [0] }, t: Date.now(), i: 1 } })]
    const client = new QueryClient()
    expect(client.getQueryCache().find({ queryKey: ['pages'] })!.queryType).toBe('infinite')
    let pages!: ReturnType<typeof useInfiniteQuery<string, Error, string[], number>>
    const Pages = () => {
      pages = useInfiniteQuery<string, Error, string[], number>(() => ({
        queryKey: ['pages'],
        queryFn: async ({ pageParam }) => `p${pageParam}`,
        initialPageParam: 0,
        getNextPageParam: (_last, all) => all.length,
        staleTime: 60_000,
      }))

      return h('p', null, () => pages.data()?.pages.join())
    }
    const el = document.createElement('div')
    unmount = mount(h(QueryClientProvider, { client }, h(Pages, null)), el)
    expect(el.textContent).toBe('p0')
    await pages.fetchNextPage()
    await vi.waitFor(() => expect(el.textContent).toBe('p0,p1'))
  })

  it("`deserializeData` of the client undoes the server's `serializeData`", () => {
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 0, t: 1000 } })]
    const client = new QueryClient({ defaultOptions: { hydrate: { deserializeData: (ms: number) => new Date(ms) } } })
    expect(client.getQueryData(['me'])).toEqual(new Date(0))
  })
})

describe('one query cannot take the others with it', () => {
  it('a `deserializeData` that throws on one query: it is fetched again, the others are there', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    g.__PYREON_TRANSFER__ = [queued({ '["bad"]': { d: '{', t: 1000 }, '["good"]': { d: '1', t: 1000 } })]
    const client = new QueryClient({ defaultOptions: { hydrate: { deserializeData: (d: string) => JSON.parse(d) as unknown } } })
    expect(client.getQueryData(['good'])).toBe(1)
    expect(client.getQueryData(['bad'])).toBeUndefined()
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('["bad"]')
  })

  it.each([['null', null], ['nothing', undefined], ['a number', 1]])('an entry that is %s: the queries after it are there', (_name, entry) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    g.__PYREON_TRANSFER__ = [queued({ '["bad"]': entry, '["good"]': { d: 1, t: 1000 } })]
    const client = new QueryClient()
    expect(client.getQueryData(['good'])).toBe(1)
    expect(client.getQueryData(['bad'])).toBeUndefined()
    expect(error).toHaveBeenCalledTimes(entry === 1 ? 0 : 1)
  })

  it('a subclass whose getQueryCache() reads a private field starts empty, with one error, and works', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    class Counting extends QueryClient {
      #calls = 0

      override getQueryCache() {
        this.#calls++

        return super.getQueryCache()
      }

      get calls() {
        return this.#calls
      }
    }
    g.__PYREON_TRANSFER__ = [queued({ '["a"]': { d: 1, t: 1000 }, '["b"]': { d: 2, t: 1000 } })]
    const client = new Counting()
    expect(error).toHaveBeenCalledTimes(1)
    client.setQueryData(['a'], 'mine')
    expect(client.getQueryData(['a'])).toBe('mine')
    expect(client.calls).toBeGreaterThan(0)
  })
})

describe('nothing is left behind', () => {
  it('the queue lets go of what a client took', () => {
    const entry = queued({ [HASH]: { d: 'big', t: 1000 } })
    g.__PYREON_TRANSFER__ = [entry]
    expect(new QueryClient().getQueryData(['me'])).toBe('big')
    expect(entry.v).toBeUndefined()
  })

  it('a query no component uses is collected after its gcTime, like any other', () => {
    vi.useFakeTimers()
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 1, t: Date.now() } })]
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 1000 } } })
    expect(client.getQueryCache().getAll().length).toBe(1)
    vi.advanceTimersByTime(1001)
    expect(client.getQueryCache().getAll()).toEqual([])
  })
})

describe('more than one client', () => {
  it('a named client takes its own data, an unnamed one the rest, `false` none', () => {
    const page = () => [queued({ [HASH]: { d: 'app', t: 1000 } }), queued({ [HASH]: { d: 'admin', t: 1000 } }, 'query:admin')]
    g.__PYREON_TRANSFER__ = page()
    expect(new QueryClient({ transferKey: false }).getQueryData(['me'])).toBeUndefined()
    expect(new QueryClient({ transferKey: 'admin' }).getQueryData(['me'])).toBe('admin')
    expect(new QueryClient().getQueryData(['me'])).toBe('app')
  })

  it('dev: a second unnamed client is told that the first one took the data, once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    void new QueryClient() // Takes the warning an earlier test's page may have left.
    warn.mockClear()
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 1, t: 1000 } })]
    void new QueryClient()
    expect(warn).not.toHaveBeenCalled()
    void new QueryClient({ transferKey: false })
    expect(warn).not.toHaveBeenCalled()
    void new QueryClient()
    void new QueryClient()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('transferKey')
  })
})

describe('the user of the page signs out', () => {
  it('his data that is still in the page, or streams in later, reaches no client; a new client warns about nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = (d: string) => [queued({ [HASH]: { d, t: 1000 } }), queued({ [HASH]: { d, t: 1000 } }, 'query:admin')]
    g.__PYREON_TRANSFER__ = page('Ada')
    const client = new QueryClient()
    expect(client.getQueryData(['me'])).toBe('Ada')
    warn.mockClear()
    await resetScope('user')
    g.__PYREON_TRANSFER__.push(...page('Ada, late'))
    const clients = [client, new QueryClient(), new QueryClient({ transferKey: 'admin' })]
    g.__PYREON_TRANSFER__.push(...page('Ada, later'))
    expect(clients.map((c) => c.getQueryData(['me']))).toEqual([undefined, undefined, undefined])
    expect(warn).not.toHaveBeenCalled()
  })

  it('a page that loaded after that keeps its data, also what still streams in, and the warning about a second client', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    g.__PYREON_TRANSFER__ = [queued({ [HASH]: { d: 'Ben', t: 1000 } })]
    const client = new QueryClient()
    await _resetBeforeStart()
    g.__PYREON_TRANSFER__.push(queued({ '["late"]': { d: 'Ben, late', t: 1000 } }))
    expect([['me'], ['late']].map((key) => client.getQueryData(key))).toEqual(['Ben', 'Ben, late'])
    warn.mockClear()
    void new QueryClient()
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

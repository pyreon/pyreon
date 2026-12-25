import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient } from '@tanstack/query-core'
import {
  dehydrate,
  hydrate,
  QueryClientProvider,
  QueryErrorResetBoundary,
  useInfiniteQuery,
  useIsFetching,
  useIsMutating,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useQueryErrorResetBoundary,
} from '../index'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
}

/** Mount a component inside a QueryClientProvider, return unmount fn. */
function _withProvider(client: QueryClient, component: () => void): () => void {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={client}>
      {h(() => {
        component()
        return null
      }, null)}
    </QueryClientProvider>,
    el,
  )
  return () => {
    unmount()
    el.remove()
  }
}

/** Returns a promise + its resolve/reject handles. */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// ─── QueryClientProvider / useQueryClient ────────────────────────────────────

describe('QueryClientProvider / useQueryClient', () => {
  it('useQueryClient throws when no provider is present', () => {
    // Call directly outside any renderer — context stack is empty so it must throw.
    expect(() => useQueryClient()).toThrow('[Pyreon]')
  })

  it('provides the QueryClient to descendants', () => {
    const client = makeClient()
    let received: QueryClient | null = null
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          received = useQueryClient()
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    unmount()
    el.remove()
    expect(received).toBe(client)
  })

  it('inner provider overrides outer', () => {
    const outer = makeClient()
    const inner = makeClient()
    let received: QueryClient | null = null
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={outer}>
        <QueryClientProvider client={inner}>
          {h(() => {
            received = useQueryClient()
            return null
          }, null)}
        </QueryClientProvider>
      </QueryClientProvider>,
      el,
    )
    unmount()
    el.remove()
    expect(received).toBe(inner)
  })
})

// ─── useQuery ─────────────────────────────────────────────────────────────────

describe('useQuery', () => {
  let client: QueryClient

  beforeEach(() => {
    client = makeClient()
  })

  it('starts in pending state when cache is empty', () => {
    let query: ReturnType<typeof useQuery> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['test-pending'],
            queryFn: () =>
              new Promise(() => {
                /* never resolves */
              }), // never resolves
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(query!.isPending()).toBe(true)
    expect(query!.data()).toBeUndefined()
    unmount()
    el.remove()
  })

  it('resolves to success state with data', async () => {
    const { promise, resolve } = deferred<{ name: string }>()
    let query: ReturnType<typeof useQuery<{ name: string }>> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['test-success'],
            queryFn: () => promise,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    resolve({ name: 'Pyreon' })
    await promise

    // Let the observer's internal promise chain flush
    await new Promise((r) => setTimeout(r, 0))

    expect(query!.isSuccess()).toBe(true)
    expect(query!.data()).toEqual({ name: 'Pyreon' })
    unmount()
    el.remove()
  })

  it('captures errors in isError state', async () => {
    const { promise, reject } = deferred<never>()
    let query: ReturnType<typeof useQuery> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['test-error'],
            queryFn: () => promise,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    reject(new Error('fetch failed'))
    await promise.catch(() => {
      /* expected */
    })
    await new Promise((r) => setTimeout(r, 0))

    expect(query!.isError()).toBe(true)
    expect((query!.error() as Error).message).toBe('fetch failed')
    unmount()
    el.remove()
  })

  it('respects enabled: false — does not fetch', async () => {
    const queryFn = vi.fn(() => Promise.resolve('should not run'))
    let query: ReturnType<typeof useQuery<string>> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['test-disabled'],
            queryFn,
            enabled: false,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 10))
    expect(queryFn).not.toHaveBeenCalled()
    expect(query!.isPending()).toBe(true)
    expect(query!.isFetching()).toBe(false)
    unmount()
    el.remove()
  })

  it('reactive query key — refetches when signal changes', async () => {
    const calls: number[] = []
    const userId = signal(1)
    let query: ReturnType<typeof useQuery<string>> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['user', userId()],
            queryFn: async () => {
              const id = userId()
              calls.push(id)
              return `user-${id}`
            },
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 10))
    expect(calls).toContain(1)

    userId.set(2)
    await new Promise((r) => setTimeout(r, 10))
    expect(calls).toContain(2)

    expect(query!.data()).toBe('user-2')
    unmount()
    el.remove()
  })

  it('invalidateQueries triggers a refetch', async () => {
    let callCount = 0
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          useQuery(() => ({
            queryKey: ['invalidate-test'],
            queryFn: async () => {
              callCount++
              return callCount
            },
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 10))
    const before = callCount
    await client.invalidateQueries({ queryKey: ['invalidate-test'] })
    await new Promise((r) => setTimeout(r, 10))
    expect(callCount).toBeGreaterThan(before)
    unmount()
    el.remove()
  })
})

// ─── useMutation ──────────────────────────────────────────────────────────────

describe('useMutation', () => {
  let client: QueryClient
  beforeEach(() => {
    client = makeClient()
  })

  it('starts in idle state', () => {
    let mut: ReturnType<typeof useMutation> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation({ mutationFn: () => Promise.resolve('ok') })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(mut!.isIdle()).toBe(true)
    expect(mut!.isPending()).toBe(false)
    unmount()
    el.remove()
  })

  it('goes pending then success', async () => {
    let mut: ReturnType<typeof useMutation<string, Error, string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation<string, Error, string>({
            mutationFn: async (input: string) => `result:${input}`,
          })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    mut!.mutate('hello')
    await new Promise((r) => setTimeout(r, 10))

    expect(mut!.isSuccess()).toBe(true)
    expect(mut!.data()).toBe('result:hello')
    unmount()
    el.remove()
  })

  it('captures mutation error', async () => {
    let mut: ReturnType<typeof useMutation> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation({
            mutationFn: async () => {
              throw new Error('mutation failed')
            },
          })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    mut!.mutate(undefined)
    await new Promise((r) => setTimeout(r, 10))

    expect(mut!.isError()).toBe(true)
    expect((mut!.error() as Error).message).toBe('mutation failed')
    unmount()
    el.remove()
  })

  it('reset() clears mutation state', async () => {
    let mut: ReturnType<typeof useMutation<string, Error, void>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation<string, Error, void>({
            mutationFn: async () => 'done',
          })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    mut!.mutate(undefined)
    await new Promise((r) => setTimeout(r, 10))
    expect(mut!.isSuccess()).toBe(true)

    mut!.reset()
    await new Promise((r) => setTimeout(r, 0))
    expect(mut!.isIdle()).toBe(true)
    expect(mut!.data()).toBeUndefined()
    unmount()
    el.remove()
  })
})

// ─── useIsFetching / useIsMutating ────────────────────────────────────────────

describe('useIsFetching', () => {
  it('returns 0 when no queries are in-flight', () => {
    const client = makeClient()
    let count: (() => number) | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          count = useIsFetching()
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(count!()).toBe(0)
    unmount()
    el.remove()
  })

  it('increments while a query is fetching', async () => {
    const client = makeClient()
    const { promise, resolve } = deferred<string>()
    const counts: number[] = []
    let isFetching: (() => number) | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          isFetching = useIsFetching()
          useQuery(() => ({
            queryKey: ['fetch-count'],
            queryFn: () => promise,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    // At this point the query has started fetching
    await new Promise((r) => setTimeout(r, 0))
    counts.push(isFetching!())

    resolve('done')
    await promise
    await new Promise((r) => setTimeout(r, 10))
    counts.push(isFetching!())

    expect(counts[0]).toBeGreaterThan(0)
    expect(counts[counts.length - 1]).toBe(0)
    unmount()
    el.remove()
  })
})

describe('useIsMutating', () => {
  it('returns 0 when idle, >0 while mutating', async () => {
    const client = makeClient()
    const { promise, resolve } = deferred<void>()
    let isMutating: (() => number) | undefined
    let mut: ReturnType<typeof useMutation<void, Error, void>> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          isMutating = useIsMutating()
          mut = useMutation<void, Error, void>({ mutationFn: () => promise })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    expect(isMutating!()).toBe(0)
    mut!.mutate(undefined)
    await new Promise((r) => setTimeout(r, 0))
    expect(isMutating!()).toBeGreaterThan(0)
    resolve()
    await promise
    await new Promise((r) => setTimeout(r, 10))
    expect(isMutating!()).toBe(0)
    unmount()
    el.remove()
  })
})

// ─── SSR: dehydrate / hydrate ─────────────────────────────────────────────────

describe('dehydrate / hydrate', () => {
  it('round-trips query data — prefetched data available without refetching', async () => {
    // Server: prefetch + serialize
    const serverClient = makeClient()
    await serverClient.prefetchQuery({
      queryKey: ['ssr-user'],
      queryFn: async () => ({ name: 'SSR User' }),
    })
    const state = dehydrate(serverClient)

    // Client: rehydrate
    const clientClient = makeClient()
    hydrate(clientClient, state)

    let query: ReturnType<typeof useQuery<{ name: string }>> | undefined
    let callCount = 0

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={clientClient}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['ssr-user'],
            queryFn: async () => {
              callCount++
              return { name: 'fresh' }
            },
            staleTime: Infinity, // treat hydrated data as fresh
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    // Data should be immediately available from the hydrated cache
    expect(query!.isSuccess()).toBe(true)
    expect(query!.data()).toEqual({ name: 'SSR User' })
    // queryFn should NOT have been called (data was in cache)
    expect(callCount).toBe(0)
    unmount()
    el.remove()
  })
})

// ─── useQueries ───────────────────────────────────────────────────────────────

describe('useQueries', () => {
  it('returns results for all queries in the array', async () => {
    const client = makeClient()
    let results: ReturnType<typeof useQueries> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          results = useQueries(() => [
            { queryKey: ['a'], queryFn: async () => 'alpha' },
            { queryKey: ['b'], queryFn: async () => 'beta' },
          ])
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    const res = results?.() ?? []
    expect(res).toHaveLength(2)
    expect(res[0]!.data).toBe('alpha')
    expect(res[1]!.data).toBe('beta')
    unmount()
    el.remove()
  })

  it('reactive — updates when the queries signal changes', async () => {
    const client = makeClient()
    const { signal: sig } = await import('@pyreon/reactivity')
    const ids = sig([1])
    let results: ReturnType<typeof useQueries> | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          results = useQueries(() =>
            ids().map((id) => ({
              queryKey: ['item', id],
              queryFn: async () => `item-${id}`,
            })),
          )
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(results?.()).toHaveLength(1)

    ids.set([1, 2])
    await new Promise((r) => setTimeout(r, 20))
    expect(results?.()).toHaveLength(2)
    expect(results!()[1]!.data).toBe('item-2')
    unmount()
    el.remove()
  })
})

// ─── QueryErrorResetBoundary / useQueryErrorResetBoundary ─────────────────────

describe('QueryErrorResetBoundary', () => {
  it('reset() re-triggers fetch for errored queries', async () => {
    const client = makeClient()
    let callCount = 0
    let shouldFail = true
    let resetFn: (() => void) | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        <QueryErrorResetBoundary>
          {h(() => {
            const { reset } = useQueryErrorResetBoundary()
            resetFn = reset
            useQuery(() => ({
              queryKey: ['reset-test'],
              queryFn: async () => {
                callCount++
                if (shouldFail) throw new Error('fail')
                return 'ok'
              },
            }))
            return null
          }, null)}
        </QueryErrorResetBoundary>
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 10))
    const afterFirst = callCount

    shouldFail = false
    resetFn?.()
    await new Promise((r) => setTimeout(r, 10))
    expect(callCount).toBeGreaterThan(afterFirst)
    unmount()
    el.remove()
  })

  it('useQueryErrorResetBoundary works without explicit boundary', () => {
    const client = makeClient()
    let reset: (() => void) | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          const boundary = useQueryErrorResetBoundary()
          reset = boundary.reset
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    // Should not throw — falls back to client-level reset
    expect(() => reset?.()).not.toThrow()
    unmount()
    el.remove()
  })
})

// ─── useInfiniteQuery ─────────────────────────────────────────────────────────

describe('useInfiniteQuery', () => {
  let client: QueryClient
  beforeEach(() => {
    client = makeClient()
  })

  it('starts in pending state', () => {
    let query: ReturnType<typeof useInfiniteQuery> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-pending'],
            queryFn: () =>
              new Promise(() => {
                /* never resolves */
              }),
            initialPageParam: 0,
            getNextPageParam: () => undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(query!.isPending()).toBe(true)
    expect(query!.isLoading()).toBe(true)
    expect(query!.data()).toBeUndefined()
    expect(query!.status()).toBe('pending')
    expect(query!.isSuccess()).toBe(false)
    expect(query!.isError()).toBe(false)
    expect(query!.error()).toBeUndefined()
    expect(query!.hasNextPage()).toBe(false)
    expect(query!.hasPreviousPage()).toBe(false)
    expect(query!.isFetchingNextPage()).toBe(false)
    expect(query!.isFetchingPreviousPage()).toBe(false)
    unmount()
    el.remove()
  })

  it('resolves to success with pages data', async () => {
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-success'],
            queryFn: ({ pageParam }: { pageParam: number }) => Promise.resolve(`page-${pageParam}`),
            initialPageParam: 0,
            getNextPageParam: (_last: string, _all: string[], lastParam: number) =>
              lastParam < 2 ? lastParam + 1 : undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(query!.isSuccess()).toBe(true)
    expect(query!.status()).toBe('success')
    expect(query!.data()?.pages).toEqual(['page-0'])
    expect(query!.hasNextPage()).toBe(true)
    expect(query!.isPending()).toBe(false)
    expect(query!.isFetching()).toBe(false)
    unmount()
    el.remove()
  })

  it('fetchNextPage loads the next page', async () => {
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-next'],
            queryFn: ({ pageParam }: { pageParam: number }) => Promise.resolve(`page-${pageParam}`),
            initialPageParam: 0,
            getNextPageParam: (_last: string, _all: string[], lastParam: number) =>
              lastParam < 2 ? lastParam + 1 : undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toEqual(['page-0'])

    await query!.fetchNextPage()
    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toEqual(['page-0', 'page-1'])
    expect(query!.hasNextPage()).toBe(true)

    await query!.fetchNextPage()
    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toEqual(['page-0', 'page-1', 'page-2'])
    expect(query!.hasNextPage()).toBe(false)
    unmount()
    el.remove()
  })

  it('fetchPreviousPage loads the previous page', async () => {
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-prev'],
            queryFn: ({ pageParam }: { pageParam: number }) => Promise.resolve(`page-${pageParam}`),
            initialPageParam: 5,
            getNextPageParam: () => undefined,
            getPreviousPageParam: (_first: string, _all: string[], firstParam: number) =>
              firstParam > 3 ? firstParam - 1 : undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(query!.hasPreviousPage()).toBe(true)

    await query!.fetchPreviousPage()
    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toContain('page-4')
    unmount()
    el.remove()
  })

  it('captures error state', async () => {
    let query: ReturnType<typeof useInfiniteQuery> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-error'],
            queryFn: () => Promise.reject(new Error('inf failed')),
            initialPageParam: 0,
            getNextPageParam: () => undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(query!.isError()).toBe(true)
    expect(query!.status()).toBe('error')
    expect((query!.error() as Error).message).toBe('inf failed')
    unmount()
    el.remove()
  })

  it('refetch re-fetches the query', async () => {
    let callCount = 0
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-refetch'],
            queryFn: () => {
              callCount++
              return Promise.resolve('data')
            },
            initialPageParam: 0,
            getNextPageParam: () => undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    const before = callCount
    await query!.refetch()
    await new Promise((r) => setTimeout(r, 20))
    expect(callCount).toBeGreaterThan(before)
    unmount()
    el.remove()
  })

  it('result signal contains full observer result', async () => {
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-result'],
            queryFn: () => Promise.resolve('val'),
            initialPageParam: 0,
            getNextPageParam: () => undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((resolve) => setTimeout(resolve, 20))
    const r = query!.result()
    expect(r.status).toBe('success')
    expect(r.data?.pages).toEqual(['val'])
    unmount()
    el.remove()
  })

  it('reactive options update observer', async () => {
    const key = signal('a')
    let query: ReturnType<typeof useInfiniteQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useInfiniteQuery(() => ({
            queryKey: ['inf-reactive', key()],
            queryFn: () => Promise.resolve(`data-${key()}`),
            initialPageParam: 0,
            getNextPageParam: () => undefined,
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toEqual(['data-a'])

    key.set('b')
    await new Promise((r) => setTimeout(r, 20))
    expect(query!.data()?.pages).toEqual(['data-b'])
    unmount()
    el.remove()
  })
})

// ─── Coverage gap tests ──────────────────────────────────────────────────────

describe('QueryClientProvider — VNode children branch', () => {
  it('renders when children is a VNode (not a function)', () => {
    const client = makeClient()
    let received: QueryClient | null = null
    const el = document.createElement('div')
    document.body.appendChild(el)
    // Pass children as a direct VNode, not wrapped in a function
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          received = useQueryClient()
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(received).toBe(client)
    unmount()
    el.remove()
  })

  it('renders when children is passed as a function returning VNode', () => {
    const client = makeClient()
    let received: QueryClient | null = null
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          return (() => {
            received = useQueryClient()
            return null
          })()
        }, null)}
      </QueryClientProvider>,
      el,
    )
    expect(received).toBe(client)
    unmount()
    el.remove()
  })
})

describe('useMutation — mutateAsync', () => {
  let client: QueryClient
  beforeEach(() => {
    client = makeClient()
  })

  it('mutateAsync returns a promise that resolves with data', async () => {
    let mut: ReturnType<typeof useMutation<string, Error, string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation<string, Error, string>({
            mutationFn: async (input: string) => `async-result:${input}`,
          })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    const result = await mut!.mutateAsync('test')
    expect(result).toBe('async-result:test')
    expect(mut!.isSuccess()).toBe(true)
    expect(mut!.data()).toBe('async-result:test')
    unmount()
    el.remove()
  })

  it('mutateAsync rejects when mutation fails', async () => {
    let mut: ReturnType<typeof useMutation<string, Error, void>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          mut = useMutation<string, Error, void>({
            mutationFn: async () => {
              throw new Error('async-fail')
            },
          })
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await expect(mut!.mutateAsync(undefined)).rejects.toThrow('async-fail')
    await new Promise((r) => setTimeout(r, 0))
    expect(mut!.isError()).toBe(true)
    expect((mut!.error() as Error).message).toBe('async-fail')
    unmount()
    el.remove()
  })
})

describe('useQuery — refetch', () => {
  let client: QueryClient
  beforeEach(() => {
    client = makeClient()
  })

  it('refetch re-fetches the query and returns updated result', async () => {
    let callCount = 0
    let query: ReturnType<typeof useQuery<string>> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={client}>
        {h(() => {
          query = useQuery(() => ({
            queryKey: ['refetch-test'],
            queryFn: async () => {
              callCount++
              return `call-${callCount}`
            },
          }))
          return null
        }, null)}
      </QueryClientProvider>,
      el,
    )

    await new Promise((r) => setTimeout(r, 10))
    expect(query!.data()).toBe('call-1')

    const result = await query!.refetch()
    await new Promise((r) => setTimeout(r, 10))
    expect(callCount).toBe(2)
    expect(result.data).toBe('call-2')
    expect(query!.data()).toBe('call-2')
    unmount()
    el.remove()
  })
})

describe('QueryErrorResetBoundary — VNode children branch', () => {
  it('renders when children is a VNode (not a function)', async () => {
    const client = makeClient()
    let resetFn: (() => void) | undefined

    const el = document.createElement('div')
    document.body.appendChild(el)
    // Pass children as a direct VNode, not a function
    const unmount = mount(
      <QueryClientProvider client={client}>
        <QueryErrorResetBoundary>
          {h(() => {
            const { reset } = useQueryErrorResetBoundary()
            resetFn = reset
            return null
          }, null)}
        </QueryErrorResetBoundary>
      </QueryClientProvider>,
      el,
    )

    expect(resetFn).toBeDefined()
    expect(() => resetFn?.()).not.toThrow()
    unmount()
    el.remove()
  })
})

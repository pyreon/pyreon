// @vitest-environment node
//
// Objects a request obtains from the client and the app keeps past it
// (#4998): the caches `getQueryCache()` / `getMutationCache()` return and the
// `client` TanStack passes to a `queryFn` / `mutationFn` must be the user's
// own request-scoped objects, never the request's private copies, or a later
// request reads through them what this one wrote.
import { runWithRequestContext } from '@pyreon/runtime-server'
import type { QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { QueryCache as CoreQueryCache } from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MutationCache, QueryCache, QueryClient } from '../index'

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

const inRequest = <T>(fn: () => T | Promise<T>) => runWithRequestContext(async () => fn())

describe('a cache obtained inside a request and kept past it', () => {
  it('the top level of a lazily loaded route module: carol never reads alice’s data through it', async () => {
    const route = await inRequest(() => import('./_lazy-route'))
    const { lazyClient } = await import('./_lazy-route-client')
    expect(route.queryCache).toBe(lazyClient.getQueryCache())
    expect(route.mutationCache).toBe(lazyClient.getMutationCache())
    await inRequest(() => route.queryCache.build(lazyClient, { queryKey: ['me'] }).setData({ user: 'alice' }))
    expect(await inRequest(() => route.queryCache.find({ queryKey: ['me'] })?.state.data ?? null)).toBeNull()
    expect(route.queryCache.find({ queryKey: ['me'] }), 'nor the instance').toBeUndefined()
  })

  it('a lazy capture inside a request (cache ??= client.getQueryCache())', async () => {
    const client = new QueryClient()
    let cache: QueryCache | undefined
    let mutations: MutationCache | undefined
    await inRequest(() => {
      cache ??= client.getQueryCache() as QueryCache
      mutations ??= client.getMutationCache() as MutationCache
    })
    await inRequest(async () => {
      cache!.build(client, { queryKey: ['tok'] }).setData('alice-token')
      await mutations!.build(client, { mutationFn: async () => 'alice' }).execute(undefined)
    })
    const carol = await inRequest(() => ({
      tok: cache!.find({ queryKey: ['tok'] })?.state.data ?? null,
      mutations: mutations!.getAll().length,
    }))
    expect(carol).toEqual({ tok: null, mutations: 0 })
  })

  it('getQueryCache() is the same object inside and outside a request, as in TanStack', async () => {
    const client = new QueryClient()
    const outside = client.getQueryCache()
    const inside = await inRequest(() => [client.getQueryCache(), client.getQueryCache()])
    expect(inside).toEqual([outside, outside])
    expect(inside[0]).toBe(outside)
  })

  it('a client built inside a request from another client’s cache shares it, with no plain-cache warning', async () => {
    const client = new QueryClient()
    const other = await inRequest(() => new QueryClient({ queryCache: client.getQueryCache() }))
    expect(other.getQueryCache()).toBe(client.getQueryCache())
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('from `@tanstack/query-core`'))).toEqual(
      [],
    )
  })
})

describe('the client TanStack passes to a queryFn / mutationFn', () => {
  it('is the user’s instance: inside the request it reaches the request’s cache; kept past it, carol reads nothing', async () => {
    const client = new QueryClient()
    let ctxClient: CoreQueryClient | undefined
    const seenInside = await inRequest(async () => {
      client.setQueryData(['own'], 'alice-own')
      await client.fetchQuery({
        queryKey: ['a'],
        queryFn: (ctx) => {
          ctxClient ??= ctx.client

          return ctx.client.getQueryData(['own'])
        },
      })

      return client.getQueryData(['a'])
    })
    expect(seenInside, 'context.client.x() inside the queryFn hits the request’s cache').toBe('alice-own')
    expect(ctxClient).toBe(client)
    await inRequest(() => ctxClient!.setQueryData(['tok'], 'alice-token'))
    expect(await inRequest(() => ctxClient!.getQueryData(['tok']) ?? null)).toBeNull()
  })

  it('in a hook-driven (observer) fetch too', async () => {
    const client = new QueryClient()
    const { QueryObserver } = await import('@tanstack/query-core')
    const { _hookClient } = await import('../request-client')
    let ctxClient: CoreQueryClient | undefined
    await inRequest(async () => {
      const observer = new QueryObserver(_hookClient(client), {
        queryKey: ['h'],
        queryFn: (ctx) => {
          ctxClient = ctx.client

          return 1
        },
      })
      const off = observer.subscribe(() => {})
      await new Promise((r) => setTimeout(r, 0))
      off()
    })
    expect(ctxClient).toBe(client)
  })

  it('a mutationFn’s context client is the user’s instance too (useMutation’s observer path)', async () => {
    const client = new QueryClient()
    const { MutationObserver } = await import('@tanstack/query-core')
    const { _hookClient } = await import('../request-client')
    let ctxClient: CoreQueryClient | undefined
    await inRequest(() =>
      new MutationObserver(_hookClient(client), {
        mutationFn: async (_v: unknown, ctx) => {
          ctxClient = ctx.client

          return 1
        },
      }).mutate(undefined),
    )
    expect(ctxClient).toBe(client)
    await inRequest(() => ctxClient!.setQueryData(['tok'], 'alice-token'))
    expect(await inRequest(() => ctxClient!.getQueryData(['tok']) ?? null)).toBeNull()
  })

  it('a query built in a request belongs to that request’s cache, also when it is written later outside the request', async () => {
    const client = new QueryClient()
    const { _hookClient } = await import('../request-client')
    const requestEvents: string[] = []
    const query = await inRequest(async () => {
      await client.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })
      const own = _hookClient(client).getQueryCache()
      own.subscribe((e) => requestEvents.push(e.type))

      return own.find({ queryKey: ['me'] })!
    })
    // A late write that lost the request's async context: it still reports to
    // the request's cache (not, through routing, to whatever cache the caller's
    // context resolves to).
    const before = requestEvents.length
    query.setData('alice-late')
    expect(requestEvents.slice(before)).toEqual(['updated'])
    expect(client.getQueryCache().find({ queryKey: ['me'] }), 'the instance never holds it').toBeUndefined()
  })

  it('a plain @tanstack/query-core cache: getQueryCache() inside a request is still the request’s own copy (documented gap)', async () => {
    const queryCache = new CoreQueryCache()
    const client = new QueryClient({ queryCache })
    expect(await inRequest(() => client.getQueryCache() === queryCache)).toBe(false)
  })
})

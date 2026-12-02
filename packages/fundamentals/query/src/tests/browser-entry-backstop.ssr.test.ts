// @vitest-environment node
//
// The browser entry's backstop (#5019). A server bundle that resolved the
// `browser` export condition runs `@pyreon/query` WITHOUT the request scoping:
// a module-level client would be one cache for every visitor. The backstop is
// decided per PROCESS: once `@pyreon/runtime-server` is loaded (a request-owner
// reader exists) and the scoping is not installed, every method of the
// classes, the hooks, `dehydrate`, `defineQueryClient` getters and the
// constructor throw, inside and outside a request. This file imports
// `../browser` ONLY (never `../index`).
//
// The clients are built at module scope BEFORE the renderer loads (the normal
// import order of a custom server), so the renderer's arrival is what poisons
// them. These are the security review's probes (r5021 `leak.mjs`, `leak2.mjs`,
// `wk/`): on the first head of this PR each one leaked a visitor's data.
import { AsyncLocalStorage } from 'node:async_hooks'
import { h } from '@pyreon/core'
import { _hasRequestOwnerReader } from '@pyreon/reactivity/internal'
import {
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
} from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'
import { defineQueryClient, dehydrate, QueryClient, QueryClientProvider, useQuery } from '../browser'

const MISRESOLVED = /\[Pyreon\] @pyreon\/query's browser build is running on a server/

const visitor = new AsyncLocalStorage<string>()

// (A) TanStack's documented global error handler: a plain query-core cache.
const plainCache = new CoreQueryCache({ onError: () => {} })
const plainCacheClient = new QueryClient({ queryCache: plainCache, mutationCache: new CoreMutationCache() })
// (B) A Pyreon cache holding a query created before the renderer loaded,
// whose queryFn reads the current visitor.
const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => visitor.getStore() ?? 'anon' })
const sharedCache = client.getQueryCache()
const getClient = defineQueryClient(() => new QueryClient())
getClient()

/** What a shared cache really holds for `key`, read past every wrapper (TanStack's own `getAll`). */
const heldBy = (cache: CoreQueryCache, key: string) =>
  CoreQueryCache.prototype.getAll.call(cache).find((q) => q.queryKey[0] === key)?.state.data

const { renderToString, runWithRequestContext } = await import('@pyreon/runtime-server')

const as = <T>(user: string, fn: () => T | Promise<T>) =>
  visitor.run(user, () => runWithRequestContext(async () => fn()))

describe('browser build in a process that serves requests', () => {
  it('the renderer is loaded', () => {
    expect(_hasRequestOwnerReader()).toBe(true)
  })

  it('(A) a loader on a client with a plain TanStack cache throws; bob never reads alice', async () => {
    await expect(
      as('alice', () => plainCacheClient.ensureQueryData({ queryKey: ['me'], queryFn: async () => 'hello alice' })),
    ).rejects.toThrow(MISRESOLVED)
    await expect(as('bob', () => plainCacheClient.getQueryData(['me']))).rejects.toThrow(MISRESOLVED)
    await expect(as('alice', () => plainCacheClient.fetchQuery({ queryKey: ['x'], queryFn: async () => 1 }))).rejects.toThrow(
      MISRESOLVED,
    )
    expect(heldBy(plainCache, 'me')).toBeUndefined()
  })

  it.each([
    ['refetchQueries', () => client.refetchQueries({ queryKey: ['me'] })],
    ["invalidateQueries({ refetchType: 'all' })", () => client.invalidateQueries({ queryKey: ['me'], refetchType: 'all' })],
    ['getQueryCache().find().setData()', () => client.getQueryCache().find({ queryKey: ['me'] })!.setData('alice-secret')],
  ])('(B) %s inside a request throws and writes nothing to the shared query', async (_label, call) => {
    await expect(as('alice', call)).rejects.toThrow(MISRESOLVED)
    await expect(as('bob', () => client.getQueryState(['me'])?.data)).rejects.toThrow(MISRESOLVED)
    expect(heldBy(sharedCache, 'me')).toBe('anon')
  })

  it('(C) dehydrate outside any request throws (it would serialise the shared client)', () => {
    expect(() => dehydrate(client)).toThrow(MISRESOLVED)
  })

  it('outside a request every client method throws too (the process serves requests)', () => {
    expect(() => client.getQueryData(['me'])).toThrow(MISRESOLVED)
    expect(() => client.getQueryCache()).toThrow(MISRESOLVED)
    expect(() => client.getMutationCache()).toThrow(MISRESOLVED)
  })

  it('hooks under a provider throw during the render', async () => {
    const Page = () => {
      const q = useQuery(() => ({ queryKey: ['page'], queryFn: async () => 'secret' }))
      return h('p', null, () => String(q.data() ?? ''))
    }
    await expect(
      runWithRequestContext(() => renderToString(h(QueryClientProvider, { client }, h(Page, null)))),
    ).rejects.toThrow(MISRESOLVED)
  })

  it('a defineQueryClient getter and the constructor throw', () => {
    expect(() => getClient()).toThrow(MISRESOLVED)
    expect(() => new QueryClient()).toThrow(MISRESOLVED)
  })
})

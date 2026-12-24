// The browser entry (`@pyreon/query` under the `browser` export condition,
// #5019): the same classes and hooks as the default entry, without the server
// request scoping. This file imports `../browser` ONLY (never `../index`, which
// installs the scoping), so it runs exactly what a browser bundle runs.
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { QueryCache as CoreQueryCache, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'
import * as hooks from '../browser'
import {
  defineQueryClient,
  dehydrate,
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '../browser'
import { attached, everyHook, LATER, NOTHING } from './fixtures/every-hook'

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('browser entry', () => {
  it('carries no request scoping: TanStack methods run unwrapped', () => {
    // The server entry defines a routing wrapper for every TanStack method on
    // these prototypes; in a browser (no request-owner reader, so no backstop
    // wrappers either) the browser entry defines none.
    expect(Object.getOwnPropertyNames(QueryClient.prototype)).toEqual(['constructor'])
    expect(Object.getOwnPropertyNames(QueryCache.prototype)).toEqual(['constructor'])
    expect(Object.getOwnPropertyNames(MutationCache.prototype)).toEqual(['constructor'])
    const client = new QueryClient()
    expect(client.getQueryData).toBe(CoreQueryClient.prototype.getQueryData)
    expect(client.getQueryCache().build).toBe(CoreQueryCache.prototype.build)
    expect(client.getQueryCache()).toBeInstanceOf(QueryCache)
  })

  it('hooks work: useQuery under QueryClientProvider renders the fetched data', async () => {
    const client = new QueryClient()
    const el = document.createElement('div')
    document.body.appendChild(el)
    const Posts = () => {
      const q = useQuery(() => ({ queryKey: ['posts'], queryFn: async () => 'hello' }))
      return h('p', null, () => q.data() ?? 'loading')
    }
    const unmount = mount(h(QueryClientProvider, { client }, h(Posts, null)), el)
    try {
      expect(el.textContent).toBe('loading')
      await tick()
      await tick()
      expect(el.textContent).toBe('hello')
      expect(client.getQueryData(['posts'])).toBe('hello')
    } finally {
      unmount()
      el.remove()
    }
  })

  it('every hook lets go of the client when its component unmounts', async () => {
    const client = new QueryClient()
    const el = document.createElement('div')
    const unmount = mount(h(QueryClientProvider, { client }, h(everyHook(hooks), null)), el)
    await new Promise((r) => setTimeout(r, 20))
    expect(el.textContent).toBe(LATER)
    unmount()
    expect(attached(client)).toEqual(NOTHING)
  })

  it('useQueryClient returns the provided client, dehydrate and defineQueryClient are TanStack-shaped', async () => {
    const getClient = defineQueryClient(() => new QueryClient())
    const client = getClient()
    expect(getClient()).toBe(client)
    let seen: unknown
    const Probe = () => {
      seen = useQueryClient()
      return null
    }
    const el = document.createElement('div')
    const unmount = mount(h(QueryClientProvider, { client }, h(Probe, null)), el)
    unmount()
    expect(seen).toBe(client)
    // A plain TanStack client is returned as is in a browser.
    const plain = new CoreQueryClient()
    const Plain = () => {
      seen = useQueryClient()
      return null
    }
    mount(h(QueryClientProvider, { client: plain }, h(Plain, null)), document.createElement('div'))()
    expect(seen).toBe(plain)
    await client.fetchQuery({ queryKey: ['k'], queryFn: async () => 1 })
    expect(dehydrate(client).queries.map((q) => q.queryHash)).toEqual(['["k"]'])
  })

  it('shareAcrossRequests has no effect in a browser, and is not passed to TanStack', () => {
    const queryCache = new QueryCache()
    const a = new QueryClient({ queryCache, shareAcrossRequests: true })
    // The server entry throws for this mix (a cache is either request-scoped or
    // shared); a browser serves no requests, so there is nothing to check.
    const b = new QueryClient({ queryCache })
    a.setQueryData(['x'], 1)
    expect(b.getQueryData(['x'])).toBe(1)
  })
})

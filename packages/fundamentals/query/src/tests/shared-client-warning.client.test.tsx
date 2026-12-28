/**
 * The shared-`QueryClient` dev warning (see `ssr-request-scope.ssr.test.ts`)
 * is about SERVER requests. In a browser one process serves one user, so a
 * client at module scope is the correct shape and must never warn — however
 * many times it is mounted, remounted or read.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { QueryCache as CoreQueryCache, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineQueryClient, QueryClient, QueryClientProvider, useQuery, useQueryClient } from '../index'

const moduleClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => warn.mockRestore())

it('a module-scope client mounted repeatedly in the browser never warns', async () => {
  for (let i = 0; i < 3; i++) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const unmount = mount(
      <QueryClientProvider client={moduleClient}>
        {h(() => {
          const q = useQuery(() => ({ queryKey: ['k'], queryFn: async () => i }))
          return <p>{() => String(q.data())}</p>
        }, null)}
      </QueryClientProvider>,
      el,
    )
    await new Promise((r) => setTimeout(r, 0))
    unmount()
    el.remove()
  }
  expect(warn.mock.calls.filter((c) => String(c[0]).includes('QueryClient'))).toEqual([])
})

it('in the browser useQueryClient returns the provided client itself', () => {
  const seen: unknown[] = []
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={moduleClient}>
      {h(() => {
        seen.push(useQueryClient())
        return null
      }, null)}
    </QueryClientProvider>,
    el,
  )
  unmount()
  el.remove()
  expect(seen).toEqual([moduleClient])
})

it('defineQueryClient gives ONE client per app in the browser, however often it is called', () => {
  let made = 0
  const getQueryClient = defineQueryClient(() => {
    made++
    return new QueryClient()
  })
  expect(getQueryClient()).toBe(getQueryClient())
  expect(made).toBe(1)
})

it('(8) in the browser a QueryClient is a plain instance: no proxy, one cache, hooks see it as is', async () => {
  const { types } = await import('node:util')
  const { QueryClient: CoreQueryClient } = await import('@tanstack/query-core')
  const client = new QueryClient()
  expect(types.isProxy(client)).toBe(false)
  expect(client).toBeInstanceOf(CoreQueryClient)
  expect(client.getQueryCache()).toBe(client.getQueryCache())
  client.setQueryData(['k'], 1)
  expect(client.getQueryCache().find({ queryKey: ['k'] })?.state.data).toBe(1)
})

it('(8) hydration round trip in the browser: dehydrated state renders without a fetch', async () => {
  const { dehydrate, hydrate } = await import('../index')
  const server = new QueryClient()
  server.setQueryData(['greeting'], 'hello from the server')
  const state = JSON.parse(JSON.stringify(dehydrate(server)))

  const browser = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  hydrate(browser, state)
  let fetched = 0
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(
    <QueryClientProvider client={browser}>
      {h(() => {
        const q = useQuery(() => ({
          queryKey: ['greeting'],
          queryFn: async () => {
            fetched++
            return 'refetched'
          },
        }))

        return <p>{() => String(q.data())}</p>
      }, null)}
    </QueryClientProvider>,
    el,
  )
  await new Promise((r) => setTimeout(r, 0))
  expect(el.textContent).toBe('hello from the server')
  expect(fetched).toBe(0)
  unmount()
  el.remove()
})

it('in the browser a plain @tanstack/query-core cache is used as is, with no warning', () => {
  const queryCache = new CoreQueryCache()
  const client = new QueryClient({ queryCache })
  client.setQueryData(['k'], 'v')
  expect(client.getQueryCache()).toBe(queryCache)
  expect(queryCache.find({ queryKey: ['k'] })?.state.data).toBe('v')
  expect(warn).not.toHaveBeenCalled()
})

it('defineQueryClient warns when create returns a client from @tanstack/query-core', () => {
  const getQueryClient = defineQueryClient(() => new CoreQueryClient() as QueryClient)
  getQueryClient()
  getQueryClient()
  expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('defineQueryClient'))).toHaveLength(1)
})

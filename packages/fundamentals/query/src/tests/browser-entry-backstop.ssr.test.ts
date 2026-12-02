// @vitest-environment node
//
// The browser entry's backstop (#5019). A server bundle that resolved the
// `browser` export condition runs `@pyreon/query` WITHOUT the request scoping:
// a module-level client would be one cache for every visitor. Every path a
// request reaches a client through must throw a `[Pyreon]` error instead of
// sharing it. This file imports `../browser` ONLY (never `../index`).
//
// `@pyreon/runtime-server` is imported dynamically, AFTER the clients below are
// constructed: once it is loaded, constructing a browser-build client throws
// too (the last test).
import { h } from '@pyreon/core'
import { _hasRequestOwnerReader } from '@pyreon/reactivity/internal'
import { describe, expect, it } from 'vitest'
import { defineQueryClient, dehydrate, QueryClient, QueryClientProvider, useQuery } from '../browser'

const MISRESOLVED = /\[Pyreon\] @pyreon\/query's browser build is running on a server/

// Constructed before any request reader exists, as a module-level client in an
// app module evaluated before the server renderer would be.
const moduleClient = new QueryClient()
const getClient = defineQueryClient(() => new QueryClient())
getClient()

async function server() {
  const mod = await import('@pyreon/runtime-server')
  expect(_hasRequestOwnerReader(), 'runtime-server installs the request reader').toBe(true)

  return mod
}

describe('browser entry inside a server request', () => {
  it('outside any request it still works (nothing to protect there)', async () => {
    await server()
    await moduleClient.fetchQuery({ queryKey: ['boot'], queryFn: async () => 'ok' })
    expect(moduleClient.getQueryData(['boot'])).toBe('ok')
    expect(dehydrate(moduleClient).queries).toHaveLength(1)
  })

  it('a loader calling a module-level client directly throws (cache build)', async () => {
    const { runWithRequestContext } = await server()
    await expect(
      runWithRequestContext(() => moduleClient.fetchQuery({ queryKey: ['me'], queryFn: async () => 'alice' })),
    ).rejects.toThrow(MISRESOLVED)
    await expect(
      runWithRequestContext(async () => moduleClient.setQueryData(['me'], 'alice')),
    ).rejects.toThrow(MISRESOLVED)
    await expect(
      runWithRequestContext(() => moduleClient.getMutationCache().build(moduleClient, {}).execute(undefined)),
    ).rejects.toThrow(MISRESOLVED)
    expect(moduleClient.getQueryData(['me']), 'nothing written to the shared client').toBeUndefined()
  })

  it('hooks under a provider throw during the render', async () => {
    const { renderToString, runWithRequestContext } = await server()
    const Page = () => {
      const q = useQuery(() => ({ queryKey: ['page'], queryFn: async () => 'secret' }))
      return h('p', null, () => String(q.data() ?? ''))
    }
    await expect(
      runWithRequestContext(() => renderToString(h(QueryClientProvider, { client: moduleClient }, h(Page, null)))),
    ).rejects.toThrow(MISRESOLVED)
  })

  it('dehydrate and a defineQueryClient getter throw inside a request', async () => {
    const { runWithRequestContext } = await server()
    await expect(runWithRequestContext(async () => dehydrate(moduleClient))).rejects.toThrow(MISRESOLVED)
    await expect(runWithRequestContext(async () => getClient())).rejects.toThrow(MISRESOLVED)
  })

  it('constructing a client where requests are served throws', async () => {
    await server()
    expect(() => new QueryClient()).toThrow(MISRESOLVED)
  })
})

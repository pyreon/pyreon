// @vitest-environment node
//
// A request's client forwards its cache events to the listeners subscribed on
// the module client's caches, and copies data seeded with
// `prefetchForEveryRequest`. Both edges point FROM the request TO the module
// client (and its seed), so nothing the
// module client owns may keep a request's client, cache or queries alive after
// the request ends. Needs real GC: the package's vitest config passes
// `--expose-gc`, and the test fails (not skips) without it.
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '../index'

const gc = (globalThis as { gc?: () => void }).gc

async function collectGarbage(): Promise<void> {
  gc!()
  await new Promise((r) => setTimeout(r, 0))
  gc!()
}

it('no request client, cache or query outlives its request (subscribers and a seed in place)', async () => {
  expect(gc, 'run with --expose-gc (packages/fundamentals/query/vitest.config.ts)').toBeTypeOf('function')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const shared = new QueryClient({ defaultOptions: { queries: { gcTime: 5 * 60_000 } } })
    await shared.prefetchForEveryRequest({ queryKey: ['public'], queryFn: async () => 'public-data', staleTime: 60_000 })
    let events = 0
    shared.getQueryCache().subscribe(() => events++)
    shared.getMutationCache().subscribe(() => events++)
    const refs: WeakRef<object>[] = []
    const Page: ComponentFn = () => {
      const client = useQueryClient()
      const pub = useQuery(() => ({ queryKey: ['public'], queryFn: async () => 'refetched', staleTime: 60_000 }))
      const big = useQuery(() => ({ queryKey: ['big'], queryFn: async () => new Array(1e4).fill('x') }))
      void useMutation({ mutationFn: async () => 1 }).mutateAsync(undefined)
      refs.push(new WeakRef(client.getQueryCache()), new WeakRef(client.getMutationCache()))
      const q = client.getQueryCache().find({ queryKey: ['public'] })
      if (q) refs.push(new WeakRef(q))

      return h('p', null, () => `${String(pub.data())}|${String(big.data()?.length)}`)
    }
    const handler = createHandler({
      App: () => h(QueryClientProvider, { client: shared }, h(RouterView, null) as VNodeChild),
      routes: [{ path: '/', component: Page }],
    })
    for (let i = 0; i < 20; i++) {
      expect(await (await handler(new Request('http://localhost/'))).text()).toContain('public-data')
    }
    await new Promise((r) => setTimeout(r, 10))
    await collectGarbage()
    expect(events, 'the module client’s subscribers saw the requests’ events').toBeGreaterThan(0)
    expect(refs.length).toBeGreaterThanOrEqual(60)
    expect(refs.filter((r) => r.deref() !== undefined).length, 'request objects still alive').toBe(0)
    expect(shared.getQueryCache().getAll(), 'nothing a request wrote reached the module client').toEqual([])
  } finally {
    warn.mockRestore()
  }
})

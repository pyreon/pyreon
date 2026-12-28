// @vitest-environment node
/**
 * The server half of the query transfer in a PRODUCTION build: the rules are
 * the same as in dev (`query-transfer.ssr.test.ts`), without the warnings.
 * `NODE_ENV` is set before the package loads, because its dev-only tables are
 * made (or not) at load.
 */
import { h } from '@pyreon/core'
import { _transferProducers } from '@pyreon/reactivity/internal'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import type { MockInstance } from 'vitest'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '../index'

const before = vi.hoisted(() => {
  const { NODE_ENV } = process.env
  process.env.NODE_ENV = 'production'

  return NODE_ENV
})

afterAll(() => {
  process.env.NODE_ENV = before ?? 'test'
})

let warn: MockInstance<typeof console.warn>
let error: MockInstance<typeof console.error>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const Reads = (props: { of: string }) => {
  const q = useQuery(() => ({ queryKey: [props.of], queryFn: async () => 'not on the server', staleTime: 60_000 }))

  return h('p', null, () => (q.data() === undefined ? 'pending' : 'has data'))
}

async function page(client: QueryClient, component: RouteRecord['component'], loader: RouteRecord['loader']): Promise<string> {
  const handler = createHandler({
    App: () => h(QueryClientProvider, { client }, h(RouterView, null)),
    routes: [{ path: '/', component, loader } as RouteRecord],
    template: TEMPLATE,
    clientEntry: false,
  })

  return (await handler(new Request('http://x/'))).text()
}

const fill = (client: QueryClient, key: string, data: unknown) =>
  client.prefetchQuery({ queryKey: [key], queryFn: async () => data })

it('sends what dev sends and keeps back what dev keeps back, silently', async () => {
  const client = new QueryClient()
  const big = { name: 'ann', text: 'x'.repeat(100_000) }
  const html = await page(
    client,
    () => h('div', null, [h(Reads, { of: 'big' }), h(Reads, { of: 'dated' })]),
    async () => {
      await fill(client, 'big', big)
      await fill(client, 'dated', { name: 'S3CRET', at: new Date(0) })

      return client.getQueryData(['big']) // Twice in the page: dev says so.
    },
  )
  expect(html).toContain('"[\\"big\\"]"')
  expect(html).not.toContain('S3CRET')
  expect([warn.mock.calls, error.mock.calls]).toEqual([[], []])
})

it('two clients under one key: neither is sent, silently', async () => {
  const [a, b] = [new QueryClient(), new QueryClient()]
  const html = await page(
    a,
    () => h('div', null, [h(Reads, { of: 'me' }), h(QueryClientProvider, { client: b }, h(Reads, { of: 'me' }))]),
    async () => {
      await fill(a, 'me', 'S3CRET')
      await fill(b, 'me', 'S3CRET')
    },
  )
  expect(html).toContain('has data')
  expect(html).not.toContain('S3CRET')
  expect([warn.mock.calls, error.mock.calls]).toEqual([[], []])
})

// The built server with two real copies is `transfer-built.test.ts`.
it('a second copy of @pyreon/reactivity is an error in production too, once, and sends nothing', () => {
  const produce = _transferProducers().get('query')!
  const run = () => [...(produce({ complete: true, loaderData: null }) ?? [])]
  // The renderer has a request, and the copy this package reads sees none.
  vi.stubGlobal('__PYREON_REQUEST_REGISTRY__', (name: string) => (name === 'query' ? new Map() : undefined))
  try {
    expect([run(), run()]).toEqual([[], []])
  } finally {
    vi.unstubAllGlobals()
  }
  expect(error).toHaveBeenCalledTimes(1)
  expect(String(error.mock.calls[0]![0])).toContain('two copies of @pyreon/reactivity')
})

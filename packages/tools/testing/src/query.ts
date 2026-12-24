/**
 * `@pyreon/testing/query` — a query client around the tree under test:
 *
 *   render(<Todos/>, { wrap: [withQueryClient()] })
 *
 * Follows the TanStack Query testing convention: each test gets its OWN
 * `QueryClient` with `retry: false` (a failing query fails NOW instead of
 * retry-looping past the test timeout) and `gcTime: Infinity` (no
 * garbage-collect timers keeping the test process alive).
 *
 * Requires the optional peer `@pyreon/query`.
 */
import { h } from '@pyreon/core'
import type { QueryClientConfig } from '@pyreon/query'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import type { Wrapper } from '@pyreon/testing'

/**
 * A `QueryClient` tuned for tests: `retry: false` (queries AND mutations) +
 * `gcTime: Infinity`. Pass a config to override — your `defaultOptions`
 * merge OVER the test defaults per option key.
 *
 * @example
 *   const client = createTestQueryClient()
 *   client.setQueryData(['todos'], [{ id: 1 }])
 */
export function createTestQueryClient(config: QueryClientConfig = {}): QueryClient {
  return new QueryClient({
    ...config,
    defaultOptions: {
      ...config.defaultOptions,
      queries: {
        retry: false,
        gcTime: Number.POSITIVE_INFINITY,
        ...config.defaultOptions?.queries,
      },
      mutations: {
        retry: false,
        gcTime: Number.POSITIVE_INFINITY,
        ...config.defaultOptions?.mutations,
      },
    },
  })
}

export interface WithQueryClient extends Wrapper {
  /** The client the tree runs against: seed it before, patch or read it after. */
  client: QueryClient
}

/**
 * `<QueryClientProvider>` with a client of its own for this test, or with yours.
 *
 * @example
 *   const query = withQueryClient()
 *   query.client.setQueryData(['todos'], [{ id: 1, title: 'write tests' }])
 *   render(<Todos />, { wrap: [query] })
 */
export function withQueryClient(client: QueryClient = createTestQueryClient()): WithQueryClient {
  const wrap: Wrapper = (children) => h(QueryClientProvider, { client }, children)

  return Object.assign(wrap, { client })
}

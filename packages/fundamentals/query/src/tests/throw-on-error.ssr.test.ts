// @vitest-environment node
/** `throwOnError` on a server: a boundary is only asked by an error that the component throws while it is built. */
import { ErrorBoundary, h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQuery } from '../index'

const failed = { queryKey: ['a'], queryFn: () => Promise.reject(new Error('offline')), retry: false as const }

/** A page whose query has failed already, and is not loaded again. */
async function page(hasBoundary: boolean): Promise<string> {
  const client = new QueryClient({ shareAcrossRequests: true })
  await client.prefetchQuery(failed)
  const User = () => {
    const user = useQuery(() => ({ ...failed, retryOnMount: false, throwOnError: true }))

    return h('p', null, () => user.status())
  }
  const user = h(User, null)

  return renderToString(h(QueryClientProvider, { client }, hasBoundary ? h(ErrorBoundary, { fallback: () => 'The user is not there.' }, user) : user))
}

it('a query that has failed: the page has the fallback of the boundary', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await page(true)).toContain('The user is not there.')
  vi.restoreAllMocks()
})

it('without a boundary the page is rendered, and the error is printed', async () => {
  const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await page(false)).toContain('<p>error</p>')
  expect(printed.mock.calls.flat().map(String)).toEqual([expect.any(String), 'Error: offline'])
  vi.restoreAllMocks()
})

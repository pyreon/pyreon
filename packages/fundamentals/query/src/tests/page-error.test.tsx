/**
 * A part of the page that cannot show the data is not a failed request. The result of a
 * query is written by query-core, in its own microtask: an error of a text went through
 * it and came out as an unhandled rejection.
 */
import { h } from '@pyreon/core'
import { setErrorHandler } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient } from '@tanstack/query-core'
import { QueryClientProvider, type UseQueryResult, useQuery } from '../index'

interface User {
  name: string
}

const told: string[] = []
const rejected: unknown[] = []
const onRejection = (reason: unknown): void => void rejected.push(reason)

beforeEach(() => {
  told.length = 0
  rejected.length = 0
  setErrorHandler((err) => told.push((err as Error).message))
  process.on('unhandledRejection', onRejection)
  process.on('uncaughtException', onRejection)
})

afterEach(() => {
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  process.off('unhandledRejection', onRejection)
  process.off('uncaughtException', onRejection)
})

it.each([
  ['a text', (text: string) => text],
  ['an element', (text: string) => h('p', null, text)],
])('%s that cannot show the data: told once, and the query has its result', async (_what, show) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let query!: UseQueryResult<User[]>
  const other: number[] = []

  const Page = () => {
    query = useQuery(() => ({ queryKey: ['users'], queryFn: async (): Promise<User[]> => [] }))
    const name = () => {
      if (query.isPending()) return show('Loading')
      const first = query.data()?.[0]
      if (!first) throw new Error('no user')

      return show(first.name)
    }

    return h('main', null, name, () => void other.push(query.data()?.length ?? -1))
  }

  const host = document.createElement('div')
  const unmount = mount(h(QueryClientProvider, { client }, h(Page, null)), host)
  await vi.waitFor(() => expect(client.getQueryState(['users'])?.status).toBe('success'))
  await new Promise((done) => setTimeout(done, 0))
  expect([query.status(), query.error(), query.data()]).toEqual(['success', undefined, []])
  expect(told).toEqual(['no user'])
  expect(rejected).toEqual([])
  expect(other, 'the reader after it has the result').toEqual([-1, 0])
  unmount()
})

/** `useList()` and `useSearch()` take the same options, and each option does the same for both. */
import { Show, type VNodeChild } from '@pyreon/core'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { z } from 'zod'
import { defineFeature } from '../define-feature'
import type { ListOptions } from '../types'

const schema = z.object({ id: z.string(), role: z.string() })

/** Answers with one record that names the request, and notes every address. */
function makeUsers() {
  const urls: string[] = []
  const fetcher = ((input: RequestInfo | URL) => {
    const url = String(input)
    urls.push(url)

    return Promise.resolve(new Response(JSON.stringify([{ id: url, role: 'x' }]), { status: 200 }))
  }) as typeof fetch

  return { urls, users: defineFeature({ name: 'users', schema, api: '/api/users', fetcher }) }
}

function mountWith<T>(run: () => T, more: () => VNodeChild = () => null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const el = document.createElement('div')
  const Capture = (props: { fn: () => void }) => {
    props.fn()

    return null
  }
  let result: T | undefined
  const unmount = mount(
    <QueryClientProvider client={client}>
      <Capture
        fn={() => {
          result = run()
        }}
      />
      {more()}
    </QueryClientProvider>,
    el,
  )

  return { result: result as T, client, unmount }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30))

const answers = (searches: { data: () => { id: string }[] | undefined }[]) =>
  searches.map((search) => search.data()?.[0]?.id)

describe('each option, for a list and for a search', () => {
  const both = [
    ['useList', '', (users: Users, options?: ListOptions) => users.useList(options)],
    ['useSearch', 'q=ada', (users: Users, options?: ListOptions) => users.useSearch(signal('ada'), options)],
  ] as const
  type Users = ReturnType<typeof makeUsers>['users']

  /** The address with `query` and, for a search, its text at the end. */
  const address = (...query: string[]) => ['/api/users', query.filter(Boolean).join('&')].filter(Boolean).join('?')

  describe.each(both)('%s', (name, text, use) => {
    const part = name === 'useList' ? ['list'] : ['search', 'ada']

    it.each<[string, ListOptions | undefined, string, object | undefined]>([
      ['nothing', undefined, '', undefined],
      ['no params', { params: {} }, '', undefined],
      ['params', { params: { role: 'admin' } }, 'role=admin', { role: 'admin' }],
      ['page', { page: 2 }, 'page=2&pageSize=20', { page: 2, pageSize: 20 }],
      ['pageSize', { page: 2, pageSize: 5 }, 'page=2&pageSize=5', { page: 2, pageSize: 5 }],
      ['pageSize without a page', { pageSize: 5 }, '', undefined],
      ['enabled: true', { enabled: true }, '', undefined],
    ])('%s', async (_, options, query, params) => {
      const { urls, users } = makeUsers()
      const { client, unmount } = mountWith(() => use(users, options))
      await tick()

      expect(urls).toEqual([address(query, text)])
      // A list has its params in the key even when there are none; a search only when there are.
      const own = params ? [params] : name === 'useList' ? [{}] : []
      expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([['users', ...part, ...own]])
      unmount()
    })

    it('enabled: false sends nothing', async () => {
      const { urls, users } = makeUsers()
      const { result, unmount } = mountWith(() => use(users, { enabled: false }))
      await tick()

      expect(urls).toEqual([])
      expect(result.isLoading()).toBe(false)
      unmount()
    })

    it('a page that is a signal loads the next page', async () => {
      const { urls, users } = makeUsers()
      const page = signal(1)
      const { result, unmount } = mountWith(() => use(users, { page, pageSize: 5 }))
      await tick()
      page.set(2)
      await tick()

      expect(urls).toEqual([address('page=1&pageSize=5', text), address('page=2&pageSize=5', text)])
      expect(answers([result])).toEqual([urls[1]])
      unmount()
    })

    it('params as a function load again when a signal in it changes', async () => {
      const { urls, users } = makeUsers()
      const role = signal('admin')
      const { result, unmount } = mountWith(() => use(users, { params: () => ({ role: role() }) }))
      await tick()
      role.set('guest')
      await tick()

      expect(urls).toEqual([address('role=admin', text), address('role=guest', text)])
      expect(answers([result])).toEqual([urls[1]])
      unmount()
    })

    it.each([
      [60_000, 1],
      [0, 2],
    ])('staleTime %i: a second one on the page makes it %i request(s)', async (staleTime, requests) => {
      const { urls, users } = makeUsers()
      const second = signal(false)
      const Second = () => {
        use(users, { staleTime })

        return null
      }
      const { unmount } = mountWith(
        () => use(users, { staleTime }),
        () => <Show when={() => second()}>{() => <Second />}</Show>,
      )
      await tick()
      second.set(true)
      await tick()

      expect(urls).toHaveLength(requests)
      unmount()
    })
  })

  it('a function that reads a signal is the text of a search', async () => {
    const { urls, users } = makeUsers()
    const text = signal('')
    const { unmount } = mountWith(() => users.useSearch(() => text().trim()))
    await tick()
    expect(urls).toEqual([])
    text.set(' ada ')
    await tick()

    expect(urls).toEqual(['/api/users?q=ada'])
    unmount()
  })

  it('an empty text is not sent, whatever `enabled` says', async () => {
    const { urls, users } = makeUsers()
    const { unmount } = mountWith(() => [
      users.useSearch(signal('')),
      users.useSearch(signal(''), { enabled: true, page: 1 }),
    ])
    await tick()

    expect(urls).toEqual([])
    unmount()
  })
})

describe('useSearch with params', () => {
  it('two searches with the same text and other params have an answer each', async () => {
    const { users } = makeUsers()
    const { result, unmount } = mountWith(() => [
      users.useSearch(signal('ada'), { params: { role: 'admin' } }),
      users.useSearch(signal('ada'), { params: { role: 'guest' } }),
      users.useSearch(signal('ada')),
    ])
    await tick()

    expect(answers(result)).toEqual(['/api/users?role=admin&q=ada', '/api/users?role=guest&q=ada', '/api/users?q=ada'])
    unmount()
  })

  it('two searches with the same text and the same params share one request', async () => {
    const { urls, users } = makeUsers()
    const { result, unmount } = mountWith(() => [
      users.useSearch(signal('ada'), { params: { role: 'admin', page: 1 } }),
      users.useSearch(signal('ada'), { params: { page: 1, role: 'admin' } }),
    ])
    await tick()

    expect(urls).toHaveLength(1)
    expect(answers(result)).toEqual([urls[0], urls[0]])
    unmount()
  })

  it('params from a getter load again when a signal in it changes', async () => {
    const { urls, users } = makeUsers()
    const role = signal('admin')
    const { result, unmount } = mountWith(() => [
      users.useSearch(signal('ada'), {
        get params() {
          return { role: role() }
        },
      }),
    ])
    await tick()
    role.set('guest')
    await tick()

    expect(urls).toEqual(['/api/users?role=admin&q=ada', '/api/users?role=guest&q=ada'])
    expect(answers(result)).toEqual(['/api/users?role=guest&q=ada'])
    unmount()
  })
})

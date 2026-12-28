/** The `params` of a search are part of what its answer is stored under. */
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { z } from 'zod'
import { defineFeature } from '../define-feature'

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

function mountWith<T>(run: () => T): { result: T; unmount: () => void } {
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
    </QueryClientProvider>,
    el,
  )

  return { result: result as T, unmount }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30))

const answers = (searches: { data: () => { id: string }[] | undefined }[]) =>
  searches.map((search) => search.data()?.[0]?.id)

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

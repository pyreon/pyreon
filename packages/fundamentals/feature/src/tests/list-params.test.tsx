/** `params` and the search term of a list request: functions of signals, and part of what the answer is stored under. */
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

describe('params as a function', () => {
  it('useList loads again when a signal in it changes', async () => {
    const { urls, users } = makeUsers()
    const role = signal('admin')
    const { result, unmount } = mountWith(() => users.useList({ params: () => ({ role: role() }) }))
    await tick()
    role.set('guest')
    await tick()

    expect(urls).toEqual(['/api/users?role=admin', '/api/users?role=guest'])
    expect(result.data()?.[0]?.id).toBe('/api/users?role=guest')
    unmount()
  })

  it('useSearch loads again when a signal in it changes', async () => {
    const { urls, users } = makeUsers()
    const role = signal('admin')
    const { result, unmount } = mountWith(() => users.useSearch(() => 'ada', { params: () => ({ role: role() }) }))
    await tick()
    role.set('guest')
    await tick()

    expect(urls).toEqual(['/api/users?role=admin&q=ada', '/api/users?role=guest&q=ada'])
    expect(result.data()?.[0]?.id).toBe('/api/users?role=guest&q=ada')
    unmount()
  })
})

describe('useSearch', () => {
  it('two searches with the same text and other params have an answer each', async () => {
    const { users } = makeUsers()
    const { result, unmount } = mountWith(() => [
      users.useSearch(() => 'ada', { params: { role: 'admin' } }),
      users.useSearch(() => 'ada', { params: { role: 'guest' } }),
    ])
    await tick()

    expect(result.map((search) => search.data()?.[0]?.id)).toEqual([
      '/api/users?role=admin&q=ada',
      '/api/users?role=guest&q=ada',
    ])
    unmount()
  })

  it('a function that reads a signal is the term', async () => {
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
})

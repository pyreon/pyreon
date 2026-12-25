/** A function child is no component: development says so for every hook that has something to end. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useSSE, useStream, useSubscription } from '../index'

class Silent {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  readyState = 0

  close() {
    this.readyState = 2
  }

  addEventListener() {}
  removeEventListener() {}
}

const hooks: [string, () => unknown][] = [
  ['useQuery', () => useQuery(() => ({ queryKey: ['a'], queryFn: () => 1 }))],
  ['useMutation', () => useMutation({ mutationFn: async () => 1 })],
  ['useSSE', () => useSSE({ url: '/events' })],
  ['useSubscription', () => useSubscription({ url: 'wss://example.com', onMessage: () => {} })],
  ['useStream', () => useStream(() => undefined)],
]

describe('a hook in a function child of a provider', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.stubGlobal('EventSource', Silent)
    vi.stubGlobal('WebSocket', Silent)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    warn.mockRestore()
    vi.unstubAllGlobals()
  })
  const said = () => warn.mock.calls.map((call: unknown[]) => String(call[0]))

  const client = () => new QueryClient()
  it.each(hooks)('%s: names the cause and the way out', (_name, use) => {
    const end = mount(h(QueryClientProvider, { client: client() }, () => (use(), null)), document.body)
    end()
    expect(said().join('\n')).toMatch(/^\[Pyreon\] onUnmount\(\) called outside component setup[\s\S]*A function child[\s\S]*Move the hooks into a component/)
  })

  it.each(hooks)('%s: also when the child runs again', (_name, use) => {
    const on = signal(false)
    const end = mount(h(QueryClientProvider, { client: client() }, () => (on() ? (use(), 'on') : 'off')), document.body)
    expect(said()).toEqual([])
    on.set(true)
    end()
    expect(said().join('\n')).toContain('Move the hooks into a component')
  })

  it.each(hooks)('%s: nothing in a component', (_name, use) => {
    const Page = () => (use(), null)
    const end = mount(h(QueryClientProvider, { client: client() }, h(Page, null)), document.body)
    end()
    expect(said()).toEqual([])
  })
})

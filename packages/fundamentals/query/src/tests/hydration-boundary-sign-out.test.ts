/** `<HydrationBoundary>` in a page that is built again: the state of who signed out stays out, any other goes in. */
import { h, UserScope } from '@pyreon/core'
import { resetScope, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import type { DehydratedState } from '../index'
import { dehydrate, HydrationBoundary, QueryClient, QueryClientProvider, useQuery } from '../index'

/** What the server sends for `name`: a query, and a mutation that waits for the network. */
const served = (name: string): DehydratedState => {
  const source = new QueryClient()
  source.setQueryData(['me'], name)
  source.getMutationCache().build(source, { mutationKey: ['save'] }, { context: undefined, data: undefined, error: null, failureCount: 0, failureReason: null, isPaused: true, status: 'pending', submittedAt: 1, variables: name })

  return dehydrate(source)
}

const Me = () => {
  const me = useQuery(() => ({ queryKey: ['me'], queryFn: () => 'nobody', enabled: false }))

  return h('p', null, () => me.data() ?? 'empty')
}

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
})

/** A page whose boundary is inside `<UserScope>`; `state` is read as a prop is. */
function show(state: () => DehydratedState | undefined, client = new QueryClient(), outside = false) {
  const sent: unknown[] = []
  client.setMutationDefaults(['save'], {
    mutationFn: async (name) => {
      sent.push(name)
    },
  })
  const host = document.createElement('div')
  const props = Object.defineProperty({}, 'state', { get: state, enumerable: true, configurable: true })
  const end = mount(h(QueryClientProvider, { client }, outside ? h(HydrationBoundary, props, h(Me, null)) : h(UserScope, null, h(HydrationBoundary, props, h(Me, null)))), host)
  ends.push(end)
  const send = async () => {
    await client.resumePausedMutations()

    return sent
  }

  return { client, host, end, send }
}

describe('<HydrationBoundary> and a sign-out', () => {
  it('leaves the state of who signed out where it is', async () => {
    const state = served('Ada')
    const { client, host } = show(() => state)
    expect(host.textContent).toBe('Ada')
    await resetScope('user')
    expect(host.textContent).toBe('empty')
    expect(client.getQueryCache().getAll().map((query) => query.state.data)).toEqual([undefined])
    await resetScope('user')
    expect(host.textContent).toBe('empty')
  })

  it('sends no paused mutation of who signed out', async () => {
    const state = served('Ada')
    const { client, send } = show(() => state)
    expect(client.getMutationCache().getAll()).toHaveLength(1)
    await resetScope('user')
    expect(client.getMutationCache().getAll()).toHaveLength(0)
    expect(await send()).toEqual([])
  })

  it('does not take it when it comes back later, or into another client', async () => {
    const state = signal<DehydratedState | undefined>(served('Ada'))
    const first = state()
    const { host } = show(() => state())
    await resetScope('user')
    state.set(undefined)
    state.set(first)
    expect(host.textContent).toBe('empty')
    const other = show(() => first)
    expect(other.host.textContent).toBe('empty')
    expect(await other.send()).toEqual([])
  })

  it('takes a new state, with its paused mutation', async () => {
    const state = signal(served('Ada'))
    const { host, send } = show(() => state())
    await resetScope('user')
    state.set(served('Bob'))
    expect(host.textContent).toBe('Bob')
    expect(await send()).toEqual(['Bob'])
  })

  it('takes it with its paused mutation when the boundary stayed on the page', async () => {
    const state = signal(served('Ada'))
    const { host, send } = show(() => state(), new QueryClient(), true)
    await resetScope('user')
    expect(host.textContent).toBe('empty')
    state.set(served('Bob'))
    expect(host.textContent).toBe('Bob')
    expect(await send()).toEqual(['Bob'])
  })

  it('takes the state that the page gets while nobody is shown', async () => {
    const state = signal(served('Ada'))
    const { host, send } = show(() => state())
    const over = resetScope('user')
    state.set(served('Bob'))
    await over
    expect(host.textContent).toBe('Bob')
    expect(await send()).toEqual(['Bob'])
  })

  it('takes the same state again without a sign-out: another page, another client', () => {
    const state = served('Ada')
    const one = show(() => state)
    one.end()
    one.client.clear()
    expect(show(() => state, one.client).host.textContent).toBe('Ada')
    expect(show(() => state).host.textContent).toBe('Ada')
  })

  it('sends a paused mutation once when the page is opened again, or has two boundaries', async () => {
    const state = served('Ada')
    const one = show(() => state)
    one.end()
    const again = show(() => state, one.client)
    expect([...(await again.send()), ...(await one.send())]).toEqual(['Ada'])
    const both = served('Bob')
    const first = show(() => both)
    const second = show(() => both, first.client)
    expect([...(await second.send()), ...(await first.send())]).toEqual(['Bob'])
  })

  // The client was given the state. That its cache is empty does not say that nothing was sent.
  it('keeps a paused mutation out that was cleared before it was sent, not the queries', async () => {
    const state = served('Ada')
    const one = show(() => state)
    one.end()
    one.client.clear()
    const again = show(() => state, one.client)
    expect(again.host.textContent).toBe('Ada')
    expect([...(await again.send()), ...(await one.send())]).toEqual([])
  })

  it('does not send a paused mutation again that was sent and collected', async () => {
    const state = served('Ada')
    const one = show(() => state)
    expect(await one.send()).toEqual(['Ada'])
    one.end()
    const cache = one.client.getMutationCache()
    for (const mutation of cache.getAll()) cache.remove(mutation)
    const again = show(() => state, one.client)
    expect([...(await again.send()), ...(await one.send())]).toEqual(['Ada'])
  })

  it('sends a paused mutation once that two states hold, also when the page is opened again', async () => {
    const [first, second] = [served('Ada'), served('Ada')]
    const state = signal(first)
    const one = show(() => state())
    state.set(second)
    one.end()
    const again = show(() => state(), one.client)
    expect([...(await again.send()), ...(await one.send())]).toEqual(['Ada'])
  })

  it('shows the page when the state is no object', () => {
    expect(show(() => '{"queries":[]}' as never).host.textContent).toBe('empty')
  })

  it('takes it in the next test', async () => {
    const state = served('Ada')
    show(() => state).end()
    await resetScope('test')
    expect(show(() => state).host.textContent).toBe('Ada')
  })
})

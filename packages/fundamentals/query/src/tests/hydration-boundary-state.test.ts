// A file of its own: with the server renderer loaded, a client outside a request counts as the server's.
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import type { DehydratedState } from '../index'
import { dehydrate, HydrationBoundary, QueryClient, QueryClientProvider, useQuery } from '../index'

describe('<HydrationBoundary> and a new state', () => {
  /** What the server sends for a query it fetched at `time`. */
  const served = (text: string, time: number): DehydratedState => {
    const server = new QueryClient()
    server.setQueryData(['post'], text, { updatedAt: time })

    return dehydrate(server)
  }
  const show = (state: () => DehydratedState | undefined) => {
    const page = new QueryClient()
    const props = Object.defineProperty({}, 'state', { get: state, enumerable: true, configurable: true })
    const end = mount(h(QueryClientProvider, { client: page }, h(HydrationBoundary, props)), document.body)

    return { page, end }
  }

  it('puts the data of a later loader run into the client', () => {
    const state = signal<DehydratedState | undefined>(undefined)
    const { page, end } = show(() => state())
    state.set(served('one', 1000))
    expect(page.getQueryData(['post'])).toBe('one')
    state.set(served('two', 2000))
    expect(page.getQueryData(['post'])).toBe('two')
    state.set(undefined)
    expect(page.getQueryData(['post'])).toBe('two')
    end()
  })

  it('keeps what the page has fetched since', () => {
    const state = signal(served('one', 1000))
    const { page, end } = show(() => state())
    page.setQueryData(['post'], 'fetched here', { updatedAt: 3000 })
    state.set(served('two', 2000))
    expect(page.getQueryData(['post'])).toBe('fetched here')
    state.set(served('three', 4000))
    expect(page.getQueryData(['post'])).toBe('three')
    end()
  })

  it('is there before the query below switches to its key', async () => {
    const id = signal(1)
    const states: Record<number, DehydratedState> = {}
    for (const one of [1, 2]) {
      const server = new QueryClient()
      server.setQueryData(['post', one], `post ${one}`)
      states[one] = dehydrate(server)
    }
    let fetches = 0
    const Post = () => {
      const post = useQuery(() => ({
        queryKey: ['post', id()],
        queryFn: async () => {
          fetches++

          return 'fetched'
        },
        staleTime: Number.POSITIVE_INFINITY,
      }))

      return h('p', null, () => post.data())
    }
    const props = Object.defineProperty({}, 'state', { get: () => states[id()], enumerable: true, configurable: true })
    const host = document.createElement('div')
    const end = mount(h(QueryClientProvider, { client: new QueryClient() }, h(HydrationBoundary, props, h(Post, null))), host)
    expect(host.textContent).toBe('post 1')
    id.set(2)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(host.textContent).toBe('post 2')
    expect(fetches).toBe(0)
    end()
  })

  describe('sends a paused mutation of the state once', () => {
    const paused = (): QueryClient => {
      const source = new QueryClient()
      source.getMutationCache().build(source, { mutationKey: ['save'] }, { context: undefined, data: undefined, error: null, failureCount: 0, failureReason: null, isPaused: true, status: 'pending', submittedAt: 1, variables: 'x' })

      return source
    }
    const posts = async (give: (again: () => number) => DehydratedState | undefined): Promise<number> => {
      let sent = 0
      const again = signal(0)
      const page = new QueryClient()
      page.setMutationDefaults(['save'], {
        mutationFn: async () => {
          sent++
        },
      })
      const props = Object.defineProperty({}, 'state', { get: () => give(again), enumerable: true, configurable: true })
      const end = mount(h(QueryClientProvider, { client: page }, h(HydrationBoundary, props)), document.body)
      again.set(1)
      again.set(0)
      again.set(2)
      await page.resumePausedMutations()
      end()

      return sent
    }

    it('one object', async () => {
      const state = dehydrate(paused())
      expect(await posts(() => state)).toBe(1)
    })

    it('a new object at every read', async () => {
      const source = paused()
      expect(await posts(() => dehydrate(source))).toBe(1)
    })

    it('a state that comes later, goes and comes again', async () => {
      const source = paused()
      expect(await posts((again) => (again() === 0 ? undefined : dehydrate(source)))).toBe(1)
    })

    it('a new object at every read, and a change', async () => {
      const source = paused()
      expect(
        await posts((again) => {
          again()

          return dehydrate(source)
        }),
      ).toBe(1)
    })
  })
})

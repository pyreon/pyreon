// @vitest-environment node
/**
 * Hooks on a `shareAcrossRequests` client, in a server render. Nothing
 * unmounts there, so the request ends them (`endHook` in `request-client.ts`):
 * between two requests nothing listens to the client and nothing observes its
 * queries. The page itself is what it was: a hook is subscribed until its
 * request ends, and a fetch that a render started runs on for the next one.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import * as hooks from '../index'
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useIsFetching,
  useIsMutating,
  useMutationState,
  useQueries,
  useQuery,
} from '../index'
import { after, attached, everyHook, FIRST, LATER, NOTHING, tick } from './fixtures/every-hook'

const TEMPLATE = '<!--pyreon-head--><!--pyreon-app--><!--pyreon-scripts-->'

type Mode = 'string' | 'stream'

/** One request for a page that shows `component`. */
async function get(
  client: QueryClient,
  component: ComponentFn,
  mode: Mode,
  {
    suspenseTimeoutMs = 1000,
    loader,
    path = '/',
  }: { suspenseTimeoutMs?: number; loader?: () => Promise<void>; path?: string } = {},
): Promise<string> {
  const handler = createHandler({
    App: () => h(QueryClientProvider, { client }, h(RouterView, null)),
    routes: [{ path, component, ...(loader ? { loader } : {}) } as RouteRecord],
    mode,
    template: TEMPLATE,
    clientEntry: false,
    suspenseTimeoutMs,
  })

  return (await handler(new Request(`http://x${path}`))).text()
}

const shared = () => new QueryClient({ shareAcrossRequests: true, defaultOptions: { queries: { staleTime: 60_000 } } })

const EveryHook = everyHook(hooks)

describe.each<Mode>(['string', 'stream'])('hooks on a shared client, %s render', (mode) => {
  it('20 renders: the same page as ever', async () => {
    const client = shared()
    expect(await get(client, EveryHook, mode)).toContain(`<p>${FIRST}</p>`)
    await tick(20)
    for (let i = 0; i < 19; i++) {
      expect(await get(client, EveryHook, mode)).toContain(`<p>${LATER}</p>`)
    }
  })

  it('20 renders: nothing listens to the client or observes a query afterwards', async () => {
    const client = shared()
    for (let i = 0; i < 20; i++) await get(client, EveryHook, mode)
    await tick(20)
    expect(client.getQueryCache().getAll()).toHaveLength(4)
    expect(attached(client)).toEqual(NOTHING)
  })

  it('a query nothing uses any more leaves the client after its `gcTime`', async () => {
    const client = shared()
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['one'], queryFn: after(1, 'one'), gcTime: 30 }))

      return h('p', null, () => q.data() ?? 'loading')
    }
    await get(client, Page, mode)
    await tick(10)
    expect(await get(client, Page, mode)).toContain('<p>one</p>')
    await tick(60)
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it('a hook is subscribed until its request ends: a late part of the page sees the data', async () => {
    const client = shared()
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['one'], queryFn: after(5, 'one') }))
      const show = () => q.data() ?? 'loading'
      const Late = async () => {
        await tick(20)

        return h('b', null, show)
      }

      return h('div', null, h('p', null, show), h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null)))
    }
    const html = await get(client, Page, mode)
    expect(html).toContain('<p>loading</p>')
    expect(html).toContain('<b>one</b>')
    expect(attached(client)).toEqual(NOTHING)
  })
})

describe('a fetch that runs when the page is done', () => {
  /** A query whose `queryFn` reads its `signal`: TanStack aborts such a fetch when its last observer leaves. */
  function slowQuery() {
    const signals: AbortSignal[] = []
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({
        queryKey: ['slow'],
        queryFn: async ({ signal }) => {
          signals.push(signal)
          const call = signals.length
          await tick(30)

          return `fetch-${call}`
        },
      }))

      return h('p', null, () => q.data() ?? 'loading')
    }

    return { Page, signals }
  }

  it('goes on for the next visitor, with one observer however many renders ended', async () => {
    const client = shared()
    const { Page, signals } = slowQuery()
    for (let i = 0; i < 5; i++) expect(await get(client, Page, 'string')).toContain('<p>loading</p>')
    expect(attached(client), 'while it runs').toEqual({ ...NOTHING, observers: 1 })
    await tick(50)
    expect(signals.map((signal) => signal.aborted)).toEqual([false])
    expect(attached(client), 'when it has settled').toEqual(NOTHING)
    expect(await get(client, Page, 'string')).toContain('<p>fetch-1</p>')
  })

  it('and so does a second fetch of the same query, later', async () => {
    const client = shared()
    const { Page, signals } = slowQuery()
    await get(client, Page, 'string')
    await tick(50)
    await client.invalidateQueries({ queryKey: ['slow'] })
    expect(await get(client, Page, 'string')).toContain('<p>fetch-1</p>')
    await tick(50)
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false])
    expect(client.getQueryData(['slow'])).toBe('fetch-2')
  })

  it('also those of `useQueries`, two of one query among them, and of `useInfiniteQuery`', async () => {
    const client = shared()
    const signals: AbortSignal[] = []
    const slow = (value: string) => ({
      queryKey: [value],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        signals.push(signal)
        await tick(20)

        return value
      },
    })
    const Page: ComponentFn = () => {
      const many = useQueries(() => [slow('twice'), slow('twice'), slow('once')])
      const pages = useInfiniteQuery(() => ({ ...slow('pages'), initialPageParam: 0, getNextPageParam: () => undefined }))

      return h('p', null, () => [...many().map((result) => result.data), pages.data()?.pages[0]].join(' '))
    }
    await get(client, Page, 'string')
    await tick(40)
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false, false])
    expect(attached(client)).toEqual(NOTHING)
    expect(await get(client, Page, 'string')).toContain('<p>twice twice once pages</p>')
  })

  it('a held query leaves after its `gcTime` as well', async () => {
    const client = shared()
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({ queryKey: ['one'], queryFn: after(10, 'one'), gcTime: 30 }))

      return h('p', null, () => q.data() ?? 'loading')
    }
    expect(await get(client, Page, 'string')).toContain('<p>loading</p>')
    await tick(20)
    expect(client.getQueryData(['one'])).toBe('one')
    await tick(60)
    expect(client.getQueryCache().getAll()).toEqual([])
  })

  it.each([
    ['the page', false],
    ['another request', true],
  ])('that %s started: nothing of a page that is done runs, neither its `select` nor what listens to its signals', async (_name, another) => {
    const client = shared()
    const ran: string[] = []
    const { Page: Slow, signals } = slowQuery()
    const Page: ComponentFn = () => {
      const run = <T>(what: string, value: T) => {
        ran.push(what)

        return value
      }
      const queryFn = after(20, 'fetch-1')
      const one = useQuery(() => ({ queryKey: ['slow'], queryFn, select: (data: string) => run('select', data) }))
      const many = useQueries(() => [{ queryKey: ['slow'], queryFn, select: (data: string) => run('select of many', data) }])
      one.data.subscribe(() => run('listener', null))
      many.subscribe(() => run('listener of many', null))

      return h('p', null, () => one.data() ?? 'loading')
    }
    if (another) await get(client, Slow, 'string')
    expect(await get(client, Page, 'string')).toContain('<p>loading</p>')
    await tick(50)
    expect(client.getQueryData(['slow'])).toBe('fetch-1')
    expect(signals).toHaveLength(another ? 1 : 0)
    expect(ran).toEqual([])
  })

  it('a failed one lets go too', async () => {
    const client = shared()
    const Page: ComponentFn = () => {
      const q = useQuery(() => ({
        queryKey: ['fails'],
        queryFn: async () => {
          await tick(5)
          throw new Error('down')
        },
      }))

      return h('p', null, () => q.status())
    }
    expect(await get(client, Page, 'string')).toContain('<p>pending</p>')
    await tick(20)
    expect(client.getQueryState(['fails'])?.status).toBe('error')
    expect(attached(client)).toEqual(NOTHING)
  })

  it('a refetch that replaces it goes on as well', async () => {
    const client = shared()
    client.setQueryData(['slow'], 'old', { updatedAt: 1 })
    const { Page, signals } = slowQuery()
    expect(await get(client, Page, 'string')).toContain('<p>old</p>')
    // A webhook, say: the running fetch may hold what was there before the change.
    await client.invalidateQueries({ queryKey: ['slow'] })
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false])
    expect(client.getQueryData(['slow'])).toBe('fetch-2')
    await tick(0)
    expect(attached(client)).toEqual(NOTHING)
  })

  describe.each(['removeQueries', 'clear'] as const)('its query was removed with `%s` while the page rendered', (how) => {
    /** One page that is still open when its query, which fetches, leaves the client. */
    async function removed() {
      const client = shared()
      let calls = 0
      const Page: ComponentFn = () => {
        const q = useQuery(() => ({
          queryKey: ['gone'],
          queryFn: async ({ signal }) => {
            void signal.aborted
            const call = ++calls
            await tick(20)

            return `v${call}`
          },
        }))
        const Wait = async () => {
          await tick(10)

          return null
        }

        return h('p', null, () => q.data() ?? 'loading', h(Wait as unknown as ComponentFn, null))
      }
      const first = get(client, Page, 'string')
      await tick(3)
      expect(client.getQueryState(['gone'])?.fetchStatus).toBe('fetching')
      if (how === 'clear') client.clear()
      else client.removeQueries({ queryKey: ['gone'] })

      return { client, Page, first }
    }

    it('and built again by another page: that one keeps its options', async () => {
      const { client, Page, first } = await removed()
      const second = get(client, Page, 'string')
      await first
      const again = client.getQueryCache().find({ queryKey: ['gone'] })
      expect(again?.state.fetchStatus).toBe('fetching')
      expect(again?.options.queryFn).toBeTypeOf('function')
      await second
      await tick(30)
      expect(client.getQueryData(['gone'])).toBe('v2')
      await client.invalidateQueries({ queryKey: ['gone'], refetchType: 'all' })
      expect(client.getQueryState(['gone'])).toMatchObject({ data: 'v3', status: 'success', error: null })
      expect(attached(client)).toEqual(NOTHING)
    })

    it('and not built again: nothing is put into the client', async () => {
      const { client, first } = await removed()
      const events: string[] = []
      const stop = client.getQueryCache().subscribe(({ type }) => events.push(type))
      await first
      await tick(30)
      stop()
      expect(client.getQueryCache().getAll()).toEqual([])
      expect(events).not.toContain('added')
    })
  })
})

it('between requests a query is not in use: `invalidateQueries` marks it, and `refetchType: "all"` fetches it', async () => {
  const client = shared()
  let calls = 0
  const Page: ComponentFn = () => {
    const q = useQuery(() => ({ queryKey: ['n'], queryFn: async () => ++calls }))

    return h('p', null, () => q.data() ?? 'loading')
  }
  await get(client, Page, 'string')
  await tick(5)
  await client.invalidateQueries({ queryKey: ['n'] })
  expect(calls).toBe(1)
  expect(await get(client, Page, 'string'), 'a page does not wait for a hook').toContain('<p>1</p>')
  await tick(5)
  expect(calls).toBe(2)
  await client.invalidateQueries({ queryKey: ['n'], refetchType: 'all' })
  expect(await get(client, Page, 'string')).toContain('<p>3</p>')
})

describe.each<Mode>(['string', 'stream'])('a loader that fetches with a time as `staleTime`, %s render', (mode) => {
  /** A query whose value changes with every fetch, the page that shows it, and its loader. */
  function counted(fetchFails: (call: number) => boolean = () => false, read = (call: number) => `v${call}`) {
    const client = shared()
    const calls = { n: 0 }
    const query = {
      queryKey: ['n'],
      queryFn: async () => {
        const call = ++calls.n
        const value = read(call)
        await tick(5)
        if (fetchFails(call)) throw new Error('down')

        return value
      },
    }
    const Page: ComponentFn = () => {
      const q = useQuery(() => query)

      return h('p', null, () => `${q.data()} ${q.error()?.message ?? 'fine'}`)
    }
    const loader = async () => {
      await client.query({ ...query, staleTime: 60_000 })
    }

    return { client, calls, loader, page: (load = loader) => get(client, Page, mode, { loader: load }) }
  }

  it('waits for an invalidated query: no page shows the old data, and two at once share one fetch', async () => {
    const { client, calls, page } = counted()
    expect(await page()).toContain('<p>v1 fine</p>')
    expect(await page()).toContain('<p>v1 fine</p>')
    expect(calls.n).toBe(1)
    await client.invalidateQueries({ queryKey: ['n'] })
    for (const html of await Promise.all([page(), page()])) expect(html).toContain('<p>v2 fine</p>')
    expect(calls.n).toBe(2)
  })

  it('joins the fetch that `refetchType: "all"` started', async () => {
    const { client, calls, page } = counted()
    await page()
    const refreshed = client.invalidateQueries({ queryKey: ['n'], refetchType: 'all' })
    expect(await page()).toContain('<p>v2 fine</p>')
    await refreshed
    expect(calls.n).toBe(2)
  })

  it('a change while a refetch runs: `refetchType: "all"` fetches again, for the page that waits too', async () => {
    const db = { value: 'old' }
    const { client, calls, page } = counted(undefined, () => db.value)
    await page()
    await client.invalidateQueries({ queryKey: ['n'] })
    const waiting = page()
    await tick(2)
    expect(calls.n, 'the refetch has read the old value').toBe(2)
    db.value = 'new'
    await client.invalidateQueries({ queryKey: ['n'], refetchType: 'all' })
    expect(await waiting).toContain('<p>new fine</p>')
    expect(await page()).toContain('<p>new fine</p>')
    expect(calls.n).toBe(3)
  })

  it('and when that fetch fails: with `.catch`, the old data and the error', async () => {
    const { client, loader, page } = counted((call) => call > 1)
    await page()
    await client.invalidateQueries({ queryKey: ['n'] })
    expect(await page(() => loader().catch(() => {}))).toContain('<p>v1 down</p>')
    await tick(20)
    expect(attached(client)).toEqual(NOTHING)
  })
})

it.each<Mode>(['string', 'stream'])('what the client calls of a page that waits runs in the request of that page, %s render', async (mode) => {
  const client = shared()
  /** What ran of `/late` once it was set up, and in which request. */
  const ran = new Map<string, Set<string>>()
  const path = () => new URL(currentRequest()?.url ?? 'http://x/none').pathname
  const Page: ComponentFn = () => {
    const me = path()
    let ready = false
    const say = <T,>(what: string, value: T): T => {
      if (ready && me === '/late') ran.set(what, (ran.get(what) ?? new Set()).add(path()))

      return value
    }
    const one = useQuery(() => ({
      queryKey: ['one'],
      queryFn: after(20, 1),
      select: (data: number) => say('select of useQuery', data),
      enabled: () => say('enabled', true),
      staleTime: () => say('staleTime', 60_000),
      notifyOnChangeProps: () => say('notifyOnChangeProps', undefined),
    }))
    const ids = signal([1])
    const many = useQueries(() =>
      ids().map((id) => ({
        queryKey: ['many', id],
        queryFn: after(20, id),
        select: (data: number) => say(`select ${id} of useQueries`, data),
      })),
    )
    // A query that joins the list later is one of the page too.
    ids.set([1, 2])
    const pages = useInfiniteQuery(() => ({
      queryKey: ['pages'],
      queryFn: after(20, 'page'),
      initialPageParam: 0,
      getNextPageParam: () => undefined,
      select: (data) => say('select of useInfiniteQuery', data),
    }))
    const fetching = useIsFetching({ predicate: () => say('predicate of useIsFetching', true) })
    const mutating = useIsMutating({ predicate: () => say('predicate of useIsMutating', true) })
    const mutations = useMutationState(() => ({ select: () => say('select of useMutationState', 1) }))
    ready = true
    const Wait = async () => {
      await tick(me === '/late' ? 50 : 0)

      return null
    }

    return h(
      'p',
      null,
      () => [one.data(), many().length, pages.status(), fetching(), mutating(), mutations().length].join(' '),
      h(Wait as unknown as ComponentFn, null),
    )
  }
  const first = get(client, Page, mode, { path: '/first' })
  await tick(5)
  const late = get(client, Page, mode, { path: '/late' })
  await tick(5)
  // Outside both requests.
  await client.getMutationCache().build(client, { mutationFn: after(0, 1) }).execute(undefined)
  await Promise.all([first, late])
  expect(Object.fromEntries([...ran].map(([what, where]) => [what, [...where]]))).toEqual({
    'select of useQuery': ['/late'],
    enabled: ['/late'],
    staleTime: ['/late'],
    notifyOnChangeProps: ['/late'],
    'select 1 of useQueries': ['/late'],
    'select 2 of useQueries': ['/late'],
    'select of useInfiniteQuery': ['/late'],
    'predicate of useIsFetching': ['/late'],
    'predicate of useIsMutating': ['/late'],
    'select of useMutationState': ['/late'],
  })
})

it('a hook that a timed-out boundary calls after its request ended keeps nothing', async () => {
  const client = shared()
  let called = false
  const Child: ComponentFn = () => {
    called = true
    const q = useQuery(() => ({ queryKey: ['late'], queryFn: after(5, 'late') }))
    useIsFetching()

    return h('b', null, () => q.data() ?? 'loading')
  }
  const Late = async () => {
    await tick(30)

    return h(Child, null)
  }
  const Page: ComponentFn = () => h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null))
  expect(await get(client, Page, 'stream', { suspenseTimeoutMs: 5 })).toContain('wait')
  expect(called, 'the page was sent before').toBe(false)
  await tick(60)
  expect(called).toBe(true)
  expect(attached(client)).toEqual(NOTHING)
})

it('a request-scoped client: its listeners hear what they heard before, no hook is ended one by one', async () => {
  const client = new QueryClient()
  const events: string[] = []
  client.getQueryCache().subscribe((event) => events.push(event.type))
  await get(client, EveryHook, 'string')
  await tick(20)
  expect(events).toContain('observerAdded')
  expect(events).not.toContain('observerRemoved')
})

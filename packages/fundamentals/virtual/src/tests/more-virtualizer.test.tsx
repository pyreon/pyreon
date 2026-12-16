// `more` through the real virtualizer (happy-dom: a scroll container with a faked 200px client size, so TanStack
// computes a visible range without layout). The policy's edge cases are pinned in `more.test.ts`; real scrolling is
// in `more.browser.test.tsx`.
import { QueryClient, QueryClientProvider, type UseInfiniteQueryResult, useInfiniteQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  useVirtualizer,
  type UseVirtualizerOptions,
  useWindowVirtualizer,
  type VirtualMoreOptions,
  type VirtualMoreSource,
} from '../index'

afterEach(() => vi.restoreAllMocks())

function scrollContainer(height = 200): HTMLDivElement {
  const el = document.createElement('div')
  Object.defineProperty(el, 'offsetHeight', { value: height })
  Object.defineProperty(el, 'offsetWidth', { value: 300 })
  Object.defineProperty(el, 'clientWidth', { value: 300 })
  Object.defineProperty(el, 'clientHeight', { value: height })
  Object.defineProperty(el, 'scrollHeight', { value: 100_000 })
  document.body.appendChild(el)

  return el
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0))

async function waitUntil(cond: () => boolean, ms = 1000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('waitUntil: timed out')
    await new Promise<void>((r) => setTimeout(r, 5))
  }
}

interface Page {
  rows: number[]
  next: number | undefined
}

describe('types: what `more` accepts', () => {
  it('takes a useInfiniteQuery() result as is, and a hand-written object', () => {
    expectTypeOf<UseInfiniteQueryResult<Page>>().toMatchTypeOf<VirtualMoreSource>()
    expectTypeOf<UseInfiniteQueryResult<Page, Error>>().toMatchTypeOf<VirtualMoreSource>()
    const handWritten = { hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage: () => {} }
    expectTypeOf(handWritten).toMatchTypeOf<VirtualMoreSource>()
    expectTypeOf<VirtualMoreOptions>().toHaveProperty('moreThreshold')

    // Compile-only: the option sits next to TanStack's in both hooks' option bags.
    const typeOnly = (query: UseInfiniteQueryResult<Page>) => {
      const opts: UseVirtualizerOptions<HTMLDivElement, HTMLElement> = () => ({
        count: 0,
        getScrollElement: () => null,
        estimateSize: () => 20,
        more: query,
        moreThreshold: 5,
      })
      useWindowVirtualizer(() => ({ count: 0, estimateSize: () => 20, more: handWritten }))
      return opts
    }
    void typeOnly
  })

  it('rejects a source missing a member', () => {
    const typeOnly = () => {
      useVirtualizer(() => ({
        count: 0,
        getScrollElement: () => null,
        estimateSize: () => 20,
        // @ts-expect-error — isFetchingNextPage is required: without it a second fetch could start mid-flight
        more: { hasNextPage: () => true, fetchNextPage: () => {} },
      }))
    }
    void typeOnly
  })
})

describe('useVirtualizer({ more }) with @pyreon/query useInfiniteQuery', () => {
  function mountQueryList(queryFn: (page: number) => Promise<Page>, opts: { threshold?: number } = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const scroll = scrollContainer()
    const host = document.createElement('div')
    document.body.appendChild(host)
    let query!: UseInfiniteQueryResult<Page>
    let virtual!: ReturnType<typeof useVirtualizer<HTMLDivElement, HTMLElement>>
    const List = () => {
      query = useInfiniteQuery(() => ({
        queryKey: ['more-list'],
        queryFn: ({ pageParam }) => queryFn(pageParam as number),
        initialPageParam: 0,
        getNextPageParam: (last: Page) => last.next,
      }))
      virtual = useVirtualizer<HTMLDivElement, HTMLElement>(() => ({
        count: query.data()?.pages.reduce((n, p) => n + p.rows.length, 0) ?? 0,
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: query,
        moreThreshold: opts.threshold,
      }))

      return null
    }
    const unmount = mount(
      <QueryClientProvider client={client}>
        <List />
      </QueryClientProvider>,
      host,
    )

    return {
      query: () => query,
      virtual: () => virtual,
      client,
      unmount: () => {
        unmount()
        host.remove()
        scroll.remove()
        client.clear()
      },
    }
  }

  it('keeps loading short pages until the viewport is full, one fetch at a time', async () => {
    let active = 0
    let maxActive = 0
    const calls: number[] = []
    const queryFn = async (page: number): Promise<Page> => {
      calls.push(page)
      active++
      maxActive = Math.max(maxActive, active)
      await settle()
      active--
      // 5 rows a page, 20 pages exist.
      return { rows: [0, 1, 2, 3, 4].map((i) => page * 5 + i), next: page < 19 ? page + 1 : undefined }
    }
    const t = mountQueryList(queryFn)
    // 200px / 20px = 10 visible rows (last visible index 9). With the default threshold of 10 the end is "near"
    // while count - 1 - 9 <= 10, i.e. count <= 20: pages load until count is 25, then stop.
    await waitUntil(() => t.virtual().instance.options.count === 25 && !t.query().isFetching())
    await new Promise((r) => setTimeout(r, 50))
    expect(t.virtual().instance.options.count).toBe(25)
    expect(calls).toEqual([0, 1, 2, 3, 4])
    expect(maxActive).toBe(1)
    t.unmount()
  })

  it('a failed next page is not retried in a loop', async () => {
    const calls: number[] = []
    const queryFn = async (page: number): Promise<Page> => {
      calls.push(page)
      await settle()
      if (page === 1) throw new Error('offline')

      return { rows: [0, 1, 2], next: page + 1 }
    }
    const t = mountQueryList(queryFn)
    await waitUntil(() => t.query().error() !== null)
    await new Promise((r) => setTimeout(r, 100))
    expect(calls).toEqual([0, 1])
    expect(t.query().error()).toBeInstanceOf(Error)
    t.unmount()
  })

  it('loads the next page after an empty first page', async () => {
    const calls: number[] = []
    const queryFn = async (page: number): Promise<Page> => {
      calls.push(page)
      await settle()
      return page === 0 ? { rows: [], next: 1 } : { rows: Array.from({ length: 40 }, (_, i) => i), next: undefined }
    }
    const t = mountQueryList(queryFn)
    await waitUntil(() => t.virtual().instance.options.count === 40)
    expect(calls).toEqual([0, 1])
    t.unmount()
  })

  it('a reset query starts over from its first page and loads on from there', async () => {
    const calls: number[] = []
    const queryFn = async (page: number): Promise<Page> => {
      calls.push(page)
      await settle()
      return { rows: Array.from({ length: 15 }, (_, i) => page * 15 + i), next: page < 5 ? page + 1 : undefined }
    }
    const t = mountQueryList(queryFn)
    // 15 rows: 15 - 1 - 9 = 5 <= 10 → one more page → 30 rows: 20 > 10 → stop.
    await waitUntil(() => t.virtual().instance.options.count === 30 && !t.query().isFetching())
    expect(calls).toEqual([0, 1])
    await t.client.resetQueries({ queryKey: ['more-list'] })
    await waitUntil(() => t.virtual().instance.options.count === 30 && !t.query().isFetching())
    await new Promise((r) => setTimeout(r, 30))
    expect(calls).toEqual([0, 1, 0, 1])
    t.unmount()
  })
})

describe('useVirtualizer({ more }) with a hand-written source', () => {
  function handSource() {
    const hasNext = signal(false)
    const fetching = signal(false)
    const fetchNextPage = vi.fn(() => {})
    const src: VirtualMoreSource = {
      hasNextPage: () => hasNext(),
      isFetchingNextPage: () => fetching(),
      fetchNextPage,
    }

    return { hasNext, fetching, fetchNextPage, src }
  }

  function mountWith<T>(fn: () => T): { result: T; unmount: () => void } {
    let result: T | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const Wrapper = () => {
      result = fn()
      return null
    }
    const unmount = mount(<Wrapper />, el)

    return {
      result: result!,
      unmount: () => {
        unmount()
        el.remove()
      },
    }
  }

  it('re-checks when hasNextPage turns true, and when a growing count still ends near the viewport', async () => {
    const s = handSource()
    const count = signal(5)
    const scroll = scrollContainer()
    const { unmount } = mountWith(() =>
      useVirtualizer(() => ({
        count: count(),
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: s.src,
      })),
    )
    expect(s.fetchNextPage).not.toHaveBeenCalled()
    s.hasNext.set(true)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(1)
    await settle()
    count.set(10)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(2)
    await settle()
    // While the source reports a fetch, a new arrival waits for it.
    s.fetching.set(true)
    count.set(15)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(2)
    s.fetching.set(false)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(3)
    await settle()
    // Far from the end: nothing.
    count.set(1000)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(3)
    unmount()
    scroll.remove()
  })

  it('a source given later is picked up; removing it stops loading', () => {
    const s = handSource()
    s.hasNext.set(true)
    const on = signal(false)
    const count = signal(5)
    const scroll = scrollContainer()
    const { unmount } = mountWith(() =>
      useVirtualizer(() => ({
        count: count(),
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: on() ? s.src : undefined,
      })),
    )
    expect(s.fetchNextPage).not.toHaveBeenCalled()
    on.set(true)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(1)
    on.set(false)
    count.set(8)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(1)
    unmount()
    scroll.remove()
  })

  it('a new moreThreshold re-checks even though no visible row moved', () => {
    const s = handSource()
    s.hasNext.set(true)
    const threshold = signal(10)
    const scroll = scrollContainer()
    const { unmount } = mountWith(() =>
      useVirtualizer(() => ({
        count: 30,
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: s.src,
        moreThreshold: threshold(),
      })),
    )
    // Rows 0..9 visible: 30 - 1 - 9 = 20 rows from the end.
    expect(s.fetchNextPage).not.toHaveBeenCalled()
    threshold.set(20)
    expect(s.fetchNextPage).toHaveBeenCalledTimes(1)
    unmount()
    scroll.remove()
  })

  it('disposes on unmount: nothing fetches afterwards', () => {
    const s = handSource()
    const scroll = scrollContainer()
    const { unmount } = mountWith(() =>
      useVirtualizer(() => ({ count: 0, getScrollElement: () => scroll, estimateSize: () => 20, more: s.src })),
    )
    unmount()
    s.hasNext.set(true)
    expect(s.fetchNextPage).not.toHaveBeenCalled()
    scroll.remove()
  })

  it('a fetch that settles after unmount starts nothing, even though its rows landed meanwhile', async () => {
    let resolve!: () => void
    const fetchNextPage = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r
        }),
    )
    const count = signal(5)
    const scroll = scrollContainer()
    const { unmount } = mountWith(() =>
      useVirtualizer(() => ({
        count: count(),
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: { hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage },
      })),
    )
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    count.set(10)
    unmount()
    resolve()
    await settle()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    scroll.remove()
  })

  it('useWindowVirtualizer takes the same option', () => {
    const s = handSource()
    s.hasNext.set(true)
    const { unmount } = mountWith(() =>
      useWindowVirtualizer(() => ({ count: 0, estimateSize: () => 20, more: s.src })),
    )
    expect(s.fetchNextPage).toHaveBeenCalledTimes(1)
    unmount()
  })
})

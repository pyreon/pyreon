// `more: loadMore(query)` against a real `useInfiniteQuery()` when something else touches the query while a page
// loads — a new key, an invalidation, a refetch, `maxPages` — and the shapes an app writes around it (a loading row
// in the count, a source object built inside the options accessor). Each one used to stall for good or loop.
import { QueryClient, QueryClientProvider, type UseInfiniteQueryResult, useInfiniteQuery } from '@pyreon/query'
import { batch, computed, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { keepPreviousData } from '@tanstack/query-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_UNCHANGED } from '../more'
import { type LoadMore, loadMore, useVirtualizer, type VirtualMoreSource } from '../index'

afterEach(() => vi.restoreAllMocks())

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function scrollContainer(height = 200, width = 300): HTMLDivElement {
  const el = document.createElement('div')
  Object.defineProperty(el, 'offsetHeight', { value: height })
  Object.defineProperty(el, 'offsetWidth', { value: width })
  Object.defineProperty(el, 'clientWidth', { value: width })
  Object.defineProperty(el, 'clientHeight', { value: height })
  Object.defineProperty(el, 'scrollHeight', { value: 100_000 })
  document.body.appendChild(el)

  return el
}

interface Page {
  rows: number[]
  next: number | undefined
}

interface Setup {
  pageSize: number
  pages: number
  delay?: (page: number, key: string) => number
  fail?: (page: number, attempt: number) => boolean
  threshold?: number
  maxPages?: number
  keepPrev?: boolean
  key?: () => string
  /** Build the source as an object literal inside the options accessor, and put a loading row in the count. */
  adapted?: boolean
  /** Put a `computed()` between the query and `count`. */
  derived?: boolean
}

/** A list of 10 visible rows (200px / 20px) over an infinite query. Near its end while it has at most 20 rows. */
function setup(o: Setup) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const calls: string[] = []
  const attempts = new Map<number, number>()
  let q!: UseInfiniteQueryResult<Page>
  let count!: () => number
  const scroll = scrollContainer()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const loadPage = async (page: number, key: string): Promise<Page> => {
    calls.push(`${key}:${page}`)
    const n = (attempts.get(page) ?? 0) + 1
    attempts.set(page, n)
    await wait(o.delay?.(page, key) ?? 2)
    if (o.fail?.(page, n)) throw new Error(`fail ${page}`)

    return {
      rows: Array.from({ length: o.pageSize }, (_, i) => page * o.pageSize + i),
      next: page + 1 < o.pages ? page + 1 : undefined,
    }
  }
  const List = () => {
    q = useInfiniteQuery(() => ({
      queryKey: ['more-query', o.key?.() ?? 'k'],
      queryFn: ({ pageParam, queryKey }) => loadPage(pageParam as number, String(queryKey[1])),
      initialPageParam: 0,
      getNextPageParam: (l: Page) => l.next,
      ...(o.maxPages === undefined
        ? {}
        : {
            maxPages: o.maxPages,
            getPreviousPageParam: (f: Page) => (f.rows[0]! > 0 ? f.rows[0]! / o.pageSize - 1 : undefined),
          }),
      ...(o.keepPrev === true ? { placeholderData: keepPreviousData } : {}),
    }))
    const sum = () => q.data()?.pages.reduce((n, p) => n + p.rows.length, 0) ?? 0
    const rows = o.derived === true ? computed(sum) : sum
    const v = useVirtualizer<HTMLDivElement, HTMLElement>(() => ({
      count: rows() + (o.adapted === true && q.isFetchingNextPage() ? 1 : 0),
      getScrollElement: () => scroll,
      estimateSize: () => 20,
      more:
        o.adapted === true
          ? loadMore({
              hasNextPage: q.hasNextPage,
              isFetchingNextPage: q.isFetchingNextPage,
              fetchNextPage: () => q.fetchNextPage(),
            })
          : loadMore(q, { threshold: o.threshold }),
    }))
    count = () => v.instance.options.count

    return null
  }
  const unmount = mount(
    <QueryClientProvider client={client}>
      <List />
    </QueryClientProvider>,
    host,
  )

  return {
    client,
    calls,
    q: () => q,
    count: () => count(),
    done: () => {
      unmount()
      host.remove()
      scroll.remove()
      client.clear()
    },
  }
}

describe('loadMore(query) when something else fetches during a page load', () => {
  it('invalidateQueries while a page loads: loads on afterwards', async () => {
    // 30 rows a page, threshold 25: near the end while count <= 35.
    const t = setup({ pageSize: 30, pages: 5, threshold: 25, delay: (p) => (p === 1 ? 60 : 2) })
    await wait(30)
    expect(t.calls).toEqual(['k:0', 'k:1'])
    void t.client.invalidateQueries({ queryKey: ['more-query'] })
    await wait(300)
    // The invalidation cancelled page 1 and refetched page 0 (30 rows, still near the end): page 1 loads again.
    expect(t.calls).toEqual(['k:0', 'k:1', 'k:0', 'k:1'])
    expect(t.count()).toBe(60)
    t.done()
  })

  it('refetch() while a page loads: loads on afterwards', async () => {
    const t = setup({ pageSize: 15, pages: 5, delay: (p) => (p === 1 ? 60 : 2) })
    await wait(30)
    void t.q().refetch()
    await wait(300)
    expect(t.calls).toEqual(['k:0', 'k:1', 'k:0', 'k:1'])
    expect(t.count()).toBe(30)
    t.done()
  })

  async function keyChange(keepPrev: boolean): Promise<void> {
    const key = signal('a')
    const t = setup({ pageSize: 15, pages: 5, keepPrev, key: () => key(), delay: (p, k) => (k === 'a' && p === 1 ? 120 : 2) })
    await wait(30)
    expect(t.calls).toEqual(['a:0', 'a:1'])
    key.set('b')
    await wait(400)
    // 15 rows of b are near the end: b:1 loads, then 30 rows are not.
    expect(t.calls).toEqual(['a:0', 'a:1', 'b:0', 'b:1'])
    expect(t.count()).toBe(30)
    t.done()
  }

  it('a new query key while a page loads (with keepPreviousData): the new list loads on', () => keyChange(true))

  it('a new query key while a page loads (without keepPreviousData): the new list loads on', () => keyChange(false))

  it(`maxPages: the count stops changing, so it loads ${MAX_UNCHANGED} more pages and stops`, async () => {
    const t = setup({ pageSize: 10, pages: 50, maxPages: 2 })
    await wait(300)
    // k:0, k:1 fill to 20 rows; from then on each page drops one at the front, so the count stays 20.
    expect(t.calls).toHaveLength(2 + MAX_UNCHANGED)
    expect(t.count()).toBe(20)
    t.done()
  })
})

// The query wakes the loader directly, and the options through the computed. The loader is content of the options
// effect (it is attached inside of it), so an update runs the options first, whichever of the two it queued first.
describe('loadMore judges the count of the data that is there now', () => {
  it('a full first page behind a computed: the second page waits for the user', async () => {
    const t = setup({ pageSize: 200, pages: 5, derived: true })
    await wait(100)
    expect(t.count()).toBe(200)
    expect(t.calls).toEqual(['k:0'])
    t.done()
  })

  it('a new query key behind a computed: only its first page loads when that one is long enough', async () => {
    const key = signal('a')
    const t = setup({ pageSize: 50, pages: 5, derived: true, key: () => key() })
    await wait(50)
    key.set('b')
    await wait(100)
    expect(t.calls).toEqual(['a:0', 'b:0'])
    expect(t.count()).toBe(50)
    t.done()
  })
})

describe('loadMore(query) after a failed page', () => {
  it('isError() is true after a failed next page, so it stops; a retry with fetchNextPage() loads on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ pageSize: 5, pages: 10, fail: (p, n) => p === 1 && n === 1 })
    await wait(100)
    expect(t.calls).toEqual(['k:0', 'k:1'])
    expect(t.q().isError()).toBe(true)
    await t.q().fetchNextPage()
    await wait(200)
    expect(t.calls).toEqual(['k:0', 'k:1', 'k:1', 'k:2', 'k:3', 'k:4'])
    expect(t.count()).toBe(25)
    t.done()
  })

  it('a refetch() after a failure starts over and loads on', async () => {
    const t = setup({ pageSize: 5, pages: 10, fail: (p, n) => p === 1 && n === 1 })
    await wait(100)
    await t.q().refetch()
    await wait(200)
    expect(t.calls).toEqual(['k:0', 'k:1', 'k:0', 'k:1', 'k:2', 'k:3', 'k:4'])
    t.done()
  })

  it('a source adapted inside the accessor with a loading row: one failed request, not a loop', async () => {
    const t = setup({ pageSize: 3, pages: 10, adapted: true, fail: (p) => p > 0 })
    await wait(300)
    expect(t.calls).toEqual(['k:0', 'k:1'])
    t.done()
  })

  it('the same adapted source with a healthy endpoint loads to the end of the viewport', async () => {
    const t = setup({ pageSize: 3, pages: 20, adapted: true })
    await wait(300)
    // 3 rows a page: near the end while count <= 20, so it stops at 21.
    expect(t.count()).toBe(21)
    expect(t.calls).toHaveLength(7)
    t.done()
  })
})

describe('loadMore with a hand-written source the app adapts', () => {
  function mountWith(fn: () => void): () => void {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const W = () => {
      fn()
      return null
    }
    const u = mount(<W />, el)

    return () => {
      u()
      el.remove()
    }
  }

  it('a stable source, fire-and-forget fetchNextPage, a loading row, a failing endpoint: one call', async () => {
    const rows = signal(3)
    const loading = signal(false)
    let calls = 0
    const src: VirtualMoreSource = {
      hasNextPage: () => true,
      isFetchingNextPage: loading,
      fetchNextPage() {
        calls++
        loading.set(true)
        setTimeout(() => loading.set(false), 2) // the request failed; no rows
      },
    }
    const scroll = scrollContainer()
    const u = mountWith(() =>
      useVirtualizer(() => ({
        count: rows() + (loading() ? 1 : 0),
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: loadMore(src),
      })),
    )
    await wait(200)
    expect(calls).toBe(1)
    u()
    scroll.remove()
  })

  it('a hidden list (no area) with no rows does not load its first page until shown', async () => {
    const fetchNextPage = vi.fn(() => {})
    const scroll = scrollContainer(0, 0)
    const u = mountWith(() =>
      useVirtualizer(() => ({
        count: 0,
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: loadMore({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }),
      })),
    )
    await wait(50)
    expect(fetchNextPage).not.toHaveBeenCalled()
    u()
    scroll.remove()
  })

  it('a horizontal list measures the end along its width', () => {
    const fetchNextPage = vi.fn(() => {})
    // 300px wide, 20px columns: 15 visible, so 20 columns end within the default threshold.
    const scroll = scrollContainer(200, 300)
    const u = mountWith(() =>
      useVirtualizer(() => ({
        count: 20,
        horizontal: true,
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: loadMore({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }),
      })),
    )
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    u()
    scroll.remove()
  })

  it('a list with no scroll element (no viewport) loads nothing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchNextPage = vi.fn(() => {})
    const u = mountWith(() =>
      useVirtualizer(() => ({
        count: 0,
        getScrollElement: () => null,
        estimateSize: () => 20,
        more: loadMore({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }),
      })),
    )
    expect(fetchNextPage).not.toHaveBeenCalled()
    u()
  })

  it('rows and a new measurement in one batch: the new rows count, not the ones before', () => {
    const rows = signal(Array.from({ length: 50 }, (_, i) => i))
    const count = computed(() => rows().length)
    const hasNextPage = signal(false)
    const fetchNextPage = vi.fn(() => {})
    const scroll = scrollContainer()
    let v!: ReturnType<typeof useVirtualizer<HTMLDivElement, HTMLElement>>
    const u = mountWith(() => {
      v = useVirtualizer<HTMLDivElement, HTMLElement>(() => ({
        count: count(),
        getScrollElement: () => scroll,
        estimateSize: () => 20,
        more: loadMore({ hasNextPage, isFetchingNextPage: () => false, fetchNextPage }),
      }))
    })
    rows.set([])
    batch(() => {
      hasNextPage.set(true)
      v.instance.measure()
      rows.set(Array.from({ length: 50 }, (_, i) => i))
    })
    expect(v.instance.options.count).toBe(50)
    expect(fetchNextPage).not.toHaveBeenCalled()
    u()
    scroll.remove()
  })

  it('another source in the batch that wakes the loader: the new one is asked', () => {
    const first = vi.fn(() => {})
    const second = vi.fn(() => {})
    const hasNextPage = signal(false)
    const which = signal<'first' | 'second'>('first')
    const chosen = computed(() =>
      which() === 'first'
        ? loadMore({ hasNextPage, isFetchingNextPage: () => false, fetchNextPage: first })
        : loadMore({ hasNextPage, isFetchingNextPage: () => false, fetchNextPage: second }),
    )
    const scroll = scrollContainer()
    const u = mountWith(() =>
      useVirtualizer(() => ({ count: 15, getScrollElement: () => scroll, estimateSize: () => 20, more: chosen() })),
    )
    batch(() => {
      hasNextPage.set(true)
      which.set('second')
    })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    u()
    scroll.remove()
  })

  it('a raw source as `more` logs its dev error once, however often the accessor runs; loadMore given later works', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const tick = signal(0)
    const fixed = signal(false)
    const fetchNextPage = vi.fn(() => {})
    const raw: VirtualMoreSource = { hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }
    const scroll = scrollContainer()
    const u = mountWith(() =>
      useVirtualizer(() => {
        tick()

        return {
          count: 0,
          getScrollElement: () => scroll,
          estimateSize: () => 20,
          more: fixed() ? loadMore(raw) : (raw as unknown as LoadMore),
        }
      }),
    )
    for (let i = 1; i <= 5; i++) tick.set(i)
    expect(error).toHaveBeenCalledTimes(1)
    expect(fetchNextPage).not.toHaveBeenCalled()
    fixed.set(true)
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    u()
    scroll.remove()
  })
})

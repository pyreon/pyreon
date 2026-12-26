/** @jsxImportSource @pyreon/core */
// `more` in real Chromium: real layout, a real scroll container and real scroll events. happy-dom has no layout, so
// only here does "the user scrolled near the end" mean what it says.
import { For } from '@pyreon/core'
import { QueryClient, QueryClientProvider, type UseInfiniteQueryResult, useInfiniteQuery } from '@pyreon/query'
import { computed, signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it, vi } from 'vitest'
import { loadMore } from '../more'
import { useVirtualizer } from '../use-virtualizer'
import { useWindowVirtualizer } from '../use-window-virtualizer'

const ROW = 20
const PAGE = 50

interface Page {
  rows: number[]
  next: number | undefined
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function setup(opts: {
  pages: number
  pageSize?: number
  failPage?: number
  failOnce?: boolean
  height?: number | 'auto'
  maxHeight?: number
  delayMs?: number
  /** A `computed()` between the query and `count`. */
  derived?: boolean
}) {
  const pageSize = opts.pageSize ?? PAGE
  const calls: number[] = []
  let active = 0
  let maxActive = 0
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let query!: UseInfiniteQueryResult<Page>
  let scrollEl: HTMLElement | null = null

  function List() {
    const parentRef = signal<HTMLElement | null>(null)
    query = useInfiniteQuery(() => ({
      queryKey: ['browser-more', opts.pages, pageSize, opts.failPage ?? -1, opts.height ?? 300],
      queryFn: async ({ pageParam }) => {
        const page = pageParam as number
        calls.push(page)
        active++
        maxActive = Math.max(maxActive, active)
        await delay(opts.delayMs ?? 30)
        active--
        if (page === opts.failPage && (opts.failOnce !== true || calls.filter((c) => c === page).length === 1)) {
          throw new Error('offline')
        }

        return {
          rows: Array.from({ length: pageSize }, (_, i) => page * pageSize + i),
          next: page + 1 < opts.pages ? page + 1 : undefined,
        }
      },
      initialPageParam: 0,
      getNextPageParam: (last: Page) => last.next,
    }))

    const all = () => query.data()?.pages.flatMap((p) => p.rows) ?? []
    const rows = opts.derived === true ? computed(all) : all

    const v = useVirtualizer<HTMLElement, HTMLElement>(() => ({
      count: rows().length,
      getScrollElement: () => parentRef(),
      estimateSize: () => ROW,
      overscan: 2,
      more: loadMore(query),
    }))

    return (
      <div
        ref={(el: HTMLElement | null) => {
          parentRef.set(el)
          scrollEl = el
        }}
        style={`height:${opts.height === 'auto' ? 'auto' : `${opts.height ?? 300}px`};${opts.maxHeight === undefined ? '' : `max-height:${opts.maxHeight}px;`}overflow:auto;`}
      >
        <div style={() => `height:${v.totalSize()}px;position:relative;`}>
          <For each={() => v.virtualItems()} by={(r) => r.index}>
            {(r) => (
              <div
                class="more-row"
                style={`position:absolute;top:0;left:0;width:100%;height:${ROW}px;transform:translateY(${r.start}px);`}
              >
                Row {r.index}
              </div>
            )}
          </For>
        </div>
      </div>
    )
  }

  const mounted = mountInBrowser(
    <QueryClientProvider client={client}>
      <List />
    </QueryClientProvider>,
  )

  return {
    calls,
    maxActive: () => maxActive,
    query: () => query,
    scroll: () => scrollEl!,
    unmount: () => {
      mounted.unmount()
      client.clear()
    },
  }
}

describe('useVirtualizer({ more }) — real Chromium scrolling', () => {
  it('loads the next page only when the user scrolls near the end, one page per approach', async () => {
    const t = setup({ pages: 5 })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(1))
    // 50 rows, 15 visible: far from the end, so no second page.
    await delay(100)
    expect(t.calls).toEqual([0])

    // Scroll to the bottom of the first page: within 10 rows of the end → page 1.
    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(2))
    await delay(100)
    // The new page pushed the end 50 rows away: nothing more until the user scrolls again.
    expect(t.calls).toEqual([0, 1])

    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(3))
    expect(t.maxActive()).toBe(1)
    t.unmount()
  })

  it('rows behind a computed: a page that fills the box waits for the user too', async () => {
    const t = setup({ pages: 5, derived: true })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(1))
    await delay(100)
    expect(t.calls).toEqual([0])

    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(2))
    await delay(100)
    expect(t.calls).toEqual([0, 1])
    t.unmount()
  })

  it('while a page is in flight, more scrolling at the end starts no second fetch', async () => {
    const t = setup({ pages: 5 })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(1))
    t.scroll().scrollTop = t.scroll().scrollHeight
    // Jiggle at the end while page 1 is loading (30 ms).
    for (let i = 0; i < 5; i++) {
      t.scroll().scrollTop = t.scroll().scrollHeight - 1 - i
      await delay(2)
    }
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(2))
    await delay(100)
    expect(t.calls).toEqual([0, 1])
    expect(t.maxActive()).toBe(1)
    t.unmount()
  })

  it('short pages in a tall viewport keep loading until the viewport is full', async () => {
    // 590 px: rows 0..29 visible; pages of 5 rows. Loads while count - 1 - lastVisible <= 10.
    const t = setup({ pages: 20, pageSize: 5, height: 590 })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(9), { timeout: 3000 })
    await delay(150)
    // 9 pages = 45 rows, last visible 29: 15 rows from the end — full, stops.
    expect(t.query().data()?.pages.length).toBe(9)
    expect(t.maxActive()).toBe(1)
    t.unmount()
  })

  it('a failed page is not retried in a loop; scrolling away and back retries it', async () => {
    const t = setup({ pages: 5, failPage: 1 })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(1))
    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.query().error()).toBeInstanceOf(Error))
    await delay(200)
    expect(t.calls).toEqual([0, 1])

    t.scroll().scrollTop = 0
    await delay(50)
    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.calls).toEqual([0, 1, 1]))
    await delay(200)
    expect(t.calls).toEqual([0, 1, 1])
    t.unmount()
  })

  it('after a failed page, a retry button calling query.fetchNextPage() loads it and the list goes on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ pages: 20, pageSize: 5, failPage: 1, failOnce: true })
    await vi.waitFor(() => expect(t.query().error()).toBeInstanceOf(Error))
    await delay(150)
    expect(t.calls).toEqual([0, 1])
    // The user does not scroll (the list is shorter than its viewport and could not): the app's retry button.
    await t.query().fetchNextPage()
    // 300 px shows 15 rows; pages of 5 load while count - 1 - 14 <= 10, i.e. up to 30 rows.
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(6), { timeout: 3000 })
    await delay(150)
    expect(t.calls).toEqual([0, 1, 1, 2, 3, 4, 5])
    expect(t.maxActive()).toBe(1)
    t.unmount()
  })

  for (const [pageSize, delayMs] of [
    [2, 5],
    [2, 50],
    [50, 5],
  ] as const) {
    it(`a scroll container without a height stops once it outgrows the window (pages of ${pageSize}, ${delayMs} ms)`, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const t = setup({ pages: 1000, pageSize, delayMs, height: 'auto' })
      await delay(2000)
      // It stops at the first load where the container has grown past the window: every row up to there, plus the
      // page in flight and one page of layout lag at most. Without the stop all 1000 pages would load.
      const windowRows = Math.ceil(window.innerHeight / ROW)
      const rows = t.calls.length * pageSize
      expect(rows).toBeGreaterThanOrEqual(windowRows)
      expect(rows).toBeLessThanOrEqual(windowRows + 3 * pageSize)
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('Give the scroll container a height'))).toHaveLength(1)
      t.unmount()
    })
  }

  it('a max-height container filling up with 2-item pages loads until it scrolls, with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ pages: 1000, pageSize: 2, delayMs: 5, height: 'auto', maxHeight: 400 })
    await delay(1500)
    // 400 px shows 20 rows; the loader goes on while the end is within 10 items: about 30 rows, then stops.
    const rows = t.calls.length * 2
    expect(rows).toBeGreaterThanOrEqual(30)
    expect(rows).toBeLessThanOrEqual(36)
    expect(warn).not.toHaveBeenCalled()
    t.unmount()
  })

  it('stops at the last page', async () => {
    const t = setup({ pages: 2 })
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(1))
    t.scroll().scrollTop = t.scroll().scrollHeight
    await vi.waitFor(() => expect(t.query().data()?.pages.length).toBe(2))
    t.scroll().scrollTop = t.scroll().scrollHeight
    await delay(200)
    expect(t.calls).toEqual([0, 1])
    expect(t.query().hasNextPage()).toBe(false)
    t.unmount()
  })
})

describe('useWindowVirtualizer({ more }) — real Chromium window scrolling', () => {
  it('loads the next page when the window scrolls near the end', async () => {
    const fetchNextPage = vi.fn(() => {
      count.set(count() + 100)
    })
    const count = signal(100)
    const more = { hasNextPage: () => count() < 300, isFetchingNextPage: () => false, fetchNextPage }
    function WindowList() {
      const v = useWindowVirtualizer<HTMLElement>(() => ({ count: count(), estimateSize: () => ROW, more: loadMore(more) }))

      return <div style={() => `height:${v.totalSize()}px;position:relative;`} />
    }
    const { unmount } = mountInBrowser(<WindowList />)
    await delay(100)
    expect(fetchNextPage).not.toHaveBeenCalled()
    window.scrollTo(0, document.documentElement.scrollHeight)
    await vi.waitFor(() => expect(fetchNextPage).toHaveBeenCalledTimes(1))
    await delay(100)
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    window.scrollTo(0, 0)
    unmount()
  })

  it('a first page shorter than the window loads on until the window is full, with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const count = signal(5)
    const fetchNextPage = vi.fn(() => {
      count.set(count() + 5)
    })
    function WindowList() {
      const v = useWindowVirtualizer<HTMLElement>(() => ({
        count: count(),
        estimateSize: () => ROW,
        more: loadMore({ hasNextPage: () => count() < 1000, isFetchingNextPage: () => false, fetchNextPage }),
      }))

      return <div style={() => `height:${v.totalSize()}px;position:relative;`} />
    }
    const { unmount } = mountInBrowser(<WindowList />)
    await delay(300)
    const windowRows = Math.ceil(window.innerHeight / ROW)
    expect(count()).toBeGreaterThanOrEqual(windowRows + 10)
    expect(count()).toBeLessThanOrEqual(windowRows + 20)
    expect(warn).not.toHaveBeenCalled()
    unmount()
  })
})

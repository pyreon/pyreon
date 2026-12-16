// The next-page policy of `more` (`createMoreLoader`), driven directly so every rule is pinned without layout.
// The same rules run through the real virtualizer in `more-virtualizer.test.tsx` and, with real scrolling, in
// `more.browser.test.tsx`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMoreLoader, type MoreListState } from '../more'
import type { VirtualMoreSource } from '../more-types'

/** The test's view of the options: a source and a threshold. */
interface Opts {
  more?: VirtualMoreSource
  moreThreshold?: number
}

afterEach(() => vi.restoreAllMocks())

interface Deferred {
  resolve(): void
  reject(error: unknown): void
}

/** A hand-written source whose `fetchNextPage` returns a promise the test settles. */
function source(init: { hasNext?: boolean; fetching?: boolean } = {}) {
  const state = { hasNext: init.hasNext ?? true, fetching: init.fetching ?? false }
  const pending: Deferred[] = []
  const src: VirtualMoreSource = {
    hasNextPage: () => state.hasNext,
    isFetchingNextPage: () => state.fetching,
    fetchNextPage: vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          pending.push({ resolve, reject })
        }),
    ),
  }

  return { src, state, pending, calls: () => (src.fetchNextPage as ReturnType<typeof vi.fn>).mock.calls.length }
}

function loader(opts: Opts, list: MoreListState) {
  const state = { opts, list }
  const l = createMoreLoader(
    () => ({ source: state.opts.more, threshold: state.opts.moreThreshold }),
    () => state.list,
    'useVirtualizer',
  )

  return { l, state }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0))

describe('createMoreLoader', () => {
  it('does nothing without a source', () => {
    const { l } = loader({}, { count: 0, lastVisibleIndex: null })
    expect(() => l.check()).not.toThrow()
  })

  it('fetches when the last visible row is within the threshold (default 10)', () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 100, lastVisibleIndex: 88 })
    l.check()
    expect(s.calls()).toBe(0) // 11 rows from the end
    state.list = { count: 100, lastVisibleIndex: 89 }
    l.check()
    expect(s.calls()).toBe(1) // 10 rows from the end
  })

  it('honours moreThreshold, and clamps a negative one to 0', () => {
    const s = source()
    const { l, state } = loader({ more: s.src, moreThreshold: 2 }, { count: 50, lastVisibleIndex: 46 })
    l.check()
    expect(s.calls()).toBe(0)
    state.list = { count: 50, lastVisibleIndex: 47 }
    l.check()
    expect(s.calls()).toBe(1)

    const t = source()
    const neg = loader({ more: t.src, moreThreshold: -5 }, { count: 50, lastVisibleIndex: 48 })
    neg.l.check()
    expect(t.calls()).toBe(0)
    neg.state.list = { count: 50, lastVisibleIndex: 49 }
    neg.l.check()
    expect(t.calls()).toBe(1)
  })

  it('waits for a measured viewport before fetching a non-empty list', () => {
    const s = source()
    const { l } = loader({ more: s.src }, { count: 5, lastVisibleIndex: null })
    l.check()
    expect(s.calls()).toBe(0)
  })

  it('never starts a second fetch while one is in flight', async () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 20, lastVisibleIndex: 19 })
    l.check()
    l.check()
    expect(s.calls()).toBe(1)
    // The source's own flag also blocks, even once the count moved (a page landed while another is loading).
    s.state.fetching = true
    s.pending[0]!.resolve()
    await flush()
    state.list = { count: 40, lastVisibleIndex: 39 }
    l.check()
    expect(s.calls()).toBe(1)
    s.state.fetching = false
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('a pending fetch blocks even when the source does not report it and rows already landed', async () => {
    // A hand-written source may never flip isFetchingNextPage(); the returned promise is what marks it in flight.
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 20, lastVisibleIndex: 19 })
    l.check()
    state.list = { count: 25, lastVisibleIndex: 24 }
    l.check()
    expect(s.calls()).toBe(1)
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(2)
  })

  it('loads again when a page arrives and the end is still within the threshold (short pages)', async () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 5, lastVisibleIndex: 4 })
    l.check()
    expect(s.calls()).toBe(1)
    // The page's rows land before the promise settles; the settle re-checks.
    state.list = { count: 10, lastVisibleIndex: 9 }
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(2)
    state.list = { count: 15, lastVisibleIndex: 14 }
    s.pending[1]!.resolve()
    await flush()
    expect(s.calls()).toBe(3)
  })

  it('stops once hasNextPage turns false', async () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 5, lastVisibleIndex: 4 })
    l.check()
    s.state.hasNext = false
    state.list = { count: 8, lastVisibleIndex: 7 }
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(1)
  })

  it('fetches for an empty first page that has a next page, once', async () => {
    const s = source()
    const { l } = loader({ more: s.src }, { count: 0, lastVisibleIndex: null })
    l.check()
    expect(s.calls()).toBe(1)
    s.pending[0]!.resolve()
    await flush()
    // Still empty: the count did not change, so this is not an arrival — no loop.
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('does not fetch an empty list without a next page', () => {
    const s = source({ hasNext: false })
    const { l } = loader({ more: s.src }, { count: 0, lastVisibleIndex: null })
    l.check()
    expect(s.calls()).toBe(0)
  })

  it('does not retry a failed fetch in a loop; retries after the end leaves the zone and returns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 30, lastVisibleIndex: 29 })
    l.check()
    s.pending[0]!.reject(new Error('offline'))
    await flush()
    expect(warn.mock.calls.some((c) => String(c[0]).includes('fetchNextPage() failed'))).toBe(true)
    for (let i = 0; i < 5; i++) l.check()
    expect(s.calls()).toBe(1)
    state.list = { count: 30, lastVisibleIndex: 10 }
    l.check()
    state.list = { count: 30, lastVisibleIndex: 29 }
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('a failure the source swallows (useInfiniteQuery resolves with an error result) is not retried either', async () => {
    const s = source()
    const { l } = loader({ more: s.src }, { count: 30, lastVisibleIndex: 29 })
    l.check()
    s.pending[0]!.resolve()
    await flush()
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('a fetchNextPage that throws synchronously is warned and not retried in a loop', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchNextPage = vi.fn(() => {
      throw new Error('boom')
    })
    const { l } = loader(
      { more: { hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage } },
      { count: 30, lastVisibleIndex: 29 },
    )
    l.check()
    l.check()
    await flush()
    l.check()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('warns only in development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { l } = loader(
        {
          more: {
            hasNextPage: () => true,
            isFetchingNextPage: () => false,
            fetchNextPage: () => {
              throw new Error('boom')
            },
          },
        },
        { count: 30, lastVisibleIndex: 29 },
      )
      l.check()
      await flush()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('a synchronous fetchNextPage (no promise) settles a microtask later and re-checks', async () => {
    const fetchNextPage = vi.fn(() => undefined)
    const { l, state } = loader(
      { more: { hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage } },
      { count: 30, lastVisibleIndex: 29 },
    )
    l.check()
    state.list = { count: 60, lastVisibleIndex: 59 }
    await flush()
    expect(fetchNextPage).toHaveBeenCalledTimes(2)
  })

  it('re-arms when the count shrinks or the query is reset', async () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 40, lastVisibleIndex: 39 })
    l.check()
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(1)
    // Reset: data gone, the first page refetching (no next page known yet).
    s.state.hasNext = false
    state.list = { count: 0, lastVisibleIndex: null }
    l.check()
    expect(s.calls()).toBe(1)
    // The first page is back, shorter than the viewport.
    s.state.hasNext = true
    state.list = { count: 20, lastVisibleIndex: 19 }
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('a source swapped for undefined stops fetching', () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 30, lastVisibleIndex: 29 })
    state.opts = {}
    l.check()
    expect(s.calls()).toBe(0)
  })

  it('a different source starts fresh, and a late settle of the old one does not clear the new fetch', async () => {
    const a = source()
    const b = source()
    const { l, state } = loader({ more: a.src }, { count: 30, lastVisibleIndex: 29 })
    l.check()
    expect(a.calls()).toBe(1)
    state.opts = { more: b.src }
    l.check()
    expect(b.calls()).toBe(1)
    a.pending[0]!.resolve()
    await flush()
    // b's fetch is still in flight: a re-check must not start another.
    state.list = { count: 60, lastVisibleIndex: 59 }
    l.check()
    expect(b.calls()).toBe(1)
    b.pending[0]!.resolve()
    await flush()
    expect(b.calls()).toBe(2)
  })

  it('starts nothing after dispose, even when a fetch settles later', async () => {
    const s = source()
    const { l, state } = loader({ more: s.src }, { count: 5, lastVisibleIndex: 4 })
    l.check()
    l.dispose()
    state.list = { count: 10, lastVisibleIndex: 9 }
    s.pending[0]!.resolve()
    await flush()
    l.check()
    expect(s.calls()).toBe(1)
  })
})

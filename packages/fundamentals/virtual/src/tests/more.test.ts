// The next-page policy of `more` (`createMoreLoader`), driven directly so every rule is pinned without layout.
// The same rules run through the real virtualizer in `more-virtualizer.test.tsx` and, with real scrolling, in
// `more.browser.test.tsx`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMoreLoader, MAX_UNCHANGED, type MoreListState } from '../more'
import type { VirtualMoreSource } from '../more-types'

afterEach(() => vi.restoreAllMocks())

interface Deferred {
  resolve(): void
  reject(error: unknown): void
}

/** The window the tests' lists are shown in. */
const SCREEN = 1000

/** A list of `count` items whose last visible item is `last`, in a shown container laid out at `size` px. */
const at = (count: number, last: number | null, size = 200): MoreListState => ({
  count,
  lastVisibleIndex: last,
  measure: () => ({ size, screen: SCREEN }),
  shown: true,
})

/** A hand-written source whose `fetchNextPage` returns a promise the test settles. */
function source(init: { hasNext?: boolean; fetching?: boolean; error?: boolean; busy?: boolean } = {}) {
  const state = {
    hasNext: init.hasNext ?? true,
    fetching: init.fetching ?? false,
    busy: init.busy ?? false,
    error: init.error ?? false,
  }
  const pending: Deferred[] = []
  const fetchNextPage = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        pending.push({ resolve, reject })
      }),
  )
  const src: VirtualMoreSource = {
    hasNextPage: () => state.hasNext,
    isFetchingNextPage: () => state.fetching,
    fetchNextPage,
  }
  /** The same source with `isFetching` and `isError`, as `useInfiniteQuery()` has them. */
  const query: VirtualMoreSource = { ...src, isFetching: () => state.busy, isError: () => state.error }

  return { src, query, state, pending, calls: () => fetchNextPage.mock.calls.length }
}

function loader(more: VirtualMoreSource | undefined, list: MoreListState, threshold?: number) {
  const state = { more, threshold, list }
  const l = createMoreLoader(
    () => ({ source: state.more, threshold: state.threshold }),
    () => state.list,
    'useVirtualizer',
  )

  return { l, state }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0))

describe('createMoreLoader — when to fetch', () => {
  it('does nothing without a source', () => {
    const { l } = loader(undefined, at(0, null))
    expect(() => l.check()).not.toThrow()
  })

  it('fetches when the last visible item is within the threshold (default 10)', () => {
    const s = source()
    const { l, state } = loader(s.src, at(100, 88))
    l.check()
    expect(s.calls()).toBe(0) // 11 items from the end
    state.list = at(100, 89)
    l.check()
    expect(s.calls()).toBe(1) // 10 items from the end
  })

  it('honours threshold, and clamps a negative one to 0', () => {
    const s = source()
    const { l, state } = loader(s.src, at(50, 46), 2)
    l.check()
    expect(s.calls()).toBe(0)
    state.list = at(50, 47)
    l.check()
    expect(s.calls()).toBe(1)

    const t = source()
    const neg = loader(t.src, at(50, 48), -5)
    neg.l.check()
    expect(t.calls()).toBe(0)
    neg.state.list = at(50, 49)
    neg.l.check()
    expect(t.calls()).toBe(1)
  })

  it('waits for a measured viewport before fetching a non-empty list', () => {
    const s = source()
    const { l } = loader(s.src, at(5, null))
    l.check()
    expect(s.calls()).toBe(0)
  })

  it('an empty, shown list has its end in view; a hidden one decides nothing', () => {
    const s = source()
    const { l, state } = loader(s.src, { count: 0, lastVisibleIndex: null, measure: () => ({ size: 0, screen: SCREEN }), shown: false })
    l.check()
    expect(s.calls()).toBe(0)
    state.list = at(0, null)
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('does not fetch without a next page, and fetches once hasNextPage turns true', () => {
    const s = source({ hasNext: false })
    const { l } = loader(s.src, at(0, null))
    l.check()
    expect(s.calls()).toBe(0)
    s.state.hasNext = true
    l.check()
    expect(s.calls()).toBe(1)
  })
})

describe('createMoreLoader — one fetch at a time, judged only when quiet', () => {
  it('never starts a second fetch while its own promise is pending, even once rows landed', async () => {
    // A hand-written source may never flip isFetchingNextPage(); the returned promise is what marks it in flight.
    const s = source()
    const { l, state } = loader(s.src, at(20, 19))
    l.check()
    state.list = at(25, 24)
    l.check()
    l.check()
    expect(s.calls()).toBe(1)
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(2)
  })

  it('waits while the source reports isFetchingNextPage() or isFetching()', async () => {
    const s = source()
    const { l, state } = loader(s.query, at(20, 19))
    s.state.fetching = true
    l.check()
    s.state.fetching = false
    s.state.busy = true
    l.check()
    expect(s.calls()).toBe(0)
    s.state.busy = false
    state.list = at(25, 24)
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('a row count seen while fetching (a loading row) is never judged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = source()
    const { l, state } = loader(s.src, at(30, 29))
    l.check()
    s.state.fetching = true
    state.list = at(31, 30) // the loading row
    l.check()
    s.pending[0]!.reject(new Error('500'))
    await flush()
    s.state.fetching = false
    state.list = at(30, 29) // the loading row is gone again: no page arrived
    for (let i = 0; i < 5; i++) l.check()
    expect(s.calls()).toBe(1)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('createMoreLoader — the settle table', () => {
  it('row 1: count changed → loads again while near the end (short pages)', async () => {
    const s = source()
    const { l, state } = loader(s.src, at(5, 4))
    l.check()
    state.list = at(10, 9)
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(2)
    state.list = at(25, 9) // now far from the end
    s.pending[1]!.resolve()
    await flush()
    expect(s.calls()).toBe(2)
  })

  it('row 2: unchanged and the promise rejected → stops', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    s.pending[0]!.reject(new Error('offline'))
    await flush()
    for (let i = 0; i < 5; i++) l.check()
    expect(s.calls()).toBe(1)
  })

  it('row 2: unchanged and fetchNextPage threw synchronously → stops', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchNextPage = vi.fn(() => {
      throw new Error('boom')
    })
    const { l } = loader({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }, at(30, 29))
    l.check()
    await flush()
    l.check()
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
  })

  it('row 2: unchanged and isError() → stops (useInfiniteQuery resolves even when the page failed)', async () => {
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    s.state.error = true
    s.pending[0]!.resolve()
    await flush()
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('row 2: unchanged and the source has no isError → counts as failed and stops', async () => {
    const s = source()
    const { l } = loader(s.src, at(30, 29))
    l.check()
    s.pending[0]!.resolve()
    await flush()
    l.check()
    expect(s.calls()).toBe(1)
  })

  it(`row 4: unchanged, not failed, its own fetch → loads again, ${MAX_UNCHANGED} times in a row at most`, async () => {
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    for (let i = 0; i < MAX_UNCHANGED + 2; i++) {
      s.pending[i]?.resolve() // zero rows, or a cancelled fetch
      await flush()
    }
    expect(s.calls()).toBe(MAX_UNCHANGED)
  })

  it('row 3: unchanged, not failed, someone else ran it (refetch, invalidation, new key) → starts over', async () => {
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    s.state.error = true
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(1) // stopped by the failure
    // A refetch() runs and succeeds with the same rows.
    s.state.busy = true
    l.check()
    s.state.busy = false
    s.state.error = false
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('row 3 with a failure: a retry that fails again keeps it stopped without an extra call', async () => {
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    s.state.error = true
    s.pending[0]!.resolve()
    await flush()
    s.state.fetching = true // the retry button's fetchNextPage()
    l.check()
    s.state.fetching = false // fails again: error stays
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('someone else fetching while its own fetch runs is part of that fetch (invalidate during a page load)', async () => {
    const s = source()
    const { l } = loader(s.query, at(30, 29))
    l.check()
    // invalidateQueries cancels the page and refetches: same count, no error.
    s.state.busy = true
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(1)
    s.state.busy = false
    l.check()
    expect(s.calls()).toBe(2)
  })
})

describe('createMoreLoader — leaving the stopped state', () => {
  async function stopped() {
    const s = source()
    const r = loader(s.src, at(30, 29))
    r.l.check()
    s.pending[0]!.reject(new Error('500'))
    await flush()
    r.l.check()
    expect(s.calls()).toBe(1)

    return { s, ...r }
  }

  it('a changed count resumes it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { s, l, state } = await stopped()
    state.list = at(35, 34)
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('leaving the end and coming back resumes it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { s, l, state } = await stopped()
    state.list = at(30, 10)
    l.check()
    expect(s.calls()).toBe(1)
    state.list = at(30, 29)
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('a retry that loads the page resumes it (the count changed)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { s, l, state } = await stopped()
    s.state.fetching = true
    l.check()
    s.state.fetching = false
    state.list = at(35, 34)
    l.check()
    expect(s.calls()).toBe(2)
  })

  it('a new source object for the same data changes nothing: state belongs to the virtualizer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { s, l, state } = await stopped()
    for (let i = 0; i < 5; i++) {
      state.more = { ...s.src }
      l.check()
    }
    expect(s.calls()).toBe(1)
    // And none starts a second fetch while one is in flight.
    const t = source()
    const r = loader(t.src, at(30, 29))
    r.l.check()
    r.state.more = { ...t.src }
    r.l.check()
    expect(t.calls()).toBe(1)
  })

  it('a dataset switch resumes it when the count changes; with the same count it waits for the user', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { l, state } = await stopped()
    const other = source()
    state.more = other.src
    l.check()
    expect(other.calls()).toBe(0) // same 30 items: still stopped
    state.list = at(12, 11)
    l.check()
    expect(other.calls()).toBe(1)
  })
})

describe('createMoreLoader — a container without a height', () => {
  /** Loads pages of 2 items into a container that is `size(page)` px tall at that page's load; returns the calls. */
  async function grow(size: (page: number) => number, pages = 60) {
    const s = source()
    const { l, state } = loader(s.src, at(2, 1, size(0)))
    l.check()
    for (let i = 1; i <= pages && s.pending[i - 1] !== undefined; i++) {
      // The end stays in view, as it does in a container that grows around its rows.
      state.list = at(2 + i * 2, 1 + i * 2, size(i))
      s.pending[i - 1]!.resolve()
      await flush()
    }
    for (let i = 0; i < 3; i++) l.check()

    return s.calls()
  }

  it('stops, and warns once, at the first load where it has grown past the window', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // 40 px a page: larger than the 1000 px window from page 26 on.
    expect(await grow((p) => 40 * (p + 1))).toBe(25)
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('Give the scroll container a height'))).toHaveLength(1)
  })

  it('stops whatever the page size: one large page past the window is enough once it grew', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await grow((p) => 1200 * (p + 1))).toBe(1)
  })

  it('a container filling up to a max-height within the window keeps loading', async () => {
    expect(await grow((p) => Math.min(40 * (p + 1), 600), 40)).toBe(41)
  })

  it('a fixed container larger than the window keeps loading: it does not grow', async () => {
    expect(await grow(() => 3000, 30)).toBe(31)
  })

  it('leaving the end resumes nothing for a container that is still too tall', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const s = source()
    const { l, state } = loader(s.src, at(2, 1, 900))
    l.check()
    state.list = at(4, 3, 1100)
    s.pending[0]!.resolve()
    await flush()
    expect(s.calls()).toBe(1)
    state.list = at(30, 0, 1100)
    l.check()
    state.list = at(30, 29, 1100)
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('warns only in development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(await grow((p) => 600 * (p + 1))).toBe(1)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('createMoreLoader — lifecycle', () => {
  it('a source swapped for undefined stops fetching', () => {
    const s = source()
    const { l, state } = loader(s.src, at(30, 29))
    state.more = undefined
    l.check()
    expect(s.calls()).toBe(0)
  })

  it('starts nothing after dispose, even when a fetch settles later', async () => {
    const s = source()
    const { l, state } = loader(s.src, at(5, 4))
    l.check()
    l.dispose()
    state.list = at(10, 9)
    s.pending[0]!.resolve()
    await flush()
    l.check()
    expect(s.calls()).toBe(1)
  })

  it('the failure warning is development-only', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const fetchNextPage = () => {
        throw new Error('boom')
      }
      const { l } = loader({ hasNextPage: () => true, isFetchingNextPage: () => false, fetchNextPage }, at(30, 29))
      l.check()
      await flush()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

/** A seeded PRNG, so a failing run can be replayed from its seed. */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Outcome = 'rows' | 'zero' | 'fail' | 'cancel'

/**
 * One randomized run: a source shaped one of the ways an app writes it (a fresh object per options run or a stable
 * one, a loading row in the count or not, a promise or a fire-and-forget fetchNextPage, with or without `isError`),
 * and every fetch ending at random in a page of rows, a page of zero rows, a failure or a cancel. The viewport shows
 * 10 items and the user stays at the top, so the list is near its end while it has at most 20 items.
 */
async function randomRun(seed: number) {
  const rnd = mulberry32(seed)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!
  const shape = {
    fresh: rnd() < 0.5,
    loadingRow: rnd() < 0.5,
    promise: rnd() < 0.5,
    withIsError: rnd() < 0.5,
  }
  const model = { rows: 0, loading: false, error: false, hasNext: true }
  const jobs: Array<() => void> = []
  let ownCalls = 0
  let concurrent = 0
  let maxConcurrent = 0
  let sinceGrowth = 0
  let maxSinceGrowth = 0
  let lastOutcome: Outcome | undefined
  let random = true

  const fetchNextPage = (own: boolean): Promise<void> | undefined => {
    if (own) ownCalls++
    concurrent++
    maxConcurrent = Math.max(maxConcurrent, concurrent)
    model.loading = true
    let settle: ((ok: boolean) => void) | undefined
    const promise = shape.promise
      ? new Promise<void>((resolve, reject) => {
          settle = (ok) => (ok ? resolve() : reject(new Error('500')))
        })
      : undefined
    jobs.push(() => {
      const outcome: Outcome = random ? pick(['rows', 'rows', 'zero', 'fail', 'cancel'] as const) : 'rows'
      if (own) lastOutcome = outcome
      if (outcome === 'rows') model.rows += 1 + Math.floor(rnd() * 4)
      model.error = outcome === 'fail'
      model.loading = false
      concurrent--
      settle?.(outcome !== 'fail')
    })

    return promise
  }

  const make = (): VirtualMoreSource => {
    const base: VirtualMoreSource = {
      hasNextPage: () => model.hasNext,
      isFetchingNextPage: () => model.loading,
      fetchNextPage: () => fetchNextPage(true),
    }

    return shape.withIsError ? { ...base, isError: () => model.error } : base
  }
  const stable = make()
  const count = () => model.rows + (shape.loadingRow && model.loading ? 1 : 0)
  const l = createMoreLoader(
    () => ({ source: shape.fresh ? make() : stable, threshold: undefined }),
    () => {
      const c = count()
      return { count: c, lastVisibleIndex: c === 0 ? null : Math.min(c - 1, 9), measure: () => ({ size: 200, screen: SCREEN }), shown: true }
    },
    'useVirtualizer',
  )
  vi.spyOn(console, 'warn').mockImplementation(() => {})

  /** Runs every queued fetch to its end, re-checking after each change the way the virtualizer's effect does. */
  const drain = async () => {
    l.check()
    for (let guard = 0; guard < 500; guard++) {
      await flush()
      const job = jobs.shift()
      if (job === undefined) break
      const before = model.rows
      job()
      if (model.rows === before) sinceGrowth++
      else sinceGrowth = 0
      maxSinceGrowth = Math.max(maxSinceGrowth, sinceGrowth)
      l.check()
    }
    await flush()
  }

  await drain()
  const near = () => count() <= 20
  const quietAfterRandom = { near: near(), lastOutcome }

  // Recover the way an app does, with the endpoint healthy again: a retry button calling fetchNextPage(). (A list
  // shorter than its viewport cannot scroll away and back, so that path is not a universal recovery.)
  random = false
  void fetchNextPage(false)
  await drain()

  return { seed, shape, ownCalls, maxConcurrent, maxSinceGrowth, quietAfterRandom, nearAtEnd: near() }
}

describe('createMoreLoader — randomized shapes and outcomes', () => {
  it('never runs two fetches at once, never loops, and never stays stalled after a recovery', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = await randomRun(seed)
      const where = JSON.stringify(r)
      expect(r.maxConcurrent, where).toBeLessThanOrEqual(1)
      // At most MAX_UNCHANGED fetches in a row without a new row, and no unbounded total.
      expect(r.maxSinceGrowth, where).toBeLessThanOrEqual(MAX_UNCHANGED)
      expect(r.ownCalls, where).toBeLessThanOrEqual(80)
      // Quiet near the end after a fetch that brought rows is a stall: the loader must have gone on.
      if (r.quietAfterRandom.near) expect(r.quietAfterRandom.lastOutcome, where).not.toBe('rows')
      // After a recovery with a healthy endpoint the list fills past the end zone.
      expect(r.nearAtEnd, where).toBe(false)
    }
  })
})

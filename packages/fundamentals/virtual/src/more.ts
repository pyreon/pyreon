import { batch, effect, runUntracked, signal } from '@pyreon/reactivity'
import type { LoadMore, LoadMoreOptions, MoreController, MoreHost, VirtualMoreSource } from './more-types'

/** The default `threshold`. */
export const DEFAULT_MORE_THRESHOLD = 10

/** What the loader reads on each check. */
export interface MoreSourceState {
  source: VirtualMoreSource | undefined
  threshold: number | undefined
}

/** What the loader needs to know about the list at the moment it checks. */
export interface MoreListState {
  /** Total items (`count`). */
  count: number
  /** Index of the last visible item; `null` while the list has no measured viewport. */
  lastVisibleIndex: number | null
  /**
   * The scroll container's laid-out size along the scroll axis, and the window's (the screen it is shown on). Read
   * from layout when called, so only at an automatic load: a window scroller reports its own size for both.
   */
  measure(): { size: number; screen: number }
  /** Whether the viewport has any area: false before layout and while the list is hidden (`display: none`). */
  shown: boolean
}

export interface MoreLoader {
  /** Decide whether to fetch now. Reads the source; call it untracked from a tracked effect. */
  check(): void
  /** Stop: a fetch that settles later starts nothing. */
  dispose(): void
}

/** Fetches in a row that may settle without failing and without changing the count before the loader stops. */
export const MAX_UNCHANGED = 3

const IDLE = 0
const OWN = 1
const OTHER = 2

/**
 * The next-page policy. The state belongs to the virtualizer, never to the source object, so a source rebuilt on
 * every options run changes nothing. At most one fetch is in flight, and the loader decides only when NOTHING is
 * fetching — not its own fetch (its promise is pending), not the source (`isFetchingNextPage()`, `isFetching?.()`).
 * A row count seen while a fetch runs (a loading row, a placeholder, a cleared list) is never judged.
 *
 * When the source goes quiet after a fetch — its own, or one someone else ran (the query's first page, a retry
 * button, a refetch, a new query key) — the loader compares the count with the count at the last quiet check:
 *
 * | count     | the fetch                          | then                                                       |
 * | --------- | ---------------------------------- | ---------------------------------------------------------- |
 * | changed   | any                                | load again while still near the end                        |
 * | unchanged | failed                             | stop                                                       |
 * | unchanged | did not fail, someone else ran it  | start over: load again while near the end                  |
 * | unchanged | did not fail, the loader ran it    | load again; after {@link MAX_UNCHANGED} in a row, stop     |
 *
 * A fetch failed when its promise rejected or it threw, or `isError?.()` is true after it; a source without
 * `isError` gives no signal, so an unchanged count counts as failed there.
 *
 * Stopped, the loader starts again when the count changes, when the user leaves the end and comes back, or when
 * someone else's fetch settles without failing. A hidden list (no viewport area) decides nothing.
 *
 * A container without a height grows with its rows, so its end is always on screen and every page would load. At
 * each automatic load the loader reads the container's size from layout (never from a resize observation, whose
 * timing depends on how fast pages arrive): once it has grown since the previous load AND is larger than the window,
 * it can no longer be a scroll container that is filling up — it stops for good (until the user leaves the end) and
 * says so in development. A container that is filling up to a fixed height or a `max-height` within the window, and
 * a window scroller, never meet that.
 */
export function createMoreLoader(
  readSource: () => MoreSourceState,
  readList: () => MoreListState,
  hook: string,
): MoreLoader {
  let fetch = IDLE
  let pending = false
  let rejected = false
  let seen = -1
  let unchanged = 0
  let stopped = false
  let tooTall = false
  // The container's size at the previous automatic load; none yet, so the first load never counts as growth.
  let lastSize = Number.POSITIVE_INFINITY
  let disposed = false

  function settle(more: VirtualMoreSource, count: number): void {
    const changed = count !== seen
    const failed = rejected || (more.isError === undefined ? !changed : more.isError())
    if (changed || (!failed && fetch === OTHER)) {
      stopped = false
      unchanged = 0
    } else if (failed || ++unchanged >= MAX_UNCHANGED) stopped = true
    fetch = IDLE
    rejected = false
  }

  function start(more: VirtualMoreSource, measure: MoreListState['measure']): void {
    const { size, screen } = measure()
    if (size > lastSize && size > screen) {
      tooTall = true
      warnTooTall(hook)

      return
    }
    lastSize = size
    fetch = OWN
    pending = true
    const done = (): void => {
      pending = false
      if (!disposed) check()
    }
    // Called synchronously; a throw, a rejection and a plain return all settle through the promise, a microtask
    // later at the earliest.
    new Promise<unknown>((resolve) => resolve(more.fetchNextPage())).then(done, (error: unknown) => {
      rejected = true
      warnFailed(hook, error)
      done()
    })
  }

  function check(): void {
    const { source: more, threshold: t } = readSource()
    if (disposed || more === undefined) return
    if (pending || more.isFetchingNextPage() || more.isFetching?.() === true) {
      if (fetch === IDLE) fetch = OTHER
      return
    }
    const { count, lastVisibleIndex, measure, shown } = readList()
    if (fetch !== IDLE) settle(more, count)
    else if (count !== seen) {
      stopped = false
      unchanged = 0
    }
    seen = count
    if (!shown) return
    const threshold = Math.max(0, t ?? DEFAULT_MORE_THRESHOLD)
    // An empty list has its end in view.
    if (count > 0 && (lastVisibleIndex === null || count - 1 - lastVisibleIndex > threshold)) {
      stopped = false
      tooTall = false
      unchanged = 0

      return
    }
    if (!stopped && !tooTall && more.hasNextPage()) start(more, measure)
  }

  return {
    check,
    dispose: () => {
      disposed = true
    },
  }
}

function warnFailed(hook: string, error: unknown): void {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[Pyreon] ${hook}: loadMore: fetchNextPage() failed, so the next page did not load. It is not retried on its own: ` +
        'it loads again when the row count changes, when the user scrolls away from the end and back, or when the app ' +
        'fetches the next page itself (a retry button calling fetchNextPage()). Show the error from your data source ' +
        '(useInfiniteQuery keeps it on `error()`).',
      error,
    )
  }
}

function warnTooTall(hook: string): void {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[Pyreon] ${hook}: loadMore stopped: the scroll container grows with its rows and is now larger than the ` +
        'window, so its end is always on screen and every page would load. Give the scroll container a height (or a ' +
        'max-height it reaches) so it scrolls.',
    )
  }
}

/** The container's laid-out size and the window's, along the scroll axis. A window scroller never outgrows itself. */
function measureContainer(el: Element | Window | null, horizontal: boolean): { size: number; screen: number } {
  if (el === null || !('clientHeight' in el)) return { size: 0, screen: 0 }
  const view = el.ownerDocument.defaultView
  const size = horizontal ? el.clientWidth : el.clientHeight

  return { size, screen: view === null ? size : horizontal ? view.innerWidth : view.innerHeight }
}

/**
 * The loader's wiring into one virtualizer. It re-checks on a new visible window (`virtualItems`, written on scroll
 * and resize), a new count, source or threshold, and the source's flags (a fetch finishing, `hasNextPage`
 * turning true). The source, threshold and count need their OWN signals: TanStack memoizes `getVirtualItems()`, so
 * an option change that moves no visible row writes the same array and notifies nothing. The effect is created
 * untracked, because the virtualizer attaches the loader from inside its options effect, which would otherwise own
 * it and dispose it on its next run; the check runs untracked because `fetchNextPage()` writes the source's signals.
 */
function attachMore(host: MoreHost): MoreController {
  const source = signal<VirtualMoreSource | undefined>(undefined)
  const threshold = signal<number | undefined>(undefined)
  const count = signal(0)
  const mounted = signal(false)
  const loader = createMoreLoader(
    () => ({ source: source.peek(), threshold: threshold.peek() }),
    () => {
      const { options, range, scrollRect: rect, scrollElement: el } = host.list()
      return {
        count: options.count,
        lastVisibleIndex: range === null ? null : range.endIndex,
        shown: rect !== null && rect.width + rect.height > 0,
        measure: () => measureContainer(el, options.horizontal),
      }
    },
    host.hook,
  )
  const watch = runUntracked(() =>
    effect(() => {
      if (!mounted()) return
      host.visible()
      count()
      threshold()
      const more = source()
      if (more !== undefined) {
        more.hasNextPage()
        more.isFetchingNextPage()
        more.isFetching?.()
      }
      runUntracked(loader.check)
    }),
  )

  return {
    update: (more, rows) =>
      batch(() => {
        source.set(more?.source)
        threshold.set(more?.threshold)
        count.set(rows)
      }),
    mount: () => mounted.set(true),
    dispose: () => {
      watch.dispose()
      loader.dispose()
    },
  }
}

/**
 * Load the next page of an infinite list when the user nears its end:
 * `useVirtualizer(() => ({ count: rows().length, …, more: loadMore(query) }))`. `source` is a `@pyreon/query`
 * `useInfiniteQuery()` result as is, or any {@link VirtualMoreSource}.
 *
 * A function rather than a plain option so the loader is in the bundle only when an app pages. Calling it inside
 * the options accessor is fine, even with a source object built there: the loader's state belongs to the
 * virtualizer, not to the value or the source.
 */
export function loadMore(source: VirtualMoreSource, options?: LoadMoreOptions): LoadMore {
  return { source, threshold: options?.threshold, _attach: attachMore }
}

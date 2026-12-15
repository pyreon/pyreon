import { batch, effect, runUntracked, signal } from '@pyreon/reactivity'

/**
 * The next-page source an infinite list reads. Structural on purpose: `@pyreon/query`'s `useInfiniteQuery()` result
 * fits as is (its `hasNextPage` / `isFetchingNextPage` are signals, which are callable), and so does any hand-written
 * object. `@pyreon/virtual` never imports a data library.
 */
export interface VirtualMoreSource {
  /** Whether another page exists. Read reactively: a signal here re-checks the list when it changes. */
  hasNextPage(): boolean
  /** Whether a next-page fetch is running. Read reactively. */
  isFetchingNextPage(): boolean
  /** Start loading the next page. A returned promise marks the fetch in flight until it settles. */
  fetchNextPage(): unknown
}

/** The infinite-list options `useVirtualizer` and `useWindowVirtualizer` accept next to TanStack's own. */
export interface VirtualMoreOptions {
  /**
   * Load the next page when the user nears the end of the list — e.g. `more: query` with a `useInfiniteQuery()`
   * result. Keep `count` in step with the rows the source has loaded.
   */
  more?: VirtualMoreSource | undefined
  /**
   * How many rows from the end the last VISIBLE row may be when the next page starts loading. Default `10`; `0`
   * waits until the last row is on screen.
   */
  moreThreshold?: number | undefined
}

/** The default `moreThreshold`. */
export const DEFAULT_MORE_THRESHOLD = 10

/** What the loader needs to know about the list at the moment it checks. */
export interface MoreListState {
  /** Total rows (`count`). */
  count: number
  /** Index of the last visible row; `null` while the list has no measured viewport. */
  lastVisibleIndex: number | null
}

export interface MoreLoader {
  /** Decide whether to fetch now. Reads the source; call it untracked from a tracked effect. */
  check(): void
  /** Stop: a fetch that settles later starts nothing. */
  dispose(): void
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  value !== null &&
  (typeof value === 'object' || typeof value === 'function') &&
  typeof (value as { then?: unknown }).then === 'function'

/**
 * The next-page policy, separate from the virtualizer so each rule is one line:
 *
 * - **In flight**: nothing starts while `isFetchingNextPage()` is true, or while the promise `fetchNextPage()`
 *   returned has not settled (a hand-written source may not flip its flag synchronously).
 * - **Armed**: one fetch per arrival. After a fetch the loader waits for the row count to change (a page arrived,
 *   the list shrank, the query was reset) or for the end to leave the threshold zone and come back. So short pages
 *   in a tall viewport keep loading until the viewport is full, and a failed fetch — which leaves the count as it
 *   was — is not retried in a loop: it is retried when the user scrolls away from the end and back.
 * - **Settle re-check**: when the fetch's promise settles the loader checks again, because the page's rows may have
 *   arrived while the fetch still counted as in flight.
 */
export function createMoreLoader(
  readSource: () => VirtualMoreOptions,
  readList: () => MoreListState,
  hook: string,
): MoreLoader {
  let armed = true
  let countAtFetch = -1
  let inFlight = false
  let disposed = false

  const settle = (): void => {
    inFlight = false
    if (!disposed) check()
  }

  function check(): void {
    if (disposed || inFlight) return
    const { more, moreThreshold } = readSource()
    if (more === undefined) return
    const { count, lastVisibleIndex } = readList()
    const threshold = Math.max(0, moreThreshold ?? DEFAULT_MORE_THRESHOLD)
    // An empty list has its end in view. Otherwise wait for a measured viewport: before layout (or with the list
    // hidden) there is no visible row to measure the distance from.
    const nearEnd = count === 0 || (lastVisibleIndex !== null && count - 1 - lastVisibleIndex <= threshold)
    if (!nearEnd) {
      armed = true
      return
    }
    if (count !== countAtFetch) armed = true
    if (!armed || !more.hasNextPage() || more.isFetchingNextPage()) return

    armed = false
    countAtFetch = count
    inFlight = true
    let result: unknown
    try {
      result = more.fetchNextPage()
    } catch (error) {
      inFlight = false
      warnFailed(hook, error)
      return
    }
    if (isThenable(result)) {
      result.then(settle, (error: unknown) => {
        warnFailed(hook, error)
        settle()
      })
    } else {
      inFlight = false
    }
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
      `[Pyreon] ${hook}: more.fetchNextPage() failed, so the next page did not load. It is not retried on its own: ` +
        'it loads again when the row count changes or the user scrolls away from the end and back. ' +
        'Surface the error from your data source (useInfiniteQuery keeps it on `error()`).',
      error,
    )
  }
}

/** The part of a TanStack `Virtualizer` the watcher reads. */
export interface MoreList {
  readonly options: { readonly count: number }
  readonly range: { readonly endIndex: number } | null
}

export interface MoreWatcher {
  /** Record the current options and row count (called on every options pass). */
  sync(options: VirtualMoreOptions, count: number): void
  /** Start checking. Called from `onMount`, so a server render never fetches. */
  mount(): void
  /** Stop checking; a fetch that settles later starts nothing. */
  dispose(): void
}

/**
 * Wires the loader to the virtualizer. It re-checks on a new visible window (`visible` — the `virtualItems` signal,
 * written on scroll and resize), a new count, source or threshold, and the source's two flags (a fetch finishing,
 * `hasNextPage` turning true). The source, threshold and count need their OWN signals: TanStack memoizes
 * `getVirtualItems()`, so an option change that moves no visible row writes the same array and notifies nothing.
 * The check runs untracked, because `fetchNextPage()` writes the source's signals while it starts.
 */
export function createMoreWatcher(
  visible: () => unknown,
  list: () => MoreList,
  hook: string,
): MoreWatcher {
  const readList = (): MoreListState => {
    const { options, range } = list()
    return { count: options.count, lastVisibleIndex: range === null ? null : range.endIndex }
  }
  const source = signal<VirtualMoreSource | undefined>(undefined)
  const threshold = signal<number | undefined>(undefined)
  const count = signal(0)
  const mounted = signal(false)
  const loader = createMoreLoader(() => ({ more: source.peek(), moreThreshold: threshold.peek() }), readList, hook)

  const watch = effect(() => {
    if (!mounted()) return
    visible()
    count()
    threshold()
    const more = source()
    if (more === undefined) return
    more.hasNextPage()
    more.isFetchingNextPage()
    runUntracked(loader.check)
  })

  return {
    sync: (options, rows) =>
      batch(() => {
        source.set(options.more)
        threshold.set(options.moreThreshold)
        count.set(rows)
      }),
    mount: () => mounted.set(true),
    dispose: () => {
      watch.dispose()
      loader.dispose()
    },
  }
}

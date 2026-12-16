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
 * - **Keyed by source**: the state belongs to the SOURCE, not to the `loadMore()` value, so an options accessor that
 *   builds a new `loadMore(query)` on every run neither resets it nor starts a second fetch. A different source
 *   starts fresh, and a fetch of the previous source settling later no longer counts.
 */
export function createMoreLoader(
  readSource: () => MoreSourceState,
  readList: () => MoreListState,
  hook: string,
): MoreLoader {
  let armed = true
  let countAtFetch = -1
  // The pending fetch, as a token: a fetch of an earlier source settling late must not clear a newer one.
  let inFlight: object | undefined
  let current: VirtualMoreSource | undefined
  let disposed = false

  const settled = (token: object) => (): void => {
    if (inFlight !== token) return
    inFlight = undefined
    if (!disposed) check()
  }

  function check(): void {
    const { source: more, threshold: t } = readSource()
    if (more !== current) {
      current = more
      armed = true
      countAtFetch = -1
      inFlight = undefined
    }
    if (disposed || inFlight !== undefined || more === undefined) return
    const { count, lastVisibleIndex } = readList()
    const threshold = Math.max(0, t ?? DEFAULT_MORE_THRESHOLD)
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
    const token = {}
    inFlight = token
    const settle = settled(token)
    // Called synchronously; a throw, a rejection and a plain return all settle through the promise, a microtask
    // later at the earliest.
    new Promise<unknown>((resolve) => resolve(more.fetchNextPage())).then(settle, (error: unknown) => {
      warnFailed(hook, error)
      settle()
    })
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
        'it loads again when the row count changes or the user scrolls away from the end and back. ' +
        'Surface the error from your data source (useInfiniteQuery keeps it on `error()`).',
      error,
    )
  }
}

/**
 * The loader's wiring into one virtualizer. It re-checks on a new visible window (`virtualItems`, written on scroll
 * and resize), a new count, source or threshold, and the source's two flags (a fetch finishing, `hasNextPage`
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
      const { options, range } = host.list()
      return { count: options.count, lastVisibleIndex: range === null ? null : range.endIndex }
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
 * the options accessor is fine: the virtualizer keys its state by `source`, so a new value for the same source
 * neither resets it nor starts a second fetch.
 */
export function loadMore(source: VirtualMoreSource, options?: LoadMoreOptions): LoadMore {
  return { source, threshold: options?.threshold, _attach: attachMore }
}

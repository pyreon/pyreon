// Types only: `useVirtualizer` / `useWindowVirtualizer` import nothing else of the loader. Its code lives in
// `more.ts`, reached only through the `loadMore()` value an app passes as `more`, so a list that never pages does
// not carry it.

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
  /**
   * Start loading the next page. A returned promise marks the fetch in flight until it settles; a rejection (or a
   * synchronous throw) counts as a failed fetch.
   */
  fetchNextPage(): unknown
  /**
   * Optional: whether ANY fetch is running (a refetch, an invalidation, a new query key). Read reactively. With it the
   * loader waits for those to finish before it judges the row count, and notices a fetch someone else ran.
   */
  isFetching?(): boolean
  /**
   * Optional: whether the last fetch failed. Read once a fetch has settled. Without it, a fetch that leaves the row
   * count unchanged counts as failed.
   */
  isError?(): boolean
}

/** The second argument of `loadMore()`. */
export interface LoadMoreOptions {
  /**
   * How many items from the end the last VISIBLE item may be when the next page starts loading. Default `10`; `0`
   * waits until the last item is on screen. It counts items, not rows: with `lanes` a row holds several items.
   */
  threshold?: number | undefined
}

/** What a virtualizer hands the loader when it first sees a `loadMore()` value. @internal */
export interface MoreHost {
  /** The virtualizer's `virtualItems` signal: written on scroll and resize. */
  visible: () => unknown
  /** The TanStack instance (count, visible range and viewport). */
  list: () => {
    readonly options: { readonly count: number; readonly horizontal: boolean }
    readonly range: { readonly endIndex: number } | null
    readonly scrollRect: { readonly width: number; readonly height: number } | null
    readonly scrollElement: Element | Window | null
  }
  /** The hook's name, for warnings. */
  hook: string
}

/** The live loader of one virtualizer. @internal */
export interface MoreController {
  /** The latest `more` value (or none) and row count, on every options pass. */
  update(more: LoadMore | undefined, count: number): void
  /** Start checking; called once the component is mounted, so a server render never fetches. */
  mount(): void
  /** Stop; a fetch that settles later starts nothing. */
  dispose(): void
}

/** The value `loadMore()` returns, passed as `useVirtualizer(() => ({ more }))`. */
export interface LoadMore {
  readonly source: VirtualMoreSource
  readonly threshold: number | undefined
  /** @internal Called once per virtualizer, with the first `loadMore()` value it sees. */
  _attach(host: MoreHost): MoreController
}

/** The infinite-list option `useVirtualizer` and `useWindowVirtualizer` accept next to TanStack's own. */
export interface VirtualMoreOptions {
  /**
   * Load the next page when the user nears the end of the list: `more: loadMore(query)` with a
   * `useInfiniteQuery()` result, or any {@link VirtualMoreSource}. Keep `count` in step with the rows loaded.
   */
  more?: LoadMore | undefined
}

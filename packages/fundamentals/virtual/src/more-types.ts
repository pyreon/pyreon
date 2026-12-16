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
  /** Start loading the next page. A returned promise marks the fetch in flight until it settles. */
  fetchNextPage(): unknown
}

/** The second argument of `loadMore()`. */
export interface LoadMoreOptions {
  /**
   * How many rows from the end the last VISIBLE row may be when the next page starts loading. Default `10`; `0`
   * waits until the last row is on screen.
   */
  threshold?: number | undefined
}

/** What a virtualizer hands the loader when it first sees a `loadMore()` value. @internal */
export interface MoreHost {
  /** The virtualizer's `virtualItems` signal: written on scroll and resize. */
  visible: () => unknown
  /** The TanStack instance (count and visible range). */
  list: () => { readonly options: { readonly count: number }; readonly range: { readonly endIndex: number } | null }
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

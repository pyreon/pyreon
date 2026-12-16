---
'@pyreon/virtual': minor
'@pyreon/mcp': patch
---

`useVirtualizer` and `useWindowVirtualizer` load the next page of an infinite list: pass `more: loadMore(source)` and the virtualizer calls `fetchNextPage()` when the last visible item comes within `threshold` items of the end (`loadMore(source, { threshold })`, default `10`).

```tsx
import { loadMore, useVirtualizer } from '@pyreon/virtual'

const query = useInfiniteQuery(() => ({ queryKey: ['items'], queryFn, initialPageParam: 0, getNextPageParam }))
const rows = computed(() => query.data()?.pages.flat() ?? [])

const virtual = useVirtualizer(() => ({
  count: rows().length,
  getScrollElement: () => parentRef(),
  estimateSize: () => 50,
  more: loadMore(query),
}))
```

The source is structural (`VirtualMoreSource`: `hasNextPage()`, `isFetchingNextPage()`, `fetchNextPage()`, and optional `isFetching()` / `isError()`), so a `@pyreon/query` `useInfiniteQuery()` result fits as is and a hand-written object works too; `@pyreon/virtual` does not depend on `@pyreon/query`. The loader ships only with `loadMore`: a list that does not import it does not carry it.

- One fetch runs at a time, and the item count is judged only when nothing is fetching, so a loading row in `count` is never mistaken for a page.
- Short pages keep loading until the viewport is full.
- No retry loop: a fetch that fails (rejects, throws, or `isError()` afterwards; without `isError`, any fetch that leaves the count unchanged) stops the loader until the count changes, the user scrolls away from the end and back, or the app fetches (a retry button calling `query.fetchNextPage()`). A fetch that succeeds without new items is tried at most 3 times in a row.
- A refetch, an invalidation or a new query key during a page load is waited for, and the list loads on afterwards.
- A scroll container without a height grows with every page; once it has grown past the window, the loader stops and warns in development (the size is read from layout at each automatic load, so page size and speed do not matter). A hidden list loads nothing.
- The state belongs to the virtualizer, so `loadMore(...)` inside the options accessor is safe, even with a source object built there.
- `maxPages` does not combine with `more`: the count stops changing, so the loader stops after 3 pages.
- Nothing is fetched during a server render, and everything is disposed on unmount. Passing the source itself as `more` is a type error and, in development, a console error (once) naming `loadMore`.

This replaces the hand-written `onChange` that inspected the last virtual item.

---
'@pyreon/virtual': minor
'@pyreon/mcp': patch
---

`useVirtualizer` and `useWindowVirtualizer` load the next page of an infinite list: pass `more: loadMore(source)` and the virtualizer calls `fetchNextPage()` when the last visible row comes within `threshold` rows of the end (`loadMore(source, { threshold })`, default `10`).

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

The source is structural (`VirtualMoreSource`: `hasNextPage()`, `isFetchingNextPage()`, `fetchNextPage()`), so a `@pyreon/query` `useInfiniteQuery()` result fits as is and a hand-written object works too; `@pyreon/virtual` does not depend on `@pyreon/query`. The loader ships only with `loadMore`: a list that does not import it does not carry it. One fetch runs at a time. After a fetch the next one waits for the row count to change, so short pages keep loading until the viewport is full, while a failed fetch is not retried in a loop: it retries when the user scrolls away from the end and back. A shrinking count or a reset query re-arms it. The state is keyed by the source, so `loadMore(query)` inside the options accessor is safe. Nothing is fetched during a server render, and everything is disposed on unmount. Passing the source itself as `more` is a type error and, in development, a console error naming `loadMore`. This replaces the hand-written `onChange` that inspected the last virtual item.

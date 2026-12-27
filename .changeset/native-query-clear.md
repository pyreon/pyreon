---
"@pyreon/query": minor
"@pyreon/native-compiler": patch
---

`client.clear()` works on iOS and Android. It empties the native query cache and every query on screen, `useInfiniteQuery` included, and sends no request; an answer that is still on its way is dropped.

```tsx
const client = useQueryClient()

<Button onPress={() => { client.clear(); posts.refetch() }}>Load everything again</Button>
```

As on the web, a query that was on screen is out of reach for `invalidateQueries` until it asks again: with its own `refetch()`, with a new key, or when its screen opens again. For `useInfiniteQuery` that is `fetchNextPage()`, which starts at the first page. One thing differs: natively the data and the error leave the screen at once.

Before, the native build reported `clear()` as not supported.

`fetchNextPage()` of a `useInfiniteQuery` that has no page yet loads the first one on iOS and Android, as on the web. Until now it did nothing, for example after the first page had failed.

Upgrade: none

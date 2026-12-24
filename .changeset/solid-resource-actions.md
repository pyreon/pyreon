---
'@pyreon/solid-compat': minor
---

`createResource()` gives its fetcher and its caller what Solid does:

- The fetcher gets `refetching`: what `refetch(info)` was called with, `true` without an argument, `false` when the source asks.
- `refetch()` returns the answer, so `await refetch()` works. It resolves with `undefined` when the request fails, and `error` says why. Called twice in one handler it sends one request.
- `onCleanup()` in the fetcher runs when the source changes or the resource ends, also for a request that `refetch()` sent. `useContext()` works there as well.
- Types: the first argument of a fetcher without a source is `true`, as it always was, and no longer declared as `info`. With an `initialValue`, `data()` is never `undefined`. A source may be a plain value. `ResourceFetcher`, `ResourceFetcherInfo`, `ResourceActions`, `ResourceOptions`, `ResourceSource`, `InitializedResource` and `InitializedResourceReturn` are exported.

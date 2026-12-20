---
'@pyreon/feature': minor
'@pyreon/http': patch
---

An error with a numeric `status` thrown by a custom `fetcher` (or any injected `fetch` implementation) now reaches the caller unchanged, and `retry()` never replays it. `createFetchTransport` used to wrap every rejection as `NetworkError: failed before a response was received`, even a typed error a fetcher threw after reading a 409. Every other rejection that is not an abort is still a `NetworkError`, with the original as `cause`: node-fetch's `FetchError`, a fetcher's own timeout and a plain `Error` are network failures.

`defineFeature` takes four optional settings for APIs that don't follow its conventions exactly: `updateMethod: 'PATCH'`, `mapError(response)` to build the thrown error from the status and parsed body, `unwrapList(body)` for list envelopes such as `{ items: [...] }`, and `keyScope`, a static key or an accessor, which is put in front of every query key the feature builds (the name `@pyreon/http` uses for the same idea). An optimistic `useUpdate()` rolls back and invalidates the keys it resolved when it started, so a scope that changes mid-request never touches the new scope's cache. Native lowering refuses a feature that sets any of them by name.

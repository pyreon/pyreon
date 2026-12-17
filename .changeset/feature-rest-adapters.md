---
'@pyreon/feature': minor
'@pyreon/http': patch
---

An error thrown by a custom `fetcher` (or any injected `fetch` implementation) now reaches the caller unchanged. `createFetchTransport` used to wrap every rejection as `NetworkError: failed before a response was received`, even a typed error a fetcher threw after reading a 409. Only a `TypeError`, which is how `fetch` reports a network failure, becomes a `NetworkError` now.

`defineFeature` takes four optional settings for APIs that don't follow its conventions exactly: `updateMethod: 'PATCH'`, `mapError(response)` to build the thrown error from the status and parsed body, `unwrapList(body)` for list envelopes such as `{ items: [...] }`, and `queryKeyPrefix`, a static key or an accessor, which is put in front of every query key the feature builds. Native lowering refuses a feature that sets any of them by name.

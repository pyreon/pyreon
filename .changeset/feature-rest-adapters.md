---
'@pyreon/feature': minor
'@pyreon/http': patch
---

An error a custom `fetcher` (or any injected `fetch` implementation) throws that the app typed now reaches the caller unchanged, and `retry()` never replays it. `createFetchTransport` used to wrap every rejection as `NetworkError: failed before a response was received`, even a typed error a fetcher threw after reading a 409. Only a transport failure becomes a `NetworkError` and is retried: a `TypeError`, an error named `FetchError` or `NetworkError`, a Node network `code` (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_*`), a `DOMException` that is not an abort, a bare `Error` with nothing but a message (`Error('Network connection lost.')`), `status: 0`, or a thrown non-object. An error the app typed (a custom class, or an error carrying its own fields such as `code`, `statusCode`, `status` or `response`) passes through unchanged and is never retried.

`defineFeature` takes four optional settings for APIs that don't follow its conventions exactly: `updateMethod: 'PATCH'`, `mapError(response)` to build the thrown error from the status and parsed body, `unwrapList(body)` for list envelopes such as `{ items: [...] }`, and `keyScope`, a static key or an accessor, which is put in front of every query key the feature builds (the name `@pyreon/http` uses for the same idea). Every write (`useCreate()`, `useUpdate()`, `useDelete()`, a `useForm()` submit) resolves its keys when it starts, so a scope that changes mid-request never has its cache rolled back or invalidated by a write that started in another. Native lowering refuses a feature that sets any of them by name.

Behaviour change in `retry()`: it replays only transport failures. An error the app typed that a middleware below `retry()` throws (a `ParseError`, a custom error class, an error with its own fields) is no longer replayed. Before, every thrown error without a numeric `status` was retried.

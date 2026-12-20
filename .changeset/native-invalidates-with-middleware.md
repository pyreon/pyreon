---
'@pyreon/query': patch
'@pyreon/http': patch
'@pyreon/native-compiler': patch
---

On iOS and Android, `endpoint.mutation({ invalidates: [listX] })` now refreshes its targets when the client has middleware (`createHttp({ use: [bearer(…)] })`). The invalidation used to be dropped with a "does not resolve to a native request" warning, so a list never refetched after the mutation; the same file without `use` worked. An invalidation sends nothing and only needs the target's method and URL, so the client's middleware no longer decides it.

For native plugin authors: `RequestOptions` gains `identityOnly`. Pass it to `ctx.requests.resolve(…)` when only the request's method and URL are read; the source then neither applies nor refuses for client middleware.

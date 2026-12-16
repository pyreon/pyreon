---
'@pyreon/server': minor
'@pyreon/runtime-server': minor
---

New `currentRequest()` from `@pyreon/server`: the incoming `Request` of the server request the calling code runs in (middleware, API routes, actions, loaders, the page render), or `undefined` outside one. It reads the request's async context, never a module slot, so concurrent requests each see their own (#5068). Reading it during a page render makes the response per-visitor (no shared-cache permission; ISR neither stores nor serves it). Server-only.

`runWithRequestContext(fn, { request })` (`@pyreon/runtime-server`) makes the context serve that request, for a custom server that renders without `createHandler`; `renderPage`'s `request` option now does the same. A render opened inside a `createHandler` / zero request serves that request automatically.

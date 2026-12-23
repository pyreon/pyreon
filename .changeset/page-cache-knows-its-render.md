---
'@pyreon/zero': patch
'@pyreon/server': patch
'@pyreon/runtime-server': patch
---

`createISRHandler` stores a page of a page handler only when that handler answered for the request, and said that the page is the same for every visitor. This holds for any function around the handler:

- One that queues its requests, or hands on copies of them, is cached like the handler itself. So is one that renders by itself with `runWithRequestContext(fn, { request })`.
- One that gives the handler a request of its own, or answers without the handler, is asked for every request: those answers are not stored. The console says so once in development. Hand on the `Request` the function gets.
- Two more combinations are not stored: `keepCacheFront` around a function that hands on a copy of the request, and a function without `keepCacheFront` around a server whose middleware calls that server again in the same process. Hand on the same `Request` with `keepCacheFront`.
- A page that such a function returns compressed is handed on as it is and not stored. Compress in the handler's middleware, which runs in front of the cache, or in front of `createISRHandler`.

A page is stored only when it was rendered to its end. One with a `<Suspense>` part that was not ready within `suspenseTimeoutMs` is not stored and leaves as `no-store`. A render for the cache goes on when the visitor who asked first leaves: those who wait get the page, and it is stored. `prerender()` reports a page with a part that timed out as an error, with its path, and does not write it.

A background render that is answered with a redirect or an error keeps the stored page. An answer without a body (`204`, `304`) keeps its status. A function without a page handler, a feed for example, decides itself what is stored, as before.

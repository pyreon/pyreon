---
'@pyreon/zero': patch
---

`loggerMiddleware` now logs each request once its final response exists, so it reports the real status and duration (#4997). It used to log from a microtask scheduled when the middleware ran, before any response existed: the status was never known and the duration was about 0 ms.

It now runs from the response hook `createServer` applies to every final response (after ISR and the other response hooks), and `zero dev` applies those hooks too: to every response its request pipeline answers (API routes, actions, middleware), and, observed when the response closes, to the pages the dev render or Vite answers. The duration ends when the response is produced (time to the response headers); a streamed body may still be sending, and the logger never holds or reads it. A request that failed with an error (a throwing middleware, API route, server action or render, or a middleware the ISR gate runs in front of the cache) is logged with its 500 and the error, through `console.error`.

What changes in the output: the default line gains the status between the path and the duration (`  GET     /about 200 12ms`, the status coloured when colours are on). `LogEntry` gains `status`, `error`, and `ip` is now filled from the client's socket address. A request whose response never passes through `createServer` or `zero dev` (the middleware called by hand) is no longer logged. In `zero dev`, response hooks now apply to pipeline answers, so `compressionMiddleware` compresses dev API responses too, as in production.

Upgrade: none

---
'@pyreon/zero': patch
---

`corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request, not only on rendered pages and zero's own endpoints (#5179). An API route's own `Response` (its 2xx, 4xx, a redirect, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler) carries them, in `zero dev` and in production on every adapter, so a cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself, and `Vary` is merged. `corsMiddleware` with `credentials: true` now answers with the caller's own origin instead of `*` (which browsers refuse with credentials), and an answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin` whether that origin is allowed or not.

---
'@pyreon/zero': minor
'@pyreon/server': patch
'@pyreon/runtime-server': patch
---

`corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` now put their headers on every answer of the request, not only on rendered pages and zero's own endpoints (#5179). An API route's own `Response` (its 2xx, 4xx, a redirect, a proxied `fetch()` answer, a stream, and the 500 of a throwing handler) carries them, in `zero dev` and in production on every adapter, so a cross-origin caller of an API route is no longer blocked by the browser. A header the answer sets itself wins, an answer that sets its own `Access-Control-Allow-Origin` handles CORS itself, and `Vary` is merged. An answer's own `Response` object is never edited: the headers go on a copy, so a module-level `Response` an API route returns to every visitor never keeps one visitor's origin or rate-limit count. A protocol switch (`101`, a WebSocket answer) and `Response.error()` pass through untouched, and an answer that grants shared caching itself (`public`, `s-maxage`, a CDN header) gets no rate-limit headers. An answer whose CORS headers depend on the caller's `Origin` carries `Vary: Origin` whether that origin is allowed or not.

`securityHeaders` now puts `X-Frame-Options: DENY` (and its other headers) on API route answers too. A route that must be framed, or that wants another value, sets the header on its own `Response`: the answer's own value wins.

Breaking: `corsMiddleware({ credentials: true })` with `origin: '*'` (the default) now throws a `[Pyreon]` configuration error when the middleware is created. Pass the allowed origins as a list or a predicate. Before, it sent a literal `*` with credentials, which browsers refuse, so such an app's credentialed cross-origin requests already failed.

On Bun, a copied answer keeps the implicit type of a string or untyped `Blob` body (#5229): a response without a `Content-Type` header is copied with `clone()`, so it no longer goes out as `application/octet-stream` (this also fixes the copy that adds the request's cookies).

`Response.error()` returned by middleware or an API route no longer fails when the request's cookies are added to it (`@pyreon/server`): it passes through untouched, like a protocol switch.

Upgrade: manual — an app that passes `corsMiddleware({ credentials: true })` without `origin` (or with `origin: "*"`) passes the origins it allows, as a list or a predicate.

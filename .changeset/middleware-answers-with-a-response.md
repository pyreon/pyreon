---
'@pyreon/server': patch
'@pyreon/zero': patch
---

A server middleware answers with a `Response` and continues by returning nothing. To redirect, return `Response.redirect(new URL('/login', ctx.url), 302)`; to refuse, return `new Response('Forbidden', { status: 403 })`.

- An object with its own `redirect` (a string or a `URL`) and a `Response` of another class (undici's or node-fetch's) refuse the request with a 500, and a `[Pyreon]` log line names the middleware. `prerender()` stops with that message when its handler gets the `Request` it made.
- `false` and a string continue, and the server log says so once per middleware. **From 0.60 on they refuse the request.** Write `(ctx) => { if (isAdminPath(ctx)) return new Response(…) }` instead of `(ctx) => isAdminPath(ctx) && new Response(…)`, and `(ctx) => { ctx.locals.lang = … }` instead of `(ctx) => (ctx.locals.lang = …)`.
- Any other value continues, with one development warning per middleware.

The rule covers app-wide and route middleware, API route handlers, `compose`, `testMiddleware` and `onLimit` of `rateLimitMiddleware`.

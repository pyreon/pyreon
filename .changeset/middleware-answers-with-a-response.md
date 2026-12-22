---
'@pyreon/server': patch
'@pyreon/zero': patch
---

A server middleware answers with a `Response` and continues by returning nothing. When it returns `false`, a string or an object with a `redirect` key, the request is refused with a 500 and a `[Pyreon]` log line names the middleware. To redirect, return `Response.redirect(new URL('/login', ctx.url), 302)`; to refuse, return `new Response('Forbidden', { status: 403 })`. Any other value continues, with one development warning per middleware. The rule covers app-wide and route middleware, API route handlers, `compose` and `testMiddleware`, and `prerender()` stops with the same message.

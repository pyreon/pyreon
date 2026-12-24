---
'@pyreon/server': minor
'@pyreon/zero': minor
---

**A middleware returns a `Response` or nothing.** Any other value refuses the request with a 500, and a `[Pyreon]` line in the server log names the middleware and says how to continue, redirect or refuse. In 0.59.1 the request continued.

- `(ctx) => (ctx.locals.user = await load())` and `(ctx) => (ctx.locals.lang = …)` return the value they set, and `(ctx) => isAdminPath(ctx) && new Response(…)` returns `false` for every other path. With braces they return nothing.
- The rule holds for app and route middleware, in front of pages, the data endpoint, API routes and actions, and for what an API route handler returns, in `zero dev` and in production. `compose` and `testMiddleware` follow it.
- The visitor sees `Internal Server Error` only. The log has one line per middleware and type of value, and at most 20 per process. `onError` hears of every refused request.
- `onLimit` of `rateLimitMiddleware`: the request gets the default 429 when it returns no `Response`.

**`isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` in `zero({ … })` are errors**, at build and when the server starts, as `isr.cacheKey` and `isr.responseFilter` are. A function in `vite.config.ts` does not reach the server; the error shows the lines for `src/entry-server.ts`.

**A second server entry beside `src/entry-server.ts` is an error** in an app with a server. With `mode: 'ssg'` or `'spa'` it stays a warning.

Upgrade: manual — write middleware that sets something with braces, `(ctx) => { ctx.locals.lang = … }`, return a `Response` to redirect or refuse, move the ISR functions from `zero({ isr })` to `createServer({ config: { isr } })`, and keep one server entry.

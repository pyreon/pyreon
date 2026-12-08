---
"@pyreon/server": minor
"@pyreon/runtime-server": minor
"@pyreon/zero": minor
"@pyreon/store": patch
"@pyreon/storage": patch
"@pyreon/state-tree": patch
"@pyreon/reactivity": patch
"@pyreon/compiler": patch
---

Middleware, API routes and server actions run in a request scope of their own, and middleware state never reaches the page (#5012).

**Fixed.** `createHandler` and zero's `createServer` open a HANDLER scope for each request before any user code. Middleware, API routes, server actions and response hooks run in it, so what they use is per request: `defineStore` stores, a module-level `QueryClient`, `useCookie`, state-tree hooks, `provide()`, and effects (disposed when the response is produced). Before, they ran outside any request scope and wrote to the process-wide instance every other visitor read.

The page render runs in its OWN scope, as before: its own stores, query cache, context, ids and styles. Nothing middleware put in its scope reaches the page. `ctx.locals` is the one channel from middleware to the page.

Upgrade: manual — move data the page needs from stores or query clients filled in middleware into `ctx.locals` (leave keys unset for anonymous visitors), move data only a server island reads into `ctx.islandLocals`, read the socket address with `remoteAddress(req)` (dev warns once when code still reads `ctx.locals.remoteAddress`), add `islandLocals: {}` to hand-built `MiddlewareContext` objects in tests, wrap streamed non-SSE bodies that create effects in `holdUntilBodyEnds`.

**Breaking changes and what to do instead:**

- **A page that receives a value through `ctx.locals` is per-visitor.** When any key holds a value (not `undefined` / `null`; framework keys such as `cspNonce` excepted), every response of the request gets `Cache-Control: private` (added when absent; `public`, `s-maxage`, `proxy-revalidate` removed), loses every shared-cache header (`CDN-Cache-Control`, any `*-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`) and carries `x-pyreon-per-visitor: locals`; zero's ISR never serves it from the cache, never stores it and never shares its render. Before, such a page could be cached for, and served to, other visitors. Leave a key unset for anonymous visitors so their pages stay cacheable; read data that does not vary by visitor (a locale) from the request in the loader instead.
- **`useRequestLocals()` returns a frozen snapshot** of `ctx.locals` taken when the render starts: each own enumerable key is read once then, a key added later is not seen, and writing to it throws. Type your keys by augmenting `RequestLocals` from `@pyreon/server`.
- **A store or query client filled in middleware is not the page's.** Put the data in `ctx.locals` and seed the page's store from `useRequestLocals()` (recipe in the server docs: "Middleware scope vs page scope").
- **Stores used as process-wide counters in middleware (a rate limiter) now reset per request.** Use a module-level `Map` or an external store.
- **`ctx.locals.remoteAddress` is no longer set.** Read the socket address with the new `remoteAddress(req)` from `@pyreon/server`. A custom rate-limit `keyFn` still reading it gets `undefined` (every caller in one bucket); dev warns once with a `[Pyreon]` message.
- **`MiddlewareContext` has a new required field, `islandLocals`.** Hand-built contexts (tests) add `islandLocals: {}`; zero's `createTestContext` sets it.
- **Data in `ctx.locals` makes a server-island page's shell per-visitor too.** Put data only an island needs in the new `ctx.islandLocals` (read with `useIslandLocals()` inside the island): the page never receives it, so the shell stays cached and shared, and the fragment that receives it answers `private, no-store`. zero's session with data is page data and marks the page.
- **zero's `getContext(ctx)`** keeps its bag outside `ctx.locals` (keyed by the request), so the page no longer sees it.
- **`renderToString` / `renderToStream` called from middleware or an API route** (an email) start from a fresh scope and no longer see the caller's state; pass what they need as props. Inside `runWithRequestContext` or a render they inherit as before.
- **A streamed body (other than `text/event-stream`) that creates effects while it is sent** needs the new `holdUntilBodyEnds(response, request)`: the handler scope otherwise ends when the handler returns (dev warns when an effect is created on an ended request).

**New:** `ctx.islandLocals` / `useIslandLocals()` / `IslandLocals` (`@pyreon/server`), the fragment-only channel above. `renderServerIslandFragment(name, props, locals, islandLocals)` takes it as a fourth argument.

**Also fixed:**

- An outer `createISRHandler(createServer(...))` or `createISRHandler(createHandler(...))` decided before any middleware ran: a signed-in visitor could be served the shared page, and a HIT replayed the headers the first visitor's middleware set (#5072). Both entries now expose their middleware phase, and `createISRHandler` runs it in front of its cache, as `mode: 'isr'` does: middleware runs once per request (a HIT too), visitor data bypasses the cache, a HIT carries its own request's middleware headers, and response hooks run on every response.
- zero's ISR gate (the middleware in front of the cache in `mode: 'isr'`, and now in front of an outer `createISRHandler`) never called `onError`: a middleware failure there was only logged, and `ctx.reportError` behind the cache reached nothing. Both now reach `onError` as in `createHandler`.
- Behind an outer `createISRHandler(createServer(...))`, endpoints (API routes, `/_pyreon/data`, fragments, actions) and non-GET/HEAD requests skip that cache and go straight to the server's handler, as `mode: 'isr'` routes them around its own.
- A nested `createISRHandler(createISRHandler(...))` keeps the front (middleware once, in front of the outer cache). New `keepCacheFront(wrapper, handler)` (`@pyreon/server`) forwards it through a wrapper function of yours; without it, dev warns that the wrapper hid the middleware from the cache.
- A server island that calls `useIslandLocals()` answers `private, no-store` even for a visitor with no island data: its anonymous render shares the fragment URL with a signed-in visitor's, so its own `cache` would let a browser or CDN replay it.
- `createServer({ notFoundComponent })` without a `_404` route answered its 404 page before any middleware ran (API routes, middleware answers and POSTs to unknown paths got the 404 page, without security headers). It now runs last in the middleware chain, only for a GET/HEAD that matches no route; a POST to an unknown path gets `405` like any other page path.
- `zero dev` marks a page whose locals carry visitor data per-visitor (`private`, shared-cache headers removed), as production does.
- `holdUntilBodyEnds` dropped a `Blob` body's Content-Type on Bun (the headers are now copied before the body is read); a held body with no Content-Type warns in dev.
- `createISRHandler` no longer fails at startup on a runtime without `AsyncLocalStorage.snapshot()`: revalidation then runs outside every Pyreon request scope (other `AsyncLocalStorage` stores, such as a tracing span, are the caller's there).

- A request opened before `@pyreon/store`, `@pyreon/storage` or `@pyreon/state-tree` first loaded (a lazy route chunk importing it) shared the process-wide registry with every other request in flight. The registries now resolve through the active request on every access.
- ISR stored the headers the first visitor's middleware set (`x-user: alice`) and replayed them to later visitors. It now stores the page without them; each request's own are applied on top of a cached page.
- ISR background revalidation ran inside the triggering visitor's async context (request scope, tracing spans, any `AsyncLocalStorage`). It now runs in the context the ISR handler was created in.
- `renderPage` accepts a function that creates the router, so the router is created inside the render's own scope; `createHandler` and zero's data endpoint use it.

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

Upgrade: manual — move data the page needs from stores or query clients filled in middleware into `ctx.locals` (leave keys unset for anonymous visitors), read the socket address with `remoteAddress(req)`, wrap streamed non-SSE bodies that create effects in `holdUntilBodyEnds`.

**Breaking changes and what to do instead:**

- **A page that receives a value through `ctx.locals` is per-visitor.** When any key holds a value (not `undefined` / `null`; framework keys such as `cspNonce` excepted), every response of the request gets `Cache-Control: private` (added when absent; `public`, `s-maxage`, `proxy-revalidate` removed), loses every shared-cache header (`CDN-Cache-Control`, any `*-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`) and carries `x-pyreon-per-visitor: locals`; zero's ISR never serves it from the cache, never stores it and never shares its render. Before, such a page could be cached for, and served to, other visitors. Leave a key unset for anonymous visitors so their pages stay cacheable; read data that does not vary by visitor (a locale) from the request in the loader instead.
- **`useRequestLocals()` returns a frozen snapshot** of `ctx.locals` taken when the render starts: each own enumerable key is read once then, a key added later is not seen, and writing to it throws. Type your keys by augmenting `RequestLocals` from `@pyreon/server`.
- **A store or query client filled in middleware is not the page's.** Put the data in `ctx.locals` and seed the page's store from `useRequestLocals()` (recipe in the server docs: "Middleware scope vs page scope").
- **Stores used as process-wide counters in middleware (a rate limiter) now reset per request.** Use a module-level `Map` or an external store.
- **`ctx.locals.remoteAddress` is no longer set.** Read the socket address with the new `remoteAddress(req)` from `@pyreon/server`.
- **zero's `getContext(ctx)`** keeps its bag outside `ctx.locals` (keyed by the request), so the page no longer sees it.
- **`renderToString` / `renderToStream` called from middleware or an API route** (an email) start from a fresh scope and no longer see the caller's state; pass what they need as props. Inside `runWithRequestContext` or a render they inherit as before.
- **A streamed body (other than `text/event-stream`) that creates effects while it is sent** needs the new `holdUntilBodyEnds(response, request)`: the handler scope otherwise ends when the handler returns (dev warns when an effect is created on an ended request).

**Also fixed:**

- A request opened before `@pyreon/store`, `@pyreon/storage` or `@pyreon/state-tree` first loaded (a lazy route chunk importing it) shared the process-wide registry with every other request in flight. The registries now resolve through the active request on every access.
- ISR stored the headers the first visitor's middleware set (`x-user: alice`) and replayed them to later visitors. It now stores the page without them; each request's own are applied on top of a cached page.
- ISR background revalidation ran inside the triggering visitor's async context (request scope, tracing spans, any `AsyncLocalStorage`). It now runs in the context the ISR handler was created in.
- `renderPage` accepts a function that creates the router, so the router is created inside the render's own scope; `createHandler` and zero's data endpoint use it.

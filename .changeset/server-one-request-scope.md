---
'@pyreon/server': minor
'@pyreon/zero': minor
'@pyreon/runtime-server': patch
'@pyreon/query': patch
---

Each server request now runs in ONE request scope, from its first middleware to the end of its response (#5012). Before, `createHandler` ran middleware (and with it every `@pyreon/zero` API route and server action) outside any request scope, so request-scoped state written there landed on the process-wide instance: an API route that wrote a visitor's data to a module-level `QueryClient` or a `defineStore` store handed it to the next visitor's API route, action or middleware, and the writer's own page render did not see what its middleware wrote.

The scope is opened before any user code runs by `@pyreon/server`'s `createHandler` (string and stream mode), by `@pyreon/zero`'s `createServer` at its outermost layer (so the middleware the ISR gate runs in front of the cache, API routes, server actions, the `/_pyreon/data` endpoint, server islands, OG images, the render and the response hooks share it; every deploy adapter calls this handler) and by `zero dev`. Middleware, API routes, actions, loaders and the render of one request share it; no two requests do. An ISR background revalidation gets its own scope, never its trigger's; a no-JS form action's re-render shares the action's. The scope ends when the response has been produced; a streamed page holds it until the stream has been sent, failed or been cancelled. Then the request's effects are disposed and its stores and caches released.

**Behaviour changes for existing apps**, and what to do:

- A `defineStore` store, `useCookie` / `useStorage`, a state-tree hook and a module-level `QueryClient` are per request in middleware, API routes and server actions too. State an app shared between requests on purpose through one of them (a request counter or an in-memory cache in a store written from an API route) is now per request: keep process-wide state in a module-level variable or `signal()`, and public query data in a client created with `new QueryClient({ shareAcrossRequests: true })`.
- What a middleware writes to a store is now part of that request's store state, which the page serializes for hydration (it used to go to the process-wide store, which no page serialized). Mark a store that holds a secret `defineStore(id, setup, { ssr: false })`, or keep the secret in `ctx.locals`.
- An `effect()` / `computed()` created in middleware, an API route or an action is owned by the request and disposed when it ends (it used to live for the life of the process). Create long-lived reactive state at module load, outside requests.
- Work a request starts and does not await (a timer, an unawaited promise, an API route body streamed after the handler returned) keeps running in its own request's scope after the request ended: it reads and writes that request's state, never another request's.
- `renderPage` called inside a server entry now renders in the request's scope instead of a fresh one, so it sees what the request's middleware provided. Called outside one (SSG, a test) it still opens a scope of its own per call.

Upgrade: manual — only for an app that shared state between requests through a store or a request-scoped query client from middleware, an API route or an action (see above).

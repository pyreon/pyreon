---
'@pyreon/query': minor
'@pyreon/create-zero': patch
'@pyreon/reactivity': patch
'@pyreon/cli': patch
'@pyreon/mcp': patch
---

**Security: a `QueryClient` is now request-scoped on the server, so one visitor's query data can no longer reach another (#4998).**

**What was unsafe.** A `QueryClient` created at module scope in an app the server renders (SSR, streaming, ISR, SSG). The `create-zero` scaffold and the docs both showed this. A server evaluates a module once for every request, so that client was one cache for every visitor, and the server does query work: `useQuery` runs its `queryFn` during the render, loaders call the client, and `dehydrate(client)` serialises the whole cache.

- **Rendered HTML**: a query whose key does not name the user (`['me']`) and whose `queryFn` authenticates on the server (a forwarded cookie or session) fetched one visitor's data, and a later request rendered it. A route loader calling `client.ensureQueryData(['me'])` returned it too.
- **Dehydrated state**: `dehydrate(moduleClient)` serialised every query in the cache, so the state embedded in one visitor's page could carry other visitors' queries **whatever their keys were**, and the browser hydrated them.
- **ISR**: a signed-in request is never cached, but its queries still filled the shared client. The next anonymous request for a public page rendered (or dehydrated) that data, and ISR cached the page and served it to every visitor until it revalidated.
- **SSG**: a page could carry data fetched for an earlier page of the same build.
- **Memory**: the cache grew for the life of the process.

**What upgrading changes.** `QueryClient`, `QueryCache` and `MutationCache` exported by `@pyreon/query` are now subclasses of TanStack's (`instanceof` still holds; same methods and options, plus `shareAcrossRequests` and `prefetchForEveryRequest` on the client). While a server request is active, every method call on the client runs on **that request's own client**, cleared when the request ends, whether it rendered, threw or was aborted. That client is built from yours without running your constructors again, and it **starts empty**: the same default options, query and mutation defaults (read through to yours), your subclass's overrides (they run on your own instance, so `#private` fields and fields you set at any time work; inside them `super.fetchQuery()` reaches the request's client), and caches with your `config` callbacks whose events reach your caches (their listeners, and a `notify` override). A request is its render, its route loaders and everything they await, identified by the request itself (exposed as `_requestOwner()` from `@pyreon/reactivity/internal`), not `typeof document`, so a server that registers DOM globals is covered.

- **Everything inside a request is isolated**: hooks, `useQueryClient()`, `useContext(QueryClientContext)`, `HydrationBoundary`, `QueryDevtools`, a loader calling the module client, and `dehydrate` / `hydrate`. An existing app whose client is constructed from `@pyreon/query` stops leaking in its renders and loaders by upgrading, in production too, with no code change.
- **Nothing written outside a request reaches a page.** An API route's `fetchQuery`, a server action's `setQueryData`, middleware's `prefetchQuery`, startup code, jobs: what they write to the module client is never rendered or dehydrated by a request.
- A loader and the render of one request share that request's cache, so `loader: () => client.ensureQueryData(q)` followed by `useQuery(q)` renders the data with one fetch.
- **New: `client.prefetchForEveryRequest(options)`**, the explicit way to give every request public data. It prefetches like `prefetchQuery` (in a browser that is all it does) and, on a server, keeps a seed apart from the cache ordinary calls write: each request that reads the query gets its own deep copy (`structuredClone`) with the original `dataUpdatedAt`, so `staleTime` applies, and without this call's `queryFn` or context (a refetch inside a request uses the request's own options). `removeQueries` / `clear` inside a request stay in effect for that request. Data that cannot be cloned is refused (the promise rejects). **Seeded data is shown to every visitor: never seed per-user data.**
- **Changed for custom servers:** TanStack's bare recipe (`prefetchQuery` outside any request, then `renderToString`) now renders the loading state, because the prefetch happened outside the request. Use `prefetchForEveryRequest` for public data, or run the prefetch, the render and `dehydrate` inside one `runWithRequestContext` from `@pyreon/runtime-server`. Dev mode warns when a request misses data the client holds that way.
- A client that deliberately caches only public data for everyone can still opt out entirely with `new QueryClient({ shareAcrossRequests: true })`.
- Outside a server request (a browser, a script, a test) the client behaves exactly as before.
- New: `defineQueryClient(create)`, a convenience that returns a getter for one lazily created client (the scaffold uses it).
- Size: the request-scoping code ships to browsers too (the package has no server-only entry): `@pyreon/query` grows from 4295 B to 6153 B gzipped.

**What is still not covered, and what to do.**

- **Code outside a request sharing data among itself.** API routes, server actions and middleware run before the render, outside a request (until #5012 lands), as do custom-server routes and jobs. There a module-level client is one cache shared by every such caller: a query one of them writes for one visitor is returned to the next caller that reads the same key there (pages never see it). Create a client per call there, or wrap the code in `runWithRequestContext` from `@pyreon/runtime-server`. Dev mode warns the first time each method is used this way on a client (configuration calls and `prefetchForEveryRequest` never warn).
- **A lost async context.** A callback that loses the request's `AsyncLocalStorage` context reads and writes the shared client. A callback registered by one request and called synchronously by another request's code (a listener on a module-level `EventEmitter`) runs in that other request's context and writes into **that** visitor's client.
- **Objects obtained from the client during a request** (a `QueryObserver`, a `getQueryCache()` result) belong to that request; kept at module scope and reused, they carry its data into later requests.
- **Subclass state you share yourself.** An override runs on your one instance, so a mutable object in one of its fields (a `Map` you write to) is shared by every request.
- **A client constructed with `QueryClient` from `@tanstack/query-core`** is not request-scoped. Hooks get a per-request copy of it (dev mode warns), but loaders and `dehydrate(client)` still share its cache. Import `QueryClient` from `@pyreon/query`. A cache subclass of `@tanstack/query-core`'s own `QueryCache` / `MutationCache` keeps only its `config` and `notify` override inside a request (dev mode warns); extend the classes from `@pyreon/query`.

If you cannot upgrade yet, create the client inside the root component, so every server render gets its own (`const client = new QueryClient()` in the component body, passed to `QueryClientProvider`), and never call a module-level client from a route loader or dehydrate it on the server.

The `create-zero` templates, the `pyreon add @pyreon/query` recipe and the query docs are updated.

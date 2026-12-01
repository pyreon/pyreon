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

**What upgrading changes.** `QueryClient` exported by `@pyreon/query` is now a subclass of TanStack's (`instanceof` still holds; it has the same methods and options, plus `shareAcrossRequests`). While a server request is active, every method call on it runs on **that request's own client**, cleared when the request ends, whether it rendered, threw or was aborted. That client is built from yours without running your constructors again: the same default options, query and mutation defaults (read through to yours), your `QueryClient` subclass (its overrides run on it; its own fields are copied by reference), and caches of the same class and `config` callbacks whose events reach the listeners you subscribed on your caches. It starts from the data your client already holds, put there outside any request (a startup prefetch); writes inside the request stay in it. A request is its render, its route loaders and everything they await, identified by the request itself (exposed as `_requestOwner()` from `@pyreon/reactivity/internal`), not `typeof document`, so a server that registers DOM globals is covered.

- This covers every way to reach the client: hooks, `useQueryClient()`, `useContext(QueryClientContext)`, `HydrationBoundary`, `QueryDevtools`, a loader calling the module client, and `dehydrate` / `hydrate`. An existing app whose client is constructed from `@pyreon/query` stops leaking in its renders and loaders by upgrading, in production too, with no code change (see below for what is not covered).
- A loader and the render of one request share that request's cache, so `loader: () => client.ensureQueryData(q)` followed by `useQuery(q)` renders the data with one fetch.
- Requests no longer reuse each other's cached data. That reuse was the leak. A client that deliberately caches only public data for everyone can opt out with `new QueryClient({ shareAcrossRequests: true })`.
- Outside a server request (a browser, a script, a test) the client behaves exactly as before.
- New: `defineQueryClient(create)`, a convenience that returns a getter for one lazily created client (the scaffold uses it).

**What is still not covered, and what to do.**

- **API routes, server actions and middleware** run before the render, outside a request, so there a module-level client is one cache shared by every caller, and every later request starts from what was written there. Create a client per call there, or wrap the code in `runWithRequestContext` from `@pyreon/runtime-server`. Dev mode warns once per client when it is used on the server outside a request (a legitimate startup prefetch of public data warns too; the message says when that is fine).
- **Your own server code** that prefetches into the client, calls a bare `renderToString` and then `dehydrate(client)` behaves as with TanStack: the render starts from the prefetched data and the dehydrated state carries it. Do this only with a client created for that one request or with data that is the same for every visitor; to prefetch per visitor into a shared client, run the sequence inside one `runWithRequestContext`.
- **A lost async context.** A callback that loses the request's `AsyncLocalStorage` context reads and writes the shared client. A callback registered by one request and called synchronously by another request's code (a listener on a module-level `EventEmitter`) runs in that other request's context and writes into **that** visitor's client.
- **Objects obtained from the client during a request** (a `QueryObserver`, a `getQueryCache()` result) belong to that request; kept at module scope and reused, they carry its data into later requests.
- **Subclass fields** are copied to each request's client by reference, so a mutable object in one (a `Map` you write to) is shared by every request.
- **A client constructed with `QueryClient` from `@tanstack/query-core`** is not request-scoped. Hooks get a per-request copy of it (dev mode warns), but loaders and `dehydrate(client)` still share its cache. Import `QueryClient` from `@pyreon/query`.

If you cannot upgrade yet, create the client inside the root component, so every server render gets its own (`const client = new QueryClient()` in the component body, passed to `QueryClientProvider`), and never call a module-level client from a route loader or dehydrate it on the server.

The `create-zero` templates, the `pyreon add @pyreon/query` recipe and the query docs are updated.

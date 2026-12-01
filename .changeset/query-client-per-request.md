---
'@pyreon/query': minor
'@pyreon/create-zero': patch
'@pyreon/reactivity': patch
'@pyreon/cli': patch
'@pyreon/mcp': patch
---

**Security: a `QueryClient` created at module scope no longer shares its cache between server requests (#4998).**

**What was unsafe.** A `QueryClient` created at module scope in an app the server renders. The `create-zero` scaffold and the docs both showed this. A server evaluates a module once for every request, and `useQuery` runs its `queryFn` during a server render, so that client was one cache for every visitor:

- **SSR and streaming**: a query whose key does not name the user (`['me']`) and whose `queryFn` authenticates on the server (a forwarded cookie or session) fetched one visitor's data, and the next request rendered it.
- **ISR**: a signed-in request is never cached, but its query still filled the shared client. The next anonymous request for a public page rendered that data, and ISR cached the page and served it to every visitor until it revalidated.
- **SSG**: a page could carry data fetched for an earlier page of the same build.
- **Memory**: the cache grew for the life of the process.

**What upgrading changes.** During a server render, `useQueryClient` (and so every hook and `HydrationBoundary`) gives each request after a client's first one **its own client derived from it**:

- the derived client has the same default options, query and mutation defaults, and cache callbacks, with empty caches;
- it is cleared when the request ends;
- this applies in production too, so an existing app stops leaking by upgrading;
- the request is identified by its server owner scope (exposed as `_requestOwner()` from `@pyreon/reactivity/internal`), not `typeof document`, so a server that registers DOM globals is covered.

This is a behaviour change for apps that shared a client: requests no longer reuse each other's cached data. That reuse was the leak.

**What to do.**

- Declare the client with the new `defineQueryClient(() => new QueryClient())` and provide `getQueryClient()`. It gives one client per app in the browser (however often a layout remounts) and one per request on the server. A route loader can warm it with `getQueryClient().ensureQueryData(…)`, and the render reads the same client.
- Dehydrate `useQueryClient()` inside the render, not a module-level client.
- A client that deliberately caches only public data for everyone can opt out with `<QueryClientProvider client={client} shareAcrossRequests>`.

**What is still not covered.**

- The first request that reads a module-level client still uses it directly.
- A loader that calls a module-level client directly still writes the shared cache. Dev mode warns about both, once per client.

The `create-zero` templates, the `pyreon add @pyreon/query` recipe and the query docs now use `defineQueryClient`.

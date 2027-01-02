---
title: "@pyreon/query — API Reference"
description: "TanStack Query adapter with signal-driven results + WebSocket subscriptions + SSE (useSSE)"
---

> **Generated** from `query`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [query](/docs/query).

Pyreon adapter for TanStack Query. Fine-grained signals per observer field (data, error, isFetching) so effects only re-run for the fields they read. Re-exports TanStack core (QueryClient, dehydrate/hydrate, etc.) so users import everything from `@pyreon/query`. Real-time hooks `useSubscription` (WebSocket, auto-reconnect, bidirectional) and `useSSE` (Server-Sent Events, read-only) share the QueryClient so cache invalidation from push updates is one line.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

wraps TanStack Query (a JS runtime cache), so the full client — QueryClient config, devtools — stays web; `useQuery`, `useInfiniteQuery`, `useMutation` and `useStream` lower to native runtimes

**What crosses natively:** PyreonQuery — `useQuery` (key + fetcher, loading/error/data/isFetching state; `refetch()` re-runs the same request, ignoring staleness, and a superseded response never overwrites a newer one); PyreonMutation — `useMutation<T>(ep.mutation())` or `useMutation({ mutationFn: (vars) => ep({ json: vars }) })` with `mutate` / `mutateAsync` / `reset` and data/error/status (the request is built at the call site from runtime values; the latest call owns the state; TanStack callback order; a 204 / empty answer from the endpoint is a success with no data, as `@pyreon/http`'s `.json()` resolves `undefined`; when the page has left, the request and the callbacks of the options go on, the state and the callbacks of one call do not; `auth.signOut()` ends a mutation in flight unless it has `perUser: false`; `ep.mutation({ invalidates: [listX, getX] })` lowers — each same-file GET target becomes a key root (`GET:` + its URL up to its first path param) that a successful mutation refetches — and `invalidates: [key, …]` on the `useMutation` options lowers too (each query key invalidated before the author's `onSuccess`, as on the web); `onMutate` / `retry` are named, not lowered); PyreonInfiniteQuery — `useInfiniteQuery<Page>` with a literal `queryKey`, a GET `fetch` of a URL that interpolates `pageParam`, a literal `initialPageParam` and `getNextPageParam: (last) => last.field` (read `data()` / `hasNextPage()` / `isFetchingNextPage()`, call `fetchNextPage()`; no fetch init, `getPreviousPageParam`, `maxPages` or shared cache); PyreonQueryCache — the process-wide cache is also the native query CLIENT: a query that registered its request is live until its view goes away, `invalidateQueries(root)` marks every key `root`, `root:…`, `root/…` or `root?…` stale (segment-safe) and refetches the live ones, `setQueryData(key, …)` is an optimistic write returning its rollback, `clear()` empties the cache and every query on screen without a request (a late answer writes nothing, a mutation whose page has left ends; a query comes back by its own `refetch()`, an infinite one by `fetchNextPage()`, or when its screen opens again), and `settleMutation` applies both on a mutation's outcome (used by `@pyreon/feature`'s CRUD mutations). `useQueryClient()` / `new QueryClient()` bind it: `client.invalidateQueries({ queryKey, exact })` (and the filterless form) lowers with the web's key semantics — a key is its parts colon-joined, a prefix match is `key` or `key:…`, `exact` is equality — and a part the join cannot hold (one containing `:`, an object / array / boolean / `null` part, a key starting with an HTTP method, which names `@pyreon/http` endpoint queries keyed natively by `METHOD:url`) or another filter is refused by name, as is every other client method but `clear()` (`setQueryData`, …); the web's wait for the refetches (an awaited invalidation, or one a `useMutation` option callback returns) is named where it applies. Errors: `q.error()?.message` reads the web's message — an endpoint query rejects with `@pyreon/http`'s `HttpError` (`[Pyreon] <METHOD> <url> — HTTP <status>`), and a 204 / empty answer fails it with TanStack's `<queryHash> data is undefined`, the hash emitted from the web key; PyreonStream — `useStream` over `openEventStream` / `openNdjsonStream` (SSE + NDJSON, reconnect with Last-Event-ID)

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Fine-grained signals per observer field (data, error, isFetching independent)
- Server-safe by default: `QueryClient` is request-scoped on a server — during a server request every method (hooks, loaders, `dehydrate`, context, devtools) runs on that request's own cache, cleared when the request ends (opt out for public data with `new QueryClient({ shareAcrossRequests: true })`). The scoping ships only in the default entry (Node, Bun, Deno, Vite SSR and Vitest with @pyreon/vite-plugin via the `pyreon-server` condition, `workerd` / `worker` / `edge-light`); browser bundles resolve the `browser` export condition, the same exports without it, and a process that has the browser build and the server renderer throws on every client use instead of sharing data
- Server-rendered data reaches the browser by itself: a page from Zero, `createHandler` or `renderPage` carries the data of the queries its components read, and the browser's `QueryClient` starts with it, `staleTime` counting from the server's fetch. Fail closed: only succeeded queries of a request-scoped client, on a page the visitor got whole. Per query `transfer: true | false`, per client `transferKey`
- Re-exports the full TanStack core surface: QueryCache/MutationCache, all four observers, dehydrate/hydrate, skipToken, focus/online/notify managers, matchQuery/matchMutation, replaceEqualDeep, etc.
- useQuery / useMutation / useInfiniteQuery / useQueries with signal-driven options
- Every result is a source for `<Async>` of `@pyreon/core`: loading, error, empty and data, with typed data that is never undefined
- usePrefetchQuery / usePrefetchInfiniteQuery — warm the cache in setup (no loading flash)
- queryOptions / infiniteQueryOptions / mutationOptions — declare a query or mutation once, typed; the tagged `queryKey` types `getQueryData` / `setQueryData`
- useMutationState — reactive read of the MutationCache (global in-flight mutation UI)
- HydrationBoundary — component that hydrates a server-dehydrated cache before children render
- useSubscription — reactive WebSocket with auto-reconnect and QueryClient cache integration
- useSSE — Server-Sent Events with QueryClient cache integration
- useIsFetching / useIsMutating — global count signals for spinners
- QueryErrorResetBoundary / useQueryErrorResetBoundary — start all failed queries again
- Offline persistence (`@pyreon/query/persist`): PersistQueryClientProvider + the framework-agnostic persist engine + sync/async storage persisters; queries defer their first fetch until restore completes (useIsRestoring)
- In-app devtools (`@pyreon/query/devtools`): QueryDevtools — the same TanStack panel React/Solid/Vue ship, as a thin shim; dev-only subpath, tree-shakes out of production
- resetScope('user') empties every QueryClient at sign-out, persisted cache included; `perUser: false` on a query keeps it

## Complete example

A full, end-to-end usage of the package:

```tsx
import {
  defineQueryClient,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useInfiniteQuery,
  useSubscription,
  useSSE,
} from '@pyreon/query'
import { Async } from '@pyreon/core'

// 1. Declare the client once. It is request-scoped on a server: during a
//    server request every call (hooks, loaders, dehydrate) runs on that
//    request's own cache. defineQueryClient is the lazy form of a module const.
const getQueryClient = defineQueryClient(() => new QueryClient())

const App = () => (
  <QueryClientProvider client={getQueryClient()}>
    <Content />
  </QueryClientProvider>
)

// 2. useQuery — `options` is a function so it can read Pyreon signals.
//    When the signal changes (e.g. a reactive queryKey), the observer
//    updates and refetches automatically.
const userId = signal(1)
const user = useQuery(() => ({
  queryKey: ['user', userId()],
  queryFn: () => fetch(`/api/users/${userId()}`).then((r) => r.json()),
}))
// user.data(), user.error(), user.isFetching() — each is its own signal,
// so a template that reads only isFetching won't re-run when data changes.

// 3. useMutation — reactive pending/success/error state + mutate/mutateAsync.
const create = useMutation({
  mutationFn: (input: CreatePostInput) =>
    fetch('/api/posts', { method: 'POST', body: JSON.stringify(input) }).then((r) => r.json()),
  onSuccess: () => client.invalidateQueries({ queryKey: ['posts'] }),
})
// <button onClick={() => create.mutate({ title: 'New' })}>Create</button>

// 4. useSubscription — reactive WebSocket with auto-reconnect. The
//    onMessage callback receives the QueryClient so push updates can
//    invalidate or directly patch cached queries.
const sub = useSubscription({
  url: 'wss://api.example.com/feed',
  onMessage: (event, queryClient) => {
    const payload = JSON.parse(event.data)
    if (payload.type === 'post-created') {
      queryClient.invalidateQueries({ queryKey: ['posts'] })
    }
  },
})
// sub.status() — 'connecting' | 'connected' | 'disconnected' | 'error' | 'failed'
// sub.send(data), sub.close(), sub.reconnect()

// 5. useSSE — same pattern as useSubscription but read-only (no send).
//    `parse` deserializes per message; `events` filters named event types.
const sse = useSSE({
  url: '/api/events',
  parse: JSON.parse,
  onMessage: (data, queryClient) => {
    if (data.type === 'order-updated') {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    }
  },
})
// sse.data() — last parsed message. sse.lastEventId() honours SSE `id` field.

// 6. <Async> from @pyreon/core shows the states of a query. The content gets
//    the data as an accessor and updates in place; an array shows several.
const profile = useQuery(() => ({
  queryKey: ['profile', userId()],
  queryFn: fetchProfile,
}))

<Async
  of={profile}
  pending={<Spinner />}
  error={(err) => <ErrorCard message={String(err)} retry={() => profile.refetch()} />}
>
  {(data) => <ProfileCard name={data().name} />}
</Async>

// 7. useInfiniteQuery — reactive pages + fetchNextPage / fetchPreviousPage.
const feed = useInfiniteQuery(() => ({
  queryKey: ['feed'],
  queryFn: ({ pageParam }) => fetchPage(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last) => last.nextCursor,
}))
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`QueryClientProvider`](#queryclientprovider-component) | component | Mounts a `QueryClient` at the root of the component tree via context so every descendant hook (`useQuery`,… |
| [`provideQueryClient`](#providequeryclient-function) | function | The function form of `<QueryClientProvider>`: called in the body of a component, it makes `client` the one every query… |
| [`QueryClient`](#queryclient-class) | class | TanStack's `QueryClient` (a subclass: `instanceof` the query-core class, same methods and options, plus… |
| [`HydrationBoundary`](#hydrationboundary-component) | component | Hydrates a server-dehydrated query cache into the nearest `QueryClient`, then renders its children — the ergonomic SSR… |
| [`useQuery`](#usequery-hook) | hook | Subscribe to a query with fine-grained reactive signals. |
| [`useMutation`](#usemutation-hook) | hook | Run a mutation (create / update / delete). |
| [`useMutationState`](#usemutationstate-hook) | hook | Reactively read state from the MutationCache across the whole app — e.g. |
| [`useInfiniteQuery`](#useinfinitequery-hook) | hook | Paginated / cursor-based query. |
| [`useQueries`](#usequeries-hook) | hook | Subscribe to multiple queries in parallel. |
| [`usePrefetchQuery`](#useprefetchquery-hook) | hook | Prefetch a query during component setup so its data is warm before a child's `useQuery` mounts. |
| [`usePrefetchInfiniteQuery`](#useprefetchinfinitequery-hook) | hook | Infinite-query variant of `usePrefetchQuery` — warms the first page of a paginated query into the cache during setup,… |
| [`queryOptions`](#queryoptions-function) | function | Declare a query once, typed, and reuse it in `useQuery`, `usePrefetchQuery` and the imperative `QueryClient` API. |
| [`useSubscription`](#usesubscription-hook) | hook | Reactive WebSocket with auto-reconnect and QueryClient cache integration. |
| [`useSSE`](#usesse-hook) | hook | Reactive Server-Sent Events hook with QueryClient cache integration. |
| [`useStream`](#usestream-hook) | hook | Any async-iterable stream as signals — typically `openEventStream` / `openNdjsonStream` from `@pyreon/http/stream`, so… |
| [`useIsFetching`](#useisfetching-hook) | hook | Global reactive count of currently-fetching queries. |
| [`useIsMutating`](#useismutating-hook) | hook | Global reactive count of currently-running mutations (optionally filtered by `MutationFilters`). |
| [`QueryErrorResetBoundary`](#queryerrorresetboundary-component) | component | Gives `useQueryErrorResetBoundary()` below it one `reset()` that loads every failed query of the client again: a page… |
| [`useQueryErrorResetBoundary`](#usequeryerrorresetboundary-hook) | hook | Returns `{ reset }`. |
| [`defineQueryClient`](#definequeryclient-function) | function | A convenience: returns a getter for ONE `QueryClient`, created by `create` on the first call. |
| [`useQueryClient`](#usequeryclient-hook) | hook | Access the nearest `QueryClient` from context. |
| [`PersistQueryClientProvider`](#persistqueryclientprovider-component) | component | Drop-in replacement for `<QueryClientProvider>` that ALSO restores the query cache from a persister on mount and keeps… |
| [`useIsRestoring`](#useisrestoring-hook) | hook | Reactive accessor — `true` while the persisted cache is being restored by `<PersistQueryClientProvider>`. |
| [`QueryDevtools`](#querydevtools-component) | component | In-app TanStack Query devtools panel — the SAME panel React / Solid / Vue users see, as a thin shim over… |
| [`Persistence subpath re-exports`](#persistence-subpath-re-exports-function) | function | The `@pyreon/query/persist` subpath exposes TanStack's framework-agnostic persist engine (`persistQueryClient` →… |
| [`TanStack core re-exports`](#tanstack-core-re-exports-function) | function | `@pyreon/query` re-exports the full framework-agnostic TanStack surface so consumers import every primitive from one… |
| [`QueryData`](#querydata-type) | type | The RESOLVED data type of a query result — `QueryData<typeof posts>` is `Post[]` for a `useQuery` result,… |
| [`QueryError`](#queryerror-type) | type | The ERROR type of a query result (the `TError` generic — TanStack's `DefaultError`, i.e. |

## API

### `QueryClientProvider` `component`

```ts
(props: { client: QueryClient; children: VNodeChild }) => VNode
```

Mounts a `QueryClient` at the root of the component tree via context so every descendant hook (`useQuery`, `useMutation`, `useSubscription`, `useSSE`, etc.) can reach it via `useQueryClient()`. Must wrap the app — omitting it causes a runtime throw on the first hook call. One provider per app; nested providers are not supported (the deepest one wins, silently shadowing the outer).

**Example**

```tsx
export const getQueryClient = defineQueryClient(() => new QueryClient())

export function layout() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <RouterView />
    </QueryClientProvider>
  )
}
```

**Common mistakes**

- Forgetting to wrap the app — every query/mutation hook throws "No QueryClient set" at runtime
- Providing a client constructed with `QueryClient` from `@tanstack/query-core` in an app the server renders — only `@pyreon/query`'s `QueryClient` is request-scoped. Hooks still get a per-request copy (dev warns), but loaders and `dehydrate(client)` read and write one cache shared by every request
- Creating the client with `new QueryClient()` in a layout body and expecting it to live for the app — a layout re-runs when its loader key changes, when its `errorComponent` replaces it, and under compat runtimes, dropping the cache each time. `defineQueryClient` keeps one per app in the browser
- Passing `shareAcrossRequests: true` to a client whose queries depend on the visitor (a cookie, a session, an auth header) — that re-opens the cross-user leak, and behind ISR a cached one
- Nesting providers expecting scoped caches — only one provider is supported; the deepest one wins silently

**See also:** `provideQueryClient` · `useQueryClient` · `QueryClient`

---

### `provideQueryClient` `function`

```ts
(client: QueryClient) => void
```

The function form of `<QueryClientProvider>`: called in the body of a component, it makes `client` the one every query hook below uses, and refetches on window focus and reconnect while the component is mounted. In source that is also compiled for iOS and Android use the component.

**Example**

```tsx
export function layout() {
  provideQueryClient(getQueryClient())

  return <RouterView />
}
```

**Common mistakes**

- Calling a query hook in the same component BEFORE `provideQueryClient()`: the hook does not find the client yet

**See also:** `QueryClientProvider` · `useQueryClient` · `defineQueryClient`

---

### `QueryClient` `class`

```ts
class QueryClient extends TanStackQueryClient { constructor(config?: QueryClientConfig & { shareAcrossRequests?: boolean; transferKey?: string | false }) }
```

TanStack's `QueryClient` (a subclass: `instanceof` the query-core class, same methods and options, plus `shareAcrossRequests`), request-scoped on a server. Outside a server request every call runs on the instance (its default caches are Pyreon's `QueryCache` / `MutationCache`, so `getQueryCache()` returns that class). While a server request is active (its render, its route loaders and everything they await, and under `createHandler` / Zero the handler scope its middleware, API route and server action run in; identified by the request's owner scope, not `typeof document`), every method runs on that request's own client, cleared when the request ends (rendered, thrown or aborted). That client is built from this one without re-running constructors and STARTS EMPTY: same default options, `setQueryDefaults` / `setMutationDefaults` read through, a subclass's overrides run on this instance (so `#private` fields work; inside them `super.x()` reaches the request's client), caches with the same `config` whose events reach this client's caches (listeners and `notify` overrides). `getQueryCache()` / `getMutationCache()` return the client's own Pyreon caches inside and outside a request (as in TanStack), and those route every call to the current request, so a cache kept at module scope or from a request is request-scoped; the `client` passed to a `queryFn` / `mutationFn` is this instance too; a plain query-core cache passed in is left untouched (each request gets a cache built from it; a reference to it used directly is not request-scoped, dev warns). What code outside a request (startup code, a background job, a custom server that opens no request scope) writes to this client is never rendered by a request, and `dehydrate` from `@pyreon/query` on a server outside a request returns an empty state. The page render is a scope of its own too: what a request's middleware, API route or action wrote is not in it (`ctx.locals` carries data to the page). Writes inside a request stay in it. Public data every request may read: memoise the `queryFn` (a module-level cache of the public value), or use a second client created with `shareAcrossRequests: true` for that data only. Defaults (`defaultOptions`, `setQueryDefaults`) are shared configuration: set outside a request they apply in every request (dev warns when they carry `initialData` / `placeholderData`); set inside one they stay in it. So one client at module scope can serve hooks, loaders (`client.query`), `dehydrate(client)`, `useContext(QueryClientContext)` and devtools without one visitor's data reaching another, and a loader and the render of one request share its cache. `shareAcrossRequests: true` opts the whole client out: every request reads and writes its one cache (public data only). A Pyreon cache cannot be shared by a request-scoped and a `shareAcrossRequests` client (the constructor throws). SERVER-RENDERED DATA: a page from Zero, `createHandler` or `renderPage` carries the data of each query a component read (`data()` / `result()`) once it had settled, and the client of the same `transferKey` (default: the app's one unnamed client) starts with it when it is constructed in the browser: no second fetch while it is fresh, `staleTime` counted from the server's fetch. Never sent: an errored, pending, invalidated or replaced query, anything on a page that is a 404, a redirect, refused by a guard or shows an error or timed-out fallback, any query of a `shareAcrossRequests` or plain TanStack client, a query with `transfer: false`, and a key or data JSON would change (dev names the field). Only a hook the browser calls too counts: not one in a `hydrate: 'never'` island, nor in the route or a layout of an islands-only page (`transfer: true` sends its query anyway). The key travels too: put no token or cookie value in one.

**Example**

```tsx
// src/lib/query-client.ts — one client for the app (defineQueryClient = a lazy module const)
export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)

// route loader: fills the cache THIS request's render reads. The page carries the data: return nothing
export const loader = async () => { await getQueryClient().query({ ...postsQuery, staleTime: 'static' }) }

// public data every request may read: a memoised queryFn (one network call per process)
let siteConfig: Promise<SiteConfig> | undefined
export const siteConfigQuery = { queryKey: ['site-config'], queryFn: () => (siteConfig ??= loadSiteConfig()) }

// or a whole client shared by every visitor, on purpose, for public data only
export const getCatalogClient = defineQueryClient(() => new QueryClient({ shareAcrossRequests: true }))
```

**Common mistakes**

- Importing `QueryClient` from `@tanstack/query-core` in a server-rendered app — that class is not request-scoped
- A server build or a server-rendering test suite that resolves the `browser` export condition (an esbuild `platform: 'browser'` Worker, Rollup `browser: true`, Jest jsdom) loads the browser build, which has no request scoping: once `@pyreon/runtime-server` is loaded every client, cache, hook and `dehydrate` throws `[Pyreon] @pyreon/query's browser build is running on a server`. Add the `pyreon-server` export condition there (esbuild `conditions`, Rollup `exportConditions`, Jest `customExportConditions`); `@pyreon/vite-plugin` sets it for SSR and test runs
- Using the client in startup code, a background job or a custom server that opens no request scope: there it is ONE cache shared by every such caller (a request never renders it, but what that code reads and sends is shared; dev warns once per method). Create a client per call there, or wrap the code in `runWithRequestContext` from `@pyreon/runtime-server`. Middleware, API routes and server actions under `createHandler` / Zero run in the request's own handler scope and are not affected
- `prefetchQuery` outside any request, then `renderToString`, expecting the render to show it (TanStack's bare custom-server recipe): it renders loading, because a request never renders what was written outside it (dev warns). Run prefetch + render + `dehydrate` inside one `runWithRequestContext`; for public data, memoise the `queryFn` or use a `shareAcrossRequests` client
- `dehydrate(client)` after `renderToString` returned (outside the request): on a server it returns an empty state (dev warns). Call it inside the same `runWithRequestContext` as the render
- Keeping a `QueryObserver` (or a `Query`) at module scope on a server — observers and queries are request objects: one created outside a request carries that code's data into any request that reads it (dev warns when one is used inside a request), and one rebound inside a request carries that request's data into the next. Create them inside the request; the hooks do
- Keeping an object a request handed out past that request (a `Query` from `cache.find`, a `Mutation`, an observer, the per-request copy of a plain query-core cache, `useQueryClient()` of a query-core client), including at the top level of a route module first loaded during a request — later requests reach what it wrote. Keep only the client and its Pyreon caches
- Putting data in shared defaults (`setQueryDefaults(key, { initialData })`, a default `queryFn` closing over a token) outside a request — every request gets it
- `shareAcrossRequests: true` on a client whose queries depend on the visitor — every later request renders and dehydrates them
- Returning a query's data from the loader that fetched it (`loader: () => client.query(q)`): the page then carries it twice, as loader data and as query data (dev warns). Await it and return nothing
- `await client.prefetchQuery(q)` in a loader: it hides a failed fetch, so the page renders its loading state with status 200 and ISR stores that for everyone. `await client.query({ ...q, staleTime: "static" })` throws: the server answers 500, and a navigation in the browser shows the route's `errorComponent`
- Two clients on one page without a `transferKey`: when both have data for the browser neither is sent (dev warns). Name one: `new QueryClient({ transferKey: 'admin' })`, or `transferKey: false`
- Mutating the value a memoised `queryFn` returns — every request reads that one object; treat it as read-only or return a copy
- Passing a cache from `@tanstack/query-core` and keeping a reference to it at module scope — the client builds a per-request cache from it, but the object itself is one cache for every request (dev warns at construction). Import `QueryCache` / `MutationCache` from `@pyreon/query`

**See also:** `QueryClientProvider` · `defineQueryClient` · `useQueryClient`

---

### `HydrationBoundary` `component`

```ts
(props: { state?: DehydratedState | null; options?: HydrateOptions; children: VNodeChild }) => VNodeChild
```

Hydrates a server-dehydrated query cache into the nearest `QueryClient`, then renders its children — the ergonomic SSR companion to the `dehydrate` / `hydrate` functions, for a document you build yourself around `renderToString` (a page from Zero, `createHandler` or `renderPage` carries its query data without it). The first `state` goes in synchronously, in component setup BEFORE children mount, so descendant `useQuery` calls resolve from the server-fetched cache (no loading flash, no refetch). When `state` changes (a route's loader ran again), the queries of the new one go in too, where their data is newer than the client's. Paused mutations go in once, with the first `state` that is not empty; those of later ones are left out, so that none is sent twice. Marked `nativeCompat` so the `useQueryClient()` lookup + `hydrate()` run in Pyreon's setup frame even under the `*-compat` jsx() runtimes.

**Example**

```tsx
// server: const state = dehydrate(queryClient)
// client:
<QueryClientProvider client={client}>
  <HydrationBoundary state={state}>
    <App />
  </HydrationBoundary>
</QueryClientProvider>
```

**Common mistakes**

- Hydrating into a different `QueryClient` than the one the children read — `HydrationBoundary` hydrates the nearest provider's client; ensure the same `QueryClientProvider` wraps both

**See also:** `QueryClientProvider` · `useQueryClient`

---

### `useQuery` `hook`

```ts
<TQueryFnData, TError, TData = TQueryFnData, TKey>(options: () => UseQueryOptions<TQueryFnData, TError, TData, TKey>) => UseQueryResult<TData, TError>
```

Subscribe to a query with fine-grained reactive signals. Generic order matches TanStack (`TQueryFnData` is what `queryFn` resolves to, `TData` what `select` produces), so `select: (posts) => posts.length` types `data()` as `number` with no cast. `options` is a FUNCTION (not an object) so it can read Pyreon signals — when a tracked signal inside changes (e.g. a reactive queryKey), the observer re-evaluates options and refetches automatically. Returns one independent `Signal<T>` per observer field (`data`, `error`, `status`, `isPending`, `isLoading`, `isFetching`, `isError`, `isSuccess`) so templates only re-run for the exact fields they read. `pending` is the same signal as `isPending`, under the name every Pyreon source has. Internally wraps TanStack's `QueryObserver` and subscribes via `onUnmount`-guarded effect — the observer unsubscribes when the component unmounts. `throwOnError: true` (or a function `(error, query) => boolean`) gives a failure to the nearest `ErrorBoundary` after the last retry, and the `reset` of the boundary loads the query again; without a boundary it goes to `setErrorHandler`.

**Example**

```tsx
const userId = signal(1)
const user = useQuery(() => ({
  queryKey: ['user', userId()],
  queryFn: () => fetch(`/api/users/${userId()}`).then((r) => r.json()),
}))
// user.data(), user.error(), user.isFetching() — each its own signal
```

**Common mistakes**

- Passing the options object directly instead of a function — loses reactive queryKey support; the observer never re-evaluates when signals change
- Reading `.data` / `.error` / `.isFetching` as plain values — they are `Signal<T>`, call them: `user.data()`, `user.isFetching()`
- Destructuring `const { data } = useQuery(...)` at setup and reading `data` later — captures the Signal reference once, which is fine, but storing `data()` at setup captures the initial VALUE and defeats reactivity
- Returning `user.data()` at the top of a component body instead of inside a reactive accessor — components run once; read signals inside `() => user.data()?.name` or effects
- Reading more on the server than the visitor may see (a direct database call, a service token) and hiding it in the component or with `select`: a server-rendered page sends what the `queryFn` RETURNED, once a component read `data()`. Check access in the `queryFn`, return only what the page needs, or say `transfer: false`
- Setting `throwOnError: true` where old data should stay on the page: a reload in the background that fails also shows the fallback of the boundary. Say `throwOnError: (_error, query) => query.state.data === undefined`
- Expecting refetch on `queryFn` closure changes alone — only signals read inside the options function trigger re-evaluation; a closure capture of a `let` variable does not

**See also:** `useQueryClient` · `useMutation` · `useQueries` · `Async`

---

### `useMutation` `hook`

```ts
<TData, TError, TVars, TCtx>(options: MutationObserverOptions<...>) => UseMutationResult<TData, TError, TVars, TCtx>
```

Run a mutation (create / update / delete). Returns reactive `pending` / `success` / `error` signals plus two firing modes: `mutate(vars)` (fire-and-forget — errors go to the `error` signal) and `mutateAsync(vars)` (returns a promise for try/catch). `reset()` returns state to idle. Unlike `useQuery`, options is a plain OBJECT (not a function) because mutations are imperative — there are no reactive queryKeys to re-evaluate, so the function-wrapper overhead would add no value. `onSuccess` / `onError` / `onSettled` callbacks fire synchronously after the mutation resolves, useful for cache invalidation (`client.invalidateQueries`). `throwOnError: true` also gives a failure to the nearest `ErrorBoundary`.

**Example**

```tsx
const create = useMutation({
  mutationFn: (input) => fetch('/api/posts', { method: 'POST', body: JSON.stringify(input) }).then(r => r.json()),
  onSuccess: () => client.invalidateQueries({ queryKey: ['posts'] }),
})
// <button onClick={() => create.mutate({ title: 'New' })}>Create</button>
```

**Common mistakes**

- `mutate()` swallows errors into the `error` signal — use `mutateAsync()` with try/catch if you need programmatic error handling
- Calling `mutate()` inside a `useQuery` `queryFn` — mutations are imperative user actions, not data-fetching side effects; this causes infinite loops if the mutation invalidates the query that spawned it
- Reading `mutation.data()` outside a reactive scope — same rule as `useQuery`: read inside `() => mutation.data()` or effects

**See also:** `useQuery` · `useIsMutating` · `useMutationState`

---

### `useMutationState` `hook`

```ts
<TResult>(options?: () => { filters?: MutationFilters; select?: (m: Mutation) => TResult }) => Signal<TResult[]>
```

Reactively read state from the MutationCache across the whole app — e.g. to render in-flight mutations globally (optimistic-UI lists, a "saving…" indicator that shows the variables of every pending mutation). Returns a `Signal<TResult[]>` that re-snapshots whenever a matching mutation is added / updated / removed. `options` is a function so reactive filters (signal-driven `status` / `mutationKey`) re-evaluate automatically; `select` maps each matched `Mutation` to a value (defaults to `mutation.state`). Distinct from `useMutation` (which drives ONE mutation) — this OBSERVES the cache without owning a mutation.

**Example**

```tsx
const pending = useMutationState(() => ({
  filters: { status: 'pending' },
  select: (m) => m.state.variables,
}))
// pending() — array of variables of every in-flight mutation
```

**Common mistakes**

- Passing options as an object instead of a function — loses reactive filter tracking; a signal-driven `status` filter won't re-evaluate
- Expecting it to TRIGGER mutations — it only READS the cache; use `useMutation` to run a mutation
- Reading `pending()` outside a reactive scope — it is a `Signal`, call it inside `() => pending()` or an effect

**See also:** `useMutation` · `useIsMutating`

---

### `useInfiniteQuery` `hook`

```ts
<TQueryFnData, TError>(options: () => InfiniteQueryObserverOptions<...>) => UseInfiniteQueryResult<TQueryFnData, TError>
```

Paginated / cursor-based query. Returns reactive `data` (wrapping `InfiniteData<T>` with `.pages` + `.pageParams`), `hasNextPage` / `hasPreviousPage` booleans, and `fetchNextPage` / `fetchPreviousPage` trigger functions. Options is a function (same reactive-tracking contract as `useQuery`). `getNextPageParam` / `getPreviousPageParam` drive cursor progression — return `undefined` to signal the end.

**Example**

```tsx
const feed = useInfiniteQuery(() => ({
  queryKey: ['feed'],
  queryFn: ({ pageParam }) => fetchPage(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last) => last.nextCursor,
}))
```

**Common mistakes**

- Forgetting `initialPageParam` — required by TanStack v5; omitting it throws at the first `queryFn` call
- Using `data().pages` without flattening — `pages` is an array of page results; most UIs want `data().pages.flat()` or `data().pages.flatMap(p => p.items)`

**See also:** `useQuery` · `Async`

---

### `useQueries` `hook`

```ts
<const T extends readonly UseQueriesInput[]>(queries: () => T) => UseQueriesResult<T>
```

Subscribe to multiple queries in parallel. Returns a signal of all results, one `QueryObserverResult` per input query; it fires when ANY of them updates. Options is a function so the query list can depend on signals (e.g. derive one query per item in a reactive array). The signal is also ONE source over all queries: `data()` is the array of their data, or undefined until every query has data; `pending()` and `error()` cover all of them, so `<Async of={results}>` shows the content once everything is there. While data is missing, `error()` is about the queries without data; after that it is about the last reloads, and undefined when nothing failed.

**Example**

```tsx
const results = useQueries(() =>
  userIds().map((id) => ({ queryKey: ['user', id], queryFn: () => fetchUser(id) })),
)
// results() is QueryObserverResult[] — one entry per input query

<Async of={results} pending="Loading…" error={(e) => <p>{String(e)}</p>}>
  {(users) => <For each={users} by={(u) => u.id}>{(u) => <UserCard user={u} />}</For>}
</Async>
```

**Common mistakes**

- Expecting per-query fine-grained signals — `useQueries` returns a single combined signal, not individual `UseQueryResult` objects. For independent per-query tracking, call `useQuery` N times
- Passing a static array instead of a function — loses reactive query-list tracking; if the list of IDs changes (e.g. `userIds()` is a signal), the queries won't re-evaluate. Always wrap: `useQueries(() => ids().map(...))`

**See also:** `useQuery` · `defineQueries` · `Async`

---

### `usePrefetchQuery` `hook`

```ts
<TData, TError, TKey>(options: () => FetchQueryOptions<...>) => void
```

Prefetch a query during component setup so its data is warm before a child's `useQuery` mounts. Fire-and-forget (returns nothing). Only prefetches when the key is NOT already in the cache, so it never re-fetches data the cache already has. Pair it with `useQuery` in a child to avoid a loading flash: the parent starts the request, and the child reads the same cache entry. `usePrefetchInfiniteQuery` is the paginated equivalent (requires `initialPageParam` + `getNextPageParam`).

**Example**

```tsx
// In a parent / layout component:
usePrefetchQuery(() => ({ queryKey: ['user', id], queryFn: fetchUser }))
// then a child's useQuery with the same key shares that request
```

**Common mistakes**

- Calling it inside a conditional/loop — like all hooks it must run unconditionally in component setup
- Expecting a return value — it is fire-and-forget; read the data via `useQuery` with the same key

**See also:** `usePrefetchInfiniteQuery` · `useQuery` · `useQueryClient`

---

### `usePrefetchInfiniteQuery` `hook`

```ts
<TQueryFnData, TError, TData, TKey, TPageParam>(options: () => FetchInfiniteQueryOptions<...>) => void
```

Infinite-query variant of `usePrefetchQuery` — warms the first page of a paginated query into the cache during setup, only when the key isn't already cached. Requires `initialPageParam` + `getNextPageParam` like `useInfiniteQuery`. Pair with `useInfiniteQuery` in a child.

**Example**

```tsx
usePrefetchInfiniteQuery(() => ({
  queryKey: ['feed'],
  queryFn: ({ pageParam }) => fetchPage(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last) => last.next,
}))
```

**See also:** `usePrefetchQuery` · `useInfiniteQuery`

---

### `queryOptions` `function`

```ts
<TQueryFnData, TError, TData, TQueryKey>(options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>) => UseQueryOptions<…> & { queryKey: DataTag<TQueryKey, TQueryFnData, TError> }
```

Declare a query once, typed, and reuse it in `useQuery`, `usePrefetchQuery` and the imperative `QueryClient` API. Returns `options` unchanged at runtime; the returned `queryKey` is tagged (TanStack `DataTag`) with the `queryFn` result and error types, so `client.getQueryData(opts.queryKey)` / `setQueryData` are typed without a hand-written generic. `infiniteQueryOptions` tags the key with `InfiniteData<TQueryFnData, TPageParam>`; `mutationOptions` is the same declare-once helper for `useMutation` (including `invalidates`).

**Example**

```tsx
const userQuery = (id: number) =>
  queryOptions({ queryKey: ['user', id], queryFn: () => fetchUser(id) })

const user = useQuery(() => userQuery(userId()))       // reactive: userId() is read in the accessor
const cached = client.getQueryData(userQuery(1).queryKey) // User | undefined — no generic needed

const feed = infiniteQueryOptions({
  queryKey: ['feed'],
  queryFn: ({ pageParam }) => fetchPage(pageParam),
  initialPageParam: 0,
  getNextPageParam: (last) => last.next,
})
const createPost = mutationOptions({ mutationFn: (p: NewPost) => api.create(p), invalidates: [['posts']] })
```

**Common mistakes**

- Passing the result straight to `useQuery(queryOptions(…))` — `useQuery` takes an options FUNCTION: `useQuery(() => queryOptions(…))` (or `useQuery(() => userQuery(id()))`)
- Building the options once OUTSIDE the accessor from a signal value (`const o = userQuery(id())`) — the key is then fixed; call the factory inside the accessor so the signal read stays reactive
- Expecting it to lower on a native target — the PMTC `useQuery` lowering reads an inline options object; write the object inline in native-shared code

**See also:** `useQuery` · `useInfiniteQuery` · `useMutation` · `useQueryClient`

---

### `useSubscription` `hook`

```ts
(options: UseSubscriptionOptions) => UseSubscriptionResult
```

Reactive WebSocket with auto-reconnect and QueryClient cache integration. `onMessage` receives the active `QueryClient` so push updates can invalidate or directly patch cached queries in a single line. Jittered exponential backoff on reconnect (default 1s doubling, capped at `maxReconnectDelayMs` = 30s, max 10 attempts — configurable via `reconnectDelayMs` / `maxReconnectDelayMs` / `maxReconnectAttempts`); when attempts run out `status()` is `'failed'`, and a browser `online` event starts over. `url` and `enabled` may be signals for reactive connection management — changing the URL closes the old socket and opens a new one. Returns `status` (signal), `send(data)`, `close()`, `reconnect()`.

**Example**

```tsx
const sub = useSubscription({
  url: 'wss://api.example.com/feed',
  onMessage: (event, client) => {
    if (JSON.parse(event.data).type === 'post-created') {
      client.invalidateQueries({ queryKey: ['posts'] })
    }
  },
})
// sub.status() — 'connecting' | 'connected' | 'disconnected' | 'error' | 'failed'
// sub.send(data), sub.close(), sub.reconnect()
```

**Common mistakes**

- `onMessage` runs on every frame the socket receives — debounce cache invalidations for high-frequency streams or you'll trigger N refetches per second
- Storing data in a parallel signal instead of using `queryClient.setQueryData` inside `onMessage` — defeats the QueryClient cache; use `setQueryData` to push updates into the same cache that `useQuery` reads
- Forgetting `enabled: false` on unmount-sensitive connections — the WebSocket stays open unless `enabled` is a signal that tracks component lifecycle or a reactive condition

**See also:** `useSSE` · `useQuery`

---

### `useSSE` `hook`

```ts
<T>(options: UseSSEOptions<T>) => UseSSEResult<T>
```

Reactive Server-Sent Events hook with QueryClient cache integration. Same pattern as `useSubscription` but read-only (no `send`). `parse` deserializes raw event data per message (e.g. `JSON.parse`); `events` filters named SSE event types (defaults to generic `message` events). Honours the SSE spec `id` field via `lastEventId()` so the browser includes `Last-Event-ID` on reconnect and the server can resume from the right offset. `onMessage` receives the `QueryClient` for cache invalidation. A `parse` failure surfaces on `error()` (the last good `data()` is kept); a throwing `onMessage` is reported in dev. Same capped, jittered backoff + `'failed'` status + `online` recovery as `useSubscription`.

**Example**

```tsx
const sse = useSSE({
  url: '/api/events',
  parse: JSON.parse,
  onMessage: (data, queryClient) => {
    if (data.type === 'order-updated') {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    }
  },
})
// sse.data() — last parsed message
// sse.status() — 'connecting' | 'connected' | 'disconnected' | 'error' | 'failed'
// sse.lastEventId(), sse.readyState(), sse.close(), sse.reconnect()
```

**Common mistakes**

- Passing `queryKey` (TanStack v4 pattern) instead of using `onMessage` for cache integration — Pyreon's `useSSE` does NOT auto-update query cache; use `queryClient.setQueryData` or `invalidateQueries` inside `onMessage`
- Omitting `parse` and expecting typed data — without `parse`, `data()` is `string` (raw event payload); pass `parse: JSON.parse` for auto-deserialization

**See also:** `useSubscription` · `useStream`

---

### `useStream` `hook`

```ts
<T>(source: (ctx: StreamSourceContext) => AsyncIterable<T> | undefined, options?: UseStreamOptions<T>) => UseStreamResult<T>
```

Any async-iterable stream as signals — typically `openEventStream` / `openNdjsonStream` from `@pyreon/http/stream`, so unlike `useSSE` (which wraps `EventSource`) the stream can be a POST with auth headers, validated per event, and mocked. `events()` (bounded by `maxEvents`, default 1000), `latest()`, `status()` (`idle` / `connecting` / `open` / `reconnecting` / `closed` / `error`), `error()`, `abort()`, `restart()`. The source runs TRACKED — and so does the first step of the iterable it returns, which is where the `connect` of `openEventStream` runs, so a prop or signal read inside `connect` (`params: { room: props.room }`, a `json` body) is an input too: a change re-opens the stream — the previous request is aborted and a generation guard drops its late events. Return `undefined` to hold it idle; unmount aborts. Pass `ctx.onStatus` through for the finer states. On iOS and Android the documented shape — `(ctx) => openEventStream((c) => endpoint({ …, signal: c.signal, headers: c.headers }), { signal: ctx.signal, onStatus: ctx.onStatus })` over a same-file `@pyreon/http` endpoint, typed `useStream<SseEvent<T>>` (or `openNdjsonStream` with `useStream<T>`) — lowers to the native `PyreonStream` runtime with the same parser, reconnect and `Last-Event-ID` semantics (device-proven on the iOS Simulator and the Android emulator); `enabled` (a boolean, an expression, or an accessor — part of the harness key, so a flip stops or re-opens the stream and `false` reads `idle`) and an inline `onEvent: (event) => …` lower too (on the main thread on both targets, as on the web), as does a RUNTIME `json` body (serialized per run into the same bytes as the web `JSON.stringify`, and keyed, so a new value re-opens the stream — the explicitly triggered POST stream is `enabled: () => sent()`); an `onEvent` that reads its second (QueryClient) argument stays web, and `parse` is ignored natively (each payload is decoded into the declared type instead).

**Example**

```tsx
import { openEventStream } from '@pyreon/http/stream'

const feed = useStream((ctx) =>
  openEventStream((c) => roomEvents({ params: { room: room() }, signal: c.signal, headers: c.headers }), {
    signal: ctx.signal,
    onStatus: ctx.onStatus,
  }),
)
// feed.events() / feed.latest() / feed.status() / feed.error()
```

**Common mistakes**

- Ignoring `ctx.signal` — without it an input change or unmount cannot cancel the old request, which keeps streaming into a dropped consumer.
- Setting `maxEvents: Infinity` on a long-lived feed — `events()` then grows for as long as the page is open; read `latest()` or fold events into your own state instead.
- Expecting an input change to revive a stream after `abort()` — an explicit abort sticks until `restart()`.

**See also:** `useSSE` · `useSubscription`

---

### `useIsFetching` `hook`

```ts
(filters?: QueryFilters) => Signal<number>
```

Global reactive count of currently-fetching queries. Pass `QueryFilters` to narrow by `queryKey` prefix, `stale` status, or `fetchStatus`. Pair with `useIsMutating` to drive a top-of-page progress bar that aggregates ALL in-flight data fetching without tracking individual queries. Returns `Signal<number>` — zero when idle.

**Example**

```tsx
const fetching = useIsFetching()
// <TopSpinner visible={() => fetching() > 0} />
```

**See also:** `useIsMutating`

---

### `useIsMutating` `hook`

```ts
(filters?: MutationFilters) => Signal<number>
```

Global reactive count of currently-running mutations (optionally filtered by `MutationFilters`). Same pattern as `useIsFetching` but for the mutation pipeline. Returns `Signal<number>` — zero when no mutations are in flight.

**Example**

```tsx
const mutating = useIsMutating()
// <Banner visible={() => mutating() > 0}>Saving…</Banner>
```

**See also:** `useIsFetching`

---

### `QueryErrorResetBoundary` `component`

```ts
(props: QueryErrorResetBoundaryProps) => VNode
```

Gives `useQueryErrorResetBoundary()` below it one `reset()` that loads every failed query of the client again: a page that shows several failed queries needs one "Try again" button, not one per query. Wrap the page in it and call `reset()` where the error is shown. Takes a normal child subtree (its `children` is `VNodeChild`, NOT a render prop).

**Example**

```tsx
const LoadFailed = () => {
  const { reset } = useQueryErrorResetBoundary()
  return <button onClick={reset}>Try again</button>
}

<QueryErrorResetBoundary>
  <Async of={[user, posts]} pending="Loading…" error={() => <LoadFailed />}>
    {(me, list) => <Profile user={me()} posts={list()} />}
  </Async>
</QueryErrorResetBoundary>
```

**See also:** `useQueryErrorResetBoundary` · `Async`

---

### `useQueryErrorResetBoundary` `hook`

```ts
() => { reset: () => void }
```

Returns `{ reset }`. `reset()` starts every query of the client again whose last request failed. It also works without a `QueryErrorResetBoundary` around it.

**Example**

```tsx
const { reset } = useQueryErrorResetBoundary()
<button onClick={() => reset()}>Load the failed parts again</button>
```

**See also:** `QueryErrorResetBoundary`

---

### `defineQueryClient` `function`

```ts
(create: () => QueryClient) => () => QueryClient
```

A convenience: returns a getter for ONE `QueryClient`, created by `create` on the first call. It is the lazy form of `export const queryClient = create()` — the client is request-scoped on a server like any `QueryClient` from this package (each request's loaders and render share that request's cache), and one per app in the browser however often a layout remounts. Dev warns if `create` returns a `@tanstack/query-core` client, which is not request-scoped.

**Example**

```tsx
// src/lib/query-client.ts
export const getQueryClient = defineQueryClient(
  () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
)

// layout:  <QueryClientProvider client={getQueryClient()}>…</QueryClientProvider>
// loader:  export const loader = async () => { await getQueryClient().query({ ...postsQuery, staleTime: 'static' }) }
// browser: the client starts with the data the page carries
```

**Common mistakes**

- Calling `create` (`new QueryClient()`) in a layout body instead — a layout re-runs when its loader key changes or its `errorComponent` replaces it, dropping the browser cache each time
- Expecting `dehydrate(getQueryClient())` after a bare `await renderToString(...)` returned to carry what the render fetched — that was the request's cache, cleared when it ended, and outside a request it returns an empty state. Dehydrate inside the render, or run the sequence inside one `runWithRequestContext`

**See also:** `QueryClientProvider` · `useQueryClient` · `HydrationBoundary`

---

### `useQueryClient` `hook`

```ts
() => QueryClient
```

Access the nearest `QueryClient` from context. Used to invalidate queries (`client.invalidateQueries`), prefetch data (`client.prefetchQuery`), read/write cache (`getQueryData` / `setQueryData`), or cancel queries. Throws "[Pyreon] No QueryClient set" if no `QueryClientProvider` is mounted above the call site. Returns the provided client — all TanStack methods work. A `QueryClient` from `@pyreon/query` resolves to this request's cache by itself during a server render, so `dehydrate(useQueryClient())` serializes exactly this request's queries. A plain `@tanstack/query-core` client is replaced during a server request by a per-request copy (dev warns).

**Example**

```tsx
const client = useQueryClient()
client.invalidateQueries({ queryKey: ['posts'] })
await client.prefetchQuery({ queryKey: ['user', 1], queryFn: fetchUser })
```

**Common mistakes**

- Calling `useQueryClient()` at module scope — hooks require an active component setup context; hoist into the component body or pass the client as a function parameter

**See also:** `QueryClientProvider`

---

### `PersistQueryClientProvider` `component`

```ts
(props: { client: QueryClient; persistOptions: Omit<PersistQueryClientOptions, "queryClient">; onSuccess?: () => unknown; onError?: () => unknown; children?: VNodeChild }) => VNodeChild
```

Drop-in replacement for `<QueryClientProvider>` that ALSO restores the query cache from a persister on mount and keeps it persisted on every change — the offline / reload-survival story. Provides both the `QueryClient` AND the reactive `isRestoring` flag, so descendant `useQuery` calls DEFER their first fetch until restoration completes (no redundant network request for data the cache is about to restore). Import from `@pyreon/query/persist`. Built on TanStack's framework-agnostic `persistQueryClient` engine; pair with `createSyncStoragePersister({ storage: localStorage })`.

**Example**

```tsx
import { PersistQueryClientProvider, createSyncStoragePersister } from '@pyreon/query/persist'

const persister = createSyncStoragePersister({ storage: localStorage })
<PersistQueryClientProvider client={client} persistOptions={{ persister }}>
  <App />
</PersistQueryClientProvider>
```

**Common mistakes**

- Using BOTH `<QueryClientProvider>` and `<PersistQueryClientProvider>` — the persist provider already provides the client; nest only one
- Expecting synchronous restore — restoration is async (even sync localStorage resolves on a microtask). Gate UI on `useIsRestoring()` during the window
- A heavy `staleTime: 0` default — restored queries immediately refetch on subscribe; set a `staleTime` so the restored cache is treated as fresh
- Expecting a mutation whose request was in flight to survive a reload without registering its function: a paused mutation is persisted as TanStack persists it, but an in-flight one only when its `mutationKey` resolves to a function registered with `client.setMutationDefaults(key, { mutationFn })` at module load (a keyed mutation left out gets a dev warning). Persisted ones stay in storage until they settle and are resumed once restoration settles
- Persisting secrets or files: mark a sign-in (any mutation whose variables are secrets) `meta: { persist: false }`, which keeps it out even while paused offline; a `File`, `Blob`, `Date`, `Map`, class instance, BigInt or cycle in the variables, or a `meta`/context that cannot be written, keeps the mutation out of storage with a dev warning (upload a file first and send its id)
- Assuming exactly-once delivery: a request the server received but whose response never reached a closing tab is sent again by the next page (at-least-once). Make the endpoint idempotent (a client-generated id in the variables). Two live tabs never both send one mutation (Web Locks; without them an in-flight mutation is not persisted). A FAILED mutation is settled and leaves storage; use `retry` for transient failures
- Treating `navigator.onLine` as proof of reachability — `onlineManager` follows the browser online/offline events, which only report "a network interface is up"; a captive portal or a dead backend still looks online, so the mutation is sent and fails normally (default `retry: 0` for mutations)

**See also:** `useIsRestoring` · `QueryClientProvider` · `HydrationBoundary`

---

### `useIsRestoring` `hook`

```ts
() => () => boolean
```

Reactive accessor — `true` while the persisted cache is being restored by `<PersistQueryClientProvider>`. Returns `() => false` when there is no persistence layer. Gate a splash / skeleton on it during the async restore window. Exported from both `@pyreon/query` and `@pyreon/query/persist`. `IsRestoringProvider` is the standalone provider for a custom restoration flow.

**Example**

```tsx
const isRestoring = useIsRestoring()
<Show when={() => !isRestoring()} fallback={<Splash />}>{() => <App />}</Show>
```

**Common mistakes**

- Reading it as a plain boolean — it returns an ACCESSOR; call it: `isRestoring()`

**See also:** `PersistQueryClientProvider`

---

### `QueryDevtools` `component`

```ts
(props: { client?: QueryClient; initialIsOpen?: boolean; buttonPosition?: DevtoolsButtonPosition; position?: DevtoolsPosition; errorTypes?: DevtoolsErrorType[]; shadowDOMTarget?: ShadowRoot }) => VNode
```

In-app TanStack Query devtools panel — the SAME panel React / Solid / Vue users see, as a thin shim over `@tanstack/query-devtools`'s framework-agnostic engine (on mount it instantiates the engine with the nearest `QueryClient` and mounts it into a host element; tears down on unmount). Import from the dev-only subpath `@pyreon/query/devtools` so it tree-shakes out of production. Render once under your provider. Config props are read once at mount.

**Example**

```tsx
import { QueryDevtools } from '@pyreon/query/devtools'

<QueryClientProvider client={client}>
  <App />
  {import.meta.env.DEV ? <QueryDevtools initialIsOpen={false} /> : null}
</QueryClientProvider>
```

**Common mistakes**

- Importing from `@pyreon/query` (main) — it lives at the `@pyreon/query/devtools` subpath so the heavy devtools engine stays out of the production bundle
- Rendering it unconditionally in production — gate on `import.meta.env.DEV` (or your bundler's dev flag) so it ships only in development

**See also:** `QueryClientProvider` · `useQueryClient`

---

### `Persistence subpath re-exports` `function`

```ts
import { persistQueryClient, persistQueryClientRestore, persistQueryClientSave, persistQueryClientSubscribe, shouldPersistMutation, removeOldestQuery, createSyncStoragePersister, createAsyncStoragePersister } from '@pyreon/query/persist'
```

The `@pyreon/query/persist` subpath exposes TanStack's framework-agnostic persist engine (`persistQueryClient` → `[unsubscribe, restorePromise]`, plus the `*Restore` / `*Save` / `*Subscribe` granular pieces and `removeOldestQuery`). The four `persistQueryClient*` functions keep TanStack's signatures but carry Pyreon's mutation contract (`shouldPersistMutation(mutation, client)`): everything TanStack persists (paused), plus an in-flight mutation whose `mutationKey` resolves to a registered `mutationFn`, never one marked `meta: { persist: false }` or one that cannot be stored; another tab takes it over only once its owner tab has closed (Web Locks, taken only by a page that persists a mutation; a mutation lock is released only after storage has dropped it); precedence is the explicit `dehydrateOptions.shouldDehydrateMutation`, then the client default, then this. The storage persisters also write at once when a mutation becomes owned, when it settles and on page hide. The storage persisters are TanStack's with that immediate write added (`createSyncStoragePersister` for localStorage/sessionStorage, `createAsyncStoragePersister` for IndexedDB / RN AsyncStorage / any Promise-returning store). Types (`Persister`, `PersistedClient`, `PersistQueryClientOptions`, …) re-export alongside. Use these for a custom persistence flow; most apps just use `<PersistQueryClientProvider>`.

**Example**

```tsx
import { persistQueryClient, createSyncStoragePersister } from '@pyreon/query/persist'

const persister = createSyncStoragePersister({ storage: localStorage })
const [unsubscribe, restored] = persistQueryClient({ queryClient: client, persister })
await restored // cache is now hydrated from storage
```

**See also:** `PersistQueryClientProvider` · `useIsRestoring`

---

### `TanStack core re-exports` `function`

```ts
import { QueryClient, QueryCache, MutationCache, QueryObserver, InfiniteQueryObserver, MutationObserver, QueriesObserver, dehydrate, hydrate, skipToken, keepPreviousData, hashKey, matchQuery, matchMutation, replaceEqualDeep, focusManager, onlineManager, notifyManager, isServer, isCancelledError, CancelledError, defaultShouldDehydrateQuery, defaultShouldDehydrateMutation } from '@pyreon/query'
```

`@pyreon/query` re-exports the full framework-agnostic TanStack surface so consumers import every primitive from one entry (all identity-equal except `QueryClient`, `QueryCache` and `MutationCache`, request-scoped subclasses — see the `QueryClient` entry; extend these cache classes, not the query-core ones, so the overrides of a cache subclass run per request — and `dehydrate`, which on a server outside any request returns an empty state for a request-scoped client, and is the query-core function everywhere else); all four observers (`QueryObserver` / `InfiniteQueryObserver` / `MutationObserver` / `QueriesObserver`) for advanced consumers driving query-core directly; `dehydrate` / `hydrate` (SSR serialization); `skipToken` (the v5 sentinel — `queryFn: skipToken` type-safely disables a query); `keepPreviousData`; the cache-key + structural-sharing utilities `hashKey` / `matchQuery` / `matchMutation` / `replaceEqualDeep`; the singleton managers `focusManager` / `onlineManager` / `notifyManager` (toggle focus/online refetch behaviour, batch notifications); `isServer`; `hashKey` / `isCancelledError` / `CancelledError`; and the `defaultShouldDehydrate*` predicates. Types (`QueryKey`, `QueryFilters`, `MutationFilters`, `Mutation`, `MutationState`, `QueryState`, `DehydratedState`, `HydrateOptions`, `InfiniteData`, `DefaultError`, `FetchQueryOptions`, `FetchInfiniteQueryOptions`, `InvalidateQueryFilters`, `InvalidateOptions`, `RefetchQueryFilters`, `RefetchOptions`; `QueryClientConfig` adds `shareAcrossRequests`) re-export alongside the runtime values.

**Example**

```tsx
// SSR dehydration round-trip (getQueryClient from defineQueryClient):
import { dehydrate, hydrate, skipToken } from '@pyreon/query'

// server, inside the request (loader / render):
await getQueryClient().query({ queryKey: ['users'], queryFn: fetchUsers, staleTime: 'static' })
const snapshot = dehydrate(getQueryClient())

// browser, before mount:
hydrate(getQueryClient(), snapshot)

// skipToken: type-safe conditional disabling
useQuery(() => ({ queryKey: ['user', id()], queryFn: id() ? fetchUser : skipToken }))
```

**See also:** `QueryClientProvider` · `useQueryClient` · `HydrationBoundary`

---

### `QueryData` `type`

```ts
type QueryData<R> // UseQueryResult<D> → D; infinite results → InfiniteData<D>
```

The RESOLVED data type of a query result — `QueryData<typeof posts>` is `Post[]` for a `useQuery` result, `InfiniteData<Page>` for infinite results. Never includes `undefined` (that's the loading-state artifact on the `data` SIGNAL, not part of the resolved shape). Unwraps the Pyreon ADAPTER's fine-grained result bags (UseQueryResult / UseInfiniteQueryResult) — for tagged query-KEY inference TanStack's own `InferDataFromTag` covers the upstream story and is deliberately not duplicated. Type-only, zero runtime bytes.

**Example**

```tsx
const posts = useQuery(() => ({ queryKey: ['posts'], queryFn: fetchPosts }))
type Posts = QueryData<typeof posts> // Post[]
function render(rows: QueryData<typeof posts>) { /* … */ }
```

**Common mistakes**

- `SignalValue<typeof posts.data>` gives `Post[] | undefined` — QueryData strips the loading-state `undefined` because you want the RESOLVED shape
- Passing options instead of the result — QueryData unwraps the RESULT object `useQuery` returns, not the options function
- Expecting page-array access on infinite data — the derived type is `InfiniteData<Page>` (`{ pages, pageParams }`), matching TanStack semantics

**See also:** `QueryError` · `useQuery` · `useInfiniteQuery`

---

### `QueryError` `type`

```ts
type QueryError<R> // UseQueryResult<D, E> → E
```

The ERROR type of a query result (the `TError` generic — TanStack's `DefaultError`, i.e. `Error`, unless narrowed at the hook). Type-only, zero runtime bytes.

**Example**

```tsx
type PostsError = QueryError<typeof posts> // Error
```

**Common mistakes**

- The error SIGNAL reads `E | undefined` — QueryError is the error type itself; handle `undefined` at the read site

**See also:** `QueryData` · `useQuery`

---

## Package-level notes

> **Options as a function:** `useQuery` / `useInfiniteQuery` / `useQueries` take options as a FUNCTION (not an object) so `queryKey` and other fields can read Pyreon signals. TanStack core uses an object; Pyreon wraps so changing a tracked signal re-runs the observer options and refetches automatically.

> **Signals all the way down:** `result.data`, `.error`, `.isFetching`, etc. are independent `Signal<T>` values — not plain properties. Call them (`user.data()`) to read, and each field-level read only subscribes to that field so templates re-render with maximum precision.

> **Real-time + cache:** `useSubscription` (WebSocket) and `useSSE` (Server-Sent Events) both hand their `onMessage` callback the active `QueryClient`. Invalidate or patch queries directly from push updates instead of duplicating server state in a parallel signal store.

> **Data without the undefined:** `query.data()` is undefined until the first load, and its type says so. Inside `<Async of={query}>` the content gets an accessor that always has data: `{(user) => <h1>{user().name}</h1>}`. There is no separate suspense hook.

> **Sign-out:** Query data belongs to the signed-in user: `resetScope('user')` (from `@pyreon/reactivity`) cancels the fetches, empties the cache of every client and what is persisted of it, and queries still on the page fetch again. Every mutation in flight ends for good: no callback runs, nothing is retried, and `mutateAsync()` rejects with an `AbortError`. That includes the one that signs out: end the session, reset and navigate inside its `mutationFn`, or mark it `perUser: false` when it navigates in `onSuccess`. Pass `perUser: false` to a query (or in `defaultOptions.queries`) for data every user shares, such as a price list. A client that was never given to a `<QueryClientProvider>` is not known here: clear it in a `registerReset()`.

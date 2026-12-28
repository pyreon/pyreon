# @pyreon/query

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Pyreon adapter for TanStack Query — reactive queries, infinite and parallel queries, mutations, subscriptions, SSE.

`@pyreon/query` wraps `@tanstack/query-core` with Pyreon's fine-grained signal model: every observer field (`data`, `error`, `isFetching`, …) is its own `Signal<T>`, so reading `query.data()` doesn't re-run when `isFetching` flips. Query options are passed as a **function** so reactive values (signal-driven query keys, params) trigger automatic refetches; mutation options are a plain object because mutations are imperative. Ships `useQuery` / `useMutation` / `useInfiniteQuery` / `useQueries`, `useSubscription` (WebSocket) + `useSSE` (Server-Sent Events) with QueryClient cache integration, and the full `@tanstack/query-core` re-export so consumers get one import surface.

## Install

```bash
bun add @pyreon/query @pyreon/core @pyreon/reactivity
# @tanstack/query-core is a hard dependency, installed automatically
```

## Quick start

```tsx
// @check
import { defineQueryClient, QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'

function UserProfile(props: { id: string }) {
  const query = useQuery(() => ({
    queryKey: ['user', props.id],
    queryFn: () => fetch(`/api/users/${props.id}`).then((r) => r.json()),
  }))

  return () => {
    if (query.isLoading()) return <p>Loading...</p>
    if (query.isError()) return <p>Error: {query.error()?.message}</p>
    return <h1>{query.data()?.name}</h1>
  }
}

// One client for the app. On the server it is request-scoped: during a request
// every call runs on that request's own cache, which starts empty: what code
// outside a request writes is never rendered by a request. For public data
// every request may read, memoise the `queryFn` or use a second client created
// with `shareAcrossRequests: true`. See "One client per request on the server" in the docs.
const getQueryClient = defineQueryClient(() => new QueryClient())

const App = () => {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <UserProfile id="1" />
    </QueryClientProvider>
  )
}
```

### How the server protection is delivered

The request scoping is server-only code, so it ships only where requests are served. `@pyreon/query`'s default entry installs it at load, with no extra import. Node, Bun, Deno, Cloudflare Workers (`workerd` / `worker`), Vercel Edge (`edge-light`), and Vite SSR and Vitest with `@pyreon/vite-plugin` (which set the `pyreon-server` condition, listed first) all resolve that entry. Client bundles resolve the `browser` export condition and get the same classes and hooks without it. If a process ends up with the browser build AND the server renderer (a bundler or test runner that resolved `browser` for server code), every client, cache, hook and `dehydrate` throws `[Pyreon] @pyreon/query's browser build is running on a server`, so nothing is shared. Add the `pyreon-server` export condition to that build (esbuild `conditions`, Rollup `exportConditions`, Jest `customExportConditions`).

## Performance vs `@tanstack/react-query`

Both adapters wrap the **same** `@tanstack/query-core` (pinned to one version tree-wide), so a head-to-head measures the **adapter** — not the query engine. On a data-**only** change (`setQueryData`, so `status` / `isFetching` / `error` don't move):

| Scenario | `@pyreon/query` | `@tanstack/react-query` |
| --- | --- | --- |
| **Cross-component** (one reads `status`, one `data`) → flip `data` | `data` re-runs, `status` skips (**1**) | 🤝 tie — tracked-props skips `status`, re-renders `data` (**1**) |
| **Intra-component** (one reads all 8 fields) → flip `data` | **0** component re-runs · **1** field-derivation | **1** whole-component re-render · **8** field-derivations + VDOM reconcile |
| **Data-flip → DOM** | ~1.6 µs (synchronous fine-grained patch) | ~6.3 µs (macrotask-batched render) — ~**4×** |
| **Mount a 1-query component** | ~11 µs | ~12 µs — 🤝 ~tied |

Honest read: react-query is **not** naive — its tracked-props make it field-aware _across_ components (the first row is a real tie). Pyreon's structural win is _within_ a component — a signal-granular update re-runs only the binding for the changed field, where react-query re-runs the whole component body. Mounting is comparable. Reproduce: `bun run --filter=@pyreon/query bench:react-query` (`NODE_ENV=production`, real react-dom@19, deterministic counts + process-isolated timing). Author-judged; the counts are exact and the ns ratios are the portable signal.

## Feature parity with the TanStack adapter family

`@pyreon/query` is feature-complete against `@tanstack/{react,solid,svelte}-query` and adds Pyreon-native extras:

| Capability | Status |
| --- | --- |
| Reactive query key (options-as-function) | ✅ — signal read in `options()` refetches automatically (no dependency array) |
| Fine-grained per-field signals | ✅ — the differentiator (see the benchmark above) |
| `useQuery` / `useMutation` / `useInfiniteQuery` / `useQueries` | ✅ |
| Loading, error and empty states with data that is never `undefined` (`<Async>` of `@pyreon/core`) | ✅ |
| `select`, `placeholderData`, `keepPreviousData`, `enabled`, `staleTime`, `retry`, … | ✅ — all `QueryObserverOptions` pass straight through to query-core |
| `queryOptions` / `infiniteQueryOptions` / `mutationOptions` (declare once; tagged `queryKey` types `getQueryData`) | ✅ |
| Optimistic updates (`onMutate` + `setQueryData`) | ✅ — inherited from query-core |
| Server-rendered data in the browser, without a second fetch | ✅ automatic with Zero / `createHandler` / `renderPage` (`transfer`, `transferKey`) |
| SSR dehydrate / hydrate (`dehydrate` / `hydrate` / `<HydrationBoundary>`) | ✅ for a document you build yourself |
| Persistence (`<PersistQueryClientProvider>` + `useIsRestoring`, `/persist` subpath) | ✅ |
| Devtools (`/devtools` subpath) | ✅ |
| `defineQueries` (named parallel queries → typed object) | ✅ Pyreon extra |
| `useSubscription` (WebSocket) + `useSSE` (Server-Sent Events) | ✅ Pyreon extra |

Persistence (`@pyreon/query/persist`) keeps everything TanStack persists (a paused mutation) and also keeps a mutation while its request is in flight when its `mutationKey` resolves to a function registered with `setMutationDefaults`, until it settles. Never one marked `meta: { persist: false }` (do that for secrets) or one whose variables do not survive JSON; a keyed mutation left out gets a dev warning. A tab takes over another tab's mutation only once that tab has closed (Web Locks, taken only by a page that persists a mutation), and delivery is at-least-once, so make mutation endpoints idempotent. Override with `dehydrateOptions.shouldDehydrateMutation`; the rule is `shouldPersistMutation(mutation, client)`.

Deliberate scope: `useSSE`'s `Last-Event-ID` cannot be set on the FIRST `EventSource` connection (a platform limitation) — pair with `useStorage` + the `initialLastEventId` option to resume across remounts (see the SSE section).

## `useQuery(() => options)`

Subscribe to a query with fine-grained signals. **Options are a function** — read signals inside and the observer reconfigures + refetches when they change.

```ts
const userId = signal(1)
const query = useQuery(() => ({
  queryKey: ['user', userId()],
  queryFn: () => fetchUser(userId()),
}))
// userId.set(2) → automatic refetch
```

Returns `UseQueryResult<TData, TError>`:

| Property      | Type                                            | Notes                                  |
| ------------- | ----------------------------------------------- | -------------------------------------- |
| `result`      | `Signal<QueryObserverResult>`                   | Full observer result (escape hatch)    |
| `data`        | `Signal<TData \| undefined>`                    |                                        |
| `error`       | `Signal<TError \| undefined>`                   |                                        |
| `status`      | `Signal<'pending' \| 'error' \| 'success'>`     |                                        |
| `isPending`   | `Signal<boolean>`                               | No data yet                            |
| `isLoading`   | `Signal<boolean>`                               | First fetch in progress                |
| `isFetching`  | `Signal<boolean>`                               | Any fetch (incl. background refetch)   |
| `isError`     | `Signal<boolean>`                               |                                        |
| `isSuccess`   | `Signal<boolean>`                               |                                        |
| `refetch()`   | `() => Promise<QueryObserverResult>`            | Manual refetch                         |

**Lazy signal allocation**: each property is materialized on first access via getter (`??=`), so a consumer that only reads `data` and `isLoading` doesn't allocate the other 7 signals. Same `Signal<T>` identity is preserved across repeat access.

**`throwOnError: true`** gives a failure to the nearest `<ErrorBoundary>`, after the last retry. Its `reset` loads the query again. A function `(error, query) => boolean` decides for each error. Without a boundary the error goes to `setErrorHandler`, and the component keeps its page. `useInfiniteQuery`, `useQueries` and `useMutation` have the option too.

## `useMutation(options)`

Mutations are imperative — options are a **plain object**, not a function.

```ts
const mutation = useMutation({
  mutationFn: (post: { title: string }) =>
    fetch('/api/posts', { method: 'POST', body: JSON.stringify(post) }).then((r) => r.json()),
  // Auto-invalidate queries on success (extension of TanStack's interface)
  invalidates: [['posts']],
  onSuccess: (data) => console.log('Created', data),
})

mutation.mutate({ title: 'Hello' })       // fire-and-forget, errors land in mutation.error()
await mutation.mutateAsync({ title: '!' }) // promise — use for try/catch
mutation.reset()                           // back to idle
```

`UseMutationResult` shape mirrors `UseQueryResult` plus `mutate` / `mutateAsync` / `reset`, with status `'idle' | 'pending' | 'success' | 'error'`.

### Sign-out

`resetScope('user')` (from `@pyreon/reactivity`) cancels the fetches, empties the cache of every client and what is persisted of it. It ends every mutation in flight for good: no callback runs, nothing is retried, and `mutateAsync()` rejects with an `AbortError`. That includes the one that signs out, so do everything in its `mutationFn`:

```tsx
const signOut = useMutation({
  mutationFn: async () => {
    await http.delete('/api/session')
    await resetScope('user')
    await router.replace('/login')
  },
})
```

A mutation that has to live on, because it navigates in `onSuccess` or its `mutateAsync()` is awaited, says so with `perUser: false`.

Data every user shares stays: `useQuery(() => ({ queryKey: ['prices'], queryFn, perUser: false }))`, or `perUser: false` in `defaultOptions.queries`.

## `useInfiniteQuery(() => options)`

Same shape as `useQuery`, with `data().pages`, `fetchNextPage()` and `hasNextPage()`.

## Loading, error and empty states

`<Async>` of `@pyreon/core` shows the states of a query. The content gets the data as an accessor that is never `undefined`, is built once and updates in place:

```tsx
import { Async, For } from '@pyreon/core'

interface User {
  id: number
  name: string
}

async function fetchUsers(): Promise<User[]> {
  const response = await fetch('/api/users')
  if (!response.ok) throw new Error(`The server answered with ${response.status}`)
  return response.json()
}

function UserList() {
  const users = useQuery(() => ({ queryKey: ['users'], queryFn: fetchUsers }))

  return (
    <Async
      of={users}
      pending={<p>Loading…</p>}
      error={() => (
        <p role="alert">
          The users could not be loaded. <button onClick={() => users.refetch()}>Try again</button>
        </p>
      )}
      empty={<p>No users yet.</p>}
    >
      {(rows) => (
        <ul>
          <For each={rows} by={(user) => user.id}>
            {(user) => <li>{user.name}</li>}
          </For>
        </ul>
      )}
    </Async>
  )
}
```

Always pass `error`: it is what the user sees when a request fails.

Several queries: `<Async of={[user, posts]}>{(me, list) => …}</Async>`. A list of queries: `<Async of={useQueries(…)}>`.

## `useQueries(() => options)`

Multiple parallel queries. Options as a function so the query array itself can be reactive.

```ts
const ids = signal([1, 2, 3])
const queries = useQueries(() =>
  ids().map((id) => ({ queryKey: ['user', id], queryFn: () => fetchUser(id) })),
)
// queries() is QueryObserverResult<User>[] — typed per entry from queryFn (or select)
```

A tuple of queries gives a tuple of typed results. `select` inside `useQueries` needs its parameter annotated (`select: (u: User) => u.name`).

## `defineQueries({ a, b, c })`

Named parallel queries returning a typed object instead of an array.

```ts
const queries = defineQueries({
  user: () => ({ queryKey: ['user'], queryFn: fetchUser }),
  posts: () => ({ queryKey: ['posts'], queryFn: fetchPosts }),
})
queries.user.data()
queries.posts.data()
```

## `queryOptions` / `infiniteQueryOptions` / `mutationOptions`

Declare a query or mutation once, typed, and reuse it in the hooks and in the imperative `QueryClient` API. At runtime each returns its argument unchanged; the returned `queryKey` is tagged with the data and error types (TanStack's `DataTag`), so `getQueryData` / `setQueryData` need no generic.

```ts
const userQuery = (id: number) =>
  queryOptions({ queryKey: ['user', id], queryFn: () => fetchUser(id) })

const user = useQuery(() => userQuery(userId())) // call the factory INSIDE the accessor to stay reactive
await client.prefetchQuery(userQuery(1))
client.getQueryData(userQuery(1).queryKey)        // User | undefined

const createPost = mutationOptions({ mutationFn: (p: NewPost) => api.create(p), invalidates: [['posts']] })
useMutation(createPost)
```

`useQuery` takes an options function, so pass `() => queryOptions(…)`, not the object itself. On a native target the PMTC `useQuery` lowering reads an inline options object; write it inline in native-shared code.

## `useSubscription(options)`

Reactive WebSocket with auto-reconnect. `onMessage` receives the active `QueryClient` so pushes can directly invalidate cache. Jittered exponential backoff (default 1s doubling, capped at `maxReconnectDelayMs` = 30s, max 10 attempts). When attempts run out `status()` becomes `'failed'`; a browser `online` event (or `reconnect()`) starts over. A throwing `onMessage` never drops the socket and is reported in dev. `url` and `enabled` may be signals.

```ts
const sub = useSubscription({
  url: 'wss://api.example.com/feed',
  onMessage: (event, client) => {
    const msg = JSON.parse(event.data)
    if (msg.type === 'post-created') {
      client.invalidateQueries({ queryKey: ['posts'] })
    }
  },
})
// sub.status() | sub.send(data) | sub.close() | sub.reconnect()
```

## `useSSE(options)`

Server-Sent Events — same shape as `useSubscription`, read-only. `parse` deserializes each event; `events` filters named event types. `lastEventId()` updates on every incoming `id` field. A `parse` failure surfaces on `error()` (keeping the last good `data()`); the same backoff, `'failed'` status and `online` recovery apply.

```ts
const sse = useSSE({
  url: '/api/events',
  parse: JSON.parse,
  onMessage: (data, queryClient) => {
    if (data.type === 'order-updated') {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    }
  },
})
```

**Resuming across remount**: `EventSource` cannot set `Last-Event-ID` on the FIRST connection. Keep the ID in `useStorage` and pass it in the URL, so the server reads it as a query param:

```ts
const lastId = useStorage('chat-last-id', '')

const sse = useSSE({
  // `peek()`, because a signal that the URL reads opens a new connection when it changes.
  url: () => `/api/events?lastId=${lastId.peek()}`,
  initialLastEventId: lastId.peek(),
})

effect(() => lastId.set(sse.lastEventId()))
```

`initialLastEventId` is read **once at mount** — subsequent changes are ignored. Use the reactive `url` (or `sse.reconnect()`) for runtime overrides.

## `useStream(source, options?)`

Any async-iterable stream as signals — `openEventStream` / `openNdjsonStream`
from `@pyreon/http/stream`, so unlike `useSSE` the stream can POST, send auth
headers and validate each event.

```ts
const feed = useStream((ctx) =>
  openEventStream((c) => roomEvents({ params: { room: room() }, signal: c.signal, headers: c.headers }), {
    signal: ctx.signal,
    onStatus: ctx.onStatus,
  }),
)
feed.events() // bounded by maxEvents (default 1000)
feed.latest()
feed.status() // 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' | 'error'
```

The source runs tracked: a signal it reads re-opens the stream (the old
request is aborted, its late events dropped). Return `undefined` to stay idle;
unmount aborts; `abort()` sticks until `restart()`.

## `useIsFetching(filters?)` / `useIsMutating(filters?)`

Global counters as reactive signals — useful for top-of-page spinners.

```ts
const fetching = useIsFetching() // Signal<number>
const mutating = useIsMutating({ mutationKey: ['posts'] })
```

## `QueryErrorResetBoundary` / `useQueryErrorResetBoundary()`

One button that loads all failed parts of a page again. `reset()` starts every query again whose last request failed.

```tsx
import { QueryErrorResetBoundary, useQueryErrorResetBoundary } from '@pyreon/query'

function RetryAll() {
  const { reset } = useQueryErrorResetBoundary()

  return (
    <button type="button" onClick={() => reset()}>
      Load the failed parts again
    </button>
  )
}

const page = (
  <QueryErrorResetBoundary>
    <Orders />
    <Messages />
    <RetryAll />
  </QueryErrorResetBoundary>
)
```

## `useQueryClient()`

Access the nearest `QueryClient`. Throws if no provider is mounted above the call site.

## SSR dehydration

A page from Zero, `createHandler` or `renderPage` carries the data of the queries its components read, and the browser's client starts with it. The recipe below is only for a document you build yourself around `renderToString`:

```ts
import { defineQueryClient, QueryClient, dehydrate, hydrate } from '@pyreon/query'

// Request-scoped on the server: the loader, the render and dehydrate of one
// request share that request's cache. One client per app in the browser.
export const getQueryClient = defineQueryClient(() => new QueryClient())

// Server, inside the request (a loader, then dehydrate during the render):
await getQueryClient().query({ queryKey: ['users'], queryFn: fetchUsers, staleTime: 'static' })
const dehydratedState = dehydrate(getQueryClient())

// Browser, before mount:
hydrate(getQueryClient(), dehydratedState)
```

## Re-exports from `@tanstack/query-core`

Everything from `@tanstack/query-core` is re-exported, so `@pyreon/query` is your single import.

**Runtime**: `QueryClient`, `QueryCache`, `MutationCache`, `dehydrate`, `hydrate`, `keepPreviousData`, `hashKey`, `isCancelledError`, `CancelledError`, `defaultShouldDehydrateQuery`, `defaultShouldDehydrateMutation`.

**Types**: `QueryKey`, `QueryFilters`, `MutationFilters`, `DehydratedState`, `FetchQueryOptions`, `InvalidateQueryFilters`, `InvalidateOptions`, `RefetchQueryFilters`, `RefetchOptions`, `QueryClientConfig`.

## Type helpers ("derive, don't annotate twice")

Type-only exports — unwrap the adapter's result shapes:

```ts
import type { QueryData, QueryError } from '@pyreon/query'

const posts = useQuery(() => ({ queryKey: ['posts'], queryFn: fetchPosts }))
type Posts = QueryData<typeof posts> // Post[] — no `undefined` (that's the data SIGNAL's loading artifact)
type PostsError = QueryError<typeof posts> // Error (DefaultError unless narrowed)
```

Covers `useQuery` and `useInfiniteQuery` results (infinite results derive `InfiniteData<Page>`). Tagged query-KEY inference is TanStack's own `InferDataFromTag` — deliberately not duplicated.

## Gotchas

- **`useQuery` / `useInfiniteQuery` / `useQueries` take options as a FUNCTION**, not an object. Reading signals inside is the mechanism for reactive refetches. Caught by the lint rule + MCP detector `pyreon/query-options-as-function` (auto-fixable). `useMutation` is the exception — plain object.
- **Fields are independently subscribable** — `query.data()` does NOT re-run when `query.isFetching` flips, and vice versa. Read only what you need.
- **`mutate()` swallows errors** into the `error` signal. Use `mutateAsync()` if you need try/catch.
- **Read the accessor of `<Async>` inside the JSX**: `{(rows) => <p>{rows().length}</p>}` updates one text, while a read outside the JSX builds the content anew on every new value.
- **`useSubscription` `onMessage` runs on every WebSocket frame** — debounce cache invalidations for high-frequency streams.
- **`useSSE.parse` is required for typed data** — without it, `data()` is the raw `string` event payload.
- **`useSSE.initialLastEventId` is read once at mount** — runtime changes need the reactive `url` (or `reconnect()`).
- **Observer subscriptions auto-clean on unmount** via `onUnmount` — no manual disposal needed.

## Documentation

Full docs: [pyreon.dev/docs/query](https://pyreon.dev/docs/query) (or `docs/src/content/docs/query.md` in this repo).

## Native (iOS / Android)

`useQuery` (a keyed cache with stale-while-revalidate over `PyreonQuery`), `useStream` (SSE / NDJSON over `PyreonStream`), `new QueryClient()` and the transparent `<QueryClientProvider>` lower to SwiftUI and Compose. The lowering ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`; a request that names an `@pyreon/http` endpoint is resolved by that package's plugin. `--no-plugins` builds treat the package like any unclaimed library (a "no native lowering" warning).

Natively the process-wide `PyreonQueryCache` is the query client: a query that registered its request is live until its view goes away, `invalidateQueries(root)` marks every key `root` or `root:…` stale and refetches the live ones, `setQueryData` writes optimistically and returns the rollback, and `clear()` empties the cache and every query on screen without a request. `@pyreon/feature`'s CRUD mutations settle through it, so a successful save refreshes the feature's lists and records as on the web.

`useQueryClient()` binds it in shared code: `qc.invalidateQueries({ queryKey: ['users'] })` (with `exact`, or with no filter) and `useMutation({ invalidates: [['users']] })` lower onto it. A native key is the web key's parts joined with `:`, so a key part the join cannot hold faithfully (a string containing `:`, an object / array / boolean / `null` part, an `@pyreon/http` endpoint key starting with an HTTP method), another filter, and every other client method but `clear()` are refused with a warning naming them. An endpoint query's error reads `@pyreon/http`'s `HttpError` message, and a `204` fails it with TanStack's `<queryHash> data is undefined`, as on the web.

## License

MIT

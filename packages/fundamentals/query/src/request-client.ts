import { isServer } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { MutationCache, QueryCache, QueryClient } from '@tanstack/query-core'

// ─── One QueryClient per server request (#4998) ─────────────────────────────
// A `QueryClient` created at module scope is evaluated once per PROCESS, so on
// a server it is one cache for every request: `useQuery` subscribes during
// setup, TanStack fetches on subscribe, and what one request fetched is what
// the next request renders — a cross-user leak, and under ISR a cached one.
//
// "Which request is this?" is answered exactly: a server request has its own
// owner scope (`_requestOwner()`), which exists only while the server renders
// or runs loaders for that request and is null in a browser. It does NOT read
// `typeof document`, so a server that registers DOM globals is still covered.
//
// A client is used as-is by the first request that reads it. Any OTHER request
// gets its own client derived from it (same default options, query and
// mutation defaults, cache callbacks; empty caches), held for that request
// only and cleared when the request ends. Every map is weak — keyed by the
// client or by the request scope — so nothing outlives either.

/** Clients a provider marked `shareAcrossRequests` (public data, shared on purpose). */
const _sharedClients = new WeakSet<QueryClient>()

/** A small id per request scope, so a client can remember its first request without retaining it. */
const _requestIds = new WeakMap<object, number>()
let _nextRequestId = 0

/** The id of the first request that read each client. */
const _firstRequest = new WeakMap<QueryClient, number>()

/** Per request: the client it uses in place of each shared one. */
const _isolated = new WeakMap<object, Map<QueryClient, QueryClient>>()

/** Dev only: clients already warned about (once per client, not once per request). */
const _devWarned: WeakSet<QueryClient> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

/** Dev only: clients already warned about for a direct write from another request. */
const _devWarnedDirect: WeakSet<QueryClient> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

function requestId(request: object): number {
  let id = _requestIds.get(request)
  if (id === undefined) {
    id = ++_nextRequestId
    _requestIds.set(request, id)
  }

  return id
}

/** @internal `<QueryClientProvider shareAcrossRequests>`: opt a client out of per-request isolation. */
export function _shareAcrossRequests(client: QueryClient): void {
  _sharedClients.add(client)
}

/**
 * A fresh client configured like `base`. `setQueryDefaults` /
 * `setMutationDefaults` registrations live in private fields, so the derived
 * client reads them through `base` (its own registrations, made during the
 * request, win). Cache-level callbacks (`new QueryCache({ onError })`) carry
 * over through each cache's public `config`.
 */
function deriveRequestClient(base: QueryClient): QueryClient {
  const derived = new QueryClient({
    defaultOptions: base.getDefaultOptions(),
    queryCache: new QueryCache(base.getQueryCache().config),
    mutationCache: new MutationCache(base.getMutationCache().config),
  })
  const ownQuery = derived.getQueryDefaults.bind(derived)
  const ownMutation = derived.getMutationDefaults.bind(derived)
  derived.getQueryDefaults = (key) => ({ ...base.getQueryDefaults(key), ...ownQuery(key) })
  derived.getMutationDefaults = (key) => ({ ...base.getMutationDefaults(key), ...ownMutation(key) })

  return derived
}

function devWarnShared(client: QueryClient): void {
  if (process.env.NODE_ENV !== 'production') {
    if (_devWarned!.has(client)) return
    _devWarned!.add(client)
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] One QueryClient was used by two different server requests — it was created at module scope, ' +
        'which a server evaluates once per process. Each request now renders into its own client derived from it, ' +
        'so no request sees another’s data, but the shared client still holds the first request’s queries and ' +
        'gets nothing from the others. Create it per request instead: ' +
        '`export const getQueryClient = defineQueryClient(() => new QueryClient())` and ' +
        '`<QueryClientProvider client={getQueryClient()}>` (one client per request on the server, one per app in ' +
        'the browser). If the client deliberately caches only public data for everyone, mark it ' +
        '`<QueryClientProvider client={client} shareAcrossRequests>`.',
    )
  }
}

/**
 * Dev only: a client's first sight in a request. Watch its cache — a write
 * that happens later under a DIFFERENT request cannot come from a render (those
 * are isolated), so it is a loader or other code calling the module client
 * directly, which still writes the shared cache.
 */
function devWatchDirectWrites(client: QueryClient, first: number): void {
  if (process.env.NODE_ENV !== 'production') {
    client.getQueryCache().subscribe((event) => {
      if (event.type !== 'added' && event.type !== 'updated') return
      const request = _requestOwner()
      if (request === null || requestId(request) === first || _devWarnedDirect!.has(client)) return
      _devWarnedDirect!.add(client)
      // oxlint-disable-next-line no-console
      console.warn(
        '[Pyreon] A module-level QueryClient was written during a server request outside a component (a route ' +
          'loader or other code calling it directly). That write goes to the cache every request shares. Use a ' +
          'per-request client: `export const getQueryClient = defineQueryClient(() => new QueryClient())`, then ' +
          '`getQueryClient().ensureQueryData(…)` in the loader and `<QueryClientProvider client={getQueryClient()}>` ' +
          'in the layout — both resolve to the same client for one request.',
      )
    })
  }
}

/**
 * @internal The client the current server request uses for `client`: `client`
 * itself in a browser, outside a request, for a client marked
 * `shareAcrossRequests`, and in the first request that reads it; otherwise this
 * request's own client derived from it.
 */
export function _requestClient(client: QueryClient): QueryClient {
  const request = _requestOwner()
  if (request === null || _sharedClients.has(client)) return client
  const id = requestId(request)
  const first = _firstRequest.get(client)
  if (first === undefined) {
    _firstRequest.set(client, id)
    if (process.env.NODE_ENV !== 'production') devWatchDirectWrites(client, id)

    return client
  }
  if (first === id) return client
  if (process.env.NODE_ENV !== 'production') devWarnShared(client)
  let perRequest = _isolated.get(request)
  if (perRequest === undefined) {
    const map = new Map<QueryClient, QueryClient>()
    perRequest = map
    _isolated.set(request, map)
    // Request over: drop the derived clients' queries, gc timers and observers.
    request.add(() => {
      for (const derived of map.values()) derived.clear()
      map.clear()
    })
  }
  let derived = perRequest.get(client)
  if (derived === undefined) {
    derived = deriveRequestClient(client)
    perRequest.set(client, derived)
  }

  return derived
}

/**
 * Declare how the app's `QueryClient` is made, and get back a getter that
 * returns the right one wherever it is called: one client per app in the
 * browser (however often the layout remounts), and one client per request on
 * the server — the same one in that request's route loaders and in its render,
 * cleared when the request ends. Outside a request on a server (a script, a
 * test) every call gets a fresh client.
 *
 * @example
 * export const getQueryClient = defineQueryClient(
 *   () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
 * )
 * // layout:  <QueryClientProvider client={getQueryClient()}>…</QueryClientProvider>
 * // loader:  loader: () => getQueryClient().ensureQueryData(postsQuery)
 */
export function defineQueryClient(create: () => QueryClient): () => QueryClient {
  let browserClient: QueryClient | undefined
  const perRequest = new WeakMap<object, QueryClient>()

  return () => {
    const request = _requestOwner()
    if (request === null) {
      if (isServer) return create()
      browserClient ??= create()

      return browserClient
    }
    let client = perRequest.get(request)
    if (client === undefined) {
      const created = create()
      client = created
      perRequest.set(request, created)
      // This request owns it: `useQueryClient` uses it as-is.
      _firstRequest.set(created, requestId(request))
      request.add(() => created.clear())
    }

    return client
  }
}

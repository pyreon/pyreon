import type { Signal } from '@pyreon/reactivity'
import {
  _consumeTransfer,
  _hasRequestOwnerReader,
  _holds,
  _holdsInstance,
  _onRequestOwnerReader,
} from '@pyreon/reactivity/internal'
import type {
  DefaultError,
  DefaultOptions,
  DehydratedState,
  DehydrateOptions,
  EnsureInfiniteQueryDataOptions,
  EnsureQueryDataOptions,
  FetchInfiniteQueryOptions,
  FetchQueryOptions,
  InfiniteData,
  InfiniteQueryExecuteOptions,
  MutationCacheConfig,
  OmitKeyof,
  QueryCacheConfig,
  QueryClientConfig as CoreQueryClientConfig,
  QueryExecuteOptions,
  QueryKey,
  QueryObserverOptions,
} from '@tanstack/query-core'
import {
  dehydrate as coreDehydrate,
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
} from '@tanstack/query-core'
import type { TransferOption } from './transfer-option'

// `perUser` on every query and mutation: in a hook, a client's methods,
// `defaultOptions` and `setQueryDefaults` / `setMutationDefaults`. Type
// parameters must repeat TanStack's word for word.
declare module '@tanstack/query-core' {
  interface QueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  > {
    /**
     * Whether the data belongs to the signed-in user. Default `true`:
     * `resetScope('user')` (from `@pyreon/reactivity`) drops it at sign-out,
     * and a request that is still on its way. Set `false` for data every user
     * of the browser shares, such as a public price list.
     */
    perUser?: boolean | undefined
  }

  interface MutationOptions<TData = unknown, TError = DefaultError, TVariables = void, TOnMutateResult = unknown> {
    /**
     * Whether the mutation belongs to the signed-in user. Default `true`:
     * `resetScope('user')` (from `@pyreon/reactivity`) ends it at sign-out. No
     * callback runs, nothing is retried, and whoever awaits it gets an
     * `AbortError`. Set `false` for one that must live on, such as a sign-out
     * that navigates in `onSuccess`.
     */
    perUser?: boolean | undefined
  }
}

// ─── The classes both entries share ─────────────────────────────────────────
// `QueryClient`, `QueryCache` and `MutationCache` are defined here, once, and
// both package entries export these same objects, so `instanceof` and class
// identity hold even if one process loads both.
//
// - The default entry (`.` under `pyreon-server`, `workerd`, `worker`,
//   `edge-light`, `deno` and `import`; Node and Bun never match `browser`)
//   also installs the server request scoping (`./request-client`): it wraps
//   these prototypes and sets `_scoping`.
// - The browser entry (`.` under the `browser` condition) is this module
//   without the install, so a browser bundle carries none of the request
//   scoping. No request is ever active in a browser.
//
// Backstop, decided per PROCESS, not per call site: the browser build in a
// process that serves requests (a request-owner reader is installed, i.e.
// `@pyreon/runtime-server` is loaded) while the scoping is not installed would
// share every module-level client between visitors. In that state:
// - every method of `QueryClient`, `QueryCache` and `MutationCache` (each one
//   TanStack defines, so also what a plain TanStack cache given to a client is
//   reached through), the hooks, `useQueryClient`, `dehydrate`, a
//   `defineQueryClient` getter and the constructor throw the `[Pyreon]` error,
//   inside and outside a request;
// - the method wrappers are installed only when it happens (`_poison`, run by
//   `_onRequestOwnerReader` at load or when the renderer loads later), so a
//   browser, where no reader is ever installed, runs TanStack's methods
//   unwrapped.
// The state is checked on every call, never latched: if the default entry
// installs the scoping later in the same process (a module runner that
// evaluates this shared chunk before the default entry's body, or an app that
// loads both entries), the wrappers are removed and everything works,
// request-scoped. That is also why no error is raised at the moment the
// reader appears: in a module runner (Vite dev SSR, vitest) the default
// entry's install can come after the reader with I/O in between, so a timed
// startup report would fire on a correctly configured server.

/** TanStack's `DefaultOptions`; `queries` also takes `transfer`. */
export type QueryClientDefaultOptions = DefaultOptions & { queries?: TransferOption | undefined }

/** Options for {@link QueryClient}: TanStack's, plus the server opt-out. */
export interface QueryClientConfig extends CoreQueryClientConfig {
  defaultOptions?: QueryClientDefaultOptions
  /**
   * Server only. Let every server request read and write this one client's
   * cache. Only for a client that caches data that is the same for every
   * visitor (public content): whatever any request or any code outside a
   * request puts in it, every later request renders and dehydrates. No effect
   * in a browser. Give it its own caches: a Pyreon cache cannot be shared with
   * a request-scoped client.
   */
  shareAcrossRequests?: boolean | undefined
  /**
   * Which data of a server-rendered page this client gets. A page sends the
   * query data its components rendered, and in the browser the client starts
   * with it. Needed only when an app has more than one client: give each its
   * own name, the same one on both sides. `false`: this client neither sends nor receives. Default: the
   * app's one unnamed client.
   */
  transferKey?: string | false | undefined
}

type AnyCache = CoreQueryCache | CoreMutationCache

/** @internal What the server entry installs (see `./request-client`). */
export interface RequestScoping {
  /** The client a hook drives its observer with (see {@link _hookClient}). */
  hookClient(client: CoreQueryClient): CoreQueryClient
  /** The client `useQueryClient` returns (see {@link _requestClient}). */
  requestClient(client: CoreQueryClient): CoreQueryClient
  /** {@link dehydrate}, request-aware. */
  dehydrate(client: CoreQueryClient, options: DehydrateOptions): DehydratedState
  /** A cache given to a client: the scoping rule (see `./request-client`). */
  claim(cache: AnyCache, shared: boolean): void
  /** How a hook ends on a server (see {@link _endHook}). */
  endHook(client: CoreQueryClient, end: () => void, observer: object | undefined): boolean
  /** A hook made `observer`, in the component that renders now (see `./request-transfer`). */
  noteHook(observer: object): void
  /** The signal a hook hands out for a result field: its reads decide what the page sends (see `./request-transfer`). */
  trackField(observer: object, name: string, sig: Signal<unknown>): Signal<unknown>
}

/** The server request scoping, or `null` (the browser entry). */
let _scoping: RequestScoping | null = null

/** @internal Called once by the server entry. */
export function _installRequestScoping(scoping: RequestScoping): void {
  _scoping = scoping
}

/** @internal Request-scoped objects: Pyreon clients (unless `shareAcrossRequests`) and Pyreon caches (unless a shared client uses them). */
export const _scoped = new WeakSet<object>()

/** @internal Pyreon caches already given to a client: their scoping is fixed by it. */
export const _claimed = new WeakSet<object>()

/** @internal One query as it travels in the page, by its hash. Written by `./request-transfer`, read by `receive`. */
export interface WireQuery {
  /** Its data (after the client's `serializeData`, if it has one). */
  readonly d: unknown
  /** When the server fetched it (epoch ms). */
  readonly t: number
  /** Its key, only when the hash is not the JSON of it (a custom `queryKeyHashFn` / `queryHash`). */
  readonly k?: QueryKey
  /** An infinite query. */
  readonly i?: 1
}

/** Dev only: the transfer keys whose data a client already took. */
const _received: Set<string> | null = process.env.NODE_ENV !== 'production' ? new Set() : null
// Nothing the server sent is left after a sign-out, so a client created then is not a second one that missed it.
if (process.env.NODE_ENV !== 'production') _holds((kit) => void (kit.beforeStart || _received!.clear()))

/**
 * Browser: put the page's query data into `client`, as if it had fetched each
 * query when the SERVER did, so `staleTime` counts from there: fresh data is
 * not fetched again, stale data is by the usual rules. Data the client already
 * has and that is newer (a restored cache) stays. A server clock ahead of this
 * one counts as "now": data from the future would stay fresh for too long.
 *
 * Runs in the client's constructor, before a subclass's own fields exist. A
 * subclass whose `getQueryCache()` or `getDefaultOptions()` reads a `#private`
 * field throws here (TanStack asks for the cache too): it starts empty and the
 * error is logged. It can say `transferKey: false`.
 */
function receive(client: CoreQueryClient, sent: Record<string, WireQuery>): void {
  const cache = client.getQueryCache()
  const deserialize = client.getDefaultOptions().hydrate?.deserializeData
  for (const queryHash of Object.keys(sent)) {
    // One query that cannot be applied is fetched again; the others still arrive.
    try {
      const { d, t, k, i } = sent[queryHash]!
      const query = cache.build(client, {
        queryKey: k ?? (JSON.parse(queryHash) as QueryKey),
        queryHash,
        ...(i && { _type: 'infinite' as const }),
      })
      if (t > query.state.dataUpdatedAt) {
        query.setData(deserialize ? deserialize(d) : d, { updatedAt: Math.min(t, Date.now()), manual: true })
      }
    } catch (err) {
      // oxlint-disable-next-line no-console
      console.error(
        process.env.NODE_ENV !== 'production'
          ? `[Pyreon] The data the server sent for query ${queryHash} could not be used, so the browser fetches it again:`
          : `[Pyreon] query ${queryHash}:`,
        err,
      )
    }
  }
}

/**
 * @internal `false` in the build of an app that takes nothing over from a
 * server: it only mounts, and has no `@pyreon/server` (`hydrates-flag.ts` of
 * `@pyreon/vite-plugin`). The code that does goes with it. Anywhere else the
 * name is not there, which counts as a yes. Read it in place, as `WithUsers`.
 */
export interface WithHydration {
  readonly __PYREON_HYDRATES__?: boolean
}

/**
 * @internal `resetScope()` clears `client` from now on. Once, however often it
 * is provided. By its caches: an app can hold one of them without the client.
 */
export function _holdClient(
  client: CoreQueryClient,
  queryCache = client.getQueryCache(),
  mutationCache = client.getMutationCache(),
): void {
  _holdsInstance(queryCache, (kit, cache) => kit.queries(cache), 'work')
  _holdsInstance(mutationCache, (kit, cache) => kit.mutations(cache), 'work')
}

/**
 * The browser build in a process that serves requests (see the header).
 * Throws rather than share. Costs a browser one null check.
 */
function _guard(): void {
  if (_scoping === null && _hasRequestOwnerReader()) {
    throw new Error(
      "[Pyreon] @pyreon/query's browser build is running on a server, where it would share data between " +
        'visitors. Resolve its default entry for server code and server-rendering tests: add the ' +
        '`pyreon-server` export condition.',
    )
  }
}

/**
 * TanStack's `QueryClient`, request-scoped on a server.
 *
 * In a browser (and anywhere outside a server request) it runs as TanStack's
 * client (its default caches are Pyreon's `QueryCache` / `MutationCache`).
 * During a server request every method runs on that request's own client —
 * created on first use (with this client's options, query/mutation defaults,
 * caches' config and subscribers, and its subclass's overrides run on this
 * instance), starting EMPTY, and cleared when the request ends — so a client
 * created at module scope can be used from components, route loaders,
 * `dehydrate`, context and devtools without one visitor's data reaching
 * another. What code outside a request writes to it is never rendered by a
 * request. Pass `shareAcrossRequests: true` only for a client that caches
 * public data for everyone.
 *
 * @example
 * export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
 */
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging -- the interface below only retypes methods TanStack's class has
export class QueryClient extends CoreQueryClient {
  /**
   * @internal The name its data travels under: `''` for an app's one unnamed client, `false` for none. A client made
   * with TanStack's own class has no such field. It is optional so that such a client, and every client TanStack
   * hands to a callback, is a `QueryClient` for TypeScript too.
   */
  declare readonly _transferKey?: string | false

  constructor(config: QueryClientConfig = {}) {
    _guard()
    const { shareAcrossRequests, transferKey = '', ...core } = config
    const shared = shareAcrossRequests === true
    const queryCache = core.queryCache ?? new QueryCache()
    const mutationCache = core.mutationCache ?? new MutationCache()
    if (_scoping !== null) {
      _scoping.claim(queryCache, shared)
      _scoping.claim(mutationCache, shared)
    } else {
      // No scoping installed yet (the browser build, or before the default
      // entry loads): record the claim the install would have made, so a
      // default entry installed later keeps a shared client's caches shared
      // and its `claim` throws when a client with the other setting reuses
      // one of these caches. (Two conflicting clients built BEFORE the
      // install are not detected: no request is served then.)
      for (const cache of [queryCache, mutationCache]) {
        if (cache instanceof QueryCache || cache instanceof MutationCache) {
          _claimed.add(cache)
          if (shared) _scoped.delete(cache)
        }
      }
    }
    super({ ...core, queryCache, mutationCache })
    if (!shared) _scoped.add(this)
    this._transferKey = transferKey
    // Here, before any loader or hydration runs on this client, so the first
    // render already has the page's data. One client per key receives: the
    // latest one, which is also the one the page's queue keeps a reference to.
    if ((globalThis as WithHydration).__PYREON_HYDRATES__ !== false && transferKey !== false) {
      if (process.env.NODE_ENV !== 'production' && transferKey === '' && _received!.has(transferKey)) {
        _received!.delete(transferKey)
        // oxlint-disable-next-line no-console
        console.warn(
          '[Pyreon] This page has more than one QueryClient, and the first one created took the query data the ' +
            'server sent. If that data belongs to another client, name each client: ' +
            "new QueryClient({ transferKey: 'admin' }), or `transferKey: false` for one that needs none.",
        )
      }
      _consumeTransfer(transferKey === '' ? 'query' : `query:${transferKey}`, (sent) => {
        if (process.env.NODE_ENV !== 'production') _received!.add(transferKey)
        receive(this, sent as Record<string, WireQuery>)
      })
    }
    // Not asked for: a subclass's `getQueryCache()` may read a field that does not exist yet.
    _holdClient(this, queryCache, mutationCache)
  }
}

/** TanStack's methods, with {@link TransferOption} on the queries they fetch or give defaults to. */
export interface QueryClient {
  setDefaultOptions(options: QueryClientDefaultOptions): void
  setQueryDefaults<TQueryFnData = unknown, TError = DefaultError, TData = TQueryFnData, TQueryData = TQueryFnData>(
    queryKey: QueryKey,
    options: Partial<OmitKeyof<QueryObserverOptions<TQueryFnData, TError, TData, TQueryData>, 'queryKey'>> &
      TransferOption,
  ): void
  query<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<TData>
  infiniteQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = InfiniteData<TQueryFnData>,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = unknown,
  >(
    options: InfiniteQueryExecuteOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<
    Array<TData> extends Array<InfiniteData<TQueryFnData>> ? InfiniteData<TQueryFnData, TPageParam> : TData
  >
  ensureQueryData<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
  >(
    options: EnsureQueryDataOptions<TQueryFnData, TError, TData, TQueryKey> & TransferOption,
  ): Promise<TData>
  fetchQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<TData>
  prefetchQuery<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
  >(
    options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey> & TransferOption,
  ): Promise<void>
  ensureInfiniteQueryData<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = unknown,
  >(
    options: EnsureInfiniteQueryDataOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<InfiniteData<TData, TPageParam>>
  fetchInfiniteQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = unknown,
  >(
    options: FetchInfiniteQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<InfiniteData<TData, TPageParam>>
  prefetchInfiniteQuery<
    TQueryFnData,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = unknown,
  >(
    options: FetchInfiniteQueryOptions<TQueryFnData, TError, TData, TQueryKey, TPageParam> & TransferOption,
  ): Promise<void>
}

/** TanStack's `QueryCache`, request-scoped on a server like {@link QueryClient} (so a subclass's overrides run per request). */
export class QueryCache extends CoreQueryCache {
  constructor(config?: QueryCacheConfig) {
    super(config)
    _scoped.add(this)
  }
}

/** TanStack's `MutationCache`, request-scoped on a server like {@link QueryClient}. */
export class MutationCache extends CoreMutationCache {
  // In the last class defined (so `_poison` may run at once when a reader is
  // already installed; `this` stands for the binding not initialized yet), and
  // in a static block, which a bundle keeps whenever the class is used.
  static {
    _onRequestOwnerReader(() => _poison(this))
  }

  constructor(config?: MutationCacheConfig) {
    super(config)
    _scoped.add(this)
  }
}

/**
 * The browser build where requests are served (see the header): give every
 * method TanStack defines on the three classes a `_guard`ed wrapper. The
 * default entry's install deletes them (`installRequestScoping`).
 */
function _poison(mutationCache: typeof MutationCache): void {
  if (_scoping !== null) return
  for (const [onto, core] of [
    [QueryClient, CoreQueryClient],
    [QueryCache, CoreQueryCache],
    [mutationCache, CoreMutationCache],
  ] as const) {
    for (let at: object | null = core.prototype; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
      for (const name of Object.getOwnPropertyNames(at)) {
        const impl = Object.getOwnPropertyDescriptor(at, name)!.value as unknown
        if (name === 'constructor' || typeof impl !== 'function' || Object.hasOwn(onto.prototype, name)) continue
        Object.defineProperty(onto.prototype, name, {
          value: function (this: object, ...args: unknown[]): unknown {
            _guard()

            return (impl as (...a: unknown[]) => unknown).apply(this, args)
          },
          writable: true,
          configurable: true,
        })
      }
    }
  }
}

/**
 * TanStack's `dehydrate`, request-aware. Inside a server request (or in a
 * browser, or for a `shareAcrossRequests` client) it is TanStack's. On a server
 * OUTSIDE any request a request-scoped client is shared by every caller there,
 * so it returns an empty state (dev mode warns). To dehydrate a page's data,
 * call it inside the same `runWithRequestContext` as the render.
 */
export function dehydrate(client: CoreQueryClient, options: DehydrateOptions = {}): DehydratedState {
  if (_scoping !== null) return _scoping.dehydrate(client, options)
  _guard()

  return coreDehydrate(client, options)
}

/**
 * @internal The client `useQueryClient` hands to hooks for `client`. A
 * `QueryClient` from this package is returned as is (it resolves per request by
 * itself). A plain TanStack client (imported from `@tanstack/query-core`)
 * cannot, so during a server request it is replaced by that request's own
 * client derived from it — hooks are isolated, though code calling it directly
 * is not; dev mode says so.
 */
export function _requestClient(client: CoreQueryClient): CoreQueryClient {
  if (_scoping !== null) return _scoping.requestClient(client)
  _guard()

  return client
}

/**
 * @internal The client a hook drives its observer with: for a `QueryClient`
 * from this package, the client it resolves to NOW — this request's own client
 * during a server request, the instance itself otherwise. Resolving once at
 * setup means a server render's observers talk to the request's client
 * directly; in a browser it is the instance itself.
 */
export function _hookClient(client: CoreQueryClient): CoreQueryClient {
  if (_scoping !== null) return _scoping.hookClient(client)
  _guard()

  return client
}

/**
 * @internal Whether the server request that renders now takes care of a hook's `end` (see `./request-client`).
 * `false` in a browser: the component's unmount runs it. Hooks call `_onHookEnd`, never this.
 */
export function _endHook(client: CoreQueryClient, end: () => void, observer: object | undefined): boolean {
  return _scoping !== null && _scoping.endHook(client, end, observer)
}

/** @internal A hook made `observer`, in the component that renders now: on a server, that decides whether its reads count. */
export function _noteHook(observer: object): void {
  if (_scoping !== null) _scoping.noteHook(observer)
}

/**
 * @internal The signal a hook hands out for the result field `name`: `sig`
 * itself in a browser, one that reports its reads during a server request.
 */
export function _trackField<T>(observer: object, name: string, sig: Signal<T>): Signal<T> {
  return _scoping === null ? sig : (_scoping.trackField(observer, name, sig as Signal<unknown>) as Signal<T>)
}

/**
 * A convenience: `defineQueryClient(create)` returns a getter for ONE client,
 * created on first call. It is a {@link QueryClient} like any other — request-
 * scoped on a server, one per app in a browser however often the layout
 * remounts — so it is equivalent to `export const queryClient = create()`
 * evaluated lazily.
 *
 * @example
 * export const getQueryClient = defineQueryClient(
 *   () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
 * )
 * // layout:  <QueryClientProvider client={getQueryClient()}>…</QueryClientProvider>
 * // loader:  loader: async () => { await getQueryClient().query({ ...postsQuery, staleTime: 'static' }) }
 */
export function defineQueryClient(create: () => QueryClient): () => QueryClient {
  let client: QueryClient | undefined

  return () => {
    _guard()
    if (client === undefined) {
      client = create()
      if (process.env.NODE_ENV !== 'production' && !(client instanceof QueryClient)) {
        // oxlint-disable-next-line no-console
        console.warn(
          '[Pyreon] defineQueryClient: `create` returned a QueryClient from `@tanstack/query-core`, which is ' +
            'NOT request-scoped on a server. Construct it with `QueryClient` from `@pyreon/query`.',
        )
      }
    }

    return client
  }
}

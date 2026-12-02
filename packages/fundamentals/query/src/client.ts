import { _hasRequestOwnerReader, _requestOwner } from '@pyreon/reactivity/internal'
import type {
  DehydratedState,
  DehydrateOptions,
  MutationCacheConfig,
  QueryCacheConfig,
  QueryClientConfig as CoreQueryClientConfig,
} from '@tanstack/query-core'
import {
  dehydrate as coreDehydrate,
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
} from '@tanstack/query-core'

// ─── The classes both entries share ─────────────────────────────────────────
// `QueryClient`, `QueryCache` and `MutationCache` are defined here, once, and
// both package entries export these same objects, so `instanceof` and class
// identity hold even if one process loads both.
//
// - The default entry (`.` under `import`, `workerd`, `worker`, `edge-light`,
//   `deno`, and Bun / Node, which never match `browser`) also installs the
//   server request scoping (`./request-client`): it wraps these prototypes and
//   sets `_scoping`.
// - The browser entry (`.` under the `browser` condition) is this module
//   without the install, so a browser bundle carries none of the request
//   scoping. No request is ever active in a browser.
//
// Backstop: when the scoping is NOT installed and a server request IS active,
// a bundler resolved the browser entry for server code. Every place a request
// reaches a client through Pyreon code (hooks, `useQueryClient`, `dehydrate`,
// `defineQueryClient`, constructing a client, and a cache building a query or
// mutation) then throws instead of sharing one client between visitors.

/** Options for {@link QueryClient}: TanStack's, plus the server opt-out. */
export interface QueryClientConfig extends CoreQueryClientConfig {
  /**
   * Server only. Let every server request read and write this one client's
   * cache. Only for a client that caches data that is the same for every
   * visitor (public content): whatever any request or any code outside a
   * request puts in it, every later request renders and dehydrates. No effect
   * in a browser. Give it its own caches: a Pyreon cache cannot be shared with
   * a request-scoped client.
   */
  shareAcrossRequests?: boolean | undefined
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
}

/** The server request scoping, or `null` (the browser entry). */
let _scoping: RequestScoping | null = null

/** @internal Called once by the server entry. */
export function _installRequestScoping(scoping: RequestScoping): void {
  _scoping = scoping
}

/** @internal Request-scoped objects: Pyreon clients (unless `shareAcrossRequests`) and Pyreon caches (unless a shared client uses them). */
export const _scoped = new WeakSet<object>()

/**
 * The browser build of `@pyreon/query` running inside a server request: its
 * clients are not request-scoped, so one visitor's data could reach another.
 * Throws rather than share. Costs a browser one null check.
 */
function _guard(): void {
  if (_scoping === null && _requestOwner() !== null) _misresolved()
}

function _misresolved(): never {
  throw new Error(
    "[Pyreon] @pyreon/query's browser build is running on a server, where its QueryClient is not " +
      "request-scoped, so visitors could share data. The server build resolved the `browser` export condition: " +
      'drop `browser` from its resolve conditions, or add `workerd`, `worker` or `edge-light`.',
  )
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
export class QueryClient extends CoreQueryClient {
  constructor(config: QueryClientConfig = {}) {
    // The browser build constructed where requests are served (the server
    // renderer is loaded): see `_guard`.
    if (_scoping === null && _hasRequestOwnerReader()) _misresolved()
    const { shareAcrossRequests, ...core } = config
    const shared = shareAcrossRequests === true
    const queryCache = core.queryCache ?? new QueryCache()
    const mutationCache = core.mutationCache ?? new MutationCache()
    // `shareAcrossRequests` has no effect in a browser: only the server
    // entry checks how the caches are shared.
    if (_scoping !== null) {
      _scoping.claim(queryCache, shared)
      _scoping.claim(mutationCache, shared)
    }
    super({ ...core, queryCache, mutationCache })
    if (!shared) _scoped.add(this)
  }
}

/**
 * `build` with the backstop (see `_guard`): every query and mutation a client
 * creates or looks up goes through its cache's `build`, so a request that
 * reaches a browser-build client by any path (a loader calling a module-level
 * client directly included) throws. The server entry removes it and routes
 * `build` per request instead.
 */
function guardedBuild(core: (this: object, ...args: unknown[]) => unknown) {
  return function build(this: object, ...args: unknown[]): unknown {
    _guard()

    return core.apply(this, args)
  }
}

/** TanStack's `QueryCache`, request-scoped on a server like {@link QueryClient} (so a subclass's overrides run per request). */
export class QueryCache extends CoreQueryCache {
  static {
    Object.defineProperty(this.prototype, 'build', {
      value: guardedBuild(CoreQueryCache.prototype.build as never),
      writable: true,
      configurable: true,
    })
  }

  constructor(config?: QueryCacheConfig) {
    super(config)
    _scoped.add(this)
  }
}

/** TanStack's `MutationCache`, request-scoped on a server like {@link QueryClient}. */
export class MutationCache extends CoreMutationCache {
  static {
    Object.defineProperty(this.prototype, 'build', {
      value: guardedBuild(CoreMutationCache.prototype.build as never),
      writable: true,
      configurable: true,
    })
  }

  constructor(config?: MutationCacheConfig) {
    super(config)
    _scoped.add(this)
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
 * // loader:  loader: () => getQueryClient().ensureQueryData(postsQuery)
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

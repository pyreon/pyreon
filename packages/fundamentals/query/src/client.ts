import { _hasRequestOwnerReader, _onRequestOwnerReader } from '@pyreon/reactivity/internal'
import type {
  DehydratedState,
  DehydrateOptions,
  MutationCacheConfig,
  Query,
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

/**
 * `dehydrate`'s options: TanStack's, plus the opt-in for queries created before
 * a server request's page render.
 */
export interface PyreonDehydrateOptions extends DehydrateOptions {
  /**
   * On a server, during a request's page render: which queries that were
   * CREATED before the render (by middleware, an API route or an action;
   * however they were filled: a fetch, `setQueryData`, `initialData`,
   * `hydrate()`) may be dehydrated into the page. Default: none (deny by
   * default, so a query warmed with a service key or a visitor's token never
   * reaches the HTML because the render called `dehydrate(client)`), even when
   * the render fetches or sets it again. A query the render itself created is
   * unaffected. Mutations created before the render are never dehydrated
   * (there is no opt-in). The usual `shouldDehydrateQuery` still applies to
   * the queries this accepts. Ignored outside a server render.
   */
  shouldDehydrateBeforeRender?: (query: Query) => boolean
}

/** @internal What the server entry installs (see `./request-client`). */
export interface RequestScoping {
  /** The client a hook drives its observer with (see {@link _hookClient}). */
  hookClient(client: CoreQueryClient): CoreQueryClient
  /** The client `useQueryClient` returns (see {@link _requestClient}). */
  requestClient(client: CoreQueryClient): CoreQueryClient
  /** {@link dehydrate}, request-aware. */
  dehydrate(client: CoreQueryClient, options: PyreonDehydrateOptions): DehydratedState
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

/** @internal Pyreon caches already given to a client: their scoping is fixed by it. */
export const _claimed = new WeakSet<object>()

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
export class QueryClient extends CoreQueryClient {
  constructor(config: QueryClientConfig = {}) {
    _guard()
    const { shareAcrossRequests, ...core } = config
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
  }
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
export function dehydrate(client: CoreQueryClient, options: PyreonDehydrateOptions = {}): DehydratedState {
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

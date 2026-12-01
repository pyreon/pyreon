import { _requestOwner } from '@pyreon/reactivity/internal'
import type { QueryClientConfig as CoreQueryClientConfig } from '@tanstack/query-core'
import { QueryClient as CoreQueryClient } from '@tanstack/query-core'

// ─── A QueryClient is request-scoped on a server (#4998) ────────────────────
// A `QueryClient` created at module scope is evaluated once per PROCESS, so on
// a server it would be one cache for every request: `useQuery` fetches during
// the server render, a loader calls `ensureQueryData`, `dehydrate(client)`
// serialises the whole cache — and what one request put there is what the next
// request renders, ships in its dehydrated state, or (under ISR) caches for
// everyone.
//
// So the client OBJECT is request-scoped, not one call site. `QueryClient` here
// extends TanStack's and routes EVERY method through `_target(this)`:
//
// - while a server request is active (`_requestOwner()`, the request's owner
//   scope — set by `@pyreon/runtime-server` for each render, its loaders and
//   anything they await), the call runs on that request's own TanStack client,
//   created on first use with this client's options and cleared when the
//   request ends (normally, thrown or aborted);
// - otherwise (a browser, a script, a server outside any request) it runs on
//   the instance itself, unchanged.
//
// Every TanStack path goes through those methods — hooks, a loader calling the
// module client, `dehydrate`/`hydrate` (they call `getQueryCache()`), the
// context value, devtools — so they all resolve to the same per-request client.
// The instance's own cache is never touched during a request.
//
// It is a prototype wrapper, not a Proxy: TanStack keeps its state in `#private`
// fields, which only work with `this` set to a real instance, and a subclass's
// `super.fetchQuery()` resolves through this prototype as well.

/** Options for {@link QueryClient}: TanStack's, plus the server opt-out. */
export interface QueryClientConfig extends CoreQueryClientConfig {
  /**
   * Server only. Let every server request read and write this one client's
   * cache. Only for a client that caches data that is the same for every
   * visitor (public content): whatever any request puts in it, every later
   * request renders and dehydrates. No effect in a browser.
   */
  shareAcrossRequests?: boolean | undefined
}

/** Per client: the TanStack client each server request uses in its place. Absent = shared on purpose. */
const _perRequest = new WeakMap<CoreQueryClient, WeakMap<object, CoreQueryClient>>()

/** Dev only: clients that served a request, and clients already warned about. */
const _served: WeakSet<CoreQueryClient> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

const _devWarned: WeakSet<CoreQueryClient> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

const proto = CoreQueryClient.prototype

/**
 * A fresh TanStack client configured like `base`: same default options, the
 * same cache classes and callbacks, and `setQueryDefaults` /
 * `setMutationDefaults` read through `base` (its own registrations, made during
 * the request, win). Uses TanStack's own methods on `base` — the wrapped ones
 * would resolve back here.
 */
function deriveRequestClient(base: CoreQueryClient): CoreQueryClient {
  const queryCache = proto.getQueryCache.call(base)
  const mutationCache = proto.getMutationCache.call(base)
  const QueryCacheClass = queryCache.constructor as new (c: typeof queryCache.config) => typeof queryCache
  const MutationCacheClass = mutationCache.constructor as new (
    c: typeof mutationCache.config,
  ) => typeof mutationCache
  const derived = new CoreQueryClient({
    defaultOptions: proto.getDefaultOptions.call(base),
    queryCache: new QueryCacheClass(queryCache.config),
    mutationCache: new MutationCacheClass(mutationCache.config),
  })
  derived.getQueryDefaults = (key) => ({
    ...proto.getQueryDefaults.call(base, key),
    ...proto.getQueryDefaults.call(derived, key),
  })
  derived.getMutationDefaults = (key) => ({
    ...proto.getMutationDefaults.call(base, key),
    ...proto.getMutationDefaults.call(derived, key),
  })

  return derived
}

function devWarnOutsideRequest(client: CoreQueryClient): void {
  if (process.env.NODE_ENV !== 'production') {
    if (!_served!.has(client) || _devWarned!.has(client)) return
    _devWarned!.add(client)
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryClient that serves server requests was used on the server OUTSIDE a request (an API ' +
        'route, a server action, middleware, or your own server code). There it is one cache shared by every ' +
        'caller, as on any server. Create a client per call there (`new QueryClient()`), or wrap the code in ' +
        '`runWithRequestContext` from `@pyreon/runtime-server` so it gets the request’s own client.',
    )
  }
}

/**
 * The TanStack client a call on `client` runs on: this request's own client
 * during a server request, otherwise `client` itself.
 */
function _target(client: CoreQueryClient): CoreQueryClient {
  const request = _requestOwner()
  // `_served` is null in production, and is tested FIRST: this runs on every
  // method call, and an unbundled server reads `process.env` at a real cost.
  if (request === null) {
    if (_served !== null && process.env.NODE_ENV !== 'production') devWarnOutsideRequest(client)

    return client
  }
  const perRequest = _perRequest.get(client)
  if (perRequest === undefined) return client
  if (_served !== null && process.env.NODE_ENV !== 'production') _served.add(client)
  let own = perRequest.get(request)
  if (own === undefined) {
    const created = deriveRequestClient(client)
    own = created
    // The entry stays until the request scope is collected, so a late call
    // inside the same async context (a fetch settling after the response)
    // reaches this cleared client, never the shared instance.
    perRequest.set(request, created)
    // Request over (rendered, thrown or aborted): drop its queries, gc timers
    // and observers. On an already-stopped scope `add` runs this at once.
    request.add(() => created.clear())
  }

  return own
}

/**
 * TanStack's `QueryClient`, request-scoped on a server.
 *
 * In a browser (and anywhere outside a server request) it is exactly
 * TanStack's client. During a server request every method runs on that
 * request's own client — created on first use with this client's options,
 * query/mutation defaults and cache callbacks, and cleared when the request
 * ends — so a client created at module scope can be used from components,
 * route loaders, `dehydrate`, context and devtools without one visitor's data
 * reaching another. Pass `shareAcrossRequests: true` only for a client that
 * caches public data for everyone.
 *
 * @example
 * export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
 */
export class QueryClient extends CoreQueryClient {
  constructor(config: QueryClientConfig = {}) {
    const { shareAcrossRequests, ...core } = config
    super(core)
    if (shareAcrossRequests !== true) _perRequest.set(this, new WeakMap())
  }
}

// Route every TanStack method through `_target`. Enumerated from TanStack's
// prototype, so a method added in a later TanStack version is covered too.
for (const name of Object.getOwnPropertyNames(proto)) {
  const desc = Object.getOwnPropertyDescriptor(proto, name)
  if (name === 'constructor' || desc === undefined || typeof desc.value !== 'function') continue
  const original = desc.value as (...args: unknown[]) => unknown
  Object.defineProperty(QueryClient.prototype, name, {
    ...desc,
    value(this: CoreQueryClient, ...args: unknown[]): unknown {
      const target = _target(this)
      if (target === this) return original.apply(this, args)

      return (Reflect.get(target, name) as (...a: unknown[]) => unknown).apply(target, args)
    },
  })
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
  if (client instanceof QueryClient) return client
  const request = _requestOwner()
  if (request === null) return client
  if (process.env.NODE_ENV !== 'production' && !_devWarned!.has(client)) {
    _devWarned!.add(client)
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryClient from `@tanstack/query-core` was provided during a server request. Hooks get a ' +
        'per-request copy, but code that calls this client directly (a loader, `dehydrate(client)`) reads and ' +
        'writes one cache shared by every request. Import `QueryClient` from `@pyreon/query` instead: it is ' +
        'request-scoped on the server.',
    )
  }
  let perRequest = _perRequest.get(client)
  if (perRequest === undefined) {
    perRequest = new WeakMap()
    _perRequest.set(client, perRequest)
  }

  return _target(client)
}

/**
 * @internal The client a hook drives its observer with: for a `QueryClient`
 * from this package, the TanStack client it resolves to NOW — this request's
 * own client during a server request, the instance itself otherwise. Resolving
 * once at setup keeps the per-call request lookup off every observer call; the
 * result is the same client every call would resolve to for this request.
 */
export function _hookClient(client: CoreQueryClient): CoreQueryClient {
  return client instanceof QueryClient ? _target(client) : _requestClient(client)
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

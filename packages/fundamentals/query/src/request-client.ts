import { _hasRequestOwnerReader, _requestOwner } from '@pyreon/reactivity/internal'
import type { Query, QueryClientConfig as CoreQueryClientConfig } from '@tanstack/query-core'
import { MutationCache, QueryCache, QueryClient as CoreQueryClient } from '@tanstack/query-core'

// ─── A QueryClient is request-scoped on a server (#4998) ────────────────────
// A `QueryClient` created at module scope is evaluated once per PROCESS, so on
// a server it would be one cache for every request: `useQuery` fetches during
// the server render, a loader calls `ensureQueryData`, `dehydrate(client)`
// serialises the whole cache — and what one request put there is what the next
// request renders, ships in its dehydrated state, or (under ISR) caches for
// everyone.
//
// So the client OBJECT is request-scoped, not one call site. `QueryClient` here
// extends TanStack's and routes EVERY prototype member through `_target(this)`:
//
// - while a server request is active (`_requestOwner()`, the request's owner
//   scope — set by `@pyreon/runtime-server` for each render, its loaders and
//   anything they await), the call runs on that request's own client, created
//   on first use and cleared when the request ends (normally, thrown or
//   aborted);
// - otherwise (a browser, a script, a server outside any request) it runs on
//   the instance itself.
//
// The request's client is built from the instance WITHOUT running the user's
// constructors again: TanStack's constructor with the user's subclass as
// `new.target` (so a subclass's overrides run on it), the subclass's own fields
// copied over by reference, and caches built the same way from the user's
// caches (same `config` callbacks, same subclass) whose events are forwarded to
// the listeners subscribed on the user's caches. Its query cache reads through,
// on a miss, to data the instance already holds (put there OUTSIDE any request:
// a startup prefetch), so a request starts from it; writes stay in the request.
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

/** Per client: the client each server request uses in its place. Absent = shared on purpose. */
const _perRequest = new WeakMap<CoreQueryClient, WeakMap<object, CoreQueryClient>>()

/** A request's client → the client it stands in for (query/mutation defaults read through to it). */
const _baseOf = new WeakMap<CoreQueryClient, CoreQueryClient>()

/** Dev only: clients already warned about. */
const _devWarned: WeakSet<CoreQueryClient> | null =
  process.env.NODE_ENV !== 'production' ? new WeakSet() : null

const proto = CoreQueryClient.prototype

/**
 * Own properties TanStack's constructors create. They are made fresh on every
 * request's client and cache, never copied from the user's instance (that
 * would share their state). Computed once, on first use.
 */
let _coreOwnKeys: { client: Set<PropertyKey>; query: Set<PropertyKey>; mutation: Set<PropertyKey> } | null = null

function coreOwnKeys(): NonNullable<typeof _coreOwnKeys> {
  _coreOwnKeys ??= {
    client: new Set(Reflect.ownKeys(new CoreQueryClient())),
    query: new Set(Reflect.ownKeys(new QueryCache())),
    mutation: new Set(Reflect.ownKeys(new MutationCache())),
  }

  return _coreOwnKeys
}

/** Copy `from`'s own properties (a subclass's fields) onto `to`, by reference, except `skip`. */
function copyOwnFields(from: object, to: object, skip: ReadonlySet<PropertyKey>): void {
  for (const key of Reflect.ownKeys(from)) {
    if (!skip.has(key)) Object.defineProperty(to, key, Object.getOwnPropertyDescriptor(from, key)!)
  }
}

/**
 * Construct with `Base`'s constructor (TanStack's) but `like`'s prototype, so a
 * user subclass's methods apply without its constructor running again (it may
 * take other arguments or have side effects).
 */
function constructLike<T extends object>(Base: new (config: never) => T, config: unknown, like: object): T {
  const Ctor = (like as { constructor?: unknown }).constructor
  const sameShape =
    typeof Ctor === 'function' && like instanceof Base && Object.getPrototypeOf(like) === Ctor.prototype

  return (sameShape ? Reflect.construct(Base, [config], Ctor) : new Base(config as never)) as T
}

/**
 * A request's cache built from the user's: same class and `config`, the
 * subclass's own fields, and every event forwarded to the listeners subscribed
 * on the user's cache (notifications only: the entries stay in the request).
 */
function deriveCache<C extends QueryCache | MutationCache>(
  cache: C,
  Base: typeof QueryCache | typeof MutationCache,
  skip: ReadonlySet<PropertyKey>,
): C {
  const derived = constructLike(Base as unknown as new (config: never) => C, cache.config, cache)
  copyOwnFields(cache, derived, skip)
  const notify = Base.prototype.notify as (this: C, event: unknown) => void
  ;(derived.subscribe as (listener: (event: unknown) => void) => () => void)((event) => {
    if (cache.hasListeners()) notify.call(cache, event)
  })

  return derived
}

/**
 * On a miss, `requestCache.get(hash)` takes the query from `baseCache` (data put
 * into the client outside any request) as a NEW query of the request with a copy
 * of its state. Only a settled entry with data is taken; one still fetching
 * outside the request is not, so the request fetches its own. `get` is what
 * `build` (hooks, `fetchQuery`, `setQueryData`), `getQueryData` and `hydrate`
 * look up through, so each reads through; `getAll`/`findAll` see only what the
 * request has touched.
 */
function readThrough(requestCache: QueryCache, baseCache: QueryCache, client: CoreQueryClient): void {
  const inheritedGet = requestCache.get
  const inheritedBuild = requestCache.build
  let seeding = false
  Object.defineProperty(requestCache, 'get', {
    configurable: true,
    writable: true,
    value(this: QueryCache, queryHash: string): Query | undefined {
      const own = inheritedGet.call(this, queryHash) as Query | undefined
      if (own !== undefined || seeding) return own
      const from = baseCache.get(queryHash) as Query | undefined
      if (from === undefined || from.state.data === undefined) return undefined
      const { _defaulted: _, ...options } = from.options as typeof from.options & { _defaulted?: boolean }
      seeding = true
      try {
        const seed = { ...options, queryKey: from.queryKey, queryHash } as Parameters<QueryCache['build']>[1]

        return inheritedBuild.call(this, client, seed, { ...from.state, fetchStatus: 'idle' }) as Query
      } finally {
        seeding = false
      }
    },
  })
}

/**
 * A request's client configured like `base`: same default options; caches and
 * client built from `base`'s (see the header); `setQueryDefaults` /
 * `setMutationDefaults` read through `base` (registrations made during the
 * request win). Uses TanStack's own methods on `base` — the wrapped ones would
 * resolve back here.
 */
function deriveRequestClient(base: CoreQueryClient): CoreQueryClient {
  const keys = coreOwnKeys()
  const queryCache = proto.getQueryCache.call(base)
  const requestQueryCache = deriveCache(queryCache, QueryCache, keys.query)
  const derived = constructLike(
    CoreQueryClient,
    {
      defaultOptions: proto.getDefaultOptions.call(base),
      queryCache: requestQueryCache,
      mutationCache: deriveCache(proto.getMutationCache.call(base), MutationCache, keys.mutation),
    },
    base,
  )
  copyOwnFields(base, derived, keys.client)
  _baseOf.set(derived, base)
  readThrough(requestQueryCache, queryCache, derived)

  return derived
}

function devWarnOutsideRequest(client: CoreQueryClient): void {
  if (process.env.NODE_ENV !== 'production') {
    // A reader is installed only where server requests are rendered; a client
    // not in `_perRequest` is a request's own client, or shared on purpose.
    if (!_hasRequestOwnerReader() || !_perRequest.has(client) || _devWarned!.has(client)) return
    _devWarned!.add(client)
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryClient was used on the server OUTSIDE a request (module scope or startup code, an API ' +
        "route, a server action, middleware, or a callback that lost its request's async context). Outside a " +
        'request it is ONE cache: what is written there is shared by every caller, and every request reads it. ' +
        'That is right only for data that is the same for every visitor (prefetching public content at startup). ' +
        "If this code handles one visitor's data, one visitor's data can be returned to another: create a client " +
        'per call there (`new QueryClient()`), or run the code inside `runWithRequestContext` from ' +
        "`@pyreon/runtime-server` so it gets the request's own client.",
    )
  }
}

/**
 * The client a call on `client` runs on: this request's own client during a
 * server request, otherwise `client` itself.
 */
function _target(client: CoreQueryClient): CoreQueryClient {
  const request = _requestOwner()
  if (request === null) {
    // `_devWarned` is null in production, and is tested FIRST: this runs on
    // every method call, and an unbundled server reads `process.env` at a cost.
    if (_devWarned !== null && process.env.NODE_ENV !== 'production') devWarnOutsideRequest(client)

    return client
  }
  const perRequest = _perRequest.get(client)
  if (perRequest === undefined) return client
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
 * In a browser (and anywhere outside a server request) it is TanStack's
 * client. During a server request every method runs on that request's own
 * client — created on first use from this client (its subclass, options,
 * query/mutation defaults, caches and their callbacks and subscribers), starting
 * from the data this client already holds, and cleared when the request ends —
 * so a client created at module scope can be used from components, route
 * loaders, `dehydrate`, context and devtools without one visitor's data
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

type Method = (this: CoreQueryClient, ...args: unknown[]) => unknown

/** `getQueryDefaults` / `getMutationDefaults`: the request's own registrations over the base client's. */
const READ_THROUGH_DEFAULTS = new Set(['getQueryDefaults', 'getMutationDefaults'])

function wrapMethod(name: string, original: Method): Method {
  if (READ_THROUGH_DEFAULTS.has(name)) {
    return {
      [name](this: CoreQueryClient, ...args: unknown[]): unknown {
        const target = _target(this)
        const own = original.apply(target, args) as object
        const base = _baseOf.get(target)

        return base === undefined ? own : { ...(original.apply(base, args) as object), ...own }
      },
    }[name]!
  }

  // The ORIGINAL runs with the target as `this` — never `target[name]`, which
  // would run a subclass override a second time.
  return {
    [name](this: CoreQueryClient, ...args: unknown[]): unknown {
      return original.apply(_target(this), args)
    },
  }[name]!
}

/**
 * @internal Define on `onto` a `_target`-routed wrapper for every method and
 * accessor `from` owns (its `constructor` and plain data fields excepted).
 */
export function _wrapMembers(from: object, onto: object): void {
  for (const name of Object.getOwnPropertyNames(from)) {
    const desc = Object.getOwnPropertyDescriptor(from, name)!
    if (name === 'constructor') continue
    if (typeof desc.value === 'function') {
      Object.defineProperty(onto, name, { ...desc, value: wrapMethod(name, desc.value as Method) })
    } else if (desc.get !== undefined || desc.set !== undefined) {
      const { get, set } = desc
      const routed: PropertyDescriptor = { configurable: desc.configurable!, enumerable: desc.enumerable! }
      if (get !== undefined) {
        routed.get = function (this: CoreQueryClient): unknown {
          return get.call(_target(this))
        }
      }
      if (set !== undefined) {
        routed.set = function (this: CoreQueryClient, value: unknown): void {
          set.call(_target(this), value)
        }
      }
      Object.defineProperty(onto, name, routed)
    }
  }
}

// Route every TanStack member through `_target`. Enumerated from TanStack's
// prototype, so a method or accessor added in a later TanStack version is
// covered too; `request-client-shape.test.ts` fails if TanStack moves state
// anywhere enumeration cannot see (an own field, an inherited base class).
_wrapMembers(proto, QueryClient.prototype)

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
 * from this package, the client it resolves to NOW — this request's own client
 * during a server request, the instance itself otherwise. Resolving once at
 * setup means a server render's observers talk to the request's client
 * directly; in a browser it is the instance, whose methods go through the
 * wrappers (one request-owner null check per call).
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

import { _hasRequestOwnerReader, _requestOwner } from '@pyreon/reactivity/internal'
import type {
  DefaultError,
  DehydratedState,
  DehydrateOptions,
  FetchQueryOptions,
  MutationCacheConfig,
  Query,
  QueryCacheConfig,
  QueryClientConfig as CoreQueryClientConfig,
  QueryFilters,
  QueryKey,
} from '@tanstack/query-core'
import {
  dehydrate as coreDehydrate,
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
} from '@tanstack/query-core'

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
//   anything they await), the call runs on that request's own client (its
//   "stand-in"), created on first use and cleared when the request ends;
// - otherwise (a browser, a script, a server outside any request) it runs on
//   the instance itself.
//
// Deny by default: a stand-in starts EMPTY. Nothing written to the instance
// outside a request (an API route, a server action, middleware, startup code)
// is rendered by a request, and Pyreon's `dehydrate` outside a request returns
// only seeded data. Public data every request may start from goes in through
// one explicit method, `prefetchForEveryRequest`, called outside any request:
// it fetches in a private client (always running its `queryFn`, never reading
// cached data) and keeps a deep-copied seed of the data (no `queryFn`, no
// context) apart from the cache ordinary calls write.
//
// The client's default caches are Pyreon's, and a plain TanStack cache passed
// in is adopted, so a cache captured with `getQueryCache()` at module scope is
// request-scoped too.
//
// A stand-in is a plain TanStack client (constructed by TanStack's constructor
// only, so the user's constructors never run again). When the user's class or
// instance overrides a TanStack member, the stand-in forwards that member to
// the override with `this` = the user's ORIGINAL instance, so `#private`
// fields and instance fields work; inside the override, `super.x()` and
// `this.x()` reach Pyreon's wrappers on the user's instance, which route back
// to the same stand-in and run TanStack's own method there (never the override
// again). Pyreon's `QueryCache` / `MutationCache` are request-scoped the same
// way, so a cache subclass works too.
//
// Prototype wrappers, not a Proxy: TanStack keeps its state in `#private`
// fields, which only work with `this` set to a real instance.

/** Options for {@link QueryClient}: TanStack's, plus the server opt-out. */
export interface QueryClientConfig extends CoreQueryClientConfig {
  /**
   * Server only. Let every server request read and write this one client's
   * cache. Only for a client that caches data that is the same for every
   * visitor (public content): whatever any request or any code outside a
   * request puts in it, every later request renders and dehydrates. No effect
   * in a browser. For public data on an otherwise request-scoped client, use
   * {@link QueryClient.prefetchForEveryRequest} instead.
   */
  shareAcrossRequests?: boolean | undefined
}

type Fn = (this: object, ...args: unknown[]) => unknown
type Members = Record<PropertyKey, unknown>
type RequestScope = NonNullable<ReturnType<typeof _requestOwner>>
type AnyCache = CoreQueryCache | CoreMutationCache

/** Per request-scoped object: its stand-in for each request. Absent = shared (`shareAcrossRequests`). */
const _perRequest = new WeakMap<object, WeakMap<RequestScope, object>>()

/** A stand-in → the user's object it stands in for. */
const _baseOf = new WeakMap<object, object>()

/**
 * Per client: its seed store, a plain TanStack client holding data only (no
 * queryFn). Evicted by `removeQueries` / `resetQueries` / `clear` outside a
 * request, and dropped with the client; in a browser it is moved into the
 * client and dropped at `mount()`.
 */
const _seeds = new WeakMap<CoreQueryClient, CoreQueryClient>()

/** Clients mounted where no request reader exists (a browser): they no longer keep a seed. */
const _browser = new WeakSet<object>()

/** Dev only: queries created on a server outside any request (to catch one used inside a request). */
const _outsideQueries: WeakSet<object> | null = process.env.NODE_ENV !== 'production' ? new WeakSet() : null

/** Per query cache (a stand-in's, or the instance's): what it copies from the seed, and what a request removed. */
interface SeedState {
  base: CoreQueryClient
  client: CoreQueryClient
  removed: Set<string> | null
  cleared: boolean
  copying: boolean
}

const _seedState = new WeakMap<object, SeedState>()

/** Dev only: per object, the warnings already given. */
const _devWarned: WeakMap<object, Set<string>> | null =
  process.env.NODE_ENV !== 'production' ? new WeakMap() : null

/** Dev only: inside a call that already went through the outside-a-request check. */
let _devNested = false

const clientProto = CoreQueryClient.prototype as unknown as Members & CoreQueryClient
const queryCacheProto = CoreQueryCache.prototype as unknown as Members & CoreQueryCache
const mutationCacheProto = CoreMutationCache.prototype as unknown as Members & CoreMutationCache

/** Every method name on `p` and the prototypes it inherits from (`constructor` excepted). */
function methodNames(p: object): string[] {
  const names: string[] = []
  for (let at: object | null = p; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    for (const name of Object.getOwnPropertyNames(at)) {
      if (name !== 'constructor' && !names.includes(name) && typeof Object.getOwnPropertyDescriptor(at, name)!.value === 'function') {
        names.push(name)
      }
    }
  }

  return names
}

/**
 * One kind of request-scoped object (client, query cache, mutation cache):
 * TanStack's prototype, the prototype stand-ins get (`request`: TanStack's
 * plus request behaviour), the one that also forwards to a user's overrides
 * (`forward`), and Pyreon's prototype (`scoped`, the wrappers).
 */
interface Kind {
  core: Members
  names: string[]
  request: Members
  forward: Members
  scoped: Members
  /** Own fields TanStack's constructor creates (never an override). */
  own: ReadonlySet<PropertyKey>
  /** Constructors for `Reflect.construct`'s new.target (only their `prototype` is used). */
  Request: new () => object
  Forward: new () => object
}

function ctorFor(prototype: object): new () => object {
  const Ctor = function () {} as unknown as new () => object
  Ctor.prototype = prototype

  return Ctor
}

function makeKind(core: Members, extra: Members, own: PropertyKey[]): Kind {
  const request = Object.assign(Object.create(core) as Members, extra)
  const forward = Object.create(request) as Members
  const kind: Kind = {
    core,
    names: methodNames(core),
    request,
    forward,
    scoped: core,
    own: new Set(own),
    Request: ctorFor(request),
    Forward: ctorFor(forward),
  }
  for (const name of kind.names) {
    const impl = request[name] as Fn
    forward[name] = {
      [name](this: object, ...args: unknown[]): unknown {
        const base = _baseOf.get(this) as Members
        const method = base[name] as Fn
        // Not overridden (Pyreon's wrapper), or this stand-in used outside its
        // own request: TanStack's own. Otherwise the user's override, on the
        // user's instance; its `super` calls route back to this stand-in.
        return method === kind.scoped[name] || _current(base) !== this ? impl.apply(this, args) : method.apply(base, args)
      },
    }[name]
  }

  return kind
}

/** The stand-in for `base` in the current request, if it has one. */
function _current(base: object): object | undefined {
  const request = _requestOwner()

  return request === null ? undefined : _perRequest.get(base)?.get(request)
}

/** `getQueryDefaults` / `getMutationDefaults`: the request's own registrations over the user's client's. */
function defaultsReadThrough(name: 'getQueryDefaults' | 'getMutationDefaults'): Fn {
  const core = clientProto[name] as Fn

  return {
    [name](this: object, ...args: unknown[]): unknown {
      const own = core.apply(this, args) as object
      const base = _baseOf.get(this)
      if (base === undefined) return own
      const shared = core.apply(base, args) as Members
      if (process.env.NODE_ENV !== 'production') devWarnDefaultData(base, shared)

      return { ...shared, ...own }
    },
  }[name]!
}

/**
 * Seeded entries matching `filters`: outside a request (on the user's client)
 * they are dropped from the seed; inside one (on a stand-in) they are hidden
 * from that request only.
 */
function retractSeed(client: CoreQueryClient, filters?: QueryFilters): void {
  const base = _baseOf.get(client) as CoreQueryClient | undefined
  const seed = _seeds.get(base ?? client)
  if (seed === undefined) return
  const cache = seed.getQueryCache()
  for (const q of cache.findAll(filters)) {
    if (base === undefined) cache.remove(q)
    // A stand-in client's query cache always has its seed state (`deriveClient`).
    else (_seedState.get(clientProto.getQueryCache.call(client))!.removed ??= new Set()).add(q.queryHash)
  }
}

/**
 * Dev only, a query cache's `notify`: a query created on a server OUTSIDE any
 * request (a `QueryObserver` built at module scope) that is then used inside
 * one carries data no request wrote. Its events reach the request's cache.
 */
function devNotify(this: CoreQueryCache, event: { type: string; query?: object }): void {
  const query = event.query
  const base = _baseOf.get(this)
  if (query !== undefined && process.env.NODE_ENV !== 'production') {
    if (base === undefined) {
      if (_requestOwner() === null && _hasRequestOwnerReader()) _outsideQueries!.add(query)
    } else if (event.type !== 'removed' && _outsideQueries!.has(query) && devOnce(base, 'outside-object')) {
      // oxlint-disable-next-line no-console
      console.warn(
        '[Pyreon] A query created OUTSIDE any server request (by a QueryObserver or a cache kept at module scope) ' +
          'was used inside a request. It carries the data of the code that created it, and a later request can ' +
          'read what this one does with it. Observers, queries and caches are request objects on a server: create ' +
          'them inside the request (the hooks do), never at module scope.',
      )
    }
  }
  queryCacheProto.notify.call(this, event as never)
}

/** Dev only: query defaults read by a request carry data (`initialData` / `placeholderData`). */
function devWarnDefaultData(base: object, defaults: Members | undefined): void {
  if (
    process.env.NODE_ENV !== 'production' &&
    defaults !== undefined &&
    (defaults.initialData !== undefined || defaults.placeholderData !== undefined) &&
    devOnce(base, 'default-data')
  ) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A server request used query defaults that carry data (`initialData` / `placeholderData` from ' +
        '`setQueryDefaults` or `defaultOptions`). Defaults are shared configuration: every request gets them. ' +
        'If the value is the same for every visitor this is fine; if it is one visitor\'s data, pass it in that ' +
        'request\'s own `useQuery` / `fetchQuery` options instead.',
    )
  }
}

/**
 * A plain TanStack cache passed to a `QueryClient` from this package is
 * ADOPTED: given Pyreon's prototype (same class underneath, so its state and
 * `instanceof` hold), so a reference to it is request-scoped like the default
 * cache. A subclass of TanStack's own cache is left alone (its overrides would
 * be bypassed); it is still given a per-request cache through the client.
 */
function adopt<T extends AnyCache>(cache: T | undefined, Scoped: { prototype: object }): T | undefined {
  if (cache !== undefined && Object.getPrototypeOf(cache) === Object.getPrototypeOf(Scoped.prototype)) {
    Object.setPrototypeOf(cache, Scoped.prototype)
    // `Subscribable` bound TanStack's `subscribe` as an own field: rebind the routed one.
    ;(cache as unknown as Members).subscribe = ((Scoped.prototype as Members).subscribe as Fn).bind(cache)
    _perRequest.set(cache, new WeakMap())
  }

  return cache
}

const clientKind = makeKind(
  clientProto,
  {
    getQueryDefaults: defaultsReadThrough('getQueryDefaults'),
    getMutationDefaults: defaultsReadThrough('getMutationDefaults'),
    removeQueries(this: CoreQueryClient, filters?: QueryFilters): void {
      clientProto.removeQueries.call(this, filters)
      retractSeed(this, filters)
    },
    resetQueries(this: CoreQueryClient, ...args: unknown[]): Promise<void> {
      // Outside a request: a reset seeded query is no longer served. Inside one,
      // a reset restores the request's copy to its seeded state (TanStack's reset).
      if (!_baseOf.has(this)) retractSeed(this, args[0] as QueryFilters | undefined)

      return (clientProto.resetQueries as Fn).apply(this, args) as Promise<void>
    },
    clear(this: CoreQueryClient): void {
      clientProto.clear.call(this)
      if (!_baseOf.has(this)) _seeds.delete(this)
    },
    mount(this: CoreQueryClient): void {
      clientProto.mount.call(this)
      // Mounted with no request reader: a browser. Its seed moves into the
      // client (the data stays readable) and is dropped, so a browser never
      // keeps a second copy.
      if (_baseOf.has(this) || _hasRequestOwnerReader()) return
      _browser.add(this)
      const seed = _seeds.get(this)
      if (seed === undefined) return
      const cache = clientProto.getQueryCache.call(this)
      for (const q of seed.getQueryCache().getAll()) (queryCacheKind.request.get as Fn).call(cache, q.queryHash)
      _seeds.delete(this)
    },
  },
  [],
)

const queryCacheKind = makeKind(
  queryCacheProto,
  {
    /**
     * A miss copies the query from the client's seed (`prefetchForEveryRequest`):
     * a NEW query of the request with a deep copy of the data and only the key
     * (the request's own options supply its `queryFn`). Not after the request
     * removed it or cleared the cache. `get` is what `build` (hooks,
     * `fetchQuery`, `setQueryData`), `getQueryData` and `hydrate` look up
     * through; `getAll` / `findAll` see only what the request has read.
     */
    get(this: CoreQueryCache, queryHash: string): Query<unknown, unknown> | undefined {
      const own = queryCacheProto.get.call(this, queryHash)
      const state = _seedState.get(this)
      if (own !== undefined || state === undefined || state.copying || state.cleared || state.removed?.has(queryHash)) {
        return own
      }
      const from = _seeds.get(state.base)?.getQueryCache().get(queryHash)
      if (from === undefined) {
        if (process.env.NODE_ENV !== 'production' && _baseOf.has(this)) devWarnNotSeeded(state.base, queryHash)

        return undefined
      }
      state.copying = true
      try {
        return queryCacheProto.build.call(
          this,
          state.client,
          { queryKey: structuredClone(from.queryKey), queryHash },
          {
            ...from.state,
            data: structuredClone(from.state.data),
            fetchStatus: 'idle',
            fetchFailureCount: 0,
            fetchFailureReason: null,
            fetchMeta: null,
          },
        ) as Query<unknown, unknown>
      } finally {
        state.copying = false
      }
    },
    // A request's removal hides the seed for that request only. On the
    // instance a removal (gc included) only drops its copy: the seed is
    // retracted by the client's `removeQueries` / `resetQueries` / `clear`.
    remove(this: CoreQueryCache, query: Query): void {
      const state = _baseOf.has(this) ? _seedState.get(this) : undefined
      if (state !== undefined) (state.removed ??= new Set()).add(query.queryHash)
      queryCacheProto.remove.call(this, query)
    },
    clear(this: CoreQueryCache): void {
      const state = _baseOf.has(this) ? _seedState.get(this) : undefined
      if (state !== undefined) state.cleared = true
      queryCacheProto.clear.call(this)
    },
    ...(process.env.NODE_ENV !== 'production' ? { notify: devNotify } : {}),
  },
  // `Subscribable`'s constructor binds `subscribe` as an own field.
  ['config', 'listeners', 'subscribe'],
)

const mutationCacheKind = makeKind(mutationCacheProto, {}, ['config', 'listeners', 'subscribe'])

function kindOf(obj: object): Kind {
  return obj instanceof CoreQueryClient ? clientKind : obj instanceof CoreQueryCache ? queryCacheKind : mutationCacheKind
}

/** Does `obj` (or its class, below `stop`) override a TanStack member of its kind? */
function overrides(obj: object, stop: object, kind: Kind): boolean {
  if (Reflect.ownKeys(obj).some((key) => !kind.own.has(key) && kind.names.includes(key as string))) return true
  for (let at = Object.getPrototypeOf(obj) as object | null; at !== null && at !== stop; at = Object.getPrototypeOf(at)) {
    if (Object.getOwnPropertyNames(at).some((name) => kind.names.includes(name))) return true
  }

  return false
}

/** The stand-in for `base` in `request`, created on first use and cleared when the request ends. */
function standIn(base: object, request: RequestScope): object {
  let perRequest = _perRequest.get(base)
  if (perRequest === undefined) _perRequest.set(base, (perRequest = new WeakMap()))
  let own = perRequest.get(request)
  if (own === undefined) {
    const kind = kindOf(base)
    const created = base instanceof CoreQueryClient ? deriveClient(base, request) : deriveCache(base as AnyCache, kind)
    own = created
    // The entry stays until the request scope is collected, so a late call
    // inside the same async context (a fetch settling after the response)
    // reaches this cleared stand-in, never the user's object.
    perRequest.set(request, created)
    // Request over (rendered, thrown or aborted): drop its queries, gc timers
    // and observers. TanStack's own `clear`: a user override is not cleanup.
    const clear = (kind.request as { clear: (this: object) => void }).clear
    request.add(() => clear.call(created))
  }

  return own
}

/**
 * A request's cache standing in for the user's: TanStack's class and the
 * user's `config`, and every event forwarded to the user's cache (its
 * listeners, and its `notify` override if it has one). A subclass of Pyreon's
 * cache forwards its overrides (see the header); a subclass of TanStack's own
 * cannot be routed, so only its `notify` and `config` apply (dev mode says so).
 */
function deriveCache(cache: AnyCache, kind: Kind): AnyCache {
  const routed = cache instanceof QueryCache || cache instanceof MutationCache
  if (process.env.NODE_ENV !== 'production' && !routed && overrides(cache, kind.core, kind) && devOnce(cache, 'cache')) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryCache/MutationCache subclass extends the class from `@tanstack/query-core`, so during a ' +
        'server request its method overrides other than `notify` do not run (each request gets its own cache with ' +
        'your `config`). Extend `QueryCache` / `MutationCache` from `@pyreon/query` instead: their overrides run ' +
        'per request.',
    )
  }
  const Core = cache instanceof CoreQueryCache ? CoreQueryCache : CoreMutationCache
  const derived = Reflect.construct(
    Core,
    [cache.config],
    routed && overrides(cache, kind.scoped, kind) ? kind.Forward : kind.Request,
  ) as AnyCache
  _baseOf.set(derived, cache)
  // Pyreon's cache: TanStack's notify on it (its override already ran on the
  // stand-in, which forwards to it). TanStack's: its own `notify`, override and all.
  const notify = kind.core.notify as (this: AnyCache, event: unknown) => void
  ;(kind.core.subscribe as (this: AnyCache, listener: (event: unknown) => void) => () => void).call(
    derived,
    routed ? (event) => notify.call(cache, event) : (event) => cache.notify(event as never),
  )

  return derived
}

/**
 * A request's client standing in for `base`: same default options, query and
 * mutation defaults read through `base` (registrations made during the request
 * win), the request's stand-ins for `base`'s caches, and forwarding to `base`'s
 * overrides when its class or instance has any.
 */
function deriveClient(base: CoreQueryClient, request: RequestScope): CoreQueryClient {
  const queryCache = standIn(clientProto.getQueryCache.call(base), request) as CoreQueryCache
  const defaultOptions = clientProto.getDefaultOptions.call(base)
  if (process.env.NODE_ENV !== 'production') devWarnDefaultData(base, defaultOptions.queries as Members | undefined)
  const derived = Reflect.construct(
    CoreQueryClient,
    [
      {
        defaultOptions,
        queryCache,
        mutationCache: standIn(clientProto.getMutationCache.call(base), request),
      },
    ],
    base instanceof QueryClient && overrides(base, QueryClient.prototype, clientKind)
      ? clientKind.Forward
      : clientKind.Request,
  ) as CoreQueryClient
  _baseOf.set(derived, base)
  if (!_seedState.has(queryCache)) {
    _seedState.set(queryCache, { base, client: derived, removed: null, cleared: false, copying: false })
  }

  return derived
}

/** Dev only: true the first time `key` is reported for `obj`. */
function devOnce(obj: object, key: string): boolean {
  let warned = _devWarned!.get(obj)
  if (warned === undefined) _devWarned!.set(obj, (warned = new Set()))
  if (warned.has(key)) return false
  warned.add(key)

  return true
}

const FIXES =
  'For data that is the same for every visitor, call `client.prefetchForEveryRequest(options)` at server startup: ' +
  "every request starts from a copy of it. For one visitor's data, run the code inside `runWithRequestContext` from " +
  "`@pyreon/runtime-server` (the prefetch AND the render), so it uses that request's own client, or create a " +
  'client per call (`new QueryClient()`).'

/** A request missed a query the user's client holds (written outside any request). */
function devWarnNotSeeded(base: CoreQueryClient, queryHash: string): void {
  const held = queryCacheProto.get.call(clientProto.getQueryCache.call(base), queryHash)
  if (process.env.NODE_ENV !== 'production' && held?.state.status === 'success' && devOnce(base, 'not-seeded')) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] A server request did not get the data this QueryClient holds for ${queryHash}: it was written ` +
        'OUTSIDE any request (startup code, an API route, a server action, middleware), and nothing written there ' +
        `reaches a page, because one visitor's data could reach another. ${FIXES}`,
    )
  }
}

/** Configuration, plumbing and removals: they hand no data out, never reported outside a request. */
const QUIET = new Set([
  'removeQueries',
  'resetQueries',
  'clear',
  'mount',
  'unmount',
  'getQueryCache',
  'getMutationCache',
  'getDefaultOptions',
  'setDefaultOptions',
  'getQueryDefaults',
  'setQueryDefaults',
  'getMutationDefaults',
  'setMutationDefaults',
  'defaultQueryOptions',
  'defaultMutationOptions',
])

/** Dev only: a client method called on a server outside any request. Once per (client, method). */
function devOutside(obj: object, name: string, impl: Fn, args: unknown[]): unknown {
  if (_devNested || !(obj instanceof QueryClient) || !_perRequest.has(obj) || !_hasRequestOwnerReader()) {
    return impl.apply(obj, args)
  }
  if (process.env.NODE_ENV !== 'production' && !QUIET.has(name) && devOnce(obj, name)) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] QueryClient.${name}() ran on the server OUTSIDE a request (startup code, an API route, a server ` +
        "action, middleware, or a callback that lost its request's async context). There the client is ONE cache " +
        "shared by every such caller, so if this code handles one visitor's data, one visitor's data can be " +
        'returned to another. A request never renders it, and `dehydrate` from `@pyreon/query` outside a request ' +
        `returns only seeded data, but code here that sends what it reads sends it. ${FIXES}`,
    )
  }
  // The methods TanStack calls inside this one (a reset's refetch) are part of it: not reported.
  _devNested = true
  try {
    return impl.apply(obj, args)
  } finally {
    _devNested = false
  }
}

/** The object a call on `obj` runs on: this request's stand-in during a server request, otherwise `obj`. */
function _target(obj: object): object {
  const request = _requestOwner()

  return request === null || !_perRequest.has(obj) ? obj : standIn(obj, request)
}

function wrapMethod(name: string, impl: Fn): Fn {
  return {
    [name](this: object, ...args: unknown[]): unknown {
      const target = _target(this)
      // `_devWarned` is null in production and tested FIRST: this runs on every
      // call, and an unbundled server reads `process.env` at a cost.
      if (target === this && _devWarned !== null && process.env.NODE_ENV !== 'production') {
        return devOutside(this, name, impl, args)
      }

      return impl.apply(target, args)
    },
  }[name]!
}

/**
 * @internal Define on `onto` a `_target`-routed wrapper for every method and
 * accessor `from` owns (its `constructor` and plain data fields excepted). A
 * method runs `impl`'s version of it (TanStack's, plus request behaviour).
 */
export function _wrapMembers(from: object, onto: object, impl: object = from): void {
  for (const name of Object.getOwnPropertyNames(from)) {
    const desc = Object.getOwnPropertyDescriptor(from, name)!
    if (name === 'constructor' || Object.prototype.hasOwnProperty.call(onto, name)) continue
    if (typeof desc.value === 'function') {
      Object.defineProperty(onto, name, { ...desc, value: wrapMethod(name, (impl as Members)[name] as Fn) })
    } else if (desc.get !== undefined || desc.set !== undefined) {
      const { get, set } = desc
      const routed: PropertyDescriptor = { configurable: desc.configurable!, enumerable: desc.enumerable! }
      if (get !== undefined) {
        routed.get = function (this: object): unknown {
          return get.call(_target(this))
        }
      }
      if (set !== undefined) {
        routed.set = function (this: object, value: unknown): void {
          set.call(_target(this), value)
        }
      }
      Object.defineProperty(onto, name, routed)
    }
  }
}

/** Wrap `core` and every prototype it inherits from, nearest first (so the nearest definition wins). */
function wrapChain(core: object, onto: object, impl: object): void {
  for (let at: object | null = core; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
    _wrapMembers(at, onto, impl)
  }
}

/**
 * TanStack's `QueryClient`, request-scoped on a server.
 *
 * In a browser (and anywhere outside a server request) it is TanStack's
 * client. During a server request every method runs on that request's own
 * client — created on first use (with this client's options, query/mutation
 * defaults, caches' config and subscribers, and its subclass's overrides run on
 * this instance), starting EMPTY except for {@link prefetchForEveryRequest}
 * data, and cleared when the request ends — so a client created at module
 * scope can be used from components, route loaders, `dehydrate`, context and
 * devtools without one visitor's data reaching another. Its caches (Pyreon's
 * `QueryCache` / `MutationCache` by default) are request-scoped the same way.
 * What code outside a request writes to it is never rendered by a request.
 * Pass `shareAcrossRequests: true` only for a client that caches public data
 * for everyone.
 *
 * @example
 * export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
 */
export class QueryClient extends CoreQueryClient {
  constructor(config: QueryClientConfig = {}) {
    const { shareAcrossRequests, ...core } = config
    super({
      ...core,
      queryCache: adopt(core.queryCache, QueryCache) ?? new QueryCache(),
      mutationCache: adopt(core.mutationCache, MutationCache) ?? new MutationCache(),
    })
    const queryCache = clientProto.getQueryCache.call(this)
    if (shareAcrossRequests !== true) {
      _perRequest.set(this, new WeakMap())
      // Outside a request, the instance reads seeded queries through on a miss too.
      _seedState.set(queryCache, { base: this, client: this, removed: null, cleared: false, copying: false })
    } else {
      // Shared on purpose: its caches are shared too, even Pyreon's.
      _perRequest.delete(queryCache)
      _perRequest.delete(clientProto.getMutationCache.call(this))
    }
  }

  /**
   * Fetch PUBLIC data and let every server request start from it. Call it
   * outside any request (server startup, a refresh timer); inside a request it
   * throws.
   *
   * It always runs `options.queryFn` (with this client's defaults) in a private
   * client, never reusing data this client or any request already holds, and
   * keeps the result as a seed: each request that reads this query gets its own
   * deep copy (`structuredClone`) of the data, with its `dataUpdatedAt` (so
   * `staleTime` applies) and WITHOUT this call's `queryFn` or context — a
   * refetch inside a request uses that request's own options. Code outside a
   * request reads it through this client too; in a browser it is moved into the
   * client at `mount()`.
   *
   * Call it again to refresh the seed. If the fetch fails the promise rejects
   * and the previous seed, if any, is kept (dev mode warns). `removeQueries` /
   * `resetQueries` / `clear` called outside a request drop matching seeds; inside
   * a request they apply to that request only. The seed is never collected
   * otherwise, so seed a bounded set of keys (not one per id).
   *
   * The data is shown to every visitor: never use it for per-user data. Data
   * `structuredClone` cannot copy (functions, symbols, DOM nodes) is refused:
   * the promise rejects and nothing is seeded. Class instances are copied as
   * plain objects.
   *
   * @example
   * // server startup
   * await queryClient.prefetchForEveryRequest({ queryKey: ['site-config'], queryFn: loadSiteConfig })
   */
  async prefetchForEveryRequest<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
  >(options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>): Promise<void> {
    if (_requestOwner() !== null) {
      throw new Error(
        '[Pyreon] prefetchForEveryRequest() was called inside a server request. What it fetches is shown to EVERY ' +
          "later request, so inside one visitor's request it could hand that visitor's data to everyone. Call it " +
          'outside any request (at server startup or from a refresh timer), or use `prefetchQuery` / ' +
          '`ensureQueryData` for data this request needs.',
      )
    }
    // This client's defaults (configuration, not data); never its cached data or initialData.
    const resolved = clientProto.defaultQueryOptions.call(this, options as never)
    const { queryHash, queryKey } = resolved
    const seed = _seeds.get(this)
    const fetcher = new CoreQueryClient()
    let data: unknown
    try {
      data = await fetcher.fetchQuery({ ...resolved, initialData: undefined, staleTime: 0, gcTime: Infinity } as never)
    } catch (error) {
      const kept = seed?.getQueryCache().get(queryHash)
      if (process.env.NODE_ENV !== 'production' && kept !== undefined) {
        // oxlint-disable-next-line no-console
        console.warn(
          `[Pyreon] prefetchForEveryRequest(${queryHash}) failed; every request keeps getting the data fetched at ` +
            `${new Date(kept.state.dataUpdatedAt).toISOString()}. To stop serving it, call ` +
            '`client.removeQueries({ queryKey })` outside a request.',
        )
      }
      throw error
    }
    // Looked up by hash: built under THIS client's `queryKeyHashFn`.
    const updatedAt = fetcher.getQueryCache().get(queryHash)!.state.dataUpdatedAt
    let copy: unknown
    try {
      copy = structuredClone(data)
    } catch (error) {
      throw new Error(
        `[Pyreon] prefetchForEveryRequest(${queryHash}): the data cannot be copied for each request ` +
          `(structuredClone: ${(error as Error).message}). Return plain data (objects, arrays, strings, numbers, ` +
          'Dates, Maps, Sets), not functions or values that need their prototype.',
        { cause: error },
      )
    }
    // A shared client, or a browser after mount: an ordinary write.
    if (!_perRequest.has(this) || _browser.has(this)) {
      clientProto.setQueryData.call(this, queryKey, copy, { updatedAt })

      return
    }
    let store = seed
    if (store === undefined) _seeds.set(this, (store = new CoreQueryClient()))
    // Built under THIS client's hash (its `queryKeyHashFn`), with the key and data only.
    store
      .getQueryCache()
      .build(store, { queryKey, queryHash, gcTime: Infinity })
      .setData(copy, { updatedAt, manual: true })
  }
}

/** TanStack's `QueryCache`, request-scoped on a server like {@link QueryClient} (so a subclass's overrides run per request). */
export class QueryCache extends CoreQueryCache {
  constructor(config?: QueryCacheConfig) {
    super(config)
    _perRequest.set(this, new WeakMap())
  }
}

/** TanStack's `MutationCache`, request-scoped on a server like {@link QueryClient}. */
export class MutationCache extends CoreMutationCache {
  constructor(config?: MutationCacheConfig) {
    super(config)
    _perRequest.set(this, new WeakMap())
  }
}

clientKind.scoped = QueryClient.prototype as unknown as Members
queryCacheKind.scoped = QueryCache.prototype as unknown as Members
mutationCacheKind.scoped = MutationCache.prototype as unknown as Members

// Route every TanStack member through `_target`. Enumerated from TanStack's
// prototypes, so a method or accessor added in a later TanStack version is
// covered too; `request-client-shape.test.ts` fails if TanStack moves state
// anywhere enumeration cannot see (an own field).
wrapChain(clientProto, QueryClient.prototype, clientKind.request)
wrapChain(queryCacheProto, QueryCache.prototype, queryCacheKind.request)
wrapChain(mutationCacheProto, MutationCache.prototype, mutationCacheKind.request)

/**
 * TanStack's `dehydrate`, request-aware. Inside a server request (or in a
 * browser, or for a `shareAcrossRequests` client) it is TanStack's. On a server
 * OUTSIDE any request, a request-scoped client is shared by every caller there,
 * so it returns only the data seeded with `prefetchForEveryRequest` (public by
 * definition), never what other code wrote to the client; dev mode warns. To
 * dehydrate a page's data, call it inside the same `runWithRequestContext` as
 * the render.
 */
export function dehydrate(client: CoreQueryClient, options: DehydrateOptions = {}): DehydratedState {
  if (!(client instanceof QueryClient) || !_perRequest.has(client) || _requestOwner() !== null || !_hasRequestOwnerReader()) {
    return coreDehydrate(client, options)
  }
  if (process.env.NODE_ENV !== 'production' && devOnce(client, 'dehydrate')) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] dehydrate(client) ran on the server OUTSIDE a request, where this client is shared by every caller, ' +
        'so it returned only the data seeded with `prefetchForEveryRequest`. To dehydrate a page, call it inside ' +
        'the same `runWithRequestContext` (from `@pyreon/runtime-server`) as the render, or during the render.',
    )
  }
  const seed = _seeds.get(client)
  if (seed === undefined) return { mutations: [], queries: [] }
  const { serializeData, ...rest } = { ...clientProto.getDefaultOptions.call(client).dehydrate, ...options }

  return coreDehydrate(seed, {
    ...rest,
    shouldDehydrateMutation: () => false,
    // A copy: the caller never holds the seed's own objects.
    serializeData: (data: unknown) => (serializeData ? serializeData(structuredClone(data)) : structuredClone(data)),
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
  if (process.env.NODE_ENV !== 'production' && devOnce(client, 'tanstack')) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryClient from `@tanstack/query-core` was provided during a server request. Hooks get a ' +
        'per-request copy, but code that calls this client directly (a loader, `dehydrate(client)`) reads and ' +
        'writes one cache shared by every request. Import `QueryClient` from `@pyreon/query` instead: it is ' +
        'request-scoped on the server.',
    )
  }

  return standIn(client, request) as CoreQueryClient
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
  return client instanceof QueryClient ? (_target(client) as CoreQueryClient) : _requestClient(client)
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

import { _hasRequestOwnerReader, _requestOwner } from '@pyreon/reactivity/internal'
import type { DehydratedState, DehydrateOptions } from '@tanstack/query-core'
import {
  defaultShouldDehydrateMutation,
  defaultShouldDehydrateQuery,
  dehydrate as coreDehydrate,
  MutationCache as CoreMutationCache,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
} from '@tanstack/query-core'
import { _claimed, _installRequestScoping, _scoped, MutationCache, type PyreonDehydrateOptions, QueryCache, QueryClient } from './client'

export type { PyreonDehydrateOptions, QueryClientConfig } from './client'
export { _hookClient, _requestClient, defineQueryClient, dehydrate, MutationCache, QueryCache, QueryClient } from './client'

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
// is rendered by a request, and Pyreon's `dehydrate` outside a request on a
// server returns an empty state.
//
// The client's default caches are Pyreon's `QueryCache` / `MutationCache`,
// request-scoped the same way, and `getQueryCache()` returns that same object
// inside a request too, so a cache captured at module scope or kept from a
// request is request-scoped. No routed method hands user code a request's
// private copy: a request's caches build queries and mutations with the user's
// client, so the `client` in a `queryFn` / `mutationFn` context routes as well. A plain TanStack cache passed in is left
// untouched: each request gets a cache built from it (its config, events
// forwarded to its listeners); a reference to the plain cache itself is not
// request-scoped (dev mode says so).
//
// A stand-in is a plain TanStack client (constructed by TanStack's constructor
// only, so the user's constructors never run again). When the user's class or
// instance overrides a TanStack member, the stand-in forwards that member to
// the override with `this` = the user's ORIGINAL instance, so `#private`
// fields and instance fields work; inside the override, `super.x()` and
// `this.x()` reach Pyreon's wrappers on the user's instance, which route back
// to the same stand-in and run TanStack's own method there (never the override
// again).
//
// Prototype wrappers, not a Proxy: TanStack keeps its state in `#private`
// fields, which only work with `this` set to a real instance.
//
// SERVER ONLY. The classes live in `./client`, shared by both package entries;
// this module is reached only from the default (server) entry, which calls
// `installRequestScoping()` at load. The browser entry never imports it, so a
// browser bundle carries none of it (#5019).

type Fn = (this: object, ...args: unknown[]) => unknown
type Members = Record<PropertyKey, unknown>
type RequestScope = NonNullable<ReturnType<typeof _requestOwner>>
type AnyCache = CoreQueryCache | CoreMutationCache

/** Per object: its stand-in for each request. */
const _perRequest = new WeakMap<object, WeakMap<RequestScope, object>>()

/** A stand-in → the user's object it stands in for. */
const _baseOf = new WeakMap<object, object>()

/** Dev only: queries created on a server outside any request (to catch one used inside a request). */
const _outsideQueries: WeakSet<object> | null = process.env.NODE_ENV !== 'production' ? new WeakSet() : null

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

/**
 * Dev only, a request's query cache `get`: a miss for a query the user's cache
 * holds with data (written outside any request, e.g. TanStack's bare
 * custom-server recipe: `prefetchQuery` at startup, then render) says why the
 * request does not get it.
 */
function devGet(this: CoreQueryCache, queryHash: string): unknown {
  const own = queryCacheProto.get.call(this, queryHash)
  const base = _baseOf.get(this) as CoreQueryCache | undefined
  if (process.env.NODE_ENV !== 'production' && own === undefined && base !== undefined) {
    const held = queryCacheProto.get.call(base, queryHash)
    if (held?.state.status === 'success' && devOnce(base, 'not-shared')) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] A server request did not get the data this QueryClient holds for ${queryHash}: it was written ` +
          'OUTSIDE any request (startup code, an API route, a server action, middleware), and nothing written there ' +
          `reaches a page, because one visitor's data could reach another. ${FIXES}`,
      )
    }
  }

  return own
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

const clientKind = makeKind(
  clientProto,
  {
    getQueryDefaults: defaultsReadThrough('getQueryDefaults'),
    getMutationDefaults: defaultsReadThrough('getMutationDefaults'),
  },
  [],
)

/**
 * A request's cache builds its queries and mutations with the USER's client
 * (the Pyreon instance its client stands in for), so the `client` TanStack
 * passes to a `queryFn` / `mutationFn` / mutation callback is the routing
 * instance, never the request's copy: kept past the request it reaches the
 * caller's own request (or the instance), not this one. Options and defaults
 * resolve through that instance's wrappers to the same request's client. A
 * query still belongs to the cache that built it (`_building`).
 */
function buildOwned(core: Fn): Fn {
  return function build(this: object, ...args: unknown[]): unknown {
    const [client, ...rest] = args as [CoreQueryClient, ...unknown[]]
    if (!_baseOf.has(this)) return core.call(this, client, ...rest)
    const base = _baseOf.get(client)
    const owner = base instanceof QueryClient ? base : client
    if (!(this instanceof CoreQueryCache)) return recordBuilt(this, core.call(this, owner, ...rest) as object)
    const outer = _building
    _building = this
    try {
      return recordBuilt(this, core.call(this, owner, ...rest) as object)
    } finally {
      _building = outer
    }
  }
}

/**
 * A request cache built (or found) `built` from a frame that is not the
 * render's (middleware, or work it left running): record it as created
 * outside the render (#5031 review rounds 4 and 5), whatever fills it
 * (`initialData`, `hydrate()`, a fetch, `setQueryData`, a mutation's
 * variables), so it is denied from the page and the render reading it marks
 * the request.
 */
function recordBuilt(cache: object, built: object): object {
  const seam = phaseSeam()
  if (seam === undefined || seam.phase() !== 1) return built
  if (!_createdBeforeRender.has(built)) {
    _createdBeforeRender.add(built)
    _cachesWithPre.add(cache)
    seam.createdBeforeRender(readReason(built))
  }
  // Middleware work still running after the render began (#5031 round 5): a
  // late write, never the render's own.
  if (seam.renderBegun()) seam.perVisitor(readReason(built))

  return built
}

/** The per-visitor reason for a query or mutation of a request cache. */
function readReason(item: object): string {
  const hash = (item as { queryHash?: string }).queryHash

  return hash === undefined ? 'query mutation' : `query ${hash}`
}

/**
 * The render looked up `found` in a request cache (`get`, `getAll`, and the
 * `find` / `findAll` / client reads built on them): a query or mutation
 * created before the render marks the request per-visitor (#5031 review
 * round 4). The data reaching the page is what counts, not how it was
 * written. One mark per request is enough.
 */
function readCheck<T>(cache: object, found: T): T {
  if (found === undefined || !_cachesWithPre.has(cache)) return found
  const seam = phaseSeam()
  if (seam === undefined || seam.phase() !== 2) return found
  const hit = Array.isArray(found)
    ? (found as object[]).find((item) => _createdBeforeRender.has(item))
    : _createdBeforeRender.has(found as object)
      ? (found as object)
      : undefined
  if (hit !== undefined) {
    _cachesWithPre.delete(cache)
    seam.perVisitor(readReason(hit))
  }

  return found
}

/** A request cache's read (`get` / `getAll`), checked for pre-render entries. */
function readThrough(name: 'get' | 'getAll', core: Fn): Fn {
  return {
    [name](this: object, ...args: unknown[]): unknown {
      return readCheck(this, core.apply(this, args))
    },
  }[name]!
}

const queryCacheKind = makeKind(
  queryCacheProto,
  {
    build: buildOwned(queryCacheProto.build as Fn),
    get: readThrough('get', process.env.NODE_ENV !== 'production' ? (devGet as Fn) : (queryCacheProto.get as Fn)),
    getAll: readThrough('getAll', queryCacheProto.getAll as Fn),
    ...(process.env.NODE_ENV !== 'production' ? { notify: devNotify } : {}),
  },
  // `Subscribable`'s constructor binds `subscribe` as an own field.
  ['config', 'listeners', 'subscribe'],
)

const mutationCacheKind = makeKind(
  mutationCacheProto,
  { build: buildOwned(mutationCacheProto.build as Fn), getAll: readThrough('getAll', mutationCacheProto.getAll as Fn) },
  ['config', 'listeners', 'subscribe'],
)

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
    // A request's query cache: record which queries were filled before its render (#5012).
    if (created instanceof CoreQueryCache) {
      ;(queryCacheProto.subscribe as (this: object, listener: typeof trackPhase) => () => void).call(created, trackPhase)
    }
  }

  return own
}

/**
 * A request's cache standing in for the user's: TanStack's class and the
 * user's `config` (its constructor is not re-run), and every event forwarded
 * to the user's cache (its listeners, and its `notify` override if it has
 * one). A subclass of Pyreon's cache forwards its overrides (see the header);
 * for a plain TanStack cache only its `notify` and `config` apply.
 */
function deriveCache(cache: AnyCache, kind: Kind): AnyCache {
  const routed = cache instanceof QueryCache || cache instanceof MutationCache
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
  const defaultOptions = clientProto.getDefaultOptions.call(base)
  if (process.env.NODE_ENV !== 'production') devWarnDefaultData(base, defaultOptions.queries as Members | undefined)
  if (process.env.NODE_ENV !== 'production' && base instanceof QueryClient) {
    for (const cache of [clientProto.getQueryCache.call(base), clientProto.getMutationCache.call(base)]) {
      if (!(cache instanceof QueryCache || cache instanceof MutationCache)) devWarnPlainCache(cache)
    }
  }
  const derived = Reflect.construct(
    CoreQueryClient,
    [
      {
        defaultOptions,
        queryCache: standIn(clientProto.getQueryCache.call(base), request),
        mutationCache: standIn(clientProto.getMutationCache.call(base), request),
      },
    ],
    base instanceof QueryClient && overrides(base, QueryClient.prototype, clientKind)
      ? clientKind.Forward
      : clientKind.Request,
  ) as CoreQueryClient
  _baseOf.set(derived, base)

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
  'For data that is the same for every visitor, memoise the `queryFn` (keep the public value in a module-level ' +
  'cache, so each request resolves it from memory), or use a second client created with ' +
  '`shareAcrossRequests: true` for that public data only. For one visitor\'s data, run the code inside ' +
  '`runWithRequestContext` from `@pyreon/runtime-server` (the prefetch AND the render), so it uses that ' +
  "request's own client, or create a client per call (`new QueryClient()`)."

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
  if (_devNested || !(obj instanceof QueryClient) || !_scoped.has(obj) || !_hasRequestOwnerReader()) {
    return impl.apply(obj, args)
  }
  if (process.env.NODE_ENV !== 'production' && !QUIET.has(name) && devOnce(obj, name)) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] QueryClient.${name}() ran on the server OUTSIDE a request (startup code, an API route, a server ` +
        "action, middleware, or a callback that lost its request's async context). There the client is ONE cache " +
        "shared by every such caller, so if this code handles one visitor's data, one visitor's data can be " +
        'returned to another. A request never renders it, and `dehydrate` from `@pyreon/query` outside a request ' +
        `returns an empty state, but code here that sends what it reads sends it. ${FIXES}`,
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

  return request === null || !_scoped.has(obj) ? obj : standIn(obj, request)
}

// ─── Queries and mutations created before the page render (#5012) ───────────
// Deny by default: a query or mutation a request's middleware, API route or
// action CREATED before the page render (a permissions query warmed with a
// service key, `initialData`, `hydrate()`, a login mutation) is never
// dehydrated into that page, even by the app's own `dehydrate(client)` inside
// the render, unless `shouldDehydrateBeforeRender` lets the query through
// (mutations created before the render have no opt-in). The render LOOKING
// ONE UP (`getQueryData`, an observer, `useMutationState`, `dehydrate`) marks
// the request per-visitor (no shared cache stores the page), however its data
// got there (#5031 review round 4). A fetch or a write before the render marks
// it at once too, so a cache in front of the render (ISR) already knows.

/** The request phase seam `@pyreon/runtime-server` publishes (see `@pyreon/store`'s hydration.ts). */
interface RequestPhaseSeam {
  /** 0 outside a server request, 2 in its render's frame, 1 in any other frame of it. */
  phase(): number
  renderBegun(): boolean
  perVisitor(what: string): void
  createdBeforeRender(what: string): void
}

function phaseSeam(): RequestPhaseSeam | undefined {
  return (globalThis as { __PYREON_REQUEST_PHASE__?: RequestPhaseSeam }).__PYREON_REQUEST_PHASE__
}

/** Queries and mutations a request cache built before its request's render. Weak. */
const _createdBeforeRender = new WeakSet<object>()

/** Request caches holding an entry created before the render the render has not yet looked up. Weak. */
const _cachesWithPre = new WeakSet<object>()

interface CacheEvent {
  type: string
  query: object & { queryHash: string }
  action?: { type: string }
}

/** A request query cache's event: a fetch or a write before the render marks the request at once. */
function trackPhase(event: CacheEvent): void {
  if (event.type !== 'updated') return
  const action = event.action?.type
  if (action !== 'fetch' && action !== 'success') return
  const seam = phaseSeam()
  if (seam !== undefined && seam.phase() === 1) seam.perVisitor(readReason(event.query))
}

/** Set while a request's query cache builds a query: the cache that query belongs to (see `buildOwned`). */
let _building: CoreQueryCache | null = null

/**
 * `getQueryCache` / `getMutationCache` on a Pyreon client: the instance's OWN
 * cache when it is Pyreon's (it routes itself), so the same object comes back
 * inside and outside a request, as in TanStack, and one obtained during a
 * request and kept past it (a lazily loaded module's top level, `c ??= …`)
 * never pins that request's copy. A plain TanStack cache cannot route itself:
 * the request's copy is returned (a documented gap; dev warns).
 */
function wrapCacheGetter(name: string, impl: Fn): Fn {
  return {
    [name](this: object, ...args: unknown[]): unknown {
      // TanStack's `Query` constructor reads `client.getQueryCache()`: a query
      // built in a request's cache belongs to that cache.
      if (_building !== null && name === 'getQueryCache') return _building
      const own = impl.apply(this, args)
      if (own instanceof QueryCache || own instanceof MutationCache) return own

      return impl.apply(_target(this), args)
    },
  }[name]!
}

function wrapMethod(name: string, impl: Fn): Fn {
  if (name === 'getQueryCache' || name === 'getMutationCache') return wrapCacheGetter(name, impl)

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
 * Dev only: a plain TanStack cache given to a request-scoped client, reported
 * once per cache where requests are served (a request reader is installed),
 * at construction or at the first request that derives a cache from it.
 * Browsers and workers never see it.
 */
function devWarnPlainCache(cache: AnyCache): void {
  if (process.env.NODE_ENV !== 'production' && devOnce(cache, 'plain-cache')) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] A QueryCache/MutationCache from `@tanstack/query-core` was passed to a QueryClient. Each server ' +
        'request gets its own cache built from it (its config, events forwarded to its listeners), but the ' +
        'cache object itself is not request-scoped: a reference to it kept at module scope, or obtained with ' +
        '`getQueryCache()` during a request and kept, reads and writes a cache other requests reach, and a ' +
        'subclass\'s overrides other than `notify` do not run per request. Import `QueryCache` / ' +
        '`MutationCache` from `@pyreon/query` so a reference to the cache is request-scoped too.',
    )
  }
}

/**
 * The scoping rule for a cache given to a client. A Pyreon cache follows the
 * clients that use it, and they must agree: request-scoped clients get a
 * request-scoped cache, `shareAcrossRequests` clients a shared one; mixing the
 * two on one cache throws (it would silently make one of them the other).
 * A plain TanStack cache is never changed: a request-scoped client builds each
 * request's cache from it (dev mode warns once on a server that a reference to
 * it is not request-scoped); a shared client uses it as is.
 */
function claim(cache: AnyCache, shared: boolean): void {
  if (!(cache instanceof QueryCache || cache instanceof MutationCache)) {
    if (process.env.NODE_ENV !== 'production' && !shared && _hasRequestOwnerReader()) devWarnPlainCache(cache)

    return
  }
  if (_claimed.has(cache)) {
    if (_scoped.has(cache) === shared) {
      throw new Error(
        '[Pyreon] This QueryCache/MutationCache is already used by a QueryClient with a different ' +
          '`shareAcrossRequests` setting. A cache is either request-scoped or shared across requests, so one ' +
          'client would silently get the other behaviour. Give the `shareAcrossRequests: true` client its own ' +
          'caches (or omit them: each client then creates its own).',
      )
    }

    return
  }
  _claimed.add(cache)
  if (shared) _scoped.delete(cache)
}

/**
 * `dehydrate` on the server: TanStack's inside a request, for a
 * `shareAcrossRequests` client and for a plain TanStack client. On a server
 * OUTSIDE any request a request-scoped client is shared by every caller there,
 * so it returns an empty state (dev mode warns).
 */
function scopedDehydrate(client: CoreQueryClient, options: PyreonDehydrateOptions): DehydratedState {
  if (_requestOwner() !== null && phaseSeam()?.phase() === 2) return coreDehydrate(client, renderOptions(client, options))
  if (!_scoped.has(client) || _requestOwner() !== null || !_hasRequestOwnerReader()) {
    return coreDehydrate(client, options)
  }
  if (process.env.NODE_ENV !== 'production' && devOnce(client, 'dehydrate')) {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] dehydrate(client) ran on the server OUTSIDE a request, where this client is shared by every caller, ' +
        'so it returned an empty state. To dehydrate a page, call it inside the same `runWithRequestContext` ' +
        '(from `@pyreon/runtime-server`) as the render, or during the render.',
    )
  }

  return { mutations: [], queries: [] }
}

/**
 * `dehydrate`'s options during a server request's RENDER: a query created
 * before the render is left out unless `shouldDehydrateBeforeRender` accepts
 * it, a mutation created before it always; everything else goes through the
 * usual filter (the caller's, the client's default, TanStack's).
 */
function renderOptions(client: CoreQueryClient, options: PyreonDehydrateOptions): DehydrateOptions {
  const base =
    options.shouldDehydrateQuery ??
    client.getDefaultOptions().dehydrate?.shouldDehydrateQuery ??
    defaultShouldDehydrateQuery
  const before = options.shouldDehydrateBeforeRender

  const baseMutation =
    options.shouldDehydrateMutation ??
    client.getDefaultOptions().dehydrate?.shouldDehydrateMutation ??
    defaultShouldDehydrateMutation

  return {
    ...options,
    shouldDehydrateQuery: (query) =>
      (!_createdBeforeRender.has(query) || (before !== undefined && before(query))) && base(query),
    shouldDehydrateMutation: (mutation) => !_createdBeforeRender.has(mutation) && baseMutation(mutation),
  }
}

/**
 * `useQueryClient` on the server: a `QueryClient` from this package as is (it
 * resolves per request by itself); a plain TanStack client, during a server
 * request, replaced by that request's own client derived from it (dev warns).
 */
function scopedRequestClient(client: CoreQueryClient): CoreQueryClient {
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

let _installed = false

/**
 * Install the server request scoping on the shared classes: route every
 * TanStack member of `QueryClient`, `QueryCache` and `MutationCache` through
 * `_target`, and hand the hooks, `useQueryClient` and `dehydrate` their
 * request-aware versions. Called by the default (server) entry at load;
 * idempotent.
 */
export function installRequestScoping(): void {
  if (_installed) return
  _installed = true
  clientKind.scoped = QueryClient.prototype as unknown as Members
  queryCacheKind.scoped = QueryCache.prototype as unknown as Members
  mutationCacheKind.scoped = MutationCache.prototype as unknown as Members
  // The browser build's backstop wrappers (see `_poison` in `./client`), if
  // the renderer loaded before this install: replaced by the routing below.
  for (const proto of [QueryClient.prototype, QueryCache.prototype, MutationCache.prototype]) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name !== 'constructor') delete (proto as unknown as Members)[name]
    }
  }
  // Route every TanStack member through `_target`. Enumerated from TanStack's
  // prototypes, so a method or accessor added in a later TanStack version is
  // covered too; `request-client-shape.test.ts` fails if TanStack moves state
  // anywhere enumeration cannot see (an own field).
  wrapChain(clientProto, QueryClient.prototype, clientKind.request)
  wrapChain(queryCacheProto, QueryCache.prototype, queryCacheKind.request)
  wrapChain(mutationCacheProto, MutationCache.prototype, mutationCacheKind.request)
  _installRequestScoping({
    hookClient: (client) => (client instanceof QueryClient ? (_target(client) as CoreQueryClient) : scopedRequestClient(client)),
    requestClient: scopedRequestClient,
    dehydrate: scopedDehydrate,
    claim,
  })
}

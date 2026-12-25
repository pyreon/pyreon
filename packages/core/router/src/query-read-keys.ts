/**
 * `queryReadKeys()` — loader cache keys on the query parameters each loader
 * READS (#5089), as a separate value so an app that does not use it does not
 * bundle it (the `serverData()` / `routerTabs()` precedent):
 *
 *   createRouter({ routes, loaderKeys: queryReadKeys() })
 *
 * Each loader's `ctx.query` records the parameters it reads; the entry is
 * keyed on path + params + those parameters' raw values. A loader that reads
 * none (a layout's session loader) is never re-run by a query-only
 * navigation, and a parameter no loader reads (`utm_source`) refetches
 * nothing. Without this value a loader without `loaderKey` is keyed on the
 * WHOLE query (sound; it re-runs on any query change). zero passes it for
 * apps whose routes declare loaders.
 */
import { isClient } from '@pyreon/reactivity'
import { encodeQueryKeys } from './query-keys'
import { callLoader } from './run-loader'
import type { AnyLoaderContext, ResolvedRoute, RouteRecord } from './types'

/** What a loader key is computed from (a resolved route). */
type LoaderKeySource = Pick<ResolvedRoute, 'path' | 'params' | 'query'>

/** The query parameters a loader read: their names, or `'all'` (it enumerated the query). */
type QueryReads = ReadonlySet<string> | 'all'

/** A loader's tracked view of `query` (see {@link trackQueryReads}). */
interface QueryTracker {
  query: Record<string, string>
  /** Stop recording; what was read while the loader ran. */
  done: () => QueryReads
  /** Called on the first read through the view AFTER `done()` (the run's key no longer covers it). */
  onLateRead: (fn: () => void) => void
}

/**
 * `query` as a loader sees it: a view that records which parameters it reads
 * until `done()` (the loader settled). A named read (`query.page`,
 * `'page' in query`, `Object.hasOwn(query, 'page')`) records that name — a
 * Proxy, because only a trap sees a read of an ABSENT parameter. Enumerating
 * it (spread, `Object.keys` / `entries`, `for…in`, `JSON.stringify`) means
 * the loader depends on the whole search (#5089). A read after `done()` (the
 * loader returned the view, or a getter over it) is reported through
 * `onLateRead`: the run's cache entry no longer describes what it depends on.
 * Like any Proxy it is not structured-cloneable; `{ ...query }` copies it.
 */
function trackQueryReads(query: Record<string, string>): QueryTracker {
  const read = new Set<string>()
  let all = false
  let open = true
  let late: (() => void) | undefined
  const note = (key: string | symbol): void => {
    if (open) {
      if (typeof key === 'string') read.add(key)
    } else if (late !== undefined) {
      const fn = late
      late = undefined
      fn()
    }
  }
  const view = new Proxy(query, {
    get(target, key, receiver) {
      note(key)
      return Reflect.get(target, key, receiver)
    },
    has(target, key) {
      note(key)
      return Reflect.has(target, key)
    },
    getOwnPropertyDescriptor(target, key) {
      note(key)
      return Reflect.getOwnPropertyDescriptor(target, key)
    },
    ownKeys(target) {
      if (open) all = true
      else note('')

      return Reflect.ownKeys(target)
    },
  })

  return {
    query: view,
    done: () => {
      open = false
      return all ? 'all' : read
    },
    onLateRead: (fn) => {
      late = fn
    },
  }
}

/**
 * Prototypes whose instances run no code of the loader's: plain objects and
 * arrays, Date, RegExp, binary. Only EXACT prototypes count (a subclass can
 * add a getter on its prototype), and an instance's OWN keys are still
 * scanned (a Date can carry a function property). Fixed built-ins: bounded.
 */
const SCANNABLE_PROTOTYPES: ReadonlySet<object> = new Set<object>([
  Object.prototype,
  Array.prototype,
  Date.prototype,
  RegExp.prototype,
  ArrayBuffer.prototype,
  DataView.prototype,
  ...[
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    BigUint64Array,
  ].map((c) => c.prototype as object),
])

/** How many own keys {@link scanLoaderResult} reads before it gives up (whole query). */
const SCAN_KEYS = 1_000_000

/**
 * Loader results proven, once, to hold nothing that runs code: DEEPLY FROZEN
 * trees only (a mutable object can change after the verdict). Weak: an
 * entry lives exactly as long as the result object it describes.
 */
const provenInert = new WeakMap<object, true>()

/**
 * Settle-time check of a loader's result (#5089): can it read the loader's
 * query LATER (a prefetched or cached result shown under another query)?
 * ONE scan for every loader that ran without a `loaderKey` — `view` is the
 * tracked query view when the loader read `ctx.query`, else `null`.
 *
 * A COMPLETE, cycle-safe walk of every own key (symbols and non-enumerable
 * ones included) through {@link SCANNABLE_PROTOTYPES} objects. The run
 * depends on the WHOLE query when the walk finds the view (replaced in place
 * by a plain copy where writable), a function, an accessor property, or an
 * object it cannot see into (a Promise or thenable, a Map, a Set, a class
 * instance), or when it passes {@link SCAN_KEYS} keys. Anything else is
 * proven not to: plain JSON-like data keeps the narrow key at the cost of
 * one linear pass, free on a repeat for a deeply frozen result.
 *
 * Limit: a Proxy in the data cannot be detected. It answers the walk through
 * its own traps, so it can pass for plain data and read the query later.
 * Return plain data, or give the route a `loaderKey`.
 */
function scanLoaderResult(
  data: unknown,
  view: object | null,
  raw: Record<string, string>,
): { data: unknown; dependsOnAll: boolean } {
  if (view !== null && data === view) return { data: { ...raw }, dependsOnAll: true }
  if (typeof data === 'function') return { data, dependsOnAll: true }
  if (data === null || typeof data !== 'object' || provenInert.has(data)) return { data, dependsOnAll: false }
  let walked: { dependsOnAll: boolean; frozen: boolean }
  try {
    walked = walkLoaderResult(data, view, raw)
  } catch {
    // A Proxy whose traps throw (or a revoked one): unproven, so the whole
    // query — never a successful loader turned into a loader error.
    return { data, dependsOnAll: true }
  }
  if (!walked.dependsOnAll && walked.frozen) provenInert.set(data, true)

  return { data, dependsOnAll: walked.dependsOnAll }
}

/** What one own property of scanned loader data is (see {@link scanLoaderResult}). */
function propertyKind(desc: PropertyDescriptor, view: object | null): 'view' | 'runs' | 'object' | 'plain' {
  const v = desc.value as unknown
  if (view !== null && v === view) return 'view'
  if (desc.get !== undefined || desc.set !== undefined || typeof v === 'function') return 'runs'

  return v !== null && typeof v === 'object' ? 'object' : 'plain'
}

const isScannable = (node: object): boolean => {
  const proto = Object.getPrototypeOf(node) as object | null

  return proto === null || SCANNABLE_PROTOTYPES.has(proto)
}

/**
 * The walk of {@link scanLoaderResult}: every own key of every reachable
 * object, cycle-safe, replacing the view in place where writable. Also
 * reports whether every object it visited was frozen (the verdict cache).
 */
function walkLoaderResult(
  data: object,
  view: object | null,
  raw: Record<string, string>,
): { dependsOnAll: boolean; frozen: boolean } {
  let dependsOnAll = false
  let frozen = true
  let keys = SCAN_KEYS
  const seen = new Set<object>([data])
  const stack: object[] = [data]
  while (stack.length > 0) {
    const node = stack.pop()!
    if (!isScannable(node)) return { dependsOnAll: true, frozen: false }
    if (frozen && !Object.isFrozen(node)) frozen = false
    for (const key of Reflect.ownKeys(node)) {
      if (--keys < 0) return { dependsOnAll: true, frozen: false }
      const desc = Object.getOwnPropertyDescriptor(node, key)
      if (desc === undefined) continue
      const kind = propertyKind(desc, view)
      if (kind === 'view' && desc.writable) (node as Record<string | symbol, unknown>)[key] = { ...raw }
      if (kind === 'view' || kind === 'runs') {
        // Untouched: the first hit decides; touched: keep walking to detach every view.
        if (view === null) return { dependsOnAll: true, frozen: false }
        dependsOnAll = true
      } else if (kind === 'object' && !seen.has(desc.value as object)) {
        seen.add(desc.value as object)
        stack.push(desc.value as object)
      }
    }
  }

  return { dependsOnAll, frozen }
}

/**
 * The search part of a cache key for a loader that read `reads`. A run that
 * enumerated the query is marked `#`: its entry is valid only for that exact
 * query, so it must never answer a lookup keyed on fewer parameters.
 */
function readsKey(reads: QueryReads, query: Record<string, string>): string {
  if (reads !== 'all') return encodeQueryKeys(reads, query)
  const all = encodeQueryKeys(Object.keys(query), query)

  // `#` cannot start an encoded parameter name (`encodeURIComponent` escapes
  // it), so this cannot collide with a read set (`*` could: `?*a=1`).
  return `#${all}`
}

const withSearch = (key: string, search: string): string => (search === '' ? key : `${key}?${search}`)

/** What the router gives its loader keying. @internal */
export interface LoaderKeyHost {
  /** The record's key without the search: path + params. */
  base: (record: RouteRecord, route: LoaderKeySource) => string
  /** Drop a cache entry whose key turned out too narrow (a late read). */
  drop: (record: RouteRecord, key: string) => void
}

/** How a router keys loader results without `loaderKey`. @internal */
export interface LoaderKeying {
  /** The cache key to look up; `null` misses. */
  keyOf: (record: RouteRecord, route: LoaderKeySource) => string | null
  /** Run the loader; its data and the key to store it under. */
  run: (record: RouteRecord, loaderCtx: AnyLoaderContext, route: LoaderKeySource) => Promise<{ data: unknown; key: string }>
}

/** The value `createRouter({ loaderKeys })` takes (see {@link queryReadKeys}). */
export interface LoaderKeys {
  /** @internal */
  readonly _create: (host: LoaderKeyHost) => LoaderKeying
}

function createQueryReadKeying(host: LoaderKeyHost): LoaderKeying {
  /**
   * The query parameters each record's loader read on its last run. Keyed by
   * record (developer-declared, so bounded), weak so a dropped route tree
   * frees its entries.
   */
  const queryReads = new WeakMap<RouteRecord, QueryReads>()

  return {
    keyOf(record, route) {
      const reads = queryReads.get(record)

      return reads === undefined ? null : withSearch(host.base(record, route), readsKey(reads, route.query))
    },
    async run(record, loaderCtx, route) {
      // `ctx.query` is an accessor: a loader that never reads it gets no view —
      // nothing to track, and the narrow key (path + params) unless its DATA
      // could read the query later (scanned below, like a touched run's).
      // Spreading or destructuring the context reads it (conservative).
      let tracker: QueryTracker | null = null
      let late: (() => void) | null = null
      // A DESCRIPTOR copy, never a spread: a spread reads every getter, and
      // reading `request` marks a server render per-visitor (#5132).
      const ctx = Object.defineProperties({}, Object.getOwnPropertyDescriptors(loaderCtx)) as AnyLoaderContext
      Object.defineProperty(ctx, 'query', {
        configurable: true,
        enumerable: true,
        get: () => {
          if (tracker === null) {
            // First read AFTER the run (through a closure over `ctx`): the
            // entry no longer describes what it depends on.
            if (late !== null) late()
            tracker = trackQueryReads(loaderCtx.query)
          }

          return tracker.query
        },
      })
      let result: unknown
      try {
        result = await callLoader(record, ctx)
      } finally {
        ;(tracker as QueryTracker | null)?.done()
      }
      const touched = tracker as QueryTracker | null
      // One scan for both cases: the data can reach `ctx.query` LATER only
      // through the view itself or something that runs code (a function, a
      // getter, a Promise, a class instance — `ctx` itself carries a getter).
      // Found → the whole query; plain data keeps the narrow key.
      // Not on the server (or any DOM-less router): there is no later
      // client-side navigation for the key to serve. SSR's own path
      // (`preloadRoute`) never reaches here; this covers `prefetchLoaderData`
      // and navigations run on a server or DOM-less router, where the scan
      // would only add latency.
      const detached = isClient
        ? scanLoaderResult(result, touched === null ? null : touched.query, loaderCtx.query)
        : { data: result, dependsOnAll: true }
      const reads: QueryReads = detached.dependsOnAll ? 'all' : touched === null ? new Set<string>() : touched.done()
      queryReads.set(record, reads)
      const key = withSearch(host.base(record, route), readsKey(reads, route.query))
      // A read after the run (a getter over the view in the data, a closure over
      // `ctx`): the run depended on more than its key says — drop the entry,
      // and key this loader on the whole search from now on.
      const invalidate = (): void => {
        late = null
        queryReads.set(record, 'all')
        host.drop(record, key)
      }
      if (touched === null) late = invalidate
      else touched.onLateRead(invalidate)

      return { data: detached.data, key }
    },
  }
}

const queryReadKeysValue: LoaderKeys = { _create: createQueryReadKeying }

/**
 * Key loader results on the query parameters each loader reads (#5089):
 * `createRouter({ routes, loaderKeys: queryReadKeys() })`. See the module
 * comment for the contract; zero passes it for apps with loaders.
 */
export function queryReadKeys(): LoaderKeys {
  return queryReadKeysValue
}

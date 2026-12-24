import { _runsInBrowser } from '@pyreon/core/internal'
import type { Signal } from '@pyreon/reactivity'
import {
  _provideTransfer,
  _requestOwner,
  TRANSFER_SSR,
  type TransferPage,
  type TransferPart,
} from '@pyreon/reactivity/internal'
import type {
  Query as CoreQuery,
  QueryCache as CoreQueryCache,
  QueryClient as CoreQueryClient,
  QueryKey,
} from '@tanstack/query-core'
import { hashKey } from '@tanstack/query-core'
import type { QueryClient, WireQuery } from './client'

// ─── Which query results go into the page ───────────────────────────────────
// SERVER ONLY (reached from `./request-client`). A page's queries reach the
// browser through the transfer channel (`_provideTransfer`), so the browser
// renders with the server's data and does not fetch it again.
//
// Fail closed: a query is sent only when EVERY rule here holds.
//
// - The page is whole (`page.complete`: 200, no fallback shown, the route's
//   guards approved it). The writer decides that.
// - Its client is this request's stand-in for a Pyreon `QueryClient`
//   (`noteClient`). A `shareAcrossRequests` client has no stand-in and a plain
//   TanStack client is never noted, so neither can send.
// - It succeeded, and nothing invalidated it since.
// - A component READ its data (called `data()` / `result()`) once it had
//   settled, and no component read it before that: then the HTML shows the
//   data, not a spinner. A query only a loader fetched is sent only with
//   `transfer: true`.
// - The browser runs that component too, and the one that called the hook
//   (`_runsInBrowser`). Not in a `hydrate: 'never'` island, nor in the route
//   of an islands-only page: no code there would fetch the query, so sending
//   it could show more than the browser can ask for. A result handed to an
//   island by context is the route's query. Only `transfer: true` sends it.
// - The page itself read it. A `renderToString` the app starts in the same
//   request (an e-mail in a loader, a preview in a component) is not the page.
// - No use of it in this request said `transfer: false`, and the client's
//   `defaultOptions.dehydrate.shouldDehydrateQuery` does not refuse it.
// - Its key and its data are the same after JSON (`jsonFault`; the data after
//   the client's `serializeData`, if it has one). The browser builds the key
//   from the page and hands it to the `queryFn`.
//
// Sent per query (`WireQuery`): data, when it was fetched, its key when the
// hash does not say it, and whether it is infinite. Never an error, `meta` or
// the fetch state.

type AnyQuery = CoreQuery<unknown, unknown, unknown, QueryKey>
type RequestScope = NonNullable<ReturnType<typeof _requestOwner>>

/** What a component read from a query: its data then, or `null` once a read rules the query out. */
interface Read {
  readonly data: unknown
}

/** Queries belong to one request's cache, so all of this is per request and collected with it. */
const _reads = new WeakMap<AnyQuery, Read | null>()
const _optedIn = new WeakSet<AnyQuery>()
/** By hash: a query removed and created again in the same request is still opted out. */
const _optedOut = new WeakMap<CoreQueryCache, Set<string>>()

/** The Pyreon clients each request used: the user's client → the request's own. */
const _clients = new WeakMap<RequestScope, Map<QueryClient, CoreQueryClient>>()

/** Called when a request gets its own client for `base`, a request-scoped Pyreon client. */
export function noteClient(request: RequestScope, base: QueryClient, own: CoreQueryClient): void {
  let clients = _clients.get(request)
  if (clients === undefined) _clients.set(request, (clients = new Map()))
  clients.set(base, own)
}

/** Called for every use of a query in a request (`QueryCache.build`), with that use's options. */
export function noteOptions(cache: CoreQueryCache, query: AnyQuery, options: object): void {
  const { transfer } = options as { transfer?: unknown }
  if (transfer === undefined) return
  if (transfer === true) return void _optedIn.add(query)
  // `false`, and whatever untyped code put here (`null`, `() => false`): only `true` or nothing lets it out.
  let hashes = _optedOut.get(cache)
  if (hashes === undefined) _optedOut.set(cache, (hashes = new Set()))
  hashes.add(query.queryHash)
}

// ─── Reads ──────────────────────────────────────────────────────────────────

/** The observers of hooks the browser calls too. Any other hook's reads do not count, wherever they happen. */
const _inBrowser = new WeakSet<object>()

/** Called when a hook made `observer`, in the component that called it. */
export function noteHook(observer: object): void {
  if (_requestOwner() !== null && _runsInBrowser()) _inBrowser.add(observer)
}

/** The part of an observer's result a read is judged by. */
interface Shown {
  readonly status: string
  readonly dataUpdatedAt: number
}

/**
 * A component read a field of `query`'s result. `shown` is the result it saw,
 * or `undefined` when that is not the observer's current one. It must be what
 * the query holds now, or the browser would render something else than the
 * HTML: a spinner, an older value (an observer that `notifyOnChangeProps`
 * keeps quiet, or that waits for a persisted cache to be restored).
 *
 * A read in a part the browser never runs (a `hydrate: 'never'` island, the
 * route of an islands-only page) or in another render of the request (an
 * e-mail) says nothing about what the browser shows.
 */
function noteRead(query: AnyQuery, shown: Shown | undefined, isData: boolean): void {
  const before = _reads.get(query)
  if (before === null || !_runsInBrowser()) return
  const { data, dataUpdatedAt } = query.state
  if (shown?.status !== 'success' || shown.dataUpdatedAt !== dataUpdatedAt) {
    _reads.set(query, null)
  } else if (isData) {
    // Two components that saw different data: the HTML disagrees with itself.
    _reads.set(query, before === undefined || before.data === data ? { data } : null)
  }
}

/** The fields that hand out the data. */
const DATA_FIELDS: ReadonlySet<string> = new Set(['data', 'result', 'results'])

/** The one signal handed out per slot, so `query.data` is the same object on every access. */
const _tracked = new WeakMap<Signal<unknown>, Signal<unknown>>()

/**
 * `sig`, reporting its reads: a call, `peek()`, or anything else that reaches
 * its value. A read is what counts, not the access: `const { data } = useQuery()`
 * in a component that then renders "denied" without calling `data()` sends
 * nothing.
 */
function tracked(sig: Signal<unknown>, read: (value: unknown) => void): Signal<unknown> {
  let out = _tracked.get(sig)
  if (out === undefined) {
    out = new Proxy(sig, {
      apply(target) {
        const value = (target as () => unknown)()
        read(value)

        return value
      },
      get(target, key) {
        const value = Reflect.get(target, key) as unknown
        if (key === '_v') read(value)

        return value
      },
    })
    _tracked.set(sig, out)
  }

  return out
}

interface SingleObserver {
  getCurrentQuery(): unknown
  getCurrentResult(): unknown
}

/**
 * The signal of a result field, reporting its reads if the browser calls the
 * hook too. One function for one-query and many-query hooks: browsers carry
 * the call to it and nothing else, so the difference is made here.
 */
export function trackField(observer: object, name: string, sig: Signal<unknown>): Signal<unknown> {
  if (!_inBrowser.has(observer)) return sig

  return 'getQueries' in observer
    ? trackMany(observer as ManyObserver, name, sig)
    : trackOne(observer as SingleObserver, name, sig)
}

/** A field of a one-query hook's result (`useQuery`, `useInfiniteQuery`). */
function trackOne(observer: SingleObserver, name: string, sig: Signal<unknown>): Signal<unknown> {
  const { getCurrentQuery, getCurrentResult } = observer

  return tracked(sig, (value) => {
    const current = getCurrentResult.call(observer) as Shown & Record<string, unknown>
    // `error` is `null` where TanStack says `undefined`.
    const seen = name === 'result' ? value === current : Object.is(value ?? undefined, current[name] ?? undefined)
    noteRead(getCurrentQuery.call(observer) as AnyQuery, seen ? current : undefined, DATA_FIELDS.has(name))
  })
}

interface ManyObserver {
  getQueries(): unknown[]
  getCurrentResult(): unknown
}

/** A signal of a many-query hook (`useQueries`): one read reaches every query. */
function trackMany(observer: ManyObserver, name: string, sig: Signal<unknown>): Signal<unknown> {
  const { getQueries, getCurrentResult } = observer

  return tracked(sig, (value) => {
    const queries = getQueries.call(observer) as AnyQuery[]
    const current = getCurrentResult.call(observer) as readonly Shown[]
    // `data()` is `undefined` while one of the queries has none: then it handed out nothing.
    const isData = DATA_FIELDS.has(name) && value !== undefined
    queries.forEach((query, i) => noteRead(query, current[i], isData))
  })
}

// ─── What is sent ───────────────────────────────────────────────────────────

/**
 * Why `value` is not the same after `JSON.parse(JSON.stringify(value))`, as
 * `<path>: <reason>` (the path empty at the top), or `null` when it is. The
 * browser must render what the server rendered: a `Date` that arrives as a
 * string breaks the page there. An `undefined` property is fine (reading it
 * gives `undefined` either way). `above` is the objects `value` is inside of;
 * the path is built on the way out, so faithful data allocates nothing for it.
 */
export function jsonFault(value: unknown, above: object[] = []): string | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return null
  if (typeof value === 'number') return Number.isFinite(value) ? null : `: ${value}`
  if (typeof value !== 'object') return `: ${typeof value}`
  if (above.includes(value)) return ': a circular reference'
  above.push(value)
  const fault = Array.isArray(value) ? arrayFault(value, above) : objectFault(value, above)
  above.pop()

  return fault
}

function arrayFault(value: readonly unknown[], above: object[]): string | null {
  for (let i = 0; i < value.length; i++) {
    const fault = jsonFault(value[i], above)
    if (fault !== null) return `[${i}]${fault}`
  }

  return null
}

function objectFault(value: object, above: object[]): string | null {
  // A plain object, from this realm or another: `Object.prototype` is the one
  // prototype that has none itself.
  const proto = Object.getPrototypeOf(value) as object | null
  if (proto !== null && Object.getPrototypeOf(proto) !== null) {
    return `: ${(value as { constructor?: { name?: string } }).constructor?.name || 'a class instance'}`
  }
  if (Object.getOwnPropertySymbols(value).length > 0) return ': a symbol key'
  for (const key of Object.keys(value)) {
    const field = (value as Record<string, unknown>)[key]
    if (field === undefined) continue
    const fault = jsonFault(field, above)
    if (fault !== null) return `.${key}${fault}`
  }

  return null
}

/** Dev only: per user client, the warnings already given (a fixed set of kinds per query name, never per visitor). */
const _warned: WeakMap<object, Set<string>> | null = process.env.NODE_ENV !== 'production' ? new WeakMap() : null

function warnOnce(base: object, kind: string, query: AnyQuery | null, message: string): void {
  const id = `${kind}:${query === null ? '' : String((query.queryKey as readonly unknown[])[0])}`
  let given = _warned!.get(base)
  if (given === undefined) _warned!.set(base, (given = new Set()))
  if (given.has(id)) return
  given.add(id)
  // oxlint-disable-next-line no-console
  if (process.env.NODE_ENV !== 'production') console.warn(`[Pyreon] ${message}`)
}

/** Above this many characters a page's query data is worth a look (dev warning). */
const LARGE = 64 * 1024

/** The queries of one request's client that may go into the page, by hash. */
function sendable(base: CoreQueryClient, own: CoreQueryClient, page: TransferPage): Map<string, WireQuery> {
  const out = new Map<string, WireQuery>()
  for (const query of own.getQueryCache().getAll() as AnyQuery[]) {
    // One query the app's own functions fail on stays on the server; the others are sent.
    try {
      const wire = wireOf(base, own, query, page)
      if (wire !== null) out.set(query.queryHash, wire)
    } catch (err) {
      // oxlint-disable-next-line no-console
      console.error(
        `[Pyreon] Query ${query.queryHash} was not sent with the page, so the browser fetches it again: the client's ` +
          '`defaultOptions.dehydrate` (`shouldDehydrateQuery` or `serializeData`) threw.',
        err,
      )
    }
  }
  if (process.env.NODE_ENV !== 'production' && out.size > 0) warnLarge(base, out)

  return out
}

/** The rules about the query itself: its state, what the app said, and what a component read. */
function mayBeSent(own: CoreQueryClient, query: AnyQuery): boolean {
  const { queryHash, state } = query
  if (state.status !== 'success' || state.isInvalidated || _optedOut.get(own.getQueryCache())?.has(queryHash)) return false
  const read = _reads.get(query)
  // Read before it settled, or its data was replaced since: not what the HTML shows.
  if (read === null || (read !== undefined && read.data !== state.data)) return false
  if (read === undefined && !_optedIn.has(query)) return false

  // Anything falsy is a no, as in TanStack's `dehydrate` (`(q) => q.meta?.public` without a `meta`).
  const { dehydrate } = own.getDefaultOptions()

  return !dehydrate?.shouldDehydrateQuery || !!dehydrate.shouldDehydrateQuery(query as never)
}

/** `query` as it goes into the page, or `null` when a rule keeps it on the server. */
function wireOf(base: CoreQueryClient, own: CoreQueryClient, query: AnyQuery, page: TransferPage): WireQuery | null {
  if (!mayBeSent(own, query)) return null
  const { queryHash, queryKey, state } = query
  const { dehydrate } = own.getDefaultOptions()
  if (process.env.NODE_ENV !== 'production') warnDoubleSend(base, query, page)
  const inKey = jsonFault(queryKey)
  const d = dehydrate?.serializeData ? (dehydrate.serializeData(state.data) as unknown) : state.data
  const inData = jsonFault(d)
  if (inKey !== null || inData !== null) {
    if (process.env.NODE_ENV !== 'production') warnJson(base, query, inKey, inData)

    return null
  }

  return {
    d,
    t: state.dataUpdatedAt,
    ...(hashKey(queryKey) === queryHash ? undefined : { k: queryKey }),
    ...(query.queryType === 'infinite' ? { i: 1 as const } : undefined),
  }
}

/** Dev only: why JSON would change the key or the data, and what to do about it. */
function warnJson(base: object, query: AnyQuery, inKey: string | null, inData: string | null): void {
  const why =
    inKey !== null
      ? `its key would change in JSON (queryKey${inKey}), and the queryFn would get another key there. Build the key from ` +
        'strings, numbers, booleans, null, arrays and plain objects (a date as its ISO string)'
      : `its value would change in JSON (data${inData}). Return plain JSON from the queryFn and convert in \`select\`, or set ` +
        '`defaultOptions.dehydrate.serializeData` and `defaultOptions.hydrate.deserializeData` on the client'
  warnOnce(
    base,
    'json',
    query,
    `Query ${query.queryHash} was not sent with the page, so the browser fetches it again: ${why}. Or say \`transfer: false\`.`,
  )
}

/** Dev only: a loader that RETURNS the query's data puts it into the page a second time. */
function warnDoubleSend(base: object, query: AnyQuery, page: TransferPage): void {
  const { data } = query.state
  if (typeof data !== 'object' || data === null) return
  for (const [route, value] of Object.entries(page.loaderData ?? {})) {
    if (value !== data) continue
    warnOnce(
      base,
      'double',
      query,
      `The page of "${route}" carries query ${query.queryHash} twice: its loader returns the same data the query ` +
        'already sends. Await the query and return nothing: ' +
        "loader: async () => { await getQueryClient().query({ ...options, staleTime: 'static' }) }",
    )
  }
}

function warnLarge(base: object, out: Map<string, WireQuery>): void {
  const sizes = Array.from(out, ([hash, { d }]) => [hash, JSON.stringify(d).length] as const)
  const total = sizes.reduce((sum, [, size]) => sum + size, 0)
  if (total <= LARGE) return
  const list = sizes
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hash, size]) => `${hash} (${Math.ceil(size / 1024)} KB)`)
  warnOnce(
    base,
    'large',
    null,
    `A page carries ${Math.ceil(total / 1024)} KB of query data: ${list.join(', ')}. The browser gets what the queryFn ` +
      'returned, not what `select` keeps: return only the fields the page needs, or say `transfer: false`.',
  )
}

let _secondCopyReported = false

/**
 * The renderer has a request and this package sees none: the server holds two
 * copies of `@pyreon/reactivity`. Then every client is one cache for all
 * visitors, so nothing is sent, and that is worth an error in production too.
 */
function reportSecondCopy(): void {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__
  if (_secondCopyReported || typeof resolve !== 'function') return
  if ((resolve as (name: string) => unknown)('query') === undefined) return
  _secondCopyReported = true
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- a broken server build: its visitors share one cache
  console.error(
    '[Pyreon] This server has two copies of @pyreon/reactivity, so @pyreon/query cannot see the request it runs in: ' +
      'no query data is sent to the browser, and its clients are shared between visitors. Keep one copy (check ' +
      "`npm ls @pyreon/reactivity`, or your bundler's `resolve.dedupe`).",
  )
}

/** The active request's queries for the page: the producer behind `_provideTransfer('query', …)`. */
export function* produceQueries(page: TransferPage): Iterable<readonly [string, TransferPart]> {
  const request = _requestOwner()
  // No request: nothing. The user's client is shared by every caller there.
  if (request === null) return reportSecondCopy()
  if (!page.complete) return
  /** Per transfer key: the client that sends under it, or `null` when two want to. */
  const byKey = new Map<string, Map<string, WireQuery> | null>()
  for (const [base, own] of _clients.get(request) ?? []) {
    const key = base._transferKey
    if (typeof key !== 'string') continue // `false`, or what untyped code put there.
    const queries = sendable(base, own, page)
    if (queries.size === 0) continue
    if (byKey.has(key)) {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          base,
          'key',
          null,
          `Two QueryClients on one page both have query data for the browser under ${key === '' ? 'the default transferKey' : `the transferKey "${key}"`}, so ` +
            'neither was sent: the browser could not tell whose it is. Give one of them its own key: ' +
            "new QueryClient({ transferKey: 'admin' }), or `transferKey: false` to send nothing.",
        )
      }
      byKey.set(key, null)
    } else {
      byKey.set(key, queries)
    }
  }
  for (const [key, queries] of byKey) {
    for (const [hash, query] of queries ?? []) {
      yield [
        hash,
        { [TRANSFER_SSR]: true, state: query as unknown as Record<string, unknown>, channel: key === '' ? undefined : key },
      ] as const
    }
  }
}

/** Called by the server entry's install: a function that resolves the active request when the writer calls it. */
export function installTransfer(): void {
  _provideTransfer('query', produceQueries)
}

import { isClient } from '@pyreon/reactivity'
import { type GuardNotFoundState, isRouteSearch, type ResolvedRoute, type RouteComponent, type RouteMeta, type RouteRecord } from './types'

// ─── Default chrome layout registration ──────────────────────────────────────
//
// Late-bound registration for the synthetic layout used by the layout-less-app
// 404 fallback in `notFoundPage`. The component lives in
// `./components.tsx` (it needs JSX + RouterView), which sits ABOVE this file in
// the dependency graph, so importing it here would create a cycle. Instead
// `components.tsx` calls `_setDefaultChromeLayout(...)` at module load — and any
// app touching `RouterProvider`/`RouterView`/`Link` runs that before any
// `resolveRoute()` call.
//
// When the setter hasn't been called (unit tests exercising `resolveRoute` in
// isolation), `notFoundPage` returns `null` for the layout-less case and
// the standalone-render path picks up — so it degrades gracefully.
let _defaultChromeLayout: RouteComponent | null = null

/**
 * Register the synthetic "default chrome" layout used when a page-level
 * `notFoundComponent` is the closest fallback (layout-less single-page-
 * app shape). Called once at module load from `./components.tsx`. Pyreon
 * apps shouldn't need to call this themselves.
 *
 * @internal
 */
export function _setDefaultChromeLayout(component: RouteComponent): void {
  _defaultChromeLayout = component
}

// ─── Query string ─────────────────────────────────────────────────────────────

/**
 * Parse a query string into key-value pairs. A repeated key keeps its
 * FIRST value, as `URLSearchParams.get()` does. Use `parseQueryMulti` to
 * preserve duplicates as arrays.
 */
/**
 * URI-decode, returning the RAW text when the input is not valid
 * percent-encoding.
 *
 * `decodeURIComponent` throws `URIError` on a malformed escape — a lone `%`,
 * `%zz`, a truncated `%E0%A4`. Every decode in this module is applied to
 * ATTACKER-CONTROLLED text (a path segment, a query value), and this module is
 * reached PRE-AUTH from `preloadRoute` inside the SSR handler, so an
 * unguarded decode turned `GET /?q=%` — one character, no auth, a STATIC route,
 * no dynamic params needed — into a 500 on every server-rendered Pyreon app.
 *
 * Raw-on-failure rather than throw-or-drop: the router is a pure matcher with
 * no HTTP context, so it cannot answer 400; treating an undecodable segment as
 * its literal text keeps matching total and leaks nothing. A host that wants to
 * reject malformed URLs should validate before routing.
 *
 * The adapters (`zero`'s `bun.ts`) and `url-guard.ts` already guarded this, so
 * the unguarded sites were an oversight, not a policy.
 */
function safeDecodeURIComponent(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** `path` with each segment decoded, and the `signs` in it as escapes. */
const readSegments = (path: string, isName: boolean, signs: RegExp): string =>
  path.replace(/[^/]+/g, (segment) => {
    const text = safeDecodeURIComponent(segment)

    return (isName ? text.normalize('NFC') : text).replace(signs, encodeURIComponent)
  })

/**
 * `path`, or one segment of a path, as names are compared: `/caf%c3%a9` is
 * `/café`. Inside a segment `/` and `%` stay escapes, so `a%2Fb` is one name
 * and never two. A segment that does not decode counts as it is written.
 *
 * `isName`: the path of a route or a rule, not an address. An accent can be a
 * character of its own there, as in the names of files on a Mac: it is brought
 * into the form that addresses have (NFC). An address is read as it came.
 *
 * @internal
 */
export const _readPath = (path: string, isName = false): string =>
  isName || path.includes('%') ? readSegments(path, isName, /[%/]/g) : path

/** An address that reading leaves as it is. The usual case, so it is asked first. */
const PLAIN_ADDRESS = /^[\w./~!$&'()*+,;=:@[\]-]*$/
/** The same for one character, for `scanCleanPath`: by its code, up to 127. */
const PLAIN_SIGNS = Array.from({ length: 128 }, (_, code) => PLAIN_ADDRESS.test(String.fromCharCode(code)))
/** What stays an escape in an address: `/`, `?`, `#`, `%`, `\\`, `<`, `>`, `"`, `^`, `|`, `{`, `}`, a backtick, a space, a control character. */
const NOT_IN_AN_ADDRESS = /[^\w.~!$&'()*+,;=:@[\]\u00a1-\uffff-]|\s/g

/**
 * `_readPath` for the `path` of a route, which is still an address: a space and
 * signs such as `?` and `<` stay escapes, too. The names of routes are compared
 * in this form. Two paths are the same in it when they are the same for
 * `_readPath`, but never compare one form with the other.
 */
export const _readAddress = (path: string, isName = false): string =>
  PLAIN_ADDRESS.test(path) ? path : readSegments(path, isName, NOT_IN_AN_ADDRESS)

/**
 * Decode a query component: `+` → space (per application/x-www-form-urlencoded),
 * then URI-decode. A malformed escape reads as `URLSearchParams` reads it, so
 * `to.query`, a loader's `request.url` and a URL cell agree on every address.
 */
function decodeQueryComponent(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '))
  } catch {
    return new URLSearchParams(`=${raw}`).get('')!
  }
}

/**
 * Fresh null-prototype record for parsed query params. Query KEYS are
 * user-controlled, so a plain `{}` would let `?__proto__=…` / `?constructor=…`
 * write to inherited slots — prototype/property injection (CodeQL
 * `js/remote-property-injection`). A null-prototype object has no prototype
 * chain, so every user key is a plain OWN data property. This is the standard
 * `qs` / `query-string` hardening — layer ONE of two (see
 * `DANGEROUS_QUERY_KEYS` for layer two, which the null prototype does NOT cover).
 */
function emptyQueryRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

/**
 * Layer TWO of the query hardening: dangerous keys are DROPPED at the parse
 * boundary, never stored — even as own properties of the null-prototype
 * record. The null prototype protects the record ITSELF, but an own
 * `__proto__` key still escapes into CONSUMER objects: `Object.assign(target,
 * query)` (and any `target[k] = query[k]` copy loop) uses [[Set]] semantics,
 * so copying an own `__proto__` data property onto an ordinary object mutates
 * the TARGET's prototype — pollution one hop downstream, outside this
 * module's control. Dropping the qs-convention key set (`__proto__`,
 * `constructor`, `prototype`) closes that hop and the CodeQL finding at the
 * source; a genuine app query param by these names has no legitimate use.
 */
const DANGEROUS_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * The query record of these pairs. They are collected in a `Map` and become
 * properties here, in one place, so no name from the address is the target of
 * an assignment while the string is read.
 */
const toQueryRecord = <T>(pairs: Map<string, T>): Record<string, T> => Object.assign(emptyQueryRecord<T>(), Object.fromEntries(pairs))

export function parseQuery(qs: string): Record<string, string> {
  if (!qs) return emptyQueryRecord()
  const pairs = new Map<string, string>()
  // A repeated key keeps its FIRST value, as `URLSearchParams.get()` returns:
  // a guard reading `to.query` and a loader reading its `request.url` must
  // see the same value (`?role=admin&role=x`).
  for (const part of qs.split('&')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx < 0) {
      const key = decodeQueryComponent(part)
      if (pairs.has(key)) continue
      if (key && !DANGEROUS_QUERY_KEYS.has(key)) pairs.set(key, '')
    } else {
      const key = decodeQueryComponent(part.slice(0, eqIdx))
      if (pairs.has(key)) continue
      const val = decodeQueryComponent(part.slice(eqIdx + 1))
      if (key && !DANGEROUS_QUERY_KEYS.has(key)) pairs.set(key, val)
    }
  }

  return toQueryRecord(pairs)
}

/**
 * Parse a query string preserving duplicate keys as arrays.
 *
 * @example
 * parseQueryMulti("color=red&color=blue&size=lg")
 * // → { color: ["red", "blue"], size: "lg" }
 */
export function parseQueryMulti(qs: string): Record<string, string | string[]> {
  if (!qs) return emptyQueryRecord()
  const pairs = new Map<string, string | string[]>()
  for (const part of qs.split('&')) {
    const eqIdx = part.indexOf('=')
    let key: string
    let val: string
    if (eqIdx < 0) {
      key = decodeQueryComponent(part)
      val = ''
    } else {
      key = decodeQueryComponent(part.slice(0, eqIdx))
      val = decodeQueryComponent(part.slice(eqIdx + 1))
    }
    if (!key || DANGEROUS_QUERY_KEYS.has(key)) continue
    const existing = pairs.get(key)
    if (existing === undefined) {
      pairs.set(key, val)
    } else if (Array.isArray(existing)) {
      existing.push(val)
    } else {
      pairs.set(key, [existing, val])
    }
  }

  return toQueryRecord(pairs)
}

export function stringifyQuery(query: Record<string, string>): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(query)) {
    parts.push(v ? `${encodeURIComponent(k)}=${encodeURIComponent(v)}` : encodeURIComponent(k))
  }

  return parts.length ? `?${parts.join('&')}` : ''
}

// ─── Compiled route structures ───────────────────────────────────────────────

/**
 * Pre-compiled segment info — computed once per route, reused on every match.
 * Avoids repeated split()/filter()/startsWith(":") on hot paths.
 */
interface CompiledSegment {
  /** The segment as it is written; a name as `_readAddress` reads it */
  raw: string
  /** true if this segment is a `:param` */
  isParam: boolean
  /** true if this segment is a `:param*` splat */
  isSplat: boolean
  /** true if this segment is a `:param?` optional */
  isOptional: boolean
  /** Param name (without leading `:` and trailing `*`/`?`) — empty for static segments */
  paramName: string
}

interface CompiledRoute {
  route: RouteRecord
  /** true for wildcard patterns: `(.*)` or `*` */
  isWildcard: boolean
  /** Pre-split and classified segments */
  segments: CompiledSegment[]
  /** Number of segments */
  segmentCount: number
  /** true if route has no dynamic segments (pure static) */
  isStatic: boolean
  /** For static routes: the normalized path (e.g. "/about") for Map lookup */
  staticPath: string | null
  /** Compiled children (lazily populated) */
  children: CompiledRoute[] | null
  /** First static segment (for dispatch index), null if first segment is dynamic or route is wildcard */
  firstSegment: string | null
}

/**
 * A flattened route entry — pre-joins parent+child segments at compile time
 * so nested routes can be matched in a single pass without recursion.
 */
interface FlattenedRoute {
  /** All segments from root to leaf, concatenated */
  segments: CompiledSegment[]
  segmentCount: number
  /** The full matched chain from root to leaf (e.g. [adminLayout, usersPage]) */
  matchedChain: RouteRecord[]
  /** true if all segments are static */
  isStatic: boolean
  /** For static flattened routes: the full joined path */
  staticPath: string | null
  /** Pre-merged meta from all routes in the chain */
  meta: RouteMeta
  /** First static segment for dispatch index */
  firstSegment: string | null
  /** true if any segment is a splat */
  hasSplat: boolean
  /** true if this is a wildcard catch-all route (`*` or `(.*)`) */
  isWildcard: boolean
  /** true if any segment is optional (`:param?`) */
  hasOptional: boolean
  /** Minimum number of segments that must be present (excluding trailing optionals) */
  minSegments: number
  /**
   * The chain's records that declare a `search`, root to leaf, collected ONCE
   * at flatten time. `null` when none does, the dominant case: a resolve then
   * skips the search in one check.
   */
  searches: RouteRecord[] | null
}

/** WeakMap cache: compile each RouteRecord[] once */
const _compiledCache = new WeakMap<RouteRecord[], CompiledRoute[]>()

function compileSegment(raw: string): CompiledSegment {
  if (raw.endsWith('*') && raw.startsWith(':')) {
    return { raw, isParam: true, isSplat: true, isOptional: false, paramName: raw.slice(1, -1) }
  }
  if (raw.endsWith('?') && raw.startsWith(':')) {
    return { raw, isParam: true, isSplat: false, isOptional: true, paramName: raw.slice(1, -1) }
  }
  if (raw.startsWith(':')) {
    return { raw, isParam: true, isSplat: false, isOptional: false, paramName: raw.slice(1) }
  }

  return { raw: _readAddress(raw, true), isParam: false, isSplat: false, isOptional: false, paramName: '' }
}

function compileRoute(route: RouteRecord): CompiledRoute {
  const pattern = route.path
  const isWildcard = pattern === '(.*)' || pattern === '*'

  if (isWildcard) {
    return {
      route,
      isWildcard: true,
      segments: [],
      segmentCount: 0,
      isStatic: false,
      staticPath: null,
      children: null,
      firstSegment: null,
    }
  }

  const segments = pattern.split('/').filter(Boolean).map(compileSegment)
  const isStatic = segments.every((s) => !s.isParam)
  const staticPath = isStatic ? `/${segments.map((s) => s.raw).join('/')}` : null
  const first = segments.length > 0 ? segments[0] : undefined
  const firstSegment = first && !first.isParam ? first.raw : null

  return {
    route,
    isWildcard: false,
    segments,
    segmentCount: segments.length,
    isStatic,
    staticPath,
    children: null,
    firstSegment,
  }
}

/** Expand alias paths into additional compiled entries sharing the original RouteRecord */
function expandAliases(r: RouteRecord, c: CompiledRoute): CompiledRoute[] {
  if (!r.alias) return []
  const aliases = Array.isArray(r.alias) ? r.alias : [r.alias]
  return aliases.map((aliasPath) => {
    const { alias: _, ...withoutAlias } = r
    const ac = compileRoute({ ...withoutAlias, path: aliasPath })
    ac.children = c.children
    ac.route = r

    return ac
  })
}

function compileRoutes(routes: RouteRecord[]): CompiledRoute[] {
  const cached = _compiledCache.get(routes)
  if (cached) return cached

  const compiled: CompiledRoute[] = []
  for (const r of routes) {
    const c = compileRoute(r)
    if (r.children && r.children.length > 0) {
      c.children = compileRoutes(r.children)
    }
    compiled.push(c)
    compiled.push(...expandAliases(r, c))
  }
  _compiledCache.set(routes, compiled)

  return compiled
}

// ─── Route flattening ────────────────────────────────────────────────────────

/** Extract first static segment from a segment list, or null if dynamic/empty */
function getFirstSegment(segments: CompiledSegment[]): string | null {
  const first = segments[0]
  if (first && !first.isParam) return first.raw
  return null
}

/** Build a FlattenedRoute from segments + metadata */
function makeFlatEntry(
  segments: CompiledSegment[],
  chain: RouteRecord[],
  meta: RouteMeta,
  isWildcard: boolean,
): FlattenedRoute {
  const isStatic = !isWildcard && segments.every((s) => !s.isParam)
  const hasOptional = segments.some((s) => s.isOptional)
  // minSegments: count of segments up to and not including trailing optionals
  let minSegs = segments.length
  if (hasOptional) {
    while (minSegs > 0 && segments[minSegs - 1]?.isOptional) minSegs--
  }
  // `meta` is SHARED across every navigation resolving through this
  // FlattenedRoute (dynamic routes see the same object identity for /posts/42 and
  // /posts/99 — that sharing is the cache making resolveRoute O(1)). Freezing
  // makes user mutation throw in strict-mode modules instead of silently
  // polluting the cache permanently for every future navigation. The framework
  // only ever reads `route.meta`, so this is purely a user-mutation safety net.
  return {
    segments,
    segmentCount: segments.length,
    matchedChain: chain,
    isStatic,
    staticPath: isStatic ? `/${segments.map((s) => s.raw).join('/')}` : null,
    meta: Object.freeze(meta) as RouteMeta,
    firstSegment: getFirstSegment(segments),
    hasSplat: segments.some((s) => s.isSplat),
    isWildcard,
    hasOptional,
    minSegments: minSegs,
    searches: searchesOf(chain),
  }
}

/**
 * Flatten nested routes into leaf entries with pre-joined segments.
 * This eliminates recursion during matching for the common case.
 */
function flattenRoutes(compiled: CompiledRoute[]): FlattenedRoute[] {
  const result: FlattenedRoute[] = []
  flattenWalk(result, compiled, [], [], {})
  return result
}

/**
 * Development: a route that shows nothing, a `search` the router cannot ask, or
 * one under its old name, and in the browser a `serverLoader`, which only a
 * server runs. Resolving the route of a plain schema throws: a check that is
 * there and does not run must never pass as none.
 */
function reportMistakes(record: RouteRecord): void {
  if (process.env.NODE_ENV !== 'production' && !record.component && !record.redirect && !record.children?.length) {
    console.error(`[Pyreon Router] The route "${record.path}" shows nothing. Give it a \`component\`, \`children\` or a \`redirect\`.`)
  }
  if (process.env.NODE_ENV !== 'production' && 'validateSearch' in record) {
    console.error(
      `[Pyreon Router] The \`validateSearch\` of "${record.path}" is not read: its address goes unchecked. ` +
        'Write `search: defineSearch(…)`, with `defineSearch` from "@pyreon/router", or run `pyreon upgrade`.',
    )
  }
  if (process.env.NODE_ENV !== 'production' && record.search && !isRouteSearch(record.search)) {
    console.error(
      `[Pyreon Router] The \`search\` of "${record.path}" is a plain schema or function. ` +
        'Write `search: defineSearch(schema)`, with `defineSearch` from "@pyreon/router"; ' +
        'for a schema in a module of its own, `search: lazySearch(() => import(…))`.',
    )
  }
  if (process.env.NODE_ENV !== 'production' && isClient && record.serverLoader && !record.loader && !record.hasServerLoader) {
    console.error(
      `[Pyreon Router] The \`serverLoader\` of "${record.path}" does not run in the browser, so a click opens the page without it. ` +
        'Write `loader`. With zero, export `serverLoader` from a `.server.ts` file next to the page.',
    )
  }
}

function flattenWalk(
  result: FlattenedRoute[],
  routes: CompiledRoute[],
  parentSegments: CompiledSegment[],
  parentChain: RouteRecord[],
  parentMeta: RouteMeta,
): void {
  for (const c of routes) {
    if (process.env.NODE_ENV !== 'production') reportMistakes(c.route)
    const chain = [...parentChain, c.route]
    const meta = c.route.meta ? { ...parentMeta, ...c.route.meta } : { ...parentMeta }
    flattenOne(result, c, parentSegments, chain, meta)
  }
}

function flattenOne(
  result: FlattenedRoute[],
  c: CompiledRoute,
  parentSegments: CompiledSegment[],
  chain: RouteRecord[],
  meta: RouteMeta,
): void {
  // A group (`children`, no component) and a `layout` are no page: their address is the one of a child, or of none.
  const isPage = c.route.redirect || (!c.route.layout && (c.route.component || !c.children?.length))
  if (c.isWildcard) {
    if (isPage) result.push(makeFlatEntry(parentSegments, chain, meta, true))
    if (c.children && c.children.length > 0) {
      flattenWalk(result, c.children, parentSegments, chain, meta)
    }

    return
  }

  // fs-router emits ABSOLUTE paths for nested children (parent `/app` with child
  // `/app/dashboard`, not `dashboard`). Concatenating parent segments with an
  // already-absolute child would produce `/app/app/dashboard`, so the staticMap
  // lookup misses and resolveRoute returns `matched: []`. Detect the absolute
  // child and skip the parent prefix; relative children (`dashboard`, `:id`)
  // still inherit via concatenation.
  const childPath = c.route.path
  const isAbsoluteChild = typeof childPath === 'string' && childPath.startsWith('/')
  const joined = isAbsoluteChild ? c.segments : [...parentSegments, ...c.segments]
  if (c.children && c.children.length > 0) {
    flattenWalk(result, c.children, joined, chain, meta)
  }
  if (isPage) result.push(makeFlatEntry(joined, chain, meta, false))
}

// ─── Combined index ─────────────────────────────────────────────────────────

interface RouteIndex {
  /** O(1) lookup for fully static paths (including nested) */
  staticMap: Record<string, FlattenedRoute>
  /** First-segment dispatch: maps first path segment → candidate routes */
  segmentMap: Record<string, FlattenedRoute[]>
  /**
   * Second-level dispatch for the fast lane: per first-segment bucket,
   * fixed-segment-count candidates indexed by their count (`exact[n]`),
   * with splat/optional candidates in `flex` (their acceptable count is a
   * range, checked via `isSegmentCountCompatible`). A 4-segment URL in a
   * 5-candidate bucket walks ONLY `exact[4]` + `flex` — the count-mismatch
   * rejects the flat bucket scan paid per resolve disappear structurally.
   * Built once per index alongside `segmentMap` (which the general lane
   * still uses — its split-based path skips empty segments, so its
   * pathLen can differ from the fast lane's; sharing dispatch would be
   * wrong there).
   */
  segmentDispatch: Record<string, BucketDispatch | null>
  /** Routes whose first segment is dynamic (fallback) */
  dynamicFirst: FlattenedRoute[]
  /** Wildcard/catch-all routes */
  wildcards: FlattenedRoute[]
  /**
   * First-char fail-fast mask (see buildRouteIndex): `mask[c] === 1` ⇔ some
   * non-wildcard route's first segment starts with ASCII code `c`. `null`
   * when the mask can't be used (dynamic-first routes exist, or a route's
   * first char is non-ASCII).
   */
  firstCharMask: Uint8Array | null
  /** Filled by `notFoundIndexOf`. */
  notFound: NotFoundIndex | undefined
}

// ─── notFoundComponent ──────────────────────────────────────────────────────

/** A record, and the path it stands at. */
interface PlacedRecord {
  /** The record with its parents, outermost first. */
  chain: RouteRecord[]
  /** Its path (`/:lang/`, names as in `partsOf`), with a slash at both ends, so `/de/` is no start of `/desk/`. */
  prefix: string
  /** `holdsPages` of the record, so its component can hold the not-found page. */
  isLayout: boolean
}

/** A layout, or a route with children: its component stands around other pages. An empty list of children is none. */
const holdsPages = ({ layout, children }: RouteRecord): boolean => layout === true || !!children?.length

const withSlashes = (path: string): string => `/${path}/`.replace(/\/+/g, '/')

/**
 * The parts of a path as they are compared here: a name as `_readAddress` reads it. Only in the path of a route
 * (`isRoute`) does a `:` start a parameter, so at the start of a name it is written `%3A`.
 */
const partsOf = (path: string, isRoute: boolean): string[] =>
  splitPath(path).map((part) => (isRoute && part.startsWith(':') ? part : _readAddress(part, isRoute).replace(/^:/, '%3A')))

/** Every record at its path and at each `alias`, in the order of `routes`. */
function placed(records: RouteRecord[], parents: RouteRecord[] = [], parentPath = ''): PlacedRecord[] {
  return records.flatMap((record) => {
    const { path = '', alias = [] } = record
    const children = record.children ?? []
    const chain = [...parents, record]
    const isLayout = holdsPages(record)
    // As in `flattenOne`: the path decides for the aliases too whether the parent's comes before them.
    const start = path.startsWith('/') ? '' : parentPath

    return [path, alias].flat().flatMap((at) => {
      const prefix = withSlashes([start, ...partsOf(at, true)].join('/'))

      return [{ chain, prefix, isLayout }, ...placed(children, chain, prefix)]
    })
  })
}

const depthOf = ({ prefix }: PlacedRecord): number => prefix.split('/').length

/** The best one first: a layout, then the one with most parents, then the one with the longest path. */
const byRank = (a: PlacedRecord, b: PlacedRecord): number =>
  Number(b.isLayout) - Number(a.isLayout) || b.chain.length - a.chain.length || depthOf(b) - depthOf(a)

/** `/a/b/` and the paths above it: `/`, `/a/`, `/a/b/`. */
const startsOf = (prefix: string): string[] =>
  prefix
    .split('/')
    .slice(0, -1)
    .map((_, i, parts) => `${parts.slice(0, i + 1).join('/')}/`)

interface NotFoundIndex {
  /** The records with a `notFoundComponent` of each path. More than one where a route group stands. */
  pages: ReadonlyMap<string, readonly PlacedRecord[]>
  /** Every path that a route goes through. */
  known: ReadonlySet<string>
  /** Of a path, the ones that go on with a parameter: `/shop/` has `/shop/:id/`. */
  open: ReadonlyMap<string, ReadonlySet<string>>
  /** Development, filled by `reportLayoutAlone`: the layouts at their paths. */
  layouts?: ReadonlyMap<string, RouteRecord>
}

/** Built for the first address without a page: most apps never need it. */
function notFoundIndexOf(routes: RouteRecord[]): NotFoundIndex {
  const index = buildRouteIndex(routes)
  if (index.notFound) return index.notFound
  const records = placed(routes)
  const known = new Set(records.flatMap(({ prefix }) => startsOf(prefix)))
  const open = new Map<string, Set<string>>()
  for (const path of known) {
    const at = path.lastIndexOf('/', path.length - 2) + 1
    if (path[at] === ':') open.set(path.slice(0, at), (open.get(path.slice(0, at)) ?? new Set()).add(path))
  }
  const pages = new Map<string, PlacedRecord[]>()
  for (const page of records) {
    if (typeof page.chain.at(-1)!.notFoundComponent === 'function') pages.set(page.prefix, [...(pages.get(page.prefix) ?? []), page])
  }

  return (index.notFound = { pages, known, open })
}

/**
 * How far an address goes down the routes, part by part: a part that a route
 * writes out before a parameter, as for a page. So `/shop/x` stays below
 * `/shop`, whatever stands at `/:lang`. More than one path when several have a
 * parameter at the same place.
 */
function goDown({ known, open }: NotFoundIndex, parts: readonly string[]): string[] {
  let ends = ['/']
  const withParameter = (): string[] => ends.flatMap((end) => [...(open.get(end) ?? [])])
  for (const part of parts) {
    const written = ends.map((end) => `${end}${part}/`).filter((path) => known.has(path))
    const deeper = written.length > 0 ? written : withParameter()
    if (deeper.length === 0) return ends
    ends = deeper
  }

  // The address is at its end, and an optional parameter may be missing.
  return [...ends, ...withParameter().filter((path) => path.endsWith('?/'))]
}

const _indexCache = new WeakMap<RouteRecord[], RouteIndex>()

/**
 * Per-bucket second-level dispatch: candidates indexed by exact segment
 * count. ONLY built for buckets where every candidate has a fixed count
 * (no splat, no optional) — there a URL of length n can only ever match
 * `exact[n]`, so count-mismatch rejects disappear structurally AND
 * definition order is trivially preserved (only one count can match).
 * Buckets containing splat/optional candidates return `null` and keep the
 * ordered flat scan: first-match-wins across MIXED candidates (a splat
 * defined before a same-count param route must keep winning) cannot be
 * expressed in a count-indexed structure without re-merging order.
 */
interface BucketDispatch {
  /** exact[n] = candidates whose segmentCount === n, in definition order */
  exact: Array<FlattenedRoute[] | undefined>
}

function buildBucketDispatch(bucket: FlattenedRoute[]): BucketDispatch | null {
  const exact: Array<FlattenedRoute[] | undefined> = []
  for (const f of bucket) {
    if (f.hasSplat || f.hasOptional) return null
    ;(exact[f.segmentCount] ??= []).push(f)
  }

  return { exact }
}

/** Classify a single flattened route into the appropriate index bucket */
function indexFlatRoute(
  f: FlattenedRoute,
  staticMap: Record<string, FlattenedRoute>,
  segmentMap: Record<string, FlattenedRoute[]>,
  dynamicFirst: FlattenedRoute[],
  wildcards: FlattenedRoute[],
): void {
  // Static map: first static entry wins (preserves definition order)
  if (f.isStatic && f.staticPath && staticMap[f.staticPath] === undefined) {
    staticMap[f.staticPath] = f
  }

  if (f.isWildcard) {
    wildcards.push(f)
    return
  }

  // Root route "/" has 0 segments — already in static map
  if (f.segmentCount === 0) return

  // First-segment dispatch
  if (f.firstSegment) {
    let bucket = segmentMap[f.firstSegment]
    if (!bucket) {
      bucket = []
      segmentMap[f.firstSegment] = bucket
    }
    bucket.push(f)
  } else {
    dynamicFirst.push(f)
  }
}

function buildRouteIndex(routes: RouteRecord[]): RouteIndex {
  // Single WeakMap probe on the hot path — `compileRoutes` (its own
  // WeakMap) is only consulted on a cache MISS, so a warm resolve pays
  // ONE WeakMap.get instead of the two the previous shape did
  // (compileRoutes + buildRouteIndex were each probed per resolve).
  const cached = _indexCache.get(routes)
  if (cached) return cached

  const compiled = compileRoutes(routes)
  const flattened = flattenRoutes(compiled)

  // Null-prototype dictionary objects, NOT `Map` — measured ~3× faster on
  // the hit path (4.1ns vs 11.2ns per lookup in Bun/JSC; V8 comparable),
  // which is ~30% of the entire static-resolve cost. Null prototype makes
  // hostile keys (`__proto__`, `constructor`) plain own properties — the
  // same hardening radix3 relies on for its staticRoutesMap.
  const staticMap: Record<string, FlattenedRoute> = Object.create(null)
  const segmentMap: Record<string, FlattenedRoute[]> = Object.create(null)
  const dynamicFirst: FlattenedRoute[] = []
  const wildcards: FlattenedRoute[] = []

  for (const f of flattened) {
    indexFlatRoute(f, staticMap, segmentMap, dynamicFirst, wildcards)
  }

  const segmentDispatch: Record<string, BucketDispatch | null> = Object.create(null)
  for (const key in segmentMap) {
    const bucket = segmentMap[key]
    if (bucket) segmentDispatch[key] = buildBucketDispatch(bucket)
  }

  // First-char fail-fast mask: `mask[c] === 1` iff SOME non-wildcard route's first
  // URL segment starts with ASCII char code `c`. After a staticMap miss, a path
  // whose first char isn't in the mask can only match a wildcard, so resolveRoute
  // jumps straight there — the radix-tree-style first-char fail find-my-way gets
  // for free. Statics ARE in the mask: `/about/` misses the staticMap but must
  // still reach the general matcher. Disabled entirely when any first char is
  // non-ASCII or any route's first segment is dynamic; '%'-first paths are
  // handled at the check site.
  let firstCharMask: Uint8Array | null = dynamicFirst.length === 0 ? new Uint8Array(128) : null
  if (firstCharMask) {
    for (const key in segmentMap) {
      const c = key.charCodeAt(0)
      if (!(c < 128)) {
        firstCharMask = null
        break
      }
      firstCharMask[c] = 1
    }
  }
  if (firstCharMask) {
    for (const key in staticMap) {
      // key is the full path (`/about/team`); first-segment char is key[1].
      // A bare-root `'/'` static has no char 1 — nothing to mark (a miss
      // can never be the root path: root always hits the staticMap).
      if (key.length < 2) continue
      const c = key.charCodeAt(1)
      if (!(c < 128)) {
        firstCharMask = null
        break
      }
      firstCharMask[c] = 1
    }
  }

  const index: RouteIndex = {
    staticMap,
    segmentMap,
    segmentDispatch,
    dynamicFirst,
    wildcards,
    firstCharMask,
    notFound: undefined,
  }
  _indexCache.set(routes, index)

  return index
}

// ─── Fast path splitting ─────────────────────────────────────────────────────

/** Split path into segments without allocating a filtered array */
function splitPath(path: string): string[] {
  // Fast path for common cases
  if (path === '/') return []
  // Remove leading slash, split, no filter needed if path is clean
  const start = path.charCodeAt(0) === 47 /* / */ ? 1 : 0
  const end = path.length
  if (start >= end) return []

  const parts: string[] = []
  let segStart = start
  for (let i = start; i <= end; i++) {
    if (i === end || path.charCodeAt(i) === 47 /* / */) {
      if (i > segStart) {
        parts.push(path.substring(segStart, i))
      }
      segStart = i + 1
    }
  }

  return parts
}

/** Decode only if the segment contains a `%` character */
function decodeSafe(s: string): string {
  return s.indexOf('%') >= 0 ? safeDecodeURIComponent(s) : s
}

// ─── Offset-walking fast matcher ─────────────────────────────────────────────
//
// The general matcher materializes EVERY path segment as a substring plus a
// parts array per resolve (3 allocations for a 2-segment dynamic URL before
// matching starts) and compares static pattern segments via slice-then-===. The
// offset walker compares static segments IN PLACE (`startsWith` at an offset)
// and only materializes segments that become param values, dropping dynamic
// resolves from ~5 allocations to ~2.
//
// It only runs for "plain" paths — nothing that has to be read (escapes,
// accents), no `//` empty segments, no trailing slash.
// `scanCleanPath` detects those in the same pass that counts segments and
// returns -1, so every edge shape falls back to the general matcher and stays
// byte-identical by construction.

/**
 * First internal `/` offset (>= 1) from the most recent SUCCESSFUL
 * `scanCleanPath` call, or -1 for a single-segment path (no internal slash).
 * The fast lane reads this to slice the first segment for its dispatch-map key
 * WITHOUT a second `indexOf('/', 1)` pass — `scanCleanPath` already visited
 * that boundary while counting segments. Single-threaded synchronous read
 * immediately after the scan (same module-local memo pattern as
 * `_lastRoutes`/`_lastIndex`); only read when `scanCleanPath` returned >= 0,
 * so an early `-1` return never leaves an observable stale value.
 */
let _scanFirstSlash = -1

/**
 * Single-pass scan of a clean path (no query/hash): returns the segment
 * count when the path is "plain" (only signs that `_readAddress` leaves as they
 * are, no `//`, no trailing slash), or -1 when it must be read first and goes
 * to the general split-based matcher. On success it
 * also records the first internal `/` offset in `_scanFirstSlash` (see above).
 */
function scanCleanPath(path: string): number {
  const len = path.length
  let count = 0
  let prevSlash = true
  let firstSlash = -1
  // NOTE (negative result, kept so nobody re-tries it): a native `indexOf`-based
  // rewrite (memchr %-scan + slash-hopping) MEASURED SLOWER in a same-conditions
  // A/B — splat +15%, dynamic-1 +15% — because JSC's per-call `indexOf` overhead
  // exceeds this JIT-tightened char loop at realistic path lengths. Behavior is
  // locked against a frozen oracle copy in `scan-clean-path.test.ts`.
  for (let i = path.charCodeAt(0) === 47 /* / */ ? 1 : 0; i < len; i++) {
    const c = path.charCodeAt(i)
    if (c === 47 /* / */) {
      if (prevSlash) return -1 // `//` — empty segment
      if (firstSlash < 0) firstSlash = i // first internal boundary (for the fast-lane key)
      prevSlash = true
    } else {
      if (!PLAIN_SIGNS[c]) return -1 // an escape, an accent, … — has to be read
      if (prevSlash) {
        count++
        prevSlash = false
      }
    }
  }
  if (prevSlash && len > 1) return -1 // trailing slash
  _scanFirstSlash = firstSlash

  return count
}

/**
 * Test-only white-box hooks for the scan-equivalence fuzz
 * (`scan-clean-path.test.ts`): the scan and its `_scanFirstSlash` side
 * channel are module-internal, and the differential oracle needs BOTH
 * outputs to prove the native-scan rewrite behavior-identical to the
 * previous char-loop implementation.
 * @internal
 */
export const _scanCleanPathForTest = scanCleanPath

/** @internal */
export function _scanFirstSlashForTest(): number {
  return _scanFirstSlash
}

/**
 * Offset-walking equivalent of `matchFlattened` for plain paths (as
 * certified by `scanCleanPath`). Static segments compare in place; param
 * segments slice exactly once (no decode needed — the scan guaranteed no
 * `%`); splats slice the remainder in one operation (joining decoded
 * segments is unnecessary for the same reason).
 *
 * `firstSlash`: when >= 0, the caller has already PROVEN segment 0 is a static
 * match (it reached this route through `segmentDispatch`/`segmentMap`, which
 * are keyed by the route's static `firstSegment` === the path's first segment),
 * and `firstSlash` is the offset of the first internal `/`. We then skip
 * segment 0 entirely and resume matching at segment 1 (offset `firstSlash + 1`)
 * — eliding one `indexOf('/')` + one `startsWith` per matched dynamic route,
 * the exact re-comparison the dispatch key already performed. Pass -1 (the
 * `dynamicFirst`/param-first path, whose segment 0 is NOT pre-validated) to
 * match from segment 0 as before.
 */
function matchFlattenedFast(
  f: FlattenedRoute,
  path: string,
  pathLen: number,
  firstSlash: number,
): Record<string, string> | null {
  if (!isSegmentCountCompatible(f, pathLen)) return null

  let params: Record<string, string> | null = null
  const segments = f.segments
  const count = f.segmentCount
  const len = path.length
  // firstSlash >= 0 ⇒ segment 0 already matched via the dispatch key; resume at
  // segment 1 just past the first internal '/'. Else start at the leading '/'.
  let i = firstSlash >= 0 ? 1 : 0
  let offset = firstSlash >= 0 ? firstSlash + 1 : 1
  for (; i < count; i++) {
    const seg = segments[i]
    if (!seg) return null
    if (seg.isSplat) {
      if (params === null) params = {}
      params[seg.paramName] = path.slice(offset)
      return params
    }
    if (offset >= len) {
      // Path exhausted — only trailing optionals may remain
      if (!seg.isOptional) return null
      continue
    }
    let end = path.indexOf('/', offset)
    if (end === -1) end = len
    if (seg.isParam) {
      if (params === null) params = {}
      params[seg.paramName] = path.slice(offset, end)
    } else {
      if (end - offset !== seg.raw.length || !path.startsWith(seg.raw, offset)) return null
    }
    offset = end + 1
  }

  return params ?? {}
}

// ─── Path matching (compiled) ────────────────────────────────────────────────

/**
 * Match a single route pattern against a path segment.
 * Returns extracted params or null if no match.
 *
 * Supports:
 *   - Exact segments: "/about"
 *   - Param segments: "/user/:id"
 *   - Wildcard: "(.*)" matches everything
 */
/** Match a single pattern segment against a path segment, extracting params. Returns false on mismatch. */
function matchPatternSegment(
  pp: string,
  pt: string | undefined,
  params: Record<string, string>,
  pathParts: string[],
  i: number,
): 'splat' | 'continue' | 'fail' {
  if (pp.endsWith('*') && pp.startsWith(':')) {
    params[pp.slice(1, -1)] = pathParts.slice(i).map(safeDecodeURIComponent).join('/')
    return 'splat'
  }
  if (pp.endsWith('?') && pp.startsWith(':')) {
    if (pt !== undefined) params[pp.slice(1, -1)] = safeDecodeURIComponent(pt)
    return 'continue'
  }
  if (pt === undefined) return 'fail'
  if (pp.startsWith(':')) {
    params[pp.slice(1)] = safeDecodeURIComponent(pt)
    return 'continue'
  }

  return _readAddress(pp, true) === _readAddress(pt) ? 'continue' : 'fail'
}

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  if (pattern === '(.*)' || pattern === '*') return {}

  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)

  const params: Record<string, string> = {}
  for (let i = 0; i < patternParts.length; i++) {
    const result = matchPatternSegment(
      patternParts[i] as string,
      pathParts[i],
      params,
      pathParts,
      i,
    )
    if (result === 'splat') return params
    if (result === 'fail') return null
  }

  if (pathParts.length > patternParts.length) return null

  return params
}

// ─── Compiled matching helpers ────────────────────────────────────────────────

/** Collect remaining path segments as a decoded splat value.
 *
 * Builds the joined string directly via concatenation — avoids the
 * intermediate `string[]` allocation + `.push` per segment + `.join('/')`
 * round-trip the previous shape required. Decoding stays per-segment but
 * inlined here (cheap `indexOf('%')` check + return raw when no `%`),
 * skipping the `decodeSafe` function-call overhead. No signature change,
 * no JIT-shape impact on the static / dynamic fast paths.
 *
 * Microbench against the bench's `/files/docs/2024/report.pdf` shape
 * (4-segment splat, no `%`): ~32% throughput improvement (4.3M → 5.6M
 * ops/s @ 50-route table). Slow path with `%`-encoded segments
 * preserved by the inline `indexOf` check. */
function captureSplat(pathParts: string[], from: number, pathLen: number): string {
  let result = ''
  for (let j = from; j < pathLen; j++) {
    const p = pathParts[j]
    if (p === undefined) continue
    const decoded = p.indexOf('%') >= 0 ? safeDecodeURIComponent(p) : p
    result = result === '' ? decoded : `${result}/${decoded}`
  }

  return result
}

// ─── Flattened route matching ─────────────────────────────────────────────────

/** Check whether a flattened route's segment count is compatible with the path length */
function isSegmentCountCompatible(f: FlattenedRoute, pathLen: number): boolean {
  if (f.segmentCount === pathLen) return true
  if (f.hasSplat && pathLen >= f.segmentCount) return true
  if (f.hasOptional && pathLen >= f.minSegments && pathLen <= f.segmentCount) return true

  return false
}

/** Try to match a flattened route against path parts.
 *
 * `params` is lazy-initialized — the previous shape allocated `{}` BEFORE
 * the segment loop, wasted on every candidate that ultimately fails on a
 * static-segment mismatch (the common case in multi-candidate buckets
 * like `/admin` where several routes share the same first segment but
 * differ on the second). Starting as `null` and materializing on the
 * first param write saves one allocation per fail-on-mismatch candidate.
 * Returns a fresh `{}` (not a shared sentinel) when no params were
 * captured — consumers may mutate the returned object via `useParams()`
 * patterns. Same return shape as before; no signature change. */
function matchFlattened(
  f: FlattenedRoute,
  pathParts: string[],
): Record<string, string> | null {
  const pathLen = pathParts.length
  if (!isSegmentCountCompatible(f, pathLen)) return null

  let params: Record<string, string> | null = null
  const segments = f.segments
  const count = f.segmentCount
  for (let i = 0; i < count; i++) {
    const seg = segments[i]
    const pt = pathParts[i]
    if (!seg) return null
    if (seg.isSplat) {
      if (params === null) params = {}
      params[seg.paramName] = captureSplat(pathParts, i, pathLen)
      return params
    }
    if (pt === undefined) {
      if (!seg.isOptional) return null
      continue
    }
    if (seg.isParam) {
      if (params === null) params = {}
      params[seg.paramName] = decodeSafe(pt)
    } else if (seg.raw !== pt) {
      return null
    }
  }

  return params ?? {}
}

/** Search a list of flattened candidates for a match */
function searchCandidates(
  candidates: FlattenedRoute[],
  pathParts: string[],
): MatchResult | null {
  for (let i = 0; i < candidates.length; i++) {
    const f = candidates[i]
    if (!f) continue
    const params = matchFlattened(f, pathParts)
    if (params) {
      // Carry the pre-merged `f.meta` (computed ONCE at flatten time, byte-for-
      // byte equal to `mergeMeta(f.matchedChain)`) so the dynamic-route paths in
      // resolveRoute reuse it instead of re-running `mergeMeta` (a fresh alloc +
      // a per-record Object.assign loop) on every navigation — matching what the
      // static/wildcard fast paths already do.
      return { params, matched: f.matchedChain, meta: f.meta, searches: f.searches }
    }
  }

  return null
}

// ─── Route resolution ─────────────────────────────────────────────────────────

interface MatchResult {
  params: Record<string, string>
  matched: RouteRecord[]
  /** Pre-merged route meta from the matched FlattenedRoute (cached, not re-merged) */
  meta: RouteMeta
  /** The matched FlattenedRoute's records with a `search` (null = none in the chain) */
  searches: FlattenedRoute['searches']
}

// Shared frozen empties for the no-params / no-query / no-search cases —
// the dominant shapes. Freezing follows the `meta` precedent (frozen at
// flatten time): user mutation throws in strict mode instead of silently
// polluting a shared object, and the resolver skips three allocations per
// navigation. Non-empty params/query/search are still fresh per resolve.
const EMPTY_PARAMS: Record<string, string> = Object.freeze(Object.create(null))
const EMPTY_QUERY: Record<string, string> = Object.freeze(Object.create(null))
const EMPTY_SEARCH: Record<string, unknown> = Object.freeze(Object.create(null))
/** The `search` of a match whose schema refuses the address (see {@link resolvePage}). */
const REFUSED: Record<string, unknown> = Object.freeze({})

/** The `search` of the records that match `route`'s path refuses its query. */
export const isRefused = (route: ResolvedRoute): boolean => route.search === REFUSED

/** The records of `chain` that declare a `search`, `null` for none. */
function searchesOf(chain: readonly RouteRecord[]): RouteRecord[] | null {
  const out = chain.filter((record) => record.search)

  return out.length > 0 ? out : null
}

/** The search of a match. Small, so the matcher's hot paths inline it: most routes declare none. */
const searchAt = (records: readonly RouteRecord[] | null, query: Record<string, string>): Record<string, unknown> =>
  records ? (records[0]!.search!._defineSearch.read(records, query) ?? REFUSED) : EMPTY_SEARCH

/**
 * @internal Why the route that serves the path of `rawPath` is not found at
 * its query: its `search` refuses it. `undefined` when it does not. For the dev
 * server's not-found page and a prerender.
 */
export function _searchProblem(rawPath: string, routes: RouteRecord[]): string | undefined {
  const route = matchRoute(rawPath, routes)
  if (!isRefused(route) || route.isNotFound) return undefined
  for (const record of route.matched) {
    const problem = record.search?._defineSearch.problem(record)
    if (problem) return problem
  }

  return undefined
}

// Identity memo for the dominant single-router case: every navigation
// passes the SAME RouteRecord[] reference, so an identity check replaces
// the WeakMap probe (~0.5ns vs ~4ns). Multi-router apps alternate refs and
// fall back to the WeakMap-cached index — never rebuilt, never wrong.
let _lastRoutes: RouteRecord[] | null = null
let _lastIndex: RouteIndex | null = null

/**
 * Resolve a raw path (including query string and hash) against the route tree:
 * which records serve this PATH, whatever its query says. What decides over a
 * page by its path (its guards, its middleware, its render mode) asks this.
 * `search` is what the route's `search` read, `{}` when it refuses the query;
 * the router itself then shows the not-found page.
 */
export function resolveRoute(rawPath: string, routes: RouteRecord[]): ResolvedRoute {
  return matchRoute(rawPath, routes)
}

/** `route`, or the page shown in its place when its `search` refuses the address. */
const shown = (route: ResolvedRoute, routes: RouteRecord[]): ResolvedRoute =>
  isRefused(route) ? route.matched.find((record) => record.search)!.search!._defineSearch.page(route, routes) : route

/**
 * The page the router shows at `rawPath`. An address the route's `search`
 * refuses names no page: it resolves as a path without a route does.
 */
export const resolvePage = (rawPath: string, routes: RouteRecord[]): ResolvedRoute => shown(matchRoute(rawPath, routes), routes)

/** Uses the flattened index for O(1) static lookup and first-segment dispatch. */
function matchRoute(rawPath: string, routes: RouteRecord[]): ResolvedRoute {
  // Split the FRAGMENT first, then the query within the pre-hash part — WHATWG
  // URL order (`/path?query#hash`). Splitting `?` first leaked the hash into the
  // query (`/user/42?tab=posts#bio` -> `{ tab: 'posts#bio' }`) and misread a `?`
  // inside a fragment as a query separator.
  const hIdx = rawPath.indexOf('#')
  const beforeHash = hIdx >= 0 ? rawPath.slice(0, hIdx) : rawPath
  const hash = hIdx >= 0 ? rawPath.slice(hIdx + 1) : ''

  const qIdx = beforeHash.indexOf('?')
  const sentPath = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash
  const queryPart = qIdx >= 0 ? beforeHash.slice(qIdx + 1) : ''

  // Inline empty-query fast path — the dominant case (no query string)
  // skips the parseQuery call entirely; non-empty queries take the full
  // parser. Fresh `{}` per resolve is preserved (callers may mutate).
  const query = queryPart ? parseQuery(queryPart) : EMPTY_QUERY

  // Build index (identity memo for the single-router case; WeakMap-cached
  // build behind it)
  let index: RouteIndex
  if (routes === _lastRoutes && _lastIndex) {
    index = _lastIndex
  } else {
    index = buildRouteIndex(routes)
    _lastRoutes = routes
    _lastIndex = index
  }

  // Fast path 1: O(1) static Map lookup (covers nested static too). Its keys
  // are read already, so an address that is one needs no reading.
  let staticMatch = index.staticMap[sentPath]
  // From here on there is one form for every way to write an address. The
  // route has it as its `path`, so a guard that compares `to.path` sees the
  // names that decide which page is shown. A plain path has it already.
  const plainLength = staticMatch ? 0 : scanCleanPath(sentPath)
  let cleanPath = sentPath
  if (plainLength < 0) {
    // The lookup again: `//` is the page `/`, which the lanes below do not have.
    cleanPath = _readAddress(sentPath).replace(/\/{2,}/g, '/')
    staticMatch = index.staticMap[cleanPath]
  }
  if (staticMatch) {
    return {
      path: cleanPath,
      params: EMPTY_PARAMS,
      query,
      hash,
      matched: staticMatch.matchedChain,
      meta: staticMatch.meta,
      search: searchAt(staticMatch.searches, query),
    }
  }

  // First-char fail-fast (see RouteIndex.firstCharMask): after the static
  // miss, a path whose first-segment char no non-wildcard route starts with
  // can only match a wildcard — return it directly, skipping the dispatch and
  // the general matcher (the first-char fail a radix tree gets for free). The
  // path is read by now, as the names of the routes are, so their first
  // characters are the same. `charCodeAt(1)` is NaN for the bare root `'/'` and for `''` —
  // both fail `cc < 128` and jump: correct, since a root route would have hit
  // the staticMap above, and the general lane resolves both to the same
  // wildcard/not-found tail.
  //
  // A path that does not start with `/` takes the same miss tail: no route
  // matches it. Every lane below assumes the leading `/` (the fast lane slices
  // the first segment from index 1), so without this `xabout` resolved to
  // `/about` with its first character dropped.
  const mask = index.firstCharMask
  const cc = cleanPath.charCodeAt(1)
  if (
    cleanPath.charCodeAt(0) !== 47 ||
    (mask && !(cc < 128 && mask[cc] === 1))
  ) {
    const w = index.wildcards[0]
    if (w) {
      return {
        path: cleanPath,
        params: EMPTY_PARAMS,
        query,
        hash,
        matched: w.matchedChain,
        meta: w.meta,
        search: searchAt(w.searches, query),
      }
    }
    // Same not-found tail as the full pipeline: the mask only skips MATCHING
    // work, never changes what a non-match resolves to.
    return unmatched(cleanPath, query, hash, routes)
  }

  // Split path for segment-based matching
  // Fast lane: plain paths (the overwhelmingly common shape) match via the
  // offset walker: static pattern segments compare in place, only param values
  // are sliced, no
  // parts array is allocated. `scanCleanPath` certifies the shape in a
  // single pass and returns -1 for anything that needs the general
  // split-based matcher, which is preserved below byte-for-byte.
  if (plainLength >= 0) {
    if (plainLength > 0) {
      // `_scanFirstSlash` was just set by `scanCleanPath` — reuse it to slice
      // the first segment instead of re-scanning with `indexOf('/', 1)`.
      const first =
        _scanFirstSlash < 0 ? cleanPath.slice(1) : cleanPath.slice(1, _scanFirstSlash)
      const dispatch = index.segmentDispatch[first]
      if (dispatch !== undefined) {
        // Candidates: count-indexed when the bucket is all-fixed (null =
        // bucket has splat/optional candidates → ordered flat scan).
        const candidates = dispatch !== null ? dispatch.exact[plainLength] : index.segmentMap[first]
        if (candidates) {
          for (let i = 0; i < candidates.length; i++) {
            const f = candidates[i]
            if (!f) continue
            // Every candidate in this bucket is keyed by `first` (its static
            // `firstSegment`), so segment 0 is a guaranteed match — skip it via
            // `_scanFirstSlash`.
            const params = matchFlattenedFast(f, cleanPath, plainLength, _scanFirstSlash)
            if (params) {
              return {
                path: cleanPath,
                params,
                query,
                hash,
                matched: f.matchedChain,
                meta: f.meta,
                search: searchAt(f.searches, query),
              }
            }
          }
        }
      }
    }
    const dyn = index.dynamicFirst
    for (let i = 0; i < dyn.length; i++) {
      const f = dyn[i]
      if (!f) continue
      // Param-first routes: segment 0 is NOT pre-validated — match from the top.
      const params = matchFlattenedFast(f, cleanPath, plainLength, -1)
      if (params) {
        return {
          path: cleanPath,
          params,
          query,
          hash,
          matched: f.matchedChain,
          meta: f.meta,
          search: searchAt(f.searches, query),
        }
      }
    }
    const w = index.wildcards[0]
    if (w) {
      return {
        path: cleanPath,
        params: EMPTY_PARAMS,
        query,
        hash,
        matched: w.matchedChain,
        meta: w.meta,
        search: searchAt(w.searches, query),
      }
    }
  } else {
    // General lane: paths with an escape, or with a slash at the end.
    const pathParts = splitPath(cleanPath)
    // A page without params goes first here too, as it does under its plain address.
    const own = index.staticMap[`/${pathParts.join('/')}`]
    const bucket = index.segmentMap[pathParts[0]!]
    const match =
      (own && searchCandidates([own], pathParts)) ??
      (bucket && searchCandidates(bucket, pathParts)) ??
      searchCandidates(index.dynamicFirst, pathParts)
    if (match) {
      return {
        path: cleanPath,
        params: match.params,
        query,
        hash,
        matched: match.matched,
        meta: match.meta,
        search: searchAt(match.searches, query),
      }
    }

    const w = index.wildcards[0]
    if (w) {
      return {
        path: cleanPath,
        params: {},
        query,
        hash,
        matched: w.matchedChain,
        meta: w.meta,
        search: searchAt(w.searches, query),
      }
    }
  }

  return unmatched(cleanPath, query, hash, routes)
}

/** The layouts `reportLayoutAlone` has named. Development only. */
const _toldAlone = new WeakSet<RouteRecord>()

/** Development: somebody asks for the address of a layout that has no page there. Said once for each layout. */
function reportLayoutAlone(path: string, routes: RouteRecord[]): void {
  const index = notFoundIndexOf(routes)
  const layouts = (index.layouts ??= new Map(placed(routes).flatMap(({ chain, prefix }) => (chain.at(-1)!.layout ? [[prefix, chain.at(-1)!]] : []))))
  const parts = partsOf(path, false)
  const place = goDown(index, parts).find((end) => layouts.has(end) && splitPath(end).length === parts.length)
  const layout = place && layouts.get(place)
  if (!layout || _toldAlone.has(layout)) return
  _toldAlone.add(layout)
  // pyreon-lint-disable-next-line pyreon/dev-guard-warnings -- the one caller asks for development, so production has no call
  console.warn(
    `[Pyreon Router] "${path}" is not found: the layout at "${place.slice(0, -1) || '/'}" has no page for its own address. ` +
      'Give it a child there: with @pyreon/zero an `index.tsx` beside its `_layout.tsx`. An empty one is enough.',
  )
}

/**
 * The route of a path no record matches: the deepest parent
 * `notFoundComponent` whose path is a prefix of it, INSIDE its ancestor
 * layouts, so the 404 page carries the same chrome (headers, footers,
 * navigation) as regular pages. `matched` is empty when there is none, and
 * the caller renders its own not-found page without a layout.
 */
function unmatched(
  path: string,
  query: Record<string, string>,
  hash: string,
  routes: RouteRecord[],
): ResolvedRoute {
  if (process.env.NODE_ENV !== 'production') reportLayoutAlone(path, routes)
  const nowhere: ResolvedRoute = { path, params: {}, query, hash, matched: [], meta: {}, search: {} }
  const page = notFoundPage(routes, path)

  return page ? notFoundRoute({ ...nowhere, params: page.params }, page.matched) : nowhere
}

/**
 * The not-found state of a route that MATCHED but whose loader threw
 * `notFound()` ("matched route, missing resource"): the closest not-found page
 * in the layouts of the route itself (`notFoundAt`), keeping the URL's path,
 * params, query and hash. `matched` is empty when none of them has one;
 * `isNotFound` is `true` either way, so SSR answers 404.
 *
 * `guard.at` names another page, and `guard` is kept as `_guard`: a guard's
 * `notFound()` (#5114) asks for the one above the record that denied, a static
 * `404.html` for the one of its folder. Any path resolves, so a stale one is
 * still a not-found page, never a throw.
 */
export function resolveLoaderNotFound(route: ResolvedRoute, routes: RouteRecord[], guard?: GuardNotFoundState): ResolvedRoute {
  const at = guard ? guard.at : notFoundAt(route.matched, routes)

  return shown(notFoundRoute({ ...route, _guard: guard }, (at !== null && notFoundPage(routes, at, true)?.matched) || []), routes)
}

/** `matched` at the address of `at`. Its layouts read the search like on any other page. */
export const servedBy = (at: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'hash'>, matched: RouteRecord[]): ResolvedRoute => ({
  ...at,
  matched,
  meta: mergeMeta(matched),
  search: searchAt(searchesOf(matched), at.query),
})

/** The route of a not-found chain at the address of `at`. */
const notFoundRoute = (at: ResolvedRoute, matched: RouteRecord[]): ResolvedRoute => ({ ...servedBy(at, matched), isNotFound: true })

/**
 * What the app shows at the address of a route when no route serves its path:
 * the catch-all route that the matcher finds first (`/files/:rest*`,
 * `/:rest*`, then `*`), else the nearest `notFoundComponent`.
 */
export function unserved({ path, query, hash }: ResolvedRoute, routes: RouteRecord[]): ResolvedRoute {
  const index = buildRouteIndex(routes)
  const parts = splitPath(path)
  // Not one that refuses the address itself: it may be the route this is about.
  const rest = [...(index.segmentMap[parts[0]!] ?? []), ...index.dynamicFirst].filter((f) => f.hasSplat && searchAt(f.searches, query) !== REFUSED)
  const { params, matched } = searchCandidates(rest, parts) ?? { params: EMPTY_PARAMS, matched: index.wildcards[0]?.matchedChain }

  return matched ? servedBy({ path, params, query, hash }, matched) : unmatched(path, query, hash, routes)
}

// ─── notFoundComponent walking ───────────────────────────────────────────────

/** Synthetic leaf RouteRecord used by the 404 fallback. Carries no real
 * path matching — the resolver inserts it at the end of the chain when
 * a parent `notFoundComponent` is the closest fallback for the URL. */
const SYNTHETIC_NOT_FOUND_PATH = '__pyreon_not_found_leaf__'

const notFoundLeaf = ({ notFoundComponent, notFoundMeta }: RouteRecord): RouteRecord => ({
  path: SYNTHETIC_NOT_FOUND_PATH,
  component: notFoundComponent as RouteComponent,
  ...(notFoundMeta && { meta: notFoundMeta }),
})

/** The records with a `notFoundComponent` at the path of `parts` and above it, the closest one first. */
const pagesAbove = (index: NotFoundIndex, parts: readonly string[]): PlacedRecord[] =>
  goDown(index, parts)
    .flatMap(startsOf)
    .flatMap((start) => index.pages.get(start) ?? [])
    .sort(byRank)

/**
 * The closest not-found page that belongs only to layouts among `above`, as
 * the path it is looked up with (`notFoundPage`: `/`, `/admin`, `/#1`), or
 * `null` when there is none. For a loader's `notFound()` `above` is the page
 * with its layouts, for a guard's the layouts above the record that denied.
 *
 * A route group has the path of what is around it, so a path alone can name the
 * page of another folder: those are stepped over.
 */
export function notFoundAt(above: readonly RouteRecord[], routes: RouteRecord[]): string | null {
  const index = notFoundIndexOf(routes)
  let place = '/'
  const places = [place, ...above.map(({ path }) => (place = path.startsWith('/') ? path : `${place}/${path}`.replace(/\/+/g, '/')))]
  const found = places
    .flatMap((at) => pagesAbove(index, partsOf(at, true)).map((page, nth) => ({ ...page, at: at.replace(/#/g, '%23') + (nth ? `#${nth}` : '') })))
    // fs-router gives the page of a layout to each page in it too.
    .filter(({ chain }) => chain.every((r) => !holdsPages(r) || above.includes(r)))

  return found.sort(byRank)[0]?.at ?? null
}

/**
 * The chain `[...parents, record, syntheticLeaf]` of the closest record with a
 * `notFoundComponent` above `path`, or `null` when there is none. `params` are
 * those that its layouts have in this address.
 *
 * One at `/de` is for `/de` and `/de/unknown`, and not for `/desk`. One at
 * `/:lang` is for `/fr/unknown`. One at `/` is for every address.
 *
 * `isRoute`: the path of a route, as `notFoundAt` gives it, and not an address.
 * `/de#1` asks for the second closest one above `/de`, `/de#2` for the third,
 * and a number that is too high for the last one.
 */
function notFoundPage(routes: RouteRecord[], path: string, isRoute = false): { matched: RouteRecord[]; params: Record<string, string> } | null {
  const index = notFoundIndexOf(routes)
  const [place = '', nth = 0] = path.split('#')
  const parts = splitPath(place)
  const pages = pagesAbove(index, partsOf(place, isRoute))
  const found = pages[+nth] ?? pages.at(-1)
  if (!found) return null
  const { chain, prefix, isLayout } = found
  const params: Record<string, string> = {}
  for (const [i, { isParam, isSplat, paramName }] of splitPath(prefix).map(compileSegment).entries()) {
    const part = parts[i]
    if (isParam && part !== undefined) params[paramName] = isSplat ? captureSplat(parts, i, parts.length) : decodeSafe(part)
  }
  const leaf = notFoundLeaf(chain.at(-1)!)
  // fs-router gives the component to the layout and to every page under it. In a layout it shows in the layout's `<RouterView />`.
  if (isLayout) return { matched: [...chain, leaf], params }

  // A page has no place for it, so a default layout of our own holds it: `<main data-pyreon-default-chrome><RouterView /></main>`.
  // `components.tsx` hands it in when it loads (`_setDefaultChromeLayout`). Without it the caller renders the page alone.
  return _defaultChromeLayout ? { matched: [{ path: prefix.slice(0, -1) || '/', component: _defaultChromeLayout }, leaf], params } : null
}

/** Merge meta from matched routes (leaf takes precedence) */
function mergeMeta(matched: RouteRecord[]): RouteMeta {
  const meta: RouteMeta = {}
  for (const record of matched) {
    if (record.meta) Object.assign(meta, record.meta)
  }
  // Match the freeze-on-construction contract enforced in `makeFlatEntry`
  // so the not-found-fallback path can't silently leak a mutable meta
  // when the rest of the system promises immutability. Same rationale —
  // user code calling `(props as any).meta.x = ...` should throw
  // consistently regardless of which resolver path produced the meta.
  return Object.freeze(meta) as RouteMeta
}

/** Same keys, same values. Route params are flat string maps. */
export function sameParams(a: Record<string, string>, b: Record<string, string>): boolean {
  if (a === b) return true
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const k of keys) {
    if (a[k] !== b[k] || !(k in b)) return false
  }

  return true
}

/**
 * Two resolutions show the SAME page: the same matched records (by identity)
 * with the same params. Only the query and the hash may differ. Such a
 * navigation updates the route reactively; it never remounts the view (#4814).
 */
export function sameMatchedRoute(a: ResolvedRoute, b: ResolvedRoute): boolean {
  if (a.matched.length !== b.matched.length) return false
  for (let i = 0; i < a.matched.length; i++) {
    if (a.matched[i] !== b.matched[i]) return false
  }

  return sameParams(a.params, b.params)
}

/** `record`, in its path or an alias, names a path param that differs between `a` and `b`. */
const ownParamDiffers = (record: RouteRecord, a: ResolvedRoute, b: ResolvedRoute): boolean =>
  !sameParams(a.params, b.params) &&
  // A plain segment has the name '', which no route has a param for.
  [record.path, record.alias].flat().join('/').split('/').map(compileSegment).some(({ paramName }) => a.params[paramName] !== b.params[paramName])

/** The key of a record's loader for a route (`_loaderMountKeyOf`), `undefined` without a loader. */
export type MountKeyOf = (record: RouteRecord, route: ResolvedRoute) => string | undefined

/**
 * Does the view at `depth` keep what it shows of a record that is in both
 * routes? A page (the last record) stays for the same params, and any record
 * with a loader for the same key, which the caller compares. Else the view is
 * built anew.
 */
export const staysMounted = (a: ResolvedRoute, b: ResolvedRoute, depth: number): boolean =>
  depth < b.matched.length - 1 || sameParams(a.params, b.params)

/** Does the view of `record`, at `depth` in `from`, go when `to` comes? */
export const viewGoes = (record: RouteRecord, depth: number, from: ResolvedRoute, to: ResolvedRoute, keyOf: MountKeyOf): boolean =>
  record !== to.matched[depth] || !staysMounted(from, to, depth) || keyOf(record, from) !== keyOf(record, to)

/**
 * The records that a navigation from `from` to `to` leaves, parent first: the
 * first one whose view goes or with another value of a param of its own
 * (`/users/1/edit` to `/users/2/edit`, where a layout can keep its view), and
 * every record inside it. `there`: the records of `from` that are on the screen.
 */
export function leftRecords(there: RouteRecord[], from: ResolvedRoute, to: ResolvedRoute, keyOf: MountKeyOf): RouteRecord[] {
  const first = there.findIndex((record, depth) => viewGoes(record, depth, from, to, keyOf) || ownParamDiffers(record, from, to))

  return first < 0 ? [] : there.slice(first)
}

/**
 * A PROGRAMMATIC `replace` that keeps the page (same records, same params, same
 * hash; only the query moved) is an in-place edit of the current entry. A
 * browser traversal is never one: Back/Forward keeps its scroll handling.
 */
export function isInPlaceReplace(
  replace: boolean,
  fromBrowser: boolean,
  to: ResolvedRoute,
  from: ResolvedRoute,
): boolean {
  return replace && !fromBrowser && to.hash === from.hash && sameMatchedRoute(to, from)
}

/** Build a path string from a named route's pattern and params */
export function buildPath(pattern: string, params: Record<string, string>): string {
  const built = pattern.replace(/\/:([^/]+)\?/g, (_match, key) => {
    const val = params[key]
    // Optional param — omit the entire segment if no value provided
    if (!val) return ''
    return `/${encodeURIComponent(val)}`
  })

  return built.replace(/:([^/]+)\*?/g, (match, key) => {
    const val = params[key] ?? ''
    // Splat params contain slashes — don't encode them
    if (match.endsWith('*')) return val.split('/').map(encodeURIComponent).join('/')
    return encodeURIComponent(val)
  })
}

/** Find a route record by name (recursive, O(n)). Prefer buildNameIndex for repeated lookups. */
export function findRouteByName(name: string, routes: RouteRecord[]): RouteRecord | null {
  for (const route of routes) {
    if (route.name === name) return route
    if (route.children) {
      const found = findRouteByName(name, route.children)
      if (found) return found
    }
  }

  return null
}

/**
 * Pre-build a name → RouteRecord index from a route tree for O(1) named navigation.
 * Called once at router creation time; avoids O(n) depth-first search per push({ name }).
 */
export function buildNameIndex(routes: RouteRecord[]): Map<string, RouteRecord> {
  const index = new Map<string, RouteRecord>()
  function walk(list: RouteRecord[]): void {
    for (const route of list) {
      if (route.name) index.set(route.name, route)
      if (route.children) walk(route.children)
    }
  }
  walk(routes)

  return index
}

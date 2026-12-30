import type { Context } from '@pyreon/core'
import { createContext, useContext } from '@pyreon/core'
import { type Computed, computed, isClient } from '@pyreon/reactivity'
import type { RouteRecord, RouterInstance } from './types'
import { loaderContext, withRequest } from './loader-context'
import { mayStorePrefetched, setLoaderData, warnJsxLoaderData } from './loader-data-store'
import { _lifeOf } from './life'
import { isNotFoundError } from './not-found'

// Dev-mode gate + counter sink. See packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Context frame that holds the loader data for the currently rendered route record.
 * Pushed by RouterView's withLoaderData wrapper before invoking the route component.
 * RouterView provides a {@link LoaderDataCell}; any other value (a test, a custom
 * provider) is read as the data itself.
 */
export const LoaderDataContext: Context<unknown> = createContext<unknown>(undefined)

const CELL: unique symbol = Symbol('pyreon.loaderDataCell')

/**
 * What RouterView provides at one depth: the route's loader data as a memoised
 * reactive read. A page stays mounted while its matched record, params and
 * loader key are unchanged (#4814); data that changes under the same key (a
 * revalidation, `staleWhileRevalidate`, `gcTime: 0`, a server loader) arrives
 * in place through it.
 * @internal
 */
export interface LoaderDataCell {
  readonly [CELL]: true
  /** The current data. Notifies only when the data's IDENTITY changes. */
  read: Computed<unknown>
}

/** @internal */
export function createLoaderDataCell(read: () => unknown): LoaderDataCell {
  // Memoised: the raw read wakes on every navigation tick (`_loadingSignal`,
  // the route), but consumers re-run only when the data itself changes.
  return { [CELL]: true, read: computed(read) }
}

function isLoaderDataCell(value: unknown): value is LoaderDataCell {
  return typeof value === 'object' && value !== null && (value as Partial<LoaderDataCell>)[CELL] === true
}

/**
 * The current route's loader data, as a reactive accessor. Read it inside JSX,
 * an `effect` or a `computed` and it follows the data: the page is not
 * remounted when the data changes under the same loader key (a
 * `router.revalidate()`, a `staleWhileRevalidate` refresh, a `gcTime: 0`
 * loader, a server loader re-run on a query-only navigation), so inputs keep
 * their focus and local state survives (a query-only navigation re-runs the
 * loader under the default key and delivers its data the same way). A
 * different `loaderKey`, else path + params, is a different resource and
 * remounts the page.
 *
 * Must be called inside a route component rendered by <RouterView />.
 *
 * @example
 * const routes = [{ path: "/users", component: Users, loader: fetchUsers }]
 *
 * function Users() {
 *   const users = useLoaderData<User[]>()
 *   return <For each={users} by={(u) => u.id}>{(u) => <li>{u.name}</li>}</For>
 * }
 */
export function useLoaderData<T = unknown>(): () => T {
  const value = useContext(LoaderDataContext)
  if (isLoaderDataCell(value)) return value.read as () => T

  return () => value as T
}

/**
 * Run a path's loaders ahead of its render or its navigation.
 *
 * - On a SERVER, for the router's own URL (an SSR handler before
 *   `renderToString`): the initial navigation's guards run first, and if they
 *   approve, every loader of the chain runs. Prefer
 *   `preloadRoute(router, path, request)`, which also resolves lazy components
 *   (this function does not, and an unresolved `lazy()` renders blank).
 * - For any other URL than the one the router is at (another query of the same
 *   path included) it is a PREFETCH: no guard runs, and a prefetch never runs a loader on its own
 *   authority. Only the loaders whose route set `prefetchLoader: true` run;
 *   the others run at the navigation, after its guards. On a server there is
 *   no such navigation, so a skipped loader warns in development.
 *
 * The optional `request` is forwarded to each loader's `LoaderContext.request`,
 * letting server-side loaders read cookies / auth headers and `throw redirect()`
 * before the layout renders. A loader that throws `redirect()` propagates the
 * thrown error here — the SSR handler's `catch` converts it into a 302/307
 * `Location:` Response.
 *
 * @example
 * // Warm the data of a route that set `prefetchLoader: true`:
 * await prefetchLoaderData(router, '/users/42')
 */
export function prefetchLoaderData(router: RouterInstance, path: string, request?: Request): Promise<void> {
  return prefetchChain(router, path, (record, route, signal) => withRequest(loaderContext(record, route, signal), request))
}

/**
 * {@link prefetchLoaderData}'s work. `context` builds each loader's context:
 * link prefetch (always in a browser) keeps the default, so a client bundle
 * never calls the request hand-off (`withRequest`).
 * @internal
 */
export async function prefetchChain(
  router: RouterInstance,
  path: string,
  context: typeof loaderContext = loaderContext,
): Promise<void> {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('router.prefetch')
  // Once a sign-out has ended it, no loader starts for this prefetch any more, and no answer is kept.
  const alive = _lifeOf(router)
  // The router's INITIAL path (an SSR recipe built on this function) runs
  // the initial navigation's guards first, exactly like `preloadRoute`: a
  // route they did not approve runs no loader; on the server a guard
  // redirect or a throwing guard rejects here.
  if (!(await router._approveInitial(path))) return
  // Then load the route's lazy `search` (#5085). For the initial
  // path the guards' pipeline has already resolved it (before any guard).
  // `null` (the common case: nothing to load) is not awaited, so the loaders
  // start in the same tick as without a `search`.
  const searches = router._loadSearches(router._resolve(path).matched)
  if (searches !== null) await searches
  if (!alive()) return
  const route = router._resolve(path)
  // Use a local AbortController — prefetch is best-effort and must NOT
  // clobber `router._abortController`, which belongs to the active
  // navigation. Previously, hovering a link during a navigation replaced
  // the nav's controller, destroying its abort capability.
  const ac = new AbortController()
  // Whose authority runs the loaders: the router's own URL was approved by
  // its guards (`_loadersApproved`). Any other URL, another query of the page
  // on screen included, is a PREFETCH: no guard approved it, and none can run
  // for it (guards have side effects and redirect). A prefetch never runs a
  // loader on its own authority, so only the loaders whose route opted in
  // (`prefetchLoader: true`) run; the rest wait for the navigation.
  const approved = router._loadersApproved(path)
  const withLoader = route.matched.filter((r) => r.loader)
  const runs = approved ? withLoader : withLoader.filter((r) => r.prefetchLoader === true)
  if (process.env.NODE_ENV !== 'production' && !isClient && runs.length < withLoader.length && !router._isOwnUrl(path)) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon Router] prefetchLoaderData(router, "${path}") skipped ${withLoader.length - runs.length} loader(s): the router is at another URL (the query counts), so the guards of "${path}" have not run. Create the router at the URL you render: createRouter({ routes, url: path }), then preloadRoute(router, path, request).`,
    )
  }
  await Promise.all(
    runs
      .map(async (r) => {
        // Route through the router's loader cache + in-flight dedup
        // (`executeLoader` — the same path navigations take). Pre-fix this
        // called `r.loader()` RAW, so a hover-prefetch followed by the
        // click's navigation ran the loader TWICE (the nav's cache lookup
        // missed because prefetch never wrote `_loaderCache`, and its
        // in-flight dedup missed because prefetch never registered in
        // `_loaderInflight`) — the exact double-fetch prefetching exists
        // to avoid. Loader errors (incl. thrown `redirect()`) propagate
        // to the caller exactly as before.
        let data: unknown
        try {
          data = await router._executeLoader(
            r,
            context(r, route, ac.signal),
            route,
          )
        } catch (err) {
          // `notFound()` → the page's not-found state (see `preloadRoute`),
          // not a rejection. Another URL's does not replace the page on
          // screen (#5261): navigating there runs the loader and commits it.
          if (!isNotFoundError(err)) throw err
          if (!alive() || !router._loadersApproved(path)) return
          router._loaderNotFound?.set(route.path)
        }
        if (alive() && mayStorePrefetched(router, r, route)) setLoaderData(router, r, route, data)
      }),
  )
}

/**
 * Key in the serialized loader-data blob marking a not-found page: `true`
 * for a loader's `notFound()`; for a guard's (#5114), the path the SERVER
 * looked the page up for, which the browser looks it up for too. Route paths
 * always start with `/`, so it cannot collide. The blob is page text: a
 * hand-edited one can only make that browser render another not-found chain
 * (code it already has) without data; the server sends nothing for it.
 */
const LOADER_NOT_FOUND_KEY = '__pyreonNotFound'

/**
 * Key in the blob naming the records whose loader returned nothing, or what
 * JSON leaves out: the browser would load them again (#5408).
 */
const LOADER_EMPTY_KEY = '__pyreonEmpty'

/**
 * The blob key of every record in the matched chain: its path, or `path#<n>`
 * for the n-th further record at the SAME path (a layout and its index page).
 * EVERY record counts, with or without data: the server and the browser walk
 * the same chain, so both give a record the same key.
 */
function blobKeys(matched: readonly RouteRecord[]): [RouteRecord, string][] {
  const seen = new Map<string, number>()

  return matched.map((record) => {
    const n = seen.get(record.path) ?? 0
    seen.set(record.path, n + 1)

    return [record, n === 0 ? record.path : `${record.path}#${n}`]
  })
}

/**
 * Serialize loader data to a JSON-safe plain object for embedding in SSR HTML.
 * Keys are route path patterns (stable across server and client).
 *
 * Only the rendered chain's data is serialized, and nothing while the
 * initial navigation's guards are pending or after they cancelled it.
 *
 * @example — SSR handler:
 * await preloadRoute(router, path, request)
 * const { html, head } = await renderWithHead(h(App, null))
 * const page = `...${head}
 *   <script>window.__PYREON_LOADER_DATA__=${stringifyLoaderDataForScript(serializeLoaderData(router))}</script>
 *   ...${html}...`
 */
export function serializeLoaderData(router: RouterInstance): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  // Only the APPROVED chain is serialized: while the initial navigation's
  // guards are pending, or after they cancelled it, nothing was approved.
  if (router._initialGate?.() === true) return result
  const current = router.currentRoute()
  const matched = current.matched
  // The server rendered the loader-not-found chain: tell the client so it
  // starts in the same state (otherwise it would resolve the real route and
  // the hydration would mismatch).
  // A guard's `notFound()` page (#5114): the path the server looked it up for.
  if (current.isNotFound === true && router._loaderNotFound?.peek() === current.path) {
    // (Set only for the page on screen: the next commit clears it.)
    result[LOADER_NOT_FOUND_KEY] = router._guardNotFound?.at ?? true
  }
  const empty: string[] = []
  for (const [record, key] of blobKeys(matched)) {
    if (!router._loaderData.has(record)) continue
    const data = router._loaderData.get(record)
    if (process.env.NODE_ENV !== 'production') warnJsxLoaderData(record.path, data)
    if (data === undefined || typeof data === 'function' || typeof data === 'symbol') empty.push(key)
    else result[key] = data
  }
  if (empty.length > 0) result[LOADER_EMPTY_KEY] = empty
  // Records carrying data but NOT in the current chain (a prefetch of another
  // path, a loader of a route whose guards did not approve it) are never
  // serialized: the blob is the rendered chain's data and nothing else.

  return result
}

/**
 * Serialize loader data to script-safe JSON TEXT: a JSON response body (the
 * `/_pyreon/data` endpoint) or a `<script type="application/json">` block read
 * back with `JSON.parse`. For an EXECUTABLE `<script>window.X=…</script>`
 * assignment use {@link stringifyLoaderDataForScript}: a JS object literal
 * treats a `"__proto__"` key as a prototype setter, JSON does not.
 *
 * M2.2 — Drop-in replacement for `JSON.stringify(serializeLoaderData(router))`
 * with three correctness wins:
 *   1. **Strips functions / symbols / undefined values silently** so a loader
 *      that accidentally returns `{ data, fn: () => {} }` doesn't crash
 *      hydration — `JSON.stringify` drops these by default for the value
 *      itself but THROWS on circular references containing them. The custom
 *      replacer drops them inline so the surrounding object survives.
 *   2. **Detects circular references** with a WeakSet and emits a clear
 *      `[Pyreon] Loader returned circular reference at key "<path>"` error
 *      naming the offending key instead of `Converting circular structure
 *      to JSON` (which doesn't tell the user which loader is broken).
 *   3. **Neutralises the inline-`<script>` context** so embedding the JSON in
 *      a `<script>` body can't corrupt the script boundary — centralised so
 *      every caller (loader-data at `html.ts` + `render-page.ts`, and the
 *      store-state twin `__PYREON_STORE_STATE__` at `render-page.ts`, which
 *      all route through THIS helper) is protected uniformly. Escaping only
 *      `</` was insufficient: the HTML tokenizer enters script-data-double-
 *      escaped state on `<!--` followed by `<script` — NEITHER token contains
 *      a slash — so a loader value like `<!--<script>` survived verbatim and
 *      broke the script boundary (hydration DoS; XSS-adjacent). Escaping the
 *      whole `<` class makes `</script`, `<!--`, and `<script` all
 *      unformable, and U+2028/U+2029 (raw JS line terminators that JSON does
 *      NOT escape) are folded in — they are legal in JSON but a `SyntaxError`
 *      inside a `<script>`. `>` and `&` need no handling here: character
 *      references are not decoded in script-data, and `-->` cannot close a
 *      comment that can no longer be opened. Every escaped form parses back
 *      to the original character under `JSON.parse`, so hydrated data is
 *      byte-identical — only the SERIALIZED representation is neutralised.
 *
 * Returns the safely-escaped JSON string ready to drop into a `<script>`
 * tag's body. Throws (with the Pyreon-prefixed error) on circular refs so
 * the caller's existing try/catch wraps it correctly — silent serialization
 * failures were the pre-fix shape.
 *
 * @example
 * // JSON response body / `<script type="application/json">` data block:
 * const json = stringifyLoaderData(serializeLoaderData(router))
 * // Executable `window.X=…` assignment: use stringifyLoaderDataForScript.
 */
export function stringifyLoaderData(loaderData: Record<string, unknown>): string {
  // Fast path: native JSON.stringify with NO replacer. A replacer function
  // knocks V8 off its native serializer, and the one this used to pass did
  // nothing native serialization does not already do — function- and
  // symbol-valued properties are dropped either way, and an array slot
  // holding one becomes `null` either way. Measured 8.7x faster on a 200-item
  // payload (120 → 14 µs), byte-identical output. The cycle walk below only
  // runs when serialization actually fails, so the good path also stops
  // calling every `toJSON` twice.
  let json: string
  try {
    json = JSON.stringify(loaderData)
  } catch (err) {
    // Re-walk to name WHERE the cycle is (the native message does not say
    // which route's data it was); any other failure (a BigInt, a throwing
    // getter) is rethrown unchanged.
    throwOnCycle(loaderData)
    throw err
  }
  // Escape the `<` class + JS line terminators for the inline-`<script>`
  // context. `\\u003C` (== `<`) makes `</script`, `<!--`, and `<script`
  // all unformable; the two line-separator regexes match U+2028 / U+2029 via
  // visible `\\u` escapes (never raw bytes, which are themselves line
  // terminators). `\\u003C` supersets the old `</`-only escape.
  return json
    .replace(/</g, '\\u003C')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * Serialize loader data (or any JSON-shaped state, e.g. the store-state twin
 * `__PYREON_STORE_STATE__`) to a JavaScript EXPRESSION for an inline
 * `<script>window.X=…</script>` assignment.
 *
 * Use this — not {@link stringifyLoaderData} — whenever the output is
 * EVALUATED as JavaScript. JSON text and a JS object literal disagree on
 * exactly one key: in a literal, `"__proto__": {…}` does not create a
 * property, it SETS THE PROTOTYPE. A user-keyed map that legitimately holds a
 * `__proto__` key (usernames, tags, slugs, uploaded JSON) would lose that key
 * on the client, and every missing-key lookup on the map would then inherit
 * the smuggled value's fields — while the `/_pyreon/data` endpoint
 * (`res.json()`, i.e. `JSON.parse`) kept it as an own key, so SSR-hydrated
 * and client-navigated pages disagreed. Every `"__proto__"` KEY token is
 * rewritten to the computed form `["__proto__"]`, which a literal defines as
 * an ordinary own property, so the evaluated value is deep-equal to
 * `JSON.parse` of the JSON. String CONTENTS are never touched, and payloads
 * without that key (the overwhelming case) pay one `includes` scan and are
 * returned byte-identical to {@link stringifyLoaderData}.
 *
 * The output is NOT JSON when such a key exists — for a JSON response or a
 * `<script type="application/json">` data block use `stringifyLoaderData`.
 *
 * @example
 * const expr = stringifyLoaderDataForScript(serializeLoaderData(router))
 * const tag = `<script>window.__PYREON_LOADER_DATA__=${expr}</script>`
 */
export function stringifyLoaderDataForScript(data: object): string {
  // `object`, not `Record<string, unknown>`: callers embed interface-typed
  // payloads too (a query `DehydratedState`), which TS will not widen to an
  // index signature.
  return jsonToScriptExpression(stringifyLoaderData(data as Record<string, unknown>))
}

/**
 * Rewrite every `"__proto__"` object KEY in compact `JSON.stringify` output to
 * `["__proto__"]`. Outside string tokens JSON contains no `"`, so walking
 * whole string tokens left to right is an exact tokenizer; a string token
 * immediately followed by `:` is a key (`JSON.stringify` without `space`
 * emits no whitespace, and a string VALUE is followed by `,`, `}` or `]`).
 * `JSON.stringify` never escapes `_` or ASCII letters, so the key always
 * appears as the literal text `"__proto__"`.
 *
 * A single forward scan, not a global string-token regex: a regex retried
 * from every `"` makes an unterminated run of `\"` quadratic (ReDoS), and
 * this runs on server-rendered, user-influenced payloads.
 */
/** @internal Exported for the adversarial-input test; not part of the package entry. */
export function jsonToScriptExpression(json: string): string {
  if (!json.includes('"__proto__":')) return json
  const n = json.length
  let out = ''
  let copied = 0
  let i = 0
  while (i < n) {
    if (json.charCodeAt(i) !== 34 /* " */) {
      i++
      continue
    }
    const start = i++
    // Advance to the closing quote, stepping over each `\x` escape pair.
    while (i < n) {
      const c = json.charCodeAt(i)
      if (c === 34 /* " */) break
      i += c === 92 /* \ */ ? 2 : 1
    }
    i++ // past the closing quote
    if (
      i - start === 11 &&
      json.charCodeAt(i) === 58 /* : */ &&
      json.startsWith('"__proto__"', start)
    ) {
      out += `${json.slice(copied, start)}["__proto__"]`
      copied = i
    }
  }

  return out + json.slice(copied)
}

/**
 * Throw a `[Pyreon]` error naming the path of the first cycle in `data`, or
 * return when there is none.
 *
 * True cycle detection: track the ANCESTOR PATH only (add on descend, remove
 * on ascend), NOT every object ever visited. A shared reference (a DAG —
 * `{ author: user, lastEditor: user }`) is not a cycle and JSON serializes it
 * fine; an all-seen set would falsely throw on it and 500 the response.
 */
function throwOnCycle(data: unknown): void {
  const ancestors = new Set<object>()
  const walk = (value: unknown, path: string): void => {
    if (value === null || typeof value !== 'object') return
    // Respect `toJSON` so detection matches what JSON.stringify actually
    // serializes (Date/etc. become primitives — no cycle through them).
    const v =
      typeof (value as { toJSON?: unknown }).toJSON === 'function'
        ? (value as { toJSON: () => unknown }).toJSON()
        : value
    if (v === null || typeof v !== 'object') return
    const obj = v as object
    if (ancestors.has(obj)) {
      throw new Error(
        `[Pyreon] Loader returned circular reference at "${path || '<root>'}". ` +
          `Loaders must return JSON-serializable data (no cycles, no functions, no Date/Map/Set without a custom replacer). ` +
          `Common cause: returning a Mongo/Prisma model with back-references intact.`,
      )
    }
    ancestors.add(obj)
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) walk(obj[i], `${path}[${i}]`)
    } else {
      for (const k of Object.keys(obj)) {
        const child = (obj as Record<string, unknown>)[k]
        // Serialization skips function/symbol values, so a cycle reachable
        // only THROUGH one cannot occur.
        if (typeof child === 'function' || typeof child === 'symbol') continue
        walk(child, path ? `${path}.${k}` : k)
      }
    }
    ancestors.delete(obj) // ascend — siblings / shared refs are NOT cycles
  }
  walk(data, '')
}

/**
 * Whether `value` is what an inline `<script>window.X={…}</script>` evaluates
 * to: an object literal (prototype `Object.prototype`). Anything else is not
 * server data.
 *
 * Truthiness and `typeof === 'object'` are not enough: in a browser, markup
 * with `id="X"` (or `<iframe name="X">`, `<form name>`, `<embed name>`,
 * `<object name>`, `<img name>`) makes the global `X` resolve to that element
 * or frame whenever no script assigned it (named access on Window). A
 * null-prototype object is refused too: a CROSS-ORIGIN frame's WindowProxy
 * reports prototype `null`, and reading any key of it throws SecurityError.
 */
function isObjectLiteral(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  try {
    return Object.getPrototypeOf(value) === Object.prototype
  } catch {
    // A Proxy's `getPrototypeOf` trap can throw; whatever it is, it is not
    // a literal.
    return false
  }
}

/**
 * Hydrate loader data from a serialized object (e.g. `window.__PYREON_LOADER_DATA__`).
 * Populates the router's internal `_loaderData` map so the initial render uses
 * server-fetched data without re-running loaders on the client.
 *
 * Call this before `mount()`, after `createRouter()`. Pass the global as it
 * is: anything that is not an object literal (no script was written, or page
 * markup with that `id` shadows the global with an element) is ignored, and
 * the call returns `false` so the caller runs the loaders instead.
 *
 * @returns `true` when `serialized` was a loader-data record and was applied.
 *
 * @example — client entry:
 * import { hydrateLoaderData } from "@pyreon/router"
 * const router = createRouter({ routes })
 * hydrateLoaderData(router, window.__PYREON_LOADER_DATA__)
 * mount(h(App, null), document.getElementById("app")!)
 */
export function hydrateLoaderData(router: RouterInstance, serialized: unknown): boolean {
  if (!isObjectLiteral(serialized)) return false
  // Server rendered the loader-not-found chain → enter the same state BEFORE
  // resolving, so the walk below (and the first render) uses that chain.
  const path = router.currentRoute().path
  // A guard's `notFound()` page (#5114): looked up for the path the server
  // sent, by the same resolver as the server's (`resolveLoaderNotFound`).
  const nf = serialized[LOADER_NOT_FOUND_KEY]
  if (typeof nf === 'string') router._guardNotFound = { path, at: nf }
  // Any other value the server never writes: a not-found page all the same.
  const notFound = nf !== undefined && router._loaderNotFound !== undefined
  if (notFound) router._loaderNotFound.set(path)
  if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return true
  // (A guard's page: `_resolve` is that page; the gate may still be shut.)
  const route = nf === true && notFound ? router._routeAtPath() : router._resolve(router._currentPath.peek())
  // The data was loaded for the URL on screen, query included: store it under
  // that identity, or RouterView would hold it back as another URL's data.
  const shown = { path: route.path, params: route.params, query: router.currentRoute().query }
  // JSON has no `undefined`: what returned nothing is named, and put back.
  for (const key of (serialized[LOADER_EMPTY_KEY] as string[] | undefined) ?? []) serialized[key] = undefined
  for (const [record, key] of blobKeys(route.matched)) {
    if (Object.hasOwn(serialized, key)) setLoaderData(router, record, shown, serialized[key])
  }

  return true
}

// ─── SSR store hydration ─────────────────────────────────────────────────────
//
// Mirrors the proven loader-data / TanStack-Query `dehydrate → inline-script →
// hydrate` handshake, but for `@pyreon/store`. The server snapshots each
// per-request store's state after render (`dehydrateStores`), the framework
// serializes it into the HTML, and the client seeds the stores back before
// they're read (`hydrateStores`).
//
// This is what makes CROSS-ISLAND SHARED STATE production-complete: two islands
// that both `import { cart } from '~/stores/cart'` already share one store
// instance on the client (the registry is a module singleton), so a signal
// write in one is seen by the other — with zero prop-drilling. The only missing
// piece was hydrating that shared store ONCE with the server's initial state
// instead of per-island. These two helpers + the framework's script injection
// close it.
//
// Stores created LAZILY (an island whose store isn't touched until it hydrates)
// seed on first creation via `consumeHydration`, called from `defineSetupStore`
// right after the store is registered. Each store seeds from server state
// exactly once (boot-time one-shot); a later `resetStore` + re-create starts
// from the store's own `setup()` initial values, not stale boot state.

import type { Signal } from '@pyreon/reactivity'
import { isObjectLiteral } from './plain-object'
import { getRegistry } from './registry'

// Minimal structural type — avoids a circular import of `StoreApi` from
// `./index` (index imports this module). The registry only ever holds objects
// with these two members for the hydration path.
interface HydratableStore {
  readonly state: Record<string, unknown>
  patch(partialState: Record<string, unknown>): void
}

// Server snapshot stashed for stores that don't exist yet on the client.
// `null` (the default) means "no hydration in flight" — the `consumeHydration`
// hot-path check below is then a single null compare, so the store-create path
// pays ~nothing when SSR hydration isn't used.
let _hydrationData: Record<string, Record<string, unknown>> | null = null

/**
 * The state fields of a setup store's result `T`: its keys holding a signal
 * (computeds and actions are not state). What `sendToPage` may list.
 */
export type StoreStateKey<T> = {
  [K in keyof T]: T[K] extends Signal<unknown> ? K : never
}[keyof T] &
  string

// Stores declared `ssr: false` — never serialized into the page, never seeded
// from a server snapshot. Keyed by the store's api OBJECT (not its id) so the
// mark dies with the instance: a WeakSet has no eviction contract to get wrong.
const _ssrExcluded = new WeakSet<object>()

// ─── What a server page serialises (#5012) ──────────────────────────────────
//
// On a server, each request runs in ONE request scope from its middleware to
// its response, so its store registry also holds stores that middleware, an
// API route or an action created BEFORE the page render. The rule is deny by
// default for pre-render WRITES: a store whose state was WRITTEN before the
// render (a session store an auth middleware filled, with the user AND their
// access token) is never written into the page, whether or not the render
// reads it, and stays denied even if the render writes it again (a pre-render
// field such as a token may survive), unless the store opts in with
// `sendToPage: [fields]` (and then only those fields). The page still RENDERS
// with it; the browser starts that store from its own `setup()` values. Such a
// write also marks the request per-visitor, so no shared cache (ISR, a CDN
// told `public`) stores the page.
//
// A store middleware only CREATED or READ (a guard reading a cart count) is
// still at its initial state when the render begins: it is treated exactly
// like a store the render created (serialised, never marks), so an app whose
// loader fills it behaves as before.
//
// "Written" = a change notification from one of the store's signals while the
// request is before its render: `set` / `update` / `patch` / `reset` to a
// DIFFERENT value. Writing the value a field already holds (`user = null` on a
// store that starts `null`) notifies nothing, so it is not a write, and the
// state still equals its initial values: nothing per-visitor is in it.
// Mutating a signal's object IN PLACE without `set` is invisible to the store
// (as to every subscriber) and is not tracked.
//
// The request phase comes from `@pyreon/runtime-server`'s seam; outside a
// server entry's request (a browser, SSG, a bare render) there is no phase and
// nothing changes.
interface RequestPhaseSeam {
  phase(): number
  perVisitor(what: string): void
}

interface WatchableStore {
  subscribe(callback: () => void): () => void
}

/** Store instances whose state was written in a request before its render. Weak. */
const _beforeRender = new WeakSet<object>()
/** Per store instance, the only state fields written into a page (`sendToPage`). Weak. */
const _sendToPage = new WeakMap<object, readonly string[]>()

function phaseSeam(): RequestPhaseSeam | undefined {
  return (globalThis as { __PYREON_REQUEST_PHASE__?: RequestPhaseSeam }).__PYREON_REQUEST_PHASE__
}

/**
 * @internal — called by `defineStore` when it CREATES a request store. Before
 * the render, watch the store until its first write (deny + mark) or until the
 * render begins (then it is the render's, untouched). Gated on the request
 * phase only (never on `typeof document`: a server may register DOM globals).
 */
export function trackStoreCreated(id: string, api: object): void {
  const seam = phaseSeam()
  if (seam === undefined || seam.phase() !== 1) return
  const off = (api as WatchableStore).subscribe(() => {
    if (seam.phase() === 1) {
      _beforeRender.add(api)
      seam.perVisitor(`store "${id}"`)
    }
    // One verdict per store: written before the render, or the render's own.
    off()
  })
}

/** @internal — a new store's `ssr` and `sendToPage` options, recorded by `defineStore`. */
export function markStoreServerOptions(api: object, ssr: boolean, sendToPage: readonly string[] | undefined): void {
  if (!ssr) _ssrExcluded.add(api)
  if (sendToPage !== undefined) _sendToPage.set(api, sendToPage)
}

/** Store definitions (their setup functions) already warned about (dev only). Weak. */
const _warnedPreRenderRead = new WeakSet<object>()

/**
 * @internal dev only — `defineStore`'s hook reports every use of an existing
 * store. A RENDER using a store WRITTEN before it renders with server state
 * the browser never receives: say so, once per store definition.
 */
export function devCheckPreRenderUse(id: string, api: object, definition: object): void {
  if (!_beforeRender.has(api) || _sendToPage.has(api) || _warnedPreRenderRead.has(definition)) return
  if (phaseSeam()?.phase() !== 2) return
  _warnedPreRenderRead.add(definition)
  if (process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] Store "${id}" was written before the page render (by middleware, an API route or an action) and is ` +
        "read by the render. Its state is NOT sent to the browser, which starts it from setup()'s initial values, so " +
        'text rendered from it can change on hydration. Pass the fields the page needs through the route loader ' +
        `(recommended), or declare them on the store: defineStore("${id}", setup, { sendToPage: ['field'] }).`,
    )
  }
}

/**
 * Snapshot every active store's state into a plain, JSON-serializable object
 * keyed by store id — call on the SERVER after `renderToString` completes (the
 * per-request registry is still populated). Only signal-backed `state` is
 * captured; actions and computeds are excluded (they're not in `.state`).
 *
 * Stores defined with `{ ssr: false }` or `{ shareAcrossRequests: true }`
 * are always skipped. A store declared with `sendToPage: [fields]` writes
 * only those fields. Inside a server request (`@pyreon/server` /
 * `@pyreon/zero`), a store WRITTEN before the page render (by middleware, an
 * API route or an action) is skipped unless it declares `sendToPage`, even
 * when the render reads it: deny by default. One middleware only created or
 * read is serialised like a store the render created.
 *
 * @param filter optional `(id) => boolean` to scope which stores are dehydrated
 *   — exclude server-only / sensitive stores from the client payload, e.g.
 *   `dehydrateStores(id => !id.startsWith('server:'))`.
 *
 * @remarks Values must be JSON-serializable (the framework `JSON.stringify`s
 *   the result into the page). Non-JSON types (Date/Map/Set) should be stored
 *   as plain values or revived on read.
 *
 * Store state is, by definition, user data — so the JSON must be neutralised
 * for the inline-`<script>` context before it is embedded. A bare
 * `JSON.stringify` lets a stored string close the element (`</script>`) or open
 * the script-data-double-escaped state (`<!--<script`), and U+2028 / U+2029 are
 * legal in JSON strings but are line terminators inside a `<script>` body.
 * The script is also EVALUATED as a JavaScript object literal, where a
 * `"__proto__":` key sets the prototype instead of creating the key — a
 * user-keyed map in a store would lose it and inherit its fields.
 * `stringifyLoaderDataForScript` from `@pyreon/router` (the serializer
 * `@pyreon/server` uses for this exact payload) handles all of it.
 *
 * @example
 * // server, after render:
 * import { stringifyLoaderDataForScript } from '@pyreon/router'
 *
 * const stores = dehydrateStores()
 * html = html.replace('</head>',
 *   `<script>window.__PYREON_STORE_STATE__=${stringifyLoaderDataForScript(stores)}</script></head>`)
 */
export function dehydrateStores(
  filter?: (id: string) => boolean,
): Record<string, Record<string, unknown>> {
  const registry = getRegistry()
  // Inside a server entry's request (phase 1 or 2): deny what was created
  // before the render unless the store opted in (see above).
  const inRequest = (phaseSeam()?.phase() ?? 0) !== 0
  const out: Record<string, Record<string, unknown>> = {}
  for (const [id, api] of registry) {
    const fields = _sendToPage.get(api as object)
    if (inRequest && fields === undefined && _beforeRender.has(api as object)) continue
    // `ssr: false` stores (sessions, tokens, anything user-private) are never
    // inlined into the HTML — the per-store opt-out the app-wide `filter`
    // could only express from the server entry, far from the store itself.
    if (_ssrExcluded.has(api as object)) continue
    if (filter && !filter(id)) continue
    // `.state` already returns a fresh snapshot object of the signal values.
    const state = (api as HydratableStore).state
    out[id] = fields === undefined ? state : pick(state, fields)
  }

  return out
}

/** Only `fields` of `state` (a field `sendToPage` names that is not state is skipped). */
function pick(state: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of fields) if (Object.hasOwn(state, field)) out[field] = state[field]

  return out
}

/**
 * Seed stores from a server snapshot — call on the CLIENT once at boot, BEFORE
 * the app mounts, so components/islands read the hydrated values immediately
 * (no flash of default state). Stores that already exist are patched in place;
 * stores not yet created are seeded on their first use.
 *
 * Pass the global as it is. Anything that is not an object literal is
 * ignored: no script was written, or (on such a page) markup with
 * `id="__PYREON_STORE_STATE__"` (or a frame with that `name`) makes the global
 * an element or a WindowProxy through named access on Window.
 *
 * @example
 * // client entry, before mount:
 * hydrateStores(window.__PYREON_STORE_STATE__)
 */
export function hydrateStores(data: unknown): void {
  if (!isObjectLiteral(data)) return
  // Each entry is one store's `.state` snapshot, as `dehydrateStores` wrote it.
  const snapshot = data as Record<string, Record<string, unknown>>
  // Merge into any existing stash so repeated calls are idempotent.
  _hydrationData = _hydrationData ? { ..._hydrationData, ...snapshot } : { ...snapshot }

  // Seed any already-created stores NOW, and drop them from the stash so a
  // later resetStore + re-create doesn't re-hydrate stale boot state.
  const registry = getRegistry()
  for (const id of Object.keys(snapshot)) {
    const existing = registry.get(id) as HydratableStore | undefined
    if (existing) {
      if (_ssrExcluded.has(existing)) {
        delete _hydrationData[id]
        continue
      }
      existing.patch(snapshot[id] as Record<string, unknown>)
      delete _hydrationData[id]
    }
  }
}

/**
 * @internal — called by `defineSetupStore` immediately after a store is
 * registered. Seeds the freshly-created store from stashed server state
 * (one-shot per id). A single null check when no hydration is in flight.
 */
export function consumeHydration(id: string, api: HydratableStore): void {
  if (_hydrationData === null) return
  // OWN keys only: a bare `_hydrationData[id]` read resolved a store id like
  // `valueOf` / `toString` to the Object.prototype METHOD, which `patch` then
  // treated as a functional updater and threw on.
  const seed = Object.hasOwn(_hydrationData, id) ? _hydrationData[id] : undefined
  if (seed === undefined) return
  if (_ssrExcluded.has(api)) {
    delete _hydrationData[id]
    return
  }
  api.patch(seed)
  // One-shot: a re-created store seeds from its own setup(), not stale state.
  delete _hydrationData[id]
}

/** @internal test-only — clear the hydration stash for cross-test isolation. */
export function __clearStoreHydrationForTesting(): void {
  _hydrationData = null
}

// ─── Framework bridge (decoupled auto-wiring) ────────────────────────────────
//
// Register the dehydrate/hydrate helpers on `globalThis` at import time so the
// framework (`@pyreon/zero` / `@pyreon/server`) can drive the SSR handshake
// WITHOUT a hard dependency on `@pyreon/store` — the exact decoupling the
// styler-flush (`__PYREON_STYLER_FLUSH__`) and perf-counter (`__pyreon_count__`)
// globalThis sinks use. Only fires when the app actually imports `@pyreon/store`;
// apps that don't use stores leave the bridge undefined → one null check, no
// injection. The server reads `__PYREON_DEHYDRATE_STORES__` inside the
// per-request render context (so it snapshots the right per-request registry);
// the client calls `__PYREON_HYDRATE_STORES__` before mount.
interface StoreHydrationBridge {
  __PYREON_DEHYDRATE_STORES__?: typeof dehydrateStores
  __PYREON_HYDRATE_STORES__?: typeof hydrateStores
}

;(globalThis as StoreHydrationBridge).__PYREON_DEHYDRATE_STORES__ = dehydrateStores
;(globalThis as StoreHydrationBridge).__PYREON_HYDRATE_STORES__ = hydrateStores

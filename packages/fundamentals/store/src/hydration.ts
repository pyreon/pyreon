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

import { _consumeTransfer } from '@pyreon/reactivity/internal'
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
 * Every store carries its `ssr` option under this key. It is the store's half
 * of the contract with `@pyreon/server`'s page writer, which walks the
 * request's store registry itself: an entry with `[SSR]: true` sends its
 * `state`, one with `false` is never sent (and never seeded from server
 * state), and an entry without the key comes from an `@pyreon/store` older
 * than that contract, whose state the writer gets through the old
 * `__PYREON_DEHYDRATE_STORES__` bridge instead.
 */
export const SSR = Symbol.for('pyreon.ssr')

/**
 * The SERVER records each sendable store's `setup()` state under this key
 * when the store is created: per top-level field, the value and its JSON
 * (`undefined` when it has none). The data endpoint's writer diffs against
 * it, so a client navigation receives only the fields the server CHANGED
 * during the request and never resets a field the visitor changed in the
 * browser. The JSON is taken now because a later in-place mutation
 * (`items().push(x); items.trigger()`) keeps the value's identity.
 */
export const SETUP_STATE = Symbol.for('pyreon.setupState')

/** One field's `setup()` value as {@link SETUP_STATE} holds it. */
interface SetupField {
  readonly value: unknown
  readonly json: string | undefined
}

/**
 * Server only: record `api`'s `setup()` state under {@link SETUP_STATE}. A
 * field whose value cannot be serialized gets no JSON; the writer then
 * reports the store when it tries to send it.
 */
export function recordSetupState(api: HydratableStore): void {
  const state = api.state
  const fields: Record<string, SetupField> = Object.create(null)
  for (const field of Object.keys(state)) {
    const value = state[field]
    let json: string | undefined
    try {
      json = JSON.stringify(value)
    } catch {
      json = undefined
    }
    fields[field] = { value, json }
  }
  ;(api as { [SETUP_STATE]?: Record<string, SetupField> })[SETUP_STATE] = fields
}

/** Whether `api` is a store declared `{ ssr: false }`. */
function ssrExcluded(api: unknown): boolean {
  return (api as { [SSR]?: boolean })[SSR] === false
}

/**
 * Snapshot every active store's state into a plain, JSON-serializable object
 * keyed by store id — call on the SERVER after `renderToString` completes (the
 * per-request registry is still populated). Only signal-backed `state` is
 * captured; actions and computeds are excluded (they're not in `.state`).
 *
 * Stores defined with `{ ssr: false }` are always skipped.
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
  return dehydrateRegistry(getRegistry(), filter)
}

function dehydrateRegistry(
  registry: Map<string, unknown>,
  filter?: (id: string) => boolean,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [id, api] of registry) {
    // `ssr: false` stores (sessions, tokens, anything user-private) are never
    // inlined into the HTML — the per-store opt-out the app-wide `filter`
    // could only express from the server entry, far from the store itself.
    if (ssrExcluded(api)) continue
    if (filter && !filter(id)) continue
    // `.state` already returns a fresh snapshot object of the signal values.
    out[id] = (api as HydratableStore).state
  }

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
  // Merge into any existing stash PER FIELD: a later snapshot that carries
  // only the fields that changed (a streamed page's late script) must not
  // drop the fields an earlier one seeded. Repeated calls are idempotent.
  _hydrationData ??= {}
  for (const id of Object.keys(snapshot)) {
    const seed = snapshot[id]
    if (!isObjectLiteral(seed)) continue
    _hydrationData[id] = { ...(Object.hasOwn(_hydrationData, id) && _hydrationData[id]), ...seed }
  }

  // Seed any already-created stores NOW, and drop them from the stash so a
  // later resetStore + re-create doesn't re-hydrate stale boot state.
  const registry = getRegistry()
  for (const id of Object.keys(snapshot)) {
    const existing = registry.get(id) as HydratableStore | undefined
    if (existing && Object.hasOwn(_hydrationData, id)) {
      if (ssrExcluded(existing)) {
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
  if (ssrExcluded(api)) {
    delete _hydrationData[id]
    return
  }
  api.patch(seed)
  // One-shot: a re-created store seeds from its own setup(), not stale state.
  delete _hydrationData[id]
}

// ─── The transfer channel (server → browser) ─────────────────────────────────
//
// `@pyreon/server` writes the request's store state into the page itself (it
// walks the store registry, see `SSR` above): per top-level FIELD, only what
// changed since its previous write. `hydrateStores` merges and patches per
// field, so a late script never resets a field the visitor changed.
//
// Browser: this module applies the page's store state itself — what is
// queued when it loads (the scripts of the document, or those written before
// a lazily loaded store module existed), then each script a stream writes
// later. The client entries call nothing, so an app without stores carries
// none of it.
_consumeTransfer('store', hydrateStores)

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

// ─── Registry ─────────────────────────────────────────────────────────────────

import { isServer } from '@pyreon/reactivity'
import { _ownRequestSource, _provideTransfer, type TransferPart } from '@pyreon/reactivity/internal'

// Default: module-level singleton — correct for a browser, where one process
// serves one user. On a SERVER, @pyreon/runtime-server publishes one resolver,
// `__PYREON_REQUEST_REGISTRY__`, that returns the active request's map; it is
// asked on EVERY access, so a request opened before this module first loaded
// is isolated too. A provider set with `setRegistryProvider` is asked first.
const _defaultRegistry = new Map<string, unknown>()

// The active server request's map, from the resolver `@pyreon/runtime-server`
// publishes on `globalThis`, else undefined. Called only when the slot holds a
// FUNCTION: in a browser, markup with `id="__PYREON_REQUEST_REGISTRY__"` makes
// that global resolve to the element (named access on Window), and calling it
// threw on every access (#5067 review M2; the #4765 class).
function requestRegistry(): Map<string, unknown> | undefined {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)('store') : undefined
}

let _registryProvider: (() => Map<string, unknown> | undefined) | undefined

/**
 * Install your own per-request store registry. Optional: with
 * `@pyreon/runtime-server` (and so `@pyreon/server` / `@pyreon/zero`) every
 * request already gets its own registry. Use it to scope stores to a context
 * the renderer does not know about (a test harness, another renderer, a
 * worker), or to share one map with code outside the render.
 *
 * The map your provider returns wins. Return `undefined` where you have no
 * scope: the store then uses the renderer's request registry if a render is in
 * progress, else the process default. Never return a fresh map for "no
 * scope" (`() => als.getStore() ?? new Map()`): that map is thrown away, so a
 * store written there is silently lost on the next read.
 *
 * On a server that renders with `@pyreon/runtime-server`, a module-level
 * `computed` over a store follows your provider by itself: it has one value per
 * request of the renderer, and is evaluated on every read outside one.
 *
 * @example
 * import { AsyncLocalStorage } from "node:async_hooks"
 * const als = new AsyncLocalStorage<Map<string, unknown>>()
 * setRegistryProvider(() => als.getStore()) // undefined outside als.run
 * // Wrap each request: als.run(new Map(), () => renderToString(app))
 */
export function setRegistryProvider(fn: () => Map<string, unknown> | undefined): void {
  _registryProvider = _ownRequestSource(fn)
}

/** The registry of the active scope (the provider's, else the request's), or `undefined` outside both. */
function scopedRegistry(): Map<string, unknown> | undefined {
  return _registryProvider?.() ?? requestRegistry()
}

export function getRegistry(): Map<string, unknown> {
  return scopedRegistry() ?? _defaultRegistry
}

interface RequestRegistryHost {
  __PYREON_STORE_DISPOSE_REGISTRY__?: (registry: Map<string, unknown>) => void
}

// The registry DISPOSER: `@pyreon/runtime-server` calls it with a request's
// registry when the request ends. Dropping the map alone was a leak: each
// store runs its setup in its OWN `effectScope`, so a setup effect or computed
// over a signal that outlives the request (module state, a shared cache)
// stayed subscribed, with that request's store state in its closure, one per
// request, forever. `dispose()` stops the scope and runs plugin cleanups;
// duck-checked like `resetStore` for a foreign registry value.
if (isServer) {
  ;(globalThis as RequestRegistryHost).__PYREON_STORE_DISPOSE_REGISTRY__ = (registry) => {
    // Snapshot: `dispose()` deletes its own entry from the registry.
    for (const api of Array.from(registry.values())) (api as { dispose?: () => void }).dispose?.()
    registry.clear()
  }
}

// What `@pyreon/server`'s page writer sends: the stores in the registry a store
// access uses right now, each with its `state` and its `ssr` option (`SSR` in
// ./hydration). Never the process default: outside a request it is shared by
// every caller. The writer does the rest (it diffs per field), so this one call
// is all a browser bundle carries of it. Not behind `isServer`: a server with a
// `document` polyfill renders requests too.
_provideTransfer('store', scopedRegistry as () => Map<string, TransferPart> | undefined)

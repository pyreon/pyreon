// ─── Registry ─────────────────────────────────────────────────────────────────

import { isServer } from '@pyreon/reactivity'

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
 * @example
 * import { AsyncLocalStorage } from "node:async_hooks"
 * const als = new AsyncLocalStorage<Map<string, unknown>>()
 * setRegistryProvider(() => als.getStore()) // undefined outside als.run
 * // Wrap each request: als.run(new Map(), () => renderToString(app))
 */
export function setRegistryProvider(fn: () => Map<string, unknown> | undefined): void {
  _registryProvider = fn
}

export function getRegistry(): Map<string, unknown> {
  return _registryProvider?.() ?? requestRegistry() ?? _defaultRegistry
}

/**
 * Whether `registry` is a scoped one (a server request's, or a provider's),
 * not the process default a browser page uses: the stores the server sends
 * to the browser live in such a registry.
 */
export function isScopedRegistry(registry: Map<string, unknown>): boolean {
  return registry !== _defaultRegistry
}

interface RequestRegistryHost {
  __PYREON_STORE_DISPOSE_REGISTRY__?: (registry: Map<string, unknown>) => void
  __PYREON_STORE_REGISTRY__?: () => Map<string, unknown>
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
  // The registry a store access uses right now (provider, request, default),
  // for `@pyreon/server`'s page writer, which sends the stores' state from it.
  ;(globalThis as RequestRegistryHost).__PYREON_STORE_REGISTRY__ = getRegistry
}

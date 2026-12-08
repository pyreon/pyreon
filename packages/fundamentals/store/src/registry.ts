// ─── Registry ─────────────────────────────────────────────────────────────────

import { isServer } from '@pyreon/reactivity'

// Default: module-level singleton — correct for a browser, where one process
// serves one user. On a SERVER, @pyreon/runtime-server publishes one resolver,
// `__PYREON_REQUEST_REGISTRY__`, that returns the active request's map; it is
// asked on EVERY access, so a request opened before this module first loaded
// is isolated too. `setRegistryProvider` remains the explicit override.
const _defaultRegistry = new Map<string, unknown>()

// Default: the active server request's map, from the resolver
// `@pyreon/runtime-server` publishes on `globalThis`, else (undefined) the
// process default. Called only when the slot holds a FUNCTION: in a browser,
// markup with `id="__PYREON_REQUEST_REGISTRY__"` makes that global resolve to
// the element (named access on Window), and calling it threw on every access
// (#5067 review M2; the #4765 class).
let _registryProvider: () => Map<string, unknown> | undefined = () => {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)('store') : undefined
}

/**
 * Override the store registry provider (an explicit, custom per-request
 * registry). Not needed with @pyreon/runtime-server, which isolates the
 * registry per request by itself.
 *
 * A provider returns `undefined` to mean "no request scope here — use the
 * process default". The obvious spelling `() => als.getStore() ?? new Map()`
 * fabricates a THROWAWAY map outside a request, so a store written there is
 * silently dropped on the next read.
 *
 * @example
 * import { AsyncLocalStorage } from "node:async_hooks"
 * const als = new AsyncLocalStorage<Map<string, unknown>>()
 * setRegistryProvider(() => als.getStore()) // undefined outside a request
 * // Then wrap each request: als.run(new Map(), () => renderToString(app))
 */
export function setRegistryProvider(fn: () => Map<string, unknown> | undefined): void {
  _registryProvider = fn
}



export function getRegistry(): Map<string, unknown> {
  return _registryProvider() ?? _defaultRegistry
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

import { getCurrentScope, onScopeDispose } from '@pyreon/reactivity'
import { _ownRequestSource } from '@pyreon/reactivity/internal'
import type { StorageOptions, StorageSignal } from './types'

// ─── Signal Registry ─────────────────────────────────────────────────────────

export interface RegistryEntry<T = unknown> {
  signal: StorageSignal<T>
  defaultValue: T
  backend: string
  /**
   * The options the signal was created with. Held so the cross-tab `storage`
   * event handler can deserialize an inbound raw value through the SAME
   * serializer/deserializer + version/migrate pipeline the writer used —
   * without it, a versioned or custom-serialized value synced from another tab
   * would land as the raw envelope / raw string.
   */
  options?: StorageOptions<T>
  /**
   * Per-key consumer refcount. Incremented by each `useX(key, …)` call
   * (including same-key cached returns); decremented when that call's OWNER
   * scope is disposed (`releaseWithOwner`). The entry is destroyed only when
   * the count drops to 0, so it lives exactly as long as some consumer does.
   * `.remove()` does NOT touch it: removing the stored value keeps the binding
   * alive (#4381). A call made outside any owner scope (module level) is never
   * released — it lives for the page, like any module-level signal.
   */
  refCount: number
  /**
   * Apply a value that ALREADY lives in the backing store (an inbound
   * cross-tab `storage` event). Sets the shared base signal and cancels any
   * pending debounced write — it must NOT go through `signal.set`, which
   * persists: persisting an inbound value writes it back, so a removal in
   * another tab is undone here and two tabs on different `version`s
   * re-serialize each other's value forever.
   */
  applyExternal?: (value: T) => void
}

// Default: module-level singleton — correct for a browser, where one process
// serves one user. On a SERVER it is a cross-request bleed: this registry
// caches the RESOLVED SIGNAL per key, so request B's `useCookie('session')`
// returns the signal request A created, holding A's value. `useCookie`'s
// accessor-shaped `setCookieSource` seam was built for exactly that
// concurrency case, and this cache sat ABOVE it and short-circuited the read —
// the seam was correct and unreachable past request #1.
//
// So this mirrors `@pyreon/store`'s registry: a `getRegistry()` indirection
// that asks @pyreon/runtime-server's `__PYREON_REQUEST_REGISTRY__` resolver for
// the active request's map on EVERY access (load order does not matter), and
// uses the process default outside a request. Neither package imports the
// other.
const _defaultRegistry = new Map<string, unknown>()

// Default: the active server request's map, from the resolver
// `@pyreon/runtime-server` publishes on `globalThis`, else (undefined) the
// process default. Called only when the slot holds a FUNCTION: in a browser,
// markup with `id="__PYREON_REQUEST_REGISTRY__"` makes that global resolve to
// the element (named access on Window), and calling it threw on every access
// (#5067 review M2; the #4765 class).
let _registryProvider: () => Map<string, unknown> | undefined = () => {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)('storage') : undefined
}

/**
 * Override the storage registry provider (an explicit, custom per-request
 * registry). Not needed with @pyreon/runtime-server, which isolates the
 * registry per request by itself.
 *
 * Outside a render of @pyreon/runtime-server, a module-level `computed` over
 * such a registry is evaluated on every read; inside one it has one value per
 * request.
 *
 * A provider returns `undefined` to mean "no request scope here — use the
 * process default". That is load-bearing: the obvious spelling
 * (`() => als.getStore() ?? new Map()`) fabricates a THROWAWAY map outside a
 * request, so a signal created there would be dropped on the next read —
 * breaking the refcount contract `retainEntry`/`releaseWithOwner` rely on.
 */
export function setRegistryProvider(
  fn: () => Map<string, unknown> | undefined,
): void {
  _registryProvider = _ownRequestSource(fn)
}

function getRegistry(): Map<string, unknown> {
  return _registryProvider() ?? _defaultRegistry
}

// The per-request map holds TWO kinds of value, under disjoint key prefixes:
// registry entries (`entry:<backend>:<key>`) and the scoped sub-maps a backend
// uses for its own module-level state (`scope:<namespace>`). One map rather
// than two seams because both must be isolated by the SAME request boundary —
// isolating the signal while its bytes stay process-global just moves the
// bleed one layer down (see `useMemoryStorage`).
const ENTRY_PREFIX = 'entry:'
const SCOPE_PREFIX = 'scope:'

/**
 * Build a composite key from backend type + storage key to avoid
 * collisions between different backends using the same key name.
 */
function registryKey(backend: string, key: string): string {
  return `${ENTRY_PREFIX}${backend}:${key}`
}

/**
 * A request-scoped `Map` for a backend's OWN state, living inside whichever
 * registry is active — so it is per-request on a server and process-wide in a
 * browser, exactly like the entries beside it.
 *
 * `useMemoryStorage`'s byte store is the reason this exists: isolating the
 * cached SIGNAL is not enough on its own, because a fresh signal seeded from a
 * process-global byte store still reads the previous request's value.
 */
export function getScopedMap<V>(namespace: string): Map<string, V> {
  const registry = getRegistry()
  const key = SCOPE_PREFIX + namespace
  let scoped = registry.get(key) as Map<string, V> | undefined
  if (scoped === undefined) {
    scoped = new Map<string, V>()
    registry.set(key, scoped)
  }

  return scoped
}

/**
 * Get an existing signal from the registry.
 */
export function getEntry<T>(backend: string, key: string): RegistryEntry<T> | undefined {
  return getRegistry().get(registryKey(backend, key)) as RegistryEntry<T> | undefined
}

/**
 * Register a new signal in the registry. New entries start at refCount = 1
 * (the first consumer). `retainEntry` is the API for additional consumers
 * (cached returns from `useStorage`).
 */
export function setEntry<T>(
  backend: string,
  key: string,
  signal: StorageSignal<T>,
  defaultValue: T,
  options?: StorageOptions<T>,
  applyExternal?: (value: T) => void,
): void {
  // Cast through `RegistryEntry` (T → unknown): `options` carries contravariant
  // callbacks (`serializer`/`migrate`) so `StorageOptions<T>` isn't structurally
  // assignable to the map's `StorageOptions<unknown>` slot under
  // `exactOptionalPropertyTypes` — the registry is internally untyped by design
  // (`getEntry<T>` casts back on read).
  getRegistry().set(registryKey(backend, key), {
    signal,
    defaultValue,
    backend,
    refCount: 1,
    options,
    applyExternal,
  } as RegistryEntry)
}

/**
 * Increment the per-key consumer refcount. Called for same-key cached
 * returns in `useStorage` so a single consumer's `.remove()` doesn't
 * destroy the entry while siblings still hold the signal.
 */
export function retainEntry(backend: string, key: string): void {
  const entry = getRegistry().get(registryKey(backend, key)) as RegistryEntry | undefined
  /* v8 ignore next — defensive null entry guard; caller chain always has live entry */
  if (entry) entry.refCount++
}

/**
 * Tie ONE consumer's hold on the `backend:key` entry to the current owner scope
 * (the component being set up, or any `effectScope().runInScope`). When that
 * scope is disposed the hold is released, `onRelease` runs (the cross-tab
 * listener's own refcount for `useStorage`), and the entry is deleted once the
 * last hold is gone. Call it once per `useX(key)` call, AFTER the entry exists.
 *
 * This is the ONLY release path. `.remove()` deletes the stored value and keeps
 * the binding (#4381), so without this every entry and the cross-tab listener
 * would live forever. Outside any scope (module level) nothing is registered:
 * that consumer lives for the page, which is what a module-level signal means.
 *
 * Captures the registry map and the entry object at call time, so a dispose
 * that runs later (another SSR request's provider active, or after a test's
 * `_resetRegistry` minted a fresh entry for the same key) releases what THIS
 * call retained and never deletes someone else's entry.
 */
export function releaseWithOwner(backend: string, key: string, onRelease?: () => void): void {
  if (getCurrentScope() === null) return
  const registry = getRegistry()
  const composite = registryKey(backend, key)
  const entry = registry.get(composite) as RegistryEntry | undefined
  /* v8 ignore next — defensive: every caller creates or retains the entry first */
  if (!entry) return
  onScopeDispose(() => {
    onRelease?.()
    entry.refCount--
    if (entry.refCount <= 0 && registry.get(composite) === entry) registry.delete(composite)
  })
}

/**
 * Remove an entry from the registry unconditionally (bypasses refcount).
 * Used by `removeStorage(key)` when no signal is registered for the key.
 * Consumers release their hold through `releaseWithOwner` instead.
 */
export function removeEntry(backend: string, key: string): void {
  getRegistry().delete(registryKey(backend, key))
}

/**
 * Get all entries for a specific backend.
 */
export function getEntriesByBackend(backend: string): RegistryEntry[] {
  const entries: RegistryEntry[] = []
  for (const [key, value] of getRegistry()) {
    // Skip the `scope:` sub-maps that share this registry — they carry no
    // `backend` field, and reading one as an entry would be a silent lie.
    if (!key.startsWith(ENTRY_PREFIX)) continue
    const entry = value as RegistryEntry
    if (entry.backend === backend) entries.push(entry)
  }

  return entries
}

// ─── Same-key option mismatch (dev) ───────────────────────────────────────────
//
// Same-key calls share ONE signal (that is the registry's whole contract), so a
// second `useX(key, otherDefault, otherOptions)` silently gets the FIRST call's
// default, serializer, version, cookie attributes, … Warn once per key in dev.
// Bounded by the number of distinct keys an app uses; dev-only.
const warnedMismatch = new Set<string>()

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      /* v8 ignore next — circular default: cannot compare, do not warn */
      return true
    }
  }

  return false
}

function firstDifference(
  prevDefault: unknown,
  nextDefault: unknown,
  prevOptions: object | undefined,
  nextOptions: object | undefined,
): string | null {
  if (!sameValue(prevDefault, nextDefault)) return 'default value'
  const prev = (prevOptions ?? {}) as Record<string, unknown>
  const next = (nextOptions ?? {}) as Record<string, unknown>
  for (const name of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const a = prev[name]
    const b = next[name]
    // Inline callbacks are a new function on every call — compare presence only.
    if (typeof a === 'function' && typeof b === 'function') continue
    if (!sameValue(a, b)) return `\`${name}\` option`
  }

  return null
}

/**
 * Dev-only: warn (once per key) when a same-key call passes a default or
 * options that differ from the call that created the shared signal — those
 * differences are silently ignored.
 */
export function warnIfOptionsDiffer<T>(
  backend: string,
  key: string,
  entry: RegistryEntry<T>,
  defaultValue: T,
  options: StorageOptions<T> | undefined,
): void {
  if (process.env.NODE_ENV === 'production') return
  const id = `${backend}:${key}`
  if (warnedMismatch.has(id)) return
  const diff = firstDifference(entry.defaultValue, defaultValue, entry.options, options)
  if (diff === null) return
  warnedMismatch.add(id)
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] @pyreon/storage: "${key}" (${backend}) is already in use with a different ${diff}. ` +
      'Every call for the same key shares ONE signal, so this call\'s default and options are ignored. ' +
      'Pass the same default and options everywhere, or use a different key.',
  )
}

/**
 * Clear all entries from the registry. Used for testing.
 */
export function _resetRegistry(): void {
  getRegistry().clear()
  warnedMismatch.clear()
}

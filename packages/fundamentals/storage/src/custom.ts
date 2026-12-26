import { signal } from '@pyreon/reactivity'
import {
  addSignal,
  getEntry,
  getScopedMap,
  MEMORY,
  releaseWithOwner,
  retainEntry,
  SHARED,
  warnIfOptionsDiffer,
} from './registry'
import type { StorageBackend, StorageOptions, StorageSignal } from './types'
import { forgetElsewhere, mayReadUnlisted, storeElsewhere } from './user-data'
import { attempt, deserialize, isBrowser, serialize } from './utils'

// ─── createStorage ───────────────────────────────────────────────────────────

/**
 * Create a custom storage hook backed by any synchronous storage backend.
 * Useful for a key prefix, compression, in-memory storage, or custom adapters.
 *
 * `resetScope('user')` removes the keys that are in use on the page. What
 * earlier pages stored is never read for the next user, and removed when the
 * key is used again. Give two backends two names: the name tells their keys
 * apart.
 *
 * @example
 * ```ts
 * const useAdminStorage = createStorage({
 *   get: (key) => localStorage.getItem(`admin:${key}`),
 *   set: (key, value) => localStorage.setItem(`admin:${key}`, value),
 *   remove: (key) => localStorage.removeItem(`admin:${key}`),
 * }, 'admin')
 *
 * const theme = useAdminStorage('theme', 'light') // stored under "admin:theme"
 * ```
 */
export function createStorage(
  backend: StorageBackend,
  backendName?: string,
): <T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T> {
  return makeHook(backend, backendName ?? 'custom', isBrowser())
}

/** `lasts`: the backend outlives the page, so notes on disk say whose the values are. */
function makeHook(
  backend: StorageBackend,
  name: string,
  lasts: boolean,
): <T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T> {
  return function useCustomStorage<T>(
    key: string,
    defaultValue: T,
    options?: StorageOptions<T>,
  ): StorageSignal<T> {
    // Every call holds one refcount on the shared per-key entry, released when
    // the calling owner scope is disposed (`releaseWithOwner`), never by
    // `.remove()`: removing the value keeps the binding alive (#4381).
    const existing = getEntry<T>(name, key)
    if (existing) {
      warnIfOptionsDiffer(name, key, existing, defaultValue, options)
      retainEntry(name, key)
      releaseWithOwner(name, key)

      return existing.signal
    }

    const note = ['value', `${name}:${key}`] as const
    if (!lasts && options?.perUser === false) getScopedMap<true>(SHARED).set(key, true)

    // Read initial value
    let initialValue = defaultValue
    try {
      const raw = backend.get(key)
      if (raw !== null && (!lasts || mayReadUnlisted(note, options, () => backend.remove(key)))) {
        initialValue = deserialize(raw, defaultValue, options)
      }
    } catch {
      // Backend read failed — use default
    }

    const sig = signal<T>(initialValue)

    const removeStored = (): void => backend.remove(key)
    const remove = (): void => {
      sig.set(defaultValue)
      // A failed remove leaves the signal reset and reaches `onError`.
      attempt(options, () => {
        removeStored()
        if (lasts) forgetElsewhere(note)
      })
    }
    const entry = addSignal(name, key, sig, defaultValue, options, {
      // A failed write leaves the signal updated and reaches `onError`.
      write: (value) =>
        attempt(options, () => {
          const write = (): void => backend.set(key, serialize(value, options))
          if (lasts) storeElsewhere(note, options, write, removeStored)
          else write()
        }),
      remove,
      applyExternal: remove,
    })
    releaseWithOwner(name, key)

    return entry.signal
  }
}

// ─── Memory storage ──────────────────────────────────────────────────────────

/**
 * In-memory storage backend. Useful for SSR, testing, or ephemeral state.
 * Values are lost on page unload.
 *
 * @example
 * ```ts
 * import { useMemoryStorage } from '@pyreon/storage'
 *
 * const temp = useMemoryStorage('key', 'default')
 * ```
 */
export const useMemoryStorage = /* @__PURE__ */ makeHook(
  {
    // Request-scoped rather than a module-level `Map`. A plain module map is
    // correct in a browser and a cross-request bleed on a server: the store
    // this hook documents as "useful for SSR" would serve request B whatever
    // request A wrote under the same key. Isolating the cached SIGNAL alone
    // does not fix that — a fresh signal seeded from a process-global byte
    // store still reads A's value — so the bytes move behind the same seam.
    get: (key: string) => getScopedMap<string>(MEMORY).get(key) ?? null,
    set: (key: string, value: string) => {
      getScopedMap<string>(MEMORY).set(key, value)
    },
    remove: (key: string) => {
      getScopedMap<string>(MEMORY).delete(key)
    },
  },
  'memory',
  false,
)

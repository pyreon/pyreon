/** What a page cache keeps its pages in: the interface, and the store in memory. */
import { SizedMap } from '@pyreon/sized-map'

// Test-only size probe (leak lock): the tag index of a memory store. A WeakMap
// keyed by the store, so the probe never keeps it alive.
const _tagIndexProbes = new WeakMap<object, () => number>()

/** @internal Test-only: number of tags a `createMemoryStore` store indexes. */
export function _isrTagIndexSize(store: ISRStore<unknown>): number {
  return _tagIndexProbes.get(store)?.() ?? -1
}

/** Serialized SSR response cached by the ISR layer (one per cache key). */
export interface ISRCacheEntry {
  html: string
  headers: Record<string, string>
  timestamp: number
  /**
   * When the render of this page began. Only on a page with a query under a key
   * of your `cacheKey`: `revalidateNow(key)` ends every such page whose render
   * began before it, on every server that shares the store. A store of your own
   * keeps it with the other fields.
   */
  startedAt?: number
}

/**
 * Pluggable backing store for the ISR cache. The default in-memory
 * implementation (`createMemoryStore`) is per-process — fine for
 * single-instance deploys, but multi-instance / horizontally-scaled
 * apps need a SHARED store (Redis, Vercel KV, Cloudflare KV, Upstash,
 * etc.) so revalidation in one instance is visible to all instances.
 *
 * The interface accepts BOTH sync and async returns: the in-memory
 * default stays cheap (sync `Map` ops, no `Promise` allocation per
 * request), while external stores return promises naturally. The
 * handler awaits the result either way (`await` on a non-promise just
 * returns the value).
 *
 * `get` is responsible for any LRU bookkeeping — external stores
 * typically rely on their own TTL/eviction policy and can `return
 * this.map.get(key)` directly; the in-memory store does a
 * delete + re-insert to keep the Map's insertion-order LRU correct.
 *
 * `delete` is optional, but a store that outlives a deploy should have it: a
 * stored page that has become per-visitor is removed with it. Without it, such
 * a page is served until you clear the store.
 */
export interface ISRStore<E = ISRCacheEntry> {
  get(key: string): Promise<E | undefined> | E | undefined
  set(key: string, entry: E): Promise<void> | void
  delete?(key: string): Promise<void> | void
  /**
   * Drop EVERY entry. Optional — external stores (Redis with TTL-only,
   * Vercel KV with per-key invalidation, etc.) may not support a
   * blanket purge. When omitted, `ISRHandler.revalidateAll()` throws a
   * clear error pointing at the missing method. The default
   * `createMemoryStore` implements it.
   */
  clear?(): Promise<void> | void
  /**
   * Phase 6 — tag-based invalidation. `setTags` records the tags an entry
   * was cached under; `keysByTag` returns every cached key carrying a tag
   * (consumed by `ISRHandler.revalidateTag`). Optional — stores without
   * them make `revalidateTag` throw a clear error naming the missing
   * methods. Both shipped stores (`createMemoryStore`, `createFsStore`)
   * implement them.
   */
  setTags?(key: string, tags: readonly string[]): Promise<void> | void
  keysByTag?(tag: string): Promise<string[]> | string[]
}

/**
 * The default in-memory ISR store: a `Map` with insertion-order LRU
 * eviction, capped at `maxEntries` (default `1000`). Drop in as
 * `config.store` if you want to tweak the cap or wrap the store with
 * instrumentation; pass a different `ISRStore` impl for Redis / KV /
 * etc. backings.
 *
 * `get` does the LRU bump (re-inserts the touched entry at the
 * newest position) so hot paths survive eviction even when the cap is
 * small. Without that, `Map.get(...)` wouldn't update ordering and
 * frequently-read entries could be evicted by occasional writes.
 */
export function createMemoryStore<E = ISRCacheEntry>(opts: {
  maxEntries?: number
} = {}): ISRStore<E> {
  // SizedMap in LRU-on-read mode mirrors the original delete + re-set
  // touch the docstring above promises (frequently-read entries survive
  // eviction). `set` handles cap-enforced eviction internally.
  const maxEntries = Math.max(1, opts.maxEntries ?? 1000)
  const cache = new SizedMap<string, E>({ maxEntries, lru: true })
  // Phase 6 — tag index for revalidateTag: tag → keys, plus the reverse
  // key → tags so a key leaving the cache (delete, LRU eviction, clear) is
  // unindexed at once. The index therefore never holds more than the cached
  // keys' tags. (It used to grow forever: only a later `keysByTag` for that
  // exact tag pruned, and through `cache.get`, which bumped LRU order.)
  const tagIndex = new Map<string, Set<string>>()
  const tagsByKey = new Map<string, readonly string[]>()
  const unindex = (key: string): void => {
    const tags = tagsByKey.get(key)
    if (!tags) return
    tagsByKey.delete(key)
    for (const tag of tags) {
      const keys = tagIndex.get(tag)
      if (!keys) continue
      keys.delete(key)
      if (keys.size === 0) tagIndex.delete(tag)
    }
  }
  const store: ISRStore<E> = {
    get(key) {
      return cache.get(key)
    },
    set(key, entry) {
      // The key SizedMap evicts to make room (its oldest), if any.
      const evicted =
        !cache.has(key) && cache.size >= maxEntries ? (cache.keys().next().value as string) : null
      cache.set(key, entry)
      if (evicted !== null && !cache.has(evicted)) unindex(evicted)
    },
    delete(key) {
      cache.delete(key)
      unindex(key)
    },
    clear() {
      cache.clear()
      tagIndex.clear()
      tagsByKey.clear()
    },
    setTags(key, tags) {
      // Tags belong to the CACHED entry: replace the key's previous set, and
      // index nothing for a key that is not (or no longer) cached.
      unindex(key)
      if (!cache.has(key) || tags.length === 0) return
      const own = [...new Set(tags)]
      tagsByKey.set(key, own)
      for (const tag of own) {
        let keys = tagIndex.get(tag)
        if (!keys) {
          keys = new Set()
          tagIndex.set(tag, keys)
        }
        keys.add(key)
      }
    },
    keysByTag(tag) {
      // `has`, not `get`: a tag lookup is not a use of the page and must not
      // refresh its LRU position.
      const keys = tagIndex.get(tag)
      return keys ? [...keys].filter((key) => cache.has(key)) : []
    },
  }
  _tagIndexProbes.set(store, () => tagIndex.size)

  return store
}

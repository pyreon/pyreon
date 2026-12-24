// useDatabase — a tiny document store, shared across web / iOS / Android.
//
// The native half already existed and is device-proven: PMTC lowers
// `useDatabase()` to `PyreonDatabase` on both targets, with a file-backed
// default so records survive relaunch. The WEB half did not exist — no
// implementation, no export, no type anywhere in `packages/`.
//
// That is not a hypothetical gap. `examples/native-counter/src/Counter.tsx`
// — the kitchen-sink example, 19 passing XCUITests — imports `useDatabase`
// from `@pyreon/primitives`, which does not export it. PMTC never resolves
// imports (it matches hook NAMES), and that example is one of four with no
// typechecked web sibling, so nothing caught it. The counter is device-proven
// source that no TypeScript build would accept.
//
// The API is SYNCHRONOUS, because the native one is: `get` returns
// `PyreonRecord?`, not a promise. That rules out IndexedDB for the web half —
// its API is asynchronous, and wrapping it would force `await` into source that
// compiles for three targets, breaking the shared-code contract the same way
// `@pyreon/form`'s accessor shape did. `localStorage` is the closest faithful
// analogue: synchronous, persistent across reloads, same read-modify-write
// semantics.
//
// HONEST LIMITS, stated because a storage layer that quietly stops persisting
// is worse than one that never claimed to:
//   - `localStorage` is ~5 MB per origin. This is for app state and small
//     record sets, not a real database.
//   - Values are strings on every target (the native `PyreonRecord.fields` is
//     `[String: String]`), so numbers and dates must be serialised by the
//     caller. Matching the narrower native type keeps one source valid.
//   - No indexes: `find` is a linear scan, as it is natively.

import { getCurrentScope, isServer } from '@pyreon/reactivity'
import { _claimUserData, _forUser, _held, _localStorage, _removeUserKey, _userStamp } from '@pyreon/reactivity/internal'

/** One stored document. Mirrors the native `PyreonRecord` exactly. */
export interface PyreonRecord {
  /** Primary key, unique within its collection. */
  readonly id: string
  /** String-to-string payload — the native type is `[String: String]`. */
  readonly fields: Readonly<Record<string, string>>
}

/**
 * Document-store handle. Method names and signatures match the native
 * `PyreonDatabase` container so one source works on all three targets.
 */
export interface UseDatabaseResult {
  /** Insert or replace by `id`. */
  insert(collection: string, record: PyreonRecord): void
  /** Fetch by id, or `null` when absent (native returns an Optional). */
  get(collection: string, id: string): PyreonRecord | null
  /** Every record in insertion order. */
  all(collection: string): PyreonRecord[]
  /** Remove by id; `true` when something was removed. */
  delete(collection: string, id: string): boolean
  /** Linear scan for `fields[field] === equals`. */
  find(collection: string, field: string, equals: string): PyreonRecord[]
  /** Number of records in the collection. */
  count(collection: string): number
}

/** Namespaced so a collection cannot collide with unrelated app keys. */
const KEY_PREFIX = 'pyreon:db:'

/**
 * In-memory fallback, used when `localStorage` is unavailable — during SSR, and
 * in browsers where storage is blocked (Safari private mode throws on write).
 *
 * Module-scoped so reads and writes within one page agree with each other. A
 * per-call store would make `insert` then `get` fail whenever persistence was
 * unavailable, which is a worse failure than not persisting.
 *
 * CLIENT ONLY. "One page" is one process in a browser and every request in a
 * server, so neither arm of the server path touches this map — see
 * `readCollection` / `writeCollection`.
 */
const memory = /* @__PURE__ */ _held(new Map<string, PyreonRecord[] & UseDatabaseOptions>(), (kit, collections) => {
  for (const [key, records] of collections) if (!kit.keeps(records)) collections.delete(key)
})

function readCollection(collection: string, options: UseDatabaseOptions): PyreonRecord[] {
  const key = KEY_PREFIX + collection
  // The SERVER has no localStorage AND no per-request scope here, so it must
  // not consult `memory` — that map is process-global, so one request's records
  // would be served to the next visitor. An empty collection is the honest
  // answer: this store is localStorage-backed by definition, and nothing was
  // ever persisted on the server. Exercised by `useDatabase.ssr.test.ts`, which
  // flips the flag with a per-file mock the way `useCamera.ssr.test.ts` does.
  if (isServer) return []
  try {
    const store = globalThis.localStorage
    // No localStorage at all (blocked / non-browser) — the mirror IS the store.
    if (store === undefined) return memory.get(key) ?? []
    if (options.perUser !== false && !_claimUserData(store, _localStorage(), ['key', key], () => _removeUserKey(store, key))) return []
    const raw = store.getItem(key)
    // A MISS is authoritative, not a reason to consult the mirror. Falling back
    // here made the mirror shadow a legitimately-cleared store: after a user
    // clears site data, deleted records would resurrect for the rest of the
    // session. The mirror exists for when persistence is UNAVAILABLE, not when
    // it answers "no such key".
    if (raw == null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // Tolerate hand-edited or foreign data rather than throwing: a corrupt
    // entry should cost one record, not crash the app on load.
    return parsed.filter(
      (r): r is PyreonRecord =>
        typeof r === 'object' && r !== null && typeof (r as PyreonRecord).id === 'string',
    )
  } catch {
    return memory.get(key) ?? []
  }
}

function writeCollection(collection: string, records: PyreonRecord[], options: UseDatabaseOptions): void {
  const key = KEY_PREFIX + collection
  // Server first, BEFORE the mirror. `memory` is module-scoped, which is the
  // right scope for a browser (one process, one user) and the wrong one for a
  // server (one process, everyone) — mirroring here left an SSR insert visible
  // to every later request. Nothing persists on the server anyway, so the write
  // is a no-op rather than a shared one.
  if (isServer) return
  // Another tab signed the user of this page out: this page is about to start over.
  if (options.perUser !== false && _userStamp(_localStorage()) === undefined) return
  // Mirror into memory: if the write below fails (quota, private mode) the data
  // still round-trips for this page rather than vanishing between an insert and
  // the next read.
  memory.set(key, Object.assign([...records], { perUser: options.perUser }))
  try {
    const store = globalThis.localStorage
    const write = (): void => store?.setItem(key, JSON.stringify(records))
    if (store === undefined || options.perUser === false) write()
    else _claimUserData(store, _localStorage(), ['key', key], () => _removeUserKey(store, key), write)
  } catch {
    // Quota exceeded or storage blocked. The memory mirror above keeps the
    // session consistent; persistence is best-effort, never fatal.
  }
}

export interface UseDatabaseOptions {
  /**
   * `false`: the collections used through this handle do not belong to the
   * signed-in user, so `resetScope('user')` keeps them. Default: a sign-out
   * deletes them, also those an earlier page wrote.
   */
  perUser?: boolean | undefined
}

/**
 * A small synchronous document store.
 *
 * @example
 * ```tsx
 * const db = useDatabase()
 * db.insert('notes', { id: '1', fields: { at: 'tap' } })
 * return <Text>Notes: {db.count('notes')}</Text>
 * ```
 */
export function useDatabase(options: UseDatabaseOptions = {}): UseDatabaseResult {
  // A component's handle ends with its user: what arrives later is not stored. One made for the page goes on.
  const signedOut = options.perUser === false || getCurrentScope() === null ? (): boolean => false : _forUser()

  return {
    insert(collection, record) {
      if (signedOut()) return
      const records = readCollection(collection, options)
      const at = records.findIndex((r) => r.id === record.id)
      // Replace-by-id, matching the native upsert: inserting the same id twice
      // must not produce two records that `get` can never disambiguate.
      if (at >= 0) records[at] = record
      else records.push(record)
      writeCollection(collection, records, options)
    },
    get(collection, id) {
      return readCollection(collection, options).find((r) => r.id === id) ?? null
    },
    all(collection) {
      return readCollection(collection, options)
    },
    delete(collection, id) {
      if (signedOut()) return false
      const records = readCollection(collection, options)
      const at = records.findIndex((r) => r.id === id)
      if (at < 0) return false
      records.splice(at, 1)
      writeCollection(collection, records, options)
      return true
    },
    find(collection, field, equals) {
      return readCollection(collection, options).filter((r) => r.fields[field] === equals)
    },
    count(collection) {
      return readCollection(collection, options).length
    },
  }
}

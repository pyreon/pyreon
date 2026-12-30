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
//     record sets, not a real database. A change it does not take can still be
//     read until the page is reloaded, and `insert` and `delete` say `false`.
//   - A private window takes every write and forgets it when it is closed. No
//     browser says so, so the answer there is `true`.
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
  /**
   * Insert or replace by `id`. `true`: the record is saved. `false`: it is not,
   * because the storage is full or blocked. It can still be read until the page
   * is reloaded or the app is closed, and the next change of the collection that
   * can be saved saves it too. If another tab saves the same record first, that
   * one counts.
   */
  insert(collection: string, record: PyreonRecord): boolean
  /** Fetch by id, or `null` when absent (native returns an Optional). */
  get(collection: string, id: string): PyreonRecord | null
  /** Every record in insertion order. */
  all(collection: string): PyreonRecord[]
  /**
   * Remove by id. `true`: the record was there and is gone for good. `false`:
   * there was none, or the storage did not take the change. Then the record is
   * gone until the page is reloaded or the app is closed, and the next change of
   * the collection that can be saved removes it for good.
   */
  delete(collection: string, id: string): boolean
  /** Linear scan for `fields[field] === equals`. */
  find(collection: string, field: string, equals: string): PyreonRecord[]
  /** Number of records in the collection. */
  count(collection: string): number
}

/** Namespaced so a collection cannot collide with unrelated app keys. */
const KEY_PREFIX = 'pyreon:db:'

/** A change that the storage did not take. */
interface Refused {
  /** The record as JSON, so that it reads like one that is saved: a copy, not the object of the caller. `null`: it is deleted. */
  readonly text: string | null
  /** It was deleted before it was inserted, so its place is at the end. */
  readonly isLast: boolean
  /** What the storage held for this id at that moment, as JSON, or `null`. The change counts for as long as it still does. */
  readonly over: string | null
}

/** What this page remembers of a collection it has changed. */
interface Held extends UseDatabaseOptions {
  /** The collection after the last change, as JSON: the answer when the storage cannot be read any more. */
  readonly text: string
  /** By id, on top of what the storage holds. Empty once a write worked. */
  readonly refused: Map<string, Refused>
}

/**
 * What the storage did not take: it is full, or the browser blocks it. Without
 * this an insert would be gone at the next read.
 *
 * Module-scoped, so all handles of a page agree with each other.
 *
 * CLIENT ONLY. "One page" is one process in a browser and every request in a
 * server, so neither arm of the server path touches this map — see
 * `readCollection` / `writeCollection`.
 */
const memory = /* @__PURE__ */ _held(new Map<string, Held>(), (kit, collections) => {
  for (const [key, held] of collections) if (!kit.keeps(held)) collections.delete(key)
})

function parseCollection(text: string | null | undefined): PyreonRecord[] {
  const parsed: unknown = JSON.parse(text ?? '[]')
  if (!Array.isArray(parsed)) return []

  // Tolerate hand-edited or foreign data rather than throwing: a corrupt
  // entry should cost one record, not crash the app on load. One without
  // fields has none, as on iOS and Android.
  return parsed
    .filter((r: Partial<PyreonRecord> | null): r is PyreonRecord => typeof r?.id === 'string')
    .map((r) => (r.fields ? r : { id: r.id, fields: {} }))
}

function readCollection(key: string, options: UseDatabaseOptions): PyreonRecord[] {
  // The SERVER has no localStorage AND no per-request scope here, so it must
  // not consult `memory` — that map is process-global, so one request's records
  // would be served to the next visitor. An empty collection is the honest
  // answer: this store is localStorage-backed by definition, and nothing was
  // ever persisted on the server. See `server-store-isolation.ssr.test.ts`.
  if (isServer) return []
  const held = memory.get(key)
  let records: PyreonRecord[]
  try {
    const store = globalThis.localStorage
    // No localStorage at all (blocked / non-browser): what this page holds IS the store.
    if (store === undefined) return parseCollection(held?.text)
    if (options.perUser !== false && !_claimUserData(store, _localStorage(), ['key', key], () => _removeUserKey(store, key))) return []
    // A MISS is authoritative, not a reason to consult `held.text`: after a user
    // clears site data, records that were deleted there would come back for the
    // rest of the session.
    records = parseCollection(store.getItem(key))
  } catch {
    // It cannot be read, or not as JSON.
    return parseCollection(held?.text)
  }
  if (held === undefined || held.refused.size === 0) return records
  // Another tab may have written in between, so the changes go on top one by one.
  const byId = new Map(records.map((r) => [r.id, r]))
  for (const [id, { text, isLast, over }] of held.refused) {
    // What another tab saved since for the same record is newer.
    if (over !== textOf(records, id)) {
      held.refused.delete(id)
      continue
    }
    if (text === null || isLast) byId.delete(id)
    if (text !== null) byId.set(id, JSON.parse(text) as PyreonRecord)
  }

  return [...byId.values()]
}

/** A record as JSON, or `null` when there is none. */
function textOf(records: readonly PyreonRecord[], id: string): string | null {
  const record = records.find((r) => r.id === id)

  return record === undefined ? null : JSON.stringify(record)
}

/** What the storage holds for `id`. When it cannot be read: what this page knew of it. */
function storedText(key: string, id: string, held: Held | undefined): string | null {
  try {
    return textOf(parseCollection(globalThis.localStorage.getItem(key)), id)
  } catch {
    const earlier = held?.refused.get(id)

    return earlier === undefined ? textOf(parseCollection(held?.text), id) : earlier.over
  }
}

/** Store `records`, in which `record` is new or changed, or the one with this `id` is gone. The answer: is it saved? */
function writeCollection(key: string, records: PyreonRecord[], id: string, record: PyreonRecord | null, options: UseDatabaseOptions): boolean {
  // Server first, before `memory`, which is module-scoped: the right scope for a
  // browser (one process, one user) and the wrong one for a server (one process,
  // everyone). A record kept there would be visible to every later request.
  if (isServer) return false
  const text = JSON.stringify(records)
  const { perUser } = options
  try {
    const store = globalThis.localStorage
    const write = (): void => store.setItem(key, text)
    if (perUser === false) write()
    // Another tab signed the user of this page out: this page is about to start over.
    else if (!_claimUserData(store, _localStorage(), ['key', key], () => _removeUserKey(store, key), write)) return false
    // `records` was read with the earlier changes on top, so those are saved too.
    memory.set(key, { text, refused: new Map(), perUser })

    return true
  } catch {
    // Full, blocked, or there is none. It costs the change its place in the storage, never the page.
    const held = memory.get(key)
    const refused = new Map(held?.refused)
    const earlier = refused.get(id)
    const over = storedText(key, id, held)
    const wasDeleted = earlier?.text === null
    // Its place in the map is the order in which it is put on top.
    if (record === null || wasDeleted) refused.delete(id)
    if (record === null) refused.set(id, { text: null, isLast: false, over })
    else refused.set(id, { text: JSON.stringify(record), isLast: wasDeleted || earlier?.isLast === true, over })
    memory.set(key, { text, refused, perUser })

    return false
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
      if (signedOut()) return false
      const key = KEY_PREFIX + collection
      const records = readCollection(key, options)
      const at = records.findIndex((r) => r.id === record.id)
      // Replace-by-id, matching the native upsert: inserting the same id twice
      // must not produce two records that `get` can never disambiguate.
      if (at >= 0) records[at] = record
      else records.push(record)

      return writeCollection(key, records, record.id, record, options)
    },
    get(collection, id) {
      return readCollection(KEY_PREFIX + collection, options).find((r) => r.id === id) ?? null
    },
    all(collection) {
      return readCollection(KEY_PREFIX + collection, options)
    },
    delete(collection, id) {
      if (signedOut()) return false
      const key = KEY_PREFIX + collection
      const records = readCollection(key, options)
      const at = records.findIndex((r) => r.id === id)
      if (at < 0) return false
      records.splice(at, 1)

      return writeCollection(key, records, id, null, options)
    },
    find(collection, field, equals) {
      return readCollection(KEY_PREFIX + collection, options).filter((r) => r.fields[field] === equals)
    },
    count(collection) {
      return readCollection(KEY_PREFIX + collection, options).length
    },
  }
}

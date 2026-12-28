/**
 * What a sign-out does with what lies in the browser. It ships with
 * `resetScope()` only. `./reset-disk` is the other half: how a package notes
 * what it stored.
 */
import { _cookieMark, _localStorage, _noteName, LEFT, NOTE, RESET_STAMP, type UserDataEntry } from './reset-disk'
import type { ResetKit } from './reset-kit'
import { _resetState } from './reset-registry'
import { _hasStamped } from './reset-tabs'

/** The note of a value whose deletion is still on its way. */
const GOING = '-'

type Elsewhere = (entry: UserDataEntry, still: () => boolean) => void | Promise<void>

/** Delete everything of the user that lies in this browser. Never throws. */
export function clearDisk(kit: ResetKit, databases: Promise<void>[]): void {
  const shared = _localStorage()
  if (shared === null) {
    // No notes, so nobody knows with which path a cookie of an earlier page was set.
    kit.attempt(() => {
      for (const [name] of cookies()) if (!kit.kept.has(cookieKey(name))) kit.attempt(() => clearCookie(['cookie', name]))
    })
    if (kit.scope === 'user') {
      kit.errors.push(
        new Error(
          '[Pyreon] This browser gives the page no localStorage, so what earlier pages stored for the user (cookies, IndexedDB) is not known. ' +
            'What this page used is cleared.',
        ),
      )
    }

    return
  }
  kit.attempt(() => clearNoted(kit, sessionStorage))
  kit.attempt(() => clearNoted(kit, shared, (entry, still) => {
    if (entry[0] === 'cookie') return clearCookie(entry)
    const cleared = clearDatabase(entry, still)
    databases.push(cleared.catch((err: unknown) => void kit.errors.push(err)))

    return cleared
  }))
  // Still there: set by other code, or with a path and a domain nobody noted.
  kit.attempt(() => {
    for (const [name, value] of cookies()) {
      if (kit.kept.has(cookieKey(name))) continue
      const entry: UserDataEntry = ['cookie', encodeURIComponent(decoded(name))]
      kit.attempt(() => leave(shared, entry, _cookieMark(value), () => clearCookie(['cookie', name])))
    }
  })
}

/**
 * Tell the other tabs of this browser. The stamp is as long as the one it
 * replaces, so it also fits into a full storage. A page that does not take it
 * (`goesOn: false`) is that of a user who left: nothing on it stores or reads
 * anything any more (`_claimUserData`).
 */
export function stampDisk(goesOn: boolean): void {
  const stamp = `${Date.now()}.${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`
  const local = _localStorage()
  if (goesOn) _resetState().stamp = stamp
  if (local === null) return
  local.setItem(RESET_STAMP, stamp)
  _hasStamped(stamp)
}

/**
 * Delete everything noted in `storage`. What is not a key of it goes to
 * `elsewhere`, whose promise settles when it is gone; `still()` tells it
 * whether the next user has not written the same entry meanwhile. One entry
 * that fails stops no other.
 */
function clearNoted(kit: ResetKit, storage: Storage, elsewhere?: Elsewhere): void {
  const where = elsewhere === undefined ? 'session' : 'local'
  for (const name of keysOf(storage)) {
    if (name.startsWith(NOTE)) kit.attempt(() => clearOne(kit, storage, name, where, elsewhere))
  }
  for (const key of keysOf(storage)) {
    if (key.startsWith(NOTE) || key === RESET_STAMP || kit.kept.has(`${where}:${key}`)) continue
    kit.attempt(() => leave(storage, ['key', key], LEFT, () => storage.removeItem(key)))
  }
}

function clearOne(kit: ResetKit, storage: Storage, name: string, where: string, elsewhere?: Elsewhere): void {
  const entry = entryOf(name)
  // Not a note of ours, never known to be a user's, or marked `perUser: false` since it was noted.
  if (entry === null || storage.getItem(name)!.startsWith(LEFT) || kit.kept.has(placeOf(entry, where))) return storage.removeItem(name)
  if (entry[0] === 'key') {
    storage.removeItem(entry[1])

    return storage.removeItem(name)
  }
  storage.setItem(name, GOING)
  if (entry[0] === 'value') return
  const still = (): boolean => storage.getItem(name) === GOING
  const gone = (): void => {
    if (still()) storage.removeItem(name)
  }
  const result = elsewhere?.(entry, still)
  if (result === undefined) gone()
  else void result.then(gone, () => {}) // A failure is the caller's; the note keeps the value from being read.
}

/**
 * Note what lay there without a note: it is the user's should a package ask
 * for it, else other code's. What cannot be noted (a full storage) goes,
 * because nothing would keep the next user from reading it.
 */
function leave(storage: Storage, entry: UserDataEntry, mark: string, remove: () => void): void {
  try {
    storage.setItem(_noteName(entry), mark)
  } catch {
    remove()
  }
}

/** The entry a note names, `null` when other code wrote it. */
function entryOf(name: string): UserDataEntry | null {
  try {
    const entry: unknown = JSON.parse(name.slice(NOTE.length))
    const known = Array.isArray(entry) && ['key', 'value', 'cookie', 'db'].includes(entry[0]) && entry.length > 1

    // `null`: JSON has no `undefined` (a cookie without a path).
    return known && entry.every((part, i) => typeof part === 'string' || (i > 1 && part === null)) ? (entry as unknown as UserDataEntry) : null
  } catch {
    return null
  }
}

/** An entry as {@link ResetKit.kept} names it: `@pyreon/storage`'s backend, then the key. */
function placeOf([kind, name, , key]: UserDataEntry, where: string): string {
  if (kind === 'key') return `${where}:${name}`
  if (kind === 'db') return `indexeddb:${key}`

  return kind === 'cookie' ? cookieKey(name) : name
}

const cookieKey = (name: string): string => `cookie:${decoded(name)}`

/** Other code names its cookies as it likes: `%` alone does not decode. */
function decoded(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** The name and the value of each cookie this page can see. */
const cookies = (): (readonly [name: string, value: string])[] =>
  document.cookie
    .split('; ')
    .filter((pair) => pair !== '')
    .map((pair) => [pair.split('=')[0]!, pair.slice(pair.indexOf('=') + 1)])

const keysOf = (storage: Storage): string[] => Array.from({ length: storage.length }, (_, i) => storage.key(i)!)

/** A cookie goes only with the path and the domain it was set with; one named `__Host-…` or `__Secure-…` only with `Secure`. */
function clearCookie([, name, path, domain]: UserDataEntry): void {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=; Max-Age=-1; Path=${path ?? '/'}${domain ? `; Domain=${domain}` : ''}${secure}`
}

/** Delete one key of an IndexedDB store, or the whole database when no store is named. */
function clearDatabase([, database, store, key]: UserDataEntry, still: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    if (store === undefined) {
      // Another tab that has it open closes it when it starts over.
      const request = indexedDB.deleteDatabase(database)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)

      return
    }
    const request = indexedDB.open(database)
    let missing = false
    request.onupgradeneeded = () => {
      // Gone already: do not leave an empty one behind.
      missing = true
      request.transaction!.abort()
    }
    request.onerror = () => (missing ? resolve() : reject(request.error))
    request.onsuccess = () => {
      const db = request.result
      const close = (settle: () => void) => (): void => {
        db.close()
        settle()
      }
      // Gone already, or the next user has written the key by now.
      if (!still() || !db.objectStoreNames.contains(store)) return close(resolve)()
      const tx = db.transaction(store, 'readwrite')
      tx.objectStore(store).delete(key!)
      tx.oncomplete = close(resolve)
      tx.onabort = close(() => reject(tx.error))
    }
  })
}

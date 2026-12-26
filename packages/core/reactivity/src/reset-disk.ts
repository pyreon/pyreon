/**
 * Notes on disk: which keys hold data of the signed-in user. A sign-out clears
 * by them, so it also reaches a key that an earlier page wrote and nothing on
 * the page of the sign-out knows.
 *
 * A note carries the stamp of the sign-out it was written after. A value whose
 * note has another stamp belongs to an earlier user, so it is never read, also
 * when its deletion is still on its way.
 *
 * One storage key per note, not one list: two tabs that add a note at the same
 * moment would overwrite each other's list.
 *
 * Here is what a package that stores something carries. What only a sign-out
 * does with the notes is in ./reset.
 */
import { isClient } from './environment'
import { _resetState } from './reset-registry'

/**
 * `'key'`: in the same web storage. `'value'`: in a store only its package can
 * reach, which deletes it itself when it next reads it.
 */
export type UserDataEntry =
  | readonly ['key', name: string]
  | readonly ['cookie', name: string, path?: string, domain?: string]
  | readonly ['db', database: string, store?: string, key?: string]
  | readonly ['value', name: string]

/** The `localStorage` key of the last sign-out in this browser. */
export const RESET_STAMP = 'pyreon:reset'
export const NOTE = 'pyreon:user-data:'
/** The note of what lay there without one at a sign-out. For a cookie, {@link _cookieMark}. */
export const LEFT = '?'
/** @internal */
export const _noteName = (entry: UserDataEntry): string => NOTE + JSON.stringify(entry)

/** @internal `null` on a server and where storage is blocked: then the tabs share nothing on disk either. */
export const _localStorage = (): Storage | null => {
  try {
    return isClient ? localStorage : null
  } catch {
    return null
  }
}

/**
 * @internal The user of this page, as the last sign-out before them: `''`
 * until there was one in this browser, `undefined` once another tab signed
 * them out. It tells one user from an earlier one: write it into what is
 * stored where no note can say it (a cache in a store of the app's own), and
 * read only what has the same one. A package that stores something calls it
 * when it is loaded: from then on this page knows its user. `local` is
 * `localStorage`, `null` where there is none ({@link _localStorage}); `stamp`
 * is what is in it.
 */
export function _userStamp(local: Storage | null, stamp = local?.getItem(RESET_STAMP) ?? ''): string | undefined {
  // The stamp of a sign-out starts with its time, the one before the first (see `_claimUserData`) with a zero.
  const last = stamp > '1' ? stamp : ''

  // An empty one after a sign-out is a cleared storage, not another sign-out.
  return (_resetState().stamp ??= last) === last || last === '' ? last : undefined
}

/**
 * @internal Ask before a value under `entry` in `storage` is read, or have it
 * stored with `write`. The answer says whether it is of the user of this page.
 *
 * To read: `false`, do not read it. It was an earlier user's, and `remove`
 * deletes it now, with its note; or another tab signed the user of this page
 * out, and it may be the next user's. Without a note it was written by other
 * code, or by a version of Pyreon that wrote none, since the last sign-out: a
 * sign-out notes what it finds without one. So it is this user's, and noted.
 *
 * To store: the note comes first, then the value. Without room for the note it
 * throws and stores nothing, because a sign-out would not find the value.
 * `false`: another tab signed the user of this page out, so nothing is stored.
 */
export function _claimUserData(storage: Storage, local: Storage | null, entry: UserDataEntry, remove: () => void, write?: () => void): boolean {
  const user = _userStamp(local)
  if (user === undefined) return false
  const name = _noteName(entry)
  const note = storage.getItem(name)
  if (note !== user) {
    if (!write && note !== null) {
      remove()

      return false
    }
    try {
      // From the first note on there is a stamp, as long as any other: a sign-out can replace it in a full storage.
      if (local?.getItem(RESET_STAMP) === null) local.setItem(RESET_STAMP, user.padEnd(22, '0'))
      storage.setItem(name, user)
    } catch (err) {
      if (write) throw err // To read it is fine: a sign-out finds the value without a note.
    }
  }
  if (write) {
    write()
    // Signed out in another tab between the two: what was written then has no note, or an old one.
    if (_userStamp(local) === undefined) remove()
  }

  return true
}

/** @internal Remove the value under `key` of `storage` with its note: the value first, so it never lies there without one. */
export function _removeUserKey(storage: Storage, key: string): void {
  storage.removeItem(key)
  storage.removeItem(_noteName(['key', key]))
}

/** @internal The note of a cookie a sign-out could not delete: a cookie of that name with another value is a new one. */
export function _cookieMark(value: string): string {
  let hash = 0
  for (const char of value) hash = (hash * 31 + char.codePointAt(0)!) | 0

  return LEFT + hash
}

/** @internal The value under `entry` is gone. */
export const _dropUserNote = (storage: Storage, entry: UserDataEntry): void => storage.removeItem(_noteName(entry))

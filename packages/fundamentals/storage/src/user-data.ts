/**
 * What this package stores belongs to the signed-in user, unless its options
 * say `perUser: false`. A note in `localStorage` (or in `sessionStorage`, for
 * what lies there) names each entry, so `resetScope()` can delete it from any
 * page, and an entry of an earlier user is never read.
 */
import { _claimUserData, _cookieMark, _dropUserNote, _noteName, _userStamp, type UserDataEntry } from '@pyreon/reactivity/internal'
import type { StorageOptions } from './types'
import { getWebStorage } from './utils'

type Options = Pick<StorageOptions<never>, 'perUser'> | undefined

/** `null` where it is blocked: then there are no notes, and no other tab to hear of. */
const local = getWebStorage('local')
_userStamp(local) // From now on this page knows its user.

/**
 * Whether what lies in `storage` may be read; what an earlier user left is
 * deleted with `remove`. With `write`: store it, after its note. Without room
 * for the note it throws, and nothing is written.
 */
export const claim = (storage: Storage | null, entry: UserDataEntry, options: Options, remove: () => void, write?: () => void): boolean =>
  storage === null || options?.perUser === false ? (write?.(), true) : _claimUserData(storage, local, entry, remove, write)

/** `claim()` before a read of what does not lie in web storage: its note is in `localStorage`. */
export function mayReadElsewhere(entry: UserDataEntry, options: Options, remove: () => unknown): boolean {
  const name = _noteName(entry)
  const note = local?.getItem(name)

  return claim(local, entry, options, () => {
    // The note stays until the value is gone: a page that ends before that must not leave it without one.
    void Promise.resolve(remove()).then(
      (gone) => {
        if (gone !== false && local?.getItem(name) === note) local?.removeItem(name)
      },
      () => {},
    )
  })
}

/** `claim()` to store what does not lie in web storage. */
export const storeElsewhere = (entry: UserDataEntry, options: Options, write: () => void, remove: () => void): void =>
  void claim(local, entry, options, remove, write)

export const forgetElsewhere = (entry: UserDataEntry): void => local ? _dropUserNote(local, entry) : undefined

/**
 * Whether a value may be read from a place where a sign-out cannot see what
 * has no note: without one it is an earlier user's as soon as anybody signed
 * out.
 */
export function mayReadUnlisted(entry: UserDataEntry, options: Options, remove: () => unknown): boolean {
  if (options?.perUser === false || local?.getItem(_noteName(entry)) !== null || !_userStamp(local)) {
    return mayReadElsewhere(entry, options, remove)
  }
  remove()

  return false
}

/**
 * Whether a sign-out found this cookie and could not delete it, because nobody
 * had noted its path. One with another value is new: the server set it for the
 * next user. `remove` deletes it and says whether that worked; until it did,
 * the cookie stays refused.
 */
export function isLeftCookie(name: string, value: string, options: Options, remove: () => boolean): boolean {
  const entry = ['cookie', name] as const
  const mark = local?.getItem(_noteName(entry))
  if (!mark || options?.perUser === false) return false
  const left = mark === _cookieMark(value)
  if (!left || remove()) forgetElsewhere(entry)

  return left
}

/**
 * A document belongs to the signed-in user, unless it was made with
 * `perUser: false`. At a sign-out (`resetScope('user')`) everything connected
 * to it ends, and then it starts over, empty: deleting its content instead
 * would be an edit, which the next connection would send to every peer.
 */
import { _claimUserData, _holdsInstance, _localStorage, _noteName, _userStamp, type Holder } from '@pyreon/reactivity/internal'

const nothing = (): void => {}

/** What an engine's document needs for it. */
export interface UserDoc {
  readonly perUser?: boolean | undefined
  /** @internal Ends each transport and persistence; one that is closed takes itself out. */
  readonly _links: Set<() => void>
  /** @internal Forget the content. Its maps, and the signals on them, stay usable. */
  _startOver(): void
}

export function belongsToUser(doc: UserDoc): void {
  _userStamp(_localStorage()) // From now on this page knows its user.
  _holdsInstance(doc, startOver)
}

const startOver: Holder<UserDoc> = (kit, doc) => {
  if (kit.keeps(doc)) return
  for (const end of [...doc._links]) kit.attempt(end)
  doc._links.clear()
  doc._startOver()
}

/** Have `end` run when the user of `doc` signs out. Returns `end` for the caller's own use, which also takes it out. */
export function linkTo(docs: readonly UserDoc[], end: () => void): () => void {
  const once = (): void => {
    for (const doc of docs) doc._links.delete(once)
    end()
  }
  for (const doc of docs) doc._links.add(once)

  return once
}

/**
 * What other tabs and the disk know a document by. Another one after every
 * sign-out, so neither a tab that still shows the last user nor a database
 * that is about to be deleted can reach the next user's document.
 */
export function nameFor(doc: UserDoc, name: string): string {
  const user = doc.perUser === false ? '' : _userStamp(_localStorage())

  return user === '' ? name : `${name}@${user}`
}

/**
 * The database for `doc`, noted so that a sign-out on any page deletes it.
 * `null`: nothing may be stored. Another tab signed the user of this page out,
 * or `localStorage` has no room for the note.
 */
export function databaseFor(doc: UserDoc, name: string): string | null {
  const own = nameFor(doc, name)
  if (doc.perUser === false) return own
  const local = _localStorage()
  // Without one IndexedDB is blocked as well.
  if (local) {
    if (_userStamp(local) === undefined) return null
    try {
      _claimUserData(local, local, ['db', own], nothing, nothing)
    } catch {
      return null
    }
  }
  // Left without a note by an earlier user.
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- reached only while a database opens, so in a browser
  if (own !== name) indexedDB.deleteDatabase(name)

  return own
}

/**
 * Whether the database {@link databaseFor} named may be made again after it was
 * deleted. Its note stands until a sign-out on any page, or until the storage is
 * cleared, which an app may do right after one.
 */
export function isStillNoted(doc: UserDoc, own: string): boolean {
  const local = _localStorage()

  return doc.perUser === false || local === null || local.getItem(_noteName(['db', own])) === _userStamp(local)
}

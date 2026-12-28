import { _claimUserData, _localStorage, _removeUserKey, _userStamp } from '@pyreon/reactivity/internal'
import { fingerprint } from './fingerprint'

/** The part of `localStorage` (or `@pyreon/storage`, or any key-value store) that resume state needs. */
export interface ResumeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Saves what a resumable transport needs to continue an upload after a failure, a pause or a page reload. */
export interface ResumeStore {
  /** The saved state of this file, or `undefined` (none, expired, or unreadable). */
  load(file: { name: string; size: number; type: string; file: Blob }): unknown
  save(file: { name: string; size: number; type: string; file: Blob }, state: unknown): void
  clear(file: { name: string; size: number; type: string; file: Blob }): void
}

export interface ResumeStoreOptions {
  /** Key prefix. Default `pyreon-upload:`. */
  prefix?: string
  /** Milliseconds a saved state stays valid (servers forget unfinished uploads). Default seven days. */
  maxAgeMs?: number
  now?: () => number
}

/**
 * A resume store on a key-value storage such as `localStorage` (or an `@pyreon/storage` adapter). Entries expire after `maxAgeMs`;
 * a corrupt entry is removed; a storage that throws (private mode, quota) makes saving a no-op rather than an error, because a
 * missing resume state only costs a restart. An entry belongs to the user who was signed in when it was saved:
 * `resetScope('user')` deletes those in `localStorage` and `sessionStorage`, and none is loaded for another user.
 *
 * @example createResumeStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).load({ name: 'a', size: 1, type: '', file: new Blob(['a']) }) // => undefined
 */
export function createResumeStore(storage: ResumeStorage, options: ResumeStoreOptions = {}): ResumeStore {
  _userStamp(_localStorage()) // From now on this page knows its user.
  // A lifetime under its former name would not apply, and the state would be kept for the default seven days.
  if ('maxAge' in options) throw new Error(process.env.NODE_ENV !== 'production' ? '[Pyreon] createResumeStore: `maxAge` is `maxAgeMs` (still milliseconds): rename the option.' : '[Pyreon] maxAge')
  const prefix = options.prefix ?? 'pyreon-upload:'
  const maxAge = options.maxAgeMs ?? 7 * 24 * 3600 * 1000
  const now = options.now ?? (() => Date.now())
  const key = (file: Parameters<ResumeStore['load']>[0]): string => `${prefix}${fingerprint(file)}`
  const attempt = (fn: () => void): void => {
    try {
      fn()
    } catch {
      // A storage that throws only costs a restart.
    }
  }

  /** Web storage: a note next to the entry lets a sign-out on any page find it. */
  const notes = typeof Storage !== 'undefined' && storage instanceof Storage ? storage : null
  const remove = (name: string): void =>
    attempt(() => {
      if (notes) _removeUserKey(notes, name)
      else storage.removeItem(name)
    })

  return {
    load(file) {
      const user = _userStamp(_localStorage())
      if (user === undefined) return undefined
      let raw: string | null = null

      attempt(() => {
        raw = storage.getItem(key(file))
      })
      if (raw === null) return undefined
      try {
        const saved = JSON.parse(raw) as { at?: unknown; state?: unknown; user?: unknown }

        if ((saved.user ?? '') === user && typeof saved.at === 'number' && now() - saved.at <= maxAge && saved.state !== undefined) return saved.state
      } catch {
        // fall through: a corrupt entry is removed
      }
      remove(key(file))

      return undefined
    },
    save(file, state) {
      const name = key(file)
      const user = _userStamp(_localStorage())
      if (user === undefined) return
      const write = (): void => storage.setItem(name, JSON.stringify({ at: now(), state, user: user || undefined }))
      attempt(() => (notes ? _claimUserData(notes, _localStorage(), ['key', name], () => _removeUserKey(notes, name), write) : write()))
    },
    clear(file) {
      remove(key(file))
    },
  }
}

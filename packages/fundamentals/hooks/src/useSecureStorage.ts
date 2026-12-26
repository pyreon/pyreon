/**
 * The imperative secret store — `write`/`read`/`remove`/`contains`,
 * KEY-FIRST (`write(key, value)`), mirroring the native
 * `PyreonSecureStorage` facades one-for-one.
 *
 * Secrets — auth tokens, refresh tokens, API keys, PII — must NOT live in
 * ordinary app state or `useStorage` (localStorage is plaintext on disk and
 * readable by any same-origin script). This hook is the cross-platform
 * boundary for them:
 *
 * - **iOS** — PMTC lowers `useSecureStorage()` to `PyreonSecureStorage()`,
 *   Keychain-backed (hardware-backed, encrypted at rest, survives
 *   relaunch).
 * - **Android** — lowers to `PyreonSecureStorage(context)`, an
 *   AndroidKeyStore AES-GCM backend over app-private storage (encrypted at
 *   rest, survives relaunch).
 * - **Web** — a MODULE-SCOPED in-memory store. The web platform has no OS
 *   secret store, and persisting secrets to localStorage would be exactly
 *   the bug this hook exists to prevent — so web secrets are
 *   process-lifetime only (cleared on reload) and the store FAILS CLOSED.
 *   Persist a web session the platform way instead (httpOnly cookies /
 *   your auth provider); use this for in-memory token handling that
 *   should never touch disk.
 *
 * Imperative by design, NOT a reactive signal: a secret is fetched at an
 * auth boundary, not rendered as live UI. (Reactive app state belongs in
 * `useStorage`.)
 *
 * The store is app-wide (module-scoped), matching the Keychain/Keystore
 * semantics — two components calling `useSecureStorage()` see the same
 * secrets.
 *
 * **Secrets stay on the device.** On iOS every item is stored with
 * `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` by default: readable
 * from the first unlock after a boot (so background refresh and push
 * handlers can read a token while the screen is locked), never restored
 * onto another device from a backup or a device-to-device transfer, never
 * synced to iCloud Keychain. Items an earlier version stored as
 * `AfterFirstUnlock` are re-protected in place the next time they are read
 * or written. Pass `{ accessibility }` to choose another class (see
 * {@link SecureStorageAccessibility}).
 *
 * @example
 * ```tsx
 * function AuthGate() {
 *   const secrets = useSecureStorage()
 *   const signIn = async () => {
 *     const token = await api.login()
 *     secrets.write('auth-token', token) // KEY first
 *   }
 *   const authedFetch = () =>
 *     fetch('/api/me', {
 *       headers: { Authorization: `Bearer ${secrets.read('auth-token') ?? ''}` },
 *     })
 *   const signOut = () => secrets.remove('auth-token')
 *   return <Button onPress={signIn}>Sign in</Button>
 * }
 * ```
 */

import { getCurrentScope, isServer } from '@pyreon/reactivity'
import { _forUser, _held } from '@pyreon/reactivity/internal'

/**
 * When a secret can be read and whether it may leave the device — the iOS
 * Keychain accessibility class it is stored with.
 *
 * | Value | iOS | Android | Web / server |
 * | --- | --- | --- | --- |
 * | `'afterFirstUnlockThisDeviceOnly'` (default) | readable after the first unlock; never leaves the device | same (what Android always does) | ignored |
 * | `'afterFirstUnlock'` | readable after the first unlock; MOVES to a new device with an encrypted backup (the pre-0.56 default) | stays on the device: the Keystore key is never backed up | ignored |
 * | `'whenUnlocked'` | readable only while unlocked; moves with an encrypted backup | as the default (the unlock lock is not enforced) | ignored |
 * | `'whenUnlockedThisDeviceOnly'` | readable only while unlocked; never leaves the device | as the default (the unlock lock is not enforced) | ignored |
 * | `'whenPasscodeSetThisDeviceOnly'` | readable only while unlocked on a device with a passcode; deleted when the passcode is removed | as the default | ignored |
 *
 * A `whenUnlocked…` class makes the secret unreadable to background work
 * that runs while the device is locked (background refresh, a push
 * handler, a background task): `read` returns `null` there.
 *
 * Use one class per key: a store with another class re-protects the item
 * the next time it reads it.
 *
 * When the Keychain refuses to apply the class to an existing item, `read`
 * still returns the value and `write` returns `false` if the requested class
 * is stricter than the one the item keeps (nothing is written; the previous
 * value stays readable); one `[Pyreon]` warning per key names both classes.
 * `'whenPasscodeSetThisDeviceOnly'` writes fail on a device without a
 * passcode, which includes most simulators.
 *
 * An app that keeps an ENCRYPTION KEY for backed-up data (an encrypted
 * database, end-to-end keys) here gets that data back after a restore or a
 * device transfer WITHOUT the key, and the data is permanently unreadable.
 * Choose deliberately: `'afterFirstUnlock'` so the key travels with the
 * backup, or exclude the encrypted data from backup too.
 */
export type SecureStorageAccessibility =
  | 'afterFirstUnlock'
  | 'afterFirstUnlockThisDeviceOnly'
  | 'whenUnlocked'
  | 'whenUnlockedThisDeviceOnly'
  | 'whenPasscodeSetThisDeviceOnly'

export interface SecureStorageOptions {
  /**
   * The accessibility class secrets are stored with on iOS. Default
   * `'afterFirstUnlockThisDeviceOnly'`. Must be a string literal for the
   * native compiler to read it. See {@link SecureStorageAccessibility} for
   * each value on each platform.
   */
  accessibility?: SecureStorageAccessibility | undefined
}

/** The imperative secret-store surface — identical on web, iOS (Keychain)
 * and Android (Keystore). All methods are synchronous (secrets are small
 * strings). */

export interface SecureStorage {
  /** Persist `value` at `key` (KEY FIRST — overwrites). Returns true on
   * success. */
  write(key: string, value: string): boolean
  /** Read the secret at `key`, or `null` if absent / unreadable. */
  read(key: string): string | null
  /** Delete the secret at `key`. Idempotent — true even if already
   * absent. */
  remove(key: string): boolean
  /** True iff a secret exists at `key`. Convenience over `read != null`. */
  contains(key: string): boolean
}

// Module-scoped: the secret store is app-wide, like the Keychain/Keystore
// it mirrors. Never serialized, never persisted — see the header.
//
// "App-wide" is the right scope for a BROWSER, where one process serves one
// user. It is the wrong scope for a SERVER, where one process serves everyone:
// a component that writes a secret during SSR would leave it in this map for
// every LATER request to read. See `serverSecureStorage` below.
// `resetScope()` empties it: a secret belongs to who signed in with it.
const memoryStore = /* @__PURE__ */ _held(new Map<string, string>())

const webSecureStorage: SecureStorage = {
  write(key, value) {
    memoryStore.set(key, value)
    return true
  },
  read(key) {
    return memoryStore.get(key) ?? null
  },
  remove(key) {
    memoryStore.delete(key)
    return true // idempotent — absent key is still "removed"
  },
  contains(key) {
    return memoryStore.has(key)
  },
}

/**
 * The server arm: an inert store.
 *
 * There is no Keychain, no Keystore and no browser process on the server, so
 * there is nothing for this hook to mirror — and the module-scoped map the web
 * arm uses is shared by every request the process serves. A component that
 * wrote a session token during SSR would leave it there for the NEXT visitor to
 * read, which is a cross-request secret leak rather than a persistence quirk.
 *
 * Returning an empty store is the honest answer and it is also the consistent
 * one: every caller within a render sees the same (empty) result, and nothing
 * crosses a request boundary. `write` returns `false` because it did not store
 * anything — a caller that needs server-side secrets should read them from the
 * request context or the environment, not from a Keychain mirror.
 */
const serverSecureStorage: SecureStorage = {
  write: () => false,
  read: () => null,
  remove: () => true, // idempotent: nothing is stored, so it is already gone
  contains: () => false,
}

// `options` only matters natively (the compiler reads `accessibility` from the
// literal): the web store is process memory, which no backup or transfer copies.
export function useSecureStorage(_options?: SecureStorageOptions): SecureStorage {
  if (isServer) return serverSecureStorage
  // Made for the page: it goes on for the next user.
  if (getCurrentScope() === null) return webSecureStorage
  // A component's: a token that arrives after its user signed out is not stored.
  const signedOut = _forUser()

  return { ...webSecureStorage, write: (key, value) => !signedOut() && webSecureStorage.write(key, value) }
}

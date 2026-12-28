# @pyreon/storage

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Reactive client-side storage — `localStorage`, `sessionStorage`, cookies, IndexedDB, custom backends.

`@pyreon/storage` exposes five reactive primitives backed by `@pyreon/reactivity` signals: `useStorage` (localStorage, cross-tab synced), `useSessionStorage` (tab-scoped), `useCookie` (SSR-readable, configurable expiry), `useIndexedDB` (large data, debounced writes), and `useMemoryStorage` (SSR/testing). All return `StorageSignal<T>` — extends `Signal<T>` with `.remove()`. Same key returns the same instance — two `useStorage('theme', 'light')` calls in different components share the SAME signal, so writes propagate instantly without registry wiring. A `createStorage(backend)` factory lets you bring your own synchronous backend (a key prefix, compression, the storage of a host app).

## Install

```bash
bun add @pyreon/storage @pyreon/reactivity
```

`@pyreon/reactivity` is the only runtime dep — `@pyreon/core` is NOT required (these are framework-agnostic primitives).

## Quick start

```tsx
import {
  useStorage,
  useSessionStorage,
  useCookie,
  useIndexedDB,
  useMemoryStorage,
} from '@pyreon/storage'

// localStorage — persistent, cross-tab synced via the native `storage` event
const theme = useStorage('theme', 'light')
theme() // 'light' — read reactively
theme.set('dark') // updates signal + localStorage + any other tab
theme.remove() // resets to default and removes from storage; theme stays bound

// sessionStorage — tab-scoped
const wizardStep = useSessionStorage('wizard-step', 0)

// Cookie — SSR-readable, configurable expiry
const locale = useCookie('locale', 'en', { maxAge: 365 * 86400 })

// IndexedDB — large data, debounced writes (default 100ms)
const draft = useIndexedDB('article-draft', { title: '', body: '' })

// Memory — SSR / testing — no persistence
const sessionId = useMemoryStorage('session-id', '')
```

## Hooks

All five hooks share the same signature: `useX(key, defaultValue, options?)` → `StorageSignal<T>`.

| Hook                                        | Backend         | Cross-tab | SSR-safe | Notes                                |
| ------------------------------------------- | --------------- | --------- | -------- | ------------------------------------ |
| `useStorage(key, default, options?)`        | localStorage    | ✅ yes    | safe     | Auto-syncs via `storage` event       |
| `useSessionStorage(key, default, options?)` | sessionStorage  | ❌ no     | safe     | Tab-scoped                           |
| `useCookie(key, default, options?)`         | document.cookie | ❌ no     | ✅ yes   | Reads the current request's cookies on the server |
| `useIndexedDB(key, default, options?)`      | IndexedDB       | ❌ no     | safe     | Async; debounced writes              |
| `useMemoryStorage(key, default)`            | in-memory Map   | ❌ no     | safe     | SSR / testing                        |

Same key returns the SAME signal instance per backend:

```ts
const a = useStorage('theme', 'light')
const b = useStorage('theme', 'light')
a === b // true — registered once per (backend, key) pair
```

## `StorageSignal<T>` interface

```ts
interface StorageSignal<T> extends Signal<T> {
  remove(): void // clear storage, reset to default value; the binding stays live
}
```

Inherits `Signal<T>`: `()` (read), `.set(v)` (write), `.update(fn)`, `.peek()`, `.subscribe(fn)`, `.direct(fn)`.

## Options (shared)

| Option            | Type                                       | Description                                                                                              |
| ----------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `serialize?`     | `(value: T) => string`                     | Default: `JSON.stringify`                                                                                |
| `deserialize?`   | `(raw: string) => T`                       | Default: `JSON.parse`                                                                                    |
| `onError?`        | `(error: Error) => T \| void`              | Called on deserialize failure (return a fallback / void) OR on a WRITE failure (quota/blocked — return ignored, notification only) |
| `version?`        | `number`                                   | Persisted-schema version — wraps the value in a versioned envelope so a later load can `migrate` it       |
| `migrate?`        | `(persisted: unknown, from: number) => T`  | Transform a value stored under an older `version` (a pre-versioning value is `from = 0`)                 |
| `writeDebounceMs?`| `number`                                   | localStorage/sessionStorage only — coalesce the sync `setItem` (signal still updates synchronously)      |

## `useCookie` options

Extends `StorageOptions<T>` with:

| Option       | Type                              | Default |
| ------------ | --------------------------------- | ------- |
| `maxAge?`    | `number` (seconds)                | —       |
| `expires?`   | `Date`                            | —       |
| `path?`      | `string`                          | `'/'`   |
| `domain?`    | `string`                          | —       |
| `secure?`    | `boolean`                         | `true` on `https:` pages and for `sameSite: 'none'`, else `false` |
| `sameSite?`  | `'strict' \| 'lax' \| 'none'`     | `'lax'` |

## `useIndexedDB` options

Extends `StorageOptions<T>` with:

| Option       | Type     | Default            |
| ------------ | -------- | ------------------ |
| `dbName?`    | `string` | `'pyreon-storage'` |
| `storeName?` | `string` | `'kv'`             |
| `debounceMs?`| `number` | `100`              |

IndexedDB writes are debounced — rapid `.set()` calls coalesce to a single transaction. The signal updates synchronously; persistence is async.

`useIndexedDB` returns an `IndexedDBSignal<T>` with three extra members:

- `ready()` — reactive, `true` once the initial read from IndexedDB has settled.
- `whenReady()` — a promise for the same moment.
- `flush()` — write a pending debounced value now; resolves once it is persisted.

A `.set()` or `.remove()` made before the initial read settles wins — the late read never overwrites it. A pending debounced write is flushed on `pagehide` / `beforeunload`. Several `storeName`s in one `dbName` are supported: a missing store is created by upgrading the database version.

## Cookies on the server

On the server, `useCookie` reads the `Cookie` header of the request being rendered, with no setup, under `@pyreon/server`'s `createHandler` and `@pyreon/zero`:

```ts
const locale = useCookie('locale', 'en') // this visitor's cookie, also during SSR
```

Each request reads its own header from the request's async context, so concurrent requests never see each other's cookies. A page whose server render reads a cookie depends on the visitor (even one who sent none), so it is **per-visitor**: ISR does not store it and no shared cache is granted.

A custom server that renders without `createHandler` passes the request to the render's context:

```ts
import { runWithRequestContext, renderToString } from '@pyreon/runtime-server'

const html = await runWithRequestContext(() => renderToString(<App />), { request })
```

### `setCookieSource(accessor)` — custom hosts

If your server keeps the request in its own context, give `useCookie` an accessor once at startup. It runs at each cookie read and must return the CURRENT request's header; it takes precedence over the request context:

```ts
import { setCookieSource } from '@pyreon/storage'

setCookieSource(() => requestStore.getStore()?.headers.get('cookie') ?? '')
```

`setCookieSource(string)` is refused (it throws): a server works on several requests at once, so pass a function that gives the header of the current one.

## Versioned migration — `version` + `migrate`

When the shape of a stored value changes between releases, bump `version` and provide `migrate` so users with the old shape upgrade cleanly instead of loading a stale/mismatched object:

```ts
// v1 shipped { name: string }; v2 splits it:
const profile = useStorage(
  'profile',
  { first: '', last: '' },
  {
    version: 2,
    migrate: (old, from) => {
      // `from` is the version the value was stored under (a pre-versioning
      // value — written before `version` existed — is `from = 0`).
      if (from < 2 && old && typeof old === 'object' && 'name' in old) {
        const [first = '', last = ''] = String((old as { name: string }).name).split(' ')
        return { first, last }
      }
      return old as { first: string; last: string }
    },
  },
)
```

`version` wraps the value in a small JSON envelope; on read, a version mismatch runs `migrate` (its result is used as-is, NOT re-run through `deserialize`). Works on every backend, and the migration is applied on **cross-tab sync** too — a tab holding the old shape upgrades when a newer tab writes.

## Custom backends — `createStorage`

```ts
import { createStorage } from '@pyreon/storage'

const useAdminStorage = createStorage({
  get: (key) => localStorage.getItem(`admin:${key}`),
  set: (key, value) => localStorage.setItem(`admin:${key}`, value),
  remove: (key) => localStorage.removeItem(`admin:${key}`),
}, 'admin')

const theme = useAdminStorage('theme', 'light') // stored under "admin:theme"
```

`createStorage(backend, backendName?)` returns a hook of the same shape as `useStorage`. Hooks with the same `backendName` share one signal per key, so give every backend its own name. It defaults to `'custom'`.

`StorageBackend` (sync) and `AsyncStorageBackend` (used internally by IndexedDB) are both exported types if you need to type a custom backend manually.

Do not keep API keys, passwords or sign-in tokens in browser storage, encrypted or not: every script on the page can read the value, and the page would also hold the key. Use an `HttpOnly` cookie on the web and `useSecureStorage` from `@pyreon/hooks` on iOS and Android.

## Cleanup utilities

```ts
import { removeStorage, clearStorage } from '@pyreon/storage'

removeStorage('theme') // localStorage by default
removeStorage('step', { type: 'session' })
removeStorage('locale', { type: 'cookie' })
await removeStorage('draft', { type: 'indexeddb' }) // resolves once the delete committed

clearStorage('local') // clear all managed localStorage entries
clearStorage('all') // clear every backend
```

`removeStorage` calls `.remove()` on the registered signal (resetting it to default + clearing storage). With no registered signal it deletes the raw key; for IndexedDB (`dbName` / `storeName` options) that never creates or upgrades a database or store. `clearStorage` walks the registry for that backend and removes every entry. Unmanaged keys in raw storage are NOT touched by `clearStorage`.

Both return a promise. Local, session and cookie removals are already done when the call returns; the promise matters for IndexedDB, where it resolves once the delete has committed (`useIndexedDB(...).remove()` returns the same promise).

## Sign-out

A stored value belongs to the signed-in user: `resetScope('user')` (from `@pyreon/reactivity`) deletes it from its backend and sets the signal back to its default, also a value that an earlier page wrote and nothing on this page uses. For that the package keeps a note per key in web storage (`pyreon:user-data:…`).

```ts
const theme = useStorage('theme', 'light', { perUser: false }) // stays: every user of the browser shares it
```

A signal made in a component or a store ends with its user: the next call of the hook makes a new one, and a late write to the old one is dropped. One kept at module level goes on for the next user, back at its default; give a request whose answer you write to it `resetSignal()`.

When web storage has no room for the note, the value is not stored either, and `onError` gets the error. A cookie the server sets as `HttpOnly` is the server's to delete.

## Internal `_v` getter contract

Every storage signal wraps a base `signal()` with a facade that **forwards `_v` (and `.direct`)** — required by the compiler-emitted `_bindText` / `_bindDirect` fast paths, which read `source._v` directly (skipping the function call) and subscribe via `source.direct(...)` for cached signals. Without the forwarding, every binding writes `''` on initial render and on every subscriber notification. **The canonical way to build such a facade is `wrapSignal(base, { set })` from `@pyreon/reactivity`** — it forwards `_v` / `.direct` / `.peek` / `.subscribe` / `.label` by construction, so the contract can't be forgotten. (Every storage backend here uses it.) The `pyreon/storage-signal-v-forwarding` lint rule still guards against HAND-ROLLED facades that delegate `.direct` but forget `_v`.

## Types

| Type                  | Description                                            |
| --------------------- | ------------------------------------------------------ |
| `StorageSignal<T>`    | `Signal<T>` + `.remove()`                              |
| `StorageOptions<T>`   | Shared options — `serialize`, `deserialize`, `onError` |
| `CookieOptions<T>`    | Cookie-specific options (extends `StorageOptions`)     |
| `IndexedDBOptions<T>` | IndexedDB-specific options (extends `StorageOptions`)  |
| `StorageBackend`      | `{ get(key), set(key, value), remove(key) }` (sync)    |
| `AsyncStorageBackend` | Async variant — internal IndexedDB shape               |

## Gotchas

- **Same key returns the SAME signal instance per backend** — two `useStorage('theme', 'light')` calls in different components share state. This is by design; do NOT expect a fresh signal per call.
- **Inbound cross-tab events never write back** — a value (or removal) arriving from another tab updates this tab's signal without re-persisting it, and `localStorage.clear()` in another tab resets every `useStorage` signal to its default.
- **`.remove()` keeps the binding alive** — it deletes the stored value and resets the signal to its default; a later `.set()` persists again and (for `useStorage`) other tabs still update it. Do not call the hook again after `.remove()`.
- **Bindings are released with their component** — each `useX(key)` call holds a refcount on the shared signal, released when the calling component (owner scope) is disposed. The registry entry, and for `useStorage` the window `storage` listener, go away with the last holder. A call made outside any component (module level) holds the key for the page.
- **The internal `_v` getter is load-bearing** — if you hand-roll a wrapper-signal on top of `@pyreon/reactivity` and forget to forward `_v` (or `.direct`), the compiler-emitted fast path binds to `undefined` and renders empty (the bug class PR #546 fixed). **Use `wrapSignal()` from `@pyreon/reactivity` for any new backend** — it forwards both by construction so the bug is impossible. The `pyreon/storage-signal-v-forwarding` lint rule guards the hand-rolled case.
- **Server cookies come from the current request** — under `createHandler` / zero (or `runWithRequestContext(fn, { request })`) `useCookie` reads the request being rendered; with no current request it returns the default. A page that reads a cookie on the server is never ISR-cached. `HttpOnly` cookies are readable on the server but not in the browser, so reading one in a component makes the server HTML and the hydrating client disagree.
- **IndexedDB writes are debounced** (default 100ms) — the signal updates immediately; persistence trails. On unload, in-flight writes complete (most browsers honor pending IndexedDB transactions).
- **`useMemoryStorage` doesn't persist** — values clear on reload. Useful for SSR, tests, and request-scoped state that should NOT survive navigation.
- **Don't write via call-shorthand** (`storageSignal(newValue)`) — that's a read with discarded arg. Use `.set(value)`. Caught by the opt-in lint rule `pyreon/no-storage-write-as-call` (auto-fixable).
- **`onError` fires on both deserialize AND write failures** — a corrupt stored value calls `onError` (return a fallback or void); a `setItem`/cookie/IDB write that fails (quota exceeded, blocked storage) also calls `onError` as a NOTIFICATION (the in-memory signal already updated, so the return is ignored). Without `onError`, both fall back to the pre-existing silent behavior.
- **A full storage is still readable** — when every write throws `QuotaExceededError`, `useStorage` / `useSessionStorage` still return the value stored before the quota ran out, `.set()` updates the signal (it shows the new value) and reports to `onError`, and `.remove()` still deletes. A failed write never changes the STORED value: the next load reads what was stored before. The same holds for every backend: a cookie the browser refuses (it throws, or silently drops it — over ~4 KB, `sameSite: 'none'` without `secure`; `useCookie` reads the cookie back after writing) and an IndexedDB write whose transaction aborts (how a quota failure arrives) both reach `onError`.
- **`onError` fires on EVERY failed write.** A storage that can never be written (Safari's legacy private mode has a quota of 0; a disk that stays full) reports each `.set()`, so throttle or de-duplicate any user-facing notification you raise from `onError`.

## Documentation

Full docs: [pyreon.dev/docs/storage](https://pyreon.dev/docs/storage) (or `docs/src/content/docs/storage.md` in this repo).

## Native (iOS / Android)

`useStorage`, `useSessionStorage` and `useMemoryStorage` lower to PERSISTED native signals (`@AppStorage` on SwiftUI, a persisted `mutableStateOf` on Compose) for the scalar and list shapes the native runtimes persist. The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`.

## License

MIT

---
title: "@pyreon/storage — API Reference"
description: "Reactive client-side storage — localStorage, sessionStorage, cookies, IndexedDB"
---

> **Generated** from `storage`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [storage](/docs/storage).

Signal-backed persistence for Pyreon. Every stored value is a reactive signal that persists writes automatically to the underlying storage backend. `useStorage` (localStorage, cross-tab synced), `useSessionStorage`, `useCookie` (SSR-readable, configurable expiry), `useIndexedDB` (large data, debounced writes), and `useMemoryStorage` (ephemeral, SSR-safe). All hooks return `StorageSignal<T>` which extends `Signal<T>` with `.remove()`. Calling the same hook with the same key ANYWHERE returns the SAME signal, refcounted across every backend — so one consumer calling `.remove()` clears the stored value without orphaning the siblings still holding it; the entry is destroyed on the last release. `createStorage(backend)` enables custom synchronous backends (a key prefix, compression, the storage of a host app). SSR-safe — browser-API hooks return the default value on the server, and the signal registry is isolated PER REQUEST under `@pyreon/runtime-server`, so a cached `useCookie` / `useMemoryStorage` signal is never handed to the next visitor.

## Multiplatform

**Tier:** Service backend — the API is shared; the native runtimes host it

useStorage family over @PyreonAppStorage (Swift) / rememberPyreonStorage (Kotlin); persistence device-proven

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- useStorage — localStorage-backed with cross-tab sync via storage events
- useSessionStorage — per-tab ephemeral storage
- useCookie — SSR-readable with configurable path, maxAge, sameSite
- useIndexedDB — large data with debounced async writes
- useMemoryStorage — in-memory fallback, SSR-safe
- createStorage(backend) — factory for custom storage backends
- StorageSignal&lt;T&gt; extends Signal&lt;T&gt; with .remove()
- version + migrate — persisted-schema migration for evolving stored shapes (all backends, cross-tab-aware)
- onError fires on WRITE failures too (quota-exceeded / blocked storage), not just deserialize — no more silent swallow
- resetScope('user') deletes every stored value at sign-out, also those an earlier page wrote; `{ perUser: false }` keeps a theme or a language

## Complete example

A full, end-to-end usage of the package:

```tsx
import { useStorage, useSessionStorage, useCookie, useIndexedDB, useMemoryStorage, createStorage } from '@pyreon/storage'

// localStorage — persistent, cross-tab synced via storage events:
const theme = useStorage('theme', 'light')
theme()            // 'light' — reactive signal read
theme.set('dark')  // updates signal + writes to localStorage
theme.remove()     // removes from storage, resets to default

// sessionStorage — per-tab, cleared on tab close:
const filter = useSessionStorage('filter', { query: '', page: 1 })
filter.set({ query: 'search', page: 2 })

// Cookie — SSR-readable, configurable expiry:
const locale = useCookie('locale', 'en', {
  maxAge: 365 * 86400,  // 1 year
  path: '/',
  sameSite: 'lax',
})

// IndexedDB — large data, debounced writes:
const draft = useIndexedDB('article-draft', {
  title: '',
  body: '',
  tags: [] as string[],
})

// Memory storage — ephemeral, SSR-safe fallback:
const temp = useMemoryStorage('temp-data', { count: 0 })

// Custom backend — here a prefix for every key:
const useAdminStorage = createStorage({
  get: (key) => localStorage.getItem(`admin:${key}`),
  set: (key, value) => localStorage.setItem(`admin:${key}`, value),
  remove: (key) => localStorage.removeItem(`admin:${key}`),
}, 'admin')
const adminTheme = useAdminStorage('theme', 'light')
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useStorage`](#usestorage-hook) | hook | Create a reactive signal backed by localStorage. |
| [`useCookie`](#usecookie-hook) | hook | Reactive signal backed by browser cookies. |
| [`useSessionStorage`](#usesessionstorage-hook) | hook | Per-tab ephemeral reactive storage. |
| [`useMemoryStorage`](#usememorystorage-hook) | hook | In-memory reactive signal that mimics the storage hook shape — useful as an SSR-safe fallback (its byte store is… |
| [`setCookieSource`](#setcookiesource-function) | function | For a CUSTOM server only: an accessor `() => string` that returns the CURRENT request's `Cookie` header (evaluated at… |
| [`useIndexedDB`](#useindexeddb-hook) | hook | Reactive signal backed by IndexedDB for large data. |
| [`createStorage`](#createstorage-function) | function | Factory for custom storage backends. |
| [`removeStorage`](#removestorage-function) | function | Imperatively remove a single key from storage and RESET its signal to the default value. |
| [`clearStorage`](#clearstorage-function) | function | Imperatively clear all storage entries MANAGED by @pyreon/storage for one backend (default `local`) or `all` backends. |

## API

### `useStorage` `hook`

```ts
<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>
```

Create a reactive signal backed by localStorage. Reads the stored value on creation (falling back to `defaultValue` if absent or on SSR), writes on every `.set()`, and syncs across browser tabs via `storage` events. Returns `StorageSignal<T>` which extends `Signal<T>` with `.remove()` to delete the key and reset to default; the binding stays live after `.remove()` (later writes persist, other tabs still update it) and is released when the calling component (owner scope) is disposed and no other consumer holds the key. Serialization defaults to JSON; provide custom `serialize`/`deserialize` in options for non-JSON types.

**Example**

```tsx
const theme = useStorage('theme', 'light')
theme()           // 'light'
theme.set('dark') // persists + cross-tab sync
theme.remove()    // delete from storage, reset to default; theme stays bound
theme.set('dark') // persists again
```

**Common mistakes**

- Expecting cross-tab sync with `useSessionStorage` — only `useStorage` (localStorage) fires storage events across tabs
- Storing non-serializable values (functions, class instances) without custom `serialize`/`deserialize` — JSON.stringify drops them silently
- Reading `.remove()` return value — it returns void, not the removed value
- Showing a value that was read once at setup (`const label = theme().toUpperCase()`) on a page the server rendered — the server sent the default, so it is a hydration mismatch. Read the signal in the JSX, or through a function (`const label = () => theme().toUpperCase()`): then the stored value is shown and nothing is reported.
- Treating `.remove()` as a teardown — it deletes the STORED VALUE and resets the shared signal, and the binding stays alive: a later `.set()` persists again and cross-tab updates keep arriving. There is no need to call `useStorage` again after `.remove()`. The binding is released by its lifecycle: each call holds a refcount that the calling component's (owner scope's) disposal releases, and the entry plus the cross-tab listener go away with the last holder. A call made outside any component holds the key for the page.
- Evolving the stored shape without `version` + `migrate` — a user with the OLD shape on disk loads it as-is (or `onError`/default if it no longer parses). Bump `version` and provide `migrate` to transform the old shape; a pre-versioning value is migrated as version `0`.
- Assuming a `.set()` that exceeds quota throws — the in-memory signal always updates; the `setItem` failure is routed to `onError` (a notification) instead of throwing. Provide `onError` to surface quota problems to the user. A FULL storage stays readable: the value stored before the quota ran out is what `useStorage` returns on the next load, and `.remove()` still deletes (#4812). `onError` fires on EVERY failed write, so a permanently unwritable storage (legacy Safari private mode, quota 0) reports each `.set()` — throttle user-facing notifications.

**See also:** `useSessionStorage` · `useCookie` · `useIndexedDB` · `createStorage`

---

### `useCookie` `hook`

```ts
<T>(key: string, defaultValue: T, options?: CookieOptions) => StorageSignal<T>
```

Reactive signal backed by browser cookies. SSR-readable with no setup: on the server it reads the `Cookie` header of the request being rendered (under `createHandler`, `@pyreon/zero`, or `runWithRequestContext(fn, { request })`; a custom host can supply an accessor with `setCookieSource()`), and the signal is per request. A page that reads a cookie on the server is per-visitor: ISR does not store it and no shared cache is granted. Options include `maxAge`, `path`, `domain`, `sameSite`, `secure`. Same `StorageSignal<T>` return type as other hooks.

**Example**

```tsx
const locale = useCookie('locale', 'en', { maxAge: 365 * 86400, path: '/' })
locale.set('fr')
```

**Common mistakes**

- Rendering with a custom server that neither uses `createHandler` / zero nor passes `runWithRequestContext(fn, { request })` — there is no current request, so the server render starts from `defaultValue` and the page flashes the wrong locale/theme until hydration corrects it.
- Expecting a cookie-reading page to be ISR-cached — it depends on the visitor (even one with no cookie), so it is rendered per request. Keep visitor-specific reads in a small client-only part, or accept the per-request render.
- Reading an `HttpOnly` cookie in a component — the server can read it, the browser cannot, so the server HTML and the hydrating client disagree. Read `HttpOnly` cookies in a loader or middleware instead.
- Omitting `sameSite` for auth-style cookies — the browser default has tightened across vendors. Be explicit: `sameSite: "lax"` (default for nav) or `"strict"` (login cookies) or `"none"` (cross-origin embeds with `secure: true`).
- Setting `maxAge` in milliseconds — it's in SECONDS (matches the HTTP spec). `maxAge: 86400` is one DAY, not one minute.
- Storing &gt; 4KB in a cookie — browsers enforce a ~4KB per-cookie limit. Reach for `useIndexedDB` for large values; cookies are for small server-readable state.

**See also:** `useStorage` · `setCookieSource` · `useSessionStorage`

---

### `useSessionStorage` `hook`

```ts
<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>
```

Per-tab ephemeral reactive storage. Same shape as `useStorage` but writes go to `sessionStorage` instead of `localStorage` — cleared when the tab closes. NO cross-tab sync (browsers do not fire storage events for sessionStorage). Useful for per-visit filter state, unsaved form drafts that shouldn't survive tab close, and any state that should NOT outlive the current browsing session.

**Example**

```tsx
const filter = useSessionStorage('list-filter', { query: '', page: 1 })
filter.set({ query: 'pyreon', page: 1 })
// → persists for the tab's lifetime; gone on close
```

**Common mistakes**

- Expecting cross-tab sync — sessionStorage is per-tab by spec. Two tabs on the same page each have their own independent sessionStorage. For shared state across tabs, use `useStorage` (localStorage).
- Treating sessionStorage as "private" — same JavaScript-readable shape as localStorage; do not store secrets there.

**See also:** `useStorage` · `useMemoryStorage`

---

### `useMemoryStorage` `hook`

```ts
<T>(key: string, defaultValue: T) => StorageSignal<T>
```

In-memory reactive signal that mimics the storage hook shape — useful as an SSR-safe fallback (its byte store is request-scoped on a server, so nothing written during one render is visible to the next) or in environments without `localStorage`/`sessionStorage` (sandbox iframes, web workers without DOM, some embedded WebViews). Same `StorageSignal<T>` shape with `.remove()`. Values are lost on page reload; no persistence.

**Example**

```tsx
const draft = useMemoryStorage('draft-id-42', '')
draft.set('typing...')
// → reactive, but cleared on reload
```

**Common mistakes**

- Reaching for useMemoryStorage when a plain `signal()` would do — if you don't need the StorageSignal `.remove()` shape or the cross-storage-backend interchangeability, a plain `signal(defaultValue)` is simpler.
- Expecting persistence — values vanish on reload by design. If persistence is needed, swap to `useStorage` / `useSessionStorage` / `useIndexedDB`.

**See also:** `useStorage` · `useSessionStorage`

---

### `setCookieSource` `function`

```ts
setCookieSource(source: (() => string | null | undefined) | null) => void
```

For a CUSTOM server only: an accessor `() => string` that returns the CURRENT request's `Cookie` header (evaluated at each cookie read), or `null` to clear. Call it once at startup. Under `createHandler`, `@pyreon/zero` or `runWithRequestContext(fn, { request })` no setup is needed: `useCookie` reads the request being rendered, and an accessor set here takes precedence. Outside a render of `@pyreon/runtime-server`, a module-level `computed` over it is evaluated on every read; inside one it has one value per request. A string throws: a server works on several requests at once, so pass a function that gives the header of the current one.

**Example**

```tsx
import { setCookieSource } from '@pyreon/storage'

// A custom server with its own per-request context (once, at startup):
setCookieSource(() => requestStore.getStore()?.headers.get('cookie') ?? '')
```

**Common mistakes**

- Calling it per request with the header string — refused (it throws). The string was one module slot shared by every request in flight. Under createHandler / zero, delete the call; on a custom server, pass an accessor or use `runWithRequestContext(fn, { request })`.
- An accessor that returns a value captured from ONE request (a closure over a variable assigned per request) — the same leak in a different shape. It must resolve the current request from an AsyncLocalStorage (or similar) at each call.

**See also:** `useCookie`

---

### `useIndexedDB` `hook`

```ts
<T>(key: string, defaultValue: T, options?: IndexedDBOptions) => StorageSignal<T>
```

Reactive signal backed by IndexedDB for large data. Writes are debounced to avoid excessive I/O. The signal initializes with `defaultValue` synchronously and hydrates from IndexedDB asynchronously — the value updates reactively once the read completes. Silent init error logging in dev mode.

**Example**

```tsx
const draft = useIndexedDB('article-draft', { title: '', body: '' })
draft.set({ title: 'New Article', body: 'Content...' })
```

**Common mistakes**

- Reading the signal in render and expecting the persisted value on FIRST render — IDB initialization is async. The signal starts at `defaultValue`, then the persisted value flows in on the next tick. UIs that need the persisted value before paint should pair with a synchronous fallback (e.g. `useStorage` for a small marker).
- Storing huge blobs without considering quota — IDB has per-origin quotas (~50% of free disk, browser-dependent). A write over the quota aborts its transaction: the signal keeps the new value, the stored value stays the old one, and the error reaches `onError` (a try/catch around `.set()` catches nothing — the write is debounced and async).
- Expecting cross-tab sync — IndexedDB does NOT fire storage events. Two tabs writing to the same key will overwrite each other silently. Use `BroadcastChannel` alongside if multi-tab consistency matters.
- Setting the value rapidly in a loop — writes are debounced but unbounded loop assignments still queue. Throttle at the caller for high-frequency mutations.

**See also:** `useStorage` · `useMemoryStorage`

---

### `createStorage` `function`

```ts
(backend: StorageBackend, backendName?: string) => <T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>
```

Factory for custom storage backends. Pass an object with `get`, `set`, `remove` methods and receive a hook function with the same signature as `useStorage`. The methods are synchronous: `get` returns `string | null`, not a Promise. Use it for a key prefix, compression, or the storage of a host app. `backendName` (default `custom`) keeps the signals of two backends apart. Not a place for secrets, encrypted or not: the page would hold the key too.

**Example**

```tsx
const useAdminStorage = createStorage({
  get: (key) => localStorage.getItem(`admin:${key}`),
  set: (key, value) => localStorage.setItem(`admin:${key}`, value),
  remove: (key) => localStorage.removeItem(`admin:${key}`),
}, 'admin')
const theme = useAdminStorage('theme', 'light') // stored under "admin:theme"
```

**Common mistakes**

- Returning `undefined` from the backend `get` when the key is absent — return `null` (matches the localStorage / sessionStorage contract). `undefined` may be JSON-serialized as the literal string `"undefined"` by some serialize-deserialize pipelines.
- Passing async methods — `createStorage` reads synchronously, so a Promise from `get` is not a value it can use. For large or async data use `useIndexedDB`.
- Expecting a failed write to throw — the signal keeps the new value and the error goes to `onError`. Pass `onError` when the app has to know.
- Leaving out `remove` — `.remove()` still resets the signal, but the stored value stays and comes back on the next load.
- Using one `backendName` (or none) for two backends — hooks with the same name share one signal per key, whichever backend created it.

**See also:** `useStorage`

---

### `removeStorage` `function`

```ts
removeStorage(key: string, options?: { type?: 'local' | 'session' | 'cookie' | 'indexeddb'; dbName?: string; storeName?: string }) => Promise<void>
```

Imperatively remove a single key from storage and RESET its signal to the default value. Default backend is `local`; pass `{ type: "session" | "cookie" | "indexeddb" }` for the others. Works whether or not a `useStorage`-family signal is currently registered for the key: a registered key routes through `signal.remove()` (reactive reset + storage delete), an unregistered key clears the raw storage directly (`removeItem` / cookie `max-age=0`).

**Example**

```tsx
import { removeStorage } from '@pyreon/storage'

removeStorage('theme')                       // localStorage
removeStorage('step', { type: 'session' })   // sessionStorage
removeStorage('locale', { type: 'cookie' })  // deletes the cookie
await removeStorage('draft', { type: 'indexeddb' }) // resolves once deleted (dbName/storeName for a non-default db)
```

**Common mistakes**

- Expecting the signal to read `undefined` afterward — `removeStorage(key)` RESETS the signal to its `useStorage` DEFAULT (a `useStorage("theme", "light")` reads `"light"` again, not `undefined`).
- Not awaiting an IndexedDB removal before reading the database again — `removeStorage` / `clearStorage` (and `useIndexedDB().remove()`) return a promise that resolves once the delete has committed. Local, session and cookie removals are done when the call returns. An unbound IndexedDB removal never creates or upgrades a database or store.
- Omitting `{ type }` for a non-local backend — it defaults to `local`; use `removeStorage("locale", { type: "cookie" })` for a cookie, etc.
- Mixing up the arg shape with `clearStorage` — `removeStorage` takes the backend in an OPTIONS object (`{ type }`), while `clearStorage` takes it POSITIONALLY (`clearStorage("session")`). The two are asymmetric.

**See also:** `clearStorage` · `useStorage`

---

### `clearStorage` `function`

```ts
clearStorage(type?: 'local' | 'session' | 'cookie' | 'indexeddb' | 'all') => Promise<void>
```

Imperatively clear all storage entries MANAGED by @pyreon/storage for one backend (default `local`) or `all` backends. Each managed entry's signal is RESET to its default value (reactive — components reading it re-render to the default). It only touches keys @pyreon/storage tracks (created via `useStorage` / `useSessionStorage` / `useCookie` / `useIndexedDB`); unmanaged keys in the same backend are LEFT ALONE — it is NOT `localStorage.clear()`.

**Example**

```tsx
import { clearStorage } from '@pyreon/storage'

clearStorage()          // all MANAGED localStorage entries
clearStorage('session') // all managed sessionStorage entries
clearStorage('all')     // every backend
```

**Common mistakes**

- Expecting `clearStorage()` to wipe the whole backend like `localStorage.clear()` — it only clears keys MANAGED by @pyreon/storage (registered via the hooks); unmanaged keys are untouched. Call the native `localStorage.clear()` for a full wipe.
- Assuming it clears every backend — it defaults to `local` only; pass `"all"` for everything, or the specific backend name (`"session"`/`"cookie"`/`"indexeddb"`).
- Expecting cleared signals to read `undefined` — each entry RESETS to its `useStorage` DEFAULT value (reactive), not `undefined`.

**See also:** `removeStorage` · `useStorage`

---

## Package-level notes

> **SSR safety:** Browser-backed hooks (`useStorage`, `useSessionStorage`, `useIndexedDB`) return the default value on the server. `useCookie` reads the Cookie header of the request being rendered (createHandler, zero, or `runWithRequestContext(fn, { request })`; a custom host can pass an accessor to `setCookieSource()`). The signal registry is isolated per request, so concurrent renders never share a cached signal, and a page that read a cookie is per-visitor (never ISR-stored or shared-cached).

> **Cross-tab sync:** Only `useStorage` (localStorage) syncs across tabs via `storage` events. `useSessionStorage` is per-tab. Cookies and IndexedDB have no built-in cross-tab notification.

> **IndexedDB async init:** The IndexedDB hook initializes synchronously with the default value, then hydrates asynchronously. Components reading the value in their first render see the default — the value updates reactively once the IDB read completes. Init/read/write failures are routed to `onError`.

> **Versioned migration:** Set `version` to store values inside a small JSON envelope carrying the schema version; a later load with a HIGHER `version` runs `migrate(oldValue, fromVersion)` to transform the old shape. A legacy value written before versioning (no envelope) is treated as version `0`. Migration is applied on read AND on cross-tab sync (the entry's options travel with it), so a tab holding the old shape upgrades when a newer tab writes.

> **Sign-out:** A stored value belongs to the signed-in user: `resetScope('user')` (from `@pyreon/reactivity`) deletes it from its backend and sets the signal back to the default, also when no component on the page uses the key. To find such keys the package keeps a note per key (`pyreon:user-data:…`) in web storage. Pass `{ perUser: false }` for what every user of the browser shares: `useStorage('theme', 'light', { perUser: false })`. A signal made in a component or a store ends with its user, and a late write to it is dropped; one kept at module level goes on for the next user, back at its default (give a request whose answer you write to it `resetSignal()`). When web storage has no room for the note, the value is not stored and `onError` gets the error. A cookie the server sets as HttpOnly is the server's to delete.

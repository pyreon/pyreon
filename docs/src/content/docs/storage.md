---
title: Storage
description: Reactive client-side storage for Pyreon — localStorage, sessionStorage, cookies, IndexedDB, and custom backends.
---

<ProductPitch id="storage" />

<LiveDemo id="storage" />

`@pyreon/storage` is signal-backed persistence. Every stored value **is a reactive signal** — read it like a signal, write it with `.set()`, and the underlying storage backend persists automatically. There is no separate "load / save" step, no `useEffect` to sync, no manual `JSON.parse`. A `useStorage('theme', 'light')` value participates in the exact same fine-grained reactivity as a plain `signal()`: it patches the DOM in place, drives `computed()` derivations, and re-runs `effect()`s.

<PackageBadge name="@pyreon/storage" href="/docs/storage" />

Five backends share one API shape, so you can swap persistence strategy by changing the hook name:

| Hook                | Backend          | Persists across | Cross-tab sync | SSR-readable |
| ------------------- | ---------------- | --------------- | -------------- | ------------ |
| `useStorage`        | `localStorage`   | reloads + tabs  | ✅ yes          | no (default) |
| `useSessionStorage` | `sessionStorage` | reloads (per-tab) | ❌ no         | no (default) |
| `useCookie`         | cookies          | configurable expiry | ❌ no      | ✅ the current request's |
| `useIndexedDB`      | IndexedDB        | reloads + tabs (large data) | ❌ no | no (default) |
| `useMemoryStorage`  | in-memory `Map`  | nothing (ephemeral) | ❌ no      | ✅ safe fallback |

Plus `createStorage(backend)` for custom backends (a key prefix, compression, the storage of a host app) — it produces a hook with the identical signature.

## Installation

:::code-group

```bash [npm]
npm install @pyreon/storage
```

```bash [bun]
bun add @pyreon/storage
```

```bash [pnpm]
pnpm add @pyreon/storage
```

```bash [yarn]
yarn add @pyreon/storage
```

:::

Peer dependency: `@pyreon/reactivity`.

## Quick Start

```tsx
// @check
import { useStorage } from '@pyreon/storage'

const theme = useStorage('theme', 'light')

theme() // 'light' — or the stored value if one exists
theme.set('dark') // updates the signal AND writes to localStorage
theme.remove() // deletes the key, resets the signal to 'light'
```

Because the return value is a signal, it works everywhere a signal works — JSX, effects, computeds, stores:

```tsx
function ThemeToggle() {
  const theme = useStorage('theme', 'light')
  return (
    <button onClick={() => theme.set(theme() === 'dark' ? 'light' : 'dark')}>
      {theme()} {/* patches in place when theme changes */}
    </button>
  )
}
```

<Example file="./examples/storage/reactive-storage" title="Reactive Storage" />

## The `StorageSignal<T>` shape

Every hook returns a `StorageSignal<T>` — a full `Signal<T>` plus one extra method:

```ts
interface StorageSignal<T> extends Signal<T> {
  /** Remove the value from storage and reset the signal to the default value. */
  remove(): void
}
```

So you get the complete signal surface — call it to read (`theme()`), `.set(next)`, `.update(fn)`, `.peek()`, `.subscribe(fn)`, `.direct(fn)` — and `.remove()` on top.

```tsx
const count = useStorage('count', 0)

count() //                  read (reactive)
count.set(5) //             write + persist
count.update((n) => n + 1) // write + persist (functional)
count.peek() //             read WITHOUT subscribing
count.remove() //           delete from storage, reset to 0
```

:::warning[`.remove()` returns `void`, not the removed value]
`.remove()` clears storage and resets the signal to its default — it does **not** return the value that was removed. Read `count()` (or `count.peek()`) before removing if you need the prior value.
:::

Internally each `StorageSignal` is built with `wrapSignal` from `@pyreon/reactivity`: reads (including the `.direct()` channel and the internal `_v` field the compiler's `_bindText` fast path reads) delegate to a shared base `signal()`, while `.set` routes through the backend's persist function. This is what lets `<strong>{theme()}</strong>` patch in place on `theme.set(…)` with no re-render — full participation in the reactivity system.

## Backends

### `useStorage()` — localStorage

Persistent across reloads **and synced across tabs**. Change a value in one tab and every other tab's signal updates instantly via the native `storage` event.

```tsx
import { useStorage } from '@pyreon/storage'
import { effect } from '@pyreon/reactivity'

// Primitives
const theme = useStorage('theme', 'light')
const sidebarOpen = useStorage('sidebar-open', true)

// Objects — JSON-serialized automatically
const prefs = useStorage('prefs', { density: 'comfortable', lang: 'en' })

// Read reactively — works in effects, computeds, JSX
effect(() => {
  document.body.className = theme() === 'dark' ? 'dark-mode' : ''
})

// Cross-tab: another tab calling theme.set('dark') updates THIS signal too.
```

#### Same key → same signal

`useStorage('theme', …)` called from two different components returns the **same** signal instance — there is one signal per `(backend, key)` pair, refcounted so it survives until the last consumer is disposed:

```tsx
// Header.tsx
const theme = useStorage('theme', 'light')

// Settings.tsx — identical object, no drift
const theme = useStorage('theme', 'light')
```

Each call holds one refcount, released when the calling component (its owner scope) is disposed. The registry entry, and the window `storage` listener, are torn down only when the *last* consumer is disposed; a call made outside any component holds the key for the page.

`.remove()` is not a teardown. It deletes the stored value and resets the signal to its default, and the binding stays alive: a later `.set()` persists again and other tabs' writes keep arriving, in this component and in every other consumer of the key. There is no need to call `useStorage` again after `.remove()`. The same holds for every backend (`useSessionStorage`, `useCookie`, `useIndexedDB`, `useMemoryStorage`, `createStorage`).

#### Write coalescing — `writeDebounceMs`

`localStorage.setItem` is synchronous main-thread I/O. For a value persisted on every keystroke (a draft), that is a `JSON.stringify` + `setItem` per character. Pass `writeDebounceMs` to coalesce the **write** — the signal still updates **synchronously** (the UI stays reactive), only the persist is debounced. The latest value wins, and a pending write is flushed on `pagehide` / `beforeunload` so the last value is never lost on tab close.

```ts
// Signal is reactive immediately; the localStorage write is coalesced to 300ms.
const draft = useStorage('post-draft', '', { writeDebounceMs: 300 })
draft.set(e.target.value) // sync signal update, debounced persist
```

`writeDebounceMs` is opt-in — omit it (or `0`) for the default synchronous write. It applies to `useStorage` and `useSessionStorage` only; cookie / IndexedDB (already async-debounced) / memory backends ignore it. A single shared `pagehide`/`beforeunload` listener flushes all pending writes (not one listener per signal — avoiding listener pile-up), and `.remove()` cancels any pending write so a removed key can't be resurrected by a stale timer.

### `useSessionStorage()` — per-tab

Same shape as `useStorage`, but writes go to `sessionStorage`: scoped to the current tab and cleared when the tab closes. **No cross-tab sync** — `sessionStorage` is per-tab by spec, and browsers do not fire `storage` events for it.

```tsx
import { useSessionStorage } from '@pyreon/storage'

const wizardStep = useSessionStorage('wizard-step', 0)
const formDraft = useSessionStorage('contact-draft', { name: '', message: '' })
```

Use it for per-visit state that should *not* survive a tab close: multi-step wizard progress, an unsaved form draft, a scroll position, a "you have unsaved changes" flag.

:::warning[sessionStorage does not sync across tabs]
Two tabs on the same page each have their own independent `sessionStorage`. If you expect a change in one tab to appear in another, you want `useStorage` (localStorage). `useSessionStorage` writes are isolated per tab by design.
:::

:::warning[sessionStorage is not "private"]
It is the same JavaScript-readable surface as `localStorage` — any script on the page can read it. Do not store secrets, tokens, or PII there.
:::

### `useCookie()` — server-readable

Backed by browser cookies, with configurable expiry, path, domain, secure, and SameSite. Cookies are the **only** backend readable during SSR.

```tsx
import { useCookie } from '@pyreon/storage'

const locale = useCookie('locale', 'en', {
  maxAge: 60 * 60 * 24 * 365, // 1 year, in SECONDS
  path: '/',
  sameSite: 'lax',
})

const consent = useCookie('cookie-consent', false, {
  maxAge: 60 * 60 * 24 * 180, // 6 months
})

locale.set('de') // writes document.cookie + updates signal
locale.remove() // deletes the cookie, resets to 'en'
```

#### Cookie options

`CookieOptions<T>` extends `StorageOptions<T>`, so it also accepts `serialize` / `deserialize` / `onError` (see [Serialization](#serialization)). Cookie-specific options:

| Option     | Type                          | Default | Description                                                  |
| ---------- | ----------------------------- | ------- | ------------------------------------------------------------ |
| `maxAge`   | `number`                      | —       | Max age in **seconds** (HTTP spec). `86400` = one day.       |
| `expires`  | `Date`                        | —       | Absolute expiry date (alternative to `maxAge`).              |
| `path`     | `string`                      | `'/'`   | Cookie path scope.                                           |
| `domain`   | `string`                      | —       | Cookie domain scope.                                         |
| `secure`   | `boolean`                     | `true` on an `https` page and with `sameSite: 'none'`, else `false` | Send only over HTTPS. |
| `sameSite` | `'strict' \| 'lax' \| 'none'` | `'lax'` | SameSite policy (emitted lowercased).                        |

#### Which cookie a key reads

`useCookie(key)` reads the cookie whose name is `key`, exactly as the browser has it: the letter case counts, and only spaces and tabs around a name are ignored. A key with characters a cookie name cannot hold (a space, `;`, `=`, non-ASCII) is stored percent-encoded and read back under the same key. A start like `__Host-` or `__Secure-` counts only when the cookie was written with it, unencoded.

If several cookies have the name (set for different paths or domains), the first one is used. Browsers put the one with the longest path first and, with equal paths, the older one.

:::warning[Changing the `domain` or `path` of a cookie]
The browser keeps the old cookie next to the new one. After a move from a cookie with a `domain` to one without, the old one is older, so `useCookie` keeps reading it on the next page load, also after a `.set()`. Delete the old cookie, with the `domain` and `path` it was set with:

```ts
document.cookie = 'locale=; max-age=0; path=/; domain=example.com'
```
:::

:::warning[`maxAge` is in SECONDS, not milliseconds]
This matches the HTTP cookie spec. `maxAge: 86400` is **one day**, not one minute. A common bug is passing `Date.now()`-style millisecond values, which yield absurd expiry far in the future.
:::

:::tip[Which `sameSite`]
Keep `'lax'`, the default, for preferences. Use `'strict'` when a visit that starts on another site should not send the cookie. Use `'none'` when your page runs inside a page of another site; `secure` is then set for you. For sign-in, let the server set the cookie: see [Secrets and sign-in tokens](#secrets-and-sign-in-tokens).
:::

:::warning[Cookies have a ~4KB per-cookie limit]
Cookies are sent on every request to their `path`/`domain`, so keep them small — server-readable preference flags, locale, theme. For large client-side data, reach for `useIndexedDB`.
:::

#### SSR support

On the server there is no `document.cookie`. `useCookie` reads the `Cookie` header of the request being rendered instead, with no setup, under `@pyreon/server`'s `createHandler` and `@pyreon/zero`: the page renders with the visitor's actual cookie state, and the browser hydrates from the same cookies.

```tsx
import { useCookie } from '@pyreon/storage'

function LocaleBadge() {
  const locale = useCookie('locale', 'en') // this visitor's cookie, on the server too
  return <span>{locale()}</span>
}
```

Each request reads its own header from the request's async context, so concurrent requests never see each other's cookies.

:::warning[A page that reads a cookie on the server is per-visitor]
Its HTML depends on what the visitor sent, including sending no cookie at all. So the response grants no shared-cache permission (`Cache-Control: private`, every CDN header removed), and ISR neither stores nor serves it: every visitor gets a fresh render. Pages that read no cookie are cached as before. If a page should stay cached, read the cookie on the client only (in `onMount`) or move the visitor-specific part into a small client island.
:::

A custom server that renders without `createHandler` passes the request to the render's context, and every `useCookie` inside reads it:

```tsx
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'

const html = await runWithRequestContext(() => renderToString(<App />), { request })
```

`currentRequest()` from `@pyreon/server` returns that same request (or `undefined` outside one) for your own server code; reading it during a page render also makes the page per-visitor.

##### `setCookieSource(accessor)` — a custom host's own context

If your server keeps the request in its own context (its own `AsyncLocalStorage`), give `useCookie` an accessor once at startup. It runs at each cookie read and must return the CURRENT request's header; it takes precedence over the request context. `null` clears it. Outside a render of `@pyreon/runtime-server`, a module-level `computed` over `useCookie` is evaluated on every read; inside one it has one value per request.

```ts
import { setCookieSource } from '@pyreon/storage'

setCookieSource(() => requestStore.getStore()?.headers.get('cookie') ?? '')
```

:::danger[`setCookieSource(string)` is refused]
A server answers many requests at once, so pass a function that returns the cookies of the current request. A string throws. With `createHandler` and zero you need no call at all. On a custom server use `runWithRequestContext(fn, { request })`, or an accessor as above.
:::

`HttpOnly` cookies are readable on the server but not in the browser, so reading one in a component makes the server HTML and the hydrating client disagree. Read them in a loader or middleware instead.

### `useIndexedDB()` — large data

For data that exceeds the ~5MB `localStorage` budget (offline drafts, cached datasets, structured blobs). Writes are debounced; the value hydrates **asynchronously**.

```tsx
import { useIndexedDB } from '@pyreon/storage'

const draft = useIndexedDB('article-draft', { title: '', body: '' })

// Signal updates immediately; the IDB write is debounced (default 100ms).
draft.set({ title: 'My Post', body: '...10KB of content...' })
```

#### IndexedDB options

`IndexedDBOptions<T>` extends `StorageOptions<T>` (so `serialize` / `deserialize` / `onError` apply) plus:

| Option       | Type     | Default            | Description                          |
| ------------ | -------- | ------------------ | ------------------------------------ |
| `dbName`     | `string` | `'pyreon-storage'` | IndexedDB database name.             |
| `storeName`  | `string` | `'kv'`             | Object store name within the DB.     |
| `debounceMs` | `number` | `100`              | Debounce window for the async write. |

Note `useIndexedDB` uses its own `debounceMs` option (not `writeDebounceMs`) — IDB writes are always async-debounced.

:::warning[The first render sees the DEFAULT, not the persisted value]
IndexedDB initialization is asynchronous. The signal starts at `defaultValue` synchronously, then the persisted value flows in on a later tick and updates reactively. `useIndexedDB` returns an `IndexedDBSignal` for exactly this: gate a loading state on `draft.ready()` (reactive — `true` once the initial read settled) or `await draft.whenReady()`, and call `await draft.flush()` before navigating away when the last edit must be on disk (it writes a pending debounced value now).
:::

:::warning[IndexedDB does not sync across tabs]
IDB fires no `storage` event. Two tabs writing the same key will silently overwrite each other (last write wins). If multi-tab consistency matters, coordinate with a `BroadcastChannel` alongside.
:::

:::warning[Per-origin quotas + rapid writes]
IDB has per-origin quotas (browser-dependent, often ~50% of free disk). When the quota is reached, the write fails: the signal keeps the value, the stored value stays as it was, and `onError` gets the error. Pass `onError` when the app has to know. Writes are debounced, so many `.set()` calls in a row make one write, with the last value.
:::

### `useMemoryStorage()` — ephemeral / SSR-safe

An in-memory signal that mimics the storage-hook shape (`.remove()` and all). It is backed by a `Map`, so values are lost on reload — there is no persistence. On the server every request has its own. Use it as an SSR-safe fallback or in environments without `localStorage`/`sessionStorage` (sandboxed iframes, web workers without DOM, some embedded WebViews).

```tsx
import { useMemoryStorage } from '@pyreon/storage'

const temp = useMemoryStorage('draft-id-42', '')
temp.set('typing...') // reactive, but gone on reload
```

It accepts the same `(key, defaultValue, options?)` signature as the other hooks (it is literally `createStorage(memoryBackend)`), so `serialize` / `deserialize` / `onError` work — though for an in-memory store you rarely need them.

:::tip[A plain `signal()` is often simpler]
If you do not need the `StorageSignal` `.remove()` shape or interchangeability with the persistent backends, a plain `signal(defaultValue)` from `@pyreon/reactivity` is lighter. Reach for `useMemoryStorage` specifically when you want the storage-hook shape as an SSR-safe stand-in for a real backend.
:::

### `createStorage()` — custom backends

`createStorage(backend)` returns a hook with the same signature as `useStorage`, backed by any storage you can read synchronously. Use it to add a prefix to every key, to compress large values, or to store through the bridge of a host app.

The backend object implements three methods — **`get` / `set` / `remove`** (not `getItem`/`setItem`/`removeItem`):

```ts
interface StorageBackend {
  /** Read a raw string value. Return null if the key is absent. */
  get(key: string): string | null
  /** Write a raw string value. */
  set(key: string, value: string): void
  /** Remove a key. */
  remove(key: string): void
}
```

For example, two apps on the same origin (`example.com/shop` and `example.com/admin`) share one `localStorage`. A prefix keeps their keys apart:

```ts
import { createStorage } from '@pyreon/storage'

const useAdminStorage = createStorage(
  {
    get: (key) => localStorage.getItem(`admin:${key}`),
    set: (key, value) => localStorage.setItem(`admin:${key}`, value),
    remove: (key) => localStorage.removeItem(`admin:${key}`),
  },
  'admin',
)

const theme = useAdminStorage('theme', 'light')
theme.set('dark') // stored under "admin:theme"
```

The backend receives the **already-serialized string** (`set` is called with `serialize(value)`), and its `get` return is passed to `deserialize`. So your backend deals only in strings — serialization/deserialization stays the hook's job (override it via `serialize`/`deserialize` if needed).

The second argument is a name for the backend. Hooks with the same name share one signal per key, so give every backend its own name. It defaults to `'custom'`.

:::warning[Return `null` from `get`, never `undefined`]
The contract matches `localStorage` / `sessionStorage`: return `null` when a key is absent. `undefined` can be JSON-serialized as the literal string `"undefined"` by some pipelines, corrupting the round-trip.
:::

:::warning[Implement all three methods]
`.remove()` calls `backend.remove`. Omitting any of `get` / `set` / `remove` breaks the corresponding code path. The hook swallows synchronous throws from `get`/`set`/`remove` (graceful degradation — the in-memory signal still updates), but a missing method is a structural error.
:::

:::note[`createStorage` backends are read synchronously]
The `StorageBackend` interface is synchronous (`get` returns `string | null`, not a Promise). The package also exports an `AsyncStorageBackend` *type* (used internally by the IndexedDB layer), but `createStorage` itself takes the synchronous `StorageBackend`. For an async custom backend, model it after `useIndexedDB` rather than wiring a Promise through `createStorage`.
:::

## Serialization

By default values are serialized with `JSON.stringify` and read back with `JSON.parse`. Anything JSON-representable (primitives, plain objects, arrays) round-trips automatically. For non-JSON types, supply `serialize` / `deserialize` (note: **`serialize`/`deserialize`**, not `serialize`/`deserialize`):

```tsx
// Store a Date
const lastVisit = useStorage('last-visit', new Date(), {
  serialize: (d) => d.toISOString(),
  deserialize: (s) => new Date(s),
})

// Store a Set
const favorites = useStorage('favorites', new Set<string>(), {
  serialize: (s) => JSON.stringify([...s]),
  deserialize: (s) => new Set(JSON.parse(s)),
})

// Store a Map
const cache = useStorage('cache', new Map<string, number>(), {
  serialize: (m) => JSON.stringify([...m]),
  deserialize: (s) => new Map(JSON.parse(s)),
})
```

:::warning[Functions and class instances drop silently under JSON]
The default `JSON.stringify` discards functions, `undefined` properties, and the prototype of class instances. If you store a value with non-serializable parts and read it back, those parts are gone — with no error. Provide custom `serialize`/`deserialize` for anything beyond plain JSON data.
:::

### `StorageOptions<T>`

Shared by every hook (and extended by `CookieOptions` / `IndexedDBOptions`):

| Option            | Type                                      | Default          | Description                                                                 |
| ----------------- | ----------------------------------------- | ---------------- | --------------------------------------------------------------------------- |
| `serialize`      | `(value: T) => string`                    | `JSON.stringify` | Serialize a value to a string before persisting.                            |
| `deserialize`    | `(raw: string) => T`                      | `JSON.parse`     | Parse a stored string back to a value.                                      |
| `onError`         | `(error: Error) => T \| undefined`        | —                | Called on a deserialize failure (return a fallback / void) OR a WRITE failure (quota / blocked — return ignored, notification). |
| `version`         | `number`                                  | —                | Persisted-schema version — wraps the value so a later load can `migrate` it. |
| `migrate`         | `(persisted: unknown, fromVersion: number) => T` | —         | Transform a value stored under an older `version` (pre-versioning value is `fromVersion = 0`). |
| `writeDebounceMs` | `number`                                  | `0`              | Coalesce the persist write (localStorage / sessionStorage only).            |

## Versioned migration — `version` + `migrate`

When the shape of a stored value changes between releases, bump `version` and provide `migrate` so users with the old shape on disk upgrade cleanly instead of loading a mismatched object:

```tsx
// v1 shipped { name: string }; v2 splits it into first / last:
const profile = useStorage(
  'profile',
  { first: '', last: '' },
  {
    version: 2,
    migrate: (old, from) => {
      // `from` is the version the value was stored under. A value written
      // BEFORE `version` existed (no envelope) is migrated as `from = 0`.
      if (from < 2 && old && typeof old === 'object' && 'name' in old) {
        const [first = '', last = ''] = String((old as { name: string }).name).split(' ')
        return { first, last }
      }
      return old as { first: string; last: string }
    },
  },
)
```

`version` stores the value inside a small JSON envelope carrying the version. On read, a version mismatch runs `migrate` (its result is used as-is — NOT re-run through `deserialize`). Works on every backend, and the migration is applied on **cross-tab sync** too: a tab holding the old shape upgrades when a newer tab writes.

## Error handling

A corrupt or unparseable stored value will not crash your app. Deserialization is wrapped in a `try/catch`: on failure it falls back to the `defaultValue`, or to whatever `onError` returns. `onError` **also** fires on a WRITE failure (a `setItem` that throws — quota exceeded, blocked storage): the in-memory signal has already updated, so the return value is ignored — it's a notification so you can surface the quota error to the user.

```tsx
const value = useStorage('key', 'fallback', {
  onError: (error) => {
    console.warn('Storage read failed:', error)
    return 'custom-fallback' // or return undefined to use the default
  },
})
```

A failed write does not throw, for example when the storage is full or a custom backend throws: the signal keeps the new value, the stored value stays as it was, and `onError` gets the error. A full storage can still be read. When the browser blocks `localStorage` or `sessionStorage`, the hooks work in memory only.

## Cleanup utilities

Two top-level helpers remove managed keys without holding the signal:

```tsx
import { removeStorage, clearStorage } from '@pyreon/storage'
```

### `removeStorage(key, options?)`

Removes one key and resets its signal to the default. The backend is chosen with `options.type` (default `'local'`):

```tsx
removeStorage('theme') //                       localStorage
removeStorage('wizard-step', { type: 'session' }) // sessionStorage
removeStorage('locale', { type: 'cookie' }) //       cookie
removeStorage('draft', { type: 'indexeddb' }) //     IndexedDB
```

If no hook uses the key, `removeStorage` still deletes the stored value. That works for all four types. For IndexedDB pass `dbName` and `storeName` if you changed them. Both helpers return a promise: `await` it for IndexedDB, the others are done when the call returns.

### `clearStorage(type?)`

Removes **all** keys managed by `@pyreon/storage` for a backend. `type` is positional (default `'local'`). `'all'` means the four below; values of `useMemoryStorage` and `createStorage` stay, use `.remove()` for them:

```tsx
clearStorage() //          all managed localStorage entries
clearStorage('session') // all managed sessionStorage entries
clearStorage('cookie') //  all managed cookies
clearStorage('indexeddb') // all managed IndexedDB entries
clearStorage('all') //     all four
```

:::note["Managed" means registered through a hook]
`clearStorage` only clears keys that were created via a `@pyreon/storage` hook in the current session (it iterates the internal registry). Pre-existing `localStorage` keys your app never touched through these hooks are left alone — use the native `localStorage.clear()` if you need a total wipe.
:::

## SSR & hydration

`@pyreon/storage` is SSR-safe in both string-rendered (`renderToString`) and hydrated apps.

**On the server**, `useStorage`, `useSessionStorage` and `useIndexedDB` have nothing to read, so the signal starts with the `defaultValue` you passed. (`useMemoryStorage` works on the server too, with values of its own for every request.) The rendered HTML shows the default:

```tsx
const theme = useStorage('theme', 'light')
// Server: theme() → 'light' (no localStorage on the server)
// SSR HTML: <strong>light</strong>
```

**`useCookie` is the exception** — on the server it reads the current request's `Cookie` header, so the SSR markup reflects the client's *actual* cookie state (and the page is per-visitor, never ISR-cached).

**In the browser**, `useStorage` and `useSessionStorage` have the stored value from the first read, in the JSX and in your own code. An effect that saves a draft cannot save the default over it. Where the JSX shows the value, the page differs from the HTML of the server. That is expected, and Pyreon does not report it.

So read it in the JSX. A value that you read once in the body and then show is still a hydration mismatch: the page is right in the end, but the development server reports it.

```tsx
const theme = useStorage('theme', 'light')

const label = theme().toUpperCase() // Read once: a mismatch when the page shows it.
const label = () => theme().toUpperCase() // A function: the page reads it.

return <strong>{label()}</strong>
```

A `computed` keeps its value. If something read it before the page did, it is a mismatch too. With a backend of your own (`createStorage`), every difference is reported, because only you know whether the server can read it as well.

**The visitor sees the default until the page is hydrated.** A user with `localStorage.theme = 'dark'` may see a brief `light → dark` flash. For preferences that change rendering critically (theme, language), mirror the choice into a cookie so SSR reads the right value on first paint — no flash:

```tsx
// Companion cookie writes alongside the localStorage signal.
const themeCookie = useCookie('theme', 'light', { maxAge: 60 * 60 * 24 * 365 })
const theme = useStorage('theme', themeCookie())
// SSR reads the request's cookie → renders the right theme on first paint.
// Client hydrates with the matching localStorage value → no flash.
```

Reactive bindings through storage signals ride the compiler's `_bindText` fast path, same as base `signal()` / `computed()` — `<strong>{theme()}</strong>` patches the text node in place when `theme.set(…)` fires; no re-render, no re-mount.

## Cross-tab sync

Only `useStorage` (localStorage) syncs across tabs. The package attaches a single window `storage` listener (refcounted, detached when the last `useStorage` consumer is disposed); when another tab writes a managed key, the listener deserializes the new value and `.set`s the local signal — propagating into every effect, computed, and bound DOM node in this tab automatically.

```tsx
const cart = useStorage('cart', [] as Item[])
// Tab A: cart.set([...cart(), item])
// Tab B: cart() updates instantly — no polling, no manual wiring.
```

The other backends do **not** notify across tabs: `sessionStorage` is per-tab by spec, and cookies / IndexedDB fire no cross-tab event. If you need multi-tab consistency on those, coordinate with a `BroadcastChannel` yourself.

## Sign-out

A stored value belongs to the signed-in user. `resetScope('user')` (from `@pyreon/reactivity`) deletes it from its backend and sets the signal back to its default. That includes a key an earlier page wrote and nothing on the page of the sign-out uses: the package keeps a note per key in web storage, `pyreon:user-data:…`, and the reset goes by those.

What every user of the browser shares, you mark:

```ts
// @check
import { useStorage } from '@pyreon/storage'

const theme = useStorage('theme', 'light', { perUser: false })
```

The option works for every backend. A signal made in a component or in a store ends with its user: the next call of the hook makes a new one, and a late write to the old one is dropped. One you keep at module level (`export const cart = useStorage('cart', [])`) goes on for the next user, back at its default. A write to it after an `await` can then be the last user's answer, so give that request `resetSignal()`.

When web storage has no room for the note, the value is not stored either, and `onError` gets the error. A cookie the server sets as `HttpOnly` is the server's to delete. See [Signing out](/docs/guides/signing-out).

## Real-world patterns

### Persisted theme with no SSR flash

```tsx
// Cookie is the source of truth for SSR; localStorage mirrors it for fast client reads.
const themeCookie = useCookie('theme', 'light', { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
const theme = useStorage('theme', themeCookie())

function setTheme(next: 'light' | 'dark') {
  theme.set(next) // localStorage + cross-tab
  themeCookie.set(next) // cookie for next SSR
}
```

### Draft persisted on every keystroke

```tsx
function PostEditor() {
  // Reactive immediately; localStorage write debounced 500ms; flushed on tab close.
  const draft = useStorage('post-draft', '', { writeDebounceMs: 500 })
  return <textarea value={draft()} onInput={(e) => draft.set(e.currentTarget.value)} />
}
```

## Secrets and sign-in tokens

Do not keep an API key, a password or a sign-in token in browser storage. Every script on the page can read it, including one that comes with a dependency. Encrypting the value first does not help, because the page then holds the key as well.

Use these instead:

- **Sign-in on the web:** let your server set an `HttpOnly` cookie. The browser sends it with every request to your server, and no script can read it. The [authentication store](/docs/store#authentication-store) shows the client side.
- **API keys:** keep them on your server and call the other service from there.
- **iOS and Android:** [`useSecureStorage`](/docs/hooks#usesecurestorage) keeps a secret in the Keychain on iOS, and in encrypted storage with a key from the Keystore on Android. In a browser it keeps the value in memory until the page is reloaded.

## Multiplatform

On iOS and Android (PMTC), the `useStorage` family lowers to the native storage runtimes — `@PyreonAppStorage` (Swift) and `rememberPyreonStorage` (Kotlin) — with persistence device-proven on both platforms.

A value can be `null`, with any default:

```tsx
const user = useStorage<string | null>('user', null)
const draft = useStorage<string | null>('draft', 'Dear …')
```

The web, iOS and Android follow the same rule:

- Nothing is stored under the key: the value is the default.
- `null` is stored, for example by `draft.set(null)`: the value is `null`, also after a restart. It is not the default.

On iOS a text, a number, a boolean or a string union that can be `null` uses `@PyreonNullableStorage`, because SwiftUI's own `@AppStorage` takes no default for an optional value.

## API Reference

### Hooks

| Export                                     | Signature                                                                       | Returns            |
| ------------------------------------------ | ------------------------------------------------------------------------------- | ------------------ |
| `useStorage(key, default, options?)`       | `<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>`     | localStorage signal, cross-tab synced |
| `useSessionStorage(key, default, options?)`| `<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>`     | sessionStorage signal, per-tab |
| `useCookie(key, default, options?)`        | `<T>(key: string, defaultValue: T, options?: CookieOptions<T>) => StorageSignal<T>`      | cookie signal, SSR-readable |
| `useIndexedDB(key, default, options?)`     | `<T>(key: string, defaultValue: T, options?: IndexedDBOptions<T>) => IndexedDBSignal<T>` | IndexedDB signal, async-hydrated |
| `useMemoryStorage(key, default, options?)` | `<T>(key: string, defaultValue: T, options?: StorageOptions<T>) => StorageSignal<T>`     | in-memory signal, ephemeral |

### Factory & SSR

| Export                            | Signature                                                                                                  | Description                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `createStorage(backend, name?)`   | `(backend: StorageBackend, backendName?: string) => <T>(key, default, options?) => StorageSignal<T>`        | Build a custom-backend hook with the `useStorage` shape. |
| `setCookieSource(accessor)`       | `(source: (() => string \| null \| undefined) \| null) => void`                                            | Custom hosts: an accessor returning the CURRENT request's `Cookie` header. |

### Utilities

| Export                         | Signature                                                                          | Description                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `removeStorage(key, options?)` | `(key: string, options?: { type?: 'local' \| 'session' \| 'cookie' \| 'indexeddb'; dbName?: string; storeName?: string }) => Promise<void>` | Remove one key (default backend `'local'`) + reset its signal.    |
| `clearStorage(type?)`          | `(type?: 'local' \| 'session' \| 'cookie' \| 'indexeddb' \| 'all') => Promise<void>`        | Remove all managed keys for a backend (default `'local'`).        |

### `StorageSignal<T>` instance

| Member            | Returns      | Description                                                  |
| ----------------- | ------------ | ------------------------------------------------------------ |
| `signal()`        | `T`          | Read the value (reactive in effects / computeds / JSX).      |
| `signal.set(v)`   | `void`       | Write the value to the signal + persist to the backend.      |
| `signal.update(fn)` | `void`     | Functional write — `set(fn(peek()))` + persist.              |
| `signal.peek()`   | `T`          | Read **without** subscribing.                                |
| `signal.subscribe(fn)` | `() => void` | Subscribe to changes; returns an unsubscribe.          |
| `signal.direct(fn)` | `() => void` | Low-level direct subscription channel.                     |
| `signal.remove()` | `void`       | Delete from storage and reset the signal to its default. The binding stays live. |

### Types

| Type                  | Shape                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `StorageSignal<T>`    | `Signal<T>` extended with `remove(): void`.                                                 |
| `StorageOptions<T>`   | `{ serialize?, deserialize?, onError?, version?, migrate?, writeDebounceMs? }`.            |
| `IndexedDBSignal<T>`  | `StorageSignal<T>` + `{ ready(): boolean; whenReady(): Promise<void>; flush(): Promise<void> }`. |
| `CookieOptions<T>`    | `StorageOptions<T>` + `{ maxAge?, expires?, path?, domain?, secure?, sameSite? }`.          |
| `IndexedDBOptions<T>` | `StorageOptions<T>` + `{ dbName?, storeName?, debounceMs? }`.                                |
| `StorageBackend`      | `{ get(key): string \| null; set(key, value): void; remove(key): void }` (synchronous).    |
| `AsyncStorageBackend` | `{ get(key): Promise<string \| null>; set(key, value): Promise<void>; remove(key): Promise<void> }`. |

<BenchCallout id="storage" />

<ComingFrom id="storage" />

<InlineSell id="store" />

<CrossSell id="storage" />

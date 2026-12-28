---
title: "Persisting client state: localStorage, cookies or IndexedDB, and what changes under SSR"
description: "Choose where browser state lives (localStorage, sessionStorage, cookies, IndexedDB) and avoid SSR first-paint jumps, async-read data loss and quota errors."
date: 2027-01-12
slug: persisting-client-state-localstorage-cookies-indexeddb
tags: [javascript, ssr, storage, webdev]
cover: /blog/covers/persisting-client-state-localstorage-cookies-indexeddb.png
---

Pick the storage by two questions: does the server need the value to render the first paint correctly, and how big is it? If the server needs it (a layout preference, a collapsed sidebar), use a cookie, because cookies are the only browser storage sent with the request. If it is small and only the client needs it, use `localStorage` (shared across tabs) or `sessionStorage` (this tab only). If it is large or structured (offline drafts, cached records), use IndexedDB, and treat its first read as asynchronous. Never put authentication tokens in any storage that JavaScript can read. This post shows each choice with `@pyreon/storage`, where every stored value is a signal, plus the three failure modes that appear once SSR, multiple tabs and full disks are involved.

## Which storage for which value?

| Value | Storage | Why |
| --- | --- | --- |
| Changes what the server renders (layout, sidebar, units) | Cookie | Sent with every request; the server can render the right state. |
| Small client-only preference (density, last tab) | `localStorage` | Survives reloads, syncs across tabs. |
| Per-visit state (wizard step, unsent form) | `sessionStorage` | Gone when the tab closes; not shared between tabs. |
| Large or structured data (offline notes, cached lists) | IndexedDB | Large quota; asynchronous API. |
| Session or auth token | An `HttpOnly` cookie set by the server | Unreadable by scripts, so an XSS bug cannot copy it. |
| Anything you must not lose | Your server | Browsers clear storage, and private windows discard it. |

Size matters for cookies most: each one is sent with every request to its path, and browsers cap a cookie at about 4 KB.

## One component, four kinds of storage

```tsx
import { Show } from '@pyreon/core'
import { useCookie, useIndexedDB, useSessionStorage, useStorage } from '@pyreon/storage'

type Density = 'compact' | 'comfortable'
type Sidebar = 'open' | 'closed'
type Note = { id: string; text: string; savedAt: number }

export function Workspace() {
  // Affects the first paint: a cookie, so the server can read it.
  const sidebar = useCookie('sidebar', 'open' as Sidebar, {
    maxAge: 60 * 60 * 24 * 365, // seconds, not milliseconds
    sameSite: 'lax',
    perUser: false, // belongs to the browser, so it stays after a sign-out
    serialize: (v) => v,
    deserialize: (s) => (s === 'closed' ? 'closed' : 'open'),
  })

  // Client-only, synced across tabs. Version 2 renamed the values.
  const density = useStorage('density', 'comfortable' as Density, {
    version: 2,
    migrate: (old) => (old === 'small' ? 'compact' : 'comfortable'),
    perUser: false,
  })

  // Per tab; written at most every 300 ms while typing, flushed on tab close.
  const draft = useSessionStorage('note-draft', '', { writeDebounceMs: 300 })

  // Large data; the first read is asynchronous.
  const notes = useIndexedDB('notes', [] as Note[], {
    onError: () => {
      console.warn('Could not save notes on this device')
      return undefined
    },
  })

  const save = () => {
    const text = draft().trim()
    if (!text || !notes.ready()) return
    notes.update((list) => [...list, { id: crypto.randomUUID(), text, savedAt: Date.now() }])
    draft.set('')
  }

  return (
    <div class={`workspace density-${density()}`} data-sidebar={sidebar()}>
      <button
        type="button"
        aria-expanded={sidebar() === 'open'}
        onClick={() => sidebar.set(sidebar() === 'open' ? 'closed' : 'open')}
      >
        Sidebar
      </button>
      <label>
        Density
        <select value={density()} onChange={(e) => density.set(e.currentTarget.value as Density)}>
          <option value="comfortable">Comfortable</option>
          <option value="compact">Compact</option>
        </select>
      </label>
      <textarea aria-label="Note" value={draft()} onInput={(e) => draft.set(e.currentTarget.value)} />
      <button type="button" onClick={save} disabled={!notes.ready()}>
        Save note
      </button>
      <Show when={() => notes.ready()} fallback={<p>Loading saved notes…</p>}>
        <p>{notes().length} saved notes</p>
      </Show>
    </div>
  )
}
```

Each hook returns a signal: read it by calling (`density()`), write it with `.set()` or `.update()`, and the backend persists the write. `.remove()` deletes the stored value and resets to the default. Two components asking for the same key get the same signal, so a header and a settings page never disagree.

## What changes under SSR?

On the server there is no `localStorage`, `sessionStorage` or IndexedDB. Those hooks render their **default value**, and the browser swaps in the stored value after hydration. For a density class, a brief change is acceptable. For layout, it is a visible jump: the server renders an open sidebar, the client reads "closed" and collapses it.

Cookies are the fix. Under `@pyreon/server`'s `createHandler` and `@pyreon/zero` they need no server setup: on the server, `useCookie` reads the `Cookie` header of the request being rendered, from the request's async context, so concurrent requests each read their own. A server entry that renders with `renderToString` directly passes the request to the render's context:

```tsx
// entry-server.tsx
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { App } from './App'

export function render(request: Request): Promise<string> {
  return runWithRequestContext(() => renderToString(<App />), { request })
}
```

Without a current request, `useCookie` renders its default on the server and you are back to the post-hydration jump. A page that reads a cookie on the server depends on the visitor, so it is never stored by ISR or a shared cache: keep cookie-driven rendering to pages that are per-visitor anyway.

Two smaller SSR rules: a value that only exists in `localStorage` can never be in server HTML, so do not try to "fix" the jump by reading it earlier; and if a preference needs to be both fast on the client and right on the server, keep it in a cookie and skip the `localStorage` copy.

## Why can an IndexedDB write lose data?

IndexedDB reads are asynchronous. `useIndexedDB` starts at the default (`[]` above) and fills in the stored value a moment later; `ready()` turns true when that first read has settled. If the user writes before then, the library keeps the user's write and ignores the late read, so typed text is never overwritten by older data. For a read-modify-write such as appending a note, that rule means the append ran against `[]`: the stored list is replaced by a list with one note. That is why `save` checks `notes.ready()` and the button is disabled until then. Use `await notes.whenReady()` in non-UI code, and `await notes.flush()` when the latest write must be on disk before you navigate away.

## What happens when storage is full or blocked?

`localStorage.setItem` throws when the origin's quota is full, and browsers can block storage entirely (strict privacy settings, some embedded views). `@pyreon/storage` catches these: the signal keeps the new value, so the UI stays consistent, and `onError` is called so you can tell the user their change will not survive a reload. Without `onError`, a failed write is silent. A corrupt stored value is handled the same way on read: it falls back to the default (or what `onError` returns) instead of throwing during render.

## How do you change the shape of stored data?

Users keep old values on disk across your releases. Version the value: with `version: 2`, a value stored under an older version, or before you added versioning (`fromVersion` 0), runs through `migrate` on read, and in the example the old `'small'` becomes `'compact'`. Without it, a renamed field loads as `undefined` and the code that expected the new shape breaks for returning users only, which is the hardest kind of bug to reproduce locally.

## Do changes sync across tabs?

Only `localStorage` does: the browser fires a `storage` event in other tabs, and `useStorage` applies it to the signal there, so every bound element updates. `sessionStorage` is per tab by definition, and `useCookie` and `useIndexedDB` do not sync between tabs. If two tabs edit the same IndexedDB key, the last write wins silently; coordinate with a `BroadcastChannel` if that matters.

## What happens to stored values at a sign-out?

The next person at the same browser should not find the last one's draft. Since 0.60 a stored value belongs to the signed-in user: `resetScope('user')` from `@pyreon/reactivity` deletes it and sets the signal back to its default. An app with `@pyreon/zero` sessions does not have to call it, because the end of the session does.

A setting that everyone at this browser shares gets `perUser: false`, like the sidebar and the density above. The draft and the notes have no such option, so they go. The [signing-out guide](https://pyreon.dev/docs/guides/signing-out) has the order of the steps and what else is cleared.

## Common mistakes and their symptoms

| Mistake | Symptom |
| --- | --- |
| A layout preference in `localStorage` with SSR | The page renders one layout, then jumps after hydration. |
| A cookie value kept in your own module variable per request | Rare pages rendered with another visitor's cookie values. |
| Appending to an IndexedDB list before `ready()` | Previously saved items disappear. |
| `maxAge: 86_400_000` meant as one day in milliseconds | A cookie that lives for about 2.7 years (the value is in seconds). |
| No `onError` | Settings silently reset after reload when storage is full or blocked. |
| Renaming a stored field without `version` | Returning users see broken defaults; new users are fine. |
| Auth token in `localStorage` | Any XSS bug can read and send it. |
| `sameSite: 'none'` with `secure: false` | Browsers reject the cookie. Leave `secure` out: `useCookie` sets it for `sameSite: 'none'` and on https pages. |
| Expecting `sessionStorage` to sync tabs | Two tabs show different values. |
| A theme or layout setting without `perUser: false` | It is back at its default after every sign-out. |

## Checklist

- [ ] Values that change server-rendered output live in cookies, with a per-request cookie source.
- [ ] Small client-only values use `localStorage`; per-visit values use `sessionStorage`.
- [ ] Large data uses IndexedDB, and read-modify-write waits for `ready()`.
- [ ] Keystroke-rate writes use `writeDebounceMs`.
- [ ] Every stored shape has a `version` and a `migrate` once it changes.
- [ ] `onError` tells the user when a write did not persist.
- [ ] Settings that everyone at the browser shares have `perUser: false`; everything else goes at a sign-out.
- [ ] No tokens in script-readable storage; the server sets an `HttpOnly` cookie.
- [ ] Cookie `maxAge` is in seconds; `sameSite: 'none'` is never combined with `secure: false`.

Custom backends, `removeStorage` / `clearStorage` and every option are on the [storage docs page](https://pyreon.dev/docs/storage). Start a project with it: `npm create @pyreon/zero@latest`.

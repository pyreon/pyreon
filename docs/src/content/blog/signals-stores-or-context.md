---
title: "Signals, stores or context: where should this piece of state live?"
description: "When state belongs in a component signal, context or a global store, in any signals framework, plus three placement bugs that only appear in production."
date: 2026-12-23
slug: signals-stores-or-context
tags: [javascript, state-management, signals, ssr]
cover: /blog/covers/signals-stores-or-context.png
---

Put state in the narrowest place that every reader of it can reach. One component reads it: a signal inside that component. One part of the tree reads it, and each copy of that part needs its own value: context. The whole app reads it, and there is one value per user: a store. Data that belongs to the server goes in a query cache, and state a user should be able to share goes in the URL.

The rule holds in React, Vue, Solid, Svelte and Pyreon alike. Below: the rule with its reasons, then three placement bugs that only show up in production, with their symptoms and fixes.

## The decision table

| Who reads it | How many copies | Put it in | Pyreon | Elsewhere |
| --- | --- | --- | --- | --- |
| One component | One per component instance | Local signal | `signal()` in the component body | `useState`, `ref`, `createSignal`, `$state` |
| A subtree | One per subtree instance (each form, each panel) | Context | `createReactiveContext` + `provide` | React context, `provide`/`inject`, `setContext` |
| The whole app | One per user session | Store | `defineStore` from `@pyreon/store` | Zustand or Redux, Pinia, a Solid store, a Svelte store |
| The server owns it | One per cache key | Query cache | `@pyreon/query` | TanStack Query, SWR |
| The user should be able to share or bookmark it | One per URL | The URL | `@pyreon/url-state`, router search params | the router's search params |

Two questions settle most cases. Would two copies of this component ever need different values? Then it is not a store. Would a reload or a shared link be wrong without it? Then it belongs in the URL, not in memory.

Start local: a `signal()` created in a component body lives as long as that component. Moving it up into context or a store later is a small refactor. Moving global state back down, once twenty components import the store, is a large one.

## Bug 1: a module-level signal on a server is shared by every visitor

The shortcut everyone takes is a signal at the top of a module:

```ts
// state/user.ts
import { signal } from '@pyreon/reactivity'

export const currentUser = signal<{ id: string; name: string } | null>(null)
```

In a browser this is fine. On a server it is one value for the whole process: a module is evaluated once and every request is rendered from it, so the user one request writes is the user the next request reads. Vue's SSR guide calls this cross-request state pollution, and a Solid signal, Svelte store or Zustand store at module scope behaves the same way.

**Symptom:** under load, a page now and then renders with another visitor's name or cart. It never happens on your laptop, because locally you are the only visitor.

**Fix:** anything per user must not live in module scope on a server. In Pyreon, a store defined with `defineStore` is the safe home: during a server render each request gets its own store registry, so two concurrent renders never see each other's stores. An API route or a middleware served by `createHandler` or Zero gets a request scope of its own too, but not the page's: to hand data from middleware to the page, use `ctx.locals`, not a store. Code that runs outside every request, such as startup code, shares one registry, so do not keep per-user state there. We wrote up the same class of bug for query caches in [One visitor's data must never reach another](https://pyreon.dev/blog/one-visitors-data-must-never-reach-another).

## Stores: app-wide state with one value per user

A store is a singleton per id: the setup function runs once, and every component that calls the hook gets the same signals. It survives route changes, which is the point for a cart or a signed-in user:

```tsx
import { For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

export interface CartLine {
  id: string
  name: string
  price: number
  qty: number
}

export const useCart = defineStore('cart', () => {
  const lines = signal<CartLine[]>([])
  const count = computed(() => lines().reduce((n, l) => n + l.qty, 0))
  const total = computed(() => lines().reduce((sum, l) => sum + l.price * l.qty, 0))

  const add = (item: Omit<CartLine, 'qty'>) =>
    lines.update((ls) =>
      ls.some((l) => l.id === item.id)
        ? ls.map((l) => (l.id === item.id ? { ...l, qty: l.qty + 1 } : l))
        : [...ls, { ...item, qty: 1 }],
    )
  const remove = (id: string) => lines.update((ls) => ls.filter((l) => l.id !== id))

  return { lines, count, total, add, remove }
})

export function CartBadge() {
  const { store } = useCart()
  return <span class="badge">{store.count()}</span>
}

export function CartList() {
  const { store } = useCart()
  const qtyOf = (id: string) => store.lines().find((l) => l.id === id)?.qty ?? 0
  return (
    <ul>
      <For each={store.lines()} by={(l) => l.id}>
        {(l) => (
          <li>
            {l.name} × {qtyOf(l.id)}
            <button onClick={() => store.remove(l.id)}>Remove</button>
          </li>
        )}
      </For>
      <li>Total: {store.total()}</li>
    </ul>
  )
}
```

Note `qtyOf(l.id)`. A keyed list keeps a row for as long as its key exists, so a row that read `l.qty` from the item it mounted with would show the first quantity forever after `add` replaced that item. Reading the live value by key keeps the row current. Pyreon's MCP `validate` tool flags the stale form as `for-stale-item-field`.

A store does not reset when the component that used it unmounts. That is right for a cart and wrong for a form draft: leave the page, come back, and the old half-typed draft is still there. If the state should die with a screen, it is local state or context, not a store.

## Bug 2: the token that ended up in the page source

To hydrate without a flash of default values, a server-rendered app sends the client the state it rendered with. Pyreon writes every store a render touched into the page, in string and streamed rendering alike; Nuxt does the same with Pinia's state. So a store holding a session token or per-user server data puts that value in the HTML.

**Symptom:** view-source shows the secret inside an inline script, and so does every cache that stored the page.

**Fix:** keep secrets out of stores the server renders, or opt the store out of the hand-over:

```ts
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

export const useAuthToken = defineStore('auth-token', () => ({ token: signal('') }), { ssr: false })
```

An `ssr: false` store is never serialized, and on the client it ignores any server snapshot and starts from its own setup values. Do not put anything the server renders into the HTML in such a store: the client would start from a different value and the first render would not match.

## Bug 3: context that never updates

Context is for state a subtree shares that differs between copies of that subtree: the density of one table, the active tab of one tab group. A store would make every table share one density. Here is the shape that goes wrong:

```tsx
import { createContext, provide } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

type Density = 'compact' | 'comfortable'
const DensityCtx = createContext<Density>('comfortable')

export function Panel(props: { density: Density; children: VNodeChild }) {
  provide(DensityCtx, props.density) // read once, when Panel runs
  return <section>{props.children}</section>
}
```

`Panel` runs once, so `props.density` is read once, and every consumer receives that first value.

**Symptom:** the parent's toggle changes the prop, and the rows inside the panel keep their old density. No error, no warning.

**Fix:** provide an accessor, and read it where the value is used:

```tsx
import { createReactiveContext, provide, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

type Density = 'compact' | 'comfortable'
const DensityCtx = createReactiveContext<Density>('comfortable')

export function Panel(props: { density: Density; children: VNodeChild }) {
  provide(DensityCtx, () => props.density)
  return <section>{props.children}</section>
}

export function Row(props: { label: string }) {
  const density = useContext(DensityCtx) // () => Density
  return <div class={() => `row row-${density()}`}>{props.label}</div>
}

export function Settings() {
  const density = signal<Density>('comfortable')
  return (
    <>
      <button onClick={() => density.update((d) => (d === 'compact' ? 'comfortable' : 'compact'))}>
        Toggle density
      </button>
      <Panel density={density()}>
        <Row label="Name" />
        <Row label="Email" />
      </Panel>
    </>
  )
}
```

`createReactiveContext` types the consumer's value as `() => T`, so a consumer cannot forget to call it. Use plain `createContext` only for values that never change after the provider runs, such as a form instance or an API client.

The same trap exists elsewhere: Vue's `provide` with a plain value instead of a `ref` or `computed`, and Svelte's `setContext` with a plain value instead of a `$state` object or a store, both hand consumers a snapshot.

## Checklist

- [ ] Every signal starts local; it moves up only when a second component needs it.
- [ ] Nothing per user lives in module scope in code that runs on a server.
- [ ] State that should reset when a screen closes is local or in context, not in a store.
- [ ] No store that a server render touches holds a token, key or server-only data; those stores use `ssr: false`.
- [ ] Context that can change is provided as an accessor (`createReactiveContext`).
- [ ] Data the server owns is in a query cache, not copied into a store.
- [ ] State a user would share or bookmark is in the URL.

The APIs are on the [store](https://pyreon.dev/docs/store), [core context](https://pyreon.dev/docs/core) and [reactivity](https://pyreon.dev/docs/reactivity) docs pages. To try the rule in a project with stores and server rendering already wired: `npm create @pyreon/zero@latest`.

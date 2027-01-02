---
title: Coming from Solid
description: The same model with a few different shapes. Signals are one value instead of a pair, stores change in place, and lists have a key.
---

You know this model already: components run once, signals know who reads them, and JSX becomes real elements with small updates. What you need to learn are a few different shapes.

:::note{title="Which Solid"}
The Solid side of this page is Solid 1.x, which [`@pyreon/solid-compat`](/docs/solid-compat) follows. Solid 2.0 no longer has `createSelector`, `batch`, `onMount` and `<Index>`; the Pyreon side stays the same.
:::

## A component, before and after

```tsx
// Solid
import { createMemo, createSignal } from 'solid-js'

export function Counter() {
  const [count, setCount] = createSignal(0)
  const doubled = createMemo(() => count() * 2)

  return (
    <button onClick={() => setCount((n) => n + 1)}>
      {count()} / {doubled()}
    </button>
  )
}
```

```tsx
// Pyreon
import { computed, signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)
  const doubled = computed(() => count() * 2)

  return (
    <button onClick={() => count.update((n) => n + 1)}>
      {count()} / {doubled()}
    </button>
  )
}
```

To try it in a new app:

```bash
npm create @pyreon/zero@latest my-app
```

## Reactivity

All of these come from `@pyreon/reactivity`.

| Solid | Pyreon | |
| --- | --- | --- |
| `const [count, setCount] = createSignal(0)` | `const count = signal(0)` | `count()` reads, `count.set(1)` and `count.update((n) => n + 1)` write. |
| `createMemo(fn)` | `computed(fn)` | It runs when somebody reads it, not when it is created. |
| `createEffect(fn)` | `effect(fn)` | It runs at once, before the elements are on the page, and also during server rendering. Put work with the elements or the browser into `onMount`. |
| `createEffect(on(source, fn))` | `watch(source, fn)` | The function gets the new and the old value. |
| `const [user, setUser] = createStore({ … })` | `const user = createStore({ … })` | One object. Change it in place: `user.name = 'Grace'`. |
| `createResource` | `createResource` | For a cache and retries, use [`@pyreon/query`](/docs/query). |
| `batch`, `untrack`, `onCleanup`, `createSelector` | the same names | |

:::note{title="A field of a store in JSX"}
JSX follows what is called: `{count()}`. A field of a store is not a call, so write a function: `{() => user.name}`. In Solid, `{user.name}` was enough.
:::

## Components and JSX

These come from `@pyreon/core`.

| Solid | Pyreon | |
| --- | --- | --- |
| `onMount` | `onMount` | It may return its cleanup. |
| `<Theme.Provider value={…}>` | `provide(Theme, value)` | Call it in the body of a component. |
| `useContext` | `useContext` | For a value that changes, make the context with `createReactiveContext`: `useContext` then returns a function. |
| `splitProps`, `mergeProps` | the same names | As in Solid, do not take `props` apart. |
| `<Show>`, `<Switch>`, `<Match>` | the same names | |
| `<For each={rows()}>` | `<For each={rows()} by={(row) => row.id}>` | See below. |
| `<Index>` | `<For>` with a key | |
| `<Suspense>`, `<ErrorBoundary>`, `<Portal>`, `<Dynamic>`, `lazy` | the same names | |
| `classList={{ active: on() }}` | `class={{ active: on() }}` | |
| `use:focus` | `ref={(el) => …}` | |

## Lists have a key

Solid's `<For>` recognises a row by the object itself. Pyreon's asks you for a key, in `by`:

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const rows = signal([
  { id: 1, label: 'One' },
  { id: 2, label: 'Two' },
])

export const List = () => (
  <ul>
    <For each={rows()} by={(row) => row.id}>
      {(row) => <li>{row.label}</li>}
    </For>
  </ul>
)
```

A new object with the same `id` is the same row, so its element stays, and what it shows stays too. If a part of a row changes while the row is on the page, make that part a signal and read it: `{row.label()}`.

## Libraries

| You use | Here |
| --- | --- |
| SolidStart | [`@pyreon/zero`](/docs/zero): pages from files, server rendering, static pages, API routes, server actions |
| Solid Router | [`@pyreon/router`](/docs/router): included in Zero |
| TanStack Query | [`@pyreon/query`](/docs/query) |
| Modular Forms, Felte | [`@pyreon/form`](/docs/form) |
| Solid Primitives | [`@pyreon/hooks`](/docs/hooks) |
| Kobalte | [Styling and theming](/docs/guides/styling-theming) and [`@pyreon/a11y`](/docs/a11y) |
| Solid Testing Library | `@pyreon/testing`, see [Testing](/docs/guides/testing) |

## Moving code over

[`@pyreon/solid-compat`](/docs/solid-compat) runs code that imports from `solid-js`. A component there runs once and what it shows follows its signals, as in Solid, so components keep their code. The page of the layer lists [what is different](/docs/solid-compat#key-differences-from-solidjs), above all that JSX is no DOM element there. Because the model is the same, changing a component to Pyreon's own API by hand is usually quick, and you can do it one component at a time.

## Next

- [Quick start](/docs/getting-started): a first app
- [Reactivity rules](/docs/reactivity-rules): what follows a signal
- [Solid compat](/docs/solid-compat): what is supported

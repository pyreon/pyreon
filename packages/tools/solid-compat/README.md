# @pyreon/solid-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

SolidJS-compatible API shim — write Solid-style code that runs on Pyreon's reactive engine.

`@pyreon/solid-compat` provides the SolidJS surface (`createSignal`, `createEffect`, `createMemo`, `createComputed`, `createRenderEffect`, `createResource`, `createSelector`, `createRoot`, `createStore`, `createContext`/`useContext`, `mergeProps`, `splitProps`, `untrack`, `batch`, lifecycle hooks `onMount` / `onCleanup`, control-flow components `<For>` / `<Show>` / `<Switch>` / `<Match>` / `<Index>` / `<Dynamic>` / `<Portal>` / `<ErrorBoundary>` / `<Suspense>`, transitions, observables, `reconcile` / `unwrap` / `produce`) all on Pyreon's reactive engine. The signal/effect API names map closely to Solid's, but **the update model is coarser**: a Solid `createSignal` setter bumps an internal version signal that re-runs the whole component body (inside `runUntracked`), not just the exact DOM node Solid's compiler would update. Output stays correct, but reactivity is per-component re-run, not Solid's fine-grained per-node. Some SolidJS APIs are not implemented — see [Not supported](#not-supported).

## Install

```bash
bun add @pyreon/solid-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -D vite @pyreon/vite-plugin
```

## Quick start

**1. Turn the layer on** in the Vite config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'solid' })] })
```

The option points every import from `solid-js`, `solid-js/web` and `solid-js/store` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the page keeps showing the first value.

**2. Keep your code.** The imports stay as they are:

```tsx
import { createEffect, createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'

function Counter() {
  const [count, setCount] = createSignal(0)

  createEffect(() => {
    document.title = `Count: ${count()}`
  })

  return (
    <div>
      <button onClick={() => setCount((previous) => previous + 1)}>Clicked {count()} times</button>
      <Show when={count() > 5}>
        <p>That is a lot.</p>
      </Show>
    </div>
  )
}

render(() => <Counter />, document.getElementById('app')!)
```

You can also import from `@pyreon/solid-compat` directly, which is the same code. **With TypeScript**, set `"jsxImportSource": "@pyreon/solid-compat"` in `tsconfig.json`, and add a `src/compat.d.ts` that gives the imports of `solid-js` the types of this package: see [Compat layers](https://pyreon.dev/docs/typescript#compat-layers).

A few Solid forms need a small change. The most common one is a signal made outside a component, which you read in a function: `{() => count()}`. The docs have [the whole table](https://pyreon.dev/docs/solid-compat#what-to-change).

## Subpath exports

| Subpath                                | Surface                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/solid-compat`                 | Full Solid surface — see API table below                                                       |
| `@pyreon/solid-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/solid-compat/jsx-dev-runtime` | Dev variant — same runtime                                                                     |

## API surface

| Category         | Exports                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Signals          | `createSignal`, `createMemo`, `createEffect`, `createComputed` (alias), `createRenderEffect`, `createRoot`, `on`, `batch`, `untrack`, `getListener`, `equalFn` |
| Lifecycle        | `onMount`, `onCleanup`                                                                         |
| Props            | `mergeProps`, `splitProps`, `children`                                                         |
| Context          | `createContext`, `useContext`                                                                  |
| Owner            | `getOwner`, `runWithOwner`                                                                     |
| Resources        | `createResource` (with `loading` / `error` / `latest` / `state`)                              |
| Stores           | `createStore`, `reconcile`, `unwrap`, `produce`                                                |
| Transitions      | `startTransition`, `useTransition`                                                             |
| Selectors        | `createSelector`                                                                               |
| Iteration        | `<For>`, `<Index>`, `mapArray`, `indexArray`                                                   |
| Control flow     | `<Show>`, `<Switch>`, `<Match>`, `<Dynamic>`, `createDynamic`, `createComponent`, `<Portal>`, `<ErrorBoundary>`, `<Suspense>` |
| Observables      | `observable`, `from`                                                                           |
| Misc             | `lazy`, `createDeferred`, `createReaction`, `catchError`, `createUniqueId`, `DEV`              |
| Render           | `render(code, element)`, `hydrate(code, element)`                                              |

## `createResource` state

`resource.state` mirrors real SolidJS and is one of five values, derived reactively from the resource's loading/error/value signals:

| State          | Meaning                                                       |
| -------------- | ------------------------------------------------------------ |
| `'unresolved'` | No value yet AND not loading (initial, before the first fetch) |
| `'pending'`    | Loading AND no resolved value yet (first load)               |
| `'ready'`      | Has a resolved value, not loading                            |
| `'refreshing'` | Loading BUT a previous resolved value exists                 |
| `'errored'`    | The fetch rejected                                           |

```tsx
const [data] = createResource(() => fetch('/api/x').then((r) => r.json()))
data.state // 'pending' → 'ready'
data.loading // boolean
data.error // Error | undefined
data.latest // last resolved value (kept during a refresh)
```

There is no `.pending` property — it is not a real Solid `Resource` field. Use `.state === 'pending'` (or `.loading`) instead.

## Transitions

A resource that asks again inside `startTransition` or `useTransition` keeps its content on the page: `<Suspense>` shows no fallback. Apart from that they are stubs for source compatibility and do NOT defer work. `startTransition(fn)` runs `fn` synchronously, and `useTransition()`'s `isPending` accessor always returns `false`. Pyreon has no concurrent / time-slicing scheduler, so transitions provide no behavioral benefit here.

## Not supported

Several real SolidJS APIs are not implemented. Importing them will fail (they are not exported) rather than silently misbehave:

- **Mutable stores** — `createMutable`, `modifyMutable` (use `createStore` or `@pyreon/reactivity`'s `createStore`).
- **`onError`** — deprecated in Solid too. Use `catchError` or `<ErrorBoundary>`.
- **`isServer`** — use `@pyreon/reactivity`'s `isServer` / `isClient`.
- **SSR entry points** — `renderToString`, `renderToStringAsync`, `renderToStream`, `HydrationScript`, `NoHydration`, `Assets`. Solid's canonical SSR pipeline is out of scope; use Pyreon's own SSR (`@pyreon/runtime-server` / `@pyreon/server`).
- **`dom-expressions` codegen helpers** — `template`, `insert`, `spread`, `classList`, `delegateEvents`, etc. This package uses Pyreon's own JSX compiler, not Solid's `babel-plugin-jsx-dom-expressions`.

## Gotchas

- **Pyreon's own hooks work here and last**: a `useForm()` keeps what was typed and a `useQuery()` asks once, with the options of the last run. A bare `signal()` in the body starts over with each run, like a `let`: keep state in `createSignal()`. [More](https://pyreon.dev/docs/solid-compat#pyreons-own-hooks-in-a-component).
- **A signal, memo or store made outside a component** updates the page only where you read it in a function: `{() => count()}`. `{count()}` shows the first value and never changes.
- **Solid's babel-plugin-jsx-dom-expressions is NOT used.** This package relies on Pyreon's own JSX compiler. Components re-run on state change (coarse, per-component) rather than Solid's fine-grained per-node updates — output and lifecycle are correct, the codegen + update granularity differ.
- **An object of a store that changed is a new one**, so `state.users.indexOf(row)` finds only a row that has not changed. Compare a key instead. The [docs](https://pyreon.dev/docs/solid-compat#a-changed-object-is-a-new-one) say what else it means.
- **`createResource` differs from Solid in a few places**: the browser asks again after hydration, and an error read in `{() => user()}` does not reach the `<ErrorBoundary>`. The [full list](https://pyreon.dev/docs/solid-compat#resources-and-suspense) is in the docs.
- **`render`'s cleanup return value** maps to Pyreon's `mount()` cleanup function — semantically equivalent.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/solid-compat` keeps the child's `createSignal` state by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though: `onMount` does not run again (and `onCleanup` does not run, since the child lives on), so an element captured in `onMount` is left detached. A component's `onCleanup` runs once, when it is removed. Its body runs again on every re-render, so each render registers its `onCleanup` again: the latest render's closure is the one that runs, and one registered in a branch that no longer runs is kept and runs on removal too. A child that was removed and is shown again starts fresh, with its own `onMount`. The component body runs again on every parent re-render, so create timers and subscriptions in `onMount`, not in the body: a timer the body starts on each render is cleared only by the cleanup of the render that is current when the component is removed. SolidJS keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

What works today:

- Keep state that must survive in a store or a signal created outside the component. Read it in a function, `{() => count()}`: `{count()}` never updates.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Documentation

Full docs: [pyreon.dev/docs/solid-compat](https://pyreon.dev/docs/solid-compat) (or `docs/src/content/docs/solid-compat.md` in this repo).

## License

MIT

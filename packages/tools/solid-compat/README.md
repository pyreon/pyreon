# @pyreon/solid-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

SolidJS-compatible API shim — write Solid-style code that runs on Pyreon's reactive engine.

The layer follows **Solid 1**. Solid 2 has other names and rules and is not covered: `compat: 'solid'` stays Solid 1.

`@pyreon/solid-compat` provides the SolidJS surface (`createSignal`, `createEffect`, `createMemo`, `createComputed`, `createRenderEffect`, `createResource`, `createSelector`, `createRoot`, `createStore`, `createContext`/`useContext`, `mergeProps`, `splitProps`, `untrack`, `batch`, lifecycle hooks `onMount` / `onCleanup`, control-flow components `<For>` / `<Show>` / `<Switch>` / `<Match>` / `<Index>` / `<Dynamic>` / `<Portal>` / `<ErrorBoundary>` / `<Suspense>`, transitions, observables, `reconcile` / `unwrap` / `produce`) all on Pyreon's reactive engine. **A component runs once, and each place on the page follows the signals it reads**, as in Solid: the elements around it stay, with their focus and what is typed into them. Some SolidJS APIs are not implemented — see [Not supported](#not-supported).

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

The option points every import from `solid-js`, `solid-js/web` and `solid-js/store` to this package, and it compiles the JSX of your app as Solid does, so that `{count()}` follows its signal. Both are needed: with import aliases alone, the page keeps showing the first value.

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

What stands in the body of a component is read once, as in Solid: ``const label = () => `${count()} items` `` follows the signal, and without the function it keeps its first value. The docs have [everything that is different](https://pyreon.dev/docs/solid-compat#key-differences-from-solidjs).

## Subpath exports

| Subpath                                | Surface                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/solid-compat`                 | Full Solid surface — see API table below                                                       |
| `@pyreon/solid-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/solid-compat/jsx-dev-runtime` | The same for development, with `jsxDEV`                                                        |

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

`startTransition` and `useTransition` keep the page as it is while a resource asks: `<Suspense>` shows no fallback, and `isPending()` is `true` until the answers are there. A signal that is set in a transition has its new value at once: Solid's second, hidden copy of the state is not there.

## Not supported

Several real SolidJS APIs are not implemented. Importing them will fail (they are not exported) rather than silently misbehave:

- **Mutable stores** — `createMutable`, `modifyMutable` (use `createStore` or `@pyreon/reactivity`'s `createStore`).
- **`onError`** — deprecated in Solid too. Use `catchError` or `<ErrorBoundary>`.
- **`isServer`** — use `@pyreon/reactivity`'s `isServer` / `isClient`.
- **SSR entry points** — `renderToString`, `renderToStringAsync`, `renderToStream`, `HydrationScript`, `NoHydration`, `Assets`. Solid's canonical SSR pipeline is out of scope; use Pyreon's own SSR (`@pyreon/runtime-server` / `@pyreon/server`).
- **Libraries of components that Solid's compiler has compiled** — their code calls `template`, `insert`, `spread` or `delegateEvents`, which are not here. Libraries without JSX work as they are.
- **`class:name` and `style:name`** — write `classList` and `style`.

## Gotchas

- **JSX is a description, not an element.** Take the element from a `ref`, and not from `const box = <div />`.
- **`children()` does not look into `<For>`, `<Index>` and `<Show>`.** `toArray()` counts each as one, and what you hide of it and show again starts from the beginning.
- **A memo in content that goes may run once more.** In `<Show when={user()}>` a memo that reads `user().name` runs with the user that is gone. Its error is dropped and the page is right, so keep side effects out of a memo.
- **`id={false}` leaves the attribute out**, where Solid writes `false`. Several spaces in a row in the text of JSX stay.
- **The JSX has to go through `pyreon({ compat: 'solid' })`.** Where it does not, `{count()}` shows the first value, and the console says so in development. `{() => count()}` works everywhere.
- **`createResource` differs from Solid in a few places**: the browser asks again after hydration, for example. The [full list](https://pyreon.dev/docs/solid-compat#resources-and-suspense) is in the docs.

## Documentation

Full docs: [pyreon.dev/docs/solid-compat](https://pyreon.dev/docs/solid-compat) (or `docs/src/content/docs/solid-compat.md` in this repo).

## License

MIT

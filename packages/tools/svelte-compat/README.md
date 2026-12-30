# @pyreon/svelte-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Svelte-compatible importable runtime — stores, lifecycle, context — running on Pyreon's reactive engine.

`@pyreon/svelte-compat` shims the Svelte APIs your code actually `import`s — `svelte/store` (`writable` / `readable` / `derived` / `get` / `readonly`) and the `svelte` lifecycle / context / dispatch surface (`onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, `untrack`, `setContext` / `getContext` / `hasContext` / `getAllContexts` / `createContext`, `createEventDispatcher`, `mount` / `unmount` / `flushSync`) — all backed by Pyreon's signal-based reactivity. **This is a runtime shim, not a Svelte compiler.** Single-file components (`.svelte`), Svelte 5 rune *syntax* (`$state` / `$derived` / `$effect` / `$store` auto-subscription), and `<svelte:component>` directives are compiler constructs and are out of scope — only what code imports at runtime is covered (the same boundary `@pyreon/solid-compat` draws around Solid's compiler).

## Install

```bash
bun add @pyreon/svelte-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -D vite @pyreon/vite-plugin
```

## Quick start

**1. Turn the layer on** in the Vite config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'svelte' })] })
```

The option points `svelte` and `svelte/store` to this package, and it lets the layer handle the JSX of your app.

**2. Keep your store code, and write the components in JSX.** The script and the markup of a `.svelte` file become one function:

```tsx
import { mount } from 'svelte'
import { derived, writable } from 'svelte/store'

const count = writable(0)
const doubled = derived(count, (n) => n * 2)

function Counter() {
  let current = 0
  let twice = 0
  count.subscribe((value) => (current = value)) // $count
  doubled.subscribe((value) => (twice = value)) // $doubled

  return (
    <button onClick={() => count.update((n) => n + 1)}>
      {current} times two is {twice}
    </button>
  )
}

mount(Counter, { target: document.getElementById('app')! })
```

Create every store outside the component. The body of a component runs again on every change here, so a store created inside it starts again.

**With TypeScript**, set `"jsxImportSource": "@pyreon/svelte-compat"` in `tsconfig.json` and import from `@pyreon/svelte-compat`.

## Subpath exports

| Subpath                                 | Surface                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/svelte-compat`                 | Lifecycle / context / dispatch: `onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, `untrack`, `setContext`, `getContext`, `hasContext`, `getAllContexts`, `createContext`, `createEventDispatcher`, `mount`, `unmount`, `flushSync`. Control-flow re-exports: `<For>`, `<Show>`, `<Switch>`, `<Match>`, `<ErrorBoundary>`, `<Suspense>` |
| `@pyreon/svelte-compat/store`           | Stores: `writable`, `readable`, `derived`, `readonly`, `get`, plus type exports (`Subscriber`, `Invalidator`, `Unsubscriber`, `Updater`, `StartStopNotifier`, `Readable`, `Writable`) |
| `@pyreon/svelte-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/svelte-compat/jsx-dev-runtime` | Dev variant — same runtime                                                                     |

## Stores (`svelte/store` equivalents)

| API                                  | Notes                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `writable<T>(value?, start?)`        | Returns `{ set, update, subscribe }`. `start` runs on first subscribe with `set`/`update` and returns a stop fn. |
| `readable<T>(value?, start?)`        | Same as `writable` minus `set` / `update` — only `start` mutates.                       |
| `derived(stores, fn, initial?)`      | Auto-recomputes when any input store changes. `stores` can be a single store or an array. |
| `readonly(store)`                    | Strips `set` / `update` from a writable.                                                |
| `get(store)`                         | Synchronous one-shot read.                                                              |

Stores are **NOT** Pyreon `Signal`s under the hood — using `signal()` inside the wrapper would freeze the store after first write under compat-mode component re-renders. Stores are a plain subscriber-set + value-snapshot, matching Svelte's own runtime semantics.

## Scope

This is a **runtime** shim. It covers what code imports at runtime — the same boundary `@pyreon/solid-compat` draws around Solid's compiler.

- ✅ `svelte/store` — `writable`, `readable`, `derived`, `get`, `readonly`
- ✅ `svelte` — `onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, `untrack`, context, dispatch, mount/unmount/flushSync
- ❌ `.svelte` single-file-component compiler
- ❌ Svelte 5 rune *syntax* (`$state` / `$derived` / `$effect` / `$store` auto-subscription)
- ❌ Reactive `$:` statements
- ❌ `<svelte:component>` / `<svelte:element>` directives

Components are plain functions returning JSX that run on Pyreon via the shared compat JSX runtime; they re-render the subtree on store change (matching Svelte's runtime semantics under the compat wrapper, not Pyreon's fine-grained model).

## Key differences from Svelte

This is a **runtime-import shim, not a `.svelte` compiler**. The store contract (`subscribe` / `set` / `update`, lazy `start`/`stop`, `safe_not_equal` dedup) and `onMount` / `onDestroy` / `tick` are faithful to Svelte; the genuine differences:

| Behavior                                              | Svelte                                                             | @pyreon/svelte-compat                                                                                                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Component format                                      | `.svelte` SFCs compiled by the Svelte compiler                    | Plain functions returning JSX — **no `.svelte` compiler**                                                                                                                                   |
| Rune / `$:` / `$store` syntax                         | `$state` / `$derived` / `$effect` / `$:` / `$store` auto-subscribe | **Not shimmed** — compiler syntax, not runtime imports. Map to `signal` / `computed` / `effect` + a `.subscribe()` component-local                                                          |
| Update model                                          | Fine-grained compiler-generated DOM updates                       | The compat component **re-renders its subtree** (teardown + rebuild) on store change — correct output, not Svelte's per-binding patch                                                        |
| `onDestroy` / `onMount` cleanup                       | Fires once, on unmount                                            | Fires once, when the component is **removed**, not on a parent re-render that keeps it. The body re-runs on every re-render, so create resources in `onMount`, not in the body (see Gotchas) |
| `beforeUpdate` / `afterUpdate`                        | Run before / after **every** reactive update                      | Map to a **post-first-render hook only** — no per-update diff, so they do **not** re-fire per update                                                                                         |
| `createEventDispatcher`                               | Compiler-forwarded `on:foo`, bubbles across the tree              | Forwards to the **direct parent's** matching prop (`on<Type>` / `on:<type>` / `on<type>`) with a `CustomEvent` — **no cross-level bubbling**. Props captured at the `createEventDispatcher()` call site |

## Gotchas

- **Pyreon's own hooks work here and last**: a `useForm()` keeps what was typed and a `useQuery()` asks once, with the options of the last run. A bare `signal()` in the body starts over with each run, like a `let`: keep state in a store outside the component. [More](https://pyreon.dev/docs/svelte-compat#pyreons-own-hooks-in-a-component).
- **`onDestroy` and an `onMount`-returned cleanup run once, when the component is removed.** A parent re-render that keeps the child rebuilds its DOM but runs neither. The component body runs again on every re-render of the component, so each render registers its `onDestroy` again: the latest render's closure runs once on removal, and one registered in a branch that no longer runs is kept and runs on removal too. Create a resource in `onMount` (and release it in the cleanup it returns), not in the body.
- **Compat-layer stores must NOT be backed by Pyreon signals.** The compat-mode component wrapper disposes inner effects on the next re-render — a signal-backed store would freeze after first write. This is implemented internally; you only need to know the consequence: store APIs work as documented even under multi-render-cycle compat-mode components.
- **`createEventDispatcher` returns a callable**, mirroring Svelte. The dispatched event passes through Pyreon's standard handler invocation — the parent component sees `(e: CustomEvent<TDetail>) => …` shapes.
- **A component renders again at the end of the current task.** To read the page right after a store write, use `flushSync(() => store.set(value))` or `await tick()`.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/svelte-compat` keeps the child's hook state (an `onMount` that already ran, a cached store subscription) by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though: `onMount` does not run again (and `onDestroy` does not run, since the child lives on), so an element captured in `onMount` is left detached. A child that was removed and is shown again starts fresh, with its own `onMount`. The component body runs again on every parent re-render, so create timers and subscriptions in `onMount`, not in the body: a timer the body starts on each render is cleared only by the cleanup of the render that is current when the component is removed. Svelte keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

What works today:

- Keep state that must survive in a store, or in a signal created outside the component. A component that subscribes to a store in its body renders again when the store changes. It does not follow a signal that way: read the signal in a function, `{() => count()}`, because `{count()}` keeps the old value.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Documentation

Full docs: [pyreon.dev/docs/svelte-compat](https://pyreon.dev/docs/svelte-compat) (or `docs/src/content/docs/svelte-compat.md` in this repo).

## License

MIT

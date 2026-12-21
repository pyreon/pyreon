# @pyreon/svelte-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Svelte-compatible importable runtime — stores, lifecycle, context — running on Pyreon's reactive engine.

`@pyreon/svelte-compat` shims the Svelte APIs your code actually `import`s — `svelte/store` (`writable` / `readable` / `derived` / `get` / `readonly`) and the `svelte` lifecycle / context / dispatch surface (`onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, `setContext` / `getContext` / `hasContext` / `getAllContexts`, `createEventDispatcher`, `mount` / `unmount` / `flushSync`) — all backed by Pyreon's signal-based reactivity. **This is a runtime shim, not a Svelte compiler.** Single-file components (`.svelte`), Svelte 5 rune *syntax* (`$state` / `$derived` / `$effect` / `$store` auto-subscription), and `<svelte:component>` directives are compiler constructs and are out of scope — only what code imports at runtime is covered (the same boundary `@pyreon/solid-compat` draws around Solid's compiler).

## Install

```bash
bun add @pyreon/svelte-compat
```

## Quick start

```ts
import { writable, derived, get } from '@pyreon/svelte-compat/store'

const count = writable(0)
const doubled = derived(count, ($c) => $c * 2)

const unsub = count.subscribe((c) => console.log(c))
count.set(5)         // logs 5
count.update((c) => c + 1)  // logs 6
get(doubled)         // 12
unsub()
```

```tsx
import { onMount, onDestroy, setContext, getContext, createEventDispatcher } from '@pyreon/svelte-compat'

const THEME = Symbol('theme')

function ThemeProvider({ children }) {
  setContext(THEME, { mode: 'dark' })
  onMount(() => console.log('mounted'))
  onDestroy(() => console.log('unmounted'))
  return <div>{children}</div>
}

function Child() {
  const theme = getContext(THEME)
  const dispatch = createEventDispatcher<{ click: { x: number } }>()
  return <button onClick={() => dispatch('click', { x: 1 })}>{theme.mode}</button>
}
```

## Subpath exports

| Subpath                                 | Surface                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/svelte-compat`                 | Lifecycle / context / dispatch: `onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, `setContext`, `getContext`, `hasContext`, `getAllContexts`, `createEventDispatcher`, `mount`, `unmount`, `flushSync`. Control-flow re-exports: `<For>`, `<Show>`, `<Switch>`, `<Match>`, `<ErrorBoundary>`, `<Suspense>` |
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

Stores are **NOT** Pyreon `Signal`s under the hood (load-bearing lesson PR #704 caught) — using `signal()` inside the wrapper would freeze the store after first write under compat-mode component re-renders. Stores are a plain subscriber-set + value-snapshot, matching Svelte's own runtime semantics.

## Drop-in compat mode

`@pyreon/vite-plugin` can alias every `svelte` / `svelte/store` / `svelte/internal` import to this package:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
export default { plugins: [pyreon({ compat: 'svelte' })] }
```

`tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/svelte-compat"
  }
}
```

## Scope

This is a **runtime** shim. It covers what code imports at runtime — the same boundary `@pyreon/solid-compat` draws around Solid's compiler.

- ✅ `svelte/store` — `writable`, `readable`, `derived`, `get`, `readonly`
- ✅ `svelte` — `onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`, `tick`, context, dispatch, mount/unmount/flushSync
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
| **`onDestroy` / `onMount` cleanup on an _ancestor_ re-render** | Fires only on real unmount                                | **Also fires during the transient teardown** when a parent re-renders a preserved child (see Gotchas) — a resource closed there is torn down mid-life                                       |
| `beforeUpdate` / `afterUpdate`                        | Run before / after **every** reactive update                      | Map to a **post-first-render hook only** — no per-update diff, so they do **not** re-fire per update                                                                                         |
| `getAllContexts()`                                    | Returns the full `Map` of provided context                        | Returns a **fresh empty `Map`** (best-effort stub) — Pyreon contexts are not enumerable per-component. `setContext` / `getContext` / `hasContext` resolve correctly                          |
| `createEventDispatcher`                               | Compiler-forwarded `on:foo`, bubbles across the tree              | Forwards to the **direct parent's** matching prop (`on<Type>` / `on:<type>` / `on<type>`) with a `CustomEvent` — **no cross-level bubbling**. Props captured at the `createEventDispatcher()` call site |

## Gotchas

- **`onDestroy` (and an `onMount`-returned cleanup) fires on every _ancestor_ re-render, not only on true unmount.** A compat component re-renders by **teardown + rebuild** of its subtree. When a **parent** re-renders, the child's subtree is torn down and rebuilt — and the teardown runs the child's `onDestroy` callbacks and any `onMount` cleanup, even though the child instance is otherwise preserved across the re-render. So `onDestroy(() => ws.close())` or an `onMount` interval-cleanup runs each time a parent renders, closing the resource mid-life (it is then recreated on the rebuild). The lifecycle callback is re-registered for the next cycle, so it is not *lost* — but it fires during the transient teardown. **Mitigation:** keep cleanup that must run only on real unmount aware of this (own the resource above the re-rendering ancestor, or guard the teardown), or avoid re-rendering the ancestor. This is a known open limitation of the wrapper's teardown-and-rebuild re-render model; a proper fix is tracked.
- **Compat-layer stores must NOT be backed by Pyreon signals.** The compat-mode component wrapper disposes inner effects on the next re-render — a signal-backed store would freeze after first write. This is implemented internally; you only need to know the consequence: store APIs work as documented even under multi-render-cycle compat-mode components.
- **`createEventDispatcher` returns a callable**, mirroring Svelte. The dispatched event passes through Pyreon's standard handler invocation — the parent component sees `(e: CustomEvent<TDetail>) => …` shapes.
- **`flushSync` / `tick`** map to Pyreon's batch-flush primitives — they don't drive a full Svelte render cycle.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/svelte-compat` keeps the child's hook state (an `onMount` that already ran, a cached store subscription) by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though, and its `onDestroy` (and a cleanup returned from `onMount`) runs on every parent re-render although the child lives on (and once more when the child is finally removed), while `onMount` does not run again, so an element captured in `onMount` is left detached. Svelte keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

What works today:

- Keep state that must survive in a store, or in a signal created outside the component, and read it from the child.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Documentation

Full docs: [pyreon.dev/docs/svelte-compat](https://pyreon.dev/docs/svelte-compat) (or `docs/src/content/docs/svelte-compat.md` in this repo).

## License

MIT

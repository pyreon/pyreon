---
title: '@pyreon/svelte-compat'
description: Svelte-compatible importable runtime API (stores + lifecycle + context + Svelte-5 client API) running on Pyreon's reactive engine.
---

`@pyreon/svelte-compat` shims the Svelte APIs your code actually
`import`s — `svelte/store` (`writable` / `readable` / `derived` / `get` /
`readonly`) and the `svelte` lifecycle / context / dispatch / client
surface — all running on Pyreon's reactive engine. Migrate Svelte store
and lifecycle code by swapping the import path; no rewrite. Components
are plain functions returning JSX that run on Pyreon via a shared compat
JSX runtime, re-rendering when a store they subscribe to changes.

<PackageBadge name="@pyreon/svelte-compat" href="/docs/svelte-compat" />

:::note
The layer is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release. It covers what Svelte code imports, not the `.svelte` file format. Check the differences on this page before you move a large app.
:::

## Scope

This is a **runtime** shim, not the Svelte compiler. It covers what code
imports at runtime — the same boundary `@pyreon/solid-compat` draws
around Solid's compiler:

- **`svelte/store`** — `writable`, `readable`, `derived`, `get`,
  `readonly`
- **`svelte`** — `onMount`, `onDestroy`, `beforeUpdate`, `afterUpdate`,
  `tick`, `setContext`, `getContext`, `hasContext`, `getAllContexts`,
  `createContext`, `createEventDispatcher`, `untrack`, `mount`, `unmount`, `flushSync`
- **control flow** — `Show`, `For`, `Switch`, `Match`, `Suspense`,
  `ErrorBoundary` (re-exported from `@pyreon/core`)

It does **not** implement the `.svelte` single-file-component compiler or
the Svelte 5 rune *syntax* — `$state` / `$derived` / `$effect` / the
`$store` auto-subscription sugar are compiler constructs, not runtime
imports, so they have no shim. Keep state in stores and subscribe to them
in the component, which is what `$store` does (see
[Stores in a component](#stores-in-a-component)).

:::note
Svelte is the one sibling compat layer with the widest paradigm gap.
React, Preact, Vue, and Solid all ship runtime APIs you import; Svelte's
core ergonomics (`$:`, `$state`, `$store`, the `.svelte` file format)
live in its *compiler*. So `@pyreon/svelte-compat` is deliberately a
**store + lifecycle + client-API** shim — the parts of Svelte that are
runtime imports — not a Svelte component runtime. Most Svelte interop in
practice is store and lifecycle code; that is exactly what this layer
makes portable.
:::

## Key Differences from Svelte

`@pyreon/svelte-compat` is a **runtime-import shim, not a `.svelte`
compiler**: it shims what Svelte code `import`s (stores, lifecycle,
context, dispatch, the Svelte-5 client API), running each on Pyreon's
reactive engine. It does **not** implement the single-file-component
compiler or the rune / `$:` / `$store` *syntax* — those are compile-time
constructs (the same boundary `@pyreon/solid-compat` draws around Solid's
compiler). Components are plain functions returning JSX. The store
contract (`subscribe` / `set` / `update`, lazy `start`/`stop`,
`safe_not_equal` dedup) and `onMount` / `onDestroy` / `tick` are faithful
to Svelte; the genuine differences:

| Behavior                                              | Svelte                                                              | @pyreon/svelte-compat                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component format                                      | `.svelte` single-file components compiled by the Svelte compiler   | Plain functions returning JSX — **no `.svelte` SFC compiler**                                                                                                                                                                                                                  |
| Rune / `$:` / `$store` syntax                         | `$state` / `$derived` / `$effect` / `$:` / `$store` auto-subscribe | **Not shimmed** — compiler syntax, not runtime imports. Map to `signal` / `computed` / `effect` and a `.subscribe()` component-local (see [Migration](#migration))                                                                                                              |
| Update model                                          | Fine-grained, compiler-generated targeted DOM updates              | The compat component **re-renders its subtree** (teardown + rebuild) on store change — output is correct, but not Svelte's per-binding patch                                                                                                                                    |
| `onDestroy` / `onMount` cleanup                       | Fires once, on unmount                                              | Fires once, when the component is **removed**, not on a parent re-render that keeps it. The body re-runs on every re-render, so create resources in `onMount`, not in the body (see the note below) |
| `beforeUpdate` / `afterUpdate`                        | Run before / after **every** reactive update                       | Map to a **post-first-render hook only** — the wrapper re-renders by teardown + rebuild (no per-update diff), so they do **not** re-fire per update                                                                                                                             |
| `createEventDispatcher`                               | Compiler-forwarded `on:foo`, bubbles across the component tree     | Forwards to the **direct parent's** matching prop (`on<Type>` / `on:<type>` / `on<type>`) with a `CustomEvent`; **no cross-level bubbling, no `on:foo` compiler transform**. Props are captured at the `createEventDispatcher()` call site                                       |
| Control flow                                          | `{#if}` / `{#each}` / `{#await}` block syntax                      | `<Show>` / `<For>` / `<Suspense>` etc. re-exported from `@pyreon/core` (recognized as native, not wrapped)                                                                                                                                                                     |

An empty text, `0` or `NaN` switches a boolean attribute off, as an expression does in Svelte: `disabled={error}` without an error is a button that works. JSX can't tell `disabled=""` from that, so write `disabled` where the attribute is meant to be there.

:::note{title="onDestroy and an onMount cleanup run once, on removal"}
A compat component re-renders by **teardown + rebuild** of its subtree. A
parent re-render that keeps a child rebuilds the child's DOM, but the child
lives on, so its `onDestroy` and the cleanup returned from its `onMount` do
not run; they run once, when the child is removed. The component body runs again on every re-render of the component, so each render registers its `onDestroy` again: the latest render's closure runs once on removal, and one registered in a branch that no longer runs is kept and runs on removal too. Create a resource in `onMount` (and release it in the cleanup it returns), not in the body.

```tsx
import { onMount, onDestroy } from '@pyreon/svelte-compat'

function Live() {
  onMount(() => {
    const ws = new WebSocket('wss://example.com')
    const id = setInterval(tick, 1000)
    return () => {
      clearInterval(id)
      ws.close()
    }
  })
  onDestroy(() => console.log('removed'))

  return <span>live</span>
}
```
:::

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/svelte-compat` keeps the child's hook state (an `onMount` that already ran, a cached store subscription) by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though: `onMount` does not run again (and `onDestroy` does not run, since the child lives on), so an element captured in `onMount` is left detached. A child that was removed and is shown again starts fresh, with its own `onMount`. The component body runs again on every parent re-render, so create timers and subscriptions in `onMount`, not in the body: a timer the body starts on each render is cleared only by the cleanup of the render that is current when the component is removed. Svelte keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

The component's own elements are made again too, so an element ref gets `null` and the new element on each update. A ref that writes a store the component shows renders it once more only when its element appears or goes.

What works today:

- Keep state that must survive in a store, or in a signal created outside the component. A component that subscribes to a store in its body renders again when the store changes. It does not follow a signal that way: read the signal in a function, `{() => count()}`, because `{count()}` keeps the old value.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Pyreon's own hooks in a component

The hooks of Pyreon work in a component of this layer. When the state of the component changes, its body runs again and calls them all again.

**What a `use…` of Pyreon makes lasts as long as the component calls it.** A form keeps what was typed, a query asks once, a table keeps its sorting, a debounced callback keeps its last call, and a connection stays open.

- **The options are those of the last run**, so `onSubmit` sees the state on the screen.
- **What a hook starts with counts once**: the `initialValues`, `schema`, `validateOn` and `debounceMs` of a form, the `features` of a table, the 1 in `useCounter(1)`.
- **A bare `signal()` in the body starts over with each run**, like a `let`. So does what a `create…` function of Pyreon makes. Keep state in a store outside the component.
- Two calls of the same hook are told apart by their order: do not call one of them in an `if`.

This holds since 0.62. Up to 0.61 only the hooks of `@pyreon/hooks`, `useSubscription()` and `useSSE()` lasted: a form started over with each run.

Read what such a hook gives in a function: `{() => size().width}`. The body runs again for the component's own state only, so `{size().width}` keeps the first value.

**`onMount()` and `effect()` of `@pyreon/core` and `@pyreon/reactivity` belong to one run of the body.** What the last run set up ends, and the new run sets it up anew. To load data once, use `useQuery()` or `onMount()` of `svelte`.

A component marked with [`nativeCompat()`](/docs/native-compat) runs its body once, as in Pyreon, until a component around it renders again. It cannot use the hooks of this layer.

## Installation

:::code-group

```bash [npm]
npm install @pyreon/svelte-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/svelte-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/svelte-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
pnpm add -D vite @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/svelte-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
yarn add -D vite @pyreon/vite-plugin
```

:::

## Quick Start

**1. Turn the layer on** in the Vite config:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'svelte' })] })
```

The option points `svelte` and `svelte/store` to this package, and it lets the layer handle the JSX of your app.

**2. Keep your store code, and write the components in JSX.** A `.svelte` file has no equivalent here, so its script and markup become one function:

```tsx title="src/main.tsx"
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

:::warning{title="Create stores outside the component"}
In Svelte the script of a component runs once. Here the body runs again on every change, so a `writable` or `derived` created inside it starts again and shows a wrong value. Declare every store at the top of the file or in its own module.
:::

**With TypeScript**, set `"jsxImportSource": "@pyreon/svelte-compat"` in `tsconfig.json` and import from `@pyreon/svelte-compat`, as the examples below do.

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

### Two import surfaces

`@pyreon/svelte-compat` ships two entry points that mirror Svelte's own
module split:

| Specifier                       | Mirrors          | Exports                                                                                                              |
| ------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| `@pyreon/svelte-compat`         | `svelte`         | everything — stores **and** lifecycle / context / dispatch / `mount` / control flow                                  |
| `@pyreon/svelte-compat/store`   | `svelte/store`   | exactly the store API: `writable`, `readable`, `derived`, `get`, `readonly`                                          |

The functions re-exported from `/store` are the **same identities** as
the main entry — importing `writable` from either gives you the same
function. Use `/store` when you want the subpath to match Svelte's real
`svelte/store` shape (no lifecycle leakage).

```ts
// Mirrors `import { writable } from 'svelte/store'`
import { writable, derived } from '@pyreon/svelte-compat/store'
```

## Stores

The store implementation is a **faithful, signal-free Svelte store** — a
plain `Set` of subscribers notified synchronously on `set` / `update`,
exactly like Svelte's own `writable`. It is **not** backed by a Pyreon
signal: Svelte's store contract (synchronous notify, lazy start/stop,
two-phase `invalidate` → `run`) maps cleanly onto a subscriber set, and
`derived` subscribes to its inputs explicitly, so no signal
auto-tracking is needed.

:::tip{title="Signal-free by design"}
A persistent tracking effect created inside a compat component's render
would be collected as an inner effect and disposed on the next
re-render — so store changes would stop propagating after the first one.
A plain subscriber `Set` has no such hazard: it lives until the
component unmounts (the unsubscribe is registered in the component's
cleanup callbacks). This is why the store is deliberately signal-free,
matching Svelte exactly rather than reaching for Pyreon's signal engine.
:::

### `writable`

```ts
function writable<T>(value?: T, start?: StartStopNotifier<T>): Writable<T>

interface Writable<T> extends Readable<T> {
  set(value: T): void
  update(updater: (value: T) => T): void
}
```

Creates a writable store. `subscribe` invokes the subscriber
**immediately** with the current value (Svelte's contract), then again on
every change. `set` replaces the value; `update` applies an updater to
the current value.

```ts
import { writable } from '@pyreon/svelte-compat'

const count = writable(0)

const unsub = count.subscribe((v) => console.log(v)) // logs 0 immediately
count.set(5) // logs 5
count.update((n) => n + 1) // logs 6
unsub()
count.set(99) // ignored — unsubscribed
```

**Change detection (`safe_not_equal`).** Like Svelte, primitives are
deduplicated (setting `5` when the value is already `5` does not notify),
but **objects and functions always notify** — so an in-place-mutated
store object still propagates:

```ts
const cart = writable({ items: [] as string[] })

cart.update((c) => {
  c.items.push('apple') // in-place mutation
  return c // same reference — still notifies (object identity rule)
})
```

### `readable`

```ts
function readable<T>(value?: T, start?: StartStopNotifier<T>): Readable<T>

interface Readable<T> {
  subscribe(run: (value: T) => void, invalidate?: (value?: T) => void): () => void
}
```

A `writable` with `set` / `update` hidden — a read-only store whose value
is driven entirely by its `start` notifier.

```ts
import { readable } from '@pyreon/svelte-compat'

const now = readable(new Date(), (set) => {
  const id = setInterval(() => set(new Date()), 1000)
  return () => clearInterval(id) // stop notifier
})
```

### `readonly`

```ts
function readonly<T>(store: Readable<T>): Readable<T>
```

Returns a read-only view of an existing store — exposes only
`subscribe`, hiding `set` / `update` on a writable. The underlying store
keeps driving the view's value.

```ts
import { writable, readonly } from '@pyreon/svelte-compat'

const _count = writable(0)
export const count = readonly(_count) // consumers can subscribe but not write
```

### `derived`

```ts
function derived<S, T>(
  stores: S,
  fn: ((values: StoresValues<S>) => T)
    | ((values: StoresValues<S>, set: (v: T) => void, update: (fn: Updater<T>) => void) => Unsubscriber | void),
  initialValue?: T,
): Readable<T>
```

Derives a store from one or more source stores. `stores` is a single
store or an array of stores; the value is computed by `fn`. Two forms,
distinguished by `fn`'s arity (Svelte's exact rule):

- **Sync** — `(values) => result`. Returns the derived value directly.
- **Async / cleanup** — `(values, set, update?) => stop`. Pushes values
  asynchronously via `set` / `update`; may return a cleanup that runs
  before the next recomputation and on final unsubscribe.

```ts
import { writable, derived } from '@pyreon/svelte-compat'

// Single source, sync
const n = writable(2)
const doubled = derived(n, (v) => v * 2)

// Multiple sources, sync — values arrive as a tuple
const a = writable(1)
const b = writable(2)
const sum = derived([a, b], ([x, y]) => x + y)
```

**Async / cleanup form** — model a real async source (fetch, timer). The
`initialValue` is shown until the async result lands; the returned
cleanup cancels an in-flight result before the next run:

```ts
const id = writable(1)
const user = derived(
  id,
  (currentId, set) => {
    let cancelled = false
    fetch(`/api/user/${currentId}`)
      .then((r) => r.json())
      .then((u) => !cancelled && set(u))
    return () => {
      cancelled = true // cleanup before next run / on final unsubscribe
    }
  },
  null,
)
```

:::note
A synchronous `set` inside `start` (or inside `derived`'s notifier) mutates
the value but does **not** emit — the store is not "ready" until `start`
returns. So the first subscriber sees exactly the post-start value, with
no spurious initial emission. This matches Svelte's `derived` exactly:
one emission, no double-fire.
:::

### `get`

```ts
function get<T>(store: Readable<T>): T
```

Reads a store's current value synchronously. Implemented by subscribing
and immediately unsubscribing — so it never leaves a live subscription
(and never triggers the lazy `start` to stay running).

```ts
import { writable, get } from '@pyreon/svelte-compat'

const count = writable(123)
get(count) // 123
count.set(456)
get(count) // 456
```

### Lazy start / stop notifier

`writable` / `readable`'s second argument is the lazy notifier. It runs
when the subscriber count goes `0 → 1` and its returned function runs at
`1 → 0` — exactly Svelte's contract. Use it for resources that should
only be live while something is listening:

```ts
import { readable } from '@pyreon/svelte-compat'

let started = 0
let stopped = 0

const ticker = readable(0, (set) => {
  started++
  const id = setInterval(() => set(Date.now()), 1000)
  return () => {
    stopped++
    clearInterval(id)
  }
})

const u1 = ticker.subscribe(() => {}) // started === 1 (0 → 1)
const u2 = ticker.subscribe(() => {}) // started === 1 (not re-run)
u1() // stopped === 0 (still 1 subscriber)
u2() // stopped === 1 (1 → 0)
```

### Stores in a component

Without the `$store` compiler sugar, subscribe the store into a
component-local. The compat layer makes a subscription created inside a
compat component body the **faithful equivalent of Svelte's `$store`
auto-subscription**: the subscriber carries the component's re-render
trigger, so a store write re-renders the component, and the subscription
is automatically torn down on unmount.

```tsx
import { writable } from '@pyreon/svelte-compat'

const count = writable(0)

function Counter() {
  let c = 0
  count.subscribe((v) => (c = v)) // $count equivalent — re-renders on change

  return (
    <button type="button" onClick={() => count.update((n) => n + 1)}>
      clicked {c} times
    </button>
  )
}
```

:::warning{title="The re-render is teardown + rebuild, not a fine-grained patch"}
A compat component re-renders by re-running its body and rebuilding its
output — it does **not** do per-binding fine-grained patching the way a
Pyreon-native component does. This is correct and matches Svelte's
component-level reactivity model, but for the leanest possible updates in
new Pyreon code, prefer a `signal()` passed directly as a JSX child
(`{count}`, not `{count()}`) over a store + component-local. In a compat
app the JSX goes to the compat runtime, not the Pyreon compiler, so a
signal (or any function) passed as a child stays live, while a called
signal (`{count()}`) is read once when the component renders. The store
path exists so *existing* Svelte store code ports without a rewrite.
:::

## Lifecycle

**On a server**, as in Svelte, only `onDestroy` runs, when the request ends:
after the render, or at the end of your own `runWithRequestContext`. `onMount`,
`beforeUpdate` and `afterUpdate` do not. The component also lets go of the
stores it subscribed to.

### `onMount`

```ts
function onMount(fn: () => (() => void) | void | Promise<void>): void
```

Runs `fn` once after the component's first render. If `fn` returns a
function, that function runs on destroy — exactly Svelte's contract.

```tsx
import { onMount, writable } from '@pyreon/svelte-compat'

const time = writable(new Date().toLocaleTimeString())

function Clock() {
  let now = ''
  time.subscribe((value) => (now = value))

  onMount(() => {
    const id = setInterval(() => time.set(new Date().toLocaleTimeString()), 1000)
    return () => clearInterval(id) // runs when the component is removed
  })

  return <span>{now}</span>
}
```

The time is a store. A plain variable such as `let now` does not update the page when you change it later: in Svelte the compiler does that, here a store does.

`onMount` is hook-index-stable across re-renders: it registers exactly
once and never re-fires when the component re-renders, matching Svelte.
Called **outside** a compat component, it falls back to Pyreon's own
`onMount`.

### `onDestroy`

```ts
function onDestroy(fn: () => void): void
```

Runs `fn` once, when the component is removed (not on a parent re-render
that keeps it). Each render registers it again; the latest render's
closure is the one that runs, and one registered in a branch that no
longer runs is kept and runs too. Outside a compat component it falls
back to Pyreon's `onUnmount`.

```tsx
import { onDestroy } from '@pyreon/svelte-compat'

function Draft(props: { onClose: () => void }) {
  onDestroy(() => props.onClose())

  return <textarea />
}
```

:::warning{title="Open resources in onMount"}
A timer, a listener or a socket created in the body is created again every time the body runs. Open it in `onMount` and return the cleanup, as in the clock above.
:::

:::tip
Prefer the `onMount` cleanup-return form over a separate `onDestroy` when
the setup and teardown are paired (a timer, a listener, a socket) — it
keeps the resource's lifecycle in one place. Use a standalone `onDestroy`
only when the cleanup has no matching setup in an `onMount`.
:::

### `beforeUpdate` / `afterUpdate`

```ts
function beforeUpdate(fn: () => void): void
function afterUpdate(fn: () => void): void
```

`beforeUpdate` runs once **before the first render commits**;
`afterUpdate` runs **after the first render** (it is implemented on top
of `onMount`). See the boundary note below — these do not carry Svelte's
per-tick timing.

```tsx
import { beforeUpdate, afterUpdate } from '@pyreon/svelte-compat'

function Logger() {
  beforeUpdate(() => console.log('about to render'))
  afterUpdate(() => console.log('rendered'))
  return <div />
}
```

:::warning{title="No per-tick update timing"}
The compat wrapper re-renders by teardown + rebuild rather than a
per-update diff, so `beforeUpdate` / `afterUpdate` map to a
post-first-render hook — **not** Svelte's "before/after every reactive
update" timing. They will not fire again on each store-driven re-render.
For per-change side effects, drive them from a store subscription or a
Pyreon `effect()` instead. Most real Svelte interop uses `onMount` /
`onDestroy`, which are exact.
:::

### `tick`

```ts
function tick(): Promise<void>
```

Resolves after the current microtask, letting you `await` queued work —
the same shape as Svelte's `tick`.

```ts
import { tick } from '@pyreon/svelte-compat'

count.set(42)
await tick() // queued re-renders / microtasks have flushed
```

### `untrack`

```ts
function untrack<T>(fn: () => T): T
```

Returns `fn()`. What it reads does not make the effect around it run again.
Here that is a Pyreon `effect()` or `computed()` that reads signals; a store
is followed only through `subscribe`.

```ts
import { effect } from '@pyreon/reactivity'
import { untrack } from '@pyreon/svelte-compat'

effect(() => save(draft(), untrack(() => user()))) // runs again for `draft` only
```

## Context

Svelte's context is keyed by an arbitrary value (commonly a `Symbol`).
The keys themselves are compared, and `setContext` / `getContext` /
`hasContext` resolve through Pyreon's context tree.

### `setContext`

```ts
function setContext<T>(key: unknown, context: T): T
```

Provides `context` for descendants of the current component, and returns
the provided value (Svelte's contract).

### `getContext`

```ts
function getContext<T>(key: unknown): T
```

Reads the nearest value provided up-tree for `key`.

### `hasContext`

```ts
function hasContext(key: unknown): boolean
```

Reports whether `key` was set in this component or above it, also when the
value is `undefined`.

```tsx
import { setContext, getContext, hasContext } from '@pyreon/svelte-compat'

const THEME = Symbol('theme')

function Provider(props: { children?: unknown }) {
  setContext(THEME, 'dark')
  return props.children
}

function Consumer() {
  if (!hasContext(THEME)) return <span>no theme</span>
  const theme = getContext<string>(THEME)
  return <span data-theme={theme}>{theme}</span>
}
```

### `getAllContexts`

```ts
function getAllContexts<T extends Map<unknown, unknown>>(): T
```

Returns the contexts of the current component as a `Map`: what it sets
itself and what it inherits, the nearest value for each key. Use it to pass
the contexts on to a component you mount yourself:

```ts
const contexts = getAllContexts()
onMount(() => {
  const dialog = mount(Dialog, { target: document.body, context: contexts })
  return () => unmount(dialog)
})
```

### `createContext`

```ts
function createContext<T>(): [get: () => T, set: (context: T) => T, has: () => boolean]
```

One context with its type and without a key. `get` throws when no component
set it here or above; ask with `has` first where that can happen.

```tsx
import { createContext } from '@pyreon/svelte-compat'

const [getUser, setUser] = createContext<{ name: string }>()

function Page() {
  setUser({ name: 'Ada' })
  return <Greeting />
}

function Greeting() {
  return <p>Hello {getUser().name}</p>
}
```

## Events — `createEventDispatcher`

```ts
function createEventDispatcher<EventMap>(): <Type extends keyof EventMap & string>(
  type: Type,
  detail?: EventMap[Type],
) => boolean
```

Returns a `dispatch(type, detail?)` function. In Svelte, `<Child on:foo>`
is compiled into a prop; here the dispatcher forwards to the current
component's matching prop with a `CustomEvent`, and returns
`!event.defaultPrevented`.

The handler prop is resolved in this order:

1. `on<Type>` — `dispatch('ping')` → `onPing` (the idiomatic JSX prop)
2. `on:<type>` — `on:ping` (Svelte-directive-style prop name)
3. `on<type>` — `onping` (lowercase fallback)

```tsx
import { createEventDispatcher } from '@pyreon/svelte-compat'

// The prop is only there for TypeScript, dispatch() finds it by its name.
function Child(props: { onPing?: (event: CustomEvent<number>) => void }) {
  const dispatch = createEventDispatcher<{ ping: number }>()
  return <button onClick={() => dispatch('ping', 7)}>Ping</button>
}

function Parent() {
  // dispatch('ping', …) resolves to the `onPing` prop here
  return <Child onPing={(event) => console.log(event.detail)} />
}
```

:::warning{title="No bubbling, no on:foo compiler transform"}
Svelte's compiler turns `on:foo` on a component into an event you can
forward and that bubbles through the component tree. Here `dispatch` only
calls the **direct parent's** matching prop — it does not bubble through
intermediate components. Pass the handler as a prop (`onFoo` / `on:foo` /
`onfoo`) to the component that dispatches, mirroring how the sibling
compat layers map child events to props. There is no `createEventDispatcher`
auto-forwarding across multiple levels.
:::

## Svelte 5 client API — `mount` / `unmount` / `flushSync`

### `mount`

```ts
function mount<P>(Component: (props: P) => VNodeChild, options: {
  target: Element
  props?: P
  context?: Map<unknown, unknown>
}): P
```

Mounts a compat component into `target`. Routes through the compat JSX
runtime so the component runs inside the shared wrapper (lifecycle +
store-driven re-render), exactly as a JSX-rendered child would. Returns
the props object — in Svelte 5 `mount` returns the component's exports;
here the props object is the surface (and it carries the disposer used by
`unmount`).

```tsx
import { mount, unmount } from '@pyreon/svelte-compat'

function App(props: { label: string }) {
  return <div id="app">{props.label}</div>
}

const instance = mount(App, {
  target: document.getElementById('root')!,
  props: { label: 'hello' },
})

// later
unmount(instance)
```

`context` holds the contexts the component starts with, as `getContext` and
`hasContext` read them.

### `unmount`

```ts
function unmount(mounted: Record<symbol, unknown>): void
```

Disposes a component previously mounted with `mount`. Pass the object
returned by `mount`. Calling it on an object that was never mounted is a
safe no-op.

### `flushSync`

```ts
function flushSync<T>(fn?: () => T): T | undefined
```

Runs `fn` (if provided) and returns its result. Before it returns, the
components that wait for a re-render have rendered and the `onMount` callbacks
that wait have run, so the page is up to date in the next line.

```ts
import { flushSync } from '@pyreon/svelte-compat'

flushSync(() => items.update((all) => [...all, item]))
list.scrollTop = list.scrollHeight // the new row is on the page
```

In a component body and in a `ref` callback it only runs `fn`: the page is
being built there.

## Control flow

`Show`, `For`, `Switch`, `Match`, `Suspense`, and `ErrorBoundary` are
re-exported from `@pyreon/core` and are recognized as native components
by the compat JSX runtime — they are **not** wrapped, so they keep their
own internal reactivity. Svelte's own control flow is block syntax
(`{#if}` / `{#each}` / `{#await}`), which is a compiler construct with no
runtime import; use these Pyreon components in JSX instead.

```tsx
import { Show, For, Switch, Match } from '@pyreon/svelte-compat'

function List(props: { items: () => Item[]; status: () => string }) {
  return (
    <Switch fallback={<p>idle</p>}>
      <Match when={() => props.status() === 'loading'}>
        <Spinner />
      </Match>
      <Match when={() => props.status() === 'ready'}>
        <Show when={() => props.items().length > 0} fallback={<p>empty</p>}>
          <ul>
            <For each={props.items} by={(i) => i.id}>
              {(item) => <li>{item.name}</li>}
            </For>
          </ul>
        </Show>
      </Match>
    </Switch>
  )
}
```

| Svelte block       | Pyreon control-flow component |
| ------------------ | ----------------------------- |
| `{#if}` / `{:else}` | `<Show when fallback>`        |
| `{#each}`          | `<For each by>`               |
| `{#if}` chains     | `<Switch>` + `<Match when>`   |
| `{#await}`         | A store that holds the state, and `<Show>` or `<Switch>`. `<Suspense>` waits for [lazy components](/docs/core) only |
| `<svelte:boundary>`| `<ErrorBoundary fallback>`    |

## Pyreon components in a Svelte compat app

Components from `@pyreon/*` packages work as they are. Put `nativeCompat` around a component that you write for Pyreon yourself, see [Pyreon components in compat apps](/docs/native-compat#your-own-pyreon-components).

## Migration

### Rune syntax — `$state` / `$derived` / `$effect`

Runes are compiler syntax, so there is nothing to import. For state that a compat component shows, use a store: `$state` becomes `writable`, `$derived` becomes `derived`.

```ts
// Svelte 5
let count = $state(0)
let doubled = $derived(count * 2)
$effect(() => console.log(doubled))
```

```ts
// Here
const count = writable(0)
const doubled = derived(count, (n) => n * 2)
doubled.subscribe((value) => console.log(value))
```

In a component written for Pyreon itself, the matching names are:

| Svelte 5 rune                  | Pyreon equivalent                                        |
| ------------------------------ | -------------------------------------------------------- |
| `$state(v)`                    | `signal(v)` — read `s()`, write `s.set(v)`               |
| `$derived(expr)`               | `computed(() => expr)`                                   |
| `$effect(() => …)`             | `effect(() => …)`                                        |
| `$props()`                     | the component's `props` argument                         |
| `$bindable()`                  | a `signal` passed down + a callback prop                 |

### The `$:` reactive label

Svelte 3 and 4 write the same thing with `$:`. A value becomes a `derived` store, a side effect becomes a subscription:

```ts
// Svelte: $: doubled = count * 2
const doubled = derived(count, (n) => n * 2)

// Svelte: $: console.log(count)
count.subscribe((value) => console.log(value))
```

### Stores

Store code ports with **zero changes** beyond the import path. The store
contract — `subscribe(run, invalidate?) → unsubscribe`, lazy
`start(set, update?) → stop`, two-phase `invalidate` → `run`, immediate
initial subscriber call, `safe_not_equal` change detection — matches
Svelte exactly.

```ts
// Before
import { writable, derived, get } from 'svelte/store'
// After — same code, new path
import { writable, derived, get } from '@pyreon/svelte-compat/store'
```

### Migration checklist

1. **Stores** — swap `svelte/store` → `@pyreon/svelte-compat/store`. No
   code changes; the store contract is identical.
2. **Lifecycle** — swap `svelte` → `@pyreon/svelte-compat`. `onMount` /
   `onDestroy` / `tick` are exact. Audit `beforeUpdate` / `afterUpdate`:
   they map to a post-first-render hook, not per-tick (see the boundary).
3. **Context** — `setContext` / `getContext` / `hasContext` /
   `getAllContexts` port directly.
4. **Events** — `createEventDispatcher` ports, but the parent must pass
   the handler as a prop (`onFoo` / `on:foo`); there is no `on:foo`
   bubbling across levels.
5. **`$store`** — subscribe into a variable of the component, and keep the
   store itself outside of it.
6. **Runes and `$:`** — compiler syntax, not imports. Use `writable` and
   `derived`, see [above](#rune-syntax-state-derived-effect).
7. **`.svelte` files** — there is no SFC compiler. Write components as
   plain functions returning JSX.
8. **Control flow** — replace `{#if}` and `{#each}` with `<Show>` and `<For>`.
   For `{#await}`, keep the state in a store.
9. **Svelte 5 `mount` / `unmount` / `flushSync`** — port directly; the
   shapes match.

## API Reference

### `svelte/store`

| API                          | Signature                                                                         | Behavior                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `writable(value?, start?)`   | `(value?: T, start?: StartStopNotifier<T>) => Writable<T>`                         | Readable + `set` / `update`. Signal-free subscriber `Set`. `start` is the lazy `0→1` / `1→0` notifier. `safe_not_equal` dedup (objects/functions always notify). |
| `readable(value?, start?)`   | `(value?: T, start?: StartStopNotifier<T>) => Readable<T>`                         | A `writable` with `set` / `update` hidden.                                                                        |
| `readonly(store)`            | `(store: Readable<T>) => Readable<T>`                                              | A read-only view of a store exposing only `subscribe`.                                                            |
| `derived(stores, fn, init?)` | `(stores, fn, initialValue?) => Readable<T>`                                       | Single store or array; sync `(values) => T` or async `(values, set, update?) => stop`. Form chosen by `fn`'s arity. |
| `get(store)`                 | `(store: Readable<T>) => T`                                                        | Synchronous one-shot read (subscribe + immediately unsubscribe).                                                  |

### `svelte` lifecycle / context / events / client

| API                              | Signature                                                          | Behavior                                                                                                |
| -------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `onMount(fn)`                    | `(fn: () => (() => void) \| void) => void`                        | Runs after first render. A returned function runs on destroy. Hook-index-stable (registers once).        |
| `onDestroy(fn)`                  | `(fn: () => void) => void`                                        | Runs on unmount. Hook-index-stable.                                                                      |
| `beforeUpdate(fn)`               | `(fn: () => void) => void`                                        | Runs once before the first render commits (see boundary — not per-tick).                                 |
| `afterUpdate(fn)`                | `(fn: () => void) => void`                                        | Runs after the first render, on top of `onMount` (see boundary — not per-tick).                          |
| `tick()`                         | `() => Promise<void>`                                            | Resolves after the current microtask.                                                                    |
| `untrack(fn)`                    | `(fn: () => T) => T`                                             | Runs `fn`; what it reads is not followed.                                                               |
| `setContext(key, context)`       | `(key: unknown, context: T) => T`                                | Sets a value for this component and those below it; returns it.                                          |
| `getContext(key)`                | `(key: unknown) => T`                                            | Reads the nearest value set for `key`.                                                                    |
| `hasContext(key)`                | `(key: unknown) => boolean`                                      | Whether `key` was set here or above, also to `undefined`.                                                |
| `getAllContexts()`               | `() => Map<unknown, unknown>`                                    | The contexts of this component as a `Map`, with those it inherits.                                       |
| `createContext()`                | `() => [get, set, has]`                                          | One typed context without a key; `get` throws when it was not set.                                       |
| `createEventDispatcher()`        | `() => (type, detail?) => boolean`                              | Returns `dispatch(type, detail?)`; forwards to the parent's `on<Type>` / `on:<type>` / `on<type>` prop with a `CustomEvent`; returns `!defaultPrevented`. |
| `mount(Component, options)`      | `(Component, { target, props?, context? }) => P`                | Svelte-5 client API — mounts a component into `target`; returns the props object (carries the disposer). |
| `unmount(mounted)`               | `(mounted: Record<symbol, unknown>) => void`                    | Disposes a component mounted via `mount`; no-op on a non-mounted object.                                 |
| `flushSync(fn?)`                 | `(fn?: () => T) => T \| undefined`                              | Runs `fn`, then the re-renders and `onMount` callbacks that wait; returns the result of `fn`.            |

### Control flow (re-exported from `@pyreon/core`)

| Export          | Replaces (Svelte block)         |
| --------------- | ------------------------------- |
| `Show`          | `{#if}` / `{:else}`             |
| `For`           | `{#each}`                       |
| `Switch`        | `{#if}` chains                  |
| `Match`         | a `{#if}` branch                |
| `Suspense`      | `{#await}`                      |
| `ErrorBoundary` | `<svelte:boundary>`             |

### Types

| Type                  | Shape                                                                |
| --------------------- | -------------------------------------------------------------------- |
| `Readable<T>`         | `{ subscribe(run, invalidate?): Unsubscriber }`                      |
| `Writable<T>`         | `Readable<T> & { set(value): void; update(updater): void }`          |
| `Subscriber<T>`       | `(value: T) => void`                                                 |
| `Invalidator<T>`      | `(value?: T) => void`                                                |
| `Unsubscriber`        | `() => void`                                                         |
| `Updater<T>`          | `(value: T) => T`                                                    |
| `StartStopNotifier<T>`| `(set, update) => Unsubscriber \| void` — lazy notifier, runs on first subscriber |

## Documented boundaries

- **No `.svelte` SFC compiler, no rune / `$:` syntax.** `$state` /
  `$derived` / `$effect` / `$:` / the `$store` auto-subscription sugar
  are compiler constructs, not runtime imports — there is no shim. Use
  stores and `.subscribe()` instead (see [Migration](#migration)).
- **`beforeUpdate` / `afterUpdate`** map to a post-first-render hook, not
  Svelte's per-tick timing — the wrapper re-renders by teardown + rebuild
  (no per-update diff). They do not re-fire on each store-driven
  re-render. Most Svelte interop uses `onMount` / `onDestroy`, which are
  exact.
- **`createEventDispatcher`** forwards to the parent's matching prop
  (`onFoo` / `on:foo` / `onfoo`) — no bubbling across component levels,
  no `on:foo` compiler forwarding.
- **Stores are signal-free** — a faithful Svelte subscriber `Set`, not a
  Pyreon signal. The re-render of a component subscribing to a store is a
  teardown + rebuild, not a fine-grained per-binding patch.
- **The component body runs on every re-render** — `onDestroy` and an
  `onMount` cleanup run once, on removal, as the latest render's closure;
  a resource created in the body is created again on each re-render.
  Create it in `onMount` (see [Key Differences](#key-differences-from-svelte)).

## See also

- [Pyreon components in compat apps](/docs/native-compat)
- [React Compat](/docs/react-compat) ·
  [Preact Compat](/docs/preact-compat) ·
  [Vue Compat](/docs/vue-compat) ·
  [Solid Compat](/docs/solid-compat)
- [Reactivity primitives](/docs/reactivity) — `signal` / `computed` /
  `effect` for new Pyreon code

---
title: '@pyreon/solid-compat'
description: SolidJS-compatible reactive API that runs on Pyreon's reactive engine.
---

`@pyreon/solid-compat` runs Solid 1 components on Pyreon: signals, effects, stores, control flow, `render` and `hydrate`. Most components keep their code. A few everyday Solid forms need a small change, and they are all listed under [What to change](#what-to-change).

<PackageBadge name="@pyreon/solid-compat" href="/docs/solid-compat" />

:::note
This layer follows the API of **Solid 1**. Solid 2 has other names and is not covered. If you install Solid for its types, take version 1: `npm install -D solid-js@1`. The layer is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release.
:::

## Installation

:::code-group

```bash [npm]
npm install @pyreon/solid-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/solid-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/solid-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
pnpm add -D vite @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/solid-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
yarn add -D vite @pyreon/vite-plugin
```

:::

## Quick Start

**1. Turn the layer on** in the Vite config:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'solid' })] })
```

The option points every import from `solid-js`, `solid-js/web` and `solid-js/store` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the page keeps showing the first value.

**2. Keep your code.** The imports stay as they are:

```tsx title="src/main.tsx"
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

You can also import from `@pyreon/solid-compat` directly, which is the same code. The examples below do that.

**With TypeScript**, set `"jsxImportSource": "@pyreon/solid-compat"` in `tsconfig.json`, and add a `src/compat.d.ts` that gives the imports of `solid-js` the types of this package, see [Compat layers](/docs/typescript#compat-layers). A new project made with `--compat solid` has both.

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## What to change

These forms work in Solid and not here. Each one has a small replacement:

| In Solid | Here |
| --- | --- |
| `let box` with `ref={box}` | A function: `ref={(element) => { box = element }}` |
| `{count()}` for a signal from outside the component, and every `{store.name}` | A function: `{() => count()}`, `{() => store.name}` ([#5450](https://github.com/pyreon/pyreon/issues/5450)) |
| `let nextId = 1` or a timer in the component body | Move it outside the component or into `createEffect`. The body runs again on every change. |

### Signals made outside a component

A signal, memo or store that is made outside a component, for example in a module, updates the page only where you read it in a function. This is the difference from Solid that is easiest to miss: `{count()}` shows the first value and never changes, without a warning.

```tsx
export const [count, setCount] = createSignal(0) // in a module

<p>{count()}</p> // never updates
<p>{() => count()}</p> // updates
<p title={() => `${count()} items`} /> // updates
<Show when={() => count() > 0}>…</Show> // updates
```

A memo made inside a component does not help: `{double()}` stays too when only the outside signal changes. A signal made inside the component needs no function.

## Key Differences from SolidJS

**A component runs again when one of its signals changes.** Solid runs a component once and then updates single DOM nodes. This layer runs the whole component body again and updates its output. Effects, memos and signals keep their state between runs. A plain variable in the body starts again.

| | Solid | `@pyreon/solid-compat` |
| --- | --- | --- |
| Update after a change | The DOM nodes that read the signal | The component that owns the signal |
| `createEffect` | Runs after the DOM is updated | Runs before. Use `requestAnimationFrame` in it to read or scroll the new DOM |
| `createRenderEffect`, `createComputed` | Their own timing | In a browser the same as `createEffect`. On a server they run once, `createEffect` does not |
| `useTransition`, `startTransition` | Can keep the old screen while the new one loads | Run at once, `isPending()` is always `false`. A resource that asks again inside one shows no fallback, see [Transitions](#transitions) |
| `mergeProps`, `splitProps` | Keep reactive props reactive | The same |

An empty text, `0` or `NaN` switches a boolean attribute off, as an expression does in Solid: `disabled={error()}` without an error is a button that works. JSX can't tell `disabled=""` from that, so write `disabled` where the attribute is meant to be there.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/solid-compat` keeps the child's `createSignal` state by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though: `onMount` does not run again (and `onCleanup` does not run, since the child lives on), so an element captured in `onMount` is left detached. A component's `onCleanup` runs once, when it is removed. Its body runs again on every re-render, so each render registers its `onCleanup` again: the latest render's closure is the one that runs, and one registered in a branch that no longer runs is kept and runs on removal too. A child that was removed and is shown again starts fresh, with its own `onMount`. The component body runs again on every parent re-render, so create timers and subscriptions in `createEffect`, not in the body: a timer the body starts on each render is cleared only by the cleanup of the render that is current when the component is removed. SolidJS keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

The component's own elements are made again too, so an element ref gets the new element on each update. A ref that writes a signal the component shows renders it once more when its element appears, and then no more. As in Solid, a ref is never called with `null`.

What works today:

- Keep state that must survive in a store, or in a signal created outside the component, and read it from the child in a function, `{() => count()}`.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Pyreon's own hooks in a component

`useHead()`, `useQuery()`, `onMount()`, `effect()` and the other hooks of Pyreon work in a component of this layer. When the state of the component changes, its body runs again and calls them all again. There are two kinds.

**The hooks of `@pyreon/hooks`, and `useSubscription()` and `useSSE()`, last as long as the component calls them.** A timer goes on, a debounced callback keeps its last call, `useToggle()` keeps its state, and a connection stays open. A callback is that of the last run, and a value they start with, such as the one of `useCounter(1)`, counts once. Two calls of the same hook are told apart by their order: do not call one of them in an `if`.

Read what such a hook gives in a function: `{() => size().width}`. The body runs again for the component's own state only, so `{size().width}` keeps the first value.

**`onMount()`, `effect()` and what is made of them (`useHead()`, `useQuery()`, `useStorage()`, `useUpdateEffect()`) belong to one run of the body.** What the last run set up ends, and the new run sets it up anew.

`onMount()` runs again after every run of the body. To load data once, use `onMount()` of `solid-js`. `useQuery()` asks the server again on every run too, unless its data is still fresh: with the default `staleTime` of 0 it never is, so set a `staleTime`.

So a `signal()` or a `useForm()` made in the body starts over when that happens. Keep state that has to last in `createSignal()`. A component marked with [`nativeCompat()`](/docs/native-compat) runs its body once, as in Pyreon, until a component around it renders again. It cannot use the hooks of this layer.

## API Reference

### Signals

#### `createSignal`

```ts
function createSignal<T>(): [SignalGetter<T | undefined>, SignalSetter<T | undefined>]
function createSignal<T>(initialValue: T): [SignalGetter<T>, SignalSetter<T>]
function createSignal<T>(): [SignalGetter<T | undefined>, SignalSetter<T | undefined>]

type SignalGetter<T> = () => T
type SignalSetter<T> = (v: T | ((prev: T) => T)) => void
```

Creates a reactive signal. Returns a `[getter, setter]` tuple -- the same pattern as SolidJS.

```tsx
const [count, setCount] = createSignal(0)

count() // read (tracked)
setCount(5) // set directly
setCount((prev) => prev + 1) // updater function
```

**Common signal patterns:**

```tsx
// Boolean toggle
const [open, setOpen] = createSignal(false)
const toggle = () => setOpen((prev) => !prev)

// Array state
const [items, setItems] = createSignal<string[]>([])
const addItem = (item: string) => setItems((prev) => [...prev, item])
const removeItem = (index: number) => setItems((prev) => prev.filter((_, i) => i !== index))

// Object state
const [user, setUser] = createSignal<User | null>(null)
const updateName = (name: string) => setUser((prev) => (prev ? { ...prev, name } : null))

// Derived state via createMemo
const [firstName, setFirstName] = createSignal('Alice')
const [lastName, setLastName] = createSignal('Smith')
const fullName = createMemo(() => `${firstName()} ${lastName()}`)
```

**Signal as a reactive data source for components:**

```tsx
// Parent passes a signal getter to child -- child reads it reactively
function Parent() {
  const [count, setCount] = createSignal(0)
  return (
    <div>
      <Display count={count} />
      <button onClick={() => setCount((prev) => prev + 1)}>+1</button>
    </div>
  )
}

function Display(props: { count: () => number }) {
  return <span>Count: {props.count()}</span>
}
```

### Effects

**On a server**, as in Solid, `createEffect` and `onMount` do not run. `createMemo`, `createRenderEffect` and `createComputed` run once and do not follow later changes. A resource that is still loading is `undefined` in them, and a resource that depends on it waits. Content inside `<Suspense>` waits for its data, see [Resources and Suspense](#resources-and-suspense). Read `user()?.name` in a memo, not `user().name`: an error in one of the three fails the page. An `onCleanup` runs when the request ends: after the render, or at the end of your own `runWithRequestContext`.

#### `createEffect`

```ts
function createEffect(fn: () => void): void
```

In a browser it runs `fn` immediately and re-runs it whenever any signal read inside `fn` changes. It does not run while a server renders a page, as in Solid. Backed by Pyreon's `effect()`.

```tsx
createEffect(() => {
  console.log('Count changed to', count())
})
```

**Effect with DOM manipulation:**

```tsx
function AutoScroll(props: { messages: () => Message[] }) {
  let box: HTMLElement | null = null

  createEffect(() => {
    props.messages() // run again for every new message

    // The new message is in the DOM one frame later.
    requestAnimationFrame(() => box?.scrollTo({ top: box.scrollHeight }))
  })

  return (
    <div
      class="messages"
      ref={(element) => {
        box = element
      }}
    >
      {() => props.messages().map((message) => <p>{message.text}</p>)}
    </div>
  )
}
```

**Effect with cleanup pattern:**

```tsx
function WebSocketComponent(props: { url: () => string }) {
  const [messages, setMessages] = createSignal<string[]>([])

  createEffect(() => {
    const wsUrl = props.url()
    const ws = new WebSocket(wsUrl)

    ws.onmessage = (e) => {
      setMessages((prev) => [...prev, e.data])
    }

    // Closes the previous socket before the effect re-runs for a new URL,
    // and the last one on unmount -- exactly as in Solid
    onCleanup(() => ws.close())
  })

  return <ul>{() => messages().map((m) => <li>{m}</li>)}</ul>
}
```

#### `createRenderEffect`

```ts
function createRenderEffect(fn: () => void): void
```

In a browser the same as `createEffect`: Solid runs it earlier than other effects, this layer makes no difference between the two. On a server it runs once, and `createEffect` does not.

```tsx
createRenderEffect(() => {
  console.log(`${count()} items`)
})
```

#### `createComputed`

Alias for `createRenderEffect`. This is Solid's deprecated legacy API, kept for compatibility with older Solid codebases.

### Derived Values

#### `createMemo`

```ts
function createMemo<T>(
  fn: (prev?: T) => T,
  initialValue?: T,
  options?: { equals?: false | ((prev: T, next: T) => boolean) },
): () => T
```

Creates a computed derived value. Returns a getter function. As in Solid it is eager: it runs once when created and again whenever a tracked dependency changes (reads in between return the cached value). With the `(prev) => next` form, `prev` is the value of the previous run. `equals` tells when a new value is the old one, so that nothing which reads the memo runs again.

```tsx
const [count, setCount] = createSignal(3)
const doubled = createMemo(() => count() * 2)

doubled() // 6
setCount(10)
doubled() // 20
```

**Complex derived state:**

```tsx
const [todos, setTodos] = createSignal<Todo[]>([])
const [filter, setFilter] = createSignal<'all' | 'active' | 'done'>('all')

const filteredTodos = createMemo(() => {
  const list = todos()
  switch (filter()) {
    case 'active':
      return list.filter((t) => !t.done)
    case 'done':
      return list.filter((t) => t.done)
    default:
      return list
  }
})

const stats = createMemo(() => ({
  total: todos().length,
  active: todos().filter((t) => !t.done).length,
  done: todos().filter((t) => t.done).length,
}))
```

**Chained memos:**

```tsx
const [products, setProducts] = createSignal<Product[]>([])
const [search, setSearch] = createSignal('')
const [sort, setSort] = createSignal<'name' | 'price'>('name')
const [page, setPage] = createSignal(0)

// Each memo only recalculates when its direct deps change
const searched = createMemo(() => {
  const q = search().toLowerCase()
  return q ? products().filter((p) => p.name.toLowerCase().includes(q)) : products()
})

const sorted = createMemo(() => {
  const key = sort()
  return [...searched()].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0))
})

const paginated = createMemo(() => {
  const start = page() * 20
  return sorted().slice(start, start + 20)
})

const totalPages = createMemo(() => Math.ceil(sorted().length / 20))
```

### Ownership and Scoping

#### `createRoot`

```ts
function createRoot<T>(fn: (dispose: () => void) => T): T
```

Creates a new reactive scope. The `dispose` callback stops all effects and computations created within the scope. Essential for top-level reactive code outside of components.

```tsx
createRoot((dispose) => {
  const [count, setCount] = createSignal(0)
  createEffect(() => console.log(count()))

  // Later: stop all tracking
  setTimeout(dispose, 5000)
})
```

**Top-level reactive store:**

```tsx
// Global reactive state -- must be wrapped in createRoot
const appState = createRoot((dispose) => {
  const [user, setUser] = createSignal<User | null>(null)
  const [theme, setTheme] = createSignal<'light' | 'dark'>('light')

  const isLoggedIn = createMemo(() => user() !== null)

  return {
    user,
    setUser,
    theme,
    setTheme,
    isLoggedIn,
    dispose, // for cleanup
  }
})

// Use in components
function Header() {
  return (
    <header class={appState.theme()}>
      <Show when={appState.isLoggedIn} fallback={<LoginButton />}>
        <UserMenu user={appState.user} />
      </Show>
    </header>
  )
}
```

#### `getOwner` / `runWithOwner`

```ts
function getOwner(): EffectScope | null
function runWithOwner<T>(owner: EffectScope | null, fn: () => T): T
```

Capture the current reactive scope and run code within it later. Useful for effects created asynchronously (e.g., after an `await`).

```tsx
const owner = getOwner()

setTimeout(() => {
  // Without runWithOwner, this effect would be unowned (leaked)
  runWithOwner(owner, () => {
    createEffect(() => console.log('Still tracked in the original scope!'))
  })
}, 1000)
```

**Async data loading with owner preservation:**

```tsx
function AsyncLoader(props: { url: () => string }) {
  const [data, setData] = createSignal<any>(null)
  const owner = getOwner()

  createEffect(() => {
    const url = props.url()

    fetch(url)
      .then((r) => r.json())
      .then((result) => {
        // Run in the component's scope so effects are properly tracked
        runWithOwner(owner, () => {
          setData(result)
        })
      })
  })

  return () => (data() ? <SalesTable data={data} /> : <Loading />)
}
```

### Explicit Dependency Tracking

#### `on`

```ts
function on<S, V>(
  deps: (() => S) | readonly (() => S)[],
  fn: (input: S, prevInput: S | undefined, prev: V | undefined) => V,
): () => V | undefined
```

Creates an explicit dependency tracker. Returns a function that, when called inside `createEffect`, tracks only the specified `deps` and runs `fn` with the current input, previous input, and previous return value.

```tsx
const [a, setA] = createSignal(1)
const [b, setB] = createSignal(10)

// Only tracks `a` -- changes to `b` do not re-run the effect
createEffect(
  on(a, (value, prev) => {
    console.log(`a changed from ${prev} to ${value}`)
    console.log('b is', b()) // reading b does NOT create a dependency
  }),
)

setA(2) // effect runs
setB(20) // effect does NOT run
```

**Multiple dependencies:**

```tsx
const [firstName, setFirstName] = createSignal('Alice')
const [lastName, setLastName] = createSignal('Smith')

createEffect(
  on([firstName, lastName], (values, prevValues) => {
    const [first, last] = values
    console.log(`Name: ${first} ${last}`)
    if (prevValues) {
      console.log(`Was: ${prevValues[0]} ${prevValues[1]}`)
    }
  }),
)
```

**Using `on` with accumulator pattern:**

```tsx
const [count, setCount] = createSignal(0)

createEffect(
  on(count, (value, _prev, accumulator) => {
    const sum = (accumulator ?? 0) + value
    console.log(`Running sum: ${sum}`)
    return sum // returned value becomes `accumulator` on next run
  }),
)
```

#### `untrack`

```ts
function untrack<T>(fn: () => T): T
```

Runs `fn` without tracking any signal reads. Maps to Pyreon's `runUntracked`.

```tsx
createEffect(() => {
  const tracked = count()
  const untracked = untrack(() => other())
  // Only re-runs when count() changes, not other()
  console.log(tracked, untracked)
})
```

**Common untrack patterns:**

```tsx
// Log current state without tracking it
createEffect(() => {
  const newValue = count()
  untrack(() => {
    console.log('Previous state snapshot:', {
      items: items(),
      filter: filter(),
    })
  })
  console.log('Count is now:', newValue)
})

// Read a config value once
createEffect(() => {
  const data = fetchedData()
  const config = untrack(() => appConfig())
  updateChart(data, config) // only re-runs when fetchedData changes
})
```

### Batching

#### `batch`

```ts
function batch<T>(fn: () => T): T
```

Groups multiple signal writes into a single reactive flush. Prevents intermediate states from triggering effects.

```tsx
batch(() => {
  setName('Alice')
  setAge(30)
  setRole('admin')
})
// Effects see all three changes at once
```

**Batch in event handlers:**

```tsx
function TodoItem(props: { todo: Todo; onToggle: () => void }) {
  return (
    <div
      onClick={() => {
        batch(() => {
          props.onToggle()
          setLastAction('toggle')
          setLastActionTime(Date.now())
        })
      }}
    >
      {props.todo.text}
    </div>
  )
}
```

### Lifecycle

#### `onMount`

```ts
function onMount(fn: () => (() => void) | void): void
```

Runs `fn` once, after the component is on the page. The component owns what `fn` starts, as in Solid: an `onCleanup` in it runs, and the effects and memos made in it end, when the component is removed.

```tsx
function AutoFocus() {
  let input: HTMLInputElement | null = null

  onMount(() => input?.focus())

  return (
    <input
      ref={(element) => {
        input = element
      }}
    />
  )
}
```

#### `onCleanup`

```ts
function onCleanup(fn: () => void): void
```

Registers a cleanup on the current owner, as in Solid: inside `createEffect` it runs before each re-run and when the effect is disposed; in a component body it runs on unmount; inside `createRoot` it runs when the root is disposed. One difference: in a browser, a root made in the body of a component leaves its cleanups to the component, because the body runs again on each change.

```tsx
function Timer() {
  const [elapsed, setElapsed] = createSignal(0)

  createEffect(() => {
    const id = setInterval(() => setElapsed((previous) => previous + 1), 1000)
    onCleanup(() => clearInterval(id))
  })

  return <p>Elapsed: {elapsed()}s</p>
}
```

The same works for a listener or a subscription:

```tsx
function LiveOrders(props: { channel: string }) {
  const [orders, setOrders] = createSignal<string[]>([])

  createEffect(() => {
    const source = new EventSource(`/api/orders/${props.channel}`)
    source.onmessage = (event) => setOrders((previous) => [...previous, event.data])
    onCleanup(() => source.close())
  })

  return (
    <ul>
      {orders().map((order) => (
        <li>{order}</li>
      ))}
    </ul>
  )
}
```

### Selection

#### `createSelector`

```ts
function createSelector<T, U = T>(
  source: () => T,
  matches?: (key: U, value: T) => boolean,
): (key: U) => boolean
```

Creates an O(1) selector. Returns a function that returns `true` when `key` equals the current source value, or when your own comparison says so. Only the previously-selected and newly-selected keys are notified on change -- ideal for large lists.

```tsx
const [selectedId, setSelectedId] = createSignal(1)
const isSelected = createSelector(() => selectedId())

isSelected(1) // true
isSelected(2) // false

setSelectedId(2)
isSelected(1) // false
isSelected(2) // true
// Only the effects for id=1 and id=2 re-ran

// With a comparison of its own: more than one can be selected
const isChecked = createSelector(checkedIds, (id: number, ids) => ids.has(id))
```

**Selectable list:**

```tsx
function SelectableList(props: { items: () => Item[] }) {
  const [selectedId, setSelectedId] = createSignal<number | null>(null)
  const isSelected = createSelector(() => selectedId())

  return (
    <ul>
      <For each={props.items} by={(item) => item.id}>
        {(item) => (
          <li
            class={isSelected(item.id) ? 'selected' : ''}
            onClick={() => setSelectedId(item.id)}
          >
            {item.name}
          </li>
        )}
      </For>
    </ul>
  )
}
```

### Props Utilities

#### `mergeProps`

```ts
function mergeProps<T extends unknown[]>(...sources: T): MergeProps<T>
```

Merges multiple prop objects into one. Preserves reactive getters (property descriptors) from source objects. Later sources override earlier ones.

```tsx
const defaults = { color: 'red', size: 10, weight: 'normal' }
const overrides = { size: 20, weight: 'bold' }
const merged = mergeProps(defaults, overrides)
// { color: 'red', size: 20, weight: 'bold' }
```

**Using mergeProps for default props:**

```tsx
function Button(rawProps: {
  variant?: 'primary' | 'secondary'
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  children?: VNodeChild
  onClick?: (e: MouseEvent) => void
}) {
  const props = mergeProps({ variant: 'primary', size: 'md', disabled: false } as const, rawProps)

  return (
    <button
      class={`btn btn-${props.variant} btn-${props.size}`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}
```

**Preserving reactive getters:**

```tsx
const dynamicProps = {
  get class() {
    return isActive() ? 'active' : 'inactive'
  },
  get disabled() {
    return isLoading()
  },
}

const merged = mergeProps({ class: 'default' }, dynamicProps)
// merged.class reads the getter, returning the reactive value
```

A prop that is `undefined` leaves the one before it, so a default holds when a parent passes `undefined`. A source may also be a function that returns props, or nothing: `mergeProps(defaults, () => settings(), props)`.

#### `splitProps`

```ts
function splitProps<T, K extends (keyof T)[][]>(
  props: T,
  ...lists: K
): [...parts: Pick<T, K[number][number]>[], rest: Omit<T, K[number][number]>]
```

Makes one part for each list of names, then one with the rest. All parts stay reactive.

```tsx
function Field(props: {
  label: string
  error?: string
  value: string
  onInput: (event: InputEvent) => void
}) {
  const [local, input] = splitProps(props, ['label', 'error'])

  return (
    <div class="field">
      <label>
        {local.label}
        <input {...input} />
      </label>
      <Show when={local.error}>
        <span class="error">{local.error}</span>
      </Show>
    </div>
  )
}
```

One call makes as many parts as you give it lists:

```tsx
function Card(props: { title: string; padding?: string; onClick?: () => void }) {
  const [content, look, rest] = splitProps(props, ['title'], ['padding'])

  return (
    <div {...rest} style={{ padding: look.padding }}>
      <h3>{content.title}</h3>
    </div>
  )
}
```

### Children Helper

#### `children`

```ts
function children(fn: () => VNodeChild): (() => ResolvedChildren) & { toArray: () => VNodeChildAtom[] }
```

Gives you the children as values, so that you can count, filter or inspect them. To put children on the page you do not need it: write `{props.children}`. Functions without arguments are called, and lists in lists become one. `toArray()` is always a list, also for one child or none. A child element is a VNode with `type` and `props`, not a DOM element as in Solid.

```tsx
function List(props: { children: VNodeChild }) {
  const resolved = children(() => props.children)

  createEffect(() => {
    console.log('Child count:', resolved.toArray().length)
  })

  return <ul>{resolved()}</ul>
}
```

**Filtering and transforming children:**

```tsx
function FilteredSlot(props: { type: string; children: VNodeChild }) {
  const resolved = children(() => props.children)

  const filtered = createMemo(() =>
    resolved
      .toArray()
      .filter((item) => typeof item === 'object' && item !== null && item.type === props.type),
  )

  return <div>{filtered()}</div>
}
```

### Lazy Loading

#### `lazy`

```ts
function lazy<P extends object>(
  loader: () => Promise<{ default: ComponentFn<P> }>,
): ComponentFn<P> & { preload: () => Promise<{ default: ComponentFn<P> }> }
```

Wraps a dynamic import for code splitting. The returned component renders `null` until the module resolves. Call `.preload()` to start loading before the component is rendered.

Loading starts on first use (first render, first `<Suspense>` check, or `.preload()`). On the server, `renderToString` and `renderToStream` wait for a chunk that has not loaded yet, so the HTML carries the real content and hydration adopts it — even when the browser's chunk has not landed yet: the server nodes stay in place and are hydrated when it does. The loader runs outside of the request, because the chunk is loaded once for all requests.

A chunk that did not load is shown as an error once and loaded again on its next use: an `ErrorBoundary` reset, a later mount, `.preload()`, or on the server the next request.

```tsx
const Dashboard = lazy(() => import('./Dashboard'))
const Settings = lazy(() => import('./Settings'))

// Preload on hover
function NavLink(props: { href: string; label: string; component: { preload: () => void } }) {
  return (
    <a href={props.href} onMouseEnter={() => props.component.preload()}>
      {props.label}
    </a>
  )
}

// Render with Suspense
;<Suspense fallback={<div class="skeleton" />}>
  <Switch>
    <Match when={() => page() === 'dashboard'}>
      <Dashboard />
    </Match>
    <Match when={() => page() === 'settings'}>
      <Settings />
    </Match>
  </Switch>
</Suspense>
```

### Context

#### `createContext` / `useContext`

```ts
function createContext<T>(defaultValue: T): Context<T>
function createContext<T>(): Context<T | undefined>
function useContext<T>(context: Context<T>): T
```

As in Solid: the context has a `Provider`, and `useContext` reads the nearest value above. It returns the default when there is none, or when the value is `undefined`. A context of `@pyreon/core` works in `useContext` too.

```tsx
const CounterContext = createContext({ count: () => 0, increment: () => {} })

function CounterProvider(props: { children?: VNodeChild }) {
  const [count, setCount] = createSignal(0)
  const increment = () => setCount((previous) => previous + 1)

  return (
    <CounterContext.Provider value={{ count, increment }}>
      {props.children}
    </CounterContext.Provider>
  )
}

function CounterButton() {
  const { count, increment } = useContext(CounterContext)

  return <button onClick={increment}>Count: {count()}</button>
}
```

### Control Flow Components

`<Show>`, `<For>`, `<Index>`, `<Switch>` and `<Match>` take the props and children they have in Solid. `when` and `each` also take a function. Inside a component use either form for its own signals. For a signal made outside, only the function updates.

#### `Show`

Conditionally renders children when `when` is truthy. Optionally renders a `fallback` when falsy.

```tsx
<Show when={() => user()} fallback={<LoginPage />}>
  <Dashboard user={user} />
</Show>

// Nested conditions
<Show when={() => isAuthenticated()}>
  <Show when={() => hasPermission('admin')} fallback={<AccessDenied />}>
    <AdminPanel />
  </Show>
</Show>

// The value, as a function. With `keyed` it is the value itself.
<Show when={user()}>{(user) => <p>{user().name}</p>}</Show>
```

#### `For`

Renders a list. An item keeps its row while it is in the list. A row that takes the index is rendered again when it moves.

```tsx
<For each={items()} fallback={<p>No items</p>}>
  {(item, index) => (
    <div class="item">
      <span>{index() + 1}</span>
      <span>{item.name}</span>
    </div>
  )}
</For>
```

**`by`, for items that are new objects each time.** The items of an answer from a server are all new objects, and in a `createStore` list the one that changed is. Its row is made again. Give `<For>` a key and the row stays, with what is in it, such as the text somebody types into an input. A row that stays keeps the item it was made with. An item of a store always has the values of now, so read them in a function:

```tsx
<For each={state.users} by={(user) => user.id}>
  {(user) => <li>{() => user.name}</li>}
</For>
```

**For with complex items:**

```tsx
function UserTable(props: { users: () => User[] }) {
  const [sortBy, setSortBy] = createSignal<keyof User>('name')

  const sortedUsers = createMemo(() =>
    [...props.users()].sort((a, b) => String(a[sortBy()]).localeCompare(String(b[sortBy()]))),
  )

  return (
    <table>
      <thead>
        <tr>
          <th onClick={() => setSortBy('name')}>Name</th>
          <th onClick={() => setSortBy('email')}>Email</th>
          <th onClick={() => setSortBy('role')}>Role</th>
        </tr>
      </thead>
      <tbody>
        <For each={sortedUsers} by={(u) => u.id}>
          {(user) => (
            <tr>
              <td>{user.name}</td>
              <td>{user.email}</td>
              <td>{user.role}</td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}
```

#### `Index`

Renders a list by place: the row of a place stays while the list is long enough, and `item()` is what is there now. Use it for lists of strings or numbers.

```tsx
<Index each={names()} fallback={<p>No names</p>}>
  {(name, i) => (
    <li>
      {i + 1}. {name()}
    </li>
  )}
</Index>
```

Only the rows whose item changed are rendered again. They are new elements then, while Solid changes the text in the old ones: an `<input>` in such a row loses the focus when its own item changes.

`mapArray(list, fn, { fallback })` and `indexArray(list, fn, { fallback })` do the same outside JSX. An `undefined`, `null` or `false` list is an empty one.

#### `Switch` / `Match`

Multi-branch conditional rendering. Evaluates `Match` children in order; renders the first whose `when()` is truthy.

```tsx
<Switch fallback={<p>Unknown status</p>}>
  <Match when={() => status() === 'loading'}>
    <Spinner />
  </Match>
  <Match when={() => status() === 'error'}>
    <ErrorMessage error={error} />
  </Match>
  <Match when={() => status() === 'ready'}>
    <Content data={data} />
  </Match>
</Switch>
```

**Route-like pattern:**

```tsx
function Router() {
  const [path, setPath] = createSignal(window.location.pathname)

  createEffect(() => {
    const handler = () => setPath(window.location.pathname)
    window.addEventListener('popstate', handler)
    onCleanup(() => window.removeEventListener('popstate', handler))
  })

  return (
    <Switch fallback={<NotFound />}>
      <Match when={() => path() === '/'}>
        <Home />
      </Match>
      <Match when={() => path() === '/about'}>
        <About />
      </Match>
      <Match when={() => path().startsWith('/user/')}>
        <UserProfile id={() => path().split('/')[2]} />
      </Match>
    </Switch>
  )
}
```

#### `Suspense`

Shows the fallback until its content is there: a [`lazy`](#lazy) component, an async one, or a resource it reads, see [Resources and Suspense](#resources-and-suspense).

```tsx
const Dashboard = lazy(() => import('./Dashboard'))

const Page = () => (
  <Suspense fallback={<p>Loading…</p>}>
    <Dashboard />
  </Suspense>
)
```

#### `SuspenseList`

Accepted so Solid code that uses it runs: its children render, and each `<Suspense>` inside shows its fallback until its own component has loaded. The reveal coordination (`revealOrder`, `tail`) is not implemented; passing either warns once in development.

#### `ErrorBoundary`

Catches errors in its subtree and renders a fallback.

```tsx
<ErrorBoundary
  fallback={(err, reset) => (
    <div class="error">
      <p>Error: {String(err)}</p>
      <button onClick={reset}>Retry</button>
    </div>
  )}
>
  <UnstableComponent />
</ErrorBoundary>
```

### Dynamic Components

#### `Dynamic`

A component or an element that is chosen while the page runs. The other props go to it. While `component` is `undefined`, nothing is shown.

```tsx
import { Dynamic } from '@pyreon/solid-compat'

function App(props: { as: 'h1' | 'h2' }) {
  // Renders <h1> or <h2> depending on props.as
  return (
    <Dynamic component={props.as} class="title">
      Hello
    </Dynamic>
  )
}
```

**Component reference also works:**

```tsx
const Red = (p: { children?: VNodeChild }) => <span style="color:red">{p.children}</span>
const Blue = (p: { children?: VNodeChild }) => <span style="color:blue">{p.children}</span>

;<Dynamic component={isError() ? Red : Blue}>status</Dynamic>
```

`createDynamic(() => component, props)` does the same without JSX, and also follows a signal made outside the component. `createComponent(Component, props)` makes a component without JSX.

### Portals

#### `Portal`

Shows its content somewhere else on the page: a dialog, a menu, a tooltip.

```tsx
import { Portal } from '@pyreon/solid-compat'

function Modal(props: { onClose: () => void }) {
  return (
    <Portal>
      <div class="backdrop" onClick={props.onClose}>
        ...
      </div>
    </Portal>
  )
}
```

| Prop | |
| --- | --- |
| `mount` | The element that gets the content, `document.body` without it |
| `useShadow` | Puts the content into an open shadow root, so the styles of the page do not reach it |
| `isSVG` | For content inside an `<svg>` |
| `ref` | A function that gets the host once the content is in it |

As in Solid the content has a host of its own, a `<div>` or with `isSVG` a `<g>`, which goes with the portal. In `<head>` there is no host. A server renders nothing for a portal, and the browser adds it.

### Rendering

These correspond to Solid's `solid-js/web` entry point. `@pyreon/solid-compat` exposes them from the **main entry**; in compat mode `pyreon({ compat: 'solid' })` aliases `solid-js/web` (and `solid-js/store`) to it, so existing imports keep working.

#### `render`

```ts
function render(code: () => VNodeChild, element: MountableElement): () => void
```

Mounts an app into a DOM element and returns a dispose function. Solid's signature is `render(code: () => JSX.Element, element): () => void`. The `code` thunk is passed directly to Pyreon's `mount` -- `VNodeChild` includes the accessor form `() => VNodeChildAtom`, so the thunk is a valid reactive root child (it re-evaluates on signal change). `mount` returns its own unmount/dispose function, which is returned verbatim -- calling it removes everything and disposes effects, matching Solid's contract.

```tsx
import { render } from '@pyreon/solid-compat'
import { createSignal } from '@pyreon/solid-compat'

function Counter() {
  const [n, setN] = createSignal(0)
  return <button onClick={() => setN(n() + 1)}>{n()}</button>
}

const dispose = render(() => <Counter />, document.getElementById('app')!)
// later: dispose() -- unmounts and cleans up
```

#### `hydrate`

```ts
function hydrate(code: () => VNodeChild, element: MountableElement): () => void
```

Hydrates server-rendered markup in `element` and returns a dispose function. Solid's signature is `hydrate(code: () => JSX.Element, element): () => void`. Maps onto `@pyreon/runtime-dom`'s `hydrateRoot(container, vnode)`, which itself returns a dispose function (returned verbatim here, matching Solid's contract). As with `render`, the `code` thunk is a valid reactive root child.

```tsx
import { hydrate } from '@pyreon/solid-compat'

// Server emitted #app's HTML; reuse the DOM instead of re-creating it:
const dispose = hydrate(() => <App />, document.getElementById('app')!)
```

#### `MountableElement`

```ts
type MountableElement = Element
```

The DOM node type a Solid app can mount into -- the second argument to `render` / `hydrate`.

```tsx
import { render, type MountableElement } from '@pyreon/solid-compat'

function mountApp(root: MountableElement) {
  return render(() => <App />, root)
}
```

## Resources

### `createResource`

```ts
function createResource<T>(
  fetcher: (source: true, info: Info<T>) => Promise<T> | T,
  options?: { initialValue?: T },
): [Resource<T>, Actions<T>]

function createResource<T, S>(
  source: S | (() => S | false | null | undefined),
  fetcher: (source: S, info: Info<T>) => Promise<T> | T,
  options?: { initialValue?: T },
): [Resource<T>, Actions<T>]

interface Info<T> {
  value: T | undefined // the last value
  refetching: unknown // what refetch() was called with, true without an argument, false when the source asks
}
interface Actions<T> {
  mutate: Setter<T>
  refetch: (info?: unknown) => Promise<T | undefined> | T | undefined
}
```

Loads data and fetches again when the source changes. A source that returns `false`, `null` or `undefined` skips the request. Without a source it loads once.

```tsx
async function loadUser(id: number): Promise<{ name: string }> {
  return (await fetch(`/api/users/${id}`)).json()
}

function UserCard(props: { id: () => number }) {
  const [user, { refetch }] = createResource(props.id, loadUser)

  if (user.loading) return <p>Loading…</p>
  if (user.error) return <button onClick={refetch}>Try again</button>

  return <p>{user()?.name}</p>
}
```

The component runs again when the state of the resource changes, so an early `return` works here.

In a component the resource is made once: another request starts only when the source changes or after `refetch()`. A signal that only the fetcher reads does not start one.

| | |
| --- | --- |
| `user()` | The value, `undefined` while the first request runs. During a later request it returns the old value. After an error it throws that error, so an `<ErrorBoundary>` can catch it |
| `user.latest` | The last value. Reading it brings back no fallback during a later request |
| `user.loading` | `true` while a request runs |
| `user.error` | The error, or `undefined` |
| `user.state` | One word for all of it, see below |
| `refetch()`, `mutate(value)` | Load again, or set the value yourself. `await refetch()` is the new value, or `undefined` when the request failed |

`refetch()` in the same moment as another request, for example twice in one handler, sends nothing and returns `undefined`.

The fetcher can stop a request that is no longer needed, and it knows why it runs:

```tsx
const [data, { mutate, refetch }] = createResource(userId, async (id, { refetching }) => {
  const request = new AbortController()
  onCleanup(() => request.abort()) // when the source changes, or with the component

  return fetch(`/api/users/${id}`, {
    signal: request.signal,
    cache: refetching ? 'reload' : 'default',
  }).then((r) => r.json())
})
```

### Resources and Suspense

```tsx
function User(props: { id: string }) {
  const [user] = createResource(() => props.id, fetchUser)

  return <h1>{user()?.name}</h1>
}

;<Suspense fallback={<p>Loading…</p>}>
  <User id="1" />
</Suspense>
```

As in Solid, reading a resource never stops your component. It is `undefined` until the data is there, so write `user()?.name`, not `user().name`. What the page shows meanwhile depends on where the resource is read:

| Where | In the browser | On a server |
| --- | --- | --- |
| Inside `<Suspense>` | The boundary shows its fallback until the data is there | `renderToString` waits for the data. `renderToStream` sends the fallback first and the content when it is ready |
| Without a boundary | The content shows without the value, then updates | The content is sent without the value |

When a resource asks again, after `refetch()` or for another value of its source, the boundary shows its fallback again. Two things keep the content on the page meanwhile: reading `user.latest`, which still has the last value, and `startTransition(refetch)`. A resource with an `initialValue` shows the fallback for its first request too, unless you read `.latest`.

A memo that reads a resource counts like the page: the boundary waits. An effect and `onMount` do not make it wait.

Different from Solid:

- **The browser asks again after hydration.** The page a server sends carries the content, not the data behind it. The content stays on the page, but it reacts to no click or key until the browser has its own copy of the data. Solid puts the data into the page and does not ask again.
- **The first request of a resource shows the fallback, also inside `startTransition`.** Solid keeps the page as it was until the data is there.
- **A failed resource without an `<ErrorBoundary>`** makes `renderToString` reject with the error, and a stream keeps the fallback.
- **An error read by a function child or a function attribute** (`{() => user()}`, `title={() => user()}`) does not reach the `<ErrorBoundary>`. It is reported in the console, and that place stays empty until the next answer. Read the resource in the component (`{user()}`), or show `user.error`.
- **`renderToString` waits as long as the request takes.** Give a request that may never answer a time limit of its own.
- **A resource made outside a component**, in a module or directly in `render()`, updates only what reads it in a function: `{() => user()}`. The same goes for [every signal made outside a component](#signals-made-outside-a-component).
- **After an error the page tries again when the component that writes the `<ErrorBoundary>` renders again**, with a new request. Solid keeps the error until `reset()`.
- **Content that is removed while it waits disappears at once.** Solid keeps the fallback until the request ends.
- **A memo in the component that writes the `<Suspense>`** makes that boundary wait. In Solid only what is read inside the boundary does.

### createResource state

`resource.state` mirrors real SolidJS and is derived reactively from the resource's loading / error / value signals. It is one of five values:

| State          | Meaning                                                        |
| -------------- | ------------------------------------------------------------- |
| `'unresolved'` | No value yet AND not loading (initial, before the first fetch) |
| `'pending'`    | Loading AND no resolved value yet (first load)                |
| `'ready'`      | Has a resolved value, not loading                             |
| `'refreshing'` | Loading BUT a previous resolved value exists                  |
| `'errored'`    | The fetch rejected                                            |

```tsx
const [data, { refetch }] = createResource(
  () => true,
  () => fetch('/api/x').then((r) => r.json()),
)

data.state // 'pending'   (first load, no value yet)
// ...after it resolves:
data.state // 'ready'
refetch()
data.state // 'refreshing' (loading again; data() and data.latest hold the prior value)
```

There is no `.pending` property -- it is not a real Solid `Resource` field. Use `.state === 'pending'` (or `.loading`) instead.

## Transitions

`startTransition` and `useTransition` do one thing: a resource that asks again inside them keeps its content on the page, and `<Suspense>` shows no fallback (see [Resources and Suspense](#resources-and-suspense)). For everything else they are kept for source compatibility only. Pyreon has no concurrent / time-slicing scheduler, so:

- `startTransition(fn)` runs `fn` **synchronously** -- it does not defer or batch work into a low-priority transition. Its promise resolves when the requests it caused have ended.
- `useTransition()` returns `[isPending, start]` where `isPending()` is **always `false`** and `start(fn)` runs `fn` synchronously.

```tsx
const [isPending, start] = useTransition()
start(() => setTab('profile')) // runs synchronously
isPending() // always false
```

If you depend on Solid's concurrent-rendering behavior (deferred updates, pending indicators driven by `isPending`), it is not available here.

## Observables

`observable(signal)` gives a signal to code that takes observables, and `from(source, initialValue)` makes a signal of an observable, of a store with `subscribe()`, or of a function that gets the setter and returns its end.

```tsx
import { from, observable } from '@pyreon/solid-compat'
import { debounceTime, from as rx } from 'rxjs'

const calm = from(rx(observable(query)).pipe(debounceTime(300)), '')
const width = from((set) => {
  const update = () => set(window.innerWidth)
  window.addEventListener('resize', update)

  return () => window.removeEventListener('resize', update)
}, window.innerWidth)
```

A subscription ends with the component, effect or root that made it. A component subscribes once, however often it renders. On a server `observable()` emits nothing.

## Not supported

Several real SolidJS APIs are not implemented. They are not exported, so importing them fails at build time rather than silently misbehaving:

- **Mutable stores** -- `createMutable`, `modifyMutable`. Use `createStore` (this package) or `@pyreon/reactivity`'s `createStore`.
- **`onError`** -- deprecated in Solid too. Use `catchError` or `<ErrorBoundary>`.
- **`isServer`** -- use `@pyreon/reactivity`'s `isServer` / `isClient`.
- **SSR entry points** -- `renderToString`, `renderToStringAsync`, `renderToStream`, `HydrationScript`, `NoHydration`, `Assets`. Solid's canonical SSR pipeline is out of scope; use Pyreon's own SSR (`@pyreon/runtime-server` / `@pyreon/server`).
- **`dom-expressions` codegen helpers** -- the functions `template`, `insert`, `spread`, `classList`, `delegateEvents`, etc. (The `classList` attribute works.) This package uses Pyreon's own JSX compiler, not Solid's `babel-plugin-jsx-dom-expressions`.

## Real-World Patterns

### Reactive Todo App

```tsx
import { createSignal, createMemo, createEffect, batch, Show, For } from '@pyreon/solid-compat'

interface Todo {
  id: number
  text: string
  done: boolean
}

let nextId = 1

function TodoApp() {
  const [todos, setTodos] = createSignal<Todo[]>([])
  const [filter, setFilter] = createSignal<'all' | 'active' | 'done'>('all')
  const [input, setInput] = createSignal('')

  const filteredTodos = createMemo(() => {
    switch (filter()) {
      case 'active':
        return todos().filter((t) => !t.done)
      case 'done':
        return todos().filter((t) => t.done)
      default:
        return todos()
    }
  })

  const remaining = createMemo(() => todos().filter((t) => !t.done).length)

  const addTodo = (e: SubmitEvent) => {
    e.preventDefault()
    const text = input().trim()
    if (!text) return
    batch(() => {
      setTodos((prev) => [...prev, { id: nextId++, text, done: false }])
      setInput('')
    })
  }

  const toggleTodo = (id: number) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))
  }

  const removeTodo = (id: number) => {
    setTodos((prev) => prev.filter((t) => t.id !== id))
  }

  // Persist to localStorage
  createEffect(() => {
    localStorage.setItem('todos', JSON.stringify(todos()))
  })

  return (
    <div class="todo-app">
      <form onSubmit={addTodo}>
        <input
          value={input()}
          onInput={(e) => setInput((e.target as HTMLInputElement).value)}
          placeholder="What needs to be done?"
        />
        <button type="submit">Add</button>
      </form>

      <div class="filters">
        <button class={filter() === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
          All
        </button>
        <button
          class={filter() === 'active' ? 'active' : ''}
          onClick={() => setFilter('active')}
        >
          Active ({remaining()})
        </button>
        <button
          class={filter() === 'done' ? 'active' : ''}
          onClick={() => setFilter('done')}
        >
          Done
        </button>
      </div>

      <ul>
        <For each={filteredTodos()}>
          {(todo) => (
            <li class={todo.done ? 'done' : ''}>
              <input type="checkbox" checked={todo.done} onChange={() => toggleTodo(todo.id)} />
              <span>{todo.text}</span>
              <button onClick={() => removeTodo(todo.id)}>x</button>
            </li>
          )}
        </For>
      </ul>

      <Show when={() => todos().length > 0}>
        <p class="footer">
          {remaining()} item{() => (remaining() === 1 ? '' : 's')} left
        </p>
      </Show>
    </div>
  )
}
```

### Custom Hook: createLocalStorage

```tsx
function createLocalStorage<T>(
  key: string,
  initialValue: T,
): [() => T, (v: T | ((prev: T) => T)) => void] {
  const stored = localStorage.getItem(key)
  const initial = stored ? (JSON.parse(stored) as T) : initialValue
  const [value, setValue] = createSignal<T>(initial)

  createEffect(() => {
    localStorage.setItem(key, JSON.stringify(value()))
  })

  return [value, setValue]
}

// Usage
function Settings() {
  const [theme, setTheme] = createLocalStorage('theme', 'light')
  const [fontSize, setFontSize] = createLocalStorage('fontSize', 16)

  return (
    <div>
      <select
        value={theme()}
        onChange={(e) => setTheme((e.target as HTMLSelectElement).value)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <input
        type="range"
        min="12"
        max="24"
        value={fontSize()}
        onInput={(e) => setFontSize(Number((e.target as HTMLInputElement).value))}
      />
    </div>
  )
}
```

### Custom Hook: createDebounced

```tsx
function createDebounced<T>(source: () => T, delay: number): () => T {
  const [debounced, setDebounced] = createSignal(source())

  createEffect(() => {
    const value = source()
    const timer = setTimeout(() => setDebounced(() => value), delay)
    onCleanup(() => clearTimeout(timer))
  })

  return debounced
}

// Usage
function SearchBox() {
  const [query, setQuery] = createSignal('')
  const debouncedQuery = createDebounced(query, 300)

  createEffect(() => {
    const q = debouncedQuery()
    if (q) fetch(`/api/search?q=${q}`) // only fires after 300ms pause
  })

  return (
    <input
      value={query()}
      onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      placeholder="Search..."
    />
  )
}
```

## Stores (`solid-js/store`)

`createStore`, `produce`, `reconcile` and `unwrap` work as in Solid. Read a store in JSX through a function, `{() => state.count}`: a plain `{state.count}` keeps its first value ([#5450](https://github.com/pyreon/pyreon/issues/5450)). A list or an object may be handed on as it is: `<For each={state.users}>` and `<Card user={state.user} />` go on with what you set there later.

```tsx
import { createStore, produce, reconcile } from '@pyreon/solid-compat'

const [state, setState] = createStore({ count: 0, user: { name: 'a', age: 1 }, items: [] as { id: number }[] })
setState('count', (prev) => prev + 1)
setState('user', 'name', 'b')
setState(
  'items',
  produce((items: { id: number }[]) => {
    items.push({ id: 1 })
  }),
)
setState('items', reconcile([{ id: 2 }]))
```

Paths take keys, array indexes, lists of keys, ranges (`{ from, to, by }`) and filter functions. Setting a key to `undefined` takes it away, as in Solid. The store has a copy of what you give it, and `unwrap(state)` returns a plain deep copy. If you would rather mutate directly, `@pyreon/reactivity`'s `createStore` returns a single mutable proxy (`state.count++`) instead of a tuple.

### A changed object is a new one

This is the one difference in how a store behaves. In Solid, `state.users[1]` is the same object before and after `setState('users', 1, 'name', 'Bob')`. Here it is a new one, and so are `state.users` and `state`. Everything beside it stays the same object. That is how `<For>` knows which row to make again, as `{user.name}` in a row is read once.

What it means for your code:

- **A row that you hold** has the values of now, but it is not the one in the list once it has changed. `state.users.indexOf(row)`, `includes(row)` and `selected() === row` find only a row that has not changed. Compare a key: `state.users.findIndex((user) => user.id === row.id)`.
- **An effect** that reads `state.user.city` also runs when `state.user.name` changes. If that is too often, read the value through a `createMemo`.
- **A list or an object that you hold** goes with its key. After `setState('users', others)`, a `const before = state.users` has the new rows too, so keep a copy to go back to: `const before = [...state.users]`. While nothing is at the key, it is empty.
- **An object at two places**, such as a row of `state.users` that is also `state.picked`, has the same values at both, but `state.picked === row` is not true. Compare by id: `state.picked.id === row.id`.
- **What you read through an index** belongs to the row that is there at that time. When another row may take its place, read it in a function: `each={() => state.users[0].tags}`.

```tsx
const [state, setState] = createStore({ users: [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }] })
const bob = state.users[1]

setState('users', 0, 'name', 'Anna')
state.users.indexOf(bob) // 1, Bob has not changed

setState('users', 1, 'name', 'Bobby')
bob.name // 'Bobby'
state.users.indexOf(bob) // -1, in Solid 1
state.users.findIndex((user) => user.id === bob.id) // 1
```

## Other exports

| Export | Behaviour |
| --- | --- |
| `mapArray`, `indexArray` | The functions behind `<For>` and `<Index>`, as in Solid. An `undefined`, `null` or `false` list is an empty one |
| `createDeferred` | The same as `createMemo`. It does not wait for an idle moment |
| `createReaction` | As in Solid |
| `createUniqueId` | A new id on every call, `solid-…` |
| `catchError` | Catches an error thrown while the function runs. Errors from effects it creates are not caught |
| `observable`, `from` | Turn a signal into an observable and back, see [Observables](#observables) |
| `DEV` | An object in development, `undefined` in production |

## Migration checklist

1. Install the package and set `compat: 'solid'`, as in the [Quick Start](#quick-start).
2. Go through the table in [What to change](#what-to-change). Searching for `ref=`, `createStore` and signals outside of components finds the places.
3. Move timers, listeners and counters out of component bodies.
4. Check code that relies on `useTransition` or on the exact time an effect runs.
5. Replace what is [not supported](#not-supported).

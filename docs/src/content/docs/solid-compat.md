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

**With TypeScript**, import from `@pyreon/solid-compat` and set `"jsxImportSource": "@pyreon/solid-compat"` in `tsconfig.json`. Solid's own types do not know the `by` prop that `<For>` needs here.

A component written for Pyreon itself needs one extra step in such an app: see [Your own Pyreon components](/docs/native-compat#your-own-pyreon-components).

## What to change

These forms work in Solid and not here. Each one has a small replacement:

| In Solid | Here |
| --- | --- |
| `<For each={items()}>` | Add a key: `<For each={items()} by={(item) => item.id}>`. Without `by` it throws. |
| `(item, index) => …` in `<For>` | `<For>` gives you no index. Use [`<Index>`](#index), or put the position into the item. |
| `createMemo(() => props.price * 2)` with `<Total price={price()} />` | Pass the signal: `<Total price={price} />`, and read `props.price()`. See [Props in memos and effects](#props-in-memos-and-effects). |
| `<Show when={user()}>{(u) => …}</Show>` | Normal children: `<Show when={user()}>{user()?.name}</Show>` |
| `classList={{ active: on() }}` | `class={{ active: on() }}` |
| `splitProps(props, ['a'], ['b'])` | One call per group, each on the rest of the one before |
| `let box` with `ref={box}` | A function: `ref={(element) => { box = element }}` |
| `onCleanup` inside `onMount` | `onCleanup` inside `createEffect`. In `onMount` it does not run ([#5435](https://github.com/pyreon/pyreon/issues/5435)). |
| `createResource(fetcher)` | Give it a source: `createResource(() => true, fetcher)`. Without one it fetches again and again ([#5448](https://github.com/pyreon/pyreon/issues/5448)). |
| A resource inside `<Suspense>` | Ask the resource: `user.loading ? 'Loading' : user()` ([#5449](https://github.com/pyreon/pyreon/issues/5449)) |
| `{count()}` for a signal from outside the component, and every `{store.name}` | A function: `{() => count()}`, `{() => store.name}` ([#5450](https://github.com/pyreon/pyreon/issues/5450)) |
| `let nextId = 1` or a timer in the component body | Move it outside the component or into `createEffect`. The body runs again on every change. |

The rows for `<For>`, `<Show>`, `classList` and `splitProps` are tracked in [#5451](https://github.com/pyreon/pyreon/issues/5451).

### Props in memos and effects

A memo, an effect or a resource keeps the props of the first run. When the parent passes a plain value, they never see the next one. Pass the signal instead:

```tsx
function Total(props: { price: () => number }) {
  const withTax = createMemo(() => props.price() * 1.2)

  return <b>{withTax()}</b>
}

function Shop() {
  const [price, setPrice] = createSignal(10)

  return (
    <div>
      <button onClick={() => setPrice((previous) => previous + 10)}>More</button>
      <Total price={price} />
    </div>
  )
}
```

This counts for `createMemo`, `createEffect`, `createResource`, `createSelector`, `children` and the `each` of `<Index>`. Props that you read directly in the JSX, `{props.name}`, are always up to date.

## Key Differences from SolidJS

**A component runs again when one of its signals changes.** Solid runs a component once and then updates single DOM nodes. This layer runs the whole component body again and updates its output. Effects, memos and signals keep their state between runs. A plain variable in the body starts again.

| | Solid | `@pyreon/solid-compat` |
| --- | --- | --- |
| Update after a change | The DOM nodes that read the signal | The component that owns the signal |
| `createEffect` | Runs after the DOM is updated | Runs before. Use `requestAnimationFrame` in it to read or scroll the new DOM |
| `createRenderEffect`, `createComputed` | Their own timing | The same as `createEffect` |
| `useTransition`, `startTransition` | Can keep the old screen while the new one loads | Run at once, `isPending()` is always `false` |
| `<For>` | Tracks items by reference | Tracks items by the key from `by`, see [For](#for) |
| `mergeProps`, `splitProps` | Keep reactive props reactive | The same |

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. `@pyreon/solid-compat` keeps the child's `createSignal` state by position: a child rendered at the same place, by the same component and with the same key, gets its previous state back (a different component or key starts fresh; a component defined inside the parent's body, or a HOC applied during render, counts as the same component because its source is the same, and so do two same-source components from one factory). Its DOM is still rebuilt, though: `onMount` does not run again (and `onCleanup` does not run, since the child lives on), so an element captured in `onMount` is left detached. A component's `onCleanup` runs once, when it is removed. Its body runs again on every re-render, so each render registers its `onCleanup` again: the latest render's closure is the one that runs, and one registered in a branch that no longer runs is kept and runs on removal too. A child that was removed and is shown again starts fresh, with its own `onMount`. The component body runs again on every parent re-render, so create timers and subscriptions in `createEffect`, not in the body: a timer the body starts on each render is cleared only by the cleanup of the render that is current when the component is removed. SolidJS keeps the child and its DOM. Tracked in [#5256](https://github.com/pyreon/pyreon/issues/5256).

What works today:

- Keep state that must survive in a store, or in a signal created outside the component, and read it from the child in a function, `{() => count()}`.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## API Reference

### Signals

#### `createSignal`

```ts
function createSignal<T>(initialValue: T): [SignalGetter<T>, SignalSetter<T>]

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

#### `createEffect`

```ts
function createEffect(fn: () => void): void
```

Runs `fn` immediately and re-runs it whenever any signal read inside `fn` changes. Backed by Pyreon's `effect()`.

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

The same as `createEffect`. Solid runs it earlier than other effects; this layer makes no difference between the two.

```tsx
createRenderEffect(() => {
  document.title = `${count()} items`
})
```

#### `createComputed`

Alias for `createEffect`. This is Solid's deprecated legacy API, kept for compatibility with older Solid codebases.

### Derived Values

#### `createMemo`

```ts
function createMemo<T>(fn: () => T): () => T
```

Creates a computed derived value. Returns a getter function. As in Solid it is eager: it runs once when created and again whenever a tracked dependency changes (reads in between return the cached value). With the `(prev) => next` form, `prev` is the value of the previous run.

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
function onMount(fn: () => void): void
```

Runs `fn` once, after the component is on the page.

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

:::warning{title="Start timers and listeners in createEffect"}
A cleanup inside `onMount` does not run, neither from `onCleanup` nor as a returned function ([#5435](https://github.com/pyreon/pyreon/issues/5435)). Everything that has to stop again belongs in [`createEffect`](#oncleanup).
:::

#### `onCleanup`

```ts
function onCleanup(fn: () => void): void
```

Registers a cleanup on the current owner, as in Solid: inside `createEffect` it runs before each re-run and when the effect is disposed; in a component body it runs on unmount; inside `createRoot` it runs when the root is disposed.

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
function createSelector<T>(source: () => T): (key: T) => boolean
```

Creates an O(1) selector. Returns a function that returns `true` when `key` equals the current source value. Only the previously-selected and newly-selected keys are notified on change -- ideal for large lists.

```tsx
const [selectedId, setSelectedId] = createSignal(1)
const isSelected = createSelector(() => selectedId())

isSelected(1) // true
isSelected(2) // false

setSelectedId(2)
isSelected(1) // false
isSelected(2) // true
// Only the effects for id=1 and id=2 re-ran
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
function mergeProps<T extends object[]>(...sources: [...T]): T[number]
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

#### `splitProps`

```ts
function splitProps<T, K extends (keyof T)[]>(
  props: T,
  ...keys: K
): [Pick<T, K[number]>, Omit<T, K[number]>]
```

Splits props into the ones you name and the rest. Both parts stay reactive.

```tsx
function Field(props: {
  label: string
  error?: string
  value: string
  onInput: (event: InputEvent) => void
}) {
  const [local, input] = splitProps(props, 'label', 'error')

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

`splitProps(props, ['label', 'error'])` works as well. For more than two parts, call it once per part:

```tsx
function Card(props: { title: string; padding?: string; onClick?: () => void }) {
  const [content, others] = splitProps(props, 'title')
  const [look, rest] = splitProps(others, 'padding')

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
function children(fn: () => VNodeChild): () => VNodeChild
```

Gives you the children as values, so that you can count, filter or inspect them. To put children on the page you do not need it: write `{props.children}`. The result keeps the children of the first run, see [Props in memos and effects](#props-in-memos-and-effects).

```tsx
function List(props: { children: VNodeChild }) {
  const resolved = children(() => props.children)

  createEffect(() => {
    const items = resolved()
    console.log('Child count:', Array.isArray(items) ? items.length : 1)
  })

  return <ul>{resolved()}</ul>
}
```

**Filtering and transforming children:**

```tsx
function FilteredSlot(props: { type: string; children: VNodeChild }) {
  const resolved = children(() => props.children)

  const filtered = createMemo(() => {
    const items = resolved()
    if (!Array.isArray(items)) return items
    return items.filter(
      (item) => typeof item === 'object' && item !== null && (item as any).type === props.type,
    )
  })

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

Loading starts on first use (first render, first `<Suspense>` check, or `.preload()`). On the server, `renderToString` and `renderToStream` wait for a chunk that has not loaded yet, so the HTML carries the real content and hydration adopts it — even when the browser's chunk has not landed yet: the server nodes stay in place and are hydrated when it does.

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
function createContext<T>(defaultValue?: T): SolidContext<T>
function useContext<T>(context: SolidContext<T>): T
```

As in Solid: the context has a `Provider`, and `useContext` reads the nearest value above.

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

With the types of this package, TypeScript rejects `<CounterContext.Provider>` in 0.59.0, although it runs. Give it a type once:

```tsx
interface Counter {
  count: () => number
  increment: () => void
}

const CounterContext = createContext<Counter>({ count: () => 0, increment: () => {} })
const Provider = CounterContext.Provider as ComponentFn<{ value: Counter; children?: VNodeChild }>
```

### Control Flow Components

These are Pyreon's own control flow components. `<Show>`, `<Switch>` and `<Match>` take a value or a function as `when`, `<For>` takes an array or a function as `each`.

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
```

#### `For`

Renders a list. `by` returns the key of an item: a value that is unique in the list and stays the same for the same item.

```tsx
<For each={items()} by={(item) => item.id}>
  {(item) => (
    <div class="item">
      <span>{item.name}</span>
      <span>${item.price}</span>
    </div>
  )}
</For>
```

An item that keeps its key keeps its row, also when you replace the object. Inside the row, read a field that can change from the signal, as `isDone` does in the [todo app](#reactive-todo-app).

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

Renders a list by position. The item is a function, the index is a number:

```tsx
const [names, setNames] = createSignal(['Ann', 'Ben'])

const NameList = () => (
  <ol>
    <Index each={names}>{(name, index) => <li>{index + 1}. {name()}</li>}</Index>
  </ol>
)
```

Pass the signal itself, without calling it. `each={names()}` keeps showing the first list.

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

Shows the fallback while a [`lazy`](#lazy) component loads:

```tsx
const Dashboard = lazy(() => import('./Dashboard'))

const Page = () => (
  <Suspense fallback={<p>Loading…</p>}>
    <Dashboard />
  </Suspense>
)
```

It does not wait for `createResource` ([#5449](https://github.com/pyreon/pyreon/issues/5449)). Use `resource.loading` there, as shown in [Resources](#resources).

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

```ts
function Dynamic<P extends object>(props: { component: ComponentFn<P> | string } & P): VNode
```

A faithful thin re-export of `@pyreon/core`'s `Dynamic`. Solid's `<Dynamic component={X} {...rest} />` maps 1:1 onto Pyreon's `Dynamic({ component, ...rest })` -- both take a `component` prop (a component function OR a string tag name) and forward every other prop through. No shimming is involved.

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

### Portals

#### `Portal`

```ts
function Portal(props: {
  mount?: Element
  useShadow?: boolean
  isSVG?: boolean
  children: VNodeChild
}): VNode
```

Renders children into a different DOM node than the current parent tree -- modals, tooltips, dropdowns, overlays. Solid's API is `<Portal mount={el} useShadow={bool} isSVG={bool}>`. This shim maps Solid's `mount` prop onto Pyreon's `Portal` `target` prop. When `mount` is omitted, it defaults to `document.body` -- matching Solid's default.

```tsx
import { Portal } from '@pyreon/solid-compat'

function Modal(props: { onClose: () => void }) {
  // Renders at document.body level regardless of where <Modal> sits
  return (
    <Portal>
      <div class="backdrop" onClick={props.onClose}>
        ...
      </div>
    </Portal>
  )
}
```

**Explicit mount target:**

```tsx
const host = document.getElementById('overlay-root')!

;<Portal mount={host}>
  <Tooltip />
</Portal>
```

:::tip{title="useShadow / isSVG are fully supported"}
Implemented at the wrapper level — no `@pyreon/core` change needed:

- **`useShadow`** — a `<div>` host is created under `mount`, an open shadow root is attached to it, and children render inside the shadow root (style isolation, matching Solid).
- **`isSVG`** — an SVG-namespaced `<g>` host is created under `mount` and children render into it (for portalling into an `<svg>`).
- The created host is removed on unmount (via `onCleanup`), so repeated mount/unmount cycles don't leak detached hosts.
- With neither flag set, behavior is unchanged — children portal straight into `mount` (no wrapper host).

Real shadow-DOM / SVG-namespace rendering is verified in the real-Chromium `solid-compat.browser.test.ts` (happy-dom can't faithfully reflect it).
:::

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
  fetcher: (info: { value: T | undefined }) => Promise<T> | T,
  options?: { initialValue?: T },
): [Resource<T>, { mutate: Setter<T>; refetch: () => void }]

function createResource<T, S>(
  source: (() => S) | true,
  fetcher: (source: S, info: { value: T | undefined }) => Promise<T> | T,
  options?: { initialValue?: T },
): [Resource<T>, { mutate: Setter<T>; refetch: () => void }]
```

Loads data and fetches again when the source changes. A source that returns `false`, `null` or `undefined` skips the request.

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

Three things differ from Solid:

- **Always pass a source**, also when nothing changes: `createResource(() => true, loadUser)`. Without one, a component fetches again and again ([#5448](https://github.com/pyreon/pyreon/issues/5448)).
- **Check `loading` before you call `user()`.** While the data loads, `user()` throws, and `<Suspense>` does not catch it ([#5449](https://github.com/pyreon/pyreon/issues/5449)).
- **Keep the last value yourself if you need it.** `user.latest` is empty inside a component. During a second request `user()` still returns the old value.

| | |
| --- | --- |
| `user()` | The value. Throws while the first request runs, and after an error. During a later request it returns the old value |
| `user.loading` | `true` while a request runs |
| `user.error` | The error, or `undefined` |
| `user.state` | One word for all of it, see below |
| `refetch()`, `mutate(value)` | Load again, or set the value yourself |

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
data.state // 'refreshing' (loading again, but data() still holds the prior value)
```

There is no `.pending` property -- it is not a real Solid `Resource` field. Use `.state === 'pending'` (or `.loading`) instead.

## Transitions

`startTransition` and `useTransition` are **no-op stubs** kept for source compatibility. Pyreon has no concurrent / time-slicing scheduler, so:

- `startTransition(fn)` runs `fn` **synchronously** -- it does not defer or batch work into a low-priority transition.
- `useTransition()` returns `[isPending, start]` where `isPending()` is **always `false`** and `start(fn)` runs `fn` synchronously.

```tsx
const [isPending, start] = useTransition()
start(() => setTab('profile')) // runs synchronously
isPending() // always false
```

If you depend on Solid's concurrent-rendering behavior (deferred updates, pending indicators driven by `isPending`), it is not available here.

## Not supported

Several real SolidJS APIs are not implemented. They are not exported, so importing them fails at build time rather than silently misbehaving:

- **Mutable stores** -- `createMutable`, `modifyMutable`. Use `createStore` (this package) or `@pyreon/reactivity`'s `createStore`.
- **`onError`** -- register error handling via `<ErrorBoundary>` instead.
- **`isServer`** -- use `@pyreon/reactivity`'s `isServer` / `isClient`.
- **SSR entry points** -- `renderToString`, `renderToStringAsync`, `renderToStream`, `HydrationScript`, `NoHydration`, `Assets`. Solid's canonical SSR pipeline is out of scope; use Pyreon's own SSR (`@pyreon/runtime-server` / `@pyreon/server`).
- **`dom-expressions` codegen helpers** -- `template`, `insert`, `spread`, `classList`, `delegateEvents`, etc. This package uses Pyreon's own JSX compiler, not Solid's `babel-plugin-jsx-dom-expressions`.

## Real-World Patterns

### Reactive Todo App

```tsx
import {
  createSignal,
  createMemo,
  createEffect,
  batch,
  Show,
  For,
  Switch,
  Match,
} from '@pyreon/solid-compat'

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

  // Pyreon's keyed <For> runs a row once per `by` key (Solid's reference-keyed
  // <For> would remount it), so a toggled todo keeps its row and `todo.done`
  // there keeps the first value. Read it live by id instead.
  const isDone = (id: number) => todos().some((t) => t.id === id && t.done)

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
        <For each={filteredTodos} by={(t) => t.id}>
          {(todo) => (
            <li class={isDone(todo.id) ? 'done' : ''}>
              <input type="checkbox" checked={isDone(todo.id)} onChange={() => toggleTodo(todo.id)} />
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

`createStore`, `produce`, `reconcile` and `unwrap` work as in Solid. Read a store in JSX through a function, `{() => state.count}`: a plain `{state.count}` keeps its first value ([#5450](https://github.com/pyreon/pyreon/issues/5450)).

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

Path setters support keys, array indexes and filter functions. `unwrap(state)` returns a plain deep copy. If you would rather mutate directly, `@pyreon/reactivity`'s `createStore` returns a single mutable proxy (`state.count++`) instead of a tuple.

## Other exports

| Export | Behaviour |
| --- | --- |
| `mapArray`, `indexArray` | The functions behind `<For>` and `<Index>`, as in Solid |
| `createDeferred` | The same as `createMemo`. It does not wait for an idle moment |
| `createReaction` | As in Solid |
| `createUniqueId` | A new id on every call, `solid-…` |
| `catchError` | Catches an error thrown while the function runs. Errors from effects it creates are not caught |
| `observable`, `from` | Turn a signal into an observable and back |
| `DEV` | An object in development, `undefined` in production |

## Migration checklist

1. Install the package and set `compat: 'solid'`, as in the [Quick Start](#quick-start).
2. Go through the table in [What to change](#what-to-change). Searching for `<For`, `classList`, `splitProps`, `ref=`, `onMount`, `createResource`, `createStore` and signals outside of components finds the places.
3. Move timers, listeners and counters out of component bodies.
4. Check code that relies on `useTransition` or on the exact time an effect runs.
5. Replace what is [not supported](#not-supported).

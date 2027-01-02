---
title: '@pyreon/solid-compat'
description: SolidJS-compatible reactive API that runs on Pyreon's reactive engine.
---

`@pyreon/solid-compat` runs Solid 1 components on Pyreon: signals, effects, stores, control flow, `render` and `hydrate`. A component runs once, and each place on the page follows the signals it reads, as in Solid. Components keep their code. What is different, and the few forms that need a change, are under [Key Differences](#key-differences-from-solidjs).

<PackageBadge name="@pyreon/solid-compat" href="/docs/solid-compat" />

:::note
This layer follows the API of **Solid 1**. Solid 2 has other names and rules and is not covered: `compat: 'solid'` stays Solid 1, and a layer for Solid 2 would get a name of its own. If you install Solid for its types, take version 1: `npm install -D solid-js@1`. The layer is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release.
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

The option points every import from `solid-js`, `solid-js/web` and `solid-js/store` to this package, and it compiles the JSX of your app as Solid does, so that `{count()}` follows its signal. Both are needed: with import aliases alone, the page keeps showing the first value.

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

**With TypeScript**, set `"jsxImportSource": "@pyreon/solid-compat"` in `tsconfig.json`, and add a `src/compat.d.ts` that gives the imports of `solid-js` the types of this package, see [Compat layers](/docs/typescript#compat-layers). A new project made with `--compat solid` has both. The types know what Solid takes on an element: `ref={box}`, `onClick={[select, row]}`, `classList`, `on:`, `oncapture:`, `prop:`, `attr:`, `bool:` and `use:`.

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## What follows a signal

The body of a component runs once. An expression in JSX that calls something or reads a member is followed: `{count()}`, `{store.user.name}`, ``title={`${count()} items`}``, `<Row of={row()} />`. This is Solid's rule, and it holds for every signal, memo and store, also for one that is made in a module. When a value changes, only the place that reads it is written: the elements around it stay, with their focus, their selection and what is typed into them.

What stands in the body itself is read once:

```tsx
function Cart(props: { items: Item[] }) {
  const [open, setOpen] = createSignal(true)

  const count = props.items.length // the number at the start
  const label = () => `${props.items.length} items` // follows

  return (
    <p>
      {count} {label()} {open() ? 'open' : 'closed'}
    </p>
  )
}
```

The same goes for an early return, `if (user.loading) return …`, and for props that are taken apart, `({ items }) => …`. Write `<Show>` or a condition in JSX, and `props.items`.

`/*@once*/` in front of an expression reads it once, as in Solid.

:::tip[Changed in 0.64]
Until 0.63 the whole body ran again after a change, so ``const label = `${count()} items` `` followed the signal. Now it keeps its first value, as in Solid: make a function of it, ``const label = () => `${count()} items` ``.
:::

**JSX that the build did not see.** The functions around the expressions are made by `pyreon({ compat: 'solid' })`. A test that runs without the plugin, or a library that brings JSX compiled for another runtime, shows the first values only. In development the console names the component, and the file if it is known. Let the plugin compile the file, or write the function yourself: `{() => count()}` works everywhere.

## Key Differences from SolidJS

The layer is compared with Solid 1.9 by a set of pages that run in both: the page, its elements, the focus and the order of effects have to be the same after every step. This is what stays different.

**JSX is a description, not an element.** In Solid `const box = <div />` is a `<div>`. Here it is a description of one, and the element is made where you show it.

- Take the element from a `ref`: `<div ref={box} />`, and not from the JSX.
- A component in a variable starts when it is shown, and starts from the beginning when it is shown again after it was gone. Two places that show one variable show two elements.
- [`children()`](#children) gives descriptions with `type` and `props`. A `<For>`, an `<Index>` or a `<Show>` in it is one description, whatever it shows. What you hide of it and show again starts from the beginning.

**The order of some things.** Your code sees these only if it depends on them:

| | Solid | `@pyreon/solid-compat` |
| --- | --- | --- |
| Two components side by side that go in one update | The last one may end first | They end in the order in which they stand |
| Effects that read the same signal | Their order can change with each update | They run in the order in which they were made |
| `createComputed` and `createRenderEffect` that read the same signal | All computations first | In the order in which they were made |
| `catchError` | Its handler hears of an error after the page is right | At once |
| `ref` on content that comes with an update | Before the element is in the page | The element is in the page already |
| `ref` and `use:` beside attributes that follow a signal, or beside a spread | Before these attributes are written | The element has them already |
| An effect that throws, without an `<ErrorBoundary>` | The setter throws the error, and the other effects of the update do not run | The error is reported in the console, and the others run |
| A memo in content that the same update takes away | May not run | May run once more, with the value that is new. An error in that run is dropped |
| A component in content that one update brings and takes away again | May start and end | Does not start |
| `<select value="b">` with a value that never changes | The first option | The option with that value |

**Waiting.** Effects in an inner `<Suspense>` wait until the outer one shows its content, so they always find their elements on the page. In a transition the page stays as it is, and `resource.state` says `refreshing` during it. See [Transitions](#transitions) and [Resources and Suspense](#resources-and-suspense).

**On elements.** `class:name={…}` and `style:color={…}` are not supported: write `classList={{ name: … }}` and `style={{ color: … }}`. An empty text, `0` or `NaN` switches a boolean attribute off, as an expression does in Solid: `disabled={error()}` without an error is a button that works. JSX can't tell `disabled=""` from that, so write `disabled` where the attribute is meant to be there. `value={undefined}` leaves a field empty, where Solid writes the word `undefined` into it. `id={false}` leaves the attribute out, where Solid writes `false`, and `title={true}` writes an empty one, where Solid writes `true`. `attr:title={…}` and `bool:hidden={…}` write what Solid writes, but no URL that runs code and no `on…` attribute. On an element with a `-` in its name, a text, a number or `true` becomes an attribute when the element has no property of that name. Solid always sets the property, as `prop:name={…}` does here. Several spaces in a row in the text of JSX stay, which only `white-space: pre` shows. A click in a [`<Portal>`](#portal) does not reach the `onClick` of the element around the portal, as it does in Solid: give the handler to the content of the portal too. `key` on a component does nothing, as in Solid.

**`onMount`** runs a function that it gets back when the component goes. Solid ignores it.

**Some content stays** that Solid makes anew: the `fallback` of `<For>` and `<Index>` when an empty list comes in the place of another empty one, the content of a `<Match>` whose `when` comes in a spread and has another value, and the children in a spread such as `<div {...mergeProps({ title: title() }, props)}>` when `title()` changes.

## Pyreon's own hooks in a component

`useHead()`, `useQuery()`, `onMount()`, `effect()` and the other hooks of Pyreon work in a component of this layer as they do in Pyreon: call them once, in the body. What they make goes with the component.

```tsx
import { useQuery } from '@pyreon/query'

function Orders(props: { user: string }) {
  const orders = useQuery(() => ({ queryKey: ['orders', props.user], queryFn: () => loadOrders(props.user) }))

  return <p>{orders.data()?.length} orders</p>
}
```

Do not call one inside an expression of JSX, `{useOnline()()}`: it belongs to the component, and there it would start again with every update.

A `signal()` of Pyreon is followed in JSX like one of Solid. Components made for Pyreon work here and get live props, see [Native components](/docs/native-compat).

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
// The prop is live: `Display` runs once, and its text follows the signal
function Parent() {
  const [count, setCount] = createSignal(0)
  return (
    <div>
      <Display count={count()} />
      <button onClick={() => setCount((prev) => prev + 1)}>+1</button>
    </div>
  )
}

function Display(props: { count: number }) {
  return <span>Count: {props.count}</span>
}
```

### Effects

**On a server**, as in Solid, `createEffect` and `onMount` do not run. `createMemo`, `createRenderEffect` and `createComputed` run once and do not follow later changes. A resource that is still loading is `undefined` in them, and a resource that depends on it waits. Content inside `<Suspense>` waits for its data, see [Resources and Suspense](#resources-and-suspense). Read `user()?.name` in a memo, not `user().name`: an error in one of the three fails the page. An `onCleanup` runs when the request ends: after the render, or at the end of your own `runWithRequestContext`.

#### `createEffect`

```ts
function createEffect<T>(fn: (previous: T | undefined) => T): void
function createEffect<T>(fn: (previous: T) => T, value: T): void
```

Runs `fn` once the page is right, and again after each update that changes a signal it read. So it finds the elements of the component on the page, and in an update the new values are written before it runs. It has run when the call that set the signal returns. The next run gets what the last one returned. It does not run while a server renders a page.

```tsx
createEffect(() => {
  console.log('Count changed to', count())
})
```

**Effect with DOM manipulation:**

```tsx
function AutoScroll(props: { messages: Message[] }) {
  let box: HTMLDivElement | undefined

  createEffect(() => {
    // Run again for every new message. It is on the page by then.
    if (props.messages.length > 0) box?.scrollTo({ top: box.scrollHeight })
  })

  return (
    <div class="messages" ref={box}>
      <For each={props.messages}>{(message) => <p>{message.text}</p>}</For>
    </div>
  )
}
```

**Effect with cleanup pattern:**

```tsx
function LiveMessages(props: { url: string }) {
  const [messages, setMessages] = createSignal<string[]>([])

  createEffect(() => {
    const ws = new WebSocket(props.url)

    ws.onmessage = (e) => {
      setMessages((prev) => [...prev, e.data])
    }

    // Closes the previous socket before the effect re-runs for a new URL,
    // and the last one on unmount -- exactly as in Solid
    onCleanup(() => ws.close())
  })

  return <ul>{messages().map((m) => <li>{m}</li>)}</ul>
}
```

#### `createRenderEffect`

```ts
function createRenderEffect<T>(fn: (previous: T | undefined) => T): void
function createRenderEffect<T>(fn: (previous: T) => T, value: T): void
```

Runs at once, while the page is being made, and later as part of an update, before the effects of `createEffect`. On a server it runs once, and `createEffect` does not.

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
      <Show when={appState.isLoggedIn()} fallback={<LoginButton />}>
        <UserMenu user={appState.user()} />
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
function AsyncLoader(props: { url: string }) {
  const [data, setData] = createSignal<any>(null)
  const owner = getOwner()

  createEffect(() => {
    fetch(props.url)
      .then((r) => r.json())
      .then((result) => {
        // Run in the component's scope so effects are properly tracked
        runWithOwner(owner, () => {
          setData(result)
        })
      })
  })

  return <Show when={data()} fallback={<Loading />}>{(sales) => <SalesTable data={sales()} />}</Show>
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

Runs `fn` once, after the component is on the page. In a `<Suspense>` that waits, it runs when the content shows. The component owns what `fn` starts, as in Solid: an `onCleanup` in it runs, and the effects and memos made in it end, when the component is removed.

```tsx
function AutoFocus() {
  let input: HTMLInputElement | undefined

  onMount(() => input?.focus())

  return <input ref={input} />
}
```

#### `onCleanup`

```ts
function onCleanup<T extends () => void>(fn: T): T
```

Registers a cleanup on the current owner, as in Solid: inside `createEffect` it runs before each re-run and when the effect is disposed; in a component body it runs on unmount; inside `createRoot` it runs when the root is disposed.

```tsx
function Timer() {
  const [elapsed, setElapsed] = createSignal(0)

  const id = setInterval(() => setElapsed((previous) => previous + 1), 1000)
  onCleanup(() => clearInterval(id))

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
function SelectableList(props: { items: Item[] }) {
  const [selectedId, setSelectedId] = createSignal<number | null>(null)
  const isSelected = createSelector(() => selectedId())

  return (
    <ul>
      <For each={props.items}>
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

A prop that is `undefined` leaves the one before it, so a default holds when a parent passes `undefined`. A source may also be a function that returns props, or nothing: `mergeProps(defaults, () => settings(), props)`. When a component gets `{...settings()}`, its props follow the object that is there now, also when that has other names.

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

Gives you the children as values, so that you can count, filter or inspect them. To put children on the page you do not need it: write `{props.children}`. Functions without arguments are called, and lists in lists become one. `toArray()` is always a list, also for one child or none. A child element is a description with `type` and `props`, not a DOM element as in Solid. A `<For>`, an `<Index>` or a `<Show>` counts as one: a list of three rows is 1, and so is a `<Show>` that shows nothing. To style each row, write the style where the row is made.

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
    <Match when={page() === 'dashboard'}>
      <Dashboard />
    </Match>
    <Match when={page() === 'settings'}>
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

As in Solid: the context has a `Provider`, and `useContext` reads the nearest value above. It returns the default when there is none, or when the value is `undefined`. `value` is read once, when the provider starts, so give it a signal or a store and not `count()`. A context of `@pyreon/core` works in `useContext` too.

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

`<Show>`, `<For>`, `<Index>`, `<Switch>` and `<Match>` take the props and children they have in Solid. `when` and `each` also take a function, `when={() => count() > 5}`, which Solid does not.

#### `Show`

Conditionally renders children when `when` is truthy. Optionally renders a `fallback` when falsy.

```tsx
<Show when={user()} fallback={<LoginPage />}>
  <Dashboard user={user()} />
</Show>

// Nested conditions
<Show when={isAuthenticated()}>
  <Show when={hasPermission('admin')} fallback={<AccessDenied />}>
    <AdminPanel />
  </Show>
</Show>

// The value, as a function. With `keyed` it is the value itself.
<Show when={user()}>{(user) => <p>{user().name}</p>}</Show>
```

#### `For`

Renders a list. An item keeps its row while it is in the list, also when it moves: `index()` follows.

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

**`by`, for items that are new objects each time.** The items of an answer from a server are all new objects, so all rows are made again. In Solid you put such an answer into a store with [`reconcile`](#stores-solid-jsstore), and that works here. `<For>` of this layer also takes a key: the row stays, with what is in it, such as the text somebody types into an input. A row that stays keeps the item it was made with.

```tsx
<For each={answer()} by={(user) => user.id}>
  {(user) => <li>{user.name}</li>}
</For>
```

**For with complex items:**

```tsx
function UserTable(props: { users: User[] }) {
  const [sortBy, setSortBy] = createSignal<keyof User>('name')

  const sortedUsers = createMemo(() =>
    [...props.users].sort((a, b) => String(a[sortBy()]).localeCompare(String(b[sortBy()]))),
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
        <For each={sortedUsers()}>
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

`mapArray(list, fn, { fallback })` and `indexArray(list, fn, { fallback })` do the same outside JSX. An `undefined`, `null` or `false` list is an empty one.

#### `Switch` / `Match`

Multi-branch conditional rendering. Evaluates `Match` children in order; renders the first whose `when` is truthy.

```tsx
<Switch fallback={<p>Unknown status</p>}>
  <Match when={status() === 'loading'}>
    <Spinner />
  </Match>
  <Match when={status() === 'error'}>
    <ErrorMessage error={error()} />
  </Match>
  <Match when={status() === 'ready'}>
    <Content data={data()} />
  </Match>
</Switch>
```

**Route-like pattern:**

```tsx
function Router() {
  const [path, setPath] = createSignal(window.location.pathname)

  const handler = () => setPath(window.location.pathname)
  window.addEventListener('popstate', handler)
  onCleanup(() => window.removeEventListener('popstate', handler))

  return (
    <Switch fallback={<NotFound />}>
      <Match when={path() === '/'}>
        <Home />
      </Match>
      <Match when={path() === '/about'}>
        <About />
      </Match>
      <Match when={path().startsWith('/user/')}>
        <UserProfile id={path().split('/')[2]} />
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

Shows the fallback when something in it throws: a component, an expression, a memo or an effect, at the start and in an update.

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

`createDynamic(() => component, props)` does the same without JSX. `createComponent(Component, props)` makes a component without JSX.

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

Mounts an app into a DOM element and returns a dispose function. `code` runs once. The function that comes back takes everything away and ends its effects.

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

Hydrates server-rendered markup in `element` and returns a dispose function. The elements that the server sent stay, with the focus and with what somebody has typed into them. A field with `value={text()}` gets the value of its signal, as in Solid.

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

function UserCard(props: { id: number }) {
  const [user, { refetch }] = createResource(() => props.id, loadUser)

  return (
    <Switch fallback={<p>{user()?.name}</p>}>
      <Match when={user.loading}>Loading…</Match>
      <Match when={user.error}>
        <button onClick={() => refetch()}>Try again</button>
      </Match>
    </Switch>
  )
}
```

Another request starts only when the source changes or after `refetch()`. A signal that only the fetcher reads does not start one.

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
- **A failed resource without an `<ErrorBoundary>`** is reported in the console, and the content shows without the value until the next answer. Solid keeps the fallback for ever. On a server `renderToString` rejects with the error, and a stream keeps the fallback.
- **`renderToString` waits as long as the request takes.** Give a request that may never answer a time limit of its own.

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

`startTransition` and `useTransition` keep the page as it is while a resource asks: `<Suspense>` shows no fallback, neither for another request nor for the first one of a resource that is on the page already. `isPending()` is `true` until the answers are there, and the promise of `startTransition` resolves then.

```tsx
const [isPending, start] = useTransition()

return (
  <div class={isPending() ? 'dim' : ''}>
    <button onClick={() => start(() => setUserId(2))}>Next user</button>
    <Suspense fallback={<p>Loading…</p>}>
      <User id={userId()} />
    </Suspense>
  </div>
)
```

One thing is different. Solid keeps the whole old state next to the new one until everything is there. Here a signal that is set in a transition has its new value at once, and only what waits for a resource keeps the old one. So a heading `{userId()}` changes before the user below it does, and `user.state` says `refreshing` during the transition.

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

A subscription ends with the component, effect or root that made it. On a server `observable()` emits nothing.

## Not supported

Several real SolidJS APIs are not implemented. They are not exported, so importing them fails at build time rather than silently misbehaving:

- **Mutable stores** -- `createMutable`, `modifyMutable`. Use `createStore` (this package) or `@pyreon/reactivity`'s `createStore`.
- **`onError`** -- deprecated in Solid too. Use `catchError` or `<ErrorBoundary>`.
- **`isServer`** -- use `@pyreon/reactivity`'s `isServer` / `isClient`.
- **SSR entry points** -- `renderToString`, `renderToStringAsync`, `renderToStream`, `HydrationScript`, `NoHydration`, `Assets`. Solid's canonical SSR pipeline is out of scope; use Pyreon's own SSR (`@pyreon/runtime-server` / `@pyreon/server`).
- **Libraries of components that Solid's compiler has compiled** -- their code calls `template`, `insert`, `spread` or `delegateEvents`, which are not here. A library without JSX, such as one of signals and helpers, works as it is.
- **`class:name` and `style:name`** -- write `classList={{ name: … }}` and `style={{ name: … }}`.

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
          onInput={(e) => setInput(e.currentTarget.value)}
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

      <Show when={todos().length > 0}>
        <p class="footer">
          {remaining()} item{remaining() === 1 ? '' : 's'} left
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
        onChange={(e) => setTheme(e.currentTarget.value)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <input
        type="range"
        min="12"
        max="24"
        value={fontSize()}
        onInput={(e) => setFontSize(Number(e.currentTarget.value))}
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
      onInput={(e) => setQuery(e.currentTarget.value)}
      placeholder="Search..."
    />
  )
}
```

## Stores (`solid-js/store`)

`createStore`, `produce`, `reconcile` and `unwrap` work as in Solid, and are compared with Solid's own over thousands of random changes. `{state.user.name}` follows the name and nothing else: a change of `state.user.age` does not run it.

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

Paths take keys, array indexes, lists of keys, ranges (`{ from, to, by }`) and filter functions. Setting a key to `undefined` takes it away. If you would rather mutate directly, `@pyreon/reactivity`'s `createStore` returns a single mutable proxy (`state.count++`) instead of a tuple.

An object in a store stays the same object while its values change, so `state.users.indexOf(row)` finds a row that you hold, and its row in a `<For>` stays on the page:

```tsx
const [state, setState] = createStore({ users: [{ id: 1, name: 'Ann' }, { id: 2, name: 'Bob' }] })
const bob = state.users[1]

setState('users', 1, 'name', 'Bobby')
bob.name // 'Bobby'
state.users.indexOf(bob) // 1
```

:::tip[Changed in 0.64]
Until 0.63 a changed object was a new one, the store kept a copy of what you gave it, and `unwrap()` returned a copy. Now all three are as in Solid:

- The store writes into the object you give it. Give it a copy when you need the old one: `createStore(structuredClone(defaults))`.
- `unwrap(state)` is the data itself. What you write into it changes the store, and nothing follows.
- A function in `setState` returns the new value. One that writes into its argument belongs into `produce()`.
:::

## Other exports

| Export | Behaviour |
| --- | --- |
| `mapArray`, `indexArray` | The functions behind `<For>` and `<Index>`, as in Solid. An `undefined`, `null` or `false` list is an empty one |
| `createDeferred` | The same as `createMemo`. It does not wait for an idle moment |
| `createReaction` | As in Solid |
| `createUniqueId` | A new id on every call, `solid-…` |
| `catchError` | Catches what the function throws, and later what the effects and memos throw that it makes |
| `observable`, `from` | Turn a signal into an observable and back, see [Observables](#observables) |
| `DEV` | An object in development, `undefined` in production |

## Migration checklist

1. Install the package and set `compat: 'solid'`, as in the [Quick Start](#quick-start).
2. Look for what the body of a component reads: ``const label = `${count()} items` ``, an early `return`, and props that are taken apart. As in Solid they are read once, see [What follows a signal](#what-follows-a-signal). Code that ran in Solid is right already.
3. Look for JSX that is used as an element, `const box = <div />` with `box.append(…)`. Use a `ref`.
4. Check code that relies on [the order of effects or cleanups](#key-differences-from-solidjs).
5. Replace what is [not supported](#not-supported).

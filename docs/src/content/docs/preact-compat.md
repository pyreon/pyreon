---
title: '@pyreon/preact-compat'
description: Preact-compatible API layer with hooks and signals, running on Pyreon's reactive engine.
---

`@pyreon/preact-compat` provides a Preact-compatible API surface -- `h`, `render`, `Component`, hooks, and Preact Signals -- all backed by Pyreon's fine-grained reactive engine. It mirrors Preact's module structure with three entry points: the core API, a `hooks` submodule, and a `signals` submodule.

<PackageBadge name="@pyreon/preact-compat" href="/docs/preact-compat" />

:::note
The compat layer is at **near-full public-API parity** with Preact, not complete parity, and it is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release. Check the differences and unsupported APIs on this page before migrating a large app.
:::

## Installation

:::code-group

```bash [npm]
npm install @pyreon/preact-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/preact-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/preact-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
pnpm add -D vite @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/preact-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
yarn add -D vite @pyreon/vite-plugin
```

:::

## Quick Start

**1. Turn the layer on** in the Vite config:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'preact' })] })
```

The option points every import from `preact`, `preact/hooks`, `preact/compat` and `@preact/signals` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the first hook fails.

**2. Keep your code.** Named imports stay as they are:

```tsx title="src/main.tsx"
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'

function Counter() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    document.title = `Count: ${count}`
  }, [count])

  return (
    <button class="counter" onClick={() => setCount((previous) => previous + 1)}>
      Clicked {count} times
    </button>
  )
}

render(<Counter />, document.getElementById('app')!)
```

You can also import from `@pyreon/preact-compat` and its `/hooks` and `/signals` directly, which is the same code. The examples below do that.

A component written for Pyreon itself needs one extra step in such an app: see [Your own Pyreon components](/docs/native-compat#your-own-pyreon-components).

## Key Differences from Preact

`@pyreon/preact-compat` runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays. Most Preact code — including hooks-rules ordering and stale-closure semantics — behaves identically. The genuine differences:

| Behavior                                              | Preact                                     | @pyreon/preact-compat                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reactive engine                                       | VDOM diff + reconciliation                 | Pyreon signals driving a per-component re-render                                                                                                                                                                                       |
| **Nested child state across an _ancestor_ re-render** | Preserved (reconciliation by position/key) | **Reset** -- a parent re-render rebuilds the child subtree, so a nested component's `useState` / `useReducer` / `useRef` revert to initial and `useEffect([])` re-fires. Lift such state up, or avoid re-rendering the ancestor. (`memo` does not prevent this.) |
| Class lifecycle                                       | Full lifecycle                             | `componentDidMount` / `componentDidUpdate` / `componentWillUnmount` / `shouldComponentUpdate` fire; `componentDidCatch` / `getDerivedStateFromError` / `getDerivedStateFromProps` / `getSnapshotBeforeUpdate` are **not** implemented (no class-based error boundaries) |
| `useLayoutEffect`                                     | Fires synchronously before paint           | Runs before the elements are in the page; measure in [`useEffect`](#uselayouteffect)                                                                                                                                                                               |
| Signals `.value`                                      | Native Preact Signals API                  | Wrapped Pyreon signals with the same `.value` interface                                                                                                                                                                              |
| `version`                                             | Real Preact version                        | Reports `10.0.0-pyreon`                                                                                                                                                                                                              |

### Reading State

`useState` returns the value directly and the component re-runs on state change -- exactly like Preact.

```tsx
// Preact
const [count, setCount] = useState(0)
console.log(count) // 0

// @pyreon/preact-compat — identical
const [count, setCount] = useState(0)
console.log(count) // 0
```

### Closures follow Preact semantics

`useState` returns a plain value captured at render time, so a long-lived callback created in `useEffect([])` sees the value from the render it was created in — exactly like Preact. Use the **updater form** to read the latest value, or include the value in the deps array to re-create the callback:

```tsx
function Timer() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      // `count` here is the value from this render; use the updater form
      // to read the latest:
      setCount((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  return <p>{count}</p>
}
```

> If you want reads that are always current regardless of closure age, use the [signals subpath](#signals-compatibility) — `signal.value` always returns the live value.

### Signals Compatibility

If you use Preact Signals (`@preact/signals`), the `@pyreon/preact-compat/signals` module provides the same `.value` interface:

```tsx
// Before (Preact Signals)
import { signal, computed, effect } from '@preact/signals'

const count = signal(0)
count.value++
console.log(count.value)

// After (Pyreon)
import { signal, computed, effect } from '@pyreon/preact-compat/signals'

const count = signal(0)
count.value++ // same API
console.log(count.value) // same API
```

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. In `@pyreon/preact-compat` the child is a new instance: its `useState` / `useReducer` / `useRef` start over, its `useEffect([])` runs again, and its DOM is rebuilt. Preact keeps the child and updates it.

What works today:

- Keep state that must survive in a store, or in a signal created outside the component, and read it from the child, or lift it into the parent and pass it down.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Module Structure

`@pyreon/preact-compat` mirrors Preact's multi-module structure:

| Import | Provides |
| --- | --- |
| `@pyreon/preact-compat` | `h`, `createElement`, `Fragment`, `render`, `hydrate`, `Component`, `PureComponent`, `createContext`, `useContext`, `createRef`, `cloneElement`, `toChildArray`, `isValidElement`, `createPortal`, `lazy`, `Suspense`, `ErrorBoundary`, `options`, `version` |
| `@pyreon/preact-compat/hooks` | `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback`, `useRef`, `useImperativeHandle`, `useContext`, `useId`, `memo`, `forwardRef`, `useErrorBoundary`, `useDebugValue` (does nothing), `useTransition` and `useDeferredValue` (update at once, nothing is deferred) |
| `@pyreon/preact-compat/signals` | `signal`, `computed`, `effect`, `batch`, `useSignal`, `useComputed`, `useSignalEffect` |
| `@pyreon/preact-compat/compat` | Everything from the first two, for code that imports from `preact/compat` |

## Core API (`@pyreon/preact-compat`)

### `h` / `createElement`

```ts
function h(type: string | ComponentFn, props: Props | null, ...children: VNodeChild[]): VNode
```

Preact's hyperscript function. `createElement` is an alias. A component passed to it gets the same compat wrapper as a JSX-written one, so hooks work in a tree built with `h()`.

```tsx
import { h, createElement } from '@pyreon/preact-compat'

const vnode = <div class="box">Hello</div>
const same = <div class="box">Hello</div>
```

**All element types:**

```tsx
// HTML element
<div class="container">Content</div>

// Component
<MyComponent name="Alice" />

// Fragment
<Fragment><span>A</span><span>B</span></Fragment>

// SVG element
<svg viewBox="0 0 100 100">
  <circle cx={50} cy={50} r={40} fill="red" />
</svg>
```

### `Fragment`

The fragment symbol for grouping children without a wrapper DOM element.

```tsx
import { Fragment, h } from '@pyreon/preact-compat'

const items = (
  <>
    <li>Item 1</li>
    <li>Item 2</li>
  </>
)

// The same without JSX
const same = h(Fragment, null, h('li', null, 'Item 1'), h('li', null, 'Item 2'))
```

### `render`

```ts
function render(vnode: VNodeChild, container: Element): void
```

Mounts a VNode tree into a DOM container. Maps to Pyreon's `mount()`.

```tsx
import { h, render } from '@pyreon/preact-compat'

render(<div>Hello</div>, document.getElementById('app')!)

// Or with JSX
render(<App />, document.getElementById('app')!)
```

### `hydrate`

```ts
function hydrate(vnode: VNodeChild, container: Element): void
```

Hydrates server-rendered HTML. Maps to Pyreon's `hydrateRoot()`. Use this when your HTML is pre-rendered on the server and you want to attach event handlers and reactive behavior on the client.

```tsx
import { h, hydrate } from '@pyreon/preact-compat'

// Server-rendered HTML is already in #app
hydrate(<App />, document.getElementById('app')!)
```

### `Component`

```ts
class Component<P extends Props, S extends Record<string, unknown>> {
  props: P
  state: S
  setState(partial: Partial<S> | ((prev: S) => Partial<S>)): void
  forceUpdate(): void
  render(): VNodeChild
}
```

A class-based component with `setState` and `forceUpdate`. State changes are backed by a Pyreon signal, so `setState` triggers reactive updates through Pyreon's batching system.

```tsx
import { Component, render } from '@pyreon/preact-compat'

class Counter extends Component<{}, { count: number }> {
  constructor(props: {}) {
    super(props)
    this.state = { count: 0 }
  }

  render() {
    return (
      <div>
        <p>Count: {this.state.count}</p>
        <button onClick={() => this.setState((prev) => ({ count: prev.count + 1 }))}>
          Increment
        </button>
      </div>
    )
  }
}
```

**setState with partial state:**

```tsx
class Form extends Component<{}, { name: string; email: string; submitted: boolean }> {
  constructor(props: {}) {
    super(props)
    this.state = { name: '', email: '', submitted: false }
  }

  render() {
    return (
      <form
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault()
          this.setState({ submitted: true })
        }}
      >
        <input
          value={this.state.name}
          onInput={(e: InputEvent) => this.setState({ name: (e.target as HTMLInputElement).value })}
        />
        <input
          value={this.state.email}
          onInput={(e: InputEvent) =>
            this.setState({ email: (e.target as HTMLInputElement).value })
          }
        />
        <button type="submit">Submit</button>
      </form>
    )
  }
}
```

**Difference from Preact:** Lifecycle methods (`componentDidMount`, `componentWillUnmount`, `shouldComponentUpdate`, `componentDidUpdate`, `componentWillReceiveProps`, `getSnapshotBeforeUpdate`) are **not** called. Use hooks for lifecycle logic. If you need class component lifecycle behavior, refactor to functional components with hooks.

### `cloneElement`

```ts
function cloneElement(vnode: VNode, props?: Props, ...children: VNodeChild[]): VNode
```

Clones a VNode with merged props. If new children are provided, they replace the original children. The key can be overridden via props. Anything that is not a VNode (text, a plain object) is returned as it is.

```tsx
const original = (
  <div class="a" id="x">
    child
  </div>
)
const cloned = cloneElement(original, { class: 'b' })
// cloned.props.class === 'b', cloned.props.id === 'x'

// Override children
const withNewChildren = cloneElement(original, {}, 'new child')

// Override key
const withNewKey = cloneElement(original, { key: 'new-key' })
```

**Real-world use case -- adding props to children:**

```tsx
function Toolbar(props: { children: VNode[] }) {
  return (
    <div class="toolbar">
      {props.children.map((child) => cloneElement(child, { class: 'toolbar-button' }))}
    </div>
  )
}
```

### `toChildArray`

```ts
function toChildArray(children: VNodeChild | VNodeChild[]): VNodeChild[]
```

Flattens nested children into a flat array, filtering out `null`, `undefined`, and booleans.

```tsx
toChildArray(['a', ['b', ['c']], null, false, 'd'])
// => ['a', 'b', 'c', 'd']

// Useful for manipulating children
function FilteredList(props: { children: VNodeChild }) {
  const items = toChildArray(props.children)
  return <ul>{items.slice(0, 5)}</ul> // show max 5
}
```

### `isValidElement`

```ts
function isValidElement(x: unknown): x is VNode
```

Returns `true` if JSX, `h()` or `cloneElement()` created the value. A plain object is not an element, whatever its keys are.

```tsx
const vnode = <div>Hello</div>
isValidElement(vnode) // true
isValidElement('string') // false
isValidElement(null) // false
isValidElement({ type: 'div', props: {}, children: [] }) // false: a plain object
```

### `createContext` / `useContext`

As in Preact: `createContext` returns a context with a `Provider`, and `useContext` reads the nearest one.

```tsx
import { createContext, useContext } from '@pyreon/preact-compat'

const Theme = createContext('light')

function ThemedButton() {
  const theme = useContext(Theme) // 'light'
  return <button class={theme}>Click me</button>
}
```

**Context with Provider pattern:**

```tsx
import { createContext, render, useContext } from '@pyreon/preact-compat'

const LocaleContext = createContext('en')

function Greeting() {
  const locale = useContext(LocaleContext)
  const messages: Record<string, string> = {
    en: 'Hello!',
    es: 'Hola!',
    fr: 'Bonjour!',
  }
  return <p>{messages[locale] ?? messages.en}</p>
}

// Usage
render(
  <LocaleContext.Provider value="es">
    <Greeting /> {/* renders "Hola!" */}
  </LocaleContext.Provider>,
  document.getElementById('app')!,
)
```

### `createRef`

```ts
function createRef<T>(): { current: T | null }
```

Creates a mutable ref object with an initial `current` value of `null`.

```tsx
import { createRef } from '@pyreon/preact-compat'

const inputRef = createRef<HTMLInputElement>()

// Later, after mount
inputRef.current?.focus()
```

### `options`

```ts
const options: Record<string, unknown>
```

An empty object exposed for compatibility with Preact plugins that inspect `options._hook`, `options.vnode`, `options._diff`, etc. No hooks are active -- this is a stub.

```tsx
// This will not throw, but the hook will not be called
options.vnode = (vnode) => {
  /* not called */
}
```

## Hooks (`@pyreon/preact-compat/hooks`)

### `useState`

```ts
function useState<T>(initial: T | (() => T)): [T, (v: T | ((prev: T) => T)) => void]
```

Returns `[value, setter]` -- the value directly, exactly like Preact. The component re-runs on `setState`.

```tsx
const [name, setName] = useState('Alice')
console.log(name) // 'Alice'

setName('Bob')
setName((prev) => prev + '!')

// Lazy initializer
const [cache, setCache] = useState(() => buildInitialCache())
```

**Real-world useState patterns:**

```tsx
// Toggle
function useToggle(initial = false) {
  const [value, setValue] = useState(initial)
  const toggle = () => setValue((prev) => !prev)
  return [value, toggle] as const
}

// Counter with bounds
function useBoundedCounter(min: number, max: number, initial: number) {
  const [count, setCount] = useState(Math.max(min, Math.min(max, initial)))

  return {
    count,
    increment: () => setCount((prev) => Math.min(max, prev + 1)),
    decrement: () => setCount((prev) => Math.max(min, prev - 1)),
    reset: () => setCount(initial),
  }
}

// Previous value tracking
function usePrevious<T>(value: T): T | undefined {
  const previous = useRef<T | undefined>(undefined)
  useEffect(() => {
    previous.current = value
  })
  return previous.current
}
```

### `useEffect`

```ts
function useEffect(fn: () => CleanupFn | void, deps?: unknown[]): void
```

Runs a side effect after render. The deps array is **honored** (re-runs when a dep changes), exactly like Preact. Return a cleanup function for disposal.

**Mount-only:** Pass `[]` to run once on mount; the cleanup runs on unmount.

```tsx
// Runs whenever `name` changes
useEffect(() => {
  document.title = name
}, [name])

// Runs once on mount
useEffect(() => {
  const ws = new WebSocket('/stream')
  ws.onmessage = (e) => setMessages((prev) => [...prev, JSON.parse(e.data)])
  return () => ws.close()
}, [])
```

**Data fetching pattern:**

```tsx
function UserProfile(props: { userId: number }) {
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setUser(null)
    setError('')

    fetch(`/api/users/${props.userId}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`The server answered ${response.status}`)
        return response.json()
      })
      .then(setUser)
      .catch((reason: Error) => {
        if (reason.name !== 'AbortError') setError(reason.message)
      })

    return () => controller.abort()
  }, [props.userId])

  if (error) return <p role="alert">{error}</p>
  if (!user) return <p>Loading…</p>

  return (
    <article>
      <h2>{user.name}</h2>
      <p>{user.email}</p>
    </article>
  )
}
```

### `useLayoutEffect`

Runs at the end of each render, before the elements of that render are in the page. A ref is `null` the first time, and afterwards the element still has its old content. Measure in `useEffect` instead: here it runs before the browser paints, so nothing flickers.

### `useMemo`

```ts
function useMemo<T>(fn: () => T, deps: unknown[]): T
```

Returns the memoized value directly (recomputed when `deps` change) -- exactly like Preact.

```tsx
const [numbers, setNumbers] = useState([1, 2, 3])
const sum = useMemo(() => numbers.reduce((a, b) => a + b, 0), [numbers])
console.log(sum) // 6

// Filtered + sorted list
const [items, setItems] = useState([{ name: 'Pear' }, { name: 'Apple' }])
const [filter, setFilter] = useState('')
const filteredItems = useMemo(() => items.filter((item) => item.name.includes(filter)), [items, filter])
const sortedItems = useMemo(() => [...filteredItems].sort((a, b) => a.name.localeCompare(b.name)), [filteredItems])
```

### `useCallback`

```ts
function useCallback<T extends (...args: unknown[]) => unknown>(fn: T, deps: unknown[]): T
```

Memoizes `fn` across re-renders, returning the same reference until a dep changes -- exactly like Preact (`useCallback(fn, deps)` is `useMemo(() => fn, deps)`).

### `useRef`

```ts
function useRef<T>(initial: T): { current: T }
function useRef<T>(initial: T | null): { current: T | null }
function useRef<T = undefined>(): { current: T | undefined }
```

Returns a `{ current }` object. If `initial` is provided, `current` is set to it; otherwise it starts at `undefined`, exactly like Preact.

```tsx
// DOM ref
const inputRef = useRef<HTMLInputElement>(null)
// later: inputRef.current?.focus()

// Mutable value store
const renderCount = useRef(0)
renderCount.current++
```

### `useReducer`

```ts
function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initial: S | (() => S),
): [S, (action: A) => void]
```

Returns `[state, dispatch]` -- the state value directly, exactly like Preact. Dispatch applies the reducer and re-renders the component.

```tsx
type Action =
  | { type: 'add'; text: string }
  | { type: 'remove'; id: number }
  | { type: 'toggle'; id: number }

interface Todo {
  id: number
  text: string
  done: boolean
}

function todoReducer(state: Todo[], action: Action): Todo[] {
  switch (action.type) {
    case 'add':
      return [...state, { id: Date.now(), text: action.text, done: false }]
    case 'remove':
      return state.filter((t) => t.id !== action.id)
    case 'toggle':
      return state.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t))
  }
}

function TodoApp() {
  const [todos, dispatch] = useReducer(todoReducer, [])

  return (
    <div>
      <button onClick={() => dispatch({ type: 'add', text: 'New todo' })}>Add</button>
      <ul>
        {todos.map((todo) => (
          <li key={todo.id}>
            <label>
              <input
                type="checkbox"
                checked={todo.done}
                onChange={() => dispatch({ type: 'toggle', id: todo.id })}
              />
              {todo.text}
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

### `useId`

```ts
function useId(): string
```

Returns a stable unique string (e.g. `:r0:`) scoped to the current component. Deterministic and hydration-safe.

```tsx
function LabeledInput(props: { label: string }) {
  const id = useId()
  return (
    <>
      <label for={id}>{props.label}</label>
      <input id={id} />
    </>
  )
}
```

### `useContext`

Re-export from `@pyreon/core`.

### Catching errors

Wrap the part that can fail in `<ErrorBoundary>`. Its `fallback` gets the error and a function that tries again:

```tsx
import { ErrorBoundary } from '@pyreon/preact-compat'

function Page() {
  return (
    <ErrorBoundary
      fallback={(error, reset) => (
        <div role="alert">
          <p>{String(error)}</p>
          <button onClick={reset}>Try again</button>
        </div>
      )}
    >
      <Report />
    </ErrorBoundary>
  )
}
```

The hook `useErrorBoundary` is exported too, but it does not catch anything yet ([#5436](https://github.com/pyreon/pyreon/issues/5436)). Use the component instead.

## Signals (`@pyreon/preact-compat/signals`)

This module provides a Preact Signals-compatible API with `.value` accessors, backed by Pyreon's reactive primitives. Use this when migrating from `@preact/signals`.

### `signal`

```ts
function signal<T>(initial: T): WritableSignal<T>

interface WritableSignal<T> {
  value: T // get (tracked) / set
  peek(): T // get (untracked)
}
```

Create a writable signal with `.value` accessor syntax.

```tsx
import { signal } from '@pyreon/preact-compat/signals'

const count = signal(0)
count.value++ // write
console.log(count.value) // read (tracked)
console.log(count.peek()) // read (untracked)
```

**Using signals in components:**

```tsx
import { computed, signal, useSignalEffect } from '@pyreon/preact-compat/signals'

// Global signals (can be shared across components)
const todos = signal<Array<{ id: number; text: string; done: boolean }>>([])
const filter = signal<'all' | 'active' | 'done'>('all')

const filteredTodos = computed(() => {
  const list = todos.value
  switch (filter.value) {
    case 'active':
      return list.filter((t) => !t.done)
    case 'done':
      return list.filter((t) => t.done)
    default:
      return list
  }
})

const remaining = computed(() => todos.value.filter((t) => !t.done).length)

function TodoApp() {
  useSignalEffect(() => {
    document.title = `${remaining.value} remaining`
  })

  return (
    <div>
      <p>{remaining.value} remaining</p>
      <ul>
        {filteredTodos.value.map((todo) => (
          <li key={todo.id}>{todo.text}</li>
        ))}
      </ul>
    </div>
  )
}
```

A component that reads `.value` renders again when the signal changes. Write `{count.value}` in JSX: a signal without `.value` as a child is not supported yet ([#5437](https://github.com/pyreon/pyreon/issues/5437)).

### `computed`

```ts
function computed<T>(fn: () => T): ReadonlySignal<T>

interface ReadonlySignal<T> {
  readonly value: T
  peek(): T
}
```

Create a derived signal. Reads via `.value` are tracked.

```tsx
import { signal, computed } from '@pyreon/preact-compat/signals'

const count = signal(3)
const doubled = computed(() => count.value * 2)
console.log(doubled.value) // 6

count.value = 10
console.log(doubled.value) // 20
```

**Chained computeds:**

```tsx
const price = signal(100)
const quantity = signal(2)
const taxRate = signal(0.08)

const subtotal = computed(() => price.value * quantity.value)
const tax = computed(() => subtotal.value * taxRate.value)
const total = computed(() => subtotal.value + tax.value)

console.log(total.value) // 216
```

### `effect`

```ts
function effect(fn: () => void | (() => void)): () => void
```

Runs `fn` reactively -- re-executes whenever tracked signal reads change. Returns a **dispose function**. Optionally return a cleanup function from `fn`.

```tsx
const dispose = effect(() => {
  console.log('Count is', count.value)
})

// With cleanup
const stopListening = effect(() => {
  const handler = () => console.log('resize')
  window.addEventListener('resize', handler)
  return () => window.removeEventListener('resize', handler)
})

// Stop tracking
dispose()
```

### `batch`

```ts
function batch<T>(fn: () => T): T
```

Groups multiple `.value` writes into a single reactive flush.

```tsx
batch(() => {
  count.value = 10
  name.value = 'Alice'
})
// Effects that depend on both run only once
```

### `useSignal`, `useComputed`, `useSignalEffect`

The component hooks from `@preact/signals`, for use inside a component:

- `useSignal(initial)`: a signal created on the first render; later renders return the same one.
- `useComputed(fn)`: a computed created once that always runs `fn` from the latest render.
- `useSignalEffect(fn)`: an effect that tracks the signals `fn` reads, runs `fn` from the latest render, and is disposed on unmount. A function returned from `fn` is its cleanup.

```tsx
import { useComputed, useSignal, useSignalEffect } from '@pyreon/preact-compat/signals'

function Counter() {
  const count = useSignal(0)
  const doubled = useComputed(() => count.value * 2)
  useSignalEffect(() => console.log(count.value))
  return <button onClick={() => count.value++}>{doubled.value}</button>
}
```

### Migrating from Preact Signals to Pyreon Signals

The `.value` accessor API is identical between `@preact/signals` and `@pyreon/preact-compat/signals`. The migration is a simple import swap:

```tsx
// Before
import { signal, computed, effect, batch } from '@preact/signals'

// After
import { signal, computed, effect, batch } from '@pyreon/preact-compat/signals'
```

If you want to migrate further to native Pyreon signals (getter function pattern instead of `.value`), the changes are:

```tsx
// Preact Signals style
const count = signal(0)
count.value++
console.log(count.value)

// Native Pyreon style
import { signal } from '@pyreon/reactivity'
const count = signal(0)
count.update((n) => n + 1)
console.log(count())
```

## Real-World Migration Examples

### Converting a Preact App Entry Point

```tsx
// Before (Preact)
import { h, render } from 'preact'
import { Router, Route } from 'preact-router'

const App = () => (
  <Router>
    <Route path="/" component={Home} />
    <Route path="/about" component={About} />
  </Router>
)

render(<App />, document.body)

// After (Pyreon)
import { h, render } from '@pyreon/preact-compat'
// Note: preact-router will need to be replaced with @pyreon/router

const App = () => (
  <div>
    <Home />
  </div>
)

render(<App />, document.getElementById('app')!)
```

### Converting a Component with Lifecycle Methods

```tsx
// Before (Preact class component)
import { Component, h } from 'preact'

class Timer extends Component {
  state = { seconds: 0 }
  interval = null

  componentDidMount() {
    this.interval = setInterval(() => {
      this.setState((prev) => ({ seconds: prev.seconds + 1 }))
    }, 1000)
  }

  componentWillUnmount() {
    clearInterval(this.interval)
  }

  render() {
    return <p>Seconds: {this.state.seconds}</p>
  }
}

// After (Pyreon functional component with hooks)
import { h } from '@pyreon/preact-compat'
import { useState, useEffect } from '@pyreon/preact-compat/hooks'

function Timer() {
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setSeconds((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  return <p>Seconds: {seconds}</p>
}
```

### Converting Signals-Based State Management

```tsx
// Before (@preact/signals)
import { signal, computed } from '@preact/signals'

const cart = signal<CartItem[]>([])
const totalPrice = computed(() =>
  cart.value.reduce((sum, item) => sum + item.price * item.quantity, 0),
)
const itemCount = computed(() => cart.value.reduce((sum, item) => sum + item.quantity, 0))

function addToCart(item: CartItem) {
  const existing = cart.value.find((i) => i.id === item.id)
  if (existing) {
    cart.value = cart.value.map((i) => (i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i))
  } else {
    cart.value = [...cart.value, { ...item, quantity: 1 }]
  }
}

// After (@pyreon/preact-compat/signals) -- exact same code!
import { signal, computed } from '@pyreon/preact-compat/signals'
// ... all code remains identical
```

## Handling Third-Party Preact Libraries

`pyreon({ compat: 'preact' })` also covers the imports inside your dependencies. No `resolve.alias` is needed.

**What does not work:**

- The default import of `preact/compat` (`import React from 'preact/compat'`) does not load ([#5553](https://github.com/pyreon/pyreon/issues/5553)). In your own code write `import * as React from 'preact/compat'`. A library with the default import stops the build.
- `preact/compat` maps to `@pyreon/preact-compat/compat` (the main entry plus the hooks, `memo` and `forwardRef`). Its React-only extras (`Children`, `StrictMode`, `createRoot` from `preact/compat/client`) are not provided, and in compat mode an import of any unaliased `preact/*` subpath prints a warning.
- Libraries that access `options._diff`, `options._commit`, or other internal hooks will not receive notifications
- Libraries that use `__H` (internal hooks state) or other underscore-prefixed internals will not work

## Migration Checklist

1. Turn the layer on with `pyreon({ compat: 'preact' })` in `vite.config.ts`. Imports from `preact` and `@preact/signals` can stay.
2. Hook state reads are unchanged -- `useState` returns the value directly (`count`, not `count()`), and deps arrays are honored, so most hook code ports as-is.
3. Lift any state that must survive an **ancestor** re-render -- a parent re-render rebuilds the child subtree, resetting nested `useState` and re-firing `useEffect([])`.
4. Replace class-based **error boundaries** (`componentDidCatch` / `getDerivedStateFromError`) with an `ErrorBoundary` component -- those class lifecycle methods are not implemented (the other four lifecycle methods do fire).
5. Verify any `options` plugin code -- the `options` object is an empty stub.
6. Check `toChildArray` usage -- should work identically.
7. Test `cloneElement` usage -- props merging behavior is the same.
8. Replace `preact-router` or other Preact-specific router with `@pyreon/router`.
9. Test `isValidElement` -- `true` for what JSX, `h()` and `cloneElement()` create, `false` for a plain object (as in Preact).
10. Write signals in JSX with `.value`: `{count.value}`, not `{count}`.

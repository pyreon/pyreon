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

**2. Keep your code.** Imports stay as they are, `import React from 'preact/compat'` too:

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

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## TypeScript

The plugin replaces `preact` in the build. TypeScript does not read the Vite config, so it needs two things. A new project made with `--compat preact` has both.

```json title="tsconfig.json"
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/preact-compat"
  }
}
```

```ts title="src/compat.d.ts"
declare module 'preact' {
  export * from '@pyreon/preact-compat'
}

declare module 'preact/hooks' {
  export * from '@pyreon/preact-compat/hooks'
}

declare module 'preact/compat' {
  export * from '@pyreon/preact-compat/compat'
}

declare module '@preact/signals' {
  export * from '@pyreon/preact-compat/signals'
}

declare module '@preact/signals-core' {
  export * from '@pyreon/preact-compat/signals'
}

// Libraries name these in their types; your own code does not need them.
declare module 'preact/jsx-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/jsx-dev-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/compat/jsx-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}

declare module 'preact/compat/jsx-dev-runtime' {
  export * from '@pyreon/preact-compat/jsx-runtime'
}
```

- **`jsxImportSource`** gives JSX the types of the layer, where class components are tags. Without it JSX has the types of `@pyreon/core`.
- **`src/compat.d.ts`** is for imports of `preact`, in your code and in the types of Preact libraries. Without it TypeScript does not find the module, or it finds Preact's own types, whose elements do not fit the ones of the layer. If you import from `@pyreon/preact-compat` and use no Preact library, you do not need the file.

The types have Preact's names. `ComponentChildren`, `FunctionalComponent`, `ComponentProps`, `HTMLAttributes`, `TargetedEvent` and the others of `preact` are in the main entry. React's names, such as `ChangeEvent`, `FC`, `ReactNode` and `ComponentPropsWithoutRef`, are in `@pyreon/preact-compat/compat`.

```tsx
import type { HTMLAttributes, TargetedMouseEvent } from 'preact'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: 'plain' | 'loud'
}

export function Card({ tone = 'plain', children, ...rest }: CardProps) {
  const log = (event: TargetedMouseEvent<HTMLDivElement>) => console.log(event.currentTarget.id)

  return (
    <div data-tone={tone} onClick={log} {...rest}>
      {children}
    </div>
  )
}
```

The names that Preact 10 has under `JSX` work as well, such as `JSX.HTMLAttributes<HTMLDivElement>` and `JSX.TargetedEvent`. `HTMLAttributes` has what every element has. For the attributes of one element, use its own type: `InputHTMLAttributes<HTMLInputElement>`.

Some things that Preact's types take are an error here:

| Refused | Instead |
| --- | --- |
| `suppressHydrationWarning` | Nothing silences the warning. Text that differs from the server's is replaced, so render what only the browser knows in an effect. |
| `AllHTMLAttributes` | The type of the element: `InputHTMLAttributes<HTMLInputElement>`, or `ComponentProps<'input'>` |

A function as the `action` of a form is refused in Preact and here: use `onSubmit`.

## Key Differences from Preact

`@pyreon/preact-compat` runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays. Most Preact code — including hooks-rules ordering and stale-closure semantics — behaves identically. The genuine differences:

| Behavior                                              | Preact                                     | @pyreon/preact-compat                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Compares a virtual tree, then changes the DOM | A component runs again and its elements are changed in place |
| Which child is kept, order of cleanups | Its own rules | React's rules, see [What a re-render keeps](#what-a-re-render-keeps) |
| Effect timing | `useEffect` after the browser painted | `useEffect` in a microtask, before the browser paints |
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

### Events and element props

A handler gets the event of the browser, as in Preact. The names are those of `preact/compat`, also in an app that imports only `preact`: `onChange` of a text field runs with every letter, `onFocus` and `onBlur` bubble, and `onDoubleClick` and `onClickCapture` work.

An element keeps its props as you wrote them, so code that reads `child.props.className` or merges handlers with `cloneElement` finds them. `strokeWidth`, `xlinkHref`, `autoFocus` and `defaultValue` of a `<select>` work too.

`onChange` and `onInput` are one event of the browser. `stopPropagation()` in one also stops the other further up.

## What a re-render keeps

As in Preact, a component keeps its state, its effects and its DOM nodes as long as the same component with the same `key` stands at the same place in its parent. The text a person typed, the focus and the scroll position stay too.

- Another component, another element or another `key` at that place starts new.
- `false` and `null` hold their place: `{open && <Panel />}` never touches what comes after it.
- In a list with keys, items keep their state when the order changes. Without keys, state goes by the index.
- State below `<Suspense>`, `<ErrorBoundary>`, a portal and the router's view is kept as well.
- What stands in a component of `@pyreon/elements` or `@pyreon/coolgrid` is kept, also in one that you built on them with `styled()`, `attrs()` or `rocketstyle()`. Since 0.64.

What stands in one of these components still starts new in these cases:

- The `tag` of an `Element` changes, or its `beforeContent` or `afterContent` comes or goes: the content stands in other elements then.
- The component gets a prop it did not have before. One that was `undefined` counts as one it had, apart from a `ref`.
- The content of an `Element` is a function that is another one with each render.
- It stands in a row of a `kinetic()` stagger or group.

An arrow function in the JSX is a new one with each render, so its source tells which component it is. (A `function (props) { … }` there is another component with each render: declare it outside.) Two arrow functions with the same source are one, and what they show keeps its state: `triggerFor('save')` and `triggerFor('open')` as the `trigger` of an `<Overlay>`, for example. Give the `<Overlay>` another `key` to start again.

Where Preact and React differ, `@pyreon/preact-compat` and `@pyreon/react-compat` both do as React does:

- A child without a key is looked for at its own index only. Preact also takes the next one of the same type, so a component can get the state of its neighbour when something before it changes.
- A fragment around an only child keeps the state of that child.
- All cleanups of an update run before its first new effect. Preact goes component by component.
- A component that sets state in every render is stopped after 50 renders in a row, with an error.
- `disabled={error}` with an empty text, `0` or `NaN` is off, in the HTML of the server too. Preact's server writes the attribute and its client takes it away again. Preact also leaves `autoFocus`, `autoPlay`, `allowFullScreen` and `itemScope` on.

A Pyreon component in a Preact app, for example `<RouterView>` or `<For>`, gets new props in place. It starts again in three cases:

- A prop that it read only once, while it was set up, has another value. A new inline handler and an object with equal content are no other value; [`nativeCompat`](/docs/native-compat) has the details.
- It gets a prop it did not have before.
- `<For>` gets another `each`, `by` or row function. It then builds all its rows again. Give it a signal (`each={todos}`) and create both functions once, outside the component or with `useCallback`. For a list in the state of Preact, use `.map()` with keys: the rows keep their elements and their state.

## Pyreon's own hooks in a component

The hooks of Pyreon work next to the hooks of Preact. The body of a component that uses a hook of Preact runs again when its state changes, and calls them all again.

**What a `use…` of Pyreon makes lasts as long as the component calls it**, as with the hooks of Preact. A form keeps what was typed, a query asks once, a table keeps its sorting, a debounced callback keeps its last call, and a connection stays open.

```tsx
const [page, setPage] = useState(1)
const orders = useQuery(() => ({ queryKey: ['orders', page], queryFn: () => api.orders(page) }))
const form = useForm({ initialValues: { note: '' }, onSubmit: ({ note }) => api.save(page, note) })

return (
  <form onSubmit={form.handleSubmit}>
    <p>{orders.isFetching() ? 'Loading' : `${orders.data()?.length} orders`}</p>
    <input {...form.register('note')} />
  </form>
)
```

- **The options are those of the last run.** In the example another `page` asks for that page, and `onSubmit` saves with the page on the screen.
- **What a hook starts with counts once**, as the value of `useState()` does: the `initialValues`, `schema`, `validateOn` and `debounceMs` of a form, the `features` of a table, the 1 in `useCounter(1)`. To begin a form with others, call `form.reset(values)` or give the component another `key`.
- **A bare `signal()` in the body starts over with each run**, like a `let`. So does what a `create…` function makes. Keep state in `useState()`.
- Two calls of the same hook are told apart by their order, as in Preact: do not call one of them in an `if`.

This holds since 0.62. Up to 0.61 only the hooks of `@pyreon/hooks`, `useSubscription()` and `useSSE()` lasted: a form started over with each run, and a body that read `useQuery()` asked the server again and again.

**`onMount()` and `effect()` belong to one run of the body.** The ones of the new run start as soon as its content is on the page, after the refs, and what the last run set up ends just before that. Only an `effect()` starts in the body itself, before the one of the last run ends. So for a moment there are two of them. An effect that sets something and puts it back, such as a class on `document.body`, belongs in `useEffect()`, and so does one that sends something: if it reads the signal that the body reads too, both run for the same change. To load data once, use `useQuery()` or `useEffect(..., [])`, not `onMount()`.

`useFetch()` with a URL asks once for each request. With a promise, as in `useFetch(getUser())`, the body itself asks again in every run: use `useQuery()` there.

`useDebouncedValue()` and `usePrevious()` compare the content of plain objects, lists and dates. A function, a `Map`, a `Set` or an object of a class that the body makes is another one in every run, so the body would run again and again: make it in `useCallback()` or `useMemo()`.

A component marked with [`nativeCompat()`](/docs/native-compat) runs once, as in Pyreon, and cannot use the hooks of Preact.

What `useState()`, `useReducer()` or `useMemo()` makes in its function lasts as long as the component, with the effects, listeners and mount hooks it has set up:

```tsx
const [uploader] = useState(() => createUploader({ transport: xhrTransport({ url: '/api/upload' }) }))
```

Not so in the body itself, also when a ref holds the object: `ref.current ??= createUploader(…)` makes it in one run, and it ends with that run.

## Module Structure

`@pyreon/preact-compat` mirrors Preact's multi-module structure:

| Import | Provides |
| --- | --- |
| `@pyreon/preact-compat` | `h`, `createElement`, `Fragment`, `render`, `hydrate`, `Component`, `PureComponent`, `createContext`, `useContext`, `createRef`, `cloneElement`, `toChildArray`, `isValidElement`, `createPortal`, `lazy`, `Suspense`, `ErrorBoundary`, `options`, `version` |
| `@pyreon/preact-compat/hooks` | `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useInsertionEffect`, `useMemo`, `useCallback`, `useRef`, `useImperativeHandle`, `useContext`, `useId`, `useSyncExternalStore`, `memo`, `forwardRef`, `useErrorBoundary`, `useDebugValue` (does nothing), `useTransition` (pending while an async function runs) and `useDeferredValue` (nothing is deferred) |
| `@pyreon/preact-compat/signals` | `signal`, `computed`, `effect`, `batch`, `untracked`, `Signal`, `useSignal`, `useComputed`, `useSignalEffect` |
| `@pyreon/preact-compat/compat` | Everything from the first two, for code that imports from `preact/compat`, and [`use`](/docs/react-compat#use), `useEffectEvent`, `isElement`, `isFragment`, `isMemo`, `flushSync`, `startTransition`, `StrictMode`, `unstable_batchedUpdates` |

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

Shows a tree in a DOM container; it is done when the call returns. Rendering into the same container again updates the tree in place, and `render(null, container)` removes it.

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
  context: unknown
  setState(
    partial: Partial<S> | null | ((prev: S, props: P) => Partial<S> | null),
    callback?: () => void,
  ): void
  forceUpdate(callback?: () => void): void
  render(props: P, state: S, context: unknown): VNodeChild
}
```

A class component with Preact's whole lifecycle, the old methods (`componentWillMount`, `componentWillReceiveProps`, `componentWillUpdate`) included. `setState` merges into the state of the next render; several calls in one handler render once.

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

**Error boundary:** a class with `getDerivedStateFromError` or `componentDidCatch` takes the errors of what it shows.

`defaultProps`, `contextType` and a `ref` that gets the instance work too. `getChildContext` is not supported: use `createContext`. An app without class components does not carry the code for them.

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
function isValidElement<P>(x: unknown): x is VNode<P>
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

As in Preact: `createContext` returns a context with a `Provider` and a `Consumer`, and `useContext` reads the nearest one. The context is its own provider too: `<Theme value={theme}>` is `<Theme.Provider value={theme}>`. When the value changes, every component that reads it renders again, also below a `memo` component.

```tsx
import { createContext, useContext } from '@pyreon/preact-compat'

const Theme = createContext('light')

function ThemedButton() {
  const theme = useContext(Theme)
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

**On a server**, as in Preact, no effect runs: not `useEffect`, `useLayoutEffect`, `useSignalEffect` or `useImperativeHandle`, and not `componentDidMount`. A state set while rendering is in the answer.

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

Runs as soon as the DOM of the whole update is in place, before the browser paints, children before their parents. Use it to measure an element. `useInsertionEffect` runs right before the layout effects.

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

Returns the value of the nearest `Provider`, or the default value. It reads a context made with `createContext` of `@pyreon/core` as well.

### `useSyncExternalStore`

```ts
function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
): T
```

Follows a store that is not made of hooks. The component renders again when `getSnapshot` returns another value.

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

The hook `useErrorBoundary` does the same for the component that calls it:

```ts
function useErrorBoundary(
  callback?: (error: Error, errorInfo: { componentStack?: string }) => void,
): [error: Error | undefined, resetError: () => void]
```

Makes the component the error boundary of what it renders, as in Preact. It takes an error that a component below throws in a render, an effect or a cleanup. `callback` runs once per error. `resetError()` clears the error and tries the content again.

```tsx
function SafeZone(props: { children: VNodeChild }) {
  const [error, resetError] = useErrorBoundary((err) => report(err))

  if (error) {
    return (
      <div class="error">
        <p>Error: {error.message}</p>
        <button onClick={resetError}>Try again</button>
      </div>
    )
  }

  return props.children
}
```

An error of the component itself, of its callback, or of what it shows for an error goes to the next boundary above. `redirect()` and `notFound()` from `@pyreon/router` are not errors and pass through. `errorInfo` is empty: Preact fills it only with `preact/debug`.

## Signals (`@pyreon/preact-compat/signals`)

This module provides a Preact Signals-compatible API with `.value` accessors, backed by Pyreon's reactive primitives. Use this when migrating from `@preact/signals`.

### `signal`

```ts
function signal<T>(initial: T): Signal<T>

class Signal<T> {
  value: T // get (tracked) / set
  peek(): T // get (untracked)
  subscribe(fn: (value: T) => void): () => void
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

**A signal in JSX:**

```tsx
const count = signal(0)

const Counter = () => (
  <button title={count} onClick={() => count.value++}>
    {count}
  </button>
)
```

As a child or an attribute, a signal shows its value. A new value changes only that text or attribute, and the component does not render again. With `{count.value}` it does.

A prop of your own that takes a value or a signal of it has the type `Signalish<string>`, from `@pyreon/preact-compat`.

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

A component that reads `.value` renders again when the signal changes.

### `computed`

```ts
function computed<T>(fn: () => T): ReadonlySignal<T>

interface ReadonlySignal<T> {
  readonly value: T
  peek(): T
}
```

Create a derived signal. Reads via `.value` are tracked. When `fn` throws, reading the signal throws that error.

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

### `untracked`

```ts
function untracked<T>(fn: () => T): T
```

Runs `fn` and returns its value. An effect or a computed around it does not follow the signals that `fn` reads.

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

// After (Pyreon, with `pyreon({ compat: 'preact' })` in vite.config.ts): the same code.
// Only the container is new: use an element of the page, not its body.
render(<App />, document.getElementById('app')!)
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

## Pages and Other Components the Framework Mounts

Hooks work in every component of your app, also where it does not appear as JSX: a page, a `_layout`, `_error`, `_loading` or `_404` file, a route's `component`, `styled(Card)`, a component you pass to `Dynamic`, `Defer`, `island()` or a slot.

Such a component follows Preact's rule as soon as it uses a hook of Preact: its body runs again when its state or a context changes, or a prop or signal it reads. Without one it is run as a Pyreon component. A signal does not run its body again, so read signals and queries in a function, `{() => todos.data()?.length}`, as the pages of a new project do. A changed prop runs it again if the body read that prop, unless the body has set something up: an effect, a `computed()`, `onMount`, `useForm`, `useQuery`. A bare `signal()` does not count as that, so next to one read a changing prop in a function too, `{() => props.query.tab}`, or keep that state in `useState`. Development warns when a signal starts over this way.

In a component with Preact hooks, a form or a query of Pyreon lasts, and a bare `signal()` starts over with each run: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## Handling Third-Party Preact Libraries

`pyreon({ compat: 'preact' })` also covers the imports inside your dependencies. No `resolve.alias` is needed. `preact-router`, `wouter-preact`, `@tanstack/preact-query` and `react-hook-form` were tried in a browser and do the same as with Preact.

**What may stay installed.** The real `preact` can stay in `node_modules`, also because a library brings it along. With the plugin nothing imports it, in the browser or on the server: the plugin finds the libraries in your `package.json` that name it as a dependency or a peer, and what they bring along, CommonJS ones included. A library the plugin cannot find that way (it imports the framework without naming it) needs a line in `ssr.noExternal`.

**What does not work:**

- `preact/compat` has no `Children`, `createFactory`, `findDOMNode` or `unmountComponentAtNode` here, and there is no `preact/compat/client`. For `Children`, use `toChildArray(children)`: it gives a flat array. An import of any other `preact/*` subpath prints a warning.
- Libraries that access `options._diff`, `options._commit`, or other internal hooks will not receive notifications
- Libraries that use `__H` (internal hooks state) or other underscore-prefixed internals will not work. `preact-iso` is one.

## Migration Checklist

1. Turn the layer on with `pyreon({ compat: 'preact' })` in `vite.config.ts`. Imports from `preact` and `@preact/signals` can stay.
2. Hook state reads are unchanged -- `useState` returns the value directly (`count`, not `count()`), and deps arrays are honored, so most hook code ports as-is.
3. Class components stay as they are; replace `getChildContext` with `createContext`.
4. Verify any `options` plugin code -- the `options` object is an empty stub.
5. Check `toChildArray` usage -- should work identically.
6. Test `cloneElement` usage -- props merging behavior is the same.
7. Keep your libraries. `preact-router`, `wouter-preact`, `@tanstack/preact-query` and `react-hook-form` run on the layer as they are. `preact-iso` reads Preact's internals, so replace it, for example with `@pyreon/router`.
8. Test `isValidElement` -- `true` for what JSX, `h()` and `cloneElement()` create, `false` for a plain object (as in Preact).

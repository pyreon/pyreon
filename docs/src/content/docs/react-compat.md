---
title: '@pyreon/react-compat'
description: React-compatible hook API that runs on Pyreon's fine-grained reactive engine.
---

`@pyreon/react-compat` lets you write familiar React-style code -- hooks, `createRoot`, `lazy`, `memo`, portals -- while running on Pyreon's signal-based reactive engine under the hood. It is designed as a migration path: swap your imports and keep your component code. It runs the **value + re-render model** -- `useState` returns the value directly (not a getter), the component body re-runs on state change, hooks are positional, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays -- so most React code behaves identically, including hooks-rules ordering and stale-closure semantics.

<PackageBadge name="@pyreon/react-compat" href="/docs/react-compat" />

:::note
The compat layer is at **near-full public-API parity** with React, not complete parity, and it is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release. Check the differences and unsupported APIs on this page before migrating a large app.
:::

## Installation

:::code-group

```bash [npm]
npm install @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
pnpm add -D vite @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
yarn add -D vite @pyreon/vite-plugin
```

:::

## Quick Start

**1. Turn the layer on** in the Vite config:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'react' })] })
```

The option points every import from `react` and `react-dom` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the first hook fails.

**2. Keep your code.** Imports stay as they are, `import React from 'react'` too:

```tsx title="src/main.tsx"
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

function Counter() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    document.title = `Count: ${count}`
  }, [count])

  return (
    <button className="counter" onClick={() => setCount((previous) => previous + 1)}>
      Clicked {count} times
    </button>
  )
}

createRoot(document.getElementById('app')!).render(<Counter />)
```

You can also import from `@pyreon/react-compat` and `@pyreon/react-compat/dom` directly, which is the same code. The examples below use names from there.

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## TypeScript

The plugin replaces `react` in the build. TypeScript does not read the Vite config, so it needs two things. A new project made with `--compat react` has both.

```json title="tsconfig.json"
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/react-compat"
  }
}
```

```ts title="src/compat.d.ts"
declare module 'react' {
  export * from '@pyreon/react-compat'
}

declare module 'react-dom' {
  export * from '@pyreon/react-compat/dom'
}

declare module 'react-dom/client' {
  export * from '@pyreon/react-compat/dom'
}

// Libraries name these in their types; your own code does not need them.
declare module 'react/jsx-runtime' {
  export * from '@pyreon/react-compat/jsx-runtime'
}

declare module 'react/jsx-dev-runtime' {
  export * from '@pyreon/react-compat/jsx-runtime'
}
```

- **`jsxImportSource`** gives JSX the types of React: events with `nativeEvent`, class components as tags, a context as a tag. Without it JSX has the types of `@pyreon/core`.
- **`src/compat.d.ts`** is for imports of `react`, in your code and in the types of React libraries. Without it TypeScript does not find the module, or it finds `@types/react`, whose elements do not fit the ones of the layer. If you import from `@pyreon/react-compat` and use no React library, you do not need the file.

The types have React's names and follow React's: props, refs, hooks and events of a component that you bring along are checked as before.

```tsx
import { forwardRef, type ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'plain' | 'loud'
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ tone = 'plain', className, ...rest }, ref) => (
    <button ref={ref} className={`button ${tone} ${className ?? ''}`} {...rest} />
  ),
)
```

Some things that React's types take are an error here:

| Refused | Instead |
| --- | --- |
| `<form action={save}>` with a function | `onSubmit`, with `event.preventDefault()` and `new FormData(event.currentTarget)`. A form with a text as its `action` is sent by the browser, as always. |
| `suppressHydrationWarning` | Nothing silences the warning. Text that differs from the server's is replaced, so render what only the browser knows in an effect. |
| A `Set`, a generator or another iterable as a child | An array: `{[...names]}` |
| `AllHTMLAttributes` | The type of the element: `InputHTMLAttributes<HTMLInputElement>`, or `ComponentProps<'input'>` |

## Key Differences from React

`@pyreon/react-compat` runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays. Most React code -- including hooks-rules ordering and stale-closure semantics -- behaves identically. The genuine differences:

| Behavior                                              | React                                      | @pyreon/react-compat                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Compares a virtual tree, then changes the DOM | A component runs again and its elements are changed in place |
| Concurrent mode                                       | `useTransition` / `useDeferredValue` defer updates | No priorities: `startTransition` runs its function at once, and `useDeferredValue` returns the value. `useTransition` is pending while an async function runs. `flushSync` works: the change is on the page when it returns |
| Effect timing | `useInsertionEffect` before the DOM changes, `useEffect` after the browser painted | `useInsertionEffect` right before the layout effects, `useEffect` in a microtask, before the browser paints |
| A render that throws, no `ErrorBoundary` | Takes the whole page away | Keeps the old content and reports the error |
| `version`                                             | Real React version                         | Reports `19.0.0-pyreon`                                                                                                                                                                                                              |

### Reading State

`useState` returns the value directly and the component re-runs on state change -- exactly like React.

```tsx
// React
const [count, setCount] = useState(0)
console.log(count) // 0

// @pyreon/react-compat -- identical
const [count, setCount] = useState(0)
console.log(count) // 0
```

### Closures follow React semantics

`useState` returns a plain value captured at render time, so a long-lived callback created in `useEffect([])` sees the value from the render it was created in -- exactly like React. Use the **updater form** to read the latest value, or include the value in the deps array to re-create the callback:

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

> If you want reads that are always current regardless of closure age, drop to Pyreon's native API -- a `signal()` from `@pyreon/reactivity` always returns the live value via its getter.

### Events and element props

A handler gets React's event: the fields of the browser's event, `nativeEvent`, `currentTarget`, `isDefaultPrevented()`, `isPropagationStopped()` and `persist()`. The names and the `type` are React's:

- `onChange` of a text field runs with every letter. At the end of a composition, for example with a Japanese keyboard, it runs once more, also when the text stays the same. React leaves that one out.
- `onFocus` and `onBlur` bubble, so a form hears its fields.
- `onDoubleClick` and the handlers for the way down, such as `onClickCapture`, work.

An element keeps its props as you wrote them. Code that reads `child.props.className`, or that merges handlers with `cloneElement` (the `asChild` pattern), finds React's names. `strokeWidth`, `xlinkHref`, `autoFocus` and `defaultValue` of a `<select>` do what they do in React.

Three things differ, because the handlers sit on the elements and not on the root:

- `onChange` and `onInput` are one event of the browser. `stopPropagation()` in one also stops the other further up.
- An event from inside a portal reaches the handlers around the portal's target in the page. It does not reach those around `createPortal` in your components.
- A handler that you give to a component of Pyreon gets the event of the browser.

### Controlled fields

A text field or a `<select>` with a `value` shows what your state says, as in React. A text that `onChange` does not take goes again, and the text cursor stays where it is when it is taken. `<select multiple>` takes a list as its `value`.

A checkbox or radio with a `checked` prop is controlled as well. Its `onChange` comes from the click: it runs after every `onClick` on the way up the page, and before the render they cause. The box shows what your state says, so one whose `onChange` does not update the state goes back to what it was. After a click with `preventDefault()` it shows the old value until the next render, as in React. One difference: when an `onClick` of the box itself stops the click, `stopPropagation()` in its `onChange` does not keep the change from an `onChange` further up.

```tsx
<label>
  <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
  Done
</label>
```

## What a re-render keeps

As in React, a component keeps its state, its effects and its DOM nodes as long as the same component with the same `key` stands at the same place in its parent. The text a person typed, the focus and the scroll position stay too.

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

A Pyreon component in a React app, for example `<RouterView>` or `<For>`, gets new props in place. It starts again in three cases:

- A prop that it read only once, while it was set up, has another value. A new inline handler and an object with equal content are no other value; [`nativeCompat`](/docs/native-compat) has the details.
- It gets a prop it did not have before.
- `<For>` gets another `each`, `by` or row function. It then builds all its rows again. Give it a signal (`each={todos}`) and create both functions once, outside the component or with `useCallback`. For a list in the state of React, use `.map()` with keys: the rows keep their elements and their state.

## Pyreon's own hooks in a component

The hooks of Pyreon work next to the hooks of React. The body of a component that uses a hook of React runs again when its state changes, and calls them all again.

**What a `use…` of Pyreon makes lasts as long as the component calls it**, as with the hooks of React. A form keeps what was typed, a query asks once, a table keeps its sorting, a debounced callback keeps its last call, and a connection stays open.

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
- Two calls of the same hook are told apart by their order, as in React: do not call one of them in an `if`.

This holds since 0.62. Up to 0.61 only the hooks of `@pyreon/hooks`, `useSubscription()` and `useSSE()` lasted: a form started over with each run, and a body that read `useQuery()` asked the server again and again.

**`onMount()` and `effect()` belong to one run of the body.** The ones of the new run start as soon as its content is on the page, after the refs, and what the last run set up ends just before that. Only an `effect()` starts in the body itself, before the one of the last run ends. So for a moment there are two of them. An effect that sets something and puts it back, such as a class on `document.body`, belongs in `useEffect()`, and so does one that sends something: if it reads the signal that the body reads too, both run for the same change. To load data once, use `useQuery()` or `useEffect(..., [])`, not `onMount()`.

`useFetch()` with a URL asks once for each request. With a promise, as in `useFetch(getUser())`, the body itself asks again in every run: use `useQuery()` there.

`useDebouncedValue()` and `usePrevious()` compare the content of plain objects, lists and dates. A function, a `Map`, a `Set` or an object of a class that the body makes is another one in every run, so the body would run again and again: make it in `useCallback()` or `useMemo()`.

A component marked with [`nativeCompat()`](/docs/native-compat) runs once, as in Pyreon, and cannot use the hooks of React.

What `useState()`, `useReducer()` or `useMemo()` makes in its function lasts as long as the component, with the effects, listeners and mount hooks it has set up:

```tsx
const [uploader] = useState(() => createUploader({ transport: xhrTransport({ url: '/api/upload' }) }))
```

Not so in the body itself, also when a ref holds the object: `ref.current ??= createUploader(…)` makes it in one run, and it ends with that run.

## API Reference

### State

#### `useState`

```ts
function useState<T>(initial: T | (() => T)): [T, (v: T | ((prev: T) => T)) => void]
```

Returns a `[value, setter]` tuple -- the value directly, exactly like React. The component re-runs when the setter is called. The setter accepts a value or an updater function, and has a stable identity across renders.

```tsx
const [count, setCount] = useState(0)
console.log(count) // 0

setCount(5) // set directly
setCount((prev) => prev + 1) // updater function

// Lazy initializer (runs once during setup)
const [data, setData] = useState(() => expensiveComputation())
```

#### `useReducer`

```ts
function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initialState: S,
): [S, (action: A) => void]
function useReducer<S, A, I>(
  reducer: (state: S, action: A) => S,
  initialArg: I,
  init: (arg: I) => S,
): [S, (action: A) => void]
```

Works like React's `useReducer`. Returns `[state, dispatch]` -- the state value directly. Dispatch applies the reducer and re-renders the component, and has a stable identity across renders. A function as the first state is the state, as in React. For a state that is made once, use `init`.

```tsx
type Action = { type: 'inc' } | { type: 'dec' } | { type: 'reset'; value: number }

const reducer = (state: number, action: Action): number => {
  switch (action.type) {
    case 'inc':
      return state + 1
    case 'dec':
      return state - 1
    case 'reset':
      return action.value
  }
}

const [count, dispatch] = useReducer(reducer, 0)

dispatch({ type: 'inc' }) // count === 1
dispatch({ type: 'inc' }) // count === 2
dispatch({ type: 'reset', value: 0 }) // count === 0
```

**Real-world reducer example -- form state machine:**

```tsx
interface FormState {
  status: 'idle' | 'submitting' | 'success' | 'error'
  data: Record<string, string>
  error: string | null
}

type FormAction =
  | { type: 'field'; name: string; value: string }
  | { type: 'submit' }
  | { type: 'success' }
  | { type: 'error'; message: string }
  | { type: 'reset' }

const formReducer = (state: FormState, action: FormAction): FormState => {
  switch (action.type) {
    case 'field':
      return { ...state, data: { ...state.data, [action.name]: action.value } }
    case 'submit':
      return { ...state, status: 'submitting', error: null }
    case 'success':
      return { ...state, status: 'success' }
    case 'error':
      return { ...state, status: 'error', error: action.message }
    case 'reset':
      return { status: 'idle', data: {}, error: null }
  }
}

function ContactForm() {
  const [state, dispatch] = useReducer(formReducer, {
    status: 'idle',
    data: {},
    error: null,
  })

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    dispatch({ type: 'submit' })
    try {
      await fetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify(state.data),
      })
      dispatch({ type: 'success' })
    } catch (err) {
      dispatch({ type: 'error', message: String(err) })
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <input
        value={state.data.name ?? ''}
        onInput={(e) =>
          dispatch({
            type: 'field',
            name: 'name',
            value: (e.target as HTMLInputElement).value,
          })
        }
      />
      <button type="submit" disabled={state.status === 'submitting'}>
        {state.status === 'submitting' ? 'Sending...' : 'Send'}
      </button>
      {state.error && <p class="error">{state.error}</p>}
    </form>
  )
}
```

### Effects

**On a server**, a component runs what it runs in React's server render. No effect runs and no imperative handle is filled, `useSyncExternalStore` shows the server snapshot and never subscribes, and a state set while rendering is in the answer. One difference: React refuses a store without a server snapshot, this layer shows its client snapshot.

#### `useEffect`

```ts
function useEffect(fn: () => CleanupFn | void, deps?: unknown[]): void
```

Runs a side effect after render. The `deps` array is **honored** (the effect re-runs when a dep changes via `Object.is` comparison), exactly like React. Return a cleanup function to dispose resources when the effect re-runs or the component unmounts.

```tsx
useEffect(() => {
  const controller = new AbortController()
  fetch(`/api/user/${id}`, { signal: controller.signal })
    .then((res) => res.json())
    .then(setUser)
  return () => controller.abort()
}, [id])
```

**Mount-only effects:** Pass an empty deps array `[]` to run exactly once on mount; the cleanup runs on unmount.

```tsx
useEffect(() => {
  console.log('Component mounted')
  const ws = new WebSocket('wss://api.example.com/stream')
  return () => ws.close()
}, [])
```

**Real-world effect patterns:**

```tsx
// DOM measurement
function AutoSizeTextarea() {
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  return (
    <textarea
      ref={ref}
      value={text}
      onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
    />
  )
}

// Intersection observer
function LazyImage(props: { src: string }) {
  const [visible, setVisible] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return <div ref={ref}>{visible ? <img src={props.src} /> : <div class="placeholder" />}</div>
}

// Document event listener
function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title
  }, [title])
}

// Media query
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false)

  useEffect(() => {
    const mql = window.matchMedia(query)
    setMatches(mql.matches)
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches)
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [query])

  return matches
}
```

#### `useLayoutEffect`

Runs as soon as the DOM of the whole update is in place, before the browser paints, children before their parents. Use it to measure an element. `useInsertionEffect` runs right before the layout effects.

### Memoization

#### `useMemo`

```ts
function useMemo<T>(fn: () => T, deps: unknown[]): T
```

Returns the memoized value directly (recomputed when `deps` change via `Object.is` comparison) -- exactly like React.

```tsx
const [items, setItems] = useState([1, 2, 3])
const total = useMemo(() => items.reduce((a, b) => a + b, 0), [items])

console.log(total) // 6
```

**Real-world memoization:**

```tsx
function ProductList() {
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'name' | 'price'>('name')

  // Each memo only recalculates when its specific dependencies change
  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return q ? products.filter((p) => p.name.toLowerCase().includes(q)) : products
  }, [products, search])

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => (a[sortBy] < b[sortBy] ? -1 : a[sortBy] > b[sortBy] ? 1 : 0))
  }, [filtered, sortBy])

  const totalPrice = useMemo(() => sorted.reduce((sum, p) => sum + p.price, 0), [sorted])

  return (
    <div>
      <input
        placeholder="Search..."
        onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
      />
      <p>Total: ${totalPrice.toFixed(2)}</p>
      <ul>
        {sorted.map((p) => (
          <li>
            {p.name} - ${p.price}
          </li>
        ))}
      </ul>
    </div>
  )
}
```

#### `useCallback`

```ts
function useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: unknown[]): T
```

Memoizes `fn` across re-renders, returning the same reference until a dep changes -- exactly like React (`useCallback(fn, deps)` is `useMemo(() => fn, deps)`).

```tsx
const handleClick = useCallback((id: number) => {
  setSelected(id)
}, [])
```

#### `memo`

```ts
function memo<P>(
  component: (props: P) => VNodeChild,
  areEqual?: (prev: P, next: P) => boolean,
): (props: P) => VNodeChild
```

Compares a component's props before it runs again: shallowly, or with your `areEqual`. As in React, an update the component starts itself (its own `useState` / `useReducer`, a context it reads, `useSyncExternalStore`) is never skipped.

A memoized child with equal props does not run when its parent does.

```tsx
const MyComponent = memo((props: { name: string }) => <div>{props.name}</div>)
```

### Refs

#### `useRef`

```ts
function useRef<T>(initial: T): { current: T }
function useRef<T>(initial: T | null): { current: T | null }
function useRef<T = undefined>(): { current: T | undefined }
```

Returns a mutable `{ current }` object, identical in shape to React's ref. Like React, `useRef()` with no argument starts at `undefined`; use `useRef<HTMLInputElement>(null)` for a DOM ref.

```tsx
const inputRef = useRef<HTMLInputElement>(null)

// Attach to an element
<input ref={inputRef} />

// Read later
inputRef.current?.focus()
```

**Storing mutable values (non-DOM):**

```tsx
function Stopwatch() {
  const [elapsed, setElapsed] = useState(0)
  const intervalRef = useRef<number | null>(null)

  const start = () => {
    intervalRef.current = window.setInterval(() => {
      setElapsed((prev) => prev + 1)
    }, 1000)
  }

  const stop = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }

  return (
    <div>
      <p>{elapsed}s</p>
      <button onClick={start}>Start</button>
      <button onClick={stop}>Stop</button>
    </div>
  )
}
```

#### `useImperativeHandle`

```ts
function useImperativeHandle<T>(
  ref: Ref<T> | undefined,
  init: () => T,
  deps?: unknown[],
): void
```

Puts the value returned by `init` into the ref on mount, and `null` on unmount. The ref can be an object or a function. A function ref gets the value, and a function that it returns runs as its cleanup. Safe to pass `null` or `undefined` as the ref.

```tsx
interface FancyInputAPI {
  focus: () => void
  reset: () => void
  getValue: () => string
}

function FancyInput(props: { ref?: { current: FancyInputAPI | null } }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')

  useImperativeHandle(props.ref, () => ({
    focus: () => inputRef.current?.focus(),
    reset: () => {
      setValue('')
      inputRef.current?.focus()
    },
    getValue: () => value,
  }))

  return (
    <input
      ref={inputRef}
      value={value}
      onInput={(e) => setValue((e.target as HTMLInputElement).value)}
    />
  )
}

// Parent component
function Form() {
  const fancyRef = useRef<FancyInputAPI>(null)

  return (
    <div>
      <FancyInput ref={fancyRef} />
      <button onClick={() => fancyRef.current?.focus()}>Focus</button>
      <button onClick={() => fancyRef.current?.reset()}>Reset</button>
    </div>
  )
}
```

### Context

#### `createContext` / `useContext`

```ts
function createContext<T>(defaultValue: T): CompatContext<T>
function useContext<T>(ctx: CompatContext<T>): T
```

`createContext` returns a context with a React-style `Provider` that supports nesting (an inner Provider overrides an outer one for its subtree) and re-renders consumers when its `value` changes. `useContext` reads the nearest Provider's value and subscribes the calling component to future changes. Usage is identical to React, and `<ThemeCtx value="dark">` works too, as in React 19:

```tsx
const ThemeCtx = createContext('light')

function App() {
  return (
    <ThemeCtx.Provider value="dark">
      <ThemedButton />
    </ThemeCtx.Provider>
  )
}

function ThemedButton() {
  const theme = useContext(ThemeCtx) // 'dark'
  return <button class={theme}>Click me</button>
}
```

**Real-world context example -- toast notifications:**

```tsx
interface Toast {
  id: string
  message: string
  type: 'info' | 'success' | 'error'
}

interface ToastAPI {
  toasts: Toast[]
  add: (message: string, type?: Toast['type']) => void
  remove: (id: string) => void
}

const ToastContext = createContext<ToastAPI>({
  toasts: [],
  add: () => {},
  remove: () => {},
})

function ToastProvider(props: { children: VNodeChild }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const api: ToastAPI = {
    toasts,
    add(message, type = 'info') {
      const id = Math.random().toString(36).slice(2)
      setToasts((prev) => [...prev, { id, message, type }])
      setTimeout(() => api.remove(id), 5000)
    },
    remove(id) {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    },
  }

  return (
    <ToastContext.Provider value={api}>
      {props.children}
      <div class="toast-container">
        {toasts.map((toast) => (
          <div class={`toast toast-${toast.type}`}>
            {toast.message}
            <button onClick={() => api.remove(toast.id)}>&times;</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// Consuming component
function SaveButton() {
  const toast = useContext(ToastContext)

  const handleSave = async () => {
    try {
      await saveData()
      toast.add('Saved successfully!', 'success')
    } catch {
      toast.add('Failed to save', 'error')
    }
  }

  return <button onClick={handleSave}>Save</button>
}
```

### Unique IDs

#### `useId`

```ts
function useId(): string
```

Returns a stable, deterministic unique string (e.g. `:r0:`, `:r1:`) scoped to the current component instance. Safe for SSR hydration -- IDs are based on the component's effect scope, not a global counter.

```tsx
function FormField(props: { label: string; children: VNodeChild }) {
  const id = useId()
  return (
    <div class="form-field">
      <label for={id}>{props.label}</label>
      <div id={id}>{props.children}</div>
    </div>
  )
}
```

**Accessible form with useId:**

```tsx
function AccessibleCombobox() {
  const id = useId()
  const listboxId = `${id}-listbox`
  const inputId = `${id}-input`
  const [open, setOpen] = useState(false)

  return (
    <div>
      <label for={inputId}>Fruit</label>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={listboxId}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      />
      {open && (
        <ul id={listboxId} role="listbox" aria-labelledby={inputId}>
          <li role="option" aria-selected="false">Apple</li>
          <li role="option" aria-selected="false">Cherry</li>
        </ul>
      )}
    </div>
  )
}
```

### Concurrent Mode Shims

#### `useTransition`

```ts
function useTransition(): [isPending: boolean, startTransition: (fn: () => unknown) => void]
```

`isPending` is `true` while the promise of an async function is open, so it can disable a button. An error in the function reaches the nearest error boundary. Pyreon has no concurrent mode: the function runs at once, and what it changes is shown at once.

```tsx
const [isPending, startTransition] = useTransition()

<button
  disabled={isPending}
  onClick={() =>
    startTransition(async () => {
      await save(draft)
      setDraft('')
    })
  }
>
  Save
</button>
```

#### `useDeferredValue`

```ts
function useDeferredValue<T>(value: T): T
```

Returns the value as-is. No deferral in Pyreon.

#### `useOptimistic`

```ts
function useOptimistic<S, A = S>(
  passthrough: S,
  reducer?: (state: S, action: A) => S,
): [S, (action: A) => void]
```

React 19's `useOptimistic`. Returns `[optimisticState, addOptimistic]`. `optimisticState` is `passthrough` reduced through every pending optimistic action; calling `addOptimistic(action)` layers an action onto the state and re-renders. The `addOptimistic` function has a stable identity across renders, matching React's guarantee. When no `reducer` is supplied, each action replaces the state outright (`(_state, action) => action`).

In React, optimistic updates are discarded once the surrounding async action settles and the host re-renders with the real value -- a behavior that relies on concurrent transitions. Pyreon has no concurrent transitions, so the faithful equivalent is: **the optimistic overlay is cleared whenever `passthrough` changes by reference** (`Object.is` comparison) -- that is, when the real update lands. Until then, the layered actions stay applied. For the canonical "show optimistic state -> await the action -> render the real value" flow, the observable behavior matches React. Called outside a component render, it degrades gracefully -- returning the base value and a no-op adder.

```tsx
function TodoList(props: { todos: Todo[]; onAdd: (text: string) => Promise<void> }) {
  const [optimisticTodos, addOptimisticTodo] = useOptimistic(
    props.todos,
    (state: Todo[], newTodo: Todo) => [...state, { ...newTodo, pending: true }],
  )

  const handleAdd = async (text: string) => {
    // Renders the pending row immediately
    addOptimisticTodo({ id: crypto.randomUUID(), text, pending: false })
    await props.onAdd(text)
    // When the parent passes a fresh `todos` array, the overlay resets
    // to the real list (passthrough changed by reference).
  }

  return (
    <ul>
      {optimisticTodos.map((todo) => (
        <li class={todo.pending ? 'pending' : ''}>{todo.text}</li>
      ))}
    </ul>
  )
}
```

#### `useEffectEvent`, `Activity`, `ViewTransition`, `cache`

React 19.x's newer exports are available:

- `useEffectEvent(fn)` returns a stable function that always calls the latest `fn`, so an effect can call it without listing it in its deps.
- `<Activity mode="visible" | "hidden">` keeps its children mounted and hides them when `hidden`. It renders a wrapper element (`display: contents` while visible). Unlike React, a hidden tree's effects keep running.
- `<ViewTransition>` renders its children without React's View Transitions animation.
- `cache(fn)` returns `fn` unchanged, which is what React's `cache` does outside Server Components.

### Portals

#### `createPortal`

```ts
function createPortal(children: VNodeChild, target: Element): VNodeChild
```

Renders `children` into a different DOM `target`, just like React's `createPortal`.

```tsx
function Modal(props: { open: boolean; children: VNodeChild }) {
  return props.open
    ? createPortal(
        <div class="modal-overlay">
          <div class="modal">{props.children}</div>
        </div>,
        document.getElementById('modal-root')!,
      )
    : null
}
```

**Dropdown positioned outside the flow:**

```tsx
function Dropdown(props: { trigger: VNodeChild; children: VNodeChild }) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLDivElement>(null)

  return (
    <div ref={triggerRef} onClick={() => setOpen((prev) => !prev)}>
      {props.trigger}
      {open &&
        createPortal(
          <div
            class="dropdown-menu"
            style={(() => {
              const rect = triggerRef.current?.getBoundingClientRect()
              return rect ? `position:fixed;top:${rect.bottom}px;left:${rect.left}px` : ''
            })()}
          >
            {props.children}
          </div>,
          document.body,
        )}
    </div>
  )
}
```

### Suspense and Lazy Loading

#### `lazy`

```ts
function lazy<P extends object>(load: () => Promise<{ default: ComponentFn<P> }>): LazyComponent<P>
```

Wraps a dynamic import. The returned component renders `null` until the module resolves. Pair with `<Suspense>` to show a fallback.

On the server, `renderToString` and `renderToStream` wait for a chunk that has not loaded yet, so the HTML carries the real content and hydration adopts it — even when the browser's chunk has not landed yet: the server nodes stay in place and are hydrated when it does. `lazy` of `@pyreon/core` works too: hooks in the loaded component have their state either way.

```tsx
const Dashboard = lazy(() => import('./Dashboard'))
const Settings = lazy(() => import('./Settings'))
const Profile = lazy(() => import('./Profile'))

function App() {
  const [page, setPage] = useState('dashboard')

  return (
    <div>
      <nav>
        <button onClick={() => setPage('dashboard')}>Dashboard</button>
        <button onClick={() => setPage('settings')}>Settings</button>
        <button onClick={() => setPage('profile')}>Profile</button>
      </nav>
      <Suspense fallback={<div class="loading-skeleton" />}>
        {page === 'dashboard' ? (
          <Dashboard />
        ) : page === 'settings' ? (
          <Settings />
        ) : page === 'profile' ? (
          <Profile />
        ) : (
          <div>Not found</div>
        )}
      </Suspense>
    </div>
  )
}
```

#### `use`

```ts
function use<T>(resource: Promise<T> | Context<T>): T
```

Returns the value of a promise, or of a context. It may stand in a condition. While the promise is open, the nearest `<Suspense>` shows its fallback. When the promise fails, its error goes to the nearest error boundary.

```tsx
const user = loadUser() // outside the component: each render needs the same promise

function Name() {
  return <p>{use(user).name}</p>
}

<Suspense fallback={<p>Loading…</p>}>
  <Name />
</Suspense>
```

Make the promise outside the component, or hand it in as a prop. One that the body makes itself works too: while the component waits, it runs again after each answer, takes the promises it had asked first and ignores the new ones. But each of those is one more request, and so is every later render. A state that the body sets asks anew. In one server render it can do that 50 times, then the render fails with an error.

A server render waits for the promise. The browser asks again, and until it has its own answer the content from the server stays on the page, as in React. Its buttons and fields work from the answer on. For that the server puts two comments around the content of a component that got a promise.

Let the component ask on both sides. When only the browser asks, because the server had the value from somewhere else, nothing marks its content: the place is empty until the answer is there. When only the server asks, and the component shows another one that asks, what follows that one is on the page twice until its answer is there.

#### `Suspense` / `ErrorBoundary`

Re-exported from `@pyreon/core`. `<Suspense>` shows a fallback while a `lazy()` component or `use(promise)` below it waits. `<ErrorBoundary>` catches errors in its subtree.

```tsx
function App() {
  return (
    <ErrorBoundary
      fallback={(err, reset) => (
        <div>
          <p>Error: {String(err)}</p>
          <button onClick={reset}>Retry</button>
        </div>
      )}
    >
      <Suspense fallback={<LoadingSkeleton />}>
        <Dashboard />
      </Suspense>
    </ErrorBoundary>
  )
}
```

### Batching

#### `batch`

```ts
function batch<T>(fn: () => T): T
```

Groups multiple signal updates into a single flush. React 18 batches updates automatically inside event handlers; Pyreon does the same, but `batch` gives you explicit control for updates outside of event handlers.

```tsx
batch(() => {
  setName('Alice')
  setAge(30)
  setRole('admin')
})
// Only one re-computation, not three
```

**Batch with async boundaries:**

```tsx
async function fetchAndUpdate() {
  const [user, posts] = await Promise.all([fetchUser(), fetchPosts()])

  // Multiple updates from async result -- batch them
  batch(() => {
    setUser(user)
    setPosts(posts)
    setLoading(false)
  })
}
```

### Additional Exports

#### Lifecycle Hooks

`@pyreon/react-compat` does not export `onMount` / `onUnmount`. In a React-style component, use `useEffect` (a returned cleanup runs on unmount). Pyreon's own lifecycle hooks come from `@pyreon/core`. They [work here too](#pyreons-own-hooks-in-a-component), once for each run of the body. In a component marked with [`nativeCompat()`](/docs/native-compat) the body runs once, and so do they:

```tsx
import { nativeCompat, onMount, onUnmount } from '@pyreon/core'

const Tracker = nativeCompat(function Tracker() {
  onMount(() => {
    console.log('Mounted')
    return () => console.log('Cleanup from onMount')
  })
  onUnmount(() => console.log('Unmounted'))
  return <div>Hello</div>
})
```

#### Error boundaries

There is no `useErrorBoundary` hook. Use the exported `<ErrorBoundary>` component (re-exported from `@pyreon/core`):

```tsx
import { ErrorBoundary } from '@pyreon/react-compat'

function SafeWrapper(props: { children: VNodeChild }) {
  return (
    <ErrorBoundary fallback={(err, reset) => <div class="error" onClick={reset}>{String(err)}</div>}>
      {props.children}
    </ErrorBoundary>
  )
}
```

#### Other exports

| Export | Behaviour |
| --- | --- |
| `createElement`, `h`, `Fragment` | Build elements without JSX. `h` is the same function as `createElement`. |
| `cloneElement`, `isValidElement`, `createRef` | As in React. |
| `useSyncExternalStore` | As in React. |
| `useActionState` | As in React: two submits run one after the other, and the error of an action reaches the nearest error boundary. |
| `act` | Runs a function and waits for its updates, for tests. |
| `batch` | Groups several updates into one, from `@pyreon/reactivity`. |
| `useDebugValue` | Does nothing. |
| `Profiler` | Renders its children. `onRender` is not called. |

## DOM Entry Point

### `@pyreon/react-compat/dom`

The target of both `react-dom` and `react-dom/client` in compat mode, so it carries React 19's public surface of both:

| Export | Behaviour |
| --- | --- |
| `createRoot`, `hydrateRoot` | Mount, or take over server-rendered markup; `root.render(next)` updates the tree in place, `root.unmount()` removes it. |
| `createPortal`, `flushSync`, `unstable_batchedUpdates`, `version` | Same as the main entry (`unstable_batchedUpdates` is `batch`). |
| `useFormState` | The former name of `useActionState`. |
| `render`, `hydrate`, `unmountComponentAtNode` | React 17's legacy root API; rendering into the same container again updates the tree in place. |
| `preconnect`, `prefetchDNS`, `preload`, `preloadModule`, `preinit`, `preinitModule` | Insert one deduplicated `<link>` / `<script>` into `<head>`; no-ops without a document. |
| `findDOMNode`, `useFormStatus`, `requestFormReset` | Not provided: they throw a `[Pyreon]` error naming the replacement (a ref; `useActionState`'s `isPending`; `form.reset()`). |

#### `createRoot`

```ts
function createRoot(container: Element): { render(element: VNodeChild): void; unmount(): void }
```

```tsx
import { createRoot } from '@pyreon/react-compat/dom'

const root = createRoot(document.getElementById('app')!)
root.render(<App />)

// Later -- show something else
root.render(<NewApp />)

// Later -- clean up
root.unmount()
```

Calling `render` again updates what is there, as in React: the same component keeps its state. Calling `unmount` multiple times is safe.

#### `render`

```ts
function render(element: VNodeChild, container: Element): void
```

Legacy API matching React 17's `ReactDOM.render`. Mounts `element` into `container`.

```tsx
import { render } from '@pyreon/react-compat/dom'

render(<App />, document.getElementById('app')!)
```

## Common Migration Patterns

### State, effect, and memo reads port as-is

`useState` / `useReducer` / `useMemo` return plain values and deps arrays are honored, so most hook code needs no changes:

```tsx
// React and @pyreon/react-compat — identical
const [count, setCount] = useState(0)
const doubled = useMemo(() => count * 2, [count])

useEffect(() => {
  document.title = `Count: ${count}`
}, [count])

return <div>{count} / {doubled}</div>
```

## Migration Gotchas

### Pages and Other Components the Framework Mounts

Hooks work in every component of your app, also where it does not appear as JSX: a page, a `_layout`, `_error`, `_loading` or `_404` file, a route's `component`, `styled(Card)`, a component you pass to `Dynamic`, `Defer`, `island()` or a slot.

Such a component follows React's rule as soon as it uses a hook of React: its body runs again when its state or a context changes, or a prop or signal it reads. Without one it is run as a Pyreon component. A signal does not run its body again, so read signals and queries in a function, `{() => todos.data()?.length}`, as the pages of a new project do. A changed prop runs it again if the body read that prop, unless the body has set something up: an effect, a `computed()`, `onMount`, `useForm`, `useQuery`. A bare `signal()` does not count as that, so next to one read a changing prop in a function too, `{() => props.query.tab}`, or keep that state in `useState`. Development warns when a signal starts over this way.

In a component with React hooks, a form or a query of Pyreon lasts, and a bare `signal()` starts over with each run: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

### Third-Party React Libraries

`pyreon({ compat: 'react' })` also covers the imports inside your dependencies. No `resolve.alias` is needed. These libraries were tried:

| Library | Result |
| --- | --- |
| `@tanstack/react-query` | Works |
| `zustand` | As in React, `persist` included |
| `jotai`, `swr`, `react-hook-form`, `react-redux` | Work, also in a server render |
| `virtua` | As in React: rows, scrolling, `scrollToIndex` |
| `@xyflow/react` | As in React: nodes, edges, dragging, zoom, minimap |
| `react-aria`, `react-aria-components` | Buttons, checkboxes, text fields and dialogs as in React. Select and other lists open empty: they render into a document of their own, which the layer cannot do yet |

A library that needs the inside of React does not work: one with its own renderer, or one that reads React's internal fields. An import that the layer does not provide, such as `react-dom/server`, prints a warning that names it.

**What may stay installed.** The real `react` and `react-dom` can stay in `node_modules`, also because a library brings it along. With the plugin nothing imports it, in the browser or on the server: the plugin finds the libraries in your `package.json` that name it as a dependency or a peer, and what they bring along, CommonJS ones included. A library the plugin cannot find that way (it imports the framework without naming it) needs a line in `ssr.noExternal`.

### forwardRef

`forwardRef` works as in React: the function gets `(props, ref)`. The first type is what the ref holds, the second is the props. The ref is also a prop, so a new component can take it directly:

```tsx
// Code with forwardRef from 'react' stays as it is
const TextInput = forwardRef<HTMLInputElement, { name: string }>((props, ref) => (
  <input ref={ref} {...props} />
))

// In new code, ref is an ordinary prop
const PlainInput = (props: { name: string; ref?: Ref<HTMLInputElement> }) => <input {...props} />
```

### React.Children

The `Children` API is supported (`map`, `forEach`, `count`, `toArray`, `only`), but operates on Pyreon `VNodeChild` shapes. For simple cases, standard array methods on `props.children` work too.

### Class components

`Component` and `PureComponent` work as in React, with `setState`, `forceUpdate`, the whole lifecycle, `defaultProps`, `contextType` and refs to the instance. A class with `getDerivedStateFromError` or `componentDidCatch` is an error boundary for what it shows.

- `getSnapshotBeforeUpdate` runs right after the `render` of its component. React calls it when every component of the update has rendered.
- The old context (`childContextTypes`, `getChildContext`) and string refs are not there, as in React 19.
- `componentDidCatch` gets an empty `componentStack`.

An app without class components does not carry the code for them.

### Strict Mode

`<StrictMode>` is a pass-through that renders its children directly — no double-invocation checks. It is kept so migrated code does not break.

## Migration Checklist

1. Turn the layer on with `pyreon({ compat: 'react' })` in `vite.config.ts`. Imports from `react` and `react-dom` can stay.
2. Hook state reads are unchanged -- `useState` / `useReducer` / `useMemo` return values directly (`count`, not `count()`), and deps arrays are honored, so most hook code ports as-is.
3. Replace concurrent-mode-dependent behavior -- `useTransition` / `useDeferredValue` / `startTransition` defer nothing, so any code relying on deferral needs another approach.
4. Check third-party library compatibility. Libraries using React internals will need alternatives. `react` itself may stay installed.
5. `forwardRef`, `memo`, and the `Children` API are all implemented, so those wrappers can stay.
6. `<StrictMode>` is a harmless pass-through; you can keep it.

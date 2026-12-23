# @pyreon/react-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

React-compatible API shim — write React-style hooks that run on Pyreon's reactive engine.

`@pyreon/react-compat` is a near-full React 19 surface (`useState`, `useEffect`, `useReducer`, `useRef`, `useId`, `useSyncExternalStore`, `useTransition`, `useDeferredValue`, `useImperativeHandle`, `useActionState`, `useOptimistic`, `useEffectEvent`, `use`, `useLayoutEffect`, `useInsertionEffect`, plus `forwardRef`, `memo`, `lazy`, `Suspense`, `createContext`, `createPortal`, `cloneElement`, `Children`, `StrictMode`, `Profiler`, `Activity`, `ViewTransition`, `cache`, `Component`, `PureComponent`) backed by Pyreon's signal-based reactivity. The `./dom` subpath provides `createRoot` as a drop-in for `react-dom/client`. It runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, hooks are positional, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays — so most React code behaves identically, including hooks-rules ordering and stale-closure semantics. **This is a compat shim, not React** — it intentionally diverges in a few places where React's reconciliation model conflicts with Pyreon's per-component re-render. The escape hatch is to drop the compat layer and use Pyreon's native API directly.

## Install

```bash
bun add @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

## Quick start

**1. Turn the layer on** in the Vite config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'react' })] })
```

The option points every import from `react` and `react-dom` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the first hook fails.

**2. Keep your code.** Named imports stay as they are:

```tsx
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

`import React from 'react'` does not load in this version: write `import * as React from 'react'`.

Keep `@types/react` and `@types/react-dom` installed, and your editor checks this code as before. You can also import from `@pyreon/react-compat` and `@pyreon/react-compat/dom` directly, which is the same code.

## Subpath exports

| Subpath                                | Surface                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/react-compat`                 | Full React 19 surface — every hook listed above, plus `Fragment`, `h` / `createElement`, `createRef`, `cloneElement`, `Children`, `createContext` / `useContext`, `createPortal`, `forwardRef`, `memo`, `lazy`, `Suspense`, `ErrorBoundary`, `StrictMode`, `Profiler`, `Component`, `PureComponent`, `act`, `flushSync`, `startTransition`, `useDebugValue`, `isValidElement`, `version` |
| `@pyreon/react-compat/dom`             | Drop-in for `react-dom` and `react-dom/client`: `createRoot`, `hydrateRoot`, `createPortal`, `flushSync`, legacy `render` / `hydrate` / `unmountComponentAtNode`, resource hints; `findDOMNode` / `useFormStatus` / `requestFormReset` throw with the replacement |
| `@pyreon/react-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/react-compat/jsx-dev-runtime` | Dev variant — same runtime                                                                     |

## Key differences from React

`@pyreon/react-compat` runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays. So most React code — including hooks-rules ordering and stale-closure semantics — behaves identically. The genuine differences are:

| Behavior                                              | React                                      | `@pyreon/react-compat`                                                                                                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reactive engine                                       | VDOM diff + reconciliation                 | Pyreon signals driving a per-component re-render                                                                                                                                                                                       |
| **Nested child state across an _ancestor_ re-render** | Preserved (reconciliation by position/key) | **Reset** — a parent re-render rebuilds the child subtree, so a nested component's `useState` / `useReducer` / `useRef` revert to their initial values and `useEffect([])` re-fires. `memo` does not prevent this. Lift such state up, or avoid re-rendering the ancestor. |
| Class components                                      | Full lifecycle support                     | **Unsupported** — `Component` / `PureComponent` are stubs; `setState` / `forceUpdate` warn-and-no-op, lifecycle methods never fire, `render()` returns `null`. Use function components with hooks. |
| Concurrent mode                                       | `useTransition` / `useDeferredValue` defer updates | **No-ops** — all updates are synchronous; `useTransition` returns `[false, fn => fn()]`, `useDeferredValue` / `startTransition` / `flushSync` are synchronous pass-throughs |
| `useLayoutEffect` / `useInsertionEffect`              | Distinct timing (sync before paint / before mutations) | Both run before the elements are in the page; measure in `useEffect` |
| `version`                                             | Real React version                         | Reports `19.0.0-pyreon` — gates on React 19 work; exact-version equality won't match                                                                                                                                                |

### Hooks behave like React

`useState` returns the value directly and the component re-runs on state change — no getter call:

```tsx
const [count, setCount] = useState(0)
console.log(count) // 0 — the value, exactly like React
```

Because the component re-runs, hooks are positional (call them at the top level, not in conditions/loops) and closures follow the usual React rules — use the updater form for the latest value inside long-lived callbacks:

```tsx
useEffect(() => {
  const id = setInterval(() => {
    setCount((prev) => prev + 1) // updater form reads the latest
  }, 1000)
  return () => clearInterval(id)
}, [])
```

### `createRoot` from `./dom`

```tsx
import { createRoot } from '@pyreon/react-compat/dom'

const root = createRoot(document.getElementById('app')!)
root.render(<App />)
root.unmount()
```

## Gotchas

- **Nested child state resets when an ancestor re-renders.** A parent re-render rebuilds the whole child subtree, so a nested component's `useState` / `useReducer` / `useRef` revert to their initial values and its `useEffect([])` runs again (re-subscribing / re-fetching). Keep state that must survive ancestor re-renders lifted up, or split the re-rendering ancestor out. (`memo` does not prevent this — the subtree is still rebuilt.)
- **Class components are unsupported stubs.** `Component` / `PureComponent` exist for import compatibility, but `setState` / `forceUpdate` warn-and-no-op, lifecycle methods never fire, and `render()` returns `null`. Use function components with hooks; use `onMount` / `onUnmount` from `@pyreon/core` for lifecycle and an `ErrorBoundary` component for error handling.
- **Concurrent-mode APIs are synchronous.** `useTransition` returns `[false, fn => fn()]`, `useDeferredValue` returns the value as-is, and `startTransition` / `flushSync` run synchronously — Pyreon has no concurrent mode, so these are kept for compatibility but defer nothing.
- **`Children` API is supported** (`map`, `forEach`, `count`, `toArray`, `only`) but works on Pyreon `VNodeChild` shapes.
- **The DOM is fully replaced on re-render in the compat layer** — there's no VDOM diffing. Pre-captured `elementHandle()` references in tests will point at detached nodes; always re-query the DOM after a state change.
- **`version`** reports `19.0.0-pyreon` — code that gates on React 19 keeps working; code that asserts equality won't match.

## React libraries

`pyreon({ compat: 'react' })` also covers the imports inside your dependencies. No `resolve.alias` is needed. [React libraries on the layer](https://pyreon.dev/docs/react-compat#third-party-react-libraries) lists the ones that were tried in a browser, and says what stops the others.

A library that needs the inside of React does not work: one with its own renderer, one that reads React's internal fields, or one built on class components.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. In `@pyreon/react-compat` the child is a new instance: its `useState` / `useReducer` / `useRef` start over, its `useEffect([])` runs again, and its DOM is rebuilt. React keeps the child and updates it.

What works today:

- Keep state that must survive in a store, or in a signal created outside the component, and read it from the child, or lift it into the parent and pass it down.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Documentation

Full docs: [pyreon.dev/docs/react-compat](https://pyreon.dev/docs/react-compat) (or `docs/src/content/docs/react-compat.md` in this repo).

## License

MIT

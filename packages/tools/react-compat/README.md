# @pyreon/react-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

React-compatible API shim — write React-style hooks that run on Pyreon's reactive engine.

`@pyreon/react-compat` is a near-full React 19 surface (`useState`, `useEffect`, `useReducer`, `useRef`, `useId`, `useSyncExternalStore`, `useTransition`, `useDeferredValue`, `useImperativeHandle`, `useActionState`, `useOptimistic`, `useEffectEvent`, `use`, `useLayoutEffect`, `useInsertionEffect`, plus `forwardRef`, `memo`, `lazy`, `Suspense`, `createContext`, `createPortal`, `cloneElement`, `Children`, `StrictMode`, `Profiler`, `Activity`, `ViewTransition`, `cache`, `Component`, `PureComponent`) backed by Pyreon's signal-based reactivity. The `./dom` subpath provides `createRoot` as a drop-in for `react-dom/client`. It runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, hooks are positional, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays — so most React code behaves identically, including hooks-rules ordering and stale-closure semantics. A child keeps its state and its DOM when the parent renders again. **This is a compat shim, not React** — there is no concurrent rendering, and a few small things differ, see [Key differences from React](#key-differences-from-react). The escape hatch is to drop the compat layer and use Pyreon's native API directly.

## Install

```bash
bun add @pyreon/react-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -D vite @pyreon/vite-plugin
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

**2. Keep your code.** Imports stay as they are, `import React from 'react'` too:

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

You can also import from `@pyreon/react-compat` and `@pyreon/react-compat/dom` directly, which is the same code.

## TypeScript

`tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/react-compat"
  }
}
```

`src/compat.d.ts`, for imports of `react` in your code and in React libraries:

```ts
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

The types follow React's. What they refuse, and what to write instead: [TypeScript](https://pyreon.dev/docs/react-compat#typescript).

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
| Rendering | Compares a virtual tree, then changes the DOM | A component runs again and its elements are changed in place. State, focus and DOM nodes are kept as in React, since 0.64 also inside `Element` and `Text` of `@pyreon/elements`, see [What a re-render keeps](https://pyreon.dev/docs/react-compat#what-a-re-render-keeps) |
| `getSnapshotBeforeUpdate` | When every component of the update has rendered | Right after the `render` of its own component |
| Concurrent mode                                       | `useTransition` / `useDeferredValue` defer updates | No priorities: `startTransition` runs its function at once, and `useDeferredValue` returns the value. `useTransition` is pending while an async function runs. `flushSync` works: the change is on the page when it returns |
| Effect timing | `useInsertionEffect` before the DOM changes, `useEffect` after the browser painted | `useInsertionEffect` right before the layout effects, `useEffect` in a microtask, before the browser paints |
| `useSyncExternalStore` without a server snapshot      | Throws during a server render              | Shows the client snapshot in the answer (`getSnapshot`) |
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

- **Pyreon's own hooks work here and last**: a `useForm()` keeps what was typed and a `useQuery()` asks once, with the options of the last run. A bare `signal()` in the body starts over with each run, like a `let`: keep state in `useState()`. [More](https://pyreon.dev/docs/react-compat#pyreons-own-hooks-in-a-component).
- **Class components work**, with their whole lifecycle; an app without them does not carry the code. The old context (`getChildContext`) and string refs are not there, as in React 19.
- **Concurrent-mode APIs defer nothing.** `startTransition` runs its function at once and `useDeferredValue` returns the value as-is. `useTransition` is pending while an async function runs. Pyreon has no concurrent mode.
- **`Children` API is supported** (`map`, `forEach`, `count`, `toArray`, `only`) but works on Pyreon `VNodeChild` shapes.
- **A Pyreon component starts again when React would keep it in three cases:** when a prop that it read only once, while it was set up, has another value, when it gets a prop it did not have before, and when `<For>` gets another `each`, `by` or row function. Its other props update in place. For a list in component state, use `.map()` with keys.
- **`version`** reports `19.0.0-pyreon` — code that gates on React 19 keeps working; code that asserts equality won't match.

## React libraries

`pyreon({ compat: 'react' })` also covers the imports inside your dependencies. No `resolve.alias` is needed. [React libraries on the layer](https://pyreon.dev/docs/react-compat#third-party-react-libraries) lists the ones that were tried.

A library that needs the inside of React does not work: one with its own renderer, or one that reads React's internal fields.

## Documentation

Full docs: [pyreon.dev/docs/react-compat](https://pyreon.dev/docs/react-compat) (or `docs/src/content/docs/react-compat.md` in this repo).

## License

MIT

# @pyreon/preact-compat

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Preact-compatible API shim — write Preact-style code that runs on Pyreon's reactive engine.

`@pyreon/preact-compat` mirrors Preact's module structure (`@pyreon/preact-compat`, `@pyreon/preact-compat/hooks`, `@pyreon/preact-compat/signals`) and provides `h` / `Fragment` / `render` / `hydrate` / `Component` / `PureComponent` / `createContext` / `createRef` / `cloneElement` / `createPortal` / `lazy` / `Suspense` / `ErrorBoundary` plus the standard hooks set, all backed by Pyreon's signal-based reactivity. **This is a compat shim, not Preact**: the differences are listed below. The escape hatch is to drop the compat layer and use Pyreon's native API directly.

## Install

```bash
bun add @pyreon/preact-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -D vite @pyreon/vite-plugin
```

## Quick start

**1. Turn the layer on** in the Vite config:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'preact' })] })
```

The option points every import from `preact`, `preact/hooks`, `preact/compat` and `@preact/signals` to this package, and it lets the layer handle the JSX of your app. Both are needed: with import aliases alone, the first hook fails.

**2. Keep your code.** Imports stay as they are, `import React from 'preact/compat'` too:

```tsx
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

You can also import from `@pyreon/preact-compat` and its `/hooks` and `/signals` directly, which is the same code.

## TypeScript

`tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/preact-compat"
  }
}
```

`src/compat.d.ts`, for imports of `preact` in your code and in Preact libraries:

```ts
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

The types follow Preact's. What they refuse, and what to write instead: [TypeScript](https://pyreon.dev/docs/preact-compat#typescript).

## Subpath exports

| Subpath                                 | Surface                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@pyreon/preact-compat`                 | Core: `h` / `createElement`, `Fragment`, `render`, `hydrate`, `Component`, `PureComponent`, `createContext` / `useContext`, `createRef`, `cloneElement`, `toChildArray`, `isValidElement`, `createPortal`, `lazy`, `Suspense`, `ErrorBoundary`, `options`, `version` |
| `@pyreon/preact-compat/hooks`           | `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback`, `useRef`, `useId`, `memo`, `forwardRef`, `useImperativeHandle`, `useInsertionEffect`, `useSyncExternalStore`, `useDebugValue`, `useTransition`, `useDeferredValue`, `useErrorBoundary` |
| `@pyreon/preact-compat/compat`          | `preact/compat`: the core and the hooks in one module, `use`, `useEffectEvent`, `isElement`, `isFragment`, `isMemo`, `flushSync`, `startTransition`, `StrictMode`, `unstable_batchedUpdates`, and a default export (`import React from 'preact/compat'`) |
| `@pyreon/preact-compat/signals`         | `signal`, `computed`, `effect`, `batch`, `untracked`, `useSignal`, `useComputed`, `useSignalEffect`, `Signal`, `ReadonlySignal`, `WritableSignal` |
| `@pyreon/preact-compat/jsx-runtime`     | JSX automatic runtime (`jsx`, `jsxs`, `Fragment`)                                              |
| `@pyreon/preact-compat/jsx-dev-runtime` | Dev variant — same runtime, with source location info                                          |

## Key differences from Preact

`@pyreon/preact-compat` runs the **value + re-render model**: `useState` returns the value directly (not a getter), the component body re-runs on state change, and `useEffect` / `useMemo` / `useCallback` honor their deps arrays. So most Preact code — including hooks-rules ordering and stale-closure semantics — behaves identically. The genuine differences are:

| Behavior                                   | Preact                                       | `@pyreon/preact-compat`                                                                                                                                                                                                              |
| ------------------------------------------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Compares a virtual tree, then changes the DOM | A component runs again and its elements are changed in place. State, focus and DOM nodes are kept, since 0.64 also inside `Element` and `Text` of `@pyreon/elements`, see [What a re-render keeps](https://pyreon.dev/docs/preact-compat#what-a-re-render-keeps) |
| Which child is kept, order of cleanups | Its own rules | React's rules, as in `@pyreon/react-compat`: a child without a key is looked for at its own index only, and all cleanups of an update run before its first new effect |
| Effect timing | `useEffect` after the browser painted | `useEffect` in a microtask, before the browser paints |
| Signals `.value`                           | Native Preact Signals API                    | Wrapped Pyreon signals with the same `.value` interface                                                                                                                                                                              |
| `version`                                  | Real Preact version                          | Reports `10.0.0-pyreon` — gates on Preact 10 work; exact-version equality won't match                                                                                                                                                |

### Hooks behave like Preact

`useState` returns the value directly and the component re-runs on state change — no getter call:

```tsx
const [count, setCount] = useState(0)
console.log(count) // 0 — the value, exactly like Preact
```

Because the component re-runs, hooks are positional (call them at the top level, not in conditions/loops) and closures follow the usual Preact rules — use the updater form for the latest value inside long-lived callbacks:

```tsx
useEffect(() => {
  const id = setInterval(() => {
    setCount((prev) => prev + 1) // updater form reads the latest
  }, 1000)
  return () => clearInterval(id)
}, [])
```

### Signals subpath

`@pyreon/preact-compat/signals` mirrors `@preact/signals` — `signal(initial)` / `computed(fn)` / `effect(fn)` / `batch(fn)` — and the returned objects expose a `.value` getter/setter so existing `@preact/signals` consumer code keeps working.

## Gotchas

- **Pyreon's own hooks work here and last**: a `useForm()` keeps what was typed and a `useQuery()` asks once, with the options of the last run. A bare `signal()` in the body starts over with each run, like a `let`: keep state in `useState()`. [More](https://pyreon.dev/docs/preact-compat#pyreons-own-hooks-in-a-component).
- **Class components work**, with their whole lifecycle; an app without them does not carry the code. `getChildContext` is not supported: use `createContext`.
- **A Pyreon component starts again when Preact would keep it in three cases:** when a prop that it read only once, while it was set up, has another value, when it gets a prop it did not have before, and when `<For>` gets another `each`, `by` or row function. Its other props update in place. For a list in component state, use `.map()` with keys.
- **`version`** reports `10.0.0-pyreon` — code that gates on Preact 10 keeps working; code that asserts equality to a specific Preact version won't match.

## Documentation

Full docs: [pyreon.dev/docs/preact-compat](https://pyreon.dev/docs/preact-compat) (or `docs/src/content/docs/preact-compat.md` in this repo).

## License

MIT

---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
'@pyreon/runtime-dom': minor
'@pyreon/core': minor
'@pyreon/reactivity': patch
'@pyreon/compiler': patch
---

`@pyreon/react-compat` and `@pyreon/preact-compat` keep components and DOM nodes on a re-render, as React and Preact do. Before, each render of a parent mounted its children again. Class components work in both layers.

- A component keeps its state, refs, memos and effects as long as the same component with the same `key` stands at the same place in its parent. A changed `key`, type or place starts it new. This holds below `<Suspense>`, `<ErrorBoundary>`, `<Show>`, `<For>`, a portal and `<RouterView>` too, but not inside `Element` and `Text` of `@pyreon/elements` or a component built on one of them.
- Elements are changed in place, so focus, caret, scroll position and typed text stay, with the same exception.
- `Component` and `PureComponent` have the whole lifecycle, `defaultProps`, `contextType`, refs to the instance, and `getDerivedStateFromError` / `componentDidCatch`. In `@pyreon/react-compat` they were stubs. An app without classes does not carry the code.
- `useInsertionEffect`, refs and `useLayoutEffect` run when the DOM of the whole update is in place, before the browser paints. `useEffect` runs after them, in a microtask.
- An error in an update reaches the nearest error boundary. What a boundary takes also reaches `registerErrorHandler`, once.
- State set several times in one handler renders once, and not at all when it ends where it was. A component that sets state on each render is stopped after 50 renders in a row, with an error.
- `useSyncExternalStore` reads with the `getSnapshot` of the last render, `useImperativeHandle` takes a function as its ref, and a context has a `Consumer`.
- `@pyreon/preact-compat` has `useInsertionEffect` and `useSyncExternalStore`, and `render` into the same container updates the tree.

What to check when you update:

- State you lifted up, or a `key` you changed, only to survive a parent's render is no longer needed.
- Code that relied on a child starting new with each render of its parent needs a `key` that changes.
- `useEffect(…, [])` of a child runs once, no longer with each render of its parent.
- Preact: `useErrorBoundary` returns `[error, reset]` as in `preact/hooks`. It used to take a handler that returned `true` and to return nothing.
- Preact: give a context its value with `<Context.Provider value>`. `provide()` and `withContext()` of `@pyreon/core` take contexts made with `createContext` of `@pyreon/core`.

`Show`, `Switch` and `Match` of `@pyreon/core` are marked with `nativeCompat`, so every compat layer passes them through. `defaultValue` and `defaultChecked` reach the element as they are written.

---
"@pyreon/core": patch
"@pyreon/coolgrid": patch
"@pyreon/elements": patch
"@pyreon/rocketstyle": patch
"@pyreon/runtime-dom": patch
"@pyreon/ui-core": patch
---

Repaired for apps that are written for React or Preact: what stands in our components keeps its state when the app renders again. In `Element`, `Text`, `List`, `Iterator`, a `Col` whose `size` changes, and everything built on them with `styled()`, `attrs()` or `rocketstyle()`, a text field lost what was typed and its focus with every render, and the effects of the components ran again.

- A list finds its items by their `key`, or by `by` of its data, also with `wrapComponent`.
- The trigger and the content of an `Overlay` stay as well when they are arrow functions that stand in the JSX.
- A component of `rocketstyle()` keeps its hover, focus and pressed styles when the app renders again.
- A component that is marked with `nativeCompat` follows a `ref` that changes, a prop that goes and comes back, and a function as its children. A `ref` function that returns a cleanup gets that call when the element goes. A `ref` that goes from one component or element to another in a render has the new one.
- `attrs()` and `rocketstyle()` around a component that is marked with `nativeCompat`, and every other use of `hoistNonReactStatics()`, no longer take over that mark: `.attrs((props) => …)` is asked with each render of the app, and a wrapper in `.compose()` can use the hooks of React.

In every app: when `beforeContent` or `afterContent` of an `Element` changes, the content between them stays as it is. Before, it was made again with each value.

Upgrade: none

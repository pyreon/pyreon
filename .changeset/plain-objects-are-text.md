---
'@pyreon/core': patch
'@pyreon/reactivity': patch
'@pyreon/router': patch
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
'@pyreon/server': patch
'@pyreon/primitives': patch
'@pyreon/table': patch
'@pyreon/document': patch
'@pyreon/elements': patch
'@pyreon/ui-core': patch
'@pyreon/kinetic': patch
'@pyreon/connector-document': patch
'@pyreon/store': patch
'@pyreon/state-tree': patch
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/solid-compat': patch
'@pyreon/atlas': patch
---

A plain object is text, whatever its keys are. Only JSX and `h()` create a VNode.

What they create carries a mark (`$$pyreon`), which `{ ...vnode }` keeps. Every other object renders as text on the client, on the server and in hydration. In development, the first one with the keys of a VNode logs a warning that says how to build a VNode.

**Update all `@pyreon/*` packages together:** a 0.59.0 renderer or compat package next to a 0.59.1 core shows some JSX as text.

What to change in your code:

- **A VNode built by hand is a type error now.** The `VNode` type requires the mark, so `const v: VNode = { type: 'b', props: {}, children: [], key: null }` does not compile. Write `<b />` or `h('b', null)`.
- **JSX does not survive `JSON.stringify`.** Send data and create the JSX where you render it. That includes JSX returned from a route loader, which reaches the browser as JSON; a development warning on the server names the route and the field.
- **`structuredClone` of a VNode throws.** Clone the data instead.
- **Island props:** elements and fragments in a prop of an `island()` still work, and now have their own encoding. A component element there, and any JSX in the props of a `serverIsland()`, becomes `null` with a development error.
- **Store state:** a field with JSX that still holds the value of the store's setup is not sent, so the browser keeps its own. Once the server wrote the field, it is sent with `null` in the place of the JSX. Both log a development warning. Keep the data in the store and create the JSX where you render it.
- **JSX in state is one value.** `reconcile()`, `deepPatch()`, `merge()` of `@pyreon/ui-core` and Solid's `setStore()` replace it as a whole instead of merging into it.
- `isValidElement` of `@pyreon/react-compat` and `@pyreon/preact-compat` returns `false` for a plain object, as in React and Preact, and their `cloneElement` returns anything that is not an element as it is.
- `isDocNode` of `@pyreon/document` accepts a parsed document tree whose nodes have a `key`.

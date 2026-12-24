---
'@pyreon/core': patch
'@pyreon/reactivity': patch
'@pyreon/router': patch
'@pyreon/runtime-dom': patch
'@pyreon/server': patch
'@pyreon/flow': patch
'@pyreon/table': patch
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/vue-compat': patch
'@pyreon/storybook': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
'@pyreon/attrs': patch
'@pyreon/elements': patch
'@pyreon/rocketstyle': patch
'@pyreon/styler': patch
'@pyreon/ui-core': patch
'@pyreon/zero': patch
'@pyreon/zero-content': patch
---

Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

Storybook's default render shows such a component inside its layer as well.

In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

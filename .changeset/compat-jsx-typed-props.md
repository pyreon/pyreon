---
'@pyreon/react-compat': patch
'@pyreon/preact-compat': patch
'@pyreon/vue-compat': patch
---

`jsx()` (and `jsxs` / `jsxDEV`, which are the same function) and `createElement()` / `h()` gain an overload for a component with typed props, matching core's `h()`: the component's declared props, required fields included, are accepted and checked. The `Props`-only signature rejected every component with a required prop (`Show`'s `when`, any `(props: { label: string }) => …`) in a direct call.

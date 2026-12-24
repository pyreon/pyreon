---
'@pyreon/react-compat': minor
'@pyreon/runtime-dom': patch
---

**Breaking:** `useReducer(reducer, fn)` keeps a function as the state, as React does. It called the function. To make the first state once, give a third argument: `useReducer(reducer, undefined, () => load())`. `useState(fn)` still calls it, and so does `useReducer` of `@pyreon/preact-compat`, as in Preact.

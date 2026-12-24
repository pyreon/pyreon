---
"@pyreon/reactivity": patch
---

`createStore` and `shallowReactive` give back a value that is a store already instead of wrapping it again. A state that is replaced with a copy (`st = { ...st, n: st.n + 1 }` in Plain Mode, `state.set(createStore({ ...state(), n: 1 }))` otherwise) now costs the same with every update; before, each one took twice as long as the one before, as soon as the state held an object or an array.

The old and the new object share what you did not replace, as in plain JavaScript: `next.items === state.items`, and a `push` into one reaches the effects that read the other. A `shallowReactive` object in a store stays shallow.

---
"@pyreon/reactivity": patch
---

A copy of a state always holds the right data: `st = { ...st, n: st.n + 1 }` in Plain Mode, `state.set(createStore({ ...state(), n: 1 }))` otherwise. After a copy, one of the two could show an old value, or a list with empty entries. `createStore` and `shallowReactive` now give back a value that is a store already instead of wrapping it again.

Such an update also costs the same every time. Before, each one took twice as long as the one before, as soon as the state held an object or an array.

The old and the new object share what you did not replace, as in plain JavaScript: `next.items === state.items`, and a `push` into one reaches the effects that read the other. A `shallowReactive` object in a store stays shallow.

`reconcile` replaces an entry of a list that is no store, so its readers hear it: a row of a `shallowReactive` list, a `Date` or a `Map`.

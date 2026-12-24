---
'@pyreon/vue-compat': patch
---

A write in `setup()` no longer renders the component again. `const n = ref(1); n.value++` in `setup()` asked for a render, which ran `setup()` once more, without end. The first render shows the new value, as in Vue. Unlike in Vue, `setup()` runs again on every later render, and such a write with it: give a start value to `ref()` instead.

---
'@pyreon/vue-compat': patch
---

A `ref()`, `computed()` or watcher made in a watcher or in the getter of a `computed()` no longer takes the place of a ref of the component. `watchEffect(() => { const inner = ref(0) })` in `setup()`: at the next render the ref after it was `inner`, so the page showed another value, or `setup()` threw.

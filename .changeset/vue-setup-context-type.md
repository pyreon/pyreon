---
'@pyreon/vue-compat': patch
---

- `setup(props, { attrs, emit, slots })` passes the type check. The second argument of `setup()` was typed as if it could be missing.

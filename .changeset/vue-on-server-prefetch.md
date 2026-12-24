---
'@pyreon/vue-compat': minor
---

- `onServerPrefetch()` exists: a server render, as a string or as a stream, waits for it before it renders the component. The callbacks of one component run together, one that fails is reported and the component renders without its data, and a browser never calls it, all as in Vue.

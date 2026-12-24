---
'@pyreon/core': patch
'@pyreon/solid-compat': patch
'@pyreon/vue-compat': patch
---

`lazy()` loads its chunk outside the server request that shows it first, as the router already does for lazy routes. A `computed()` or `effect()` at the top level of that chunk keeps following its signals after the request. The same holds for `lazy()` in the Solid layer and `defineAsyncComponent()` in the Vue layer.

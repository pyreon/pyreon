---
'@pyreon/store': patch
'@pyreon/runtime-server': patch
---

`@pyreon/store`: where a provider installed with `setStoreRegistryProvider` returns `undefined` (no scope of its own) during a `@pyreon/runtime-server` render, the store now uses that render's per-request registry instead of the process-wide one. Before, a custom provider switched per-request isolation off for every render outside its own scope, so two such renders shared store state. The map a provider returns still wins. The docs, README and manifest no longer teach the retired setter seam or `() => als.getStore() ?? new Map()`, and the manifest's `defineStore` signature includes its `options` argument (`{ ssr }`).

`@pyreon/runtime-server`: the manifest and docs say what `configureStoreIsolation` does today (it installs the renderer's own per-request registry, so it changes nothing and is kept for existing callers); the server examples no longer call it.

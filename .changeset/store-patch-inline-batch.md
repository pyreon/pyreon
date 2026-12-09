---
'@pyreon/store': patch
'@pyreon/reactivity': patch
---

`@pyreon/store`: object-form `patch()` writes its fields inside a batch window opened inline instead of through `batch(closure)`, allocates its events array on the first changed field, and a store keeps its per-field data in one array instead of three. Performance only; what a subscriber receives is unchanged. Measured on V8: `patch` with a subscriber about 14% faster, without one about 10% faster, store creation about 7% faster, and about 360 B less memory per two-field store. JavaScriptCore: no measurable change.

`@pyreon/reactivity`: `@pyreon/reactivity/internal` exports `_openBatch` / `_closeBatch`, `batch(fn)` split into its opening and closing halves (internal API).

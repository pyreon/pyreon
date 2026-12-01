---
'@pyreon/runtime-dom': patch
---

A reactive boundary (`<Show>`, `{() => …}`) and an accessor child allocate fewer objects when they mount. The boundary no longer creates its own sentinel symbol or no-op cleanup closures, and no longer wraps its cleanup call in a closure. The accessor child no longer declares a placeholder-removal closure. No behaviour change.

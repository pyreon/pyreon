---
'@pyreon/runtime-dom': patch
---

A reactive boundary (`<Show>`, `{() => …}`) allocates fewer objects. It no longer creates its own sentinel symbol or no-op cleanup closures, and no longer wraps its cleanup call in a closure. No behaviour change.

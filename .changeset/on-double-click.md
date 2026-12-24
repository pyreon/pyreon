---
"@pyreon/runtime-dom": patch
---

`onDoubleClick` runs wherever a handler is given: through a spread, `h()`, a component that passes its props on, and on a page from the server. It ran only on an element that the compiler turned into a template.

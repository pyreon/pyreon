---
'@pyreon/runtime-server': patch
---

A value of a style object that is `null`, `undefined`, a boolean or an empty text writes no declaration in the server's HTML. Before, `{ '--accent': undefined }` was sent as `--accent: undefined`, so the fallback of `var(--accent, blue)` did not apply, and `{ fontFamily: undefined }` was sent as a font with that name.

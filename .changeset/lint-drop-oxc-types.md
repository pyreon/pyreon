---
'@pyreon/lint': patch
---

Drop the unused `@oxc-project/types` dependency. Nothing in `@pyreon/lint` imports it, and the published declarations do not reference it; the AST types come through `oxc-parser`, which keeps its own dependency on the package.

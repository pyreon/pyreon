---
'@pyreon/atlas': patch
'@pyreon/loom': patch
---

The optional `vite` peer is now `^8.3.8` (was `>=6`), the range `@pyreon/zero` requires. `atlas dev` / `atlas build` and `loom build` run a `@pyreon/zero` app, and every Vite-backed command loads `@pyreon/vite-plugin` (peer `vite >=8.0.0`), so a Vite 6 or 7 install never worked; the old range only hid that until the first command. `atlas scan --no-mount` and `loom scan` still need no Vite at all.

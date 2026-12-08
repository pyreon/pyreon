---
'@pyreon/auth': patch
'@pyreon/state-tree': patch
'@pyreon/storage': patch
'@pyreon/store': patch
'@pyreon/sync': patch
'@pyreon/table': patch
'@pyreon/create-zero': patch
---

Development-only: the repository now builds and tests with bun 1.4.5, and the bun type packages (`@types/bun`, `bun-types`) move to 1.4.5 with it. Nothing these packages ship changes. A new monorepo scaffolded by `@pyreon/create-zero` declares `@types/bun` `^1.4.5` in its `types` and `ui` packages.

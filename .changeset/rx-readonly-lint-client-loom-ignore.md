---
'@pyreon/rx': patch
'@pyreon/lint': patch
'@pyreon/loom': patch
'@pyreon/cli': patch
---

- rx: every operator accepts `readonly T[]` and `Signal<readonly T[]>`. None of them mutates its input, and the results are still new `T[]` arrays. The API reference now documents `sortBy`'s `direction` argument (`'asc' | 'desc'`).
- lint: `no-window-in-ssr` no longer reports browser globals in files whose name marks them client-only (`entry-client.*`, `*.client.ts`, `*-client.ts`).
- loom: a `loom.ignore` entry on a finding that is already `info` (such as `unused-dep`) now marks it: the message ends with `(ignored: <reason>)` and the JSON carries `ignored`.
- cli: `pyreon doctor`'s `dependency-fabric` gate leaves findings suppressed by `loom.ignore` out of the score and shows their count on a `Suppressed` line.

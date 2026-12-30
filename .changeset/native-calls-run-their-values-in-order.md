---
'@pyreon/native-compiler': patch
'@pyreon/flow': patch
'@pyreon/hooks': patch
'@pyreon/charts': patch
---

On iOS and Android, the values of an options object run in the order you write them, each once, as on the web. In `flow.addEdge({ label: name(), target: next(), source: next() })` the native call ran `source` before `target`, and an edge without an `id` ran its two ends twice.

This holds for the calls of `createFlow()` and the path helpers, `useMap()`, `db.insert()` and `chart.dispatch()`. A plugin of your own gets the same with `inSourceOrder` from `@pyreon/native-compiler/plugin-api`.

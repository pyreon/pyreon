---
'@pyreon/native-compiler': patch
'@pyreon/flow': patch
'@pyreon/hooks': patch
'@pyreon/charts': patch
---

On iOS and Android, the values of an options object run in the order you write them, each once, as on the web: `flow.addEdge({ label: name(), target: next(), source: next() })` runs `name()`, then the `next()` of the target, then that of the source. The id of an edge without one is made from the values of its two ends.

This holds for the calls of `createFlow()` and the path helpers, `useMap()`, `db.insert()` and `chart.dispatch()`. A plugin of your own gets the same with `inSourceOrder` from `@pyreon/native-compiler/plugin-api`.

Two values still run where the native call takes them: a `let` that another value of the same object changes, and the `extent` of a flow node. Read such a value into a `const` before the call.

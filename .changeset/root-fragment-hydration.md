---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

A component or a `<For>` row that returns a fragment keeps every element of the server's page when it is hydrated. An element behind a component with the same tag, as in `<><Tag /><b>{name()}</b></>`, takes its own node and follows its signals, also in a condition.

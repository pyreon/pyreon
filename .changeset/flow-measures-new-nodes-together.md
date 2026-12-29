---
'@pyreon/flow': patch
---

Adding many nodes to a graph on the page is about three times as fast: they are measured together after all of them are inserted, not one by one. Their real size is always known when `addNode()` returns, so a `layout()` or `fitView()` right after it uses it.

---
'@pyreon/flow': patch
---

Adding many nodes to a graph on the page is about three times as fast: they are measured together after all of them are inserted, not one by one. Their real size is known when `addNode()` returns. In an event handler and in `batch()`, which bring all changes to the page at the end, it is known after that, as before.

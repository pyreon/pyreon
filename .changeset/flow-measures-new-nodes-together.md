---
'@pyreon/flow': patch
---

Nodes that come to a graph on the page together, in one `batch()` or in an event handler, are measured together after all of them are inserted, not one by one, so adding many of them takes less time. Their real size is known when all changes are on the page, as before. Outside of both, it is known when `addNode()` returns.

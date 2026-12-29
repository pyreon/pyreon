---
'@pyreon/flow': patch
---

Dragging, selecting and measuring a node cost the same in a graph of any size. Before, every step asked each node and each edge whether it had changed. With 500 nodes and 499 edges in Chromium, 60 steps of a drag take 0.7 ms instead of 9.6 ms, and selecting a node 0.1 ms instead of 0.27 ms.

What follows a node or an edge hears about it again when it was removed and comes back with the same id.

---
'@pyreon/flow': patch
---

Dragging, selecting or measuring a node updates that node and its edges. Before, every step asked each node and each edge of the graph whether it had changed. In a graph of 500 nodes and 499 edges in Chromium, 60 steps of a drag take 0.7 ms instead of 9.6 ms, and selecting a node 0.1 ms instead of 0.27 ms.

What follows a node or an edge hears about it again when it was removed and comes back with the same id.

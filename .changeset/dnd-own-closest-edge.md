---
'@pyreon/dnd': patch
---

Drop the `@atlaskit/pragmatic-drag-and-drop-hitbox` dependency. `useDroppable` and `useSortable` now use the package's own closest-edge detection, an independent implementation with the same result: the nearest allowed edge by absolute distance, ties going to the edge listed first. An app that bundles `@pyreon/dnd` gets about 110 B smaller (gzip).

If you import `extractClosestEdge` from `@atlaskit/pragmatic-drag-and-drop-hitbox` yourself and call it on the data of a Pyreon drop target, for example the target data in `useDragMonitor`'s `onDrop`, it now returns `null`. The edge is stored under this package's own private symbol, written by the internal `attachClosestEdge` in `src/closest-edge.ts`. Read it from `location.edge` in `useDroppable`'s `onDrop`, or from the `overEdge()` accessor of `useDroppable` and `useSortable`.

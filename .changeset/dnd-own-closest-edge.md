---
'@pyreon/dnd': patch
---

Drop the `@atlaskit/pragmatic-drag-and-drop-hitbox` dependency. `useDroppable` and `useSortable` now use the package's own closest-edge detection (`src/closest-edge.ts`), an independent implementation of the same behaviour: the nearest allowed edge by absolute distance, ties going to the edge listed first, and the edge stored under a private symbol so consumer data keys never collide with it. A property test checks it against the original over 20,000 random rects, pointers and allowed-edge lists.

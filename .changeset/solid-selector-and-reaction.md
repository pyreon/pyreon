---
'@pyreon/solid-compat': patch
---

- `createSelector(source, matches)` takes a comparison: `createSelector(checked, (id, ids) => ids.has(id))`. The second argument was ignored. A selector made in a component ends with it.
- `createReaction()` calls back once for each `track()`, as in Solid, and not at every later change. A `track()` replaces the one before it, and in a component it counts once, however often the component renders.

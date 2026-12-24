---
'@pyreon/solid-compat': patch
---

- `<Index>` keeps the row of a place while the list is long enough. Before, each change of the list rendered every row again, and what a row had started was never ended. It takes `fallback`, and `undefined`, `null` or `false` for an empty list.
- `indexArray()` keeps an entry for each place, with an accessor that follows the item, and ends what an entry made when its place goes.
- `mapArray()` and `indexArray()` take `{ fallback }` and treat `undefined`, `null` and `false` as an empty list. They used to throw.

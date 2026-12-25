---
"@pyreon/table": minor
---

An input in a table keeps its focus and its text while data arrives. New data, a filter, a sort or another page renders the cells of the rows that come or change, and leaves the cells of all other rows alone. A header is rendered again only for what it reads, so a filter field in a header stays, too. A cell that shows `row.index` or `row.getDisplayIndex()` follows its row to the new place.

`flexRenderCell` renders grouped tables as TanStack Table does: a total in a group row comes from `aggregatedCell`, and the grouped column is empty in the rows of a group.

Upgrade: manual — a column with an `aggregationFn` that formats its value in `cell` needs the format in `aggregatedCell` too, because a total no longer comes from `cell`.

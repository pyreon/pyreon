---
'@pyreon/table': patch
---

On iOS and Android, `createTableState` now honours every option it accepts. A column `accessor`, `rowId` and `filterFn` used to compile and be ignored with no warning, so a native table sorted and filtered by `row[id]`, selected by row index and matched with the default filter, whatever the source said (#5292). They now lower on both targets:

- `columns: [{ id, accessor: (row) => value }]`, `rowId: (row, index) => string` and `filterFn: (row, query) => boolean`, each as an inline expression-body arrow;
- `pageSize` and a column `id` may be a module-scope `const`; a `pageSize` that is not a literal used to become 0 silently;
- a nullable column value is an empty cell, as on the web. On iOS it used to be compared as the text `Optional("…")`.

What cannot lower is refused by name in `pyreon native check` and the table is not lowered: a block-body or referenced callback, `filterFn`'s third `columns` parameter, a computed `pageSize` or column `id`, a spread, and any option the native engine does not have. No option is dropped silently.

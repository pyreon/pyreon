---
'@pyreon/table': patch
---

On iOS and Android, `createTableState` now honours every option it accepts. A column `accessor`, `rowId` and `filterFn` used to compile and be ignored with no warning, so a native table sorted and filtered by `row[id]`, selected by row index and matched with the default filter, whatever the source said (#5292). They now lower on both targets:

- `columns: [{ id, accessor: (row) => value }]`, `rowId: (row, index) => string` and `filterFn: (row, query) => boolean`, each as an inline expression-body arrow;
- `pageSize` and a column `id` may be a module-scope `const`; a `pageSize` that is not a literal used to become 0 silently;
- a nullable column value is an empty cell, as on the web. On iOS it used to be compared as the text `Optional("…")`.

What cannot lower is refused by name in `pyreon native check` and the table is not lowered: a block-body or referenced callback, `filterFn`'s third `columns` parameter, a computed `pageSize` or column `id`, a spread, and any option the native engine does not have. No option is dropped silently.

A string-union or string-`enum` cell is its string on both targets (on iOS it was the native case name, so it sorted and filtered differently).

An inline callback (`accessor`, `rowId`, `filterFn`) that reads the component's own props, signals, constants or hook results is a compile error on both targets: the native table is built once, outside the component's body, so it would not build on iOS and would keep a prop's first value on Android. A module-scope value with the name of one of the component's props is one too, because natively the prop would be read instead (#5365).

Three shapes that compile but behave differently from the web are now named: a `data` getter that reads a prop, a route param, loader data or the colour scheme, directly or through a computed, a function or a `const`; a `string | number` column, which sorts as text natively; and a `Date` column, which the web orders by its local-time text.

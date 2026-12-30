---
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
"@pyreon/table": minor
---

`createTableState` on iOS and Android takes its options as they are written for the web.

- Options, columns and lists of columns can stand in a constant, in a spread, or in what a function of the app returns: `columns: [...BASE, column('age')]`. Columns can depend on the running app: `props.ids.map((id) => ({ id }))`.
- Columns that another file exports as `TableColumn<Row>[]` work, and their file builds.
- `data`, `accessor`, `rowId` and `filterFn` can have statements or be given by their name, and follow the props and the state that they read.
- `pageSize` can be any number. An id that no column has sorts and filters by the row's field of that name.
- A `Date` is sorted by its time, on the web too: before, the web sorted dates by their text, so by the name of the weekday. A value whose type is not known is compared as on the web.
- `t.sortDirection()` is `'asc'` or `'desc'` in Swift too; comparing it did not compile before.

Upgrade: an option that a native build could not read was named in a warning and the table was left out. It now stops the build with an error that names the option. In Swift code of your own, `PyreonSortDirection` is gone: `sortDirection` is a `String`.

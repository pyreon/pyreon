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
- `pageSize` can be a number that the app knows only when it runs, such as a prop. An id that no column has sorts and filters by the row's field of that name.
- A `Date` is sorted by its time, on the web too. A value whose type is not known is compared as on the web.
- A row may have a field of more than one type (`size: string | number`). Such a type cannot be read from JSON on iOS and Android.
- `t.sortDirection()` is `'asc'` or `'desc'` in Swift too.

Upgrade: an option that a native build could not read was named in a warning and the table was left out. It now stops the build with an error that names the option. In Swift code of your own, `PyreonSortDirection` is gone: `sortDirection` is a `String`.

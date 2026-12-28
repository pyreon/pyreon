---
'@pyreon/feature': minor
---

- `useSearch()`: two searches with the same text and other `params` have an answer each. Before, the second one showed the answer of the first.
- `params` of `useList()` and `useSearch()` can be a function, and the request follows the signals that it reads. `page` can be any function that returns a number.
- `useSearch()` takes any function that returns the text, for example the result of `useDebouncedValue(text, 300)`.
- `columnOverrides` of `useTable()` has the types of a column: `cell: (info) => info.getValue()` knows the value of its field.

**To change in your app:** an option that the table of `useTable()` does not know is a type error now. If you gave a column a `size` for your own table markup, write `meta: { size: 120 }` and read `column.columnDef.meta`. To resize columns, build the table with `useTable` of `@pyreon/table`.

---
'@pyreon/feature': patch
---

- `useSearch()`: two searches with the same text and other `params` have an answer each. Before, the second one showed the answer of the first.
- `params` of `useList()` and `useSearch()` can be a function, and the request follows the signals that it reads. `page` can be any function that returns a number.
- `useSearch()` takes any function that returns the text, for example the result of `useDebouncedValue(text, 300)`.
- `columnOverrides` of `useTable()` has the types of a column: `cell: (info) => info.getValue()` knows the value of its field. An unknown option is a type error, and so is one of a table feature that `useTable()` does not have, such as `size`: it had no effect.

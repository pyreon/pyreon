---
'@pyreon/table': minor
'@pyreon/meta': minor
---

`controlled()` hands parts of a table's state to signals of the page, without `on<Slice>Change` callbacks:

```tsx
const { q, status, sort, page } = useUrlState(search, { resets: 'page' })
const state = controlled({ sorting: sort, pagination: { page, size: 20 }, columnFilters: { status }, globalFilter: q })
const table = useTable(() => ({ ...state, features, columns, data: rows() }))
```

A click on a header writes the signal, and a write to the signal sorts the table. `sorting`, `pagination`, `columnFilters`, `globalFilter` and `rowSelection` take a signal in the table's own shape or in the shape an address has, such as `'-date,name'`. With the sorting as text, a click on a header turns the direction and never takes the sorting away; spread `enableSortingRemoval: true` after it when the default is no sorting. An app that does not import it pays nothing.

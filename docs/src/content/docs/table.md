---
title: Table
description: Sortable, filterable and paginated tables. You write the HTML, the table does the data work.
---

<ProductPitch id="table" />

<LiveDemo id="table" />

`@pyreon/table` does the data work of a table: sorting, filtering, pagination, row selection, hidden and pinned columns, column widths and grouping. It renders nothing by itself. You write the `<table>`, so the markup, the styles and the accessibility stay in your hands.

It is the Pyreon adapter for [TanStack Table](https://tanstack.com/table) version 9. If you only need to sort, filter, page through and select rows of a simple list, [`createTableState`](#createtablestateoptions) in the same package is smaller and needs no feature list.

<PackageBadge name="@pyreon/table" href="/docs/table" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/table
```

```bash [bun]
bun add @pyreon/table
```

```bash [pnpm]
pnpm add @pyreon/table
```

```bash [yarn]
yarn add @pyreon/table
```

:::

TanStack Table comes with the package. Import everything from `@pyreon/table`: the hooks, the features, the built-in sort and filter functions and the types.

## Basic Usage

This is a complete table with typed rows. A click on a header sorts the rows, and `aria-sort` tells a screen reader which column is sorted.

```tsx title="src/PeopleTable.tsx"
// @check
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  flexRenderCell,
  rowSortingFeature,
  sortFn_text,
  tableFeatures,
  useTable,
  visibleCells,
} from '@pyreon/table'

interface Person {
  id: string
  name: string
  age: number
}

// What this table can do. Create it once, outside the component.
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text },
})

const columnHelper = createColumnHelper<typeof features, Person>()

const columns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Name' }),
  columnHelper.accessor('age', { header: 'Age' }),
])

const ariaSort = { asc: 'ascending', desc: 'descending', none: 'none' } as const

export function PeopleTable() {
  const people = signal<Person[]>([
    { id: 'p1', name: 'Alice', age: 30 },
    { id: 'p2', name: 'Bob', age: 25 },
    { id: 'p3', name: 'Charlie', age: 35 },
  ])

  const table = useTable(() => ({
    features,
    columns,
    data: people(),
    getRowId: (person) => person.id,
  }))

  return (
    <table>
      <thead>
        <tr>
          <For each={table.getFlatHeaders()} by={(header) => header.id}>
            {(header) => (
              <th scope="col" aria-sort={ariaSort[header.column.getIsSorted() || 'none']}>
                <button type="button" onClick={() => header.column.toggleSorting()}>
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </button>
              </th>
            )}
          </For>
        </tr>
      </thead>
      <tbody>
        <For each={table.getRowModel().rows} by={(row) => row.id}>
          {(row) => (
            <tr>
              <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
                {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}
```

Show the direction with CSS, from the same attribute:

```css
th[aria-sort='ascending'] button::after {
  content: ' ▲';
}
th[aria-sort='descending'] button::after {
  content: ' ▼';
}
```

What to know about this code:

- **The options are a function.** `useTable` follows the signals that you read in it. After `people.set(...)` the table shows the new rows.
- **`table` is a normal object.** Call its methods in JSX, for example `{table.getRowModel().rows.length}`, and the value stays up to date. See [Reactivity rules](/docs/reactivity-rules).
- **`getRowId` gives every row a lasting id.** Without it, the id is the position in `data`, so a selected row 2 is another person after you insert a row above it.
- **The first click** sorts text from A to Z and numbers from high to low. The second click turns the order around, the third one removes the sorting. Set `sortDescFirst: false` on a column to start with the low numbers.

<Example file="./examples/table/sortable-table" title="Sortable Table" />

## Registering features

A table can do only what its feature set contains. Without `rowSortingFeature` there is no `column.toggleSorting`, neither at runtime nor in the types. Your bundle therefore contains only what you use.

Build the set once with `tableFeatures`, outside your components:

```ts
// @check
import {
  columnVisibilityFeature,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
} from '@pyreon/table'

export const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
  columnVisibilityFeature,
})
```

The set has three kinds of entries:

| Entry | Example | What it does |
| --- | --- | --- |
| **Feature** | `rowSortingFeature` | Adds the options, the state and the methods |
| **Row model** | `sortedRowModel: createSortedRowModel()` | Does the work on the rows, here the sorting |
| **Named functions** | `sortFns`, `filterFns`, `aggregationFns` | The names that you can use for `sortFn`, `filterFn` and `aggregationFn` in a column |

The basic row model is always there, so you do not register it.

### The 17 features

| Capability | Feature | Register with it |
| --- | --- | --- |
| Sorting | `rowSortingFeature` | `sortedRowModel`, `sortFns` |
| Column filtering | `columnFilteringFeature` | `filteredRowModel`, `filterFns` |
| Global filtering | `globalFilteringFeature` | `filteredRowModel` of column filtering |
| Pagination | `rowPaginationFeature` | `paginatedRowModel` |
| Row expansion | `rowExpandingFeature` | `expandedRowModel` |
| Grouping | `columnGroupingFeature` | `groupedRowModel` |
| Aggregation | `rowAggregationFeature` | `aggregationFns` |
| Column faceting | `columnFacetingFeature` | `facetedRowModel`, `facetedUniqueValues`, `facetedMinMaxValues` |
| Row selection | `rowSelectionFeature` | — |
| Column visibility | `columnVisibilityFeature` | — |
| Column ordering | `columnOrderingFeature` | — |
| Column pinning | `columnPinningFeature` | — |
| Row pinning | `rowPinningFeature` | — |
| Column sizing | `columnSizingFeature` | — |
| Interactive resizing | `columnResizingFeature` | — |
| Cell selection | `cellSelectionFeature` | — |
| Cell spanning | `cellSpanningFeature` | — |

### Prerequisites

Some entries need another feature in the same `tableFeatures` call. The type checker reports a missing one:

- `columnResizingFeature` needs `columnSizingFeature`
- `globalFilteringFeature` needs `columnFilteringFeature`
- Each row model and each list of functions needs its own feature: `sortedRowModel` needs `rowSortingFeature`, `filterFns` needs `columnFilteringFeature`, `aggregationFns` needs `rowAggregationFeature`, the three faceting entries need `columnFacetingFeature`

:::tip[`row.getVisibleCells()` needs `columnVisibilityFeature`]
Without that feature a row has only `row.getAllCells()`. `visibleCells(table, row.id)` and `flexRenderCell` work in both cases.
:::

### `stockFeatures`

`stockFeatures` contains all 17 features. It is practical in a test or while you migrate, but your bundle then contains all of them. Row models are still separate:

```ts
// @check
import { createSortedRowModel, stockFeatures, tableFeatures } from '@pyreon/table'

const features = tableFeatures({
  ...stockFeatures,
  sortedRowModel: createSortedRowModel(),
})
```

## Column Definitions

### Using `createColumnHelper`

`createColumnHelper` knows the type of your rows, so a wrong field name is a type error and `info.getValue()` has the type of the field. The type of the feature set comes first, the type of a row second.

```tsx
const columnHelper = createColumnHelper<typeof features, Person>()

const columns = columnHelper.columns([
  // A field of the row
  columnHelper.accessor('email', {
    header: 'Email',
    cell: (info) => <a href={`mailto:${info.getValue()}`}>{info.getValue()}</a>,
  }),

  // A value that you work out from the row. It needs an id.
  columnHelper.accessor((person) => person.department.name, {
    id: 'departmentName',
    header: 'Department',
  }),

  // No value, only content
  columnHelper.display({
    id: 'actions',
    header: 'Actions',
    cell: (info) => (
      <button type="button" onClick={() => editPerson(info.row.original)}>
        Edit {info.row.original.name}
      </button>
    ),
  }),
])
```

`columnHelper.columns([...])` keeps the value type of each column. In a plain array, columns made with `accessor` are a type error.

### Custom Cell Renderers

`cell` can be a function that returns JSX. It gets the value as `info.getValue()` and your row object as `info.row.original`. `flexRenderCell` runs it again when the data of the row changes, so the cell always shows the current row.

After such a change the elements of the cell are new. If a cell contains an input, write the typed text to the row when the input fires `change`, not on every key, so that the input keeps the focus while someone types. New data in other rows does not touch the cell.

### Custom Header Renderers

`header` can be a function too, for example with a button or an input:

```tsx
const columns = columnHelper.columns([
  columnHelper.accessor('name', {
    header: ({ column }) => (
      <button type="button" onClick={() => column.toggleSorting()}>
        Name {column.getIsSorted() === 'asc' ? '▲' : column.getIsSorted() === 'desc' ? '▼' : ''}
      </button>
    ),
  }),
])

const HeaderRow = () => (
  <tr>
    <For each={table.getFlatHeaders()} by={(header) => header.id}>
      {(header) => <th scope="col">{flexRender(header.column.columnDef.header, header.getContext())}</th>}
    </For>
  </tr>
)
```

The arrow follows the sorting, because the JSX in the header reads it. The button stays the same element, also when `useTable` gets new `data`, so it keeps the focus.

### Using Plain Column Definitions

Columns are plain objects, so you can write them without the helper:

```ts
import type { ColumnDef } from '@pyreon/table'

const columns: ColumnDef<typeof features, Person>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'age', header: 'Age' },
  { id: 'summary', header: 'Summary', accessorFn: (row) => `${row.name} (${row.age})` },
]
```

### Column Groups

Put related columns under a shared header:

```ts
const columns = columnHelper.columns([
  columnHelper.group({
    id: 'personal',
    header: 'Personal Info',
    columns: columnHelper.columns([
      columnHelper.accessor('name', { header: 'Name' }),
      columnHelper.accessor('age', { header: 'Age' }),
    ]),
  }),
  columnHelper.group({
    id: 'contact',
    header: 'Contact',
    columns: columnHelper.columns([columnHelper.accessor('email', { header: 'Email' })]),
  }),
])
```

The table then has more than one header row. `table.getHeaderGroups()` returns them from top to bottom:

```tsx
<thead>
  <For
    each={table.getHeaderGroups()}
    by={(group) => group.headers.map((header) => `${header.id}:${header.colSpan}`).join()}
  >
    {(group) => (
      <tr>
        <For each={group.headers} by={(header) => header.id}>
          {(header) => (
            <th colSpan={header.colSpan}>
              {header.isPlaceholder
                ? null
                : flexRender(header.column.columnDef.header, header.getContext())}
            </th>
          )}
        </For>
      </tr>
    )}
  </For>
</thead>
```

Use this key and not `group.id`. A row of a `<For>` is [built once for each key](/docs/patterns/keyed-lists), and `group.id` stays the same when a column is hidden or moved, so the header would keep the old columns.

## Sorting

Register `rowSortingFeature`, `sortedRowModel` and the sort functions that your columns use:

```ts
import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
} from '@pyreon/table'

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text, alphanumeric: sortFn_alphanumeric, datetime: sortFn_datetime },
})
```

The table looks at the first rows and picks the function for a column by itself:

| Values | Function to register |
| --- | --- |
| Text | `text: sortFn_text` |
| Text with numbers in it, such as `item 10` | `alphanumeric: sortFn_alphanumeric` |
| `Date` objects | `datetime: sortFn_datetime` |
| Numbers, booleans | none, it is built in |

If the function is not registered, the table compares the values with `<`. For text that puts all capital letters before the small ones: `Bob`, `Cy`, `alice`. A development build warns in the console.

To choose the function yourself, set `sortFn` on the column to a registered name. Sort from code with the column or the table:

```ts
table.getColumn('age')!.toggleSorting(false) // low to high
table.getColumn('age')!.toggleSorting(true) // high to low
table.setSorting([{ id: 'age', desc: true }])
table.atoms.sorting.get() // [{ id: 'age', desc: true }]
table.resetSorting() // back to the sorting at the start
```

### Multi-Column Sorting

A reader sorts by a second column with a Shift-click. Use the ready-made handler, because it looks at the Shift key:

```tsx
<button type="button" onClick={header.column.getToggleSortingHandler()}>
  Name
</button>
```

From code, pass `true` as the second argument: `column.toggleSorting(false, true)`. The option `enableMultiSort: false` turns it off.

### Custom Sort Functions

`sortFn` can be a function. It returns a negative number, zero or a positive number:

```ts
const priorityOrder: Record<string, number> = { low: 1, medium: 2, high: 3 }

const priorityColumn = columnHelper.accessor('priority', {
  header: 'Priority',
  sortFn: (rowA, rowB, columnId) => {
    const a = priorityOrder[rowA.getValue<string>(columnId)] ?? 0
    const b = priorityOrder[rowB.getValue<string>(columnId)] ?? 0
    return a - b
  },
})
```

If several columns need it, register it under a name in `sortFns` and write `sortFn: 'priority'`.

## Filtering

### Column Filters

Register `columnFilteringFeature`, `filteredRowModel` and the filter functions:

```ts
import {
  columnFilteringFeature,
  createFilteredRowModel,
  filterFn_includesString,
  filterFn_inNumberRange,
  tableFeatures,
} from '@pyreon/table'

const features = tableFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString, inNumberRange: filterFn_inNumberRange },
})
```

A text column uses `includesString`, a number column uses `inNumberRange`. A filter whose function is not registered does nothing.

```ts
table.getColumn('name')!.setFilterValue('ali') // rows whose name contains "ali"
table.getColumn('age')!.setFilterValue([20, 35]) // from 20 to 35
table.getColumn('name')!.setFilterValue('') // removes the filter
```

### Filter Input Component

```tsx
function ColumnFilter(props: { column: Column<typeof features, Person> }) {
  return (
    <input
      type="search"
      aria-label={`Filter by ${props.column.id}`}
      value={String(props.column.getFilterValue() ?? '')}
      onInput={(e) => props.column.setFilterValue(e.currentTarget.value)}
    />
  )
}

const HeaderRow = () => (
  <tr>
    <For each={table.getFlatHeaders()} by={(header) => header.id}>
      {(header) => {
        const canFilter = header.column.getCanFilter()
        return (
          <th scope="col">
            {flexRender(header.column.columnDef.header, header.getContext())}
            {canFilter ? <ColumnFilter column={header.column} /> : null}
          </th>
        )
      }}
    </For>
  </tr>
)
```

Read `getCanFilter()` into a `const` first, as above. Inside the JSX, the input is built again when `useTable` gets new options and loses the focus.

### Global Filter

One search field for all columns. Add `globalFilteringFeature` next to `columnFilteringFeature` and `filteredRowModel`. It uses `includesString` and needs no entry in `filterFns`:

```tsx
<input
  type="search"
  aria-label="Search all columns"
  value={table.atoms.globalFilter.get() ?? ''}
  onInput={(e) => table.setGlobalFilter(e.currentTarget.value)}
/>
```

A column takes part unless you set `enableGlobalFilter: false` on it. For another rule, set the table option `globalFilterFn`.

### Custom Filter Functions

```ts
const ageColumn = columnHelper.accessor('age', {
  header: 'Age',
  filterFn: (row, columnId, minimum: number) => row.getValue<number>(columnId) >= minimum,
})

table.getColumn('age')!.setFilterValue(18)
```

### Faceted Filters

Faceting tells you which values a column has, for example to fill a `<select>`, or the smallest and largest number:

```ts
import {
  columnFacetingFeature,
  columnFilteringFeature,
  createFacetedMinMaxValues,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  filterFn_includesString,
  tableFeatures,
} from '@pyreon/table'

const features = tableFeatures({
  columnFilteringFeature,
  columnFacetingFeature,
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  facetedMinMaxValues: createFacetedMinMaxValues(),
  filterFns: { includesString: filterFn_includesString },
})
```

```ts
const departments = [...table.getColumn('department')!.getFacetedUniqueValues().keys()]
const [lowest, highest] = table.getColumn('salary')!.getFacetedMinMaxValues() ?? [0, 0]
```

## Pagination

### Client-Side Pagination

All rows are in `data`, and the table shows one page. The default page size is 10.

```tsx
import {
  createPaginatedRowModel,
  rowPaginationFeature,
  tableFeatures,
  useTable,
} from '@pyreon/table'

const features = tableFeatures({
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
})

const table = useTable(() => ({
  features,
  columns,
  data: people(),
  initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
}))
```

The table goes back to the first page when the data, the sorting or a filter changes. If readers edit rows in the table, set `autoResetPageIndex: false`, so that an edit on page 3 stays on page 3.

### Pagination Controls

```tsx
function PaginationControls(props: { table: Table<typeof features, Person> }) {
  return (
    <nav aria-label="Table pages">
      <button
        type="button"
        onClick={() => props.table.previousPage()}
        disabled={!props.table.getCanPreviousPage()}
      >
        Previous
      </button>
      <span>
        Page {props.table.atoms.pagination.get().pageIndex + 1} of {props.table.getPageCount()}
      </span>
      <button
        type="button"
        onClick={() => props.table.nextPage()}
        disabled={!props.table.getCanNextPage()}
      >
        Next
      </button>
      <label>
        Rows per page
        <select
          value={String(props.table.atoms.pagination.get().pageSize)}
          onChange={(e) => props.table.setPageSize(Number(e.currentTarget.value))}
        >
          <option value="10">10</option>
          <option value="20">20</option>
          <option value="50">50</option>
        </select>
      </label>
    </nav>
  )
}
```

`table.firstPage()`, `table.lastPage()` and `table.setPageIndex(2)` go to a page directly. Page numbers start at 0.

### Server-Side Pagination

Set `manualPagination: true` and tell the table how many rows there are with `rowCount`. See [Server-Side Data Loading](#server-side-data-loading-with-pyreonquery) for a complete example.

## Row Selection

Register `rowSelectionFeature`. Give your rows a `getRowId`, because the selection is a list of row ids.

### Selection Checkbox Column

```tsx
const selectColumn = columnHelper.display({
  id: 'select',
  header: ({ table }) => (
    <input
      type="checkbox"
      aria-label="Select all rows"
      checked={table.getIsAllRowsSelected()}
      indeterminate={table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()}
      onChange={table.getToggleAllRowsSelectedHandler()}
    />
  ),
  cell: ({ row }) => (
    <input
      type="checkbox"
      aria-label={`Select ${row.original.name}`}
      checked={row.getIsSelected()}
      disabled={!row.getCanSelect()}
      onChange={row.getToggleSelectedHandler()}
    />
  ),
})
```

`getIsSomeRowsSelected()` means at least one, also when all are selected. That is why `indeterminate` asks for both. For a checkbox that selects only the current page, use `getIsAllPageRowsSelected()`, `getIsSomePageRowsSelected()` and `getToggleAllPageRowsSelectedHandler()`.

### Getting Selected Rows

```ts
const selectedPeople = table.getSelectedRowModel().rows.map((row) => row.original)
const selectedIds = Object.keys(table.atoms.rowSelection.get())
```

### Conditional Row Selection

```ts
const table = useTable(() => ({
  features,
  columns,
  data: people(),
  getRowId: (person) => person.id,
  enableRowSelection: (row) => row.original.status !== 'locked',
}))
```

## Column Visibility

With `columnVisibilityFeature` you can hide columns. Hide one from the start with `initialState: { columnVisibility: { email: false } }`, and later with `table.getColumn('email')!.toggleVisibility(false)`.

### Column Visibility Toggle UI

```tsx
function ColumnToggle(props: { table: Table<typeof features, Person> }) {
  return (
    <fieldset>
      <legend>Columns</legend>
      <For each={props.table.getAllLeafColumns()} by={(column) => column.id}>
        {(column) => (
          <label>
            <input
              type="checkbox"
              checked={column.getIsVisible()}
              onChange={column.getToggleVisibilityHandler()}
            />
            {column.id}
          </label>
        )}
      </For>
    </fieldset>
  )
}
```

### Hide Columns on Small Screens

`useMediaQuery` from [`@pyreon/hooks`](/docs/hooks) follows the width of the window and works with server rendering:

```tsx
import { effect } from '@pyreon/reactivity'
import { useMediaQuery } from '@pyreon/hooks'

const isSmall = useMediaQuery('(max-width: 767px)')

effect(() => {
  table.getColumn('email')!.toggleVisibility(!isSmall())
})
```

A wide table can also scroll by itself: put the `<table>` into a `<div>` with the style `overflow-x: auto`.

## Column Ordering

Register `columnOrderingFeature` and set the ids in the new order. Columns that you leave out follow at the end:

```ts
table.setColumnOrder(['email', 'name', 'age'])
```

## Column Pinning

Pinned columns come first or last, in their own region. The regions are called `start` and `end`: `start` is on the left in English and on the right in Arabic or Hebrew. Register `columnPinningFeature`.

```ts
table.getColumn('name')!.pin('start')
table.getColumn('actions')!.pin('end')
table.getColumn('name')!.getIsPinned() // 'start'
table.getColumn('name')!.pin(false) // unpin
```

`table.getStartHeaderGroups()`, `table.getEndLeafColumns()`, `row.getStartVisibleCells()` and similar methods return one region.

Pinning changes the order, not the style. For a column that stays in view while the table scrolls, add the CSS yourself. `getStart` gives the offset and needs `columnSizingFeature`:

```tsx
<th
  style={{
    position: 'sticky',
    insetInlineStart: `${header.column.getStart('start')}px`,
    width: `${header.getSize()}px`,
  }}
>
  Name
</th>
```

## Column Sizing and Resizing

- `columnSizingFeature` knows the width of each column: `getSize`, `getStart`, `getTotalSize`
- `columnResizingFeature` lets the reader drag the edge of a column. It needs `columnSizingFeature`.

```tsx
import { columnResizingFeature, columnSizingFeature, tableFeatures, useTable } from '@pyreon/table'

const features = tableFeatures({ columnSizingFeature, columnResizingFeature })

const table = useTable(() => ({
  features,
  columns,
  data: people(),
  columnResizeMode: 'onChange', // follow the pointer; the default waits until it is released
}))
```

Read the width in the `style` of the header cell and start the drag from a small element in it:

```tsx
<For each={table.getFlatHeaders()} by={(header) => header.id}>
  {(header) => (
    <th style={{ width: `${header.getSize()}px` }}>
      {flexRender(header.column.columnDef.header, header.getContext())}
      <div
        class="resizer"
        onMouseDown={header.getResizeHandler()}
        onTouchStart={header.getResizeHandler()}
      />
    </th>
  )}
</For>
```

Do not store the width in a `const` before the JSX: that value is read once and stays the same during the drag. The state has two parts: `columnSizing` has the widths that the reader chose, and `columnResizing` describes the drag that is going on.

## Expanding and Grouping Rows

### Row Expanding

Rows can have child rows. Tell the table where they are with `getSubRows`:

```tsx
import {
  createExpandedRowModel,
  rowExpandingFeature,
  tableFeatures,
  useTable,
} from '@pyreon/table'

const features = tableFeatures({
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
})

const table = useTable(() => ({
  features,
  columns,
  data: folders(),
  getRowId: (folder) => folder.id,
  getSubRows: (folder) => folder.children,
}))
```

`row.depth` is 0 for a top row, 1 for its children, and so on. Put the button that opens a row into the row itself, in front of the cells, and add an empty `<td>` to the header row:

```tsx
<tbody>
  <For each={table.getRowModel().rows} by={(row) => row.id}>
    {(row) => {
      const canExpand = row.getCanExpand()
      return (
        <tr>
          <td style={{ paddingInlineStart: `${row.depth * 16}px` }}>
            {canExpand ? (
              <button
                type="button"
                aria-label={`Contents of ${row.original.name}`}
                aria-expanded={row.getIsExpanded()}
                onClick={() => row.toggleExpanded()}
              >
                {row.getIsExpanded() ? '▼' : '▶'}
              </button>
            ) : null}
          </td>
          <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
            {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
          </For>
        </tr>
      )
    }}
  </For>
</tbody>
```

Do not put this button into a `cell` function. The cells are rendered again when a row opens, so the button would lose the focus.

### Row Grouping

Grouping puts rows with the same value under one group row. A group row opens like a parent row, so it needs the expanding feature too. `rowAggregationFeature` is for a sum, an average or a count in the group row.

```tsx
import {
  aggregationFn_sum,
  columnGroupingFeature,
  createExpandedRowModel,
  createGroupedRowModel,
  rowAggregationFeature,
  rowExpandingFeature,
  tableFeatures,
  useTable,
} from '@pyreon/table'

const features = tableFeatures({
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  rowAggregationFeature,
  aggregationFns: { sum: aggregationFn_sum },
})

const table = useTable(() => ({
  features,
  data: employees(),
  columns: [
    { accessorKey: 'department', header: 'Department' },
    { accessorKey: 'salary', header: 'Salary', aggregationFn: 'sum' },
  ],
  initialState: { grouping: ['department'] },
}))
```

Open a group with the same button as [above](#row-expanding). In a group row, `row.original` is the first row of the group. To change the grouping later, call `table.setGrouping(['department'])`.

`flexRenderCell` renders each cell with the function for it:

| Cell | Function |
| --- | --- |
| A total in a group row | `aggregatedCell`. Without one, the value as text |
| The column you group by, in the group row | `cell` |
| The column you group by, in the rows of the group | none, the cell is empty |
| Every other cell | `cell` |

So a column that formats its values needs the format for the total too:

```tsx
const money = (value: number) => `$${value.toLocaleString('en')}`

const columns = columnHelper.columns([
  columnHelper.accessor('salary', {
    header: 'Salary',
    aggregationFn: 'sum',
    cell: (info) => money(info.getValue()),
    aggregatedCell: (info) => <strong>{money(info.getValue())}</strong>,
  }),
])
```

## Combining Features

This table has a search field, sorting, checkboxes and pages. Paste it and render `<EmployeeTable employees={employees} />` with your list.

```tsx title="src/EmployeeTable.tsx"
// @check
import { For, Show } from '@pyreon/core'
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  flexRenderCell,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  visibleCells,
} from '@pyreon/table'

interface Employee {
  id: number
  name: string
  department: string
  salary: number
  startDate: Date
}

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text, datetime: sortFn_datetime },
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  rowSelectionFeature,
})

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

const columnHelper = createColumnHelper<typeof features, Employee>()

const columns = columnHelper.columns([
  columnHelper.display({
    id: 'select',
    header: ({ table }) => (
      <input
        type="checkbox"
        aria-label="Select all rows"
        checked={table.getIsAllRowsSelected()}
        indeterminate={table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()}
        onChange={table.getToggleAllRowsSelectedHandler()}
      />
    ),
    cell: ({ row }) => (
      <input
        type="checkbox"
        aria-label={`Select ${row.original.name}`}
        checked={row.getIsSelected()}
        onChange={row.getToggleSelectedHandler()}
      />
    ),
  }),
  columnHelper.accessor('name', {
    header: 'Name',
    cell: (info) => <strong>{info.getValue()}</strong>,
  }),
  columnHelper.accessor('department', { header: 'Department' }),
  columnHelper.accessor('salary', {
    header: 'Salary',
    cell: (info) => money.format(info.getValue()),
  }),
  columnHelper.accessor('startDate', {
    header: 'Start date',
    cell: (info) => day.format(info.getValue()),
  }),
])

const ariaSort = { asc: 'ascending', desc: 'descending', none: 'none' } as const

export function EmployeeTable(props: { employees: Employee[] }) {
  const table = useTable(() => ({
    features,
    columns,
    data: props.employees,
    getRowId: (employee) => String(employee.id),
  }))

  const selected = () => table.getSelectedRowModel().rows.map((row) => row.original)

  return (
    <div>
      <input
        type="search"
        aria-label="Search employees"
        placeholder="Search…"
        value={table.atoms.globalFilter.get() ?? ''}
        onInput={(e) => table.setGlobalFilter(e.currentTarget.value)}
      />
      <p>{selected().length} selected</p>

      <table>
        <thead>
          <tr>
            <For each={table.getFlatHeaders()} by={(header) => header.id}>
              {(header) => {
                const content = flexRender(header.column.columnDef.header, header.getContext())
                if (!header.column.getCanSort()) return <th scope="col">{content}</th>
                return (
                  <th scope="col" aria-sort={ariaSort[header.column.getIsSorted() || 'none']}>
                    <button type="button" onClick={header.column.getToggleSortingHandler()}>
                      {content}
                    </button>
                  </th>
                )
              }}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={table.getRowModel().rows} by={(row) => row.id}>
            {(row) => (
              <tr>
                <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
                  {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>

      <Show when={table.getRowModel().rows.length === 0}>
        <p>No employees found.</p>
      </Show>

      <nav aria-label="Table pages">
        <button
          type="button"
          onClick={() => table.previousPage()}
          disabled={!table.getCanPreviousPage()}
        >
          Previous
        </button>
        <span>
          Page {table.atoms.pagination.get().pageIndex + 1} of {table.getPageCount()}
        </span>
        <button type="button" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
          Next
        </button>
      </nav>
    </div>
  )
}
```

## Server-Side Data Loading with @pyreon/query

If the server sorts and pages, the table only keeps the state, and [`@pyreon/query`](/docs/query) loads a new page when that state changes. Set `manualPagination` and `manualSorting`, and leave out the row models: the rows arrive in the right order. The component needs a `QueryClientProvider` above it.

```tsx title="src/ServerTable.tsx"
// @check
import { For, Show } from '@pyreon/core'
import { keepPreviousData, useQuery } from '@pyreon/query'
import { signal } from '@pyreon/reactivity'
import {
  createColumnHelper,
  flexRender,
  flexRenderCell,
  functionalUpdate,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  visibleCells,
} from '@pyreon/table'
import type { PaginationState, SortingState } from '@pyreon/table'

interface Person {
  id: string
  name: string
  age: number
}

interface PeoplePage {
  items: Person[]
  total: number
}

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature })
const columnHelper = createColumnHelper<typeof features, Person>()
const columns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Name' }),
  columnHelper.accessor('age', { header: 'Age' }),
])
const noPeople: Person[] = []
const ariaSort = { asc: 'ascending', desc: 'descending', none: 'none' } as const

async function fetchPeople(page: PaginationState, sorting: SortingState): Promise<PeoplePage> {
  const params = new URLSearchParams({
    page: String(page.pageIndex),
    size: String(page.pageSize),
  })
  const sort = sorting[0]
  if (sort) {
    params.set('sortBy', sort.id)
    params.set('sortDir', sort.desc ? 'desc' : 'asc')
  }
  const response = await fetch(`/api/people?${params}`)
  if (!response.ok) throw new Error(`The server answered with ${response.status}`)
  return response.json()
}

export function ServerTable() {
  const sorting = signal<SortingState>([])
  const pagination = signal<PaginationState>({ pageIndex: 0, pageSize: 20 })

  const query = useQuery<PeoplePage>(() => {
    const page = pagination()
    const sort = sorting()
    return {
      queryKey: ['people', page, sort],
      queryFn: () => fetchPeople(page, sort),
      placeholderData: keepPreviousData, // keep the old rows until the new ones arrive
    }
  })

  const table = useTable(() => ({
    features,
    columns,
    data: query.data()?.items ?? noPeople,
    rowCount: query.data()?.total ?? 0,
    getRowId: (person) => person.id,
    manualPagination: true,
    manualSorting: true,
    state: { sorting: sorting(), pagination: pagination() },
    onSortingChange: (updater) => {
      sorting.update((old) => functionalUpdate(updater, old))
      pagination.update((old) => ({ ...old, pageIndex: 0 })) // a new order starts at page 1
    },
    onPaginationChange: (updater) => {
      pagination.update((old) => functionalUpdate(updater, old))
    },
  }))

  return (
    <div>
      <Show when={query.isPending()}>
        <p>Loading…</p>
      </Show>
      <Show when={query.isError()}>
        <p role="alert">The people could not be loaded.</p>
      </Show>
      <table aria-busy={query.isFetching()}>
        <thead>
          <tr>
            <For each={table.getFlatHeaders()} by={(header) => header.id}>
              {(header) => (
                <th scope="col" aria-sort={ariaSort[header.column.getIsSorted() || 'none']}>
                  <button type="button" onClick={() => header.column.toggleSorting()}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </button>
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={table.getRowModel().rows} by={(row) => row.id}>
            {(row) => (
              <tr>
                <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
                  {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <button
        type="button"
        onClick={() => table.previousPage()}
        disabled={!table.getCanPreviousPage()}
      >
        Previous
      </button>
      <button type="button" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
        Next
      </button>
    </div>
  )
}
```

`noPeople` stands outside the component on purpose. With `?? []` the table would get a new empty array on every run.

## Table State

### Reading table state

The state has one part for each feature: `sorting`, `pagination`, `rowSelection` and so on. A part exists only if its feature is registered.

| You want | Use |
| --- | --- |
| One part | `table.atoms.sorting.get()` |
| Everything | `table.store.state` |
| A callback for every change | `table.store.subscribe(fn)` |

Reads in JSX, in a `computed` and in an `effect` follow the state:

```tsx
const rowCount = computed(() => table.getRowModel().rows.length)

const Summary = () => (
  <p>
    {rowCount()} rows, page {table.atoms.pagination.get().pageIndex + 1}
  </p>
)
```

`table.store.state` is a plain property. In JSX, write `{() => table.store.state.pagination.pageIndex}`.

### Starting state

`initialState` sets the state at the start, for example `initialState: { sorting: [{ id: 'name', desc: false }] }`. The table changes it from there.

### State the page owns: `controlled()`

`controlled()` hands parts of the table's state to writable signals. A click on a header
writes the signal, a write to the signal sorts the table, and the same signals can feed a
form, a query and the address bar:

```tsx
import { useQuery } from '@pyreon/query'
import { controlled, useTable } from '@pyreon/table'
import { useUrlState } from '@pyreon/url-state'

const { q, status, sort, page } = useUrlState(search, { resets: 'page' })

const orders = useQuery(() => ({
  queryKey: ['orders', q(), status(), sort(), page()],
  queryFn: () => listOrders({ q: q(), status: status(), sort: sort(), page: page() }),
}))

const state = controlled({ sorting: sort, pagination: { page, size: 20 }, columnFilters: { status }, globalFilter: q })
const table = useTable(() => ({
  ...state,
  features,
  columns,
  data: orders.data()?.rows ?? [],
  // The server sorts, filters and cuts the pages:
  rowCount: orders.data()?.total ?? 0,
  manualSorting: true,
  manualFiltering: true,
  manualPagination: true,
}))
```

Call it once in the component, not inside the options function. Every part takes any
`Signal<T>`, in the table's own shape or in the shape an address has:

| Part | The table's shape | Or |
| --- | --- | --- |
| `sorting` | `Signal<SortingState>` | `Signal<string>`: `'-date,name'` is date descending, then name |
| `pagination` | `Signal<PaginationState>` | `{ page, size }`: the page counts from 1, `size` is a number or a signal |
| `columnFilters` | `Signal<ColumnFiltersState>` | one signal per column: `{ status, customer }`. `undefined`, `null`, `''` and `[]` filter nothing |
| `globalFilter` | `Signal<string>` | |
| `rowSelection` | `Signal<RowSelectionState>` | `Signal<string[]>`: the ids of the selected rows |

Parts you leave out stay with the table. With `pagination`, new data keeps the page
(`autoResetPageIndex: false`), so a link to page 3 opens on page 3; a filter resets the page
with `resets: 'page'` of the URL cells, or with your own write.

With the sorting as text, a click on a header turns the direction and does not take the
sorting away (`enableSortingRemoval: false`): taken away, the signal would have its default
again, and with the default `'-date'` that is the same sorting. When the default is no
sorting at all, switch the third click on again after the spread:

```tsx
const sort = useUrlState('sort', '')
const state = controlled({ sorting: sort })
const table = useTable(() => ({ ...state, enableSortingRemoval: true, features, columns, data: data() }))
```

`resets` and the `search` schema are part of [URL state](/docs/url-state).

### State Change Callbacks

`controlled()` does this for the five parts above. For another part, or to see every change before it happens, give the table the value in `state` and take the changes in the callback:

```ts
import { functionalUpdate } from '@pyreon/table'
import type { SortingState } from '@pyreon/table'

const sorting = signal<SortingState>([])

const table = useTable(() => ({
  features,
  columns,
  data: people(),
  state: { sorting: sorting() },
  onSortingChange: (updater) => {
    sorting.update((old) => functionalUpdate(updater, old))
  },
}))
```

The callback gets either a new value or a function of the old value. `functionalUpdate` handles both.

:::warning[Always give both]
With `onSortingChange` but without `state.sorting`, a click on a header does nothing: the table asks you to change the state and never gets the new one.
:::

The other parts work the same way:

| `state` | Callback | Type |
| --- | --- | --- |
| `sorting` | `onSortingChange` | `SortingState` |
| `columnFilters` | `onColumnFiltersChange` | `ColumnFiltersState` |
| `globalFilter` | `onGlobalFilterChange` | your own, usually `string` |
| `pagination` | `onPaginationChange` | `PaginationState` |
| `rowSelection` | `onRowSelectionChange` | `RowSelectionState`, `{ [rowId]: true }`. A row that is not selected is not in it. |
| `columnVisibility` | `onColumnVisibilityChange` | `ColumnVisibilityState` |
| `columnOrder` | `onColumnOrderChange` | `ColumnOrderState` |
| `columnPinning` | `onColumnPinningChange` | `ColumnPinningState`, `{ start: [], end: [] }` |
| `columnSizing` | `onColumnSizingChange` | `ColumnSizingState` |
| `columnResizing` | `onColumnResizingChange` | `columnResizingState` |
| `expanded` | `onExpandedChange` | `ExpandedState` |
| `grouping` | `onGroupingChange` | `GroupingState` |

## How rows and cells update

### Fine-grained cell updates

A row is built once for each row id, and a cell once for each cell id. After that:

- **Sorting** moves the rows. The cells stay as they are.
- **An edit** renders the cells of the rows whose object changed. A new object counts as a change, even with the same values in it.
- **Rows that come, go or change places because of new data, a filter, another page or an opened row** leave the cells of the other rows alone. A cell that shows `row.index`, `row.getDisplayIndex()` or the number of rows follows them. The default row id is the position in `data`, so pass `getRowId` if rows can come in the middle.
- **Hiding, moving or pinning a column** adds, removes or moves cells.
- **A group row** is rendered again when the rows in it or the places of rows change.

Two functions make this work in the row:

- `visibleCells(table, row.id)` returns the cells of a row. `row.getVisibleCells()` gives the same cells, but every row asks for them again after each change of the data.
- `flexRenderCell(table, row.id, cell.column.id)` looks up the current row and renders its cell. `flexRender(cell.column.columnDef.cell, cell.getContext())` uses the `cell` object from the time when the row was built, so it keeps showing the old value.

For the same reason, `row.original` in the function that you pass to `<For>` is the object from that time. In a click handler, get the current one from the table:

```tsx
<button type="button" onClick={() => openPerson(table.getRow(row.id).original)}>
  Open
</button>
```

In a `cell` function, `info.row.original` is always current.

### Cleanup

The table stops following your signals when the component is removed. You do not have to do anything.

## Migrating from v8

The old version had one options object with row models. Version 9 has the feature set, and `useTable` returns the table itself:

```ts
// ── v8 ────────────────────────────────────────────────────────────
import { getCoreRowModel, getSortedRowModel, useTable } from '@pyreon/table'

const table = useTable(() => ({
  data: data(),
  columns,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
}))

table().getRowModel().rows // a call of table()
table().getState().sorting
```

```ts
// ── v9 ────────────────────────────────────────────────────────────
import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_text,
  tableFeatures,
  useTable,
} from '@pyreon/table'

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text },
})

const table = useTable(() => ({ features, data: data(), columns }))

table.getRowModel().rows // no table()
table.atoms.sorting.get()
```

The options are still a function, so signals that you read in it are still followed.

### Mapping table

| v8 | v9 |
| --- | --- |
| `table()` | `table` |
| `table.getState()` | `table.store.state` |
| top-level `onStateChange` | per-slice `onSortingChange` / `onPaginationChange` / … |
| `getCoreRowModel: getCoreRowModel()` | **delete it** — the core model is automatic |
| `getSortedRowModel: getSortedRowModel()` | `rowSortingFeature` + `sortedRowModel: createSortedRowModel()` |
| `getFilteredRowModel: getFilteredRowModel()` | `columnFilteringFeature` + `filteredRowModel: createFilteredRowModel()` |
| `getPaginationRowModel: getPaginationRowModel()` | `rowPaginationFeature` + `paginatedRowModel: createPaginatedRowModel()` |
| `getExpandedRowModel: getExpandedRowModel()` | `rowExpandingFeature` + `expandedRowModel: createExpandedRowModel()` |
| `getGroupedRowModel: getGroupedRowModel()` | `columnGroupingFeature` + `groupedRowModel: createGroupedRowModel()` |
| `getFacetedRowModel()` / `getFacetedUniqueValues()` / `getFacetedMinMaxValues()` | `columnFacetingFeature` + `facetedRowModel` / `facetedUniqueValues` / `facetedMinMaxValues` |
| `sortingFns` | `sortFns` in the feature set |
| column-def `sortingFn` | `sortFn` |
| `column.getSortingFn()` | `column.getSortFn()` |
| `SortingFn` type | `SortFn` |
| `columnPinning.left` / `.right` | `.start` / `.end` |
| `column.pin('left' \| 'right')` | `column.pin('start' \| 'end')` |
| `table.getLeft*()` / `getRight*()` | `table.getStart*()` / `getEnd*()` |
| table option `enablePinning` | `enableColumnPinning` / `enableRowPinning` |
| `columnSizingInfo` state | `columnResizing` state |
| `setColumnSizingInfo` / `onColumnSizingInfoChange` | `setColumnResizing` / `onColumnResizingChange` |
| `VisibilityState` type | `ColumnVisibilityState` |
| `ColumnDef<Person>` | `ColumnDef<typeof features, Person>` |
| `Table<Person>` / `Row<Person>` / `Cell<Person, V>` | `Table<typeof features, Person>` / `Row<…>` / `Cell<…>` |
| `createColumnHelper<Person>()` | `createColumnHelper<typeof features, Person>()` |
| `row._getAllCellsByColumnId()` | `row.getAllCellsByColumnId()` |

### Behaviour changes to re-check

- **`getIsSomeRowsSelected()` now means "at least one".** In v8 it was false when all rows were selected. Old code still compiles, but shows the indeterminate mark when everything is selected. Use `table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected()`, and `getIsSomePageRowsSelected() && !getIsAllPageRowsSelected()` for a page.
- **Do not take methods out of a row, cell, column or header.** `const { getValue } = row` and `rows.map(row.getVisibleCells)` do not work. Write `row.getValue('name')` and `rows.map((row) => row.getVisibleCells())`. Methods of the table itself are not affected.
- **Pinning has `start` and `end`, not left and right.** Use `inset-inline-start` and `inset-inline-end` for sticky columns.
- **A row must be an object or an array.** `RowData` is `Record<string, any> | Array<any>`. Put a list of plain values into objects first.
- **Names that start with an underscore are gone.** Use the public method.

:::tip[Complete list]
The package has the complete list from TanStack: `node_modules/@tanstack/table-core/skills/migrate-v8-to-v9/SKILL.md`.
:::

## API Reference

### `useTable(options)`

```ts
function useTable<TFeatures extends TableFeatures, TData extends RowData>(
  options: () => TableOptions<TFeatures, TData>,
): Table<TFeatures, TData>
```

Creates a table and returns it. `options` is a function: the signals that you read in it are followed. It must return `features`, `columns` and `data`. The type of the function is `UseTableOptions<TFeatures, TData>`.

### `flexRender(component, props)`

```ts
function flexRender<TValue>(
  component: ((props: TValue) => unknown) | string | number | null | undefined,
  props: TValue,
): unknown
```

Renders the `header` or the `footer` of a column. The second argument is `header.getContext()`.

- Text and numbers are returned as they are
- A function is called with `props`
- JSX is passed on
- Everything else, such as `null` or a boolean, gives `null`

### `flexRenderCell(table, rowId, columnId)`

```ts
function flexRenderCell<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
  columnId: string,
): unknown
```

Renders the current content of a cell and updates it when the data of its row changes. It takes `aggregatedCell` for a total and leaves the grouped column empty in the rows of a group, see [Row Grouping](#row-grouping). Returns `null` for a row that is not shown, for example because a filter hides it.

### `visibleCells(table, rowId)`

The visible cells of one row. Use it as `each` of the inner `<For>`. Without `columnVisibilityFeature` it returns all cells.

### `pyreonReactivity()`

Connects a table to Pyreon signals. `useTable` does this for you. You need it only if you create a table with `constructTable` from `@tanstack/table-core`:

```ts
import { constructTable } from '@tanstack/table-core'
import { pyreonReactivity, tableFeatures } from '@pyreon/table'
import type { ColumnDef } from '@pyreon/table'

const features = tableFeatures({ coreReactivityFeature: pyreonReactivity() })
const columns: ColumnDef<typeof features, Person>[] = [{ accessorKey: 'name' }]

const table = constructTable({ features, columns, data: people() })
```

Each table needs its own `pyreonReactivity()`. `flexRenderCell` works with such a table too, but every cell runs again after each change.

### `controlled(cells)`

Hand slices of the table's state to signals of the page. `cells` takes `sorting`, `pagination`, `columnFilters`, `globalFilter` and `rowSelection`; see [State the page owns](#state-the-page-owns-controlled).

- **Returns** `ControlledOptions` — spread it into the options of `useTable`. Call it once in the component, outside the options function.

### `createTableState(options)`

Sorts, filters, pages through and selects the rows of a list. It does not use TanStack Table and has no columns with renderers: you write the rows with `<For>`.

```tsx
// @check
import { For } from '@pyreon/core'
import { createTableState } from '@pyreon/table'

interface Person {
  id: number
  name: string
  age: number
}

function PeopleList(props: { people: Person[] }) {
  const t = createTableState({
    data: () => props.people,
    columns: [{ id: 'name' }, { id: 'age' }],
    pageSize: 10,
    rowId: (person) => String(person.id),
  })

  return (
    <div>
      <input
        type="search"
        aria-label="Search people"
        value={t.filterValue()}
        onInput={(e) => t.setFilter(e.currentTarget.value)}
      />
      <button type="button" onClick={() => t.toggleSort('name')}>
        Sort by name
      </button>
      <ul>
        <For each={t.rows()} by={(person) => person.id}>
          {(person) => <li>{person.name}</li>}
        </For>
      </ul>
      <p>
        Page {t.page() + 1} of {t.pageCount()}
      </p>
    </div>
  )
}
```

**Options (`TableStateOptions<T>`):**

| Option | Description |
| --- | --- |
| `data` | Required. A function that returns the rows |
| `columns` | `{ id, accessor? }[]`. Without `accessor`, the value is `row[id]` |
| `pageSize` | Rows per page. `0`, the default, shows all rows |
| `rowId` | The id of a row. The default is its index |
| `filterFn` | `(row, query, columns) => boolean`. The default finds the text in any column and ignores upper and lower case |

Numbers are sorted as numbers, dates by their time, and everything else as text, without regard to upper and lower case.

**Returns (`TableState<T>`):**

| Member | Description |
| --- | --- |
| `sortColumn()` / `sortDirection()` | The sorted column id (or `null`) and `'asc' \| 'desc'` |
| `toggleSort(columnId)` | Cycle none → asc → desc → none |
| `filterValue()` / `setFilter(query)` | The filter query; setting it resets to page 0 |
| `page()` / `pageCount()` / `setPage(i)` / `nextPage()` / `prevPage()` | 0-based, clamped pagination |
| `isSelected(id)` / `toggleSelected(id)` / `clearSelection()` / `selectedIds()` | Selection by row id |
| `rowId(row, index)` | The id the selection methods key on |
| `rows()` | The current view: filtered → sorted → paginated |
| `filteredCount()` | Matches after filtering, before pagination |

Types: `TableStateOptions`, `TableState`, `TableColumn`, `SortDirection`.

## TanStack Table Core Re-exports

All types of TanStack Table are exported from `@pyreon/table`, and these functions and objects:

### Features (17)

The features in the [table above](#the-17-features), plus `stockFeatures` (all of them) and `coreFeatures`.

### Row Model Factories

- `createSortedRowModel` — client-side sorting (as `sortedRowModel`)
- `createFilteredRowModel` — client-side filtering (as `filteredRowModel`)
- `createPaginatedRowModel` — client-side pagination (as `paginatedRowModel`)
- `createGroupedRowModel` — row grouping (as `groupedRowModel`)
- `createExpandedRowModel` — row expanding, for tree data or grouping (as `expandedRowModel`)
- `createFacetedRowModel` — faceted row model for filter facets (as `facetedRowModel`)
- `createFacetedUniqueValues` — unique values for faceted filters (as `facetedUniqueValues`)
- `createFacetedMinMaxValues` — min/max values for range filters (as `facetedMinMaxValues`)
- `createCoreRowModel` — the default core model; only for your own `coreRowModel`

### Built-in Functions

- **Sort:** `sortFn_alphanumeric`, `sortFn_alphanumericCaseSensitive`, `sortFn_basic`, `sortFn_datetime`, `sortFn_text`, `sortFn_textCaseSensitive` (and all of them as `sortFns`)
- **Filter:** `filterFn_includesString`, `filterFn_equals`, `filterFn_startsWith`, `filterFn_endsWith`, `filterFn_between`, `filterFn_inNumberRange`, `filterFn_inDateRange`, `filterFn_arrIncludes`, … (and all of them as `filterFns`)
- **Aggregation:** `aggregationFn_sum`, `aggregationFn_min`, `aggregationFn_max`, `aggregationFn_mean`, `aggregationFn_median`, `aggregationFn_count`, `aggregationFn_unique`, … (and all of them as `aggregationFns`)

With `sortFns`, `filterFns` or `aggregationFns` your bundle contains every built-in function of that kind.

### Helpers

`tableFeatures`, `createColumnHelper`, `tableOptions`, `metaHelper`, `constructSortFn`,
`constructFilterFn`, `constructAggregationFn`, `functionalUpdate`, `makeStateUpdater`,
`getInitialTableState`, `reSplitAlphaNumeric`.

### Types

- `Table`, `Row`, `Cell`, `Column`, `Header`, `HeaderGroup`, `RowModel`
- `ColumnDef`, `ColumnDefTemplate`, `AccessorColumnDef`, `AccessorFnColumnDef`, `AccessorKeyColumnDef`, `DisplayColumnDef`, `GroupColumnDef`, `IdentifiedColumnDef`
- `TableFeatures`, `StockFeatures`, `TableOptions`, `RowData`
- The state types in [State Change Callbacks](#state-change-callbacks)
- `SortFn`, `FilterFn`, `AggregationFnDef`, `ColumnPinningPosition`
- `CellContext`, `HeaderContext`, `Updater`, `OnChangeFn`

The types of the table, its rows, cells and columns take the type of the feature set first: `Table<typeof features, Person>`.

:::note[`TableState` and `SortDirection`]
These two names belong to [`createTableState`](#createtablestateoptions). For the state type of TanStack Table, import `TableState` from `@tanstack/table-core`.
:::

## Multiplatform

The TanStack-backed `useTable` (row models, faceting, sizing) is web only. On iOS and Android
(PMTC), `createTableState({ data, columns, pageSize, rowId, filterFn })` lowers to the native
`PyreonTableState` port: sort, filter, paginate and select over `<For each={t.rows()}>`.

Since 0.64 the options can be written as you would write them for the web:

- An option, a column or a list of columns can stand in a constant, come from a spread, or be what a function of your app returns: `columns: [...BASE, column('age')]`. Columns can also depend on the running app: `props.ids.map((id) => ({ id }))`, `props.isAdmin && { id: 'email' }` in a list that ends with `.filter(Boolean)`.
- Columns can stand in another file of the app: `export const COLUMNS: TableColumn<Row>[] = […]` in `Columns.tsx`. They may not read what only that file has. The build names such a read, and any use of the list outside the options of a table: natively there is no `TableColumn`.
- `data`, `accessor`, `rowId` and `filterFn` can be arrows, `function` expressions with statements, or functions given by their name. They can read the props and the state of the component, and the table follows them.
- `pageSize` can be a number that the app knows only when it runs, such as a prop. Like the list of columns it is read once, when the table is made.
- A column without an `accessor`, a table without `columns`, and `toggleSort(id)` with another id read the row's field of that name.
- A `Date` is sorted by its time and searched by its text. A value whose type is not known (`string | number`) is sorted and searched as on the web.

In the third parameter of `filterFn`, a column is `{ id, accessor }`, and natively its `accessor` gives the text of the value.

The build stops, and names the option, when the source does not say what an option is: columns that a function from a package returns, a key that is only known at run time, an option that `createTableState` does not have. It also stops for a function that a condition chooses (`filterFn: isExact ? exact : undefined`): write one function with the condition inside.

<BenchCallout id="table" />

<ComingFrom id="table" />

<InlineSell id="virtual" />

<CrossSell id="table" />

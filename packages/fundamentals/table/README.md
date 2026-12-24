# @pyreon/table

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Pyreon adapter for TanStack Table v9 — reactive `useTable` + `flexRender`.

`@pyreon/table` wraps `@tanstack/table-core` so a Pyreon app gets all the headless table machinery (sorting, filtering, pagination, grouping, expanding, faceting) with signal-driven options. `useTable(() => opts)` returns the `Table` instance **directly**: v9 exposes a pluggable reactivity seam, so the adapter binds every table state slice to a Pyreon signal and reads track natively inside templates and effects — no accessor wrapper, no version counter. `flexRender` handles the four column-def shapes TanStack supports (string, number, function, VNode). `flexRenderCell` gives **fine-grained per-cell updates**: an in-place data edit patches only the changed rows' cells (via per-row signals), matching a hand-memoized `@tanstack/react-table` row with no `React.memo` boilerplate. The TanStack Table author surface is re-exported, so consumers import everything from `@pyreon/table`. The package also ships a second, dependency-free engine — [`createTableState`](#createtablestate--the-multiplatform-core) — for apps that want sort/filter/paginate/select without TanStack, including on iOS/Android via PMTC.

## Install

```bash
bun add @pyreon/table @pyreon/core @pyreon/reactivity
# @tanstack/table-core is a hard dependency, installed automatically
```

## Quick start

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import {
  useTable,
  flexRender,
  flexRenderCell,
  createColumnHelper,
  tableFeatures,
  rowSortingFeature,
  createSortedRowModel,
  sortFn_alphanumeric,
  sortFn_basic,
  columnVisibilityFeature,
} from '@pyreon/table'

type Person = { name: string; age: number }

// v9 registers capabilities EXPLICITLY. Define the set ONCE at module scope
// with only what this table uses — that is what keeps the bundle small.
//   rowSortingFeature      → column.toggleSorting / getToggleSortingHandler
//   columnVisibilityFeature → row.getVisibleCells
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  columnVisibilityFeature,
})

const columnHelper = createColumnHelper<typeof features, Person>()
const columns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Name' }),
  columnHelper.accessor('age', { header: 'Age', sortFn: 'basic' }),
])

function UserTable() {
  const data = signal<Person[]>([
    { name: 'Alice', age: 30 },
    { name: 'Bob', age: 25 },
  ])

  const table = useTable(() => ({
    features,
    data: data(),
    columns,
  }))

  // Use <For> (keyed reconciliation) for rows + cells — never `.map()` (which
  // rebuilds the whole <tbody> on every change). `flexRenderCell(table, …)`
  // inside an accessor gives fine-grained per-cell updates.
  return () => (
    <table>
      <thead>
        <For each={() => table.getHeaderGroups()} by={(g) => g.id}>
          {(hg) => (
            <tr>
              <For each={() => hg.headers} by={(h) => h.id}>
                {(header) => (
                  <th onClick={header.column.getToggleSortingHandler()}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                )}
              </For>
            </tr>
          )}
        </For>
      </thead>
      <tbody>
        <For each={() => table.getRowModel().rows} by={(r) => r.id}>
          {(row) => (
            <tr>
              <For each={() => row.getVisibleCells()} by={(c) => c.id}>
                {(cell) => <td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}
```

## Registering features

TanStack Table v9 exposes an API **only when its feature is registered** — if
`rowSortingFeature` is not in the set, `column.toggleSorting` does not exist, at runtime and
in the types. A `tableFeatures({ ... })` object carries three kinds of entry:

- **Feature modules** — `rowSortingFeature`, `columnFilteringFeature`, `rowPaginationFeature`, … (16 in total, or `...stockFeatures` for all of them)
- **Row-model slots** — `sortedRowModel: createSortedRowModel()`, `filteredRowModel: createFilteredRowModel()`, `paginatedRowModel: createPaginatedRowModel()`, `expandedRowModel`, `groupedRowModel`, `facetedRowModel`, `facetedUniqueValues`, `facetedMinMaxValues`
- **Function registries** — `sortFns`, `filterFns`, `aggregationFns`; their keys are the valid string names for a column's `sortFn` / `filterFn` / `aggregationFn`

The **core row model is automatic** — there is nothing to register for it.

Some entries require another in the same call (`tableFeatures` type-checks this):
`columnResizingFeature` requires `columnSizingFeature`; `globalFilteringFeature` requires
`columnFilteringFeature`; every row-model / registry slot requires its own feature.

Define the set **once, at module scope** — it is a compile-time type parameter
(`Table<TFeatures, TData>`), not runtime configuration.

## `useTable(() => options)`

Create a reactive table instance. **Options are a function** — read signals (data, columns,
state) inside and the table updates automatically.

| Parameter | Type                                       | Description                                    |
| --------- | ------------------------------------------ | ---------------------------------------------- |
| `options` | `() => TableOptions<TFeatures, TData>`     | Function returning TanStack `TableOptions`      |

Returns `Table<TFeatures, TData>` — the **instance**, not a `Computed`. Read it inside a
reactive scope to subscribe: `<For each={() => table.getRowModel().rows}>`.

The adapter installs Pyreon's `coreReactivityFeature` bindings, so every state slice is a
Pyreon signal and every derived row model a Pyreon `computed`. An options change (new `data`,
new `columns`) invalidates the derived row-model atoms natively.

### Reading state

`table.getState()` is gone in v9:

```ts
table.store.state.sorting        // full snapshot, one slice
table.atoms.sorting.get()        // a single slice's atom
table.store.subscribe(fn)        // observe every change
```

Both reads track inside a reactive scope, so a template can bind them directly:
`{() => table.store.state.pagination.pageIndex + 1}`.

### State the page owns: `controlled()`

`controlled()` hands parts of the table's state to writable signals. A click on a header
writes the signal, a write to the signal sorts the table, and the same signals can feed a
form, a query and the address bar:

```tsx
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
sorting away: that would be the default of the signal again. When the default is no sorting,
spread `enableSortingRemoval: true` after `...state`.

TanStack's own way, one `on<Slice>Change` callback per part, works as well. The callback
replaces the table's updater, so feed the value back through `state`, or the part does not move:

```ts
const table = useTable(() => ({
  features,
  data: data(),
  columns,
  state: { sorting: sorting() },
  onSortingChange: (next) => sorting.set(typeof next === 'function' ? next(sorting.peek()) : next),
}))
```

## `flexRender(component, props)`

Render any TanStack column-def template (header, cell, footer). Handles strings, numbers, functions, and VNodes; returns `null` for anything else (including `null`/`undefined`).

```tsx
// Header cell:
flexRender(header.column.columnDef.header, header.getContext())

// Data cell:
flexRender(cell.column.columnDef.cell, cell.getContext())

// Footer cell:
flexRender(footer.column.columnDef.footer, footer.getContext())
```

Custom cell renderers can be functions that return JSX:

```tsx
columnHelper.accessor('name', {
  header: 'Name',
  cell: (info) => <strong>{info.getValue()}</strong>,
})
```

## `flexRenderCell(table, rowId, columnId)`

The fine-grained per-cell renderer. Inside a keyed `<For>`, the `row`/`cell` objects are
captured once (the reconciler reuses the DOM node and never re-runs the cell body), so plain
`flexRender(cell…, cell.getContext())` **freezes** when a cell value changes in place.
`flexRenderCell` re-navigates to the live cell each read — place it in an accessor:

```tsx
<For each={() => row.getVisibleCells()} by={(c) => c.id}>
  {(cell) => <td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>}
</For>
```

A table from `useTable` carries a per-row signal bridge, so each cell subscribes to only its
own row's signal, and an in-place data edit re-runs **just the changed rows' cells** — a
benchmark-verified match for a hand-`React.memo`'d react-table row, with zero memoization
boilerplate. A table built directly with `constructTable` has no bridge; it renders correctly
but subscribes coarsely (every cell re-runs on any change). A sort re-runs no cells: the same
rows move, and only rows whose data or row object changed are refreshed. Other table-state
changes (filter/selection/visibility) re-run all cells — coarse, and correct-by-default for
state-reading cells. Returns `null` when the row isn't in the current (filtered / paginated)
row model.

Works with or without `columnVisibilityFeature`: it uses `row.getVisibleCells()` when the
feature is registered and falls back to the core `row.getAllCells()` otherwise.

**Reorder-on-data-edit caveat:** a data edit that changes the *sort order* (editing the column
you're sorted by) updates every cell's value but doesn't re-position the keyed rows until the
next structure/state change — a pre-existing base-adapter limitation of the sorted-row-model +
`<For>` interaction (affects plain `flexRender` cells too). Sorting via `toggleSorting` /
`setSorting` works normally.

## Migrating from v8

| v8 | v9 |
| --- | --- |
| `table()` | `table` |
| `table.getState()` | `table.store.state` |
| top-level `onStateChange` | per-slice `on<Slice>Change` |
| `getCoreRowModel: getCoreRowModel()` | delete it — the core model is automatic |
| `getSortedRowModel()` / `getFilteredRowModel()` / `getPaginationRowModel()` / … | the matching feature + `create*RowModel()` slot |
| `sortingFns` / column-def `sortingFn` / `SortingFn` | `sortFns` / `sortFn` / `SortFn` |
| pinning `'left'` / `'right'`, `getLeft*` / `getRight*` | `'start'` / `'end'`, `getStart*` / `getEnd*` |
| table option `enablePinning` | `enableColumnPinning` / `enableRowPinning` |
| `columnSizingInfo` state | `columnResizing` state |
| `VisibilityState` | `ColumnVisibilityState` |
| `ColumnDef<T>` / `Table<T>` / `createColumnHelper<T>()` | `ColumnDef<typeof features, T>` / `Table<typeof features, T>` / `createColumnHelper<typeof features, T>()` |

Two behaviour changes worth re-checking by hand:

- **`getIsSomeRowsSelected()` now means "at least one", including all-selected.** An indeterminate checkbox needs `getIsSomeRowsSelected() && !getIsAllRowsSelected()`. The v8 code still compiles — it just shows the indeterminate mark when everything is selected.
- **Row / cell / column / header methods live on shared prototypes.** Never destructure them or pass them as bare callbacks (`const { getValue } = row`, `rows.map(row.getVisibleCells)` both break).

The exhaustive upstream inventory ships in the package:
`node_modules/@tanstack/table-core/skills/migrate-v8-to-v9/SKILL.md`.

## Re-exports from `@tanstack/table-core`

The TanStack Table **author** surface is re-exported — all 17 features
(`rowSortingFeature`, `columnFilteringFeature`, …), every row model
(`createSortedRowModel`, `createFilteredRowModel`, `createPaginatedRowModel`, …), every
built-in filter / sort / aggregation function, plus `tableFeatures`, `stockFeatures`,
`createColumnHelper`, and every type (`Table`, `ColumnDef`, `SortingState`,
`PaginationState`, `RowData`, `RowSelectionState`, `ColumnFiltersState`, `GroupingState`,
`ExpandedState`, `ColumnVisibilityState`, …).

The runtime list is **explicit and curated**, not `export *`: an upstream major is then our
migration rather than yours, and adapter-construction internals (`constructTable`, `memo`,
`assignTableAPIs`, the `core*Feature` objects) never leak into the public API. Types are
re-exported wholesale — they carry no runtime weight.

A drift snapshot test in `src/tests/public-surface.test.ts` locks the re-export set — when TanStack adds, renames, or removes an export in a minor bump, the snapshot fails and the diff becomes the deliberate decision moment (run `bunx vitest run --update public-surface` to accept).

## `createTableState` — the multiplatform core

`useTable` binds `@tanstack/table-core` and is rich but web-only. `createTableState` is the
opposite trade: dependency-free, pure signal logic (no DOM, no TanStack) covering the 80% of
tables most apps need — single-column sort, a global text filter, fixed-page pagination, and
multi-row selection. Because it's pure signals, the SAME source runs unchanged on iOS/Android
via PMTC (co-located Swift/Kotlin ports, behaviour-identical + compile-and-run verified) —
render `rows()` with a native `<For>` (tables *are* native: SwiftUI `List` / Compose
`LazyColumn`), no WebView. A `createTableState`-only import tree-shakes TanStack out entirely.

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'

const data = signal([
  { id: 1, name: 'Ada', role: 'Engineer' },
  { id: 2, name: 'Linus', role: 'Maintainer' },
])

const table = createTableState({
  data: () => data(),
  columns: [{ id: 'name' }, { id: 'role' }],
  pageSize: 10,
  rowId: (r) => String(r.id),
})

table.toggleSort('name')  // none → asc → desc → none
table.setFilter('li')     // case-insensitive substring across every column

// <For each={table.rows()} by={(r) => r.id}>{(r) => <tr>…</tr>}</For>
```

`data` is an **accessor** so a `signal()`/`computed()` source stays reactive; `rows()`
re-derives filtered → sorted → paginated on every change. `page()` is CLAMPED against the
LIVE row count, so a page that falls off the end when the data shrinks (a filter, a refetch
that returns fewer rows) reports the last page rather than rendering a blank table — and a
*transient* shrink (typed then cleared) restores the reader to where they were, instead of
stranding them on the last page. Empty cells (`null`/`undefined`) sort as ONE rank, so rows
with nothing in the sorted column keep their relative order rather than scattering.

Grouping / faceting / column pinning / virtual sizing stay on the full `useTable` (TanStack)
web path — `createTableState` is deliberately scoped to what a native list view can render
directly.

| Concern | `createTableState` |
| --- | --- |
| Sorting | `toggleSort(columnId)` — cycles none → asc → desc → none. `sortColumn()` / `sortDirection()` read the state |
| Filtering | `setFilter(query)` — case-insensitive substring by default; override with `filterFn` |
| Pagination | `pageSize` option; `page()` / `pageCount()` / `setPage()` / `nextPage()` / `prevPage()` |
| Selection | `isSelected(id)` / `toggleSelected(id)` / `clearSelection()` / `selectedIds()`, keyed by `rowId` (default: row index) |
| Derived | `rows()` — filtered → sorted → paginated; `filteredCount()` — matches BEFORE pagination, for "N of M" UIs |

## Gotchas

- **`useTable` returns the `Table` instance** — there is no `table()` call. But reads still belong inside a reactive scope: `each={() => table.getRowModel().rows}` subscribes; a bare `each={table.getRowModel().rows}` reads once and freezes.
- **Options must be a function** `() => opts`, not a plain object. Signals read inside the function auto-track and the table reconfigures on change.
- **Register every feature you use.** A missing `table.nextPage` or `column.toggleSorting` means the feature isn't in `tableFeatures({...})` — add it (plus its row-model slot). Do not cast the table to a broader type.
- **Build the `features` object once at module scope** — it is a compile-time type parameter, not runtime configuration.
- **`row.getVisibleCells()` needs `columnVisibilityFeature`**; the core equivalent is `row.getAllCells()`.
- **A per-slice `on*Change` callback takes ownership of that slice** — supply `state.<slice>` too, or the slice will look frozen.
- **Same instance across updates** — the table reference is stable; its state slices are the signals. Don't compare table references for change detection.
- **Sync effects dispose with the owning scope** (the component on unmount, or any `EffectScope` — so `useTable` also works in a store without a lifecycle warning), along with the table's reactive subscriptions. A cell renderer that reads table state itself (`info.row.getIsSelected()`) is tracked by `flexRenderCell`, so it updates on that state change. The table instance itself has no `dispose` — its lifecycle is the component's.
- **Use `<For>`, not `.map()`** — `.map()` inside a reactive scope rebuilds the whole `<tbody>` on every change (worst-case DOM churn). Keyed `<For>` reuses/moves DOM nodes.
- **Cells that change in place need `flexRenderCell` in an accessor** — a keyed `<For>` reuses the cell and never re-runs its body, so `flexRender(cell…, cell.getContext())` freezes on an in-place value change. `flexRenderCell(table, row.id, cell.column.id)` re-navigates to the live cell.

- **`createTableState` is a SEPARATE engine, not `useTable` with fewer features** — its `TableColumn`/`TableState` shapes don't interop with TanStack column defs or `flexRender`; pick one per table. Reach for it when the table needs to render on iOS/Android via PMTC, or when a `useTable`-only import's TanStack weight isn't worth paying for a plain sort/filter/paginate list.

## Native (iOS / Android)

`createTableState({ data, columns, pageSize, rowId, filterFn })` lowers to the `PyreonTableState` engine on SwiftUI and Compose (sort / filter / paginate / select over a reactive row source). A column is `{ id }` or `{ id, accessor: (row) => value }`; `rowId` is `(row, index) => string` and `filterFn` is `(row, query) => boolean`. Each callback must be an inline expression-body arrow, because it is compiled; `pageSize` and a column `id` must be literals or module-scope constants. Anything else (a block body, a callback held in a variable, the `columns` third parameter of `filterFn`, an unknown option) is refused by name in `pyreon-native check` and the table is not lowered; no option is dropped silently. A cell is a string, a number, a boolean, a string union (read as its string), an array or an object, or `null` / `undefined` for an empty cell; a `string | number` value and a `Date` are named in `pyreon-native check`, because natively they do not sort the way the web sorts them. An inline callback may read its own parameters and module-scope values only: one that reads the component's props, signals, constants or hook results is a compile error on both targets, since the native engine is built once outside the component's body (it would not build on iOS, and on Android a prop read there would keep its first value). So is a module-scope value with the name of one of the component's props, in a callback or in `data`, because natively the prop would be read instead (#5365). `data` follows the signals it reads, directly or through a computed; a prop, a route param, loader data or the colour scheme behind it is not followed, and that is named. The TanStack-backed `useTable` render surface has no native analogue. The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`. `--no-plugins` builds treat the package like any unclaimed library.

## Documentation

Full docs: [pyreon.dev/docs/table](https://pyreon.dev/docs/table) (or `docs/src/content/docs/table.md` in this repo).

## License

MIT

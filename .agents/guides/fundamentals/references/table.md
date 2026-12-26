# @pyreon/table

TanStack Table v9 adapter.

## API

- `useTable(() => opts)` returns the `Table` instance directly. Options are a function so signal reads track.
- `pyreonReactivity()` backs v9's reactivity seam (`coreReactivityFeature`) with Pyreon signals, so reading `table.getRowModel()` in any reactive scope subscribes natively.
- v9 needs explicit feature registration. Build one `tableFeatures({ … })` object at module scope (it is a type parameter) with only what you use. The core row model is automatic; the rest are slots:
  - `rowSortingFeature` + `sortedRowModel: createSortedRowModel()`
  - `columnFilteringFeature` + `filteredRowModel`
  - `rowPaginationFeature` + `paginatedRowModel: createPaginatedRowModel()`
  - `columnVisibilityFeature` (required for `row.getVisibleCells()`)
  - `rowSelectionFeature`; `globalFilteringFeature` (needs column filtering)
  - `stockFeatures` is all 17 features but not the row models.
- Core types take a leading `TFeatures`: `ColumnDef<typeof features, T>`, `Table<TFeatures, T>`.
- v9 changes from v8: `table.getState()` and top-level `onStateChange` are gone — use `table.store.state` / `table.atoms.<slice>` and per-slice `on<Slice>Change`. Supplying one puts that slice in controlled mode. Pinning is `start`/`end`; `sortingFn` → `sortFn`; `columnSizingInfo` → `columnResizing`; `getIsSomeRowsSelected()` is true when at least one row (including all) is selected.
- The runtime re-export list is curated, not `export *`; `src/tests/public-surface.test.ts` snapshots it.

## Fine-grained cells

- Use `flexRender` for column-def templates. Inside a keyed `<For>`, plain `flexRender(cell…, cell.getContext())` freezes on an in-place value change (the reconciler reuses the row and never re-runs its body). Read cells with `<td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>`.
- Drive the inner cell loop with `visibleCells(table, row.id)`, never a captured `row.getVisibleCells()`: the tracked form's memo deps read `table.options`, which every options sync changes, so a single-cell edit re-runs every row's cell list. `visibleCells` subscribes to the row signal plus the column-geometry slices (visibility/order/pinning/grouping) and looks cells up untracked from the current model; a table without the reactivity bridge falls back to the tracked, coarse form.
- The adapter keeps per-row version signals. A cell subscribes to its row only, and the whole cell lookup runs untracked; any tracked v9 step (`getRowModel`, `getVisibleCells`, `getContext` are all derived-atom reads) would re-subscribe the cell to table-wide state.
- Atom bindings default `compare` to `Object.is` (TanStack Store parity). Without it, every data edit re-notifies every slice subscriber with an unchanged value.
- A row's version moves when the row holds something else (`holdsTheSame` in `use-table.ts`: data, depth, parent, sub-rows, filter notes) or when the columns change. Rows that come, go or move leave the others alone. Columns are compared by structural signature (including `groupedColumnMode`), not array identity, because an inline `columns: [...]` literal changes reference on every sync.
- That works because a `Row` lasts as long as its `original` (`lasting-rows.ts`): table-core makes every `Row` anew for a new `data` array, and a cell with the old one would read a row outside the table (`getDisplayIndex()` is -1). `row.index` is a tracked read. A moved row is made anew when a column makes its value of the index.
- `table.options` is an atom per option (`options-atom.ts`), so a header follows the options it reads, not every new `data`. It hangs on table-core's `debugName` for that atom, `table/optionsStore`: check it when you raise table-core.
- `flexRenderCell` picks the template as TanStack's `<FlexRender cell>` does (`aggregatedCell`, nothing for a placeholder, `cell`).
- `.map()` over rows is an anti-pattern (full `<tbody>` rebuild).

## Standings and limits

Benches `bench:table` (re-run counts) and `bench:table:wall` compare against `@tanstack/react-table` on the same table-core:

- Single-cell edit: 6 cell units and 1 DOM write, independent of N, matching a hand-memoized react-table without `React.memo`; wall-clock about 1.3× faster than memoized react-table.
- Standings against react-table (mount, update, replace) are in `BENCHMARKS.md`; read them there rather than from a copy here, which went stale.
- A sort re-runs no cells on the keyed path, like react-memo-row. A state-reading cell under `React.memo` freezes, ours follows what it reads.

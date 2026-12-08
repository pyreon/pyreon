---
title: "How to build a sortable, filterable data table with selection and virtual scrolling"
description: "Build a data table with sorting, search, row selection and virtual scrolling, and keep it accessible: row counts, aria-sort, and focus that survives scrolling."
date: 2026-12-25
slug: sortable-filterable-virtualized-data-table
tags: [javascript, accessibility, tables, webdev]
cover: /blog/covers/sortable-filterable-virtualized-data-table.png
---

A data table with sorting, filtering, selection and virtual scrolling has two halves. A headless table engine owns the data pipeline (filter, then sort, then which rows are selected), and a virtualizer decides which of those rows are in the DOM right now. You render only what the virtualizer hands you. The part most tutorials skip is that virtualization takes rows out of the DOM, so assistive technology no longer knows how many there are, and a focused row that scrolls away takes keyboard focus with it. This post builds the whole thing with `@pyreon/table` (a Pyreon adapter over TanStack Table v9) and `@pyreon/virtual` (over TanStack Virtual), then fixes both accessibility problems.

## How are the pieces wired?

| Layer | Package | Owns |
| --- | --- | --- |
| Row pipeline | `@pyreon/table` → `useTable` | filtering, sorting, selection state, the final row list |
| Windowing | `@pyreon/virtual` → `useVirtualizer` | which row positions are rendered and where they sit |
| Rendering | your JSX | header, rows, cells, ARIA |

TanStack Table v9 exposes an API only when its feature is registered, so start with a feature set at module scope: sorting needs `rowSortingFeature`, a sorted row model and the sort functions you name; search needs column plus global filtering; selection needs `rowSelectionFeature`.

## The complete table

```tsx
import { For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  flexRender,
  flexRenderCell,
  globalFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  visibleCells,
} from '@pyreon/table'
import { defaultRangeExtractor, useVirtualizer } from '@pyreon/virtual'

export type Person = { id: string; name: string; email: string; age: number }

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  filterFns: { includesString: filterFn_includesString },
  rowSelectionFeature,
  columnVisibilityFeature,
})

const col = createColumnHelper<typeof features, Person>()

const columns = col.columns([
  col.display({
    id: 'select',
    header: 'Select',
    cell: (ctx) => (
      <input
        type="checkbox"
        aria-label={`Select ${ctx.row.original.name}`}
        checked={ctx.row.getIsSelected()}
        onChange={ctx.row.getToggleSelectedHandler()}
      />
    ),
  }),
  col.accessor('name', { header: 'Name', sortFn: 'alphanumeric' }),
  col.accessor('email', { header: 'Email', sortFn: 'alphanumeric' }),
  col.accessor('age', { header: 'Age', sortFn: 'basic' }),
])

const ROW_HEIGHT = 36

export function PeopleTable(props: { people: Person[] }) {
  const query = signal('')
  const focusedPos = signal<number | null>(null)
  const scrollEl = signal<HTMLElement | null>(null)

  const table = useTable(() => ({
    features,
    data: props.people,
    columns,
    getRowId: (p) => p.id,
    enableRowSelection: true,
    globalFilterFn: 'includesString',
    state: { globalFilter: query() },
    onGlobalFilterChange: (updater) =>
      query.update((prev) => (typeof updater === 'function' ? updater(prev) : updater)),
  }))

  const rows = computed(() => table.getRowModel().rows)
  const selectedCount = computed(() => Object.keys(table.store.state.rowSelection).length)

  const v = useVirtualizer(() => ({
    count: rows().length,
    getScrollElement: () => scrollEl(),
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    // Keep the focused row rendered even when it scrolls out of view.
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range)
      const f = focusedPos.peek()
      if (f === null || f >= range.count || indexes.includes(f)) return indexes
      return [...indexes, f].sort((a, b) => a - b)
    },
  }))

  const visible = computed(() =>
    v.virtualItems().flatMap((vi) => {
      const row = rows()[vi.index]
      return row ? [{ pos: vi.index, start: vi.start, row }] : []
    }),
  )

  const ariaSort = (columnId: string) => {
    const column = table.getColumn(columnId)
    if (!column?.getCanSort()) return undefined
    const dir = column.getIsSorted()
    return dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'
  }

  const trackFocus = (e: FocusEvent) => {
    const rowEl = (e.target as HTMLElement).closest('[data-pos]')
    focusedPos.set(rowEl ? Number(rowEl.getAttribute('data-pos')) : null)
  }

  return (
    <div class="people">
      <label for="people-q">Search people</label>
      <input
        id="people-q"
        type="search"
        value={query()}
        onInput={(e) => query.set(e.currentTarget.value)}
      />
      <p role="status">
        {rows().length} people, {selectedCount()} selected
      </p>

      <div role="table" aria-label="People" aria-rowcount={rows().length + 1}>
        <div role="row" aria-rowindex={1} class="row head">
          <For each={() => table.getHeaderGroups()[0]?.headers ?? []} by={(h) => h.id}>
            {(h) => (
              <div role="columnheader" aria-sort={ariaSort(h.column.id)}>
                {h.column.getCanSort() ? (
                  <button type="button" onClick={h.column.getToggleSortingHandler()}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </button>
                ) : (
                  flexRender(h.column.columnDef.header, h.getContext())
                )}
              </div>
            )}
          </For>
        </div>

        <div
          ref={(el) => scrollEl.set(el)}
          role="rowgroup"
          class="body"
          style="height: 480px; overflow: auto"
          onFocusIn={trackFocus}
        >
          <div style={() => `position: relative; height: ${v.totalSize()}px`}>
            <For each={() => visible()} by={(x) => `${x.pos}:${x.row.id}`}>
              {(x) => (
                <div
                  role="row"
                  class="row"
                  data-pos={x.pos}
                  aria-rowindex={x.pos + 2}
                  style={`position: absolute; left: 0; right: 0; height: ${ROW_HEIGHT}px; transform: translateY(${x.start}px)`}
                >
                  <For each={() => visibleCells(table, x.row.id)} by={(c) => c.id}>
                    {(cell) => (
                      <div role="cell">{() => flexRenderCell(table, x.row.id, cell.column.id)}</div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </div>
  )
}
```

Give `.row` a `display: grid` with one track per column and make `.head` sticky, and it lays out like a table.

## Why is each piece shaped this way?

**Options are a function.** `useTable(() => ({ … }))` and `useVirtualizer(() => ({ … }))` re-read their options when a signal inside changes. Typing in the search box writes `query`, the table re-filters, `rows()` changes, and the virtualizer's `count` follows.

**The search box owns `globalFilter`.** Passing `onGlobalFilterChange` puts that slice under your control, so you must also feed `state.globalFilter` back. Supply one without the other and typing appears to do nothing.

**`getRowId` makes selection follow the person, not the position.** Without it, row ids come from the index in your data array.

**Cells use `flexRenderCell` inside an accessor, and the cells loop uses `visibleCells(table, rowId)`.** A keyed `<For>` runs each row's callback once, so a plain `flexRender(cell.column.columnDef.cell, …)` would freeze its value. `flexRenderCell` looks up the live cell on every read. The `@pyreon/table` docs explain why `row.getVisibleCells()` in that position re-runs every row's cell list on any edit.

**Rows are keyed by position and id.** The positions are absolute (`translateY(start)`). When a sort moves a different person into slot 12, the key changes and that slot re-mounts with the right person and the right `aria-rowindex`. Keying by id alone would keep the old row at its old offset; keying by position alone would keep the old person.

**Sorting state is in the header.** The sort control is a real `<button>`, and `aria-sort` on the column header says which way it is sorted. Both are attributes with a call in them, so they update when the sort changes.

## What does virtualization break for screen readers and keyboards?

Neither package fixes these for you: the virtualizer decides which rows exist, and it does not manage focus or tell assistive technology about the rows it left out.

### The row count disappears

A screen reader can only count the rows that are in the DOM. With 40 rendered out of 10,000, it announces a 40-row table. Fix it with the ARIA table properties:

- `aria-rowcount` on the `role="table"` element: the full count, including the header row (`rows().length + 1`).
- `aria-rowindex` on every `role="row"`: its 1-based position in the full table. The header is 1, so data row `pos` is `pos + 2`.

These belong to `table`, `grid` and `treegrid` roles. On a `role="list"`, the equivalents are `aria-setsize` and `aria-posinset` on each `listitem`.

### Focus falls to the page when its row scrolls away

Tab into a checkbox in row 30, scroll with the wheel, and row 30 is unmounted. The focused element leaves the document and focus drops to `<body>`; the next Tab starts from the top of the page. The fix is a custom `rangeExtractor`: track which position holds focus (`onFocusIn` on the scroll container) and always include it in the rendered range. Because rows are absolutely positioned, an extra row far from the visible window does not disturb the layout of the others. It uses `focusedPos.peek()` so reading it does not subscribe the options function.

### Results change silently

Filtering from 10,000 rows to 12 changes nothing a screen-reader user can hear. The `role="status"` paragraph is a polite live region, so the new count and selection count are read out when the screen reader is idle. If you prefer announcing on demand, `announce()` from `@pyreon/a11y` does the same thing imperatively.

## Common mistakes and their symptoms

| Mistake | What you see |
| --- | --- |
| `const rows = table.getRowModel().rows` in the component body | The table renders once and ignores sorting and filtering. |
| `onGlobalFilterChange` without `state.globalFilter` | Typing in the search box does nothing. |
| Calling `column.toggleSorting` without `rowSortingFeature` registered | A type error, and `toggleSorting is not a function` at runtime. |
| Plain `flexRender` for cells in a keyed `<For>` | Edited values do not appear until the row re-mounts. |
| Rows keyed by `vi.index` only | After a sort, rows still on screen show the previous person. |
| `getIsSomeRowsSelected()` alone for a "select all" checkbox | The indeterminate mark shows when every row is selected (its meaning changed in v9). |
| No `aria-rowcount` / `aria-rowindex` | A screen reader announces a 40-row table. |
| No focus handling | Focus jumps to the page top after scrolling. |

## Checklist

- [ ] Every feature you call is registered in `tableFeatures`, with its row model and function registry.
- [ ] Each controlled slice has both `state.x` and `onXChange`.
- [ ] Table reads in JSX are inside `() =>`.
- [ ] Cells render through `flexRenderCell` in an accessor; the cell loop uses `visibleCells`.
- [ ] Virtual rows are keyed by position and row id.
- [ ] `aria-rowcount` on the table, `aria-rowindex` on each row, `aria-sort` on sortable headers.
- [ ] The focused row stays rendered via `rangeExtractor`.
- [ ] Result counts are announced through a status region.

The full option reference, pagination, pinning and server-side data are in the [table docs](https://pyreon.dev/docs/table) and the [virtual docs](https://pyreon.dev/docs/virtual). The `dashboard` preset of `npm create @pyreon/zero@latest` scaffolds a project with the table package included.

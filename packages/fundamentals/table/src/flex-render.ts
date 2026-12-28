import type { ComponentFn, Props, VNodeChild, VNodeChildAtom } from '@pyreon/core'
import { _isVNodeLike, _renderAppComponent } from '@pyreon/core/internal'
import { untrack } from '@pyreon/reactivity'
import type { Cell, CellContext, Row, RowData, Table, TableFeatures } from '@tanstack/table-core'
import { _getRowSignalBridge } from './use-table'

/** Resolved renderable content — deliberately NOT the full `VNodeChild`.
 *  `VNodeChild` includes the ACCESSOR arm (`() => …`). Both renderers always
 *  return already-resolved content, never an accessor, and this narrower type
 *  says so. */
type RenderedChild = VNodeChildAtom | VNodeChild[]

/**
 * Renders a TanStack Table column def template (header, cell, footer).
 * Handles strings, numbers, functions (components/render fns), and VNodes.
 *
 * @example
 * // In a header:
 * flexRender(header.column.columnDef.header, header.getContext())
 * // In a cell:
 * flexRender(cell.column.columnDef.cell, cell.getContext())
 */
export function flexRender<TValue>(
  component: ((p: TValue) => unknown) | string | number | undefined | null | unknown,
  props: TValue,
): RenderedChild {
  if (component == null) return null
  if (typeof component === 'string' || typeof component === 'number') return component
  if (typeof component === 'function') return _renderAppComponent(component as ComponentFn, props as Props) as RenderedChild
  // JSX written directly in the column def: an element or a compiled template.
  if (_isVNodeLike(component)) return component as VNodeChildAtom
  return null
}

/**
 * Render a cell by re-navigating to the LIVE cell from the table on every read
 * — the fine-grained per-cell update primitive.
 *
 * Inside a keyed `<For>`, the `row`/`cell` objects passed to the row/cell render
 * callback are captured ONCE (the keyed reconciler reuses the DOM node and never
 * re-runs its body), so a cell bound with the plain
 * `flexRender(cell.column.columnDef.cell, cell.getContext())` FREEZES when the
 * underlying value changes without the row identity changing (an in-place edit
 * or a live data feed). `flexRenderCell` fixes this: place it inside an explicit
 * accessor `{() => flexRenderCell(table, row.id, cell.column.id)}` so the read
 * subscribes reactively, and it looks the cell up fresh from the current row
 * model each time — so a single-cell change patches ONLY that cell's text node.
 * Returns `null` when the row is not in the current (filtered/paginated) model.
 *
 * In a table with groups the template is the one that TanStack takes: a total in a
 * group row has `aggregatedCell`, a grouped column is empty in the rows of a group.
 *
 * FINE-GRAINED: a table from `useTable` carries a per-row signal bridge, so the
 * cell subscribes to only its own row's signal: a change of the data re-runs the
 * cells of the rows whose data changed, and rows that come, go or move leave the
 * other cells alone. A table built directly with `constructTable` has no bridge; it
 * still renders correctly, subscribing to the row-model atom instead (coarser:
 * every cell re-runs on any change).
 *
 * NOTE: `row.getVisibleCells()` is provided by v9's `columnVisibilityFeature`.
 * Without that feature registered this falls back to the row's full cell list
 * (`getAllCells`, which is core), so the call is safe either way.
 *
 * @example
 * <For each={() => table.getRowModel().rows} by={(r) => r.id}>
 *   {(row) => (
 *     <tr>
 *       <For each={() => row.getVisibleCells()} by={(c) => c.id}>
 *         {(cell) => <td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>}
 *       </For>
 *     </tr>
 *   )}
 * </For>
 */
export function flexRenderCell<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
  columnId: string,
): RenderedChild {
  // Fine-grained: when the table came from `useTable`, THIS row's signal is the
  // one and ONLY subscription, so the entire lookup below runs UNTRACKED.
  //
  // Under v9 every step of that lookup is a derived-atom read — `getRowModel()`,
  // `getVisibleCells()`, `getContext()` — so leaving any of them tracked
  // re-subscribes the cell to table-wide state and a single-cell edit re-runs
  // every cell (measured: 20 re-runs where 2 are correct). Untracking one call
  // is not enough; they all leak.
  //
  // Without a bridge (a table built directly with `constructTable`) the reads
  // stay TRACKED and are themselves the subscription — coarser, but correct.
  //
  // The LOOKUP is untracked; the RENDERER is not. A cell renderer that reads
  // table state itself — `info.row.getIsSelected()`, `table.getState().x` —
  // must subscribe to exactly that, or it froze at its first value (the row
  // signal only moves on DATA edits, never on selection). Those reads are
  // value-gated atom subscriptions, so they fire only when the slice the cell
  // read actually changes. The one read the renderer makes on every cell —
  // `info.getValue()` / `renderValue()` — is untracked on the context we hand
  // it: the row signal already covers the value, and `getValue`'s memo reads
  // the table options, which change on every data sync.
  const bridge = _getRowSignalBridge(table)
  if (!bridge) {
    const cell = lookupCellByColumnId(table, rowId, columnId)
    return cell == null ? null : flexRender(cellTemplate(cell), cell.getContext())
  }
  const sig = bridge.rowSignal(rowId)
  const version = sig()
  // The row's `visibleCells` call just fetched exactly these cells; reuse them
  // while the row's version has not moved, instead of walking the row model and
  // the column map again for every cell of the row (measured ~640ns a cell).
  // The version moves whenever the row or the columns do (see `useTable`), which
  // forces a fresh lookup — so a cached cell is never a stale one.
  const entry = rowCellsCache.get(sig)
  const cached =
    entry !== undefined && entry.version === version
      ? (entry.byColumnId[columnId] as Cell<TFeatures, TData, unknown> | undefined)
      : undefined
  const found = untrack(() => {
    const cell = cached ?? lookupCellByColumnId(table, rowId, columnId)
    return cell == null ? undefined : { template: cellTemplate(cell), context: cellContext(cell) }
  })
  if (found !== undefined) return flexRender(found.template, found.context)
  // Nothing to follow yet: wait for the row to come.
  table.getRowModel()

  return null
}

/**
 * The template of a cell, chosen as TanStack's own `<FlexRender cell>` chooses it: a total in a group row has
 * `aggregatedCell`, a grouped column is empty in the rows of a group (its group row shows the value), and every other cell
 * has `cell`. The two questions exist only on a table with the features for them.
 */
function cellTemplate<TFeatures extends TableFeatures, TData extends RowData>(cell: Cell<TFeatures, TData, unknown>): unknown {
  const { getIsAggregated, getIsPlaceholder } = cell as { getIsAggregated?: () => boolean; getIsPlaceholder?: () => boolean }
  const def = cell.column.columnDef as { cell?: unknown; aggregatedCell?: unknown }
  if (getIsAggregated?.call(cell)) return def.aggregatedCell ?? def.cell

  return getIsPlaceholder?.call(cell) ? null : def.cell
}

/**
 * A row's visible cells by column id, as its last `visibleCells` call found
 * them, tagged with the row-signal version they were read at. Keyed by the row
 * signal (a `WeakMap`), so an entry is collected with the signal when the row
 * leaves the model — no eviction to manage.
 */
// The values are each table's own `Cell` type; one module-level map serves
// every table, so it stores `unknown` and the single read site narrows it back
// (the entry was written by `visibleCells` for this same table and row).
const rowCellsCache = new WeakMap<object, { version: number; byColumnId: Record<string, unknown> }>()

/**
 * Does this `getContext` return exactly table-core's core context (a plain
 * object with these six keys)? Decided once per `getContext` FUNCTION, from the
 * first context it produces: a feature that overrides it, or code that patches
 * it, is a different function and gets its own answer. Keyed weakly, so an
 * entry dies with its function.
 */
const CORE_CONTEXT_KEYS = ['table', 'column', 'row', 'cell', 'getValue', 'renderValue']
const coreContextShape = new WeakMap<object, boolean>()
function isCoreContext(context: object): boolean {
  const keys = Object.keys(context)
  return (
    Object.getPrototypeOf(context) === Object.prototype &&
    keys.length === CORE_CONTEXT_KEYS.length &&
    CORE_CONTEXT_KEYS.every((k) => keys.includes(k))
  )
}

/**
 * The context handed to a cell renderer, with `getValue` / `renderValue`
 * untracked (see `flexRenderCell`). For the core context shape it is built
 * directly — the same six keys `cell_getContext` produces — instead of
 * building table-core's context and then copying it: one object and two
 * closures per cell instead of two objects and four (measured ~2 ms less per
 * 6,000 cells). Any other shape takes `untrackedValueContext`.
 */
function cellContext<TFeatures extends TableFeatures, TData extends RowData>(
  cell: Cell<TFeatures, TData, unknown>,
): CellContext<TFeatures, TData, unknown> {
  const getContext = cell.getContext
  let core = coreContextShape.get(getContext)
  if (core === undefined) {
    const sample = cell.getContext()
    core = isCoreContext(sample)
    coreContextShape.set(getContext, core)
    if (!core) return untrackedValueContext(sample)
  } else if (!core) {
    return untrackedValueContext(cell.getContext())
  }
  return {
    table: (cell as unknown as { table: Table<TFeatures, TData> }).table,
    column: cell.column,
    row: cell.row,
    cell,
    getValue: () => untrack(() => cell.getValue()),
    renderValue: () => untrack(() => cell.renderValue()),
  } as CellContext<TFeatures, TData, unknown>
}

/** A cell context whose value readers do not subscribe (see `flexRenderCell`).
 *  Same prototype + own properties as the original; only `getValue` and
 *  `renderValue` (always present on a v9 cell context) are wrapped.
 *
 *  This runs once per cell per render, so its cost scales with the table.
 *  table-core builds the context as a plain object literal of data properties
 *  (`cell_getContext`), and for that shape a spread produces exactly the same
 *  object as copying descriptors — measured ~13x cheaper (0.2ms vs 2.9ms per
 *  6,000 cells). Any other prototype keeps the descriptor copy, which also
 *  preserves accessors. */
function untrackedValueContext<C extends { getValue: () => unknown; renderValue: () => unknown }>(
  context: C,
): C {
  const { getValue, renderValue } = context
  if (Object.getPrototypeOf(context) === Object.prototype) {
    return {
      ...context,
      getValue: () => untrack(() => getValue.call(context)),
      renderValue: () => untrack(() => renderValue.call(context)),
    }
  }
  const wrapped = Object.create(Object.getPrototypeOf(context) as object) as C
  Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(context))
  const define = (name: 'getValue' | 'renderValue', fn: () => unknown): void => {
    Object.defineProperty(wrapped, name, {
      value: () => untrack(() => fn.call(context)),
      configurable: true,
      enumerable: true,
      writable: true,
    })
  }
  define('getValue', getValue)
  define('renderValue', renderValue)
  return wrapped
}

/** The row's cell for `columnId`, looked up FRESH (the captured row goes stale
 *  the moment the model rebuilds). Uses table-core's memoized by-id map — O(1),
 *  and filtered to the SAME visible columns as `getVisibleCells` — when the
 *  columnVisibility feature is registered; else an O(C) scan. This replaces a
 *  per-cell `getVisibleCells().find(...)`, which was O(C²) per row (O(N·C²) on a
 *  full render). Returns `undefined` when the row or column is absent. */
/**
 * The row object for `rowId` in the CURRENT row model.
 *
 * `rowsById` is not always that object: table-core's sorted model passes the
 * PRE-sort `rowsById` through, while it clones any row whose sub-rows it
 * reorders. Looking such a row up by id returns the original, so a cell reading
 * `row.subRows` would show the unsorted order. A row without sub-rows is never
 * cloned, so the common case returns straight from `rowsById`; only rows with
 * sub-rows consult the model's own `flatRows`, indexed once per row model (a
 * WeakMap keyed by the model, so an index dies with its model).
 */
const flatRowIndex = new WeakMap<object, Map<string, unknown>>()
function liveRow<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
): Row<TFeatures, TData> | undefined {
  const model = table.getRowModel()
  const row = model.rowsById[rowId]
  if (row == null || !(row.subRows?.length > 0)) return row ?? undefined
  let index = flatRowIndex.get(model)
  if (index === undefined) {
    index = new Map()
    for (const r of model.flatRows) index.set(r.id, r)
    flatRowIndex.set(model, index)
  }
  return (index.get(rowId) as Row<TFeatures, TData> | undefined) ?? row
}

function lookupCellByColumnId<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
  columnId: string,
): Cell<TFeatures, TData, unknown> | undefined {
  const row = liveRow(table, rowId)
  if (row == null) return undefined
  const byId = (
    row as { getVisibleCellsByColumnId?: () => Record<string, Cell<TFeatures, TData, unknown>> }
  ).getVisibleCellsByColumnId
  if (typeof byId === 'function') return byId.call(row)[columnId]
  // Fallback for a table built from a minimal feature set (no columnVisibility).
  const withVisible = row as { getVisibleCells?: () => VisibleCells<TFeatures, TData> }
  const cells =
    typeof withVisible.getVisibleCells === 'function' ? withVisible.getVisibleCells() : row.getAllCells()
  return cells.find((c) => c.column.id === columnId)
}

/** The current visible cells of a row, looked up FRESH from the row model (the
 *  captured `row` object goes stale the moment the model rebuilds). Returns an
 *  empty array when the row is not in the current model. */
function lookupVisibleCells<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
): VisibleCells<TFeatures, TData> {
  const row = liveRow(table, rowId)
  if (row == null) return []
  const withVisible = row as { getVisibleCells?: () => VisibleCells<TFeatures, TData> }
  return typeof withVisible.getVisibleCells === 'function' ? withVisible.getVisibleCells() : row.getAllCells()
}

type VisibleCells<TFeatures extends TableFeatures, TData extends RowData> = Cell<
  TFeatures,
  TData,
  unknown
>[]

/** The column-GEOMETRY state slices — the only table state that can change a
 *  row's visible cell LIST without flowing through the `columns` option (which
 *  bumps the per-row signals). Read tracked
 *  so `visibleCells` re-runs on a real visibility/order/pinning/grouping
 *  change; each read is a no-op when the feature is not registered. These
 *  subscriptions stay QUIET on data edits because the adapter's derived atoms
 *  are value-gated (`Object.is` reference parity — see reactivity.ts). */
function trackColumnGeometry(table: object): void {
  const atoms = (table as { atoms?: Record<string, { get(): unknown } | undefined> }).atoms
  if (!atoms) return
  atoms['columnVisibility']?.get()
  atoms['columnOrder']?.get()
  atoms['columnPinning']?.get()
  atoms['grouping']?.get()
}

/**
 * Fine-grained visible-cells accessor for a row — the cells-LIST companion to
 * `flexRenderCell`.
 *
 * The naive inner loop `each={() => row.getVisibleCells()}` leaves a TRACKED
 * table-core read in every row's scope: `getVisibleCells`' memo deps read
 * `table.options` (through `getAllCells` → `getAllLeafColumns`), and the
 * options atom changes on EVERY options sync — data edits included. So a
 * single-cell edit re-ran every row's cells-list accessor (measured: 1000
 * re-runs at N=1000 where 1 is correct — the dominant cost of the whole
 * update). `visibleCells` subscribes fine-grained instead: the row's own
 * signal (covers its data + `columns`-option changes via the `useTable`
 * bridge) plus the column-geometry state slices (visibility, order, pinning,
 * grouping), and runs the actual lookup UNTRACKED against the CURRENT row
 * model — never a captured stale `row`.
 *
 * A table built directly with `constructTable` has no bridge; the lookup then
 * stays tracked (coarse but correct), mirroring `flexRenderCell`'s fallback.
 *
 * @example
 * <For each={() => table.getRowModel().rows} by={(r) => r.id}>
 *   {(row) => (
 *     <tr>
 *       <For each={() => visibleCells(table, row.id)} by={(c) => c.id}>
 *         {(cell) => <td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>}
 *       </For>
 *     </tr>
 *   )}
 * </For>
 */
export function visibleCells<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table<TFeatures, TData>,
  rowId: string,
): VisibleCells<TFeatures, TData> {
  const bridge = _getRowSignalBridge(table)
  if (!bridge) return lookupVisibleCells(table, rowId)
  const sig = bridge.rowSignal(rowId)
  const version = sig()
  trackColumnGeometry(table)
  return untrack(() => {
    const cells = lookupVisibleCells(table, rowId)
    // Hand the row's cells to `flexRenderCell`, keyed by the row's signal so the
    // entry dies with it when the row leaves the model.
    const byColumnId: Record<string, unknown> = Object.create(null)
    for (const c of cells) byColumnId[c.column.id] = c
    rowCellsCache.set(sig, { version, byColumnId })
    return cells
  })
}

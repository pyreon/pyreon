import type { Signal } from '@pyreon/reactivity'
import { effect, getCurrentScope, onScopeDispose, signal, untrack } from '@pyreon/reactivity'
import {
  constructTable,
  createCoreRowModel,
  type RowData,
  type Table,
  type TableFeatures,
  type TableOptions,
} from '@tanstack/table-core'
import { lastingRows } from './lasting-rows'
import { pyreonReactivity } from './reactivity'

/**
 * Table options as a FUNCTION, so signal reads inside (data, columns, state)
 * are tracked and re-sync the table when any of them changes.
 */
export type UseTableOptions<
  TFeatures extends TableFeatures,
  TData extends RowData,
> = () => TableOptions<TFeatures, TData>

/**
 * Fine-grained bridge for a `useTable` result, keyed by the returned `Table`.
 * `flexRenderCell` uses it to subscribe to ONLY the row's own signal instead of
 * the whole row-model atom, so a change of the data re-runs just the cells of
 * the rows that hold something else than before (`holdsTheSame`).
 *
 * v9's atoms are per-STATE-SLICE, not per-row, so this row-level layer is still
 * the adapter's own contribution — but it is far smaller than the v8 one,
 * because table STATE changes now notify natively (v8 had to diff whole
 * `TableState` objects by hand to tell a real change from a no-op re-emission).
 *
 * A `WeakMap` so the entry dies with the table — no manual cleanup.
 */
interface RowSignalBridge {
  /** Get-or-create this row's version signal. Call it to subscribe. */
  rowSignal(rowId: string): Signal<number>
}
const rowSignalRegistry = new WeakMap<object, RowSignalBridge>()

/** @internal — used by `flexRenderCell`. */
export function _getRowSignalBridge(table: object): RowSignalBridge | undefined {
  return rowSignalRegistry.get(table)
}

/**
 * Exported for unit test only — `index.ts` re-exports by NAME, so this does not
 * widen the package's public surface. Tested directly because it is pure and
 * its branches (absent list, missing `id`/`accessorKey`, non-string `header`)
 * are the shapes a real column list hits, but are awkward to drive through a
 * mounted table.
 *
 * A stable, structural key for a column list — the identity of each column and
 * the order they appear in. Used instead of an array-identity check so that an
 * inline `columns: [...]` literal (recreated on every options run) is not
 * mistaken for a real column change.
 *
 * It covers everything that decides what a cell RENDERS: group columns'
 * children (recursively — a change nested in a group used to be invisible),
 * and the `cell` / `header` / `footer` renderers. A renderer is keyed by its
 * SOURCE TEXT rather than its identity: an inline arrow is a new function on
 * every options run, so identity would report "changed" on every data edit —
 * the exact coarse invalidation this signature exists to avoid — while a
 * genuinely different renderer (a swap through a signal) has different source.
 * A renderer whose source is identical but whose CAPTURED values differ is not
 * distinguished; a renderer's own signal reads are tracked by `flexRenderCell`
 * instead.
 */
export function columnSignature(columns: readonly unknown[] | undefined): string {
  if (!columns) return ''
  let out = ''
  for (const column of columns) {
    const c = column as {
      id?: string
      accessorKey?: string | number
      header?: unknown
      cell?: unknown
      footer?: unknown
      columns?: readonly unknown[]
    }
    out += `${c.id ?? ''}\u0000${String(c.accessorKey ?? '')}\u0000${renderKey(c.header)}\u0000${renderKey(c.cell)}\u0000${renderKey(c.footer)}\u0000`
    if (Array.isArray(c.columns)) out += `\u0002${columnSignature(c.columns)}\u0003`
  }
  return out
}

/** Key for a header/cell/footer template: strings verbatim, functions by source. */
function renderKey(template: unknown): string {
  if (typeof template === 'string') return template
  if (typeof template === 'function') return `\u0004${Function.prototype.toString.call(template)}`
  return ''
}

/** The parts of a row that a renderer reads without following anything. */
interface HeldRow {
  readonly id: string
  readonly original: unknown
  readonly depth: number
  readonly parentId?: string | undefined
  readonly subRows: readonly HeldRow[]
  /** A group has the rows it was made of. */
  readonly leafRows?: readonly HeldRow[] | undefined
  /** What a filter function has noted about the row. */
  readonly columnFiltersMeta?: Readonly<Record<string, unknown>> | undefined
}

/** A row as it was at one moment: table-core writes to its rows when it groups and filters. */
interface ShownRow extends Omit<HeldRow, 'id'> {
  row: HeldRow
  place: number
}

function holdsTheSame(was: ShownRow, now: ShownRow): boolean {
  return (
    was.original === now.original &&
    was.depth === now.depth &&
    was.parentId === now.parentId &&
    sameRows(was.subRows, now.subRows) &&
    sameRows(was.leafRows, now.leafRows) &&
    sameNotes(was.columnFiltersMeta, now.columnFiltersMeta)
  )
}

function sameRows(was: readonly HeldRow[] = [], now: readonly HeldRow[] = []): boolean {
  return was === now || (was.length === now.length && was.every((row, i) => sameRow(row, now[i]!)))
}

/** A row stays the same object while its data does (`lasting-rows.ts`). Only one that table-core builds itself has to be looked into. */
function sameRow(was: HeldRow, now: HeldRow): boolean {
  return (
    was === now ||
    (was.id === now.id && was.original === now.original && sameRows(was.subRows, now.subRows) && sameRows(was.leafRows, now.leafRows))
  )
}

function sameNotes(was: Readonly<Record<string, unknown>> = {}, now: Readonly<Record<string, unknown>> = {}): boolean {
  for (const id in now) if (!Object.is(was[id], now[id])) return false
  for (const id in was) if (!(id in now)) return false

  return true
}

/**
 * Create a reactive TanStack Table v9 instance.
 *
 * Options are passed as a function so reactive signals (data, columns, state)
 * can be read inside; the table re-syncs automatically when any change.
 *
 * The returned `Table` is a STABLE instance whose state lives in Pyreon signals
 * (via the v9 `coreReactivityFeature` bindings), so reading it inside any
 * reactive scope — a JSX accessor, an `effect`, a `computed` — subscribes
 * natively. There is no `Computed<Table>` wrapper and no `table()` call: the
 * v8 adapter needed those only because v8 had no reactivity seam.
 *
 * @example
 * const data = signal([{ name: 'Alice' }])
 * const features = tableFeatures({
 *   rowSortingFeature,
 *   sortedRowModel: createSortedRowModel(),
 * })
 * const table = useTable(() => ({
 *   features,
 *   data: data(),
 *   columns: [{ accessorKey: 'name', header: 'Name' }],
 * }))
 * // In a template: {() => table.getRowModel().rows.length}
 */
export function useTable<TFeatures extends TableFeatures, TData extends RowData>(
  options: UseTableOptions<TFeatures, TData>,
): Table<TFeatures, TData> {
  const initial = untrack(options)
  const lasting = lastingRows()

  // Pyreon's bindings go in FIRST so a caller can still override
  // `coreReactivityFeature` deliberately — the convention the official React
  // adapter uses. The lasting rows go in LAST: they wrap what the other
  // features put on a row.
  const table = constructTable<TFeatures, TData>({
    ...initial,
    features: {
      coreReactivityFeature: pyreonReactivity(),
      ...initial.features,
      coreRowModel: lasting.coreRowModel(initial.features.coreRowModel ?? createCoreRowModel<TFeatures, TData>()),
      pyreonLastingRows: lasting.feature,
    },
  })

  // ── Fine-grained per-row invalidation ──────────────────────────────────────
  const rowVersions = new Map<string, Signal<number>>()
  // What each row in the model held when its cells were last asked to follow it.
  let shown: Map<string, ShownRow> | undefined

  const getRowSignal = (rowId: string): Signal<number> => {
    let s = rowVersions.get(rowId)
    if (s === undefined) {
      s = signal(0)
      rowVersions.set(rowId, s)
    }
    return s
  }
  rowSignalRegistry.set(table, { rowSignal: getRowSignal })

  // Sync user options into the table whenever a tracked signal inside
  // `options()` changes.
  const sync = effect(() => {
    const userOptions = options()
    // `setOptions((prev) => …)` READS the options atom. Reading it inside this
    // tracked scope would subscribe the effect to the very atom it is about to
    // write — a self-retriggering loop (empirically: unbounded re-runs). So the
    // write is untracked; the tracked part is `options()` above.
    untrack(() => {
      table.setOptions((prev) => ({ ...prev, ...userOptions }))
    })
  })

  // Maintain per-row signals from the live row model.
  //
  // `flexRenderCell` subscribes ONLY to a row's own signal, so this effect owns
  // every invalidation decision: a row's cells are rendered again when what the
  // row holds has changed (`holdsTheSame`), or when the columns have. Rows that
  // come, go or move leave the cells of the others alone.
  //
  // Everything else a renderer can read, it follows itself, because its reads
  // are tracked: the state of the table (selection, visibility, the filter), an
  // option, the number of rows, the place of its row. Tracking state here
  // instead makes a data edit's auto-resets re-fire this effect and cascade into
  // repeated bump-alls (measured: 30 cell re-runs where 2 are correct).
  let prevColumns: string | undefined
  const rowSync = effect(() => {
    const rows = lasting.quietly(() => table.getRowModel().rows) as unknown as readonly HeldRow[]
    // Columns are compared by STRUCTURAL SIGNATURE, not by array identity.
    // Identity churns on every sync for the (very common) case of an inline
    // `columns: [...]` literal inside the options function — comparing
    // references there reports "columns changed" on every data edit and
    // coarse-invalidates the whole table, destroying fine-grained updates.
    //
    // `groupedColumnMode` is part of the signature because it changes the LEAF
    // COLUMN list (`getAllLeafColumns` reads it) without touching `columns` or
    // the row ids — the one options-level input to a row's visible cell list
    // that neither the row model nor the column signature would otherwise
    // cover (`visibleCells` subscribes to the per-row signal, so this bump is
    // what keeps its cell lists honest on that change).
    const columns =
      columnSignature(table.options.columns) +
      `\u0001${String((table.options as { groupedColumnMode?: unknown }).groupedColumnMode ?? '')}`

    const before = shown
    const next = new Map<string, ShownRow>()
    let placesChanged = before?.size !== rows.length
    let place = 0
    for (const row of rows) {
      placesChanged ||= before?.get(row.id)?.place !== place
      next.set(row.id, {
        row,
        place: place++,
        original: row.original,
        depth: row.depth,
        parentId: row.parentId,
        subRows: row.subRows,
        leafRows: row.leafRows,
        columnFiltersMeta: row.columnFiltersMeta,
      })
    }
    const columnsChanged = columns !== prevColumns
    shown = next
    prevColumns = columns
    if (before === undefined) return

    untrack(() => {
      for (const [id, version] of rowVersions) {
        const now = next.get(id)
        if (now === undefined) {
          // No longer rendered: its signal goes (Class-C leak safety).
          if (placesChanged) rowVersions.delete(id)
          // Never was: somebody shows the row of a closed group or of another page.
          else if (columnsChanged) version.update((n) => n + 1)
          continue
        }
        // A row that comes is rendered with what it holds now.
        const was = before.get(id)
        if (was === undefined) continue
        if (
          columnsChanged ||
          !holdsTheSame(was, now) ||
          // A group, and a parent whose rows were sorted, is a new object each
          // time table-core builds the model. Its cells get the new one when rows
          // moved, because the old one no longer knows its place.
          (placesChanged && was.row !== now.row)
        ) {
          version.update((n) => n + 1)
        }
      }
      lasting.settle()
    })
  })

  // Tear down with the OWNING scope (a component, or any EffectScope). This is
  // scope-based rather than `onUnmount` so `useTable` also works in a store or
  // module — `onUnmount` outside component setup only warns and registers
  // nothing. The two effects above are owned by the same scope already; this
  // adds the per-row signals and the adapter's own reactivity teardown.
  if (getCurrentScope() !== null) {
    onScopeDispose(() => {
      sync.dispose()
      rowSync.dispose()
      rowVersions.clear()
      table._reactivity.unmount?.()
    })
  }

  return table
}

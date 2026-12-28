import { batch, type Signal, untrack } from '@pyreon/reactivity'
import type { Atom } from '@tanstack/store'
import {
  type ColumnFiltersState,
  functionalUpdate,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
  stateSlicesEqual as same,
} from '@tanstack/table-core'
import { readonlyAtom } from './reactivity'

/**
 * A writable signal the table shares with the rest of the page. A URL cell and
 * a storage signal can also be removed: then they have their default again.
 */
type Cell<T> = Signal<T> & { remove?(): void }

/** The parts of a table's state, each in the table's own shape or in the shape an address has. */
export interface ControlledCells {
  /** The sorting, or its text: `'-date,name'` is date descending, then name. */
  sorting?: Cell<SortingState> | Cell<string>
  /** The pagination, or the page number (from 1) and the page size. */
  pagination?: Cell<PaginationState> | { page: Cell<number>; size: number | Cell<number> }
  /** The column filters, or one cell per column. `undefined`, `null`, `''` and `[]` filter nothing. */
  columnFilters?: Cell<ColumnFiltersState> | Readonly<Record<string, Cell<never> | Cell<unknown>>>
  /** The text of the table-wide filter. */
  globalFilter?: Cell<string>
  /** The selection, or the ids of the selected rows. */
  rowSelection?: Cell<RowSelectionState> | Cell<string[]>
}

interface Slices {
  sorting: SortingState
  pagination: PaginationState
  columnFilters: ColumnFiltersState
  globalFilter: string
  rowSelection: RowSelectionState
}

/** Spread into the options of `useTable`. */
export interface ControlledOptions<K extends keyof Slices> {
  readonly atoms: { [Slice in K]: Atom<Slices[Slice]> }
  /**
   * With `pagination`: new data keeps the page, or a shared link to page 3
   * would open on page 1 once its rows arrive. A cell that filters or sorts
   * resets the page itself (`resets: 'page'` of a URL cell).
   */
  readonly autoResetPageIndex?: false
  /**
   * With `sorting` as text: a click on a header turns the direction and never
   * takes the sorting away. Taken away it is the cell's default again, so with
   * the default `'-date'` a click on that column would change nothing. Spread
   * `enableSortingRemoval: true` after it when the default is no sorting.
   */
  readonly enableSortingRemoval?: false
}

/** One slice of table state, read from cells and written to them. */
function slice<T>(read: () => T, write: (value: T) => void): Atom<T> {
  const source = readonlyAtom(read, { compare: same, debugName: 'controlled' })

  return {
    ...source,
    set: ((next: T | ((prev: T) => T)) => {
      const prev = untrack(source.get)
      const value = functionalUpdate(next, prev)
      // An equal selection is a new object each time.
      if (!same(prev, value)) batch(() => write(value))
    }) as Atom<T>['set'],
  }
}

const isCell = (value: object): value is Cell<unknown> => typeof value === 'function'

const isEmpty = (value: unknown): boolean => value == null || value === '' || (Array.isArray(value) && value.length === 0)

/** Write `value`; an empty one is the cell's default, if it has one, else empty in the cell's own type. */
function put(cell: Cell<unknown>, value: unknown): void {
  const now = cell.peek()
  if (!isEmpty(value)) cell.set(value)
  else if (!isEmpty(now)) {
    if (cell.remove) cell.remove()
    else cell.set(typeof now === 'string' ? '' : Array.isArray(now) ? [] : undefined)
  }
}

const isText = (cell: { peek(): unknown }): boolean => typeof cell.peek() === 'string'

function sortingSlice(cell: Cell<unknown>): Atom<SortingState> {
  // Decided once: an empty list and an empty text stay what they are.
  if (!isText(cell)) return slice(cell as Cell<SortingState>, (value) => cell.set(value))

  return slice(
    () =>
      (cell() as string)
        .split(',')
        .filter((part) => part !== '' && part !== '-')
        .map((part) => (part.startsWith('-') ? { id: part.slice(1), desc: true } : { id: part, desc: false })),
    (value) => put(cell, value.map(({ id, desc }) => (desc ? `-${id}` : id)).join()),
  )
}

function paginationSlice(cells: NonNullable<ControlledCells['pagination']>): Atom<PaginationState> {
  if (isCell(cells)) return slice(cells as Cell<PaginationState>, (value) => (cells as Cell<PaginationState>).set(value))
  const { page, size } = cells
  const pageSize = (): number => (typeof size === 'number' ? size : size())

  return slice(
    // The page can come from an address: `?page=-3` is the first one.
    () => ({ pageIndex: Math.max(1, Math.trunc(page())) - 1, pageSize: pageSize() }),
    (value) => {
      if (value.pageSize !== untrack(pageSize)) {
        if (typeof size !== 'number') size.set(value.pageSize)
        else if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] table: the page size stays ${size}, because \`controlled()\` was given a number. Pass a signal as \`size\` to let the table change it.`,
          )
        }
      }
      page.set(value.pageIndex + 1)
    },
  )
}

function filtersSlice(cells: NonNullable<ControlledCells['columnFilters']>): Atom<ColumnFiltersState> {
  if (isCell(cells)) return slice(cells as Cell<ColumnFiltersState>, (value) => cells.set(value))
  const entries = Object.entries(cells) as [id: string, cell: Cell<unknown>][]

  return slice(
    () => entries.map(([id, cell]) => ({ id, value: cell() })).filter(({ value }) => !isEmpty(value)),
    (filters) => {
      for (const [id, cell] of entries) put(cell, filters.find((filter) => filter.id === id)?.value)
      if (process.env.NODE_ENV !== 'production') {
        const lost = filters.find((filter) => !(filter.id in cells))
        if (lost) {
          console.warn(
            `[Pyreon] table: a filter on "${lost.id}" was dropped, because \`controlled({ columnFilters })\` has no cell for that column. Add one, or set \`enableColumnFilter: false\` on the column.`,
          )
        }
      }
    },
  )
}

function selectionSlice(cell: Cell<unknown>): Atom<RowSelectionState> {
  if (!Array.isArray(cell.peek())) return slice(cell as Cell<RowSelectionState>, (value) => cell.set(value))

  return slice(
    () => Object.fromEntries((cell() as string[]).map((id) => [id, true as const])),
    (value) => put(cell, Object.keys(value)),
  )
}

/**
 * Let cells of the page own parts of the table's state: a click on a column
 * header writes the cell, and a write to the cell sorts the table. The same
 * cells can feed a form, a query and the address bar.
 *
 * @example
 * const { q, sort, page } = useUrlState(search, { resets: 'page' })
 * const state = controlled({ sorting: sort, pagination: { page, size: 20 }, globalFilter: q })
 * const table = useTable(() => ({ ...state, features, columns, data: data() }))
 */
export function controlled<C extends ControlledCells>(cells: C): ControlledOptions<keyof C & keyof Slices> {
  const { sorting, pagination, columnFilters, globalFilter, rowSelection } = cells
  const slices = {
    sorting: sorting && sortingSlice(sorting as Cell<unknown>),
    pagination: pagination && paginationSlice(pagination),
    columnFilters: columnFilters && filtersSlice(columnFilters),
    globalFilter: globalFilter && slice(globalFilter, (value) => put(globalFilter as Cell<unknown>, value)),
    rowSelection: rowSelection && selectionSlice(rowSelection as Cell<unknown>),
  }
  const atoms = {}
  for (const [key, atom] of Object.entries(slices)) {
    // table-core puts a copy of every atom it is given in its place and keeps
    // the two in step. The table has to read the cell itself: when a cell does
    // not take a value, the copy would hold what the cell refused.
    if (atom) Object.defineProperty(atoms, key, { enumerable: true, get: () => atom, set: () => {} })
  }

  return {
    atoms: atoms as { [K in keyof C & keyof Slices]: Atom<Slices[K]> },
    ...(pagination ? { autoResetPageIndex: false as const } : {}),
    ...(sorting && isText(sorting) ? { enableSortingRemoval: false as const } : {}),
  }
}

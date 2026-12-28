import { signal, untrack } from '@pyreon/reactivity'
import type { Row, RowData, RowModel, Table, TableFeature, TableFeatures } from '@tanstack/table-core'

type CoreRowModel<F extends TableFeatures, D extends RowData> = (table: Table<F, D>) => () => RowModel<F, D>

/** What `useTable` puts into the features of its table, so that rows and headers last as long as what they show. */
export interface LastingRows {
  feature: TableFeature
  /** `factory`, but a row whose data is the same object as before is the same `Row`. */
  coreRowModel<F extends TableFeatures, D extends RowData>(factory: CoreRowModel<F, D>): CoreRowModel<F, D>
  /** Run what reads `row.index` for table-core itself and shows it to nobody. */
  quietly<R>(read: () => R): R
  /** After the rows were read: wake whoever shows the `index` of a row that has a new one. */
  settle(): void
}

/**
 * Table-core makes every `Row` anew when the data is a new array, and that is what each change of immutable data is. A
 * cell that was rendered with the old `Row` then holds an object that is no longer part of the table: `getDisplayIndex()`
 * is -1 for it, and its `index` is the old one. So all cells had to be rendered again whenever a row came or went, and
 * with them went the focus and the text of every input in the table.
 *
 * Here a `Row` stays while its data (`original`) and the rows below it do. The one thing in it that can change then is its
 * place, so `index` is a tracked read: a cell that shows it follows it, and no other cell has to.
 */
export function lastingRows(): LastingRows {
  // One signal for the places of all rows: when a row comes or goes, most of them change at once.
  const places = signal(0)
  let moved = false
  let quiet = 0

  const quietly = <R>(read: () => R): R => {
    quiet++
    try {
      return read()
    } finally {
      quiet--
    }
  }

  const feature: TableFeature = {
    assignRowPrototype(prototype) {
      Object.defineProperty(prototype, 'index', {
        configurable: true,
        get(this: { _index: number }) {
          if (quiet === 0) places()

          return this._index
        },
        set(this: { _index: number }, index: number) {
          this._index = index
        },
      })
      // These pass the index to a function of the column. What they return is compared when a row moves (`sameValues`).
      for (const name of ['getValue', 'getUniqueValues', 'getGroupingValue']) {
        const read = prototype[name] as ((columnId: string) => unknown) | undefined
        if (read === undefined) continue
        // Written out: a sort calls it for every comparison.
        prototype[name] = function (this: unknown, columnId: string) {
          quiet++
          try {
            return read.call(this, columnId)
          } finally {
            quiet--
          }
        }
      }
      const displayIndex = prototype['getDisplayIndex'] as () => number
      prototype['getDisplayIndex'] = function (this: ShownRow) {
        const index = displayIndex.call(this)

        return index === -1 ? placeOfItsId(this) : index
      }
    },
    assignHeaderPrototype: readContextOnce,
  }

  const coreRowModel = <F extends TableFeatures, D extends RowData>(factory: CoreRowModel<F, D>): CoreRowModel<F, D> => {
    return (table) => {
      const read = factory(table)
      let model: RowModel<F, D> | undefined

      return () => {
        const next = read()
        if (next !== model) {
          if (model !== undefined) keep(table, model.rowsById, next)
          model = next
        }

        return next
      }
    }
  }

  function keep<F extends TableFeatures, D extends RowData>(
    table: Table<F, D>,
    before: Record<string, Row<F, D>>,
    { rows: roots, flatRows, rowsById }: RowModel<F, D>,
  ): void {
    let at = 0
    const own = roots.length > 0 ? ownParts(roots[0]!) : []
    const walk = (rows: Row<F, D>[]): void => {
      for (let i = 0; i < rows.length; i++) {
        const made = rows[i]!
        // `flatRows` has a row, then the rows below it.
        const flat = at++
        if (made.subRows.length > 0) walk(made.subRows)
        const old = before[made.id]
        if (old === undefined || old.original !== made.original || flatRows[flat] !== made) continue
        // Taken already: two rows have the same id.
        if (rowsById[made.id] === old) continue
        if (!sameRowsBelow(old.subRows, made.subRows)) continue
        noteValues(old)
        if (old.index !== made.index) {
          if (!sameValues(table, given.get(old), made)) continue
          moved = true
        }
        renew(old, made, own)
        rows[i] = flatRows[flat] = rowsById[made.id] = old
      }
    }
    quietly(() => walk(roots))
  }

  return {
    feature,
    coreRowModel,
    quietly,
    settle() {
      if (!moved) return
      moved = false
      places.update((n) => n + 1)
    },
  }
}

/**
 * The context of a header is the header, its column and the table: always the same three. Table-core makes it anew for new
 * `columns`, and following them rendered the header again, with the renderer it had before.
 */
function readContextOnce(prototype: Record<string, unknown>): void {
  const getContext = prototype['getContext'] as () => unknown
  prototype['getContext'] = function (this: unknown) {
    return untrack(() => getContext.call(this))
  }
}

/** A row with other rows below it is another object: so whoever shows them, from any height, sees that they are others. */
function sameRowsBelow(was: readonly object[], now: readonly object[]): boolean {
  return was.length === now.length && was.every((row, i) => row === now[i])
}

interface ShownRow {
  id: string
  table: Table<TableFeatures, RowData>
  /** Where the row was when it was last in the table. */
  _displayIndexCache: number
}

/**
 * A group, and a parent whose rows were sorted, is a new object in each model. A cell that was not rendered since has the one
 * before, which is in no list any more: its place is that of the row with the same id.
 */
function placeOfItsId({ id, table, _displayIndexCache: last }: ShownRow): number {
  const rows = table.getRowsInDisplayOrder()

  return rows[last]?.id === id ? last : rows.findIndex((row) => row.id === id)
}

/** The values that a kept row has given so far, by column. */
const given = new WeakMap<object, Record<string, unknown>>()

/** Called before the caches of the row are emptied, so none of its values is missed. Most rows were not asked since the last time. */
function noteValues(row: { _valuesCache: Record<string, unknown> }): void {
  const asked = row._valuesCache
  for (const _ in asked) {
    const values = given.get(row)
    if (values === undefined) given.set(row, asked)
    else Object.assign(values, asked)

    return
  }
}

/**
 * Does the row give the same values in its new place? A column may make its value of the index. An accessor that builds an
 * object (`(p) => new Date(p.born)`) gives another one each time: such a value counts as new if the accessor takes the index.
 */
function sameValues<F extends TableFeatures, D extends RowData>(table: Table<F, D>, values: Record<string, unknown> | undefined, made: Row<F, D>): boolean {
  const columns = table.getAllFlatColumnsById()
  for (const id in values) {
    const column = columns[id]
    if (column === undefined) continue
    const value: unknown = made.getValue(id)
    if (Object.is(values[id], value)) continue
    if (typeof value !== 'object' || value === null || column.accessorFn!.length > 1) return false
  }

  return true
}

/**
 * What table-core puts into a row, without the parts that are bound to the object they were made for, and still right for it.
 * It makes every row of a model the same way, so one row tells for all.
 */
function ownParts(row: object): string[] {
  return Object.keys(row).filter((key) => key !== '_cellsCache' && !key.startsWith('_memo_'))
}

/** The kept row takes over what table-core has put into the new one: its place, its rows and empty caches. */
function renew(old: object, made: object, own: readonly string[]): void {
  const [to, from] = [old as Record<string, unknown>, made as Record<string, unknown>]
  // For every row of the table at each change of the data. Written like this it takes half the time of `Reflect.set`, or less.
  for (const part of own) to[part] = from[part]
}

// After any change a table shows what a new table with the same data and state shows. `useTable` keeps rows and cells over
// changes, so each thing that a cell can ask its row has a column of its own here: one that follows the change for another
// reason would hide one that does not.
import { For, type VNodeChild } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'
import { type ColumnDef, flexRenderCell, type Row, type TableOptions, useTable, visibleCells } from '../index'
import { type AllFeatures, allFeatures } from './fixtures'

interface Item {
  id: string
  name: string
  age: number
  dept: string
  children?: Item[]
}

type Options = TableOptions<AllFeatures, Item>
type ItemRow = Row<AllFeatures, Item>

const asks: Record<string, (row: ItemRow) => unknown> = {
  index: (row) => row.index,
  displayIndex: (row) => row.getDisplayIndex(),
  depth: (row) => row.depth,
  below: (row) => row.subRows.map((r) => `${r.id}:${r.index}:${r.original.age}`).join(),
  leaves: (row) => row.getLeafRows().map((r) => `${r.id}:${r.original.age}`).join(),
  parent: (row) => row.getParentRow()?.original.name,
  selected: (row) => `${row.getIsSelected()} ${row.getIsSomeSelected()} ${row.getIsAllSubRowsSelected()}`,
  expanded: (row) => `${row.getIsExpanded()} ${row.getCanExpand()}`,
  another: (row) => row.getValue('numbered'),
}

const columns: ColumnDef<AllFeatures, Item>[] = [
  { accessorKey: 'name' },
  { accessorKey: 'dept' },
  { accessorKey: 'age', aggregationFn: 'sum' },
  { id: 'numbered', accessorFn: (item, i) => `${i}. ${item.name}`, cell: (info) => String(info.getValue()) },
  { id: 'object', accessorFn: (item) => ({ name: item.name }), cell: (info) => String(info.getValue<{ name: string } | undefined>()?.name) },
  { id: 'count', cell: (info) => String(info.table.getRowModel().rows.length) },
  ...Object.entries(asks).map(([id, ask]): ColumnDef<AllFeatures, Item> => ({ id, cell: (info) => String(ask(info.row)) })),
]

function show(options: () => Options) {
  const host = document.createElement('div')
  const App = () => {
    const table = useTable<AllFeatures, Item>(options)

    return (
      <For each={() => table.getRowModel().rows} by={(row) => row.id}>
        {(row) => (
          <p id={row.id}>
            <For each={() => visibleCells(table, row.id)} by={(cell) => cell.id}>
              {(cell) => <i class={cell.column.id}>{() => flexRenderCell(table, row.id, cell.column.id) as VNodeChild}</i>}
            </For>
          </p>
        )}
      </For>
    )
  }
  const end = mount(<App />, host)

  return {
    end,
    lines: () => [...host.querySelectorAll('p')].map((p) => `${p.id} ${[...p.children].map((i) => `${i.className}=${i.textContent}`).join(' | ')}`),
  }
}

/** Numbers from 0 to 1 that are the same for the same seed. */
function numbers(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 48271) % 2147483647
    return state / 2147483647
  }
}

/** `nested`: the rows below a row are in its data. `lookup`: they come from elsewhere, so the data of the row stays the same. */
type Tree = 'flat' | 'nested' | 'lookup'

function world(seed: number, tree: Tree, withId: boolean) {
  const next = numbers(seed)
  const int = (n: number): number => Math.floor(next() * n)
  const pick = <T,>(from: readonly T[]): T => from[int(from.length)]!
  let made = 0
  const item = (): Item => ({ id: `i${made++}`, name: `n${int(9)}`, age: int(9), dept: pick(['x', 'y']) })
  const data = signal([item(), item(), item(), item()])
  const below = signal<Record<string, Item[]>>({})
  const state = signal<NonNullable<Options['state']>>({ sorting: [], grouping: [], expanded: {}, rowSelection: {}, globalFilter: '', pagination: { pageIndex: 0, pageSize: 50 } })
  const childrenOf = (of: Item): Item[] | undefined => (tree === 'nested' ? of.children : below()[of.id])
  const options = (): Options => {
    const rows = below()

    return {
      features: allFeatures,
      columns,
      state: { ...state() },
      data: tree === 'lookup' ? [...data()] : data(),
      ...(withId ? { getRowId: (of: Item) => of.id } : {}),
      ...(tree === 'flat' ? {} : { getSubRows: (of: Item) => (tree === 'nested' ? of.children : rows[of.id]) }),
    }
  }
  const every = (items: Item[]): Item[] => items.flatMap((of) => [of, ...every(childrenOf(of) ?? [])])
  const edited = (items: Item[], id: string, edit: (of: Item) => Item): Item[] =>
    items.map((of) => {
      if (of.id === id) return edit(of)
      const children = of.children && edited(of.children, id, edit)

      return children?.some((child, i) => child !== of.children![i]) ? { ...of, children } : of
    })
  const setChildren = (of: Item, children: Item[]): void => {
    if (tree === 'nested') data.set(edited(data(), of.id, (item) => ({ ...item, children })))
    else below.set({ ...below(), [of.id]: children })
  }
  const setState = (patch: NonNullable<Options['state']>): void => state.set({ ...state(), ...patch })
  const someId = (): string => (withId ? pick(every(data())).id : pick(['0', '1', '2', '0.0', '1.0', '0.0.0']))
  const changes: Record<string, () => void> = {
    add: () => data.set(data().toSpliced(int(data().length + 1), 0, item())),
    remove: () => data.set(data().toSpliced(int(data().length), data().length > 1 ? 1 : 0)),
    move: () => data.set([...data().slice(1), data()[0]!]),
    same: () => data.set([...data()]),
    edit: () => {
      const { id } = pick(every(data()))
      const edit = (of: Item): Item => ({ ...of, name: `e${int(9)}`, age: int(9) })
      batch(() => {
        data.set(edited(data(), id, edit))
        below.set(Object.fromEntries(Object.entries(below()).map(([key, items]) => [key, edited(items, id, edit)])))
      })
    },
    sort: () => setState({ sorting: pick([[], [{ id: 'age', desc: false }], [{ id: 'name', desc: true }]]) }),
    filter: () => setState({ globalFilter: pick(['', '1', 'e', 'n']) }),
    page: () => setState({ pagination: pick([{ pageIndex: 0, pageSize: 50 }, { pageIndex: 0, pageSize: 2 }, { pageIndex: 1, pageSize: 2 }]) }),
    group: () => setState({ grouping: pick([[], ['dept'], ['dept', 'age']]) }),
    expand: () => setState({ expanded: pick([true as const, {}, { [someId()]: true }]) }),
    select: () => setState({ rowSelection: { [someId()]: true } }),
  }
  if (tree !== 'flat') {
    changes['addBelow'] = () => {
      const of = pick(every(data()))
      setChildren(of, [item(), ...(childrenOf(of) ?? [])])
    }
    changes['removeBelow'] = () => {
      const parents = every(data()).filter((of) => childrenOf(of)?.length)
      if (parents.length > 0) setChildren(parents[0]!, childrenOf(parents[0]!)!.slice(1))
    }
  }

  return {
    options,
    change(): string {
      const name = pick(Object.keys(changes))
      changes[name]!()

      return name
    },
  }
}

describe('a table that lives through changes shows what a new one shows', () => {
  for (const tree of ['flat', 'nested', 'lookup'] as const) {
    for (const withId of [true, false]) {
      it(`${tree} rows, ${withId ? 'getRowId' : 'the position as id'}`, async () => {
        for (let seed = 1; seed <= 20; seed++) {
          const { options, change } = world(seed * 7919, tree, withId)
          const table = show(options)
          const done: string[] = []
          for (let i = 0; i < 12; i++) {
            done.push(change())
            const fresh = show(options)
            expect(table.lines(), `seed ${seed}: ${done.join(', ')}`).toEqual(fresh.lines())
            fresh.end()
          }
          table.end()
          // Table-core resets the page and the like in a microtask, which holds the table until then.
          await Promise.resolve()
        }
      })
    }
  }
})

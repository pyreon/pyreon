// What stays on the page when data arrives: the elements of a header while its column is the same, and the elements of a
// cell while its row and its column are the same. An element that is built again loses the focus and what was typed into it.
// (`stays-in-place.browser.test.tsx` has the focus itself, with the real compiler, in Chromium.)
import { For, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import {
  aggregationFn_sum,
  type ColumnDef,
  columnGroupingFeature,
  createCoreRowModel,
  createExpandedRowModel,
  createGroupedRowModel,
  type ExpandedState,
  flexRender,
  flexRenderCell,
  type GroupingState,
  rowAggregationFeature,
  rowExpandingFeature,
  tableFeatures,
  type TableOptions,
  useTable,
  visibleCells,
} from '../index'
import { type AllFeatures, allFeatures } from './fixtures'

interface Person {
  id: string
  name: string
  age: number
  children?: Person[]
}

type Column = ColumnDef<AllFeatures, Person>

const person = (id: string, age = 30): Person => ({ id, name: `name ${id}`, age })
const getRowId = (p: Person): string => p.id
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function show(options: () => Omit<TableOptions<AllFeatures, Person>, 'features'> & { features?: AllFeatures }) {
  const host = document.createElement('div')
  document.body.append(host)
  let table!: ReturnType<typeof useTable<AllFeatures, Person>>
  const App = () => {
    table = useTable<AllFeatures, Person>(() => ({
      features: allFeatures,
      getRowId,
      initialState: { pagination: { pageIndex: 0, pageSize: 2000 } },
      ...options(),
    }))

    return (
      <table>
        <thead>
          <tr>
            <For each={() => table.getFlatHeaders()} by={(header) => header.id}>
              {(header) => <th id={header.id}>{() => flexRender(header.column.columnDef.header, header.getContext())}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={() => table.getRowModel().rows} by={(row) => row.id}>
            {(row) => (
              <tr id={row.id}>
                <For each={() => visibleCells(table, row.id)} by={(cell) => cell.id}>
                  {(cell) => <td class={cell.column.id}>{() => flexRenderCell(table, row.id, cell.column.id) as VNodeChild}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    )
  }
  const unmount = mount(<App />, host)
  cleanups.push(() => {
    unmount()
    host.remove()
  })
  const at = (id: string, column: string) => host.querySelector(`[id="${id}"] .${column}`)

  return {
    table,
    host,
    rows: () => [...host.querySelectorAll('tbody tr')].map((tr) => tr.id),
    text: (id: string, column: string) => at(id, column)?.textContent,
    input: (id: string, column = 'name') => at(id, column)?.querySelector('input') ?? null,
    head: (id: string) => host.querySelector(`th[id="${id}"] input`),
  }
}

/** Counts how often the cells of a column are rendered, by row. */
function counted(render: (info: Parameters<Extract<Column['cell'], (...a: never[]) => unknown>>[0]) => unknown) {
  const runs: string[] = []

  return {
    runs,
    cell: ((info) => {
      runs.push(info.row.id)
      return render(info)
    }) as Extract<Column['cell'], (...a: never[]) => unknown>,
  }
}

const nameInput: Column = { accessorKey: 'name', cell: (info) => <input value={info.getValue() as string} /> }

describe('a header', () => {
  const cases: [string, () => () => Column[]][] = [
    [
      'the same columns',
      () => {
        const columns: Column[] = [{ accessorKey: 'name', header: () => <input /> }]
        return () => columns
      },
    ],
    ['columns written in the options', () => () => [{ accessorKey: 'name', header: () => <input /> }]],
    [
      'a header that asks the options of the table',
      () => {
        const columns: Column[] = [
          { accessorKey: 'name', header: ({ column }) => (column.getCanFilter() && column.getCanSort() ? <input /> : null) },
        ]

        return () => columns
      },
    ],
  ]
  for (const [name, make] of cases) {
    it(`keeps its elements when data arrives: ${name}`, () => {
      const data = signal([person('a'), person('b')])
      const columns = make()
      const t = show(() => ({ data: data(), columns: columns() }))
      const input = t.head('name')
      expect(input).not.toBeNull()
      data.set([...data(), person('c')])
      expect(t.rows()).toEqual(['a', 'b', 'c'])
      expect(t.head('name')).toBe(input)
      data.set(data().slice(1))
      expect(t.head('name')).toBe(input)
    })
  }

  it('still follows the state and the options that it reads', () => {
    const canSort = signal(true)
    const data = signal([person('b'), person('a')])
    const columns: Column[] = [
      {
        accessorKey: 'name',
        header: ({ column, table }) =>
          `${column.getIsSorted() || 'none'} ${column.getCanSort() ? 'sortable' : 'fixed'} ${table.getRowModel().rows.length}`,
      },
    ]
    const t = show(() => ({ data: data(), columns, enableSorting: canSort() }))
    const text = () => t.host.querySelector('th')?.textContent
    expect(text()).toBe('none sortable 2')
    t.table.getColumn('name')!.toggleSorting(false)
    expect(text()).toBe('asc sortable 2')
    canSort.set(false)
    expect(text()).toBe('asc fixed 2')
    data.set([...data(), person('c')])
    expect(text()).toBe('asc fixed 3')
  })
})

describe('an option of the table', () => {
  it('wakes who reads it, and nobody else', () => {
    const data = signal([person('a')])
    const meta = signal('one')
    const fallback = signal<string | undefined>(undefined)
    const log: string[] = []
    const columns: Column[] = [{ accessorKey: 'name' }]
    const t = show(() => ({
      data: data(),
      columns,
      meta: meta(),
      ...(fallback() === undefined ? {} : { renderFallbackValue: fallback() }),
    }))
    const watch = effect(() => {
      log.push(`meta ${String(t.table.options.meta)}`)
    })
    const absent = effect(() => {
      log.push(`fallback ${String(t.table.options.renderFallbackValue)}`)
    })
    cleanups.push(() => {
      watch.dispose()
      absent.dispose()
    })
    expect(log).toEqual(['meta one', 'fallback undefined'])
    data.set([person('b')])
    expect(log).toHaveLength(2)
    meta.set('two')
    expect(log.slice(2)).toEqual(['meta two'])
    // An option that was not there when it was read.
    fallback.set('-')
    expect(log.slice(3)).toEqual(['fallback -'])
    // As a whole it is the plain object it was.
    expect(Object.keys(t.table.options)).toEqual(expect.arrayContaining(['data', 'columns', 'meta', 'renderFallbackValue', 'getRowId']))
    expect('meta' in t.table.options).toBe(true)
    expect({ ...t.table.options }.meta).toBe('two')
  })

  it('can be written to, and whoever reads it follows', () => {
    const t = show(() => ({ data: [person('a')], columns: [{ accessorKey: 'name' }] }))
    const options = t.table.options as { meta?: unknown; renderFallbackValue?: unknown }
    const seen: unknown[] = []
    const watch = effect(() => {
      seen.push(options.meta)
    })
    cleanups.push(() => watch.dispose())
    options.meta = 'one'
    options.renderFallbackValue = '-'
    options.meta = 'one'
    expect(seen).toEqual([undefined, 'one'])
    expect({ ...t.table.options }).toMatchObject({ meta: 'one', renderFallbackValue: '-' })
  })
})

describe('a cell of a row that did not change', () => {
  const changes: [string, (now: Person[]) => Person[], string[]][] = [
    ['a row is added at the end', (now) => [...now, person('x')], ['a', 'b', 'c', 'd', 'x']],
    ['a row is added in front', (now) => [person('x'), ...now], ['x', 'a', 'b', 'c', 'd']],
    ['a row above is removed', (now) => now.slice(1), ['b', 'c', 'd']],
    ['another row is replaced', (now) => [person('x'), ...now.slice(1)], ['x', 'b', 'c', 'd']],
    ['the rows change places', (now) => [...now].reverse(), ['d', 'c', 'b', 'a']],
    ['one goes, one comes and one is edited', (now) => [{ ...now[1]!, name: 'new' }, now[2]!, person('x'), now[3]!], ['b', 'c', 'x', 'd']],
  ]
  for (const [name, change, after] of changes) {
    it(`keeps its elements when ${name}`, () => {
      const data = signal(['a', 'b', 'c', 'd'].map((id) => person(id)))
      const columns: Column[] = [nameInput]
      const t = show(() => ({ data: data(), columns }))
      const c = t.input('c')
      const d = t.input('d')
      expect(c).not.toBeNull()
      data.set(change(data()))
      expect(t.rows()).toEqual(after)
      expect(t.input('c')).toBe(c)
      expect(t.input('d')).toBe(d)
    })
  }

  it('is not rendered when 1 of 1,000 rows is added, in front or at the end', () => {
    const data = signal(Array.from({ length: 1000 }, (_, i) => person(`r${i}`)))
    const { cell, runs } = counted((info) => info.getValue())
    const columns: Column[] = [{ accessorKey: 'name', cell }]
    const t = show(() => ({ data: data(), columns }))
    expect(runs).toHaveLength(1000)
    runs.length = 0
    data.set([...data(), person('last')])
    expect(runs).toEqual(['last'])
    runs.length = 0
    data.set([person('first'), ...data()])
    expect(runs).toEqual(['first'])
    expect(t.text('first', 'name')).toBe('name first')
  })

  it('keeps its elements when a filter takes other rows away and brings them back', () => {
    const data = signal([person('a', 1), person('b', 2), person('c', 1)])
    const { cell, runs } = counted((info) => <input value={info.getValue() as string} />)
    const columns: Column[] = [{ accessorKey: 'name', cell }, { accessorKey: 'age', filterFn: 'equals' }]
    const t = show(() => ({ data: data(), columns }))
    const c = t.input('c')
    runs.length = 0
    t.table.getColumn('age')!.setFilterValue(1)
    expect(t.rows()).toEqual(['a', 'c'])
    expect(t.input('c')).toBe(c)
    expect(runs).toEqual([])
    t.table.getColumn('age')!.setFilterValue(undefined)
    expect(t.rows()).toEqual(['a', 'b', 'c'])
    expect(t.input('c')).toBe(c)
    expect(runs).toEqual(['b'])
  })
})

describe('a cell that shows where its row is', () => {
  const columns: Column[] = [
    { id: 'index', cell: (info) => `${info.row.index}` },
    // Read by a binding of its own, after the cell itself was rendered.
    { id: 'bound', cell: (info) => <b>{() => `${info.row.index}/${info.row.getDisplayIndex()}`}</b> },
    { id: 'value', accessorFn: (_, index) => index },
    { id: 'shown', cell: (info) => `${info.table.getRowModel().rows.indexOf(info.row)} of ${info.table.getRowModel().rows.length}` },
  ]
  const line = (t: ReturnType<typeof show>, id: string) => columns.map((c) => t.text(id, c.id!)).join(' | ')

  it('follows rows that come, go and change places', () => {
    const data = signal(['a', 'b', 'c'].map((id) => person(id)))
    const t = show(() => ({ data: data(), columns }))
    expect(line(t, 'c')).toBe('2 | 2/2 | 2 | 2 of 3')
    data.set([person('x'), ...data()])
    expect(line(t, 'x')).toBe('0 | 0/0 | 0 | 0 of 4')
    expect(line(t, 'c')).toBe('3 | 3/3 | 3 | 3 of 4')
    data.set([...data(), person('y')])
    expect(line(t, 'c')).toBe('3 | 3/3 | 3 | 3 of 5')
    data.set(data().slice(2))
    expect(line(t, 'c')).toBe('1 | 1/1 | 1 | 1 of 3')
    data.set([...data()].reverse())
    expect(line(t, 'b')).toBe('2 | 2/2 | 2 | 2 of 3')
    expect(line(t, 'y')).toBe('0 | 0/0 | 0 | 0 of 3')
  })

  it('follows a sort, and an edit of another row leaves it right', () => {
    const data = signal([person('a', 3), person('b', 2), person('c', 1)])
    const t = show(() => ({ data: data(), columns: [...columns, { accessorKey: 'age' }] }))
    t.table.getColumn('age')!.toggleSorting(false)
    expect(t.rows()).toEqual(['c', 'b', 'a'])
    // `index` is the place in the data, the other two the place on the page.
    expect(line(t, 'c')).toBe('2 | 2/0 | 2 | 0 of 3')
    data.set([person('a', 3), { ...data()[1]!, name: 'new' }, data()[2]!])
    expect(line(t, 'c')).toBe('2 | 2/0 | 2 | 0 of 3')
    expect(line(t, 'a')).toBe('0 | 0/2 | 0 | 2 of 3')
  })

  it('a cell that asks its row for another value does not wait for places', () => {
    const data = signal(['a', 'b'].map((id) => person(id)))
    const { cell, runs } = counted((info) => <input value={info.row.getValue('age') as number} />)
    const columns: Column[] = [{ id: 'other', cell }, { accessorKey: 'age' }]
    const t = show(() => ({ data: data(), columns }))
    const b = t.input('b', 'other')
    runs.length = 0
    data.set([person('x'), ...data()])
    expect(runs).toEqual(['x'])
    expect(t.input('b', 'other')).toBe(b)
  })
})

describe('rows that move while the table shows the same order', () => {
  const places: Column[] = [
    { accessorKey: 'age', cell: (info) => String(info.getValue()) },
    { id: 'numbered', accessorFn: (p, i) => `${i}. ${p.name}`, cell: (info) => String(info.getValue()) },
    { id: 'index', cell: (info) => String(info.row.index) },
    { id: 'shown', cell: (info) => String(info.row.getDisplayIndex()) },
  ]

  it('their cells have the new place, also for a value that is made of it', () => {
    const data = signal([person('a', 1), person('b', 2), person('c', 3)])
    const t = show(() => ({ data: data(), columns: places, state: { sorting: [{ id: 'age', desc: false }] } }))
    const row = (id: string) => ['numbered', 'index', 'shown'].map((column) => t.text(id, column)).join(' | ')
    expect(row('c')).toBe('2. name c | 2 | 2')
    data.set([data()[2]!, data()[0]!, data()[1]!])
    expect(t.rows()).toEqual(['a', 'b', 'c'])
    expect(['a', 'b', 'c'].map(row)).toEqual(['1. name a | 1 | 0', '2. name b | 2 | 1', '0. name c | 0 | 2'])
  })

  it('a value that is a new object each time keeps the elements', () => {
    const date = counted((info) => (info.getValue() as Date).getFullYear())
    const data = signal([person('a', 1), person('b', 2)])
    const columns: Column[] = [{ id: 'born', accessorFn: (p) => new Date(1970 + p.age, 0), cell: date.cell }, nameInput]
    const t = show(() => ({ data: data(), columns }))
    const b = t.input('b')
    date.runs.length = 0
    data.set([person('x', 3), ...data()])
    expect(date.runs).toEqual(['x'])
    expect(t.input('b')).toBe(b)
    expect(t.text('x', 'born')).toBe('1973')
  })

  it('an object that is made of the place is another value', () => {
    const data = signal([person('a'), person('b')])
    const columns: Column[] = [
      { id: 'at', accessorFn: (p, i) => ({ label: `${i}. ${p.name}` }), cell: (info) => info.getValue<{ label: string }>().label },
    ]
    const t = show(() => ({ data: data(), columns }))
    data.set([person('x'), ...data()])
    expect(['x', 'a', 'b'].map((id) => t.text(id, 'at'))).toEqual(['0. name x', '1. name a', '2. name b'])
  })

  it('a column that is gone does not count', () => {
    const data = signal([person('a', 1), person('b', 2)])
    const all: Column[] = [nameInput, { id: 'numbered', accessorFn: (p, i) => `${i}. ${p.name}` }]
    const columns = signal(all)
    const t = show(() => ({ data: data(), columns: columns() }))
    columns.set([nameInput])
    const b = t.input('b')
    data.set([person('x'), ...data()])
    expect(t.rows()).toEqual(['x', 'a', 'b'])
    expect(t.input('b')).toBe(b)
  })

  it('the same object twice in the data stays two rows', () => {
    const twin = person('a', 1)
    const data = signal([twin, twin])
    const t = show(() => ({ data: data(), columns: [{ accessorKey: 'age' }] }))
    data.set([person('x', 0), twin, twin])
    const { rows } = t.table.getRowModel()
    expect(rows.map((row) => `${row.original.age} ${row.index} ${row.getDisplayIndex()}`)).toEqual(['0 0 0', '1 1 1', '1 2 2'])
    expect(new Set(rows).size).toBe(3)
  })
})

describe('a row with rows below it', () => {
  const tree: Column[] = [
    { id: 'sum', cell: (info) => info.row.subRows.map((r) => `${r.id}:${r.original.age}`).join(' ') },
    { id: 'depth', cell: (info) => String(info.row.depth) },
    { ...nameInput },
  ]

  it('follows them, also when its own object stays the same', () => {
    const children = signal<Record<string, Person[]>>({ a: [person('a1', 1), person('a2', 2)], b: [person('b1', 1)] })
    const data = signal([person('a'), person('b')])
    const expanded = signal<ExpandedState>({})
    const t = show(() => {
      const below = children()

      return { data: [...data()], columns: tree, getSubRows: (p) => below[p.id], state: { expanded: expanded() } }
    })
    expect(t.text('a', 'sum')).toBe('a1:1 a2:2')
    const b = t.input('b')
    children.set({ ...children(), a: [person('a1', 1), person('a2', 7)] })
    expect(t.text('a', 'sum')).toBe('a1:1 a2:7')
    children.set({ ...children(), a: [...children()['a']!, person('a3', 3)] })
    expect(t.text('a', 'sum')).toBe('a1:1 a2:7 a3:3')
    expect(t.input('b')).toBe(b)
    expanded.set({ a: true })
    expect(t.rows()).toEqual(['a', 'a1', 'a2', 'a3', 'b'])
    expect(t.text('a2', 'depth')).toBe('1')
    expect(t.input('b')).toBe(b)
  })

  it('follows rows at any depth', () => {
    const below = signal<Record<string, Person[]>>({ a: [person('a1', 1)], a1: [person('a11', 2)], b: [person('b1')] })
    const data = [person('a'), person('b')]
    const columns: Column[] = [{ id: 'all', cell: (info) => info.row.getLeafRows().map((r) => r.id).join(' ') }, nameInput]
    const t = show(() => {
      const rows = below()

      return { data: [...data], columns, getSubRows: (p) => rows[p.id] }
    })
    const b = t.input('b')
    expect(t.text('a', 'all')).toBe('a1 a11')
    below.set({ ...below(), a1: [...below()['a1']!, person('a12')] })
    expect(t.text('a', 'all')).toBe('a1 a11 a12')
    expect(t.input('b')).toBe(b)
  })

  it('a parent whose rows are sorted knows its place after new data', () => {
    const child = [person('a2', 2), person('a1', 1)]
    const data = signal<Person[]>([{ ...person('a', 1), children: child }, person('b', 2)])
    const columns: Column[] = [{ accessorKey: 'age' }, { id: 'shown', cell: (info) => String(info.row.getDisplayIndex()) }]
    const t = show(() => ({ data: data(), columns, getSubRows: (p) => p.children, state: { sorting: [{ id: 'age', desc: false }] } }))
    data.set([...data()])
    expect([t.text('a', 'shown'), t.text('b', 'shown')]).toEqual(['0', '1'])
  })
})

describe('grouping', () => {
  const features = tableFeatures({
    columnGroupingFeature,
    rowAggregationFeature,
    rowExpandingFeature,
    groupedRowModel: createGroupedRowModel(),
    expandedRowModel: createExpandedRowModel(),
    aggregationFns: { sum: aggregationFn_sum },
  })
  interface Sale {
    id: string
    dept: string
    age: number
    paid: number
  }
  type SaleColumn = ColumnDef<typeof features, Sale>

  function grouped(start: GroupingState) {
    const data = signal<Sale[]>([
      { id: '1', dept: 'x', age: 1, paid: 10 },
      { id: '2', dept: 'x', age: 2, paid: 20 },
      { id: '3', dept: 'y', age: 4, paid: 40 },
    ])
    const grouping = signal<GroupingState>(start)
    const columns: SaleColumn[] = [
      { accessorKey: 'dept', cell: (info) => `cell ${String(info.getValue())}` },
      {
        accessorKey: 'age',
        aggregationFn: 'sum',
        cell: (info) => `cell ${String(info.getValue())}`,
        aggregatedCell: (info) => `sum ${String(info.getValue())}`,
      },
      { accessorKey: 'paid', aggregationFn: 'sum' },
      { id: 'depth', cell: (info) => `depth ${info.row.depth}` },
      { id: 'shown', cell: (info) => String(info.row.getDisplayIndex()) },
    ]
    const host = document.createElement('div')
    const App = () => {
      const table = useTable<typeof features, Sale>(() => ({
        features,
        data: data(),
        columns,
        getRowId: (r) => r.id,
        state: { grouping: grouping(), expanded: true as const },
        autoResetExpanded: false,
      }))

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
    const unmount = mount(<App />, host)
    cleanups.push(unmount)

    return {
      data,
      grouping,
      shown: () => [...host.querySelectorAll('p')].map((p) => `${p.id} ${p.querySelector('.shown')?.textContent}`),
      row: (id: string) => ['dept', 'age', 'paid', 'depth'].map((c) => host.querySelector(`[id="${id}"] .${c}`)?.textContent).join(' | '),
    }
  }

  it('a group row renders aggregatedCell, the row of a group its own cell', () => {
    const t = grouped(['dept'])
    expect(t.row('dept:x')).toBe('cell x | sum 3 | 30 | depth 0')
    // The grouped column of a normal row is empty: the group row shows it.
    expect(t.row('1')).toBe(' | cell 1 | 10 | depth 1')
  })

  it('a total without aggregatedCell renders cell', () => {
    const row = { id: '1', dept: 'x', age: 1, paid: 10 }
    const columns: SaleColumn[] = [
      { accessorKey: 'dept' },
      { accessorKey: 'paid', aggregationFn: 'sum', cell: (info) => `cell ${String(info.getValue())}`, aggregatedCell: undefined as never },
    ]
    let text: unknown
    const App = () => {
      const table = useTable<typeof features, Sale>(() => ({ features, data: [row, { ...row, id: '2' }], columns, getRowId: (r) => r.id, state: { grouping: ['dept'] } }))
      text = flexRenderCell(table, 'dept:x', 'paid')

      return null
    }
    cleanups.push(mount(<App />, document.createElement('div')))
    expect(text).toBe('cell 20')
  })

  it('the value in a group row follows an edit of any of its rows', () => {
    const t = grouped(['dept'])
    t.data.set(t.data().map((r) => (r.id === '2' ? { ...r, age: 5, paid: 50 } : r)))
    expect(t.row('dept:x')).toBe('cell x | sum 6 | 60 | depth 0')
    expect(t.row('dept:y')).toBe('cell y | sum 4 | 40 | depth 0')
    t.data.set([...t.data(), { id: '4', dept: 'y', age: 1, paid: 1 }])
    expect(t.row('dept:y')).toBe('cell y | sum 5 | 41 | depth 0')
  })

  it('each row knows its place after new data', () => {
    const t = grouped(['dept'])
    const places = ['dept:x 0', '1 1', '2 2', 'dept:y 3', '3 4']
    expect(t.shown()).toEqual(places)
    t.data.set([...t.data()])
    expect(t.shown()).toEqual(places)
  })

  it('the rows follow another grouping', () => {
    const t = grouped([])
    expect(t.row('1')).toBe('cell x | cell 1 | 10 | depth 0')
    t.grouping.set(['dept'])
    expect(t.row('1')).toBe(' | cell 1 | 10 | depth 1')
    t.grouping.set(['age'])
    expect(t.row('1')).toBe('cell x |  | 10 | depth 1')
    t.grouping.set([])
    expect(t.row('1')).toBe('cell x | cell 1 | 10 | depth 0')
  })
})

describe('what a filter found in a row', () => {
  it('a cell that shows it follows the filter', () => {
    const data = signal([person('a'), person('b')])
    const columns: Column[] = [
      {
        accessorKey: 'name',
        filterFn: (row, id, value: string, addMeta) => {
          addMeta?.({ found: value })
          return String(row.getValue(id)).includes(value)
        },
        cell: (info) => `${String(info.getValue())} ${(info.row.columnFiltersMeta['name'] as { found?: string } | undefined)?.found ?? '-'}`,
      },
    ]
    const t = show(() => ({ data: data(), columns }))
    expect(t.text('a', 'name')).toBe('name a -')
    t.table.getColumn('name')!.setFilterValue('a')
    expect(t.text('a', 'name')).toBe('name a a')
    t.table.getColumn('name')!.setFilterValue('name')
    expect(t.text('a', 'name')).toBe('name a name')
    t.table.getColumn('name')!.setFilterValue('na')
    expect(t.text('a', 'name')).toBe('name a na')
    t.table.getColumn('name')!.setFilterValue(undefined)
    expect(t.text('a', 'name')).toBe('name a -')
  })

  it('a filter that ranks its rows keeps the elements when data arrives', () => {
    const rank = counted((info) => `${String(info.getValue())} ${(info.row.columnFiltersMeta['name'] as { rank: number }).rank}`)
    const columns: Column[] = [
      {
        accessorKey: 'name',
        filterFn: (row, id, value: { best: string }, addMeta) => {
          addMeta?.({ rank: row.getValue(id) === value.best ? 1 : 2 })
          return true
        },
        cell: rank.cell,
      },
      { id: 'field', cell: () => <input /> },
    ]
    const data = signal([person('a'), person('b')])
    const best = signal('name a')
    const t = show(() => ({ data: data(), columns, state: { columnFilters: [{ id: 'name', value: { best: best() } }] } }))
    const b = t.input('b', 'field')
    expect(t.text('a', 'name')).toBe('name a 1')
    rank.runs.length = 0
    data.set([person('x'), ...data()])
    expect(rank.runs).toEqual(['x'])
    expect(t.input('b', 'field')).toBe(b)
    best.set('name b')
    expect(['a', 'b'].map((id) => t.text(id, 'name'))).toEqual(['name a 2', 'name b 1'])
  })
})

describe('a core row model of the app', () => {
  it('is used, and its rows stay too', () => {
    let built = 0
    const core = createCoreRowModel<AllFeatures, Person>()
    const features = tableFeatures({
      ...allFeatures,
      coreRowModel: (table: Parameters<typeof core>[0]) => {
        const rowModel = core(table)

        return () => {
          built++
          return rowModel()
        }
      },
    })
    const data = signal([person('a'), person('b')])
    const columns: Column[] = [nameInput]
    const t = show(() => ({ data: data(), columns, features }))
    const b = t.input('b')
    data.set([person('x'), ...data()])
    expect(built).toBeGreaterThan(0)
    expect(t.rows()).toEqual(['x', 'a', 'b'])
    expect(t.input('b')).toBe(b)
  })
})

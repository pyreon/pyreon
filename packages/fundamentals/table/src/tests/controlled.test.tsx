/** `controlled()`: cells of the page own parts of the table's state. */
import { For, h } from '@pyreon/core'
import { effect, type Signal, signal } from '@pyreon/reactivity'
import { createRouter, defineSearch, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { useUrlState } from '@pyreon/url-state'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { ControlledCells, PaginationState, RowSelectionState, SortingState, Table } from '../index'
import { controlled, useTable } from '../index'
import { type AllFeatures, allFeatures } from './fixtures'

interface Order {
  id: string
  customer: string
  total: number
}

const orders: Order[] = Array.from({ length: 12 }, (_, i) => ({ id: `o${i + 1}`, customer: 'abc'[i % 3]!, total: 100 - i }))

let stop: (() => void)[] = []
beforeEach(() => history.replaceState(null, '', '/'))

afterEach(() => {
  for (const fn of stop.reverse()) fn()
  stop = []
  vi.restoreAllMocks()
})

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Mount a table over the cells `setup` makes; the ids it shows are in the DOM. */
function show<T extends ControlledCells>(setup: () => T, data: () => Order[] = () => orders, options: { enableSortingRemoval?: boolean } = {}) {
  let table!: Table<AllFeatures, Order>
  let cells!: T
  const Page = () => {
    cells = setup()
    const state = controlled(cells)
    table = useTable(() => ({
      ...state,
      ...options,
      features: allFeatures,
      columns: [{ accessorKey: 'customer' }, { accessorKey: 'total' }],
      getRowId: (row) => row.id,
      data: data(),
    }))

    return (
      <ul>
        <For each={() => table.getRowModel().rows} by={(row) => row.id}>
          {(row) => <li class={() => (row.getIsSelected() ? 'on' : '')}>{row.id}</li>}
        </For>
      </ul>
    )
  }
  const el = document.createElement('div')
  stop.push(mount(h(Page, null), el))
  const rows = () => [...el.querySelectorAll('li')].map((li) => li.textContent)

  return { table, cells, rows, selected: () => [...el.querySelectorAll('li.on')].map((li) => li.textContent) }
}

describe('the shape of the table', () => {
  it('sorting, pagination, column filters, the global filter and the selection go both ways', () => {
    const { table, cells, rows, selected } = show(() => ({
      sorting: signal<SortingState>([{ id: 'total', desc: false }]),
      pagination: signal<PaginationState>({ pageIndex: 0, pageSize: 2 }),
      columnFilters: signal<{ id: string; value: unknown }[]>([]),
      globalFilter: signal(''),
      rowSelection: signal<RowSelectionState>({}),
    }))
    expect(rows()).toEqual(['o12', 'o11'])
    table.getColumn('total')!.toggleSorting(true)
    expect(cells.sorting()).toEqual([{ id: 'total', desc: true }])
    expect(rows()).toEqual(['o1', 'o2'])
    cells.pagination.set({ pageIndex: 1, pageSize: 3 })
    expect(rows()).toEqual(['o4', 'o5', 'o6'])
    table.previousPage()
    expect(cells.pagination()).toEqual({ pageIndex: 0, pageSize: 3 })
    table.getColumn('customer')!.setFilterValue('b')
    expect(cells.columnFilters()).toEqual([{ id: 'customer', value: 'b' }])
    expect(rows()).toEqual(['o2', 'o5', 'o8'])
    cells.columnFilters.set([])
    table.setGlobalFilter('c')
    expect(cells.globalFilter()).toBe('c')
    expect(rows()).toEqual(['o3', 'o6', 'o9'])
    table.getRow('o3').toggleSelected()
    expect(cells.rowSelection()).toEqual({ o3: true })
    cells.rowSelection.set({ o6: true })
    expect(selected()).toEqual(['o6'])
  })
})

describe('the shape of an address', () => {
  it('sorting as text, a page number and a size', () => {
    const { table, cells, rows } = show(() => ({ sorting: signal('-total'), pagination: { page: signal(2), size: signal(2) } }))
    expect(rows()).toEqual(['o3', 'o4'])
    table.setSorting([{ id: 'customer', desc: true }, { id: 'total', desc: false }])
    expect(cells.sorting()).toBe('-customer,total')
    table.firstPage()
    expect(cells.pagination.page()).toBe(1)
    expect(rows()).toEqual(['o12', 'o9'])
    table.setPageSize(3)
    expect(cells.pagination.size()).toBe(3)
    cells.sorting.set('')
    expect(table.atoms.sorting?.get()).toEqual([])
    expect(rows()).toEqual(['o1', 'o2', 'o3'])
  })

  it.each([
    [-3, 0],
    [0, 0],
    [1.7, 0],
    [2, 1],
  ])('page %s of an address is page index %s', (page, index) => {
    const { table } = show(() => ({ pagination: { page: signal(page), size: 5 } }))
    expect(table.atoms.pagination?.get()).toEqual({ pageIndex: index, pageSize: 5 })
  })

  it('one cell per column filters; an empty value filters nothing', () => {
    const { table, cells, rows } = show(() => ({
      columnFilters: { customer: signal<string | undefined>(undefined), total: signal('') },
      pagination: { page: signal(1), size: 2 },
    }))
    expect(rows()).toEqual(['o1', 'o2'])
    cells.columnFilters.customer.set('c')
    expect(rows()).toEqual(['o3', 'o6'])
    table.getColumn('customer')!.setFilterValue('a')
    expect(cells.columnFilters.customer()).toBe('a')
    table.resetColumnFilters()
    expect([cells.columnFilters.customer(), cells.columnFilters.total()]).toEqual(['', ''])
  })

  it('the selection as a list of ids', () => {
    const { table, cells, selected } = show(() => ({ rowSelection: signal(['o2']) }))
    expect(selected()).toEqual(['o2'])
    table.getRow('o3').toggleSelected()
    expect(cells.rowSelection()).toEqual(['o2', 'o3'])
    table.resetRowSelection(true)
    expect(cells.rowSelection()).toEqual([])
  })
})

describe('a write of the table', () => {
  /** How often a reader of `cells` ran because of `write`. */
  function wakes(cells: readonly Signal<unknown>[], write: () => void): number {
    let runs = 0
    const watching = effect(() => {
      for (const cell of cells) cell()
      runs++
    })
    write()
    watching.dispose()

    return runs - 1
  }

  it('to two cells wakes a reader of both once', () => {
    const { table, cells } = show(() => ({ pagination: { page: signal(1), size: signal(2) } }))
    expect(wakes([cells.pagination.page, cells.pagination.size], () => table.setPagination({ pageIndex: 1, pageSize: 3 }))).toBe(1)
    expect([cells.pagination.page(), cells.pagination.size()]).toEqual([2, 3])
  })

  it('of what is there already wakes nobody', () => {
    const { table, cells } = show(() => ({
      sorting: signal<SortingState>([{ id: 'total', desc: true }]),
      rowSelection: signal(['o2', 'o3']),
    }))
    const again = () => {
      table.setSorting((old) => old.map((entry) => ({ ...entry })))
      table.setRowSelection((old) => ({ ...old }))
    }
    expect(wakes([cells.sorting, cells.rowSelection], again)).toBe(0)
  })

  it('to the filter of one column leaves the cells of the others alone', () => {
    const { table, cells } = show(() => ({ columnFilters: { customer: signal(''), total: signal<number[]>([]) } }))
    expect(wakes([cells.columnFilters.total], () => table.getColumn('customer')!.setFilterValue('b'))).toBe(0)
    expect(cells.columnFilters.customer()).toBe('b')
  })
})

it.each(['-', ',', '-,,-'])('a sorting text without a column sorts nothing: %s', (text) => {
  const { table } = show(() => ({ sorting: signal(text) }))
  expect(table.atoms.sorting?.get()).toEqual([])
})

describe('with URL cells', () => {
  const search = defineSearch((raw) => {
    const sort = raw.sort ?? '-total'
    if (!['total', '-total', 'customer', '-customer'].includes(sort)) throw Object.assign(new Error('sort'), { issues: [{ path: ['sort'] }] })

    return { q: raw.q ?? '', sort: sort as 'total' | '-total' | 'customer' | '-customer', page: Number(raw.page ?? 1), picked: raw.picked?.split(',') ?? [] }
  })
  const list = () => {
    const { q, sort, page, picked } = useUrlState(search, { resets: ['page'], replace: false })

    return { sorting: sort, pagination: { page, size: 2 }, globalFilter: q, rowSelection: picked }
  }

  it('a click on the table writes the address, in one entry, and Back restores the table', async () => {
    history.replaceState(null, '', '/?page=3')
    const router = createRouter({ mode: 'memory', routes: [{ path: '/', component: () => null }], initialEntries: ['/?page=3'] })
    setActiveRouter(router as never)
    stop.push(() => {
      setActiveRouter(null)
      router.destroy()
    })
    const push = vi.spyOn(router, 'push')
    const { table, rows } = show(list)
    expect(rows()).toEqual(['o5', 'o6'])
    table.getColumn('customer')!.toggleSorting(false)
    await settle()
    expect(router.currentRoute().query).toEqual({ sort: 'customer' })
    expect(push).toHaveBeenCalledTimes(1)
    expect(rows()).toEqual(['o1', 'o4'])
    table.nextPage()
    await settle()
    expect(router.currentRoute().query).toEqual({ sort: 'customer', page: '2' })
    router.back()
    await settle()
    router.back()
    await settle()
    expect(rows()).toEqual(['o5', 'o6'])
    expect(table.atoms.sorting?.get()).toEqual([{ id: 'total', desc: true }])
  })

  // A column of text is sorted ascending first, a column of numbers descending.
  it.each([
    ['descending', '-customer', 'customer', ['customer', '-customer']],
    ['ascending', 'total', 'total', ['-total', 'total']],
    ['no sorting', '', 'customer', ['customer', '-customer']],
    ['another column', '-total', 'customer', ['customer', '-customer']],
  ])('every click on a header sorts: the default is %s', async (_, fallback, column, turns) => {
    for (const cell of [() => useUrlState('sort', fallback), () => signal(fallback)]) {
      history.replaceState(null, '', '/')
      const { table, cells } = show(() => ({ sorting: cell() }))
      const seen: string[] = []
      for (let i = 0; i < 4; i++) {
        table.getColumn(column)!.toggleSorting()
        await settle()
        seen.push(cells.sorting())
      }
      expect(seen).toEqual([...turns, ...turns])
    }
  })

  it('a third click takes the sorting away again where the app says so', () => {
    const sorting = signal('')
    const { table } = show(() => ({ sorting }), undefined, { enableSortingRemoval: true })
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      table.getColumn('customer')!.toggleSorting()
      seen.push(sorting())
    }
    expect(seen).toEqual(['customer', '-customer', ''])
  })

  it('a sorting in the shape of the table keeps the clicks of the table', () => {
    expect(controlled({ sorting: signal([]) })).not.toHaveProperty('enableSortingRemoval')
    expect(controlled({ globalFilter: signal('') })).not.toHaveProperty('enableSortingRemoval')
    expect(controlled({ sorting: signal('') }).enableSortingRemoval).toBe(false)
  })

  it('a sorting that is taken away is the default of the cell, not an empty text its schema refuses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    history.replaceState(null, '', '/?sort=customer')
    const { table, cells } = show(list)
    // The second time the cell has its default already and does not change.
    for (const _ of [1, 2]) {
      table.resetSorting(true)
      expect(cells.sorting()).toBe('-total')
      expect(table.atoms.sorting?.get()).toEqual([{ id: 'total', desc: true }])
    }
    await settle()
    expect(location.search).toBe('')
    expect(warn).not.toHaveBeenCalled()
  })

  it('rows that arrive later leave the page of a shared link alone', async () => {
    history.replaceState(null, '', '/?page=3')
    const data = signal<Order[]>([])
    const { rows } = show(list, data)
    expect(rows()).toEqual([])
    data.set(orders)
    await settle()
    expect(rows()).toEqual(['o5', 'o6'])
    data.set([...orders])
    await settle()
    expect(location.search).toBe('?page=3')
  })
})

it('a write that changes nothing wakes nobody', () => {
  const { table, cells } = show(() => ({ sorting: signal('-total'), pagination: { page: signal(1), size: 2 } }))
  const seen = vi.fn()
  effect(() => {
    cells.sorting()
    cells.pagination.page()
    seen()
  })
  table.setSorting([{ id: 'total', desc: true }])
  table.firstPage()
  expect(seen).toHaveBeenCalledTimes(1)
})

it('development says what has no cell to go to', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { table } = show(() => ({ pagination: { page: signal(1), size: 2 }, columnFilters: { customer: signal('') } }))
  table.setPageSize(5)
  table.getColumn('total')!.setFilterValue('9')
  expect(warn.mock.calls.map(([text]) => String(text).slice(0, 60))).toEqual([
    '[Pyreon] table: the page size stays 2, because `controlled()',
    '[Pyreon] table: a filter on "total" was dropped, because `con',
  ].map((text) => text.slice(0, 60)))
  expect(table.atoms.pagination?.get().pageSize).toBe(2)
})

it('one result serves two tables', () => {
  const sorting = signal('-total')
  const state = controlled({ sorting })
  const make = () => useTable(() => ({ ...state, features: allFeatures, columns: [{ accessorKey: 'total' }], data: orders }))
  const [a, b] = [make(), make()]
  a.setSorting([{ id: 'total', desc: false }])
  expect(b.atoms.sorting?.get()).toEqual([{ id: 'total', desc: false }])
  expect(b.getRowModel().rows[0]!.original.id).toBe('o12')
})

it('types: every cell in either shape, a cell of literals too, nothing else', () => {
  const word = signal<'date' | '-date'>('date')
  expectTypeOf(controlled({ sorting: word }).atoms).toHaveProperty('sorting')
  expectTypeOf(controlled({ sorting: word }).atoms).not.toHaveProperty('pagination')
  // @ts-expect-error -- a number is no sorting
  void (() => controlled({ sorting: signal(1) }))
  // @ts-expect-error -- the page is a cell
  void (() => controlled({ pagination: { page: 1, size: 2 } }))
  expectTypeOf<Signal<string>>().toExtend<NonNullable<ControlledCells['globalFilter']>>()
})

// The focus and the typed text of a control in a table while data arrives, written as in the docs and compiled as in an
// app. An element that is built again, or taken out and put back, loses both; happy-dom shows neither.
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type ColumnDef,
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  flexRender,
  flexRenderCell,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
  useTable,
  visibleCells,
} from '../index'

const features = tableFeatures({
  columnFilteringFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { basic: sortFn_basic },
})

interface Person {
  id: string
  name: string
  age: number
}

const person = (id: string, age = 30): Person => ({ id, name: `name ${id}`, age })
const start = () => ['a', 'b', 'c'].map((id, i) => person(id, 30 + i))

let unmount: (() => void) | undefined

afterEach(() => {
  unmount?.()
  unmount = undefined
})

function show(data: () => Person[], inline: boolean) {
  const make = (): ColumnDef<typeof features, Person>[] => [
    {
      accessorKey: 'name',
      filterFn: 'includesString',
      header: ({ column }) => (
        <label>
          {column.getIsSorted() || 'unsorted'}
          <input
            class="filter"
            disabled={!column.getCanFilter()}
            value={(column.getFilterValue() as string | undefined) ?? ''}
            onInput={(e) => column.setFilterValue(e.currentTarget.value)}
          />
        </label>
      ),
      cell: (info) => <input class="name" value={info.getValue() as string} />,
    },
    { accessorKey: 'age', sortFn: 'basic', header: 'Age', cell: (info) => <b>{info.getValue() as number}</b> },
    { id: 'place', header: 'Row', cell: (info) => <i>{info.row.index + 1}</i> },
    { id: 'line', header: 'Line', cell: (info) => <u>{info.row.getDisplayIndex() + 1} of {info.table.getRowModel().rows.length}</u> },
  ]
  const columns = make()

  function People() {
    const table = useTable(() => ({ features, data: data(), columns: inline ? make() : columns, getRowId: (p: Person) => p.id }))

    return (
      <table>
        <thead>
          <tr>
            <For each={table.getFlatHeaders()} by={(header) => header.id}>
              {(header) => (
                <th id={header.id} onDblClick={() => header.column.toggleSorting()}>
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={table.getRowModel().rows} by={(row) => row.id}>
            {(row) => (
              <tr id={row.id}>
                <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
                  {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    )
  }
  const mounted = mountInBrowser(<People />)
  unmount = mounted.unmount
  const { container } = mounted

  return {
    filter: () => container.querySelector<HTMLInputElement>('input.filter')!,
    name: (id: string) => container.querySelector<HTMLInputElement>(`tr[id="${id}"] input.name`)!,
    rows: () => [...container.querySelectorAll('tbody tr')].map((tr) => `${tr.id} ${[...tr.querySelectorAll('b, i, u')].map((e) => e.textContent).join(' ')}`),
    sort: (id: string) => container.querySelector(`th[id="${id}"]`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
  }
}

/** Type as a user does: the text in the control is no longer the one it was rendered with. */
function type(input: HTMLInputElement, text: string): void {
  input.focus()
  input.value = text
  input.setSelectionRange(2, 2)
}

function expectTyping(input: HTMLInputElement, text: string): void {
  expect(input.isConnected).toBe(true)
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe(text)
  expect(input.selectionStart).toBe(2)
}

for (const inline of [false, true]) {
  describe(inline ? 'columns written in the options' : 'the same columns each time', () => {
    it('a filter in the header keeps the focus and the text while data arrives', () => {
      const data = signal(start())
      const t = show(data, inline)
      const input = t.filter()
      type(input, 'typed')
      data.set([...data(), person('d')])
      data.set([person('e'), ...data()])
      data.set(data().map((p) => ({ ...p, age: p.age + 1 })))
      expect(t.filter()).toBe(input)
      expectTyping(input, 'typed')
    })

    it('an input in a cell keeps the focus and the text while other rows come, go and change', () => {
      const data = signal(start())
      const t = show(data, inline)
      const input = t.name('b')
      type(input, 'typed')
      for (const next of [
        (now: Person[]) => [...now, person('x', 50)],
        (now: Person[]) => [person('y', 51), ...now],
        (now: Person[]) => now.filter((p) => p.id !== 'a'),
        (now: Person[]) => now.map((p) => (p.id === 'c' ? { ...p, age: 99 } : p)),
      ]) {
        data.set(next(data()))
        expect(t.name('b')).toBe(input)
        expectTyping(input, 'typed')
      }
      expect(t.rows()).toEqual(['y 51 1 1 of 4', 'b 31 2 2 of 4', 'c 99 3 3 of 4', 'x 50 4 4 of 4'])
    })
  })
}

describe('a cell that shows where its row is', () => {
  it('follows rows that come and go, and a sort', () => {
    const data = signal(start())
    const t = show(data, false)
    expect(t.rows()).toEqual(['a 30 1 1 of 3', 'b 31 2 2 of 3', 'c 32 3 3 of 3'])
    data.set([person('x', 40), ...data()])
    expect(t.rows()).toEqual(['x 40 1 1 of 4', 'a 30 2 2 of 4', 'b 31 3 3 of 4', 'c 32 4 4 of 4'])
    data.set(data().filter((p) => p.id !== 'a'))
    expect(t.rows()).toEqual(['x 40 1 1 of 3', 'b 31 2 2 of 3', 'c 32 3 3 of 3'])
    t.sort('age')
    // Numbers are sorted downwards first.
    expect(t.rows()).toEqual(['x 40 1 1 of 3', 'c 32 3 2 of 3', 'b 31 2 3 of 3'])
  })
})

import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import {
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  flexRenderCell,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  visibleCells,
} from '@pyreon/table'

interface Person {
  name: string
  age: number
  role: string
}

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  columnVisibilityFeature,
})

const columnHelper = createColumnHelper<typeof features, Person>()

const columns = columnHelper.columns([
  columnHelper.accessor('name', { header: 'Name' }),
  columnHelper.accessor('age', { header: 'Age' }),
  columnHelper.accessor('role', { header: 'Role' }),
])

/**
 * Press a column title to sort by it, and press it again to turn the order around.
 * The rows are kept by key: sorting moves them and builds none of them again.
 */
export default function SortableTable() {
  const data = signal<Person[]>([
    { name: 'Alice', age: 30, role: 'Engineer' },
    { name: 'Bob', age: 25, role: 'Designer' },
    { name: 'Charlie', age: 35, role: 'Manager' },
    { name: 'Diana', age: 28, role: 'Engineer' },
  ])

  const table = useTable(() => ({
    features,
    data: data(),
    columns,
  }))

  return (
    <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
      <thead>
        <For each={() => table.getHeaderGroups()} by={(g) => g.id}>
          {(headerGroup) => (
            <tr>
              <For each={() => headerGroup.headers} by={(h) => h.id}>
                {(header) => (
                  <th
                    aria-sort={() => {
                      const direction = header.column.getIsSorted()
                      return direction ? `${direction}ending` : 'none'
                    }}
                    style="padding: 6px 12px; text-align: left; border-bottom: 2px solid var(--border);"
                  >
                    <button onClick={header.column.getToggleSortingHandler()}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {() => {
                        const direction = header.column.getIsSorted()
                        return direction === 'asc' ? ' ▲' : direction === 'desc' ? ' ▼' : ''
                      }}
                    </button>
                  </th>
                )}
              </For>
            </tr>
          )}
        </For>
      </thead>
      <tbody>
        <For each={() => table.getRowModel().rows} by={(r) => r.id}>
          {(row) => (
            <tr>
              <For each={() => visibleCells(table, row.id)} by={(c) => c.id}>
                {(cell) => (
                  <td style="padding: 6px 12px; border-bottom: 1px solid var(--border);">
                    {() => flexRenderCell(table, row.id, cell.column.id)}
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}

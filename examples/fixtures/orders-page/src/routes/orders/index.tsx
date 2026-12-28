/**
 * One list page: a filter form, a sorted and paged table and a query, and all
 * of its state is the address. Driven by `e2e/orders-page.spec.ts` on the
 * SSR and the ISR server.
 */
import { For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { defineSearch, type LoaderContext, type LoaderData, useLoaderData } from '@pyreon/router'
import { columnFilteringFeature, controlled, flexRender, rowPaginationFeature, rowSortingFeature, tableFeatures, useTable } from '@pyreon/table'
import { useUrlState } from '@pyreon/url-state'
import { s } from '@pyreon/validate'
import { getQueryClient, listOrders, type Order, type OrderSearch, PAGE_SIZE, STATUSES } from '../../orders'

export const search = defineSearch(
  s.object({
    q: s.string().default(''),
    status: s.enum(STATUSES).optional(),
    sort: s.enum(['customer', '-customer', 'total', '-total']).default('customer'),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

const orders = (asked: OrderSearch) => ({ queryKey: ['orders', asked], queryFn: () => listOrders(asked) })

export const loader = (ctx: LoaderContext<typeof search>) => getQueryClient().ensureQueryData(orders(ctx.search))

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature, columnFilteringFeature })
const columns = [
  { accessorKey: 'customer', header: 'Customer' },
  { accessorKey: 'status', header: 'Status', enableSorting: false },
  { accessorKey: 'total', header: 'Total' },
]

export default function Orders() {
  // One schema, two ways to write. A filter replaces the history entry, and the
  // loader waits for a pause in the typing. A sort and a page are a step Back undoes.
  const { q, status } = useUrlState(search, { resets: 'page', debounceMs: 200 })
  const { sort, page } = useUrlState(search, { resets: 'page', replace: false })
  const loaded = useLoaderData<LoaderData<typeof loader>>()
  const query = useQuery(() => ({
    ...orders({ q: q(), status: status(), sort: sort(), page: page() }),
    placeholderData: loaded(),
  }))
  const state = controlled({ sorting: sort, pagination: { page, size: PAGE_SIZE }, columnFilters: { status } })
  const table = useTable(() => ({
    ...state,
    features,
    columns,
    data: query.data()?.rows ?? [],
    rowCount: query.data()?.total ?? 0,
    getRowId: (order: Order) => order.id,
    manualSorting: true,
    manualPagination: true,
    manualFiltering: true,
  }))

  return (
    <section data-testid="orders">
      <input aria-label="Customer" value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      <select aria-label="Status" value={status() ?? ''} onChange={(e) => table.getColumn('status')?.setFilterValue(e.currentTarget.value)}>
        <option value="">All</option>
        <For each={STATUSES} by={(name) => name}>
          {(name) => <option value={name}>{name}</option>}
        </For>
      </select>
      <table>
        <thead>
          <tr>
            <For each={table.getFlatHeaders()} by={(header) => header.id}>
              {(header) => (
                <th aria-sort={header.column.getIsSorted() === 'desc' ? 'descending' : header.column.getIsSorted() ? 'ascending' : 'none'}>
                  <button type="button" disabled={!header.column.getCanSort()} onClick={header.column.getToggleSortingHandler()}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </button>
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={() => table.getRowModel().rows} by={(row) => row.id}>
            {(row) => (
              <tr>
                <td>{row.original.customer}</td>
                <td>{row.original.status}</td>
                <td>{row.original.total}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <button type="button" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
        Previous
      </button>
      <span data-testid="page">
        {page()} of {table.getPageCount()}
      </span>
      <button type="button" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
        Next
      </button>
    </section>
  )
}

/** The data of the orders page: a list a server would filter, sort and cut into pages. */
import { defineQueryClient, QueryClient } from '@pyreon/query'

export const STATUSES = ['open', 'paid', 'void'] as const
export type Status = (typeof STATUSES)[number]

export interface Order {
  id: string
  customer: string
  status: Status
  total: number
}

export interface OrderSearch {
  q: string
  status?: Status | undefined
  sort: string
  page: number
}

const CUSTOMERS = ['Ada', 'Brook', 'Chen', 'Dara', 'Emil', 'Fay', 'Gita']

const ORDERS: Order[] = Array.from({ length: 57 }, (_, i) => ({
  id: `o${i + 1}`,
  customer: `${CUSTOMERS[i % CUSTOMERS.length]} ${i + 1}`,
  status: STATUSES[i % STATUSES.length] as Status,
  total: ((i * 37) % 100) + 1,
}))

export const PAGE_SIZE = 10

export async function listOrders({ q, status, sort, page }: OrderSearch): Promise<{ rows: Order[]; total: number }> {
  const key = sort.replace('-', '') as 'id' | 'customer' | 'total'
  const direction = sort.startsWith('-') ? -1 : 1
  const found = ORDERS.filter(
    (order) => order.customer.toLowerCase().includes(q.toLowerCase()) && (status === undefined || order.status === status),
  ).sort((a, b) => direction * String(a[key]).localeCompare(String(b[key]), 'en', { numeric: true }))

  return { rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: found.length }
}

export const getQueryClient = defineQueryClient(() => new QueryClient())

import { cx, For } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { useLoaderData } from '@pyreon/router'
import { Link } from '@pyreon/zero/link'

import { formatDate, formatMoney } from '../../../lib/format'
import { type Invoice, invoiceTotal } from '../../../lib/models'

export const meta = { title: 'Invoices' }

export default function Invoices() {
  useHead({ title: meta.title })

  // Loaded on the server by `index.server.ts`.
  const data = useLoaderData<{ invoices: Invoice[] }>()

  return (
    <>
      <div class="app-page-header">
        <h1>Invoices</h1>
        <button class="btn btn-primary">New invoice</button>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>Number</th>
            <th>Customer</th>
            <th>Total</th>
            <th>Status</th>
            <th>Issued</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <For
            each={() => data().invoices}
            by={(inv) => inv.id}
          >
            {(inv) => (
              <tr>
                <td>
                  <Link href={`/app/invoices/${inv.id}`}>{inv.number}</Link>
                </td>
                <td>{inv.customer.name}</td>
                <td>${formatMoney(invoiceTotal(inv))}</td>
                <td>
                  <span class={cx(['pill', inv.status])}>{inv.status}</span>
                </td>
                <td>{formatDate(inv.issuedAt)}</td>
                <td>
                  <Link
                    href={`/app/invoices/${inv.id}`}
                    class="btn btn-secondary"
                  >
                    Open →
                  </Link>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </>
  )
}

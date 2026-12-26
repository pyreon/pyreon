/**
 * The row shapes the dashboard shows, and the helpers that need nothing else.
 * Safe to import from pages: `db.ts`, which reads the rows, is server-only.
 *
 * Dates are ISO strings: the rows travel to the browser as JSON.
 */

export interface User {
  id: string
  email: string
  name: string
  role: 'admin' | 'member'
  createdAt: string
}

export interface InvoiceItem {
  description: string
  qty: number
  unitPrice: number
}

export interface Invoice {
  id: string
  number: string
  customer: { name: string; email: string; address: string }
  items: InvoiceItem[]
  status: 'draft' | 'pending' | 'paid'
  issuedAt: string
}

export function invoiceTotal(inv: Invoice): number {
  return inv.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0)
}

import type { Invoice, User } from './models'

/**
 * In-memory data layer. SERVER-ONLY: the `.server.ts` loaders next to the pages
 * call it. Holds users + invoices in module state, so every dev-server restart
 * resets the data.
 *
 * The functions (`listUsers`, `listInvoices`, `invoiceById`) are the contract
 * the loaders consume. Each takes the visitor's request, because a real backend
 * decides from it which rows the visitor may see; this stub shows the same demo
 * rows to every signed-in visitor. Scaffold with
 * `bun create @pyreon/zero --template dashboard --integrations supabase` to get
 * a Supabase-backed implementation that returns the same row shapes: the loaders
 * and pages don't need to change.
 */

const users: User[] = [
  {
    id: 'u_1',
    email: 'demo@example.com',
    name: 'Demo User',
    role: 'admin',
    createdAt: '2026-01-04T00:00:00.000Z',
  },
  {
    id: 'u_2',
    email: 'alice@example.com',
    name: 'Alice Jensen',
    role: 'member',
    createdAt: '2026-02-11T00:00:00.000Z',
  },
  {
    id: 'u_3',
    email: 'bob@example.com',
    name: 'Bob Patel',
    role: 'member',
    createdAt: '2026-03-19T00:00:00.000Z',
  },
]

const invoices: Invoice[] = [
  {
    id: 'inv_1001',
    number: 'INV-1001',
    customer: {
      name: 'Acme Corp',
      email: 'ap@acme.com',
      address: '100 Main St, Springfield',
    },
    items: [
      { description: 'Pro plan — annual', qty: 1, unitPrice: 1188 },
      { description: 'Setup assistance', qty: 2, unitPrice: 250 },
    ],
    status: 'paid',
    issuedAt: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'inv_1002',
    number: 'INV-1002',
    customer: {
      name: 'Globex Industries',
      email: 'billing@globex.io',
      address: '55 Tech Plaza, Capital City',
    },
    items: [{ description: 'Team plan — quarterly', qty: 1, unitPrice: 297 }],
    status: 'pending',
    issuedAt: '2026-04-15T00:00:00.000Z',
  },
  {
    id: 'inv_1003',
    number: 'INV-1003',
    customer: {
      name: 'Initech LLC',
      email: 'finance@initech.com',
      address: '9 TPS Way, Houston',
    },
    items: [
      { description: 'Enterprise plan — monthly', qty: 1, unitPrice: 599 },
      { description: 'Priority support', qty: 1, unitPrice: 199 },
    ],
    status: 'draft',
    issuedAt: '2026-04-22T00:00:00.000Z',
  },
]

export async function listUsers(_request: Request | undefined): Promise<User[]> {
  return [...users]
}

export async function listInvoices(_request: Request | undefined): Promise<Invoice[]> {
  return [...invoices]
}

export async function invoiceById(
  _request: Request | undefined,
  id: string,
): Promise<Invoice | undefined> {
  return invoices.find((i) => i.id === id)
}

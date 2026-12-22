import type { LoaderContext } from '@pyreon/router'

import { listInvoices, listUsers } from '../../lib/db'

export async function serverLoader(ctx: LoaderContext) {
  const [users, invoices] = await Promise.all([listUsers(ctx.request), listInvoices(ctx.request)])

  return { users, invoices }
}

import type { LoaderContext } from '@pyreon/router'

import { listInvoices } from '../../../lib/db'

export async function serverLoader(ctx: LoaderContext) {
  return { invoices: await listInvoices(ctx.request) }
}

import type { LoaderContext } from '@pyreon/router'

import { invoiceById } from '../../../lib/db'

export async function serverLoader(ctx: LoaderContext) {
  const { id } = ctx.params

  return { invoice: id === undefined ? null : ((await invoiceById(ctx.request, id)) ?? null) }
}

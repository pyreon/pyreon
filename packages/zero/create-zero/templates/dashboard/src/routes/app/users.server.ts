import type { LoaderContext } from '@pyreon/router'

import { listUsers } from '../../lib/db'

export async function serverLoader(ctx: LoaderContext) {
  return { users: await listUsers(ctx.request) }
}

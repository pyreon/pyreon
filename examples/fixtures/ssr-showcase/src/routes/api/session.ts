import type { ApiContext } from '@pyreon/zero/api-routes'
import { getSession } from '@pyreon/zero/session'

/** Signs the visitor in: `requireUser` asks for a `userId` in the session. */
export async function POST(ctx: ApiContext) {
  await getSession(ctx).set('userId', 'ada')

  return new Response(null, { status: 204 })
}

import type { ApiContext } from '@pyreon/zero/api-routes'
import { getSession } from '@pyreon/zero/session'

/** Ends the session, for an app that signs out with a request of its own. */
export async function DELETE({ request }: ApiContext): Promise<Response> {
  await getSession({ request }).destroy()

  return new Response(null, { status: 204 })
}

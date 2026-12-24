import type { ApiContext } from '@pyreon/zero/api-routes'
import { userOf } from '../../server-session'

let waiting = 0

/**
 * What belongs to the visitor, named by `part`. `ms` answers late, and with the
 * visitor of the moment the request was made. Without `part`: how many of those
 * late answers are still to come.
 */
export async function GET({ request }: ApiContext): Promise<Response> {
  const query = new URL(request.url).searchParams
  const part = query.get('part')
  if (part === null) return Response.json({ waiting })
  const user = userOf(request)
  if (user === undefined) return new Response('Sign in first', { status: 401 })
  const ms = Number(query.get('ms') ?? 0)
  waiting++
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
  waiting--

  return new Response(`${user}'s ${part}`)
}

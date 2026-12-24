import { getSession } from '@pyreon/zero/session'

export const GET = ({ request }: { request: Request }) => Response.json({ user: getSession({ request }).get('userId') ?? null })

export async function POST({ request }: { request: Request }) {
  await getSession({ request }).set('userId', 'u2')

  return Response.json({})
}

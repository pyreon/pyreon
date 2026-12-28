import type { LoaderContext } from '@pyreon/router'
import { redirect } from '@pyreon/router'
import { userOf } from '../server-session'

export async function serverLoader({ request }: LoaderContext) {
  const user = userOf(request!)
  if (user === undefined) throw redirect('/login')

  return { user, text: `${user}'s loader data` }
}

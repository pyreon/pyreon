import type { LoaderContext } from '@pyreon/router'
import { redirect } from '@pyreon/router'
import { getSession } from '@pyreon/zero/session'

/** A page that signs out whoever opens it: by a link, without JavaScript too. */
export async function serverLoader({ request }: LoaderContext) {
  await getSession({ request }).destroy()
  throw redirect('/login')
}

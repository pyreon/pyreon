import type { LoaderContext } from '@pyreon/router'
import { getSession } from '@pyreon/zero/session'

export async function serverLoader({ request }: LoaderContext & { request: Request }) {
  return { user: getSession<{ userId: string }>({ request }).get('userId') ?? 'nobody' }
}

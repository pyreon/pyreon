import type { LoaderContext } from '@pyreon/router'
import { redirect } from '@pyreon/router'
import { getSession } from '@pyreon/zero/session'

export async function serverLoader({ request }: LoaderContext) {
  const session = getSession<{ userId?: string; visits?: number }>({ request })
  await session.set('visits', (session.get('visits') ?? 0) + 1)
  // #5176: a loader that writes and then redirects (a login loader).
  if (new URL(request.url).searchParams.has('then-redirect')) throw redirect('/')

  return { user: session.get('userId') ?? null }
}

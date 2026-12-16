import type { LoaderContext } from '@pyreon/router'
import { getSession } from '@pyreon/zero/session'

export async function serverLoader({ request }: LoaderContext) {
  const session = getSession<{ userId?: string; visits?: number }>({ request })
  await session.set('visits', (session.get('visits') ?? 0) + 1)

  return { user: session.get('userId') ?? null }
}

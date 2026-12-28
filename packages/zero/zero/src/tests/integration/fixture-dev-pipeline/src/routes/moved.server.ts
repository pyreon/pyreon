import type { LoaderContext } from '@pyreon/router'
import { redirect } from '@pyreon/router'

export function serverLoader({ request }: LoaderContext) {
  throw redirect(new URL(request.url).searchParams.get('to') ?? '/')
}

import type { LoaderContext } from '@pyreon/router'

/** The user of an app that has no session of zero's: its own cookie, read by hand. */
export const serverLoader = ({ request }: LoaderContext) => /who=([^;]+)/.exec(request!.headers.get('cookie') ?? '')?.[1] ?? null

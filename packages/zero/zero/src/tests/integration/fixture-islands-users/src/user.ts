import type { LoaderContext } from '@pyreon/router'

/** Who is signed in: a cookie, read by hand. */
export const userOf = ({ request }: LoaderContext): string => /user=([^;]+)/.exec(request?.headers.get('cookie') ?? '')?.[1] ?? 'nobody'

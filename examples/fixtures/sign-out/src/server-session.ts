import { getSession } from '@pyreon/zero/session'

/** The name the visitor signed in with: every piece of their data contains it. */
export const userOf = (request: Request): string | undefined => getSession<{ userId: string }>({ request }).get('userId')

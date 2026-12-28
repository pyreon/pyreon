/** The environment variable with the secret of `revalidateHandler`. `vercelAdapter().revalidate()` sends the same one. */
export const REVALIDATE_SECRET = 'PYREON_REVALIDATE_SECRET'

/** Its name before 0.60. It is not read as a secret any more. */
const FORMER_NAME = 'VERCEL_REVALIDATE_TOKEN'

/** The secret in `process.env[name]`, `undefined` when there is none. White space around it is no part of it, as in the header it is compared with. */
export const readRevalidateSecret = (name: string = REVALIDATE_SECRET): string | undefined => process.env[name]?.trim() || undefined

/** What a message about the missing secret adds when only its former name is set, or `''`. */
export const renamedSecretHint = (name: string): string =>
  name === REVALIDATE_SECRET && process.env[FORMER_NAME]
    ? ` ${FORMER_NAME} is set, but its name is ${REVALIDATE_SECRET} since 0.60: rename the variable.`
    : ''

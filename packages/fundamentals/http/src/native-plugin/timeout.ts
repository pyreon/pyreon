// `@pyreon/http`'s request deadline, decided the way the web client decides it, read at compile time.

import { literalScalar } from '@pyreon/native-compiler/plugin-api'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

/**
 * A `timeoutMs` as written: milliseconds, `false` (no deadline), or `'nonliteral'` (a value the compiler cannot read,
 * named at the call and skipped, so the next level — declaration, client, the web's default — decides).
 */
export type TimeoutSetting = number | false | 'nonliteral'

/** The web client's default deadline (`DEFAULT_TIMEOUT` in `client.ts`), applied when no level sets one. */
export const WEB_DEFAULT_TIMEOUT_MS = 30_000

export function readTimeout(node: AnyNode | undefined): TimeoutSetting {
  const v = literalScalar(node)
  if (v === false) return false
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v

  return 'nonliteral'
}

/**
 * The deadline from the levels in order (the call, the declaration, the client): the first that sets one decides, and
 * `false` there means no deadline. A non-literal value is named through `warn` and skipped, so the next level decides;
 * when none sets one, the web client's default applies.
 */
export function decideTimeoutMs(levels: readonly [string, TimeoutSetting | undefined][], warn: (message: string) => void): number | undefined {
  for (const [where, setting] of levels) {
    if (setting === undefined) continue
    if (setting === 'nonliteral') {
      warn(`${where}'s \`timeoutMs\` is not a literal number of milliseconds (or \`false\`), so iOS and Android cannot read it; the next level decides the deadline.`)
      continue
    }

    return setting === false ? undefined : setting
  }

  return WEB_DEFAULT_TIMEOUT_MS
}

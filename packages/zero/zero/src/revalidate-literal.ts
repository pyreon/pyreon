/**
 * The ONE reader of a route's `export const revalidate` literal, shared by the
 * runtime route inliner (`fs-router.ts`, `meta.revalidate`) and the build
 * manifest (`ssg-plugin.ts`, `_pyreon-revalidate.json`), so the two can never
 * disagree.
 *
 * Valid: a finite JSON number >= 0 (`60`, `0.5`, `1e3`) or `false`. `0` means
 * never cached, `false` cached until explicitly revalidated.
 */

/** Anchored as a whole: a number literal (decimal / exponent) or `false`, nothing before or after. */
const REVALIDATE_LITERAL = /^(?:(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?|false)$/

/** The value of a `revalidate` literal, or `null` when it is not a valid one. */
export function parseRevalidateLiteral(literal: string): number | false | null {
  const source = literal.trim()
  if (!REVALIDATE_LITERAL.test(source)) return null
  if (source === 'false') return false
  const value = Number(source)

  return Number.isFinite(value) && value >= 0 ? value : null
}

/** The `[Pyreon]` build error for a route whose `revalidate` is not a valid literal. */
export function invalidRevalidateError(filePath: string, literal: string | undefined): Error {
  const what = literal === undefined ? 'a computed expression' : `\`${literal.trim()}\``

  return new Error(
    `[Pyreon] Route "${filePath}" exports \`revalidate\` as ${what}. It must be a number literal of seconds >= 0 ` +
      '(`0` = never cached) or `false` (cached until explicitly revalidated), e.g. `export const revalidate = 60`: ' +
      'the build manifest and the runtime cache both read the literal, without running the module.',
  )
}

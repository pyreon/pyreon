/**
 * A route's `revalidate` value is read ONCE, from the AST, by
 * `readRevalidateExport` (`@pyreon/compiler`, shared with the lint rule) at
 * route scan; the scan records it NORMALISED (`86_400` → `"86400"`) as
 * `revalidateLiteral`. This parser reads that normalised string back for the
 * build manifest, and refuses anything that is not one (a hand-built
 * `FileRoute`).
 *
 * Valid: a finite number >= 0 (`60`, `0.5`, `1000`) or `false`. `0` means
 * never cached, `false` cached until explicitly revalidated.
 */
import type { RevalidateExport } from '@pyreon/compiler/fs-route-convention'
import { revalidateExportProblem } from '@pyreon/compiler/fs-route-convention'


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

/** The `[Pyreon]` build error for a route whose `revalidate` export is not a valid value. */
export function invalidRevalidateError(filePath: string, result: Exclude<RevalidateExport, { status: 'value' }>): Error {
  return new Error(`[Pyreon] Route "${filePath}": ${revalidateExportProblem(result)}`)
}

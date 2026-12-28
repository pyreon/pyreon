/**
 * `migratePyreonCode` — auto-fix the mechanically-safe Pyreon footguns.
 *
 * The parallel to `migrateReactCode` (which rewrites React → Pyreon): this
 * rewrites Pyreon-footgun → correct-Pyreon. Only the UNAMBIGUOUS,
 * purely-mechanical footguns are auto-fixed — a codemod that mangles code is
 * worse than none:
 *
 *   - `signal-write-as-call`      `sig(v)`                    → `sig.set(v)`
 *   - `for-with-key`              `<For key={fn}>`            → `<For by={fn}>`
 *   - `as-unknown-as-vnodechild`  `x as unknown as VNodeChild`→ `x`
 *
 * The detector decides where that is safe (`pyreon-names.ts`): the name must be
 * Pyreon's by its import, and the change must keep what the code does. This
 * module applies the edits that the findings bring, so a finding is `fixable`
 * exactly when it is repaired here.
 *
 * Every other detected footgun (props-destructured, on-click-undefined,
 * raw-add-event-listener, date-math-random-id, …) needs human judgement and is
 * returned in `remaining`, untouched.
 *
 * No two edits overlap, and a repaired shape is no longer a footgun, so a second
 * run changes nothing.
 */

import { findPyreonPatterns, type PyreonDiagnosticCode } from './pyreon-intercept'
import type { SourceOptions } from './pyreon-names'

/** Footgun codes `migratePyreonCode` can auto-fix. */
export const AUTO_FIXABLE_PYREON_CODES: ReadonlySet<PyreonDiagnosticCode> = new Set<PyreonDiagnosticCode>(
  ['signal-write-as-call', 'for-with-key', 'as-unknown-as-vnodechild'],
)

export interface PyreonMigrationChange {
  code: PyreonDiagnosticCode
  /** 1-based line. */
  line: number
  /** 0-based column. */
  column: number
  /** The source text that was replaced. */
  before: string
  /** The replacement text. */
  after: string
  /** One-line human summary. */
  description: string
}

export interface PyreonRemainingIssue {
  code: PyreonDiagnosticCode
  line: number
  message: string
}

export interface PyreonMigrationResult {
  /** The rewritten source (unchanged when there was nothing to fix). */
  code: string
  /** Applied fixes, top-to-bottom. */
  changes: PyreonMigrationChange[]
  /** Detected footguns that were not fixed — need a human. */
  remaining: PyreonRemainingIssue[]
}

/**
 * Auto-fix the mechanically-safe Pyreon footguns in `source`.
 *
 * @param source    Source text (`.tsx` / `.jsx` / `.ts`).
 * @param filename  Parse-mode hint (`.tsx` → JSX). Default `component.tsx`.
 * @param options   `isExcerpt` for a part of a file, whose imports can be missing.
 */
export function migratePyreonCode(
  source: string,
  filename = 'component.tsx',
  options?: SourceOptions,
): PyreonMigrationResult {
  const { diagnostics, edits } = findPyreonPatterns(source, filename, options)
  const changes: PyreonMigrationChange[] = []
  const remaining: PyreonRemainingIssue[] = []
  let code = ''
  let copied = 0
  // Findings come top-to-bottom, and an edit inside of another one's text starts after it.
  const repairs = diagnostics.flatMap((found) => {
    const edit = edits.get(found)
    if (edit) return [{ found, edit }]
    remaining.push({ code: found.code, line: found.line, message: found.message })

    return []
  })
  for (const { found, edit } of repairs) {
    const { before, after, description } = edit
    changes.push({ code: found.code, line: found.line, column: found.column, before, after, description })
  }
  for (const { edit } of repairs.sort((a, b) => a.edit.start - b.edit.start)) {
    code += source.slice(copied, edit.start) + edit.text
    copied = edit.end
  }

  return { code: code + source.slice(copied), changes, remaining }
}

/**
 * Issue shape — Pyreon's i18n-flavoured extension of the Standard Schema
 * `Issue` interface. Native StdSchema consumers see the spec shape
 * (`message`, `path`); Pyreon-aware consumers additionally see `code` /
 * `key` / `params` / `fallback` and can route through `formatErrors(t)`.
 *
 * Every built-in check emits issues with all four Pyreon fields populated.
 * User-defined `.refine()` calls accept the same shape.
 */

import type { PyreonIssue } from '../types'

export type { PyreonIssue }

/**
 * Path segment — accepts both bare PropertyKey AND StdSchema's
 * `{ key }` wrapper. Different libs emit different shapes.
 */
export type PathSegment = PropertyKey | { readonly key: PropertyKey }

/**
 * Snapshot a parse path into a FRESH array for an issue.
 *
 * `ctx.path` is mutated (push/pop) throughout a parse, so an issue must hold a
 * copy. At the root that path is the frozen `EMPTY_PATH` sentinel, and in JSC
 * `slice()` on a FROZEN array leaves the fast copy path: it measured ~40% of a
 * scalar type-mismatch parse. An empty literal is the same value (a fresh,
 * mutable, unshared array) without that cost.
 */
export function snapshotPath(path: ReadonlyArray<PathSegment>): PathSegment[] {
  return path.length === 0 ? [] : path.slice()
}

/**
 * Build a Pyreon-flavoured issue with all four metadata fields. Used by
 * primitive type checks and built-in constraint checks. Caller is
 * responsible for passing the current path.
 */
export function makeIssue(opts: {
  message: string
  code: string
  path: ReadonlyArray<PathSegment>
  key?: string
  params?: Readonly<Record<string, unknown>>
  fallback?: string
}): PyreonIssue {
  const out: PyreonIssue = {
    message: opts.message,
    // SNAPSHOT the path — `ctx.path` is a single array mutated (push/pop)
    // throughout the parse, so an issue must capture a copy, not a live
    // reference (otherwise it reads back as `[]` after the parse unwinds).
    path: snapshotPath(opts.path),
  }
  if (opts.code !== undefined) (out as { code?: string }).code = opts.code
  if (opts.key !== undefined) (out as { key?: string }).key = opts.key
  if (opts.params !== undefined) (out as { params?: Readonly<Record<string, unknown>> }).params = opts.params
  if (opts.fallback !== undefined) (out as { fallback?: string }).fallback = opts.fallback
  return out
}

/**
 * Type-mismatch issue. Built-in for every primitive type-check.
 */
export function typeIssue(
  expected: string,
  actual: unknown,
  path: ReadonlyArray<PathSegment>,
): PyreonIssue {
  const actualType = describeType(actual)
  // Built ONCE and used for both fields — `fallback` and `message` are the
  // same English string here, and evaluating the template twice concatenated
  // it twice on every type failure.
  const text = `Expected ${expected}, received ${actualType}`
  return makeIssue({
    code: 'wrong_type',
    key: `validate.${expected}.required`,
    params: { expected, actual: actualType },
    fallback: text,
    message: text,
    path,
  })
}

function describeType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  const t = typeof value
  if (t === 'object') return 'object'
  return t
}

/**
 * Thrown by `schema.parseOrThrow()`. Aggregates all issues from a parse
 * failure into a single Error subclass so callers can `instanceof` check.
 *
 * It is NOT a field-issue carrier: a `parseOrThrow` that failed on response
 * data must not land on a form's fields. To show a parse failure on fields,
 * convert explicitly: `toFieldIssues(err.issues)` (`@pyreon/validation/issues`).
 * (The per-field error STRING type is `FieldError`; the name `ValidationError`
 * means only this class.)
 */
export class ValidationError extends Error {
  readonly issues: ReadonlyArray<PyreonIssue>

  constructor(issues: ReadonlyArray<PyreonIssue>) {
    const first = issues[0]
    const head = first
      ? `${first.path && first.path.length > 0 ? joinIssuePath(first.path) + ': ' : ''}${first.message}`
      : 'validation failed'
    const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : ''
    super(`[Pyreon] ${head}${more}`)
    this.name = 'ValidationError'
    this.issues = issues
  }
}

/**
 * An issue path as the stack's dotted key (`['address', 'city']` /
 * `[{ key: 'address' }, …]` → `'address.city'`, empty → `''`). The format is
 * `@pyreon/validation`'s `flattenIssuePath`; this package keeps its own copy so
 * its main entry imports no sibling at run time, and
 * `tests/issue-path-format.test.ts` locks the two together.
 */
export function joinIssuePath(path: ReadonlyArray<PathSegment> | undefined): string {
  if (!path || path.length === 0) return ''
  let out = ''
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!
    const seg = typeof p === 'object' && p !== null ? String(p.key) : String(p)
    out = i === 0 ? seg : `${out}.${seg}`
  }

  return out
}

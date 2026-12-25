import type { FieldError, FieldIssue } from './types'

/**
 * Flatten a Standard Schema issue path to the canonical dot-string key
 * (`["address","city"]` / `[{key:"address"},{key:"city"}]` → `"address.city"`;
 * absent/empty → `""`, the whole-form key).
 *
 * The definition of the path format: every consumer (form's schema-error
 * routing, store/state-tree parse errors, zero's action issues) keys on it, so
 * a drifted copy would silently mis-route errors. `@pyreon/validate` keeps its
 * own join (no runtime import of this package) and a test locks it to this one.
 */
export function flattenIssuePath(
  path: ReadonlyArray<PropertyKey | { key: PropertyKey }> | undefined,
): string {
  if (!path || path.length === 0) return ''
  let out = ''
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!
    const seg = typeof p === 'object' && p !== null ? String(p.key) : String(p)
    out = i === 0 ? seg : `${out}.${seg}`
  }
  return out
}

/**
 * A schema's issues as {@link FieldIssue}s: the path through
 * {@link flattenIssuePath}, the message, and the library's `code` when it is a
 * string. Used by the adapters and `wrapStandardSchema`.
 *
 * There are two issue → `FieldIssue` paths, on purpose. This one is lean
 * because it ships in every adapter import (folding it into the other costs
 * ~220 B gzip per adapter). The other is `toFieldIssue` in
 * `@pyreon/validation/issues`, behind `toFieldIssues` (lenient, also `key` /
 * primitive `params`) and `fieldIssuesOf` (a carrier's list, checked whole and
 * bounded). On the same well-formed issue both give the same `path`, `message`
 * and `code` (symbol path keys included): `field-issues.test.ts` checks it, so
 * they cannot drift.
 */
export function libraryIssues(
  issues: ReadonlyArray<{ readonly path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> | undefined; readonly message: string; readonly code?: unknown }>,
): FieldIssue[] {
  return issues.map((i) => {
    const issue: FieldIssue = { path: flattenIssuePath(i.path), message: i.message }
    return typeof i.code === 'string' ? { ...issue, code: i.code } : issue
  })
}

/**
 * A fresh, EMPTY error record with a NULL prototype. Every per-field error
 * record this package builds starts here: on a plain `{}`, `errors.constructor`
 * / `errors.toString` read as inherited functions (a field with that name looks
 * like it already has an "error", so its real one is never stored, and a
 * consumer reading an absent field gets a function back), and assigning
 * `errors['__proto__']` re-points the prototype instead of storing the message.
 */
export function emptyErrors<TValues>(): Partial<Record<keyof TValues, FieldError>> {
  return Object.create(null) as Partial<Record<keyof TValues, FieldError>>
}

/** A null-prototype record carrying one form-level (`''`) error from a thrown value. */
export function formLevelError<TValues>(err: unknown): Partial<Record<keyof TValues, FieldError>> {
  const errors = emptyErrors<Record<string, unknown>>() as Record<string, FieldError>
  errors[''] = err instanceof Error ? err.message : String(err)
  return errors as Partial<Record<keyof TValues, FieldError>>
}

/**
 * Convert issues into a flat field → error record: a `FieldIssue`'s string
 * path is the key as it is, a Standard Schema path goes through
 * {@link flattenIssuePath} (`["address", "city"]` → `"address.city"`). When
 * several issues share a path, the first message wins. The record has a null
 * prototype (see {@link emptyErrors}).
 */
export function issuesToRecord<TValues extends Record<string, unknown>>(
  issues: ReadonlyArray<{
    readonly path?: string | ReadonlyArray<PropertyKey | { key: PropertyKey }> | undefined
    readonly message: string
  }>,
): Partial<Record<keyof TValues, FieldError>> {
  const errors = emptyErrors<TValues>()
  for (const issue of issues) {
    const key = (typeof issue.path === 'string' ? issue.path : flattenIssuePath(issue.path)) as keyof TValues
    // First error per field wins
    if (errors[key] === undefined) {
      errors[key] = issue.message
    }
  }
  return errors
}

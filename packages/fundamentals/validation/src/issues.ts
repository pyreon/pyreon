import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { FieldIssue, FieldIssueParams } from './types'
import { flattenIssuePath } from './utils'

/**
 * The protocol key of a value that CARRIES field issues without having an
 * `issues` property of its own — zero's `ActionFailure` (the issues are in its
 * `data`). The value under the key is a method returning the
 * raw candidate list; {@link fieldIssuesOf} validates every entry.
 *
 * A `Symbol.for` key, so a package can implement the protocol WITHOUT
 * importing this one (no runtime dependency, no bytes for apps that do not use
 * forms): `[Symbol.for('pyreon.fieldIssues')]() { return … }`.
 */
export const FIELD_ISSUES: unique symbol = Symbol.for('pyreon.fieldIssues') as never

type RawPath = ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value) as unknown

  return proto === Object.prototype || proto === null
}

/** Primitive params only (a null-prototype copy), or `undefined` when none survive. */
function readParams(value: unknown): FieldIssueParams | undefined {
  if (!isPlainRecord(value)) return undefined
  let out: Record<string, string | number | boolean | null> | undefined
  for (const name of Object.keys(value)) {
    const v = value[name]
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
      out ??= Object.create(null) as Record<string, string | number | boolean | null>
      out[name] = v
    }
  }

  return out
}

function readPath(value: unknown): string | undefined {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return undefined
  for (const seg of value as unknown[]) {
    const key = typeof seg === 'object' && seg !== null ? (seg as { key?: unknown }).key : seg
    if (typeof key !== 'string' && typeof key !== 'number') return undefined
  }

  return flattenIssuePath(value as RawPath)
}

/**
 * One raw issue as a {@link FieldIssue}, or `undefined` when it is not one.
 * Reads ONLY `path` / `message` / `code` / `key` / `params`, and only their
 * primitive forms: an issue from a network body or a thrown value can carry
 * nothing else into a form.
 */
function toFieldIssue(raw: unknown): FieldIssue | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.message !== 'string') return undefined
  const path = readPath(r.path)
  if (path === undefined) return undefined
  const issue: { path: string; message: string; code?: string; key?: string; params?: FieldIssueParams } = {
    path,
    message: r.message,
  }
  if (typeof r.code === 'string') issue.code = r.code
  if (typeof r.key === 'string') issue.key = r.key
  const params = readParams(r.params)
  if (params !== undefined) issue.params = params

  return issue
}

/**
 * Flatten Standard Schema issues (zod, valibot, arktype, `@pyreon/validate`, …)
 * into {@link FieldIssue}s: THE one flattener, so every producer agrees on the
 * path format (`['address', 'city']` / `[{ key: 'address' }, …]` → `'address.city'`,
 * no path → `''`). `code` / `key` / `params` are kept when the library sets them
 * (primitive params only). Order is preserved; nothing is merged.
 *
 * @example
 * const result = await schema['~standard'].validate(input)
 * if (result.issues) return { issues: toFieldIssues(result.issues) }
 */
export function toFieldIssues(issues: ReadonlyArray<StandardSchemaV1.Issue>): FieldIssue[] {
  const out: FieldIssue[] = []
  for (const raw of issues) {
    const issue = toFieldIssue(raw)
    if (issue !== undefined) out.push(issue)
  }

  return out
}

/** A value's own `issues`, else the body issues of a 4xx HTTP error. */
function rawIssues(value: object): unknown {
  const v = value as { issues?: unknown; status?: unknown; body?: unknown }
  if (v.issues !== undefined) return v.issues
  if (typeof v.status !== 'number' || v.status < 400 || v.status >= 500) return undefined
  const body = v.body

  return typeof body === 'object' && body !== null ? (body as { issues?: unknown }).issues : undefined
}

/**
 * The field issues a value carries, or `undefined` when it carries none.
 *
 * Recognised carriers, in order:
 *  1. a value implementing {@link FIELD_ISSUES} (zero's `ActionFailure`);
 *  2. a value with an `issues` array — `@pyreon/validate`'s `ValidationError`,
 *     a zod / valibot error, zero's `ActionInputError`, a `{ issues }` body;
 *  3. an HTTP client error: a numeric 4xx `status` and a `body` with an
 *     `issues` array (`@pyreon/http`'s `ClientError` for a 422 `{ issues }`).
 *     A 5xx carries none: the server failed, not the input.
 *
 * Every entry is validated as in {@link toFieldIssues}; entries that are not
 * issues are dropped, and a carrier with no valid entry answers `undefined`.
 * Structural on purpose: the carriers need no import of this package.
 *
 * @example
 * try { await api.createPost(values) } catch (err) {
 *   const issues = fieldIssuesOf(err)
 *   if (issues) form.setIssues(issues)
 *   else throw err
 * }
 */
export function fieldIssuesOf(value: unknown): FieldIssue[] | undefined {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return undefined
  const carrier = (value as { [FIELD_ISSUES]?: unknown })[FIELD_ISSUES]
  const raw = typeof carrier === 'function' ? (carrier as () => unknown).call(value) : rawIssues(value)
  if (!Array.isArray(raw)) return undefined
  const issues = toFieldIssues(raw as StandardSchemaV1.Issue[])

  return issues.length > 0 ? issues : undefined
}

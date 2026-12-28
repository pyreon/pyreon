import type { StandardSchemaV1 } from './standard-schema'
import type { FieldIssue, FieldIssueParams } from './types'
import { flattenIssuePath } from './utils'

/**
 * The protocol key of a field-issue CARRIER: a method that returns the raw
 * issue list. Only a value that implements it carries field issues — zero's
 * `ActionFailure` (a `fail(422, { issues })`, on the server and as the
 * browser's direct-call result) and `@pyreon/http`'s `ClientError` for a
 * 400 / 422 whose body is `{ issues: [...] }` (after its opt-in
 * `carryFieldIssues()`). A plain object with an `issues`
 * property is data, never a carrier, so a list a server returns is not
 * mistaken for a form's errors. A thrown `@pyreon/validate` `ValidationError`
 * or a zod error is not a carrier either: convert with `toFieldIssues`.
 *
 * A `Symbol.for` key, so a package implements it WITHOUT importing this one
 * (no runtime dependency, no bytes for apps that do not route issues):
 * `[Symbol.for('pyreon.fieldIssues')]() { return … }`.
 */
export const FIELD_ISSUES: unique symbol = Symbol.for('pyreon.fieldIssues') as never

/** The most issues {@link fieldIssuesOf} accepts from one carrier; more rejects the whole list. */
export const MAX_FIELD_ISSUES = 1000
/** The deepest issue path {@link fieldIssuesOf} accepts (segments); deeper rejects the whole list. */
export const MAX_ISSUE_PATH_DEPTH = 32
/** The longest issue path segment {@link fieldIssuesOf} accepts (characters); longer rejects the whole list. */
export const MAX_ISSUE_PATH_SEGMENT = 256
/** The longest issue message {@link fieldIssuesOf} accepts (characters); longer rejects the whole list. */
export const MAX_ISSUE_MESSAGE = 2000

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

/** A segment within the bounds (`bounded`), or any string / number segment. */
function okSegment(seg: string, bounded: boolean): boolean {
  return !bounded || seg.length <= MAX_ISSUE_PATH_SEGMENT
}

function readPath(value: unknown, bounded: boolean): string | undefined {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') {
    if (!bounded) return value
    const segs = value.split('.')

    return segs.length <= MAX_ISSUE_PATH_DEPTH && segs.every((seg) => okSegment(seg, true)) ? value : undefined
  }
  if (!Array.isArray(value) || (bounded && value.length > MAX_ISSUE_PATH_DEPTH)) return undefined
  for (const seg of value as unknown[]) {
    const key = typeof seg === 'object' && seg !== null ? (seg as { key?: unknown }).key : seg
    // A symbol key cannot cross the network; in process it flattens the way `libraryIssues` does.
    if (typeof key !== 'string' && typeof key !== 'number' && (bounded || typeof key !== 'symbol')) return undefined
    if (!okSegment(String(key), bounded)) return undefined
  }

  return flattenIssuePath(value as RawPath)
}

/**
 * One raw issue as a {@link FieldIssue}, or `undefined` when it is not one.
 * Reads ONLY `path` / `message` / `code` / `key` / `params`, and only their
 * primitive forms: an issue from a network body or a thrown value can carry
 * nothing else into a form. `bounded`: the path and message must also be within
 * the `MAX_ISSUE_*` limits (anything that may have crossed the network).
 */
function toFieldIssue(raw: unknown, bounded: boolean): FieldIssue | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  if (typeof r.message !== 'string' || (bounded && r.message.length > MAX_ISSUE_MESSAGE)) return undefined
  const path = readPath(r.path, bounded)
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
 * Standard Schema issues (zod, valibot, arktype, `@pyreon/validate`, …) as
 * {@link FieldIssue}s, keeping `code` / `key` / primitive `params` when the
 * library sets them. For issues your own process produced (a schema you ran):
 * an entry that is not an issue is dropped, and no size limit applies. Paths
 * go through `flattenIssuePath`, so every producer agrees on the format
 * (`['address', 'city']` / `[{ key: 'address' }, …]` → `'address.city'`, no
 * path → `''`). Order is preserved; nothing is merged.
 *
 * @example
 * const result = await schema['~standard'].validate(input)
 * if (result.issues) return { issues: toFieldIssues(result.issues) }
 */
export function toFieldIssues(issues: ReadonlyArray<StandardSchemaV1.Issue>): FieldIssue[] {
  const out: FieldIssue[] = []
  for (const raw of issues) {
    const issue = toFieldIssue(raw, false)
    if (issue !== undefined) out.push(issue)
  }

  return out
}

/**
 * The field issues a CARRIER holds, or `undefined` when `value` is not a
 * carrier or its list is not acceptable.
 *
 * A carrier implements {@link FIELD_ISSUES}; nothing else counts (a plain
 * `{ issues }` object is data). Its list may have crossed the network, so it
 * is checked as a whole: every entry must be an issue (`path`, `message`,
 * optional string `code` / `key`, primitive `params`), there are at most
 * {@link MAX_FIELD_ISSUES} of them, and each path and message is within
 * {@link MAX_ISSUE_PATH_DEPTH} / {@link MAX_ISSUE_PATH_SEGMENT} /
 * {@link MAX_ISSUE_MESSAGE}. One entry that fails rejects the whole list (it is
 * not truncated), so the caller handles the value as an ordinary error.
 *
 * @example
 * try { await api.createPost(values) } catch (err) {
 *   const issues = fieldIssuesOf(err)
 *   if (!issues) throw err
 *   showErrors(issues)
 * }
 */
export function fieldIssuesOf(value: unknown): FieldIssue[] | undefined {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return undefined
  const carrier = (value as { [FIELD_ISSUES]?: unknown })[FIELD_ISSUES]
  if (typeof carrier !== 'function') return undefined
  const raw: unknown = (carrier as () => unknown).call(value)
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FIELD_ISSUES) return undefined
  const out: FieldIssue[] = []
  for (const entry of raw as unknown[]) {
    const issue = toFieldIssue(entry, true)
    if (issue === undefined) return undefined
    out.push(issue)
  }

  return out
}

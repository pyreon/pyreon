/**
 * `@pyreon/http/schema` — Tier-2 (Standard Schema) support.
 *
 * ## Why this is a SEPARATE entry
 *
 * The core never imports a validation library. Schema support is injected
 * as a {@link SchemaResolver}, so the code below is reachable only if you
 * actually import it — which is what makes "optional validation" a real
 * byte-level guarantee rather than a documentation claim. A runtime
 * `if (isSchema(x))` branch inside the core would keep this module alive
 * in every consumer bundle even when unused, because tree-shaking works on
 * reachability, not on runtime branches.
 *
 * ## Why it delegates to `@pyreon/validation`
 *
 * Detecting a Standard Schema looks like ten lines, and it has two
 * documented traps that were each fixed once, upstream, in
 * `@pyreon/validation` — re-implementing them here would re-introduce both:
 *
 * 1. The guard must accept CALLABLE values. ArkType schemas are functions
 *    that carry `~standard`; an `typeof === 'object'` guard silently
 *    rejects them, and every consumer then SKIPS validation while
 *    reporting success.
 * 2. The result discriminant is `issues`, never `'value' in result`.
 *    Valibot's FAILURE result carries both keys (`{ typed: false, value:
 *    <raw input>, issues: [...] }`), so a `'value' in r` success check
 *    accepts every raw-valibot failure as a pass.
 *
 * So `isStandardSchema` is imported; the INVOKE half is implemented here
 * only because validation's `wrapStandardSchema` is constrained to
 * `Record<string, unknown>` and an HTTP response is very often a top-level
 * array or scalar.
 */

import { flattenIssuePath, isPyreonAdapter, isStandardSchema } from '@pyreon/validation'
import { ClientError } from './errors'
import type { ParseFn, SchemaResolver } from './types'

/**
 * Make `ClientError` a field-issue carrier: from this call on, a 400 or 422
 * whose body is `{ issues: [...] }` carries those issues, and
 * `fieldIssuesOf(err)` (`@pyreon/validation/issues`) checks and bounds them.
 * Any other status (401 / 403 / 404 / 409 / 5xx) or any other body carries
 * none. Call it once at startup, next to `createHttp`; calling it again
 * changes nothing.
 *
 * Opt-in on purpose: an app that never routes server issues onto form fields
 * does not ship the protocol in `@pyreon/http`'s main entry.
 */
export function carryFieldIssues(): void {
  Object.defineProperty(ClientError.prototype, Symbol.for('pyreon.fieldIssues'), {
    configurable: true,
    value(this: ClientError): unknown {
      return this.status === 400 || this.status === 422 ? (this.body as { issues?: unknown } | null | undefined)?.issues : undefined
    },
  })
}

/**
 * The issue fields the formatter reads: a Standard Schema issue (`path` an
 * array of keys or `{ key }` segments) or a `@pyreon/validation` adapter's
 * `FieldIssue` (`path` already a dot-string).
 */
interface FormattableIssue {
  readonly message?: string | undefined
  readonly path?: string | ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined
}

function issuePath(issue: FormattableIssue): string {
  const path = typeof issue.path === 'string' ? issue.path : flattenIssuePath(issue.path)
  return path === '' ? '(root)' : path
}

/** Render up to 5 issues into one message, matching validation's style. */
function formatIssues(issues: readonly FormattableIssue[]): string {
  const shown = issues
    .slice(0, 5)
    .map((i) => `${issuePath(i)}: ${i.message ?? 'invalid'}`)
    .join('; ')
  const rest = issues.length > 5 ? ` … and ${issues.length - 5} more` : ''
  return `${shown}${rest}`
}

/**
 * The Tier-2 resolver. Pass it to `createHttp({ schema: standardSchema })`
 * to make `.json(someZodSchema)` and `endpoint({ response: schema })` work.
 *
 * Returns `null` for anything that is not a Standard Schema, so the client
 * can fall through to its own diagnostics.
 */
export const standardSchema: SchemaResolver = (schema): ParseFn<unknown> | null => {
  // Tier A.1 — a `@pyreon/validation` TYPED ADAPTER (`zodSchema(...)`,
  // `valibotSchema(...)`, `arktypeSchema(...)`).
  //
  // These carry `_infer` + `parse` and NO `~standard`, so a
  // Standard-Schema-only resolver rejects them and `.json(zodSchema(X))`
  // dies with "no schema resolver is configured" — against the framework's
  // OWN documented adapter convention. `parse` returns a `ParseResult`
  // rather than throwing, so the verdict has to be converted here.
  if (isPyreonAdapter(schema)) {
    // Call it ON the adapter — do NOT detach `parse` into a local. The
    // valibot and arktype adapters close over helpers through `this`, so a
    // detached reference dies with `runParse is not a function`. (zod's
    // adapter happens to survive detaching, which is exactly why only the
    // full adapter matrix caught this.)
    const owner = schema as { parse?: (value: unknown) => unknown }
    if (typeof owner.parse !== 'function') {
      // `TypedSchemaAdapter.parse` is optional — an adapter built without
      // it exposes only `validator`, which returns an error RECORD (and may
      // be async), so it cannot produce a validated VALUE synchronously.
      // Fail loudly rather than silently skipping validation.
      //
      // Coverage note: `isPyreonAdapter` (the guard `schema` already
      // passed to get here) itself requires `typeof value.parse ===
      // 'function'` to return true — a mismatch against its OWN type
      // (`PyreonAdapterShape.parse` is `?`-optional). So THIS branch is
      // currently unreachable through the public API: no value can pass
      // `isPyreonAdapter` and land here with a non-function `parse`.
      // Left in (v8-ignored, not deleted) as a deliberate defensive
      // fail-loud for the day that mismatch is closed upstream in
      // `@pyreon/validation` — fixing the guard there is its own,
      // separately-scoped change; this comment is the paper trail.
      /* v8 ignore next 5 */
      throw new Error(
        '[Pyreon] http: this @pyreon/validation adapter has no sync `parse`, so it cannot ' +
          'validate a response body. Pass the RAW schema instead (`.json(mySchema)`), or ' +
          'build the adapter with its sync parser (e.g. `valibotSchema(schema, v.safeParse)`).',
      )
    }
    return (raw: unknown): unknown => {
      const result = owner.parse!(raw) as
        | { ok: true; value: unknown }
        | { ok: false; issues: readonly FormattableIssue[] }
      if (!result.ok) throw new Error(formatIssues(result.issues))
      return result.value
    }
  }

  // Tier A.2 — a raw Standard Schema instance.
  if (!isStandardSchema(schema)) return null
  const validate = schema['~standard'].validate

  return (raw: unknown): unknown => {
    const result = validate(raw) as
      | { issues?: readonly FormattableIssue[]; value?: unknown }
      | Promise<unknown>

    if (result instanceof Promise) {
      // A response parser must be synchronous — `.json()` already awaits
      // the body, and making validation async here would silently change
      // the ordering guarantees of every middleware downstream.
      throw new Error(
        '[Pyreon] http: async schemas are not supported for response validation. ' +
          'Use a synchronous schema, or validate manually after awaiting the response.',
      )
    }

    // Discriminate on `issues` — NEVER on `'value' in result`. Valibot's
    // failure result carries BOTH keys.
    const issues = result.issues
    if (issues && issues.length > 0) {
      throw new Error(formatIssues(issues))
    }
    return result.value
  }
}

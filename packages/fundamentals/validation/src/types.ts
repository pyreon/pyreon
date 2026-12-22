// ─── Validation contract (the universal, library-agnostic base) ─────────────
// These types live HERE, not in @pyreon/form: @pyreon/validation is the
// stack-wide validation gate (@pyreon/form, @pyreon/store, @pyreon/state-tree,
// @pyreon/feature all consume it), so anchoring the contract to `form` coupled
// every validation consumer to the forms package. @pyreon/validation depends on
// nothing pyreon; the consumers depend on it. @pyreon/form re-exports these for
// back-compat, so `import { FieldError } from '@pyreon/form'` still works.

/**
 * A field's error message, or `undefined` for "no error".
 *
 * Named `FieldError` (not `ValidationError`) so one name means one thing:
 * `ValidationError` is `@pyreon/validate`'s thrown error class.
 */
export type FieldError = string | undefined

/**
 * Single-field validator. Receives the field value and all current values for
 * cross-field validation; the optional signal detects cancellation (e.g. via
 * AbortController when a form unmounts).
 */
export type ValidateFn<T, TValues = Record<string, unknown>> = (
  value: T,
  allValues: TValues,
  signal?: AbortSignal,
) => FieldError | Promise<FieldError>

/**
 * Whole-object validator: maps a values object to a per-key error record.
 * This is what every schema adapter (zod/valibot/arktype/Standard Schema)
 * produces, and what `@pyreon/form` / `@pyreon/store` consume.
 */
export type SchemaValidateFn<TValues> = (
  values: TValues,
) =>
  | Partial<Record<keyof TValues, FieldError>>
  | Promise<Partial<Record<keyof TValues, FieldError>>>

// ─── Standard Schema contract (https://standardschema.dev) ──────────────────
// The `~standard` contract zod ≥3.24 / valibot ≥1 / arktype ≥2 / Effect Schema /
// `@pyreon/validate`'s `s` all implement. Its ONE definition is the official,
// types-only `@standard-schema/spec` package (zero runtime code) — every
// @pyreon package that names the contract imports it from there instead of
// re-declaring it. The issue and result shapes are its namespace members:
// `StandardSchemaV1.Issue`, `StandardSchemaV1.Result<Output>`.
export type { StandardSchemaV1 } from '@standard-schema/spec'

/** Interpolation values of a {@link FieldIssue}: primitives only, so an issue is always plain JSON. */
export type FieldIssueParams = Readonly<Record<string, string | number | boolean | null>>

/**
 * THE issue shape of the Pyreon stack: "what went wrong with which field".
 *
 * Every producer emits it and every consumer reads it — the schema adapters
 * here (`zodSchema`, `valibotSchema`, `arktypeSchema`, `standardSchemaToValidator`),
 * `@pyreon/validate`, zero's server actions
 * (`ActionInputError.issues`) and a carrier read through `fieldIssuesOf`
 * (`@pyreon/validation/issues`). Build it from Standard Schema issues with
 * `toFieldIssues`; never hand-flatten a path. Its fields are read-only.
 *
 * Plain JSON by construction (a string path, primitive `params`), so it crosses
 * the network and the server-to-browser boundary unchanged.
 */
export interface FieldIssue {
  /** Dot-separated field path (`'address.city'`, `'items.0.qty'`); `''` is the whole form. */
  readonly path: string
  /** The message as produced — the schema's text, or a server's. */
  readonly message: string
  /** Machine-readable kind (`'too_small'`, `'invalid_format'`, …) when the producer set one. */
  readonly code?: string | undefined
  /** Translation key for the message (`@pyreon/validate` sets one on every built-in check). */
  readonly key?: string | undefined
  /** Interpolation values for `key` (`{ min: 3 }`). */
  readonly params?: FieldIssueParams | undefined
}

/**
 * Branded type for schema adapters. Captures the inferred schema type
 * for use with useForm so field names are validated at compile time.
 *
 * @example
 * ```ts
 * const schema = zodSchema(userSchema) // Infers TValues from userSchema
 * const form = useForm({ schema }) // TValues is automatically extracted
 * form.register('name') // ✅ Type-safe field name
 * form.register('invalid') // ❌ Type error!
 * ```
 */
export interface TypedSchemaAdapter<TValues extends Record<string, unknown>> {
  /** Brand type for type extraction — not used at runtime. */
  readonly _infer: TValues
  /** The actual schema validator function. */
  readonly validator: SchemaValidateFn<TValues>
  /**
   * Synchronous parser that returns the validated + coerced output value
   * (with defaults applied, transforms run, etc.) OR a list of issues.
   *
   * **Optional** — used by `@pyreon/store`'s schema-driven `defineStore`
   * overload, which needs the parsed value (not just errors) to write
   * defaulted/transformed data into per-field signals. Existing
   * `@pyreon/form` consumers ignore this field; their `validator`-only
   * path is unchanged.
   *
   * Adapters MUST use the synchronous parse API of their underlying
   * library (e.g. zod's `safeParse`, NOT `safeParseAsync`). If a library
   * only supports async parsing, omit this method — store will reject
   * such schemas at `defineStore`-time with a clear error.
   *
   * @example
   * ```ts
   * // zodSchema:
   * parse: (value) => {
   *   const r = schema.safeParse(value)
   *   return r.success
   *     ? { ok: true, value: r.data }
   *     : { ok: false, issues: zodIssuesToGeneric(r.error.issues) }
   * }
   * ```
   */
  readonly parse?: (value: unknown) => ParseResult<TValues>
}

/**
 * Result of a synchronous parse call on a schema adapter. Either succeeds
 * with the validated + coerced output, or fails with a list of issues.
 */
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: FieldIssue[] }

/**
 * A generic schema adapter transforms library-specific parse results
 * into a flat record of field → error message.
 */
export type SchemaAdapter<TSchema> = <TValues extends Record<string, unknown>>(
  schema: TSchema,
) => SchemaValidateFn<TValues>

/**
 * A generic field adapter transforms a library-specific schema
 * into a single-field validator function.
 */
export type FieldAdapter<TSchema> = <T>(schema: TSchema) => ValidateFn<T>

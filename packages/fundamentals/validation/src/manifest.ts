import { defineManifest } from '@pyreon/manifest'

export default defineManifest({
  name: '@pyreon/validation',
  title: 'Universal Validation Gate',
  tagline:
    'The library-agnostic validation gate — Standard Schema bridge + Zod / Valibot / ArkType adapters',
  description:
    'The stack-wide validation gate — the library-agnostic contract every Pyreon data package (`@pyreon/form`, `@pyreon/store`, `@pyreon/state-tree`, `@pyreon/feature`) consumes. Owns the validation contract types (`FieldError` / `ValidateFn` / `SchemaValidateFn`), THE issue shape of the stack (`FieldIssue` with `toFieldIssues` / `fieldIssuesOf`, shared by `@pyreon/validate`, `@pyreon/form`, zero\'s server actions and `@pyreon/http`) and the Standard Schema bridge, with ZERO pyreon dependencies (the consumers depend on it, not the reverse). Accept a RAW Standard Schema (Zod 3.24+, Valibot 1+, ArkType 2+, Effect Schema, `@pyreon/validate` `s`) directly — no wrapper, no cast — via `standardSchemaToValidator`, or use the duck-typed `zodSchema` / `valibotSchema` / `arktypeSchema` adapters (which add the `_infer` brand + a sync `parse` for schema-driven state). Zero dependencies — it owns the Standard Schema v1 interfaces itself (types only, structurally identical to the spec, erased at build); schema libraries are detected by duck-typing the `~standard` contract, with no peer-dependency records declared.',
  category: 'universal',
  multiplatform: {
    tier: 'web-only',
    rationale:
      'Standard Schema adapters (zod/valibot/arktype are JS libraries), so the adapters themselves stay web; the declarative schema FORMS lower to native validators (Gap-4 v1)',
    nativeFrontend:
      'the `zodSchema(z.object({…}))` / `valibotSchema(...)` / `arktypeSchema(...)` declaration forms (several per `const a = …, b = …` statement), emitted as native field validators, and `.parse(x)` on a declared binding or an inline adapter call, which returns the adapter\'s own `{ ok, value } | { ok: false, issues }` (an issue\'s `path` a dot-string) and never throws, exactly as on the web. The adapter has no `.safeParse` (on the web it is `undefined`), so that call is declined by name; a schema declared inside a component body and the `.refine` / `.transform` / `.default` chains stay web and warn by name',
  },
  longExample: `import { useForm } from '@pyreon/form'
import { z } from 'zod'

// Universal gate: pass a RAW Standard Schema directly — no adapter, no cast.
// Zod ≥3.24 / Valibot ≥1 / ArkType ≥2 / Effect Schema / @pyreon/validate 's'
// all expose '~standard', so the form bridges it via standardSchemaToValidator.
const schema = z.object({
  email: z.string().email(),
  age: z.number().min(18),
})

const form = useForm({
  initialValues: { email: '', age: 0 },
  schema,                             // raw schema — the gate adapts it
  onSubmit: (values) => save(values),
})

// Or use the typed adapter when you want the _infer brand + sync parse
// (schema-driven @pyreon/store / @pyreon/state-tree need the coerced value):
import { zodSchema, zodField } from '@pyreon/validation'

const form2 = useForm({
  initialValues: { username: '', bio: '' },
  validators: {
    username: zodField(z.string().min(3).max(20)),  // per-field
    bio: zodField(z.string().max(500)),
  },
  schema: zodSchema(z.object({ username: z.string(), bio: z.string() })),
  onSubmit: (values) => save(values),
})

// Valibot adapter — standalone-function style (pass v.safeParse explicitly)
import { valibotSchema } from '@pyreon/validation'
import * as v from 'valibot'

const vSchema = v.object({ email: v.pipe(v.string(), v.email()) })
const form3 = useForm({
  initialValues: { email: '' },
  schema: valibotSchema(vSchema, v.safeParse),
  onSubmit: (values) => save(values),
})

// Bridge a raw schema by hand when you need the validator standalone:
import { standardSchemaToValidator } from '@pyreon/validation'
const validate = standardSchemaToValidator(schema)
const errors = validate({ email: 'x', age: 5 })  // sync schema → plain record (no await needed)
// => { email: 'Invalid email', age: 'Too small: ...' }`,
  features: [
    'Universal, library-agnostic validation gate — owns the contract types (FieldError / ValidateFn / SchemaValidateFn) and the one issue shape (FieldIssue) with ZERO pyreon deps',
    'Standard Schema bridge — pass a raw Zod / Valibot / ArkType / Effect / `s` schema directly, no adapter (standardSchemaToValidator / isStandardSchema)',
    'Sync fast-path bridge — a sync schema validates without a Promise/microtask per call; wrapper tax bench-proven ≈0ns over the raw library (bench:validation, correctness-gated, per-op process isolation)',
    'zodSchema / zodField — duck-typed Zod adapter (works with v3 and v4)',
    'valibotSchema / valibotField — Valibot standalone-function-style adapter',
    'arktypeSchema / arktypeField — ArkType sync adapter',
    'InferSchema<S> — resolve inferred field types from a Pyreon adapter OR a raw Standard Schema',
    'Schema-driven-state helpers — extractParseFn / formatIssues power @pyreon/store + @pyreon/state-tree',
    'issuesToRecord utility for building custom adapters',
  ],
  api: [
    {
      name: 'zodSchema',
      kind: 'function',
      signature: '<TValues>(schema: ZodSchema<TValues>) => TypedSchemaAdapter<TValues>',
      summary:
        'Create a typed whole-form schema adapter from a Zod schema. Duck-typed against `.safeParse()` / `.safeParseAsync()` so it works with Zod v3 and v4 without version checks. Returns a `TypedSchemaAdapter` (`{ _infer, validator, parse }`) that `useForm({ schema })`, schema-driven `defineStore`, and `model` accept — `_infer` carries the inferred field types for compile-time field-name checking; `parse` gives store / state-tree the coerced value. Since Zod ≥3.24 is Standard-Schema-compliant you may also skip this wrapper and pass the raw `z.object(...)` directly.',
      example: `const schema = z.object({ email: z.string().email(), age: z.number().min(18) })
const form = useForm({
  initialValues: { email: '', age: 0 },
  schema: zodSchema(schema),
  onSubmit: (values) => save(values),
})`,
      mistakes: [
        'Passing both zodSchema AND a per-field validator for the same field — both run; a schema error can override the field error on that key',
        'Using zodSchema with a non-object schema (z.string()) — form/store schemas must validate an object shape matching initialValues',
        'Assuming the return is a plain function — it is a TypedSchemaAdapter object ({ _infer, validator, parse }); the form reads `.validator` for you',
      ],
      seeAlso: ['zodField', 'standardSchemaToValidator', 'TypedSchemaAdapter'],
    },
    {
      name: 'zodField',
      kind: 'function',
      signature: '<T>(schema: ZodSchema<T>) => ValidateFn<T>',
      summary:
        'Create a per-field validator from a Zod schema. Returns a `ValidateFn` compatible with `useForm({ validators: { fieldName: zodField(z.string().email()) } })`. Uses `safeParseAsync` so sync AND async refinements work; returns the first issue message on failure, `undefined` on success. Use when individual fields have independent rules that don\'t need cross-field context.',
      example: `const form = useForm({
  initialValues: { username: '' },
  validators: { username: zodField(z.string().min(3).max(20)) },
  onSubmit: (values) => save(values),
})`,
      seeAlso: ['zodSchema', 'valibotField', 'ValidateFn'],
    },
    {
      name: 'valibotSchema',
      kind: 'function',
      signature:
        '<TValues>(schema: unknown, safeParse: Function) => TypedSchemaAdapter<TValues>',
      summary:
        'Create a typed whole-form schema adapter from a Valibot schema. Requires passing the `safeParse` (or `safeParseAsync`) function explicitly — Valibot uses standalone functions, not methods, so this keeps the adapter independent of Valibot\'s internal module structure across versions. Returns a `TypedSchemaAdapter` ({ _infer, validator, parse }); the sync `parse` path needs the SYNC `v.safeParse`. Valibot ≥1 is also Standard-Schema-compliant, so a raw `v.object(...)` can be passed directly instead.',
      example: `import * as v from 'valibot'
const schema = v.object({ email: v.pipe(v.string(), v.email()) })
const form = useForm({
  initialValues: { email: '' },
  schema: valibotSchema(schema, v.safeParse),
  onSubmit: (values) => save(values),
})`,
      mistakes: [
        'Forgetting to pass v.safeParse as the second argument — the adapter cannot call safeParse without it (Valibot uses standalone functions)',
        'Passing v.safeParseAsync when using the sync `parse` path (schema-driven store) — the parser then returns a Promise and store rejects it at defineStore-time',
      ],
      seeAlso: ['valibotField', 'zodSchema', 'standardSchemaToValidator'],
    },
    {
      name: 'valibotField',
      kind: 'function',
      signature: '<T>(schema: unknown, safeParse: Function) => ValidateFn<T>',
      summary:
        'Create a per-field validator from a Valibot schema. Same standalone-function style as valibotSchema — pass `v.safeParse` (or `v.safeParseAsync`) explicitly. Returns the first issue message on failure, `undefined` on success.',
      example: `validators: { email: valibotField(v.pipe(v.string(), v.email()), v.safeParseAsync) }`,
      seeAlso: ['valibotSchema', 'zodField'],
    },
    {
      name: 'arktypeSchema',
      kind: 'function',
      signature: '<TValues>(schema: (data: unknown) => unknown) => TypedSchemaAdapter<TValues>',
      summary:
        'Create a typed whole-form schema adapter from an ArkType type. Accepts any callable — ArkType schemas are invoked directly, no ArkType import required. Synchronous only (ArkType has no async surface); the non-error result IS the coerced value, so the `parse` path is native. Returns a `TypedSchemaAdapter` ({ _infer, validator, parse }); errors are read from the returned `ArkErrors` array. ArkType ≥2 is Standard-Schema-compliant, so a raw `type(...)` can be passed directly instead.',
      example: `import { type } from 'arktype'
const schema = type({ email: 'string.email', age: 'number > 18' })
const form = useForm({
  initialValues: { email: '', age: 0 },
  schema: arktypeSchema(schema),
  onSubmit: (values) => save(values),
})`,
      mistakes: [
        'Expecting async validation — the ArkType adapter is synchronous; wrap async logic in a per-field validator function instead',
      ],
      seeAlso: ['arktypeField', 'zodSchema', 'standardSchemaToValidator'],
    },
    {
      name: 'arktypeField',
      kind: 'function',
      signature: '<T>(schema: (data: unknown) => unknown) => ValidateFn<T>',
      summary:
        'Create a per-field validator from an ArkType type. Synchronous, like arktypeSchema. Returns the first ArkType error message on failure, `undefined` on success.',
      example: `validators: { age: arktypeField(type('number > 18')) }`,
      seeAlso: ['arktypeSchema', 'zodField'],
    },
    {
      name: 'standardSchemaToValidator',
      kind: 'function',
      signature: '<TValues>(schema: StandardSchemaV1) => SchemaValidateFn<TValues>',
      summary:
        'Convert a RAW Standard Schema (any library exposing `~standard` — Zod 3.24+, Valibot 1+, ArkType 2+, Effect Schema, `@pyreon/validate` `s`) into a whole-object `SchemaValidateFn` — `(values) => per-key error record`. This is the bridge that lets a consumer accept a raw schema with no `zodSchema()` wrapper and no cast: `useForm({ schema: z.object(...) })`. Issue paths flatten to dot-strings (`address.city`); first message per path wins. SYNC FAST-PATH: a synchronously-validating schema (zod/valibot/arktype sync trees, `s`) returns the error record DIRECTLY — no Promise allocation, no microtask hop per call (the keystroke path in `@pyreon/form` `validateOn`); a genuinely async schema still returns a Promise the caller awaits. Wrapper tax bench-proven ≈0ns over the raw library call (`bun run bench:validation`).',
      example: `import { z } from 'zod'
import { standardSchemaToValidator } from '@pyreon/validation'

const schema = z.object({ email: z.string().email(), age: z.number().min(18) })
const validate = standardSchemaToValidator(schema)
const errors = validate({ email: 'x', age: 5 })  // sync schema → plain record (no await needed)
// => { email: 'Invalid email', age: 'Too small: ...' }`,
      mistakes: [
        'Passing a Pyreon adapter (the result of zodSchema()) instead of the RAW schema — the adapter is already a validator; pass z.object(...) directly, or use adapter.validator',
        'Assuming the produced validator always returns a Promise — a synchronous schema returns the error record directly; `await` the result to handle both',
        'Assuming a non-object schema works — the output is a per-key record keyed on the top-level fields, so the schema must describe an object shape',
      ],
      seeAlso: ['isStandardSchema', 'zodSchema', 'InferSchema'],
    },
    {
      name: 'isStandardSchema',
      kind: 'function',
      signature: '(value: unknown) => value is StandardSchemaV1',
      summary:
        'Runtime type guard — detect a Standard Schema-compliant schema by its `~standard` property (an object carrying a `validate` function). Accepts a value whose `typeof` is `object` OR `function` — ArkType schemas are CALLABLE (`type("string")(input)` validates) yet still carry `~standard`, so a callable is a valid Standard Schema; a plain function WITHOUT `~standard` is still rejected. Only `~standard.validate` is checked at runtime — `version` / `vendor` are not, so a hand-rolled schema that omits them is still validated. Used by the universal gate to decide whether a `schema` option is a raw Standard Schema (→ standardSchemaToValidator) vs a Pyreon TypedSchemaAdapter (→ isPyreonAdapter) vs a plain validator function. Zero library imports — pure duck-typing, so it never breaks on a validator-library major bump.',
      example: `import { isStandardSchema, standardSchemaToValidator } from '@pyreon/validation'

if (isStandardSchema(schema)) {
  const validate = standardSchemaToValidator(schema)
}`,
      mistakes: [
        'Using it to detect a Pyreon adapter — those brand with `_infer`, not `~standard`; use isPyreonAdapter for that tier',
        'Assuming it only matches objects — ArkType schemas are functions; the guard accepts a callable carrying `~standard` (a bare object-only guard silently rejected raw ArkType everywhere)',
      ],
      seeAlso: ['isPyreonAdapter', 'standardSchemaToValidator'],
    },
    {
      name: 'isPyreonAdapter',
      kind: 'function',
      signature: '(value: unknown) => value is PyreonAdapterShape<Record<string, unknown>>',
      summary:
        'Runtime type guard — detect a Pyreon TypedSchemaAdapter (Tier A.1) by its `_infer` brand plus a callable `parse`. The counterpart to isStandardSchema in the two-tier detection that schema-driven consumers (`@pyreon/store`, `@pyreon/state-tree`) use to accept EITHER a `zodSchema()`-style adapter OR a raw Standard Schema (Tier A.2).',
      example: `import { isPyreonAdapter } from '@pyreon/validation'

if (isPyreonAdapter(schema)) {
  const result = schema.parse!(value) // sync coerced parse
}`,
      mistakes: [
        'Assuming any adapter passes — all three built-in adapters ship `parse` so they do, but a validator-only shape ({ _infer, validator } with no parse) does NOT',
      ],
      seeAlso: ['isStandardSchema', 'extractParseFn'],
    },
    {
      name: 'wrapStandardSchema',
      kind: 'function',
      signature: '<T>(schema: StandardSchemaV1) => (value: unknown) => SchemaParseResult<T>',
      summary:
        'Convert a Standard Schema into a synchronous parser returning `SchemaParseResult<T>` (`{ ok: true, value } | { ok: false, issues }`). Unlike standardSchemaToValidator (which returns per-key ERRORS for forms), this returns the coerced VALUE on success — what `@pyreon/store` / `@pyreon/state-tree` need. Surfaces async validation as a `Promise` return so callers can detect and reject async-only schemas. Most consumers go through extractParseFn; call this directly when building your own Standard-Schema-derived parser.',
      example: `import { wrapStandardSchema } from '@pyreon/validation'

const parse = wrapStandardSchema(schema)
const r = parse(input)
if (r instanceof Promise) throw new Error('async schema unsupported')
if (r.ok) use(r.value)`,
      mistakes: [
        'Treating it like standardSchemaToValidator — this returns a coerced-value ParseResult, not a form error record',
        'Not probing for a Promise return — an async Standard Schema returns a Promise, which is not a valid sync ParseResult',
      ],
      seeAlso: ['extractParseFn', 'standardSchemaToValidator'],
    },
    {
      name: 'extractParseFn',
      kind: 'function',
      signature: '<T>(schema: unknown) => (value: unknown) => SchemaParseResult<T>',
      summary:
        'The primary schema-driven entry point for `@pyreon/store` + `@pyreon/state-tree`: accept EITHER a Pyreon TypedSchemaAdapter (uses its sync `parse`) OR a raw Standard Schema (wraps via wrapStandardSchema) and return one uniform sync parser. Throws a `[Pyreon]`-prefixed error at construction if the value is neither shape, or if a Tier-A.1 adapter is missing its `parse`. Callers should probe the first call for a `Promise` (async-only schema) and reject it.',
      example: `import { extractParseFn, formatIssues } from '@pyreon/validation'

const parse = extractParseFn(userSchema)
const r = parse(initial)
if (r instanceof Promise) throw new Error('[Pyreon] async schemas unsupported')
if (!r.ok) throw new Error(formatIssues(r.issues, 'init'))
const value = r.value // parsed + coerced`,
      mistakes: [
        'Passing an async-only schema (objectAsync / safeParseAsync-only) — extractParseFn constructs fine but the returned parser resolves a Promise; detect and reject it',
        'Passing a @pyreon/form-only validator ({ _infer, validator } with no parse) — throws at construction; schema-driven state needs the coerced value, not just errors',
      ],
      seeAlso: ['wrapStandardSchema', 'isPyreonAdapter', 'formatIssues'],
    },
    {
      name: 'formatIssues',
      kind: 'function',
      signature: '(issues: readonly FieldIssue[], op: string) => string',
      summary:
        'Format normalized schema issues into a readable multi-line `[Pyreon] Schema validation failed (<op>): ...` message. Truncates after 5 issues with an "and N more" suffix. `op` is a free-form label for the failing operation (`init`, `set`, `patch`, `create`, `$set`, ...). Used by schema-driven store / state-tree to throw clear errors on an invalid write.',
      example: `import { formatIssues } from '@pyreon/validation'

throw new Error(formatIssues([{ path: 'email', message: 'Invalid' }], 'set'))
// [Pyreon] Schema validation failed (set):
//   - email: Invalid`,
      seeAlso: ['extractParseFn', 'issuesToRecord'],
    },
    {
      name: 'issuesToRecord',
      kind: 'function',
      signature: '<TValues>(issues: ReadonlyArray<{ path?: string | StandardSchemaV1.Issue[\'path\']; message: string }>) => Partial<Record<keyof TValues, FieldError>>',
      summary:
        'Collapse issues into a flat field→error record — the shape `@pyreon/form` consumes. A `FieldIssue`\'s string path (`address.city`) is the key verbatim; a Standard Schema issue\'s array path goes through `flattenIssuePath`. First message per path wins. `standardSchemaToValidator` and the adapters use it; the building block every custom adapter ends with.',
      example: `import { issuesToRecord } from '@pyreon/validation'

issuesToRecord([
  { path: 'email', message: 'Required' },
  { path: 'email', message: 'Invalid' }, // dropped — first wins
])
// => { email: 'Required' }`,
      mistakes: [
        'Expecting the LAST message to win for a repeated path — the FIRST wins; order your issues most-important-first',
      ],
      seeAlso: ['formatIssues', 'zodSchema', 'flattenIssuePath'],
    },
    {
      name: 'flattenIssuePath',
      kind: 'function',
      signature: '(path: ReadonlyArray<PropertyKey | { key: PropertyKey }> | undefined) => string',
      summary:
        "Normalize a Standard-Schema-style issue path (an array of `PropertyKey`s, or of `{ key }` wrappers — libraries emit either shape) into the single dot-joined string every consumer of a `FieldIssue.path` keys on: `@pyreon/form`'s schema-error routing, `@pyreon/store`/`@pyreon/state-tree`'s parse errors, and `issuesToRecord` here. This is the ONE canonical join implementation — every custom adapter should call it rather than hand-rolling `path.map(String).join('.')`, which drifts from libraries that use the `{ key }` wrapper form and silently mis-routes errors. An empty/undefined path returns `''` (a whole-form-level issue).",
      example: `flattenIssuePath(['address', 'city'])        // 'address.city'
flattenIssuePath([{ key: 'address' }, 'city'])  // 'address.city' — mixed shapes work
flattenIssuePath(undefined)                     // '' — form-level issue`,
      mistakes: [
        'Hand-rolling `path.map(String).join(\'.\')` in a custom adapter instead of calling this — it silently disagrees with `flattenIssuePath` the moment a library emits the `{ key }` wrapper shape instead of a bare `PropertyKey`',
      ],
      seeAlso: ['issuesToRecord'],
    },
    {
      name: 'TypedSchemaAdapter',
      kind: 'type',
      signature:
        'interface TypedSchemaAdapter<TValues> { readonly _infer: TValues; readonly validator: SchemaValidateFn<TValues>; readonly parse?: (value: unknown) => ParseResult<TValues> }',
      summary:
        'The object every `zodSchema()` / `valibotSchema()` / `arktypeSchema()` returns. `_infer` is a compile-time-only brand carrying the inferred field types (never read at runtime — it is `undefined as any`); `validator` is the whole-form error function `@pyreon/form` runs; `parse` is the optional sync coerced-value parser `@pyreon/store` / `@pyreon/state-tree` need (all three built-in adapters ship it).',
      example: `import { zodSchema } from '@pyreon/validation'
const adapter = zodSchema(z.object({ id: z.string() }))
adapter.validator({ id: 5 })   // => { id: 'Expected string' }
adapter.parse!({ id: 'x' })    // => { ok: true, value: { id: 'x' } }`,
      mistakes: [
        'Calling the adapter like a function — it is an object; the form reads `.validator` for you, store reads `.parse`',
        'Relying on `_infer` at runtime — it is `undefined as any`, a type brand only',
      ],
      seeAlso: ['zodSchema', 'SchemaValidateFn', 'InferSchema'],
    },
    {
      name: 'InferSchema',
      kind: 'type',
      signature:
        'type InferSchema<S> = S["_infer"] /* Tier A.1 */ | S["~standard"]["types"]["output"] /* Tier A.2 */ | Record<string, unknown>',
      summary:
        'Extract the inferred output type from EITHER a Pyreon TypedSchemaAdapter (reads `_infer`, Tier A.1) OR a raw Standard Schema (reads `~standard.types.output`, Tier A.2). Falls back to `Record<string, unknown>` for unknown shapes (never collapses to `never`). Powers the strict typing in `@pyreon/store` + `@pyreon/state-tree` so a raw `z.object(...)` passed directly infers its exact field types.',
      example: `import type { InferSchema } from '@pyreon/validation'
import { z } from 'zod'

const schema = z.object({ id: z.string(), n: z.number() })
type Values = InferSchema<typeof schema> // { id: string; n: number }`,
      mistakes: [
        'Expecting inference when a raw schema omits its `~standard.types` phantom — the spec makes `types?` optional; real libraries emit it, but a hand-rolled ~standard without it falls back to Record<string, unknown>',
      ],
      seeAlso: ['TypedSchemaAdapter', 'StandardSchemaV1'],
    },
    {
      name: 'SchemaValidateFn',
      kind: 'type',
      signature:
        'type SchemaValidateFn<TValues> = (values: TValues) => Partial<Record<keyof TValues, FieldError>> | Promise<Partial<Record<keyof TValues, FieldError>>>',
      summary:
        'The whole-object validator contract — maps a values object to a per-key error record (sync or async). What every schema adapter (zod / valibot / arktype / Standard Schema) produces and what `@pyreon/form` + `@pyreon/store` consume. OWNED by `@pyreon/validation` (the library-agnostic gate); `@pyreon/form` re-exports it for back-compat.',
      example: `import type { SchemaValidateFn } from '@pyreon/validation'

const validate: SchemaValidateFn<{ email: string }> = (values) =>
  values.email.includes('@') ? {} : { email: 'Invalid email' }`,
      mistakes: [
        'Returning a full record with every key present — return ONLY errored keys; an empty object {} means "valid"',
      ],
      seeAlso: ['ValidateFn', 'standardSchemaToValidator'],
    },
    {
      name: 'ValidateFn',
      kind: 'type',
      signature:
        'type ValidateFn<T, TValues = Record<string, unknown>> = (value: T, allValues: TValues, signal?: AbortSignal) => FieldError | Promise<FieldError>',
      summary:
        'The single-field validator contract — receives the field value, all current values (for cross-field checks), and an optional `AbortSignal` (cancellation, e.g. when a form unmounts). Returns an error string or `undefined` (sync or async). OWNED by `@pyreon/validation`; `@pyreon/form` re-exports it.',
      example: `import type { ValidateFn } from '@pyreon/validation'

const confirm: ValidateFn<string, { password: string }> = (value, all) =>
  value === all.password ? undefined : 'Passwords must match'`,
      mistakes: [
        'Returning a falsy non-undefined value ("" / false / 0) to mean "valid" — return `undefined`; an empty string is technically an error message',
      ],
      seeAlso: ['SchemaValidateFn', 'FieldError'],
    },
    {
      name: 'FieldError',
      kind: 'type',
      signature: 'type FieldError = string | undefined',
      summary:
        'A single field\'s error value — the message string, or `undefined` for "no error". The atomic unit of every error record and validator return in the stack. OWNED by `@pyreon/validation`; re-exported by `@pyreon/form`. Renamed from `ValidationError` in 0.60 so one name means one thing: `ValidationError` is `@pyreon/validate`\'s thrown error class (codemod `validation-field-issue-names`).',
      example: `import type { FieldError } from '@pyreon/validation'

const err: FieldError = isValid ? undefined : 'Required'`,
      mistakes: [
        'Importing `ValidationError` from `@pyreon/validation` / `@pyreon/form` — removed in 0.60; the type is `FieldError`, and `ValidationError` is only `@pyreon/validate`\'s class',
      ],
      seeAlso: ['ValidateFn', 'SchemaValidateFn', 'FieldIssue'],
    },
    {
      name: 'StandardSchemaV1',
      kind: 'type',
      signature:
        "interface StandardSchemaV1<Input = unknown, Output = Input> { readonly '~standard': StandardSchemaV1.Props<Input, Output> }",
      summary:
        'The Standard Schema (https://standardschema.dev) contract — the `~standard` property Zod ≥3.24 / Valibot ≥1 / ArkType ≥2 / Effect Schema / `@pyreon/validate` `s` all implement. Defined here, types only and structurally identical to Standard Schema v1 (a type test locks it against the upstream `@standard-schema/spec`), so a schema typed against either is assignable to the other. This is the ONE definition every @pyreon package uses (@pyreon/http, @pyreon/zero and @pyreon/zero-content import it from here; none re-declares it). `StandardTypedV1`, the base interface, is exported too. The issue and result shapes are its namespace members: `StandardSchemaV1.Issue`, `StandardSchemaV1.Result<Output>`. `standardSchemaToValidator` / `wrapStandardSchema` take it, `isStandardSchema` narrows to it, and `useForm({ schema })` accepts it directly.',
      example: `import type { StandardSchemaV1 } from '@pyreon/validation'
import { standardSchemaToValidator } from '@pyreon/validation'

function adapt<T extends Record<string, unknown>>(s: StandardSchemaV1) {
  return standardSchemaToValidator<T>(s)
}

const issue: StandardSchemaV1.Issue = { message: 'Required', path: ['email'] }`,
      mistakes: [
        'Reading `result.value` without narrowing — the spec failure result has no `value` key; discriminate on `result.issues` (a valibot failure carries BOTH `value` and `issues`)',
        'Hand-writing a schema object without `version: 1` and `vendor` — the type requires both, even though `isStandardSchema` only checks `validate` at runtime',
      ],
      seeAlso: ['standardSchemaToValidator', 'isStandardSchema'],
    },
    {
      name: 'StandardTypedV1',
      kind: 'type',
      signature:
        "interface StandardTypedV1<Input = unknown, Output = Input> { readonly '~standard': StandardTypedV1.Props<Input, Output> }",
      summary:
        'The Standard Typed base interface (Standard Schema v1): a `~standard` property with `version`, `vendor` and the optional `types` phantom, but no `validate`. `StandardSchemaV1` extends it. Types only and structurally identical to the spec. Use it to constrain a generic that only needs a schema\'s inferred types (`StandardTypedV1.InferOutput<S>`), as `valibotSchema` and `arktypeSchema` do.',
      example: `import type { StandardTypedV1 } from '@pyreon/validation'

type Output<S extends StandardTypedV1> = StandardTypedV1.InferOutput<S>`,
      seeAlso: ['StandardSchemaV1'],
    },
    {
      name: 'FieldIssue',
      kind: 'type',
      signature:
        'interface FieldIssue { readonly path: string; readonly message: string; readonly code?: string; readonly key?: string; readonly params?: Readonly<Record<string, string | number | boolean | null>> }',
      summary:
        'THE issue shape of the Pyreon stack — "what went wrong with which field". A dot-separated `path` (`address.city`, `items.0.qty`; `\'\'` is the whole form), the `message` as produced, and the producer\'s `code` / i18n `key` / primitive `params` when it set them. Every adapter here produces it, `@pyreon/validate` issues flatten to it, zero\'s `ActionInputError.issues` and a `@pyreon/http` 400 / 422 body `{ issues }` carry it. Its fields are read-only. Plain JSON by construction, so it crosses the network and the server-to-browser boundary unchanged. Replaces `ValidationIssue` and its alias `SchemaIssue` (0.60, codemod `validation-field-issue-names`).',
      example: `import type { FieldIssue } from '@pyreon/validation'

const issues: FieldIssue[] = [
  { path: 'address.city', message: 'Required' },
  { path: 'title', message: 'Too short', code: 'too_small', key: 'validate.string.too-short', params: { min: 3 } },
]`,
      mistakes: [
        'Hand-flattening a Standard Schema path into one — build it with `toFieldIssues` (paths through `flattenIssuePath`, the one path format)',
        'Putting an object or array in `params` — params are primitives only; `toFieldIssues` / `fieldIssuesOf` drop anything else',
      ],
      seeAlso: ['toFieldIssues', 'fieldIssuesOf', 'issuesToRecord'],
    },
    {
      name: 'toFieldIssues',
      kind: 'function',
      signature: '(issues: ReadonlyArray<StandardSchemaV1.Issue>) => FieldIssue[]',
      summary:
        'From the `@pyreon/validation/issues` subpath (not in the main entry, so an adapter-only app pays nothing for it). Standard Schema issues (zod, valibot, arktype, `@pyreon/validate`, …) that your own process produced, as `FieldIssue`s: paths through `flattenIssuePath`, `code` / `key` kept when they are strings, `params` kept with primitive values only. Order is preserved and nothing is merged; entries that are not issues (no string `message`, an unreadable path) are dropped, and no size limit applies (a list from a carrier goes through `fieldIssuesOf`, which bounds it). zero\'s `defineAction(schema, handler)` builds its 422 `issues` with it. The `zodSchema` / `valibotSchema` / `arktypeSchema` adapters use a second, leaner mapping (path through `flattenIssuePath`, message, string `code`) so an adapter import stays small; a test checks both give the same `path` / `message` / `code` on the same issue.',
      example: `import { toFieldIssues } from '@pyreon/validation/issues'

const result = await schema['~standard'].validate(input)
if (result.issues) return { issues: toFieldIssues(result.issues) }`,
      seeAlso: ['FieldIssue', 'fieldIssuesOf', 'flattenIssuePath'],
    },
    {
      name: 'fieldIssuesOf',
      kind: 'function',
      signature: '(value: unknown) => FieldIssue[] | undefined',
      summary:
        'From the `@pyreon/validation/issues` subpath (not in the main entry, so an adapter-only app pays nothing for it). The field issues a CARRIER holds, or `undefined`. A carrier implements `FIELD_ISSUES`, nothing else counts (a plain `{ issues }` object is data, and a thrown `@pyreon/validate` `ValidationError` or zod error is not a carrier): zero\'s `ActionFailure` (`fail(422, { issues })`, on the server and as the browser\'s direct-call result), and `@pyreon/http`\'s `ClientError` for a 400 / 422 whose body is `{ issues: [...] }`, once the app called `carryFieldIssues()` from `@pyreon/http/schema` (401 / 403 / 404 / 409 never carry issues). The list is checked as a whole: every entry must be an issue (only `path` / `message` / `code` / `key` / primitive `params` are read), at most `MAX_FIELD_ISSUES` (1000) entries, path depth `MAX_ISSUE_PATH_DEPTH` (32), segment length `MAX_ISSUE_PATH_SEGMENT` (256), message length `MAX_ISSUE_MESSAGE` (2000). One entry that fails rejects the whole list (never truncated), so the value is handled as an ordinary error.',
      example: `import { fieldIssuesOf } from '@pyreon/validation/issues'

try {
  await api.posts.create(values)
} catch (err) {
  const issues = fieldIssuesOf(err) // a ClientError for a 422 { issues }, after carryFieldIssues()
  if (!issues) throw err
  showOnFields(issues)
}`,
      mistakes: [
        'Expecting any `{ issues }` object to count — only a carrier (`FIELD_ISSUES`) does; a zod error is not one (use `toFieldIssues(err.issues)`)',
        'Expecting a 401 / 403 / 404 / 409 or a 5xx to carry issues — only a 400 / 422 `{ issues }` body does',
      ],
      seeAlso: ['FieldIssue', 'FIELD_ISSUES', 'toFieldIssues'],
    },
    {
      name: 'MAX_FIELD_ISSUES',
      kind: 'constant',
      signature:
        'const MAX_FIELD_ISSUES = 1000; const MAX_ISSUE_PATH_DEPTH = 32; const MAX_ISSUE_PATH_SEGMENT = 256; const MAX_ISSUE_MESSAGE = 2000',
      summary:
        'From the `@pyreon/validation/issues` subpath. The bounds `fieldIssuesOf` applies to a carrier\'s list, which may have crossed the network: at most 1000 issues, a path of at most 32 segments of at most 256 characters, a message of at most 2000 characters. A list over any bound is rejected whole, never truncated.',
      example: `import { MAX_FIELD_ISSUES, fieldIssuesOf } from '@pyreon/validation/issues'

// A server answering more than MAX_FIELD_ISSUES issues is answered as an ordinary error.
const issues = fieldIssuesOf(err) ?? []`,
      seeAlso: ['fieldIssuesOf'],
    },
    {
      name: 'FIELD_ISSUES',
      kind: 'constant',
      signature: "const FIELD_ISSUES: unique symbol // Symbol.for('pyreon.fieldIssues')",
      summary:
        'From the `@pyreon/validation/issues` subpath (not in the main entry, so an adapter-only app pays nothing for it). The protocol key of a field-issue carrier: a method returning the RAW list, which `fieldIssuesOf` checks. A global `Symbol.for` key, so a package implements it without importing `@pyreon/validation` (no runtime edge between fundamentals). Implemented by zero\'s `ActionFailure` and `@pyreon/http`\'s `ClientError` (400 / 422 `{ issues }` body only, after the opt-in `carryFieldIssues()`).',
      example: `class ApiError extends Error {
  constructor(readonly body: { issues?: unknown }) { super('[Pyreon] API error') }
  [Symbol.for('pyreon.fieldIssues')]() { return this.body.issues }
}`,
      seeAlso: ['fieldIssuesOf'],
    },
  ],
  gotchas: [
    'Zero dependencies — the Standard Schema v1 interfaces are defined in the package (types only, erased at build), and there are no peer-dependency records: schema libraries are detected by duck-typing the `~standard` (Standard Schema) contract. Install only the one you use — the adapters are tree-shaken per import path (`@pyreon/validation/zod`, `@pyreon/validation/valibot`, `@pyreon/validation/arktype`).',
    {
      label: 'Raw Standard Schema needs no wrapper',
      note: 'Zod 3.24+, Valibot 1+, ArkType 2+, Effect Schema, and `@pyreon/validate`\'s `s` all expose `~standard`, so you can pass the schema DIRECTLY (`useForm({ schema: z.object(...) })`) — the gate bridges it via `standardSchemaToValidator`. Reach for `zodSchema()` / `valibotSchema()` / `arktypeSchema()` when you want the `_infer`-branded typed adapter, the sync `parse` path (schema-driven `@pyreon/store` / `@pyreon/state-tree`), or a library that is not Standard-Schema-compliant.',
    },
    {
      label: 'Contract types live here',
      note: '`FieldError` / `FieldIssue` / `ValidateFn` / `SchemaValidateFn` are OWNED by `@pyreon/validation` (the gate has ZERO pyreon deps; `@pyreon/form` / `@pyreon/store` / `@pyreon/state-tree` / `@pyreon/feature` / `@pyreon/validate` and zero depend on it). `@pyreon/form` re-exports `FieldError`, `@pyreon/store` re-exports `FieldIssue`.',
    },
    {
      label: 'Valibot standalone functions',
      note: 'Valibot uses standalone functions (not methods), so `valibotSchema` and `valibotField` require passing `v.safeParse` as an explicit argument. This is by design to avoid internal coupling to Valibot\'s module structure.',
    },
    {
      label: 'Duck typing',
      note: 'Every adapter AND the Standard Schema bridge duck-type at runtime — they never `import` from Zod / Valibot / ArkType. Major version bumps in any validator library do not break the gate.',
    },
  ],
})

import { createUniqueId, onUnmount, useContext } from '@pyreon/core'
import type { ReadonlySignal, Signal } from '@pyreon/reactivity'
import { batch, computed, effect, isServer, signal, untrack } from '@pyreon/reactivity'
import { _lastingWith } from '@pyreon/reactivity/internal'
import type { SchemaValidateFn } from '@pyreon/validation'
import { isStandardSchema, standardSchemaToValidator } from '@pyreon/validation'
import { PostedFormContext } from './context'
import { findPathAncestorConflict, nearestAncestorField, nestValues } from './path'
import { startsOver } from './start-over'
import type {
  RegisterOptions,
  FieldErrorProps,
  FieldLabelProps,
  FieldRegisterCheckboxProps,
  FieldRegisterFileProps,
  FieldRegisterProps,
  FieldState,
  FormState,
  SubmitOptions,
  UseFormOptions,
  ValidateFn,
  FieldError,
} from './types'

// Dev-time counter sink — see packages/internals/perf-harness/COUNTERS.md.
// The bare `process.env.NODE_ENV !== 'production'` gate is the bundler-
// agnostic library standard (per .agents/rules/anti-patterns.md). Vite,
// Webpack, esbuild, Rollup, Parcel, and Bun all replace this at consumer
// build time and tree-shake the counter call to zero in prod bundles.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * One form field. A CLASS, not an object literal, because the four lazy signals
 * (`error` / `touched` / `disabled` / `readOnly`) are prototype getters here.
 * As object-literal getters they were the dominant per-field setup cost:
 * creating a literal with four accessors (plus the four materializer closures
 * behind them) measured ~387ns on V8 and ~107ns on JSC per field, against
 * ~11 / ~19ns for this class — a 12-field form paid several microseconds of
 * pure object-shape setup per mount.
 *
 * `setValue` / `setTouched` / `reset` stay OWN properties (closures from
 * `createFieldState`), so destructuring a field keeps working. The lazy
 * signals live in `#private` slots, so `Object.keys(field)` lists only the
 * public data and methods. Note a `{ ...field }` spread no longer copies the
 * four lazy signals (prototype getters are not own properties); read them off
 * the field instead.
 */
/**
 * The field's WRITABLE error signal — module-private. The public
 * `FieldState.error` is a read-only accessor over it: every write goes
 * through the form (`setFieldError`, `setErrors`, validation), so the form is
 * the one owner of what a field's error is.
 */
const ERR: unique symbol = Symbol('error') as never

// Dev: a text-like `register()` writes the input's STRING into the field, so a
// field that held a boolean, Date or array silently changes type. Types reject
// that binding when the field's type is known; `useField('remember')` without a
// type argument is not, so say it. Checked after the event, on what the field
// then holds: a wrapper that keeps `register()`'s props and converts the value
// itself (its own `value` / `onInput`) did nothing wrong and stays silent.
function warnIfRetyped(field: string, value: Signal<unknown>): void {
  const held = value.peek()
  let hint: string | undefined
  if (typeof held === 'boolean') {
    hint = `a boolean. Use register("${field}", { type: 'checkbox' }) on an <input type="checkbox">.`
  } else if (held instanceof Date) {
    hint =
      `a Date. Convert it in your own \`value\` and \`onInput\` after the spread, or keep the input's string ` +
      `in the form (e.g. "2026-01-31") and convert it in onSubmit or in the schema.`
  } else if (Array.isArray(held)) {
    hint =
      `an array. Use useFieldArray for a list of inputs, register("${field}", { type: 'file' }) for a file input, ` +
      `or write the array yourself with form.setFieldValue("${field}", […]).`
  }
  if (hint === undefined) return
  queueMicrotask(() => {
    if (typeof value.peek() === 'string' && process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(`[Pyreon] register("${field}") wrote the text input's string into a field that held ${hint}`)
    }
  })
}

/** Nothing, as the same kind of value: the field's input goes on working with it. */
function blankLike(value: unknown): unknown {
  if (typeof value === 'string') return ''
  if (typeof value === 'boolean') return false

  return Array.isArray(value) ? [] : undefined
}

/**
 * A file input shows its own choice, whatever the field holds, and a real post
 * sends it: when the field is emptied (a reset, a sign-out), so is the input.
 */
function emptyWithField(value: Signal<unknown>, input: HTMLInputElement): void {
  const stop = value.subscribe(() => {
    stop()
    emptyLike(value.peek(), input)
  })
}

/** A new list, because `input.value = ''` empties the one the app may be uploading. jsdom cannot make one. */
function emptyLike(value: unknown, input: HTMLInputElement): void {
  if (value != null && (value as { length?: number }).length !== 0) return
  if (typeof DataTransfer === 'undefined') input.value = ''
  else input.files = new DataTransfer().files
}

class FieldStateImpl<T> implements FieldState<T> {
  value: Signal<T>
  dirty: Signal<boolean>
  setValue: (value: T) => void
  setTouched: () => void
  reset: () => void
  #newError: () => Signal<FieldError>
  #error: Signal<FieldError> | undefined = undefined
  #errorView: ReadonlySignal<FieldError> | undefined = undefined
  #touched: Signal<boolean> | undefined = undefined
  #disabled: Signal<boolean> | undefined = undefined
  #readOnly: Signal<boolean> | undefined = undefined

  constructor(
    value: Signal<T>,
    dirty: Signal<boolean>,
    newError: () => Signal<FieldError>,
    setValue: (value: T) => void,
    setTouched: () => void,
    reset: () => void,
  ) {
    this.value = value
    this.dirty = dirty
    this.setValue = setValue
    this.setTouched = setTouched
    this.reset = reset
    this.#newError = newError
  }

  // Lazy: the first read materializes the signal and every later read returns
  // the SAME instance (identity stable — load-bearing for reactive tracking).
  get [ERR](): Signal<FieldError> {
    return (this.#error ??= this.#newError())
  }

  // The public, read-only view — created on first read (most fields are read
  // through `register()` / `errors()`, which use the signal directly). A plain
  // function, NOT a `computed`: a computed belongs to the component that is
  // running when it is created, so the first reader's unmount would stop it for
  // every later reader. Reading through tracks the signal itself.
  get error(): ReadonlySignal<FieldError> {
    if (this.#errorView) return this.#errorView
    const source = this[ERR]
    return (this.#errorView = () => source())
  }

  /** Whoever takes the public `error` shows it: `useField()`, `form.fields.x.error()`. */
  get _errorTaken(): boolean {
    return this.#errorView !== undefined
  }

  get touched(): Signal<boolean> {
    if (this.#touched) return this.#touched
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('form.fieldSignalCreate', 1)
    // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
    return (this.#touched = signal(false))
  }

  get disabled(): Signal<boolean> {
    if (this.#disabled) return this.#disabled
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('form.fieldSignalCreate', 1)
    // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
    return (this.#disabled = signal(false))
  }

  get readOnly(): Signal<boolean> {
    if (this.#readOnly) return this.#readOnly
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('form.fieldSignalCreate', 1)
    // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
    return (this.#readOnly = signal(false))
  }

  /**
   * Reset the lazy error/touched signals — only the ones ever materialized: an
   * un-materialized one is already at its default, and creating it just to
   * write that default would defeat the lazy allocation.
   */
  _resetLazy(): void {
    this.#error?.set(undefined)
    this.#touched?.set(false)
  }
}

/**
 * What the form shares with this package's other entries (`useWatch`,
 * `@pyreon/form/issues`), on the form object under one symbol. Not public API.
 */
export const FORM_INTERNALS: unique symbol = Symbol.for('pyreon.form') as never

/** @internal See {@link FORM_INTERNALS}. */
export interface FormInternals {
  /** Changes when the registered field SET changes (`registerField` / `unregisterField`). */
  readonly fields: () => number
  /** The form's `focusOnError`: the default focus rule of `setIssues`. */
  readonly focus: boolean
  /** Is something on the page bound to this field? */
  readonly isOnPage: (field: string) => boolean
  /**
   * The form's message, created by the first `setIssues` / `formMessage`. The
   * core clears it when a submit starts and on `reset()`, so an old one can
   * never come back.
   */
  error?: Signal<FieldError>
  /** Clears what the user who signs out left in the form. What it returns looks once more, when all is cleared. */
  startOver?: () => (() => void) | void
}

/** `resetScope()`: a form that stays on the page (in a shell outside `<UserScope>`) starts over. */
const startFormOver = (internals: FormInternals): (() => void) | void => internals.startOver?.()

/**
 * Match a schema-error record to a field, routing each key to the MOST-SPECIFIC
 * registered field: an exact key match first (a top-level `email` OR a
 * first-class dot-path LEAF field `address.city`), else the first NESTED key
 * whose nearest registered ancestor is this field (e.g. `"address.city"` →
 * object field `"address"`). The zod/valibot/arktype adapters flatten a nested
 * issue to a dot-path key (`issuesToRecord`), so without this the error for an
 * object-valued field would match no top-level field and be silently dropped —
 * the form would report valid while the schema rejected. Pure + exported for
 * unit testing.
 *
 * LEAF-PREFERENCE tie-break: when the registered field set is passed, an
 * ancestor object field (`address`) does NOT claim a nested key that is ITSELF
 * a registered leaf field (`address.city`) or that a deeper registered object
 * ancestor owns — so a nested error auto-splits to the leaf field, never
 * double-surfacing on both. Omitting `fieldNames` keeps the legacy
 * first-nested-key behavior (the pure unit tests exercise the 2-arg form).
 */
export function matchSchemaErrorForField(
  schemaErrors: Record<string, FieldError | undefined>,
  name: string,
  fieldNames?: ReadonlySet<string>,
): FieldError | undefined {
  if (schemaErrors[name] !== undefined) return schemaErrors[name]
  const prefix = `${name}.`
  for (const key in schemaErrors) {
    if (schemaErrors[key] === undefined) continue
    if (!key.startsWith(prefix)) continue
    if (fieldNames !== undefined) {
      // A more-specific registered field owns this key: the leaf itself
      // (exact match), or a deeper registered object ancestor. `name` claims
      // the key ONLY when it is the key's NEAREST registered ancestor.
      if (fieldNames.has(key)) continue
      if (nearestAncestorField(key, fieldNames) !== name) continue
    }

    return schemaErrors[key]
  }

  return undefined
}

/**
 * Schema-error keys that match NO registered field — a genuine schema/field
 * shape mismatch (typo, an extra schema rule, or a path-less whole-form error
 * under the `""` key). These must NOT be silently dropped: the form is treated
 * as invalid and the keys are surfaced. Pure + exported for unit testing.
 *
 * A key is MATCHED (not orphan) when it is EXACTLY a field name — a top-level
 * `email` OR a first-class dot-path leaf field `address.city` — or when it is
 * NESTED under a registered object field (`address.city` under object field
 * `address`, or a deeper `a.b.c` under object field `a.b`). The exact-match
 * arm is what makes dot-path leaf fields first-class: without it a leaf error
 * `address.city` was flagged as an orphan (its top segment `address` is not a
 * field), so a leaf field + schema produced a spurious `error` even
 * though the error had already routed to the leaf.
 */
export function orphanSchemaErrorKeys(
  schemaErrors: Record<string, FieldError | undefined>,
  fieldNames: ReadonlySet<string>,
): string[] {
  const orphans: string[] = []
  for (const key in schemaErrors) {
    if (schemaErrors[key] === undefined) continue
    if (fieldNames.has(key)) continue // exact field (top-level OR dot-path leaf)
    if (nearestAncestorField(key, fieldNames) !== undefined) continue // nested under object field
    orphans.push(key)
  }

  return orphans
}

/**
 * Resolve a `schema` option into the whole-form `SchemaValidateFn` the form
 * runs — accepting a plain function, a `@pyreon/validation` typed adapter
 * (`{ _infer, validator }`), OR a raw Standard Schema (zod/valibot/arktype/`s`
 * — no adapter, no cast) via `@pyreon/validation`'s bridge. Returns undefined
 * when no schema is configured (`schema` absent / null).
 *
 * An UNRECOGNIZED non-null schema THROWS. Returning undefined here (the
 * pre-fix behavior) silently DISABLED all schema validation: a zod<3.24
 * schema (no `~standard` support) or a typo'd object made `validate()`
 * report true and `onSubmit` fire with unvalidated data — while
 * `@pyreon/store` throws for the identical input (`extractParseFn` in
 * `@pyreon/validation`, whose message this mirrors).
 */
export function resolveSchemaValidator<TValues extends object>(
  schemaInput: unknown,
): SchemaValidateFn<TValues> | undefined {
  if (schemaInput == null) return undefined
  // A `@pyreon/validation` typed adapter (`{ _infer, validator }`) — always a
  // plain object; unwrap to its pre-built validator.
  if (
    typeof schemaInput === 'object' &&
    '_infer' in schemaInput &&
    'validator' in schemaInput
  ) {
    return (schemaInput as { validator: SchemaValidateFn<TValues> }).validator
  }
  // A raw Standard Schema — MUST be checked BEFORE the bare-`function` fallback
  // below, because an ArkType schema is a CALLABLE that carries `~standard`
  // (`type("string")` returns a function). If the `typeof === 'function'` arm
  // ran first (as it did before this fix), a raw ArkType schema hit it and was
  // mistreated as a hand-written `SchemaValidateFn` — invoked with the wrong
  // signature, silently no-opping validation. `isStandardSchema` (fixed in
  // @pyreon/validation, #2243, to accept callables) now recognizes both
  // zod/valibot OBJECT schemas AND ArkType CALLABLE schemas, narrowing to
  // `StandardSchemaV1`, which the bridge takes directly.
  if (isStandardSchema(schemaInput)) {
    return standardSchemaToValidator<TValues>(schemaInput)
  }
  // Fallback: a hand-written whole-form `SchemaValidateFn` — a plain function
  // WITHOUT `~standard`.
  if (typeof schemaInput === 'function') return schemaInput as SchemaValidateFn<TValues>
  throw new Error(
    '[Pyreon] `schema` must be a SchemaValidateFn, a TypedSchemaAdapter ' +
      '(from @pyreon/validation), or a Standard Schema-compliant object ' +
      '(zod 3.24+, valibot 1.0+, arktype 2.0+, Effect Schema, etc.). ' +
      'The value passed is none of these — a zod<3.24 schema (no `~standard` ' +
      'support) or a mistyped object would otherwise silently DISABLE all ' +
      'schema validation. See https://standardschema.dev/ for the spec.',
  )
}

/**
 * Does this validation result represent a REAL error?
 *
 * `undefined` and `''` both mean "valid". The empty string matters because it
 * is what a validator's valid branch naturally returns when its invalid branch
 * returns a message (`v.length < 3 ? 'too short' : ''`), and treating it as an
 * error produced a form that could never submit and never said why.
 */
export function isRealError(err: FieldError): boolean {
  return err !== undefined && err !== ''
}

/**
 * Create a signal-based form. Returns reactive field states, form-level
 * signals, and handlers for submit/reset/validate.
 *
 * @example
 * const form = useForm({
 *   initialValues: { email: '', password: '', remember: false },
 *   validators: {
 *     email: (v) => (!v ? 'Required' : undefined),
 *     password: (v, all) => (v.length < 8 ? 'Too short' : undefined),
 *   },
 *   onSubmit: async (values) => { await login(values) },
 * })
 *
 * // Bind with register():
 * // h('input', form.register('email'))
 * // h('input', { type: 'checkbox', ...form.register('remember', { type: 'checkbox' }) })
 */
// oxlint-disable-next-line no-unnecessary-type-arguments
export function useForm<TValues extends object = Record<string, unknown>>(
  options: UseFormOptions<TValues>,
): FormState<TValues> {
  return _lastingWith(useForm, options, makeForm<TValues>)
}

function makeForm<TValues extends object>(options: UseFormOptions<TValues>): FormState<TValues> {
  const opts = options as UseFormOptions<Record<string, unknown>>
  const { initialValues: rawInitialValues, onSubmit, validators, schema: schemaInput, validateOn = 'blur', debounceMs, focusOnError = true } = opts
  const issues = options.issues

  // Resolve initialValues — static object or reactive accessor
  const initialValues = typeof rawInitialValues === 'function'
    ? (rawInitialValues as () => Record<string, unknown>)()
    : rawInitialValues

  // Resolve the schema option: a plain SchemaValidateFn, a @pyreon/validation
  // typed adapter (`{ _infer, validator }`), or a RAW Standard Schema
  // (zod/valibot/arktype — accepted directly, no adapter, no `as never` cast).
  const schema = resolveSchemaValidator<TValues>(schemaInput)

  // A DECLARATIVE schema (a raw Standard Schema OR a @pyreon/validation typed
  // adapter — anything that is NOT a plain function) describes the NESTED
  // domain shape. When the form declares dot-path LEAF fields, such a schema
  // receives the NESTED value shape (`{ address: { city } }` rebuilt from flat
  // `{ 'address.city' }`) so a nested zod/valibot/arktype/`s` schema validates
  // correctly, and its per-leaf-path errors (`address.city`) auto-split back to
  // the matching leaf fields (see `getSchemaInput`). A plain `SchemaValidateFn`
  // is the user's own code reading the form's flat `TValues` — it ALWAYS
  // receives the flat shape (its declared type contract), never nested.
  const schemaIsDeclarative = schemaInput != null && typeof schemaInput !== 'function'

  // Mutable per-field validator map — seeded from `options.validators`, extended
  // at runtime by `registerField` (dynamic fields). The field closures read
  // `fieldValidators[name]`, so a validator added post-creation is picked up.
  const fieldValidators: Record<string, ValidateFn<unknown, TValues>> = {
    ...((validators ?? {}) as unknown as Record<string, ValidateFn<unknown, TValues>>),
  }

  // Build field states.
  //
  // STATIC-BY-DEFAULT FIELD MODEL. `fieldEntries` starts from `initialValues`
  // and is the shape the whole form is built on: `values()`/`getValues()`
  // iterate it (memoised / epoch-cached), the submit payload is assembled from it, and
  // dirty/touched aggregation keys on it. There is NO lazy AUTO-registration
  // (a field first seen by `useField`/`register` would NOT be in `fieldEntries`,
  // so its value would never reach `onSubmit` — a silent data-loss bug), which
  // is why using an undeclared field THROWS. The ONLY way to add a field after
  // creation is the EXPLICIT `form.registerField(name, initial, validator?)`
  // escape hatch (+ `unregisterField`) — for dynamic / data-driven forms. It
  // mutates `fieldEntries` + all the per-field machinery in lockstep, so the
  // field is fully first-class (reaches `values()`/`onSubmit`, participates in
  // validity). Registration stays explicit; only the "no *silent* auto-register"
  // invariant is load-bearing.
  //
  // `unregisterField` REPLACES the list. A validator may remove a field while
  // `validate()` walks it, and a list that gets shorter makes the walk skip the
  // next field: its validator would not run, and the form would submit.
  let fieldEntries = Object.entries(initialValues) as [
    keyof TValues & string,
    TValues[keyof TValues],
  ][]

  // Registered field names (top-level AND dot-path leaf) — used to match/route
  // schema errors so a leaf (`address.city`), a nested, or a path-less schema
  // error is never silently dropped or spuriously flagged.
  const fieldNames: Set<string> = new Set(fieldEntries.map(([n]) => String(n)))

  // Dev-only ambiguity guard: declaring BOTH an object field `address` AND a
  // dot-path leaf `address.city` is confusing — a schema error keyed
  // `address.city` deterministically routes to the more-specific LEAF field
  // (the object field no longer double-claims it), but you now hold "city" in
  // two places. Not corrupting (the flat value model keeps the keys separate),
  // so this warns rather than throws — pick one style per branch.
  if (process.env.NODE_ENV !== 'production') {
    const conflict = findPathAncestorConflict([...fieldNames])
    if (conflict) {
      console.warn(
        `[Pyreon] Ambiguous field declaration: an object field "${conflict[0]}" AND a ` +
          `dot-path leaf field "${conflict[1]}" are both declared. A schema/validator error keyed ` +
          `"${conflict[1]}" routes to the LEAF field "${conflict[1]}" (the object field "${conflict[0]}" ` +
          `no longer receives nested errors a leaf owns). Declare EITHER the object field (nested errors ` +
          `route to it) OR the leaf field(s) (each surfaces its own error) — not both.`,
      )
    }
  }

  const fields = {} as { [K in keyof TValues]: FieldStateImpl<TValues[K]> }

  // The fields whose error was set from OUTSIDE (`setFieldError`, `setErrors`,
  // `setIssues`, an upload adapter): a server's answer about the value it got.
  // The form's own validators know nothing about it, so they must not clear it;
  // it goes when the value changes, on the next submit (or `validate()` /
  // `trigger()`) and on a reset.
  let outsideErrors = new Set<string>()

  /** Every result of the form's own validators is written here. */
  const setOwnError = (name: keyof TValues & string, error: FieldError): void => {
    // An input on its way out (a row that fades) still blurs after `unregisterField`.
    if (!outsideErrors.has(name)) fields[name]?.[ERR].set(error)
  }

  // Abort controller for cancelling in-flight validators on unmount.
  // Recreated per validation cycle so the signal stays usable across
  // multiple submit calls (AbortController is one-shot: once aborted,
  // signal.aborted stays true forever).
  // Created on first use: most forms never run a field validator, and an
  // AbortController per form was a measurable share of setup. `null` means
  // "no controller yet / the last one was retired"; the next validator run
  // creates a fresh one.
  let abortController: AbortController | null = null
  const abortSignal = (): AbortSignal => (abortController ??= new AbortController()).signal

  // Debounce timers per field — stored in Set for better tracking
  const debounceTimers: Partial<Record<keyof TValues, ReturnType<typeof setTimeout>>> = {}
  // Created on the first debounced validation; a form without `debounceMs`
  // never needs it.
  let allTimers: Set<ReturnType<typeof setTimeout>> | null = null

  // Validation version per field — used to discard stale async results
  const validationVersions: Partial<Record<keyof TValues, number>> = {}

  // Monotonic source for EVERY version value in `validationVersions` and
  // `schemaFieldVersions` (seeds AND per-run bumps). Every version the form
  // ever hands out is globally unique, so a still-in-flight async validator
  // captured before an `unregisterField()` + `registerField()` cycle can
  // NEVER collide with the fresh field's versions. Pre-fix, re-registering a
  // name re-seeded its version at 0 — reusing the old field's version space —
  // and the stale result then passed the `=== currentVersion` guard and wrote
  // its error onto the fresh field.
  let _versionCounter = 0

  // Per-field NON-debounced validator (the `runValidation` closure built in
  // the field loop). Stored so `trigger(name)` can validate a field/subset
  // immediately, reusing the exact same validation path as auto-validation.
  const fieldRunValidation: Partial<Record<keyof TValues, (v: unknown) => Promise<FieldError>>> = {}

  // Two snapshots of all values, for two kinds of reader:
  //
  // - INTERNAL reads (validators' `allValues`, the schema input, submit) use
  //   the epoch cache below: rebuilt only when a value-mutation METHOD
  //   (setValue, field.reset, setInitialValues, register/unregister) bumped
  //   `_valuesEpoch`, so a clean read is an integer compare + cached-object
  //   return and nothing subscribes to the value signals. A direct
  //   `form.fields.x.value.set(...)` bypasses the epoch (as it bypasses
  //   dirty-tracking + auto-validation).
  // - The PUBLIC `values()` / `getValues()` read `valuesComputed` (declared
  //   after the field state): a lazy computed over every value signal and the
  //   field set. A clean read returns its cached object; it re-derives only
  //   after a change, including a direct `value.set(...)`, and a computed /
  //   effect over it tracks every field (#4824). It subscribes to the value
  //   signals only once something has read it.
  let _valuesEpoch = 0
  let _valuesCache: TValues | undefined
  let _valuesCacheEpoch = -1
  const getValues = (): TValues => {
    if (_valuesCacheEpoch === _valuesEpoch && _valuesCache !== undefined) return _valuesCache
    const values = {} as TValues
    for (const [name] of fieldEntries) {
      const f = fields[name]
      // Branch on FIELD EXISTENCE, never on value nullishness: `?? initial`
      // silently swallowed an explicit `null`/`undefined` field value (a
      // cleared `FileList | null` file field) and reported the stale initial.
      // The fallback reads `currentInitials` (the LIVE baseline), matching
      // getSubmitValues — `initialValues` ignored `reset(values)` re-basing.
      ;(values as Record<string, unknown>)[name] = f
        ? f.value.peek()
        : (currentInitials as Record<string, unknown>)[name]
    }
    _valuesCache = values
    _valuesCacheEpoch = _valuesEpoch

    return values
  }

  // Values as seen by the SCHEMA. The form's value model stays FLAT end-to-end
  // (`values()` / `getValues()` / `onSubmit` keep flat dot-path keys), but a
  // DECLARATIVE schema over a dot-path-leaf form is authored against the NESTED
  // domain shape — so we transiently rebuild the nested shape here. This is the
  // "auto-split" enabler: a nested schema then produces per-leaf-path errors
  // (`address.city`) that route to the registered leaf fields. Only nests when
  // a dot-path leaf field is actually registered (checked live so a
  // `registerField('a.b')` is picked up); every other form feeds the flat shape
  // verbatim → zero behavior change. A plain SchemaValidateFn is never nested.
  const getSchemaInput = (): Record<string, unknown> => {
    const flat = getValues() as Record<string, unknown>
    if (!schemaIsDeclarative) return flat
    for (const n of fieldNames) {
      if (n.includes('.')) return nestValues(flat)
    }

    return flat
  }

  // Helper for submit — excludes disabled fields from payload.
  // Form-level disabled always takes priority over field-level.
  const getSubmitValues = (): TValues => {
    const values = {} as TValues
    const formIsDisabled = formDisabled.peek()
    for (const [name] of fieldEntries) {
      const f = fields[name]
      // Form-level disabled → ALL fields excluded
      // Field-level disabled → only that field excluded
      if (formIsDisabled || f?.disabled.peek()) continue
      // Field existence (not `??`) — see getValues: an explicit null/undefined
      // value must reach the submit payload, not be masked by the initial.
      ;(values as Record<string, unknown>)[name] = f
        ? f.value.peek()
        : (currentInitials as Record<string, unknown>)[name]
    }

    return values
  }

  // Per-field schema-version tracking — independent of `validationVersions`
  // (which tracks per-field-validator runs) so an in-flight schema call from
  // ONE field's blur doesn't get clobbered by another field's blur. Each
  // call captures the current version, awaits the schema, and writes only
  // if the version is still current.
  const schemaFieldVersions: Partial<Record<keyof TValues, number>> = {}

  /**
   * Run the form-level schema and apply ONLY this field's error.
   *
   * Used by `setTouched` when `validateOn: 'blur'` is set AND a schema is
   * configured AND the field has no per-field validator. Without this,
   * schema-only forms with `validateOn: 'blur'` would silently skip
   * blur-time validation — the schema only fires in `validate()` on
   * submit (W10).
   *
   * Deliberately does NOT touch other fields' errors. Blur validates the
   * field that was blurred; surprising the user with errors on fields
   * they haven't visited yet would defeat the `touched`-gated display
   * convention every form library follows.
   */
  const runSchemaForField = async (name: keyof TValues & string): Promise<boolean> => {
    /* v8 ignore next — every caller gates on `schema` first; defensive guard. */
    if (!schema) return true
    // Monotonic counter (never a `+1` on the per-field slot) so a version
    // can't be reused across an unregister/re-register of the same name.
    schemaFieldVersions[name] = ++_versionCounter
    const v = schemaFieldVersions[name]
    let result: Record<string, FieldError | undefined>
    try {
      // Cast: `getSchemaInput` may return the NESTED runtime view (not literally
      // `TValues`, which is the flat model) — the schema validates it
      // structurally. Typed deep-path inference is deferred (#2209).
      result = (await schema(getSchemaInput() as TValues)) as Record<string, FieldError | undefined>
    } catch (err) {
      // A THROWING schema used to be swallowed by a `.catch(() => {})` at every
      // blur / change / trigger call site, so the field silently kept whatever
      // error it had and nothing said the schema was broken until submit (and
      // not even then if the user never submitted). Surface it the same way
      // `validate()` does — as the form's `error` — plus a dev warning.
      if (disposed || schemaFieldVersions[name] !== v) return false
      submitError.set(err)
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `[Pyreon] useForm: the schema threw while validating field "${name}". ` +
            `The error is exposed as form.error(). A schema should return an error ` +
            `record, not throw.`,
          err,
        )
      }

      return false
    }
    // Discard stale result if a newer blur on the same field has fired, or the
    // field was reset / re-based meanwhile (both bump the version).
    if (disposed || schemaFieldVersions[name] !== v) return true
    const field = fields[name]
    /* v8 ignore next — `name` always comes from the registered `fields` map; defensive guard. */
    if (!field) return true
    // Route to this field: exact match (a leaf `address.city` or top-level),
    // else the nested error whose nearest registered ancestor is `name` (an
    // object field `address` surfaces `address.city`). Passing `fieldNames`
    // applies the leaf-preference tie-break so an object field never claims a
    // key a registered leaf owns.
    const own = matchSchemaErrorForField(result, name, fieldNames)
    setOwnError(name, own)

    return !isRealError(own)
  }

  // Clear all pending debounce timers
  const clearAllTimers = () => {
    for (const key of Object.keys(debounceTimers)) {
      clearTimeout(debounceTimers[key as keyof TValues])
      delete debounceTimers[key as keyof TValues]
    }
    allTimers?.clear()
  }

  const isValidating = signal(false)
  const submitError = signal<unknown>(undefined)
  // Whether the most recent submit completed successfully (onSubmit ran
  // without a validation failure / throw). false at each submit start + reset.
  const isSubmitSuccessful = signal(false)
  const formDisabled = signal(false)
  const formReadOnly = signal(false)
  // Declared up-front so per-field auto-revalidation effects (set up in the
  // loop below) can read it. Each `handleSubmit()` increments it; the
  // change-mode trigger fires once `submitCount > 0` so users see live
  // error correction after the first failed submit.
  const submitCount = signal(0)

  // Track current initial values (mutable for setInitialValues)
  let currentInitials = { ...initialValues }

  // Track whether the form has been disposed (unmounted)
  let disposed = false

  // ── Incremental count tracking (PR 2: granular form state) ──────────────────
  //
  // Pre-fix, `form.isValid` / `form.isDirty` were O(N) computeds that
  // iterated every field's `error` / `dirty` signal on every recompute.
  // Any field write that flipped error/dirty invalidated the form-level
  // computed → next read scanned all N fields. With 10k fields, that's
  // 10k signal reads per `useFormState` invocation that touches isValid.
  //
  // Fix: maintain `_invalidCount` and `_dirtyCount` signals updated
  // incrementally via per-field `signal.subscribe` listeners (one per
  // field, light — `signal.subscribe` adds to the Set with no effect-
  // framework overhead). isValid/isDirty become O(1) reads of these
  // count signals. The bookkeeping cost is one Set-add per field at
  // mount + one comparison per error/dirty signal write.
  //
  // Verified against the forms-stress benchmark: `formStateReadSelector-10k`
  // counter signature dropped from `fieldsRead = 10000` to `fieldsRead = 0`
  // (selector + getter-backed summary in use-form-state.ts only reads
  // `summary.isValid` → reads `_invalidCount` → no field iteration).
  const _invalidCount = signal(0)
  // Bumped when the registered field SET changes — see FORM_INTERNALS.
  const _fieldsVersion = signal(0)
  const internals: FormInternals = { fields: _fieldsVersion, focus: focusOnError, isOnPage: (field) => isOnPage(field) }
  const _dirtyCount = signal(0)

  // Per-field fine-grained signal allocation at form SETUP (useForm runs
  // once), not per-render — this IS the documented form architecture
  // ("value/error/touched/dirty are independent Signal<T>"), not the
  // signal-in-render-loop anti-pattern the rule targets. Disabled per-site.
  // Build one field's FieldState + its per-field machinery. Extracted from the
  // setup loop so `registerField` can create a field at runtime with the EXACT
  // same wiring (dynamic / data-driven forms — an EXPLICIT escape hatch from the
  // static model; still no lazy AUTO-registration).
  const createFieldState = (
    name: keyof TValues & string,
    initial: TValues[keyof TValues],
  ): FieldState<unknown> => {
    // ONE source of truth for the field's baseline: `currentInitials[name]`
    // (the record `setInitialValues` / `reset(values)` / `registerField`
    // mutate). The captured `initial` param seeds the value signal ONLY —
    // pre-fix the dirty compare and `field.reset()` read the captured value,
    // so a `reset({ name: 'saved' })` re-base was not durable: typing back to
    // 'saved' stayed dirty forever, and `resetField()` / a later plain
    // `reset()` reverted to the ORIGINAL initial instead of the new baseline.
    const getBaseline = (): TValues[typeof name] =>
      (currentInitials as Record<string, unknown>)[name] as TValues[typeof name]
    // EAGER: value + dirty. Both are written by `setValue` on the keystroke hot
    // path, so they're allocated up front and captured DIRECTLY in the closures
    // below — no getter indirection on the hot path, so no V8 deopt risk (the
    // trap that reverted the earlier dirty-count-inline attempt). The other four
    // per-field signals (error/touched/disabled/readOnly) sit off every
    // keystroke and are LAZY — materialized on first access — so a freshly
    // created N-field form allocates 2N signals at setup instead of 6N.
    // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
    const valueSig = signal(initial) as Signal<TValues[typeof name]>
    // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
    const dirtySig = signal(false)
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('form.fieldSignalCreate', 2)

    // The error signal attaches its `_invalidCount` subscriber when it is
    // created — until then the field has no error and contributes 0, so the
    // count stays correct. The class getter calls this on first read.
    const newError = (): Signal<FieldError> => {
      // pyreon-lint-disable-next-line pyreon/no-signal-in-loop
      const s = signal<FieldError>(undefined)
      if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('form.fieldSignalCreate', 1)
      let prevHasError = false
      s.subscribe(() => {
      // An empty-string error is NO error. A validator whose "valid" branch
      // returns `''` — the natural shape when the invalid branch returns a
      // message — otherwise makes the field permanently invalid while
      // DISPLAYING nothing: `errors()` reads `''`, so the UI shows no message,
      // `validate()` returns false, and `handleSubmit` silently never calls
      // `onSubmit`. A dead form with no visible cause.
        const hasError = isRealError(s.peek())
        if (hasError !== prevHasError) {
          _invalidCount.update((n) => (hasError ? n + 1 : n - 1))
          prevHasError = hasError
        }
      })

      return s
    }

    // Seed the validation version from the monotonic form-level counter —
    // NEVER 0. A 0-seed reused the version space of a previously-registered
    // field with the same name (unregister + re-register), letting a
    // still-in-flight old async validator's captured version collide.
    validationVersions[name] = ++_versionCounter

    // The 3 `setOwnError(...)` calls below are in MUTUALLY EXCLUSIVE
    // branches (validator success, validator threw, no validator
    // configured) — at most ONE fires per invocation. The lint rule
    // counts function-scope total writes, not per-branch fan-out, so
    // it can't see the discriminator. Wrapping in batch() would add
    // overhead with zero benefit (batch of 1 write is a no-op).
    // pyreon-lint-disable-next-line pyreon/no-unbatched-updates
    const runValidation = async (value: TValues[typeof name]) => {
      const fieldValidator = fieldValidators[name]
      if (fieldValidator) {
        // Bump version to track this validation run — monotonic counter, so
        // the value is unique across the form's whole lifetime (see
        // `_versionCounter` above).
        validationVersions[name] = ++_versionCounter
        const currentVersion = validationVersions[name]
        try {
          const result = await fieldValidator(value, getValues(), abortSignal())
          // Only apply result if this is still the latest validation and not disposed
          if (!disposed && validationVersions[name] === currentVersion) {
            setOwnError(name, result)
          }

          return result
        } catch (err) {
          // Abort errors are expected when form unmounts; don't treat as validation error
          if (err instanceof Error && err.name === 'AbortError') {
            return undefined
          }
          // Validator threw — treat as error string if possible
          if (!disposed && validationVersions[name] === currentVersion) {
            const message = err instanceof Error ? err.message : String(err)
            setOwnError(name, message)
          }

          return err instanceof Error ? err.message : String(err)
        }
      }
      setOwnError(name, undefined)

      return undefined
    }
    // Expose the non-debounced validator for `trigger(name)`.
    fieldRunValidation[name] = runValidation as (v: unknown) => Promise<FieldError>

    const validateField = debounceMs
      ? (value: TValues[typeof name]) => {
          clearTimeout(debounceTimers[name])
          return new Promise<FieldError>((resolve) => {
            const timer = setTimeout(async () => {
              allTimers?.delete(timer)
              try {
                resolve(await runValidation(value))
              } catch (err) {
                /* v8 ignore next 2 — unreachable: runValidation catches its own errors and
                   returns; it never throws, so this defensive outer catch never fires. */
                resolve(err instanceof Error ? err.message : String(err))
              }
            }, debounceMs)
            debounceTimers[name] = timer
            ;(allTimers ??= new Set()).add(timer)
          })
        }
      : runValidation

    // The schema-only counterpart of `validateField`. Pre-fix, schema-validated
    // fields ran the WHOLE-FORM schema on every keystroke regardless of
    // `debounceMs` — the option silently applied only to per-field validators.
    // Shares the SAME per-field timer slot, so a field never has two pending
    // debounced runs, and `reset` / `trigger` / `validate` clear it alike.
    const validateSchemaField = debounceMs
      ? () => {
          clearTimeout(debounceTimers[name])
          const timer = setTimeout(() => {
            allTimers?.delete(timer)
            void runSchemaForField(name)
          }, debounceMs)
          debounceTimers[name] = timer
          ;(allTimers ??= new Set()).add(timer)
        }
      : () => {
          void runSchemaForField(name)
        }

    // Auto-validation is driven INLINE from `setValue` (the canonical value-
    // mutation path) — NOT a per-field `effect()`. The effect approach cost a
    // per-field EffectScope at setup (N effects, the dominant per-field
    // allocation) AND re-ran on EVERY keystroke (tracking `valueSig`), even in
    // the default `blur` mode where the body no-ops. Driving it from setValue
    // removes both costs: setup allocates no per-field effect, and a keystroke
    // pays only a cheap `submitCount.peek()` read instead of an effect flush.
    //
    // The two trigger conditions are preserved exactly:
    //   1. validateOn === 'change' — validate on every value change.
    //   2. submitCount > 0 (any mode) — live error-correction after a failed
    //      submit (the "stale errors after submit" UX fix). `handleSubmit`
    //      already validates ALL fields on submit, so the submitCount→1 flip
    //      needs no per-field reaction; only SUBSEQUENT keystrokes do, which
    //      setValue handles via `submitCount.peek()`.
    // (change-mode validation of the INITIAL values is run once after the
    //  field loop — see the `validateOn === 'change'` block below.)

    // Incremental count subscribers — see `_invalidCount` / `_dirtyCount`
    // declarations above for the rationale. signal.subscribe is the
    // lightweight subscriber path: adds to the signal's `_s` Set with no
    // effect-framework overhead (no scope, no auto-track, no deps array).
    // The DIRTY subscriber is eager (dirty is allocated up front). The ERROR
    // subscriber lives in `newError` and attaches when the error signal first
    // materializes — until then the field has no error and contributes 0 to
    // `_invalidCount`, so the count is correct without an eager subscriber.
    let prevIsDirty = false
    dirtySig.subscribe(() => {
      const isFieldDirty = dirtySig.peek()
      /* v8 ignore next — false arm unreachable: dirtySig (a boolean) only NOTIFIES on a
         flip, so when this subscriber runs isFieldDirty always differs from prevIsDirty. */
      if (isFieldDirty !== prevIsDirty) {
        _dirtyCount.update((n) => (isFieldDirty ? n + 1 : n - 1))
        prevIsDirty = isFieldDirty
      }
    })

    const setValue = (value: TValues[typeof name]): void => {
        // An error from outside is about the value it was given for.
        if (outsideErrors.has(name) && !structuredEqual(value, valueSig.peek())) setFieldError(name, undefined)
        valueSig.set(value)
        _valuesEpoch++ // invalidate the values() snapshot cache
        // Deep comparison for objects/arrays, reference for primitives —
        // against the LIVE baseline (durable across reset(values) re-basing).
        dirtySig.set(!structuredEqual(value, getBaseline()))
        // Auto-validate inline (replaces the removed per-field effect):
        // change-mode validates every keystroke; post-failed-submit
        // (submitCount > 0) validates live so errors clear as the user fixes.
        // `.peek()` reads submitCount without subscribing (no tracking needed —
        // setValue is imperative).
        if (validateOn === 'change' || submitCount.peek() > 0) {
          // A schema-only field (no per-field validator) must re-run the form
          // SCHEMA here — exactly as the blur path (`setTouched`) does. Calling
          // `validateField` for a validator-less field only CLEARS the error
          // (runValidation → setOwnError(name, undefined)), so on a keystroke that
          // is still invalid it blind-clears and `isValid` flips true while the
          // schema still rejects (submittable invalid data). Fields WITH a
          // per-field validator keep `validateField` (validator precedence).
          if (schema && !fieldValidators[name]) {
            validateSchemaField()
          } else {
            validateField(value)
          }
        }
      }
    const setTouched = (): void => {
        field.touched.set(true)
        if (validateOn === 'blur') {
          // Run the per-field validator (matches `validators[name]`).
          validateField(valueSig.peek())
          // Schema-only forms (no per-field validators) used to silently
          // skip blur-time validation — `validateField` is a no-op when
          // there's no `validators[name]`, and the schema only fires
          // inside `validate()` on submit. That made `validateOn: 'blur'`
          // a lie for schema-only forms (W10).
          //
          // Fix: when a schema is configured AND there's no per-field
          // validator for this field, run the schema and apply ONLY this
          // field's resulting error. Other fields' errors are left
          // untouched — blur should validate the field that was blurred,
          // not surprise the user with errors on fields they haven't
          // visited yet.
          if (schema && !fieldValidators[name]) {
            // A throwing schema is surfaced as `error` inside
            // runSchemaForField (it used to be swallowed right here).
            validateSchemaField()
          }
        }
      }
    const reset = (): void => {
        // Invalidate every in-flight validation for this field. Without this a
        // pending async validator (a "username taken" server check) resolved
        // AFTER the reset and wrote its error onto the now-empty pristine
        // field — its captured version was still current. Both version maps
        // are bumped from the monotonic counter, so any result captured before
        // this line is discarded by the `=== currentVersion` guards.
        validationVersions[name] = ++_versionCounter
        schemaFieldVersions[name] = ++_versionCounter
        outsideErrors.delete(name)
        // batch() so consumers reading multiple per-field signals
        // (e.g. a UI binding both error + dirty for "show validation
        // hint") get notified once per field-reset, not four times.
        // Fires per-field on form.reset() and explicit reverts.
        batch(() => {
          // Revert to the LIVE baseline (`currentInitials[name]`), not the
          // captured original — reset(values)'s re-base must be durable.
          valueSig.set(getBaseline())
          dirtySig.set(false)
          // Only reset the lazy signals if they were ever materialized — an
          // un-materialized error/touched is already at its default, so there's
          // nothing to reset (and materializing one just to write its default
          // would defeat the lazy allocation).
          field._resetLazy()
        })
        _valuesEpoch++ // value reverted to initial → invalidate snapshot cache
        clearTimeout(debounceTimers[name])
      }
    const field = new FieldStateImpl<TValues[typeof name]>(
      valueSig,
      dirtySig,
      newError,
      setValue,
      setTouched,
      reset,
    )
    fields[name] = field

    // change-mode forms validate their INITIAL value once at setup — the
    // removed per-field effect ran once on creation; this preserves that
    // exactly (per-field, debounced if `debounceMs` is set, since it uses the
    // same `validateField`). blur/submit modes stay passive until a blur /
    // submit. `showError` still gates display on `touched`.
    if (validateOn === 'change') {
      // Same schema-only rule as setValue above: a validator-less field must
      // run the schema, not `validateField` (which would only clear).
      if (schema && !fieldValidators[name]) {
        validateSchemaField()
      } else {
        validateField(valueSig.peek())
      }
    }

    return fields[name] as FieldState<unknown>
  }

  for (const [name, initial] of fieldEntries) {
    createFieldState(name, initial)
  }

  // Clean up debounce timers, cancel in-flight validators, and dispose on unmount
  onUnmount(() => {
    disposed = true
    clearAllTimers()
    // Kept (and created if needed) in the aborted state, so a validator that
    // still starts after unmount sees an aborted signal, as it always did.
    ;(abortController ??= new AbortController()).abort()
  })

  const isSubmitting = signal(false)

  // Form-level computed signals — O(1) reads of incrementally-tracked
  // count signals. Pre-fix these iterated all N fields on every recompute
  // (and re-allocated the `fieldEntries.map` array). Post-fix they're
  // pure scalar reads. See `_invalidCount` / `_dirtyCount` setup above.
  // The PUBLIC values snapshot — see the note on the epoch cache above.
  // Lazy: allocated per form, but it reads (and so subscribes to) the value
  // signals only once `values()` / `getValues()` is first called.
  const valuesComputed = computed((): TValues => {
    _fieldsVersion()
    const values = {} as TValues
    for (const [name] of fieldEntries) {
      const f = fields[name]
      ;(values as Record<string, unknown>)[name] = f
        ? f.value()
        : (currentInitials as Record<string, unknown>)[name]
    }

    return values
  })
  const isValid = computed(() => _invalidCount() === 0)
  const isDirty = computed(() => _dirtyCount() > 0)
  const isSubmitted = computed(() => submitCount() > 0)

  // Read all values, or a single field's value (react-hook-form parity).
  function getValuesPublic(): TValues
  function getValuesPublic<K extends keyof TValues>(field: K): TValues[K]
  function getValuesPublic<K extends keyof TValues>(field?: K): TValues | TValues[K] {
    if (field === undefined) return valuesComputed()

    // Tracked like `fields[field].value()` — a computed/effect over
    // `getValues('x')` re-runs when `x` changes.
    return fields[field].value()
  }

  // Aggregate dirty/touched records (only the dirty/touched fields present).
  // Reactive: reads each field's signal, so calling inside a reactive scope
  // tracks the set (matching react-hook-form's reactive dirtyFields/touchedFields).
  const dirtyFields = (): Partial<Record<keyof TValues, boolean>> => {
    _fieldsVersion() // track the field SET (registerField / unregisterField)
    const out = {} as Partial<Record<keyof TValues, boolean>>
    for (const [name] of fieldEntries) if (fields[name].dirty()) out[name] = true

    return out
  }
  const touchedFields = (): Partial<Record<keyof TValues, boolean>> => {
    _fieldsVersion()
    const out = {} as Partial<Record<keyof TValues, boolean>>
    for (const [name] of fieldEntries) if (fields[name].touched()) out[name] = true

    return out
  }

  // `| undefined` is the honest type: an unknown/unregistered name returns
  // undefined at runtime (probe semantics — useful for "does this dynamic
  // field exist?"), and the old non-optional signature just deferred the
  // crash to the caller's first property read.
  const getFieldState = <K extends keyof TValues>(
    field: K,
  ): FieldState<TValues[K]> | undefined => fields[field]

  // Internal (untracked) — `reset({ keepErrors })` snapshots through it.
  const getErrors = (): Partial<Record<keyof TValues, FieldError>> => {
    const errors = {} as Partial<Record<keyof TValues, FieldError>>
    for (const [name] of fieldEntries) {
      const err = fields[name][ERR].peek()
      if (isRealError(err)) errors[name] = err
    }

    return errors
  }
  // PUBLIC `errors()`: tracked, like `dirtyFields()` / `touchedFields()` — a
  // computed over it re-runs when any field's error (or the field set) changes.
  const errorsTracked = (): Partial<Record<keyof TValues, FieldError>> => {
    _fieldsVersion()
    const errors = {} as Partial<Record<keyof TValues, FieldError>>
    for (const [name] of fieldEntries) {
      const err = fields[name][ERR]()
      if (isRealError(err)) errors[name] = err
    }

    return errors
  }

  const validate = async (): Promise<boolean> => {
    // Cancel any pending debounced validations and in-flight validators
    clearAllTimers()
    abortController?.abort()
    abortController = null

    const startedAt = resets
    isValidating.set(true)

    try {
      const allValues = getValues()

      // Clear all errors before re-validating. batch() collapses the
      // N error-signal writes into a single notify cycle — any
      // form-level computed reading the error map (or a button bound
      // to formState.isValid) re-runs once per validate(), not N times.
      // What was said about the form as a whole goes with them.
      batch(() => {
        clearErrors()
        submitError.set(undefined)
        internals.error?.set(undefined)
      })

      if (process.env.NODE_ENV !== 'production')
        // One emission per submit. The N async tasks span across
        // `fieldEntries.map(...)` below — measure dispatch fan-out via
        // wall-clock + heap deltas in the perf-record harness.
        _countSink.__pyreon_count__?.('form.validateParallel')
      // Run field-level validators with all values for cross-field support
      await Promise.all(
        fieldEntries.map(async ([name]) => {
          const fieldValidator = fieldValidators[name]
          if (fieldValidator) {
            // Bump version so any in-flight debounced validation is discarded
            // (monotonic counter — see `_versionCounter` above).
            validationVersions[name] = ++_versionCounter
            const currentVersion = validationVersions[name]
            try {
              const error = await fieldValidator(
                fields[name].value.peek(),
                allValues,
                abortSignal(),
              )
              if (validationVersions[name] === currentVersion) {
                setOwnError(name, error)
              }
            } catch (err) {
              /* v8 ignore next — false arm needs a concurrent validation to bump the version
                 WHILE this submit validator is throwing; not reachable in a single submit pass. */
              if (validationVersions[name] === currentVersion) {
                // Don't treat AbortError as a validation error
                if (err instanceof Error && err.name === 'AbortError') {
                  return
                }
                setOwnError(name, err instanceof Error ? err.message : String(err))
              }
            }
          }
        }),
      )

      // Run schema-level validator — only set schema errors for fields
      // that don't already have a field-level error (field-level wins).
      // batch() so N schema-error applies notify subscribers once per
      // schema validation, not N times.
      if (schema) {
        try {
          // Cast: nested runtime view vs the flat `TValues` model — deferred
          // deep-path typing (#2209); validated structurally by the schema.
          const schemaErrors = (await schema(getSchemaInput() as TValues)) as Record<
            string,
            FieldError | undefined
          >
          // A reset came first: what the schema says is about values that are gone.
          if (startedAt !== resets) return false
          let hadOrphanSchemaError = false
          batch(() => {
            for (const [name] of fieldEntries) {
              if (isRealError(fields[name][ERR].peek())) continue
              // Route to the most-specific registered field: exact (a leaf
              // `address.city` or top-level), else the nested error whose
              // nearest registered ancestor is `name` (object field `address`
              // surfaces `address.city`). `fieldNames` applies the
              // leaf-preference tie-break so a nested error auto-splits to the
              // leaf field and an ancestor never double-claims it.
              const schemaError = matchSchemaErrorForField(schemaErrors, name, fieldNames)
              if (schemaError !== undefined) setOwnError(name, schemaError)
            }
            // Any schema-error key whose top-level segment is NOT a registered
            // field (a typo, an extra rule, or a path-less `""` whole-form
            // error) must NOT be silently dropped — the schema rejected, so the
            // form is invalid. Surface it as a form-level error + dev-warn.
            const orphans = orphanSchemaErrorKeys(schemaErrors, fieldNames)
            if (orphans.length > 0) {
              hadOrphanSchemaError = true
              const first = schemaErrors[orphans[0]!]
              // A rule about the whole form ("Passwords must match") is a text
              // for the visitor, like one from the server: `formMessage` shows it.
              if (schemaErrors['']) sayOnForm(schemaErrors[''])
              submitError.set(
                new Error(
                  `[Pyreon] Schema validation failed for key(s) matching no field: ${orphans.join(', ')}${
                    first ? ` — ${first}` : ''
                  }`,
                ),
              )
              if (process.env.NODE_ENV !== 'production') {
                // oxlint-disable-next-line no-console
                console.warn(
                  `[Pyreon] Schema returned validation error(s) for key(s) that match no registered field: ${orphans.join(
                    ', ',
                  )}. Registered fields: ${[...fieldNames].join(', ')}. The form is treated as INVALID so the ` +
                    `rejection is not silently dropped. For a nested schema, either declare the object as a field ` +
                    `(its nested error routes to it) or align the schema shape with the form's fields.`,
                )
              }
            }
          })
          if (hadOrphanSchemaError) return false
        } catch (err) {
          // Schema validator threw — set as error rather than losing it
          if (startedAt === resets) submitError.set(err)
          return false
        }
      }

      // Re-check: any field with an error means invalid
      for (const [name] of fieldEntries) {
        if (isRealError(fields[name][ERR].peek())) return false
      }

      return true
    } finally {
      if (startedAt === resets) isValidating.set(false)
    }
  }

  // ── trigger: validate a field / subset / (no arg) the whole form ────────
  const trigger = async (field?: keyof TValues | ReadonlyArray<keyof TValues>): Promise<boolean> => {
    if (field === undefined) return validate()
    const names = (Array.isArray(field) ? field : [field]) as (keyof TValues & string)[]
    // "Matched no field" must mean INVALID, never valid (the same principle
    // as schema-error routing's orphan-key handling): an unknown name used to
    // be silently skipped AND counted as valid in the `every` below — a typo'd
    // `trigger('titel')` reported the form field valid. Dev-warn + return false.
    const unknown = names.filter((name) => !fields[name])
    if (unknown.length > 0 && process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] trigger(): unknown field(s) ${unknown.map((n) => `"${n}"`).join(', ')} — ` +
          `treated as INVALID. Available fields: ${fieldEntries.map(([n]) => n).join(', ')}.`,
      )
    }
    const startedAt = resets
    isValidating.set(true)
    let schemaThrewOrFailed = false
    try {
      await Promise.all(
        names.map(async (name) => {
          if (!fields[name]) return
          // Cancel a pending debounce so a stale result can't clobber this.
          clearTimeout(debounceTimers[name])
          // Asked for by hand, like `validate()`: the answer is the validators'.
          outsideErrors.delete(name)
          const rv = fieldRunValidation[name]
          // runValidation sets the field error (validator result, or undefined
          // when there's no validator) — the exact auto-validation path.
          if (rv) await rv(fields[name].value.peek())
          else setOwnError(name, undefined)
          // The validator removed its own field: nothing is left to check.
          if (!fields[name]) return
          // Schema-only fields (no per-field validator) get their schema error
          // applied here too, mirroring blur-time `runSchemaForField`. A
          // schema that THREW makes the trigger invalid (and sets error).
          if (schema && !fieldValidators[name] && !(await runSchemaForField(name))) {
            schemaThrewOrFailed = true
          }
        }),
      )
      // Unknown names count as INVALID — never silently valid. A field that was
      // removed meanwhile is no part of the form any more. `''` is a VALID result
      // (isRealError), not an error.
      if (schemaThrewOrFailed || unknown.length > 0) return false

      return names.every((name) => !isRealError(fields[name]?.[ERR].peek()))
    } finally {
      if (startedAt === resets) isValidating.set(false)
    }
  }

  // The in-flight submit, shared by every concurrent `handleSubmit` call.
  // Pre-fix there was no re-entrancy guard and `pending` only flipped
  // AFTER async validation settled — so a double Enter (or a double click
  // during a slow async validator) ran validation twice and called `onSubmit`
  // TWICE (a duplicate POST). The guard is set synchronously, before
  // `validate()`, so the second call joins the first instead.
  let submitInFlight: Promise<{ threw: boolean; error?: unknown }> | null = null
  // Counts the resets. A submit that was running when the form was reset is
  // about values that are gone: what it still finds out is not shown.
  let resets = 0
  // Counts the submits: one that a reset overtook can end while a newer one
  // runs, or after it, and must not speak for it.
  let submits = 0

  /** The form's message, created on first use (`formMessage` reads it). */
  const sayOnForm = (text: FieldError) => (internals.error ??= signal<FieldError>(undefined)).set(text)

  /** A field is on the page when something was bound to it (`register()`, `errorProps()`, `labelProps()`) or took its `error`. */
  const isOnPage = (name: string): boolean =>
    _fieldIds.has(name) || ((fields as Partial<Record<string, FieldStateImpl<unknown>>>)[name]?._errorTaken ?? false)

  /**
   * An error on a field that is not on the page refuses the submit without a word: the user pressed the button, and
   * nothing happens. So the form has it, like one for a key without a field: `error` for what the schema says (its text
   * is for the developer, `formMessage` has one for the visitor), the form's message for what the server says.
   * A form that binds none of its fields shows them in a way of its own, and nobody can tell which.
   */
  const sayUnseen = (server: boolean): void => {
    const names = fieldEntries.map(([name]) => name)
    const unseen = names.filter((name) => isRealError(fields[name][ERR].peek()) && !isOnPage(name))
    const [name] = unseen
    if (name === undefined || !names.some(isOnPage)) return
    const text = fields[name][ERR].peek()
    if (server) {
      if (!internals.error?.peek()) sayOnForm(text)
    } else if (submitError.peek() === undefined) {
      submitError.set(new Error(`[Pyreon] Validation failed for field(s) that are not on the page: ${unseen.join(', ')} — ${text}`))
    }
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] A submit was refused because of field(s) that are not on the page: ${unseen.join(', ')} — ${text}. ` +
          `Show formMessage(form, …) of @pyreon/form/issues, so the user gets an answer. To put the field on the page, ` +
          `bind it with form.register("${name}") or form.errorProps("${name}").`,
      )
    }
  }

  const runSubmit = async (): Promise<{ threw: boolean; error?: unknown }> => {
    const startedAt = resets
    const submit = ++submits
    // Batch the submit-prep writes: error + submitCount + every
    // field.touched. Without batch(), each field's touched.set(true)
    // notifies every subscriber to that field separately — N field
    // panels re-render N times each. Batching collapses to a single
    // effect flush after every signal has been updated.
    batch(() => {
      isSubmitSuccessful.set(false)
      submitCount.update((n) => n + 1)
      for (const [name] of fieldEntries) {
        fields[name].touched.set(true)
      }
    })

    const valid = await validate()
    if (startedAt !== resets) return { threw: false }
    if (!valid) {
      sayUnseen(false)
      // Accessible error recovery — move focus to the first errored field
      // (unless opted out). react-hook-form's `shouldFocusError` default.
      if (focusOnError) focusFirstError()
      return { threw: false }
    }

    try {
      // Taken before the form says that it submits: with `<Form disabled={form.pending()}>` that disables every field,
      // and a disabled field sends no value.
      const values = getSubmitValues()
      isSubmitting.set(true)
      // `issues` (from `@pyreon/form/issues`) decides whether what `onSubmit`
      // returned or threw carries field issues; when it does, they are on the
      // fields and the submit failed. Without it the core knows no carriers.
      const result = await onSubmit(values as Record<string, unknown>)
      if (issues?.(result, false, startedAt === resets ? form : undefined)) return { threw: false }
      if (submit === submits) isSubmitSuccessful.set(true)

      return { threw: false }
    } catch (err) {
      if (startedAt !== resets) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            '[Pyreon] A submit failed after form.reset() or a sign-out, so its error is not shown on the form. ' +
              'To clear the form after saving, call form.reset() once the save has succeeded.',
            err,
          )
        }

        return { threw: true, error: err }
      }
      if (issues?.(err, true, form)) return { threw: false }
      // `Promise.reject()` has no reason, but the submit failed all the same.
      submitError.set(err ?? new Error('[Pyreon] onSubmit failed'))

      return { threw: true, error: err }
    } finally {
      if (startedAt === resets) {
        sayUnseen(true)
        isSubmitting.set(false)
      }
    }
  }

  // `handleSubmit(event)` is what `<form onSubmit>` / `<Form>` call. An error
  // thrown by `onSubmit` is CAPTURED in `error` and the returned promise
  // RESOLVES — pre-fix it re-threw, and since nothing awaits an event
  // handler's promise, every failed submit through `<Form>` became an
  // unhandled rejection. Programmatic callers that want the rejection opt in
  // with `handleSubmit({ rethrow: true })`.
  const handleSubmit = async (eventOrOptions?: Event | SubmitOptions): Promise<void> => {
    let rethrow = false
    if (eventOrOptions && typeof (eventOrOptions as Event).preventDefault === 'function') {
      ;(eventOrOptions as Event).preventDefault()
    } else if (eventOrOptions) {
      rethrow = (eventOrOptions as SubmitOptions).rethrow === true
    }
    if (!submitInFlight) {
      const running = runSubmit().finally(() => {
        if (submitInFlight === running) submitInFlight = null
      })
      submitInFlight = running
    }
    const outcome = await submitInFlight
    if (rethrow && outcome.threw) throw outcome.error
  }

  const reset = (
    values?: Partial<TValues>,
    resetOptions?: {
      keepErrors?: boolean
      keepTouched?: boolean
      keepDirty?: boolean
      keepSubmitCount?: boolean
    },
  ) => {
    clearAllTimers()
    // A submit that is still running belongs to the old values (see `resets`):
    // the next one starts its own.
    resets++
    submitInFlight = null
    isSubmitting.set(false)
    isValidating.set(false)
    // Tell every in-flight validator to stop (the per-field version bumps in
    // `field.reset` / `setInitialValues` already DISCARD their results; the
    // abort lets a signal-aware validator stop doing the work). A fresh
    // controller keeps the signal usable for validation after the reset.
    abortController?.abort()
    abortController = null
    // Snapshot any state the caller asked to preserve, BEFORE the reset wipes it.
    const keepErrors = resetOptions?.keepErrors ? { ...getErrors() } : undefined
    const keepOutside = new Set(outsideErrors)
    // Untracked: `reset()` called inside a caller's effect must not subscribe it.
    const keepTouched = resetOptions?.keepTouched ? { ...untrack(touchedFields) } : undefined
    const keepDirty = resetOptions?.keepDirty ? { ...untrack(dirtyFields) } : undefined
    // Batch the reset writes: every field's reset() touches multiple
    // signals (value/error/touched/dirty), then submitCount + error.
    // Without batch(), N-field form fires 4N+2 separate notify cycles.
    batch(() => {
      if (!resetOptions?.keepErrors) internals.error?.set(undefined)
      if (values !== undefined) {
        // Reset TO new values (react-hook-form `reset(values)`): the named
        // fields become the new baseline (via setInitialValues); the rest
        // revert to their original initial.
        setInitialValues(values)
        for (const [name] of fieldEntries) {
          if (!(name in values)) fields[name].reset()
        }
      } else {
        for (const [name] of fieldEntries) {
          fields[name].reset()
        }
      }
      // Restore any kept state on top of the fresh reset.
      if (keepErrors) {
        for (const [k, e] of Object.entries(keepErrors)) {
          fields[k as keyof TValues][ERR].set(e as FieldError)
        }
        outsideErrors = keepOutside
      }
      if (keepTouched) {
        for (const k of Object.keys(keepTouched)) fields[k as keyof TValues].touched.set(true)
      }
      if (keepDirty) {
        for (const k of Object.keys(keepDirty)) fields[k as keyof TValues].dirty.set(true)
      }
      if (!resetOptions?.keepSubmitCount) {
        submitCount.set(0)
        submitError.set(undefined)
        isSubmitSuccessful.set(false)
      }
    })
  }

  // What the form starts with for the next user: the values it was MADE with, for
  // a baseline that came later (`reset(saved)`, a loaded profile) is the last
  // user's data. An accessor is asked again. What it names no longer is blank, its
  // first answer was about the last user.
  const startValues = (): Partial<TValues> => {
    if (typeof rawInitialValues !== 'function') return Object.fromEntries(fieldEntries) as Partial<TValues>
    let now: Record<string, unknown> = {}
    try {
      now = untrack(rawInitialValues as () => Record<string, unknown>) ?? now
    } catch {
      // It reads a user who is gone. Either its component leaves in this same
      // update, or the effect that follows the accessor throws this too.
    }
    const start = (name: string, made: unknown) => {
      if (name in now) return now[name]

      return name in initialValues ? blankLike(made) : made
    }

    return Object.fromEntries(fieldEntries.map(([name, made]) => [name, start(name, made)])) as Partial<TValues>
  }
  // The page can show something else than the field holds without the field being
  // told: text the browser brought back, a `<form>` that was reset. Then the
  // field's bindings write once more, also those of a radio group or of a wrapper
  // that shows the value in its own way. A field bound without `register()` has no
  // element to compare with, so its bindings always do.
  const showFields = () => {
    if (isServer) return
    for (const [name] of fieldEntries) {
      const id = _fieldIds.get(name)
      const { value } = fields[name]
      const input = id === undefined ? null : (document.getElementById(id) as HTMLInputElement | null)
      if (input?.type === 'file') emptyLike(value.peek(), input)
      else if (!input || String(input.type === 'checkbox' ? input.checked : input.value) !== String(value.peek() ?? '')) value.trigger()
    }
  }
  internals.startOver = () => {
    // A submit still running does not report its success either: it was not this user's.
    submits++
    const values = startValues()
    reset(values)
    showFields()
    if (typeof rawInitialValues !== 'function') return

    // The app may clear its user in an async reset, which nobody waits for before the forms.
    return () => {
      const now = disposed ? values : startValues()
      if (!structuredEqual(now, values)) reset(now)
    }
  }
  startsOver(internals, startFormOver)

  const setFieldValue = <K extends keyof TValues>(field: K, value: TValues[K]) => {
    if (!fields[field]) {
      throw new Error(
        `[Pyreon] Field "${String(field)}" does not exist. Available fields: ${fieldEntries.map(([n]) => n).join(', ')}. ` +
          `Declare it in useForm({ initialValues }) — @pyreon/form does not auto-register fields.`,
      )
    }
    fields[field].setValue(value)
  }

  const setFieldError = (field: keyof TValues, error: FieldError) => {
    if (!fields[field]) {
      throw new Error(
        `[Pyreon] Field "${String(field)}" does not exist. Available fields: ${fieldEntries.map(([n]) => n).join(', ')}. ` +
          `Declare it in useForm({ initialValues }) — @pyreon/form does not auto-register fields.`,
      )
    }
    if (isRealError(error)) outsideErrors.add(field as string)
    else outsideErrors.delete(field as string)
    fields[field][ERR].set(error)
  }

  const setErrors = (errors: Partial<Record<keyof TValues, FieldError>>) => {
    batch(() => {
      for (const [name, error] of Object.entries(errors)) {
        setFieldError(name as keyof TValues, error as FieldError)
      }
    })
  }

  // One batch: an effect on one error may remove a field, so it runs when all
  // errors are cleared, not in the middle of the walk.
  const clearErrors = () => {
    outsideErrors.clear()
    batch(() => {
      for (const [name] of fieldEntries) {
        fields[name][ERR].set(undefined)
      }
    })
  }

  const resetField = (
    field: keyof TValues,
    resetOptions?: { keepError?: boolean; keepTouched?: boolean },
  ) => {
    const fieldState = fields[field]
    if (!fieldState) return
    const keptError = resetOptions?.keepError ? fieldState[ERR].peek() : undefined
    const wasOutside = outsideErrors.has(field as string)
    const keptTouched = resetOptions?.keepTouched ? fieldState.touched.peek() : undefined
    batch(() => {
      fieldState.reset()
      if (resetOptions?.keepError) {
        fieldState[ERR].set(keptError)
        if (wasOutside) outsideErrors.add(field as string)
      }
      if (resetOptions?.keepTouched) fieldState.touched.set(keptTouched ?? false)
    })
  }

  // ── Accessibility id wiring ───────────────────────────────────────────
  // Each field gets ONE stable input id (lazily generated). The error
  // element's id is derived from it, so `register()` (input) and
  // `errorProps()` / `labelProps()` (error + label elements) agree without
  // the consumer threading ids by hand. This is what makes the ARIA
  // association automatic — solving the label↔control / input↔error wiring
  // that a lint rule structurally can't (the deferred `control-needs-label`
  // cliff) at the layer where the ids ARE knowable.
  const _fieldIds = new Map<string, string>()
  const baseId = (field: string): string => {
    let id = _fieldIds.get(field)
    if (id === undefined) {
      id = createUniqueId()
      _fieldIds.set(field, id)
    }

    return id
  }
  const errorIdOf = (field: string): string => `${baseId(field)}-error`

  // Focus the first errored + registered field (declaration order). Uses
  // `_fieldIds.get` (NOT `baseId`, which would generate an id) so it only
  // targets fields actually bound via register(). SSR-safe.
  const focusFirstError = (): void => {
    if (isServer) return
    for (const [name] of fieldEntries) {
      if (!isRealError(fields[name][ERR].peek())) continue
      const id = _fieldIds.get(name)
      if (id === undefined) continue
      const el = document.getElementById(id)
      if (el && typeof (el as HTMLElement).focus === 'function') {
        ;(el as HTMLElement).focus()
        return
      }
    }
  }

  // Memoized register props per field+type combo. Cache value type is
  // the union of both shapes since checkbox returns `FieldRegisterCheckboxProps`
  // and the rest return `FieldRegisterProps<unknown>`.
  const registerCache = new Map<
    string,
    FieldRegisterProps<unknown> | FieldRegisterCheckboxProps | FieldRegisterFileProps
  >()

  function register<K extends keyof TValues & string>(
    field: K,
    options: { type: 'checkbox' },
  ): FieldRegisterCheckboxProps
  function register<K extends keyof TValues & string>(
    field: K,
    options: { type: 'file' },
  ): FieldRegisterFileProps
  function register<K extends keyof TValues & string>(
    field: K,
    options?: RegisterOptions,
  ): FieldRegisterProps<TValues[K]>
  function register<K extends keyof TValues & string>(
    field: K,
    fieldOpts?: { type?: 'checkbox' | 'number' | 'file' | undefined },
  ): FieldRegisterProps<TValues[K]> | FieldRegisterCheckboxProps | FieldRegisterFileProps {
    // Guard BEFORE the cache: an undeclared field must throw the actionable
    // guidance (same contract as useField/setFieldValue), never the bare
    // `undefined is not an object (evaluating 'fieldState.value')` TypeError
    // this site shipped with — register() is the primary documented binding
    // API and was the one lookup that crashed cryptically on a typo.
    if (!fields[field]) {
      throw new Error(
        `[Pyreon] register("${field}"): field "${field}" does not exist. ` +
          `Available fields: ${fieldEntries.map(([n]) => n).join(', ')}. ` +
          `Declare it in useForm({ initialValues }), or add it at runtime via ` +
          `registerField("${field}", initialValue) — @pyreon/form does not auto-register fields.`,
      )
    }
    const type = fieldOpts?.type
    const cacheKey = `${field}:${type ?? 'text'}`
    let bag = registerCache.get(cacheKey)
    if (!bag) registerCache.set(cacheKey, (bag = bindField(field, type)))

    return bag as FieldRegisterProps<TValues[K]>
  }

  /**
   * The bindings of one field, built once and cached for every component that
   * registers it. So they are plain accessors, never a `computed`: a computed
   * belongs to the component running now, and its unmount would freeze the
   * binding for the next one (a checkbox that no longer follows its field).
   */
  function bindField<K extends keyof TValues & string>(
    field: K,
    type: 'checkbox' | 'number' | 'file' | undefined,
  ): FieldRegisterProps<unknown> | FieldRegisterCheckboxProps | FieldRegisterFileProps {
    const fieldState = fields[field]
    const onInput = (e: Event) => {
      const target = e.target as HTMLInputElement
      if (type === 'checkbox') {
        fieldState.setValue(target.checked as TValues[K])
      } else if (type === 'file') {
        // A file input can't be value-controlled — write its FileList to the
        // field (value() is `FileList | null`; read `files?.[0]` for one file).
        fieldState.setValue(target.files as TValues[K])
        emptyWithField(fieldState.value, target)
      } else if (type === 'number') {
        const num = target.valueAsNumber
        // An empty or unparsable number input stores `undefined`, never the raw
        // string — a `'' `/`'1e'` in a `number` field fails every numeric
        // schema with a type error the user cannot see the cause of.
        fieldState.setValue((Number.isNaN(num) ? undefined : num) as TValues[K])
      } else {
        if (process.env.NODE_ENV !== 'production') warnIfRetyped(field, fieldState.value)
        fieldState.setValue(target.value as TValues[K])
      }
    }
    const onBlur = () => {
      fieldState.setTouched()
    }

    // Accessibility (auto-wired, reactive). `aria-invalid` reflects the
    // field's error signal; `aria-describedby` points at the error element
    // (see `errorProps`) ONLY while errored, so the attribute is removed when
    // valid (no dangling reference). Both are accessors → `applyProp` wraps
    // them in a renderEffect, so they update in place exactly like the
    // `disabled`/`readOnly` accessors below. `'true' | undefined` (not a
    // boolean) so a valid field has NO `aria-invalid` attribute rather than
    // the ambiguous `aria-invalid=""`.
    const invalid = () => isRealError(fieldState[ERR]())

    return {
      id: baseId(field),
      // `name` only where the element is sure to be in a form that POSTs: below
      // `<Form of={form}>`. In any other `<form>` the app writes the `name`
      // itself. An accessor, because `register()` often runs in the component
      // that renders `<Form>`, before `<Form>` does: the element reads it.
      name: () => (useContext(PostedFormContext) === (form as unknown) ? field : undefined),
      // A checkbox has no `value` (HTML's is arbitrary metadata, not the form
      // value); a file input has neither (it cannot be value-bound).
      ...(type === 'checkbox'
        ? { checked: () => Boolean(fieldState.value()) }
        : type === 'file'
          ? undefined
          : { value: fieldState.value }),
      onInput,
      onBlur,
      // Form-level takes priority, field-level is the fallback
      disabled: () => formDisabled() || fieldState.disabled(),
      readOnly: () => formReadOnly() || fieldState.readOnly(),
      'aria-invalid': () => (invalid() ? 'true' : undefined),
      'aria-describedby': () => (invalid() ? errorIdOf(field) : undefined),
    } as FieldRegisterProps<unknown> | FieldRegisterCheckboxProps | FieldRegisterFileProps
  }

  // Props for a field's ERROR element. Its `id` matches the input's
  // `aria-describedby` target, so spreading both auto-associates them; `role`
  // defaults to `'alert'` so the message is announced when it appears. Render
  // the error element only while errored (the common pattern) — when there's
  // no error the input's `aria-describedby` is absent, so nothing dangles.
  const errorProps = (field: keyof TValues & string): FieldErrorProps => ({
    id: errorIdOf(field),
    role: 'alert',
  })

  // Props for a field's LABEL element — `for` matches the input's auto `id`,
  // giving a programmatic label↔control association for free.
  const labelProps = (field: keyof TValues & string): FieldLabelProps => ({
    for: baseId(field),
  })

  // ── setInitialValues: update initials + reset fields ──────────────────
  const setInitialValues = (newValues: Partial<TValues>) => {
    // Keys matching no field are SKIPPED, never merged: server payloads
    // legitimately carry extra keys (`id`, `createdAt`), so throwing (the
    // setFieldValue contract) would break the documented "reset to freshly
    // saved server data" flow — but silently merging them polluted
    // `currentInitials` with dead keys AND hid typos. Dev-warn + skip.
    const known: Partial<TValues> = {}
    const ignored: string[] = []
    for (const key of Object.keys(newValues) as (keyof TValues & string)[]) {
      if (fields[key]) (known as Record<string, unknown>)[key] = newValues[key]
      else ignored.push(key)
    }
    if (ignored.length > 0 && process.env.NODE_ENV !== 'production') {
      console.warn(
        `[Pyreon] setInitialValues()/reset(values): key(s) ${ignored.map((k) => `"${k}"`).join(', ')} ` +
          `match no field — ignored. Available fields: ${fieldEntries.map(([n]) => n).join(', ')}.`,
      )
    }
    Object.assign(currentInitials, known)
    // batch() so 4×N signal writes (per matching field) notify
    // subscribers once — typical use is async-prefill (loader data
    // landing post-mount), where un-batched the form re-renders 4×
    // per field instead of once.
    batch(() => {
      for (const [name] of fieldEntries) {
        if (name in newValues) {
          // Re-basing a field invalidates any in-flight validation of its OLD
          // value — same reasoning as `field.reset` (a late "taken" result
          // must not land on the freshly-loaded value).
          validationVersions[name] = ++_versionCounter
          schemaFieldVersions[name] = ++_versionCounter
          outsideErrors.delete(name)
          clearTimeout(debounceTimers[name])
          const val = (newValues as Record<string, unknown>)[name] as TValues[typeof name]
          fields[name].value.set(val)
          fields[name][ERR].set(undefined)
          fields[name].touched.set(false)
          fields[name].dirty.set(false)
        }
      }
    })
    _valuesEpoch++ // values changed → invalidate snapshot cache
  }

  // ── Dynamic field registration (explicit escape hatch) ──────────────────
  // Add / remove a field at runtime for dynamic / data-driven forms (a
  // server-defined schema, "add another section"). The field becomes fully
  // first-class — reaches `values()`/`onSubmit`, participates in validity.
  const registerField = (
    name: string,
    initialValue?: unknown,
    validator?: ValidateFn<unknown, TValues>,
  ): void => {
    const key = name as keyof TValues & string
    if (validator) fieldValidators[name] = validator
    if (fields[key]) return // already registered — idempotent (validator refreshed above)
    const init = initialValue as TValues[keyof TValues]
    fieldEntries.push([key, init])
    fieldNames.add(name)
    // Dev-only ambiguity guard (see the setup-time check): a runtime field can
    // introduce the same object-vs-leaf conflict (`registerField('address.city')`
    // when `address` already exists, or vice versa).
    if (process.env.NODE_ENV !== 'production') {
      const conflict = findPathAncestorConflict([...fieldNames])
      if (conflict) {
        console.warn(
          `[Pyreon] registerField("${name}") creates an ambiguous field pair: an object field ` +
            `"${conflict[0]}" AND a dot-path leaf field "${conflict[1]}" are both registered. A schema/` +
            `validator error keyed "${conflict[1]}" would surface on both — declare EITHER, not both.`,
        )
      }
    }
    ;(currentInitials as Record<string, unknown>)[name] = init
    createFieldState(key, init)
    _valuesEpoch++ // new field → invalidate the values() snapshot cache
    _fieldsVersion.update((n) => n + 1)
  }

  const unregisterField = (name: string): void => {
    const key = name as keyof TValues & string
    const fieldState = fields[key]
    if (!fieldState) return
    // One batch: the reset below writes the field's signals and the removal
    // bumps the field set — a `values()` consumer must see ONE change (the
    // field gone), never an in-between snapshot with the reset value.
    batch(() => removeField(key, fieldState))
  }

  const removeField = (key: keyof TValues & string, fieldState: FieldState<TValues[keyof TValues & string]>): void => {
    const name = key as string
    // Reset FIRST so the field's error/dirty subscribers fire and cleanly
    // zero its contribution to `_invalidCount` / `_dirtyCount` before removal.
    fieldState.reset()
    clearTimeout(debounceTimers[key])
    delete debounceTimers[key]
    delete validationVersions[key]
    delete fieldRunValidation[key]
    delete schemaFieldVersions[key]
    delete fieldValidators[name]
    delete (currentInitials as Record<string, unknown>)[name]
    delete (fields as Record<string, unknown>)[name]
    _fieldIds.delete(name)
    // Every cached binding of this field, so a re-registered field never gets
    // a bag bound to the removed field's signals.
    for (const t of ['text', 'number', 'checkbox', 'file']) registerCache.delete(name + ':' + t)
    fieldEntries = fieldEntries.filter(([n]) => n !== key)
    fieldNames.delete(name)
    _valuesEpoch++ // field removed → invalidate the values() snapshot cache
    _fieldsVersion.update((n) => n + 1)
  }

  // ── Reactive initialValues accessor watcher ───────��─────────────────
  if (typeof rawInitialValues === 'function') {
    effect(() => {
      const next = (rawInitialValues as () => Record<string, unknown>)()
      if (!next) return
      // Only reset if values actually changed
      let changed = false
      for (const [name] of fieldEntries) {
        if (!structuredEqual((currentInitials as Record<string, unknown>)[name], (next as Record<string, unknown>)[name])) {
          changed = true
          break
        }
      }
      if (changed) setInitialValues(next as Partial<TValues>)
    })
  }

  const form: FormState<TValues> = {
    fields,
    pending: isSubmitting,
    isValidating,
    isValid,
    isDirty,
    submitCount,
    isSubmitted,
    isSubmitSuccessful,
    error: submitError,
    // The computed itself (no wrapper call): `values()` is the hottest read.
    values: valuesComputed as () => TValues,
    getValues: getValuesPublic,
    errors: errorsTracked,
    dirtyFields,
    touchedFields,
    setFieldValue,
    setFieldError,
    setErrors,
    clearErrors,
    resetField,
    register,
    errorProps,
    labelProps,
    handleSubmit,
    reset,
    validate,
    trigger,
    getFieldState,
    setInitialValues,
    focusFirstError,
    registerField,
    unregisterField,
    disabled: formDisabled,
    readOnly: formReadOnly,
  }
  Object.defineProperty(form, FORM_INTERNALS, { value: internals })

  return form
}

/** Deep structural equality with depth limit to guard against circular references. */
function structuredEqual(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true
  if (a == null || b == null) return false
  if (typeof a !== typeof b) return false
  // Bail at depth 10 — treat as not equal to avoid infinite recursion
  if (depth > 10) return false

  // Different prototypes are never equal (a Date vs `{}` both have zero own
  // keys, so the generic walk below called them equal).
  if (typeof a === 'object' && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false

  // Dates / Maps / Sets / Files keep their state in internal slots, not own
  // enumerable keys — the generic key walk saw every Date as `{}` and called
  // two different dates EQUAL, so a date field was never marked dirty.
  if (a instanceof Date) return a.getTime() === (b as Date).getTime()
  if (a instanceof Map) {
    const bm = b as Map<unknown, unknown>
    if (a.size !== bm.size) return false
    for (const [k, v] of a) {
      if (!bm.has(k) || !structuredEqual(v, bm.get(k), depth + 1)) return false
    }

    return true
  }
  if (a instanceof Set) {
    const bs = b as Set<unknown>
    if (a.size !== bs.size) return false
    for (const v of a) if (!bs.has(v)) return false

    return true
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!structuredEqual(a[i], b[i], depth + 1)) return false
    }

    return true
  }

  if (typeof a === 'object' && typeof b === 'object') {
    // Only PLAIN objects compare structurally. Any other class instance
    // (File, Blob, RegExp, a user class) compares by identity — which already
    // failed `Object.is` above — so a different File is dirty.
    const proto = Object.getPrototypeOf(a)
    if (proto !== Object.prototype && proto !== null) return false
    const aObj = a as Record<string, unknown>
    const bObj = b as Record<string, unknown>
    const aKeys = Object.keys(aObj)
    const bKeys = Object.keys(bObj)
    if (aKeys.length !== bKeys.length) return false
    for (const key of aKeys) {
      if (!structuredEqual(aObj[key], bObj[key], depth + 1)) return false
    }

    return true
  }

  return false
}

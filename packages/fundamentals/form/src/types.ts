import type { ReadonlySignal, Signal } from '@pyreon/reactivity'
import type {
  FieldError,
  FieldIssue,
  SchemaValidateFn,
  StandardSchemaV1,
  ValidateFn,
} from '@pyreon/validation'

// The validation contract (FieldError / ValidateFn / SchemaValidateFn) and
// the Standard Schema type live in @pyreon/validation — the universal,
// stack-wide validation gate. @pyreon/form CONSUMES them. Re-exported here so
// `import { FieldError } from '@pyreon/form'` works.
export type { FieldError, FieldIssue, SchemaValidateFn, ValidateFn }

/**
 * Decides whether an `onSubmit` outcome (`thrown` or returned) carries field
 * issues and, when it does, puts them on `form` and answers `true` (the submit
 * failed). `form` is `undefined` when a reset overtook the submit: nothing may be
 * shown. It may throw a returned failure, which then counts as thrown.
 * `fieldIssues()` from `@pyreon/form/issues` builds one.
 */
export type SubmitIssueHandler<TValues extends Record<string, unknown>> = (
  outcome: unknown,
  thrown: boolean,
  form: FormState<TValues> | undefined,
) => boolean

export interface FieldState<T = unknown> {
  /** Current field value. */
  value: Signal<T>
  /**
   * Field error message (undefined if no error). READ-ONLY: the form owns a
   * field's error — write it with `form.setFieldError(name, message)`,
   * `form.setErrors(…)` or `setIssues(form, issues)` from `@pyreon/form/issues`;
   * validation writes it too.
   */
  error: ReadonlySignal<FieldError>
  /** Whether the field has been blurred at least once. */
  touched: Signal<boolean>
  /** Whether the field value differs from its initial value. */
  dirty: Signal<boolean>
  /** Whether this field is disabled (reactive). Disabled fields are excluded from submit values. */
  disabled: Signal<boolean>
  /** Whether this field is read-only (reactive). Read-only fields are included in submit values. */
  readOnly: Signal<boolean>
  /** Set the field value. */
  setValue: (value: T) => void
  /** Mark the field as touched (typically on blur). */
  setTouched: () => void
  /** Reset the field to its initial value and clear error/touched/dirty. */
  reset: () => void
}

/** Options for a programmatic `form.handleSubmit(options)` call. */
export interface SubmitOptions {
  /**
   * Re-throw an error thrown by `onSubmit` (after recording it in
   * `error`). Default `false` — the promise resolves and the error is
   * read from `form.error()`.
   */
  rethrow?: boolean
}

/** Props returned by `register(field)` for binding a text / number input. */
export interface FieldRegisterProps<T> {
  /** Stable input id (auto-generated). Pairs with `labelProps().for` and the
   * error element's id (`errorProps().id`) for automatic ARIA association. */
  id: string
  /**
   * The field name, for a native (no-JavaScript) post: set on an element below
   * `<Form of={form}>`, whose form is `method="post"`, and `undefined` anywhere
   * else. There write `name` yourself, AFTER the spread, in a form that has
   * `method="post"`: a `<form>` without it puts named fields in the address.
   */
  name: () => string | undefined
  /**
   * The field's value signal. A field of unknown type (`useField('email')`
   * without a type argument) is ALSO typed as what a text-like element takes,
   * so the props spread onto `<input>` / `<textarea>` / `<select>`; reading it
   * stays `unknown`.
   */
  value: Signal<T> & (unknown extends T ? ReadonlySignal<string> : unknown)
  onInput: (e: Event) => void
  onBlur: () => void
  /** Reactive disabled state — true when form OR field is disabled. */
  disabled?: ReadonlySignal<boolean>
  /** Reactive readOnly state — true when form OR field is read-only. */
  readOnly?: ReadonlySignal<boolean>
  /** Reactive `aria-invalid` — `'true'` while the field has an error, else the
   * attribute is removed (a valid field carries no `aria-invalid`). */
  'aria-invalid'?: ReadonlySignal<'true' | undefined>
  /** Reactive `aria-describedby` — points at the error element (`errorProps`)
   * while errored, removed when valid, so nothing dangles. */
  'aria-describedby'?: ReadonlySignal<string | undefined>
}

/**
 * Props returned by `register(field, { type: 'checkbox' })`. Omits `value`
 * — for checkboxes the form value is `checked` (boolean), and HTML's
 * `<input type="checkbox" value=...>` carries arbitrary metadata, not
 * the form-level value. Spread cleanly onto `<input type="checkbox">`
 * without losing reactivity or needing a cast.
 */
export interface FieldRegisterCheckboxProps {
  /** Stable input id (auto-generated). See `FieldRegisterProps.id`. */
  id: string
  /** The field name. See `FieldRegisterProps.name`. */
  name: () => string | undefined
  checked: ReadonlySignal<boolean>
  onInput: (e: Event) => void
  onBlur: () => void
  disabled?: ReadonlySignal<boolean>
  readOnly?: ReadonlySignal<boolean>
  /** Reactive `aria-invalid` — see `FieldRegisterProps`. */
  'aria-invalid'?: ReadonlySignal<'true' | undefined>
  /** Reactive `aria-describedby` — see `FieldRegisterProps`. */
  'aria-describedby'?: ReadonlySignal<string | undefined>
}

/**
 * Props returned by `register(field, { type: 'file' })`. Omits BOTH `value`
 * and `checked` — a file input cannot be value-controlled (`<input type="file"
 * value=…>` is a no-op the browser rejects for security). `onInput` writes the
 * input's `FileList` (`target.files`) to the field, so `field.value()` is a
 * `FileList | null` — read `files?.[0]` for a single file. Spread cleanly onto
 * `<input type="file">` without a cast.
 */
export interface FieldRegisterFileProps {
  /** Stable input id (auto-generated). See `FieldRegisterProps.id`. */
  id: string
  /** The field name. See `FieldRegisterProps.name`. */
  name: () => string | undefined
  onInput: (e: Event) => void
  onBlur: () => void
  disabled?: ReadonlySignal<boolean>
  readOnly?: ReadonlySignal<boolean>
  /** Reactive `aria-invalid` — see `FieldRegisterProps`. */
  'aria-invalid'?: ReadonlySignal<'true' | undefined>
  /** Reactive `aria-describedby` — see `FieldRegisterProps`. */
  'aria-describedby'?: ReadonlySignal<string | undefined>
}

/** Options of `register(field, options)` for a text-like field. */
export interface RegisterOptions {
  /** `'number'` writes `valueAsNumber` (an empty / unparsable input stores `undefined`). */
  type?: 'number' | undefined
}

/** Props for a field's ERROR element (`errorProps(field)`) — spread onto the
 * element that displays the field's error message. Its `id` matches the
 * input's `aria-describedby`, and `role="alert"` announces the message. */
export interface FieldErrorProps {
  id: string
  role: 'alert'
}

/** Props for a field's LABEL element (`labelProps(field)`) — `for` matches the
 * input's auto-generated `id`. */
export interface FieldLabelProps {
  for: string
}

export interface FormState<TValues extends Record<string, unknown>> {
  /** Individual field states keyed by field name. */
  fields: { [K in keyof TValues]: FieldState<TValues[K]> }
  /** Whether the form is currently being submitted. */
  pending: Signal<boolean>
  /** Whether async validation is currently running. */
  isValidating: Signal<boolean>
  /** Whether any field has an error (computed — read-only). */
  isValid: ReadonlySignal<boolean>
  /** Whether any field value differs from its initial value (computed — read-only). */
  isDirty: ReadonlySignal<boolean>
  /** Number of times the form has been submitted. */
  submitCount: Signal<number>
  /** Whether the form has been submitted at least once (computed: `submitCount > 0`). */
  isSubmitted: ReadonlySignal<boolean>
  /**
   * Whether the MOST RECENT submit completed successfully — `onSubmit` ran
   * without a validation failure and without throwing. Reset to `false` at
   * the start of each submit attempt and on `reset()`. (react-hook-form
   * parity: `formState.isSubmitSuccessful`.)
   */
  isSubmitSuccessful: Signal<boolean>
  /**
   * What the SUBMIT failed with, or `undefined`: what `onSubmit` threw, or an error that has no place on the page (the
   * schema refused a key without a field, or a field that nothing is bound to). What is wrong with the fields is `errors()`.
   */
  error: Signal<unknown>
  /**
   * All current form values as a plain object. Reactive: reads every field's
   * value signal (and the registered field set), so a computed/effect/JSX
   * accessor over it re-runs on any field change. The returned object is
   * cached and referentially stable between changes.
   */
  values: () => TValues
  /**
   * Read all current values, or a single field's value (react-hook-form
   * parity: `getValues()` / `getValues(name)`). The no-arg form is
   * equivalent to `values()`.
   */
  getValues: {
    (): TValues
    <K extends keyof TValues>(field: K): TValues[K]
  }
  /**
   * What is wrong with the FIELDS, by name: always an object, empty when all are fine, so ask `isValid()`, not
   * `if (errors())`. What the submit failed with is `error()`. Reactive: reads every field's error signal.
   */
  errors: () => Partial<Record<keyof TValues, FieldError>>
  /**
   * The dirty fields as a record — only fields whose value differs from
   * their initial value are present, each mapped to `true`. Reactive: reads
   * each field's `dirty` signal, so calling this inside a reactive scope
   * tracks the set. (react-hook-form parity: `formState.dirtyFields`.)
   */
  dirtyFields: () => Partial<Record<keyof TValues, boolean>>
  /**
   * The touched fields as a record — only fields that have been blurred at
   * least once are present, each mapped to `true`. Reactive. (react-hook-form
   * parity: `formState.touchedFields`.)
   */
  touchedFields: () => Partial<Record<keyof TValues, boolean>>
  /** Set a single field's value. */
  setFieldValue: <K extends keyof TValues>(field: K, value: TValues[K]) => void
  /** Set a single field's error (e.g. from server-side validation). */
  setFieldError: (field: keyof TValues, error: FieldError) => void
  /** Set multiple field errors at once (e.g. from server-side validation). */
  setErrors: (errors: Partial<Record<keyof TValues, FieldError>>) => void
  /** Clear all field errors. */
  clearErrors: () => void
  /**
   * Reset a single field to its initial value. `options.keepError` /
   * `keepTouched` preserve those across the reset (react-hook-form parity).
   */
  resetField: (
    field: keyof TValues,
    options?: { keepError?: boolean; keepTouched?: boolean },
  ) => void
  /**
   * Returns props for binding an input element to a field.
   * For text/select: includes `value` signal, `onInput`, and `onBlur`.
   * For checkboxes: pass `{ type: 'checkbox' }` to get `checked` signal
   *   instead of `value` (HTML's checkbox `value` attribute carries
   *   arbitrary metadata, not the form-level value).
   * For numbers: pass `{ type: 'number' }` to use `valueAsNumber` on input.
   */
  register: {
    <K extends keyof TValues & string>(
      field: K,
      options: { type: 'checkbox' },
    ): FieldRegisterCheckboxProps
    <K extends keyof TValues & string>(
      field: K,
      options: { type: 'file' },
    ): FieldRegisterFileProps
    <K extends keyof TValues & string>(
      field: K,
      options?: RegisterOptions,
    ): FieldRegisterProps<TValues[K]>
  }
  /**
   * Props for a field's ERROR element. Spread onto the element that renders
   * the field's error message: `<span {...form.errorProps('email')}>{err}</span>`.
   * Its `id` matches the input's reactive `aria-describedby`, so the
   * input↔error association is automatic; `role="alert"` announces it.
   */
  errorProps: (field: keyof TValues & string) => FieldErrorProps
  /**
   * Props for a field's LABEL element — `for` matches the input's auto `id`:
   * `<label {...form.labelProps('email')}>Email</label>`. Programmatic
   * label↔control association without hand-threading ids.
   */
  labelProps: (field: keyof TValues & string) => FieldLabelProps
  /**
   * Submit handler — runs validation, then calls onSubmit if valid.
   * Can be called directly or as a form event handler (calls preventDefault).
   *
   * Concurrent calls (a double Enter / double click) share ONE in-flight
   * submit, so `onSubmit` runs at most once per submit.
   *
   * An error thrown by `onSubmit` is captured in `error` and the
   * returned promise RESOLVES (so `<form onSubmit>` never produces an
   * unhandled rejection). Pass `{ rethrow: true }` for a programmatic submit
   * that should reject instead: `await form.handleSubmit({ rethrow: true })`.
   */
  handleSubmit: (eventOrOptions?: Event | SubmitOptions) => Promise<void>
  /**
   * Reset the form. With no argument, reverts every field to its initial value
   * and clears errors/touched/dirty + submitCount. Pass `values` to reset TO
   * new values (the named fields become the new baseline; the rest revert to
   * their original initial) — the idiomatic "reset to freshly-saved server
   * data" flow. `options` preserves selected state across the reset:
   * `keepErrors` / `keepTouched` / `keepDirty` / `keepSubmitCount`
   * (react-hook-form parity).
   */
  reset: (
    values?: Partial<TValues>,
    options?: {
      keepErrors?: boolean
      keepTouched?: boolean
      keepDirty?: boolean
      keepSubmitCount?: boolean
    },
  ) => void
  /** Validate all fields and return whether the form is valid. */
  validate: () => Promise<boolean>
  /**
   * Validate a single field, a subset of fields, or — with no argument —
   * the whole form (equivalent to `validate()`). Runs the field validators
   * (immediately, bypassing `debounceMs`) + the schema for the named fields
   * and returns whether that set is valid. (react-hook-form parity:
   * `trigger(name?)`.)
   */
  trigger: (field?: keyof TValues | ReadonlyArray<keyof TValues>) => Promise<boolean>
  /**
   * Get a single field's reactive state — the SAME object as
   * `form.fields[field]`. (react-hook-form parity: `getFieldState(name)`,
   * but returns the live `FieldState` signals rather than a snapshot.)
   * Returns `undefined` for a name matching no (static or runtime-registered)
   * field — the honest type; the old non-optional signature just deferred the
   * crash to the caller's first property read. Doubles as an existence probe
   * for dynamic fields.
   */
  getFieldState: <K extends keyof TValues>(field: K) => FieldState<TValues[K]> | undefined
  /**
   * Update initial values and reset all fields to the new values.
   * Useful when async data (e.g. from a query) arrives after form creation.
   * Clears all errors, touched, and dirty state.
   */
  setInitialValues: (values: Partial<TValues>) => void
  /**
   * Move DOM focus to the first field (in declaration order) that currently
   * has an error AND was bound via `register()` (so it has a known id). Called
   * automatically by `handleSubmit` on a failed submit unless
   * `focusOnError: false`; also exposed for custom submit flows. No-op on the
   * server / when no errored+registered field exists.
   */
  focusFirstError: () => void
  /**
   * Explicitly register a NEW field at runtime — for dynamic / data-driven
   * forms (a server-defined schema, "add another section"). The field becomes
   * fully first-class: it reaches `values()` / `onSubmit` and participates in
   * validity. Idempotent (re-registering an existing field just refreshes its
   * validator). This is the ONLY way to add a field after creation — @pyreon/
   * form never lazily auto-registers (that would silently drop data). Dynamic
   * fields are runtime-typed (not in the static `TValues`), so read them via
   * `getValues()[name]` / `fields[name]`.
   */
  registerField: (
    name: string,
    initialValue?: unknown,
    validator?: ValidateFn<unknown, TValues>,
  ) => void
  /** Remove a field registered at runtime, cleaning up its state + validators. */
  unregisterField: (name: string) => void
  /** Whether the entire form is disabled (signal). Disabled fields are excluded from submit values. */
  disabled: Signal<boolean>
  /** Whether the entire form is read-only (signal). Read-only fields are included in submit values. */
  readOnly: Signal<boolean>
}

export interface UseFormOptions<TValues extends Record<string, unknown>> {
  /**
   * Initial values for each field. Can be:
   * - A static object: `{ email: '', password: '' }`
   * - A reactive accessor: `() => query.data() ?? { email: '', password: '' }`
   *
   * When a function is provided, the form watches it and resets fields
   * when the returned values change (e.g. when async data loads).
   *
   * **Dot-path leaf fields**: a key containing a dot (`'address.city'`)
   * declares a FIRST-CLASS leaf field, addressable exactly like a top-level
   * one — `register('address.city')`, `useField('address.city')`,
   * `setFieldValue('address.city', …)`, `validators: { 'address.city': … }`,
   * and a schema/validator error keyed `'address.city'` all route to it. The
   * value model is FLAT: `values()` / `getValues()` / `onSubmit` return the
   * flat keys (`{ 'address.city': … }`), so field-name types stay honest;
   * convert to a nested API payload with `nestValues(form.values())` (and back
   * with `flattenValues`). A nested schema (`z.object({ address: z.object({…})
   * }))`) whose value is a single object field routes its error to the ANCESTOR
   * object field — use a flat-keyed schema or per-field validators for per-leaf
   * routing.
   */
  initialValues: TValues | (() => TValues)
  /**
   * Called with validated values on successful submit. A throw lands in
   * `error`. With `issues` (below), a thrown or returned value that
   * carries field issues goes to the fields instead.
   */
  onSubmit: (values: TValues) => unknown
  /** Per-field validators. Receives field value and all form values. */
  validators?: Partial<{
    [K in keyof TValues]: ValidateFn<TValues[K], TValues>
  }>
  /**
   * Schema-level validator (runs after field validators).
   * Can be either a plain SchemaValidateFn<TValues> or a TypedSchemaAdapter
   * (from @pyreon/validation) which preserves type information for compile-time
   * field name validation.
   */
  schema?:
    | SchemaValidateFn<TValues>
    | { readonly _infer: TValues; readonly validator: SchemaValidateFn<TValues> }
    | StandardSchemaV1<unknown, TValues>
  /** When to validate: 'blur' (default), 'change', or 'submit'. */
  validateOn?: 'blur' | 'change' | 'submit'
  /** Debounce delay in ms for validators (useful for async validators). */
  debounceMs?: number
  /**
   * Routes what `onSubmit` returned or threw onto the fields when it carries
   * field issues (a failed answer: an http 400 / 422, a zero `fail(422)`): the submit then
   * fails without an `error`. Build it with `fieldIssues()` from
   * `@pyreon/form/issues`; the core carries no code for it.
   */
  issues?: SubmitIssueHandler<TValues> | undefined
  /**
   * On a failed `handleSubmit`, move focus to the first errored+registered
   * field (accessible error recovery — react-hook-form's `shouldFocusError`,
   * defaulted on). Set `false` to opt out. Default `true`.
   */
  focusOnError?: boolean
}

// ─── Inference helpers (type-only, zero runtime bytes) ──────────────────────

/**
 * Derive the `TValues` shape from a form — accepts BOTH the `useForm` RETURN
 * (`FormState<TValues>`) and the `useForm` OPTIONS (`UseFormOptions<TValues>`),
 * so generic wrappers can derive the value shape from whichever they hold.
 *
 * @example
 * ```ts
 * const form = useForm({
 *   initialValues: { email: '', age: 0 },
 *   onSubmit: () => {},
 * })
 * type Values = FormValues<typeof form> // { email: string; age: number }
 * ```
 */
export type FormValues<F> =
  F extends FormState<infer V> ? V : F extends UseFormOptions<infer V> ? V : never

/**
 * The field-name union of a form (`keyof FormValues<F> & string`). Dot-path
 * leaf fields keep their FLAT keys (`'address.city'` stays one field name —
 * the form's value model is flat by design).
 *
 * @example
 * ```ts
 * type Names = FieldNames<typeof form> // 'email' | 'age'
 * ```
 */
export type FieldNames<F> = keyof FormValues<F> & string

/**
 * The value type of one field of a form, by field name.
 *
 * @example
 * ```ts
 * type Age = FieldValue<typeof form, 'age'> // number
 * ```
 */
export type FieldValue<F, K extends FieldNames<F>> = FormValues<F>[K & keyof FormValues<F>]

/**
 * Type-level companion of the runtime `nestValues()` helper: convert a FLAT
 * dot-path value shape (`{ 'address.city': string; name: string }`) to its
 * NESTED payload shape (`{ address: { city: string }; name: string }`).
 *
 * STANDALONE and opt-in by design — `useForm` / `values()` / `onSubmit`
 * deliberately keep the FLAT dot-path keys (honest field-name types; threading
 * a nested shape through the form signature breaks generic wrappers like
 * `@pyreon/feature`). Use this to type YOUR OWN boundary:
 *
 * @example
 * ```ts
 * const form = useForm({
 *   initialValues: { name: '', 'address.city': '', 'address.zip': '' },
 *   onSubmit: (values) => api.save(nestValues(values) as NestValues<typeof values>),
 * })
 * // NestValues<typeof values>
 * //   → { name: string; address: { city: string; zip: string } }
 * ```
 *
 * Known limits (documented, deliberate):
 * - Recursion depth follows the dot count — realistic keys (≤ 6 segments)
 *   are fine; pathological generated keys may hit TS instantiation limits.
 * - Numeric segments (`'tags.0'`) type as an indexed OBJECT (`{ tags: { 0: T } }`)
 *   while the runtime `nestValues` builds a real ARRAY — cast at the boundary
 *   if you rely on array methods.
 * - Declaring both an object field (`address`) AND a leaf (`'address.city'`)
 *   produces a union at the `address` key (the form dev-warns on that shape).
 */
export type NestValues<T extends Record<string, unknown>> = {
  [K in keyof T & string as K extends `${infer Head}.${string}` ? Head : K]: K extends
    `${infer Head}.${string}`
    ? NestValues<{
        [K2 in keyof T & string as K2 extends `${Head}.${infer Rest}` ? Rest : never]: T[K2]
      }>
    : T[K]
}

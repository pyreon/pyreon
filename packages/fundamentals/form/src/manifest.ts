import { defineManifest } from '@pyreon/manifest'

/**
 * Third migration to the T2.1 pipeline (after flow + query).
 * Collapses the existing hand-written `llms-full.txt` block into
 * a single manifest-driven section covering the full public API
 * surface: useForm, useField, useFieldArray, useWatch, useFormState,
 * FormProvider / useFormContext.
 */
export default defineManifest({
  name: '@pyreon/form',
  title: 'Form Management',
  tagline:
    'Signal-based form management with fields, validation, arrays, and cross-field watchers',
  description:
    'Signal-based form management for Pyreon. Each field (`value`, `error`, `touched`, `dirty`) is its own `Signal<T>` so templates only re-run for the slice they read. First-class schema validation — pass a RAW Standard Schema (zod / valibot / arktype / `@pyreon/validate`) straight to `schema` with no adapter and no cast, or a `zodSchema` / `valibotSchema` / `arktypeSchema` typed adapter from `@pyreon/validation`. Dot-path field keys (`"address.city"`) declare first-class LEAF fields whose per-field-validator / schema errors route to the exact leaf — a REAL nested declarative schema (`z.object({ address: z.object({ city }) })`) is fed the nested value shape and its per-leaf-path errors auto-split to the leaf fields; a nested error with no leaf field routes to the nearest ancestor object field, and a key matching no field invalidates rather than being silently dropped. Per-field `validateOn: blur | change | submit`, async validators with optional `debounceMs` and version-based stale-result discarding, cross-field validation via `(value, allValues) => …`, type-aware input bindings (`register({ type: "checkbox" | "number" | "file" })`), runtime field registration (`registerField` / `unregisterField`) for data-driven forms, focus-first-error on failed submit (`focusOnError`, default on), reset ergonomics (`reset(values, { keep* })` + `resetField(field, { keepError })`), dynamic `useFieldArray` with stable keys for keyed rendering, and typed `useWatch` overloads for single / multi / all-field reactive watchers.',
  category: 'universal',
  multiplatform: {
    tier: 'service-backend',
    rationale:
      'useForm v2 + useFieldArray lower to PyreonForm/PyreonFieldArray, and useWatch(form, field), useFormState(form, selector over isValid/pending/isDirty) and resetField lower to computeds and runtime methods over them; device-proven both platforms. focusOnError, async debounced validators, setIssues / formMessage / formatIssue are not lowered.',
  },
  longExample: `import { useForm, useField, useFieldArray, useWatch, useFormState, FormProvider } from '@pyreon/form'
import { zodSchema } from '@pyreon/validation/zod'
import { z } from 'zod'

// 1. useForm — entry point. initialValues is the single source of truth
//    for field keys + types. onSubmit receives validated values.
const form = useForm({
  initialValues: { email: '', password: '', remember: false, tags: [] as string[] },
  validators: {
    email: (v) => (!v ? 'Required' : undefined),
    // Cross-field: validator receives (value, allValues)
    password: (v, all) =>
      v.length < 8 ? 'Too short' : v === all.email ? 'Password must differ from email' : undefined,
  },
  schema: zodSchema(z.object({
    email: z.string().email(),
    password: z.string().min(8),
  })),
  validateOn: 'blur',    // 'blur' (default) | 'change' | 'submit'
  debounceMs: 300,       // optional — stale async results are discarded via version counter
  onSubmit: async (values) => { await api.login(values) },
})

// 2. register() — bind an input. Returns { value, onInput, onBlur } and,
//    for type: 'checkbox', also a \`checked\` accessor.
<form method="post" onSubmit={form.handleSubmit}>
  <input {...form.register('email')} />
  <input type="password" {...form.register('password')} />
  <input type="checkbox" {...form.register('remember', { type: 'checkbox' })} />
</form>

// 3. useField — extract one field's state for isolated components.
//    \`hasError\` / \`showError\` are computeds so you don't recompute
//    the touched-AND-error condition at every call site.
function EmailField({ form }: { form: typeof form }) {
  const field = useField(form, 'email')
  return (
    <>
      <input {...field.register()} />
      {() => field.showError() && <span class="error">{field.error()}</span>}
    </>
  )
}

// 4. useFieldArray — dynamic arrays with stable keys for <For>.
const tags = useFieldArray<string>(['typescript'])
tags.append('pyreon')
tags.prepend('signals')
tags.insert(1, 'reactive')
tags.move(0, 2)
tags.swap(0, 1)
tags.remove(0)
// tags.items() → FieldArrayItem<string>[] — { key, value: Signal<T> }
// Use the stable key in <For by={i => i.key}> so re-renders don't thrash.

// 5. useWatch — typed overloads: single field → Signal<T>,
//    multiple fields → [Signal<A>, Signal<B>], no args → Computed<TValues>.
const email = useWatch(form, 'email')          // Signal<string>
const [first, last] = useWatch(form, ['firstName', 'lastName'])
const everything = useWatch(form)              // Computed<TValues>

// 6. useFormState — derived form-level summary. Pass a selector to avoid
//    re-rendering when unrelated fields move.
const canSubmit = useFormState(form, (s) => s.isValid && !s.pending && s.isDirty)

// 7. FormProvider / useFormContext — skip prop-drilling across deep trees.
<FormProvider form={form}>
  <DeepInputs />
</FormProvider>
// Inside DeepInputs: const form = useFormContext<MyValues>()

// 8. Server errors — setFieldError / setErrors / clearErrors after a
//    failed submit. Does NOT touch touched state, so the error shows
//    regardless of blur status.
form.setErrors({ email: 'Already registered' })
// Or route FieldIssues (from validation, validate, http, a zero action) by
// path, with @pyreon/form/issues (outside the main entry — free when unused):
import { fieldIssues, formMessage, setIssues } from '@pyreon/form/issues'
setIssues(form, [{ path: 'email', message: 'Already registered', code: 'taken' }])
// useForm({ issues: fieldIssues() }) routes what onSubmit throws or returns.
// One line for the whole form: the server's message, or your text when the submit broke.
<p role="alert">{() => formMessage(form, 'Could not save. Please try again.')}</p>

// 9. Raw Standard Schema — pass zod/valibot/arktype straight to \`schema\`,
//    no zodSchema() adapter and no \`as never\` cast.
import { z } from 'zod'
const typed = useForm({
  initialValues: { email: '', age: 0 },
  schema: z.object({ email: z.string().email(), age: z.number().min(13) }),
  onSubmit: async (v) => { await api.save(v) },
})

// 10. File input — a value-less bag; onInput writes the FileList.
//     field.value() is \`FileList | null\`; read \`files?.[0]\` for one file.
<input type="file" {...form.register('avatar', { type: 'file' })} />

// 11. Dynamic fields — add/remove first-class fields at runtime.
form.registerField('phone', '', (v) => (v ? undefined : 'Required'))
form.setFieldValue('phone', '555-0100')   // reaches values()/onSubmit/validity
form.unregisterField('phone')             // cleanly drops its invalid/dirty contribution

// 12. Reset to freshly-saved server data + keep-options.
form.reset(await api.save(form.values()))          // named fields = new baseline; isDirty() → false
form.reset(undefined, { keepErrors: true })        // also keepTouched / keepDirty / keepSubmitCount

// 13. Focus-first-error — on by default on a failed submit; also manual.
if (!(await form.validate())) form.focusFirstError()`,
  features: [
    'Per-field fine-grained signals (value, error, touched, dirty independent)',
    'useForm / useField / useFieldArray / useWatch / useFormState',
    'FormProvider + useFormContext — no prop drilling',
    'Per-field and schema-level validation (Zod / Valibot / ArkType via `@pyreon/validation`)',
    "validateOn: 'blur' | 'change' | 'submit' — default 'blur'",
    'Async validators with optional debounceMs + version-based stale-result discard',
    'Cross-field validation — validator receives `(value, allValues)`',
    'useFieldArray: append / prepend / insert / remove / update / move / swap / replace with stable keys',
    'Server-side errors: setFieldError / setErrors / clearErrors; `@pyreon/form/issues` routes `FieldIssue`s by path (`setIssues(form, issues)`, `formMessage(form, failed)`, and `useForm({ issues: fieldIssues() })` for what onSubmit throws or returns)',
    'Echo after a failed no-JS post — `formEcho(form, useSubmission(action))` (`@pyreon/form/echo`): only fields bound through it get their posted value back; a password never does, whatever it is called',
    '`register({ type: "checkbox" | "number" | "file" })` — type-aware input bindings (file writes the FileList)',
    'Raw Standard Schema in `schema` (zod / valibot / arktype / `@pyreon/validate`) — no adapter, no cast',
    'Dynamic runtime fields — `registerField` / `unregisterField` for data-driven forms',
    'Focus-first-error on failed submit (`focusOnError`, default on) + `focusFirstError()`',
    'Reset ergonomics — `reset(values, { keep* })` new baseline + `resetField(field, { keepError })`',
    'Dot-path leaf fields — `"address.city"` is a first-class field; errors route to the leaf (`nestValues`/`flattenValues` for nested payloads)',
    'Schema-error routing — leaf/ancestor field; orphan key invalidates (no silent drop)',
  ],
  api: [
    {
      name: 'useForm',
      kind: 'hook',
      signature:
        '<TValues extends Record<string, unknown>>(options: UseFormOptions<TValues>) => FormState<TValues>',
      summary:
        'Create a signal-based form. `initialValues` drives field keys and types end-to-end — TValues is inferred from it, so all downstream typings (`useField` field name, `useWatch` keys, validator signatures) are fully typed without annotation. Returns `FormState<TValues>` with per-field signals, form-level signals (`pending`, `isValidating`, `isValid`, `isDirty`, `submitCount`, `isSubmitted`, `isSubmitSuccessful`, `error`), and handlers (`handleSubmit`, `setFieldError`, `reset`, `validate`, `trigger`, `focusFirstError`, `registerField`, `unregisterField`). react-hook-form-parity accessors: `trigger(name?)` validates a field/subset/whole-form on demand; `getValues(name?)` reads one value or all; every read accessor (`values()`, `getValues()`, `getValues(name)`, `errors()`, `dirtyFields()`, `touchedFields()`) is REACTIVE — a computed/effect over it re-runs when a field it read (or the registered field set) changes; `dirtyFields()` / `touchedFields()` return the changed/visited fields as records; `getFieldState(name)` returns a field\'s live signals (`undefined` for a name matching no field — an existence probe for dynamic fields); `isSubmitted` / `isSubmitSuccessful` track submit lifecycle. `validateOn` defaults to `"blur"` (not `"change"`) so users aren\'t scolded mid-keystroke. `schema` accepts a RAW Standard Schema (zod / valibot / arktype / `@pyreon/validate`\'s `s`) directly — no adapter, no `as never` cast — as well as a plain `SchemaValidateFn` or a `@pyreon/validation` typed adapter (`zodSchema` / `valibotSchema` / `arktypeSchema`); it runs after per-field validators, field-level errors win on the same field, and a key matching no field invalidates the form (never silently dropped). A field key with a dot (`"address.city"`) declares a FIRST-CLASS leaf field: per-field validators route to the exact leaf, and a DECLARATIVE schema (raw Standard Schema or typed adapter — never a plain function) over a dot-path-leaf form is fed the NESTED value shape (rebuilt from the flat model) so a real nested `z.object({ address: z.object({ city }) })` validates correctly and its `address.city` error auto-splits to the leaf field; a nested error with no leaf field routes to the nearest ancestor object field. The value model is FLAT (`values()` / `onSubmit` keep the dot-path keys — honest field-name types); `nestValues` / `flattenValues` convert to/from a nested API payload. an UNRECOGNIZED `schema` object (e.g. a zod<3.24 schema with no `~standard` support, or a mistyped object) THROWS at creation instead of silently disabling validation. `register(field, { type })` binds an input per type — `"checkbox"` → `checked`, `"number"` → `valueAsNumber`, `"file"` → a value-less bag whose `onInput` writes the `FileList`. An input gets its `name` only below `<Form of={form}>`, whose element is `method="post"`; in any other form write `name` (after the spread) and `method="post"` yourself (a form without a method puts named fields, a password too, in the address). `FieldState.error` is a read-only accessor (no `.set`, no `.peek`): write errors through the form (`setFieldError`, `setErrors`). `@pyreon/form/issues` routes `FieldIssue`s from `@pyreon/validation` by path: `setIssues(form, issues)` (leaf, then ancestor field; the first issue per path wins; `formatIssue` maps the text, e.g. through i18n by `key`), `formMessage(form, failed)` for the whole form (an issue matching no field, else your `failed` text when the submit itself broke), and `useForm({ issues: fieldIssues() })` so what `onSubmit` throws or returns goes to the fields when it is a failed answer with field issues (an http `ClientError` for a 400 / 422 `{ issues }` body once the app called `carryFieldIssues()` from `@pyreon/http/schema`, a zero `fail(422, { issues })`; never a plain `{ issues }` object or a thrown `ValidationError`) and the submit does not count as successful. `formEcho(form, useSubmission(action))` from `@pyreon/form/echo` restores what was posted in a failed no-JS submission, ONLY into fields bound through the binder it returns (which also names them), never into a checkbox or a file. Bind every field with it: a password (`<input type="password">`, `{ type: "password" }`, a name that reads like a secret, or one declared in the action\'s `secrets`) gets its name and stays empty. `registerField(name, initial?, validator?)` / `unregisterField(name)` add or remove first-class fields at runtime for data-driven forms (idempotent; no silent auto-registration; dynamic fields are runtime-typed). On a failed submit, focus moves to the first errored + `register()`-bound field unless `focusOnError: false` (also exposed as `focusFirstError()`). `reset(values?, { keepErrors?, keepTouched?, keepDirty?, keepSubmitCount? })` resets to a new baseline — DURABLY: named fields become the new baseline for the dirty compare, `resetField`, and any later plain `reset()` (react-hook-form defaultValues-replacement parity); unnamed fields revert to their current baseline. `resetField(field, { keepError?, keepTouched? })` resets one field. An explicit `null`/`undefined` field value is first-class — `values()` and the submit payload never fall back to the initial for it (a cleared `FileList | null` file field submits `null`).',
      example: `const form = useForm({
  initialValues: { email: '', password: '' },
  validators: {
    email: (v) => (!v ? 'Required' : undefined),
    password: (v, all) => (v.length < 8 ? 'Too short' : undefined),
  },
  onSubmit: async (values) => { await login(values) },
})

// Bind inputs with register():
// h('input', form.register('email'))
// h('input', { type: 'checkbox', ...form.register('remember', { type: 'checkbox' }) })`,
      mistakes: [
        'Mutating `initialValues` after creation — it is read once at setup; use `setFieldValue` for programmatic updates',
        'Reading `form.fields[name].value` as a plain value — it is `Signal<T>`, call it: `form.fields.email.value()`',
        'Passing `validateOn: "change"` without `debounceMs` on async validators — fires a network request on every keystroke',
        'Calling `form.handleSubmit()` without attaching it as a form `onSubmit` handler — it calls `preventDefault()` so it must receive the form event, or be called with no argument for programmatic submit',
        'Assuming `schema` errors override field validators — it is the reverse: `schema` runs AFTER per-field `validators` but a field that already has a field-level error KEEPS it; the schema only fills fields with no field-level error. Also: a raw Standard Schema needs NO `zodSchema()` wrapper or `as never` cast — pass zod/valibot/arktype directly',
        'Passing a pre-Standard-Schema library object as `schema` (zod<3.24, or a mistyped object) — useForm THROWS at creation with `[Pyreon]` guidance; it never silently skips validation. Upgrade the library or pass a `@pyreon/validation` adapter',
'Expecting `values()` / `onSubmit` to be NESTED for dot-path fields — the value model is FLAT: a `"address.city"` field surfaces as `values()["address.city"]`, NOT `values().address.city`. Convert at the backend boundary with `nestValues(form.values())`. (A NESTED declarative schema like `z.object({ address: z.object({…}) })` DOES work — its `address.city` error auto-splits to the leaf field — but until typed deep-path inference lands it needs an `as never` cast, since `schema` is typed against the flat keys)',
      ],
      seeAlso: ['useField', 'FormProvider', 'useFormState'],
    },
    {
      name: 'useField',
      kind: 'hook',
      signature:
        '<TValues, K extends keyof TValues & string>(form: FormState<TValues>, name: K) => UseFieldResult<TValues[K]>',
      summary:
        'Extract a single field\'s state and helpers from a form instance — avoids passing the entire `FormState` to leaf components. Returns all `FieldState` signals (`value`, `error`, `touched`, `dirty`) plus two convenience computeds: `hasError` (true when an error string exists) and `showError` (true when touched AND errored — the typical UI condition for gating error display). Also exposes `register(opts?)` to bind an `<input>` element with a single spread. Inside `<Form>` / `<FormProvider>`, `useField(\'email\')` reads the form from context; `value()` is then `unknown` unless you name the type (`useField<string>(\'email\')`), and `register()` spreads onto an input either way.',
      mistakes: [
        'Calling `register()` without `{ type: \'checkbox\' }` on a boolean field, or on a Date or array field — a text input renders the value as text and writes a string back. A typed field is a type error; an untyped one (`useField(\'remember\')`) logs a `[Pyreon]` warning in development when typing replaces the value with a string',
        'Destructuring `const { value } = useField(form, "email")` and calling `value()` — works, but the getter evaluates to the Signal itself; storing `value()` at setup captures the initial value and defeats reactivity',
        'Forgetting `showError` and reimplementing `touched() && hasError()` in every template — `showError` is a `Computed<boolean>`, use it directly',
      ],
      example: `function EmailField({ form }: { form: FormState<{ email: string }> }) {
  const field = useField(form, 'email')
  return (
    <>
      <input {...field.register()} />
      {() => field.showError() && <span>{field.error()}</span>}
    </>
  )
}`,
      seeAlso: ['useForm', 'useWatch'],
    },
    {
      name: 'useFieldArray',
      kind: 'hook',
      signature: '<T>(initial?: T[]) => UseFieldArrayResult<T>',
      summary:
        'Manage a dynamic array of form fields with stable keys. Each item is `{ key: number, value: Signal<T> }` — use `item.key` inside `<For by={i => i.key}>` so reordering / inserts do not remount child components. Full mutation surface: `append`, `prepend`, `insert`, `remove`, `update`, `move`, `swap`, `replace`. `values()` is REACTIVE — it reads `items()` and every `item.value()`, so a computed/effect over it re-runs on any add/remove/reorder AND any item edit (the same contract as `form.values()`; wrap in `untrack` for a one-off snapshot inside an effect).',
      example: `const tags = useFieldArray<string>([])
tags.append('typescript')
tags.prepend('signals')
tags.insert(1, 'reactive')
tags.move(0, 2)
tags.remove(0)

// Keyed rendering — never drop the \`by={i => i.key}\`
<For each={tags.items()} by={(i) => i.key}>
  {(item) => <input value={item.value()} onInput={(e) => item.value.set(e.currentTarget.value)} />}
</For>`,
      mistakes: [
        'Rendering with <For by={(_, i) => i}> — index-based keys lose identity on reorder, defeating the stable-key design',
        'Calling tags.items() inside setup and storing the array — it is a Signal, read inside reactive scopes',
        'Reading tags.values() inside an effect that also writes the array (append/update) — values() tracks every item, so the effect re-triggers itself; read it through `untrack(() => tags.values())` there',
      ],
      seeAlso: ['useForm'],
    },
    {
      name: 'useWatch',
      kind: 'hook',
      signature:
        '(form, name) => Signal<TValues[K]> | (form, names[]) => Signal<T>[] | (form) => Computed<TValues>',
      summary:
        'Typed overloads for reactively watching form field values. Single-field form returns `Signal<T>` (fast path — same signal, no wrapper), multi-field returns a tuple of signals, no-args returns a `Computed<TValues>` over the whole values object. Prefer the narrowest form — watching everything re-runs your effect when ANY field changes.',
      mistakes: [
        'Using the all-fields overload (`useWatch(form)`) to derive a single computed — re-runs when any field changes, not just the one you care about. Use `useWatch(form, "email")` for single-field precision',
      ],
      example: `const email = useWatch(form, 'email')            // Signal<string>
const [first, last] = useWatch(form, ['firstName', 'lastName'])
const everything = useWatch(form)                 // Computed<TValues>

// Derive and sync: preview displays the email as the user types.
effect(() => { preview.set(\`Hello \${email()}\`) })`,
      seeAlso: ['useFormState', 'useField'],
    },
    {
      name: 'useFormState',
      kind: 'hook',
      signature:
        '<TValues, T>(form: FormState<TValues>, selector?: (s: FormStateSummary) => T) => Computed<T>',
      summary:
        'Computed summary of form-level state (`isValid`, `isDirty`, `pending`, `isValidating`, `submitCount`, `errors`). Passing a selector restricts the tracked subset — a button driven by `canSubmit` should not re-render just because `submitCount` changed. Without a selector, the computed re-derives on ANY form-level state change.',
      mistakes: [
        'Omitting the selector and reading `useFormState(form)` as a whole — triggers on every field change, every validation, every submit count bump. Always pass a selector for UI-bound computeds',
      ],
      example: `const canSubmit = useFormState(form, (s) => s.isValid && !s.pending && s.isDirty)
<button disabled={!canSubmit()}>Save</button>`,
      seeAlso: ['useForm', 'useWatch'],
    },
    {
      name: 'FormProvider',
      kind: 'component',
      signature: '<TValues>(props: { form: FormState<TValues>; children: VNodeChild }) => VNode',
      summary:
        'Provide a form via context so nested components can read it with `useFormContext<TValues>()` without prop-drilling. Every call to `useFormContext` inside the provider tree returns the same `FormState` instance. Nest inside `PyreonUI` or any other provider — the form context is independent.',
      mistakes: [
        'Nesting `FormProvider` within itself expecting scoped forms — the inner provider shadows the outer; for multi-form pages, use separate providers at sibling level, not nested',
      ],
      example: `<FormProvider form={form}>
  <PersonalInfoSection />
  <AddressSection />
  <SubmitButton />
</FormProvider>

// Inside any descendant:
const form = useFormContext<typeof values>()`,
      seeAlso: ['provideForm', 'useFormContext', 'useForm'],
    },
    {
      name: 'provideForm',
      kind: 'function',
      signature: '<TValues>(form: FormState<TValues>) => void',
      summary:
        'The function form of `<FormProvider>`: called in the body of a component, it makes `form` the one `useFormContext()` returns below. For a component that creates the form and wants no extra level in its JSX. In source that is also compiled for iOS and Android use the component.',
      example: `function Checkout(props: { children?: VNodeChild }) {
  const form = useForm({ initialValues: { email: '' }, onSubmit: save })
  provideForm(form)

  return <form onSubmit={form.handleSubmit}>{props.children}</form>
}`,
      mistakes: [
        'Calling it in an event handler or an effect: it belongs in the component body, before the children are built',
      ],
      seeAlso: ['FormProvider', 'useFormContext', 'useForm'],
    },
    {
      name: 'useFormContext',
      kind: 'hook',
      signature: '<TValues>() => FormState<TValues>',
      summary:
        'Read the nearest `FormProvider` form from context. Throws at dev time if no provider is mounted above the call site. Pass the expected `TValues` generic so downstream typings (`useField` field names, `useWatch` keys) stay end-to-end typed. Returns the same `FormState<TValues>` instance that was passed to `FormProvider`.',
      mistakes: [
        'Calling at module scope — hooks require an active component setup context; call inside a component body',
        'Omitting the `<TValues>` generic — TypeScript infers `FormState<Record<string, unknown>>` and `useField` field names lose type narrowing',
      ],
      example: `const form = useFormContext<{ email: string; password: string }>()
const field = useField(form, 'email')`,
      seeAlso: ['FormProvider', 'useForm'],
    },
    {
      name: 'Form',
      kind: 'component',
      signature:
        '<TValues>(props: { of: FormState<TValues>; children?: VNodeChild; class?: string; disabled?: boolean | (() => boolean); readOnly?: boolean | (() => boolean) }) => VNodeChild',
      summary:
        "A thin `<form>` wrapper that combines `FormProvider` (so descendants can call `useField`/`useFormContext` without prop-drilling) with wiring `onSubmit={form.handleSubmit}` automatically — the two things every form's root element needs. `disabled`/`readOnly` accept either a plain boolean or a reactive accessor (`query.isFetching`, `mutation.isPending`) and sync into the form's own `disabled`/`readOnly` signals; form-LEVEL always takes priority over any field-level `disabled`/`readOnly` set individually. This is sugar over `FormProvider` + a hand-written `<form method=\"post\" onSubmit={form.handleSubmit}>` — use `FormProvider` directly when you need a non-`<form>` root element or extra attributes `Form` does not forward.",
      example: `const form = useForm({ initialValues: { email: '' }, onSubmit: (values) => api.login(values) })

<Form of={form} disabled={query.isFetching}>
  <EmailInput />
  <Submit>Login</Submit>
</Form>`,
      mistakes: [
        'Also manually wiring `onSubmit={form.handleSubmit}` on a nested `<form>` — `Form` already renders the `<form>` element and wires submit; do not nest another `<form>` inside it',
        'Passing `disabled` as a plain boolean when it should track a query/mutation — pass the ACCESSOR (`query.isFetching`, not `query.isFetching()`) so it stays reactive; a plain `boolean` value is read once at the render that produced it',
        'Expecting `Form`\'s `class` prop to accept an array/object like the styler `class` convention — it is a plain optional string here',
      ],
      seeAlso: ['FormProvider', 'Submit', 'useForm'],
    },
    {
      name: 'Submit',
      kind: 'component',
      signature: '(props: { children?: VNodeChild; class?: string }) => VNodeChild',
      summary:
        'A `<button type="submit">` that auto-disables while `form.pending()` is true OR the form is `disabled` — the button-level half of the disabled-while-submitting pattern every form needs, without hand-wiring `disabled={() => form.pending() || form.disabled()}` yourself. MUST be rendered inside a `<Form>` or `<FormProvider>` (it reads the form via `useFormContext()`, which throws with no provider above it). Defaults its label to the text `"Submit"` when no children are passed.',
      example: `<Form of={form}>
  <EmailInput />
  <Submit>Sign in</Submit>
</Form>`,
      mistakes: [
        'Rendering `<Submit>` outside a `<Form>`/`<FormProvider>` tree — `useFormContext()` throws at dev time with no ancestor provider',
        'Adding a manual `disabled={form.pending()}` on top of `<Submit>` — it already combines submitting AND form-disabled state; a hand-added check is redundant and can disagree during a form-level `disabled` toggle',
        'Expecting `<Submit>` to run validation before submit — validation is `form.handleSubmit`\'s job (wired by `<Form>`\'s `onSubmit`); `<Submit>` only renders the button and its disabled state',
      ],
      seeAlso: ['Form', 'useForm', 'useFormState'],
    },
    {
      name: 'FormValues',
      kind: 'type',
      signature: 'type FormValues<F> // FormState<V> | UseFormOptions<V> → V',
      summary:
        "Derive the `TValues` shape from a form — accepts BOTH the `useForm` RETURN (`FormState<V>`) and the `useForm` OPTIONS (`UseFormOptions<V>`), so a generic wrapper can derive the value shape from whichever it holds instead of threading a second type parameter. Type-only, zero runtime bytes.",
      example: `const form = useForm({ initialValues: { email: '', age: 0 }, onSubmit: () => {} })
type Values = FormValues<typeof form> // { email: string; age: number }`,
      mistakes: [
        'Passing a plain object type — `FormValues<{ email: string }>` is `never`; the input is the FORM (or its options), not the values themselves',
        'Fields added at runtime via `registerField()` are not in the static shape — read those via `getValues()[name]`',
      ],
      seeAlso: ['FieldNames', 'FieldValue', 'useForm'],
    },
    {
      name: 'FieldNames',
      kind: 'type',
      signature: 'type FieldNames<F> = keyof FormValues<F> & string',
      summary:
        "The field-name union of a form. Dot-path leaf fields keep their FLAT keys ('address.city' stays ONE field name — the form's value model is flat by design). Type-only, zero runtime bytes.",
      example: `type Names = FieldNames<typeof form> // 'email' | 'age'
function focusField(name: FieldNames<typeof form>) { /* … */ }`,
      mistakes: [
        "Expecting 'address.city' to split into nested names — dot-path leaves are first-class FLAT field names in @pyreon/form",
      ],
      seeAlso: ['FormValues', 'FieldValue'],
    },
    {
      name: 'FieldValue',
      kind: 'type',
      signature: 'type FieldValue<F, K extends FieldNames<F>>',
      summary:
        'The value type of ONE field of a form, by field name — `FieldValue<typeof form, "age">` is `number`. The key is constrained to the real field names, so a typo is a compile error. Type-only, zero runtime bytes.',
      example: `type Age = FieldValue<typeof form, 'age'> // number`,
      mistakes: [
        'A mistyped field name fails typecheck by design — that is the feature, not a bug to cast around',
      ],
      seeAlso: ['FormValues', 'FieldNames'],
    },
    {
      name: 'NestValues',
      kind: 'type',
      signature: 'type NestValues<T extends Record<string, unknown>> // flat dot-path shape → nested payload shape',
      summary:
        "Type-level companion of the runtime `nestValues()`: convert a FLAT dot-path value shape (`{ 'address.city': string }`) to its NESTED payload shape (`{ address: { city: string } }`). STANDALONE and opt-in by design — `useForm`/`values()`/`onSubmit` deliberately keep the FLAT keys (threading a nested shape through the form signature breaks generic wrappers like `@pyreon/feature`); use this to type YOUR OWN API boundary. Recursion follows the dot count (realistic keys ≤ 6 segments are fine). Type-only, zero runtime bytes.",
      example: `const form2 = useForm({
  initialValues: { name: '', 'address.city': '', 'address.zip': '' },
  onSubmit: (values) => {
    const payload = nestValues(values) as NestValues<typeof values>
    // payload: { name: string; address: { city: string; zip: string } }
  },
})`,
      mistakes: [
        'Expecting `useForm` itself to expose nested values — the value model is FLAT end-to-end; `NestValues` types the `nestValues()` boundary you own',
        'Numeric segments (`"tags.0"`) type as an indexed OBJECT while the runtime builds a real ARRAY — cast at the boundary if you rely on array methods',
        'Declaring both an object field (`address`) AND a leaf (`"address.city"`) — the type unions at the `address` key and the form dev-warns; pick one shape',
        'Applying it to already-nested values — it is flat-in/nested-out; a keyless-dot shape passes through unchanged',
      ],
      seeAlso: ['FormValues', 'useForm'],
    },
  ],
  gotchas: [
    // First gotcha feeds the llms.txt teaser. Keep it the most
    // distinctive foot-gun. The validateOn default is non-obvious —
    // 'blur' not 'change' — and causes the "error flashes on every
    // keystroke" confusion when users switch to 'change' expecting
    // better UX.
    {
      label: 'validateOn default is `blur`, not `change`',
      note: 'Fields validate on blur by default so users aren\'t scolded mid-keystroke. Use `validateOn: "change"` for instant feedback (often paired with `debounceMs: 300` to avoid thrashing async validators), or `validateOn: "submit"` for zero-feedback-until-submit forms. `showError` (from `useField`) gates on `touched`, so even with `validateOn: "change"` errors won\'t appear until the user has blurred at least once — this is intentional.',
    },
    {
      label: 'Field signals are independent',
      note: 'Every `FieldState<T>` field (`value`, `error`, `touched`, `dirty`) is independently reactive (`error` is a read-only accessor) — reading `field.value()` does not subscribe to `field.error()`. Pair with `useField` so `hasError` / `showError` are computed once per field instead of recomputed at every call site.',
    },
    {
      label: 'Stable keys in `useFieldArray`',
      note: '`FieldArrayItem<T>.key` is a monotonically increasing number assigned at insert time — NOT the array index. Use `<For each={items()} by={(item) => item.key}>` so move / insert / remove preserve component identity and input focus. Index-based keys defeat the stable-key design and cause children to remount on every reorder.',
    },
    {
      label: 'Async validators + stale results',
      note: 'Async validators are version-tracked: if the user types faster than the validator resolves, the stale result is discarded when it finally returns. Combine with `debounceMs` to also cut down the number of in-flight requests. The `isValidating` signal is true while any field has a pending async validation — use it to gate the submit button.',
    },
    {
      label: 'Server errors via `setFieldError` / `setErrors` / `@pyreon/form/issues`',
      note: '`FieldState.error` is read-only (an accessor, no `.set`): the form owns what a field\'s error is. After a failed submit, attach a message with `form.setFieldError(name, msg)` / `form.setErrors({ email: "Taken" })`, or route `FieldIssue`s with `setIssues(form, issues)` from `@pyreon/form/issues` — or pass `issues: fieldIssues()` to `useForm` and simply return/throw the server\'s failed answer from `onSubmit` (one without readable issues is an `error`, also when returned). The issue routing lives in that subpath so an app that never uses it pays no bytes for it. These do NOT touch `touched` state, so errors display immediately regardless of blur status. They stay when the visitor leaves the field, and go when its value changes, on the next submit and on a reset; `clearErrors()` removes them at once.',
    },
    {
      label: 'Raw Standard Schema — no adapter, no cast',
      note: '`schema` accepts a raw Standard Schema (zod ≥ 3.24 / valibot ≥ 1 / arktype ≥ 2 / `@pyreon/validate`\'s `s`) DIRECTLY — pass `z.object({...})` with no `zodSchema()` wrapper and no `as never` cast. It also still accepts a plain `SchemaValidateFn` and a `@pyreon/validation` typed adapter (reach for the adapter when you want the schema\'s field names checked against `TValues` at compile time). The `~standard` contract + bridge live in `@pyreon/validation`; form re-exports `FieldError` / `ValidateFn` / `SchemaValidateFn`, so `import { FieldError } from "@pyreon/form"` works without importing `@pyreon/validation`.',
    },
    {
      label: 'Dot-path leaf fields + nested schema-error routing',
      note: 'A field key containing a dot (`"address.city"`) declares a FIRST-CLASS leaf field, addressable exactly like a top-level one — `register("address.city")`, `useField("address.city")`, `setFieldValue`, `validators: { "address.city": … }`, and a schema/validator error keyed `"address.city"` route to it. The value model is FLAT: `values()` / `getValues()` / `onSubmit` return the flat keys (`{ "address.city": … }`) so field-name types stay honest; convert to a nested API payload with `nestValues(form.values())` and back with `flattenValues(serverData)`. Two error-routing modes: (1) per-field validators or a FLAT-keyed schema (`s.object({ "address.city": … })`) route to the exact LEAF field; (2) a NESTED schema whose value is a single OBJECT field (`{ address: { city } }` → field `address`) routes its dot-path error to that ANCESTOR object field. A schema-error key matching NO field (a shape mismatch, or the path-less `""` whole-form key) marks the form invalid, sets `error`, and dev-warns — never silently dropped. Declaring BOTH an object field `address` AND a leaf `address.city` dev-warns (the error would show on both). Field-level errors win over schema errors on the same field.',
    },
    {
      label: 'Echo is per field and never for a password',
      note: '`formEcho(form, source)` alone echoes nothing: a field takes its posted value back only when bound through the binder it returns (text, number, textarea, select). Bind every field of the form with it: it also writes the `name`. A checkbox, a file and a secret get their name only. A secret is what the page writes as `<input type="password">`, a field bound with `{ type: "password" }`, a name that reads like one (`password`, `pin`, `token`, `heslo`), and what the action declares (`defineAction(handler, { secrets: ["iban"] })` in `@pyreon/zero/actions`). The form needs `method="post"`. When several rows post one action, pass the submission only to the row it belongs to: `formEcho(form, sub.echo("id") === props.id ? sub : undefined)`.',
    },
    {
      label: 'A field that is not on the page can refuse a submit',
      note: 'Then `form.error()` is set and `formMessage(form, failed)` returns `failed`, so the user gets an answer; the console names the field in development. What the server says about such a field becomes the message of the form. On the page means: bound with `register()`, `errorProps()` or `labelProps()`, or its `error` read through `useField()` or `form.fields.x.error`. Reading `form.errors()` does not count. A form that binds none of its fields is left alone.',
    },
    {
      label: 'File inputs are value-less',
      note: '`register(field, { type: "file" })` returns a bag WITHOUT `value` or `checked` — a file input can\'t be value-controlled (`<input type="file" value=…>` is rejected). Its `onInput` writes the input\'s `FileList` (`target.files`) to the field, so `field.value()` is `FileList | null` — read `files?.[0]` for a single file, or iterate for a `multiple` input. The value flows into `values()` / `onSubmit` like any field.',
    },
    {
      label: 'Dynamic fields need explicit `registerField` — no auto-registration',
      note: '`@pyreon/form` never lazily registers a field on first `setFieldValue` / `register` — that would silently drop data. Add a runtime field with `form.registerField(name, initial?, validator?)` (idempotent: re-registering keeps the current value, refreshes the validator) and remove it with `form.unregisterField(name)` (cleanly zeroes its `isValid()` / `isDirty()` contribution). Dynamic fields are runtime-typed — not part of the static `TValues` — so read them via `getValues()[name]` / `fields[name]`.',
    },
    {
      label: 'Focus-first-error is on by default',
      note: 'On a failed `handleSubmit`, focus moves to the first errored field (declaration order) that was bound via `register()` — accessible error recovery. Opt out with `focusOnError: false`. A field never passed through `register()` has no known id and is skipped. `form.focusFirstError()` is exposed for custom submit flows; both are SSR-safe no-ops on the server.',
    },
  ],
})

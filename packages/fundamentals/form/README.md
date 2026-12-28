# @pyreon/form

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Signal-based form management — fields, validation, arrays, and context.

Every field on a Pyreon form is its own `Signal<T>` (one each for `value`, `error`, `touched`, `dirty`), so templates only re-run for the slice they read. One option shape, `useForm({ initialValues, validators, onSubmit })`, which infers `FormState` from `initialValues`; `useField('name')` reads a field from context and skips prop drilling via `<Form of={form}>` / `FormProvider`. Pairs with `@pyreon/validation` for Zod/Valibot/ArkType schema integration.

## Install

```bash
bun add @pyreon/form @pyreon/core @pyreon/reactivity
```

## Quick start

```tsx
// @check
import { Show } from '@pyreon/core'
import { useForm } from '@pyreon/form'

type Account = { email: string; password: string }

async function createAccount(values: Account) {
  const response = await fetch('/api/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status}`)
}

export function SignUp() {
  const form = useForm({
    initialValues: { email: '', password: '' },
    validators: {
      email: (value) => (value.includes('@') ? undefined : 'Enter your email address'),
      password: (value) => (value.length >= 8 ? undefined : 'Use at least 8 characters'),
    },
    onSubmit: createAccount,
  })
  const { email, password } = form.fields

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <label {...form.labelProps('email')}>Email</label>
      <input type="email" autoComplete="email" {...form.register('email')} />
      <p {...form.errorProps('email')}>{email.touched() ? email.error() : ''}</p>

      <label {...form.labelProps('password')}>Password</label>
      <input type="password" autoComplete="new-password" {...form.register('password')} />
      <p {...form.errorProps('password')}>{password.touched() ? password.error() : ''}</p>

      <Show when={form.error() != null}>
        <p role="alert">Your account could not be created. Please try again.</p>
      </Show>

      <button type="submit" disabled={form.pending()}>
        {form.pending() ? 'Creating…' : 'Create account'}
      </button>
    </form>
  )
}
```

An error appears when the user leaves a field. `handleSubmit` checks every field and moves the focus to the first one that is not valid.

## `<Form>` + `useField` (no prop drilling)

Declare the form once and read each field from context instead of passing it down:

```tsx
import { useForm, useField, Form, Submit } from '@pyreon/form'

const form = useForm({
  initialValues: { email: '', password: '', confirmPassword: '' },
  validators: {
    email: (v) => (!v.includes('@') ? 'Invalid' : undefined),
    password: (v) => (v.length < 8 ? 'Too short' : undefined),
    confirmPassword: (v, all) => (v !== all.password ? 'Mismatch' : undefined),
  },
  onSubmit: (values) => {
    /* { email: string; password: string; confirmPassword: string } */
  },
})

function EmailInput() {
  const f = useField<string>('email')
  return (
    <>
      <input {...f.register()} />
      {() => (f.showError() ? <span>{f.error()}</span> : null)}
    </>
  )
}

;<Form of={form}>
  <EmailInput />
  <PasswordInput />
  <Submit>Login</Submit>
</Form>
```

`<Form of={form}>` renders a `<form method="post">` element, binds `onSubmit` to `form.handleSubmit`, and provides the form via context. `<Submit>` auto-disables during `form.pending()`.

## `useForm(options)`

| Option          | Type                                                   | Description                                                                                                                                                                            |
| --------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialValues` | `TValues`                                              | Required. Drives field keys + types (or an accessor returning them).                                                                                                                   |
| `onSubmit`      | `(values: TValues) => void \| Promise<void>`           | Submit handler — receives validated values                                                                                                                                             |
| `validators`    | `Partial<Record<keyof TValues, ValidateFn>>`           | Per-field validators; signature `(value, allValues) => string \| undefined`                                                                                                            |
| `schema`        | `SchemaValidateFn` \| Standard Schema \| typed adapter | Whole-form schema validator — a raw Standard Schema (zod / valibot / arktype / `@pyreon/validate`'s `s`) directly, a plain `SchemaValidateFn`, or a `@pyreon/validation` typed adapter |
| `validateOn`    | `'blur' \| 'change' \| 'submit'`                       | When to validate. **Default: `'blur'`**                                                                                                                                                |
| `debounceMs`    | `number`                                               | Debounce delay for validators (especially async)                                                                                                                                       |
| `focusOnError`  | `boolean`                                              | Focus the first errored + `register()`-bound field on a failed submit. **Default: `true`**                                                                                             |
| `issues`        | `SubmitIssueHandler<TValues>`                          | Route what `onSubmit` throws or returns onto the fields when it carries field issues. Build it with `fieldIssues()` from `@pyreon/form/issues`                                        |

Returns `FormState<TValues>` with per-field state (`value`, `touched`, `dirty` signals; `error` is a read-only accessor), form-level signals (`pending`, `isValidating`, `submitCount`, `isSubmitted`, `isSubmitSuccessful`, `error`), computed accessors (`isValid()`, `isDirty()`, `values()`, `getValues(name?)`, `errors()`, `dirtyFields()`, `touchedFields()`), and handlers (`handleSubmit`, `register`, `validate`, `trigger`, `reset`, `setFieldValue`, `setFieldError`, `setErrors`, `clearErrors`, `resetField`, `getFieldState`, `focusFirstError`, `registerField`, `unregisterField`).

react-hook-form-parity accessors (all strictly typed against `TValues`):

- `trigger(name?)` — validate one field, a subset (array), or — no argument — the whole form, on demand. Runs validators immediately (bypassing `debounceMs`); returns whether the validated set is valid.
- `getValues(name?)` — one field's value (`getValues('email')`) or all (`getValues()`). Reactive, like `values()` and `errors()`: a `computed` / effect / JSX accessor over any of them re-runs when a field it read changes (and on `registerField` / `unregisterField`). `values()` returns a cached object that stays the same reference until a value changes.
- `dirtyFields()` / `touchedFields()` — the changed / visited fields as a record (`{ email: true }`). Reactive.
- `getFieldState(name)` — a field's live `FieldState` (same object as `form.fields[name]`).
- `isSubmitted` — `ReadonlySignal<boolean>`, true once `submitCount > 0`.
- `isSubmitSuccessful` — `Signal<boolean>`, true only after the most recent submit's `onSubmit` ran without a validation failure or throw; cleared by `reset()`.

```tsx
// Bind text input:
<input {...form.register('email')} />

// Bind checkbox (boolean field):
<input type="checkbox" {...form.register('remember', { type: 'checkbox' })} />

// Bind number input (auto-parses to number):
<input type="number" {...form.register('age', { type: 'number' })} />

// Bind file input (value-less — writes the FileList to the field):
<input type="file" {...form.register('avatar', { type: 'file' })} />
```

## `useField(name)` / `useField(form, name)`

Extracts a single field's state with computed helpers (`hasError`, `showError`). Two overloads:

```tsx
// Context form — reads the form from <Form>/<FormProvider>, which does not know
// its type: value() is unknown, and register() still spreads onto an input.
const f = useField('email')
// Name the type for a typed value().
const f = useField<string>('email')

// Explicit form — pass a known FormState.
const f = useField(form, 'email')
```

Returns `UseFieldResult<T>`:

| Property     | Type                          | Description                            |
| ------------ | ----------------------------- | -------------------------------------- |
| `value`      | `Signal<T>`                   | Field value                            |
| `error`      | `ReadonlySignal<FieldError>`  | `string \| undefined`, read-only       |
| `touched`    | `Signal<boolean>`             | True after first blur                  |
| `dirty`      | `Signal<boolean>`             | True when value differs from initial   |
| `hasError`   | `Computed<boolean>`           | True when an error string exists       |
| `showError`  | `Computed<boolean>`           | True when `touched()` AND `hasError()` |
| `setValue`   | `(v: T) => void`              | Programmatic set                       |
| `setTouched` | `(b: boolean) => void`        | Mark touched                           |
| `reset`      | `() => void`                  | Reset to field's initial value         |
| `register`   | `() => FieldRegisterProps<T>` | Spreadable input props                 |

`showError` is the right gate for displaying error messages — it stays silent until the user has blurred at least once, even when `validateOn: 'change'`.

## `useFieldArray(initial?)`

Dynamic arrays with stable monotonic keys for keyed rendering.

```ts
const tags = useFieldArray<string>(['typescript'])
tags.append('pyreon')
tags.prepend('signals')
tags.insert(1, 'reactive')
tags.move(0, 2)
tags.swap(0, 1)
tags.update(0, 'updated')
tags.remove(0)
tags.replace(['a', 'b', 'c'])
tags.values() // string[] — reactive: tracks the list and every item's value
tags.length() // number
tags.items() // FieldArrayItem<string>[] — { key: number, value: Signal<T> }
```

`values()` reads `items()` and each `item.value()`, so `computed(() => tags.values().length > 0 && …)` re-derives on any add, remove, reorder or item edit. Inside an effect that also writes the array, read it with `untrack(() => tags.values())`.

Each item carries a `key: number` — monotonically increasing, assigned at insert time. Render with `<For each={tags.items()} by={(i) => i.key}>` so reordering / insertion preserves component identity (and input focus). **Index-based keys defeat the stable-key design.**

## `useWatch(form, name?)`

Typed overloads for reactive field watchers:

```ts
const email = useWatch(form, 'email') // Signal<string>
const [first, last] = useWatch(form, ['firstName', 'lastName']) // tuple of Signals
const all = useWatch(form) // Computed<TValues>
```

Single-field form returns the underlying `Signal<T>` directly (no wrapper). Prefer the narrowest form — watching the whole form re-runs your effect on every field change.

## `useFormState(form, selector?)`

Computed summary of form-level state. Pass a selector to narrow the tracked subset.

```ts
const canSubmit = useFormState(form, (s) => s.isValid && !s.pending && s.isDirty)
// canSubmit() updates only when those 3 booleans flip
```

`FormStateSummary` fields: `pending`, `isValidating`, `isValid`, `isDirty`, `submitCount`, `isSubmitted`, `isSubmitSuccessful`, `error`, `touchedFields`, `dirtyFields`, `errors`. Without a selector the computed re-derives on ANY summary field change — always pass a selector for UI-bound computeds.

## `FormProvider` / `useFormContext()` / `<Form>` / `<Submit>`

```tsx
;<FormProvider form={form}>
  <DeepInputs />
</FormProvider>

// Inside any descendant:
function DeepInputs() {
  const form = useFormContext<{ email: string; password: string }>()
  return <input {...form.register('email')} />
}
```

`<Form of={form}>` is sugar: renders `<form method="post" onSubmit={form.handleSubmit}>` + `<FormProvider>`. `provideForm(form)` does what the provider does, from the body of a component. `<Submit>` reads `form.pending()` from context and auto-disables.

Pass the `<TValues>` generic on `useFormContext` — otherwise TypeScript infers `Record<string, unknown>` and field names lose type narrowing.

## Server-side errors

```ts
const form = useForm({
  initialValues: { email: '' },
  onSubmit: async (values) => {
    const res = await fetch('/api/register', { method: 'POST', body: JSON.stringify(values) })
    if (!res.ok) {
      const errors = await res.json()
      form.setErrors(errors) // { email: 'Already registered' }
    }
  },
})
```

`setFieldError` / `setErrors` do NOT touch `touched` state — server errors display immediately regardless of blur status. Such an error stays when the visitor leaves the field; it goes when the value changes, on the next submit and on a reset.

`FieldState.error` is read-only.

## Field issues (`@pyreon/form/issues`)

To route `FieldIssue`s (`{ path, message, code?, key?, params? }` from `@pyreon/validation`) by path, use the `@pyreon/form/issues` subpath. It sits outside the main entry, so a form that never uses it pays no bytes for it.

```tsx
import { fieldIssues, formMessage, setIssues } from '@pyreon/form/issues'

const form = useForm({
  initialValues: { email: '', password: '' },
  // A failed answer with field issues that onSubmit THROWS (an @pyreon/http ClientError for a
  // 400 / 422 { issues } body, after carryFieldIssues()) or RETURNS (zero's fail(422, …)) goes to the
  // fields; the submit fails without an error().
  issues: fieldIssues({ formatIssue: (i) => (i.key ? t(i.key, i.params) : i.message) }),
  onSubmit: (values) => api.post('/login', { json: values }).json(),
})

setIssues(form, [{ path: 'email', message: 'Already registered' }]) // by hand

// "Wrong email or password" (the first issue no field took), or your text when
// the submit itself broke (offline, a 500). The raw error is never shown.
<p role="alert">{() => formMessage(form, 'Could not log in. Please try again.')}</p>
```

Only a failed answer with field issues counts (it says so itself, through the field-issue protocol): a result that merely has an `issues` field (a list of tickets) is data, and a thrown `@pyreon/validate` `ValidationError` is an `error`, since it may come from parsing a response. A failed answer whose issues cannot be read (`fail(409, { error })`) is an `error`, also when it is returned. `formMessage(form, failed)` is cleared by the next submit and by `setIssues(form, [])`.

## Echo after a failed no-JS post (`@pyreon/form/echo`)

With `@pyreon/zero`, a post made without JavaScript that fails re-renders the page. `formEcho(form, useSubmission(action))` returns a binder that works like `form.register`, names the field and puts its posted value back. Bind every field with it. Checkboxes and files get their name only, and so does a secret: an `<input type="password">`, a field bound with `{ type: 'password' }`, a name that reads like one (`password`, `pin`, `token`), or one declared on the action, `defineAction(handler, { secrets: ['iban'] })`. The form needs `method="post"`, or the browser puts the named fields into the address.

```tsx
import { formEcho } from '@pyreon/form/echo'

const echoed = formEcho(form, useSubmission(action))

<input {...echoed('email')} />
<input type="password" {...echoed('password')} /> {/* comes back empty */}
```

## File inputs

`register(field, { type: 'file' })` returns a **value-less** props bag — a file input can't be value-controlled (`<input type="file" value=…>` is a no-op the browser rejects). Its `onInput` writes the input's `FileList` (`target.files`) to the field, so `field.value()` is `FileList | null` — read `files?.[0]` for a single file:

```tsx
const form = useForm({
  initialValues: { avatar: null as FileList | null },
  onSubmit: async (values) => {
    const file = values.avatar?.[0]
    if (file) await upload(file)
  },
})

;<input type="file" {...form.register('avatar', { type: 'file' })} />
```

The value flows into `values()` / `onSubmit` like any other field. This sits alongside the other `register` type variants: `{ type: 'checkbox' }` → `checked`, `{ type: 'number' }` → `valueAsNumber`.

## Dynamic fields — `registerField` / `unregisterField`

Add or remove fields at runtime for data-driven forms (a server-defined schema, an "add another section" button). A dynamically-registered field is fully first-class — it reaches `values()` / `onSubmit` and participates in validity — and unregistering cleanly removes its invalid / dirty contribution:

```ts
form.registerField('phone', '', (v) => (v ? undefined : 'Required'))
form.setFieldValue('phone', '555-0100')
form.getValues() // { …, phone: '555-0100' }

form.unregisterField('phone') // gone from values() + validity recovers
```

`registerField(name, initialValue?, validator?)` is idempotent — re-registering an existing field keeps its current value and just refreshes the validator. This is the **only** way to add a field after creation; `@pyreon/form` never lazily auto-registers (that would silently drop data). Dynamic fields are runtime-typed (not in the static `TValues`), so read them via `getValues()[name]` / `fields[name]`.

## Focus on error

On a failed `handleSubmit`, focus moves to the first errored **and** `register()`-bound field (in declaration order) — accessible error recovery (react-hook-form's `shouldFocusError`). On by default; opt out with `focusOnError: false`. `form.focusFirstError()` is also exposed for custom submit flows. SSR-safe; a field never bound via `register()` (no known id) is skipped.

```ts
const form = useForm({
  initialValues: { email: '', name: '' },
  validators: { email: (v) => (v ? undefined : 'Required') },
  focusOnError: true, // default — set false to opt out
  onSubmit: async () => {},
})

// Custom flow:
if (!(await form.validate())) form.focusFirstError()
```

## Reset ergonomics

`reset(values?, options?)` and `resetField(field, options?)` cover the common "reset to freshly-saved server data" and "keep some state across a reset" flows:

```ts
// Reset every field to its original initial value (unchanged behavior):
form.reset()

// Reset TO new baseline values — named fields become the NEW baseline,
// unnamed fields revert to their original initial. isDirty() → false.
form.reset(await fetchLatest()) // { name: 'server', email: 'a@b.com' }

// Preserve selected state across the reset:
form.reset(undefined, { keepErrors: true }) // also keepTouched / keepDirty / keepSubmitCount

// Single field:
form.resetField('email') // revert value + clear error/touched
form.resetField('email', { keepError: true }) // also keepTouched
```

## Schema validation

`schema` accepts a **raw Standard Schema** (zod ≥ 3.24 / valibot ≥ 1 / arktype ≥ 2 / `@pyreon/validate`'s `s`) **directly** — no `zodSchema()` adapter and no `as never` cast:

```ts
import { z } from 'zod'

const form = useForm({
  initialValues: { email: '', age: 0 },
  schema: z.object({ email: z.string().email(), age: z.number().min(13) }),
  onSubmit: async (values) => {
    /* ... */
  },
})
```

It also still accepts a plain `SchemaValidateFn` (`(values) => Partial<Record<key, string>>`) and a `@pyreon/validation` typed adapter (`zodSchema` / `valibotSchema` / `arktypeSchema` — the compile-time-typed form). Per-field validators run first; schema errors merge after.

A **raw ArkType** schema is a special case worth calling out: `type({ ... })` returns a **callable** (`typeof === 'function'`) that also carries `~standard`. `useForm` checks Standard-Schema detection **before** the plain-function fallback, so a raw ArkType schema is recognized as a schema and validated through `~standard` — a hand-written `SchemaValidateFn` (a function _without_ `~standard`) still takes the function path unchanged.

The `~standard` contract + bridge live in `@pyreon/validation`; `@pyreon/form` depends on it and re-exports `FieldError` / `ValidateFn` / `SchemaValidateFn`, so `import { FieldError } from '@pyreon/form'` works without a second import.

### Dot-path leaf fields + nested schema errors

A field key containing a dot (`'address.city'`) declares a **first-class leaf field**, addressable exactly like a top-level one:

```ts
const form = useForm({
  initialValues: { name: '', 'address.city': '', 'address.zip': '' },
  validators: {
    'address.city': (v) => (v ? undefined : 'City is required'),
    'address.zip': (v) => (/^\d{5}$/.test(v) ? undefined : 'Bad zip'),
  },
  onSubmit: (values) => api.save(nestValues(values)), // { name, address: { city, zip } }
})

// h('input', form.register('address.city'))
// form.fields['address.city'].error()   → 'City is required'
// form.errors()                          → { 'address.city': 'City is required' }
```

**Error routing — most-specific field wins:**

- **Leaf routing** — per-field validators, a **flat-keyed schema** (`s.object({ 'address.city': s.string().min(1) })`), OR a **real nested schema** (`z.object({ address: z.object({ city: z.string().min(1) }) })`) all route their error to the exact **leaf** field. A declarative nested schema is fed the **nested** value shape (transiently rebuilt from the flat model), so it validates correctly and its per-leaf-path error auto-splits to the matching leaf field.
- **Ancestor routing** — a nested error with **no** registered leaf field routes to the nearest registered **ancestor** object field (e.g. `initialValues: { address: { city: '' } }` → field `address`, schema `z.object({ address: z.object({ city }) })` → error on `address`).
- **Both registered** (object `address` **and** leaf `address.city`) → the **leaf wins**; the object ancestor no longer double-claims it (dev-warns, since holding "city" in two places is confusing).

Only a **declarative** schema (raw Standard Schema / typed adapter) is fed the nested shape; a plain `SchemaValidateFn` function always receives the flat `TValues` (its type contract). The value model is **flat**: `values()` / `getValues()` / `onSubmit` return the flat dot-path keys (so field-name types stay honest — no type footgun), and `nestValues(form.values())` / `flattenValues(serverData)` convert to and from a nested API payload. A schema error whose key matches **no** field (a shape mismatch, or the path-less `""` whole-form key) marks the form invalid, sets `error`, and dev-warns — never silently dropped. Both the submit and blur paths honor this.

Not yet typed: `values()` / `onSubmit` / `schema` carry the flat dot-path keys, not a nested `NestValues<T>` inference — so a nested declarative schema over a dot-path-leaf form needs an `as never` cast today. That's a tracked follow-up (its type cascade breaks generic wrappers like `@pyreon/feature`).

## Type helpers ("derive, don't annotate twice")

Type-only exports — derive the values/fields shapes from the form you already built:

```ts
import type { FormValues, FieldNames, FieldValue, NestValues } from '@pyreon/form'

type Values = FormValues<typeof form> // works on the form OR its UseFormOptions
type Names = FieldNames<typeof form> // 'email' | 'age' (dot-path leaves stay FLAT)
type Age = FieldValue<typeof form, 'age'> // number — typos are compile errors

// NestValues is the STANDALONE type companion of runtime nestValues():
// the form's value model stays FLAT by design; type YOUR nested API boundary:
const payload = nestValues(form.values()) as NestValues<FormValues<typeof form>>
```

## Devtools

```ts
import { getActiveForms, getFormSnapshot, onFormChange } from '@pyreon/form/devtools'

// Live form instances self-register (dev-only, tree-shakeable). Inspect them:
const stop = onFormChange(() => {
  for (const name of getActiveForms()) console.log(name, getFormSnapshot(name))
})
```

## Gotchas

- **`validateOn` defaults to `'blur'`, not `'change'`** — users aren't scolded mid-keystroke. Pair `'change'` with `debounceMs` for async validators.
- **Async validators are version-tracked** — stale results are discarded if the user types faster than the validator resolves. `form.isValidating` is `true` while any field has a pending async validation; gate the submit button on it.
- **Mutating `initialValues` after creation has no effect** — they're read once at setup. Use `setFieldValue` for programmatic updates.
- **`form.fields[name].value` is `Signal<T>`** — call it: `form.fields.email.value()`. Reading without calling captures the signal reference, not the value.
- **`handleSubmit` calls `preventDefault()`** — wire it as `<form method="post" onSubmit={form.handleSubmit}>` or call with no argument for programmatic submit.
- **`handleSubmit` does not reject when `onSubmit` throws** — the error lands in `form.error()` and the promise resolves, so a `<form onSubmit>` never produces an unhandled rejection. For a programmatic submit that should reject, call `await form.handleSubmit({ rethrow: true })`. Concurrent calls (double Enter) share one in-flight submit; `<Submit>` is disabled while validating as well as submitting.
- **A field that is not on the page can refuse a submit** — then `form.error()` is set and `formMessage(form, failed)` returns `failed`, so the user gets an answer; the console names the field in development. On the page means bound with `register()` / `errorProps()` / `labelProps()`, or its `error` read through `useField()` / `form.fields.x.error`.
- **`schema` runs AFTER per-field `validators`, but field-level errors win** — the schema only fills fields that have no field-level error. A raw Standard Schema needs no `zodSchema()` wrapper or `as never` cast. A dot-path field key (`'address.city'`) is a first-class leaf field — per-field validators + a flat-keyed schema route to the exact leaf; a nested schema over an object field routes to the ancestor; a key matching no field invalidates the form + sets `error` (never silently dropped). `values()`/`onSubmit` keep FLAT dot-path keys — use `nestValues` for a nested payload.
- **File inputs are value-less** — `register(field, { type: 'file' })` omits `value`; its `onInput` writes the `FileList`, so `field.value()` is `FileList | null` (read `files?.[0]`).
- **Dynamic fields need `registerField`** — `@pyreon/form` never auto-registers; add runtime fields with `form.registerField(name, initial?, validator?)` and read them via `getValues()[name]` (they're not in the static `TValues`).
- **`FormProvider` doesn't support nesting** — the inner shadows the outer. For multi-form pages use separate sibling providers.
- **`register()` results are memoized per field+type combo** — calling `register('email')` twice returns the same object.
- **`useFormState(form)` without a selector** re-derives on every state change. Always pass a selector.
- **Don't pass a signal-read into `initialValues`** — `initialValues: { name: user() }` snapshots once. Use `setFieldValue` reactively. Caught by the opt-in lint rule `pyreon/no-signal-in-form-initial-values`.

## Documentation

Full docs: [pyreon.dev/docs/form](https://pyreon.dev/docs/form) (or `docs/src/content/docs/form.md` in this repo).

## Native compiler plugin

`@pyreon/form/native-plugin` owns the native `useForm` and `useFieldArray` lowering. `pyreon-native` discovers its built entry when app source imports `@pyreon/form`. Direct compiler callers install it explicitly:

```ts
import { createCompiler } from '@pyreon/native-compiler'
import formPlugin from '@pyreon/form/native-plugin'

const compiler = createCompiler({ plugins: [formPlugin] })
const result = compiler.transform(source, { target: 'swift' })
```

The current native subset accepts `useForm({ initialValues, validators, schema, onSubmit })` with literal string defaults, single-parameter expression validators, and schema declarations in the same file. It preserves `<Field>` bindings, map/accessor reads, submit callback field reads, and `useForm` result destructuring. `useFieldArray` accepts a literal string array or no initial argument; `<For>` scopes its row accessors and restores the enclosing row when nested.

Context-based `useField()` reads and the rest of the web form API still need native lowerings. This plugin move preserves the existing native capability and emitted output.

## License

MIT

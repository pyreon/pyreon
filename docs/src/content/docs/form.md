---
title: Form
description: Signal-based form state management with validation, field arrays, and input binding.
---

<ProductPitch id="form" />

<LiveDemo id="form" />

`@pyreon/form` provides reactive form handling built on `@pyreon/reactivity` signals. Each field's value, error, touched, and dirty state is a fine-grained signal, so only the parts of your UI that depend on a specific field re-render when it changes. Supports per-field and schema-level validation, async validators, debouncing, cross-field validation, dynamic field arrays, and input binding.

<PackageBadge name="@pyreon/form" href="/docs/form" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/form
```

```bash [bun]
bun add @pyreon/form
```

```bash [pnpm]
pnpm add @pyreon/form
```

```bash [yarn]
yarn add @pyreon/form
```

:::

## Quick Start

A form with labels, error messages, a message for a failed request, and a button that is off while the form is sent:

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

- `initialValues` lists the fields and gives them their types.
- A validator returns the message to show, or `undefined` when the value is fine.
- `register()` connects an input to its field. `labelProps()` and `errorProps()` connect the label and the message, also for screen readers.
- `handleSubmit` checks every field first. If one is not valid, it moves the focus there and does not call `onSubmit`.
- An error thrown in `onSubmit` ends up in `form.error()`. So does a refused field that is not on the page.

Call `useForm` inside a component, so that each visitor and each place on the page gets a form of its own.

An error appears when the user leaves a field, not while they type. Try it:

<Example file="./examples/form/field-validation-error-gating-on-blur" title="Field validation — error gating on blur" />

### Read-only values

A value you can read but not write is a `ReadonlySignal<T>` of `@pyreon/reactivity`: `() => T`. For example, `isValid` and `isDirty` on the form state are `ReadonlySignal<boolean>` -- you read them by calling them (`form.isValid()`), but you cannot write to them directly.

## useForm Options

The `useForm` function accepts a `UseFormOptions<TValues>` object:

### `initialValues` (required)

A plain object defining each field and its initial value. The keys become the field names, and the value types define the TypeScript types for each field.

```ts
const form = useForm({
  initialValues: {
    email: '',
    password: '',
    age: 0,
    remember: false,
    tags: ['default'] as string[],
    address: { city: '', zip: '' },
  },
  onSubmit: async (values) => {
    /* ... */
  },
})
```

### `onSubmit` (required)

Called with the validated form values when `handleSubmit` runs and all validation passes. Can be synchronous or async. If it throws, the error is captured in `error`. With the `issues` option (see "Field issues" below), a thrown or returned value that carries field issues goes to the fields instead.

```ts
const form = useForm({
  initialValues: { email: '', password: '' },
  onSubmit: async (values) => {
    const response = await fetch('/api/login', {
      method: 'POST',
      body: JSON.stringify(values),
    })
    if (!response.ok) {
      throw new Error('Login failed')
    }
  },
})
```

### `validators`

Per-field validator functions. Each validator receives the field's current value and all current form values (for cross-field validation). It can return a `string` error message or `undefined` for valid. Validators can be synchronous or async.

```ts
const form = useForm({
  initialValues: { password: '', confirmPassword: '' },
  validators: {
    password: (value) => {
      if (!value) return 'Required'
      if (value.length < 8) return 'Must be at least 8 characters'
      if (!/[A-Z]/.test(value)) return 'Must contain an uppercase letter'
      return undefined
    },
    confirmPassword: (value, allValues) =>
      value !== allValues.password ? 'Passwords must match' : undefined,
  },
  onSubmit: async (values) => {
    /* ... */
  },
})
```

### `schema`

A schema-level validator that runs after all field-level validators. It receives all form values and returns a partial record of field names to error messages. Useful for cross-field validation logic that does not belong to any single field.

```ts
const form = useForm({
  initialValues: { startDate: '', endDate: '' },
  schema: (values) => {
    const errors: Partial<Record<string, string>> = {}
    if (values.startDate && values.endDate) {
      if (new Date(values.startDate) > new Date(values.endDate)) {
        errors.endDate = 'End date must be after start date'
      }
    }
    return errors
  },
  onSubmit: async (values) => {
    /* ... */
  },
})
```

The schema validator can also be async:

```ts
schema: async (values) => {
  const serverErrors = await validateOnServer(values)
  return serverErrors
},
```

### `validateOn`

Controls when field-level validation runs. Defaults to `'blur'`.

| Value      | Behavior                                                                     |
| ---------- | ---------------------------------------------------------------------------- |
| `'blur'`   | Validate when a field is blurred (via `setTouched()` or `register()` onBlur) |
| `'change'` | Validate on every value change (via an `effect` on the value signal)         |
| `'submit'` | Only validate when `handleSubmit` or `validate()` is called                  |

```ts
// Validate on every keystroke
const form = useForm({
  initialValues: { search: '' },
  validators: {
    search: (v) => (v.length > 100 ? 'Too long' : undefined),
  },
  validateOn: 'change',
  onSubmit: async (values) => {
    /* ... */
  },
})

// Only validate on submit -- no intermediate validation
const form = useForm({
  initialValues: { email: '' },
  validators: {
    email: (v) => (!v ? 'Required' : undefined),
  },
  validateOn: 'submit',
  onSubmit: async (values) => {
    /* ... */
  },
})
```

With `validateOn: 'submit'`, neither blur nor value changes trigger validation. The user sees errors only after attempting to submit:

```ts
form.fields.email.setTouched() // no validation
form.fields.email.setValue('x') // no validation
await form.handleSubmit() // now validates and shows errors
```

### `debounceMs`

Debounce delay in milliseconds for field validators. When set, validation calls are debounced -- rapid changes only trigger one validation after the delay. Useful for async validators like username availability checks.

```ts
const form = useForm({
  initialValues: { username: '' },
  validators: {
    username: async (value) => {
      if (!value) return 'Required'
      const taken = await checkUsernameAvailability(value)
      return taken ? 'Username is already taken' : undefined
    },
  },
  validateOn: 'change',
  debounceMs: 300,
  onSubmit: async (values) => {
    /* ... */
  },
})
```

Important behaviors with `debounceMs`:

- **`validate()` and `handleSubmit()` bypass debounce** and run validators immediately
- **`reset()` clears pending debounce timers**
- Debounce timers are cleaned up on component unmount

### `focusOnError`

On a failed `handleSubmit`, move DOM focus to the first errored field — accessible error recovery (react-hook-form's `shouldFocusError`). Defaults to `true`. Set `false` to opt out.

```ts
const form = useForm({
  initialValues: { email: '', name: '' },
  validators: {
    email: (v) => (v ? undefined : 'Required'),
    name: (v) => (v ? undefined : 'Required'),
  },
  focusOnError: true, // default — set false to disable
  onSubmit: async () => {},
})
```

Only fields bound via `register()` (which have a stable auto-generated `id`) are focusable — a field never passed through `register()` is skipped. Focus lands on the first errored field in declaration order. This is SSR-safe (a no-op on the server). See [`focusFirstError()`](#focusfirsterror) for triggering it from a custom submit flow.

## Binding Inputs with `register()`

The `register()` method returns props for binding an input element to a field. It provides a reactive `value` signal, an `onInput` handler that updates the field value and dirty state, and an `onBlur` handler that marks the field as touched (which triggers blur validation if configured).

### Text Inputs

```tsx
function LoginForm() {
  const form = useForm({
    initialValues: { email: '', password: '' },
    onSubmit: async (values) => {
      /* ... */
    },
  })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <input type="email" placeholder="Email" {...form.register('email')} />
      <input type="password" placeholder="Password" {...form.register('password')} />
      <button type="submit">Log In</button>
    </form>
  )
}
```

### Field names and `method="post"`

A form can be submitted before the page's JavaScript runs. The browser then sends it itself, with every field that has a `name`, and a `<form>` without a `method` sends them in the address: the password too. So `register()` names an input only where the form is sure to post:

- Below `<Form of={form}>`, which renders `<form method="post">`, the input gets its `name`.
- Everywhere else, a plain `<form>` for example, it does not. A field without a `name` is not sent.

When a plain form should post without JavaScript, write both yourself, the `name` after the spread (one before it is overwritten):

```tsx
<form method="post" onSubmit={form.handleSubmit}>
  <input type="email" {...form.register('email')} name="email" />
</form>
```

Something has to receive that post. With `@pyreon/zero`, a page answers a POST only when its route exports an `action` (see [Server Actions](/docs/zero#server-actions)); on any other page, a submit before hydration gets an empty `405` page, and the visitor has to go back and submit again. Give a form that matters a route action, or keep its submit button disabled until the page is hydrated.

### Checkboxes

Pass `{ type: 'checkbox' }` to `register()` to get a `checked` signal that tracks the boolean value. The `onInput` handler reads `e.target.checked` instead of `e.target.value`.

```tsx
<input type="checkbox" {...form.register('remember', { type: 'checkbox' })} />
```

### Number Inputs

Pass `{ type: 'number' }` to `register()` to use `valueAsNumber` on the input event, so the field value stays a `number` rather than a string:

```tsx
<input type="number" {...form.register('age', { type: 'number' })} />
```

A slider works the same way. Write `type="range"` on the `<input>` itself, not in an object that you spread: the compiler reads it there and keeps the value right when `min`, `max` or `step` changes (or call [`trackInputLimits()`](/docs/runtime-dom) once when the app starts).

```tsx
<input type="range" max={max()} {...form.register('volume', { type: 'number' })} />
```

### Keeping what was typed after a failed post

With `@pyreon/zero`, a form post made without JavaScript re-renders the page when it fails. `formEcho(form, submission)` from `@pyreon/form/echo` returns a binder that works like `form.register`; bind every field through it:

```tsx
import { formEcho } from '@pyreon/form/echo'

// export const action = defineAction(handler)
const sub = useSubmission(action) // @pyreon/zero/actions
const form = useForm({ initialValues: { email: '', password: '' }, onSubmit: () => {} })
const echoed = formEcho(form, sub)

<form method="post">
  <input {...echoed('email')} />
  <input type="password" {...echoed('password')} /> {/* comes back empty */}
</form>
```

The binder also writes the field's `name`, so the form needs `method="post"` (`<Form>` writes it): without it the browser puts every named field into the address. Nothing is echoed unless it is bound through the binder; checkboxes and files get their name only. A password never comes back: not from an `<input type="password">`, not from a field bound with `echoed(name, { type: 'password' })`, and not from one whose name reads like a secret (`password`, `token`, `pin`, `cardNumber`, …). Declare the secrets nobody can guess on the action. See [Secrets](/docs/zero#secrets). Any object with `echo(name): string | undefined` works as the source.

### File Inputs

Pass `{ type: 'file' }` to `register()` for a file input. A file input **cannot be value-controlled** — `<input type="file" value=…>` is a no-op the browser rejects for security — so the returned props bag omits `value` (and `checked`). Its `onInput` writes the input's `FileList` (`target.files`) to the field, so `field.value()` is `FileList | null`. When the field is emptied (`reset()`, `setFieldValue(name, null)`, a sign-out), so is the input. Read `files?.[0]` for a single file:

```tsx
const form = useForm({
  initialValues: { avatar: null as FileList | null },
  onSubmit: async (values) => {
    const file = values.avatar?.[0]
    if (file) {
      const body = new FormData()
      body.append('avatar', file)
      await fetch('/api/upload', { method: 'POST', body })
    }
  },
})

// The spread type-checks cleanly — no cast needed:
;<input type="file" {...form.register('avatar', { type: 'file' })} />
```

The file value flows into `values()` / `onSubmit` like any other field. Register a `multiple` input the same way — `field.value()` then carries every selected file, so iterate the `FileList`:

```tsx
<input type="file" multiple {...form.register('docs', { type: 'file' })} />
```

### How register() Works Internally

`register()` returns a `FieldRegisterProps<T>` object:

```ts
interface FieldRegisterProps<T> {
  value: Signal<T> // the field's value signal; also an Accessor<string> when T is unknown
  onInput: (e: Event) => void // updates field value and dirty state
  onBlur: () => void // marks field as touched, triggers blur validation
  checked?: () => boolean // only present for checkbox type
  name: () => string | undefined // the field name below <Form of={form}>, else undefined; see above
}
```

A text-like `register()` hands the value to the DOM as it is and writes the input's string back. A `boolean`, `Date` or array field is a type error on a text input; when the field's type is unknown (`useField('remember')`), development logs a `[Pyreon]` warning when typing replaces such a value with a string, naming the field and the binding to use. To show a converted value (a `Date` in a date input), spread the props and put your own `value` and `onInput` after them.

The returned props are memoized per field+type combination, so calling `register('email')` multiple times returns the same object:

```ts
const first = form.register('email')
const second = form.register('email')
first === second // true
```

## Field State

Each field in `form.fields` has its own reactive state with fine-grained signals.

### Reading Field State

```ts
const { fields } = form

// Signals: a read in the JSX stays up to date
fields.email.value() // current value (e.g., "alice@example.com")
fields.email.error() // validation error or undefined
fields.email.touched() // true after first blur
fields.email.dirty() // true if value differs from initial
```

### Updating Field State

```ts
// Set the field value (marks dirty if different from initial)
fields.email.setValue('new@example.com')

// Mark as touched (triggers blur validation if validateOn is 'blur')
fields.email.setTouched()

// Reset to initial value, clear error/touched/dirty
fields.email.reset()
```

### FieldState Interface

| Property          | Type                          | Description                                      |
| ----------------- | ----------------------------- | ------------------------------------------------ |
| `value`           | `Signal<T>`                   | Current field value                              |
| `error`           | `ReadonlySignal<string \| undefined>` | Validation error message (read-only: write through `setFieldError` / `setErrors`) |
| `touched`         | `Signal<boolean>`             | Whether the field has been blurred at least once |
| `dirty`           | `Signal<boolean>`             | Whether the value differs from its initial value |
| `setValue(value)` | `(value: T) => void`          | Set the field value and update dirty state       |
| `setTouched()`    | `() => void`                  | Mark as touched, trigger blur validation         |
| `reset()`         | `() => void`                  | Reset to initial value, clear all state          |

### Dirty Detection

The `dirty` signal uses structural equality for objects and arrays, so setting a value back to its initial value clears the dirty flag:

```ts
const form = useForm({
  initialValues: { email: 'original', tags: ['a', 'b'] },
  onSubmit: async () => {},
})

form.fields.email.setValue('changed')
form.fields.email.dirty() // true

form.fields.email.setValue('original')
form.fields.email.dirty() // false

form.fields.tags.setValue(['a', 'b', 'c'])
form.fields.tags.dirty() // true

form.fields.tags.setValue(['a', 'b'])
form.fields.tags.dirty() // false
```

Objects are compared by their content, at every depth:

```ts
const form = useForm({
  initialValues: { address: { city: 'NYC', zip: '10001' } },
  onSubmit: async () => {},
})

form.fields.address.setValue({ city: 'NYC', zip: '10001' })
form.fields.address.dirty() // false (same structure)

form.fields.address.setValue({ city: 'LA', zip: '90001' })
form.fields.address.dirty() // true
```

## Validation

### Per-Field Validators

Validators receive the field value and all current form values. They return an error string or `undefined`:

```ts
type ValidateFn<T, TValues> = (
  value: T,
  allValues: TValues,
) => string | undefined | Promise<string | undefined>
```

### Cross-Field Validation

The second argument to validators gives access to all form values, enabling cross-field validation:

```ts
const form = useForm({
  initialValues: { password: '', confirmPassword: '' },
  validators: {
    confirmPassword: (value, allValues) =>
      value !== allValues.password ? 'Passwords must match' : undefined,
  },
  onSubmit: async (values) => {
    /* ... */
  },
})
```

### Schema Validation

The `schema` validator runs after all field-level validators. It accepts three shapes:

1. A plain `SchemaValidateFn` — a function that receives all values and returns a partial error record.
2. A **raw Standard Schema** — a zod / valibot / arktype / `@pyreon/validate` `s` schema passed directly (see below).
3. A `@pyreon/validation` typed adapter (`zodSchema` / `valibotSchema` / `arktypeSchema`) — for compile-time field-name typing.

```ts
type SchemaValidateFn<TValues> = (
  values: TValues,
) =>
  | Partial<Record<keyof TValues, string | undefined>>
  | Promise<Partial<Record<keyof TValues, string | undefined>>>
```

If both field validators and schema validator report errors for the same field, the field-level error takes precedence.

### Raw Standard Schema

`schema` accepts a raw [Standard Schema](https://standardschema.dev) — zod (≥ 3.24), valibot (≥ 1), arktype (≥ 2), or `@pyreon/validate`'s `s` — **directly**, with no `zodSchema()` adapter and no `as never` cast:

```ts
import { z } from 'zod'

const form = useForm({
  initialValues: { email: '', age: 0 },
  // No wrapper, no cast — the raw schema is accepted:
  schema: z.object({
    email: z.string().email(),
    age: z.number().min(13),
  }),
  onSubmit: async (values) => {
    /* runs only when the schema passes */
  },
})
```

The `~standard` contract and the schema-to-validator bridge live in `@pyreon/validation` (the universal, stack-wide validation gate); `@pyreon/form` depends on it and re-exports `FieldError` / `ValidateFn` / `SchemaValidateFn`, so `import { FieldError } from '@pyreon/form'` still works. Reach for a typed adapter (`zodSchema(...)`) instead of the raw schema when you want the schema's field names checked against `TValues` at compile time.

### Dot-Path Leaf Fields

A field key containing a dot (`'address.city'`) declares a **first-class leaf field**, addressable exactly like a top-level one — `register('address.city')`, `useField('address.city')`, `setFieldValue('address.city', …)`, `validators: { 'address.city': … }`, and `errors()['address.city']` all route to it:

```ts
import { useForm, nestValues } from '@pyreon/form'

const form = useForm({
  initialValues: { name: '', 'address.city': '', 'address.zip': '' },
  validators: {
    'address.city': (v) => (v ? undefined : 'City is required'),
    'address.zip': (v) => (/^\d{5}$/.test(v) ? undefined : 'Bad zip'),
  },
  onSubmit: (values) => api.save(nestValues(values)),
})

// h('input', form.register('address.city'))
form.fields['address.city'].error() // 'City is required'
form.errors() // { 'address.city': 'City is required', 'address.zip': 'Bad zip' }
```

The value model is **flat** — `values()` / `getValues()` / `onSubmit` return the flat dot-path keys (`{ name, 'address.city', 'address.zip' }`), so field-name types stay honest. Convert to and from a nested API payload with `nestValues` / `flattenValues`:

```ts
nestValues(form.values()) // { name, address: { city, zip } }
form.reset(flattenValues(serverData)) // nested server payload → flat baseline
```

<Example file="./examples/form/dot-path-leaf-fields" title="Dot-path leaf fields — per-leaf validation + nested submit payload" />

### Schema-Error Routing (leaf vs ancestor)

There are three routing modes, depending on how you declare the field and the schema:

- **Leaf routing** — per-field validators (above), or a **flat-keyed schema**, route to the exact **leaf**:

  ```ts
  useForm({
    initialValues: { 'address.city': '' },
    schema: s.object({ 'address.city': s.string().min(1) }), // flat keys
    onSubmit: () => {},
  })
  // → error surfaces on fields['address.city']
  ```

- **Ancestor routing** — a **nested schema** over a single object-valued field routes its dot-path error to the **ancestor** object field:

  ```ts
  const form = useForm({
    initialValues: { address: { city: '' } }, // object field `address`
    schema: z.object({ address: z.object({ city: z.string().min(1) }) }),
    onSubmit: async () => {},
  })
  await form.validate() // false
  form.errors() // { address: 'City is required' } — on the ancestor field
  ```

- **Nested schema over leaf fields** — a nested **declarative** schema (a raw Standard Schema such as `s` / zod / valibot, or a `@pyreon/validation` adapter; never a plain function) over a form with dot-path leaf fields is fed the **nested** value shape, rebuilt from the flat values, and each per-leaf error is split onto its leaf field:

  ```ts
  const form = useForm<{ name: string; 'address.city': string; 'address.zip': string }>({
    initialValues: { name: 'x', 'address.city': '', 'address.zip': '10001' },
    // Authored against the nested shape, typed against the flat one: the cast is needed
    // until deep-path inference lands.
    schema: s.object({
      name: s.string(),
      address: s.object({ city: s.string().min(1), zip: s.string() }),
    }) as never,
    onSubmit: async () => {},
  })
  await form.validate() // false
  form.errors()['address.city'] // the city error, on the leaf field
  ```

  A nested error with no matching leaf field goes to the nearest ancestor object field instead.

A schema error whose key matches **no** field (a real shape mismatch, or the path-less whole-form `""` key) marks the form invalid, sets `error`, and logs a dev warning — rather than being silently dropped (which previously let `onSubmit` fire with data the schema had rejected). For the whole-form key, `formMessage(form, failed)` from `@pyreon/form/issues` shows the rule's own text ("Passwords must match"). Both the submit path and the blur path honor this.

A **field that is not on the page** has no place for its error either. When it refuses a submit, the form sets `error`, and `formMessage(form, failed)` returns your `failed` text, so the visitor gets an answer. In development the console names the field. A field is on the page when you bind it with `register()`, `errorProps()` or `labelProps()`, or read its error through `useField()` or `form.fields.<name>.error`. A form that binds none of its fields this way is left alone.

:::note
Declaring **both** an object field `address` **and** a leaf `address.city` dev-warns — a schema error keyed `address.city` would surface on both. Pick one style per branch. Not yet typed: `values()` / `onSubmit` carry the flat dot-path keys (not a nested `NestValues<T>` inference), and a nested schema over leaf fields needs the `as never` cast shown above. At run time its errors are split onto the leaf fields.
:::

### Async Validators

Both field-level and schema-level validators can be async:

```ts
const form = useForm({
  initialValues: { username: '' },
  validators: {
    username: async (value) => {
      if (!value) return 'Required'
      // Simulate API call
      await new Promise((r) => setTimeout(r, 500))
      const available = await checkUsername(value)
      return available ? undefined : 'Username is taken'
    },
  },
  onSubmit: async (values) => {
    /* ... */
  },
})
```

Async validators use version tracking to discard stale results. If the value changes while an async validator is running, the result of the stale validation is ignored.

### Validation with Zod, Valibot or ArkType

Pass the schema as it is:

```tsx
import { useForm } from '@pyreon/form'
import { z } from 'zod'

const account = z.object({
  email: z.string().trim().email('Enter your email address'),
  password: z.string().min(8, 'Use at least 8 characters'),
})

function SignUp() {
  const form = useForm({
    initialValues: { email: '', password: '' },
    schema: account,
    onSubmit: (values) => createAccount(account.parse(values)),
  })

  // …
}
```

Each message goes to the field that it belongs to. Valibot, ArkType and Pyreon's own [`s`](/docs/validate) work the same way.

The schema checks the values and does not change them. `onSubmit` receives what the user typed, so call `account.parse(values)` when the schema trims or converts something, as above.

### Validation Timing Examples

**Blur validation (default)** -- errors appear after the user leaves a field:

```ts
const form = useForm({
  initialValues: { email: '' },
  validators: {
    email: (v) => (!v.includes('@') ? 'Invalid email' : undefined),
  },
  validateOn: 'blur', // default
  onSubmit: async () => {},
})

// User types in the email field...
// No validation runs yet

// User tabs away from the field (triggers blur):
form.fields.email.setTouched()
// Validator runs, error appears if invalid
```

**Change validation** -- errors appear immediately as the user types:

```ts
const form = useForm({
  initialValues: { search: '' },
  validators: {
    search: (v) => (v.length > 100 ? 'Query too long' : undefined),
  },
  validateOn: 'change',
  onSubmit: async () => {},
})

// Every setValue or typed character triggers validation
```

**Submit-only validation** -- cleanest UX for simple forms:

```ts
const form = useForm({
  initialValues: { email: '', password: '' },
  validators: {
    email: (v) => (!v ? 'Required' : undefined),
    password: (v) => (v.length < 8 ? 'Too short' : undefined),
  },
  validateOn: 'submit',
  onSubmit: async () => {},
})

// No validation on blur or change
// Errors only appear after form.handleSubmit()
```

<Example file="./examples/form/disabled-read-only-fields" title="Disabled & read-only fields" />

## Form-Level State

| Property       | Type                | Description                                                              |
| -------------- | ------------------- | ------------------------------------------------------------------------ |
| `pending` | `Signal<boolean>`   | `true` while `onSubmit` is running                                       |
| `isValidating` | `Signal<boolean>`   | `true` while async validation is running                                 |
| `isValid`      | `ReadonlySignal<boolean>` | `true` when no field has an error (computed -- read-only)                |
| `isDirty`      | `ReadonlySignal<boolean>` | `true` when any field value differs from initial (computed -- read-only) |
| `submitCount`  | `Signal<number>`    | Number of times submit has been attempted                                |
| `error`  | `Signal<unknown>`   | Error thrown by `onSubmit`, if any                                       |

### Tracking Submit State

```tsx
function SubmitButton() {
  return (
    <button type="submit" disabled={form.pending() || !form.isValid()}>
      {form.pending() ? 'Submitting...' : 'Submit'}
    </button>
  )
}
```

Two more submit-lifecycle signals (react-hook-form parity):

- **`form.isSubmitted()`** — `ReadonlySignal<boolean>`, true once the form has been submitted at least once (`submitCount > 0`). Reset by `reset()`.
- **`form.isSubmitSuccessful()`** — `Signal<boolean>`, true only after the **most recent** submit's `onSubmit` ran without a validation failure or a thrown error. Set `false` at the start of every submit attempt and on `reset()`. Use it to show a "Saved ✓" confirmation.

```tsx
import { Show } from '@pyreon/core'

function Status() {
  return (
    <Show when={form.isSubmitSuccessful}>
      <p class="ok">Saved ✓</p>
    </Show>
  )
}
```

### Tracking Validation State

```tsx
import { Show } from '@pyreon/core'

function ValidatingIndicator() {
  return (
    <Show when={form.isValidating}>
      <span class="spinner">Validating...</span>
    </Show>
  )
}
```

### Submit Error Handling

```tsx
import { formMessage } from '@pyreon/form/issues'

<p role="alert">{() => formMessage(form, 'Could not save. Please try again.')}</p>
```

One line for both cases: what the server says about the input as a whole ("Wrong email or password"), or your text when the submit itself broke (offline, a 500, a throw) or a field that is not on the page refused it. See [Field issues](#field-issues-pyreonformissues).

## Form Methods

### `handleSubmit(event?)`

The primary submit handler. When called:

1. Calls `preventDefault()` on the event (if provided)
2. Clears `error`
3. Increments `submitCount`
4. Marks all fields as touched
5. Runs validation on all fields (field-level then schema-level)
6. If all valid, sets `pending` to `true` and calls `onSubmit`
7. With the `issues` option, a thrown or returned failed answer with field issues goes to the fields; a returned failure without readable issues counts as thrown
8. If `onSubmit` throws anything else, stores the error in `error`. `handleSubmit({ rethrow: true })` also throws it again

`form.reset()` ends a running submit for the form: what it still finds out is not shown (a failure is logged in development), and the next submit starts its own. To empty the form after saving, call `reset()` once the save has succeeded, not before.

```tsx
// As the handler of the form
<form method="post" onSubmit={form.handleSubmit}>…</form>

// Or from your own code
<button type="button" onClick={() => form.handleSubmit()}>Save</button>
```

### `validate()`

Manually validate all fields. Returns `Promise<boolean>` indicating validity. Bypasses debounce and runs validators immediately. Does not call `onSubmit` or mark fields as touched.

```ts
const isValid = await form.validate()
if (isValid) {
  // Proceed with something
}
```

It starts over: earlier field errors, `error` and the text of `formMessage` are cleared first.

### `reset(values?, options?)`

Reset the entire form. With no arguments:

- Restores all fields to their current baseline (the initial values, or the values from the most recent `reset(values)` / `setInitialValues`)
- Clears all errors, touched, and dirty states
- Resets `submitCount` to 0
- Clears `error`
- Cancels any pending debounce timers

```ts
form.reset()
```

**Reset to a new baseline.** Pass `values` to reset _to_ new values — the named fields become the new baseline (so they read as clean / not dirty), while any field NOT named reverts to its own current baseline. The re-base is **durable** (react-hook-form `defaultValues`-replacement parity): the dirty compare, `resetField()`, and any later plain `reset()` all follow the new baseline — after `reset({ name: 'saved' })`, typing away and back to `'saved'` reads clean again. This is the idiomatic "reset the form to the freshly-saved server response" flow:

```ts
async function save() {
  const saved = await api.save(form.values())
  form.reset(saved) // e.g. { name: 'Ada', email: 'ada@example.com' }
  form.isDirty() // false — `saved` is the new clean baseline
}

// Partial — only the named fields change baseline; the rest revert to theirs:
form.reset({ name: 'Ada' })
```

**Preserve state across the reset.** The second `options` argument keeps selected slices of state instead of wiping them (react-hook-form parity):

```ts
form.reset(undefined, {
  keepErrors: true, // leave field errors in place
  keepTouched: true, // leave touched flags in place
  keepDirty: true, // leave dirty flags in place
  keepSubmitCount: true, // don't reset submitCount to 0
})
```

### `values()`

Get all current form values as a plain object:

```ts
const currentValues = form.values()
// { email: "alice@example.com", password: "secret123" }
```

### `errors()`

Get what is wrong with the **fields**, by name. Only fields with errors are included. The result is always an object, so to ask whether there is any, read `form.isValid()`; `if (form.errors())` is always true. What the **submit** failed with is [`form.error()`](#submit-error-handling):

```ts
const currentErrors = form.errors()
// { email: "Required" }
// (password has no error, so it's not in the object)
```

### `setFieldValue(field, value)`

Programmatically set a single field's value. Marks the field as dirty if the new value differs from the initial value:

```ts
form.setFieldValue('email', 'user@example.com')
```

If the field does not exist, this is a no-op.

### `setFieldError(field, error)`

Programmatically set a single field's error. Useful for server-side validation errors:

```ts
// Set an error
form.setFieldError('email', 'This email is already registered')

// Clear an error
form.setFieldError('email', undefined)
```

### `setErrors(errors)`

Set multiple field errors at once:

```ts
// From a server response
const response = await fetch('/api/register', {
  /* ... */
})
if (!response.ok) {
  const { errors } = await response.json()
  form.setErrors(errors)
  // e.g., { email: "Already registered", username: "Taken" }
}
```

### `clearErrors()`

Clear all field errors at once:

```ts
form.clearErrors()
// All fields now have error = undefined
// form.isValid() returns true
```


### Field issues (`@pyreon/form/issues`)

`FieldIssue`s (the one issue shape of `@pyreon/validation`: `{ path, message, code?, key?, params? }`) are routed by the `@pyreon/form/issues` subpath. It is outside the main entry, so a form that never uses it pays no bytes for it.

`setIssues(form, issues, options?)` puts each issue on the field its `path` names — the leaf field, or the nearest ancestor object field — and the first issue per path wins. It REPLACES every field's error. An issue whose path matches no field (including the whole-form `""` path) becomes the text of `formMessage(form, failed)`. Focus then moves to the first errored field (`focus: false` turns that off).

```ts
import { fieldIssues, formMessage, setIssues } from '@pyreon/form/issues'

setIssues(form, [
  { path: 'email', message: 'Already registered', code: 'taken' },
  { path: '', message: 'Try again later' }, // → formMessage(form, …)
])
```

`formatIssue` maps each issue to its displayed text, for example through i18n by `key` and `params`.

Show the message of the whole form with one line:

```tsx
<p role="alert">{() => formMessage(form, 'Could not save. Please try again.')}</p>
```

`formMessage(form, failed)` returns what the server, or a rule of the form's own schema without a path, says about the input as a whole ("Wrong email or password", "Passwords must match"), else `failed` when the submit itself broke (offline, a 500) or the schema refused a field that is not on the page, else `undefined`. What the server says about such a field is a message for the form, too. `failed` is required, so a form never fails silently. It is a text, or a function of the error: `(error) => (isOffline(error) ? t('offline') : t('failed'))`. Read `form.error()` yourself only to log or inspect the error; do not show its message, it can hold internals. `formMessage` is reactive and is cleared by the next submit.

You rarely call `setIssues` yourself. Pass `issues: fieldIssues()` to `useForm` and what `onSubmit` throws or returns is routed for you; the submit then fails without an `error`:

```ts
const form = useForm({
  initialValues: { email: '', name: '' },
  issues: fieldIssues({ formatIssue: (issue) => (issue.key ? t(issue.key, issue.params) : issue.message) }),
  // A 400 / 422 with a `{ issues }` body throws an http ClientError, which carries
  // them once the app called carryFieldIssues() from @pyreon/http/schema.
  onSubmit: (values) => api.post('/register', { json: values }).json(),
})
```

Thrown or returned, a value counts only when it is a failed answer with field issues, that is, when it says so itself through the `Symbol.for('pyreon.fieldIssues')` protocol: an `@pyreon/http` `ClientError` for a 400 / 422 `{ issues }` body (once the app called `carryFieldIssues()` from `@pyreon/http/schema`), zero's `fail(422, …)` result. A plain `{ issues }` object is data, and a thrown `@pyreon/validate` `ValidationError` or zod error is an `error` (it may come from parsing a RESPONSE, which is not the user's input); convert one on purpose with `setIssues(form, toFieldIssues(err.issues))`. A failed answer whose issues cannot be read (`fail(409, { error })`, an empty list, one over the bounds of `fieldIssuesOf`) is an `error` too, returned or thrown, so `formMessage` shows your text for it.

An error set this way (`setIssues`, `setFieldError`, `setErrors`) is about the value the field had. It stays when the visitor leaves the field, and goes when the value changes, on the next submit (or `validate()` / `trigger()`), and on a reset.

### `resetField(field, options?)`

Reset a single field to its initial value without affecting other fields:

```ts
form.fields.email.setValue('changed')
form.fields.password.setValue('changed')

form.resetField('email')
// email is reset: value='', dirty=false, touched=false, error=undefined
// password is unchanged: value='changed', dirty=true
```

Pass `options` to keep the field's error or touched state across the reset:

```ts
form.resetField('email', { keepError: true }) // value reverts, error stays
form.resetField('email', { keepTouched: true }) // value reverts, touched stays
```

### `trigger(field?)`

Validate on demand — a single field, a subset, or (with no argument) the whole
form. Runs validators **immediately**, bypassing `debounceMs`, and returns
whether the validated set is valid. Equivalent to react-hook-form's `trigger`.

```ts
// Validate one field (e.g. a "check availability" button next to it):
const usernameOk = await form.trigger('username')

// Validate a step's fields before advancing a wizard:
const step1Ok = await form.trigger(['email', 'password'])
if (step1Ok) goToStep(2)

// No argument → whole form (same as validate()):
const ok = await form.trigger()
```

### `getValues(field?)`

Read a single field's value, or all values:

```ts
form.getValues('email') // → 'ada@example.com'
form.getValues()        // → { email: 'ada@example.com', password: '…' } (same as values())
```

### `dirtyFields()` / `touchedFields()`

The changed / visited fields as a record — only the dirty (or touched) fields
are present. Reactive: reads each field's signal, so calling inside a reactive
scope tracks the set.

```ts
form.setFieldValue('email', 'x')
form.fields.password.setTouched()
form.dirtyFields()   // → { email: true }
form.touchedFields() // → { password: true }
```

### `getFieldState(field)`

A field's live `FieldState` signals — the same object as `form.fields[field]`,
as a typed method (react-hook-form parity). Returns `undefined` for a name
matching no field, so it doubles as an existence probe for dynamic
(`registerField`-added) fields:

```ts
const email = form.getFieldState('email')
email?.value() // reactive read
email?.setValue('new@example.com')

if (!form.getFieldState('extra')) form.registerField('extra', '')
```

### `focusFirstError()`

Move DOM focus to the first field (in declaration order) that currently has an error AND was bound via `register()`. `handleSubmit` calls this automatically on a failed submit unless [`focusOnError: false`](#focusonerror); it's also exposed for custom submit flows:

```ts
async function submitStep() {
  if (!(await form.validate())) {
    form.focusFirstError() // focus the first invalid input
    return
  }
  // ...proceed
}
```

No-op on the server, or when no errored-and-registered field exists.

### `registerField(name, initialValue?, validator?)`

Add a field to the form at runtime — for data-driven forms (a server-defined schema, an "add another section" button). The new field is fully first-class: it reaches `values()` / `getValues()` / `onSubmit` and participates in validity.

```ts
const form = useForm<Record<string, unknown>>({
  initialValues: { name: '' },
  onSubmit: async (values) => {
    /* values includes any dynamically-registered fields */
  },
})

// Add a field with an initial value and an optional validator:
form.registerField('phone', '', (v) => (v ? undefined : 'Required'))

form.setFieldValue('phone', '555-0100')
form.getValues() // { name: '', phone: '555-0100' }
```

`registerField` is **idempotent** — re-registering an existing field keeps its current value and only refreshes the validator (it never clobbers user input). This is the only way to add a field after creation; `@pyreon/form` never lazily auto-registers a field, because that would silently drop data. Dynamic fields are runtime-typed (they are not part of the static `TValues`), so read them via `getValues()[name]` or `form.fields[name]` rather than a statically-typed accessor.

### `unregisterField(name)`

Remove a field registered at runtime, cleaning up its value, validator, and — importantly — its contribution to `isValid()` and `isDirty()`:

```ts
form.registerField('phone', '', () => 'Required')
await form.validate()
form.isValid() // false — phone is required and empty

form.unregisterField('phone')
form.isValid() // true — phone's error contribution is removed cleanly
form.getValues() // { name: '' } — phone is gone
```

Unregistering an unknown field is a no-op.

## Field Arrays

Use `useFieldArray` to manage dynamic lists of form fields with stable keys for efficient keyed rendering.

### Basic Usage

```ts
import { useFieldArray } from '@pyreon/form'

const tags = useFieldArray<string>(['typescript', 'pyreon'])

tags.append('signals') // add to end
tags.prepend('reactive') // add to start
tags.insert(1, 'fast') // insert at index
tags.remove(0) // remove at index
tags.update(0, 'updated') // update value at index
tags.move(0, 2) // move item from index 0 to index 2
tags.swap(0, 1) // swap items at indices 0 and 1
tags.replace(['new', 'list']) // replace all items

tags.values() // ['new', 'list']
tags.length() // 2
```

### Stable Keys

Each item in the field array has a stable numeric `key` for efficient keyed rendering. Keys persist through operations like append, remove, and reorder -- they are never reused.

```ts
const arr = useFieldArray(['a', 'b'])
const keys1 = arr.items().map((i) => i.key) // [0, 1]

arr.append('c')
const keys2 = arr.items().map((i) => i.key) // [0, 1, 2]
// First two keys are preserved

arr.remove(1)
const keys3 = arr.items().map((i) => i.key) // [0, 2]
// Original keys are maintained
```

### Reactive Item Values

Each item's `value` is a reactive signal. You can read it reactively or update it directly:

```ts
const item = arr.items()[0]
item.value() // read the value reactively
item.value.set('new') // update the value directly
```

### Field Array in a Component

```tsx
import { For } from '@pyreon/core'
import { useFieldArray } from '@pyreon/form'

function TagEditor() {
  const tags = useFieldArray<string>([''])

  return (
    <div>
      <For each={tags.items} by={(item) => item.key}>
        {(item) => (
          <div class="tag-row">
            <input value={item.value()} onInput={(e) => item.value.set(e.currentTarget.value)} />
            <button onClick={() => tags.remove(tags.items().indexOf(item))}>Remove</button>
          </div>
        )}
      </For>
      <button onClick={() => tags.append('')}>Add Tag</button>
      <p>Tags: {tags.values().join(', ')}</p>
    </div>
  )
}
```

### Complex Field Array Items

Field arrays work with any type, including objects:

```tsx
interface Experience {
  company: string
  title: string
  startYear: number
}

const experiences = useFieldArray<Experience>([{ company: '', title: '', startYear: 2020 }])

// Add a new experience entry
experiences.append({ company: '', title: '', startYear: 2024 })

// Update a specific field within an item
const current = experiences.items()[0].value()
experiences.update(0, { ...current, company: 'Acme Inc' })
```

### Reordering

```ts
const items = useFieldArray(['first', 'second', 'third'])

// Move "first" to the end
items.move(0, 2)
items.values() // ['second', 'third', 'first']

// Swap first and last
items.swap(0, 2)
items.values() // ['first', 'third', 'second']
```

Operations on invalid indices are no-ops -- they do not throw.

### UseFieldArrayResult

| Property / Method      | Type                                 | Description                             |
| ---------------------- | ------------------------------------ | --------------------------------------- |
| `items`                | `Signal<FieldArrayItem<T>[]>`        | Reactive list of items with stable keys |
| `length`               | `Computed<number>`                   | Number of items                         |
| `append(value)`        | `(value: T) => void`                 | Add item to the end                     |
| `prepend(value)`       | `(value: T) => void`                 | Add item to the start                   |
| `insert(index, value)` | `(index: number, value: T) => void`  | Insert at index                         |
| `remove(index)`        | `(index: number) => void`            | Remove at index                         |
| `update(index, value)` | `(index: number, value: T) => void`  | Update item value at index              |
| `move(from, to)`       | `(from: number, to: number) => void` | Move item between indices               |
| `swap(a, b)`           | `(a: number, b: number) => void`     | Swap two items                          |
| `replace(values)`      | `(values: T[]) => void`              | Replace all items                       |
| `values()`             | `() => T[]`                          | Get all values as a plain array         |

### FieldArrayItem

```ts
interface FieldArrayItem<T> {
  key: number // Stable key for keyed rendering
  value: Signal<T> // Reactive value signal
}
```

## useField

`useField` extracts a single field's state from a form, providing a focused API for building isolated field components.

```tsx
import { useField } from '@pyreon/form'

function EmailField(props: { form: FormState<{ email: string }> }) {
  const field = useField(props.form, 'email')
  return (
    <>
      <input {...field.register()} />
      {field.showError() && <span class="error">{field.error()}</span>}
    </>
  )
}
```

**Returns `UseFieldResult<T>`:**

| Property     | Type                            | Description                                        |
| ------------ | ------------------------------- | -------------------------------------------------- |
| `value`      | `Signal<T>`                     | Current field value                                |
| `error`      | `ReadonlySignal<FieldError>` | Field error message (read-only)                    |
| `touched`    | `Signal<boolean>`               | Whether the field has been touched                 |
| `dirty`      | `Signal<boolean>`               | Whether the value differs from initial             |
| `setValue`   | `(value: T) => void`            | Set the field value                                |
| `setTouched` | `() => void`                    | Mark the field as touched                          |
| `reset`      | `() => void`                    | Reset to initial value                             |
| `register`   | `(opts?) => FieldRegisterProps` | Register props for input binding                   |
| `hasError`   | `Computed<boolean>`             | Whether the field has an error                     |
| `showError`  | `Computed<boolean>`             | Whether to display the error (touched + has error) |

## useWatch

`useWatch` lets you watch field values reactively without accessing the full form state.

```tsx
import { useWatch } from '@pyreon/form'

// Watch a single field
const email = useWatch(form, 'email')
email() // current email value

// Watch multiple fields
const [first, last] = useWatch(form, ['firstName', 'lastName'])

// Watch all fields
const all = useWatch(form)
all() // { email: '...', password: '...' }
```

## useFormState

`useFormState` subscribes to form-level state, optionally with a selector for fine-grained reactivity.

```tsx
import { useFormState } from '@pyreon/form'

// Full state
const state = useFormState(form)
state() // { pending, isValid, isDirty, errors, touchedFields, dirtyFields, submitCount, error }

// With selector for fine-grained reactivity
const canSubmit = useFormState(form, (s) => s.isValid && !s.pending)
```

### Granular selectors — O(1) `isValid` / `isDirty`

The selector is **load-bearing** on a large form. Without a selector, `useFormState(form)` returns a snapshot whose construction iterates every field — fine for a 30-field form, painful at 10k. With a selector:

- `s.isValid` and `s.isDirty` are O(1) reads of `_invalidCount` / `_dirtyCount` signals (updated incrementally via per-field `signal.subscribe` listeners).
- `s.errors` / `s.touchedFields` / `s.dirtyFields` are atomic computeds (one per form), only materialized when the selector reads them.
- A selector that returns `s.isValid && !s.pending` subscribes to ~3 signals total — independent of field count.

Real-world impact on a 10k-field form:

| Journey | `form.formStateScan.fieldsRead` |
| --- | --- |
| `formStateRead-10k` (no selector) | 10000 |
| `formStateReadSelector-10k` (returns `s.isValid`) | **0** |

Use selectors aggressively — submit-button gates, dirty indicators, validation badges all want narrow subscriptions. The atomic computeds are shared across all `useFormState()` calls on the same form via a per-form `WeakMap` cache. Reference: PR #483.

**`FormStateSummary` shape:**

| Property        | Type                                  | Description                         |
| --------------- | ------------------------------------- | ----------------------------------- |
| `pending`  | `boolean`                             | Whether the form is submitting      |
| `isValidating`  | `boolean`                             | Whether async validation is running |
| `isValid`       | `boolean`                             | Whether all fields are valid        |
| `isDirty`       | `boolean`                             | Whether any field is dirty          |
| `submitCount`   | `number`                              | Number of submit attempts           |
| `error`   | `unknown`                             | Last submit error                   |
| `touchedFields` | `Partial<Record<K, boolean>>`         | Map of touched fields               |
| `dirtyFields`   | `Partial<Record<K, boolean>>`         | Map of dirty fields                 |
| `errors`        | `Partial<Record<K, FieldError>>` | Map of field errors                 |

## FormProvider + useFormContext

`FormProvider` and `useFormContext` enable context-based form access, eliminating the need to pass the form object through props.

```tsx
import { FormProvider, useFormContext, useForm } from '@pyreon/form'

// Parent component
function SignupPage() {
  const form = useForm({
    initialValues: { email: '', password: '' },
    onSubmit: async (values) => {
      /* ... */
    },
  })
  return (
    <FormProvider form={form}>
      <EmailField />
      <PasswordField />
      <SubmitButton />
    </FormProvider>
  )
}

// Child components — no prop drilling
function EmailField() {
  const form = useFormContext<{ email: string; password: string }>()
  return <input {...form.register('email')} />
}

function SubmitButton() {
  const form = useFormContext()
  return (
    <button type="submit" disabled={form.pending() || !form.isValid()}>
      Submit
    </button>
  )
}
```

`FormProvider` accepts `{ form, children }` props. `useFormContext()` throws if called outside a `FormProvider`.

## Real-World Examples

### Login Form

```tsx
import { useForm } from '@pyreon/form'
import { formMessage } from '@pyreon/form/issues'

function LoginForm() {
  const form = useForm({
    initialValues: { email: '', password: '', remember: false },
    validators: {
      email: (v) => {
        if (!v) return 'Email is required'
        if (!v.includes('@')) return 'Invalid email address'
        return undefined
      },
      password: (v) => (!v ? 'Password is required' : undefined),
    },
    onSubmit: async (values) => {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || 'Login failed')
      }
    },
  })

  return (
    <form method="post" onSubmit={form.handleSubmit} class="login-form">
      <div class="field">
        <label {...form.labelProps('email')}>Email</label>
        <input type="email" {...form.register('email')} />
        <span class="error" {...form.errorProps('email')}>
          {form.fields.email.touched() ? form.fields.email.error() : ''}
        </span>
      </div>

      <div class="field">
        <label {...form.labelProps('password')}>Password</label>
        <input type="password" {...form.register('password')} />
        <span class="error" {...form.errorProps('password')}>
          {form.fields.password.touched() ? form.fields.password.error() : ''}
        </span>
      </div>

      <label class="checkbox-label">
        <input type="checkbox" {...form.register('remember', { type: 'checkbox' })} />
        Remember me
      </label>

      <p role="alert">{() => formMessage(form, 'Could not log in. Please try again.')}</p>

      <button type="submit" disabled={form.pending()}>
        {form.pending() ? 'Logging in...' : 'Log In'}
      </button>
    </form>
  )
}
```

Do not give a registered field an `id` of your own (`<input id="email" {...form.register('email')} />`). `register()` returns the field's `id`, the one `labelProps()` and focus-on-error use, so in either order something misses the field: with the spread last, a hand-written `<label for="email">` points at nothing and no longer focuses the field; with your `id` last, `labelProps().for` points at nothing and a failed submit cannot focus the field. (The error's `aria-describedby` names the error element, so it is unaffected.) Label the field with `labelProps()` as above. The MCP `validate` tool reports it as `register-spread-with-id`, and `@pyreon/lint` as `pyreon/no-id-with-register-spread` (in `recommended`). Both also report a `name` written before the spread, which is lost. Bindings are matched by name in the whole file: where one component's `form` is Pyreon's and another's is react-hook-form's, the second is reported too.

### Registration Form with Async Validation

```tsx
function RegistrationForm() {
  const form = useForm({
    initialValues: {
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
    validators: {
      username: async (value) => {
        if (!value) return 'Required'
        if (value.length < 3) return 'Must be at least 3 characters'
        const res = await fetch(`/api/check-username?q=${value}`)
        const { available } = await res.json()
        return available ? undefined : 'Username is taken'
      },
      email: (value) => {
        if (!value) return 'Required'
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Invalid email'
        return undefined
      },
      password: (value) => {
        if (!value) return 'Required'
        if (value.length < 8) return 'Must be at least 8 characters'
        return undefined
      },
      confirmPassword: (value, all) =>
        value !== all.password ? 'Passwords must match' : undefined,
    },
    validateOn: 'blur',
    debounceMs: 500, // debounce the async username check
    onSubmit: async (values) => {
      await fetch('/api/register', {
        method: 'POST',
        body: JSON.stringify(values),
      })
    },
  })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <div class="field">
        <input placeholder="Username" {...form.register('username')} />
        {form.fields.username.error() && <span class="error">{form.fields.username.error()}</span>}
      </div>

      <div class="field">
        <input type="email" placeholder="Email" {...form.register('email')} />
        {form.fields.email.error() && <span class="error">{form.fields.email.error()}</span>}
      </div>

      <div class="field">
        <input type="password" placeholder="Password" {...form.register('password')} />
        {form.fields.password.error() && <span class="error">{form.fields.password.error()}</span>}
      </div>

      <div class="field">
        <input
          type="password"
          placeholder="Confirm Password"
          {...form.register('confirmPassword')}
        />
        {form.fields.confirmPassword.error() && (
          <span class="error">{form.fields.confirmPassword.error()}</span>
        )}
      </div>

      <button type="submit" disabled={form.pending() || form.isValidating()}>
        {form.pending() ? 'Creating account...' : 'Register'}
      </button>
    </form>
  )
}
```

### Dynamic Survey Form

```tsx
import { For } from '@pyreon/core'
import { useFieldArray, useForm } from '@pyreon/form'

interface Question {
  text: string
  answer: string
}

function SurveyForm() {
  const questions = useFieldArray<Question>([{ text: '', answer: '' }])

  const form = useForm({
    initialValues: { title: '', description: '' },
    validators: {
      title: (v) => (!v ? 'Survey title is required' : undefined),
    },
    onSubmit: async (values) => {
      const surveyData = {
        ...values,
        questions: questions.values(),
      }
      await fetch('/api/surveys', {
        method: 'POST',
        body: JSON.stringify(surveyData),
      })
    },
  })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <input placeholder="Survey Title" {...form.register('title')} />
      {form.fields.title.error() && <span class="error">{form.fields.title.error()}</span>}

      <textarea placeholder="Description" {...form.register('description')} />

      <h3>Questions ({questions.length()})</h3>

      <For each={questions.items} by={(item) => item.key}>
        {(item) => {
          // Read the position when it is needed: a move or a removal changes it.
          const index = () => questions.items().indexOf(item)
          return (
            <div class="question-card">
              <input
                placeholder={() => `Question ${index() + 1}`}
                value={() => item.value().text}
                onInput={(e) => item.value.set({ ...item.value(), text: e.currentTarget.value })}
              />
              <div class="question-actions">
                <button
                  type="button"
                  onClick={() => {
                    if (index() > 0) questions.move(index(), index() - 1)
                  }}
                >
                  Move Up
                </button>
                <button type="button" onClick={() => questions.remove(index())}>
                  Remove
                </button>
              </div>
            </div>
          )
        }}
      </For>

      <button type="button" onClick={() => questions.append({ text: '', answer: '' })}>
        Add Question
      </button>

      <button type="submit" disabled={form.pending()}>
        {form.pending() ? 'Saving...' : 'Save Survey'}
      </button>
    </form>
  )
}
```

### Server-Side Error Handling

```ts
const form = useForm({
  initialValues: { email: '', password: '' },
  onSubmit: async (values) => {
    const res = await fetch('/api/login', {
      method: 'POST',
      body: JSON.stringify(values),
    })

    if (!res.ok) {
      const data = await res.json()

      // Apply server-side field errors
      if (data.fieldErrors) {
        form.setErrors(data.fieldErrors)
        // e.g., { email: "Not found", password: "Incorrect" }
      }

      throw new Error(data.message || 'Request failed')
    }
  },
})
```

## TypeScript Form Typing

`useForm` infers field types from `initialValues`:

```ts
const form = useForm({
  initialValues: {
    name: '', // string
    age: 0, // number
    active: false, // boolean
    tags: [] as string[], // string[]
  },
  onSubmit: async (values) => {
    // values is typed as:
    // { name: string; age: number; active: boolean; tags: string[] }
  },
})

form.fields.name.value() // string
form.fields.age.value() // number
form.fields.active.value() // boolean
form.fields.tags.value() // string[]

// Type error: argument of type 'number' is not assignable to 'string'
form.fields.name.setValue(42)
```

You can also provide the type yourself. Use `type`, because an `interface` is not accepted here:

```ts
type ProfileForm = {
  name: string
  bio: string
  website: string
}

const form = useForm<ProfileForm>({
  initialValues: { name: '', bio: '', website: '' },
  validators: {
    name: (v) => (!v ? 'Required' : undefined),
    // TypeScript enforces that validator keys match ProfileForm keys
  },
  onSubmit: async (values: ProfileForm) => {
    /* ... */
  },
})
```

## Devtools introspection — `@pyreon/form/devtools`

A form is a graph of signals, which makes it invisible to a DOM inspector. The `devtools` subpath is a small registry that lets a panel — the Pyreon devtools, a debug overlay of your own, a test harness — see the live forms on a page.

```ts
import {
  registerForm,
  unregisterForm,
  getActiveForms,
  getFormInstance,
  getFormSnapshot,
  onFormChange,
} from '@pyreon/form/devtools'

const form = useForm({ initialValues: { email: '' }, onSubmit: save })
registerForm('login-form', form)

getActiveForms()            // ['login-form']
getFormSnapshot('login-form')
// { values, errors, pending, isValid, isDirty, submitCount }
const stop = onFormChange(() => console.log('a form registered or unregistered'))
```

| Export | Does |
| --- | --- |
| `registerForm(name, form)` | Publish a form under a name. |
| `unregisterForm(name)` | Remove it. |
| `getActiveForms()` | Every registered name, dropping any whose form has been collected. |
| `getFormInstance(name)` | The form, or `undefined` if it was collected or never registered. |
| `getFormSnapshot(name)` | A plain object with `values`, `errors`, `pending`, `isValid`, `isDirty` and `submitCount` — each signal read once, at call time. Not reactive: call it again for a fresh snapshot. |
| `onFormChange(listener)` | Fires when a form registers or unregisters. Returns an unsubscribe. |

:::note{title="Registration is explicit, and the registry holds weak references"}
`useForm` does not register anything by itself — you call `registerForm`, so a production build that never imports this subpath carries none of it.

The registry holds each form in a `WeakRef`, so registering does not keep an unmounted form alive. A name whose form has been collected disappears from `getActiveForms()` on the next call rather than lingering as a dead entry. Calling `unregisterForm` on unmount is still worth doing — it fires the change listeners immediately instead of at the next GC.
:::

## Multiplatform

On iOS and Android (PMTC), `useForm` and `useFieldArray` lower to the native `PyreonForm` / `PyreonFieldArray` runtimes (device-proven on both platforms). `useFormState(form, (state) => …)` with one expression and `useWatch(form, 'name')` with one field work too.

Web only: `Form`, `FormProvider`, `Submit`, `flattenValues`, `nestValues`, `useField`, `useFormContext`.

## API Reference

### `useForm(options)`

Create a signal-based form.

**Options (`UseFormOptions<TValues>`):**

<APICard name="initialValues" type="property" signature="initialValues: TValues | (() => TValues)" description="Initial values for each field. Required. Pass a factory to compute them lazily at form creation." />
<APICard name="onSubmit" type="property" signature={"onSubmit: (values: TValues) => void | Promise<void>"} description="Submit handler called with validated values. Required." />
<APICard name="validators" type="property" signature={"validators?: Partial<{ [K in keyof TValues]: ValidateFn }>"} description="Per-field validator functions. Each receives the field value and all form values, returning an error string or undefined." />
<APICard name="schema" type="property" signature={"schema?: SchemaValidateFn<TValues> | StandardSchema | TypedAdapter"} description="Schema-level validator that runs after all field-level validators. Accepts a plain SchemaValidateFn, a raw Standard Schema (zod / valibot / arktype / @pyreon/validate) directly, or a @pyreon/validation typed adapter. Field-level errors win over schema errors on the same field." />
<APICard name="validateOn" type="property" signature="validateOn?: 'blur' | 'change' | 'submit'" description="Controls when field-level validation runs. Defaults to 'blur'." />
<APICard name="debounceMs" type="property" signature="debounceMs?: number" description="Debounce delay in milliseconds for field validators. When set, rapid changes only trigger one validation after the delay." />
<APICard name="focusOnError" type="property" signature="focusOnError?: boolean" description="Focus the first errored + register()-bound field on a failed handleSubmit. Defaults to true; set false to opt out." />

**Returns `FormState<TValues>`:**

<APICard name="fields" type="property" signature={"fields: { [K in keyof TValues]: FieldState<TValues[K]> }"} description="Individual field states with fine-grained reactive signals." />
<APICard name="pending" type="property" signature={"pending: Signal<boolean>"} description="Whether the onSubmit handler is currently running." />
<APICard name="isValidating" type="property" signature={"isValidating: Signal<boolean>"} description="Whether async validation is currently running." />
<APICard name="isValid" type="property" signature={"isValid: ReadonlySignal<boolean>"} description="Whether all fields are currently valid (no errors). Read-only computed." />
<APICard name="isDirty" type="property" signature={"isDirty: ReadonlySignal<boolean>"} description="Whether any field differs from its initial value. Read-only computed." />
<APICard name="submitCount" type="property" signature={"submitCount: Signal<number>"} description="Number of times submit has been attempted." />
<APICard name="error" type="property" signature={"error: Signal<unknown>"} description="What the submit failed with: what onSubmit threw, or undefined. What is wrong with the fields is errors()." />
<APICard name="values" type="function" signature="values(): TValues" description="Get all current form values as a plain object." />
<APICard name="errors" type="function" signature={"errors(): Partial<Record<keyof TValues, string | undefined>>"} description="What is wrong with the fields, by name; an empty object when all are fine. What the submit failed with is error()." />
<APICard name="setFieldValue" type="function" signature="setFieldValue(field: keyof TValues, value: TValues[K]): void" description="Programmatically set a single field's value. Marks the field as dirty if the new value differs from the initial value." />
<APICard name="setFieldError" type="function" signature="setFieldError(field: keyof TValues, error: string | undefined): void" description="Programmatically set a single field's error. Pass undefined to clear." />
<APICard name="setErrors" type="function" signature={"setErrors(errors: Partial<Record<keyof TValues, string | undefined>>): void"} description="Set multiple field errors at once." />
<APICard name="clearErrors" type="function" signature="clearErrors(): void" description="Clear all field errors at once." />
<APICard name="resetField" type="function" signature="resetField(field: keyof TValues, options?: { keepError?: boolean; keepTouched?: boolean }): void" description="Reset a single field to its current baseline (initial value, or the value from the most recent reset(values) / setInitialValues) without affecting other fields. Pass keepError / keepTouched to preserve those across the reset." />
<APICard name="register" type="function" signature="register(field: keyof TValues, opts?: { type: 'checkbox' | 'number' | 'file' }): FieldRegisterProps" description="Get input binding props for a field. Returns id, name, value, onInput, onBlur (+ auto-wired aria). Pass { type: 'checkbox' } for a checked accessor (no value), { type: 'number' } for valueAsNumber, or { type: 'file' } for a value-less bag whose onInput writes the FileList." />
<APICard name="handleSubmit" type="function" signature={"handleSubmit(eventOrOptions?: Event | { rethrow?: boolean }): Promise<void>"} description="Submit the form. Prevents default, validates all fields, calls onSubmit if valid, and focuses the first errored field on failure (unless focusOnError: false). Pass { rethrow: true } to re-throw an onSubmit error after it is recorded in error." />
<APICard name="reset" type="function" signature="reset(values?: Partial<TValues>, options?: { keepErrors?: boolean; keepTouched?: boolean; keepDirty?: boolean; keepSubmitCount?: boolean }): void" description="Reset the form. With no args, reverts every field to its initial value and clears errors/touched/dirty + submitCount. Pass values to reset to a new baseline (named fields become the new baseline — durably, for the dirty compare, resetField, and later plain reset() calls; the rest revert to their own baseline). options preserves selected state across the reset." />
<APICard name="validate" type="function" signature={"validate(): Promise<boolean>"} description="Manually validate all fields. Returns whether the form is valid. Bypasses debounce." />
<APICard name="focusFirstError" type="function" signature="focusFirstError(): void" description="Move focus to the first errored + register()-bound field (declaration order). Called automatically by handleSubmit on failure unless focusOnError: false. SSR-safe no-op." />
<APICard name="registerField" type="function" signature="registerField(name: string, initialValue?: unknown, validator?: ValidateFn): void" description="Add a field at runtime for data-driven forms. Becomes first-class (values / onSubmit / validity). Idempotent — re-registering keeps the current value and refreshes the validator. Dynamic fields are runtime-typed; read via getValues()[name] / fields[name]." />
<APICard name="unregisterField" type="function" signature="unregisterField(name: string): void" description="Remove a runtime-registered field, cleaning up its value, validator, and its contribution to isValid() / isDirty(). Unknown field is a no-op." />
<APICard name="setInitialValues" type="function" signature="setInitialValues(values: Partial<TValues>): void" description="Move the baseline used for the dirty compare and resetField without changing current values." />
<APICard name="trigger" type="function" signature="trigger(field?: keyof TValues | ReadonlyArray<keyof TValues>): Promise<boolean>" description="Validate one field, several fields, or (no argument) all fields. Resolves to whether they are valid." />
<APICard name="getValues" type="function" signature="getValues(): TValues / getValues(name): TValues[K]" description="Read current values without creating a reactive subscription for a single field." />
<APICard name="getFieldState" type="function" signature="getFieldState(field: K): FieldState<TValues[K]> | undefined" description="Look up a field's state object, including runtime-registered fields." />
<APICard name="dirtyFields" type="function" signature="dirtyFields(): Partial<Record<keyof TValues, boolean>>" description="Fields whose value differs from the baseline." />
<APICard name="touchedFields" type="function" signature="touchedFields(): Partial<Record<keyof TValues, boolean>>" description="Fields that have been blurred." />
<APICard name="isSubmitted" type="property" signature="isSubmitted: ReadonlySignal<boolean>" description="True after the first submit attempt." />
<APICard name="isSubmitSuccessful" type="property" signature="isSubmitSuccessful: Signal<boolean>" description="True when the last submit completed without onSubmit throwing." />
<APICard name="disabled" type="property" signature="disabled: Signal<boolean>" description="Disables the whole form. Disabled fields are excluded from submit values." />
<APICard name="readOnly" type="property" signature="readOnly: Signal<boolean>" description="Makes the whole form read-only." />
<APICard name="labelProps" type="function" signature="labelProps(field): FieldLabelProps" description="Props for a <label> ({ for }) that pair with register()'s input id." />
<APICard name="errorProps" type="function" signature="errorProps(field): FieldErrorProps" description="Props for an error element (id, role) that register()'s aria-describedby points at." />

### `useFieldArray(initial?)`

Create a dynamic array of form fields with stable keys.

```ts
function useFieldArray<T>(initial?: T[]): UseFieldArrayResult<T>
```

### `useField(form, field)` / `useField(name)`

Extract a single field's state from a form, returning a `UseFieldResult<T>` with the field's signals, setters, and convenience computeds (`hasError`, `showError`). The one-argument form reads the form from the nearest `<Form>` / `<FormProvider>`.

```ts
function useField<TValues, K extends keyof TValues>(
  form: FormState<TValues>,
  field: K,
): UseFieldResult<TValues[K]>
function useField<T = unknown>(name: string): UseFieldResult<T> // inside <Form> / <FormProvider>
```

The context does not carry the form's type, so `useField('email').value()` is `unknown`; its `register()` props spread onto an input all the same. For a typed value write `useField<string>('email')`, or pass the form.

### `useWatch(form, field?)`

Watch one or more field values reactively. Pass a single field name to get a signal for that value, an array of field names to get an array of signals, or omit the argument to watch all values.

```ts
function useWatch<TValues>(form: FormState<TValues>): Computed<TValues>
function useWatch<TValues, K extends keyof TValues>(
  form: FormState<TValues>,
  field: K,
): Signal<TValues[K]>
function useWatch<TValues, K extends (keyof TValues)[]>(
  form: FormState<TValues>,
  fields: K,
): { [I in keyof K]: Signal<TValues[K[I]]> }
```

### `useFormState(form, selector?)`

Subscribe to form-level state. Returns a computed signal of `FormStateSummary`, or a derived value if a selector is provided.

```ts
function useFormState<TValues>(form: FormState<TValues>): Computed<FormStateSummary<TValues>>
function useFormState<TValues, R>(
  form: FormState<TValues>,
  selector: (state: FormStateSummary<TValues>) => R,
): Computed<R>
```

### `FormProvider` + `useFormContext()`

Provide a form via context so descendant components can access it without prop drilling.

```ts
function FormProvider(props: { form: FormState<any>; children: any }): JSX.Element
function provideForm<TValues>(form: FormState<TValues>): void // the same as FormProvider, from a component's body
function useFormContext<TValues>(): FormState<TValues>
```

`useFormContext()` throws if called outside a `FormProvider`.

### Components and helpers

| Export | Description |
| --- | --- |
| `<Form of={form} disabled? readOnly?>` | Renders a `<form method="post">` wired to `form.handleSubmit` and provides the form to descendants (so `useField(name)` works). `disabled` / `readOnly` sync to the form-level signals and follow a signal: `disabled={query.isFetching()}` (since 0.63) or `disabled={query.isFetching}`. |
| `<Submit>` | A submit button disabled while the form is validating, submitting, or disabled. Must be inside `<Form>` / `<FormProvider>`. |
| `nestValues(flat)` | Convert flat dot-path values (`{ 'address.city': 'x' }`) to a nested object. |
| `flattenValues(nested)` | The inverse — flatten a nested object to dot-path keys. |

## Type Exports

<APICard name="FormState" type="type" signature={"FormState<TValues>"} description="Full form state object returned by useForm." />
<APICard name="UseFormOptions" type="type" signature={"UseFormOptions<TValues>"} description="Options for useForm." />
<APICard name="FieldState" type="type" signature={"FieldState<T>"} description="Per-field reactive state with value, error, touched, and dirty signals." />
<APICard name="FieldRegisterProps" type="type" signature={"FieldRegisterProps<T>"} description="Props returned by register() for input binding." />
<APICard name="FieldError" type="type" signature="FieldError = string | undefined" description="A validation error message, or undefined if valid." />
<APICard name="ValidateFn" type="type" signature={"ValidateFn<T, TValues>"} description="Per-field validator function that receives the field value and all form values." />
<APICard name="SchemaValidateFn" type="type" signature={"SchemaValidateFn<TValues>"} description="Schema-level validator function that receives all form values and returns a partial error record." />
<APICard name="FieldArrayItem" type="type" signature={"FieldArrayItem<T> = { key: number; value: Signal<T> }"} description="Item in a field array with a stable key for keyed rendering." />
<APICard name="UseFieldArrayResult" type="type" signature={"UseFieldArrayResult<T>"} description="Return type of useFieldArray with methods for array manipulation." />
<APICard name="UseFieldResult" type="type" signature={"UseFieldResult<T>"} description="Return type of useField with the field's signals, setters, and convenience computeds." />
<APICard name="FormStateSummary" type="type" signature={"FormStateSummary<TValues>"} description="Shape returned by useFormState containing pending, isValid, isDirty, errors, and more." />
<APICard name="SubmitOptions" type="type" signature={"SubmitOptions = { rethrow?: boolean }"} description="Options for a programmatic handleSubmit(options) call." />
<APICard name="FormProps / SubmitProps" type="type" signature="FormProps, SubmitProps" description="Props of the <Form> and <Submit> components." />
<APICard name="FieldNames / FieldValue / FormValues / NestValues" type="type" signature="FieldNames, FieldValue, FormValues, NestValues" description="Helper types for field names, per-field values, and nested value shapes." />

<BenchCallout id="form" />

<ComingFrom id="form" />

<InlineSell id="validation" />

<CrossSell id="form" />

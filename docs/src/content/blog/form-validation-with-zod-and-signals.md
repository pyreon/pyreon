---
title: "How to validate a form with Zod or Valibot (one schema, client and server)"
description: "Validate a form with one Zod or Valibot schema in the browser and on the server: map issues to fields, show errors on blur, and return server errors to fields."
date: 2026-12-17
slug: form-validation-with-zod-and-signals
tags: [javascript, forms, validation, typescript]
cover: /blog/covers/form-validation-with-zod-and-signals.png
---

Write the rules once, as a schema in a module both sides import. The browser runs it for quick feedback; the server runs it again, because a request can come from anywhere. Turn each issue into an error on the field its path names, show it when the user leaves the field, and answer server-only failures (an email already registered) in the same `{ field: message }` shape so they land on the same input.

Below: the shared schema, a library-neutral helper, the server endpoint, the form, and the mistakes that cost the most time.

## Step 1: one schema, imported by both sides

```ts
// src/lib/signup-schema.ts
import { z } from 'zod'

export const signupSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters'),
  age: z.number().min(18, 'You must be 18 or older'),
})

export type Signup = z.infer<typeof signupSchema>
```

The same file with Valibot:

```ts
// src/lib/signup-schema.ts
import * as v from 'valibot'

export const signupSchema = v.object({
  email: v.pipe(v.string(), v.email('Enter a valid email address')),
  password: v.pipe(v.string(), v.minLength(8, 'Use at least 8 characters')),
  age: v.pipe(v.number(), v.minValue(18, 'You must be 18 or older')),
})

export type Signup = v.InferOutput<typeof signupSchema>
```

Nothing else in this guide changes when you swap one for the other.

## Step 2: turn issues into field errors, for any library

Zod 3.24+ and Valibot 1+ implement [Standard Schema](https://standardschema.dev): every schema has `schema['~standard'].validate(value)`, which returns `{ value }` or `{ issues }`, and each issue has a `message` and a `path`. One helper covers both libraries (the type comes from the `@standard-schema/spec` package, a dev dependency):

```ts
// src/lib/field-errors.ts
import type { StandardSchemaV1 } from '@standard-schema/spec'

export async function fieldErrors(
  schema: StandardSchemaV1,
  values: unknown,
): Promise<Record<string, string>> {
  const result = await schema['~standard'].validate(values)
  if (!result.issues) return {}

  const errors: Record<string, string> = {}
  for (const issue of result.issues) {
    const key = (issue.path ?? [])
      .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
      .join('.')
    errors[key] ??= issue.message // first message per field: users fix one thing at a time
  }
  return errors
}
```

Nested fields come back as `address.city`. An issue with no path (a rule on the whole object) gets the key `''`: show it above the form, not on a field.

## Step 3: validate again on the server

A Pyreon Zero API route here; any handler that receives a `Request` has the same shape.

```ts
// src/routes/api/signup.ts
import type { ApiContext } from '@pyreon/zero/api-routes'
import { fieldErrors } from '../../lib/field-errors'
import { type Signup, signupSchema } from '../../lib/signup-schema'

// Replace these two with your database calls.
const registered = new Set<string>()
async function isEmailTaken(email: string) {
  return registered.has(email)
}
async function createAccount(email: string) {
  registered.add(email)
}

export async function POST(ctx: ApiContext) {
  const body: unknown = await ctx.request.json().catch(() => null)

  const errors = await fieldErrors(signupSchema, body)
  if (Object.keys(errors).length > 0) {
    return Response.json({ errors }, { status: 422 })
  }

  const { email } = body as Signup // the schema accepted it above
  if (await isEmailTaken(email)) {
    return Response.json({ errors: { email: 'This email is already registered' } }, { status: 422 })
  }

  await createAccount(email)
  return Response.json({ ok: true }, { status: 201 })
}
```

The `.catch(() => null)` matters: without it, a malformed body throws inside `request.json()` and the client gets a 500 instead of a 422 it can show.

## Step 4: the form

`@pyreon/form` takes the raw schema as its `schema` option, with no adapter. Each field's value, error and touched state is its own signal.

```tsx
// src/components/SignupForm.tsx
import { useForm } from '@pyreon/form'
import { formMessage } from '@pyreon/form/issues'
import { type Signup, signupSchema } from '../lib/signup-schema'

export function SignupForm() {
  const form = useForm({
    initialValues: { email: '', password: '', age: 0 },
    schema: signupSchema,
    onSubmit: (values) => submit(values),
  })

  async function submit(values: Signup): Promise<void> {
    const res = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(values),
    })
    if (res.status === 422) {
      const body: { errors: Partial<Record<keyof Signup, string>> } = await res.json()
      form.setErrors(body.errors)
      return
    }
    if (!res.ok) throw new Error(`Sign-up answered ${res.status}`)
  }

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <label {...form.labelProps('email')}>Email</label>
      <input type="email" {...form.register('email')} />
      <span {...form.errorProps('email')}>{form.fields.email.error()}</span>

      <label {...form.labelProps('password')}>Password</label>
      <input type="password" {...form.register('password')} />
      <span {...form.errorProps('password')}>{form.fields.password.error()}</span>

      <label {...form.labelProps('age')}>Age</label>
      <input type="number" {...form.register('age', { type: 'number' })} />
      <span {...form.errorProps('age')}>{form.fields.age.error()}</span>

      <button type="submit" disabled={form.pending()}>
        Create account
      </button>
      <p role="alert">{() => formMessage(form, 'Sign-up failed. Please try again.')}</p>
    </form>
  )
}
```

What this wires up for you:

- `register()` binds the value, `onInput` and `onBlur`, and gives the input an `id`, `aria-invalid` while it has an error, and `aria-describedby` pointing at the error element. `errorProps()` gives that element the matching id and `role="alert"`; `labelProps()` gives the label its `for`.
- `handleSubmit` calls `preventDefault`, validates, and calls `onSubmit` only when the schema passes. A double click shares one in-flight submit.
- After a failed submit, focus moves to the first field with an error (`focusOnError`, on by default).
- An error thrown in `onSubmit` goes to `form.error()`; the promise resolves, so there is no unhandled rejection. `formMessage(form, text)` shows your text for it, or the message of a rule on the whole object ("Passwords must match").

*Updated for Pyreon 0.60. Up to 0.59, `pending` and `error` are called `isSubmitting` and `submitError`. `pyreon upgrade` renames them.*

Validation runs on blur by default: `validateOn: 'change'` or `'submit'` changes that, and `debounceMs` spaces out a check that calls the network.

## When should errors appear?

| Validate on | Use it for | Cost |
| --- | --- | --- |
| blur (default) | most fields | nothing shows until the user leaves the field |
| change | a field already showing an error, a search box | errors flash while the user is still typing |
| submit | short forms, wizard steps | every mistake arrives at once |

The reason blur wins as a default: a message after the first keystroke tells people they are wrong for not having finished.

## Common mistakes and how to recognise them

**A number input fails with "expected number, received string".** An input's `value` is always a string. Coerce it before validation: in Pyreon, `register('age', { type: 'number' })` reads `valueAsNumber`. Elsewhere, convert in the change handler or use `z.coerce.number()`.

**`useForm` throws a `[Pyreon]` error the moment the form is created.** The `schema` object is not a Standard Schema, most often Zod older than 3.24. Upgrade the library. (The throw is deliberate: a schema that silently validated nothing would be worse.)

**The error shows on `address` instead of `address.city`.** In `@pyreon/form`, when `address` is declared as one object-valued field, a nested schema's issue lands on that field. Declare `'address.city'` as its own field in `initialValues` to get the error on the input.

**Submit does nothing and no field shows an error.** The schema reported an issue under a key that matches no field: a typo, a field missing from `initialValues`, or a whole-object rule. `@pyreon/form` marks the form invalid, sets `form.error()` and logs a dev warning; render `formMessage()`, as above, so users see it too.

**The server's message never reaches the input.** The endpoint answered `400` with `{ message: '…' }`. Field errors need the field name as the key, the same shape the schema produces.

**An async check fires on every keystroke.** `validateOn: 'change'` with a network validator and no `debounceMs`.

## Checklist

- [ ] One schema module, imported by the form and the endpoint.
- [ ] The endpoint parses the body safely and answers `422 { errors: { field: message } }`.
- [ ] Server-only rules use the same error shape.
- [ ] Number and date inputs are coerced before validation.
- [ ] Errors appear on blur; inputs carry `aria-invalid` and `aria-describedby`.
- [ ] A failed submit moves focus to the first invalid field.
- [ ] Whole-form errors are rendered somewhere visible.

Options and field APIs are on the [form docs page](https://pyreon.dev/docs/form); the Standard Schema bridge and the Zod and Valibot adapters, for compile-time checks of field names, are on the [validation docs page](https://pyreon.dev/docs/validation). If the form renders on the server first, [How to find and fix a hydration mismatch](https://pyreon.dev/blog/how-to-fix-a-hydration-mismatch) covers the handover to the browser.

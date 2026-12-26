---
"@pyreon/feature": minor
---

A create form of a feature leaves out the `id`: the server makes it, so the form neither asks for it nor sends it, and a schema with `id: z.uuid()` works. An `id` that the app sets, or that has an input on the page, is checked and sent as before. When the schema refuses another field that is not on the page, `form.error()` is set, so the user gets an answer.

`reference(feature)` works as a field of an object schema of Zod (3 and 4), Valibot and ArkType, also inside `z.optional()`, and has the type `string | number`.

Upgrade: manual — a server that needs an `id` in the body of a new record gets it from `useForm({ initialValues: { id } })`, because a blank one is no longer sent.

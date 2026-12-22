---
'@pyreon/form': minor
'@pyreon/upload': minor
'@pyreon/zero': minor
'@pyreon/cli': minor
---

The form consumes the shared `FieldIssue` shape and owns its field errors.

- `@pyreon/form`: `form.setIssues(issues)` routes `FieldIssue`s by path (leaf, then ancestor field; the first issue per path wins), puts an issue matching no field into the new `form.formError()`, and focuses the first errored field. `useForm({ formatIssue })` maps an issue to its displayed text (for example through i18n by `key`). `onSubmit` may return or throw an issue carrier (a `@pyreon/validate` `ValidationError`, an `@pyreon/http` `ClientError` with a `{ issues }` body, a zero `fail(422, { issues })`); the form routes it and the submit does not count as successful.
- **Breaking (codemod `form-field-error-writes`):** `FieldState.error` and `useField(...).error` are read-only computeds with no `.set`. Write errors through `form.setFieldError` / `setErrors` / `setIssues`.
- `@pyreon/form`: `register(field, { type: 'password' })` and `register(field, { sensitive: true })` are a typed marker for secrets: the bag omits `value` on the server, so no server render writes the secret into HTML. A plain `register()` bound to an `<input type="password">` warns once per field in development. Every `register()` bag now carries `name`, so a no-JS post submits the field under its form key.
- **Breaking (codemod `form-field-error-writes`):** `@pyreon/upload`'s `bindFileField(uploader, form, name, options?)` takes the form and the field name and writes the error through `form.setFieldError`.
- **Breaking (by hand):** `@pyreon/zero`'s `ActionInputError` drops `fields`; read the issues from `issues`. An `ActionFailure` (from `fail()` or a failed client call) carries its `data.issues` through the field-issue protocol, so a form routes a returned or thrown failure directly.

Upgrade: manual — zero action failures: read `result.data.issues` instead of `result.data.fields`; form and upload writes migrate with codemod form-field-error-writes

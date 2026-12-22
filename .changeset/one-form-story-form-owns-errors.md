---
'@pyreon/form': minor
'@pyreon/upload': minor
'@pyreon/zero': minor
'@pyreon/cli': minor
---

The form consumes the shared `FieldIssue` shape and owns its field errors.

- `@pyreon/form/issues` (new subpath, outside the main entry so a form that does not use it pays nothing): `setIssues(form, issues)` routes `FieldIssue`s by path (leaf, then ancestor field; the first issue per path wins), puts an issue matching no field into `formError(form)`, and focuses the first errored field; `formatIssue` maps an issue to its displayed text (for example through i18n by `key`). `useForm({ issues: fieldIssues() })` routes what `onSubmit` throws or returns when it is a field-issue carrier (an `@pyreon/http` `ClientError` for a 400 / 422 `{ issues }` body (once the app called `carryFieldIssues()` from `@pyreon/http/schema`), a zero `fail(422, { issues })`); the submit then fails without a `submitError`. A plain `{ issues }` object and a thrown `@pyreon/validate` `ValidationError` are not carriers.
- **Breaking (codemod `form-field-error-writes`):** `FieldState.error` and `useField(...).error` are read-only computeds with no `.set`. Write errors through `form.setFieldError` / `form.setErrors` / `setIssues(form, …)`.
- `@pyreon/form/sensitive` (new subpath): `registerSensitive(form, field, { type? })` binds a secret; its props omit `value` on the server, so no server render writes the secret into HTML. A plain `register()` binding typed into an `<input type="password">` warns once per field in development. Every `register()` bag now carries `name`, so a no-JS post submits the field under its form key.
- **Breaking (codemod `form-field-error-writes`):** `@pyreon/upload`'s `bindFileField(uploader, form, name, options?)` takes the form and the field name and writes the error through `form.setFieldError`.
- **Breaking (by hand):** `@pyreon/zero`'s `ActionInputError` drops `fields`; read the issues from `issues`. An `ActionFailure` (from `fail()` or a failed client call) carries its `data.issues` through the field-issue protocol, so a form routes a returned or thrown failure directly.

Upgrade: manual — zero action failures: read `result.data.issues` instead of `result.data.fields`; form and upload writes migrate with codemod form-field-error-writes

---
'@pyreon/validation': minor
'@pyreon/validate': minor
'@pyreon/form': minor
'@pyreon/store': minor
'@pyreon/state-tree': minor
'@pyreon/meta': minor
'@pyreon/http': minor
'@pyreon/zero': minor
'@pyreon/cli': minor
---

One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. `toFieldIssues(issues)` is the one flattener from Standard Schema issues; `fieldIssuesOf(value)` reads the issues a value carries (a thrown `@pyreon/validate` `ValidationError`, a zod error, a `{ issues }` body, or anything implementing the global `Symbol.for('pyreon.fieldIssues')` protocol) and keeps only those five primitive fields.

- **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`.
- `@pyreon/http`: a 4xx `ClientError` implements the field-issue protocol, so `fieldIssuesOf(err)` returns the issues of a 422 body `{ issues }`. The core imports nothing for it. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
- `@pyreon/zero`: a schema-validated action's 422 `issues` are `FieldIssue`s, so they keep the schema's `code`, `key` and primitive `params`. A param that holds the submitted value itself (`@pyreon/validate`'s literal and enum checks set `params.actual`) is left out, so a failed answer never echoes input through an issue. zero now depends on `@pyreon/validation` (types and the flattener, used on the server).
- `@pyreon/validate`: paths flatten through the shared `flattenIssuePath` (no behaviour change).

Upgrade: codemod validation-field-issue-names

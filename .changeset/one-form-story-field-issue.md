---
'@pyreon/validation': minor
'@pyreon/validate': minor
'@pyreon/form': minor
'@pyreon/store': minor
'@pyreon/state-tree': minor
'@pyreon/meta': minor
'@pyreon/http': minor
'@pyreon/cli': minor
---

One issue shape for the whole stack: `FieldIssue` (`path`, `message`, and optional `code`, i18n `key` and primitive `params`), owned by `@pyreon/validation`. From the new `@pyreon/validation/issues` subpath (outside the main entry, so an app that only uses an adapter pays nothing for it): `toFieldIssues(issues)` is the one flattener from Standard Schema issues; `fieldIssuesOf(value)` reads the issues a value carries (a thrown `@pyreon/validate` `ValidationError`, a zod error, a `{ issues }` body, a 4xx HTTP error whose `body` is `{ issues }`, or anything implementing the global `Symbol.for('pyreon.fieldIssues')` protocol) and keeps only those five primitive fields.

- **Breaking (renames, codemod `validation-field-issue-names`):** the per-field error type `ValidationError` (from `@pyreon/validation` and `@pyreon/form`) is now `FieldError`, so `ValidationError` names only `@pyreon/validate`'s thrown class. `ValidationIssue` and its alias `SchemaIssue` (from `@pyreon/validation`, `@pyreon/store`, `@pyreon/meta`) are now `FieldIssue`.
- `@pyreon/http`: `fieldIssuesOf(err)` returns the issues of a `ClientError` whose 422 body is `{ issues }`, read structurally; http carries no code for it. A response validated through a `@pyreon/validation` adapter (`.json(zodSchema(…))`) now names the failing field in its error; it used to fail inside the formatter with `issue.path.map is not a function`.
- `@pyreon/validate`: paths flatten through the shared `flattenIssuePath` (no behaviour change).

Upgrade: codemod validation-field-issue-names

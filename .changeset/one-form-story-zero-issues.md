---
'@pyreon/zero': minor
---

`@pyreon/zero`: a schema-validated action's 422 `issues` are `@pyreon/validation` `FieldIssue`s, and an `ActionFailure` (from `fail()` on the server, and the browser's direct-call result) is a field-issue carrier: `fieldIssuesOf(failure)` from `@pyreon/validation/issues` returns its `data.issues`.

**New exposure against 0.59**: an action's 422 now sends each issue's `code` and i18n `key`, and the `params` the schema declared itself (`min`, `max`, `length`, `expected`, `divisor`, `pattern`, `prefix`, `suffix`, `substring`, `protocol`, `discriminant`, `class`). Everything in a `FieldIssue` an action sends is visible to the client. A param that is not schema-declared (`actual`, `received`, `input`, `value`, a length of the input, a custom check's data) is never sent, unless the issue is marked `publicParams: true` (`@pyreon/validate`'s `.refine(fn, { params, publicParams: true })` / `.serverCheck(…)`). zero now depends on `@pyreon/validation` (types and `toFieldIssues`, used on the server).

Upgrade: none

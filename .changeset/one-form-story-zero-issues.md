---
'@pyreon/zero': minor
---

`@pyreon/zero`: a schema-validated action's 422 `issues` are `FieldIssue`s, so they keep the schema's `code`, `key` and primitive `params`. A param that holds the submitted value itself (`@pyreon/validate`'s literal and enum checks set `params.actual`) is left out, so a failed answer never echoes input through an issue. zero now depends on `@pyreon/validation` (types and the flattener, used on the server).

Upgrade: none

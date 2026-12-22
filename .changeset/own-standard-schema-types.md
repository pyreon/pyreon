---
'@pyreon/validation': patch
'@pyreon/http': patch
'@pyreon/zero': patch
'@pyreon/zero-content': patch
---

The Standard Schema v1 interfaces (`StandardSchemaV1`, and now also `StandardTypedV1`) are defined in `@pyreon/validation` instead of coming from the third-party `@standard-schema/spec` package. They are types only and structurally identical to the spec, so every schema library that implements Standard Schema (zod, valibot, arktype, Effect Schema, `@pyreon/validate`'s `s`) type-checks against them exactly as before; a type test locks them against the upstream package. `@pyreon/http`, `@pyreon/zero` and `@pyreon/zero-content` import the types from `@pyreon/validation` and no longer depend on `@standard-schema/spec`. `@pyreon/http` now lists `@pyreon/validation` as a regular dependency instead of an optional peer, because its published declarations name the type; its core still imports nothing from it at runtime.

---
"@pyreon/lathe": patch
"@pyreon/validation": patch
"@pyreon/native-compiler": patch
---

`target: 'multiplatform'`: component shapes the native modules dropped while still naming them now lower to Swift and Kotlin (#4923, #4924).

- **Nullable components** (`type: ['object', 'null']`, 3.0 `nullable: true`, `anyOf: [{…}, { type: 'null' }]`) are declared natively as their object and referenced as `Name | null` (`Name?`). PMTC declares a struct only for a named object with fields and drops every other alias silently, so every non-struct component a field names (an array, scalar, enum, map or nullable alias) is now expanded where it is used, and an inline object as an array item or map value gets a named declaration of its own.
- **Maps** (`additionalProperties`) are `record(string(), V)` on the native path too, instead of `object({})`, which PMTC read as an empty nested object and dropped, taking a map-only model's whole struct with it. Only struct models get a native schema binding.
- `@pyreon/validation`'s native recogniser lowers `z.record(z.string(), V)` and `@pyreon/validate`'s `s.record(V)` / `s.record(s.string(), V)` (V a scalar, with per-value constraints, or an object) to `[String: V]` / `Map<String, V>` with a `parse()` that checks every value; any other record is reported by field.
- `@pyreon/native-compiler`'s Swift typecheck now finds `@pyreon/native-runtime-swift` in an installed project (`node_modules/@pyreon/native-runtime-swift`, not only the monorepo's `runtime-swift`), so `PyreonMap` / `PyreonSet` resolve; when the runtime cannot be found it says so by name instead of `cannot find type 'PyreonMap' in scope`.
- A free-form JSON value (no schema, a bare `type: object`, `additionalProperties: true`) in a model a native module declares is reported as a new `native-free-form-json` note naming each field: PMTC has no native type that decodes arbitrary JSON.

---
"@pyreon/lathe": patch
"@pyreon/validation": patch
"@pyreon/native-compiler": patch
"@pyreon/validate": patch
---

`target: 'multiplatform'`: component shapes the native modules dropped while still naming them now lower to Swift and Kotlin (#4923, #4924).

- **Nullable components** (`type: ['object', 'null']`, 3.0 `nullable: true`, `anyOf: [{…}, { type: 'null' }]`) are declared natively as their object and referenced as `Name | null` (`Name?`). PMTC declares a struct only for a named object with fields and drops every other alias silently, so every non-struct component a field names (an array, scalar, enum, map or nullable alias) is now expanded where it is used, and an inline object as an array item or map value gets a named declaration of its own.
- **Maps** (`additionalProperties`) are `record(string(), V)` on the native path too, instead of `object({})`, which PMTC read as an empty nested object and dropped, taking a map-only model's whole struct with it. Only struct models get a native schema binding.
- `@pyreon/validation`'s native recogniser lowers `z.record(z.string(), V)` and `@pyreon/validate`'s `s.record(V)` / `s.record(s.string(), V)` (V a scalar, with per-value constraints, or an object, either one optionally `.nullable()`) to `[String: V]` / `Map<String, V>` (`V?` for a nullable value, whose `null` `parse()` keeps as the web does) with a `parse()` that checks every value; any other record is reported by field, naming the value it could not read.
- The names of the types the recogniser synthesizes for a nested object, an array item or a map value are built from identifier-safe segments, unique within the schema (`'x-m'` is `Thing_XM_Value`; a second key reducing to the same name gets `_2`), so a property name can no longer break or inject code into the Swift and Kotlin output. A discriminated-union case is identifier-safe and unique too, and a name that starts with a digit (`2fa`) is prefixed with `_` wherever PMTC rewrites a name into a Swift identifier or a Kotlin local.
- A schema whose every field is dropped lowers to an empty struct (a plain `class` in Kotlin) and a warning naming the dropped fields, instead of reproducing `zodSchema(…)` verbatim under a warning that blamed a non-inline argument. An empty `z.object({})` / `s.object({})` lowers the same way, silently, as it accepts any object on the web.
- `@pyreon/native-compiler`'s Swift typecheck now resolves `@pyreon/native-runtime-swift` by package name (from the compiler, where it is now an optional peer, then from the project), independent of where the bundler puts the code, so `PyreonMap` / `PyreonSet` resolve in an installed project; when the runtime cannot be found it says so by name instead of `cannot find type 'PyreonMap' in scope`.
- A free-form JSON value (no schema, a bare `type: object`, `additionalProperties: true`) in a model a native module declares, or in the response, request body or stream event of an operation that reaches native, is reported as a new `native-free-form-json` note naming each field: PMTC has no native type that decodes arbitrary JSON.

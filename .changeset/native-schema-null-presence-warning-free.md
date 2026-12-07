---
'@pyreon/validation': minor
'@pyreon/native-runtime-swift': minor
'@pyreon/native-runtime-kotlin': minor
---

The native schema lowering (shared by `@pyreon/validation`'s adapters and `@pyreon/validate`'s `s` DSL) now treats an explicit JSON `null`, an absent key and a value the way the web libraries do, for every field kind and for every way input reaches `parse` / `safeParse`: JSON text, an object literal in the source, and a typed value (#4975). The emitted Swift and Kotlin build without warnings (#4951).

- `.optional()` accepts an absent key and rejects `null` (as before). `.nullable()` accepts `null`, which parses to nil, and still requires the key. `.nullish()` and `.nullable().optional()` accept both. `.nullish()` was not lowered at all before: it was warned as a dropped modifier and the field was required and non-null natively.
- `.default(d)` is lowered wherever it sits in the chain (`.default(d)`, `.nullable().default(d)`, `.default(d).nullable()`, `.optional().default(d)`): an absent key parses to `d` when `d` is a string, number or boolean literal of the field's type, `[]` or `{}`, and a `.nullable()` in the same chain still accepts `null`. A `.default()` field without `.nullable()` stays a plain `T`, as its web output type is. Any other default value leaves the absent key nil, with a warning naming it. `.catch(d)` is lowered for an absent key; its web fallback for a `null`, a wrong-typed or an invalid value is not, and a warning says so.
- An object literal's `null` (`Pet.safeParse({ name: 'a', tag: null })`) is written as `NSNull` in Swift; it was a boxed `Optional.none`, which no field accepted (and swiftc warned about).
- A typed value's nil property reaches `parse` as `PyreonTypedNil`, a value of its own, instead of being left out. A native struct holds `tag?: string` and `tag: string | null` alike as `String? = nil`, so the nil cannot say which it was: a field that accepts an absent key or a `null` accepts it (as the `null` when it accepts both), a required field reports it missing. Swift converts typed values with an encoder of its own instead of `JSONEncoder` (which drops nil properties); Kotlin with `Json { encodeDefaults = true; explicitNulls = true }`.
- A failed read says why: `PyreonSchemaError.missing(field:expected:nullable:)` (Kotlin `Missing`) for no value, with the hint that `.nullable()` requires the key and `.nullish()` allows it to be absent, and `wrongType(field:expected:)` (Kotlin `WrongType`) for a value of the wrong type. They replace `missingOrWrongType` / `MissingOrWrongType`.
- Swift: `validateField` emits no `do` / `catch` when none of the schema's string fields has a check (one `'catch' block is unreachable` warning per schema before), and a schema with no fields declares its `parse` result with `let`.
- Kotlin: list and object fields are read element by element instead of through an unchecked `as? List<String>` / `as? Map<String, Any?>` cast, and an optional field's checks read the smart-cast value with no `?.` / `!!`. All of these were kotlinc warnings in every app build.

**What changes for existing native apps (why minor):**

- A `.nullable()` field whose key is ABSENT in JSON text or a literal now fails `parse` / `safeParse` on iOS and Android, as on the web. It used to parse to nil. A server that omits such a key needs the field declared `.nullish()` (or `.nullable().optional()`). A typed value's nil is still accepted (see above).
- A JSON `null` for a `.nullable()` / `.nullish()` field now parses to nil instead of failing.
- A `.default(d)` field parses an absent key to `d` (it failed, or with `.nullable()` parsed to nil), and is a plain `T` natively when it has no `.nullable()`.
- `PyreonSchemaError.missingOrWrongType` / `MissingOrWrongType` is gone: catch `missing` / `wrongType` (`Missing` / `WrongType`), or the error type as a whole. The messages changed accordingly.
- Kotlin: a list field holding an element of the wrong type (`["a", 1]` for `z.array(z.string())`) now fails `parse` with the field's `WrongType`. It used to pass `parse` and throw a `ClassCastException` later, outside `safeParse`.

Not changed: natively a nil does not record whether it came from `null` or an absent key, so a `.nullish()` field encoded back to JSON omits the key where the web writes `"f": null`; and a typed `.nullable().default(d)` property left out reads as the `null` (nil) where the web applies `d`. An `undefined` in an object literal is written like `null`.

---
'@pyreon/validation': minor
---

The native schema lowering (shared by `@pyreon/validation`'s adapters and `@pyreon/validate`'s `s` DSL) now treats an explicit JSON `null`, an absent key and a value the way the web libraries do, for every field kind (#4975), and the emitted Swift and Kotlin build without warnings (#4951).

- `.optional()` accepts an absent key and rejects `null` (as before). `.nullable()` accepts `null`, which parses to nil, and still requires the key. `.nullish()` and `.nullable().optional()` accept both. `.nullish()` was not lowered at all before: it was warned as a dropped modifier and the field was required and non-null natively.
- Swift: `validateField` emits no `do` / `catch` when none of the schema's string fields has a check (one `'catch' block is unreachable` warning per schema before), and a schema with no fields declares its `parse` result with `let`.
- Kotlin: list and object fields are read element by element instead of through an unchecked `as? List<String>` / `as? Map<String, Any?>` cast, and an optional field's checks read the smart-cast value with no `?.` / `!!`. All of these were kotlinc warnings in every app build.

**What changes for existing native apps (why minor):**

- A `.nullable()` field whose key is ABSENT now fails `parse` / `safeParse` on iOS and Android, as on the web. It used to parse to nil. A server that omits such a key needs the field declared `.nullish()` (or `.nullable().optional()`).
- A JSON `null` for a `.nullable()` / `.nullish()` field now parses to nil instead of failing.
- Kotlin: a list field holding an element of the wrong type (`["a", 1]` for `z.array(z.string())`) now fails `parse` with the field's `MissingOrWrongType`. It used to pass `parse` and throw a `ClassCastException` later, outside `safeParse`.

Not changed: natively a nil does not record whether it came from `null` or an absent key, so a `.nullish()` field encoded back to JSON omits the key where the web writes `"f": null`.

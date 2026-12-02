---
'@pyreon/native-compiler': patch
---

An object literal with a conditional field (`{ tags: on() ? ['x'] : ['y'] }`, `on() ? ['x'] : []`, `on() ? { a: 1 } : { a: 2 }`) and a typed empty array field (`[] as string[]`) now lower to a struct on iOS and Android instead of a tuple. A conditional whose branches share no type is named by a warning on both targets. A nested object literal in a synthesized struct's field is built as that field's struct on Kotlin too.

Every object literal the struct synthesis rejects is now named (a field no rule explains gets a generic cause), a field read whose inferred type is an array of scalars or an optional scalar is typed, `on() ? [1.5] : [2]` widens to a `Double` array, and a struct initializer keeps the source evaluation order of effectful field values on both targets.

The warning now says what the Swift fallback really does (a one-field or `nil`-field tuple does not compile; others compile but are not `Codable`), names a field holding a declared struct as refused with its type, and is no longer lost for a key Swift rewrites (`{ 'my-row': … }`). The native compiler reports each distinct warning once, in first-seen order.

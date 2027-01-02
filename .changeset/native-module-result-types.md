---
"@pyreon/primitives": minor
---

On iOS and Android, the members of a native module have the types that the type argument of `useNativeModule` gives them: with `useNativeModule<{ clean(value: string): string }>('Cleaner')`, a computed of `cleaner.clean(raw())` is a `String`.

Since 0.64, this holds for texts, numbers, booleans, lists, sets, maps, objects declared in the same file, each of them or nothing, and the value of a promise of these. The type argument is written in the call or declared in the same file.

Upgrade: manual — the Swift and the Kotlin class return what the type argument says. A `number` is a whole number there: write `type Double = number` in the file and `level(): Double` for a method that returns a fractional one, and `string | null` for one that can return nothing.

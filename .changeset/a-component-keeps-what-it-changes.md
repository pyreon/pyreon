---
"@pyreon/native-compiler": patch
---

A `Map`, a `Set`, a list or an object that a component declares and changes in place (`const seen = new Map<string, number>()` with `seen.set(…)` in a handler) now keeps its contents on iOS and Android, as on the web. The iOS app did not build before. The Android app built, but the value was new again after every update of the screen.

A `let` that starts as `null` or `[]` in a component now has the type you declared: `let last: User | null = null`.

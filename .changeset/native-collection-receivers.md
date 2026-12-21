---
'@pyreon/native-compiler': patch
---

Native: `Map` / `Set` locals and annotations build and are judged by the ownership check.

- A `Map<K, V>` / `Set<T>` (or `ReadonlyMap` / `ReadonlySet`) type annotation lowers to `PyreonMap` / `PyreonSet` on Swift and `MutableMap` / `MutableSet` on Kotlin in every position (a file-scope binding, a parameter, a field, a return type), where it was emitted as written and failed to build (#5169). A file-scope `Map` / `Set` is a Swift `var`, so `set` / `add` on it builds.
- The ownership check now knows a local holds a `Map` / `Set` from a helper with no return type, a ternary, a field of a typed parameter and a destructured field (#5172). Such a local becomes a Swift `var`, so `m.set(…)` builds and gives the web value, and its write is named where another binding may hold the same collection (a ternary of two locals, a helper that returns its parameter). A collection local changed in place that the check cannot follow stays a `let` and is named, instead of failing the build with no warning.
- The collection a `forEach` callback is handed (`m.forEach((v, k, all) => all.set(…))`) is the receiver itself, so its write is named; a parameter shadows the file's array or collection of the same name (#5178).
- An object literal in an optional position (`f({ items: [1] })` where `f(o: O | undefined)`) is built as that type, not as another interface with the same fields (#5198).

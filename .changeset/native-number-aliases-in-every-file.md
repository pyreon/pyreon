---
"@pyreon/native-compiler": patch
---

`type Double = number` is a Double on iOS and Android however many files of an app declare it. With 0.63.0 a second file with the same alias turned the fields of both into whole numbers, so an answer with a fraction in one of them could not be read: in clients written by lathe, the events of a stream and the bodies and results of mutations. The same holds for `Int`, `Float`, `Long`, `Bool`, `Boolean` and `String`.

- `Float` is a Double and `Long` is the 64-bit whole number, on both targets. Before, code that calculated with a `Float` or showed it did not compile.
- Another type with such a name (`interface Double { … }`) is `Double_` in native code, and no longer hides the number type of Swift or Kotlin.

Upgrade: none.

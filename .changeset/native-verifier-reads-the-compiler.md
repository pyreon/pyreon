---
"@pyreon/lathe": patch
---

`--strict-native` reads every sentence in which the native compiler says that a build fails. It knew "does NOT compile" and a few others. A module with one of the other wordings ("fails to compile", "will not compile", "the native build fails") was reported as `lowers` where `swiftc` and `kotlinc` are not installed. A type that builds on Android and cannot be decoded there, such as free-form JSON, is `broken` with `kotlinc` too.

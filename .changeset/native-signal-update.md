---
"@pyreon/native-compiler": patch
"@pyreon/store": patch
---

`signal.update(fn)` writes what `fn` gives on iOS and Android when `fn` has several statements (a constant, a loop, an early `return`), also for a field of a store.

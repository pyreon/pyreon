---
'@pyreon/native-compiler': patch
'@pyreon/native-cli': patch
'@pyreon/store': patch
---

A declaration exported by another `.tsx` file of a native app is now resolved instead of treated as unknown. An imported component receives its `on*` callbacks, spreads, render props and children like a same-file one (Swift arguments in declaration order, its inline prop structs by their own names). An exported `const`, `let` or view helper is declared module-visible (Swift `let`, Kotlin `internal val`) so the importing file can read it, and is typed there. A store imported from the file that defines it reads that file's singleton, inline or bound, including inside a `bearer(() => …)` token. An aliased import, a value from a `.ts` module and an unresolved import are named; `build` and `check` name a module-visible name two files declare.

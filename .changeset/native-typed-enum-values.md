---
'@pyreon/native-compiler': patch
---

A value typed as a string-literal union (an enum natively) is emitted as the enum case wherever the type is written: a `const` / `let` annotation in a component or helper (`const m: Mode = 'off'`), `'on' as Mode`, `computed<Mode>(…)`, a component prop, and a helper argument; a module `const` holding a case reads as that case there. Before, these emitted a String that the enum-typed parameter, prop or field rejected at compile time.

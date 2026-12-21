---
'@pyreon/compiler': patch
---

A file that binds its own `parseInt`, `Math`, `JSON` or another name the compiler treats as a pure global call no longer gets that call set once. `parseInt('abc')` or `Math.max(1, 2)` with literal arguments counted as a static value even when the file declared, imported or took a parameter of that name; a local one returning an accessor was set once and never updated, while the h() path bound it live. The static-call shortcut now applies only when the file never rebinds the root name (a member read like `Math.max` or a call is a use of the global; a declaration, import, parameter or rest element is a rebinding) (#5244).

Both backends read JS whitespace (NBSP, `\v`, U+FEFF, U+2028, …) and comments the same way in this check, so a declaration like `function /* c */ parseInt(…)` counts as a rebinding, and the two backends emit identical output.

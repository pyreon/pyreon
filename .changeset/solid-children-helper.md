---
'@pyreon/solid-compat': patch
---

`children()` has `toArray()`, calls functions at any depth and makes one list of nested ones, as in Solid. A component that uses it renders again when a function child reads something new; before, `{() => count()}` as the only child stayed at its first value.

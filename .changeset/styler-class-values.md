---
'@pyreon/styler': patch
'@pyreon/unistyle': patch
'@pyreon/elements': patch
---

A styled component takes the same `class` values as a plain element: text, a list, an object, a mix of them, or an accessor. A list used to be written as `a,false,b` and an object as `[object Object]`. This holds for `styled()` and every component built on it, for `cpseStyled` and for the `className` of `Util`, on the client and on the server (#5412).

`cpseStyled` also keeps every other live prop live, and writes no empty `class` attribute when there is no class.

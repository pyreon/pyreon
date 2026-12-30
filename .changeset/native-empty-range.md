---
'@pyreon/native-compiler': patch
---

A count loop whose end lies below its start runs no turn on iOS, as on the web and on Android: `for (let i = 1; i < xs.length; i++)` over an empty list, `for (let i = 1; i <= n; i++)` with `n` 0, `Array.from({ length: n - 1 }, …)` with `n` 0.

Two shapes beside it build on iOS: the index of `Array.from({ length: n }, (_, i) => 'row ' + i)` joined with text in a function outside a component, and a field that is called `length` (`type Track = { length: number }`).

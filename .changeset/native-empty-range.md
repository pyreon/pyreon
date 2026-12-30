---
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

The end of a count loop, and the length of a new list or text, is any number on iOS and Android, as on the web:

- An end below the start runs no turn: `for (let i = 1; i < xs.length; i++)` over an empty list, `for (let i = 1; i <= n; i++)` with `n` 0.
- A fraction is an end of its own: `for (let i = 1; i <= n / 2; i++)` with `n` 5 counts 1, 2. `0 / 0` runs no turn.
- `Array.from({ length: Math.ceil(total / size) }, …)`, `Array(n).fill(v)`, `text.repeat(n)`, `padStart(n)` and `padEnd(n)` take a fraction (cut) and a number below zero (nothing added).

Two shapes beside it build on iOS: the index of `Array.from({ length: n }, (_, i) => 'row ' + i)` joined with text in a function outside a component, and a field that is called `length` (`type Track = { length: number }`).

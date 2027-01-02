---
'@pyreon/native-compiler': patch
---

`flatMap` with an early `return []` gives one flat list on iOS, as on the web and on Android: `rows.flatMap((row) => { if (row.done) return []; return [row.id] })`. An early `return []` says nothing of the items, so the type comes from the other `return`s, also after a test like `if (row.k === undefined) return []`.

`[1, 2].flatMap((n) => [n / 2, 1])` gives a list of fractions on iOS: a whole number beside a fraction does not change the type.

A callback of `flatMap` that returns `undefined` or `null` stops the build with a message: on the web the nil is an item of the result, and iOS and Android take lists only.

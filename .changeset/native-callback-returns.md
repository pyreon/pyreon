---
'@pyreon/native-compiler': patch
---

`flatMap` with a function that returns at several places gives one flat list on iOS, as on the web and on Android: `rows.flatMap((row) => { if (row.done) return []; return [row.id] })`. An early `return []` says nothing of the items, so the type comes from the other `return`s, also after a test like `if (row.k === undefined) return []`.

`map` and `flatMap` take their type from all of their `return`s. A list of fractions that starts with a `0` or a `[]` is a list of fractions in both apps, and `map` can give `null` on iOS.

---
'@pyreon/native-compiler': patch
---

On iOS and Android a value with a declared type (an interface or an object type), or an object literal without one (`const LIMITS = { max: 9 }`), is read and written by a key that is known when the code is compiled: `r['name']`, `r[KEY]` with `const KEY = 'name'`, and `r[KEYS.name]` with `const KEYS = { name: 'name' } as const` are the field `r.name`. On such a value a key that is only known when the app runs, a constant of another file, or a key that no field has now gets a warning with the file and what to write instead. That includes a table without a type: write `const LABELS: Record<Status, string> = { … }` and `LABELS[job.status] ?? ''`. Where nothing declares the type, for example a row that a library gives to a callback, write `row.name`.

An object literal that goes to a `Record` after its declaration is one: `r = { a: 1 }`, `q ?? {}`, `rows.push({ a: 1 })`, `ok ? { a: 1 } : {}`, `[...rows, { a: 1 }]`. Before, it was a type with these fields, which did not build there. The warning about an empty object literal now appears only where nothing says its type, so not for `signal<Options>({})`.

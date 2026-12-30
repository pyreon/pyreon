---
'@pyreon/native-compiler': patch
---

On iOS and Android a value with a declared type (an interface or an object type) is read and written by a key that is known when the code is compiled: `r['name']`, `r[KEY]` with `const KEY = 'name'`, and `r[KEYS.name]` with `const KEYS = { name: 'name' } as const` are the field `r.name`. On such a value a key that is only known when the app runs, or that no field has, now gets a warning with the file and what to write instead. Where nothing declares the type, for example a row that a library gives to a callback, write `row.name`.

`{}` that is given to a `Record` after its declaration (`r = {}`, `q ?? {}`) is an empty record. The warning about an empty object literal now appears only where nothing says its type, so not for `signal<Options>({})`.

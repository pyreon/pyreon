---
'@pyreon/native-compiler': patch
---

On iOS and Android a value with fixed fields is read and written by a key that is known when the code is compiled: `r['name']`, `r[KEY]` with `const KEY = 'name'`, and `r[KEYS.name]` are the field `r.name`. This did not build. A key that is only known when the app runs, or that no field has, now gets a warning with the file and what to write instead.

`{}` that is given to a `Record` after its declaration (`r = {}`, `q ?? {}`) is an empty record. The warning about an empty object literal now appears only where nothing says its type; it also appeared for `signal<Options>({})` and other places that build.

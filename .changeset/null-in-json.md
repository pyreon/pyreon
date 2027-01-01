---
'@pyreon/native-compiler': patch
'@pyreon/native-cli': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
'@pyreon/validation': patch
---

On iOS and Android a `null` in a field is written into JSON as `null`, as on the web: `{ note: string | null }` gives `{"note":null}`, and `JSON.stringify({ note: null })` builds. This covers `JSON.stringify`, request bodies, stored values and the data of a `<WebView>`. A field that may be `undefined` (`note?: string`) is still left out. On iOS a schema says it the same way: `s.string().nullable()` is written as `null`, and `.optional()` and `.nullish()` are left out.

Upgrade: manual — a request body that is typed with `T | null` now sends `null` where the app sent no such key, as your web app does. Check that the server takes it, or type the field `?: T`. A field typed `note?: string | null` can hold both, and a native build cannot tell them apart: it is left out as before, and `JSON.stringify` of such a type, or the data of a `<WebView>`, gives a warning that names the field. Type it with one of the two.

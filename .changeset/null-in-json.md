---
'@pyreon/native-compiler': patch
'@pyreon/native-cli': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

On iOS and Android a `null` in a field is written into JSON as `null`, as on the web: `{ note: string | null }` gives `{"note":null}`, and `JSON.stringify({ note: null })` builds. This covers `JSON.stringify`, request bodies, stored values and the data of a `<WebView>`. A field that may be `undefined` (`note?: string`) is still left out.

Upgrade: a field typed `note?: string | null` can hold both, and a native build cannot tell them apart. It is left out as before, and `JSON.stringify` of such a type gives a warning that names the field. Type it with one of the two.

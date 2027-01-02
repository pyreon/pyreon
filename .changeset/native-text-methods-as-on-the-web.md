---
"@pyreon/native-compiler": patch
"@pyreon/native-runtime-swift": patch
"@pyreon/native-runtime-kotlin": patch
---

On iOS `startsWith`, `endsWith` and `includes` answer as on the web, and so do the other text methods that search for a text.

Swift compares whole visible characters, the web compares code units. `'e\u0301'.startsWith('e')`, an `e` with a combining accent, is `true` on the web and was `false` on iOS. An empty search text was not found there either: `rows.filter((r) => r.name.includes(search()))` with an empty search box showed every row on the web and none on iOS.

**iOS**

- `startsWith`, `endsWith`, `includes`, `indexOf`, `lastIndexOf`, `replace`, `replaceAll` and `split` compare code units, with and without a position. A position counts as `.length` does.
- `lastIndexOf` on a text, and `note?.replace(a, b)` on a text that may be missing, build now.

**Android**

- `lastIndexOf` with a position builds now, and with an empty search it gives the web's answer.
- `split('')` of a text that may be missing, and of a field without a declared type, has no empty piece at each end.
- `note?.localeCompare(it)`, where `it` is a parameter of your own, compares with that parameter.

**Both**

- `replace` and `replaceAll` read `$$`, `$&`, `` $` `` and `$'` in the replacement as the web does.
- A value in a message of a chart that holds `$&` or `$$` is read as on the web.

`===` between two texts is unchanged.

Upgrade: none

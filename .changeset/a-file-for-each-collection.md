---
"@pyreon/hooks": patch
---

On iOS and Android each collection of `useDatabase()` has a file of its own, whatever characters its name has.

Upgrade: a collection whose name has other characters than a to z, A to Z, 0 to 9, `-` and `_` gets a new file name, `my=0020list.json` for `my list` (before: `my%20list.json`). The app moves the file at the first use, so its records stay. Native code of your app that deletes or reads the file by its name needs the new one.

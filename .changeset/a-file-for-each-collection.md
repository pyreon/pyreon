---
"@pyreon/hooks": patch
"@pyreon/native-compiler": patch
---

On iOS and Android each collection of `useDatabase()` has a file of its own, whatever characters its name has.

Upgrade: none for a collection whose name has only the characters a to z, A to Z, 0 to 9, `-` and `_`. Any other gets a new file name, `my=0020list.json` for `my list` (before: `my%20list.json`), and the app moves the file at the first use, so its records stay.

- Native code of your app that deletes the file by its name has to delete both: the file has the old name until the collection is used.
- When two names had one file before, the one that is used first gets all its records. The other one starts empty.
- After a step back to an earlier version of the app such a collection is empty there, and what is saved there is not read after the next update.

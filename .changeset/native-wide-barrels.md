---
'@pyreon/native-compiler': patch
---

An import from a barrel (`index.ts`) with many `export *` lines resolves on iOS and Android, whichever line it comes from. Before, only the first ones were followed, and a hook or a component from a later one was reported as not found.

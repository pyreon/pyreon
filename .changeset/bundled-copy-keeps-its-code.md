---
"@pyreon/vite-plugin": patch
---

A package that has a copy of Pyreon in its own file, for example a widget built as one minified file, keeps all it needs in an app that only mounts. Until now such a widget lost the code that takes over the query data of a server-rendered page, and loaded that data again.

Upgrade: none.

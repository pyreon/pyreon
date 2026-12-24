---
'@pyreon/core': patch
'@pyreon/runtime-server': patch
---

Two names of a vendor in a style object work, in the browser and in the HTML of a server.

- `WebkitLineClamp: 2` stays `2`. It became `2px`, which browsers refuse, so the text was not cut.
- `msOverflowStyle` becomes `-ms-overflow-style`, with the first dash, as in React. The same holds for every name that starts with `ms` and a capital letter, also in `toKebabCase()`.

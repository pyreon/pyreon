---
'@pyreon/server': patch
'@pyreon/zero': patch
---

Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), and zero's client build puts `island()` and the encoder in an `island` chunk that loads only with an island that renders another `island()` in the browser: 1,147 B gzip less JavaScript on most pyreon.dev pages.

---
'@pyreon/server': patch
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), `@pyreon/server`'s `lib/` build puts `island()` and the encoder in an `island` chunk apart from the decoder, and zero's client build loads that chunk only with an island that renders another `island()` in the browser. Whether the app resolves `@pyreon/server` from `src/` or `lib/`, hydration ships the decoder alone: 1,147 B gzip less JavaScript on most pyreon.dev pages.

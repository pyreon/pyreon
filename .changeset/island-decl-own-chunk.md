---
'@pyreon/server': patch
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

Islands-only pages no longer download `island()` and the island prop encoder with the islands runtime. The decoder moved to its own module (`island-decode.ts`), `@pyreon/server`'s `lib/` build puts `island()` and the encoder in an `island` chunk apart from the decoder, and zero's client build loads that chunk on demand: with an island that renders another `island()` in the browser, and on a page that activates a server island (its marker code uses the encoder). Whether the app resolves `@pyreon/server` from `src/` or `lib/`, plain island hydration ships the decoder alone: about 1,360 B gzip less JavaScript on most pyreon.dev pages.

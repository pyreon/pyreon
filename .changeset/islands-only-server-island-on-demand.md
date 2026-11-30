---
'@pyreon/zero': patch
'@pyreon/server': patch
---

Islands-only pages (`export const hydrate = 'islands'`) ship less JavaScript and behave the same in `vite` dev as in production.

- The code the client entry and the islands share (the signal core and everything the islands runtime needs) now lives in ONE `islands-runtime` chunk that the entry and every island import. Before, a module the entry used too (an app's own colour mode or store) was copied into the entry, and every island imported the reactive core from two chunks.
- An islands-only page no longer downloads the server-island code unless it has a server island: zero loads the marker activation on demand, and the client build puts it in a `server-island` chunk of its own. The route base for server islands an island renders later is still set on every islands-only page.
- `vite` dev now server-renders islands-only pages in every server-rendered mode (`ssg`, `isr`, `auto`), not only `ssr`, so dev boots only their islands instead of mounting the whole app into the shell. The dev render also no longer fails with "Multiple instances" when a lazy route module reaches a package the Vite config process already loaded.
- `@pyreon/server` keeps the server-island base (`setServerIslandBase`) in a module of its own (a base that is not a root-relative path is now ignored where a marker reads it, with the same dev warning) and builds `server-island.ts` as a lib chunk of its own. No API change.

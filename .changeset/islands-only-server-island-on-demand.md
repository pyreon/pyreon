---
'@pyreon/zero': patch
'@pyreon/server': patch
'@pyreon/reactivity': patch
---

Islands-only pages (`export const hydrate = 'islands'`) ship less JavaScript and behave the same in `vite` dev as in production.

- When every page is islands-only, the code the client entry and the islands share (the signal core and the rest of the runtime) lives in ONE `islands-runtime` chunk that the entry and every island import. Before, a module the entry used too (an app's own colour mode or store) was copied into the entry, and every island imported the reactive core from two chunks.
- In an app with app pages, the DOM runtime and the reactive core are a `pyreon-runtime` chunk of their own, apart from the island hydration code: an app page no longer downloads the island hydrator (about 5.5 KB gzip on zero's islands-only fixture).
- Server-island support is compiled out of zero's islands-only client when nothing in the build can declare a server island: neither the app's source nor any dependency that depends on `@pyreon/server` / `@pyreon/zero` imports `serverIsland` (`__ZERO_SERVER_ISLANDS__`). New `zero({ serverIslands: true })` keeps it unconditionally. A server island the scan cannot see (reached through a dynamic import) fails its page's server render with a `[Pyreon]` error naming that option, never a marker that silently stays on its fallback. Where it is used, the activator loads on demand, from a `server-island` chunk of its own, only on a page that has a server island.
- `vite` dev now server-renders islands-only pages in every server-rendered mode (`ssg`, `isr`, `auto`), not only `ssr`, so dev boots only their islands instead of mounting the whole app into the shell. A lazy route module that reaches a package the Vite config already loaded no longer fails the dev render with "Multiple instances": each package loaded with the config may register one more location (the SSR graph's copy); any other duplicate still throws (`allowSecondCopyOfRegistered` from `@pyreon/reactivity`, next to `withSilent`).
- `@pyreon/server` keeps the server-island base (`setServerIslandBase`) in a module of its own and builds `server-island.ts` as a lib chunk of its own. No API change.

---
'@pyreon/query': patch
'@pyreon/vite-plugin': patch
'@pyreon/compiler': patch
---

`@pyreon/query`'s server request scoping no longer ships to browsers. The package now has two entries with the same exports, classes and types: the default entry installs the request scoping at load (Node, Bun, Deno, Vite SSR, and Cloudflare / Vercel Edge through the `workerd`, `worker` and `edge-light` conditions, which come before `browser`), and the `browser` export condition resolves a build without it. Browser bundles shrink from about 5965 B to 4812 B gzipped. Server behaviour is unchanged: a custom server using `renderToString` stays protected with no extra import. If a server build resolves `browser` anyway, the first request that reaches a client throws `[Pyreon] @pyreon/query's browser build is running on a server` instead of sharing data between visitors (`@pyreon/compiler`'s `diagnoseError` explains it). One browser-only difference: `shareAcrossRequests` already had no effect in a browser, and giving one cache to a `shareAcrossRequests` client and a request-scoped one no longer throws there (it still throws on the server).

`@pyreon/vite-plugin` keeps Vite's default client resolve conditions (`module`, `browser`, `development|production`) next to `bun`. Setting `resolve.conditions` to `['bun']` replaced them, so client bundles of Pyreon apps resolved every dependency's server build instead of its `browser` build.

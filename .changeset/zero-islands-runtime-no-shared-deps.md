---
'@pyreon/zero': patch
---

In an app with both app pages and islands-only pages, app pages no longer load the island hydration code. The `islands-runtime` chunk group took its modules' dependencies along, so a module the app client shares with the island code (zero's own object-literal check, `@pyreon/core`'s environment flags) landed in it, and every app page imported it from there. With Vite 8.4 / Rolldown 1.3 this happened on zero's islands-only fixture (app page about 65.5 KB gzip, now 60.7 KB). The group now takes only `@pyreon/server/client` and zero's `client-islands`; a shared module gets a chunk of its own.

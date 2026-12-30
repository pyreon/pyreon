---
"@pyreon/query": patch
"@pyreon/vite-plugin": patch
---

An app with `@pyreon/query` that only mounts in the browser is about 0.4 KB (gzip) smaller when `@pyreon/vite-plugin` builds it: the code that takes over the query data of a server-rendered page is left out. It stays in every app that calls `hydrateRoot`, also from a chunk that is loaded later, in every app with `@pyreon/server` or `@pyreon/zero` among its dependencies, and in one with a package that has a copy of Pyreon in its own file.

Upgrade: if your app calls `mount()` on pages that `@pyreon/server` renders from another project, name `@pyreon/server` in the app's `package.json`, or start with `hydrateRoot`. Otherwise the page loads its queries again.

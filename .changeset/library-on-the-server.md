---
"@pyreon/vite-plugin": patch
"@pyreon/zero": patch
"@pyreon/zero-content": patch
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
"@pyreon/runtime-server": patch
---

A component library from npm that is built on Pyreon renders on the server, in development and in every build. It needs no setting: list the library in the `package.json` of your app.

`zero build` with a server or static pages finds your files as the browser build does: `resolve.alias`, `resolve.tsconfigPaths` and `resolve.preserveSymlinks` of your Vite config count there too. An app with an alias could only be built with `mode: 'spa'`. `ssr.noExternal` and `ssr.external` reach the server bundle as well.

When two copies of `@pyreon/core` meet in development, the message says so and names the file of each. On a server it was "Cannot convert a Symbol value to a string".

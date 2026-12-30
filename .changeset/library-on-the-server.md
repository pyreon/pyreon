---
"@pyreon/vite-plugin": patch
"@pyreon/zero": patch
"@pyreon/core": patch
"@pyreon/runtime-dom": patch
"@pyreon/runtime-server": patch
---

A component library from npm that is built on Pyreon renders on the server, in development and in every build. It needs no setting: list the library in the `package.json` of your app.

`ssr.noExternal` and `ssr.external` of your Vite config reach the server bundle of `zero build`.

When two copies of `@pyreon/core` meet in development, the message says so and names the file of each. On a server it was "Cannot convert a Symbol value to a string".

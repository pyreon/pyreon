---
"@pyreon/vite-plugin": patch
"@pyreon/zero": minor
"@pyreon/zero-content": patch
"@pyreon/core": patch
"@pyreon/compiler": patch
"@pyreon/runtime-dom": patch
"@pyreon/runtime-server": patch
---

A component library from npm that is built on Pyreon renders on the server, in development and in every build. It needs no setting: list the library in the `package.json` of your app.

`zero build` uses the app's Vite config for the server too, as the dev server does. That is new for `resolve.alias` (an app with an alias could only be built with `mode: 'spa'`), `define`, `resolve.extensions`, `resolve.dedupe`, `resolve.preserveSymlinks`, `assetsInclude`, `experimental.renderBuiltUrl`, everything under `ssr` and `environments.ssr`. What describes the files of the browser (`build`, `input`) or the dev server stays out. So does a `define` of the whole `process.env`, which many apps have for the browser: the server still sees `PORT` and the other variables of its host. `content.config.ts` gets the same settings in a build. When the host has no `node_modules` (an edge runtime, Vercel), its bundle holds every package, and the build says so if `ssr.external` names one.

When two copies of `@pyreon/core` meet in development, the message says so and names the file of each. On a server it was "Cannot convert a Symbol value to a string".

Upgrade: manual — look at your Vite config if it has one of these, because they count on the server now. A `define` for the browser alone, such as `global: 'window'`: put it under `environments.client.define`. An alias to the browser version of a package: point it at a version for both sides, or make it a plugin for the `client` environment. `experimental.renderBuiltUrl`: an address that it returns is now in the pages from the server too; code for the browser (`{ runtime: 'window.…' }`) stays there, and the server keeps the default address. If a library on Pyreon needs a package with a native addon that your app does not have, the build stops and names the version to install. A plugin that repeated your Vite settings for the server build can go.

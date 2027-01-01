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

`zero build` uses the app's Vite config for the server too, as the dev server does. That is new for `resolve.alias` (an app with an alias could only be built with `mode: 'spa'`), `define`, `resolve.extensions`, `resolve.dedupe`, `resolve.preserveSymlinks`, `assetsInclude`, `experimental.renderBuiltUrl`, everything under `ssr` and `environments.ssr`. Only what describes the files of the browser (`build`, `input`) or the dev server stays out. `content.config.ts` gets the same settings in a build. When the host has no `node_modules` (an edge runtime, Vercel), its bundle holds every package, and the build says so if `ssr.external` names one.

When two copies of `@pyreon/core` meet in development, the message says so and names the file of each. On a server it was "Cannot convert a Symbol value to a string".

Upgrade: manual — only for an app with a `define` that is meant for the browser alone: it counts on the server now, so put it under `environments.client.define`. A plugin that repeated your Vite settings for the server build can go.

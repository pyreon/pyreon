---
'@pyreon/vite-plugin': minor
'@pyreon/zero': minor
'@pyreon/atlas': patch
---

A package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) is read from that source everywhere: in the browser, on the dev server, in a web worker and in every server bundle, on each host. The package need not be built. Set `PYREON_DISABLE_LINKED_SOURCE=1` to read its built files instead.

An installed package gives the file for the place the code runs in. A browser gets its `browser` file, or the one under `import`, and no longer the one for the Bun runtime, as with `react-dom/server`. The plugins do not add `bun` to `resolve.conditions` any more.

`atlas scan` and `atlas verify` mount components with the framework files that Atlas itself runs with, under Node as under Bun.

Upgrade: manual — an app that wants the `bun` files of installed packages in its browser bundle sets `resolve: { conditions: ['bun'] }` in its own Vite config.

---
'@pyreon/vite-plugin': minor
'@pyreon/zero': minor
'@pyreon/atlas': patch
---

A package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) is read from that source by each import and `require()`: in the browser, on the dev server, in a web worker and in every server bundle. In browser code, `new URL('@acme/ui/work', import.meta.url)` leads to it too. The package need not be built, except for what a stylesheet takes from it: `url()` and `@import` lead to the built file, and without one a picture or a font is missing. On the dev server, an installed package that imports a linked one shares the copy of the app.

Does a package of yours keep a real build for the Bun runtime under `bun`, one that imports `bun:sqlite` for example? Give it a `node` entry beside that one. Then `bun` counts as a choice of the runtime, and the browser and the dev server take the file for the place the code runs in too. The names that a package gives itself in `imports` work in the same way, and in the package that is the root of the build `bun` under such a name is always a choice of the runtime. A package counts as linked when its real path is outside `node_modules`, so in a workspace that lies below a folder of that name none does.

An installed package gives the file for the place the code runs in. A browser gets its `browser` file, or the one under `import`, and no longer the one for the Bun runtime, as with `react-dom/server`. The plugins do not add `bun` to `resolve.conditions` any more.

`atlas scan` and `atlas verify` mount components with the copy of the framework that the project has, in the files that Node takes, or Bun when Atlas runs with it.

Upgrade: manual — an app that wants the `bun` files of installed packages in its browser bundle sets `resolve: { conditions: ['bun'] }` in its own Vite config.

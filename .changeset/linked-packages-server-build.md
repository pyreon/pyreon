---
'@pyreon/vite-plugin': patch
---

`vite build --ssr`: a package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) gives that source to the server bundle, as it does to the browser. The server used to get the built file, which could be older, and the build stopped when there was none.

Does a package of yours keep a real build for the Bun runtime under `bun`? Give it a `node` entry beside that one (`"exports": { "bun": "./dist/bun.js", "node": "./dist/node.js" }`). Then `bun` counts as a choice of the runtime and not as the source, and a server that runs in Node gets the file for Node. The names that a package gives itself in `imports` work in the same way (`"#driver": { "bun": "bun:sqlite", "node": "better-sqlite3" }`). In the package that is the root of the build, `bun` under such a name is always a choice of the runtime, with or without a `node`.

When a linked package names a file under `bun` that does not exist, the build still takes the built one, and now warns about it.

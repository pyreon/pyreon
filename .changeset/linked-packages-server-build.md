---
'@pyreon/vite-plugin': patch
---

`vite build --ssr`: a package that is linked from your workspace and exports its source under `bun` (`"exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }`) gives that source to the server bundle, as it does to the browser. The server used to get the built file, which could be older, and the build stopped when there was none.

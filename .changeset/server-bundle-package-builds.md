---
'@pyreon/zero': minor
'@pyreon/mcp': patch
---

A server bundle holds the npm packages that the server cannot import by name, such as those that only another package installs under pnpm. Where such a package has several builds, the bundle now takes the one for its runtime: Node on Node and Netlify, a worker on Cloudflare, Bun on Bun. An adapter of your own names its runtime with `capabilities: { conditions: ['…'] }`. Without it, the bundle takes the builds for a worker when the adapter says `edgeRoutes: 'native'`, and those for Node otherwise.

A package that is linked from your workspace and exports its source under `bun` gives that source to every server bundle, as it does to the browser. On Vercel the function used to take its built file, and the build stopped when there was none. You no longer have to build such a package before the app.

Upgrade: none

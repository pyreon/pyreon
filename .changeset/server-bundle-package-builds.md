---
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

A server bundle holds the npm packages that the server cannot import by name, such as those that only another package installs under pnpm. Where such a package has several builds, the bundle now takes the one for its runtime: Node on Node and Netlify, a worker on Cloudflare, Bun on Bun. A package that is linked from your workspace gives its source, as it does in the browser. An adapter of your own names its runtime with `capabilities: { conditions: ['…'] }`. Without it, the bundle takes the builds for a worker when the adapter says `edgeRoutes: 'native'`, and those for Node otherwise.

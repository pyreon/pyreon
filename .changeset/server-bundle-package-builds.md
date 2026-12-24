---
'@pyreon/zero': patch
'@pyreon/mcp': patch
---

A server bundle holds the npm packages that the server cannot import by name, such as those that only another package installs under pnpm. Where such a package has several builds, the bundle now takes the one for its runtime: Node on Node and Netlify, a worker on Cloudflare, Bun on Bun. An adapter of your own names its runtime with `capabilities: { conditions: ['…'] }`; without it, it is Node.

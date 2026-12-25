---
'@pyreon/zero': patch
---

Vercel: an import of a `@pyreon/*` package that does not resolve stops the build with every package manager, also when pnpm or Bun's isolated installs keep the package in a folder of its own such as `node_modules/.pnpm`.

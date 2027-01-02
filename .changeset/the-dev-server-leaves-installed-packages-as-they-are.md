---
"@pyreon/vite-plugin": patch
---

On a dev server every `@pyreon/*` package that is installed for the app stays out of Vite's dependency pre-bundling, also one that its `package.json` does not list, one that another package brought (pnpm and Bun's isolated installs put those where the app does not see them), a package further up in a workspace, and with a `root` below the `package.json`. The CommonJS libraries that such a package needs in the browser are found the same way, through any package.

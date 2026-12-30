---
"@pyreon/vite-plugin": patch
---

On a dev server every `@pyreon/*` package that is installed for the app stays out of Vite's dependency pre-bundling, also one that its `package.json` does not list, a package further up in a workspace, and with a `root` below the `package.json`. `@pyreon/zero` does the same already, and both ask one function for the list now.

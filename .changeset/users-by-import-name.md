---
'@pyreon/vite-plugin': patch
'@pyreon/zero': patch
---

An app that uses `@pyreon/auth` without signing anybody in with it is built without the code of a sign-out

The build looks at what is imported from `@pyreon/auth`. `createAuth`, `useOidc`, all of the package (`import *`, `export *`, `import()`) and an entry it does not know keep the code, as before. `createGuard`, `signSession`, `totp` and the rest have nothing to clear, so an app that uses only those gets smaller: a small zero app with `createGuard` by 1.9 KB gzipped, a plain Vite app by 0.2 KB. When the `package.json` lists `@pyreon/auth` and no source names it (an alias, a virtual module, a script in the HTML), the code stays. `zero({ users: true })` and `pyreon({ users: true })` always keep it.

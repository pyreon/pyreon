---
"@pyreon/cli": patch
"@pyreon/lint": patch
---

`pyreon check --fix` and `pyreon doctor --fix` no longer rewrite React code to signals in an app with `pyreon({ compat })`. React is what such an app is written in, so its hooks, `className` and `onChange` are no findings there either. The commands read the option in the Vite config. A package without one goes by the compat package in its `package.json`.

A file that begins with `/** @jsxImportSource @pyreon/core */` is still checked and migrated. One that begins with `/** @jsxImportSource @pyreon/react-compat */` stays as it is in any project.

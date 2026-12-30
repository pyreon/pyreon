---
"@pyreon/vite-plugin": patch
---

The dev server finds the packages of an app at its start also when no `tsconfig.json` sets `jsxImportSource`, as in a JavaScript app. It looked for React's JSX runtime there, printed "Failed to run dependency scan", and bundled the packages at the first request.

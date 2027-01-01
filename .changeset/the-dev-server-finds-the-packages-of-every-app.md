---
"@pyreon/vite-plugin": patch
---

The dev server finds the packages of an app at its start also when no `tsconfig.json` sets `jsxImportSource`, as in a JavaScript app. It looked for React's JSX runtime there, printed "Failed to run dependency scan", and bundled the packages at the first request. The plugin gives the setting for this, as it does for the files that are served and built: a value that an app has for `optimizeDeps.rolldownOptions.transform.jsx` is replaced.

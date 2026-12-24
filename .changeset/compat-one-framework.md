---
'@pyreon/vite-plugin': patch
---

With `pyreon({ compat })` the server never loads the original framework, also when it is installed. The dev server rendered with the real `react` whenever it was in `node_modules` ("Cannot read properties of null (reading 'useState')"), and a React library was loaded with the real `react` in the dev server and in a built one. The plugin now finds the framework and the libraries on top of it, CommonJS ones included, also when only a path of them is imported (`use-sync-external-store/shim` under SWR, `react-redux` and `zustand/traditional`). It finds them in a linked install (pnpm, Bun) too, and leaves out a path that leads nowhere on a server, such as one for types or for React Native. A package of your own workspace stays source, so an edit is seen; if it is CommonJS, list it in `ssr.optimizeDeps.include`, as in any Vite app. The same holds for Preact, Vue, Solid and Svelte.

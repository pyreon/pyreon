---
'@pyreon/dnd': patch
'@pyreon/meta': patch
---

`@pyreon/dnd` and `@pyreon/meta` load in Node without a bundler: in a script, in a server that keeps its packages outside its bundle, or in a test. Until now `import` ended with `ERR_UNSUPPORTED_DIR_IMPORT`. An app that is built with webpack can use them now, too. With the default conditions of Vite, Rollup and esbuild nothing changes.

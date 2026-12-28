---
"@pyreon/native-compiler": minor
"@pyreon/compiler": patch
"@pyreon/vite-plugin": patch
"@pyreon/attrs": patch
"@pyreon/charts": patch
"@pyreon/coolgrid": patch
"@pyreon/elements": patch
"@pyreon/feature": patch
"@pyreon/flow": patch
"@pyreon/form": patch
"@pyreon/hooks": patch
"@pyreon/http": patch
"@pyreon/kinetic": patch
"@pyreon/query": patch
"@pyreon/rocketstyle": patch
"@pyreon/state-tree": patch
"@pyreon/store": patch
"@pyreon/styler": patch
"@pyreon/table": patch
"@pyreon/toast": patch
---

The native compiler knows for every name of an app what it stands for: the export of a package (also behind an alias, a namespace import, or another package that passes it on), a declaration of the app with its file, a local variable, or nothing. The Swift and Kotlin output is the same.

A plugin of the native compiler reads it with `bindingOf(node)` from `@pyreon/native-compiler/plugin-api`.

`@pyreon/compiler/jsx-auto-imports` has the list of the elements that a `.tsx` file uses without an import. The Vite plugin and the native compiler read the same one.

Upgrade: manual — for authors of plugins of the native compiler. A plugin that returns IR of its own makes identifiers and elements with `madeIdentifier` and `madeElement`, and copies IR with `cloneIr` instead of `structuredClone`; the types of the two nodes ask for it.

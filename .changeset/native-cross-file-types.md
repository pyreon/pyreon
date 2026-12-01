---
'@pyreon/native-compiler': patch
'@pyreon/native-cli': patch
---

A type imported from another `.tsx` source file is declared once, by the file that declares it, instead of again in every importing file (an invalid redeclaration on iOS and Android). Imported interfaces, string unions and TS enums, re-exports through a barrel and the types an imported type names are resolved, and a render callback passed to a component from another file gets that component's parameter types. A string literal passed to an enum-typed helper parameter lowers to the enum case. `pyreon-native check --typecheck` now typechecks the app's whole Swift module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK, so `useFetch` and other co-located capabilities typecheck; `build` and `check` name a type that two files' output declares.

Who declares a cross-file type is decided by the files the build compiles (`EmitOptions.compiledModules`, which `build` and `check` pass): a type from a file outside the build (a `.ts` module or a `.tsx` outside `--source`) is declared by one importer, and a file compiled on its own declares what it imports. `check --typecheck` falls back to the macOS SDK when the iOS simulator SDK is missing and reports a compiler timeout as a result.

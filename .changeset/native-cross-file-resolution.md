---
'@pyreon/native-compiler': patch
'@pyreon/native-cli': patch
'@pyreon/store': patch
'@pyreon/http': patch
---

Native builds now resolve what each file's imports point to across the whole app, through one module index per build that every cross-file pass shares. A project that compiled before still compiles.

- An imported component receives its `on*` callbacks, spreads, render props and children like a same-file one (Swift arguments in declaration order, its inline prop structs by their own names).
- An exported `const`, `let` or view helper that another compiled file imports is declared module-visible (Swift `let`, Kotlin `internal val`) and typed in the importer. Every other export stays file-private, so two files exporting a common name (`TITLE`, `styles`, `config`) still build.
- A store imported from the `.tsx` file that defines it reads that file's singleton, inline or bound, including inside a `bearer(() => …)` token.
- A type imported from another file is declared once per build. A type from a module the build does not compile (a shared `types.ts`) is declared by the first compiled file that uses that type, so files importing different types of one module each declare their own.
- Imports through `tsconfig.json` / `jsconfig.json` `paths` and `baseUrl` (with `extends`) resolve like relative imports.
- A zero-argument call of an imported function or closure const keeps its call.
- Named instead of emitted as uncompilable code: an import under another name, a namespace import read as `UI.Panel`, a value from a `.ts` module or a file outside the build, an alias that resolves to no file, a hook call that no compiled file declares, and (in `build` and `check`) a name or type that two files declare.
- `pyreon-native check --typecheck` typechecks the app's whole Swift module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK, falls back to the macOS SDK and says so when the simulator SDK is missing, and reports a compiler timeout as a named result.
- The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.

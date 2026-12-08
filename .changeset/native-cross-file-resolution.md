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
- Imports through `tsconfig.json` / `jsconfig.json` `paths` and `baseUrl` resolve like relative imports, as TypeScript resolves them (`extends`, and a `references` layout such as Vite's `tsconfig.app.json`).
- A call of a module function or closure const keeps its call exactly where TypeScript's lexical scope resolves the name to it: a closer signal, computed, const, destructured prop, callback or loop parameter, handler local or `catch` parameter of that name is read instead, and a prop read as `props.fmt` shadows nothing (the function is then called through a file-private alias, since natively the prop is a bare name). A computed named like a helper was emitted as a call of the helper; a Swift `props.fmt + fmt()` did not compile.
- A `use*` function that does not return JSX is always treated as a hook, never as a component. A hook that no component inlines (in its own file or another compiled file of the build) is named instead of emitted as an uncompilable View.
- The Android nested-scroller check judges a component imported from another compiled file by the frames it really puts around its children, slots and render props, like a same-file one: a `<For>` passed into an imported wrapper that adds no bound inside a kept `<Scroll>`, a `<For>` row, a conditional or a render-prop callback (the #4970 screen with its data component in another file) is named, and one passed into an imported wrapper that caps its height (`maxHeight`) is no longer named. A component from a package or a plugin is judged as before.
- `pyreon-native check --source=<file or subdirectory>` knows the whole app source tree (`--app-source`, else the package's `src/` or the top-level folder holding the file, such as `app/`) and reports only on what `--source` names.
- Named instead of emitted as uncompilable code: an import under another name, a namespace import read as `UI.Panel`, a value from a `.ts` module or a file outside the build, an alias that resolves to no file, a hook call that no compiled file declares, and (in `build` and `check`) a name or type that two files declare.
- `pyreon-native check --typecheck` typechecks the app's whole Swift module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK, falls back to the macOS SDK and says so when the simulator SDK is missing, and reports a compiler timeout as a named result.
- The `@pyreon/http` advice for a middleware imported from the package root names the `@pyreon/http/middleware` subpath.

# @pyreon/native-cli

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

The `pyreon-native` binary — build orchestration for the Pyreon Multi-Target Compiler (PMTC). Wraps [`@pyreon/native-compiler`](../compiler/README.md) to walk a source directory, drive the compiler for one or both native targets, and wire the result into an Xcode/Gradle project. Published to npm — see [Native Packages](https://pyreon.dev/docs/native-packages) for where this fits among the other five packages behind PMTC.

You don't usually invoke this directly either — `@pyreon/create-multiplatform` scaffolds pre-build scripts that call it for you through the app's installed `@pyreon/native-cli` (`npx pyreon-native wire --ios-out=…` / `--android-out=…` on every build, `npx pyreon-native build --target=…` where the scaffold needs a one-shot emit). It's documented here, and in full on [Native Packages](https://pyreon.dev/docs/native-packages), for when you're debugging the pipeline or scripting it yourself.

## Commands

```text
pyreon-native build     --target=<ios|android|all> --source=<dir> --out=<dir>
pyreon-native check     [--target=<ios|android>] [--typecheck] [--watch] [--json] --source=<file|dir>
pyreon-native check     --lsp
pyreon-native assets    --target=<ios|android|web> --source=<dir> --out=<dir>
pyreon-native stage-web --target=<ios|android> --source=<dir> --out=<dir>
pyreon-native dev       --target=<ios|android> [--app=<dir>] [--device=<name|id>] [--once]
pyreon-native wire      [--app=<dir>] [--app-source=<dir>] [--android-out=<file>] [--ios-out=<dir>] [--json]
pyreon-native symbolicate <report.json> [--symbols=<dir>] [--mapping=<file>] [--dsym=<path>] [--retrace=<path>]
```

| Command | Does |
|---|---|
| `build` | Compiles a source tree to Swift and/or Kotlin, writing files. `--target=all` builds both, into `ios/` + `android/` subdirectories of `--out`. Each emitted file starts with a `// pyreon-source: <path>` comment naming the Pyreon source it came from. It is a comment, not a Swift `#sourceLocation`: the emit has no per-line map, so that directive would relabel every generated line as the same line number of the `.tsx`. |
| `check` | The **authoring-loop** command — runs the compiler for both targets **in memory**: no build, no xcodegen, no gradle, no file writes. Reports transform errors and unsupported-TypeScript-subset warnings per file. `--typecheck` additionally runs `swiftc -typecheck`, catching what a syntactically-clean emit can still get wrong. With `@pyreon/native-runtime-swift` installed it compiles the app's whole Swift module in one pass, as the iOS build does: every file's emit, the runtime and router, and the co-located Swift of every installed package (resolved like `wire`), against the iOS simulator SDK; each error is reported on its file. Without the runtime installed it checks file by file. `build` and `check` also name a type that two files' output declares (one module, so a redeclaration). `--lsp` runs the same checks as a stdio LSP server, so warnings arrive as editor diagnostics. |
| `assets` | Materializes bundled images and fonts into each platform's expected layout (`res/drawable*` on Android, an asset catalog entry on iOS). |
| `stage-web` | Stages a web bundle into the app so `<WebView src="…">` can load it from the app bundle — see [Multi-Platform (PMTC)](https://pyreon.dev/docs/multiplatform) for the WebView host. |
| `dev` | The on-device edit loop: watches the source, compiles it in memory, then rebuilds, reinstalls and relaunches on the booted simulator or emulator, skipping the native build when the emit is unchanged. A rebuild loop, not hot reload. `--once` runs one cycle and exits. See [Native Dev Loop](https://pyreon.dev/docs/native-dev-loop). |
| `wire` | Resolves an app's Pyreon native source roots (the base runtime/router + every co-located feature `native/swift`/`native/kotlin` directory) in a way that survives hoisting and non-flat installs, and writes the result where each platform's build reads it — see [Native Packages](https://pyreon.dev/docs/native-packages#why-four-of-them-ship-source) for the full mechanism. |
| `symbolicate` | Turns a `useCrashReporter()` report from a **release** build back into a readable stack. Android runs R8 `retrace` (Android SDK command-line tools, any OS) with that build's `mapping.txt`; iOS runs `atos` (Xcode, macOS only) with that build's dSYM over the report's raw return addresses. The symbols are looked up under `--symbols` (default `./symbols`, where the scaffold's release lanes retain them: `android/<version>-<buildNumber>/mapping.txt`, `ios/<version>-<buildNumber>/<App>.app.dSYM`) by the report's R8 mapping id or dSYM UUID; `--mapping` / `--dsym` name a file directly, `--retrace` the launcher. Symbols from a different build are refused (exit `2`), because retrace and atos would print a plausible but wrong stack. The readable stack goes to stdout. |

Exit codes: `0` success, `1` usage error, `2` the command failed — a compiler error on a source file for `build`/`check`, a failed copy for `assets`/`stage-web`, no matching symbols (or a missing tool) for `symbolicate`, or, for `wire`, a package that declares native sources whose directory is missing.

## Compiler plugins

Load local ESM modules with a default `CompilerPlugin` export. Paths resolve
from the working directory; quote paths containing spaces. Repeat `--plugin`
in the desired registration order. Modules are loaded once before compilation.
Use compiled JavaScript (`.mjs` or ESM `.js`) for the published Node binary.

```sh
pyreon-native build --target=all --source=./src --out=./generated --plugin=./plugins/native.mjs
pyreon-native check --source=./src --plugin=./plugins/native.mjs
pyreon-native check --source=./src --watch --plugin=./plugins/native.mjs
pyreon-native check --lsp --plugin=./plugins/native.mjs
```

Use the same plugin list for build and check/editor commands. The CLI supports
Swift/Kotlin outputs; additional backend targets are available through
`createCompiler()` in `@pyreon/native-compiler`. To use an installed plugin,
import and default-export it from a local adapter module. Explicit `--plugin`
files always load; packages can also ship their own plugin (next section).

### Package-owned plugins

A dependency that declares `"pyreon": { "native": { "plugin": "native/plugin.mjs" } }`
in its `package.json` ships its own native lowering. `build` and `check` find
it by walking the app's installed dependencies, development dependencies, and peers,
then each dependency's installed runtime dependencies and peers. Dependency
development tools are excluded, and canonical package paths bound traversal
and deduplicate symlinks. Plugins load LAZILY: only when a file under `--source` imports one of the
package's `modules` (`"pyreon": { "native": { "modules": [...] } }`, default the
package name, matched exactly or as a `name/subpath`). The import scan is a
conservative regex — it can over-activate, never under-activate, and activation
never changes lowering. The module's default export is validated; errors name
the package and file. The app is `--app`, else the package that contains `--source` (so a monorepo example
built from the repo root reads ITS dependencies, not the root's), else the working
directory. `@pyreon/charts` is the first-party example: its lowering ships in the package,
so a chart app needs nothing beyond depending on it. `--no-plugins` disables discovery
(explicit `--plugin` still loads). Discovery is skipped for `check --lsp` (no `--source`).

```sh
pyreon-native plugins [--app=<dir>] [--verify]   # hook owners, call recognizers, discovered plugins
pyreon-native explain <file.tsx> [--app=<dir>]   # per service hook: owner + emitted Swift/Kotlin
```

`plugins` loads every declared plugin; `--verify` checks each plugin's service
types are declared in that package's own `native/swift` and `native/kotlin`
(exit 2 on a finding). `explain` lists, per service the parser lowered, the
owner and the declaration each target emits and whether it appears in the emit.
Two plugins claiming one hook is a load-time error naming both.

Plain Mode imports from `@pyreon/core/plain` activate the installed reactivity
plugin, including reactivity installed as core's peer. Its manifest declares
that activation because the Plain Mode pass injects signal/computed imports
after discovery. Package descriptors pin API 2; update the compiler and package
plugins together when upgrading from API 1.

Programmatic `build`, `check`, `checkSource`, and `watchCheck` accept a
`compiler` created by `createCompiler({ plugins })`. The synchronous `main()`
entry remains available; `mainWithPlugins(argv)` loads modules asynchronously
and returns the exit code. Loader or plugin errors exit with code 2, including
watch/LSP setup failures. Unsupported check target flags exit with a usage
error (code 1); omit the flag or choose iOS/Android, Swift/Kotlin, or `all`. See the [compiler plugin contract](../compiler/README.md#compiler-plugins-experimental-api-v2).

## `check` is the one to reach for while authoring

`build` needs somewhere to write and is bound to a platform toolchain; `check` needs neither. It's the fast inner loop: "does this file lower to both targets, and what does it warn about?", without leaving the editor.

```bash
pyreon-native check --source=src/Counter.tsx
pyreon-native check --source=src --json          # whole tree, machine-readable
pyreon-native check --source=src --typecheck      # + a real swiftc typecheck (macOS)
pyreon-native check --lsp                         # stdio LSP server
```

## Programmatic API

```ts
import { build } from '@pyreon/native-cli'

const result = build({ target: 'swift', source: './src', out: './generated' })
console.log(`compiled ${result.filesCompiled} files`)
// result.warnings: { file, warning }[]
// result.skippedWebEntries: string[] — web-only entries (import a web-only
// runtime) the native build correctly skipped rather than silently dropped
```

`resolveNativeSources` / `findPackageDir` / `swiftModules` (also exported) are the resolver family `wire` is built on, for consumers that want the resolved source list without going through the CLI.

## Use-gated Android capabilities

A package can ship Kotlin that only some apps need under `pyreon.native.kotlinOptIn: [{ dir, whenUses, gradle, proguard }]`. `wire --android-out=<file>` adds such a dir to the srcDirs only when the app source (`--app-source`, default `<app>/src`) names one of `whenUses`, and writes its Maven artifacts to `pyreon-native.dependencies` and its R8 rules to `pyreon-native-rules.pro` beside the srcDirs file; a scaffolded `build.gradle.kts` reads both. When the app uses such a capability and its module reads neither file, `wire` exits 2 and names what to add. `@pyreon/hooks` uses it for `useBackgroundTasks` (WorkManager).

## Build / test locally

Pure TypeScript. `bun run test` runs the CLI's own suite, including a real-Vite-build test asserting the shipped `bin/pyreon-native.js` runs under both Node and Bun (the CLI is invoked as `npx pyreon-native …`, the bin of the app's installed `@pyreon/native-cli`, i.e. under Node, from a scaffolded app's build scripts — a bin that only ran under Bun would silently do nothing there).

## What to read next

- [Native Packages](https://pyreon.dev/docs/native-packages) — the full command reference, plus how `wire`'s output actually gets consumed on each platform.
- [Multi-Platform (PMTC)](https://pyreon.dev/docs/multiplatform) — the architecture and primitive vocabulary this CLI compiles against.
- [`@pyreon/native-compiler`](../compiler/README.md) — the compiler this package wraps.

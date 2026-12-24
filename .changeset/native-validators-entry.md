---
'@pyreon/native-compiler': minor
'@pyreon/native-cli': patch
'@pyreon/lathe': patch
'@pyreon/cli': patch
---

**Breaking:** the functions that run `swiftc` and `kotlinc` over emitted code moved from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer carries the Swift and Kotlin stubs they compile against, which makes it about a fifth smaller. `pyreon-native` and Lathe import from the new entry.

`validateSwift`, which only parsed the source, is removed: use `validateSwiftWithStubs`. `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

Lathe reports a compile it could not run as not compiled, with the reason, when the installed `@pyreon/native-compiler` has no validators entry.

Upgrade: codemod `native-compiler-validators` (`pyreon upgrade --write`) moves the static imports. By hand: namespace and dynamic imports, `export * from`, `require()`, and `vi.mock('@pyreon/native-compiler', …)`.

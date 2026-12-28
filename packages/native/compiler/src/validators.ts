/**
 * `@pyreon/native-compiler/validators` — compile the emitted Swift and Kotlin
 * with the real toolchains.
 *
 * These functions carry the Swift and Kotlin stubs of every SwiftUI, Compose
 * and Pyreon runtime declaration the emit can name, and they run `swiftc` and
 * `kotlinc`. Compiling an app needs neither, so they have their own entry and
 * the main one must not reach them, not even through a lazy `import()`
 * (`validators-entry.test.ts` walks the module graph).
 *
 * On a machine without the toolchain a validator returns `skipped: true` with
 * a reason; ask `isSwiftcAvailable()` / `isKotlincAvailable()` first to know.
 */
export { swiftSourcesIn, typecheckSwiftAppModule } from './app-module-typecheck'
export type { AppModuleFile, AppModuleTypecheck } from './app-module-typecheck'
export type { StubAugmentation, ValidateOptions } from './stub-augmentation'
export {
  validateSwiftTypecheck,
  // The Linux-viable TYPE gate: strips the emit's framework imports, prepends
  // stubs that mirror the real SwiftUI/PyreonRuntime surface, and type-checks.
  // Exported because a consumer that generates Pyreon source — the scaffolder
  // most of all — needs to prove its output COMPILES, and
  // `validateSwiftTypecheck` needs a real Apple SDK.
  validateSwiftWithStubs,
  // Several emitted files as ONE module — the only gate that can see a
  // cross-file collision (two files both declaring the same type).
  validateSwiftFilesWithStubs,
  validateKotlin,
  validateKotlinFiles,
  isSwiftcAvailable,
  isSwiftUIAvailable,
  isKotlincAvailable,
  type ValidationResult,
} from './validate'

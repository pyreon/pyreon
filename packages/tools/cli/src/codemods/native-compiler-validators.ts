import { createExportMoveCodemod } from './internal-exports-subpath'
import type { Codemod } from './types'

const ID = 'native-compiler-validators'

/**
 * Every export of `@pyreon/native-compiler` that moved to its `./validators` entry (0.60.0). `validateSwift`,
 * `AppModuleTypecheckEnv` and `SwiftRunResult` left the public API instead, so the type checker reports them.
 */
export const VALIDATOR_EXPORTS: readonly string[] = [
  'AppModuleFile',
  'AppModuleTypecheck',
  'ValidateOptions',
  'ValidationResult',
  'isKotlincAvailable',
  'isSwiftUIAvailable',
  'isSwiftcAvailable',
  'swiftSourcesIn',
  'typecheckSwiftAppModule',
  'validateKotlin',
  'validateKotlinFiles',
  'validateSwiftFilesWithStubs',
  'validateSwiftTypecheck',
  'validateSwiftWithStubs',
]

/**
 * 0.60.0 moved the functions that run `swiftc` / `kotlinc` over emitted code,
 * with the Swift and Kotlin stubs they compile against, off the main entry of
 * `@pyreon/native-compiler`. The bindings are the same, so only the import and
 * re-export specifiers change. Namespace and dynamic imports are left alone,
 * like in `internal-exports-subpath`: the type checker reports them.
 */
export const nativeCompilerValidators: Codemod = {
  id: ID,
  package: '@pyreon/native-compiler',
  introducedIn: '0.60.0',
  description:
    'Move imports of the Swift and Kotlin validators from `@pyreon/native-compiler` to `@pyreon/native-compiler/validators` (same bindings).',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform: createExportMoveCodemod(
    [{ from: '@pyreon/native-compiler', to: '@pyreon/native-compiler/validators', names: VALIDATOR_EXPORTS }],
    ID,
  ),
}

// Public API for @pyreon/native-compiler.
import { createCompiler } from './compiler'
import type { EmitOptions, TransformResult } from './types'

export { createCompiler, BUILT_IN_PLUGINS } from './compiler'
export { swiftBackend, kotlinBackend } from './backends'
export { NATIVE_COMPILER_PLUGIN_API_V2, NATIVE_COMPILER_PLUGIN_API_VERSION, SUPPORTED_PLUGIN_API_VERSIONS } from './plugin'
export { assertPluginShape } from './plugin-shape'
export { bundleWebHostScript } from './web-host-bundle'
export {
  createServiceRegistry,
  orderPlugins,
  selectDiscovered,
  serviceSpecsOf,
} from './service-registry'
export type {
  RegisteredService,
  ServiceRegistry,
  ServiceTables,
  DiscoveredSelection,
} from './service-registry'
export type { CompilerRegistries } from './active-registries'
export { createElementRegistry } from './element-lowering'
export type {
  ElementClaimGuard,
  ElementLowering,
  ElementRegistry,
  RegisteredElementLowering,
  RetagContext,
} from './element-lowering'
export { createCallRegistry } from './call-lowering'
export type {
  CallRecognizer,
  CallRegistry,
  CallSite,
  DeclEmitter,
  ComputedDeclSpec,
  DeclCallRecognizer,
  DeclCallSite,
  DeclConstructRecognizer,
  DeclConstructSite,
  DeclVerdict,
  ExtDeclSpec,
  MemberCallLowering,
  SignalDeclSpec,
  SignalSpec,
  MemberCallSite,
  ParseContext,
  RegisteredCall,
} from './call-lowering'
export type {
  EmitContext,
  StatementEmitOptions,
  EmitTarget,
  EmitBinding,
  EmitFieldValidators,
  StaticAttrValue,
} from './emit-context'
export { createItemRegistry } from './module-items'
export type {
  ExprEmitter,
  ExtExprSpec,
  ExtItemSpec,
  ItemRegistry,
  ModuleItemEmitter,
  ModuleParseContext,
  TopLevelRecognizer,
} from './module-items'
export type { UnloweredModule, UnloweredSpec } from './unlowered-modules'
export type { ScopeEnterContext, ScopeProvider } from './scope-provider'
export type {
  KotlinPersistedSignal,
  PersistedSignalSite,
  SignalPersistence,
} from './signal-persistence'
export type { StubAugmentation, ValidateOptions } from './stub-augmentation'
export { verifyServiceTypes, swiftTypeOf, kotlinNamesOf } from './plugin-verify'
export type { PluginSources, ServiceTypeFinding } from './plugin-verify'
export { renderKotlinService } from './services'
export { parsePyreon } from './parse'
export { createModuleIndex } from './module-index'
export type { ModuleIndex, ModuleIndexOptions } from './module-index'
export type { ParseOptions } from './parse'
export type { RuntimeStruct, ServiceDescriptor, ServiceParam } from './services'
export type * from './plugin'
export type { ParseRefinement, ParseRefinementTarget } from './parse-extensions'
export type * from './types'
export { swiftSourcesIn, typecheckSwiftAppModule } from './app-module-typecheck'
export type { AppModuleFile, AppModuleTypecheck, AppModuleTypecheckEnv, SwiftRunResult } from './app-module-typecheck'
export {
  validateSwift,
  validateSwiftTypecheck,
  // The Linux-viable TYPE gate: strips the emit's framework imports, prepends
  // stubs that mirror the real SwiftUI/PyreonRuntime surface, and type-checks.
  // Exported because a consumer that generates Pyreon source — the scaffolder
  // most of all — needs to prove its output COMPILES, and `validateSwift` is
  // parse-only while `validateSwiftTypecheck` needs a real Apple SDK.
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

const defaultCompiler = createCompiler()

/** Compile with the built-in Swift/Kotlin pipeline. */
export function transform(source: string, options: EmitOptions): TransformResult {
  return defaultCompiler.transform(source, options)
}

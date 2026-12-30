// Public API for @pyreon/native-compiler.
import { createCompiler } from './compiler'
import { authorsNames, restoreAuthorsNames } from './own-names'
import { parsePyreon as parseFile, type ParseOptions } from './parse'
import type { EmitOptions, ParseResult, TransformResult } from './types'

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
  ElementClaims,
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
export type { StubAugmentation } from './stub-augmentation'
export { verifyServiceTypes, swiftTypeOf, kotlinNamesOf } from './plugin-verify'
export type { PluginSources, ServiceTypeFinding } from './plugin-verify'
export { renderKotlinService } from './services'
export { createModuleIndex } from './module-index'
export { packagesBehind } from './package-exports'
export type { ModuleIndex, ModuleIndexOptions } from './module-index'
export type { ParseOptions } from './parse'
export type { RuntimeStruct, ServiceDescriptor, ServiceParam } from './services'
export type * from './plugin'
export type { ParseRefinement, ParseRefinementTarget } from './parse-extensions'
export type * from './types'

const defaultCompiler = createCompiler()

/** What a file declares, under the names that its author gave. So is an error about the file. */
export function parsePyreon(source: string, filename?: string, options?: ParseOptions): ParseResult {
  try {
    return restoreAuthorsNames(parseFile(source, filename, options))
  } catch (error) {
    if (error instanceof Error) error.message = authorsNames(error.message)
    throw error
  }
}

/** Compile with the built-in Swift/Kotlin pipeline. */
export function transform(source: string, options: EmitOptions): TransformResult {
  return defaultCompiler.transform(source, options)
}

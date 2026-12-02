import {
  verbatimPlatformWarnings,
  verbatimPyreonCallWarnings,
  verbatimPyreonTypeWarnings,
} from './verbatim-call-warning'
import { inferType, buildInferenceCtx, buildModuleConstTypes } from './infer-type'
import { createRegistries, withRegistries } from './active-registries'
import { kotlinBackend, swiftBackend } from './backends'
import { BUILT_IN_PLUGINS } from './built-in-plugins'
import { isUntypeableLiteralWarning, moduleTag, untypeableLiteralSurvives, withSynthStructSuffix } from './expr-utils'
import { parsePyreon } from './parse'
import {
  renameSwiftReservedNames,
  sourceSpelling,
  type SwiftReservedRename,
  swiftRenamed,
  swiftRenameNote,
  synthesizedReservedRenames,
} from './swift-reserved-rename'
import { renameSwiftIdentifiers } from './swift-source'
import {
  SUPPORTED_PLUGIN_API_VERSIONS,
  type CompilerBackend,
  type CompilerConfig,
  type CompilerContext,
  type CompilerModule,
  type CompilerOptions,
  type CompilerPass,
  type CompilerPlugin,
  type NativeCompiler,
} from './plugin'
import { assertPluginExtensions, assertPluginShape } from './plugin-shape'
import { orderPlugins, selectDiscovered } from './service-registry'
import type { TargetLanguage, TransformResult, ExprIR, ComponentIR, TypeIR } from './types'

export { BUILT_IN_PLUGINS }

// Built-in plugins' passes run on the live IR (they are the compiler's own,
// trusted code); every other plugin gets an isolated clone.
const BUILT_IN_SET: ReadonlySet<CompilerPlugin> = new Set(BUILT_IN_PLUGINS)

const MODULE_ARRAYS = [
  'imports',
  'components',
  'enums',
  'structs',
  'moduleDecls',
  'moduleItems',
  'helperFns',
  'warnings',
] as const

function assertModule(value: unknown): asserts value is CompilerModule {
  if (
    !value ||
    typeof value !== 'object' ||
    MODULE_ARRAYS.some((key) => !Array.isArray((value as CompilerModule)[key])) ||
    !((value as CompilerModule).aliasImports instanceof Map) ||
    (value as CompilerModule).imports.some((entry) => typeof entry !== 'string') ||
    (value as CompilerModule).warnings.some((entry) => typeof entry !== 'string')
  ) {
    throw new Error(
      '[Pyreon] Return a complete CompilerModule, or mutate the provided module and return nothing.',
    )
  }
}

function assertSync(value: unknown): void {
  if (
    value &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  ) {
    // Refusing an asynchronous hook must also consume its eventual rejection.
    void Promise.resolve(value).catch(() => {})
    throw new Error(
      '[Pyreon] Native compiler hooks are synchronous. Load asynchronous resources before creating the compiler.',
    )
  }
}

function invoke<T>(owner: string, phase: string, callback: () => T): T {
  try {
    const result = callback()
    assertSync(result)
    return result
  } catch (cause) {
    throw new Error(
      `[Pyreon] Native compiler ${owner} failed in ${phase}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    )
  }
}

/** What the Swift reserved-name passes need across one compile (swift-reserved-rename.ts). */
interface SwiftNames {
  /** Swift, and not Pyreon's own runtime code (the chart engine declares the reserved names, so it opts out). */
  readonly enabled: boolean
  /** The source every pass reads: the user's reserved bindings already renamed. */
  readonly source: string
  readonly reserved: SwiftReservedRename | undefined
}

/**
 * Swift: a user type named like a name the runtime sources spell bare shadows it inside the app target, so it is
 * renamed before anything reads the source; every later pass, and every plugin, sees the renamed source.
 */
function swiftNames(source: string, target: string, filename: string | undefined, runtimeSource: boolean | undefined): SwiftNames {
  const enabled = target === 'swift' && runtimeSource !== true
  const reserved = enabled ? renameSwiftReservedNames(source, filename) : undefined

  return { enabled, source: reserved?.code ?? source, reserved }
}

/** The type names a module declares. */
const moduleTypeNames = (module: CompilerModule): Set<string> =>
  new Set([...module.structs.map((s) => s.name), ...module.enums.map((e) => e.name)])

/** Run `prepare` (the plugins' prepareIR passes) and return the type names they merged into the module. */
function mergedTypeNames(module: () => CompilerModule, prepare: () => void): Set<string> {
  const before = moduleTypeNames(module())
  prepare()

  return new Set([...moduleTypeNames(module())].filter((n) => !before.has(n)))
}

/**
 * The result as the author reads it: a compiler-synthesized type with a reserved name renamed too, the emit naming
 * each rename, and every warning naming the user's types as they spelled them. `merged` are the types plugins merged
 * in (the chart engine's), which keep their names.
 */
function withSwiftRenames(swift: SwiftNames, result: TransformResult, merged: ReadonlySet<string>, suffix: string): TransformResult {
  if (!swift.enabled) return result
  const user = swift.reserved?.renamed ?? []
  const keep = new Set([...user.map(swiftRenamed), ...merged])
  const synthesized = synthesizedReservedRenames(result.code, keep, suffix)
  const renames: [string, string][] = [...user.map((n): [string, string] => [n, swiftRenamed(n)]), ...synthesized]
  if (renames.length === 0) return result

  return {
    code: swiftRenameNote(renames) + renameSwiftIdentifiers(result.code, synthesized),
    warnings: result.warnings.map((w) => sourceSpelling(w, user)),
  }
}


/**
 * One line per distinct untypeable-object-literal message, in first-seen order: the same literal shape reached N times
 * is one thing to fix, and N identical lines buried the other warnings (#4961 review: one Kotlin file went from 7
 * warnings to 29). Every OTHER warning is kept as is, one per site: a plugin's decline text is the same for each call
 * it refuses, and a repeated line is how "every unlowerable entry is named, not just the first" is reported.
 */
function distinctUntypeableLiterals(warnings: readonly string[]): string[] {
  const seen = new Set<string>()

  return warnings.filter((w) => {
    if (!isUntypeableLiteralWarning(w)) return true
    if (seen.has(w)) return false
    seen.add(w)

    return true
  })
}

/** `warnings` without an untypeable-literal warning whose tuple is not in `code` (`untypeableLiteralSurvives`). */
function survivingWarnings(warnings: readonly string[], code: string, target: string): string[] {
  return warnings.filter((w) => untypeableLiteralSurvives(w, code, target))
}

/**
 * Registrations are snapshotted once and never grow during compilation.
 * Every invocation owns its IR and warning buffers; no global plugin registry.
 * Custom callbacks receive isolated IR, including runtime-owned chart metadata.
 * @example
 * const compiler = createCompiler({ plugins: [{
 *   name: 'diagnostics', apiVersion: 2,
 *   transformIR(module, context) {
 *     if (!module.components.length) context.warn('No components found')
 *   },
 * }] })
 * compiler.transform(source, { target: 'swift', filename: 'App.tsx' })
 */
export function createCompiler<Target extends string = never>(
  config: CompilerConfig<Target> = {},
): NativeCompiler<TargetLanguage | Target> {
  const explicit = config.plugins ?? []
  if (!Array.isArray(explicit))
    throw new Error('[Pyreon] Native compiler plugins must be an array.')
  const discovered = config.discovered ?? []
  if (!Array.isArray(discovered))
    throw new Error('[Pyreon] Native compiler discovered plugins must be an array.')
  for (const plugin of discovered) assertPluginShape(plugin)
  const selection = selectDiscovered(BUILT_IN_PLUGINS, explicit, discovered)
  const supplied = [...explicit, ...selection.kept]
  const plugins: CompilerPlugin[] = BUILT_IN_PLUGINS.filter(
    (plugin) => !selection.replaced.includes(plugin.name),
  )
  const names = new Set<string>(plugins.map((plugin) => plugin.name))
  const backends = new Map<
    string,
    { owner: string; emit: CompilerBackend['emit']; custom: boolean }
  >()
  for (const backend of [swiftBackend, kotlinBackend]) {
    backends.set(backend.target, {
      owner: `backend "${backend.target}"`,
      emit: backend.emit,
      custom: false,
    })
  }
  for (const plugin of supplied) {
    if (
      !plugin ||
      typeof plugin !== 'object' ||
      typeof plugin.name !== 'string' ||
      !plugin.name.trim()
    ) {
      throw new Error('[Pyreon] Every native compiler plugin needs a nonempty name.')
    }
    const name = plugin.name
    if (names.has(name))
      throw new Error(
        `[Pyreon] Duplicate native compiler plugin "${name}". Use unique plugin names.`,
      )
    if (!SUPPORTED_PLUGIN_API_VERSIONS.includes(plugin.apiVersion)) {
      throw new Error(
        `[Pyreon] Native compiler plugin "${name}" requires API ${plugin.apiVersion}; this compiler supports API ${SUPPORTED_PLUGIN_API_VERSIONS.join(', ')}. Update the plugin and compiler together.`,
      )
    }
    assertPluginExtensions(name, plugin)
    for (const phase of ['transformIR', 'prepareIR'] as const) {
      if (plugin[phase] !== undefined && typeof plugin[phase] !== 'function') {
        throw new Error(`[Pyreon] Plugin "${name}" ${phase} must be a synchronous function.`)
      }
    }
    if (plugin.backends !== undefined && !Array.isArray(plugin.backends)) {
      throw new Error(`[Pyreon] Plugin "${name}" backends must be an array.`)
    }
    for (const backend of plugin.backends ?? []) {
      if (
        !backend ||
        typeof backend.target !== 'string' ||
        !backend.target.trim() ||
        typeof backend.emit !== 'function'
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" backends need a nonempty target and an emit function.`,
        )
      }
      if (backends.has(backend.target)) {
        throw new Error(
          `[Pyreon] Duplicate native compiler target "${backend.target}" in plugin "${name}". Choose a distinct target name.`,
        )
      }
      backends.set(backend.target, {
        owner: `plugin "${name}" backend "${backend.target}"`,
        emit: backend.emit,
        custom: true,
      })
    }
    names.add(name)
    plugins.push({
      name,
      apiVersion: plugin.apiVersion,
      transformIR: plugin.transformIR,
      prepareIR: plugin.prepareIR,
      services: plugin.services,
      elements: plugin.elements,
      scopes: plugin.scopes,
      stubs: plugin.stubs,
      calls: plugin.calls,
      intrinsicCalls: plugin.intrinsicCalls,
      constants: plugin.constants,
      statementCalls: plugin.statementCalls,
      patternCalls: plugin.patternCalls,
      declCalls: plugin.declCalls,
      declConstructs: plugin.declConstructs,
      tier2Calls: plugin.tier2Calls,
      decls: plugin.decls,
      memberCalls: plugin.memberCalls,
      receivers: plugin.receivers,
      functions: plugin.functions,
      memberReads: plugin.memberReads,
      identifiers: plugin.identifiers,
      intrinsics: plugin.intrinsics,
      refModifiers: plugin.refModifiers,
      prepareEmit: plugin.prepareEmit,
      intrinsicAdvice: plugin.intrinsicAdvice,
      propsTypes: plugin.propsTypes,
      unlowered: plugin.unlowered,
      runtimeTypes: plugin.runtimeTypes,
      refineParse: plugin.refineParse,
      scanModule: plugin.scanModule,
      rewriteElement: plugin.rewriteElement,
      requestSources: plugin.requestSources,
      destructureCalls: plugin.destructureCalls,
      componentOnlyCalls: plugin.componentOnlyCalls,
      persistence: plugin.persistence,
      topLevel: plugin.topLevel,
      items: plugin.items,
      methodCalls: plugin.methodCalls,
      callExprs: plugin.callExprs,
      exprs: plugin.exprs,
      refineStructs: plugin.refineStructs,
      finishModule: plugin.finishModule,
      modules: plugin.modules,
      requires: plugin.requires,
      builtIn: plugin.builtIn,
    })
  }
  // Load-time errors, before any source is compiled: a missing `requires`, a
  // cycle, or two owners for one hook or one `(module, tag)` pair.
  const ordered = orderPlugins(plugins)
  const registries = createRegistries(ordered)
  const { services } = registries
  const targets = Object.freeze([...backends.keys()]) as readonly (TargetLanguage | Target)[]

  return Object.freeze({
    targets,
    services,
    registries,
    transform(source: string, options: CompilerOptions<TargetLanguage | Target>): TransformResult {
      // The parser and emitters read this instance's registries from the scoped
      // slot; it is restored when the call ends, however it ends.
      return withRegistries(registries, () => run(source, options))
    },
  })

  function run(original: string, options: CompilerOptions<TargetLanguage | Target>): TransformResult {
    // Capture declared values once, including class/prototype getters.
    const { target, filename, fonts, runtimeSource } = options
    const resolvedOptions = Object.freeze({
      target,
      ...(filename !== undefined ? { filename } : {}),
      ...(fonts ? { fonts: Object.freeze({ ...fonts }) } : {}),
    })
    const backend = backends.get(resolvedOptions.target)
    if (!backend) {
      throw new Error(
        `[Pyreon] Unknown native compiler target "${resolvedOptions.target}". Available targets: ${targets.join(', ')}. Register a backend plugin or choose an available target.`,
      )
    }
    const swift = swiftNames(original, resolvedOptions.target, resolvedOptions.filename, runtimeSource)
    let module = parsePyreon(swift.source, resolvedOptions.filename)
    const warnings: string[] = []
    const context = (owner: string): CompilerContext =>
      Object.freeze({
        source: swift.source,
        options: resolvedOptions,
        services,
        inferType(
          passModule: CompilerModule,
          expression: ExprIR,
          component?: ComponentIR,
          locals?: ReadonlyMap<string, TypeIR>,
        ) {
          const helpers = new Map(passModule.helperFns.map((fn) => [fn.name, fn.returnType]))
          const constants = buildModuleConstTypes(
            passModule.moduleDecls,
            passModule.structs,
            helpers,
          )
          const inference = buildInferenceCtx(
            component?.decls ?? [],
            passModule.structs,
            component?.props ?? [],
            component?.propsParamName,
            helpers,
            constants,
            passModule.moduleItems,
          )
          if (locals !== undefined) inference.locals = new Map([...inference.locals, ...locals])

          return inferType(expression, inference)
        },
        warn(message: string) {
          if (typeof message !== 'string') throw new Error('[Pyreon] Warnings must be strings.')
          warnings.push(`[Pyreon] ${owner}: ${message}`)
        },
      })
    const runPasses = (phase: 'transformIR' | 'prepareIR') => {
      for (const plugin of ordered) {
        const pass: CompilerPass | undefined = plugin[phase]
        if (!pass) continue
        if (BUILT_IN_SET.has(plugin)) {
          pass(module, context(`plugin "${plugin.name}"`))
        } else {
          module = invoke(`plugin "${plugin.name}"`, phase, () => {
            const owned = structuredClone(module)
            const result = pass(owned, context(`plugin "${plugin.name}"`))
            assertSync(result)
            const next = result === undefined ? owned : result
            assertModule(next)
            // A plugin may return cached/shared data. The emitter must not
            // mutate it, nor retain it as the next compilation's input.
            return structuredClone(next)
          })
        }
      }
    }
    runPasses('transformIR')
    // Runtime-provided external declarations don't alter module identity.
    const suffix = resolvedOptions.filename === undefined ? '' : `_${moduleTag(module)}`
    const merged = mergedTypeNames(() => module, () => runPasses('prepareIR'))
    const emitted = withSynthStructSuffix(suffix, () =>
      invoke(backend.owner, 'emit', () => {
        const result = backend.emit(
          backend.custom ? structuredClone(module) : module,
          context(backend.owner),
        )
        assertSync(result)
        if (
          !result ||
          typeof result.code !== 'string' ||
          !Array.isArray(result.warnings) ||
          result.warnings.some((warning) => typeof warning !== 'string')
        ) {
          throw new Error('[Pyreon] Return { code: string, warnings: string[] } from the backend.')
        }

        return result
      }),
    )
    // An untypeable-literal warning about a literal a plugin discarded is not about the build (see the helper).
    const known = survivingWarnings([...module.warnings, ...warnings, ...emitted.warnings], emitted.code, resolvedOptions.target)

    return withSwiftRenames(swift, {
      code: emitted.code,
      warnings: distinctUntypeableLiterals([
        ...known,
        ...verbatimPyreonCallWarnings(module.aliasImports, swift.source, emitted.code, known),
        ...verbatimPyreonTypeWarnings(module.typeImports, emitted.code, registries.runtimeTypes, known),
        ...verbatimPlatformWarnings(swift.source, emitted.code, resolvedOptions.target, known),
      ]),
    }, merged, suffix)
  }
}

import { isAbsolute, resolve } from 'node:path'
import {
  verbatimPlatformWarnings,
  verbatimPyreonCallWarnings,
  verbatimPyreonTypeWarnings,
} from './verbatim-call-warning'
import { inferType, buildInferenceCtx, buildModuleConstTypes } from './infer-type'
import { createRegistries, withRegistries, type CompilerRegistries } from './active-registries'
import { kotlinBackend, swiftBackend } from './backends'
import { BUILT_IN_PLUGINS } from './built-in-plugins'
import { isUntypeableLiteralWarning, moduleTag, untypeableLiteralSurvives, withSynthStructSuffix } from './expr-utils'
import { parseSync } from 'oxc-parser'
import { compileError, freeReadsOf, parsePyreon, prepareForInlining } from './parse'
import { inlineCustomHooks, inlinedSibling } from './inline-hooks'
import { createModuleIndex, exportedValueNames, importedDeclarations, withImportedItems, type ImportedDeclarations, type ImportResolution, type ModuleIndex } from './module-index'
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
import { carryIrSideTables } from './source-location'

/** `structuredClone`, keeping the side-table facts (source positions, parse facts) of the nodes it copies (see `source-location.ts`). */
function cloneWithLocations<T>(value: T): T {
  const copy = structuredClone(value)
  carryIrSideTables(value, copy)

  return copy
}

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
 * renamed before anything reads the source; every later pass, and every plugin, sees the renamed source. An import of
 * an app module is renamed with it, including one through a `tsconfig` path alias the index resolves.
 */
function swiftNames(
  source: string,
  target: string,
  filename: string | undefined,
  runtimeSource: boolean | undefined,
  index: ModuleIndex | undefined,
): SwiftNames {
  const enabled = target === 'swift' && runtimeSource !== true
  const isAppImport = index === undefined || filename === undefined ? undefined : (spec: string) => index.isAppImport(filename, spec)
  const reserved = enabled ? renameSwiftReservedNames(source, filename, isAppImport) : undefined

  return { enabled, source: reserved?.code ?? source, reserved }
}

/**
 * How a compile reads its siblings: through the build's ONE module index (or its own, for a lone `transform`), as
 * this target spells them. A sibling is parsed exactly as this file is (the same resolution), with no imported items
 * of this file's leaking into it.
 */
function siblingResolution(
  read: { target: string; runtimeSource: boolean | undefined; index: ModuleIndex },
  registries: CompilerRegistries,
): ImportResolution {
  const { target, runtimeSource, index } = read
  const resolution: ImportResolution = {
    index,
    view: {
      key: `${target}${runtimeSource === true ? ':runtime' : ''}`,
      rewrite: (source, path) => swiftNames(source, target, path, runtimeSource, index).source,
    },
    parse: (source, path) => withImportedItems([], () => parsePyreon(source, path, { resolution })),
    isSharedItem: (item) => registries.items.emitter(item.plugin, item.type)?.shared === true,
  }

  return resolution
}

/**
 * Parse `source` with what its imports bind in its compiled siblings (module-index.ts): resolved BEFORE the parse,
 * which must not mistake a sibling's store for an unknown import, then recorded on the module for the emitters.
 */
function parseWithSiblings(source: string, filename: string | undefined, resolution: ImportResolution): CompilerModule {
  const imported = importedDeclarationsAfterInlining(source, filename, resolution)
  const importedElsewhere = /\buse[A-Z0-9]/.test(source) ? importedByBuild(filename, resolution) : undefined
  const module = withImportedItems(imported.moduleItems, () => parsePyreon(source, filename, { resolution, importedElsewhere, collectDecodeEvidence: true }))
  failIfUnreachableImportIsRead(module, imported)
  module.moduleItems.push(...imported.moduleItems)
  module.warnings.push(...imported.warnings)
  // A sibling's type this file already has (copied in with an imported type) is not added twice.
  const ownTypes = new Set([...module.structs.map((st) => st.name), ...module.enums.map((e) => e.name)])
  module.structs.push(...imported.structs.filter((st) => !ownTypes.has(st.name)))
  module.enums.push(...imported.enums.filter((e) => !ownTypes.has(e.name)))
  module.crossFile = {
    exported: [...moduleVisibleNames(source, filename, resolution, new Set(module.moduleDecls.map((md) => md.name)))],
    components: imported.components,
    moduleDecls: imported.moduleDecls,
    helperFns: imported.helperFns,
  }

  return module
}

/**
 * An import native code cannot reach (`ImportedDeclarations.unreachable`) that the file still reads would emit a name
 * nothing declares natively: the build fails there with nothing but a warning from `check`. Refuse the compile instead,
 * with the warning that names the cause; an import the lowering dropped every read of stays a warning.
 */
function failIfUnreachableImportIsRead(module: CompilerModule, imported: ImportedDeclarations): void {
  const { unreachable } = imported
  if (unreachable.length === 0) return
  const ir = { components: module.components, moduleDecls: module.moduleDecls, helperFns: module.helperFns, moduleItems: module.moduleItems }
  const read = freeReadsOf(ir, new Set(unreachable.map((u) => u.local)))
  const first = unreachable.find((u) => read.has(u.local))
  // The file's other warnings follow the cause: the refusal replaces the whole result they were part of.
  if (first !== undefined) throw compileError(`\`${first.local}\` is read here, and nothing declares it natively:`, [...new Set([first.message, ...imported.warnings, ...module.warnings])])
}

/**
 * Whether `source` imports a `use*` binding from an APP module (relative or an alias the index resolves): the only
 * import whose inlining can bring further imports into the file. A framework hook (`useNavigate` from
 * `@pyreon/router`) never does, so most files skip the extra inlining pass.
 */
function importsAppHook(source: string, filename: string, index: ModuleIndex): boolean {
  // An imported hook's name is in the text: without one there is nothing to parse for.
  if (!/\buse[A-Z0-9]/.test(source)) return false
  for (const imp of valueImports(source, filename)) {
    if (!imp.names.some((l) => /^use[A-Z0-9]/.test(l)) || !index.isAppImport(filename, imp.spec)) continue
    // The hook's module must itself import a VALUE from an app module for its inlining to bring one along.
    const home = index.resolve(filename, imp.spec)
    if (home === undefined) continue
    if (valueImports(home.source, home.path).some((h) => index.isAppImport(home.path, h.spec))) return true
  }

  return false
}

/**
 * The value `import` declarations of `source` (a whole `import type` left out), read from its AST: a regex over the
 * raw text read imports inside comments and, lazy up to the next `;`, rescanned to the end of the file from every
 * `import` without a `from` — quadratic on hostile input (60k unclosed `import {` took 25 s).
 */
function valueImports(source: string, filename: string): { readonly spec: string; readonly names: readonly string[] }[] {
  if (!/\bimport\b/.test(source)) return []
  const parsed = parseSync(filename, source, { sourceType: 'module', lang: 'tsx' })
  const out: { spec: string; names: string[] }[] = []
  type Specifier = { local: { name: string }; imported?: { name?: string; value?: string } }
  for (const stmt of parsed.program.body as { type: string; importKind?: string; source?: { value: string }; specifiers?: Specifier[] }[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.importKind === 'type' || stmt.source === undefined) continue
    // Both spellings of a renamed import (`useCart as cart`) count, as the clause text did.
    const names = (stmt.specifiers ?? []).flatMap((sp) => [sp.local.name, sp.imported?.name ?? sp.imported?.value ?? sp.local.name])
    out.push({ spec: stmt.source.value, names })
  }

  return out
}

/**
 * What `source`'s imports bind, read from the source as hook inlining leaves it: a hook from another module brings
 * that module's imports along (`const n = signal(LIMIT)` with `LIMIT` from `config.tsx`), and those must be typed here
 * too. The inlining runs in record mode over THIS source (an unsaved buffer included), with its own imported items.
 */
function importedDeclarationsAfterInlining(source: string, filename: string | undefined, resolution: ImportResolution) {
  const first = importedDeclarations(source, filename, resolution)
  // Only an inlined hook IMPORTED from another module brings imports along; without one there is nothing to add.
  if (filename === undefined || !importsAppHook(source, filename, resolution.index)) return first
  // The file as written on disk is the build's case: its record-mode inlining is the one the index already keeps for the
  // import graph and type ownership. An unsaved buffer (the LSP) is inlined here, as it is.
  const onDisk = resolution.index.source(isAbsolute(filename) ? filename : resolve(filename), resolution.view) === source
  const code = onDisk
    ? inlinedSibling(isAbsolute(filename) ? filename : resolve(filename), resolution.index, { resolution, prepare: prepareForInlining }).code
    : withImportedItems(first.moduleItems, () =>
        inlineCustomHooks(prepareForInlining(source, filename), filename, { resolution, prepare: prepareForInlining, recordOutsideType: () => {} }),
      )?.code

  return code === undefined || code === source ? first : importedDeclarations(code, filename, resolution)
}

/**
 * The names another compiled file of this build imports from `filename`, each compiled file read as hook inlining
 * leaves it (an import a hook from another module brings in counts). The one reading of the import graph: module
 * visibility and the "hook not inlined" warning (`parse.ts`) must agree on it.
 */
function importedByBuild(filename: string | undefined, resolution: ImportResolution): ReadonlySet<string> {
  if (filename === undefined) return new Set()
  const { index } = resolution
  const inlined = (file: string): string | undefined => {
    const text = index.source(file, resolution.view)

    return text === undefined || !importsAppHook(text, file, index) ? undefined : inlinedSibling(file, index, { resolution, prepare: prepareForInlining }).code
  }

  return index.importedNames(isAbsolute(filename) ? filename : resolve(filename), resolution.view, inlined)
}

/**
 * The exported values of `source` that must be module-visible natively: those another file of THIS build imports
 * (`ModuleIndex.importedNames`). Every other export stays file-private exactly as before, so two files exporting a
 * common name (`styles`, `config`, `TITLE`) that no one imports never clash in the one Swift module / Kotlin package;
 * a lone `transform` (no input set) makes nothing visible.
 */
function moduleVisibleNames(source: string, filename: string | undefined, resolution: ImportResolution, moduleDecls: ReadonlySet<string>): Set<string> {
  // Visibility is a property of module BINDINGS (`let` / `val`); a file that exports none (only components, helpers,
  // types) needs no import graph.
  if (filename === undefined || moduleDecls.size === 0 || !/\bexport\b/.test(source)) return new Set()
  const imported = importedByBuild(filename, resolution)
  if (imported.size === 0) return new Set()
  const parsed = parseSync(filename, source, { sourceType: 'module', lang: 'tsx' })
  if (parsed.errors.length > 0) return new Set()

  return new Set([...exportedValueNames(parsed.program)].filter((name) => moduleDecls.has(name) && imported.has(name)))
}

/** The transform options read once (class / prototype getters included) and frozen. */
function resolveOptions<T extends string>(options: CompilerOptions<T>) {
  const { target, filename, fonts, compiledModules } = options

  return Object.freeze({
    target,
    ...(filename !== undefined ? { filename } : {}),
    ...(fonts ? { fonts: Object.freeze({ ...fonts }) } : {}),
    ...(compiledModules !== undefined ? { compiledModules: Object.freeze([...compiledModules]) } : {}),
  })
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

/** `parseWithSiblings`, whose `[Pyreon]` refusal names the user's types and bindings as they spelled them, like every warning. */
function parseInSourceSpelling(swift: SwiftNames, filename: string | undefined, resolution: ImportResolution): CompilerModule {
  try {
    return parseWithSiblings(swift.source, filename, resolution)
  } catch (error) {
    const user = swift.enabled ? (swift.reserved?.renamed ?? []) : []
    if (user.length === 0 || !(error instanceof Error) || !error.message.startsWith('[Pyreon] ')) throw error
    error.message = sourceSpelling(error.message, user)
    throw error
  }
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
    const { runtimeSource, moduleIndex } = options
    const resolvedOptions = resolveOptions(options)
    // The build's index carries its input set; a lone transform makes one for the call (from `compiledModules`).
    const index =
      moduleIndex ??
      createModuleIndex(resolvedOptions.compiledModules === undefined ? {} : { compiledModules: resolvedOptions.compiledModules })
    const backend = backends.get(resolvedOptions.target)
    if (!backend) {
      throw new Error(
        `[Pyreon] Unknown native compiler target "${resolvedOptions.target}". Available targets: ${targets.join(', ')}. Register a backend plugin or choose an available target.`,
      )
    }
    const swift = swiftNames(original, resolvedOptions.target, resolvedOptions.filename, runtimeSource, index)
    let module = parseInSourceSpelling(swift, resolvedOptions.filename, siblingResolution({ target: resolvedOptions.target, runtimeSource, index }, registries))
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
            const owned = cloneWithLocations(module)
            const result = pass(owned, context(`plugin "${plugin.name}"`))
            assertSync(result)
            const next = result === undefined ? owned : result
            assertModule(next)
            // A plugin may return cached/shared data. The emitter must not
            // mutate it, nor retain it as the next compilation's input.
            return cloneWithLocations(next)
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

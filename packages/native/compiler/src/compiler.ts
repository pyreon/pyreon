import { isAbsolute, resolve } from 'node:path'
import {
  survivesInOutput,
  platformLeftovers,
  verbatimPyreonCallWarnings,
  verbatimPyreonTypeWarnings,
} from './verbatim-call-warning'
import { inferType, buildInferenceCtx, buildModuleConstTypes } from './infer-type'
import { createRegistries, withRegistries, type CompilerRegistries } from './active-registries'
import { kotlinBackend, swiftBackend } from './backends'
import { BUILT_IN_PLUGINS } from './built-in-plugins'
import { isUntypeableLiteralWarning, moduleTag, untypeableLiteralSurvives, withSynthStructSuffix } from './expr-utils'
import { scanStateOf } from './module-scan'
import { authorsNames, inOwnNames, nativeNames, ownName, restoreAuthorsNames } from './own-names'
import { parsePyreon, prepareForInlining } from './parse'
import { importPassedOnNamesDirectly } from './passed-on-imports'
import { readSharedParts } from './shared-parts'
import { writeJsonImports } from './json-imports'
import { writeTakenNames } from './taken-apart'
import { leaveOutUnread } from './unread-constants'
import { importedRefusals, raiseReachedRefusals, type ModuleRefusals } from './refusals'
import { inlineCustomHooks, inlinedSibling } from './inline-hooks'
import type { GuardImport, GuardRead, GuardReads } from './guard-reach'
import { createModuleIndex, exportedValueNames, importedDeclarations, pathKey, withImportedItems, type ImportedDeclarations, type ImportResolution, type ModuleIndex } from './module-index'
import {
  renameSwiftReservedNames,
  sourceSpelling,
  type SwiftReservedRename,
  isSwiftReservedName,
  swiftRenamed,
  swiftWritten,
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
import { isSharedInstance } from './registry-lookup'
import { layoutNames } from './route-ir-helpers'
import type { EffectFile } from './effect-names'
import { moduleStateClassName, moduleStateDecls } from './module-state'
import type { TargetLanguage, TransformResult, CrossFileFacts, ExprIR, ComponentIR, ShapeScope, TypeIR } from './types'
import { mentions } from './expr-walk'
import { type TypeNames, typeNamesNote, typeNamesOfApp, type TypeRename, withAuthorsTypeNames, withNativeTypeNames } from './type-names'
import { cloneIr, errorLocation } from './source-location'
import { inWrittenNames, withSourceTrace, writtenAs } from './source-trace'
import { parseModule } from './module-language'
import { looksLikeAppModule } from './module-resolve'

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

function assertEmitted(result: { readonly code: string; readonly warnings: readonly string[] } | undefined): void {
  if (
    !result ||
    typeof result.code !== 'string' ||
    !Array.isArray(result.warnings) ||
    result.warnings.some((warning) => typeof warning !== 'string')
  ) {
    throw new Error('[Pyreon] Return { code: string, warnings: string[] } from the backend.')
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

/** `whereOf` names the place in the source that an error is about: `App.tsx:12:7`. */
function invoke<T>(owner: string, phase: string, callback: () => T, whereOf?: (cause: unknown) => string | undefined): T {
  try {
    const result = callback()
    assertSync(result)
    return result
  } catch (cause) {
    const where = whereOf?.(cause)
    throw new Error(
      `[Pyreon] ${where === undefined ? '' : `${where}: `}Native compiler ${owner} failed in ${phase}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    )
  }
}

/** The names of a file in native code: its types (type-names.ts), then the ones that Swift's runtime reserves (swift-reserved-rename.ts). */
interface FileNames {
  /** Swift, and not Pyreon's own runtime code (the chart engine declares the reserved names, so it opts out). */
  readonly enabled: boolean
  /** The source every pass reads: the user's types and reserved bindings already renamed. */
  readonly source: string
  /** The types that have another name in `source`. */
  readonly types: TypeRename | undefined
  readonly reserved: SwiftReservedRename | undefined
  /** The constants that the steps before the parse wrote: native code needs one only where it reads it. */
  readonly made: ReadonlySet<string>
}

/** Whether the output is Swift that is compiled beside the runtime's own sources, whose names an app must not take. */
const renamesReserved = (target: string, runtimeSource: boolean | undefined): boolean => target === 'swift' && runtimeSource !== true

/** How one compile reads files: `types` are the names of the app's types, which a runtime's own source (the chart engine) keeps. */
interface Reading {
  readonly target: string
  readonly runtimeSource: boolean | undefined
  readonly index: ModuleIndex
  readonly types: TypeNames | undefined
}

/**
 * Every later pass, and every plugin, sees the source with its names for native code. First each name reads as what it
 * stands for: one that an app module only passes on from a package is imported from that package, and the data of a
 * `.json` file, a part of a shared instance and a name of a top-level pattern are written out. Then each type gets its one
 * name in the app. Swift: a user type named like a name the runtime sources spell bare shadows it inside the app target,
 * so it is renamed as well. An import of an app module is renamed with what it names, including one through a `tsconfig`
 * path alias the index resolves.
 */
function namesOfFile(source: string, filename: string | undefined, { target, runtimeSource, index, types }: Reading): FileNames {
  const enabled = renamesReserved(target, runtimeSource)
  const isAppImport = filename === undefined ? undefined : (spec: string) => index.isAppImport(filename, spec)
  const withData = writeJsonImports(importPassedOnNamesDirectly(source, filename, index), filename, index)
  const direct = writeTakenNames({ source: readSharedParts(withData.source, source, filename, index), made: withData.made }, filename)
  const typed = types === undefined ? undefined : withNativeTypeNames(direct.source, filename, types, index)
  const reserved = enabled ? renameSwiftReservedNames(typed?.code ?? direct.source, filename, isAppImport) : undefined

  return { enabled, source: reserved?.code ?? typed?.code ?? direct.source, types: typed, reserved, made: direct.made }
}

/**
 * How a compile reads its siblings: through the build's ONE module index (or its own, for a lone `transform`), as
 * this target spells them. A sibling is parsed exactly as this file is (the same resolution), with no imported items
 * of this file's leaking into it.
 */
function siblingResolution(reading: Reading, registries: CompilerRegistries, filename: string | undefined): ImportResolution {
  const { target, runtimeSource, index, types } = reading
  // Without the files of a build, the names of the types are those that this file reaches, and another file can reach others.
  const only = index.compiledModules === undefined && types !== undefined && types.others.size > 0 ? `:${filename ?? ''}` : ''
  const resolution: ImportResolution = {
    index,
    view: {
      key: `${target}${runtimeSource === true ? ':runtime' : ''}${only}`,
      rewrite: (source, path) => namesOfFile(source, path, reading).source,
      written: renamesReserved(target, runtimeSource) ? swiftWritten : (name) => name,
      spelled: (name) => (renamesReserved(target, runtimeSource) && isSwiftReservedName(name) ? swiftRenamed(name) : name),
      isRuntime: runtimeSource === true,
    },
    parse: (source, path) => inAuthorsNames(withImportedItems([], () => parsePyreon(source, path, { resolution }))),
    isSharedItem: (item) => registries.items.emitter(item.plugin, item.type)?.shared === true,
  }

  return resolution
}

/** The parse of a file that another one reads: what it declares has the author's names (own-names.ts). */
function inAuthorsNames(module: CompilerModule): CompilerModule {
  if (module.ownNames === undefined) return module
  restoreAuthorsNames(scanStateOf(module))

  return restoreAuthorsNames(module)
}

/**
 * Parse `source` with what its imports bind in its compiled siblings (module-index.ts): resolved BEFORE the parse,
 * which must not mistake a sibling's store for an unknown import, then recorded on the module for the emitters.
 */
function parseWithSiblings(
  source: string,
  filename: string | undefined,
  resolution: ImportResolution,
  target: string,
  guardRoots: readonly GuardRead[],
): { module: CompilerModule; imported: ImportedDeclarations } {
  const siblings = importedDeclarationsAfterInlining(source, filename, resolution)
  const importedElsewhere = /\buse[A-Z0-9]/.test(source) ? importedByBuild(filename, resolution) : undefined
  const module = withImportedItems(siblings.moduleItems, () => parsePyreon(source, filename, { resolution, importedElsewhere, collectDecodeEvidence: true, guardRoots }))
  const imported = inOwnNames(siblings, module.ownNames)
  recordUnreachableImports(module, imported)
  const carried = importedRefusals(imported.bindings, (path) => siblingRefusals(path, resolution), target)
  if (carried.length > 0) (module.refusals ??= []).push(...carried)
  module.moduleItems.push(...imported.moduleItems)
  module.warnings.push(...imported.warnings)
  // A sibling's type this file already has (copied in with an imported type) is not added twice.
  const ownTypes = new Set([...module.structs.map((st) => st.name), ...module.enums.map((e) => e.name)])
  module.structs.push(...imported.structs.filter((st) => !ownTypes.has(st.name)))
  module.enums.push(...imported.enums.filter((e) => !ownTypes.has(e.name)))
  const instances = module.moduleItems.filter((item) => item.external !== true && isSharedInstance(item))
  const visible = moduleVisibleNames(source, filename, resolution, new Set([...module.moduleDecls, ...instances].map((declared) => authorsNames(declared.name))))
  for (const item of instances) if (visible.has(authorsNames(item.name))) item.visible = true
  module.crossFile = {
    // A type has the author's name, and a value under the same one an own name.
    exported: [...visible].flatMap((name) => (module.ownNames?.has(name) ? [name, ownName(name)] : [name])),
    components: imported.components,
    moduleDecls: imported.moduleDecls,
    helperFns: imported.helperFns,
    ...routedFacts(module, filename, imported, resolution),
  }

  return { module, imported }
}

/** `name` as the file at `path` declares it, one key for the whole build. */
const declarationKey = (path: string, name: string): string => `${pathKey(path)}#${name}`

/** What this file must know of a component a route table renders when the table and the component are in two files. */
function routedFacts(
  module: CompilerModule,
  filename: string | undefined,
  imported: ImportedDeclarations,
  resolution: ImportResolution,
): Pick<CrossFileFacts, 'layouts' | 'shapeScopes'> {
  const shapeScopes = new Map<string, ShapeScope>()
  if (filename === undefined) return { layouts: [], shapeScopes }
  const inBuild = layoutsOfBuild(resolution)
  const layouts = module.components.map((c) => c.name).filter((name) => inBuild.has(declarationKey(filename, name)))
  for (const { name, props } of imported.components) {
    const home = imported.bindings.get(name)?.home
    if (home === undefined) continue
    if (inBuild.has(declarationKey(home.path, name))) layouts.push(name)
    const scope = props.some((p) => p.name === 'params' && p.type.kind === 'object') ? shapeScopeOf(home.path, resolution) : undefined
    if (scope !== undefined) shapeScopes.set(name, scope)
  }

  return { layouts, shapeScopes }
}

/**
 * Every layout the build's route tables name, by its declaration. A layout is emitted with a slot for the page inside
 * it, so the file that declares it and each file that renders it must agree, whichever file the table is in.
 */
function layoutsOfBuild(resolution: ImportResolution): ReadonlySet<string> {
  const { index, view } = resolution

  return index.memo(`layouts\0${view.key}`, () => {
    const out = new Set<string>()
    for (const file of index.compiledModules ?? []) {
      const source = index.source(file, view)
      // Only a table with `children` has a layout; an app's hook can bring one in from another file.
      if (source === undefined || !(/\bchildren\b/.test(source) || importsAppHook(source, file, index))) continue
      const program = index.program(file, view, (text) => resolution.parse(text, file))
      const names = layoutNames(program?.components ?? [])
      if (names.size === 0) continue
      const { bindings } = importedDeclarationsAfterInlining(source, file, resolution)
      for (const name of names) {
        const home = bindings.get(name)?.home
        out.add(home === undefined ? declarationKey(file, name) : declarationKey(home.path, home.name))
      }
    }

    return out
  })
}

/**
 * The files that declare the helpers and shared items `imported` brings in, for an effect that reads through them.
 * `tagOf` names a file's module state, and is asked only for a file that has some.
 */
function effectHomes(imported: ImportedDeclarations, resolution: ImportResolution, tagOf: (path: string) => string): ReadonlyMap<string, EffectFile> {
  const { index, view } = resolution
  const files = new Map<string, EffectFile>()
  const fileAt = (path: string): EffectFile | undefined => {
    const known = files.get(path)
    if (known !== undefined) return known
    const program = index.program(path, view, (text) => resolution.parse(text, path))
    const source = index.source(path, view)
    if (program === undefined || source === undefined) return undefined
    const state = moduleStateDecls(program.moduleDecls)
    const homes = new Map<string, EffectFile>()
    const file = { stateOwner: state.length === 0 ? '' : moduleStateClassName(`_${tagOf(path)}`), state, functions: program.helperFns, items: program.moduleItems, imported: homes }
    // Before its own imports: two files may import from each other.
    files.set(path, file)
    for (const [name, home] of homesOf(importedDeclarationsAfterInlining(source, path, resolution))) homes.set(name, home)

    return file
  }
  const homesOf = (from: ImportedDeclarations): Map<string, EffectFile> =>
    new Map(
      [...from.helperFns, ...from.moduleItems].flatMap(({ name }) => {
        const home = from.bindings.get(name)?.home
        const file = home === undefined ? undefined : fileAt(home.path)

        return file === undefined ? [] : [[name, file] as const]
      }),
    )

  return homesOf(imported)
}

/** What names the inline prop shapes of the file at `path`: its structs and components, with those it imports. */
function shapeScopeOf(path: string, resolution: ImportResolution): ShapeScope | undefined {
  const { index, view } = resolution

  return index.memo(`shapes\0${view.key}\0${pathKey(path)}`, () => {
    const program = index.program(path, view, (text) => resolution.parse(text, path))
    if (program === undefined) return undefined
    const imported = importedDeclarationsAfterInlining(index.source(path, view)!, path, resolution)
    const own = new Set(program.structs.map((s) => s.name))

    return { structs: [...program.structs, ...imported.structs.filter((s) => !own.has(s.name))], components: [...imported.components, ...program.components] }
  })
}

/** The type of an expression where a component (or the module) reads it, for a plugin's pass. */
function inferInModule(module: CompilerModule, expression: ExprIR, component?: ComponentIR, locals?: ReadonlyMap<string, TypeIR>): TypeIR {
  const helpers = new Map(module.helperFns.map((fn) => [fn.name, fn.returnType]))
  const constants = buildModuleConstTypes(module.moduleDecls, module.structs, helpers)
  const inference = buildInferenceCtx(component?.decls ?? [], module.structs, component?.props ?? [], component?.propsParamName, helpers, constants, module.moduleItems)
  if (locals !== undefined) inference.locals = new Map([...inference.locals, ...locals])

  return inferType(expression, inference)
}

/** The guard check of one `transform`: what a guard in another file reads from this one, and what is already checked. */
interface GuardCheck {
  readonly roots: readonly GuardRead[]
  /** Shared by every file one compile follows a guard into: files import each other, and each read is checked once. */
  readonly seen: Set<string>
}

/**
 * A compile emits only its own file, and a guard may read from others. So each file a guard reads from is compiled with
 * those names held to the guard rule (`compileHome`; its output is not used), and an import native code cannot reach is
 * an error here. In one Swift module / Kotlin package an unreachable name is not always a failed build: another file may
 * declare the same one.
 */
function checkGuardImports(
  reads: readonly GuardImport[],
  imported: ImportedDeclarations,
  filename: string | undefined,
  seen: Set<string>,
  compileHome: (path: string, roots: readonly GuardRead[]) => void,
): void {
  const homes = new Map<string, GuardRead[]>()
  for (const { name, from, words } of reads) {
    // A package's export is judged in the output (`refuseGuardLeftovers`); a file compiled from memory has no siblings.
    const binding = imported.bindings.get(name)
    if (binding === undefined) continue
    if (binding.home === undefined || binding.unreachable !== undefined || !imported.names.has(name)) {
      const why =
        binding.unreachable ??
        `\`${name}\` (from '${from}') has no native form another file can read. Export a function that answers there, and call it here: \`export function isAllowed(): boolean { … }\`. If it is already a function, declare its result: \`: boolean\`.`
      throw new Error(`[Pyreon] ${filename}: a route guard cannot be lowered to iOS/Android: ${why}`)
    }
    const key = [binding.home.path, binding.home.name, ...words].join('\0')
    if (seen.has(key)) continue
    seen.add(key)
    homes.set(binding.home.path, [...(homes.get(binding.home.path) ?? []), { name: binding.home.name, words: words.map(authorsNames) }])
  }
  for (const [path, roots] of homes) {
    try {
      compileHome(path, roots)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      // The parser names the file it read; the emitters do not know it.
      if (/^\[Pyreon\] \S+\.[cm]?[jt]sx?:/.test(message)) throw cause
      throw new Error(`[Pyreon] ${path}: ${message.replace(/^\[Pyreon\] /, '')}`, { cause })
    }
  }
}

/**
 * A guard must not use something no native code declares, left in the output as written: a package's function no plugin
 * lowered, a browser global, a method only JavaScript has.
 */
function refuseGuardLeftovers(
  reads: GuardReads,
  output: { readonly source: string; readonly code: string; readonly target: string },
  filename: string | undefined,
  isAppImport: (spec: string) => boolean,
): void {
  const refuse = (why: string): never => {
    throw new Error(`[Pyreon] ${filename ?? 'input.tsx'}: a route guard cannot be lowered to iOS/Android: ${why}`)
  }
  for (const { name, from } of reads.imports) {
    if (isAppImport(from) || !survivesInOutput(name, output.code)) continue
    refuse(`it reads \`${name}\` from '${from}', which has no native code. Write the check in the app: a function, a signal or a store.`)
  }
  for (const { name, warning } of platformLeftovers(output.source, output.code, output.target, [])) if (reads.words.has(name)) refuse(warning)
}

/**
 * An import nothing declares natively (`ImportBinding.undeclared`): a read of it would emit a name nothing declares
 * natively, a build that fails with nothing but a warning from `check`. Recorded as a refusal, raised for a target whose
 * emit reads it (`raiseReachedRefusals`); an import only read inside `<Web>`, or not read at all, stays a warning.
 */
function recordUnreachableImports(module: CompilerModule, imported: ImportedDeclarations): void {
  const undeclared = [...imported.bindings].flatMap(([local, binding]) => (binding.undeclared && binding.unreachable !== undefined ? [{ local, why: binding.unreachable }] : []))
  if (undeclared.length === 0) return
  // The file's other warnings follow the cause: the refusal replaces the whole result they were part of.
  const others = [...imported.warnings, ...module.warnings]
  for (const { local, why } of undeclared) {
    ;(module.refusals ??= []).push({ names: [local], message: `\`${local}\` is read here, and nothing declares it natively:`, reasons: [...new Set([why, ...others])] })
  }
}

/** What the sibling at `path` refuses and imports, as its own compile records it; once per module and view. */
function siblingRefusals(path: string, resolution: ImportResolution): ModuleRefusals | undefined {
  // A file the build does not compile emits nothing: an import from it is refused as `undeclared`, whatever it holds.
  if (!resolution.index.compiles(path)) return undefined

  return resolution.index.memo(`refusals\0${resolution.view.key}\0${path}`, () => {
    const program = resolution.index.program(path, resolution.view, (text) => resolution.parse(text, path))
    const source = resolution.index.source(path, resolution.view)
    if (program === undefined || source === undefined) return undefined
    const imported = importedDeclarationsAfterInlining(source, path, resolution)
    // The index's parse is shared: the sibling's unreachable imports are added to a copy of its refusals.
    const facts = { ...program, refusals: [...(program.refusals ?? [])] }
    recordUnreachableImports(facts, imported)

    return { program: facts, imports: imported.bindings }
  })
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
  const parsed = parseModule(filename, source)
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
  const parsed = parseModule(filename, source)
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

/** Run `fn`; a `[Pyreon]` error it throws names the user's types and bindings as they spelled them. */
function inSourceSpelling<T>(names: FileNames, fn: () => T): T {
  try {
    return fn()
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('[Pyreon] ')) error.message = asTheAuthorSpells(error.message, names)
    throw error
  }
}

/** `message` with the user's types and bindings as they are in the file. */
function asTheAuthorSpells(message: string, { reserved, types }: FileNames): string {
  const typed = sourceSpelling(message, reserved?.renamed ?? [])

  return types === undefined ? typed : withAuthorsTypeNames(typed, types.authors)
}

/** The errors that have the names of the file they are about. */
const inNamesOfFile = new WeakSet<Error>()

const hasNamesOfFile = (error: Error): boolean => inNamesOfFile.has(error) || (error.cause instanceof Error && hasNamesOfFile(error.cause))

/** `message` as the author reads it: each name is the one in the file. */
const inNamesOfFileRead = (message: string): string => authorsNames(inWrittenNames(message))

/** Run one compile. Its warnings, and a `[Pyreon]` error it throws, have the names of its file; an error from another file that it checked keeps that one's. */
function inNamesOfAuthor(compile: () => TransformResult): TransformResult {
  try {
    const result = compile()

    return { ...result, warnings: result.warnings.map(inNamesOfFileRead) }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('[Pyreon] ') && !hasNamesOfFile(error)) {
      error.message = inNamesOfFileRead(error.message)
      inNamesOfFile.add(error)
    }
    throw error
  }
}

/**
 * The result as the author reads it: a compiler-synthesized type with a reserved name renamed too, the emit naming
 * each rename, and every warning naming the user's types as they spelled them. `merged` are the types plugins merged
 * in (the chart engine's), which keep their names.
 */
function withRenames(names: FileNames, result: TransformResult, merged: ReadonlySet<string>, suffix: string): TransformResult {
  const warnings = result.warnings.map((w) => asTheAuthorSpells(w, names))
  const code = names.types === undefined ? result.code : typeNamesNote(names.types) + result.code
  if (!names.enabled) return { code, warnings }
  const user = names.reserved?.renamed ?? []
  const keep = new Set([...user.map(swiftRenamed), ...merged])
  const synthesized = synthesizedReservedRenames(code, keep, suffix)
  const renames: [string, string][] = [...user.map((n): [string, string] => [n, swiftRenamed(n)]), ...synthesized]

  return { code: renames.length === 0 ? code : swiftRenameNote(renames) + renameSwiftIdentifiers(code, synthesized), warnings }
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

/**
 * The functions imported from packages that the output can still have. The bare name can be a prop there (`props.toast(…)`
 * is `toast(…)`) or a type, so an import that shares it counts only where the parsed file reads it, and no plugin writes
 * the call.
 */
function importsLeft(module: CompilerModule, { exprs }: CompilerRegistries): CompilerModule['aliasImports'] {
  const others = new Set([...module.components.flatMap((c) => c.props), ...module.structs, ...module.enums].map(({ name }) => name))
  const isLeft = (name: string): boolean => !exprs.functions.has(name) && mentions([module.components, module.helperFns, module.moduleDecls, module.moduleItems], name)

  return new Map([...module.aliasImports].filter(([name]) => !others.has(name) || isLeft(name)))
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
      exportRoles: plugin.exportRoles,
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

  /** One compile. Its warnings and errors name lines of `original`, so its rewriting steps are traced. */
  function run(original: string, options: CompilerOptions<TargetLanguage | Target>, guard: GuardCheck = { roots: [], seen: new Set() }): TransformResult {
    return withSourceTrace(original, () => inNamesOfAuthor(() => compile(original, options, guard)))
  }

  function backendOf(target: string) {
    const backend = backends.get(target)
    if (backend === undefined) {
      throw new Error(
        `[Pyreon] Unknown native compiler target "${target}". Available targets: ${targets.join(', ')}. Register a backend plugin or choose an available target.`,
      )
    }

    return backend
  }

  function compile(original: string, options: CompilerOptions<TargetLanguage | Target>, guard: GuardCheck): TransformResult {
    // Capture declared values once, including class/prototype getters.
    const { runtimeSource, moduleIndex } = options
    const resolvedOptions = resolveOptions(options)
    // The build's index carries its input set; a lone transform makes one for the call (from `compiledModules`).
    const index =
      moduleIndex ??
      createModuleIndex(resolvedOptions.compiledModules === undefined ? {} : { compiledModules: resolvedOptions.compiledModules })
    const backend = backendOf(resolvedOptions.target)
    const { filename, target } = resolvedOptions
    const types = runtimeSource === true ? undefined : typeNamesOfApp(original, filename, target, index)
    const reading: Reading = { target, runtimeSource, index, types }
    const fileNames = namesOfFile(original, filename, reading)
    const resolution = siblingResolution(reading, registries, filename)
    const parsed = inSourceSpelling(fileNames, () => parseWithSiblings(fileNames.source, filename, resolution, target, guard.roots))
    let module = parsed.module
    const { guardReads } = module
    inSourceSpelling(fileNames, () =>
      checkGuardImports(guardReads?.imports ?? [], parsed.imported, filename, guard.seen, (path, roots) => {
        const home = index.readModule(path)
        if (home !== undefined) run(home, { ...resolvedOptions, runtimeSource, moduleIndex: index, filename: path }, { roots, seen: guard.seen })
      }),
    )
    const own: string[] = []
    const context = (owner: string, source = fileNames.source, compiling = resolvedOptions, warnings: string[] = own): CompilerContext =>
      Object.freeze({
        source,
        options: compiling,
        services,
        inferType: inferInModule,
        warn(message: string) {
          if (typeof message !== 'string') throw new Error('[Pyreon] Warnings must be strings.')
          warnings.push(`[Pyreon] ${owner}: ${message}`)
        },
      })
    const runPasses = (phase: 'transformIR' | 'prepareIR', from: CompilerModule, contextOf: (owner: string) => CompilerContext = context): CompilerModule => {
      let current = from
      for (const plugin of ordered) {
        const pass: CompilerPass | undefined = plugin[phase]
        if (!pass) continue
        if (BUILT_IN_SET.has(plugin)) {
          pass(current, contextOf(`plugin "${plugin.name}"`))
        } else {
          current = invoke(`plugin "${plugin.name}"`, phase, () => {
            const owned = cloneIr(current)
            const result = pass(owned, contextOf(`plugin "${plugin.name}"`))
            assertSync(result)
            const next = result === undefined ? owned : result
            assertModule(next)
            // A plugin may return cached/shared data. The emitter must not
            // mutate it, nor retain it as the next compilation's input.
            return cloneIr(next)
          })
        }
      }

      return current
    }
    module = runPasses('transformIR', module)
    // Runtime-provided external declarations don't alter module identity.
    const suffix = resolvedOptions.filename === undefined ? '' : `_${moduleTag(module)}`
    /** The tag the file at `path` gives its synthesized names when it is compiled itself. */
    const siblingTag = (path: string): string =>
      index.memo(`tag\0${resolution.view.key}\0${pathKey(path)}`, () => {
        const text = index.readModule(path) ?? ''

        return withSourceTrace(text, () => {
          const read = namesOfFile(text, path, reading)
          const sibling = inSourceSpelling(read, () => parseWithSiblings(read.source, path, resolution, target, [])).module

          return moduleTag(runPasses('transformIR', sibling, (owner) => context(owner, read.source, { ...resolvedOptions, filename: path }, [])))
        })
      })
    const hasEffect = module.components.some((c) => c.decls.some((d) => d.kind === 'effect' && d.tracked))
    if (hasEffect && module.crossFile !== undefined) module.crossFile = { ...module.crossFile, homes: effectHomes(parsed.imported, resolution, siblingTag) }
    const merged = mergedTypeNames(() => module, () => {
      module = runPasses('prepareIR', module)
    })
    leaveOutUnread(module, fileNames.made, target, parsed.imported.bindings)
    inSourceSpelling(fileNames, () => raiseReachedRefusals(module, target))
    const emitted = withSynthStructSuffix(suffix, () =>
      invoke(backend.owner, 'emit', () => {
        const result = backend.emit(
          backend.custom ? cloneIr(module) : module,
          context(backend.owner),
        )
        assertSync(result)
        assertEmitted(result)

        return result
      }, (cause) => [filename ?? 'input.tsx', errorLocation(cause, parsed.module)].filter((part) => part !== undefined).join(':')),
    )
    if (guardReads !== undefined) {
      const isAppImport = (spec: string): boolean => (filename === undefined ? looksLikeAppModule(spec) : index.isAppImport(filename, spec))
      inSourceSpelling(fileNames, () => refuseGuardLeftovers(guardReads, { source: fileNames.source, code: emitted.code, target }, filename, isAppImport))
    }
    // An untypeable-literal warning about a literal a plugin discarded is not about the build (see the helper).
    const known = survivingWarnings([...module.warnings, ...own, ...emitted.warnings], emitted.code, resolvedOptions.target)

    return withRenames(fileNames, {
      code: nativeNames(emitted.code),
      warnings: distinctUntypeableLiterals([
        ...known,
        ...verbatimPyreonCallWarnings(importsLeft(module, registries), fileNames.source, emitted.code, known, writtenAs),
        ...verbatimPyreonTypeWarnings(module.typeImports, emitted.code, registries.runtimeTypes, known),
        ...platformLeftovers(fileNames.source, emitted.code, resolvedOptions.target, known).map((left) => left.warning),
      ]),
    }, merged, suffix)
  }
}

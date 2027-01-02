// Parse Pyreon JSX source → ComponentIR[] by walking the oxc AST.
//
// Scope is intentionally minimal for Phase 0: only the shapes the seven
// starter fixtures use are recognised. Anything outside that set is
// either passed through as unknown or surfaces a warning.

import { basename } from 'node:path'
import { refuseDefaultsDroppedByFunctionValue } from './function-value-defaults'
import { eitherNilTest, markNilOnlyHelperType } from './nil-only'
import { nilLocalsReturned, nilLocalWrites } from './nil-kind'
import { computedReturnsDisagreeWarning, isAny } from './type-unify'
import { collectViewFunctions, viewFunctionWarning } from './view-functions'
import { aliasedValueLocalWarnings, describeAccess, freshArrayCall, isCollectionType } from './value-alias'
import { allWrites, expressionWrites, pushValueUses, statementWrites, writtenRoot } from './write-sites'
import { collectArrayBindings, collectCollectionBindings, collectFreshCollectionFunctions, collectHandedOnCollections, collectReferenceHandles } from './reference-handles'
import type { WriteSite } from './write-sites'
import { isDoubleLiteralValue } from './number-literal'
import { typeFunctionsByTheirVariable } from './function-annotations'
import { writeOperatorsAsStatements } from './statement-operators'
import { desugarGlobalTimers } from './global-timers-desugar'
import { lowerDateNode } from './date-lowering'
import { refineParamFloatsFromCallSites } from './call-site-param-floats'
import { applyDestructureAbsence, applyDestructureAbsenceToLets, foldAbsenceDefaults } from './destructure-absence'
import { splitAbsenceGuards } from './optional-narrowing'
import { GESTURE_EVENTS, isGestureEventName } from './gesture-events'
import { THIRD_PARTY_SCHEMA_LIBRARIES } from './verbatim-call-warning'
import { collectConstStringLists, constantReadType, frozenLiteral, importedConstStringLists, indexedConstListCases } from './const-type'
import { typeCallbacksByTheirPlace } from './contextual-callbacks'
import { constantKey, constantValue } from './constant-value'
import { widenLiteralsInDoubleContexts } from './contextual-double-literals'
import { besideOthers } from './enum-beside-text'
import { forEachExpr } from './expr-walk'
import { assignedLets, discardedCalls, IN_PLACE_METHODS, inPlaceLocals, reassignedLists, receiverRootName } from './in-place-methods'
import { alwaysReturns, liftBlockAccessors } from './block-accessor-lift'
import { CORE_LOWERED_SURFACE, PLUGIN_OWNED_MODULES } from './plugin-packages'
import { WEB_ONLY_PACKAGES } from './web-only-packages'
import { activeRegistries, withRegistries, type CompilerRegistries } from './active-registries'
import type { ExportRole } from './export-roles'
import {
  topLevelDeclarators,
  staticPropKey,
  hasDynamicKey,
  dynamicKeyText,
  isNullishLiteral,
  unwrapTypeLayers,
} from './plugin-ast'
import {
  findPropsTypeResolver,
  findService,
  functionIrName,
  pluginItemFields,
  pluginItemScopes,
  findUnloweredModule,
  hasPlugin,
  hookClaimsSource,
  pluginCallReadType,
  pluginExprReduce,
} from './registry-lookup'
import { childStatementLists, rewriteCaughtMessage } from './throw-lowering'
import { followGuard, recordUnlowered, type GuardRead, type GuardReads } from './guard-reach'
import { typeJsonParse, typeJsonParseReturns, typedJsonParseTargets, untypedJsonParse, unwrapJsonParse, warnUntypedJsonParse } from './json-parse'
import type { UnloweredModule } from './unlowered-modules'
import {
  isJson,
  stampExtDecl,
  type AstNode,
  type DeclConstructSite,
  type DeclVerdict,
  type ParseContext,
} from './call-lowering'
import {
  stampExtExpr,
  stampModuleItem,
  type CallExprSite,
  type ExtItemSpec,
  type MethodCallSite,
  type ModuleParseContext,
} from './module-items'
import { recordScanState, type JsxRewriteContext, type ModuleScan, type ResponseSchemaRef } from './module-scan'
import { detectPlain, transformPlain } from '@pyreon/compiler/plain'
import {
  typeIsOptional,
  buildInferenceCtx,
  enumTyping,
  computedReturnsDisagree,
  buildModuleConstTypes,
  inferReturnType,
  returnedLiteralType,
  inferType,
  moduleConstType,
  type EnumTyping,
  type InferenceCtx,
  unwrapOptionalType,
} from './infer-type'
import { canonicalizeNames } from './canonical-names'
import { importedBindings, importedItems, NO_IMPORTS } from './module-index'
import { authorsNames, inOwnNames, isRuntimeName, itemsInOwnNames, messagesInOwnNames, nativeNames, ownName } from './own-names'
import { recordDecodeEvidence, refineDecodeTypes } from './decode-evidence'
import { warnFunctionsInJson } from './function-in-json'
import { declarationsAround, declarationsOf, freeNames, isFunctionNode, referencesOf, walkFree, type Reference } from './request-scope'
import { findReached, isHeld, type Answer, type Finds, type ReachOptions } from './route-reach'
import type { Unknown } from './route-follow'
import { appOf, declaredAt, factsOf, importsUnknown, placeOf, plainParameter, plainValue, readName, routeSource, textOf, type RouteSource } from './route-source'
import { exportWithRole, packageOf, valueOf } from './route-value'
import { TOP_LEVEL_STATEMENTS, writtenAtLoad } from './route-writes'
import { desugarTsEnums } from './ts-enum-desugar'
import { inlineCustomHooks, type InlineHooksOptions } from './inline-hooks'
import type { MemberEmitScope } from './emit-context'
import type { ImportedDeclarations, ImportResolution } from './module-index'
import { normalizeComponentForms } from './component-forms'
import { recordPatternNames, recordWrittenName } from './component-reads'
import { markTakenApart, rewritePropsDestructuring } from './props-destructure'
import type {
  AttrIR,
  ChildIR,
  ComponentIR,
  DeclIR,
  EnumIR,
  ExprIR,
  ModuleDeclIR,
  ParseResult,
  Refusal,
  RouteGuardIR,
  RouteIR,
  JsxElementIR,
  StatementIR,
  StructIR,
  TypeIR,
  ExtModuleItem,
} from './types'
import { collectDeclaredTypeNames, liftInlineObjectStructs } from './inline-object-structs'
import { recordWrittenType } from './argument-types'
import { settleLiteralTypes, typeByValue, type TypeObserver } from './literal-type'
import { liftModuleInlineObjectTypes } from './module-inline-object-types'
import { liftSlotParamStructs, planViewBlock, unparenExpr } from './render-slots'
import { DEFAULT_THEME, mergeTheme, parseThemeDefinition, type ThemeTable } from './theme-native'
import { rootReceiverName } from './expr-lowering'
import { optionalLiteralCasts, propertyWrittenLocals, typeShapeKey, lowerRouteParams } from './expr-utils'
import { bodyReturnsValue } from './async-function'
import { type Binding, BOUND, bindingOf, boundIdentifier, madeIdentifier } from './binding'
import { ParsedNames, tagBinding } from './binding-resolve'
import { declaredExport } from './package-exports'
import { elementTag, parsedBinding } from './parsed-binding'
import { bodyWithoutResult, isVoidType, withoutReturnedValues } from './callback-body'
import { fileFunctionGives, holdsFunction, runDecls, type CleanupScope, type PendingRun } from './returned-cleanup'
import { cloneIr, recordParsedText, recordSourceLocation, recordSourceOffset, sourceOffsetOf } from './source-location'
import { noteSameLines, noteWrittenNames, writtenLocation } from './source-trace'
import { parseModule } from './module-language'

// oxc-parser's typed AST is rich; for Phase 0 we walk it loosely via
// `any` to keep the parser readable. As the IR coverage grows we can
// tighten this with `@oxc-project/types`.
//
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any

interface ParseCtx {
  warnings: string[]
  source: string
  /** `dateIsShadowed`, read once per parse: it scans the whole source, and every call / `new` expression asks. */
  dateShadowed?: boolean | undefined
  /** The file being parsed, for diagnostics that name a location. */
  filename?: string
  /** How this file reads its siblings (`ParseOptions.resolution`), for the plugins' `ModuleScan.importedBindings`. */
  resolution?: ImportResolution | undefined
  /** Component-local immutable literal bindings available to structural recognizers. */
  staticExprs?: Map<string, AnyNode>
  /** The same ones by the place of their name: a parameter further in can have the name of a constant. */
  staticExprsAt?: Map<number, AnyNode>
  /**
   * Every other name the current component binds (its parameters, `let` / `var`, destructured names, local functions):
   * each shadows a module-scope or imported binding of that name, so a request lookup must not reach past it.
   */
  scopeShadows?: Set<string>
  /** The props of the component that is being read. */
  propNames?: ReadonlySet<string> | undefined
  /** What each name of the file stands for (`binding.ts`). */
  names: ParsedNames
  /** The module items the file imports from its siblings, under the names it has for them. */
  importedItems: readonly ExtModuleItem[]
  /** The author's names that the program has as own ones (own-names.ts). */
  ownNames: ReadonlySet<string>
  /** The file's program, and where each name a request lookup asked about is bound in it (`request-scope.ts`). */
  programAst?: AnyNode
  requestReferences?: Map<string, Reference[]>
  /** Module-scope immutable literal bindings, collected before components. */
  moduleStaticExprs?: Map<string, AnyNode>
  /**
   * Module-scope `const X = 'literal'` bindings, name → value. Collected in a
   * pre-pass so a hook that BAKES a string into the emit can accept a shared
   * constant, not only an inline literal.
   *
   * Sharing the key between the reader and whatever writes it is the ordinary
   * way to write this, and `useUrlState(FILTER_KEY, '')` used to drop its whole
   * declaration with no warning — leaving later references to a binding that no
   * longer existed, so both targets failed to compile with nothing pointing at
   * the cause.
   */
  stringConsts: Map<string, string>
  /**
   * Locally-declared object-shape type aliases (`type CardProps = { … }`),
   * name → parsed object TypeIR, collected in a pre-pass so a component's
   * NAMED props annotation (`function Card(props: CardProps)`) resolves
   * regardless of declaration order. Before this registry existed the
   * typeRef bailed to EMPTY props — the component emitted with no stored
   * properties / parameters while its body referenced them bare and call
   * sites passed args, an uncompilable emit on BOTH targets with no
   * warning (the dominant real-world props shape).
   */
  /**
   * Locally-declared string-literal union aliases (`type Position = 'top' | …`),
   * collected in the same pre-pass as the object aliases. They lower to a real
   * native enum, so a helper whose first parameter is one resolves on both
   * targets exactly as a struct does — without this the props-type check
   * reported an unresolvable type for working code, and the only way to silence
   * it was to stop using the enum.
   */
  enumTypeNames: Set<string>
  /** The string unions that the files this one imports from declare. */
  importedEnums: ReadonlySet<string>
  objectTypeAliases: Map<string, Extract<TypeIR, { kind: 'object' }>>
  /**
   * Inline object type arguments of a plugin's props types (`NodeProps<{ … }>`),
   * keyed by their field shape, mapped to the struct the pre-pass declared for
   * them (see `collectLiftedPropsStructs`).
   */
  liftedPropsStructs: Map<string, string>
  /**
   * Locally-declared FUNCTION-type aliases (`type Formatter = (v: Double) =>
   * string`), name → parsed function TypeIR. Consumed by SUBSTITUTION: a
   * zero-arg typeRef naming one resolves to the function type inline, so the
   * emitters' existing machinery does everything — `swiftUnionType`
   * parenthesizes the optional form, and `staysOutOfJson` sees a real
   * function kind and drops Codable / @Serializable from structs carrying
   * one, which a name-preserving `typealias` emit could not do without
   * teaching that check to chase aliases.
   */
  fnTypeAliases: Map<string, TypeIR>
  /** Plugin aliases live within one component and are hidden by narrower bindings. */
  pluginAliases: Map<string, ExprIR>
  /** By the call of a library (`useStorage(…)`, `useQuery(…)`), the declaration that its recognizer made of it. */
  pluginDecls: WeakMap<AnyNode, DeclIR>
  /**
   * Declarations of the component being parsed that a plugin claimed without declaring while the component reads them
   * (`failIfDeclinedIsRead`): recorded as refusals scoped to the component when it ends (`recordDeclinedReads`).
   */
  declinedReads?: { readonly name: string; readonly message: string; readonly reasons: readonly string[] }[] | undefined
  /** What cannot lower, raised per target where the emit reaches it (`Refusal`, refusals.ts). */
  refusals: Refusal[]
  /**
   * Next index for a destructured callback parameter's synthesized name (`__pN`). Unique per file, so a nested
   * destructured callback cannot shadow the outer one's name and capture its field aliases.
   */
  destructuredParamSeq: number
  aliasFactories: Map<string, { alias: ExprIR; destructureDiagnostic?: string | undefined }>
  /** Module `const X = ['a', 'b'] as const` lists of string literals, for `(typeof X)[number]` (#5017). */
  constStringLists?: ReadonlyMap<string, readonly string[]>
  /**
   * Bodies of the aliases that name neither an enum, a struct nor a function (`type Id = string`, `type Ids = Id[]`,
   * `type T = (typeof SIZES)[number]`). Nothing declares such a name natively, so a reference is read as the body.
   */
  plainAliases?: ReadonlyMap<string, AnyNode>
  /**
   * Declarations a plugin's element rewrite asked for (`JsxRewriteContext.requestComponentDecls`), by key: applied to the
   * component when it is finished. One per key per component, not per element — every box of one kind enters on the same
   * mount, so they share what they asked for.
   */
  componentDeclRequests: Map<string, { head: DeclIR[]; tail: DeclIR[] }>
  /**
   * The names another compiled file of this build imports from this one (`ModuleIndex.importedNames`): a hook among
   * them is inlined there, so its own declaration having no output here is expected. Empty for a lone `transform`.
   */
  importedElsewhere?: ReadonlySet<string> | undefined
  /** The file's top-level functions that return a view in any form (`collectViewFunctions`): never value helpers. */
  viewFns?: ReadonlySet<string> | undefined
  /** How many statement blocks enclose the one being parsed (1: a function or handler body). */
  statementBlockDepth?: number
  /** The parameters of the function whose body is being parsed (a handler or a component's callback has none). */
  blockParams?: ReadonlySet<string> | undefined
  /** Bindings holding a native reference handle (`collectReferenceHandles`): writes through them are not judged. */
  referenceHandles?: ReadonlySet<string> | undefined
  /** The file's `Map` / `Set` bindings, and the parsed function's `Map` / `Set` parameters (`collectCollectionBindings`). */
  collectionBindings?: ReadonlySet<string> | undefined
  /** The file's functions that return a new `Map` / `Set` on every path (`collectFreshCollectionFunctions`). */
  freshCollectionFunctions?: ReadonlySet<string> | undefined
  /** The file's `Map` / `Set` bindings it reads as a value somewhere (`collectHandedOnCollections`). */
  handedOnCollections?: ReadonlySet<string> | undefined
  blockCollectionParams?: ReadonlySet<string> | undefined
  /** The parsed function's parameter fields declared as a `Map` / `Set` (`b.m`), for the ownership check. */
  blockCollectionFields?: ReadonlySet<string> | undefined
  /** The same for arrays (`collectArrayBindings`): a built-in callback on one runs during the call. */
  arrayBindings?: ReadonlySet<string> | undefined
  blockArrayParams?: ReadonlySet<string> | undefined
  /**
   * Per-component HOOK-FIELD aliases: a destructured local name →
   * `{ object, field }` where `object` is a synthetic single-binding
   * container name. Populated from `const { data, isPending } =
   * useFetch(url)` (lowered to a synthetic `const __pyHookN = useFetch(url)`
   * + one alias per destructured key) and CLEARED before each top-level node
   * is parsed (component-scoped, like `pluginAliases`). `parseExpr`'s
   * Identifier case rewrites an aliased local to a `member` access
   * (`__pyHookN.data`), so `data()` / `isPending` lower to exactly the same
   * IR as the supported single-binding shape `q.data()` / `q.isPending` —
   * the emit needs no changes. Only destructure shapes that previously
   * warn-dropped (producing an unbound reference) ever record an alias, so a
   * bug here cannot affect any previously-compiling code.
   */
  hookFieldAliases: Map<string, { object: string; path: readonly DestructureStep[] }>
  /** Monotonic counter for synthetic hook-destructure container names
   * (`__pyHook0`, `__pyHook1`, …). Reset per top-level node alongside
   * `hookFieldAliases`, so names are unique within one component. */
  hookDestructureCounter: number
  /**
   * Top-level pure-logic HELPER functions collected during the main pass —
   * a value-parameter function returning a non-JSX value, which
   * `tryComponentFromTopLevel` routes here (instead of the old warn+skip)
   * to be emitted at file scope. Non-generic only (a generic helper keeps
   * the NAMED warning — the IR has no generic-parameter representation).
   */
  helperFns: Extract<DeclIR, { kind: 'function' }>[]
  /** The declarations of the file that a package owns (a store), as far as the main pass has read them. */
  moduleItems: ExtModuleItem[]
  /**
   * The resolved theme vocabulary the styler + rocketstyle native frontends
   * resolve tokens against — the app's `defineTheme({ … })` (parsed in a
   * pre-pass) merged OVER the bundled defaults, so `t.color.primary` lowers to
   * the APP's real color, not a hardcoded guess. Defaults when no theme is
   * declared. See theme-native.ts.
   */
  theme: ThemeTable
  /**
   * Plugin-owned memory for this file (`ParseContext.fileState` / `ModuleScan.fileState`). The
   * core never reads it.
   */
  pluginState: Map<string, unknown>
  /** Predicates plugins registered (`ModuleScan.skipTopLevel`): a top-level node one of them accepts is metadata and is not parsed. */
  skipTopLevel: ((node: AnyNode) => boolean)[]
  moduleBindings: Map<string, ReturnType<ModuleParseContext['binding']>>
  /** `module#name` (module `*`: any) imports a plugin marked as consumed by lowering (`ModuleScan.lowered`). */
  loweredImports: Set<string>
  /**
   * Decode sites: a hook's type argument paired with the same-module schema its request's `response`
   * names. Handed to every plugin's `refineStructs` once the structs are built.
   */
  responseDecodes: { type: TypeIR; response: ResponseSchemaRef | undefined }[]
  /** Read the build's decodes of this file's types (`decode-evidence.ts`): a compile's own parse, never a sibling's. */
  collectDecodeEvidence?: boolean | undefined
  /** Items plugins synthesized outside a declaration (`ModuleParseContext.addItem`), appended after the declaration-level ones. */
  lateModuleItems: ExtModuleItem[]
  /** Where each function a router names as a guard is named (`guardKey`), for the errors found once every function is known. */
  guardNodes: Map<string, AnyNode>
  /** Every `createRouter(…)` call lowered as a component's router; any other one is refused (`refuseUnreadRouters`). */
  loweredRouters: Set<AnyNode>
  /** This file as `route-reach.ts` reads it, built when a router first needs it. */
  routeSource?: RouteSource | undefined
  /** Whether anything the file can run ends with `redirect()` or `notFound()`. */
  leavesPages?: boolean
}

/**
 * Nesting depth while parsing an object literal's field VALUES. Used only to
 * keep the empty-`{}` diagnostic on the shape it describes — a `{}` that
 * becomes a value — and off nested ones, which are ordinary data (see the
 * comment at the warning site). Balanced with try/finally so a parse throw
 * cannot strand it above zero and silence the diagnostic for the rest of the
 * process.
 */
let _objectLiteralDepth = 0

/** Options for {@link parsePyreon}. */
export interface ParseOptions {
  /**
   * The registries (service hooks, element lowerings) to parse against. When
   * omitted the ACTIVE registries are used — those of the `createCompiler`
   * transform in progress — else the built-in defaults.
   */
  readonly registries?: CompilerRegistries | undefined
  /**
   * How this file reads its siblings: the build's module index (import resolution with path aliases, the input set,
   * per-declaration ownership) and this target's view of it (`module-index.ts`). The compiler passes it; without it
   * the file is parsed alone, as before.
   */
  readonly resolution?: ImportResolution | undefined
  /**
   * The names another compiled file of this build imports from this one (`ModuleIndex.importedNames`, read through
   * hook inlining). A hook among them is inlined there, so it is not named here. Empty for a lone `transform`.
   */
  readonly importedElsewhere?: ReadonlySet<string> | undefined
  /** What this file imports from its siblings. */
  readonly imported?: ImportedDeclarations | undefined
  /** This is a compile's own parse: read the build's decodes of its types (`decode-evidence.ts`). */
  readonly collectDecodeEvidence?: boolean | undefined
  /** What a route guard in another file reads from this one: it must lower completely (`guard-reach.ts`). */
  readonly guardRoots?: readonly GuardRead[] | undefined
}

export function parsePyreon(
  source: string,
  filename = 'input.tsx',
  options: ParseOptions = {},
): ParseResult {
  const { registries } = options
  return registries === undefined
    ? parsePyreonWithPlain(source, filename, options)
    : withRegistries(registries, () => parsePyreonWithPlain(source, filename, options))
}

type ModuleReader = Pick<ParseOptions, 'resolution' | 'importedElsewhere' | 'imported' | 'collectDecodeEvidence' | 'guardRoots'>

function parsePyreonWithPlain(source: string, filename: string, readModule: ModuleReader = {}): ParseResult {
  return parsePyreonPlainStage(source, filename, readModule)
}

/**
 * The source-to-source passes that run before hook inlining, as one function: the Plain-Mode pre-pass, component
 * declarations (every spelling → a `function` declaration), then props destructuring (→ `props.x`). Each is a property
 * of how a component is WRITTEN. `inline-hooks.ts` runs it over a sibling to see that sibling as its compile does.
 */
export function prepareForInlining(source: string, filename: string): string {
  const plained = plainStage(source, filename)?.code ?? source
  const forms = normalizeComponentForms(plained, filename)
  const destructured = rewritePropsDestructuring(forms?.code ?? plained, filename, namesTaken(false))

  return destructured?.code ?? forms?.code ?? plained
}

/** The parse options `inline-hooks.ts` reads, without an `undefined` key (`exactOptionalPropertyTypes`). */
function inlineOptionsOf(o: ModuleReader): InlineHooksOptions {
  return o.resolution === undefined ? {} : { resolution: o.resolution, prepare: prepareForInlining }
}

function parseWithInlinedHooks(source: string, filename: string, readModule: ModuleReader = {}): ParseResult {
  // Component declarations first (every spelling → a `function` declaration), then props destructuring (→ `props.x`),
  // then hook inlining. Each is a property of how a component is WRITTEN, so each normalises the source into the one
  // form the parser lowers.
  const forms = normalizeComponentForms(source, filename)
  const destructured = rewritePropsDestructuring(forms?.code ?? source, filename, namesTaken(readModule.resolution?.view.isRuntime))
  const code = destructured?.code ?? forms?.code ?? source
  const inlined = inlineCustomHooks(code, filename, inlineOptionsOf(readModule))
  const result = parsePyreonClassic(inlined?.code ?? code, filename, new Set(inlined?.externalTypes ?? []), readModule)
  const prepended = [...(forms?.warnings ?? []), ...(destructured?.warnings ?? []), ...(inlined?.warnings ?? [])]
  if (prepended.length > 0) result.warnings.unshift(...messagesInOwnNames(prepended, result.ownNames))
  markTakenApart(result.components, destructured)

  return result
}

function parsePyreonPlainStage(source: string, filename: string, readModule: ModuleReader = {}): ParseResult {
  // Plain-Mode shared source: run the SAME source-to-source pre-pass the web
  // compiler runs (`@pyreon/compiler/plain` — a light subpath: magic-string +
  // oxc-parser only), so PMTC parses the classic shapes it already
  // understands. One dialect, three targets, zero per-target awareness —
  // the pre-pass strips are line-preserving, so PMTC warning line numbers
  // stay faithful to what the author wrote.
  const plained = plainStage(source, filename)
  if (!plained) return parseWithInlinedHooks(source, filename, readModule)
  const plainWarnings = plained.warnings.map(
    (w) => `${w.message} (${filename}:${w.line}:${w.column})`,
  )
  const result = parseWithInlinedHooks(plained.code, filename, readModule)
  if (plainWarnings.length > 0) result.warnings.unshift(...messagesInOwnNames(plainWarnings, result.ownNames))

  return result
}

/** The Plain Mode pass over a source that is written in it. It leaves every line in its place. */
function plainStage(source: string, filename: string): ReturnType<typeof transformPlain> {
  const plained = detectPlain(source) ? transformPlain(source, filename, { native: true }) : null
  if (plained) noteSameLines(source, plained.code)

  return plained
}

/**
 * Render an oxc parse error as `file:line:col: message`.
 *
 * The offset comes from the first label, which is the one oxc points the
 * caret at; a label-less error falls back to the start of the file rather
 * than inventing a position elsewhere in it.
 */
function formatParseError(
  err: { message: string; labels?: { start: number }[] },
  filename: string,
  source: string,
): string {
  return `${filename}:${writtenLocation(source, err.labels?.[0]?.start ?? 0)}: ${err.message}`
}

/** The name a top-level `type X = …` / `interface X { … }` declares (exported or not). */
function topLevelTypeName(node: AnyNode): string | undefined {
  const decl = node.type === 'ExportNamedDeclaration' && node.declaration ? node.declaration : node
  if (decl.type !== 'TSTypeAliasDeclaration' && decl.type !== 'TSInterfaceDeclaration') return undefined

  return decl.id?.name as string | undefined
}

function parsePyreonClassic(
  source: string,
  filename = 'input.tsx',
  externalTypes: ReadonlySet<string> = new Set(),
  reader: ModuleReader = {},
): ParseResult {
  const { resolution } = reader
  const ast = parseModule(filename, source)
  // A SYNTAX ERROR must stop here, loudly.
  //
  // oxc reports these in `ast.errors` and this call used to ignore them, so an
  // unparseable file produced an EMPTY program — which every pass below then
  // walked without complaint, yielding `{ code: '', warnings: [] }`. That is
  // indistinguishable from "a file with nothing to lower" (a types-only
  // module, an imports-only barrel), so nothing downstream could tell the two
  // apart, and both of the tools built on this reported success:
  //
  //   * `pyreon-native check` — whose entire job is to be a CI gate —
  //     exited 0 on a file that is not TypeScript;
  //   * `pyreon-native build` wrote an empty .swift/.kt and exited 0, so the
  //     failure surfaced later as a missing symbol in Xcode or Gradle, with
  //     nothing pointing back at the file that failed to parse.
  //
  // Throwing routes it through the same path a failed emit takes: `check`
  // records it as an `error` finding and exits 2, `build` reports the file and
  // exits 2. The message is formatted `file:line:col: message` because that is
  // the form `extractPosition` already parses (the same shape swiftc and
  // kotlinc emit), so the finding is editor-clickable without new plumbing.
  const fatal = ast.errors.find((e) => e.severity !== 'Warning')
  if (fatal) throw new Error(formatParseError(fatal, filename, source))
  const ctx: ParseCtx = {
    // The scopes are the author's: read them before any step below renames or replaces a node.
    names: new ParsedNames(ast.program, source, filename, resolution && { ...resolution, prepare: prepareForInlining }),
    programAst: ast.program as unknown as AnyNode,
    importedItems: importedItems(),
    ownNames: new Set(),
    importedElsewhere: reader.importedElsewhere ?? new Set(),
    collectDecodeEvidence: reader.collectDecodeEvidence,
    warnings: [],
    source,
    filename,
    resolution,
    objectTypeAliases: new Map(),
    liftedPropsStructs: new Map(),
    enumTypeNames: new Set(),
    importedEnums: new Set(reader.imported?.enums.map((e) => e.name)),
    fnTypeAliases: new Map(),
    pluginAliases: new Map(),
    pluginDecls: new WeakMap(),
    destructuredParamSeq: 0,
    aliasFactories: new Map(),
    componentDeclRequests: new Map(),
    hookFieldAliases: new Map(),
    hookDestructureCounter: 0,
    helperFns: [],
    moduleItems: [],
    refusals: [],
    theme: DEFAULT_THEME,
    pluginState: new Map(),
    skipTopLevel: [],
    moduleBindings: new Map(),
    loweredImports: new Set(),
    responseDecodes: [],
    lateModuleItems: [],
    guardNodes: new Map(),
    loweredRouters: new Set(),
    stringConsts: new Map(),
  }
  // TS `enum`s reduce to shapes the recognizers already lower (a string-literal union / `number`, members to their
  // literals) — see ts-enum-desugar.ts. Before any extractor reads the AST, like the canonical names below.
  ctx.warnings.push(...desugarTsEnums(ast.program as AnyNode))
  // `export default interface Row { … }` declares `Row`, as `export interface Row { … }` does.
  for (const stmt of ast.program.body as AnyNode[]) {
    if (stmt.type === 'ExportDefaultDeclaration' && stmt.declaration?.type === 'TSInterfaceDeclaration') Object.assign(stmt, { type: 'ExportNamedDeclaration', specifiers: [], source: null })
  }
  // `window.setTimeout(…)` / `globalThis.setInterval(…)` are the bare timers (global-timers-desugar.ts).
  desugarGlobalTimers(ast.program as AnyNode)
  // Before any recognizer reads a name: an export of the framework has its own one, and a function of the app has another.
  const canonical = canonicalizeNames(ast.program, ctx.names, {
    names: knownFunctions(),
    isTaken: namesTaken(resolution?.view.isRuntime),
    isFrom: (name, module) =>
      name === 'signal' || name === 'computed'
        ? hookClaimsSource(name, module)
        : CORE_FUNCTIONS.has(name)
          ? module === '@pyreon/reactivity'
          : module.startsWith('@pyreon/') || hookClaimsSource(name, module),
    isPackage: (module) => module.startsWith('@pyreon/') || hasPlugin(module),
    unloadedOwner: unloadedPluginModule,
  })
  ctx.warnings.push(...canonical.warnings)
  noteWrittenNames(source, canonical.written)
  ctx.ownNames = canonical.ownNames
  ctx.importedItems = itemsInOwnNames(ctx.importedItems, ctx.ownNames)
  // Each of these has names of the file, as it calls them from here on.
  ctx.viewFns = collectViewFunctions(ast.program as AnyNode)
  ctx.referenceHandles = collectReferenceHandles(ast.program as AnyNode)
  ctx.collectionBindings = collectCollectionBindings(ast.program as AnyNode)
  ctx.freshCollectionFunctions = collectFreshCollectionFunctions(ast.program as AnyNode)
  ctx.handedOnCollections = collectHandedOnCollections(ast.program as AnyNode, ctx.collectionBindings)
  ctx.arrayBindings = collectArrayBindings(ast.program as AnyNode)
  for (const node of ast.program.body as AnyNode[]) {
    if (node.type === 'ImportDeclaration') {
      for (const spec of (node.specifiers as AnyNode[] | undefined) ?? []) {
        if (typeof spec.local?.name !== 'string') continue
        const imported =
          spec.type === 'ImportDefaultSpecifier'
            ? 'default'
            : spec.type === 'ImportNamespaceSpecifier'
              ? '*'
              : (spec.imported?.name ?? spec.imported?.value)
        if (typeof imported === 'string')
          ctx.moduleBindings.set(spec.local.name as string, {
            kind: 'import',
            module: node.source.value as string,
            name: imported,
          })
      }
    } else {
      const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node
      // A type hides no import: `type signal = …` beside `import { signal } from …`.
      const isType = declaration?.type === 'TSTypeAliasDeclaration' || declaration?.type === 'TSInterfaceDeclaration'
      if (typeof declaration?.id?.name === 'string' && !(isType && ctx.moduleBindings.has(declaration.id.name)))
        ctx.moduleBindings.set(declaration.id.name as string, { kind: 'local' })
      for (const decl of topLevelDeclarators(node as AstNode) as readonly AnyNode[])
        if (typeof decl.id?.name === 'string')
          ctx.moduleBindings.set(decl.id.name as string, { kind: 'local' })
    }
  }
  // Pre-pass: module-scope string constants, so a hook that bakes a string can
  // accept `const KEY = 'filter'` and not only an inline literal. Runs before
  // component bodies so declaration ORDER does not matter.
  collectStringConsts(ast.program.body as AnyNode[], ctx.stringConsts)
  refuseImperativeGuards(ast.program as AnyNode, ctx)
  ctx.moduleStaticExprs = new Map()
  for (const top of ast.program.body as AnyNode[]) {
    const declaration = top.type === 'ExportNamedDeclaration' ? top.declaration : top
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue
    for (const declarator of (declaration.declarations as AnyNode[] | undefined) ?? []) {
      if (declarator.id?.type === 'Identifier' && declarator.init) {
        ctx.moduleStaticExprs.set(
          declarator.id.name as string,
          unwrapTypeLayers(declarator.init as AnyNode),
        )
      }
    }
  }
  // Pre-pass: collect object-shape type aliases so a NAMED props annotation
  // (`props: CardProps`) resolves regardless of declaration order. Warnings
  // from this parse are DISCARDED (a scratch ctx) — the main pass's
  // tryStructFromTypeAlias re-parses the same annotation and owns the
  // user-facing diagnostics, so nothing double-fires.
  const statements = ast.program.body as AnyNode[]
  ctx.constStringLists = new Map([...importedConstStringLists(statements, ctx.source, ctx.filename, ctx.resolution), ...collectConstStringLists(statements)])
  ctx.plainAliases = collectPlainAliases(statements)
  const typeNames = new Set(statements.flatMap((node) => topLevelTypeName(node) ?? []))
  typeFunctionsByTheirVariable(ast.program as AnyNode, { aliases: ctx.plainAliases, names: typeNames }, (fn, message) => ctx.warnings.push(`[${locOf(fn as AnyNode, ctx)}] ${message}`))
  writeOperatorsAsStatements(ast.program as AnyNode)
  collectObjectTypeAliases(ast.program.body as AnyNode[], ctx)
  // Pre-pass: warn on imports of WEB-ONLY @pyreon/* packages. These render
  // via the DOM / a browser-only library (ECharts, CodeMirror, elkjs,
  // pdfmake, the styler CSS-in-JS stack, …) and have NO native emit — PMTC
  // would otherwise silently emit an unresolved `<Chart>` / `<Flow>` call
  // that fails the native build with a cryptic `Cannot find 'Chart' in
  // scope`, far from the cause. Name the package + the escape-hatch fix.
  warnWebOnlyImports(ast.program.body as AnyNode[], ctx)
  // Plugin pre-passes (`CompilerPlugin.scanModule`): a library records the facts its top-level
  // declarations carry (an `@pyreon/http` client and its endpoints) before any hook that reads
  // them is parsed, regardless of where the declaration sits relative to the component.
  runModuleScanners(ast.program as AnyNode, source, ctx)
  const wholeFile = parseContextFor('', ast.program as unknown as AnyNode, ctx)
  ctx.names.isRequest = (name) => requestSourceFor(name, wholeFile) !== undefined
  warnUnloadedPluginImports(ast.program.body as AnyNode[], ctx)
  warnUnloweredPyreonHooks(ast.program.body as AnyNode[], ctx)
  warnUnloweredControlFlow(ast.program.body as AnyNode[], ctx)
  warnUnloweredPyreonModules(ast.program.body as AnyNode[], ctx)
  refuseDefaultsDroppedByFunctionValue(ast.program as AnyNode)
  // Pre-pass: map alias-tag local names to their import source, so the emit's
  // Registered element lowerings intercept ONLY a tag imported from
  // its expected @pyreon package (not a same-named user component).
  const aliasImports = collectAliasImports(ast.program.body as AnyNode[])
  const typeImports = collectPyreonTypeImports(ast.program.body as AnyNode[])
  // Pre-pass: parse the app's `defineTheme({ … })` so the styler + rocketstyle
  // native frontends resolve `t.color.primary` to the APP's real token value
  // (not a hardcoded default), regardless of whether the theme is declared
  // above or below the components that use it. Merged over the defaults, so a
  // partial theme still resolves standard tokens + a zero-config app works.
  collectTheme(ast.program.body as AnyNode[], ctx)
  // Every type name the file declares — the collision set for lifting an
  // inline object field (`meta: { owner: string }`) into its own struct.
  const declaredTypeNames = collectDeclaredTypeNames(ast.program.body as AnyNode[])
  const components: ComponentIR[] = []
  const enums: EnumIR[] = []
  const structs: StructIR[] = []
  const moduleDecls: ModuleDeclIR[] = []
  const { moduleItems } = ctx
  const instances = moduleInstances(ast.program as AnyNode)
  structs.push(...collectLiftedPropsStructs(ast.program.body as AnyNode[], declaredTypeNames, ctx))

  for (const node of ast.program.body as AnyNode[]) {
    // Alias bindings belong to the current top-level scope.
    ctx.pluginAliases.clear()
    for (const name of instances) ctx.pluginAliases.set(name, boundIdentifier(name, ctx.names.named(name)))
    // Hook-field aliases (`const { data } = useFetch()`) are likewise
    // component-scoped — reset before each top-level node, and reset the
    // synthetic-name counter so names stay short + deterministic per component.
    ctx.hookFieldAliases.clear()
    ctx.hookDestructureCounter = 0
    ctx.staticExprs = new Map()
    ctx.staticExprsAt = new Map()
    ctx.scopeShadows = new Set()
    ctx.propNames = undefined
    // Loud-warning: surface top-level declaration kinds PMTC silently
    // DROPS (no emit → the body references an undefined symbol on the
    // target — a confusing real-compiler error the parse-only gate can't
    // pre-empt). These node types are never consumed by any extractor
    // below, so flagging them here is false-positive-free.
    warnUnsupportedTopLevelDecl(node, ctx)
    const comp = tryComponentFromTopLevel(node, ctx)
    if (comp) components.push(comp)
    // A type copied in from a compiled sibling module (`inline-hooks.ts`) types this file but is declared by the
    // sibling's own output — every enum / struct it produces (the lifted nested ones too) is external (#4949).
    const typeName = topLevelTypeName(node)
    const declaredElsewhere = typeName !== undefined && externalTypes.has(typeName)
    const markExternal = <T extends EnumIR | StructIR>(xs: T[]): T[] =>
      declaredElsewhere ? xs.map((x) => ({ ...x, external: true })) : xs
    const en = tryEnumFromTypeAlias(node, ctx.constStringLists)
    if (en) enums.push(...markExternal([en]))
    // G5 follow-up: try struct extraction for object-shape type aliases.
    // Falls through silently when the alias is a union (already caught by
    // tryEnumFromTypeAlias above) OR a non-object alias (`type Foo = string`).
    const st = tryStructFromTypeAlias(node, ctx)
    if (st) structs.push(...markExternal(liftInlineObjects(st, declaredTypeNames, ctx)))
    // A discriminated union of object shapes synthesizes a FAT struct —
    // the representation that lets a heterogeneous command list share one
    // array on Swift/Kotlin. See tryStructFromObjectUnion.
    const stUnion = tryStructFromObjectUnion(node, ctx)
    if (stUnion) structs.push(...markExternal([stUnion]))
    // Same struct synthesis for a top-level `interface X { … }` (bails + warns
    // itself on generics/extends/empty — see tryStructFromInterface).
    const stIface = tryStructFromInterface(node, ctx)
    if (stIface) structs.push(...markExternal(liftInlineObjects(stIface, declaredTypeNames, ctx)))
    const claimedItem = tryPluginTopLevel(node, ctx)
    if (claimedItem) {
      moduleItems.push(claimedItem)
      continue
    }
    // A `defineTheme({ … })` declaration is a COMPILE-TIME resolution source
    // consumed by the `collectTheme` pre-pass — it has no native runtime
    // (there is no `defineTheme` in SwiftUI/Compose). Skip it so it doesn't
    // fall through to the module-decl catch-all + emit an unresolved
    // `let theme = defineTheme(…)` binding that fails the native build.
    if (isThemeDefinitionNode(node)) continue
    // Shape-A follow-up: a top-level ARROW-CONST helper
    // (`const dbl = (x: number) => x * 2`). Without this it fell through to
    // tryModuleDeclsFromTopLevel and emitted a mis-scoped `private let dbl =
    // { x in x * 2 }` closure + `Any` inference (silent, uncompilable) — the
    // same silent-mis-emit class the `function dbl(){}` helper form closed, for
    // the arrow-const declaration form. Routes it to `helperFns` so the shared
    // helper emission + return-inference + Int×Double coercion all apply.
    const arrowHelper = tryHelperFnFromArrowConst(node, ctx)
    // A view function renders nothing, as its `function` form does: a component with an empty body.
    if (typeof arrowHelper === 'object') {
      components.push({ name: arrowHelper.viewFunction, props: [], propsParamName: undefined, decls: [], returnExpr: { kind: 'jsx-fragment', children: [] } })
    }
    if (arrowHelper !== false) continue
    // A declaration a plugin's scan marked as metadata (`const api = createHttp({ … })`): it has no
    // native runtime, so it must not fall through to the module-decl catch-all and emit an
    // unresolved binding that fails the native build (the same treatment defineTheme gets).
    if (ctx.skipTopLevel.some((skip) => skip(node))) continue
    // Phase 2 follow-up: module-level mutable / immutable bindings.
    // `let nextId = 1`, `const APP_VERSION = '1.0.0'` etc. Closes the
    // TodoMVC `nextId undefined` typecheck blocker by emitting these
    // at file scope on the target.
    const declMark = ctx.warnings.length
    const mds = tryModuleDeclsFromTopLevel(node, ctx)
    if (mds) moduleDecls.push(...mds)
    for (const md of mds ?? []) recordUnlowered(md, ctx.warnings.slice(declMark))
    warnDroppedTopLevelStatement(node, ctx)
  }

  // Every inline object type OUTSIDE every component (a module binding's annotation, a module signal's type
  // argument, a helper's parameter / return / local, a module `JSON.parse(…) as { … }`) becomes a declared struct
  // named after its binding, before the float refinements read structs — see module-inline-object-types.ts.
  structs.push(
    ...liftModuleInlineObjectTypes({
      moduleDecls,
      helperFns: ctx.helperFns,
      structs,
      taken: new Set([
        ...declaredTypeNames,
        ...enums.map((e) => e.name),
        ...components.map((c) => c.name),
        ...moduleDecls.map((md) => md.name),
        ...ctx.helperFns.map((h) => h.name),
      ]),
    }),
  )

  // A render prop's inline object PARAMETER type (`render: (item: { title:
  // string }) => VNodeChild`) is lifted to a declared struct, so the prop's
  // declaration and the object literal its body passes agree on one type —
  // see render-slots.ts. Before the float refinements, which read structs.
  structs.push(
    ...liftSlotParamStructs(
      components,
      new Set([...declaredTypeNames, ...structs.map((st) => st.name)]),
      structs,
      ctx.warnings,
    ),
  )

  // ─── Float refinement ────────────────────────────────────────────────
  // JS has ONE number type; PMTC splits Int / Double. Every pass below turns
  // fractional EVIDENCE into a Double declaration, and every one of them must
  // be able to see a FILE-SCOPE binding as evidence: `const RATE = 0.5` above
  // the component is how a rate / factor / fixture is written in nearly every
  // app. Before this they each built an inference context with no
  // `moduleConsts`, so RATE read `unknown` and the same source compiled with
  // RATE inside the component and failed with it one line above — on both
  // targets. `moduleConstsNow()` is the one place that context is derived.
  //
  // File-scope bindings refine FIRST, in source order, so a later binding
  // (`const HALF: number = RATE / 2`) and every component pass see them
  // already widened.
  const helperReturnSeed = new Map(ctx.helperFns.map((h) => [h.name, h.returnType] as const))
  refineModuleDeclFloats(moduleDecls, structs, helperReturnSeed)
  // Rebuilt between passes rather than once: a struct field flipped to Double
  // by the pass below changes what an un-annotated `const P = ITEMS[0].price`
  // types as.
  const moduleConstsNow = (): Map<string, TypeIR> =>
    buildModuleConstTypes(moduleDecls, structs, helperReturnSeed)
  let moduleConsts = moduleConstsNow()
  // File-scope signatures must settle before component signal/struct inference consumes them.
  refinePluginItemMembers(moduleItems, structs, helperReturnSeed, moduleConsts)
  const componentCtx = (c: ComponentIR, enumsHere?: EnumTyping): InferenceCtx =>
    buildInferenceCtx(
      c.decls,
      structs,
      c.props,
      c.propsParamName,
      helperReturnSeed,
      moduleConsts,
      moduleItems,
      undefined,
      enumsHere,
    )

  // Double-type follow-up: a `type X = { rate: number }` annotation can't
  // express whether a field is fractional, so the struct field defaults
  // to Int. Refine it to Double when a signal/const initializer assigns a
  // fractional value to that field — additive (only ever flips
  // number→float, never the reverse, so integer structs are untouched).
  refineStructFloatsFromInitializers(structs, components, moduleDecls, componentCtx, moduleConsts)

  // The same Int-default problem, for DECODE types: a `type Book = { rating: number }` paired with an
  // endpoint's `{ response: book_schema }`, where the schema says `s.number()` (no `.int()`). That schema
  // accepts `1.5`, so an `Int` field fails to decode the very payload the web accepts. The schema is the
  // evidence, and it is a plugin's: every `CompilerPlugin.refineStructs` reads its own items against the
  // decode sites the request-owning plugins recorded.
  // The schema may be another module's (an imported schema or endpoint), and the decode may be another file's (this
  // file declares the type a sibling decodes): `decode-evidence.ts` reads both through the build's index.
  const decodeTypes = refineDecodeTypes({
    structs,
    items: moduleItems,
    decodes: ctx.responseDecodes,
    filename: ctx.filename ?? 'input.tsx',
    resolution: ctx.resolution,
    collect: ctx.collectDecodeEvidence === true,
    refiners: activeRegistries().items.structRefinements,
  })

  // Same evidence as the pass above, for the shape that has no StructIR to
  // attach it to: an inline object generic (`signal<{ price: number }[]>([{
  // price: 2.5 }])`) is synthesised into a struct by the EMITTERS, so the
  // named-struct pass cannot see it.
  //
  // ORDER IS LOAD-BEARING: refineReduceSeedFloats below reads these field
  // types to decide whether a `reduce` seed must flip to 0.0. Placed after it,
  // the Kotlin `fold(0, …)` seed stayed Int against a Double accumulation —
  // and ONLY Kotlin failed, because a Swift `reduce(0, …)` literal coerces to
  // Double while Kotlin's binds Int strictly. A one-target failure from a
  // pass-ordering mistake is exactly why both toolchains gate this.
  refineInlineObjectFloats(components, componentCtx)

  moduleConsts = moduleConstsNow()

  // Double-type follow-up: a `reduce` over a Double column lowers to an
  // Int `0` seed, which swiftc/kotlinc reject against Double accumulation.
  // Flag the seed literal Double when the reducer accumulates a fractional
  // value — additive (only flips an integer seed when proven Double).
  refineReduceSeedFloats(components, structs, componentCtx)

  // Double-type follow-up: an EXPLICIT `signal<number>(12.5)` /
  // `signal<number[]>([12.5, …])` generic bypasses inferTypeFromInitial
  // (which only runs when there's no generic), so a fractional initializer
  // mis-emits as `Int = 12.5` / `[Int] = [12.5]` (invalid Swift/Kotlin).
  // Refine the signal's number type to Double from its fractional
  // initializer — additive (only flips number→float on fractional evidence).
  refineSignalNumberFloats(components, componentCtx)

  // Plugin parse refinements (`CompilerPlugin.refineParse`) — e.g. the charts
  // plugin types a chart formatter helper's parameter `Double`. They run HERE,
  // before refineHelperReturns, because a helper's return type is inferred over
  // its (possibly widened) parameter; a post-parse `transformIR` pass would see
  // the return already inferred over the Int one.
  for (const { refine } of activeRegistries().parseRefinements)
    refine({ components, helperFns: ctx.helperFns })

  const defaultCtx = buildInferenceCtx([], structs, [], undefined, helperReturnSeed, moduleConsts)
  // Before return inference: a parameter a caller feeds a Double must be Double, and the return re-infers over it.
  refineParamFloatsFromCallSites(ctx.helperFns, components, defaultCtx, componentCtx)
  refineFunctionDefaults(ctx.helperFns, defaultCtx)
  refinePluginItemMembers(moduleItems, structs, helperReturnSeed, moduleConsts)
  for (const component of components) {
    refineFunctionDefaults(
      component.decls.filter((decl) => decl.kind === 'function'),
      componentCtx(component),
    )
  }
  // Shape-A follow-up: a top-level helper function declared WITHOUT a return
  // annotation (`function dbl(x: number) { return x * 2 }`) is collected with
  // `returnType: unknown`. Infer it from the body (params seeded), so the emit
  // signature AND the call-site `helperReturns` registry both get the real
  // type — dropping the v1 annotation requirement. Runs after all structs are
  // built (a helper param/return can reference a declared struct). A body whose
  // type still can't be determined is warned + dropped (never a broken emit).
  // Router guards are shaped first: their parameter is the native path, which return inference needs.
  refuseUnknownRouter(ast.program as AnyNode, ctx)
  refuseUnreadRouters(ast.program as AnyNode, ctx)
  const guardsToCheck = lowerRouterGuards(components, ctx)
  typeJsonParseReturns([...ctx.helperFns, ...components.flatMap((c) => c.decls.filter((d) => d.kind === 'function'))])
  // `const x: T = JSON.parse(s)` decodes into `T` at module scope and as a component's `const` too, not only as a
  // function-body local: both were left untyped and emitted the call as `""` — at module scope with no warning.
  for (const md of moduleDecls) if (md.reactive === undefined) typeJsonParse(md.initial, md.type)
  for (const c of components) {
    for (const d of c.decls) if (d.kind === 'value' && d.type !== undefined) typeJsonParse(d.expr, d.type)
  }
  warnUntypedJsonParse([ctx.helperFns, components, moduleDecls], ctx.warnings)
  // With every named-struct Int→Double refinement settled and every `JSON.parse` typed (a helper's return type is read
  // just above), name the decode-type fields that are STILL the integer default. A typed `JSON.parse` is a decode like a
  // fetch's, with no response schema to refine it.
  const parsedTypes = typedJsonParseTargets([ctx.helperFns, components, moduleDecls])
  warnIntegerDecodeFields(
    structs,
    // A decode whose schema could not be read is warned like one with no schema: never an `Int` in silence.
    [...ctx.responseDecodes.map((d) => (decodeTypes.proven.has(d) ? d : { type: d.type, response: undefined })), ...parsedTypes.map((type) => ({ type, response: undefined }))],
    ctx.warnings,
  )
  warnFunctionsInJson({ decoded: [...ctx.responseDecodes.map((d) => d.type), ...parsedTypes], components, structs }, ctx.warnings)
  // A helper returning an object literal no declared struct describes (`return { id: 'i' }`, #5111) returns a struct of
  // its own, lifted like an annotated inline return (`MkResult`): before, the inference had no name for it, the helper
  // was dropped and every caller failed to build.
  const literalReturners = ctx.helperFns.filter((h) => h.returnType.kind === 'unknown')
  const resultsAt = structs.length
  let results = 0
  const liftResults = (): void => {
    structs.splice(resultsAt, results)
    // Asked of all of them each time: while the type of a literal is looked for, its function returns a made-up one.
    for (const h of literalReturners) h.returnType = { kind: 'unknown' }
    const returners = literalReturners.filter((h) => {
      const literal = returnedLiteralType(h.params, h.body, buildInferenceCtx([], structs, [], undefined, undefined, moduleConsts))
      if (literal !== undefined) h.returnType = literal

      return literal !== undefined
    })
    const taken = new Set([
      ...declaredTypeNames,
      ...enums.map((e) => e.name),
      ...components.map((c) => c.name),
      ...moduleDecls.map((md) => md.name),
      ...ctx.helperFns.map((h) => h.name),
    ])
    const lifted = returners.length === 0 ? [] : liftModuleInlineObjectTypes({ moduleDecls: [], helperFns: returners, structs, taken })
    structs.splice(resultsAt, 0, ...lifted)
    results = lifted.length
  }
  liftResults()
  refineHelperReturns(ctx.helperFns, structs, ctx.warnings, moduleConsts, moduleDecls)
  for (const helper of ctx.helperFns) helperReturnSeed.set(helper.name, helper.returnType)
  const guardCtx = buildInferenceCtx([], structs, [], undefined, helperReturnSeed, moduleConsts, moduleItems)
  for (const md of moduleDecls) {
    if (md.reactive?.kind === 'signal') guardCtx.signals.set(md.name, md.type)
    else if (md.reactive !== undefined) guardCtx.computeds.set(md.name, md.type.kind === 'unknown' ? inferType(md.initial, guardCtx) : md.type)
  }
  checkGuardReturns(guardsToCheck, ctx, guardCtx)
  const guardReads = checkGuardBodies({ components, moduleDecls, moduleItems, enums, structs }, reader.guardRoots ?? [], ctx, componentCtx)
  for (const c of components) {
    const cctx = componentCtx(c)
    for (const d of c.decls) {
      if (d.kind === 'computed' && d.body !== undefined && computedReturnsDisagree(d.body, cctx)) ctx.warnings.push(computedReturnsDisagreeWarning(d.name))
    }
  }

  // While the places are looked at, the file knows the types, the functions and the constants of its siblings.
  const imported = inOwnNames(reader.imported ?? NO_IMPORTS, ctx.ownNames)
  const ownTypes = new Set([...structs, ...enums].map((t) => t.name))
  const importedStructs = imported.structs.filter((s) => !ownTypes.has(s.name))
  structs.push(...importedStructs)
  for (const helper of imported.helperFns) helperReturnSeed.set(helper.name, helper.returnType)
  const constsHere = (): Map<string, TypeIR> => buildModuleConstTypes([...imported.moduleDecls, ...moduleDecls], structs, helperReturnSeed)
  moduleConsts = constsHere()
  const enumsHere = enumTyping([...enums, ...imported.enums.filter((e) => !ownTypes.has(e.name))], [...imported.moduleDecls, ...moduleDecls])
  const memberCtx = ({ declarations, receiver }: MemberEmitScope): InferenceCtx =>
    buildInferenceCtx([...declarations], structs, [], undefined, helperReturnSeed, moduleConsts, moduleItems, receiver, enumsHere)
  const fileCtx = (): InferenceCtx => buildInferenceCtx([], structs, [], undefined, helperReturnSeed, moduleConsts)
  const code = { components, helperFns: ctx.helperFns, moduleDecls, moduleItems }
  const lookAtPlaces = (at: typeof code, types?: TypeObserver): void =>
    typeCallbacksByTheirPlace({
      components: at.components,
      helperFns: at.helperFns,
      moduleDecls: at.moduleDecls,
      members: at.moduleItems.flatMap(pluginItemScopes).map((scope) => ({ scope, ctx: memberCtx(scope) })),
      imported,
      inferenceCtx: (c) => ({ ...(c === null ? fileCtx() : componentCtx(c, enumsHere)), enums: enumsHere }),
      warn: (node, message) => types === undefined && ctx.warnings.push(`[${writtenLocation(ctx.source, sourceOffsetOf(node) ?? 0)}] ${message}`),
      types,
    })
  // A literal that fits several declared types is of the one its places ask for (literal-type.ts).
  const states = [...components.flatMap((c) => c.decls.filter((d) => d.kind === 'signal')), ...moduleDecls.filter((md) => md.reactive?.kind === 'signal'), ...moduleItems.flatMap(pluginItemFields)]
  settleLiteralTypes(code, states, structs, lookAtPlaces, () => {
    moduleConsts = constsHere()
    for (const helper of ctx.helperFns) if (inferredReturns.has(helper)) helper.returnType = { kind: 'unknown' }
    liftResults()
    refineHelperReturns([...ctx.helperFns], structs, [], moduleConsts, moduleDecls)
    for (const helper of ctx.helperFns) helperReturnSeed.set(helper.name, helper.returnType)
    moduleConsts = constsHere()
  })
  for (const state of states) state.type = typeByValue(state.type, state.initial)
  // A callback has the type of the place it is written for (contextual-callbacks.ts).
  lookAtPlaces(code)
  structs.splice(structs.length - importedStructs.length)
  for (const helper of imported.helperFns) helperReturnSeed.delete(helper.name)
  moduleConsts = moduleConstsNow()

  // Last of the float passes: a Double the declarations and signatures now agree
  // on reaches the integer literals sitting in those positions (see the module).
  widenLiteralsInDoubleContexts({
    components,
    helperFns: ctx.helperFns,
    moduleDecls,
    inferenceCtx: (c) => (c === null ? defaultCtx : componentCtx(c)),
  })

  // A component-scope array destructure inlines its element read at each use; where a use tests it for absence it
  // must read nil-safely, as the web's `undefined` does (destructure-absence.ts).
  for (const component of components) applyDestructureAbsence([component.decls, component.returnExpr])

  // Items plugins synthesized outside a declaration, then each plugin's last pass over the whole list.
  moduleItems.push(...ctx.lateModuleItems)
  runModuleFinishers(moduleItems, ctx)

  const result: ParseResult = {
    imports: (ast.program.body as AnyNode[])
      .filter((node) => node.type === 'ImportDeclaration')
      .map((node) => node.source.value as string),
    components,
    enums,
    structs,
    moduleDecls,
    moduleItems,
    aliasImports,
    typeImports,
    helperFns: ctx.helperFns,
    refusals: ctx.refusals,
    warnings: ctx.warnings,
    ...(ctx.ownNames.size > 0 ? { ownNames: ctx.ownNames } : {}),
    ...(guardReads !== undefined ? { guardReads } : {}),
  }
  // What this file's plugin scans recorded, for a file that imports from it (`ModuleScan.importedBindings`).
  recordScanState(result, ctx.pluginState)
  recordParsedText(result, ctx.source)
  recordDecodeEvidence(result, decodeTypes.evidence)

  return result
}

/**
 * Pre-pass: parse every top-level `const … = defineTheme({ … })` (a
 * `VariableDeclaration` whose init is the marker call, or a bare theme object)
 * and merge its literal tokens over the defaults into `ctx.theme`. Later
 * definitions override earlier per-entry, so a theme can be split across
 * declarations. Side-effect-free (no warnings) — a non-theme const is skipped.
 */
/** True if `node` is a top-level `const … = defineTheme({ … })` declaration
 *  (bare or export-wrapped) — a compile-time theme source, never emitted. */
function isThemeDefinitionNode(node: AnyNode): boolean {
  const decl = node?.type === 'ExportNamedDeclaration' ? node.declaration : node
  if (!decl || decl.type !== 'VariableDeclaration') return false
  return ((decl.declarations as AnyNode[]) ?? []).some(
    (d) => parseThemeDefinition(d?.init) !== null,
  )
}

function collectTheme(body: AnyNode[], ctx: ParseCtx): void {
  // Accumulate GENERICALLY over whatever groups parseThemeDefinition returns —
  // this was a hand-enumerated color/spacing/radius copy, so when the
  // fontSize/fontWeight groups joined ThemeTable the parser returned them and
  // this site silently dropped them: `font-size: ${(t) => t.fontSize.body}`
  // warn-dropped while the padding token beside it resolved (the hand-listed
  // input-set class — a per-group list rots on the next group).
  const acc: Partial<ThemeTable> = {}
  let found = false
  for (const node of body) {
    const decl = node?.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (!decl || decl.type !== 'VariableDeclaration') continue
    for (const d of (decl.declarations as AnyNode[]) ?? []) {
      const parsed = parseThemeDefinition(d?.init)
      if (!parsed) continue
      found = true
      for (const [group, entries] of Object.entries(parsed)) {
        const key = group as keyof ThemeTable
        acc[key] = { ...(acc[key] as Record<string, never> | undefined), ...entries } as never
      }
    }
  }
  if (found) ctx.theme = mergeTheme(acc)
}

/**
 * Loud-warning for top-level declaration kinds PMTC silently DROPS. None of
 * `interface` / TS `enum` / `class` are consumed by any `try*FromTopLevel`
 * extractor — they emit NOTHING, so a body referencing them produces an
 * undefined-symbol error on the real swiftc/kotlinc build (which the
 * parse-only PR gate can't catch). Each warning redirects to the supported
 * shape. Handles both bare and `export`-wrapped forms.
 */
function warnUnsupportedTopLevelDecl(node: AnyNode, ctx: ParseCtx): void {
  const decl =
    node.type === 'ExportNamedDeclaration' && node.declaration
      ? (node.declaration as AnyNode)
      : node
  // NOTE: a top-level `interface X { … }` is now SYNTHESIZED into a struct by
  // `tryStructFromInterface` (same as an object-shape `type` alias); it warns
  // itself only when it can't (generics / extends / empty). So no interface arm
  // here — enum + class still emit nothing and redirect to the supported form.
  if (decl.type === 'TSEnumDeclaration') {
    const name = (decl.id?.name as string | undefined) ?? 'an enum'
    ctx.warnings.push(
      `Top-level TS \`enum ${name}\` is NOT compiled to native (it emits nothing → native code referencing it won't compile). A string enum or a numeric enum with literal initializers lowers; this one mixes strings and numbers or computes an initializer — give every member a literal of one kind, or use \`type ${name} = 'a' | 'b'\`.`,
    )
  } else if (decl.type === 'ClassDeclaration') {
    const name = (decl.id?.name as string | undefined) ?? 'a class'
    ctx.warnings.push(
      `Top-level \`class ${name}\` is NOT compiled to native (it emits nothing → native code referencing it won't compile). PMTC compiles components, signals, and the canonical primitives — move the logic into functions + signals (or a \`defineStore\` / \`model()\` for stateful logic).`,
    )
  }
}

/**
 * A module-scope statement that runs on the web at import and emits NOTHING natively: `count.set(5)` after
 * `const count = signal(0)` (the web renders 5, native 0), `if (dev) theme.set('dark')`, `router.beforeEach(guard)`.
 * It used to vanish with no word; the component-body twin has always warned. Reached only after every plugin claim
 * and skip, so a statement a plugin lowers is never named. A directive (`'use client'`) is not a statement here.
 */
function warnDroppedTopLevelStatement(node: AnyNode, ctx: ParseCtx): void {
  if (!TOP_LEVEL_STATEMENTS.has(node.type as string)) return
  // A directive, or any bare string literal (`'use client'` below the imports): no effect to lose.
  if (node.type === 'ExpressionStatement' && (typeof node.directive === 'string' || (node.expression?.type === 'Literal' && typeof node.expression.value === 'string'))) return
  ctx.warnings.push(
    `[${locOf(node, ctx)}] A module-scope ${node.type === 'ExpressionStatement' ? 'statement' : `\`${String(node.type).replace(/Statement$/, '').toLowerCase()}\` statement`} is NOT compiled to native — it runs once at import on the web and is DROPPED on iOS and Android (a \`count.set(5)\` here leaves native at the seed, a registration call never happens). Move it into a component (\`onMount\`) or fold it into the declaration's initial value.`,
  )
}

/**
 * Extract module-level `let X = expr` / `const X = expr` bindings.
 * Phase 2 follow-up — closes the TodoMVC `nextId undefined` typecheck
 * blocker. TS source's `let` is mutable; `const` is immutable. The
 * mutability flows through to the target emit (`var`/`let` on Swift,
 * `var`/`val` on Kotlin).
 *
 * Skips:
 *   - declarators inside function bodies (already handled by
 *     tryDeclFromVarDeclarator)
 *   - declarators whose init is a CallExpression to `signal` / `computed`
 *     (those are component-scope reactive decls, not module-level
 *     bindings — caught by tryComponentFromTopLevel); a plugin's
 *     `componentOnlyCalls` get the same treatment below
 *   - destructured patterns (`const { a, b } = obj`) — Phase 3
 *   - non-init declarators (`let x` without value) — defensive bail
 */
function tryModuleDeclsFromTopLevel(node: AnyNode, ctx: ParseCtx): ModuleDeclIR[] | null {
  // Walk through `ExportNamedDeclaration` → `VariableDeclaration`.
  let varDecl: AnyNode | null = null
  if (node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'VariableDeclaration') {
    varDecl = node.declaration
  } else if (node.type === 'VariableDeclaration') {
    varDecl = node
  }
  if (!varDecl) return null

  const isConst = varDecl.kind === 'const'
  const declarators = varDecl.declarations as AnyNode[]
  const out: ModuleDeclIR[] = []
  for (const declarator of declarators) {
    const name = declarator.id?.name as string | undefined
    if (!name) continue // destructured — skip silently
    const init = declarator.init as AnyNode | undefined
    if (!init) continue // bare `let x` — skip
    // Skip declarators whose init is a `signal()` / `computed()` call — those
    // belong inside a component, not at module scope. They shouldn't show up here (the parser walks
    // function bodies separately), but defensive bail catches any
    // shape where a user accidentally writes `const x = signal(0)` at
    // module scope (which would be a runtime bug in Pyreon anyway).
    // A module-scope `signal()` / `computed()` is the file's SHARED state — one value every component (and helper)
    // reads and writes, as on the web. It lowers to a per-file observable singleton (module-state.ts); a `computed`
    // with a block body has no form there yet and is named.
    if (init.type === 'CallExpression') {
      const calleeName = init.callee?.name as string | undefined
      if (calleeName === 'signal' || calleeName === 'computed') {
        const decl = tryDeclFromVarDeclarator(declarator, ctx)
        if (decl?.kind === 'signal' && decl.storageKey === undefined) {
          out.push({ name, mutable: false, type: decl.type, initial: decl.initial, reactive: { kind: 'signal' } })
          continue
        }
        if (decl?.kind === 'computed' && decl.expr !== undefined) {
          out.push({ name, mutable: false, type: decl.type ?? { kind: 'unknown' }, initial: decl.expr, reactive: { kind: 'computed' } })
          continue
        }
        ctx.warnings.push(
          `Module-level binding ${name} initializes via ${calleeName}() in a shape the module-state lowering does not take (a block-bodied computed, a persisted signal) — move it into a component or a store. Skipped.`,
        )
        continue
      }
    }
    // SCOPE-AWARE DECLINE. Every call a plugin lists in `componentOnlyCalls` (`createMachine`,
    // `createI18n`, `syncedSignal`) is
    // recognised only by the COMPONENT-BODY statement walk — they lower to
    // `remember {}` / an `@State`, which have no meaning at file scope, so the
    // recognizers are structurally unreachable here. Before this, such a
    // declaration fell straight through to the emit below and printed the call
    // VERBATIM into Swift/Kotlin with ZERO diagnostics: the native build failed
    // naming a function the user never wrote in that language.
    //
    // The shape is right and only the placement is wrong, so say exactly that.
    // A generic "unsupported" would send someone hunting for a missing feature
    // that is in fact already implemented one scope down.
    if (init.type === 'CallExpression') {
      const scopedName = init.callee?.name as string | undefined
      if (scopedName !== undefined && activeRegistries().scan.componentOnlyCalls.has(scopedName)) {
        ctx.warnings.push(
          `${scopedName}() lowers to native only INSIDE a component body — it becomes a ` +
            `\`remember {}\` / \`@State\`, which has no meaning at module scope. \`${name}\` is ` +
            `declared at file scope, so the call is reproduced VERBATIM in the emit and the ` +
            `native build will fail on it. Move the declaration into the component that uses it.`,
        )
        continue
      }
    }
    // Type annotation when present; otherwise unknown.
    const annotation = declarator.id?.typeAnnotation?.typeAnnotation as AnyNode | undefined
    const type: TypeIR = annotation ? parseTypeAnnotation(annotation, ctx) : { kind: 'unknown' }
    const initialExpr = parseExpr(init, ctx)
    out.push({ name, mutable: !isConst, type, initial: initialExpr })
  }

  return out.length > 0 ? out : null
}

/**
 * Extract a string-literal union type alias as a native enum. Source:
 *
 *   type Filter = 'all' | 'active' | 'completed'
 *   export type Filter = ...
 *
 * Reads the oxc shape: `TSTypeAliasDeclaration` with body `TSUnionType`
 * whose every branch is a `TSLiteralType` wrapping a string `Literal`.
 *
 * Returns null for:
 *   - non-union type aliases (`type Foo = string`)
 *   - non-string union members (`type Mixed = 1 | 'a'`)
 *   - generic type-parameter aliases (`type Box<T> = ...`)
 */
/**
 * Warn (once per package) on top-level imports of a web-only `@pyreon/*`
 * package — they have no native emit. Names the escape-hatch fix so the
 * author isn't left with a cryptic `Cannot find '<Component>' in scope` at
 * native-build time. Sub-path imports (`@pyreon/charts/manual`) match too.
 */
function warnWebOnlyImports(body: AnyNode[], ctx: ParseCtx): void {
  const seen = new Set<string>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string') continue
    // Match the package root, allowing sub-path imports.
    // A scoped sub-path import (`@scope/pkg/x`) normalises to the package root.
    const scoped = src.startsWith('@') ? src.split('/') : undefined
    const pkg = scoped !== undefined && scoped.length >= 2 ? `${scoped[0]}/${scoped[1]}` : src
    // A package with a granular entry in UNLOWERED_PYREON_MODULES is already
    // covered at SYMBOL level, with advice specific to it ("use the namespace
    // form", "validate in a <Web> branch"). That is strictly better than this
    // blanket warning, and firing both would double-report the same import —
    // worse, for a package whose lowered half is what the user imported, the
    // blanket line is simply WRONG. The finer mechanism wins; deferring to it here is what lets the
    // set above be derived from the tier without hand-tuning the overlap.
    // The `/webview` SUBPATH is the documented native bridge for a web-engine
    // package (ECharts, ProseMirror, CodeMirror, an elk/SVG layout): the same
    // web bundle runs inside a WKWebView / Android WebView. Since `pkg` is
    // normalised to the package ROOT, importing it hit the blanket warning --
    // which then told the user to "consume on native via the `<WebView>` bridge
    // subpath", i.e. to do the thing they had just done. A warning that fires
    // on its own recommended fix trains people to ignore it.
    const subpath = src.startsWith('@pyreon/')
      ? src.slice('@pyreon/'.length).split('/')[1]
      : undefined
    const isWebviewBridgeImport = subpath === 'webview'
    if (
      WEB_ONLY_PACKAGES.has(pkg) &&
      findUnloweredModule(pkg, UNLOWERED_PYREON_MODULES) === undefined &&
      !seen.has(pkg) &&
      !isWebviewBridgeImport
    ) {
      seen.add(pkg)
      // The package's OWN manifest rationale, when it has one. A single
      // blanket line cannot serve packages this different: a linter that
      // never reaches a component, a `<head>` manager with no device
      // analogue, and an animation engine whose preset vocabulary DOES
      // cross. Quoting the reason makes the diagnostic specific, and it is
      // generated from the manifest so it cannot drift from the tier table.
      const why = WEB_ONLY_PACKAGES.get(pkg)
      const reason =
        why !== undefined && why !== '' ? why : 'it renders via the DOM / a browser-only library'
      // Native-equivalent FIRST, WebView second: the escape hatch is the
      // right answer for a genuine rendering engine, but it is the WRONG
      // first suggestion for most of this set, and it used to be the only
      // one offered.
      ctx.warnings.push(
        // Joined with a COLON, not a dash: several rationales contain their
        // own em-dash, and two in one sentence reads as a typo.
        // The `WEB-ONLY` token is kept deliberately: it is the stable,
        // greppable classifier callers and tests key on, and the specificity
        // added here belongs AFTER it, not instead of it.
        `${pkg} is WEB-ONLY, with NO native (iOS/Android) emit: ${reason}. On native, prefer the platform-native equivalent — the shared, multi-platform UI vocabulary lives in \`@pyreon/primitives\` (Stack / Text / Button / …), which compiles to all three targets. If the package IS the rendering engine you need, host the web implementation behind a \`<Web>\` escape hatch (web target only) or inside \`<NativeIOS>\` / \`<NativeAndroid>\`.`,
      )
    }
  }
}

/**
 * Push the shared named warning for a computed non-literal key in a config
 * object the compiler has to read statically. `where` names the construct.
 */
function warnDynamicKey(prop: AnyNode, where: string, ctx: ParseCtx): void {
  ctx.warnings.push(
    `${where}: the computed key \`${dynamicKeyText(prop, ctx)}\` is only known at runtime, so this entry cannot be read at compile time and does not lower to native. Write the key literally (\`{ input: … }\`, not \`{ [kind]: … }\`).`,
  )
}

/** The functions of @pyreon/reactivity that the parser and the emitters know themselves. */
const CORE_FUNCTIONS: ReadonlySet<string> = new Set(['signal', 'computed', 'effect', 'batch', 'untrack'])

/** The functions of the framework that the compiler and the loaded plugins lower by name. */
const knownFunctions = (): ReadonlySet<string> => new Set([...CORE_FUNCTIONS, ...nativeLoweredHooks()])

/** What the compiler itself reads by name beside them: a call that belongs to another one, or whose function runs later. */
const READ_FUNCTIONS = ['createRouter', 'defineTheme', 'nextTick', 'onCleanup', 'onMount', 'onUnmount', 'routerTabs', 'watch']

/** Which names an app has for its own things as own names alone: what the compiler and the plugins look for, and what the native runtimes declare. */
function namesTaken(isRuntime: boolean | undefined): (name: string) => boolean {
  const lowered = knownFunctions()
  // The source of a runtime declares the others itself.
  if (isRuntime === true) return (name) => lowered.has(name)
  const { calls, exprs, exportRoles, unlowered } = activeRegistries()
  const read = new Set([
    ...READ_FUNCTIONS,
    ...calls.tier2Calls.keys(),
    ...exprs.identifiers.keys(),
    ...[...exportRoles.values()].flatMap((roles) => [...roles.keys()]),
    ...[...unlowered.values()].flatMap(({ supported }) => [...(supported ?? [])]).filter((name) => /^[a-z]/.test(name)),
  ])

  return (name) => lowered.has(name) || read.has(name) || isRuntimeName(name)
}

/**
 * Loaded plugins declare the supported hook set. Calls outside that set receive
 * a diagnostic instead of silently reproducing an unresolved native function.
 * The compile gate accounts for every registered hook across all call positions.
 */

// Derived once per registry (keyed on the registry itself, so the entry dies with
// the compiler instance that owns it).
const LOWERED_HOOKS = new WeakMap<object, ReadonlySet<string>>()

/**
 * The hooks the parser lowers for `registries` (default: the active ones): the
 * registered services, declaration/statement/pattern calls and function lowerings,
 * so a plugin's lowering never trips the "no native lowering" warning.
 */
export function nativeLoweredHooks(
  registries: CompilerRegistries = activeRegistries(),
): ReadonlySet<string> {
  const key = registries
  let set = LOWERED_HOOKS.get(key)
  if (set === undefined) {
    set = new Set([
      ...registries.serviceTables.hooks,
      ...registries.calls.names,
      ...registries.exprs.functions.keys(),
    ])
    LOWERED_HOOKS.set(key, set)
  }

  return set
}

/**
 * Control-flow components from `@pyreon/core` that do NOT lower to native.
 *
 * `<Show>`, `<For>`, `<Suspense>` and `<ErrorBoundary>` do — they type-check
 * against the Swift stubs today. These do not: they fall through to the
 * generic component emit, which reproduces the tag verbatim as
 * `Switch { Match(when: …) { … } }` or `Portal { … }`. SwiftUI has no such
 * view and neither does PyreonRuntime, so the native build fails with
 * "cannot find 'Switch' in scope" — and nothing warned.
 *
 * `<Index>` is worse than uncompilable: the render callback is stringified
 * INTO a Text, producing `Text(verbatim: "\({ x in … })")`. Nonsense rather
 * than an error, which is the harder failure to notice.
 *
 * `<Portal>` is arguably not a bug so much as a category error — native uses
 * sheets and dialogs, a different model, which the styling table already
 * records as web-only. The control-flow list claiming it simply disagreed with
 * that.
 */
const UNLOWERED_CONTROL_FLOW: ReadonlyMap<string, string> = new Map([
  ['Switch', 'use nested `<Show>` / a ternary — an if/else chain lowers, a Switch view does not'],
  ['Match', 'only meaningful inside `<Switch>`, which does not lower'],
  [
    'Dynamic',
    'a runtime-chosen component has no SwiftUI/Compose analogue — branch explicitly with `<Show>`',
  ],
  ['Portal', 'native uses sheets/dialogs, a different model — use `<Modal>`'],
  ['Index', 'use `<For each={…} by={…}>`, which lowers to ForEach/LazyColumn'],
  [
    'Async',
    'read the source yourself: `<Show when={() => q.data() !== undefined} fallback={…}>`, and `q.error()` in the fallback for a failure',
  ],
])

/**
 * Warn for a control-flow component imported from `@pyreon/core` that has no
 * native lowering.
 *
 * Same reasoning as the hook warning below, and the same scoping: keyed on the
 * IMPORT, so a user's own `<Switch>` from their own module is untouched.
 */
function warnUnloweredControlFlow(body: AnyNode[], ctx: ParseCtx): void {
  const seen = new Set<string>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string' || !src.startsWith('@pyreon/core')) continue
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      if (spec.type !== 'ImportSpecifier') continue
      const imported = spec.imported?.name ?? spec.imported?.value
      if (typeof imported !== 'string') continue
      // `_tag` is what the Plain Mode pass makes of a tag that is a prop or state: `Dynamic` in all but name.
      const advice = UNLOWERED_CONTROL_FLOW.get(imported === '_tag' ? 'Dynamic' : imported)
      if (advice === undefined || seen.has(imported)) continue
      seen.add(imported)
      ctx.warnings.push(
        `${imported === '_tag' ? 'A JSX tag that is a prop or state' : `<${imported}>`} has NO native lowering — the tag is reproduced verbatim in the emitted Swift/Kotlin, where no such view exists, so the native build fails with "cannot find '${imported}' in scope". Instead: ${advice}. Lowering natively: <Show>, <For>, <Suspense>, <ErrorBoundary>.`,
      )
    }
  }
}

/**
 * Warn for a `use*` imported from a `@pyreon/*` package that has no native
 * lowering.
 *
 * Scoped to PYREON imports on purpose: a user's own `useThing()` is ordinary
 * code the compiler may well handle, and warning about it would be noise. An
 * import from `@pyreon/hooks` is a claim on framework behaviour that native
 * cannot honour, which is exactly the case worth naming.
 */
/**
 * Pyreon modules whose NON-HOOK exports have no native lowering.
 *
 * The hook arc above keys on `/^use[A-Z]/`, so plain exports fell straight
 * through: `pipe`/`map` from @pyreon/rx, and
 * `createPermissions` from @pyreon/permissions all emitted verbatim and failed
 * BOTH targets with no diagnostic at all — while `useQuery` right next to them
 * warned properly.
 *
 * Scoped to NON-HOOK imports on purpose. It keeps this list from
 * double-warning with the hook arc, and it handles PARTIAL support for free:
 * `usePermissions` genuinely lowers (verified) while `createPermissions` does
 * not, so warning per-export rather than per-package is what keeps the
 * permissions entry honest.
 *
 * Every entry here was MEASURED, not assumed — `@pyreon/url-state` and
 * `@pyreon/toast` look like candidates but already warn through other paths,
 * and `@pyreon/state-tree`'s `model()` lowers cleanly, so none of them is
 * listed.
 */
export const UNLOWERED_PYREON_MODULES: ReadonlyMap<string, UnloweredModule> = new Map([
  [
    '@pyreon/core',
    {
      // MEASURED: onMount lowers (and h / Fragment / Show / For / Suspense are
      // handled by their own emit paths). These four do not.
      advice:
        'these have no native emit — build class strings inline instead of `cx()`, destructure props directly instead of `splitProps()`, and use a plain counter or a stable literal instead of `createUniqueId()`; `lazy()` has no native code-splitting equivalent',
      unsupported: new Set(['lazy', 'cx', 'createUniqueId', 'splitProps']),
    },
  ],
])

/**
 * Warn for a NON-HOOK export imported from a module with no native runtime.
 *
 * Same shape and same reasoning as the hook and control-flow warnings: keyed on
 * the IMPORT, so a user's own `map` or `s` from their own module is untouched.
 */
function warnUnloweredPyreonModules(body: AnyNode[], ctx: ParseCtx): void {
  const seen = new Set<string>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string') continue
    // ROOT-normalized lookup: `@pyreon/charts` must match the
    // `@pyreon/charts` entry — an exact-string get left every subpath
    // import SILENT (no symbol warn, and warnWebOnlyImports skips packages
    // that have an entry here, so nothing fired at all). The `/webview`
    // subpath is the documented native bridge and stays exempt, mirroring
    // warnWebOnlyImports — a warning that fires on its own recommended fix
    // trains people to ignore it.
    const srcRoot = src.startsWith('@pyreon/')
      ? `@pyreon/${src.slice('@pyreon/'.length).split('/')[0] ?? ''}`
      : src
    const isWebviewBridge =
      src.startsWith('@pyreon/') && src.slice('@pyreon/'.length).split('/')[1] === 'webview'
    const entry =
      findUnloweredModule(src, UNLOWERED_PYREON_MODULES) ??
      findUnloweredModule(srcRoot, UNLOWERED_PYREON_MODULES)
    if (entry === undefined || isWebviewBridge) continue
    // A type-only import (`import type { X }` or the per-specifier `import {
    // type X }`) is TS-erased before this code ever runs — it names no
    // runtime symbol for the native emit to lower, so warning about it is
    // always wrong. Caught here because `SankeyLink`/`SankeyNode` (the plot
    // subpath's own type exports) reached this loop and were warned as
    // "has NO native lowering" despite never being a value the emitter sees.
    if ((node as { importKind?: string }).importKind === 'type') continue
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      if (spec.type !== 'ImportSpecifier') continue
      if ((spec as { importKind?: string }).importKind === 'type') continue
      const imported = spec.imported?.name ?? spec.imported?.value
      if (typeof imported !== 'string') continue
      // The hook arc already covers these; warning again would double-report.
      if (/^use[A-Z]/.test(imported)) continue
      // Exports that genuinely lower must stay silent — over-warning turns the
      // diagnostic into noise, and `rx` is a live example of a module that is
      // only PARTLY unlowered.
      if (entry.supported?.has(imported)) continue
      // An import a plugin's scan marked as consumed by lowering (`createHttp({ schema })`'s schema
      // name, a stream opener used only as a `useStream` source): nothing of it reaches the emit.
      if (ctx.loweredImports.has(`${src}#${imported}`) || ctx.loweredImports.has(`*#${imported}`))
        continue
      // A component the emitters DROP with their own named warning at the use site
      // (a web-only one): nothing reaches Swift/Kotlin, so "reproduced verbatim …
      // the native build fails" would be false.
      if (entry.dropped?.has(imported) === true) continue
      // When a module lists `unsupported`, ONLY those warn — everything else in
      // it lowers and must stay silent.
      if (entry.unsupported !== undefined && !entry.unsupported.has(imported)) continue
      if (seen.has(imported)) continue
      seen.add(imported)
      ctx.warnings.push(
        `${imported} (from ${src}) has NO native lowering — it is reproduced verbatim in the emitted Swift/Kotlin, where no such symbol exists, so the native build fails with "cannot find '${imported}' in scope". Instead: ${entry.advice}. Or keep the call behind a \`<Web>\` escape hatch.`,
      )
    }
  }
}

/**
 * The plugin-owned module a `@pyreon/*` import specifier belongs to, when that
 * module's plugin is NOT loaded in this compile; `undefined` otherwise.
 * Longest match wins, so `@pyreon/core/plain` is not mistaken for `@pyreon/core`.
 */
function unloadedPluginModule(src: string): string | undefined {
  if (!src.startsWith('@pyreon/')) return undefined
  // The `/webview` subpath is the documented native bridge, not a lowering.
  if (src.slice('@pyreon/'.length).split('/')[1] === 'webview') return undefined
  let match: string | undefined
  for (const module of PLUGIN_OWNED_MODULES) {
    if (
      (src === module || src.startsWith(`${module}/`)) &&
      (match === undefined || module.length > match.length)
    ) {
      match = module
    }
  }
  if (match === undefined) return undefined
  const loaded = activeRegistries().loadedModules

  return loaded.has(match) || loaded.has(src) ? undefined : match
}

/**
 * Warn when a `@pyreon/*` package that owns a native compiler plugin is
 * imported but its plugin is not loaded. Since the package-owned lowering
 * migration the compiler knows no library, so without the plugin those imports
 * are emitted VERBATIM and the native build fails with "cannot find … in scope",
 * far from the cause. One warning per package, naming the imports and the fix.
 *
 * Packages whose non-hook surface lowers in the core (`CORE_LOWERED_SURFACE`)
 * are left to the unlowered-hook warning. Type-only imports name nothing the
 * emit sees and never count.
 */
function warnUnloadedPluginImports(body: AnyNode[], ctx: ParseCtx): void {
  const names = new Map<string, string[]>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    if ((node as { importKind?: string }).importKind === 'type') continue
    const src = node.source?.value
    if (typeof src !== 'string') continue
    const module = unloadedPluginModule(src)
    if (module === undefined || CORE_LOWERED_SURFACE.has(module)) continue
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      if ((spec as { importKind?: string }).importKind === 'type') continue
      const name =
        spec.type === 'ImportSpecifier'
          ? (spec.imported?.name ?? spec.imported?.value)
          : spec.local?.name
      if (typeof name !== 'string') continue
      const list = names.get(module) ?? []
      if (!list.includes(name)) list.push(name)
      names.set(module, list)
    }
  }
  for (const [module, imported] of names) {
    if (imported.length === 0) continue
    ctx.warnings.push(
      `${imported.join(', ')} (from ${module}) has NO native lowering in this compile: ${module} lowers through its own native compiler plugin, and that plugin is not loaded, so the imports are reproduced verbatim and the native build fails with "cannot find '${imported[0]}' in scope". Declare ${module} in the app's package.json dependencies (the native CLI loads plugins only from declared dependencies), or pass its plugin to createCompiler({ plugins }).`,
    )
  }
}

function warnUnloweredPyreonHooks(body: AnyNode[], ctx: ParseCtx): void {
  const seen = new Set<string>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string' || !src.startsWith('@pyreon/')) continue
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      if (spec.type !== 'ImportSpecifier') continue
      const imported = spec.imported?.name ?? spec.imported?.value
      if (typeof imported !== 'string') continue
      if (!/^use[A-Z]/.test(imported)) continue
      if (nativeLoweredHooks().has(imported)) continue
      // Its package's plugin is not loaded: warnUnloadedPluginImports already
      // named the package and the fix, which is the actual cause.
      const unloaded = unloadedPluginModule(src)
      if (unloaded !== undefined && !CORE_LOWERED_SURFACE.has(unloaded)) continue
      if (seen.has(imported)) continue
      seen.add(imported)
      // Prefer the package's OWN advice when it has one. The generic tail
      // ("replace it with a hook PMTC lowers, or hand-roll the behaviour from
      // signals") is true but leaves the author guessing; an entry in
      // UNLOWERED_PYREON_MODULES names the actual alternative for THAT
      // package, which is the whole reason that map exists.
      // Root-normalized like the specifier loop above — a hook imported from
      // a SUBPATH must still get its package's advice.
      const advSrcRoot = src.startsWith('@pyreon/')
        ? `@pyreon/${src.slice('@pyreon/'.length).split('/')[0] ?? ''}`
        : src
      const moduleAdvice = (
        findUnloweredModule(src, UNLOWERED_PYREON_MODULES) ??
        findUnloweredModule(advSrcRoot, UNLOWERED_PYREON_MODULES)
      )?.advice
      ctx.warnings.push(
        `${imported}() (from ${src}) has NO native lowering — the call is reproduced verbatim in the emitted Swift/Kotlin, where no such function exists, so the native build fails with "cannot find '${imported}' in scope". ${
          moduleAdvice
            ? `Instead: ${moduleAdvice}. Or keep it behind a \`<Web>\` escape hatch.`
            : 'Use it behind a `<Web>` escape hatch (web target only), replace it with a hook PMTC lowers, or hand-roll the behaviour from signals. The lowered set is NATIVE_LOWERED_HOOKS in parse.ts.'
        }`,
      )
    }
  }
}

/** Imported names the emitters' own alias hooks intercept, kept in sync with
 *  the guards in emit-swift/emit-kotlin. Tags claimed by a registered element
 *  lowering (`element-lowering.ts`) are tracked through the registry instead,
 *  so a plugin's tags get the same import guard with no edit here. */

/**
 * Types explicitly imported from a `@pyreon/*` package, by local name: `import type { X } from '@pyreon/y'` and
 * `import { type X } from '@pyreon/y'`. Only the explicit forms count — an ordinary `import { X }` of a capitalised name
 * is far more often a component or a value, and guessing would flag working code.
 */
function collectPyreonTypeImports(body: AnyNode[]): Map<string, { source: string; imported: string }> {
  const map = new Map<string, { source: string; imported: string }>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string' || !src.startsWith('@pyreon/')) continue
    const scoped = src.split('/')
    const pkg = scoped.length >= 2 ? `${scoped[0]}/${scoped[1]}` : src
    const whole = (node as { importKind?: string }).importKind === 'type'
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      const local = spec?.local?.name
      const imported = spec?.imported?.name
      if (typeof local !== 'string' || typeof imported !== 'string') continue
      if (whole || (spec as { importKind?: string }).importKind === 'type') map.set(local, { source: pkg, imported })
    }
  }

  return map
}

/**
 * Collect each local name with its source package and original imported name.
 * emit uses it to intercept `<Element>` / `<Row>` / … ONLY when the tag is
 * imported from its expected package, so a user component that happens to
 * share one of these names (e.g. `import { Row } from './my-components'`) is
 * NOT mis-lowered as a coolgrid Row. Records by LOCAL name (the JSX tag), and
 * normalises a sub-path import (`@pyreon/coolgrid/x`) to its package root.
 */
function collectAliasImports(body: AnyNode[]): Map<string, { source: string; imported: string }> {
  const map = new Map<string, { source: string; imported: string }>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const src = node.source?.value
    if (typeof src !== 'string') continue
    // A scoped sub-path import (`@scope/pkg/x`) normalises to the package root.
    const scoped = src.startsWith('@') ? src.split('/') : undefined
    const pkg = scoped !== undefined && scoped.length >= 2 ? `${scoped[0]}/${scoped[1]}` : src
    // An export already covered at the IMPORT is not tracked for the call-site warning below — it would double-report.
    // That is decided PER EXPORT, mirroring the import-level loop in `warnUnloweredPyreonImports`: a blanket web-only
    // package covers all of its exports, but a module with per-export advice covers only the exports that loop warns
    // on. A module that lists `unsupported` (core, reactivity — where listing what DOES lower would be most of the
    // public surface) warns ONLY those names, so every other export is judged by what the emitter actually produced.
    // Treating the whole module as covered left `isClient`, `getCurrentScope`, `createRef`… with no warning at all.
    const unloweredEntry =
      findUnloweredModule(src, UNLOWERED_PYREON_MODULES) ?? findUnloweredModule(pkg, UNLOWERED_PYREON_MODULES)
    const warnedAtImport = (imported: string): boolean => {
      if (WEB_ONLY_PACKAGES.has(pkg)) return true
      if (unloweredEntry === undefined) return false
      // Exports the module says DO lower are handled by their lowering, whose output may legitimately contain the same
      // spelling (`model(…)`, `line(…)`); judging them by survival would flag working code.
      if (unloweredEntry.supported?.has(imported)) return true
      if (unloweredEntry.dropped?.has(imported) === true) return true
      if (unloweredEntry.unsupported !== undefined) return unloweredEntry.unsupported.has(imported)

      return true
    }
    const typeOnlyImport = (node as { importKind?: string }).importKind === 'type'
    for (const spec of (node.specifiers as AnyNode[]) ?? []) {
      const local = spec?.local?.name
      const imported = spec?.imported?.name
      // `import * as v from 'valibot'` has no imported name; the namespace itself is what survives.
      if (
        THIRD_PARTY_SCHEMA_LIBRARIES.has(pkg) &&
        !typeOnlyImport &&
        (spec as { type?: string }).type === 'ImportNamespaceSpecifier' &&
        typeof local === 'string'
      ) {
        map.set(local, { source: pkg, imported: local })
        continue
      }
      if (typeof local !== 'string' || typeof imported !== 'string') continue
      if (
        (THIRD_PARTY_SCHEMA_LIBRARIES.has(pkg) ||
          (pkg.startsWith('@pyreon/') && !warnedAtImport(imported))) &&
        !typeOnlyImport &&
        (spec as { importKind?: string }).importKind !== 'type' &&
        /^[a-z]/.test(imported) &&
        // The hook arc (`warnUnloweredPyreonHooks`) already names every unlowered `use*`.
        !/^use[A-Z]/.test(imported)
      ) {
        // A value import of a function from a Pyreon package, remembered so the emitters can name it if the call
        // survives to the verbatim tail (see `verbatimPyreonCallWarning`). Lowered ones never get there.
        map.set(local, { source: pkg, imported })
      }
    }
  }

  return map
}

/**
 * Module-scope `const X = 'literal'` bindings. Deliberately narrow: top level
 * only, `const` only, a bare string literal only. A `let`, a template with an
 * interpolation, or a value computed at runtime is NOT statically known, and
 * treating it as though it were would bake a stale value into the emit.
 */
function collectStringConsts(body: AnyNode[], out: Map<string, string>): void {
  for (const node of body) {
    const decl =
      node.type === 'VariableDeclaration'
        ? node
        : node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'VariableDeclaration'
          ? node.declaration
          : undefined
    if (!decl || decl.kind !== 'const') continue
    for (const d of (decl.declarations as AnyNode[] | undefined) ?? []) {
      const name = (d.id as { name?: string } | undefined)?.name
      // oxc uses NULL for an absent initializer, not undefined — an
      // `=== undefined` check passes it straight through and the next property
      // read throws. Same shape that made an earlier detector in this file
      // silently inert; here it took out 40-odd suites instead, which is the
      // better failure of the two.
      const init = d.init as AnyNode | null | undefined
      if (typeof name !== 'string' || !init) continue
      if (init.type === 'Literal' && typeof init.value === 'string') {
        out.set(name, init.value)
      } else if (
        // A template with NO interpolation is just a string spelled differently.
        init.type === 'TemplateLiteral' &&
        ((init.expressions as unknown[] | undefined)?.length ?? 0) === 0
      ) {
        const cooked = (init.quasis as AnyNode[] | undefined)?.[0]?.value?.cooked
        if (typeof cooked === 'string') out.set(name, cooked)
      }
    }
  }
}

/**
 * The statically-known string an argument denotes — an inline literal, or a
 * module-scope `const` collected above. Null when it cannot be known, which is
 * the caller's cue to WARN rather than to drop the declaration.
 */
function staticStringArg(node: AnyNode | null | undefined, ctx: ParseCtx): string | null {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node.type === 'Identifier' && typeof node.name === 'string') {
    return ctx.stringConsts.get(node.name) ?? null
  }

  return null
}

/** Tiny initial-value type inference for signal seeds.
 *  Matches the inference contract `tryDeclFromVarDeclarator` uses
 *  for component-scope signals. */
function inferTypeFromInitial(initial: ExprIR): TypeIR {
  // Unary on a literal — `signal(-5)` / `signal(-9.5)` / `signal(+3)` parse as
  // a `unary` node WRAPPING the literal, which otherwise fell through to
  // `Any` (`@State private var n: Any = -5`), breaking arithmetic AND making
  // generic Swift Math overloads (`abs`) resolve to the C `Int32` form. `-`/
  // `+` preserve the underlying number type (int vs float from the literal);
  // `!` on a boolean literal is boolean. The emit already renders the unary
  // value verbatim (`-5`), so only the TYPE inference was missing.
  if (initial.kind === 'unary') {
    if (initial.op === '-' || initial.op === '+') {
      const inner = inferTypeFromInitial(initial.argument)
      if (inner.kind === 'number') return inner
    } else if (initial.op === '!') {
      return { kind: 'boolean' }
    }
  }
  if (initial.kind === 'literal') {
    if (typeof initial.value === 'number') {
      // A non-integer literal (`12.5`) is fractional → Double; an
      // integer literal stays Int (PMTC's ergonomic default).
      // A whole literal outside the 32-bit range is a Double too (`number-literal.ts`), as every other typing pass reads it.
      return isDoubleLiteralValue(initial.value) ? { kind: 'number', float: true } : { kind: 'number' }
    }
    if (typeof initial.value === 'string') return { kind: 'string' }
    if (typeof initial.value === 'boolean') return { kind: 'boolean' }
  }
  // Homogeneous array literal → typed element. `signal([12.5, 8.3])` (no
  // explicit generic) previously degraded to `Any`, which can't be
  // iterated in a SwiftUI `ForEach` / Compose `items()` or fed to a
  // typed reduce. Infer the element type when EVERY element is a literal
  // of the same primitive; mixed / empty / non-literal arrays stay
  // `unknown` (→ `Any`, the safe pre-existing behaviour). Complements the
  // explicit-generic refinement (`signal<number[]>([…])`) — this is the
  // inferred-generic path.
  if (initial.kind === 'array') {
    const els = initial.elements
    if (els.length === 0) return { kind: 'unknown' }
    if (els.every((e) => e.kind === 'literal' && typeof e.value === 'string')) {
      return { kind: 'array', element: { kind: 'string' } }
    }
    if (els.every((e) => e.kind === 'literal' && typeof e.value === 'boolean')) {
      return { kind: 'array', element: { kind: 'boolean' } }
    }
    if (els.every((e) => e.kind === 'literal' && typeof e.value === 'number')) {
      // Any fractional element ⇒ Double; flag whole-number literals
      // `float` so they render `15.0` (Swift promotes integer literals in
      // a `[Double]` context but Kotlin's `List<Double>` rejects a bare
      // `Int`). Reuses the literal-float emit.
      const anyFractional = els.some(
        (e) => e.kind === 'literal' && typeof e.value === 'number' && !Number.isInteger(e.value),
      )
      if (anyFractional) {
        for (const e of els) {
          if (e.kind === 'literal' && typeof e.value === 'number' && Number.isInteger(e.value)) {
            e.float = true
          }
        }

        return { kind: 'array', element: { kind: 'number', float: true } }
      }

      return { kind: 'array', element: { kind: 'number' } }
    }
    // Array of FLAT object literals → array of the (homogeneous) inferred
    // element struct. `signal([{ id: 1, name: "a" }])` (no generic) previously
    // degraded to `Any` even though the emit synthesized a struct for the
    // element — so the signal annotation was `Any` while its value was
    // `[__Obj]`, failing swiftc. Infer the element from the FIRST object
    // literal; a non-object / non-flat / un-inferrable first element bails.
    if (els.every((e) => e.kind === 'object')) {
      const elemType = inferFlatObjectType(els[0]!)
      if (elemType !== null) return { kind: 'array', element: elemType }
    }
    // Array of ARRAYS → recurse into the element type. `signal([[1, 2], [3, 4]])`
    // (no generic) degraded to `Any` — the value `[[1, 2], …]` is valid Swift but
    // the `Any` annotation fails swiftc (`grid[0][1]` then also degrades). Infer
    // the element from the FIRST inner array (the first-element convention the
    // object case above uses); recursive, so `[[[1]]]` → `[[[Int]]]`. Swift-only
    // in effect — Kotlin infers `List<List<…>>` on its own.
    if (els.every((e) => e.kind === 'array')) {
      const elemType = inferTypeFromInitial(els[0]!)
      if (elemType.kind !== 'unknown') {
        // If the leaf element is fractional, flag EVERY nested integer literal
        // float — the number-array branch only float-flagged els[0]'s, so
        // sibling inner arrays keep bare Ints that Kotlin's `List<List<Double>>`
        // rejects (and Swift renders `2` not `2.0`). Recursive over the nesting.
        const leafFloat = (t: TypeIR): boolean =>
          (t.kind === 'number' && t.float === true) || (t.kind === 'array' && leafFloat(t.element))
        if (leafFloat(elemType)) {
          const flagInts = (e: ExprIR): void => {
            if (e.kind === 'array') {
              for (const x of e.elements) flagInts(x)
            } else if (
              e.kind === 'literal' &&
              typeof e.value === 'number' &&
              Number.isInteger(e.value)
            ) {
              e.float = true
            }
          }
          for (const inner of els) flagInts(inner)
        }

        return { kind: 'array', element: elemType }
      }
    }
  }
  // `new Map<K, V>()` / `new Set<T>()` / `new Set(seedArr)` → the collection
  // TypeIR. Without this the signal's declared type degraded to `Any`
  // (`@State private var seen: Any = Set<String>()`), so `inferType(seen())`
  // returned `Any` and NONE of the already-wired Map/Set lowerings fired —
  // `.size`/`.has`/`.get`/`.add`/`.delete` passed through verbatim and failed
  // swiftc/kotlinc. The `new-collection` ExprIR already carries the element
  // types (from the NewExpression parser); build the matching TypeIR so the
  // signal annotation and its downstream reads agree on one native collection
  // type. Mirrors `inferType`'s own `new-collection` case in infer-type.ts.
  if (initial.kind === 'new-collection') {
    if (initial.collection === 'map') {
      // The index-by form without generic arguments is typed by binding its
      // callback parameter, which needs the inference context this structural
      // pass does not have.
      if (initial.keyType === undefined || initial.valueType === undefined) return { kind: 'unknown' }
      return { kind: 'map', key: initial.keyType, value: initial.valueType }
    }
    if (initial.elementType !== undefined) {
      return { kind: 'set', element: initial.elementType }
    }
    // `new Set(seedArr)` — recover the element type from the seed array.
    const seedT =
      initial.seed !== undefined ? inferTypeFromInitial(initial.seed) : { kind: 'unknown' as const }
    if (seedT.kind === 'array') return { kind: 'set', element: seedT.element }

    return { kind: 'unknown' }
  }
  // Object literal → an object TypeIR. The emit synthesizes a struct from
  // the shape and annotates the signal with it (instead of `Any`, which can't
  // be a typed value downstream). Paired with the emit-side
  // `_structFieldsToName` registration so the type annotation and the value's
  // struct constructor agree on ONE name (the top-level type emits before the
  // value, so the registration is in time). `signal({ x: 1, y: 2 })` → a
  // struct, not `Any`. Nested objects and array fields are synthesized too (see
  // `inferFlatObjectType`).
  if (initial.kind === 'object') {
    const flat = inferFlatObjectType(initial)
    if (flat !== null) return flat
  }

  return { kind: 'unknown' }
}

/**
 * Infer an object literal's TypeIR. Every field must be synthesizable
 * (`isSynthesizableFieldType`): a scalar (number/string/boolean), a nested
 * object, or an array of those. A spread, an empty object, or any other field
 * (a function, a mixed array, a bare identifier) returns null (the caller
 * degrades to `unknown`). Covers `signal({ x: 1, y: 2 })` and the elements of
 * `signal([{ id: 1, name: "a" }])`.
 */
function inferFlatObjectType(obj: Extract<ExprIR, { kind: 'object' }>): TypeIR | null {
  if ((obj.spreads?.length ?? 0) > 0 || obj.fields.length === 0) return null
  const fields: { name: string; type: TypeIR }[] = []
  for (const f of obj.fields) {
    const ft = inferTypeFromInitial(f.value)
    // A field is synthesizable when it is a scalar (the original flat case),
    // a NESTED all-scalar object (recursion — `inferTypeFromInitial` routes
    // `{…}` back here), or an ARRAY whose leaves are scalar/object. Anything
    // that degraded to `unknown` (a spread, a function, a mixed array, a
    // bare identifier) bails the whole object → the signal stays `Any`
    // (unchanged, no regression).
    if (!isSynthesizableFieldType(ft)) return null
    fields.push({ name: f.name, type: ft })
  }

  return { kind: 'object', fields }
}

/**
 * Can this inferred field TypeIR be synthesized into a nested struct? Scalars,
 * nested object records, and arrays whose (recursive) element is scalar/object.
 * Rejects `unknown` / `map` / `set` / `union` / `function` / `typeRef` — those
 * are outside the all-scalar-leaf synthesis contract and keep the object `Any`.
 */
function isSynthesizableFieldType(t: TypeIR): boolean {
  if (t.kind === 'number' || t.kind === 'string' || t.kind === 'boolean') return true
  if (t.kind === 'object') return true
  if (t.kind === 'array') return isSynthesizableFieldType(t.element)

  return false
}

/**
 * The struct name a value's TYPE refers to: `Metric` (a `typeRef`) or
 * `Metric[]` (an array of one). Otherwise undefined.
 */
function structNameOfType(t: TypeIR): string | undefined {
  if (t.kind === 'typeRef') return t.name
  if (t.kind === 'array' && t.element.kind === 'typeRef') return t.element.name
  return undefined
}

/** Flatten an initializer ExprIR to its top-level object literals. */
function collectObjectLiterals(e: ExprIR): Extract<ExprIR, { kind: 'object' }>[] {
  if (e.kind === 'object') return [e]
  if (e.kind === 'array') return e.elements.flatMap(collectObjectLiterals)
  return []
}

/** The TS spelling of an integer decode target, for its warning: `number`, `number[]`, `Record<string, number>`. */
function decodeTargetText(t: TypeIR): string {
  switch (t.kind) {
    case 'array':
      return `${decodeTargetText(t.element)}[]`
    case 'map':
      return `Record<string, ${decodeTargetText(t.value)}>`
    case 'union':
      return t.branches.map(decodeTargetText).join(' | ')
    default:
      return t.kind
  }
}

/** `id`, `userId`, `user_id`, `userID` — the field names the integer default is right for by construction. */
const isIdShapedField = (name: string): boolean => name === 'id' || /(?:[a-z0-9]Id|ID|_id)$/.test(name)

/**
 * Issue #3956 item 1: a struct a native JSON decode TARGETS — a fetch, query, mutation, infinite-query
 * page or stream event (each recorded through `recordDecode`), or a typed `JSON.parse` — whose `number`
 * field is still the integer default (Swift `Int` / Kotlin `Long`) after every refinement. TS `number`
 * carries no int/float distinction, so a fractional JSON value (`1.2`) fails the WHOLE decode on iOS and
 * Android (a request's `data` stays empty, a `JSON.parse` throws) while the web accepts the payload. Defaulting to Double instead
 * would break every id-shaped field and change all existing output, so this only WARNS, once per
 * struct, naming the fields and the `type Double = number` fix.
 *
 * Walks array elements, optional/union branches and nested struct fields. A decode whose `response`
 * names a schema is skipped: the schema already settled each field (`s.number()` → Double), so an
 * integer that survives it is the schema's `.int()` — evidence, not a default. An id-shaped field is
 * never flagged, and a field typed `Int` (`type Int = number`) is the author saying "whole number".
 */
function warnIntegerDecodeFields(
  structs: readonly StructIR[],
  decodes: ParseCtx['responseDecodes'],
  warnings: string[],
): void {
  // No early return on an empty struct list: an inline object or a bare `number` target has no struct to declare.
  if (decodes.length === 0) return
  const byName = new Map(structs.map((s) => [s.name, s]))
  const visited = new Set<string>()
  const visitedInline = new Set<TypeIR>()
  // A declared struct by its name; an INLINE object type (`useFetch<{ price: number }>` before its struct is
  // synthesized, a nested `{ … }` field) by its field list — both decode the same way.
  const ordered: { name: string; fields: readonly { name: string; type: TypeIR }[] }[] = []
  const visit = (t: TypeIR): void => {
    switch (t.kind) {
      case 'array':
      case 'set':
        visit(t.element)
        return
      case 'map':
        // `Record<string, Pts>` decodes every value as `Pts`.
        visit(t.value)
        return
      case 'union':
        for (const b of t.branches) visit(b)
        return
      case 'object':
        if (visitedInline.has(t)) return
        visitedInline.add(t)
        ordered.push({ name: `{ ${t.fields.map((f) => f.name).join(', ')} }`, fields: t.fields })
        for (const f of t.fields) visit(f.type)

        return
      case 'typeRef': {
        const s = byName.get(t.name)
        // A type declared in another file (`external` here) is named too: the decode is THIS file's, and the declaring
        // file never sees it, so skipping it left an imported decode type's integer fields unwarned in every file.
        if (s === undefined || visited.has(s.name)) return
        visited.add(s.name)
        ordered.push(s)
        for (const f of s.fields) visit(f.type)

        return
      }
      default:
        return
    }
  }
  for (const d of decodes) if (d.response === undefined) visit(d.type)
  const isInteger = (t: TypeIR): boolean =>
    (t.kind === 'number' && t.float !== true) ||
    (t.kind === 'array' && isInteger(t.element)) ||
    // `Record<string, number>` holds integers: `{"x":1.5}` fails the decode like a field would.
    (t.kind === 'map' && isInteger(t.value)) ||
    (t.kind === 'union' &&
      t.branches.some((b) => b.kind !== 'null' && b.kind !== 'undefined') &&
      t.branches.every((b) => b.kind === 'null' || b.kind === 'undefined' || isInteger(b)))
  // A BARE integer target (`useFetch<number>`, `useFetch<number[]>`, `useQuery<Record<string, number>>`) has no field to
  // name; it fails the same way on `42.5` / `[1, 2.5]`.
  const bare = new Set<string>()
  for (const d of decodes) {
    if (d.response !== undefined || !isInteger(d.type)) continue
    const shown = decodeTargetText(d.type)
    if (bare.has(shown)) continue
    bare.add(shown)
    warnings.push(
      `A native JSON decode (a fetch, query, mutation, stream or \`JSON.parse\`) targets \`${shown}\`, an INTEGER on native (Swift \`Int\` / Kotlin \`Long\`) — TS \`number\` carries no int/float distinction. A fractional value (\`1.5\`) fails the WHOLE decode on iOS and Android, silently. Declare \`type Double = number\` and use it in the type argument; if it is always a whole number, use \`type Int = number\` to say so.`,
    )
  }
  for (const s of ordered) {
    // An id is the case the integer default exists for, and it is in nearly every response type — warning on it would bury the
    // fields that matter and fail every zero-warning gate over a correct lowering.
    const fields = s.fields.filter((f) => isInteger(f.type) && !isIdShapedField(f.name)).map((f) => f.name)
    if (fields.length === 0) continue
    const named = fields.map((f) => `\`${f}\``).join(', ')
    const fixes = fields.map((f) => `\`${f}: Double\``).join(', ')
    warnings.push(
      `A native JSON decode (a fetch, query, mutation, stream or \`JSON.parse\`) targets \`${s.name}\`, whose ${fields.length === 1 ? 'field' : 'fields'} ${named} ${fields.length === 1 ? 'is' : 'are'} \`number\` and lowers to an INTEGER (Swift \`Int\` / Kotlin \`Long\`) — TS \`number\` carries no int/float distinction. If the JSON can carry a fractional value (\`1.2\`), the WHOLE decode fails on iOS and Android — a request's \`data\` stays empty, silently; a \`JSON.parse\` throws. Declare \`type Double = number\` and type it ${fixes}. If it is always a whole number, declare \`type Int = number\` and type it \`Int\` to say so (an \`id\` / \`…Id\` field is never flagged).`,
    )
  }
}

/**
 * Double-type follow-up — refine struct `number` fields to `Double` when
 * a signal initializer assigns a fractional literal. A `type X = { rate:
 * number }` annotation can't carry fractional-ness, so the struct field
 * defaults to Int; the literal initializer (`signal<X[]>([{ rate: 0.5 }])`)
 * is the only place the fractional-ness is visible.
 *
 * Strictly ADDITIVE: only ever flips `{ kind:'number' }` →
 * `{ kind:'number', float:true }`, and only on a fractional literal, so
 * integer-valued structs are never touched (zero regression). v1 covers
 * top-level struct fields assigned from a signal-typed-as-struct (or
 * struct[]); nested structs are left for a later slice.
 */
function refineStructFloatsFromInitializers(
  structs: StructIR[],
  components: ComponentIR[],
  moduleDecls: readonly ModuleDeclIR[],
  componentCtx: (c: ComponentIR) => InferenceCtx,
  moduleConsts: Map<string, TypeIR>,
): void {
  if (structs.length === 0) return
  const byName = new Map(structs.map((s) => [s.name, s]))
  const refine = (type: TypeIR, initial: ExprIR, ctx: InferenceCtx): void => {
    const structName = structNameOfType(type)
    if (structName === undefined) return
    const struct = byName.get(structName)
    if (struct === undefined) return
    refineFieldsFromObjectLiterals(struct.fields, collectObjectLiterals(initial), ctx)
  }
  for (const c of components) {
    const ctx = componentCtx(c)
    for (const d of c.decls) {
      if (d.kind === 'signal') refine(d.type, d.initial, ctx)
      // An ANNOTATED local (`const row: TooltipRow = { value: 1.5, … }`) is the same evidence as a signal seed: the
      // annotation names the struct, the literal says the field is fractional.
      else if (d.kind === 'value' && d.type !== undefined) refine(d.type, d.expr, ctx)
    }
  }
  const moduleCtx = buildInferenceCtx([], structs, [], undefined, undefined, moduleConsts)
  // The MODULE-level spelling of the same evidence — `const BARS: B[] = [{ l: 0.5 }]`
  // beside `interface B { l: number }` is how fixture data is written in
  // nearly every doc and example; the signal-only pass left `l` an Int and
  // kotlinc rejected the literal (a one-spelling fix, the class this repo
  // keeps re-learning).
  for (const d of moduleDecls) refine(d.type, d.initial, moduleCtx)
}

/**
 * The INLINE-object half of the pass above, and the shape that actually
 * reaches most apps.
 *
 * `signal<{ id: number; price: number }[]>([{ id: 1, price: 2.5 }])` — an
 * ordinary TypeScript annotation on ordinary data — produces NO `StructIR` at
 * parse time: `d.type` holds the inline object type and the emitters
 * synthesise the struct from it later. So the named-struct pass above could
 * never fire here (`structNameOfType` returns undefined, and `structs` is
 * empty), and the field defaulted to Int while the initializer beside it said
 * 2.5 — invalid on BOTH targets, with everything downstream inheriting it (a
 * `reduce` over the column typed Int against a Double accumulation, an
 * imperative `let acc = 0` loop the same).
 *
 * There was no way to spell it correctly either: `0.0` is `Number.isInteger`,
 * so it reads as an integer literal, and the only fix was to DELETE the type
 * annotation — the wrong incentive to give an author, since the annotation is
 * exactly where the compiler should be most confident.
 *
 * A TS `number` carries no int/float distinction, so Int is the right DEFAULT
 * when there is no other evidence. It must not override evidence, and the
 * initializer beside it is evidence.
 */
function refineInlineObjectFloats(
  components: ComponentIR[],
  componentCtx: (c: ComponentIR) => InferenceCtx,
): void {
  for (const c of components) {
    const ctx = componentCtx(c)
    for (const d of c.decls) {
      if (d.kind !== 'signal') continue
      const elem = d.type.kind === 'array' ? d.type.element : d.type
      if (elem.kind !== 'object') continue
      refineFieldsFromObjectLiterals(elem.fields, collectObjectLiterals(d.initial), ctx)
    }
  }
}

/**
 * Shared by both halves: flip a `number` field to Double when ANY initializer
 * object gives it a fractional literal, then mark that field's INTEGER
 * literals float so the emitted collection stays homogeneous. The second step
 * is load-bearing on Kotlin, where `price = 3` against a `Double` field is an
 * error (Swift would coerce the literal); it is why `[{ price: 2.5 }, { price:
 * 3 }]` compiles rather than half-compiling.
 *
 * Strictly ADDITIVE — only ever `number` → `number & float`, only on
 * fractional evidence, so an all-integer column is untouched.
 */
function refineFieldsFromObjectLiterals(
  fields: { name: string; type: TypeIR }[],
  objects: Extract<ExprIR, { kind: 'object' }>[],
  ctx: InferenceCtx,
): void {
  if (objects.length === 0) return
  for (const field of fields) {
    if (field.type.kind !== 'number' || field.type.float === true) continue
    const values = objects
      .map((o) => o.fields.find((f) => f.name === field.name)?.value)
      .filter((v): v is ExprIR => v !== undefined)
    if (!values.some((v) => isFractionalEvidence(v, ctx))) continue
    field.type = { kind: 'number', float: true }
    for (const v of values) {
      if (v.kind === 'literal' && typeof v.value === 'number' && Number.isInteger(v.value)) {
        v.float = true
      }
    }
  }
}

/**
 * Double-type follow-up — refine a `reduce` SEED literal to Double when
 * the reducer accumulates a Double column. JS `arr.reduce((s, m) => s +
 * m.growth, 0)` lowers to an Int `0` seed, but a Double accumulation needs
 * a Double seed (`reduce(0.0, …)` on Swift / `fold(0.0, …)` on Kotlin) or
 * the compiler rejects the mixed Int + Double arithmetic.
 *
 * The reducer's element param (`m`) has no declared type in the IR — the
 * framework binds it per-row — so the inferencer can't see `m.growth`'s
 * type on its own. We bind the param locally to the source's element
 * struct, infer the accumulator body, and when it's fractional flag the
 * integer seed literal `float` so the literal emit renders `0.0`.
 *
 * Strictly ADDITIVE: only ever sets `float: true` on an integer seed whose
 * accumulation is PROVEN Double, so integer reduces are untouched (zero
 * regression). Covers the array-method form (`xs.reduce(cb, 0)`) and the
 * rx-namespace form (`rx.reduce(xs, cb, 0)` → rx-call) — both carry
 * (reducer, seed) args. v1 walks the JSX return expression + single-
 * expression decls; reductions inside multi-statement bodies are a later
 * slice.
 */
function refineReduceSeedFloats(
  components: ComponentIR[],
  structs: StructIR[],
  componentCtx: (c: ComponentIR) => InferenceCtx,
): void {
  // NO `structs.length === 0` bail. The pass used to return immediately when
  // the file declared no NAMED struct — but a component whose data is typed
  // inline (`signal<{ price: number }[]>([…])`) synthesises its struct in the
  // EMITTERS and so has none at parse time, which is the common shape. The
  // bail meant its `reduce` seed was never examined: Kotlin emitted
  // `fold(0, …)` against a Double accumulation (a hard error), while Swift
  // happened to compile because a `reduce(0, …)` literal coerces to Double
  // there. `structObjectType` simply returns undefined for such a type and
  // the inference context resolves it instead, so dropping the bail costs
  // nothing and the pass stays additive.
  const structObjectType = (name: string): TypeIR | undefined => {
    const s = structs.find((x) => x.name === name)
    return s === undefined ? undefined : { kind: 'object', fields: s.fields }
  }
  for (const c of components) {
    const ctx = componentCtx(c)
    const visit = (e: ExprIR): void => {
      // Match BOTH the array-method reduce (`xs.reduce(cb, seed)`) and a plugin's
      // reduction (`rx.reduce(xs, cb, seed)`). Each carries a source + a reducer + a seed.
      let source: ExprIR | undefined
      let reducer: ExprIR | undefined
      let seed: ExprIR | undefined
      if (
        e.kind === 'call' &&
        e.callee.kind === 'member' &&
        e.callee.property === 'reduce' &&
        e.args.length === 2
      ) {
        source = e.callee.object
        reducer = e.args[0]
        seed = e.args[1]
      } else if (e.kind === 'ext-expr') {
        // A plugin's reduction (`rx.reduce(xs, cb, seed)`), by its owner's account of which parts are which.
        const reduction = pluginExprReduce(e)
        if (reduction !== undefined) {
          source = reduction.source
          reducer = reduction.reducer
          seed = reduction.seed
        }
      }
      if (
        source === undefined ||
        reducer === undefined ||
        seed === undefined ||
        reducer.kind !== 'arrow' ||
        reducer.params.length < 2 ||
        seed.kind !== 'literal' ||
        typeof seed.value !== 'number' ||
        !Number.isInteger(seed.value) ||
        seed.float === true
      ) {
        return
      }
      // Resolve the source's element struct, bind the reducer's element
      // param (2nd) to it, and infer the accumulator body.
      const srcType = inferType(source, ctx)
      // The element type may be a NAMED struct (`type Item = {…}` → typeRef)
      // or an INLINE object (`signal<{ price: number }[]>`), which produces no
      // StructIR at all. Only the named form was handled, so the inline form —
      // the common one — never reached the seed check.
      const srcElem = srcType.kind === 'array' ? srcType.element : undefined
      const elemType =
        srcElem === undefined
          ? undefined
          : srcElem.kind === 'typeRef'
            ? structObjectType(srcElem.name)
            : srcElem.kind === 'object'
              ? srcElem
              : undefined
      if (elemType === undefined) return
      const reduceCtx: InferenceCtx = { ...ctx, locals: new Map(ctx.locals) }
      reduceCtx.locals.set(reducer.params[1]!, elemType)
      const acc = inferType(reducer.body, reduceCtx)
      if (acc.kind === 'number' && acc.float === true) seed.float = true
    }
    forEachExpr(c.returnExpr, visit)
    for (const d of c.decls) {
      if (d.kind === 'signal') forEachExpr(d.initial, visit)
      else if (d.kind === 'computed' && d.expr !== undefined) forEachExpr(d.expr, visit)
    }
  }
}

/**
 * A numeric literal that can only be a Double: a fractional value (`12.5`,
 * not `12`), or a whole one outside the 32-bit range. The second half matters
 * because Kotlin's `Int` is 32-bit — an epoch-millisecond timestamp
 * (`1709251200000`), which is how time-series data is written, typed its field
 * `Int` and kotlinc rejected the literal. JavaScript has one number type, so
 * Double is the faithful reading.
 */
function isFractionalLiteral(e: ExprIR): boolean {
  return (
    e.kind === 'literal' &&
    typeof e.value === 'number' &&
    isDoubleLiteralValue(e.value)
  )
}

/**
 * Fractional EVIDENCE for a Double refinement: a fractional literal, or any
 * expression that infers `number & float` in `ctx` — `RATE` over a file-scope
 * `const RATE = 0.5`, `P * 2` over a component const. The literal-only test
 * was the whole reason a Double reached these passes only when written INLINE.
 * Still additive: an expression that cannot be typed is not evidence.
 */
function isFractionalEvidence(e: ExprIR, ctx: InferenceCtx): boolean {
  if (isFractionalLiteral(e)) return true
  // A bare integer-valued literal (`3.0`) is NOT evidence even when it carries
  // the float marker: `signal(3.0)` staying Int is the documented literal
  // boundary (double-numeric-type.test.ts). Only a computed expression is typed.
  if (e.kind === 'literal') return false
  const t = inferType(e, ctx)

  return t.kind === 'number' && t.float === true
}

/**
 * Double-type follow-up — refine a signal's EXPLICIT `number` / `number[]`
 * generic to Double when its literal initializer is fractional.
 *
 * `signal(12.5)` (no generic) already infers Double via
 * `inferTypeFromInitial`, but an EXPLICIT generic short-circuits that path
 * (`hasGeneric` wins), so `signal<number>(12.5)` mis-emitted `Int = 12.5`
 * and `signal<number[]>([12.5, …])` mis-emitted `[Int] = [12.5, …]` — both
 * INVALID Swift/Kotlin (an Int can't hold 12.5). This refines them to
 * Double from the fractional-literal evidence.
 *
 * For arrays, refining the element to Double also flags every INTEGER
 * literal element `float` (so `[12.5, 8.3, 15]` emits `[15.0]` not `[15]`)
 * — Swift promotes integer literals in a `[Double]` context but Kotlin's
 * `List<Double>` rejects a bare `Int` element, so the `.0` is required for
 * the mixed/whole-number case. Reuses the literal-float emit from the
 * reduce-seed slice.
 *
 * Strictly ADDITIVE: only ever flips `{ kind:'number' }` →
 * `{ kind:'number', float:true }` on fractional-literal evidence; integer
 * signals and arrays are never touched (zero regression).
 */
function refineSignalNumberFloats(
  components: ComponentIR[],
  componentCtx: (c: ComponentIR) => InferenceCtx,
): void {
  for (const c of components) {
    const ctx = componentCtx(c)
    for (const d of c.decls) {
      if (d.kind !== 'signal') continue
      refineNumberBindingFromEvidence(d, ctx)
      seedSignalTypeFromNumberBinding(d, ctx)
    }
  }
}

/**
 * An UN-annotated `signal(RATE)` seeded straight from a numeric binding gets
 * that binding's type.
 *
 * `inferTypeFromInitial` types only literals, so `signal(RATE)` over a
 * file-scope `const RATE = 0.5` stayed `unknown` and emitted without an
 * annotation. Each target then inferred Double from RATE on its own, which is
 * right for the declaration — and wrong for every WRITE, because the emitters
 * render `x.set(2)` from the signal's IR type: Kotlin emitted
 * `mutableStateOf(RATE)` and then assigned it `2`, an Int into a Double state
 * (`assignment type mismatch`). Swift happened to coerce the literal.
 *
 * Deliberately narrow — a bare identifier (optionally negated) only. For one,
 * the IR type IS the native type by construction: the binding it names is
 * declared from the same inference. A general expression (`n / 2`,
 * `Math.floor(x)`) can infer differently from what the target computes, and
 * annotating the declaration with the inferred type would turn a compiling
 * untyped `@State` into a type error.
 */
function seedSignalTypeFromNumberBinding(
  d: Extract<DeclIR, { kind: 'signal' }>,
  ctx: InferenceCtx,
): void {
  if (d.type.kind !== 'unknown') return
  let e = d.initial
  if (e.kind === 'unary' && (e.op === '-' || e.op === '+')) e = e.argument
  if (e.kind !== 'identifier') return
  const t = inferType(e, ctx)
  if (t.kind === 'number')
    d.type = t.float === true ? { kind: 'number', float: true } : { kind: 'number' }
}

/**
 * The FILE-SCOPE spelling of the same evidence: `const RATE: number = 0.5`
 * emitted `let RATE: Int = 0.5` / `val RATE: Int = 0.5`, which neither target
 * accepts — and so did `const HALF: number = RATE / 2`, where the evidence is
 * another file-scope binding rather than a literal. Walked in SOURCE ORDER
 * against the bindings already typed above it, which is what lets `HALF` see
 * `RATE`. An un-annotated binding carries `unknown` and is emitted without an
 * annotation, so it is only ever evidence here, never refined.
 */
function refineModuleDeclFloats(
  moduleDecls: readonly ModuleDeclIR[],
  structs: StructIR[],
  helperReturns: Map<string, TypeIR>,
): void {
  const seen = new Map<string, TypeIR>()
  const ctx = buildInferenceCtx([], structs, [], undefined, helperReturns, seen)
  for (const md of moduleDecls) {
    refineNumberBindingFromEvidence(md, ctx)
    const t = moduleConstType(md, ctx)
    if (t !== undefined) seen.set(md.name, t)
  }
}

/** Flip a `number` / `number[]` annotation to Double on fractional evidence in its initializer. */
function refineNumberBindingFromEvidence(
  d: { type: TypeIR; initial: ExprIR },
  ctx: InferenceCtx,
): void {
  // Scalar `signal<number>(12.5)` / `const x: number = RATE * 2`.
  if (d.type.kind === 'number' && d.type.float !== true && isFractionalEvidence(d.initial, ctx)) {
    d.type = { kind: 'number', float: true }
    return
  }
  // Array `signal<number[]>([… any fractional …])`.
  if (
    d.type.kind === 'array' &&
    d.type.element.kind === 'number' &&
    d.type.element.float !== true &&
    d.initial.kind === 'array' &&
    d.initial.elements.some((el) => isFractionalEvidence(el, ctx))
  ) {
    d.type = { kind: 'array', element: { kind: 'number', float: true } }
    for (const el of d.initial.elements) {
      if (el.kind === 'literal' && typeof el.value === 'number' && Number.isInteger(el.value)) {
        el.float = true
      }
    }
  }
}

function refinePluginItemMembers(
  moduleItems: readonly ExtModuleItem[],
  structs: StructIR[],
  helperReturnSeed: Map<string, TypeIR>,
  moduleConsts: Map<string, TypeIR>,
): void {
  const defaultCtx = buildInferenceCtx(
    [],
    structs,
    [],
    undefined,
    helperReturnSeed,
    moduleConsts,
    moduleItems,
  )
  for (const item of moduleItems) {
    for (const field of pluginItemFields(item)) refineNumberBindingFromEvidence(field, defaultCtx)
    for (const memberScope of pluginItemScopes(item)) {
      const declarations = [...memberScope.declarations]
      const functions = declarations.filter((decl) => decl.kind === 'function')
      const scope = buildInferenceCtx(
        declarations,
        structs,
        [],
        undefined,
        helperReturnSeed,
        moduleConsts,
        moduleItems,
        memberScope.receiver,
      )
      refineFunctionDefaults(functions, scope)
      for (const fn of functions) {
        if (fn.returnType.kind !== 'number' && fn.returnType.kind !== 'unknown') continue
        const inferred = inferReturnType(fn.params, fn.body, scope)
        if (inferred.kind !== 'unknown') fn.returnType = inferred
      }
    }
  }
}

/** Defaults carry the same fractional evidence as signal and module initializers. */
function refineFunctionDefaults(
  functions: readonly Extract<DeclIR, { kind: 'function' }>[],
  ctx: InferenceCtx,
): void {
  for (const fn of functions) {
    for (const param of fn.params) {
      if (param.defaultValue === undefined) continue
      const binding = { type: param.type, initial: param.defaultValue }
      refineNumberBindingFromEvidence(binding, ctx)
      param.type = binding.type
    }
  }
}

function tryEnumFromTypeAlias(node: AnyNode, constLists?: ReadonlyMap<string, readonly string[]>): EnumIR | null {
  // Walk through `ExportNamedDeclaration` to the type alias.
  let alias: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'TSTypeAliasDeclaration'
  ) {
    alias = node.declaration
  } else if (node.type === 'TSTypeAliasDeclaration') {
    alias = node
  }
  if (!alias) return null
  // Skip generic type parameters — `type Box<T> = T | null` isn't a
  // closed enum.
  if (alias.typeParameters?.params?.length > 0) return null
  const name = alias.id?.name as string | undefined
  if (!name) return null
  const body = alias.typeAnnotation as AnyNode | undefined
  const listed = body === undefined ? undefined : indexedConstListCases(body, constLists)
  // A list of ONE string is one literal type, a String like `type T = 'a'`.
  const cases = body === undefined || listed?.length === 1 ? null : (listed ?? stringUnionCases(body, constLists))

  return cases === null ? null : { name, cases }
}

/**
 * The strings of a union of string literals (`'a' | 'b'`), or null for any other type. A branch may be a constant list's
 * members (`(typeof LOCALES)[number] | 'other'`).
 */
function stringUnionCases(body: AnyNode, constLists?: ReadonlyMap<string, readonly string[]>): string[] | null {
  if (body.type !== 'TSUnionType') return null
  const branches = body.types as AnyNode[] | undefined
  if (!branches || branches.length === 0) return null
  const cases: string[] = []
  for (const branch of branches) {
    const listed = indexedConstListCases(branch, constLists)
    if (listed !== undefined) {
      cases.push(...listed.filter((c) => !cases.includes(c)))
      continue
    }
    if (branch.type !== 'TSLiteralType') return null
    const lit = branch.literal as AnyNode | undefined
    if (!lit || lit.type !== 'Literal') return null
    const v = lit.value
    if (typeof v !== 'string') return null
    // Any string is a case, the empty one included: the native case name is derived (`enumCaseNames`, `''` →
    // `empty`) and the declaration keeps the string as the raw value. The empty string used to drop the whole union
    // with a warning, leaving every annotation that named it unresolved on both targets.
    cases.push(v)
  }

  return cases
}

/**
 * Extract an object-shape type alias as a native struct / data class.
 * Source:
 *
 *   type Todo = { id: number; text: string; done: boolean }
 *   export type Todo = { ... }
 *
 * Reads the oxc shape: `TSTypeAliasDeclaration` with body `TSTypeLiteral`
 * (anonymous object). Foundational Phase 2 work — closes the "anonymous
 * record types emit as labelled tuples" gap from G5 #849's known caveats.
 * Anonymous tuples block Codable bridges (Swift) and Compose Savers
 * (Kotlin); real structs unblock both.
 *
 * Returns null for:
 *   - non-object type aliases (`type Filter = 'all' | 'active'` —
 *     caught by tryEnumFromTypeAlias upstream)
 *   - non-object aliases (`type Foo = string`)
 *   - generic type-parameter aliases (`type Box<T> = ...`) — Phase 3
 *     work; structural emit of generic structs requires deeper inference
 *   - empty object types (no fields — defensive bail; emit would be
 *     `struct X { }` which is valid but useless)
 */
/**
 * How many members of an object-type body are METHOD signatures
 * (`go(): boolean`) rather than property signatures (`id: string`).
 *
 * `parseTypeAnnotation`'s `TSTypeLiteral` case keeps only
 * `TSPropertySignature`, so method members contribute no struct fields.
 * Counting them lets the two struct-synthesis sites tell three cases
 * apart that were previously conflated into one misleading message:
 *
 *   - **method-only** (`type Bluetooth = { connect(id: string): boolean }`)
 *     — a behavioral CONTRACT, not a data shape. There is no native
 *     struct to make and nothing is lost: the methods live on the class
 *     the app provides (the `useNativeModule<T>('Bluetooth')` shape), or
 *     on a callback bag that never crosses the native boundary. Skipped
 *     SILENTLY — warning the author to "use an object type" when they
 *     already did was a dead end.
 *   - **truly empty** (`type X = {}`) — the original defensive bail; the
 *     "empty object type" warning is correct and stays.
 *   - **mixed** (`{ id: string; act(): void }`) — the struct emits from
 *     the properties and the methods were dropped with NO diagnostic.
 *     That is a silent drop, so it now warns by name.
 */
function countMethodSignatures(members: AnyNode[] | undefined): number {
  if (!members) return 0
  return members.filter((m) => m?.type === 'TSMethodSignature').length
}

/**
 * Shared tail of both struct-synthesis paths: decide what to do when
 * `parseTypeAnnotation` produced fewer fields than the source had
 * members. Returns true when the caller should bail (no struct).
 */
function reportDroppedMethodMembers(
  name: string,
  fieldCount: number,
  members: AnyNode[] | undefined,
  emptyMessage: string,
  ctx: ParseCtx,
): boolean {
  const methods = countMethodSignatures(members)
  if (fieldCount === 0) {
    // Method-only = a behavioral contract; silent. Genuinely empty = warn.
    if (methods === 0) ctx.warnings.push(emptyMessage)
    return true
  }
  if (methods > 0) {
    ctx.warnings.push(
      `Struct ${name}: ${methods} method member(s) dropped — a native struct / data class holds DATA only. Methods on a type that crosses into native must live on the platform class (see \`useNativeModule\`), or be plain function-typed properties (\`go: () => boolean\`), which do lower.`,
    )
  }

  return false
}

function tryStructFromTypeAlias(node: AnyNode, ctx: ParseCtx): StructIR | null {
  // Walk through `ExportNamedDeclaration` to the type alias.
  let alias: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'TSTypeAliasDeclaration'
  ) {
    alias = node.declaration
  } else if (node.type === 'TSTypeAliasDeclaration') {
    alias = node
  }
  if (!alias) return null
  // Skip generic type parameters — Phase 3 work.
  if (alias.typeParameters?.params?.length > 0) return null
  const name = alias.id?.name as string | undefined
  if (!name) return null
  const body = alias.typeAnnotation as AnyNode | undefined
  if (!body || body.type !== 'TSTypeLiteral') return null
  // Use the same parser as inline `TSTypeLiteral` annotations so the
  // field-walking logic stays in one place. Reuses the optional-chain
  // bails / index-signature skips already in parseTypeAnnotation.
  const parsed = parseTypeAnnotation(body, ctx)
  if (parsed.kind !== 'object') return null
  const bail = reportDroppedMethodMembers(
    name,
    parsed.fields.length,
    body.members as AnyNode[] | undefined,
    `Struct ${name}: skipped — empty object type.`,
    ctx,
  )
  if (bail) return null

  return { name, fields: parsed.fields }
}

/**
 * Synthesize a FAT STRUCT from a discriminated union of object shapes.
 * Source:
 *
 *   type DrawCmd =
 *     | { kind: 'rect'; rect: Rect; fill: string }
 *     | { kind: 'line'; from: Pt; to: Pt; stroke: string; width: number }
 *
 * emits ONE struct whose fields are the union of every branch's fields —
 * required where a field appears in ALL branches with the SAME type,
 * optional (union-with-undefined) everywhere else. That is the one Swift /
 * Kotlin representation that lets a heterogeneous `DrawCmd[]` share an
 * array: per-variant structs cannot (no common supertype without a class
 * hierarchy), and tuples cannot (different arities). A proper Swift enum
 * with associated values would be the idiomatic reader-side shape, but the
 * generated code only CONSTRUCTS commands — the reader is a hand-written
 * executor that handles optionals explicitly — so the fat struct is the
 * shape that makes construction compile TODAY.
 *
 * The emitters need NO changes: optional struct fields already default
 * (nil / null) precisely so a subset literal compiles, and the
 * struct-selection subset rung already resolves a literal that sets only
 * some fields to a struct whose remaining fields are optional. Registering
 * the fat struct as a declared struct is the whole feature.
 *
 * String-literal discriminants ('rect' vs 'line') merge cleanly because
 * TSLiteralType already degrades to its base type at parse — both sides
 * read string.
 *
 * Bails (returns null, existing warnings stand) for:
 *   - generic aliases, unions with ANY non-object branch (string-literal
 *     unions are enums and never reach here — tryEnumFromTypeAlias runs
 *     first; a mixed object-or-string union has no struct shape)
 *   - a field name appearing in two branches with DIFFERENT types — a
 *     fat field would have to be Any, which poisons every consumer;
 *     warned by name so the author can rename one side
 *   - an empty merge (every branch empty)
 */
function tryStructFromObjectUnion(node: AnyNode, ctx: ParseCtx): StructIR | null {
  let alias: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'TSTypeAliasDeclaration'
  ) {
    alias = node.declaration
  } else if (node.type === 'TSTypeAliasDeclaration') {
    alias = node
  }
  if (!alias) return null
  if (alias.typeParameters?.params?.length > 0) return null
  const name = alias.id?.name as string | undefined
  if (!name) return null
  const body = alias.typeAnnotation as AnyNode | undefined
  if (!body || body.type !== 'TSUnionType') return null
  const branchNodes = body.types as AnyNode[] | undefined
  if (!branchNodes || branchNodes.length < 2) return null
  for (const b of branchNodes) {
    if (b.type !== 'TSTypeLiteral') return null
  }

  // Parse each branch with the shared annotation parser, then merge.
  const branches: { name: string; type: TypeIR }[][] = []
  for (const b of branchNodes) {
    const parsed = parseTypeAnnotation(b, ctx)
    if (parsed.kind !== 'object') return null
    branches.push(parsed.fields)
  }

  // Compare CORE types with optionality unwrapped: a field optional in one
  // branch and required in another is the SAME field, merged optional — only
  // a genuine base-type conflict (string vs Double) bails.
  const coreOf = (t: TypeIR): TypeIR => {
    if (t.kind !== 'union') return t
    const nonNull = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
    return nonNull.length === 1 ? nonNull[0]! : t
  }
  const order: string[] = []
  const seen = new Map<string, { core: TypeIR; count: number; sawOptional: boolean }>()
  for (const fields of branches) {
    for (const f of fields) {
      const core = coreOf(f.type)
      const wasOptional = typeIsOptional(f.type)
      const prior = seen.get(f.name)
      if (prior === undefined) {
        order.push(f.name)
        seen.set(f.name, { core, count: 1, sawOptional: wasOptional })
      } else {
        if (typeShapeKey(prior.core) !== typeShapeKey(core)) {
          ctx.warnings.push(
            `Union type ${name}: field "${f.name}" has DIFFERENT types across branches — a merged struct field would have to be Any, which poisons every consumer. Rename one side, or align the types.`,
          )

          return null
        }
        prior.count += 1
        if (wasOptional) prior.sawOptional = true
      }
    }
  }
  if (order.length === 0) return null

  const total = branches.length
  const fields = order.map((fname) => {
    const info = seen.get(fname)!
    // Required only when the field appears in EVERY branch and no branch
    // marked it optional. Everything else goes optional — the SAME
    // union-with-undefined shape an optional interface member parses to,
    // so the emitters' existing nil / null defaulting applies.
    const required = info.count === total && !info.sawOptional
    const type: TypeIR = required
      ? info.core
      : ({ kind: 'union', branches: [info.core, { kind: 'undefined' }] } as TypeIR)

    return { name: fname, type }
  })

  return { name, fields }
}

/**
 * Sibling of `tryStructFromTypeAlias` for a top-level `interface X { … }`
 * declaration (bare or `export`-wrapped). An interface's members
 * (`decl.body.body`, a list of `TSPropertySignature`) are the SAME node shape
 * as a `TSTypeLiteral`'s `.members`, so we wrap them in a synthetic type-literal
 * and reuse `parseTypeAnnotation` — `type X = { … }` and `interface X { … }`
 * produce IDENTICAL structs (field parsing / optional-chain bails /
 * index-signature skips stay in one place).
 *
 * Emits the "not synthesized" warning ITSELF on a bail (generic params,
 * `extends`, empty) — so a SUCCESSFULLY-synthesized interface never warns
 * (the `warnUnsupportedTopLevelDecl` interface arm was removed), but a shape we
 * can't synthesize still redirects the author to a supported form.
 */
function tryStructFromInterface(node: AnyNode, ctx: ParseCtx): StructIR | null {
  let iface: AnyNode | null = null
  if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'TSInterfaceDeclaration'
  ) {
    iface = node.declaration
  } else if (node.type === 'TSInterfaceDeclaration') {
    iface = node
  }
  if (!iface) return null
  const name = iface.id?.name as string | undefined
  if (!name) return null
  // Generic + `extends` interfaces are out of the synthesizable subset (the
  // parent's fields aren't in this body) — warn + bail, same as before.
  if (iface.typeParameters?.params?.length > 0 || (iface.extends?.length ?? 0) > 0) {
    ctx.warnings.push(
      `Top-level \`interface ${name}\` with generics or \`extends\` is NOT compiled to native — use a non-generic object-shape \`interface ${name} { … }\` / \`type ${name} = { … }\`.`,
    )

    return null
  }
  const members = iface.body?.body as AnyNode[] | undefined
  if (!members) return null
  const parsed = parseTypeAnnotation({ type: 'TSTypeLiteral', members } as AnyNode, ctx)
  if (parsed.kind !== 'object') return null
  const bail = reportDroppedMethodMembers(
    name,
    parsed.fields.length,
    members,
    `Struct ${name}: skipped — empty interface.`,
    ctx,
  )
  if (bail) return null

  return { name, fields: parsed.fields }
}

/**
 * Pre-pass companion to `tryStructFromTypeAlias`: fill
 * `ctx.objectTypeAliases` with every locally-declared object-shape type
 * alias AND interface (bare or export-wrapped, generic-free), name → parsed object
 * TypeIR. Runs BEFORE the main pass so `parseProps` can resolve a NAMED
 * props annotation (`props: CardProps`) even when the alias is declared
 * below the component. Uses a scratch ctx so parse warnings from the
 * annotation don't double-fire (the main pass re-parses and owns them).
 */
function collectObjectTypeAliases(body: AnyNode[], ctx: ParseCtx): void {
  const declared = collectDeclaredTypeNames(body)
  const scratch: ParseCtx = {
    warnings: [],
    names: ctx.names,
    importedItems: ctx.importedItems,
    ownNames: ctx.ownNames,
    source: ctx.source,
    // Shared, not copied: this scratch ctx exists only to keep the alias pass's
    // warnings from double-firing, and the consts are read-only lookup either way.
    stringConsts: ctx.stringConsts,
    objectTypeAliases: new Map(),
    liftedPropsStructs: new Map(),
    // Shared, not copied — the pre-pass POPULATES this for the main ctx.
    enumTypeNames: ctx.enumTypeNames,
    importedEnums: ctx.importedEnums,
    fnTypeAliases: new Map(),
    plainAliases: ctx.plainAliases ?? new Map(),
    moduleStaticExprs: ctx.moduleStaticExprs ?? new Map(),
    pluginAliases: new Map(),
    pluginDecls: new WeakMap(),
    destructuredParamSeq: 0,
    aliasFactories: new Map(),
    // Scratch ctx: deliberately isolated from the main pass (see the doc
    // comment above) and it never parses a JSX tag, so empty sets are correct
    // here rather than sharing the parent's.
    componentDeclRequests: new Map(),
    hookFieldAliases: new Map(),
    hookDestructureCounter: 0,
    helperFns: [],
    moduleItems: [],
    refusals: [],
    theme: DEFAULT_THEME,
    pluginState: new Map(),
    skipTopLevel: [],
    moduleBindings: new Map(),
    loweredImports: new Set(),
    responseDecodes: [],
    lateModuleItems: [],
    guardNodes: new Map(),
    loweredRouters: new Set(),
  }
  for (const node of body) {
    // An `interface` is registered alongside the aliases. The struct
    // synthesizer already turns a non-generic, non-`extends` interface into a
    // struct / data class, so the shape IS known by the time a component asks
    // for it — and a props extractor that ignores interfaces makes the two
    // halves of the compiler disagree about the same declaration. The cost of
    // that disagreement is not a warning: the component emits as
    // `struct Card: View` with NO stored properties while its body still
    // references them, which is uncompilable Swift and Kotlin.
    //
    // The gate is the same one `tryStructFromInterface` applies, so a shape it
    // declines (generic, `extends`, method members) is one this never claims to
    // resolve — the two cannot drift into disagreeing about which interfaces
    // exist.
    // A string-literal union alias lowers to a native enum. Register the name
    // in the SAME pre-pass, so a helper declared earlier in the file than the
    // alias still resolves a parameter typed with it. `tryEnumFromTypeAlias` is
    // the one predicate for "is this an enum", shared with the lifting pass, so
    // the two cannot disagree about which aliases are enums.
    const preEnum = tryEnumFromTypeAlias(node, ctx.constStringLists)
    if (preEnum) ctx.enumTypeNames.add(preEnum.name)

    let iface: AnyNode | null = null
    if (
      node.type === 'ExportNamedDeclaration' &&
      node.declaration?.type === 'TSInterfaceDeclaration'
    ) {
      iface = node.declaration
    } else if (node.type === 'TSInterfaceDeclaration') {
      iface = node
    }
    if (iface) {
      const ifaceName = iface.id?.name as string | undefined
      const outOfSubset =
        (iface.typeParameters?.params?.length ?? 0) > 0 || (iface.extends?.length ?? 0) > 0
      const members = iface.body?.body as AnyNode[] | undefined
      if (ifaceName !== undefined && !outOfSubset && members !== undefined) {
        const parsedIface = parseTypeAnnotation(
          { type: 'TSTypeLiteral', members } as AnyNode,
          scratch,
        )
        if (parsedIface.kind === 'object' && parsedIface.fields.length > 0) {
          ctx.objectTypeAliases.set(ifaceName, liftedAliasType(ifaceName, parsedIface, declared))
        }
      }
      continue
    }

    let alias: AnyNode | null = null
    if (
      node.type === 'ExportNamedDeclaration' &&
      node.declaration?.type === 'TSTypeAliasDeclaration'
    ) {
      alias = node.declaration
    } else if (node.type === 'TSTypeAliasDeclaration') {
      alias = node
    }
    if (!alias) continue
    if (alias.typeParameters?.params?.length > 0) continue
    const name = alias.id?.name as string | undefined
    if (!name) continue
    const aliasBody = alias.typeAnnotation as AnyNode | undefined
    if (aliasBody?.type === 'TSFunctionType') {
      const parsedFn = parseTypeAnnotation(aliasBody, scratch)
      if (parsedFn.kind === 'function') ctx.fnTypeAliases.set(name, parsedFn)
      continue
    }
    if (!aliasBody || aliasBody.type !== 'TSTypeLiteral') continue
    const parsed = parseTypeAnnotation(aliasBody, scratch)
    if (parsed.kind === 'object' && parsed.fields.length > 0) {
      ctx.objectTypeAliases.set(name, liftedAliasType(name, parsed, declared))
    }
  }
}

/** Field-shape key of an inline object type: two identical shapes share one struct. */
function liftedStructKey(t: Extract<TypeIR, { kind: 'object' }>): string {
  return JSON.stringify(t.fields)
}

/**
 * A component typed with a plugin's props type over an INLINE data shape
 * (`props: NodeComponentProps<{ label: string }>`) had no native spelling that
 * matched the container it renders for: Swift typed `data()` as `String` and
 * Kotlin synthesized a `<Component>Data` class, while the plugin's own literal
 * became a different struct. Neither compiled, and nothing warned. This
 * declares ONE struct per distinct inline shape (named after the first
 * component that uses it, plus the resolver's suffix) before the components are
 * parsed, so the resolved props type and the plugin's literal, which picks a
 * declared struct by its field names, both resolve to it. Nested inline objects
 * are lifted the same way a declared interface's are.
 */
function collectLiftedPropsStructs(
  body: AnyNode[],
  declared: Set<string>,
  ctx: ParseCtx,
): StructIR[] {
  const out: StructIR[] = []
  const propsTypes = activeRegistries().propsTypes
  if (propsTypes.size === 0) return out
  for (const top of body) {
    const node =
      top?.type === 'ExportNamedDeclaration' || top?.type === 'ExportDefaultDeclaration'
        ? top.declaration
        : top
    const fns: { name: string; fn: AnyNode }[] = []
    if (node?.type === 'FunctionDeclaration' && node.id?.name)
      fns.push({ name: node.id.name as string, fn: node })
    if (node?.type === 'VariableDeclaration') {
      for (const d of (node.declarations as AnyNode[]) ?? []) {
        const init = d?.init
        if (
          d?.id?.type === 'Identifier' &&
          (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression')
        )
          fns.push({ name: d.id.name as string, fn: init })
      }
    }
    for (const { name, fn } of fns) {
      const annot = (fn.params as AnyNode[] | undefined)?.[0]?.typeAnnotation?.typeAnnotation as
        | AnyNode
        | undefined
      if (!annot) continue
      const t = parseTypeAnnotation(annot, ctx)
      const lift = t.kind === 'typeRef' ? propsTypes.get(t.name)?.resolver.liftInlineArg : undefined
      if (t.kind !== 'typeRef' || lift === undefined || t.args[0]?.kind !== 'object') continue
      const key = liftedStructKey(t.args[0])
      if (ctx.liftedPropsStructs.has(key)) continue
      let structName = `${name}${lift.suffix}`
      for (let i = 2; declared.has(structName); i++) structName = `${name}${lift.suffix}${i}`
      declared.add(structName)
      ctx.liftedPropsStructs.set(key, structName)
      out.push(...liftInlineObjects({ name: structName, fields: t.args[0].fields }, declared, ctx))
    }
  }

  return out
}

/**
 * The props-resolution view of an alias/interface: its fields with every
 * inline object type replaced by the SAME named reference struct synthesis
 * declares for it, so a component typed `props: Task` and the `Task` struct
 * agree about what `meta` is.
 */
function liftedAliasType(
  name: string,
  parsed: Extract<TypeIR, { kind: 'object' }>,
  declared: ReadonlySet<string>,
): Extract<TypeIR, { kind: 'object' }> {
  const { struct } = liftInlineObjectStructs({ name, fields: parsed.fields }, declared)
  return { kind: 'object', fields: struct.fields }
}

/**
 * `return () => <…/>` — the reactive-accessor return, the documented web
 * idiom for a component whose output depends on a signal (a component body
 * runs ONCE on the web, so a signal read directly in the return is frozen at
 * its first value). Native has no such split: SwiftUI's `body` and a Compose
 * function re-run on every state change, so the accessor's BODY is the view.
 *
 * Unwrapping was missing, and the accessor reached both targets as a closure
 * literal inside `var body` / the composable — `{ Text(…) }`, which does not
 * compile. The render-prop data component makes it load-bearing: the only
 * shape that stays live on the web is `return () => props.children(q.data())`.
 *
 * A BLOCK-bodied accessor is kept as the arrow when its statements have a
 * view-builder shape (`planViewBlock`) — the emitters lower it at the root —
 * and is named rather than emitted broken otherwise.
 */
function unwrapAccessorReturn(e: ExprIR, component: string, ctx: ParseCtx): ExprIR {
  const x = e.kind === 'paren' ? e.inner : e
  if (x.kind !== 'arrow' || x.params.length > 0 || x.async === true) return e
  if (x.stmts !== undefined && x.stmts.length > 0) {
    // A block the view builders can lower (`const`s, early-return branches, a
    // final `return`) stays an arrow: each emitter lowers it at the root.
    if (planViewBlock(x.stmts) !== null) return x
    ctx.warnings.push(
      `Component ${component}: it returns a reactive accessor whose BLOCK body (\`return () => { …; return <…/> }\`) has no native lowering — native views re-render on state change without an accessor, and a view builder takes \`const\` declarations, early \`if (…) return …\` branches and a final \`return\`, but this body has something else (an assignment, a loop, a mutable local or an expression statement). Move that work into a \`computed\`.`,
    )

    return { kind: 'literal', value: null }
  }
  let body = x.body
  while (body.kind === 'paren') body = body.inner

  return body
}

/** Declare a struct's lifted inline object types ahead of it, and report collisions. */
function liftInlineObjects(st: StructIR, declared: ReadonlySet<string>, ctx: ParseCtx): StructIR[] {
  const { struct, lifted, warnings } = liftInlineObjectStructs(st, declared)
  ctx.warnings.push(...warnings)
  return [...lifted, struct]
}

/**
 * Route a top-level ARROW-CONST helper (`const dbl = (x: number) => x * 2`,
 * `export const dbl = …`) into `ctx.helperFns` so it emits as a native `func`
 * / `fun`, the same as a `function dbl(){}` helper. Returns `true` when it
 * routed the node (the caller then `continue`s, so it does NOT also become a
 * `private let` moduleDecl). A HELPER is a function OF ITS INPUTS: it takes
 * value parameters and its body returns NO JSX. Falls through (returns `false`,
 * UNCHANGED behavior) for:
 *   - a JSX-returning arrow (an arrow-const COMPONENT — `component-forms.ts`
 *     rewrites a PascalCase one into a function declaration before parsing; not
 *     a helper);
 *   - a NO-param arrow (the const-thunk / component-returning-value shape);
 *   - a non-arrow const (`const APP = '1.0'` — a real module binding);
 *   - a multi-declarator const (`const a = …, b = …` — left as moduleDecls).
 */
/** Unsupported value parameters must not be hidden by successful return inference. */
function unsupportedHelperParams(fn: AnyNode, name: string, ctx: ParseCtx): boolean {
  const unsupported = ((fn.params as AnyNode[] | undefined) ?? []).some(
    (param) =>
      param.type === 'ArrayPattern' ||
      param.type === 'RestElement' ||
      (param.type === 'AssignmentPattern' && param.left?.type !== 'Identifier'),
  )
  if (!unsupported) return false
  ctx.warnings.push(
    `${name} is a top-level helper function with unsupported value parameters — array/rest parameters and defaulted destructures do not lower. Use plain typed value parameters or inline the logic. Skipped rather than mis-emitted.`,
  )

  return true
}

function tryHelperFnFromArrowConst(node: AnyNode, ctx: ParseCtx): boolean | { viewFunction: string } {
  let varDecl: AnyNode | null = null
  if (node.type === 'VariableDeclaration' && node.kind === 'const') {
    varDecl = node
  } else if (
    node.type === 'ExportNamedDeclaration' &&
    node.declaration?.type === 'VariableDeclaration' &&
    node.declaration.kind === 'const'
  ) {
    varDecl = node.declaration
  }
  if (!varDecl) return false
  const declarators = (varDecl.declarations as AnyNode[] | undefined) ?? []
  // Only the single-declarator shape is routed — a multi-declarator const
  // stays a moduleDecl (unchanged).
  if (declarators.length !== 1) return false
  const d = declarators[0]!
  if (d.id?.type !== 'Identifier') return false
  const arrow = d.init as AnyNode | undefined
  // A `function` expression is the same helper, unless it needs a `this` or a name of its own (`parseExpr` names that).
  if (arrow?.type !== 'ArrowFunctionExpression' && (arrow?.type !== 'FunctionExpression' || arrow.generator === true || functionNeedsOwnBinding(arrow))) return false
  // A helper takes value parameters or says what it gives. A no-param arrow that says neither is not routed: it stays a
  // module closure, which compiles and is called as one (`total()`). Routing it like a zero-parameter `function` (#5044)
  // drops what the return inference cannot type (a factory returning a callback, `() => openEventStream(…)`), so that
  // needs a fallback first.
  if (((arrow.params as AnyNode[] | undefined)?.length ?? 0) === 0 && !arrow.returnType) return false
  const name = d.id.name as string
  const decl = tryFunctionDecl(name, arrow, ctx)
  // A COMPONENT arrow returns JSX (directly or through a conditional root) —
  // NOT a helper. If ANY top-level return in the body resolves to JSX, leave it.
  const topLevelReturns = decl.body.filter(
    (s): s is Extract<StatementIR, { kind: 'return' }> => s.kind === 'return',
  )
  // No `return` at the top of the body: a helper like the `function` of the same body is, when it returns from every
  // branch or returns nothing. As a closure at file scope its parameters would have no type natively.
  if (topLevelReturns.length === 0 && !isVoidType(decl.returnType) && !hasNestedValueReturns(arrow, name, ctx) && !isVoidHelper(arrow, name)) return false
  if (topLevelReturns.some((r) => r.expr !== undefined && returnContainsJsx(r.expr))) return false
  // Returns views some other way (`xs.map((s) => <Text>{s}</Text>)`): no value helper and no closure can hold that
  // natively, so it is not emitted, and named; its calls render nothing with their own warning.
  if (ctx.viewFns?.has(d.id.name as string) === true) {
    ctx.warnings.push(viewFunctionWarning(d.id.name as string))

    return { viewFunction: d.id.name as string }
  }
  recordHelperRefusal(d.id.name as string, arrow, decl, ctx)
  if (!unsupportedHelperParams(arrow, d.id.name as string, ctx)) ctx.helperFns.push(decl)

  return true
}

/**
 * Statement types that appear at a component-body top level but carry no
 * emittable runtime effect — type-only declarations + true no-ops. These
 * stay SILENT (no warning). Everything else the component-body walker
 * doesn't explicitly lower gets a named "dropped" warning (zero-silent-
 * drop — see the catch-all in `tryComponentFromTopLevel`).
 */
const SILENTLY_OK_COMPONENT_STMT_TYPES = new Set([
  'EmptyStatement',
  'DebuggerStatement',
  'ImportDeclaration',
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSDeclareFunction',
])

/** A human keyword for a dropped statement type, for the diagnostic. */
function componentStmtKeyword(type: string): string {
  switch (type) {
    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
      return 'for'
    case 'WhileStatement':
      return 'while'
    case 'DoWhileStatement':
      return 'do…while'
    case 'SwitchStatement':
      return 'switch'
    case 'IfStatement':
      return 'if'
    case 'TryStatement':
      return 'try'
    case 'ThrowStatement':
      return 'throw'
    case 'LabeledStatement':
      return 'labeled'
    case 'BlockStatement':
      return 'block'
    default:
      return type
  }
}

/** Whether a component that returns `value` renders nothing: `return`, `return null`, `return ''`. */
function rendersNothing(value: AnyNode | null | undefined): boolean {
  const node = unwrapTypeLayers(value ?? undefined)

  return node === undefined || (node.type === 'Literal' && (node.value === null || node.value === '' || typeof node.value === 'boolean')) || (node.type === 'Identifier' && node.name === 'undefined')
}

const isNothing = (e: ExprIR): boolean => e.kind === 'literal' && e.value == null

/** `cond ? then : otherwise`; nothing, where both are nothing. */
const eitherView = (cond: ExprIR, then: ExprIR, otherwise: ExprIR): ExprIR => (isNothing(then) && isNothing(otherwise) ? otherwise : { kind: 'ternary', cond, then, otherwise })

/** A branch that is exactly `return <JSX>` (directly, or a one-statement block
 *  wrapping it) → its parsed JSX expr; else null. One that returns nothing renders nothing. */
function jsxReturnBranch(branch: AnyNode | undefined, ctx: ParseCtx): ExprIR | null {
  let ret: AnyNode | null = null
  if (branch?.type === 'ReturnStatement') {
    ret = branch
  } else if (branch?.type === 'BlockStatement') {
    const stmts = (branch.body as AnyNode[] | undefined) ?? []
    if (stmts.length === 1 && stmts[0]?.type === 'ReturnStatement') ret = stmts[0]!
  }
  if (ret === null) return null
  if (!ret.argument || rendersNothing(ret.argument)) return { kind: 'literal', value: null }
  const expr = parseExpr(ret.argument, ctx)
  // Conditional RENDERING only — the branch must resolve to JSX. An imperative
  // value early-return (`if (x) return 0`) is a different, unsupported shape.
  return returnContainsJsx(expr) ? expr : null
}

/**
 * Detect an EARLY-RETURN conditional render — `if (cond) return <A>` (the
 * consequent is a single `return <jsx>`, directly or in a one-statement
 * block), with an OPTIONAL `else return <B>` — the ubiquitous
 * conditional-rendering pattern. Returns the branches so the component walker
 * can FOLD them into a ternary return (`cond ? <A> : <B>`), which the emitter
 * already lowers to a result-builder `if`/`else` view. Returns null for any
 * other `if` shape (decls in the branch, an imperative / non-JSX return) —
 * those keep the NAMED "dropped" warning, because imperative control flow
 * can't sit in a SwiftUI `var body` result builder (`swiftc`: "closure
 * containing control flow statement cannot be used with result builder
 * 'ViewBuilder'"), only a conditional VIEW can.
 */
function tryEarlyReturnConditional(
  ifStmt: AnyNode,
  ctx: ParseCtx,
): { cond: ExprIR; thenExpr: ExprIR; elseExpr?: ExprIR } | null {
  const thenExpr = jsxReturnBranch(ifStmt.consequent as AnyNode | undefined, ctx)
  if (!thenExpr) return null
  const cond = parseExpr(ifStmt.test, ctx)
  // `if (c) return <A> else return <B>` — a self-contained conditional (both
  // branches render). Without an else it's an early return: the subsequent
  // top-level return is the fallthrough branch.
  if (ifStmt.alternate) {
    const elseExpr = jsxReturnBranch(ifStmt.alternate as AnyNode, ctx)
    // An `else` that ISN'T a clean JSX return (decls / imperative) → not a
    // pure conditional render; fall through to the warning.
    if (!elseExpr) return null
    return { cond, thenExpr, elseExpr }
  }

  return { cond, thenExpr }
}

/** Extract a component from `export function NAME(...) { ... }`. */
function tryComponentFromTopLevel(node: AnyNode, ctx: ParseCtx): ComponentIR | null {
  // Walk through `ExportNamedDeclaration` → `FunctionDeclaration`.
  let fn: AnyNode | null = null
  if (node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'FunctionDeclaration') {
    fn = node.declaration
  } else if (node.type === 'FunctionDeclaration') {
    fn = node
  }
  if (!fn || !fn.id?.name) return null

  const name = fn.id.name as string
  const body = fn.body?.body as AnyNode[] | undefined
  if (!body) return null
  // Parse props from the first parameter when it carries an object type
  // annotation. Other parameter shapes (no params, no type annotation,
  // destructured params) are tolerated but produce no props — the body's
  // member accesses on the param name still rewrite cleanly if the name
  // is captured.
  // A lowercase function with value params may turn out to be a HELPER
  // (`function describe(err: Error) { … }`), whose params are not props at all
  // — resolving them as props warned "Component props type `Error` can't be
  // resolved" for a function that is not a component. The props warnings of
  // such a candidate are DEFERRED to the component confirmation below (the
  // same discipline as `droppedStmtWarnings`); a PascalCase function keeps
  // them in place.
  const firstChar = name.charAt(0)
  const maybeHelper =
    firstChar === firstChar.toLowerCase() &&
    firstChar !== firstChar.toUpperCase() &&
    ((fn.params as AnyNode[] | undefined)?.length ?? 0) > 0
  const propsWarnMark = ctx.warnings.length
  const { props, propsParamName } = parseProps(fn.params as AnyNode[] | undefined, ctx)
  ctx.propNames = new Set(props.map((prop) => prop.name))
  for (const param of (fn.params as AnyNode[] | undefined) ?? []) collectPatternNames(param, ctx.scopeShadows ?? new Set())

  // Round-3 audit fix: an untyped `props` parameter (no `: { … }`
  // annotation) means `props` array stays empty. Member rewrites for
  // `props.X` references inside the body silently fail — the rewriter
  // doesn't know which props exist and which type each has. The
  // typecheck stays green on the TS side (TS accepts `function App(props)`
  // as `props: any`), but native emit produces unbound references that
  // `swiftc` / `kotlinc` reject with cryptic errors. Surface it loud at
  // the parser layer so the diagnostic names the component. Skips
  // bodies that never reference the param (legitimate no-props shape).
  warnIfUntypedPropsParam(name, fn.params as AnyNode[] | undefined, propsParamName, body, ctx)
  const deferredPropsWarnings = maybeHelper ? ctx.warnings.splice(propsWarnMark) : []
  // Everything the component walk below says is said about a COMPONENT. When the function turns out to be a helper,
  // `collectHelper` drops it and re-parses the body as a helper, which reports what applies to that reading: a
  // helper `f` was told "Component f: a top-level reassignment isn't emitted" about a statement its emit kept (and
  // that is not even a reassignment when it writes a property), and an `{}` was reported twice (#5128, #5022).
  const componentWalkMark = ctx.warnings.length
  ctx.declinedReads = undefined

  const decls: DeclIR[] = []
  let returnExpr: ExprIR | null = null
  // Dropped-statement warnings are DEFERRED: this same walker runs for a
  // param-taking HELPER (`function clamp(x) { if (…) … }`), whose control
  // flow DOES lower via the helper path (see the carve-out below) — so we
  // only emit these once the function is confirmed a genuine component
  // (right before the component return), never for a helper.
  const droppedStmtWarnings: string[] = []
  /** Every statement left out, warned about or not: one that ends in a redirect is no ordinary loss. */
  const droppedStmts: AnyNode[] = []
  /** The statements that render: a part of what they return can be left out where it is emitted. */
  const rendered: AnyNode[] = []
  /** The values that lower: what they call runs natively too, as far as it lowers. */
  const evaluated: AnyNode[] = []
  /** `onMount` and `effect`, each at the place of its decls: what one returns is known once all functions are. */
  const runs = new Map<DeclIR, PendingRun>()
  const addRun = (run: PendingRun): void => {
    const place: DeclIR = { kind: 'on-mount', body: [] }
    runs.set(place, run)
    decls.push(place)
  }
  // Early-return conditional renders (`if (cond) return <JSX>`) collected in
  // source order — folded into a nested ternary at the final return.
  const pendingConditionals: { cond: ExprIR; thenExpr: ExprIR }[] = []
  // Wrap `base` in the collected early-return conditionals, innermost-last:
  // `if a return A; if b return B; return C` → `a ? A : (b ? B : C)`.
  const foldPending = (base: ExprIR): ExprIR => {
    let re = base
    for (let i = pendingConditionals.length - 1; i >= 0; i--) {
      const pc = pendingConditionals[i]!
      re = eitherView(pc.cond, pc.thenExpr, re)
    }
    pendingConditionals.length = 0

    return re
  }

  nameServices(body, ctx)
  let bound: number | undefined
  for (const stmt of body) {
    // A name for a part holds wherever it is declared: a function above it reads it too.
    if (ctx.pluginAliases.size !== bound) {
      for (const [declarator, kind] of declarators(body)) bindParts(declarator, kind, body, ctx)
      bound = ctx.pluginAliases.size
    }
    if (stmt.type === 'VariableDeclaration') {
      for (const declarator of stmt.declarations as AnyNode[]) {
        if (stmt.kind === 'const' && declarator.id?.type === 'Identifier' && declarator.init) {
          const init = unwrapTypeLayers(declarator.init as AnyNode)
          ctx.staticExprs?.set(declarator.id.name as string, init)
          ctx.staticExprsAt?.set(declarator.id.start as number, init)
        } else if (ctx.scopeShadows !== undefined) {
          collectPatternNames(declarator.id as AnyNode, ctx.scopeShadows)
        }
        // `const listItems = other` naming a request (an endpoint) is metadata like the endpoint's own declaration: its
        // calls lower through the alias (`requestBindingName`), and it declares nothing natively. Emitted, it named
        // `other`, which no native code declares, so neither target built.
        if (stmt.kind === 'const' && declarator.id?.type === 'Identifier' && isRequestAlias(declarator, ctx)) continue
        const copies = bindParts(declarator, stmt.kind as string, body, ctx)
        if (copies !== undefined) {
          decls.push(...copies.map((copy): DeclIR => ({ kind: 'value', name: copy.name, expr: copy.expr })))
          continue
        }
        // A name given ahead (`nameServices`) says nothing about whether the hook lowers.
        if (declarator.id.type === 'Identifier') ctx.pluginAliases.delete(declarator.id.name as string)
        const warned = ctx.warnings.length
        const decl = recordingLosses(ctx, () => tryDeclFromVarDeclarator(declarator, ctx))
        // `const id = setInterval(fn, ms)` (or `setTimeout`, `const` or `let`) in the component body. The web runs the
        // body once, so this starts ONE timer. Emitted as a body value it ran on every SwiftUI `body` evaluation /
        // recomposition, starting a new timer each time, and Swift's const inlining turned a later `clearInterval(id)`
        // into `PyreonTimers.clear(PyreonTimers.setInterval(…))` — a fresh timer, cleared at once. It lowers instead to
        // what it means: state holding the id, assigned once when the view mounts. Reads of `id` stay bare identifiers
        // (the same signal-backed shape as a closure-reassigned `let` below).
        if (decl !== null && decl.kind === 'value' && isTimerStart(decl.expr)) {
          ctx.staticExprs?.delete(decl.name)
          decls.push(
            {
              kind: 'signal',
              name: decl.name,
              type: inferTypeFromInitial(decl.expr),
              initial: { kind: 'literal', value: 0 },
            },
            {
              kind: 'on-mount',
              body: [
                { kind: 'assign', target: readOf(decl.name, declarator, ctx), op: '=', value: decl.expr },
              ],
            },
          )
          continue
        }
        // A timer started anywhere else in a body value (`const ids = [setTimeout(f, 1)]`, `const t = on ?
        // setInterval(f, 9) : 0`) would equally restart on every evaluation, and has no single mount-time shape: name it.
        if (decl !== null && decl.kind === 'value' && containsRenderTimeTimer(decl.expr)) {
          droppedStmtWarnings.push(renderTimeTimerWarning(name, decl.name))
        }
        // A plain `let` that a CLOSURE reassigns is component state in everything but name. As a value-const it
        // emits an immutable `let`/`val` (Swift: not in scope of the helper func; Kotlin: "val cannot be reassigned"),
        // so it becomes the signal-backed `@State`/`mutableStateOf` it behaves as — reads stay bare identifiers.
        if (
          decl !== null &&
          decl.kind === 'value' &&
          stmt.kind === 'let' &&
          declarator.id?.type === 'Identifier' &&
          reassignedInClosure(declarator.id.name as string, body)
        ) {
          decls.push({
            kind: 'signal',
            name: decl.name,
            type: inferTypeFromInitial(decl.expr),
            initial: decl.expr,
          })
          continue
        }
        if (decl?.kind === 'ext' || decl?.kind === 'service') ctx.pluginAliases.set(decl.name, readOf(decl.name, declarator, ctx))
        if (decl) decls.push(decl)
        // A function runs where it is called. A value is left out, or only a part of it is there.
        const init = plainValue(declarator.init as AnyNode | null)
        if (init !== undefined && !isFunctionNode(init)) (decl === null || ctx.warnings.length > warned ? droppedStmts : evaluated).push(declarator)
      }
    } else if (stmt.type === 'FunctionDeclaration' && stmt.id?.name) {
      // Round-1 audit fix: previously the body walker only handled
      // `const fn = () => …`. The function-declaration form
      // `function del() {}` was silently dropped — the decl never
      // landed in `_functionNames`, so later `del()` calls in event
      // handlers emitted as `{ del }` (closure RETURNING the function
      // reference) instead of `{ del() }`. Same shape, same emit,
      // same fix as the const-arrow form via tryFunctionDecl (which
      // already accepts both shapes since FunctionDeclaration carries
      // the same `.params` / `.returnType` / `.body` API).
      const fnName = stmt.id.name as string
      decls.push(tryFunctionDecl(fnName, stmt, ctx))
    } else if (stmt.type === 'ReturnStatement' && stmt.argument) {
      // Fold any early-return conditionals collected before this final return
      // into a nested ternary the emitter lowers to a result-builder view.
      returnExpr = foldPending(unwrapAccessorReturn(parseExpr(stmt.argument, ctx), name, ctx))
      rendered.push(stmt)
    } else if (stmt.type === 'ExpressionStatement') {
      // A bare component-body statement. `onMount(fn)` — the documented
      // lifecycle escape hatch — LOWERS to a mount-time harness decl.
      // Everything else (bare `effect(...)`, stray calls) gets a NAMED
      // warning: pre-fix ANY expression statement fell through this walker
      // silently, so the documented `onMount(() => ws.connect())` pattern
      // compiled clean and did NOTHING on device.
      const call = stmt.expression as AnyNode
      const entry =
        call?.type === 'CallExpression' && call.callee?.type === 'Identifier'
          ? activeRegistries().calls.statementCalls.get(call.callee.name as string)
          : undefined
      if (entry !== undefined) {
        const verdict = entry.recognizer(
          { callee: call.callee!.name as string, argCount: call.arguments?.length ?? 0 },
          parseContextFor(name, call, ctx),
        )
        if (verdict !== undefined) {
          if (verdict !== null) {
            const declaration = declFromSpec(
              entry.owner,
              `__pyreonStatement${decls.length}`,
              verdict,
              call,
              ctx,
            )
            if (declaration !== null) decls.push(declaration)
          }
          continue
        }
      }
      if (
        call?.type === 'CallExpression' &&
        call.callee?.type === 'Identifier' &&
        call.callee.name === 'onMount' &&
        call.arguments?.length === 1 &&
        (call.arguments[0]?.type === 'ArrowFunctionExpression' ||
          call.arguments[0]?.type === 'FunctionExpression')
      ) {
        const cb = call.arguments[0] as AnyNode
        // The one closure at the end can stand beside the callback; one that reads what the callback computed cannot.
        const closure = onMountCleanup(cb, ctx)
        addRun({ body: callbackStatements(cb, ctx), tracked: false, isAsync: cb.async === true, closure: closure === 'captures-mount-locals' ? undefined : closure })
      } else if (
        call?.type === 'CallExpression' &&
        call.callee?.type === 'Identifier' &&
        call.callee.name === 'effect' &&
        call.arguments?.length === 1 &&
        (call.arguments[0]?.type === 'ArrowFunctionExpression' ||
          call.arguments[0]?.type === 'FunctionExpression') &&
        call.arguments[0]?.async !== true
      ) {
        addRun({ body: callbackStatements(call.arguments[0] as AnyNode, ctx), tracked: true, isAsync: false, at: `${basename(ctx.filename ?? 'input.tsx')}:${locOf(call, ctx)}` })
      } else if (
        call?.type === 'CallExpression' &&
        call.callee?.type === 'Identifier' &&
        (call.callee.name === 'setTimeout' || call.callee.name === 'setInterval')
      ) {
        // A bare `setInterval(fn, ms)` / `setTimeout(fn, ms)` statement starts one timer when the body runs once on the
        // web: the mount-time lowering of the `const id = setInterval(…)` arm above, with nothing to hold the id.
        decls.push({ kind: 'on-mount', body: [{ kind: 'expr', expr: parseExpr(call, ctx) }] })
      } else if (call?.type === 'CallExpression') {
        // A bare CALL statement (`effect(...)`, a stray side-effecting
        // call) has no native lowering — dropped + NAMED warning, so the
        // documented `onMount(() => …)` pattern written as a bare call
        // doesn't silently do nothing on device. A NON-call expression
        // statement (`void x` reference no-ops, unary/logical discards —
        // common in fixtures to mark values used) carries no side effect
        // and is silently dropped, exactly as before this walker existed:
        // warning on it was an over-eager regression (rx-full's 20 `void`
        // refs). Only genuine calls warn.
        const callee = call.callee?.type === 'Identifier' ? `${call.callee.name}(...)` : 'a call'
        droppedStmts.push(stmt)
        // DEFERRED like the control-flow arm below: a pure-logic HELPER's body
        // legitimately contains bare calls (`out.push(x)`), and the helper
        // carve-out re-parses the whole body via tryFunctionDecl — warning
        // here directly produced a spurious "DROPPED" for functions the
        // helper path emits COMPLETELY (the charts engine's `smooth`).
        droppedStmtWarnings.push(
          `Component ${name}: a bare component-body statement (${callee}) is not lowered natively and was DROPPED — only declarations, onMount(fn), and the return JSX run on native. Move side effects into onMount or a handler.`,
        )
      } else if (call?.type === 'AssignmentExpression' || call?.type === 'UpdateExpression') {
        // A top-level REASSIGNMENT (`a = 5`, `a += 2`, `a++`) has a real
        // mutating effect, but the component body emits only declarations +
        // the return JSX — components run ONCE, and threading a setup-time
        // statement into the SwiftUI `var body` / Compose fn body needs a
        // ComponentIR body-statement field (a larger change). So it was
        // silently dropped here (it's an ExpressionStatement whose expression
        // is NOT a CallExpression, so it fell past the call branch above into
        // the intentional no-op drop meant for harmless `void x` discards) —
        // a SEMANTIC drop: the reassignment vanished and the render used the
        // initial value. NAMED-warn so it's never silent. (`void x` / unary /
        // logical discards stay silent — they carry no effect; only genuine
        // reassignments warn.)
        droppedStmts.push(stmt)
        droppedStmtWarnings.push(
          `Component ${name}: a top-level reassignment isn't emitted on native (PMTC) — a component body emits declarations + the return JSX, not setup-time statements. Compute the final value directly (\`const x = …\`) or use a signal.`,
        )
      } else {
        // `void x`, `a || b`: nothing is lost with it, unless it can send the user away.
        droppedStmts.push(stmt)
      }
    } else if (stmt.type === 'IfStatement') {
      // Early-return conditional render — the ONE control-flow shape a result
      // builder accepts (as a conditional VIEW). `if (c) return <A> else
      // return <B>` folds now (self-contained); `if (c) return <A>` collects,
      // and the subsequent top-level return supplies the else branch.
      const c = tryEarlyReturnConditional(stmt, ctx)
      if (c) rendered.push(stmt)
      if (c && c.elseExpr !== undefined) {
        returnExpr = foldPending(eitherView(c.cond, c.thenExpr, c.elseExpr))
      } else if (c) {
        pendingConditionals.push({ cond: c.cond, thenExpr: c.thenExpr })
      } else {
        // A non-conditional-render `if` (decls in a branch, imperative body, an
        // `else` that isn't a JSX return) has no result-builder lowering —
        // keep the deferred NAMED "dropped" warning.
        droppedStmts.push(stmt)
        droppedStmtWarnings.push(
          `Component ${name}: a top-level \`if\` statement has no native lowering and was DROPPED — an early-return conditional render (\`if (cond) return <JSX>\`, optionally \`else return <JSX>\`) DOES lower to a native conditional view, but other \`if\` shapes (imperative body, decls in the branch) don't. Render conditionally in JSX (a ternary / \`<Show>\`), or move the logic into a helper.`,
        )
      }
    } else if (!SILENTLY_OK_COMPONENT_STMT_TYPES.has(stmt.type)) {
      // ZERO-SILENT-DROP catch-all. Any statement type the walker above
      // doesn't lower — control flow (`for` / `for…of` / `for…in` /
      // `while` / `do…while` / `switch` / labeled), plus `if` / `try` /
      // `throw` / a bare block — previously VANISHED from the emit with
      // NO diagnostic: the loop/branch never ran on device and the render
      // used stale values (the exact trust hole the "zero silent failures"
      // pass targets). A component body emits declarations + the return
      // JSX (it runs ONCE); imperative control flow has no body-statement
      // slot yet — but `parseStatement` DOES lower loops/switch inside a
      // helper-function / store-method body, so the guidance points there.
      // Type-only decls + true no-ops (see the allowlist) stay silent.
      // DEFERRED (see droppedStmtWarnings) so a param-taking helper whose
      // body lowers this exact statement doesn't warn spuriously.
      droppedStmts.push(stmt)
      droppedStmtWarnings.push(
        `Component ${name}: a top-level \`${componentStmtKeyword(stmt.type)}\` statement has no native lowering and was DROPPED — a component body emits declarations + the return JSX, not imperative control flow. Move loops/switch into a helper function that takes parameters (they DO lower there) and call it, compute values with array methods (\`.map\`/\`.reduce\`/\`.filter\`), or render conditionally/iteratively in JSX (\`<Show>\` / \`<For>\`).`,
      )
    }
  }

  // Collect this function as a pure-logic HELPER, or name why it cannot be one. Shared by the two helper gates
  // below: the ordinary one (a top-level `return`) and the nested-return one.
  const collectHelper = (): null => {
    ctx.warnings.splice(componentWalkMark)
    // A GENERIC helper (`function first<T>(xs: T[]): T`) can NOT be emitted:
    // the IR has no generic-parameter representation, so a referenced `T`
    // degrades to `unknown` and the emitted signature is uncompilable. Keep
    // it a NAMED warning (the #2090 behavior for the shape helper-emission
    // doesn't yet cover).
    const isGeneric = ((fn.typeParameters?.params as AnyNode[] | undefined)?.length ?? 0) > 0
    if (isGeneric) {
      ctx.warnings.push(
        `${name} looks like a GENERIC helper function — PMTC now emits non-generic top-level helper functions natively (Swift \`func\` / Kotlin \`fun\`), but generic type parameters aren't representable in the native IR yet, so \`${name}\` was skipped rather than mis-emitted with unresolved \`${'<T>'}\` types. Drop the generic, or inline the logic into the component that uses it.`,
      )

      return null
    }
    // A non-generic pure-logic helper: parse it into the same
    // `DeclIR{kind:'function'}` shape store methods use and collect it — the
    // parse return threads `helperFns` to both emitters, which emit it at file
    // scope via the reusable `emitSwiftFunction` / `emitKotlinFunction`. This
    // REPLACES the #2090 warn+skip: the silent-mis-emit-as-broken-view is now
    // a faithful native `func`/`fun`. (`number` params map to `Int` — TS has
    // no `Double` type + no param-level fractional refinement — so an
    // integer-literal call site needs no Kotlin numeric coercion.)
    // Collect every non-generic helper. Two shapes previously deferred here
    // are now HANDLED downstream, so there is no per-collect gate:
    //   - a missing return annotation → `refineHelperReturns` infers the
    //     return type from the body (drops the annotation requirement);
    //   - a FRACTIONAL body (`x * 1.5`, `x / 2`, `Math.sqrt`) → the emitter
    //     now seeds the helper's Int params into the coercion ctx so the body
    //     coerces (`Double(x) * 1.5`) AND `refineHelperReturns` refines the
    //     `number` return to `Double`, so the signature matches (proven on
    //     both toolchains). Kotlin auto-promotes Int×Double, needing only the
    //     Double return. A genuinely-un-inferable body is warned + dropped by
    //     `refineHelperReturns`.
    const helper = unsupportedHelperParams(fn, name, ctx) ? undefined : tryFunctionDecl(name, fn, ctx)
    recordHelperRefusal(name, fn, helper, ctx)
    if (helper !== undefined) ctx.helperFns.push(helper)
    // The deferred props warnings were about PARAMETERS, not props. An
    // unresolvable parameter type still reaches the native signature verbatim,
    // so it is re-named in helper terms rather than dropped.
    for (const w of deferredPropsWarnings) {
      const unresolved = /^Component props type `([^`]+)` can't be resolved/.exec(w)?.[1]
      if (unresolved !== undefined) {
        ctx.warnings.push(
          `Helper function \`${name}\`: parameter type \`${unresolved}\` can't be resolved — PMTC only resolves an object-shape \`type ${unresolved} = { … }\` / \`interface ${unresolved} { … }\` declared in the SAME file, a local string-literal union, or a native primitive. The native \`func\` / \`fun\` names \`${unresolved}\` verbatim, so it fails the build unless the platform itself defines a type of that name. Declare it locally or annotate the parameter with a supported type.`,
        )
      }
    }

    return null
  }

  if (returnExpr === null) {
    // No top-level `return` does not mean no return: a helper can return from every branch of an `if`/`else` or a
    // `switch` (`function label(k: number) { if (k === 1) { return 'one' } else { return 'many' } }`). The
    // component walk only records top-level returns, so such a helper used to reach the line below and be DROPPED
    // with a "Component … no return statement found" warning, while the call to it stayed in the emit and failed
    // to compile on both targets. The helper path already lowers control flow; route it there.
    if (hasNestedValueReturns(fn, name, ctx)) return collectHelper()
    // Nor does a function with no value return at all have to be a component: `function notify(msg: string) {
    // toast(msg) }` is a side-effect helper, and it was dropped the same way. A component must return JSX, so a
    // lowercase function with no value return and no JSX anywhere is a VOID helper.
    if (isVoidHelper(fn, name)) return collectHelper()
    for (const w of deferredPropsWarnings) ctx.warnings.push(w)
    ctx.warnings.push(`Component ${name}: no return statement found; skipping.`)

    return null
  }

  // A top-level function that takes VALUE PARAMETERS and returns a NON-JSX
  // value is a pure-logic HELPER (`function dbl(x: number) { return x * 2 }`,
  // a generic `function first<T>(xs: T[]): T`), NOT a UI component. But
  // tryComponentFromTopLevel runs for EVERY top-level FunctionDeclaration with
  // no "is this a component?" gate — so such a helper was misclassified as a
  // component and emitted as a broken `struct dbl: View { x * 2 }` (its value
  // params dropped, the body referencing an unbound name) with NO warning — a
  // SILENT mis-emit that swiftc/kotlinc reject with a cryptic `cannot find 'x'
  // in scope`. PMTC now EMITS a non-generic helper at file scope (Swift `func`
  // / Kotlin `fun`, via the same `DeclIR{kind:'function'}` shape store methods
  // use) instead of skipping it — the fundamentally-correct fix. A GENERIC
  // helper still NAMED-warns (the IR can't represent `<T>`).
  //
  // The gate is deliberately NARROW — a HELPER is a function OF ITS INPUTS:
  //   (1) it takes >=1 parameter, and `props.length === 0` (those params are
  //       NOT component props — a real component's props param is object-typed
  //       / destructured, so parseProps would have populated `props`); AND
  //   (2) its return resolves to NO JSX (recursed through ternary / `&&` /
  //       `||` / `??` / parens so a `cond ? <A/> : <B/>` conditional-root
  //       COMPONENT is never misread as a helper).
  // The value-parameter requirement is what keeps a NO-PARAM function that
  // returns a value — `function C() { const out = computed(…); return out }`,
  // the ubiquitous test-harness / component-returning-a-value shape — OUT of
  // the warning (it emits unchanged). A no-param helper / hook is a deliberate
  // false-negative (rarer, and indistinguishable from that harness shape).
  // NOTE `propsParamName` is deliberately NOT checked: parseProps sets it to
  // the bare param NAME even for a value param (`function dbl(x: number)` →
  // `propsParamName: 'x'`), so gating on it would wrongly exclude every real
  // helper. `props.length === 0` is the sound "not a props component" signal.
  //
  // CORRECTION to the `props.length === 0` signal above: `parseProps` populates
  // `props` for ANY object-typed first parameter, and a helper taking a struct
  // has one. So `layoutBars(values, plot)` was a helper while
  // `hitBar(rect, x, y)` was misclassified as a COMPONENT — the same function
  // kind, decided by parameter ORDER, silently and with no warning. Swift
  // emitted `struct hitBar: View`, Kotlin a `@Composable` whose parameters were
  // taken from the struct's FIELDS rather than its own signature. A geometry
  // library is functions over structs, so this made one unwritable.
  //
  // What actually separates the two is the RETURN, not the parameters: a
  // component renders (JSX, or `null` for "render nothing"), a helper produces
  // a value. `props.length === 0` is therefore dropped in favour of the return
  // check it was standing in for. Nullish returns stay COMPONENTS so a
  // `return null` render path keeps emitting `EmptyView()`.
  //
  // REFINEMENT: "nullish return means component" reads the VALUE when the
  // function may have stated its KIND. A helper with a nullable return type
  // (`resolveHandleAnchor(...): { x, y, position } | null`) ends in `return
  // null` for the ordinary reason — it found nothing — and was therefore
  // emitted as a view whose top-level `if`s were DROPPED, i.e. the logic
  // silently gutted. A component never annotates its return that way: it is
  // unannotated, or `VNodeChild` / `JSX.Element`. So an explicit NON-VIEW
  // return annotation overrides the value signal, and an unannotated
  // `return null` still emits `EmptyView()` exactly as before.
  const returnAnno = (fn.returnType as { typeAnnotation?: AnyNode } | undefined)?.typeAnnotation
  const annoText =
    returnAnno !== undefined
      ? ctx.source.slice(returnAnno.start as number, returnAnno.end as number)
      : ''
  const VIEW_RETURN_TYPES = /^(VNodeChild|JSX\.Element|Element|ReactNode|VNode|void|null)$/
  const hasNonViewReturnAnnotation = annoText !== '' && !VIEW_RETURN_TYPES.test(annoText.trim())
  // A camelCase function with no JSX anywhere and no return annotation, whose body does more than `return null`,
  // cannot be rendering nothing on purpose: its `return null` is a value, so it goes to the helper path, which types it
  // or asks for an annotation (#5152). Before, `function maybe(n: number) { if (n > 1) return null; return undefined }`
  // became a view whose `if` was dropped. A body that is only `return null`, or a view annotation (`VNodeChild`), keeps
  // the empty view: nothing is dropped, and the annotation says what it is.
  const bodyStatements = (fn.body as { body?: unknown[] } | undefined)?.body?.length ?? 0
  const camelCaseWithoutJsx = annoText === '' && bodyStatements > 1 && /^[a-z]/.test(name) && !astContainsJsx(fn.body)
  const returnsNothing =
    !hasNonViewReturnAnnotation &&
    !camelCaseWithoutJsx &&
    returnExpr.kind === 'literal' &&
    (returnExpr.value === null || returnExpr.value === undefined)
  // camelCase is the third condition, and it is what keeps a RENDER-PROP
  // component out of the helper path. Such a component takes `children` and
  // returns `props.children(data)` — a value, not JSX, and not nullish — so the
  // return alone reads as a helper. `@pyreon/lathe` generates exactly that
  // shape (`ListBooksData`), and widening on the return alone reclassified it,
  // whereupon return-type inference could not type it and dropped it with a
  // warning.
  //
  // Naming is a sound signal here rather than a style guess: JSX itself
  // resolves a lowercase tag to a DOM element and an uppercase one to a
  // component, so PascalCase-means-component is already enforced by the
  // language this compiles.
  const first = name.charAt(0)
  const isCamelCase = first === first.toLowerCase() && first !== first.toUpperCase()
  // The parameter count does NOT decide it (#5044). A zero-parameter `function computeTotal() { return 1 + 2 }` was
  // read as a component because it had neither parameters nor a non-view annotation, and emitted `struct
  // computeTotal: View { 1 + 2 }` (swiftc rejects it, sometimes only after a long type-check) and a Kotlin
  // `@Composable fun computeTotal() { 1L + 2L }` that returns `Unit`, so every caller silently got the wrong value.
  // A camelCase function cannot be rendered as a JSX component at all, so its body decides: no JSX in any return
  // makes it a helper, with any number of parameters; its call sites emit `()`. Except a zero-parameter `use*` with
  // no return annotation: that is a HOOK, inlined where a component calls it (below).
  const isHook = /^use[A-Z0-9]/.test(name) && ((fn.params as AnyNode[] | undefined)?.length ?? 0) === 0 && !hasNonViewReturnAnnotation
  // A function that produces a view some other way (a `.map` to elements, a local, a call to a view function) is not
  // a value helper either (`view-functions.ts`).
  if (isCamelCase && !isHook && !returnContainsJsx(returnExpr) && !returnsNothing && ctx.viewFns?.has(name) !== true) {
    return collectHelper()
  }

  // Confirmed a genuine component (past the helper carve-out) — NOW emit the
  // deferred props + dropped-control-flow warnings.
  // A `use*` function that is not a pure helper (routed above) is a HOOK: called, never rendered — JSX cannot render
  // a lowercase tag as a component — so reading a zero-parameter `useCart()` holding a signal as one emitted
  // `struct useCart: View` around it (uncompilable). A hook is inlined where it is called (`inline-hooks.ts`).
  // Decided by the BODY, not the name: a `use*` function that returns JSX is a view helper and keeps the component
  // path (and its "calls a JSX-returning helper as a FUNCTION" warning at a call site); reading it as a hook dropped
  // its declaration while the call site still referenced it, which failed to build with nothing said.
  // A hook reaching here was NOT inlined into any component of this file (an inlined one is removed first), so it
  // lowers nowhere unless another compiled file of the build imports it and inlines it there. Said, not dropped
  // silently: it used to emit as a View around its raw body (`useQuery(` verbatim), which at least failed to build.
  if (/^use[A-Z0-9]/.test(name) && !returnContainsJsx(returnExpr) && ctx.viewFns?.has(name) !== true) {
    ctx.componentDeclRequests.clear()
    if (ctx.importedElsewhere?.has(authorsNames(name)) !== true) {
      ctx.warnings.push(
        `${name}() is a hook that is not inlined into any component of ${ctx.filename ?? 'input.tsx'}, so it is not ` +
          `lowered: native code has no standalone hook — it inlines one only where a component calls it as a whole ` +
          `statement \`const x = ${name}(…)\` (in this file or another file of the same build), and any other call ` +
          `names a declaration that does not exist natively. Call it that way, or remove it.`,
      )
    }

    return null
  }
  // A view function whose return is not an element (`xs.map((s) => <Text>{s}</Text>)`, a local holding one) has no
  // native body: emitted as written it is a struct whose body is an ARRAY (or an unbound name) and does not compile.
  // It renders nothing natively, said by name; a call to it is named again where it is made.
  if (isCamelCase && ctx.viewFns?.has(name) === true && !returnContainsJsx(returnExpr) && !returnsNothing) {
    ctx.componentDeclRequests.clear()
    ctx.warnings.push(viewFunctionWarning(name))

    return { name, props, propsParamName, decls: [], returnExpr: { kind: 'jsx-fragment', children: [] } }
  }
  for (const w of deferredPropsWarnings) ctx.warnings.push(w)
  for (const statement of droppedStmts) refuseDroppedExit(statement, endsPage, ctx)
  for (const statement of rendered) refuseDroppedExit(statement, leavesNoThrow, ctx)
  for (const statement of evaluated) refuseDroppedExit(statement, losesThrow, ctx)
  if (/^[A-Z]/.test(name) || returnContainsJsx(returnExpr)) for (const statement of droppedStmts) refuseLostWay(statement, ctx)
  if (runs.size > 0) {
    const scope = cleanupScope(decls, props, propsParamName, ctx)
    const lost = (e: ExprIR): void => void droppedStmtWarnings.push(lostCleanupWarning(name, e))
    const order = [...runs.keys()]
    const settled = decls.flatMap((d) => {
      const run = runs.get(d)
      return run === undefined ? [d] : runDecls(run, order.indexOf(d), scope, lost)
    })
    decls.splice(0, decls.length, ...settled)
  }
  for (const w of droppedStmtWarnings) ctx.warnings.push(w)

  // Declarations a plugin's element rewrite asked for while this component's tree was parsed. A request made while
  // parsing something that turned out not to be a component is applied to the next one: the flag has only ever been
  // cleared HERE, and moving that would move emitted output.
  for (const { head, tail } of ctx.componentDeclRequests.values()) {
    decls.unshift(...head)
    decls.push(...tail)
  }
  ctx.componentDeclRequests.clear()
  // A block-bodied accessor at the component's JSX scope becomes a synthetic `computed` (#4950).
  returnExpr = liftBlockAccessors(decls, returnExpr)
  warnLocalShadowsProp(name, props, decls, ctx)
  recordDeclinedReads(name, ctx)

  return { name, props, propsParamName, decls, returnExpr }
}

/**
 * A component-level helper, state or computed that shares its name with a PROP.
 *
 * Legal JavaScript — the prop lives at `props.edge`, the local at `edge` — and silently wrong natively. The component
 * becomes a struct / function whose props and locals share ONE namespace: Swift cannot declare `let edge` beside
 * `func edge()` ("invalid redeclaration"), and Kotlin's parameter and local `val` collide the same way. Nothing said so:
 * the documented flow custom-edge idiom (`const edge = () => getBezierPath(…)` in a component whose props type has an
 * `edge` field) compiled to Swift that did not build, with zero warnings. Renaming is the author's call, so name both.
 */
function warnLocalShadowsProp(
  component: string,
  props: readonly { name: string }[],
  decls: readonly DeclIR[],
  ctx: ParseCtx,
): void {
  if (props.length === 0) return
  const propNames = new Set(props.map((p) => p.name))
  const seen = new Set<string>()
  for (const d of decls) {
    if (d.kind !== 'function' && d.kind !== 'signal' && d.kind !== 'computed') continue
    if (!propNames.has(nativeNames(d.name)) || seen.has(d.name)) continue
    seen.add(d.name)
    ctx.warnings.push(
      `Component \`${component}\`: the local \`${d.name}\` has the same name as the prop \`${d.name}\`. Props and locals share one namespace natively, ` +
        `so the target would declare both under the same name (Swift: "invalid redeclaration"). Rename the local (e.g. \`${d.name}Value\`).`,
    )
  }
}

/**
 * Does an expression contain JSX — directly, or nested through a
 * ternary / `&&` / `||` / `??` / parens? A Pyreon component's return
 * expression always resolves to JSX; a pure-logic helper's never does. Used
 * to discriminate a top-level helper function from a component so the helper
 * isn't misclassified and mis-emitted as a broken view struct. Conservative:
 * any unrecognized expression kind returns `false` (treated as no-JSX) — but
 * every JSX-bearing component-return shape in the native subset (bare element,
 * fragment, conditional root) IS recognized, so a real component can never be
 * misclassified as a helper.
 */
/**
 * Whether a function with NO top-level `return` is still a value-returning helper: every `return` sits inside
 * control flow (`if`/`else`, `switch`, a loop). Uses the same rules as the ordinary helper gate in
 * `tryComponentFromTopLevel`: a camelCase name, value parameters or a non-view return annotation, and no JSX in any
 * returned value. All-nullish returns stay a component unless a non-view annotation says otherwise, matching
 * that gate's `return null` rule.
 */
function hasNestedValueReturns(fn: AnyNode, name: string, ctx: ParseCtx): boolean {
  const first = name.charAt(0)
  if (first !== first.toLowerCase() || first === first.toUpperCase()) return false
  const returnAnno = (fn.returnType as { typeAnnotation?: AnyNode } | undefined)?.typeAnnotation
  const annoText =
    returnAnno !== undefined ? ctx.source.slice(returnAnno.start as number, returnAnno.end as number).trim() : ''
  const nonViewAnno =
    annoText !== '' && !/^(VNodeChild|JSX\.Element|Element|ReactNode|VNode|void|null)$/.test(annoText)
  const args: AnyNode[] = []
  let bare = false
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    const n = node as AnyNode
    // A nested function's returns are its own, not this function's.
    if (
      n.type === 'FunctionDeclaration' ||
      n.type === 'FunctionExpression' ||
      n.type === 'ArrowFunctionExpression' ||
      n.type === 'ClassDeclaration' ||
      n.type === 'ClassExpression'
    ) {
      return
    }
    if (n.type === 'ReturnStatement') {
      if (n.argument) args.push(n.argument as AnyNode)
      else bare = true

      return
    }
    for (const key of Object.keys(n)) {
      if (key === 'type' || key === 'loc' || key === 'range' || key === 'span' || key === 'start' || key === 'end') {
        continue
      }
      visit(n[key])
    }
  }
  visit(fn.body?.body)
  if (args.length === 0) return false
  const isNullish = (a: AnyNode): boolean =>
    (a.type === 'Literal' && a.value === null) || (a.type === 'Identifier' && a.name === 'undefined')
  // Only nils (a bare `return` beside them is `return undefined`): a helper when its return is annotated, or when its
  // body does more than return (`calls++; if (n > 5) return null; return`, #5253) — the top-level rule's test — and
  // never with JSX in the body (a render function). A body that only branches into `return null` keeps the empty view.
  if (args.every(isNullish)) {
    const statements = (fn.body as { body?: unknown[] } | undefined)?.body?.length ?? 0
    return !astContainsJsx(fn.body) && (nonViewAnno || statements > 1)
  }
  if (bare) return false

  return !args.some(astContainsJsx)
}

/** `setTimeout(…)` / `setInterval(…)` — a call that STARTS a timer (the emitters lower it to `PyreonTimers`). */
function isTimerStart(e: ExprIR): boolean {
  return (
    e.kind === 'call' &&
    e.callee.kind === 'identifier' &&
    (e.callee.name === 'setTimeout' || e.callee.name === 'setInterval')
  )
}

/** Does `n` start a timer when it is EVALUATED — a timer call outside every closure (an arrow runs later, if ever)? */
function containsRenderTimeTimer(n: unknown): boolean {
  if (Array.isArray(n)) return n.some(containsRenderTimeTimer)
  if (n === null || typeof n !== 'object') return false
  const node = n as { kind?: unknown }
  if (node.kind === 'arrow') return false
  if (typeof node.kind === 'string' && isTimerStart(n as ExprIR)) return true

  return Object.values(n).some(containsRenderTimeTimer)
}

function renderTimeTimerWarning(component: string, binding: string): string {
  return `Component ${component}: \`${binding}\` starts a timer (setTimeout / setInterval) while the component body is evaluated. Natively the body is re-evaluated on every render, so a new timer would start each time. Start it in onMount(() => { … }) or a handler, or write it as its own \`const id = setInterval(fn, ms)\` statement, which lowers to a single mount-time timer.`
}

/** The statements of a callback; an arrow with an expression returns it. */
const callbackStatements = (cb: AnyNode, ctx: ParseCtx): StatementIR[] =>
  cb.body?.type === 'BlockStatement' ? parseStatementBlock(cb.body, ctx) : [{ kind: 'return', expr: parseExpr(cb.body, ctx) }]

function cleanupScope(decls: readonly DeclIR[], props: import('./types').PropIR[], propsParamName: string | undefined, ctx: ParseCtx, receiver?: string): CleanupScope {
  const items = [...ctx.importedItems, ...ctx.moduleItems]
  let inference: InferenceCtx | undefined

  return {
    decls,
    infer: (e) => inferType(e, (inference ??= buildInferenceCtx([...decls], [], props, propsParamName, new Map(ctx.helperFns.map((h) => [h.name, h.returnType])), undefined, items, receiver))),
    fileFunction: (name) => fileFunctionGives(name, ownSource(ctx), (annotation) => holdsFunction(parseTypeAnnotation(annotation, ctx))),
    action: (callee) => {
      const owner = rootReceiverName(callee)
      for (const own of items.filter((item) => item.name === owner).flatMap(pluginItemScopes)) {
        const fn = own.declarations.find((d) => d.kind === 'function' && authorsNames(d.name) === callee.property)
        if (fn?.kind === 'function') return { fn, scope: cleanupScope(own.declarations, [], undefined, ctx, own.receiver) }
      }

      return undefined
    },
  }
}

/** `x = x + 1` on a parameter: JavaScript changes it, a native parameter is a constant. */
function warnAssignedParameter(target: AnyNode, ctx: ParseCtx): void {
  if (target.type !== 'Identifier') return
  const name = target.name as string
  const params = (declaredAt(name, target, ownSource(ctx))?.node.params as AnyNode[] | undefined) ?? []
  if (!params.some((p) => plainParameter(p)?.name === name)) return
  warnOnce(ctx, `The parameter \`${name}\` is changed. A native parameter cannot be changed, so the build fails on both targets. Change a variable: \`let next = ${name}\`.`)
}

const lostCleanupWarning = (component: string, e: ExprIR): string =>
  `Component ${component}: a callback of onMount or effect returns \`${describeAccess(e)}\`, and the compiler cannot see whether that is a cleanup. ` +
  'It runs, and what it gives back is dropped. If it is a cleanup, keep it and return a function: `const stop = …; return () => stop()`. If not, write it without `return`.'

/**
 * The teardown an `onMount` callback returns, as statements — or `undefined` when there is none. Only a TOP-LEVEL
 * `return () => { … }` is a teardown: a conditional one would need the mount body's control flow to decide at unmount
 * time. A teardown that reads a local the mount body declared returns `'captures-mount-locals'`: the native mount and
 * unmount hooks are separate closures (Swift `.onAppear` / `.onDisappear`), so the caller lowers that `onMount` as an
 * untracked effect, whose single function keeps the local in the closure it returns.
 */
function onMountCleanup(cb: AnyNode, ctx: ParseCtx): StatementIR[] | 'captures-mount-locals' | undefined {
  if (cb.body?.type !== 'BlockStatement') return undefined
  const top = (cb.body.body as AnyNode[] | undefined) ?? []
  const isClosure = (n: AnyNode | undefined): boolean =>
    n?.type === 'ArrowFunctionExpression' || n?.type === 'FunctionExpression'
  const ret = top.find((st) => st.type === 'ReturnStatement' && isClosure(st.argument))
  if (ret === undefined) return undefined
  const fn = ret.argument as AnyNode
  const mountLocals = new Set<string>()
  for (const st of top) {
    if (st.type !== 'VariableDeclaration') continue
    for (const d of (st.declarations as AnyNode[] | undefined) ?? []) collectPatternNames(d.id, mountLocals)
  }
  const read = new Set<string>()
  const visit = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    const node = n as AnyNode
    if (node.type === 'Identifier' && typeof node.name === 'string') read.add(node.name)
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'loc' || key === 'range' || key === 'span' || key === 'start' || key === 'end') {
        continue
      }
      visit(node[key])
    }
  }
  visit(fn.body)
  const captured = [...mountLocals].filter((n) => read.has(n))
  if (captured.length > 0) return 'captures-mount-locals'

  return fn.body?.type === 'BlockStatement'
    ? parseStatementBlock(fn.body, ctx)
    : [{ kind: 'expr', expr: parseExpr(fn.body, ctx) }]
}

/** Every name a binding pattern declares (`a`, `{ b, c: d }`, `[e, ...f]`). */
function collectPatternNames(pattern: AnyNode | undefined, out: Set<string>): void {
  if (!pattern) return
  switch (pattern.type) {
    case 'Identifier':
      out.add(pattern.name as string)
      return
    case 'ObjectPattern':
      for (const p of (pattern.properties as AnyNode[] | undefined) ?? []) {
        collectPatternNames(p.type === 'RestElement' ? p.argument : p.value, out)
      }

      return
    case 'ArrayPattern':
      for (const e of (pattern.elements as AnyNode[] | undefined) ?? []) collectPatternNames(e, out)
      return
    case 'RestElement':
      collectPatternNames(pattern.argument, out)
      return
    case 'AssignmentPattern':
      collectPatternNames(pattern.left, out)
      return
  }
}

/**
 * A top-level function that returns no value: a lowercase name (a PascalCase one is a component by convention, and one
 * with no return is a component missing its JSX, which keeps its warning), no JSX anywhere in the body, and no
 * `return` carrying a value in its own body (a bare `return;` is fine; nested functions' returns are theirs).
 */
function isVoidHelper(fn: AnyNode, name: string): boolean {
  const first = name.charAt(0)
  if (first !== first.toLowerCase() || first === first.toUpperCase()) return false
  if (astContainsJsx(fn.body)) return false
  let valueReturn = false
  const visit = (node: unknown): void => {
    if (valueReturn || !node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    const n = node as AnyNode
    if (
      n.type === 'FunctionDeclaration' ||
      n.type === 'FunctionExpression' ||
      n.type === 'ArrowFunctionExpression' ||
      n.type === 'ClassDeclaration' ||
      n.type === 'ClassExpression'
    ) {
      return
    }
    if (n.type === 'ReturnStatement') {
      if (n.argument) valueReturn = true
      return
    }
    for (const key of Object.keys(n)) {
      if (key === 'type' || key === 'loc' || key === 'range' || key === 'span' || key === 'start' || key === 'end') {
        continue
      }
      visit(n[key])
    }
  }
  visit(fn.body?.body)

  return !valueReturn
}

/** Whether an AST subtree contains a JSX element or fragment. */
function astContainsJsx(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(astContainsJsx)
  const n = node as AnyNode
  if (n.type === 'JSXElement' || n.type === 'JSXFragment') return true
  for (const key of Object.keys(n)) {
    if (key === 'type' || key === 'loc' || key === 'range' || key === 'span' || key === 'start' || key === 'end') {
      continue
    }
    if (astContainsJsx(n[key])) return true
  }

  return false
}

function returnContainsJsx(expr: ExprIR): boolean {
  switch (expr.kind) {
    case 'jsx-element':
    case 'jsx-fragment':
      return true
    case 'paren':
      return returnContainsJsx(expr.inner)
    case 'ternary':
      return returnContainsJsx(expr.then) || returnContainsJsx(expr.otherwise)
    case 'logical':
      return returnContainsJsx(expr.left) || returnContainsJsx(expr.right)
    default:
      return false
  }
}

/**
 * Each helper's return type, inferred over the file's helpers (see `refineHelperReturns`) in dependency order: a helper
 * is inferred once every other helper it calls is settled, so its type is never a guess built on a callee that was
 * still unknown (`a()` returning `b() + 1` typed `number` when `b` came later in the file, and kept it after `b` turned
 * out to return a string). A worklist, so each helper is inferred once. A helper calling one that failed, or caught in a
 * cycle with another, is not inferred; its own call is the only one allowed to stay open (a recursive helper).
 */
function inferHelperReturnsToFixedPoint(
  helperFns: readonly Extract<DeclIR, { kind: 'function' }>[],
  structs: StructIR[],
  moduleConsts: Map<string, TypeIR>,
  moduleDecls: readonly ModuleDeclIR[],
): Map<Extract<DeclIR, { kind: 'function' }>, TypeIR> {
  type Helper = Extract<DeclIR, { kind: 'function' }>
  const known = new Map<string, TypeIR>()
  for (const h of helperFns) if (h.returnType.kind !== 'unknown') known.set(h.name, h.returnType)
  const ctx = buildInferenceCtx([], structs, [], undefined, known, moduleConsts)
  // A helper reading the file's shared state (`return count()` on a module `signal`) types through it, as a component
  // does; without it the helper was dropped as un-inferable and every handler naming it failed to build (#5151).
  seedModuleReactive(ctx, moduleDecls, moduleConsts)
  const inferred = new Map<Helper, TypeIR>()
  // An unknown return with a value, or a `number` one (refined Int / Double from the body); nothing else is inferred.
  const open = helperFns.filter(
    (h) => h.returnType.kind === 'number' || (h.returnType.kind === 'unknown' && bodyReturnsValue(h.body)),
  )
  const pending = new Set(open.map((h) => h.name))
  const failed = new Set<string>()
  const callees = new Map(open.map((h) => [h, helperCallees(h.body, pending, h.name)]))
  const dependents = new Map<string, Helper[]>()
  for (const [h, names] of callees) for (const n of names) dependents.set(n, [...(dependents.get(n) ?? []), h])
  const queue = [...open]
  for (let i = 0; i < queue.length; i++) {
    const h = queue[i]!
    const deps = [...callees.get(h)!]
    if (!pending.has(h.name) || deps.some((d) => pending.has(d))) continue
    pending.delete(h.name)
    const t = deps.some((d) => failed.has(d)) ? undefined : inferReturnType(h.params, h.body, ctx)
    if (t !== undefined && t.kind !== 'unknown') {
      inferred.set(h, t)
      known.set(h.name, t)
    } else if (h.returnType.kind === 'unknown') {
      failed.add(h.name)
    }
    queue.push(...(dependents.get(h.name) ?? []))
  }

  return inferred
}

/** Seed a file's module `signal` / `computed` bindings into `ctx`, typed by their value. */
function seedModuleReactive(ctx: InferenceCtx, moduleDecls: readonly ModuleDeclIR[], moduleConsts: Map<string, TypeIR>): void {
  for (const md of moduleDecls) {
    if (md.reactive === undefined) continue
    const t = md.type.kind !== 'unknown' ? md.type : (moduleConsts.get(md.name) ?? md.type)
    if (t.kind === 'unknown') continue
    ;(md.reactive.kind === 'signal' ? ctx.signals : ctx.computeds).set(md.name, t)
  }
}

/** The names of `names` that `body` calls, other than `self`. */
function helperCallees(body: readonly StatementIR[], names: ReadonlySet<string>, self: string): Set<string> {
  const out = new Set<string>()
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) visit(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as { kind?: string; callee?: { kind?: string; name?: string } }
    const name = node.kind === 'call' && node.callee?.kind === 'identifier' ? node.callee.name : undefined
    if (name !== undefined && name !== self && names.has(name)) out.add(name)
    for (const v of Object.values(n)) visit(v)
  }
  visit(body)

  return out
}

/**
 * Shape-A follow-up (B): infer the return type of any collected helper function
 * that was declared WITHOUT an explicit `: T` annotation (`returnType: unknown`),
 * so it can be emitted natively — dropping the v1 annotation requirement.
 *
 * Uses `inferReturnType` (the same util `emitSwiftFunction` / `emitKotlinFunction`
 * already use for un-annotated function signatures) against a ctx carrying the
 * module's declared struct field types (a helper param/return can reference a
 * `type X = { … }`). Seeds the helper's params as locals, walks the body for the
 * first `return`, infers that expr's type, and SETS `h.returnType` — so BOTH the
 * emit signature AND the call-site `helperReturns` registry (built from
 * `helperFns[].returnType`) get the real type.
 *
 * A body whose type still can't be determined (a void body, a destructured-param
 * member read `inferReturnType` can't resolve, an exotic shape) keeps a NAMED
 * warning and is DROPPED from `helperFns` — never a signature-less broken `func`,
 * so this can only ever ADD coverage, never regress. Mutates `helperFns` in place
 * (splices the un-inferable ones); iterates in reverse so the splice is safe.
 */
/** Is `e` the literal `null` or `undefined`? */
function isNilValue(e: ExprIR): boolean {
  const x = unparenExpr(e)
  if (x.kind === 'literal') return x.value === null
  return x.kind === 'identifier' && x.name === 'undefined'
}

/**
 * The nils THIS function (not a nested arrow) can return, when every `return <value>` returns the literal `null` /
 * `undefined`: each literal's own kind, plus `undefined` for a bare `return` and for a body that can end without one.
 * Undefined when some return gives a value (or none does).
 */
function nilReturnKinds(body: StatementIR[]): ReadonlySet<'null' | 'undefined'> | undefined {
  const returns: Extract<StatementIR, { kind: 'return' }>[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (node === null || typeof node !== 'object') return
    const n = node as { kind?: string }
    if (n.kind === 'arrow') return
    if (n.kind === 'return') returns.push(node as Extract<StatementIR, { kind: 'return' }>)
    for (const v of Object.values(node)) walk(v)
  }
  walk(body)
  const valued = returns.filter((r) => r.expr !== undefined)
  if (valued.length === 0 || !valued.every((r) => isNilValue(r.expr!))) return undefined
  const kinds = new Set<'null' | 'undefined'>(valued.map((r) => nilLiteralKind(r.expr!)))
  if (valued.length < returns.length || !alwaysReturns(body)) kinds.add('undefined')

  return kinds
}

/**
 * A nil-only helper's body as its native function needs it: every bare `return` returns `undefined`, and so does a
 * path that falls off the end (natively a function with a result must return one on every path).
 */
function returnNilOnEveryPath(body: StatementIR[]): void {
  const undef = (): ExprIR => ({ kind: 'literal', value: null, undefined: true })
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (node === null || typeof node !== 'object') return
    const n = node as { kind?: string; expr?: unknown }
    if (n.kind === 'arrow') return
    if (n.kind === 'return' && n.expr === undefined) n.expr = undef()
    for (const v of Object.values(node)) walk(v)
  }
  walk(body)
  if (!alwaysReturns(body)) body.push({ kind: 'return', expr: undef() })
}

/** The kind of a `null` / `undefined` literal (see {@link isNilValue}). */
function nilLiteralKind(e: ExprIR): 'null' | 'undefined' {
  const x = unparenExpr(e)
  return x.kind === 'literal' && x.value === null && x.undefined !== true ? 'null' : 'undefined'
}

/** The functions of a file whose result is not written, but read off their body. */
const inferredReturns = new WeakSet<Extract<DeclIR, { kind: 'function' }>>()

function refineHelperReturns(
  helperFns: Extract<DeclIR, { kind: 'function' }>[],
  structs: StructIR[],
  warnings: string[],
  moduleConsts: Map<string, TypeIR>,
  moduleDecls: readonly ModuleDeclIR[],
): void {
  if (helperFns.length === 0) return
  // Structs available so a typed-struct param / return resolves; no
  // signals/computeds (a pure helper reads only its own params and the file's
  // top-level bindings — `x * RATE` must see RATE, or it types Int and the
  // emitted signature rejects its own Double body).
  // Every helper whose return is already known (annotated, or inferred in an earlier round) types the calls to it,
  // so `function total() { return base() + 1 }` types through `base()`. Without it, a helper returning a call to
  // another un-annotated helper was dropped (#5044 made that the common case: a zero-parameter helper is a helper
  // now, and is usually called by another). Rounds run until nothing new is inferred; what stays unknown then is
  // genuinely un-inferable (or a cycle) and is warned below.
  // Every value it returns is `null` / `undefined` (#5152: `function maybe(n) { if (n > 1) return null; return
  // undefined }`): its result is always absent. It returns an optional of no value (`Never?` / `Nothing?`), typed
  // with the nils its returns can give, so every read lowers as an absent value does (and a read that depends on
  // which nil is refused by name when both can occur, #5310). Typed BEFORE the rounds, so a helper that returns its
  // call (`function g() { return maybe(1) }`) types through it.
  for (const h of helperFns) {
    const nils = h.returnType.kind === 'unknown' ? nilReturnKinds(h.body) : undefined
    if (nils === undefined) continue
    h.returnType = { kind: 'union', branches: [...nils].map((kind): TypeIR => ({ kind })) }
    markNilOnlyHelperType(h.returnType, h.name)
    returnNilOnEveryPath(h.body)
  }
  const inferredInRound = inferHelperReturnsToFixedPoint(helperFns, structs, moduleConsts, moduleDecls)
  for (let i = helperFns.length - 1; i >= 0; i--) {
    const h = helperFns[i]!
    // Infer from the body when the return is UNKNOWN (no annotation), OR when
    // it's `number` — a `: number` annotation maps to `Int`, but a FRACTIONAL
    // body (`x * 1.5`, `x / 2`, `Math.sqrt`) actually returns `Double`, so the
    // Int annotation is wrong. Re-inferring a number-typed return refines it
    // Int↔Double from the body so the emitted signature matches the (now
    // Int×Double-coerced) body. A non-number annotation (string/boolean/struct)
    // is unambiguous → kept as-is.
    if (h.returnType.kind !== 'unknown' && h.returnType.kind !== 'number') continue
    // A body with no `return <value>` is a VOID helper: an `unknown` return already emits as a plain `func` / `fun`
    // with no result type, which is exactly right. There is nothing to infer, and failing to infer it must not drop it.
    if (h.returnType.kind === 'unknown' && !bodyReturnsValue(h.body)) continue
    const inferred = inferredInRound.get(h) ?? { kind: 'unknown' }
    if (inferred.kind === 'unknown') {
      if (h.returnType.kind === 'number') continue // keep the `number` annotation
      warnings.push(
        `${h.name} is a top-level helper function whose return type couldn't be inferred from its body — add an explicit return-type annotation (e.g. \`function ${h.name}(…): number\`), or inline the logic into the component. Skipped rather than mis-emitted.`,
      )
      helperFns.splice(i, 1)
    } else {
      if (h.returnType.kind === 'unknown') inferredReturns.add(h)
      h.returnType = inferred
    }
  }

}

/** Parse the function's first parameter as Pyreon props (object type or interface). */
function parseProps(
  params: AnyNode[] | undefined,
  ctx: ParseCtx,
): { props: import('./types').PropIR[]; propsParamName: string | undefined } {
  if (!params || params.length === 0) return { props: [], propsParamName: undefined }
  const firstParam = params[0]
  // Destructured-props shape: `function Row({ label, count }: { label:
  // string; count: number })` — the dominant real-component signature.
  // The destructured keys ARE the prop names; the body references them BARE
  // (`label`, not `props.label`), and the emit already creates one struct
  // field (Swift) / param (Compose) per prop — so a bare `label` reference
  // resolves to the field/param with NO rewrite. We just enumerate the props
  // from the type annotation; propsParamName stays undefined (nothing to
  // strip). Only the simple no-rename shape maps cleanly — a rename
  // (`{ label: lbl }`) would need aliasing → bail to the empty/unsupported
  // path (warns elsewhere), never half-binding.
  if (firstParam?.type === 'ObjectPattern') {
    const annot = firstParam.typeAnnotation?.typeAnnotation as AnyNode | undefined
    if (!annot) return { props: [], propsParamName: undefined }
    const t = resolvePropsObjectType(parseTypeAnnotation(annot, ctx), ctx)
    if (t.kind !== 'object') return { props: [], propsParamName: undefined }
    const properties = (firstParam.properties as AnyNode[] | undefined) ?? []
    const allSimpleNoRename =
      properties.length > 0 &&
      properties.every(
        (p) =>
          p?.type === 'Property' &&
          p.value?.type === 'Identifier' &&
          staticPropKey(p) === (p.value.name as string),
      )
    if (!allSimpleNoRename) return { props: [], propsParamName: undefined }

    return {
      props: t.fields.map((f) => ({ name: f.name, type: f.type })),
      propsParamName: undefined,
    }
  }
  // Identifier-with-annotation shape: `(props: { … })` — the annotation
  // is on `firstParam.typeAnnotation.typeAnnotation`.
  if (firstParam?.type !== 'Identifier') return { props: [], propsParamName: undefined }
  const paramName = firstParam.name as string
  const annotation = firstParam.typeAnnotation?.typeAnnotation as AnyNode | undefined
  if (!annotation) return { props: [], propsParamName: paramName }

  const objType = resolvePropsObjectType(parseTypeAnnotation(annotation, ctx), ctx)
  if (objType.kind !== 'object') {
    // Non-object type (a `props: string` edge case — the unresolvable
    // typeRef already warned inside resolvePropsObjectType). Track the
    // binding name so member rewrites still structurally work; props
    // list stays empty.
    return { props: [], propsParamName: paramName }
  }

  return {
    props: objType.fields.map((f) => ({ name: f.name, type: f.type })),
    propsParamName: paramName,
  }
}

/**
 * Resolve a NAMED props annotation (`props: CardProps`) to its
 * locally-declared object type via the `collectObjectTypeAliases`
 * pre-pass registry. An UNRESOLVABLE generic-free typeRef (an IMPORTED
 * type, an interface) warns LOUDLY: with empty props the emitted
 * component declares NO stored properties / parameters while its body
 * references them bare and call sites pass args — uncompilable on BOTH
 * targets, previously with no warning (the pre-fix behavior for every
 * named props type, the dominant real-world component shape). Any other
 * TypeIR passes through unchanged.
 */
/** Type names that are REAL primitive types on both native targets. */
const NATIVE_PRIMITIVE_TYPE_NAMES = new Set(['Double', 'Float', 'Int', 'Bool', 'String'])

function resolvePropsObjectType(t: TypeIR, ctx: ParseCtx): TypeIR {
  if (t.kind === 'typeRef') {
    const local = ctx.objectTypeAliases.get(t.name)
    if (local !== undefined) return local
  }
  // A library's imported props types (`NodeComponentProps<D>`) have a closed structural contract the
  // owning plugin resolves, instead of emitting a zero-prop component whose body references unbound fields.
  if (t.kind === 'typeRef') {
    const resolved = findPropsTypeResolver(t.name)?.resolve(
      { name: t.name, args: t.args },
      {
        liftedStruct: (inline) =>
          inline.kind === 'object'
            ? ctx.liftedPropsStructs.get(liftedStructKey(inline))
            : undefined,
      },
    )
    if (resolved !== undefined) return resolved
  }
  if (t.kind === 'typeRef' && t.args.length === 0) {
    if (NATIVE_PRIMITIVE_TYPE_NAMES.has(t.name) || activeRegistries().runtimeTypes.has(t.name))
      return t
    // A locally-declared string-literal union lowers to a native enum, so a
    // parameter typed with it emits verbatim and compiles — the same reason
    // the native primitives above are exempt. Warning on it told the author to
    // fix working code, and the suggested remedy (declare an object shape) is
    // wrong for an enum.
    if (ctx.enumTypeNames.has(t.name)) return t
    // A typeRef named after a native primitive emits VERBATIM as that native
    // type — `type Double = number` is the documented cross-target alias
    // (tsc resolves the alias, PMTC reads the NAME). Warning here tells the
    // author to fix working code, five times per file on a generated runtime engine.
    ctx.warnings.push(
      `Component props type \`${t.name}\` can't be resolved — PMTC only resolves an object-shape \`type ${t.name} = { … }\` or \`interface ${t.name} { … }\` declared in the SAME file (imports aren't followed, and neither are generic / \`extends\` interfaces). The emitted component would reference undeclared properties and fail the native build. Declare it locally or inline the annotation (\`props: { … }\`).`,
    )
  }

  return t
}

/**
 * Round-3 audit fix: warn when a component declares a `props` parameter
 * without a type annotation. The parser captures `propsParamName` so
 * `props.X` member rewrites STRUCTURALLY work, but with no fields
 * extracted from the (missing) annotation the rewriter silently drops
 * everything — `props.title` references compile to unbound identifiers
 * on the native side.
 *
 * Fires only when:
 *   - the first param IS named `props` (or any identifier) — the
 *     conventional component shape; destructured params would already
 *     bail earlier and need a different fix
 *   - there's NO type annotation on the parameter
 *   - the parser captured the parameter name (so the omission isn't an
 *     unrelated bail like "no params")
 *   - the body actually references `<paramName>.X` somewhere reachable
 *     (closure / event handler / JSX expression — all count). A
 *     component with NO `props.X` reference at all is the legitimate
 *     no-props shape; warning there would be a false positive.
 *
 * Body scan: stack-based walker (no recursion) iterating every node's
 * own properties for any `MemberExpression` whose `object` is an
 * `Identifier` matching the param. TS type-only layers (`as any`,
 * `satisfies T`, `!`, parens) wrap the props identifier but their
 * inner `MemberExpression.object` still resolves to the same
 * Identifier — the walker hits them transparently because it descends
 * into every child property. A literal `(props as any).whatever`
 * therefore DOES fire (the silent-drop problem is identical when the
 * field name can't be enumerated against an annotation).
 */
function warnIfUntypedPropsParam(
  componentName: string,
  params: AnyNode[] | undefined,
  propsParamName: string | undefined,
  body: AnyNode[] | undefined,
  ctx: ParseCtx,
): void {
  if (!params || params.length === 0 || !propsParamName) return
  const firstParam = params[0]
  if (firstParam?.type !== 'Identifier') return
  // Annotated → handled by parseProps. Only the no-annotation shape is
  // the silent-drop case we warn about here.
  if (firstParam.typeAnnotation) return
  // Body never references `<propsParamName>.X` → legitimate no-props
  // shape, suppress the warning.
  if (!body || !bodyReferencesPropsParam(body, propsParamName)) return
  ctx.warnings.push(
    `Component ${componentName} has an untyped \`${propsParamName}\` parameter — type-annotate it (e.g. \`function ${componentName}(${propsParamName}: { title: string })\`) so PMTC can rewrite \`${propsParamName}.X\` references. Without the annotation, the parser cannot enumerate fields and member accesses silently drop.`,
  )
}

/**
 * Stack-based walker over a function body. Returns true if any
 * `MemberExpression` exists whose `object` (after unwrapping TS
 * type-only layers + parens) is an `Identifier` with name === paramName.
 * Descends into every child property regardless of node type —
 * closures, JSX expressions, conditionals all count as "reachable" by
 * design: the rewriter would emit unbound references for `props.X`
 * inside any of them. No new dep; uses a worklist to avoid recursion.
 *
 * Unwrap shapes recognised at the MemberExpression's object slot:
 *   - `ParenthesizedExpression` (`(props).x`)
 *   - `TSAsExpression`          (`(props as any).x` — common escape hatch)
 *   - `TSSatisfiesExpression`   (`(props satisfies X).x`)
 *   - `TSNonNullExpression`     (`props!.x`)
 *   - `TSTypeAssertion`         (`(<any>props).x` — legacy form)
 * Each layer carries its inner expression on `.expression`. Composes:
 * `((props as any) satisfies Y).x` reaches the bare `Identifier`.
 */
function bodyReferencesPropsParam(body: AnyNode[], paramName: string): boolean {
  const worklist: AnyNode[] = [...body]
  while (worklist.length > 0) {
    const node = worklist.pop()
    if (!node || typeof node !== 'object') continue
    if (node.type === 'MemberExpression') {
      const root = unwrapTypeLayers(node.object)
      if (root?.type === 'Identifier' && root.name === paramName) {
        return true
      }
    }
    // Push every child node value onto the worklist. AST nodes carry
    // their children in own enumerable properties — arrays of nodes
    // (e.g. `body`, `arguments`, `params`) AND single-node properties
    // (e.g. `object`, `argument`, `expression`). Primitive values
    // (strings, numbers, booleans) are skipped by the typeof guard at
    // the top of the loop.
    for (const key in node) {
      // Skip the `type` discriminator + oxc's position fields — none
      // carry child AST nodes, and skipping them saves work.
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc' || key === 'range') {
        continue
      }
      const value = node[key]
      if (Array.isArray(value)) {
        for (const item of value) worklist.push(item)
      } else if (value && typeof value === 'object') {
        worklist.push(value)
      }
    }
  }

  return false
}

/** The facade a plugin's `CallRecognizer` reads the call through; each member delegates to parser state. */
function parseContextFor(declName: string, call: AnyNode, ctx: ParseCtx): ParseContext {
  const reported = ctx.warnings.length
  const facade: ParseContext = {
    declName,
    initialType: (expression) => inferTypeFromInitial(expression),
    stringLiteralArg(index) {
      const arg = (call.arguments as AnyNode[] | undefined)?.[index]
      return (arg?.type === 'Literal' || arg?.type === 'StringLiteral') &&
        typeof arg.value === 'string'
        ? arg.value
        : undefined
    },
    warn: (message) => {
      ctx.warnings.push(`Declaration ${declName}: ${message}`)
    },
    report: (message) => {
      ctx.warnings.push(message)
    },
    fail: (message) => {
      throw new DeferredRefusal(message, ctx.warnings.slice(reported))
    },
    args: ((call.arguments as AnyNode[] | undefined) ?? []) as readonly AstNode[],
    typeArg: () => parseGenericTypeArg(call, ctx),
    expr: (node) => recordingLosses(ctx, () => parseExpr(node as AnyNode, ctx)),
    resolveStatic: (input) => {
      let expr = input as AnyNode | undefined
      const seen = new Set<string>()
      while (expr?.type === 'Identifier' && !seen.has(expr.name as string)) {
        const bindingName = expr.name as string
        seen.add(bindingName)
        const resolved =
          ctx.staticExprs?.get(bindingName) ?? ctx.moduleStaticExprs?.get(bindingName)
        if (!resolved) break
        expr = resolved
      }

      return expr as AstNode | undefined
    },
    constantValue: (node) =>
      constantValue(node, {
        component: ctx.staticExprs,
        file: ctx.moduleStaticExprs,
        ownNames: () => new Set([...(ctx.programAst === undefined ? [] : declarationsAround(ctx.programAst, call).keys()), ...(ctx.propNames ?? [])]),
        refuse: (name) =>
          facade.fail(
            `${String(call.callee?.name)}()${declName === '' ? '' : ` \`${declName}\``}: a constant of the file that it uses reads \`${name}\`, and this component has a \`${name}\` as well, which iOS and Android would read instead. Give one of them another name.`,
          ),
      }) as AstNode | undefined,
    unwrap: (node) => unwrapTypeLayers(node as AnyNode | undefined) as AstNode | undefined,
    propKey: (prop) => staticPropKey(prop as AnyNode | undefined),
    hasDynamicKey: (prop) => hasDynamicKey(prop as AnyNode | undefined),
    dynamicKeyText: (prop) => dynamicKeyText(prop as AnyNode, ctx),
    warnDynamicKey: (prop, where) => warnDynamicKey(prop as AnyNode, where, ctx),
    staticString: (node) => staticStringArg(node as AnyNode | null | undefined, ctx),
    statements: (block) => recordingLosses(ctx, () => parseStatementBlock(block as AnyNode, ctx)),
    functionDeclaration: (name, node) => tryFunctionDecl(name, node as AnyNode, ctx),
    typeArgOf: (other) => parseGenericTypeArg(other as AnyNode, ctx),
    fileState: <T>(key: string, init: () => T): T => {
      if (!ctx.pluginState.has(key)) ctx.pluginState.set(key, init())
      return ctx.pluginState.get(key) as T
    },
    // A request binding is looked up through the component's scope first (`requestBindingName`).
    requests: {
      has: (requestName) => {
        const name = requestBindingName(requestName, ctx, call)
        return name !== undefined && requestSourceFor(name, facade) !== undefined
      },
      resolve: (requestName, arg, options) => {
        const name = requestBindingName(requestName, ctx, call)
        const source = name === undefined ? undefined : requestSourceFor(name, facade)
        return name === undefined || source === undefined ? null : source.resolve(name, arg, options, facade)
      },
      identity: (requestName) => {
        const name = requestBindingName(requestName, ctx, call)
        const source = name === undefined ? undefined : requestSourceFor(name, facade)
        return name === undefined || source?.identity === undefined ? null : source.identity(name, facade)
      },
    },
    recordDecode: (type, response) => {
      ctx.responseDecodes.push({ type, response })
    },
  }

  return facade
}

/** The facade a plugin's module-level recognizers read the parser through. */
function moduleParseContextFor(ctx: ParseCtx, owner: string, site?: AstNode): ModuleParseContext {
  const reported = ctx.warnings.length

  return {
    source: ctx.source,
    theme: ctx.theme,
    binding: (name) => ctx.moduleBindings.get(name),
    report: (message) => {
      ctx.warnings.push(message)
    },
    fail: (message) => {
      throw new DeferredRefusal(message, ctx.warnings.slice(reported))
    },
    fileState: <T>(key: string, init: () => T): T => {
      if (!ctx.pluginState.has(key)) ctx.pluginState.set(key, init())
      return ctx.pluginState.get(key) as T
    },
    staticString: (node) => staticStringArg(node as AnyNode | null | undefined, ctx),
    expr: (node) => recordingLosses(ctx, () => parseExpr(node as AnyNode, ctx)),
    functionDeclaration: (name, node) => {
      if (
        node.type !== 'ArrowFunctionExpression' &&
        node.type !== 'FunctionExpression' &&
        node.type !== 'FunctionDeclaration'
      ) {
        throw new Error(
          `[Pyreon] functionDeclaration requires a function node; received ${node.type}.`,
        )
      }

      return tryFunctionDecl(name, node as AnyNode, ctx)
    },
    initialType: (initial) => inferTypeFromInitial(initial),
    warnDynamicKey: (prop, where) => warnDynamicKey(prop as AnyNode, where, ctx),
    typeArgs: (node) =>
      (
        ((node as AnyNode).typeArguments?.params ??
          (node as AnyNode).typeParameters?.params ??
          []) as AnyNode[]
      ).map((t) => parseTypeAnnotation(t, ctx)),
    loc: (node) => locOf(node as AnyNode, ctx),
    unsupported: (node, what, hint) => {
      unsupportedExpr(ctx, node as AnyNode, what, hint)
      return null
    },
    addItem: (spec: ExtItemSpec) => {
      ctx.lateModuleItems.push(stampModuleItem(activeRegistries().items, owner, spec))
    },
    // A request source reads its facts through a ParseContext; an expression-position call has no declaration, so
    // the facade it gets carries an empty `declName` (a source reports through `report`, never `warn`).
    requests: {
      // The call being recognized, when there is one: a lookup reads the request name as bound THERE.
      has: (requestName) => parseContextFor('', (site as AnyNode | undefined) ?? { arguments: [] }, ctx).requests.has(requestName),
      resolve: (requestName, arg, options) =>
        parseContextFor('', (site as AnyNode | undefined) ?? { arguments: [] }, ctx).requests.resolve(requestName, arg, options),
      identity: (requestName) => parseContextFor('', (site as AnyNode | undefined) ?? { arguments: [] }, ctx).requests.identity(requestName),
    },
    recordDecode: (type, response) => {
      ctx.responseDecodes.push({ type, response })
    },
  }
}

/** Run a plugin hook, naming the plugin when it throws (a plugin failure must not read as a parser bug). */
/**
 * A compile that must stop with a message for the author (`ParseContext.fail`, a declined declaration still read): not a
 * plugin crash, so `runPluginHook` passes it through as written.
 */
class NativeCompileError extends Error {}

/**
 * `ParseContext.fail` / `ModuleParseContext.fail`: the call cannot lower. Caught where an expression-position call is
 * recognized (`recognizeOrRefuse`), which records it as a `Refusal` and leaves a placeholder the emit for a target
 * raises only if it reaches it; anywhere else it stops the compile as written.
 */
class DeferredRefusal extends NativeCompileError {
  constructor(
    readonly refusal: string,
    readonly reasons: readonly string[],
  ) {
    super(compileError(refusal, reasons).message)
  }
}

/**
 * The placeholder for a call that cannot lower (`DeferredRefusal`): an identifier nothing declares, recorded as a
 * refusal so `raiseReachedRefusals` fails the compile for a target whose emit reads it. Unreached (inside `<Web>`, the
 * other platform's escape hatch, or a helper nothing calls), it is never emitted, and its reasons stay warnings.
 */
function refusedCall(refusal: DeferredRefusal, ctx: ParseCtx): ExprIR {
  const name = `__pyreonRefused${ctx.refusals.length}`
  ctx.refusals.push({ names: [name], message: refusal.refusal, reasons: refusal.reasons })

  return madeIdentifier(name)
}

/** Run an expression-position recognizer, turning its `fail` into a recorded refusal (`refusedCall`). */
function recognizeOrRefuse(run: () => ExprIR | undefined, ctx: ParseCtx): ExprIR | undefined {
  try {
    return run()
  } catch (cause) {
    if (cause instanceof DeferredRefusal) return refusedCall(cause, ctx)
    throw cause
  }
}

/** `message`, then each reason a hook reported before it gave up. */
export function compileError(message: string, reasons: readonly string[]): NativeCompileError {
  return new NativeCompileError(`[Pyreon] ${message}${reasons.map((r) => `\n  - ${r}`).join('')}`)
}

function runPluginHook<T>(owner: string, hook: string, run: () => T): T {
  try {
    return run()
  } catch (cause) {
    if (cause instanceof NativeCompileError) throw cause
    throw new Error(
      `[Pyreon] Native compiler plugin "${owner}" failed in ${hook}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    )
  }
}

/** The file-scope item a plugin's `topLevel` recognizer claims `node` as, or `undefined`. */
function tryPluginTopLevel(node: AnyNode, ctx: ParseCtx): ExtModuleItem | undefined {
  const registry = activeRegistries().items
  for (const { owner, recognize } of registry.topLevel) {
    const spec = runPluginHook(owner, 'topLevel', () =>
      recognize(node as AstNode, moduleParseContextFor(ctx, owner, node as AstNode)),
    )
    if (spec === undefined) continue
    if (spec.noValue !== undefined) ctx.refusals.push({ names: [spec.name], message: `\`${spec.name}\` is read here, and nothing declares it natively:`, reasons: [spec.noValue] })

    return stampModuleItem(registry, owner, spec)
  }

  return undefined
}

/**
 * `<receiver>.<method>(…)` claimed by a plugin's `methodCalls` recognizer: the open `ext-expr` node, or the
 * empty literal every unsupported expression becomes (`null` verdict), or `undefined` when nobody claims it.
 */
function tryPluginMethodCall(node: AnyNode, ctx: ParseCtx): ExprIR | undefined {
  const registry = activeRegistries().items
  if (registry.methodCalls.size === 0 && registry.anyMethodCalls.length === 0) return undefined
  const callee = node.callee as AnyNode | undefined
  if (callee?.type !== 'MemberExpression' || callee.computed) return undefined
  if (callee.property?.type !== 'Identifier') return undefined
  const method = callee.property.name as string
  const keyed = registry.methodCalls.get(method)
  const recognizers =
    keyed === undefined ? registry.anyMethodCalls : [...keyed, ...registry.anyMethodCalls]
  if (recognizers.length === 0) return undefined
  const site: MethodCallSite = {
    node: node as AstNode,
    receiver: callee.object as AstNode,
    method,
    args: ((node.arguments as AnyNode[] | undefined) ?? []) as readonly AstNode[],
  }
  for (const { owner, recognize } of recognizers) {
    const lowered = recognizeOrRefuse(() => {
      const verdict = runPluginHook(owner, `methodCalls.${method}`, () => recognize(site, moduleParseContextFor(ctx, owner, site.node)))
      if (verdict === undefined) return undefined

      return verdict === null ? { kind: 'literal', value: '' } : stampExtExpr(registry, owner, verdict)
    }, ctx)
    if (lowered !== undefined) return lowered
  }

  return undefined
}

/**
 * A call (or `new` construction) a plugin's `callExprs` recognizer claims by its callee (the names its `scanModule` recorded): the open
 * `ext-expr` node, the empty literal every unsupported expression becomes (`null` verdict), or `undefined`.
 */
function tryPluginCallExpr(node: AnyNode, ctx: ParseCtx): ExprIR | undefined {
  const registry = activeRegistries().items
  if (registry.callExprs.length === 0) return undefined
  const site: CallExprSite = {
    node: node as AstNode,
    callee: node.callee as AstNode,
    args: ((node.arguments as AnyNode[] | undefined) ?? []) as readonly AstNode[],
    ...(node.type === 'NewExpression' ? { construct: true } : {}),
  }
  for (const { owner, recognize } of registry.callExprs) {
    const lowered = recognizeOrRefuse(() => {
      const verdict = runPluginHook(owner, 'callExprs', () => recognize(site, moduleParseContextFor(ctx, owner, site.node)))
      if (verdict === undefined) return undefined

      return verdict === null ? { kind: 'literal', value: '' } : stampExtExpr(registry, owner, verdict)
    }, ctx)
    if (lowered !== undefined) return lowered
  }

  return undefined
}

/** Run every plugin's `finishModule` over the finished item list. */
function runModuleFinishers(items: ExtModuleItem[], ctx: ParseCtx): void {
  for (const { owner, finish } of activeRegistries().items.finishers) {
    runPluginHook(owner, 'finishModule', () =>
      finish({
        items,
        report: (message) => {
          ctx.warnings.push(message)
        },
        fileState: <T>(key: string, init: () => T): T => {
          if (!ctx.pluginState.has(key)) ctx.pluginState.set(key, init())
          return ctx.pluginState.get(key) as T
        },
      }),
    )
  }
}

/** The first registered request source that resolves `name`, or `undefined`. */
/**
 * The module-scope binding a request call names, read through the component's scope: `const listItems = other` makes
 * `listItems.query()` a call of `other`, and any other local binding of the name (`const listItems = { … }`, a parameter,
 * a `let`) hides the module-scope or imported one, so the call is not a request of it (`undefined`). Request sources
 * record module-scope bindings only.
 */
function requestBindingName(name: string, ctx: ParseCtx, site?: AnyNode): string | undefined {
  // A binding of the name in a scope NESTED in the function (a callback's parameter, a block's `const`) that a
  // reference inside the call being lowered resolves to is not the module's endpoint — nor, when the call also names
  // the module one, is it known which one is meant: either way no request is lowered from the module binding.
  const [start, end] = [site?.start, site?.end]
  if (typeof start === 'number' && typeof end === 'number' && ctx.programAst !== undefined) {
    const cache = (ctx.requestReferences ??= new Map())
    let refs = cache.get(name)
    if (refs === undefined) cache.set(name, (refs = referencesOf(ctx.programAst, name)))
    if (refs.some((r) => r.level === 'nested' && r.start >= start && r.start < end)) return undefined
  }
  let current = name
  const seen = new Set<string>()
  for (;;) {
    if (seen.has(current)) return undefined
    seen.add(current)
    const local = ctx.staticExprs?.get(current)
    if (local === undefined) return ctx.scopeShadows?.has(current) === true ? undefined : current
    if (local.type !== 'Identifier') return undefined
    current = local.name as string
  }
}

/** The request an identifier READ names (through scope and component aliases), or `undefined`. */
function requestValueName(node: AnyNode, ctx: ParseCtx): string | undefined {
  if (activeRegistries().scan.sources.length === 0) return undefined
  const name = requestBindingName(node.name as string, ctx, node)

  return name !== undefined && requestSourceFor(name, parseContextFor('', node, ctx)) !== undefined ? (node.name as string) : undefined
}

/** `const x = <request>` (an alias of an endpoint, followed through other aliases): declares nothing natively. */
function isRequestAlias(declarator: AnyNode, ctx: ParseCtx): boolean {
  const init = unwrapTypeLayers(declarator.init as AnyNode) as AnyNode | undefined
  if (init?.type !== 'Identifier' || activeRegistries().scan.sources.length === 0) return false
  const name = requestBindingName(declarator.id.name as string, ctx, init)

  return name !== undefined && requestSourceFor(name, parseContextFor('', init, ctx)) !== undefined
}

function requestSourceFor(name: string, facade: ParseContext) {
  for (const { source } of activeRegistries().scan.sources) {
    if (source.has(name, facade)) return source
  }

  return undefined
}

/**
 * Run every plugin's `scanModule` over the program's top level, in plugin order. A scan that
 * throws names its plugin: the pre-pass runs before any declaration, so an unlabelled failure
 * would read as a parser bug.
 */
function runModuleScanners(program: AnyNode, source: string, ctx: ParseCtx): void {
  const { scanners } = activeRegistries().scan
  if (scanners.length === 0) return
  const body = (program.body as AnyNode[] | undefined) ?? []
  const constants = new Map<string, { module: string; name: string; value: string | undefined }>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration') continue
    const module = node.source?.value as string | undefined
    if (module === undefined) continue
    const resolve = activeRegistries().scan.constants.get(module)
    if (resolve === undefined) continue
    for (const spec of (node.specifiers as AnyNode[] | undefined) ?? []) {
      if (spec.type !== 'ImportSpecifier') continue
      const name = spec.imported?.name ?? spec.imported?.value
      if (typeof name === 'string' && typeof spec.local?.name === 'string')
        constants.set(spec.local.name as string, { module, name, value: resolve(name) })
    }
  }
  let bindings: ModuleScan['importedBindings'] | undefined
  const scan: ModuleScan = {
    program: program as AstNode,
    constant: (node) =>
      node.type === 'Identifier' ? constants.get(node.name as string) : undefined,
    body: body as readonly AstNode[],
    source,
    isImportedReference: (node, module, imported) => {
      const binding = parsedBinding(node)
      const asked = declaredExport(module, imported)

      return binding?.kind === 'package' && binding.module === asked.module && binding.name === asked.name
    },
    staticString: (node) => staticStringArg(node as AnyNode | null | undefined, ctx),
    fileState: <T>(key: string, init: () => T): T => {
      if (!ctx.pluginState.has(key)) ctx.pluginState.set(key, init())
      return ctx.pluginState.get(key) as T
    },
    skipTopLevel: (skip) => {
      ctx.skipTopLevel.push(skip as (node: AnyNode) => boolean)
    },
    lowered: (module, name) => {
      ctx.loweredImports.add(`${module}#${name}`)
    },
    identifier: (name) => boundIdentifier(name, ctx.names.named(name)),
    aliasFactory: (name, alias, destructureDiagnostic) => {
      if (
        !alias ||
        typeof alias !== 'object' ||
        typeof alias.kind !== 'string' ||
        !isJson(alias, new Set())
      )
        throw new Error(`[Pyreon] Alias factory ${name} must use cloneable expression IR`)
      if (ctx.aliasFactories.has(name))
        throw new Error(`[Pyreon] Alias factory ${name} is already registered`)
      ctx.aliasFactories.set(name, { alias: cloneIr(alias), destructureDiagnostic })
    },
    report: (message) => {
      ctx.warnings.push(message)
    },
    importedItems: ctx.importedItems,
    get importedBindings() {
      return (bindings ??= importedBindings(program, ctx.filename, ctx.resolution))
    },
  }
  for (const { owner, scan: run } of scanners) {
    try {
      run(scan)
    } catch (cause) {
      throw new Error(
        `[Pyreon] Native compiler ${owner} failed in scanModule: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      )
    }
  }
}

/** Try to extract a signal / computed / function declaration from a `const x = …`. */
/**
 * Whether a function nested in `body` assigns (`=`, `+=`, `++`, …) the `name` that `body` declares: a closure over it. An
 * assignment to a parameter or a local of the function with that name is not one.
 */
function reassignedInClosure(name: string, body: readonly AnyNode[]): boolean {
  let found = false
  const written = new Set<unknown>()
  const collectWritten = (node: { readonly type: string; readonly [key: string]: unknown }): boolean => {
    if (node.type === 'AssignmentExpression') written.add(node.left)
    else if (node.type === 'UpdateExpression') written.add(node.argument)

    return true
  }
  const enter = (node: { readonly type: string }): boolean => {
    if (!isFunctionNode(node)) return !found
    walkFree(node, (free, at) => (found ||= free === name && written.has(at)), collectWritten)

    return false
  }
  for (const statement of body) walkFree(statement, () => {}, enter)

  return found
}

function tryDeclFromVarDeclarator(node: AnyNode, ctx: ParseCtx): DeclIR | null {
  const init = node.init as AnyNode | undefined
  // `createRouter({ … }) as Router` is the router its call creates.
  const cast = unwrapTypeLayers(init)
  if (cast !== init && cast?.type === 'CallExpression' && hasRole(cast.callee, 'router', ctx)) {
    return tryDeclFromVarDeclarator({ ...node, init: cast }, ctx)
  }
  if (
    node.id?.type !== 'Identifier' &&
    init?.type === 'CallExpression' &&
    init.callee?.type === 'Identifier'
  ) {
    const entry = activeRegistries().calls.patternCalls.get(init.callee.name as string)
    if (entry !== undefined) {
      const facade = {
        ...parseContextFor('(destructured)', init, ctx),
        pattern: node.id as AstNode,
      }
      const verdict = entry.recognizer(
        { callee: init.callee.name as string, argCount: init.arguments?.length ?? 0 },
        facade,
      )
      if (verdict === null) return null
      if (verdict !== undefined) {
        const decl = declFromSpec(entry.owner, `__pyreonPattern${node.start ?? 0}`, verdict, init, ctx)
        const names = new Set<string>()
        bindingNames(node.id, names)
        if (decl !== null) recordPatternNames(decl, [...names])

        return decl
      }
    }
  }
  const factory =
    init?.type === 'CallExpression' && init.callee?.type === 'Identifier'
      ? ctx.aliasFactories.get(init.callee.name as string)
      : undefined
  if (factory !== undefined) {
    if (node.id?.type === 'Identifier') {
      ctx.pluginAliases.set(node.id.name as string, cloneIr(factory.alias))
      return null
    }
    if (node.id?.type === 'ObjectPattern' && factory.destructureDiagnostic !== undefined) {
      ctx.warnings.push(factory.destructureDiagnostic)
      return null
    }
  }
  // Hook-result destructure LOWERING — the most idiomatic native data gap.
  // `const { data, isPending } = useFetch(url)` lowers to a synthetic
  // single-binding container `const __pyHookN = useFetch(url)` (parsed via
  // the SAME single-binding path, by recursion) + one field alias per
  // destructured key, so each local rewrites to `__pyHookN.<key>` at its use
  // sites (parseExpr's Identifier case, mirroring `pluginAliases`). The emit
  // is BYTE-IDENTICAL to the supported single-binding shape, and the user
  // keeps the call form — accessor fields (`data()`) vs plain (`isPending`) —
  // because the alias is a transparent `container.field` member, not an
  // auto-called read.
  //
  // Faithful + non-regressing by construction: a hook whose single-binding
  // form produces NO container recurses to `null` and FALLS THROUGH to the warn-drop below — so this can
  // only make destructure work where single-binding already works, never
  // worse. Rest elements (`{ data, ...rest }`) and nested patterns
  // (`{ user: { id } }`) also fall through to warn-drop in v1 (no
  // half-lowered binding). `useParams` / `useLoaderData` are NOT in this set:
  // useParams has its own per-key lowering below; useLoaderData destructure
  // stays warn-drop (its read returns an opaque `T` with no field shape to
  // alias).
  const DESTRUCTURE_CONTAINER_HOOKS = new Set([
    // Service descriptors that declare `destructure` (services.ts).
    ...activeRegistries().serviceTables.destructureHooks,
    ...activeRegistries().scan.destructureCalls,
  ])
  if (
    node.id?.type === 'ObjectPattern' &&
    init?.type === 'CallExpression' &&
    typeof init.callee?.name === 'string' &&
    DESTRUCTURE_CONTAINER_HOOKS.has(init.callee.name as string)
  ) {
    const hook = init.callee.name as string
    // Only a FLAT pattern lowers here: every entry `{ key }` or `{ key: local }`.
    // A hook result's fields are mostly signal accessors (`data`, `error`), so
    // a nested pattern (`{ data: { id } }`) would reach into a function — in JS
    // that reads `undefined` and TS rejects it. A rest element bails too; the
    // whole lowering bails so we never half-bind.
    const bindings = destructureBindings(node.id)
    const flat = bindings !== undefined && [...bindings.values()].every((path) => path.length === 1 && 'field' in path[0]!)
    if (bindings !== undefined && flat) {
      // Recurse with an Identifier id to reach the normal hook dispatch
      // (every ObjectPattern block above is skipped for an Identifier id),
      // producing e.g. a `fetch` / `geolocation` / `auth` DeclIR named
      // __pyHookN. No parse-side name registration to duplicate — the
      // container hooks track names at EMIT time off the decl list.
      const synthName = `__pyHook${ctx.hookDestructureCounter}`
      const synthNode = {
        ...node,
        id: { type: 'Identifier', name: synthName },
      } as AnyNode
      const containerDecl = tryDeclFromVarDeclarator(synthNode, ctx)
      if (containerDecl) {
        ctx.hookDestructureCounter += 1
        for (const [local, path] of bindings) ctx.hookFieldAliases.set(local, { object: synthName, path })
        return containerDecl
      }
      // containerDecl null → the hook has no single-binding container
      // Fall through to the warn-drop below.
    }
    ctx.warnings.push(
      `${hook}() destructure form (\`const { … } = ${hook}(...)\`) was not lowered on native — either the hook has no single-binding container, or the pattern is not flat (a rest element, a nested pattern or a default — a hook's fields are mostly signal accessors, which do not destructure). Use the single-binding shape \`const x = ${hook}(...); x.field\` (e.g. \`const q = useFetch(url); q.data()\` / \`q.isPending\`) instead. Tracked as a follow-up.`,
    )

    return null
  }
  // A constructor a plugin claims (`new QueryClient()` from `@pyreon/query`): `CompilerPlugin.calls`
  // recognizers also see `new Name(…)` with `construct` set.
  const constructed = tryPluginConstruct(node, ctx)
  if (constructed) return constructed

  // A plugin reports calls it claims but cannot lower at this declaration position.
  if (init?.type === 'CallExpression') {
    const calleeName = init.callee?.name as string | undefined
    const pkg = calleeName ? activeRegistries().calls.tier2Calls.get(calleeName) : undefined
    if (calleeName && pkg !== undefined) {
      const bindingName =
        node.id?.type === 'Identifier' ? (node.id.name as string) : '(destructured)'
      ctx.warnings.push(
        `${calleeName}() declared (${pkg}, binding: \`${bindingName}\`) — Tier-2 package on native: parser ` +
          `recognition + runtime port not yet shipped. Setup function will not run on iOS/Android; downstream ` +
          `uses of \`${bindingName}\` emit as unresolved references and may fail swiftc/kotlinc validation. ` +
          `Use a per-target adapter (Layer 4: <NativeIOS> / <NativeAndroid>) to provide the same surface natively, ` +
          `or keep this code in a \`<Web>\`-only branch. Tracked in audit Gap 4; see ` +
          `docs/src/content/docs/multiplatform-libraries.md → "Tier 2 — pure-logic packages."`,
      )

      return null
    }
  }
  // General local object destructure — `const { x, y } = <expr>` for any RHS
  // NOT caught by the hook / store / useParams / useLoaderData lowerings
  // above (e.g. `const { x } = o()` over a typed-object signal, or
  // `const { a, b } = props`). Mirrors the hook-destructure approach:
  // synthesize a single-binding container `const __pyDestrN = <expr>`
  // (recurse — reaching the value-const / signal-read path) + alias each key
  // → `__pyDestrN.<key>` (applied in parseExpr's Identifier case). The emit
  // is then identical to the supported single-binding + member-access shape.
  // Non-regressing by construction: a RHS whose single-binding form yields no
  // decl recurses to `null` and FALLS THROUGH to the existing drop below; a
  // rest element / nested pattern bails the whole lowering (allSimple guard)
  // so we never half-bind. (The destructured object's field must resolve to a
  // known struct for `.field` to typecheck — the anonymous-object-type case
  // stays the separate struct-synthesis gap, no worse than the prior drop.)
  if ((node.id?.type === 'ObjectPattern' || node.id?.type === 'ArrayPattern') && init) {
    const bindings = destructureBindings(node.id)
    if (bindings !== undefined) {
      const synthName = `__pyDestr${ctx.hookDestructureCounter}`
      const synthNode = {
        ...node,
        id: { type: 'Identifier', name: synthName },
      } as AnyNode
      const containerDecl = tryDeclFromVarDeclarator(synthNode, ctx)
      if (containerDecl) {
        ctx.hookDestructureCounter += 1
        for (const [local, path] of bindings) ctx.hookFieldAliases.set(local, { object: synthName, path })
        return containerDecl
      }
    }
    // not lowerable → fall through to the LOUD residual warning below
  }
  // (The arm above covers ARRAY patterns too — `const [a, b] = xs()` aliases
  // each element to `__pyDestrN[i]`, the exact IR of the documented
  // explicit-index shape. Before it existed an ArrayPattern fell through to
  // the name-based bail with NO warning, and the body referenced `a`/`b`
  // unbound.)
  // A component-level destructure that did NOT lower above — a non-simple
  // pattern (nested / rest / default / hole), or a RHS whose single-binding
  // container form yields no decl. Without this, the declaration silently
  // vanishes and every later reference to the pattern's locals emits UNBOUND
  // → uncompilable native code with zero diagnostics (the exact class the
  // helper-body walker already warns on). Zero silent drops in the supported
  // vocab: fail loudly, naming the working shapes.
  if ((node.id?.type === 'ObjectPattern' || node.id?.type === 'ArrayPattern') && init) {
    ctx.warnings.push(
      'Component-body destructuring in this shape is not lowered to native — plain names, nested patterns, holes and a trailing array rest lower (`const { a: { b }, c } = …`, `const [x, , z, ...rest] = …`), but not a default value (`= 7`), an object rest (`...others`) or a computed key. Bind explicitly instead (`const a = o().a` / `const first = xs()[0]`); the declaration was skipped and its names would otherwise emit unbound.',
    )

    return null
  }
  const name = node.id?.name as string | undefined
  if (!name || !init) return null

  // Arrow-function declaration — `const fn = (params) => { ... }` —
  // becomes a `function` DeclIR. Parser-A from the TodoMVC walkthrough.
  // The emitter renders these as `private func` (Swift) / `private fn`
  // (Kotlin). The arrow's body can be a BlockStatement (multi-statement)
  // OR a single expression (concise arrow); we normalize both to
  // StatementIR[] so the emitter has one shape to handle.
  if (init.type === 'ArrowFunctionExpression' || (init.type === 'FunctionExpression' && init.generator !== true && !functionNeedsOwnBinding(init))) {
    return tryFunctionDecl(name, init, ctx)
  }

  // Phase 5b — a plain VALUE const: `const a = 5 + 3` / `const label = 'x'` /
  // `const doubled = base * 2`. Previously dropped (only call-expression
  // decls were captured), silently vanishing local consts → undefined refs on
  // native. Now emitted as a body-local let/val (captures-once, like JS
  // const). Arrows handled above; calls (signal/computed/hook/rx) handled
  // below. Object/array literals also flow through (they get the existing
  // object/array-literal emit). This widens the supported subset toward
  // "any app" — local consts are ubiquitous.
  // A plugin may give a call OR construction component-owned storage. Without
  // this constructor seam, stateful classes become body-local value expressions
  // and Swift substitutes a fresh instance into every handler that uses them.
  if (init.type === 'CallExpression' || init.type === 'NewExpression') {
    const shaped = tryPluginDeclCall(name, init, ctx)
    if (shaped !== undefined) return shaped
  }
  if (init.type !== 'CallExpression') {
    return withValueDeclType({ kind: 'value', name, expr: parseExpr(init, ctx) }, node, ctx)
  }

  const writtenCallee = init.callee?.name as string | undefined
  const calleeName =
    writtenCallee === undefined
      ? undefined
      : (activeRegistries().calls.intrinsicCalls.get(writtenCallee)?.operation ?? writtenCallee)
  if (calleeName === 'signal') {
    const generic = parseGenericTypeArg(init, ctx)
    const initialArg = init.arguments?.[0]
    const initial: ExprIR = initialArg ? parseInitialOf(generic, initialArg, ctx) : { kind: 'literal', value: 0 }
    // Un-annotated `signal('')` / `signal(0)` / `signal(false)` infers
    // its type from the initial literal — same contract the store-setup
    // path applies (and what inferTypeFromInitial's own docstring
    // already claimed). Without this, an un-annotated signal emitted
    // `@State private var x: Any = ""` on Swift — `Any` breaks every
    // use site ($x bindings, .count, arithmetic). Kotlin was immune
    // only because `mutableStateOf("")` lets kotlinc infer.
    //
    // Inference fires ONLY when no generic is written at all — an
    // explicit `signal<any>(x)` keeps `unknown` (the user opted out of
    // typing; the type-mapper contract for TSAnyKeyword stays intact).
    const hasGeneric = ((init.typeArguments?.params as AnyNode[] | undefined)?.length ?? 0) > 0
    const type = hasGeneric ? generic : inferTypeFromInitial(initial)

    return { kind: 'signal', name, type, initial }
  }
  if (calleeName === 'computed') {
    const arg = init.arguments?.[0]
    if (!arg || arg.type !== 'ArrowFunctionExpression') {
      ctx.warnings.push(
        `Declaration ${name}: computed() expected an arrow function argument; got ${arg?.type ?? 'nothing'}.`,
      )

      return null
    }
    const body = arg.body
    // The declared type (#5212): the generic, else the arrow's return annotation. Inference still decides when complete.
    const returnAnno = (arg.returnType as { typeAnnotation?: AnyNode } | undefined)?.typeAnnotation
    const declaredType = parseGenericTypeArg(init, ctx)
    const declared = declaredType.kind !== 'unknown' ? declaredType : returnAnno !== undefined ? parseTypeAnnotation(returnAnno, ctx) : undefined
    const typed = declared === undefined || declared.kind === 'unknown' ? {} : { type: declared }
    // computed-with-BlockStatement-body (multi-statement) requires the
    // same shape as a regular function-decl arrow. The emitter handles
    // it: a single-return BlockStatement renders inline as a Swift
    // computed property; anything more degrades to a getter with a
    // body. Phase 1: route through parseStatement.
    if (body.type === 'BlockStatement') {
      const stmts = parseStatementBlock(body, ctx)
      // Single-statement block that's a return → keep the legacy
      // single-expression shape so emit stays compact:
      //   computed(() => { return x })  →  computed.expr = x
      // Both shapes type-check identically; the legacy form keeps the
      // existing snapshots stable for the common-case 1-return body.
      if (stmts.length === 1 && stmts[0]?.kind === 'return' && stmts[0].expr !== undefined) {
        return { kind: 'computed', name, expr: stmts[0].expr, ...typed }
      }
      // Multi-statement body — populate `body` with the full statement
      // sequence. The emit pass renders this as a Swift multi-statement
      // getter / Kotlin multi-statement `derivedStateOf` lambda body,
      // preserving any pre-return `let` bindings, `if` early-returns,
      // etc. Phase 2 follow-up closing the TodoMVC `visible: Any { xs }`
      // typecheck blocker — pre-PR the parser silently dropped
      // pre-return statements and emitted a synthetic expression.
      return { kind: 'computed', name, body: stmts, ...typed }
    }
    const expr: ExprIR = parseExpr(body, ctx)

    return { kind: 'computed', name, expr, ...typed }
  }
  // C4 — `@pyreon/router` hook recognition. Three shapes:
  //
  //   const router   = createRouter({ routes: [...] })
  //   const navigate = useNavigate()
  //   const params   = useParams()
  //
  // Per-target emit lives in emitSwiftDecl / emitKotlinDecl. C5 extends
  // the createRouter case to extract the `routes` config array — the
  // native emit then produces real `.navigationDestination(for:)` /
  // `NavHost { composable(...) }` blocks instead of scaffold-only
  // instances. Conservative bail: a missing / non-literal / wrong-shape
  // routes arg → undefined `routes` → emit falls back to C4 bare-instance.
  if (calleeName === 'createRouter') {
    ctx.loweredRouters.add(init)
    const config = unwrapTypeLayers(init.arguments?.[0])
    const options = routerOptions(config, ctx)
    const routesNode = unwrapTypeLayers(options.get('routes'))
    const routes = isNullishLiteral(routesNode) ? null : parseRouteArray(routesNode!, ctx)
    const decl: DeclIR = { kind: 'router', name }
    if (routes !== null) decl.routes = routes
    // Global guards — a named function, or an inline one lifted to a file-level helper, referenced by name.
    for (const key of ['beforeEach', 'afterEach'] as const) {
      const names = parseGlobalGuards(options.get(key), key, ctx)
      if (names.length > 0) decl[key] = names
    }
    if (options.has('middleware')) refuseMiddleware({ field: 'middleware', node: options.get('middleware')! }, ctx)
    const tabs = tryExtractRouterTabs(config, ctx.warnings)
    if (tabs !== undefined) decl.tabs = tabs
    warnRouterStartPosition(config, ctx.warnings)

    return decl
  }
  // `useToggle(initial)` / `useCounter(initial, { min, max })` — pure state
  // containers with NO platform dependency: a signal plus a few mutators.
  // They needed no runtime, only a lowering, and without one the call
  // emitted verbatim and failed the native build.
  // FFI escape hatch — `const bt = useNativeModule<T>('Bluetooth')` from
  // `@pyreon/primitives`. The ONE service declaration whose emitted type
  // the framework does NOT own: it lowers to an instance of a class the
  // APP ships (`Bluetooth()` / `Bluetooth(ctx)`), so an app can add a
  // platform capability without a framework change. Methods and property
  // reads pass through unchanged, exactly like every built-in imperative
  // service, and `await bt.method()` rides the existing async lowering.
  //
  // The module name must be a STRING LITERAL at the call site (not an
  // imported const): it is emitted verbatim as a native type name, and
  // PMTC parses one file at a time, so a cross-module reference has no
  // value source here. A non-literal is a NAMED warning + bail — the
  // declaration is dropped rather than mis-emitted.

  // Plain service containers (`useShare`, `useLinking`, `useHaptics`,
  // `useNotifications`, `useBiometrics`, `useImagePicker`, `useFilePicker`,
  // `useCamera`) — no arguments, no reactive state; every call is a member
  // method that flows through unchanged. The whole lowering is the descriptor
  // in services.ts, rendered by both emitters from this one declaration.
  const service = calleeName === undefined ? undefined : findService(calleeName)
  if (service !== undefined) {
    return { kind: 'service', name, hook: service.hook }
  }
  // M3.2b — `const linking = useLinking()` from `@pyreon/hooks` → the
  // PyreonLinking wrapper. No arguments. `linking.openUrl("...")` flows
  // through unchanged (string arg) — the runtime container hands the URL
  // to the OS (iOS `UIApplication.shared.open`, Android
  // `Intent.ACTION_VIEW`). Like useShare, Android needs a Context.
  // A call a PLUGIN recognizes (`CompilerPlugin.calls`) — e.g. `createChartHandle()`
  // from `@pyreon/charts`. Sits where the hand-written by-name branches did, so a
  // recognizer that declines (`undefined`) falls through to everything below.
  const recognized =
    calleeName === undefined ? undefined : activeRegistries().calls.calls.get(calleeName)
  if (recognized !== undefined && calleeName !== undefined) {
    const reported = ctx.warnings.length
    const spec = recognized.recognizer(
      { callee: calleeName, argCount: init.arguments?.length ?? 0 },
      parseContextFor(name, init, ctx),
    )
    if (spec === null) {
      failIfDeclinedIsRead(name, init, ctx, ctx.warnings.slice(reported))

      return null
    }
    if (spec !== undefined) return declFromSpec(recognized.owner, name, spec, init, ctx)
  }
  // Phase 4 — `const scheme = useColorScheme()` from `@pyreon/hooks`
  // → platform-native dark-mode read. No arguments. NO runtime port
  // needed — both SwiftUI (@Environment(\.colorScheme)) and Compose
  // (isSystemInDarkTheme()) ship the primitive. Emit returns the
  // same `"light" | "dark"` string shape the web hook uses.
  // `useColorMode()` from @pyreon/core is the framework-wide mode; on native
  // it reads the platform scheme exactly as `useColorScheme` does (a literal
  // `<ColorModeProvider mode>` pins the CHART scope at compile time, but a
  // component's own read is the platform's).
  // M2.2 — `const sizeClass = useSizeClass()` from `@pyreon/hooks`
  // → platform-native horizontal size-class read. No arguments. NO
  // runtime port needed (same shape as useColorScheme) — SwiftUI ships
  // `@Environment(\.horizontalSizeClass)` and Compose derives it from
  // `LocalConfiguration.current.screenWidthDp`. Emit returns the same
  // `"compact" | "regular"` string the web hook uses.
  // Fallback — `const foo = <call>` binding an arbitrary call result that
  // none of the factory/hook branches above claimed: a signal/computed READ
  // (`const foo = o()`), a method-chain result (`const xs = arr.filter(p)`),
  // or a helper call (`const v = compute(x)`). Treat it as a value-const
  // (same shape as the non-CallExpression branch earlier): the emit binds it
  // and use sites read it. Previously these silently dropped → the local
  // became an unbound reference that broke the whole component, so binding is
  // strictly better; a genuinely-unemittable inner expression still produces
  // the same downstream failure it did when dropped. This also unblocks the
  // general object-destructure lowering above, which recurses into exactly
  // this single-binding shape.
  return withValueDeclType({ kind: 'value', name, expr: parseExpr(init, ctx) }, node, ctx)
}

/**
 * A value decl keeps its written annotation (`const e: LegendEntry = { … }`):
 * the emit steers an object/array literal to the NAMED struct with it, where
 * the literal's field set alone picked a same-shaped sibling or — with an
 * optional field omitted — no struct at all (a tuple). Absent annotation,
 * absent field: the decl is byte-identical to before.
 */
function withValueDeclType(
  d: Extract<DeclIR, { kind: 'value' }>,
  node: AnyNode,
  ctx: ParseCtx,
): DeclIR {
  const ann = (node.id as AnyNode | undefined)?.typeAnnotation?.typeAnnotation as
    | AnyNode
    | undefined

  return ann ? { ...d, type: parseTypeAnnotation(ann, ctx) } : d
}

/**
 * v1 supported rx methods. Each name maps to per-target emit dispatch
 * in `emit-swift.ts` + `emit-kotlin.ts`. The list defines the closed
 * set; an unknown method name surfaces a directed warning and falls
 * through to the original silent-drop bug (strictly no regression vs
 * the original pre-RX-1 behaviour).
 *
 * v1 covers the full Strategy-A surface from the spec in
 * docs/src/content/docs/multiplatform-libraries.md — collection ops that lower to
 * native primitives on both Swift `[T]` and Kotlin `List<T>` without
 * a runtime port. The deferred set (`pipe` / `debounce` / `throttle`
 * / `combine` / `zip` / `merge` / `scan` / `distinct` / `search`)
 * carries state OR scheduling and needs Strategy B — runtime ports.
 *
 * Methods deliberately deferred from v1 (need bigger emit shapes):
 *   - `partition` (returns tuple)
 *   - `groupBy` / `keyBy` / `uniqBy` (key-extractor → dict)
 *   - `mapValues` (operates on dict, not list)
 *   - `sortBy` with string-key variant (needs cross-target key emit)
 *   - `sample` (RNG seeded per platform)
 *   - `chunk` (Swift needs stride-based slicing — verbose)
 */

/**
 * RX — `@pyreon/rx` namespace lowering. See the long-form rationale at
 * the call site in `tryExtractDecl`.
 *
 * Detects `const name = rx.METHOD(signal, ...)` shapes and rewrites them
 * into a `computed` DeclIR whose body is a `kind: 'rx-call'` ExprIR.
 * The per-target emitters (`emit-swift.ts` / `emit-kotlin.ts`) dispatch
 * on the method name and produce idiomatic Swift / Kotlin native
 * collection calls.
 *
 * Returns `null` when:
 *   - the callee isn't a MemberExpression
 *   - the MemberExpression's object isn't a bare `rx` identifier
 *   - the rx method isn't in v1's supported set (warning fires)
 *   - the source argument is missing
 *
 * Null falls through to the existing `calleeName === 'signal' | ...`
 * recognition chain. Unknown methods get a directed warning instead of
 * the original silent-drop — strictly better than `main`.
 */

/**
 * A recognizer's verdict as a declaration: a plain SIGNAL (`{ signal }`, built here with the core's own rules so a
 * library's signal reads, writes, infers and synthesizes structs exactly like `signal()`), else the plugin's own `ext`
 * declaration.
 *
 * The type is the written generic when there is one, else it is inferred from the initial literal — the contract
 * `signal('')` / `signal(0)` / `signal(false)` already has: an un-annotated `@State var x: Any = ""` breaks every use
 * site on Swift. Property order is the order the hash (`moduleTag`) reads, so a persisted signal keeps its names.
 */
function declFromSpec(
  owner: string,
  name: string,
  spec: DeclVerdict,
  call: AnyNode,
  ctx: ParseCtx,
): DeclIR | null {
  const decl = declOfSpec(owner, name, spec, call, ctx)
  if (decl !== null) ctx.pluginDecls.set(call, decl)

  return decl
}

function declOfSpec(owner: string, name: string, spec: DeclVerdict, call: AnyNode, ctx: ParseCtx): DeclIR | null {
  if ('alias' in spec) {
    if (
      !spec.alias ||
      typeof spec.alias !== 'object' ||
      typeof spec.alias.kind !== 'string' ||
      !isJson(spec.alias, new Set())
    )
      throw new Error(
        `[Pyreon] plugin ${owner}: alias for ${name} must be cloneable expression IR.`,
      )
    ctx.pluginAliases.set(name, cloneIr(spec.alias))
    return null
  }
  if ('computed' in spec)
    return {
      kind: 'computed',
      name,
      expr: stampExtExpr(activeRegistries().items, owner, spec.computed),
    }
  if (!('signal' in spec)) return stampExtDecl(activeRegistries().calls, owner, name, spec)
  const { initial: initialArg, persistKey } = spec.signal
  const hasGeneric = ((call.typeArguments?.params as AnyNode[] | undefined)?.length ?? 0) > 0
  const declared: TypeIR = hasGeneric ? parseGenericTypeArg(call, ctx) : { kind: 'unknown' }
  const initial: ExprIR = initialArg ? parseInitialOf(declared, initialArg as AnyNode, ctx) : { kind: 'literal', value: 0 }
  const type = hasGeneric ? declared : inferTypeFromInitial(initial)

  return persistKey === undefined
    ? { kind: 'signal', name, type, initial }
    : { kind: 'signal', name, type, initial, storageKey: persistKey }
}

/**
 * A `const x = <call>` a plugin recognizes by callee shape: its declaration, `null` (claimed without declaring — the
 * recognizer said why), or `undefined` (declined; the parser continues down its chain).
 */
function tryPluginDeclCall(name: string, init: AnyNode, ctx: ParseCtx): DeclIR | null | undefined {
  const hook = init.type === 'NewExpression' ? 'declConstructs' : 'declCalls'
  const recognizers = activeRegistries().calls[hook]
  if (recognizers.length === 0) return undefined
  const site: DeclConstructSite = {
    node: init as AstNode,
    callee: init.callee as AstNode,
    args: ((init.arguments as AnyNode[] | undefined) ?? []) as readonly AstNode[],
  }
  for (const { owner, recognize } of recognizers) {
    const reported = ctx.warnings.length
    const verdict = runPluginHook(owner, hook, () =>
      recognize(site, parseContextFor(name, init, ctx)),
    )
    if (verdict === undefined) continue
    if (verdict === null) failIfDeclinedIsRead(name, init, ctx, ctx.warnings.slice(reported))

    return verdict === null ? null : declFromSpec(owner, name, verdict, init, ctx)
  }

  return undefined
}

/**
 * A declaration a plugin claimed without declaring (`null`: it cannot lower, and said why) declares NOTHING natively, so a
 * read of it that reaches the emit names nothing and fails to build — with only a warning, the emit was broken (#5162:
 * `const list = useQuery(…)` declined, the view still read `list`). Recorded here when the component reads the name
 * (a reference bound by this declaration, not a nested binding of the same name, nor a plugin's substitution); the
 * refusal is raised for a target whose emit of the component still reads it (`recordDeclinedReads`, refusals.ts) — a read the
 * emit drops anyway (`void r`) leaves the drop a warning, as before.
 */
function failIfDeclinedIsRead(name: string, init: AnyNode, ctx: ParseCtx, reasons: readonly string[]): void {
  const program = ctx.programAst
  const at = init.start
  if (program === undefined || typeof at !== 'number' || ctx.pluginAliases.has(name)) return
  const owner = ((program.body as AnyNode[] | undefined) ?? []).find((n) => typeof n.start === 'number' && typeof n.end === 'number' && n.start <= at && at < n.end)
  if (owner === undefined) return
  const reads = referencesOf(program, name).filter((r) => r.level === 'function' && r.start >= (owner.start as number) && r.start < (owner.end as number))
  if (reads.length === 0) return
  const fn = (owner.type === 'ExportNamedDeclaration' || owner.type === 'ExportDefaultDeclaration' ? owner.declaration : owner) as AnyNode | undefined
  const where = typeof fn?.id?.name === 'string' ? `in ${fn.id.name as string}` : 'here'
  ;(ctx.declinedReads ??= []).push({
    name,
    message: `\`${name}\` is read ${where}, but its declaration \`const ${name} = …\` does not lower to iOS/Android, so nothing declares \`${name}\` natively and every read of it would fail to build. ${reasons.length === 0 ? 'The plugin that claims the call gave no reason; keep this component off the native build, or declare it another way.' : 'Fix the cause below (or keep this component off the native build):'}`,
    reasons,
  })
}

/**
 * A plain (non-`use*`) helper that cannot be emitted as written, recorded as a refusal on its NAME: raised for a target
 * whose emit calls it, from this file or one that imports it, and otherwise the helper is left out of that
 * target's emit with a warning (`raiseReachedRefusals`).
 *
 * - It calls a hook the native build lowers. A hook lowers only in a component or in a `use*` hook (inlined where it is
 *   called), so the helper would be emitted calling a name nothing declares natively.
 * - It calls a function a plugin lowers only as a DECLARATION (`const r = rx.filter()`, `createMachine(…)`) and that no
 *   expression-position recognizer lowered: in a plain function it is emitted as written, a call nothing declares.
 */
function recordHelperRefusal(name: string, fn: AnyNode, helper: DeclIR | undefined, ctx: ParseCtx): void {
  const message = helperCallsAHook(name, fn) ?? (helper === undefined ? undefined : helperCallsAPluginDeclaration(name, helper, ctx))
  if (message !== undefined) ctx.refusals.push({ names: [name], message, reasons: [] })
}

const useName = (name: string): string => `use${name.charAt(0).toUpperCase()}${name.slice(1)}`

function helperCallsAHook(name: string, fn: AnyNode): string | undefined {
  const registries = activeRegistries()
  const hooks = new Set([...registries.serviceTables.hooks, ...registries.calls.names].filter((h) => /^use[A-Z0-9]/.test(h)))
  let hook: string | undefined
  const visit = (n: unknown): void => {
    if (hook !== undefined || n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    const node = n as AnyNode
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier' && hooks.has(node.callee.name as string)) {
      hook = node.callee.name as string
      return
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'parent') visit(v)
  }
  visit(fn.body)

  return hook === undefined
    ? undefined
    : `\`${hook}(…)\` is called in \`${name}\`, a plain function: native code lowers a hook only in a component or in a \`use*\` hook (inlined where it is called), so \`${name}\` would call a name nothing declares natively. Rename it \`${useName(name)}\` and call it in the component, or call \`${hook}\` in the component and pass its value in.`
}

/** The first plugin-declaration import (`pluginDeclarationImports`) the helper's finished IR still reads, as a refusal message. */
function helperCallsAPluginDeclaration(name: string, helper: DeclIR, ctx: ParseCtx): string | undefined {
  const imports = pluginDeclarationImports(ctx)
  if (imports.size === 0) return undefined
  const read = freeReadsOf(helper, new Set(imports.keys()))
  const local = [...imports.keys()].find((l) => read.has(l))
  if (local === undefined) return undefined

  return `\`${local}\` (from ${imports.get(local)!}) is called in \`${name}\`, a plain function: it lowers only as a declaration in a component or in a \`use*\` hook (\`const x = ${local}…\`), and in a plain function it would be emitted as written, a call nothing declares natively. Declare it in the component and pass its value in, or rename \`${name}\` to \`${useName(name)}\` and call it in the component.`
}

/**
 * The value imports a plugin lowers only as a declaration, by local name → package: a callee the package's plugin
 * claims by name (`createMachine` from `@pyreon/machine`), or any import of a package whose plugin claims declarations
 * by shape (`rx` from `@pyreon/rx`). A function a plugin also lowers in expression position is left out.
 */
function pluginDeclarationImports(ctx: ParseCtx): Map<string, string> {
  const registries = activeRegistries()
  const byShape = new Set([...registries.calls.declCalls, ...registries.calls.declConstructs].map((r) => r.owner))
  const out = new Map<string, string>()
  for (const node of (ctx.programAst?.body as AnyNode[] | undefined) ?? []) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type' || typeof node.source?.value !== 'string') continue
    const pkg = node.source.value as string
    for (const sp of (node.specifiers as AnyNode[] | undefined) ?? []) {
      const local = sp.local?.name as string | undefined
      if (local !== undefined && sp.importKind !== 'type' && claimsAsDeclaration(sp, pkg, byShape)) out.set(local, pkg)
    }
  }

  return out
}

/** Whether a plugin lowers import specifier `sp` of `pkg` only as a declaration (`pluginDeclarationImports`). */
function claimsAsDeclaration(sp: AnyNode, pkg: string, byShape: ReadonlySet<string>): boolean {
  const registries = activeRegistries()
  if (registries.exprs.functions.has(sp.local.name as string)) return false
  if (byShape.has(pkg)) return true
  const imported = sp.type === 'ImportSpecifier' ? ((sp.imported?.name ?? sp.imported?.value) as string) : undefined

  return imported !== undefined && registries.calls.calls.get(imported)?.owner === pkg
}

/**
 * The component's declined declarations it reads (`failIfDeclinedIsRead`), as refusals scoped to it: raised for a target
 * only when that target's emit of the component still reads one (`raiseReachedRefusals`).
 */
function recordDeclinedReads(component: string, ctx: ParseCtx): void {
  const pending = ctx.declinedReads
  ctx.declinedReads = undefined
  for (const p of pending ?? []) ctx.refusals.push({ names: [p.name], component, message: p.message, reasons: p.reasons })
}

const NO_TAGS: ReadonlySet<string> = new Set()

/**
 * The names an IR node reads itself: an identifier's, a JSX element's tag (a component is read through `<Panel />`), and
 * the functions a router calls, which it holds by name (`RouteGuardIR`, `beforeEach`, `afterEach`).
 */
function namesReadBy(node: Record<string, unknown>): readonly unknown[] {
  if (node.kind === 'identifier' || node.kind === 'fn') return [node.name]
  if (node.kind === 'jsx-element') return [node.tag]
  if (node.kind === 'router') return [node.beforeEach, node.afterEach].flatMap((hooks) => hooks ?? [])

  return []
}

/** The scope a child under `key` is read in: a loop's iterable and a range's bounds outside the binding the node introduces. */
function childScope(key: string, node: Record<string, unknown>, outer: ReadonlySet<string>, inner: ReadonlySet<string>): ReadonlySet<string> {
  if (key === 'iterable' || key === 'from' || key === 'to' || key === 'step') return outer

  return key === 'catchBody' ? withBound(outer, [node.catchParam]) : inner
}

/**
 * The names among `names` that `ir` reads as the OUTER binding: a closure parameter, loop item, catch binding or local of
 * the same name shadows it in its own scope. A `jsx-element` whose tag is in `notEmitted` (an escape hatch the target
 * renders as nothing) is not read.
 */
export function freeReadsOf(ir: unknown, names: ReadonlySet<string>, notEmitted: ReadonlySet<string> = NO_TAGS): Set<string> {
  const found = new Set<string>()
  const visit = (n: unknown, shadow: ReadonlySet<string>): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      visitList(n, shadow)
      return
    }
    const node = n as Record<string, unknown>
    // An escape hatch this target's emit renders as nothing (`<Web>`, the other platform's): nothing in it is read.
    if (node.kind === 'jsx-element' && notEmitted.has(node.tag as string)) return
    for (const read of namesReadBy(node)) if (typeof read === 'string' && names.has(read) && !shadow.has(read)) found.add(read)
    const inner = withBound(shadow, boundBy(node))
    for (const [k, v] of Object.entries(node)) visit(v, childScope(k, node, shadow, inner))
  }
  // A local declared in a statement list shadows the name for the statements after it.
  const visitList = (list: readonly unknown[], shadow: ReadonlySet<string>): void => {
    let scope = shadow
    for (const item of list) {
      visit(item, scope)
      const s = item as { kind?: unknown; name?: unknown } | null
      if (s !== null && typeof s === 'object' && s.kind === 'let' && typeof s.name === 'string') scope = withBound(scope, [s.name])
    }
  }
  visit(ir, new Set())

  return found
}

/** The names a node binds for its own subtree: closure / function parameters and a loop's item. */
function boundBy(node: Record<string, unknown>): unknown[] {
  const params = Array.isArray(node.params) ? node.params.map((p) => (typeof p === 'string' ? p : (p as { name?: unknown } | null)?.name)) : []
  const item = node.kind === 'for-of' || node.kind === 'for-range' ? [node.item] : []

  return [...params, ...item]
}

function withBound(shadow: ReadonlySet<string>, names: readonly unknown[]): ReadonlySet<string> {
  const add = names.filter((x): x is string => typeof x === 'string' && !shadow.has(x))

  return add.length === 0 ? shadow : new Set([...shadow, ...add])
}

/**
 * `const x = new Name(…)` where a plugin claims `Name` (`CompilerPlugin.calls`): the recognizer
 * receives `construct: true`. `null` when the shape is not a constructor of a claimed name, or the
 * plugin declined.
 */
function tryPluginConstruct(node: AnyNode, ctx: ParseCtx): DeclIR | null {
  const init = node.init as AnyNode | undefined
  if (
    init?.type !== 'NewExpression' ||
    init.callee?.type !== 'Identifier' ||
    node.id?.type !== 'Identifier'
  )
    return null
  const calleeName = init.callee.name as string
  const recognized = activeRegistries().calls.calls.get(calleeName)
  if (recognized === undefined) return null
  const name = node.id.name as string
  const reported = ctx.warnings.length
  const spec = recognized.recognizer(
    { callee: calleeName, argCount: init.arguments?.length ?? 0, construct: true },
    parseContextFor(name, init, ctx),
  )
  if (spec === null) failIfDeclinedIsRead(name, init, ctx, ctx.warnings.slice(reported))

  return spec === undefined || spec === null
    ? null
    : declFromSpec(recognized.owner, name, spec, init, ctx)
}

/** Where a guard is written, for its error: the field, and its route (absent for a router option). */
interface GuardSite {
  field: string
  route?: string | undefined
  node: AnyNode
}

/** The fields that decide nothing: a hook run after the navigation, or on the way out. */
const HOOK_FIELDS: ReadonlySet<string> = new Set(['afterEach', 'beforeLeave'])

/**
 * The ONE outcome for a guard that is not lowered, whatever its shape and whichever pass finds out: the compile stops.
 * A guard decides who may see a page, so an app must not build without it; `pyreon-native build` and `check` exit 2 and
 * the editor shows the error. A field that decides nothing (`HOOK_FIELDS`) is warned about and left out.
 */
const guardSiteName = (site: GuardSite): string =>
  `${site.route === undefined ? 'router' : `route "${site.route}"`} \`${site.field}\``

function rejectGuard(site: GuardSite, why: string, ctx: ParseCtx): undefined {
  if (!HOOK_FIELDS.has(site.field)) {
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(site.node, ctx)}: ${guardSiteName(site)} cannot be lowered to iOS/Android: ${why}`,
    )
  }
  ctx.warnings.push(`[pyreon-native] ${guardSiteName(site)}: ${why} It does not run on iOS/Android.`)

  return undefined
}

const GUARD_FIELDS = '`beforeEnter`, `beforeEach`, `middleware` or `redirect`'

/**
 * An object literal's fields by name, where any field may be a guard. A spread, a computed key or a getter hides which
 * fields it brings, so it is refused like a guard that cannot be lowered. A repeated key's last value wins, as in JS.
 */
function guardedFields(obj: AnyNode, where: string, ctx: ParseCtx): Map<string, AnyNode> {
  const fields = new Map<string, AnyNode>()
  const hidden = (node: AnyNode, what: string): never => {
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: ${where} cannot be lowered to iOS/Android: ${what} may carry ${GUARD_FIELDS}, and the native router is built at compile time. Write the fields out in the object literal.`,
    )
  }
  for (const p of (obj.properties as AnyNode[] | undefined) ?? []) {
    if (p.type !== 'Property') hidden(p, 'a spread')
    if (hasDynamicKey(p)) hidden(p, `the computed key \`${dynamicKeyText(p, ctx)}\``)
    if (p.kind === 'get' || p.kind === 'set') hidden(p, 'an accessor')
    fields.set(staticPropKey(p)!, p.value as AnyNode)
  }

  return fields
}

/** `createRouter`'s options by name. A bare array is its `routes`, as on the web. */
function routerOptions(config: AnyNode | undefined, ctx: ParseCtx): Map<string, AnyNode> {
  if (isNullishLiteral(config)) return new Map()
  if (config!.type === 'ArrayExpression') return new Map([['routes', config!]])
  if (config!.type !== 'ObjectExpression') {
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(config!, ctx)}: \`createRouter(${sourceOf(config!, ctx)})\` cannot be lowered to iOS/Android: the native router is built at compile time, and these options may carry guards the compiler cannot see. Pass an object literal: \`createRouter({ routes: [{ path: '/', component: Home }] })\`.`,
    )
  }

  return guardedFields(config!, 'a `createRouter` config', ctx)
}

/** A node's source, shortened for a message. */
function sourceOf(node: AnyNode, ctx: ParseCtx): string {
  const text = ctx.source.slice(node.start as number, node.end as number).replace(/\s+/g, ' ')

  return text.length > 60 ? `${text.slice(0, 57)}...` : text
}

function refuseMiddleware(site: GuardSite, ctx: ParseCtx): void {
  if (isNullishLiteral(unwrapTypeLayers(site.node))) return
  const node = unwrapTypeLayers(site.node)!
  if (node.type === 'ArrayExpression' && (node.elements as unknown[]).length === 0) return
  rejectGuard(site, 'route middleware has no native form. Write the check as a guard: `beforeEnter: () => isAllowed()`.', ctx)
}

const guardKey = (field: string, route: string | undefined, name = ''): string => `${field} ${route ?? ''} ${name}`

/** The names of a `beforeEach: [guard, (to) => …]` / `afterEach: […]` option. */
function parseGlobalGuards(value: AnyNode | undefined, field: 'beforeEach' | 'afterEach', ctx: ParseCtx): string[] {
  const node = unwrapTypeLayers(value)
  if (isNullishLiteral(node)) return []
  if (node!.type !== 'ArrayExpression') {
    rejectGuard({ field, node: node! }, `\`${sourceOf(node!, ctx)}\` is not an array literal, and the native router is built at compile time. Write \`${field}: [guard]\` with each function named in the array.`, ctx)

    return []
  }

  return parseGuards(node!, { field, node: node! }, ctx).flatMap((g) => (g.kind === 'fn' ? [g.name] : []))
}

/** A guard field's value: one guard or an array of them. `undefined` / `null` / `[]` is no guard, as on the web. */
function parseGuards(value: AnyNode, site: GuardSite, ctx: ParseCtx): RouteGuardIR[] {
  const node = unwrapTypeLayers(value)
  if (isNullishLiteral(node)) return []
  const items = node!.type === 'ArrayExpression' ? (node!.elements as (AnyNode | null)[]) : [node!]

  return items.flatMap((item) => {
    ctx.guardNodes.set(guardKey(site.field, site.route), item ?? node!)
    const guard = parseGuard(unwrapTypeLayers(item ?? undefined), { ...site, node: item ?? node! }, ctx)

    return guard === undefined ? [] : [guard]
  })
}

function parseGuard(node: AnyNode | undefined, site: GuardSite, ctx: ParseCtx): RouteGuardIR | undefined {
  if (node?.type === 'Identifier' && !isNullishLiteral(node)) {
    ctx.guardNodes.set(guardKey(site.field, site.route, node.name as string), node)

    return { kind: 'fn', name: node.name as string }
  }
  if (node?.type !== 'ArrowFunctionExpression' && node?.type !== 'FunctionExpression') {
    return rejectGuard(
      site,
      `\`${node === undefined ? 'an empty array slot' : sourceOf(node, ctx)}\` is not a function the compiler can read. Use an inline function, or a function declared in this file, by its name.`,
      ctx,
    )
  }
  const body = returnedExpression(node.body as AnyNode)
  // An expression that reads no parameter is evaluated where the route renders, so it may read the component's own
  // names (`isAuthed` from a hook). Every other guard is a file-level function.
  if (site.route !== undefined && node.type === 'ArrowFunctionExpression' && body !== undefined) {
    const params = new Set<string>()
    for (const p of (node.params as AnyNode[] | undefined) ?? []) bindingNames(p, params)
    if (![...freeNames(body)].some((n) => params.has(n))) {
      if (node.async === true && containsNode(body, (n) => n.type === 'AwaitExpression')) return rejectGuard(site, ASYNC_GUARD, ctx)
      const mark = ctx.warnings.length
      const expr = parseExpr(body, ctx)
      if (ctx.warnings.length > mark) return rejectGuard(site, unloweredPart(ctx.warnings.splice(mark)), ctx)
      if (returnsString(expr)) return rejectGuard(site, GUARD_NOT_BOOLEAN, ctx)

      return { kind: 'expr', expr }
    }
  }
  const name = guardHelper(node, site, ctx)

  return name === undefined ? undefined : { kind: 'fn', name }
}

/** The expression a function returns when that is all it does: `() => x` and `() => { return x }`. */
function returnedExpression(body: AnyNode): AnyNode | undefined {
  if (body.type !== 'BlockStatement') return body
  const statements = body.body as AnyNode[]
  const only = statements.length === 1 ? statements[0]! : undefined

  return only?.type === 'ReturnStatement' ? ((only.argument as AnyNode | null) ?? undefined) : undefined
}

const ASYNC_GUARD = 'an async guard has no native lowering (native guards answer synchronously). Load the state first, and read it here.'

/** Why a guard whose body lowered only in part is refused: each thing the parser would have warned about. */
function unloweredPart(warnings: readonly string[]): string {
  return `part of it has no native lowering. ${warnings.join(' ')}`
}

function containsNode(root: unknown, matches: (node: AnyNode) => boolean): boolean {
  if (!root || typeof root !== 'object') return false
  if (Array.isArray(root)) return root.some((n) => containsNode(n, matches))
  const node = root as AnyNode

  return (typeof node.type === 'string' && matches(node)) || Object.values(node).some((v) => containsNode(v, matches))
}

/** Whether a node names a package's export with this role, under whatever local name it is imported. */
function hasRole(node: AnyNode | undefined, role: ExportRole, ctx: ParseCtx): boolean {
  const binding = node?.type === 'Identifier' ? ctx.moduleBindings.get(node.name as string) : undefined

  return binding?.kind === 'import' && activeRegistries().exportRoles.get(binding.module)?.get(binding.name) === role
}

/**
 * The package of `createRouter` says which of its functions leave a page. Without its plugin, or with one of an older
 * version that does not say, the compiler cannot read the guards of the app, so it stops.
 */
function refuseUnknownRouter(program: AnyNode, ctx: ParseCtx): void {
  if ([...activeRegistries().exportRoles.values()].some((roles) => [...roles.values()].includes('router'))) return
  for (const node of program.body as AnyNode[]) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type') continue
    const isRouter = (s: AnyNode): boolean => s.importKind !== 'type' && (s.imported?.name ?? s.imported?.value) === 'createRouter'
    if (!((node.specifiers as AnyNode[] | undefined) ?? []).some(isRouter)) continue
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: \`createRouter(…)\` cannot be lowered to iOS/Android: no loaded native plugin says what the router's functions do, so the compiler cannot read the app's guards. Declare the router's package in the app's package.json dependencies, at the version of the compiler, or pass its plugin to createCompiler({ plugins }).`,
    )
  }
}

/** What `<Web>` holds: it is left out of the native app. */
function webOnlyNodes(program: AnyNode): ReadonlySet<AnyNode> {
  const web = new Set<AnyNode>()
  containsNode(program, (n) => {
    if (n.type === 'JSXElement' && n.openingElement?.name?.name === 'Web') containsNode(n, (inner) => !web.add(inner))

    return false
  })

  return web
}

/**
 * Every `createRouter(…)` that no component's declarations hold: at module level, returned by a helper, inline in JSX.
 * Emitted as written it names a function no native router has, and its routes and guards would be in no table.
 */
function refuseUnreadRouters(program: AnyNode, ctx: ParseCtx): void {
  const web = webOnlyNodes(program)
  containsNode(program, (n) => {
    if (n.type !== 'CallExpression' || !hasRole(n.callee, 'router', ctx) || ctx.loweredRouters.has(n) || web.has(n)) return false
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(n, ctx)}: this \`${sourceOf(n.callee, ctx)}(…)\` cannot be lowered to iOS/Android: a native router belongs to the component that renders it, and the guards of this one would not run. Create it there: \`function App() { const router = createRouter({ … }); return <RouterProvider router={router}>…</RouterProvider> }\`.`,
    )
  })
}

/** `redirect(…)`, which leaves a loader or a guard by throwing. */
function isRedirectCall(node: AnyNode | undefined, ctx: ParseCtx): boolean {
  return node?.type === 'CallExpression' && hasRole(node.callee, 'redirect', ctx)
}

const GUARD_INSTEAD = "Guard the route instead (`beforeEnter: () => isAllowed()`), and navigate with `router.replace('/login')` where the state changes."

/** What to do about something the search cannot tell, by what it is. */
const ADVICE: Readonly<Record<Unknown['kind'], string>> = {
  given: GUARD_INSTEAD,
  opened: GUARD_INSTEAD,
  file: 'Correct the import or the file, so the compiler can read it.',
  package: "If it only reports, call it in `onMount`. If it decides who sees the page, write that as the route's guard (`beforeEnter: () => isAllowed()`).",
}

/** A warning for every call that gives a package an error that was caught. */
function warnOfReports({ reports = [] }: Answer, what: string, node: AnyNode, ctx: ParseCtx): void {
  for (const text of new Set(reports.map((call) => `\`${textOf(call)}(…)\` of '${call.module}' (${placeOf(call)})`))) {
    ctx.warnings.push(`[${locOf(node, ctx)}] ${what} reports an error with ${text}. The compiler cannot read that package, so the error is not reported on iOS/Android.`)
  }
}

/** Dropped, a `throw redirect(…)` lets the code after it run and the page it protects render. */
function refuseThrownRedirect(node: AnyNode, ctx: ParseCtx): never {
  throw new Error(`[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: \`throw redirect(…)\` cannot be lowered to iOS/Android. ${GUARD_INSTEAD}`)
}

/** The exits of the router. */
const pageExit = (node: AnyNode, file: RouteSource): string | undefined => exportWithRole(node, ['redirect', 'not-found'], file)

/** `onPress={…}`: it runs when the user acts, not while the page renders. */
const isEventHandler = (node: AnyNode): boolean => node.type === 'JSXAttribute' && /^on[A-Z]/.test((node.name as { name?: unknown } | undefined)?.name as string)

/** Where the search of a whole file gives up: its statements are searched one by one then, which says the same. */
const QUICK_STEPS = 20_000

/**
 * A component body has no statements natively. One that is left out and could send the user away, itself or in what it
 * calls, would render the page it protects; so would an accessor in what it returns. `ends` says what does that.
 */
function refuseDroppedExit(statement: AnyNode, ends: Finds, ctx: ParseCtx): void {
  // One search of the whole file answers for most files: nothing in them can leave a page.
  if (ctx.leavesPages === undefined) {
    const whole = reachedFrom(ctx.programAst!, ctx, { ends: endsPage, ignoresPromises: true, wholeFile: true, whether: true, atMost: QUICK_STEPS, isPossible: canBeHeld(endsPage) }, endsPage)
    ctx.leavesPages = whole.isCut === true || isAnswered(whole) || (whole.reports ?? []).length > 0
  }
  if (!ctx.leavesPages) return
  const answer = reachedFrom(statement, ctx, { ends, ignoresPromises: true, skip: isEventHandler, isPossible: canBeHeld(ends) }, ends)
  const { found, unknown } = answer
  const at = `${ctx.filename ?? 'input.tsx'}:${locOf(statement, ctx)}`
  if (found !== undefined) {
    const thrown = plainValue(found.node.type === 'ThrowStatement' ? (found.node.argument as AnyNode) : undefined)
    // In what lowers, only a `throw` of something else than an error is left out.
    const orThrow = ends === endsPage ? '' : ' Or throw an `Error` with a message, which lowers.'
    const exit = pageExit(thrown?.type === 'CallExpression' ? (thrown.callee as AnyNode) : found.node, found.file)
    throw new Error(
      `[Pyreon] ${at}: \`${exit === undefined ? 'throw' : `${exit}()`}\` in a component's body (${placeOf(found)}) cannot be lowered to iOS/Android: the page would render. ${GUARD_INSTEAD}${exit === undefined ? ' If it is about something else than who sees the page, return what the page shows then. A context has no native form: where it checks for a provider, pass the value as a prop or keep it in a store.' + orThrow : ''}`,
    )
  }
  // What a value that lowers cannot tell, it does natively as on the web.
  if (ends === losesThrow) return
  if (unknown !== undefined) throw new Error(`[Pyreon] ${at}: this statement of a component's body cannot be lowered to iOS/Android: ${unknown.why} (${placeOf(unknown)}), so it may leave the page, and natively the page would render. ${ADVICE[unknown.kind]}`)
  warnOfReports(answer, "this statement of a component's body", statement, ctx)
}

/**
 * A statement that is left out and returns, or that navigates in what it runs: on the web the user sees something else
 * than what the native page would show.
 */
function refuseLostWay(statement: AnyNode, ctx: ParseCtx): void {
  if (statement.type === 'VariableDeclarator') return
  const at = `${ctx.filename ?? 'input.tsx'}:${locOf(statement, ctx)}: this statement of a component's body`
  let returned: AnyNode | undefined
  walkFree(statement, () => {}, (node) => {
    if (node.type === 'ReturnStatement') returned ??= node

    return !isFunctionNode(node)
  })
  if (returned !== undefined) {
    throw new Error(
      `[Pyreon] ${at} returns (${placeOf({ node: returned, file: ownSource(ctx) })}) and cannot be lowered to iOS/Android: the page would show what comes after it. Return what the page shows from the \`if\` itself (\`if (!isReady()) return <Text>…</Text>\`), or choose it in what the component returns: \`isReady() ? <Page /> : <Text>…</Text>\`.`,
    )
  }
  if (!isHeld(navigates, ownSource(ctx))) return
  const { found } = reachedFrom(statement, ctx, { skip: (node, file) => isEventHandler(node) || (isEventCall(node) && !navigates(node, file)) }, navigates)
  if (found === undefined) return
  throw new Error(
    `[Pyreon] ${at} navigates (${placeOf(found)}) and cannot be lowered to iOS/Android: the page would stay open. Guard the route instead (\`beforeEnter: () => isAllowed()\`), or navigate in an inline function of \`onMount\` or \`effect\`: \`effect(() => { if (!isAllowed()) router.replace('/login') })\`.`,
  )
}

/** The members of a router, and of the browser's location, that open another page. */
const NAVIGATES = /^(?:push|replace|back|forward|go|navigate|assign)$/

/** Whether `node` opens another page: through the router, `useNavigate()` or the browser's location. */
const navigates: Finds = (node, file) => {
  if (node.type === 'AssignmentExpression') {
    const to = plainValue(node.left as AnyNode)!

    return isLocation(to, file) || (to.type === 'MemberExpression' && isLocation(to.object as AnyNode, file))
  }
  if (node.type !== 'CallExpression') return false
  const callee = plainValue(node.callee as AnyNode)!
  if (callee.type !== 'MemberExpression') return madeByRole(callee, ['navigate'], file)
  const name = readName(callee) ?? ''
  if (!NAVIGATES.test(name)) return false
  const object = callee.object as AnyNode
  if (isRouter(object, file) || isLocation(object, file)) return true
  const [to, ...more] = node.arguments as AnyNode[]

  // An object that the source does not say: a router where it is given a path. `text.replace(a, b)` takes two.
  return to !== undefined && more.length === 0 && (name === 'replace' || isPath(to)) && valueOf(object, file) === undefined && !isListParameter(object, file)
}

/** `(paths: string[]) => paths.push('/a')` */
function isListParameter(node: AnyNode, file: RouteSource): boolean {
  const own = node.type === 'Identifier' ? declaredAt(node.name as string, node, file) : undefined
  if (own?.parameter !== true) return false
  const param = ((own.node.params as AnyNode[] | undefined) ?? []).map(plainParameter).find((p) => p?.name === node.name)
  const type = (param?.typeAnnotation as AnyNode | undefined)?.typeAnnotation as AnyNode | undefined

  return type?.type === 'TSArrayType' || (type?.type === 'TSTypeReference' && ((type.typeName as AnyNode).name as string | undefined)?.endsWith('Array') === true)
}

/** `'/login'` */
const isPath = (node: AnyNode): boolean => node.type === 'Literal' && typeof node.value === 'string' && node.value.startsWith('/')

/** `location` of the browser, or `window.location`. */
function isLocation(node: AnyNode, file: RouteSource): boolean {
  const at = plainValue(node)
  const root = at?.type === 'MemberExpression' && readName(at) === 'location' ? plainValue(at.object as AnyNode) : at
  if (root?.type !== 'Identifier' || !(root === at ? /^location$/ : /^(?:window|globalThis|self|document)$/).test(root.name as string)) return false

  return declaredAt(root.name as string, root, file) === undefined && !file.imported.has(root.name as string)
}

/** `on('close', f)`: what is given together with the name of an event runs when that happens, not while the page opens. */
const isEventCall = (node: AnyNode): boolean => {
  const args = node.type === 'CallExpression' ? (node.arguments as AnyNode[]) : []
  const name = args.findIndex((arg) => arg.type === 'Literal' && typeof arg.value === 'string')

  return name !== -1 && args.length > name + 1
}

/** A function that some file of the app sets or passes on is one of its own: it can do that only where a file does. */
const canBeHeld =
  (finds: Finds): NonNullable<ReachOptions['isPossible']> =>
  ({ kind }, file) =>
    (kind !== 'given' && kind !== 'opened') || !appOf(file).complete || isHeld(finds, file)

const leavesPage: Finds = (node, file) => pageExit(node, file) !== undefined

/** A `throw` that is left out where the function it is in lowers: the code after it runs. */
const losesThrow: Finds = (node, file) => node.type === 'ThrowStatement' && !throwLowers(node.argument as AnyNode, file)

/** What does not end a native page that shows it. A `throw` that lowers does. */
const leavesNoThrow: Finds = (node, file) => leavesPage(node, file) || losesThrow(node, file)

/** What a page does not render after: an exit of the router, and an error. */
const endsPage: Finds = (node, file) => node.type === 'ThrowStatement' || leavesPage(node, file)

const isAnswered = ({ found, unknown }: Answer): boolean => found !== undefined || unknown !== undefined

/** The first node `finds` accepts in what `root` runs, here or in another file of the app (`route-reach.ts`). */
const reachedFrom = (root: AnyNode, ctx: ParseCtx, options: ReachOptions, finds: Finds): Answer => findReached(root, ownSource(ctx), options, finds)

/** The file that is compiled, as the search reads it. */
const ownSource = (ctx: ParseCtx): RouteSource => (ctx.routeSource ??= routeSource(ctx.filename, ctx.source, ctx.programAst!, ctx.resolution))

/** A route's functions besides its guards, each with what a native page does without its answer. */
const EXIT_FIELDS: ReadonlyMap<string, string> = new Map([
  ['loader', 'a native page opens whatever its loader does'],
  ['serverLoader', 'no server runs beside a native app, so the page opens without it'],
  ['search', 'it does not run on iOS/Android, so the page opens with the query as it is in the URL'],
])

/** Fields of a route that change what it shows and have no native form, each with what to do about it. */
const LEFT_OUT_FIELDS: ReadonlyMap<string, string> = new Map([
  ['serverLoader', 'no server runs beside a native app. Fetch the data in the page instead.'],
  ['search', 'the page reads the query as it is in the URL. Check the values where the page reads them.'],
  ['validateSearch', 'no router reads it, on the web neither. Write `search: defineSearch(…)`, or run `pyreon upgrade`.'],
  ['alias', 'only `path` opens the route. Write a second route for the other path.'],
])

/** What ends a loader without a result; `undefined` for any other node. */
function loaderExit(node: AnyNode, file: RouteSource): string | undefined {
  const router = pageExit(node, file)
  if (router !== undefined) return `${router}()`
  if (node.type === 'ThrowStatement') return 'throw'

  return node.type === 'MemberExpression' && node.object?.name === 'Promise' && readName(node) === 'reject' ? 'Promise.reject()' : undefined
}

const endsLoader: Finds = (node, file) => loaderExit(node, file) !== undefined

/**
 * A route function that can end without a result decides who sees the page, and natively it decides nothing. So it is
 * refused, wherever the exit is written: in the function, in one it calls, in another file.
 */
function refuseLoaderExit(value: AnyNode, site: GuardSite, natively: string, ctx: ParseCtx): void {
  const answer = reachedFrom(value, ctx, { ends: endsLoader, isPossible: canBeHeld(endsLoader) }, endsLoader)
  const { found, unknown } = answer
  const refuse = (why: string, advice: string): never => {
    throw new Error(`[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(site.node, ctx)}: ${guardSiteName(site)} cannot be lowered to iOS/Android: ${why}, and ${natively}. ${advice}`)
  }
  if (found !== undefined) refuse(`it can end with \`${loaderExit(found.node, found.file)}\` (${placeOf(found)}) instead of a result`, `${GUARD_INSTEAD} Return what went wrong as data where the page should show it.`)
  if (unknown !== undefined) refuse(`${unknown.why} (${placeOf(unknown)}), so it may end without a result`, ADVICE[unknown.kind])
  const whole = site.field.toLowerCase().endsWith('loader') ? packageOf(value, ctx.routeSource!) : undefined
  if (whole !== undefined) refuse(`it is a function of the package '${whole}', which the compiler cannot read, so it may end without a result`, `${GUARD_INSTEAD} Write the loader as a function of the app that returns the data.`)
  warnOfReports(answer, guardSiteName(site), site.node, ctx)
  const asked = [...new Set((answer.asked ?? []).map((call) => `\`${textOf(call)}(…)\` of '${call.module}'`))]
  if (asked.length > 0) ctx.warnings.push(`[${locOf(site.node, ctx)}] ${guardSiteName(site)} calls ${asked.join(', ')}, which the compiler cannot read, and ${natively}. If the call decides who sees the page, guard the route: \`beforeEnter: () => isAllowed()\`.`)
  warnOfMissed(answer, site, natively, ctx)
}

/** A warning for every function that a route calls and no file sets: a file outside the app can. */
function warnOfMissed({ missed = [] }: Answer, site: GuardSite, natively: string, ctx: ParseCtx): void {
  const { missing } = appOf(ownSource(ctx))
  const lost = missing.length === 0 ? '' : ` These imports were not found: ${missing.slice(0, 3).join(', ')}.`
  for (const text of new Set(missed.map((call) => `\`${textOf(call).split('\n')[0]!.slice(0, 60)}(…)\` (${placeOf(call)})`))) {
    ctx.warnings.push(`[${locOf(site.node, ctx)}] ${guardSiteName(site)} calls ${text}, a function that is set from outside, and no file the compiler reads sets it.${lost} If it decides who sees the page, ${natively}: guard the route (\`beforeEnter: () => isAllowed()\`).`)
  }
}

const GUARDS_IN_CONFIG = 'A native router takes its guards when it is created. Declare them in the config: `createRouter({ routes: [ … ], beforeEach: [guard] })`.'

const isRouterCall = (node: AnyNode | undefined, ctx: ParseCtx): boolean =>
  node?.type === 'CallExpression' && (hasRole(node.callee, 'router', ctx) || hasRole(node.callee, 'router-handle', ctx))

/** A file that cannot be read can add a guard where the app has a router, a package where it is given one. */
const canAddGuard: NonNullable<ReachOptions['isPossible']> = ({ kind, file: at, given }, file) => {
  if (kind === 'given' || kind === 'opened') return (kind === 'given' && !appOf(file).complete) || isHeld(addsGuard, file)
  if (kind === 'package') return given?.some((arg) => isRouter(arg, at)) === true

  return appOf(file).files.some((one) => [...factsOf(one).modules].some((module) => [...(activeRegistries().exportRoles.get(module)?.values() ?? [])].includes('router')))
}

const isRouter = (node: AnyNode, file: RouteSource): boolean => madeByRole(node, ['router', 'router-handle'], file)

/** Whether `node` is what a call of a package's export with one of `roles` answers. */
const madeByRole = (node: AnyNode, roles: readonly ExportRole[], file: RouteSource): boolean =>
  valueOf(node, file)?.some((it) => it.node.type === 'CallExpression' && exportWithRole(it.node.callee as AnyNode, roles, it.file) !== undefined) === true

/** What the search for an added guard can end at; without any of it in the app there is nothing to search for. */
const addsOrHidesGuard: Finds = (node, file) =>
  addsGuard(node) || importsUnknown(node) || ((node.type === 'CallExpression' || node.type === 'NewExpression') && (node.arguments as AnyNode[]).some((arg) => isRouter(arg, file)))

/** `x.beforeEach`, `x['beforeEach']` and `{ beforeEach } = x`: a guard added to a router that exists. */
const addsGuard = (node: AnyNode): boolean =>
  node.type === 'MemberExpression'
    ? readName(node) === 'beforeEach'
    : node.type === 'ObjectPattern' && ((node.properties as AnyNode[] | undefined) ?? []).some((p) => p.type === 'Property' && staticPropKey(p) === 'beforeEach')

/**
 * Guards added after the router is created: `router.beforeEach(guard)`, however the router is named, and a function that
 * does it for the router it is given or finds itself (`useRouter()`, `getActiveRouter()`). Native routers take their
 * guards from the config only, so this is refused.
 */
function refuseImperativeGuards(program: AnyNode, ctx: ParseCtx): void {
  const isOwnImport = (b: ReturnType<ModuleParseContext['binding']>): boolean => b?.kind === 'import' && !b.module.startsWith('@pyreon/')
  if (!/\b(?:beforeEach|createRouter|useRouter|getActiveRouter)\b/.test(ctx.source) && ![...ctx.moduleBindings.values()].some(isOwnImport)) return
  const web = webOnlyNodes(program)
  const refuse = (node: AnyNode, why: string): never => {
    throw new Error(`[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: router \`beforeEach\` cannot be lowered to iOS/Android: ${why} ${GUARDS_IN_CONFIG}`)
  }
  const refuseAdded = (node: AnyNode, what: string, { found, unknown }: Answer): never => {
    if (found !== undefined) return refuse(node, `${what} adds a guard to the router (${placeOf(found)}).`)
    if (unknown!.kind !== 'file') return refuse(node, `${what} may add a guard to the router: ${unknown!.why} (${placeOf(unknown!)}).`)
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: ${unknown!.why} (${placeOf(unknown!)}). What it runs can decide who sees a page, so the app is not compiled to iOS/Android without it. ${ADVICE.file}`,
    )
  }
  containsNode(program, (n) => !web.has(n) && addsGuard(n) && refuse(n, 'it adds a guard to a router that exists.'))
  const routers = new Set<string>()
  const holdsRouter = (value: AnyNode | undefined): boolean => {
    const node = unwrapTypeLayers(value)
    if (node?.type === 'Identifier') return routers.has(node.name as string)
    if (node?.type === 'ObjectExpression') return (node.properties as AnyNode[]).some((p) => holdsRouter(p.type === 'SpreadElement' ? p.argument : p.value))
    if (node?.type === 'ArrayExpression') return (node.elements as (AnyNode | null)[]).some((e) => holdsRouter(e ?? undefined))

    return isRouterCall(node, ctx)
  }
  // An alias can be declared from an alias, so the pass repeats until nothing is new.
  for (let known = -1; known !== routers.size; ) {
    known = routers.size
    containsNode(program, (n) => {
      if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && holdsRouter(n.init)) routers.add(n.id.name as string)

      return false
    })
  }
  // Code of another file can find the router itself, wherever this file runs it or hands it on.
  const own = ownSource(ctx)
  const { complete, broken, missing } = appOf(own)
  const canBeAdded = !complete || broken.length > 0 || missing.length > 0 || isHeld(addsOrHidesGuard, own)
  const added = canBeAdded ? reachedFrom(program, ctx, { skip: (n) => web.has(n), wholeFile: true, isPossible: canAddGuard }, addsGuard) : {}
  const isCallHere = (n: AnyNode): boolean => (n.type === 'CallExpression' || n.type === 'NewExpression') && !web.has(n)
  const addsGuardIn = (n: AnyNode): Answer => (isCallHere(n) ? reachedFrom(n, ctx, { isPossible: canAddGuard }, addsGuard) : {})
  containsNode(program, (n) => {
    if (!isCallHere(n)) return false
    const callee = unwrapTypeLayers(n.callee)!
    const root = rootIdentifier(callee)
    const binding = root === undefined ? undefined : ctx.moduleBindings.get(root)
    const given = ((n.arguments as AnyNode[] | undefined) ?? []).some((arg) => holdsRouter(arg.type === 'SpreadElement' ? arg.argument : arg))
    const guard = isAnswered(added) ? addsGuardIn(n) : {}
    // The call inside it that does so is the one to name (`onMount(() => { install() })`).
    if (isAnswered(guard) && !containsNode(Object.values(n), (inner) => isAnswered(addsGuardIn(inner)))) refuseAdded(n, `\`${sourceOf(callee, ctx)}\``, guard)
    if (given && binding?.kind === 'import' && isOwnImport(binding) && ctx.resolution !== undefined && !ctx.resolution.index.isAppImport(ctx.filename ?? '', binding.module)) {
      refuse(n, `the router is given to \`${sourceOf(callee, ctx)}\` from '${binding.module}', which the compiler cannot read, so it may add a guard.`)
    }

    return false
  })
  if (isAnswered(added)) refuseAdded(program, 'code this file uses', added)
}

/** The variable a callee starts from: `a` in `a`, `a.b` and `a.b.c`. */
function rootIdentifier(node: AnyNode): string | undefined {
  let at = unwrapTypeLayers(node)
  while (at?.type === 'MemberExpression') at = unwrapTypeLayers(at.object)

  return at?.type === 'Identifier' ? (at.name as string) : undefined
}

/** `Number.<name>` spellings that are the same function as the global `<name>` for a numeric argument. */
const NUMBER_NAMESPACE_ALIASES: ReadonlySet<string> = new Set(['isNaN', 'isFinite', 'parseInt', 'parseFloat'])

/**
 * Whether the file binds its own `Date` (a class, a const, an import), which the Date lowering must leave alone. On
 * Swift that binding arrives renamed `Date_` (`swift-reserved-rename.ts` runs before the parse), and it is still the
 * user's own `Date`: without the second spelling, `.getTime()` on the user's class lowered as a JS Date read.
 */
function dateIsShadowed(ctx: ParseCtx): boolean {
  ctx.dateShadowed ??= /\b(?:class|const|let|var|function|interface|type)\s+Date_?\b|\bimport\b[^;\n]*\bDate_?\b/.test(ctx.source)

  return ctx.dateShadowed
}

/** Globals an inline guard may read without capturing anything from the component. */
const GUARD_GLOBALS = new Set([
  'Math', 'Number', 'String', 'Boolean', 'JSON', 'Array', 'Object', 'Date', 'undefined', 'NaN', 'Infinity',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'console', 'Map', 'Set',
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError',
])

/**
 * A guard function, as a synthesized file-level helper. Returns its name, or `undefined` when it is a hook that cannot
 * be one (`rejectGuard`). A file-level function sees only its parameters and the module's own bindings, so a guard
 * that reads a local of the component creating the router (`isAuthed` from a hook) is refused: lowering it would read
 * nothing, or a module's binding of the same name. The parameter shape is settled later, with the named guards, in `lowerRouterGuards`.
 */
function guardHelper(fn: AnyNode, site: GuardSite, ctx: ParseCtx): string | undefined {
  if (fn.async === true) return rejectGuard(site, ASYNC_GUARD, ctx)
  if (fn.generator === true) return rejectGuard(site, 'a generator is not a guard.', ctx)
  const params = (fn.params as AnyNode[] | undefined) ?? []
  if (params.some((p) => p?.type !== 'Identifier')) {
    return rejectGuard(site, 'the parameters of an inline guard must be plain names (`(to) => …`, `(to, from) => …`).', ctx)
  }
  if (containsNode(fn.body, (n) => n.type === 'ThisExpression')) return rejectGuard(site, 'a native guard has no `this`.', ctx)
  const around = declarationsAround(ctx.programAst!, fn)
  const captured = [...freeNames(fn)].filter((n) => around.has(n) || (!ctx.moduleBindings.has(n) && !GUARD_GLOBALS.has(n)))
  if (captured.length > 0) {
    return rejectGuard(
      site,
      `an inline guard reads ${captured.map((n) => `\`${n}\``).join(', ')}, which ${captured.some((n) => around.has(n)) ? 'the component declares' : 'is not a parameter or a module-level name'}, and a ` +
        `native guard runs outside the component. Move that state to module level or a store` +
        (site.route === undefined ? '.' : `, or write a single expression that does not read the route (\`beforeEnter: () => isAllowed()\`).`),
      ctx,
    )
  }
  // Numbered within THIS file (never a module-level counter: the name would then depend on how many files the
  // process compiled before, and the same source would emit differently run to run).
  const name = `__pyreonGuard${ctx.helperFns.filter((h) => h.name.startsWith('__pyreonGuard')).length}`
  ctx.guardNodes.set(guardKey(site.field, site.route, name), fn)
  ctx.helperFns.push(tryFunctionDecl(name, fn, ctx))

  return name
}

/** Every name a binding pattern declares (`a`, `{ b, c: d }`, `[e, ...f]`, `g = 1`). */
function bindingNames(pattern: AnyNode | undefined, out: Set<string>): void {
  if (!pattern) return
  if (pattern.type === 'Identifier') out.add(pattern.name as string)
  else if (pattern.type === 'ObjectPattern') {
    for (const p of (pattern.properties as AnyNode[] | undefined) ?? []) bindingNames(p.type === 'RestElement' ? p.argument : p.value, out)
  } else if (pattern.type === 'ArrayPattern') {
    for (const e of (pattern.elements as AnyNode[] | undefined) ?? []) bindingNames(e, out)
  } else if (pattern.type === 'RestElement') bindingNames(pattern.argument, out)
  else if (pattern.type === 'AssignmentPattern') bindingNames(pattern.left, out)
}

type FunctionDecl = Extract<DeclIR, { kind: 'function' }>

/** Read a node with `read`, remembering on it what of it did not lower (`followGuard` looks there). */
function recordingLosses<T>(ctx: ParseCtx, read: () => T): T {
  const mark = ctx.warnings.length
  const node = read()
  if (typeof node === 'object' && node !== null) recordUnlowered(node, ctx.warnings.slice(mark))

  return node
}

function forEachRoute(routes: readonly RouteIR[], visit: (route: RouteIR) => void): void {
  for (const route of routes) {
    visit(route)
    if (route.children !== undefined) forEachRoute(route.children, visit)
  }
}

/** Every guard and hook of a router, with the site its errors name. `lower` replaces one, or leaves it out. */
function mapRouterGuards(
  decl: Extract<DeclIR, { kind: 'router' }>,
  ctx: ParseCtx,
  lower: (guard: RouteGuardIR, site: GuardSite) => RouteGuardIR | undefined,
): void {
  const siteOf = (field: string, route: string | undefined, guard: RouteGuardIR): GuardSite => ({
    field,
    route,
    node: (guard.kind === 'fn' ? ctx.guardNodes.get(guardKey(field, route, guard.name)) : undefined) ?? ctx.guardNodes.get(guardKey(field, route))!,
  })
  const mapAll = (guards: readonly RouteGuardIR[], field: string, route?: string): RouteGuardIR[] =>
    guards.flatMap((g) => lower(g, siteOf(field, route, g)) ?? [])
  const zeroArg = new Set<string>()
  for (const field of ['beforeEach', 'afterEach'] as const) {
    if (decl[field] === undefined) continue
    const names = mapAll(decl[field].map((name): RouteGuardIR => ({ kind: 'fn', name })), field).flatMap((g) => {
      if (g.kind !== 'fn') return []
      if (g.zeroArg === true) zeroArg.add(g.name)

      return [g.name]
    })
    if (names.length > 0) decl[field] = names
    else delete decl[field]
  }
  if (zeroArg.size > 0) decl.zeroArgGuards = [...zeroArg]
  forEachRoute(decl.routes ?? [], (route) => {
    if (route.guards !== undefined) route.guards = mapAll(route.guards, 'beforeEnter', route.path)
  })
}

/**
 * The guards of every router, shaped for native. A web guard is `(to, from) => boolean | …` over route OBJECTS; the
 * native routers call it with the target PATH. So `to.path` reads the path, an unused `from` is dropped (the native
 * call passes one argument), and a guard answers a boolean. Another member of `to` (`params`, `query`, `meta`), a read
 * of `from`, or a returned redirect has no native counterpart, and that guard is refused — never kept half-lowered.
 * Named and inline guards, on a route and on the router, go through the same pass, because they are the same thing.
 */
function lowerRouterGuards(components: readonly ComponentIR[], ctx: ParseCtx): Map<FunctionDecl, { site: GuardSite; declared: boolean }> {
  const toCheck = new Map<FunctionDecl, { site: GuardSite; declared: boolean }>()
  for (const component of components) {
    for (const decl of component.decls) {
      if (decl.kind !== 'router') continue
      mapRouterGuards(decl, ctx, (guard, site) => {
        if (guard.kind === 'expr') return guard
        const fn = guardFunction(guard.name, site, component, components, ctx)
        if (fn === undefined) return undefined
        // A hook of another file or of the component is passed on as it is written.
        if (fn === 'as written') return guard
        const declared = fn.returnType.kind === 'boolean'
        if (!lowerGuardFn(fn, site, ctx)) {
          // A hook left out leaves nothing behind: its synthesized helper existed only to be this hook, and emitted
          // half-lowered it would not compile. A named function is the author's own and stays.
          if (fn.name.startsWith('__pyreonGuard')) ctx.helperFns.splice(ctx.helperFns.indexOf(fn), 1)

          return undefined
        }
        if (!HOOK_FIELDS.has(site.field) && !toCheck.has(fn)) toCheck.set(fn, { site, declared })

        return { kind: 'fn', name: fn.name, ...(fn.params.length === 0 ? { zeroArg: true } : {}) }
      })
    }
  }

  return toCheck
}

/** Why a guard cannot read `name` of this file: a statement that native leaves out gives it another value. */
function writtenLater(name: string, ctx: ParseCtx): string | undefined {
  const statement = writtenAtLoad(name, ownSource(ctx))

  return statement === undefined
    ? undefined
    : `\`${name}\`, which it reads, gets another value from a statement of the module (${placeOf(statement)}), and that does not run on iOS/Android. Give it the value where it is declared.`
}

/** The file-level function a guard name stands for. */
function guardFunction(
  name: string,
  site: GuardSite,
  component: ComponentIR,
  components: readonly ComponentIR[],
  ctx: ParseCtx,
): FunctionDecl | 'as written' | undefined {
  const isHook = HOOK_FIELDS.has(site.field)
  const inline = site.route === undefined ? `\`${site.field}: [() => ${name}()]\`` : `\`${site.field}: () => ${name}()\``
  if (component.decls.some((d) => 'name' in d && d.name === name) || declarationsAround(ctx.programAst!, site.node).has(name)) {
    if (isHook) return 'as written'

    return rejectGuard(
      site,
      `\`${name}\` belongs to the component \`${component.name}\`, and a native guard runs outside it. Declare it at module level` +
        (site.route === undefined ? '.' : `, or call it in an inline arrow: ${inline}.`),
      ctx,
    )
  }
  const helper = ctx.helperFns.find((h) => h.name === name)
  if (helper !== undefined) return helper
  if (components.some((c) => c.name === name)) {
    return rejectGuard(site, `\`${name}\` is read as a component or a hook. Give it a guard's name and shape (\`function canEnter(to) { … }\`).`, ctx)
  }
  const binding = ctx.moduleBindings.get(name)
  if (binding?.kind === 'import') {
    if (isHook) return 'as written'

    const withPath = site.route === undefined ? `\`${site.field}: [(to): boolean => ${name}(to.path)]\`` : `\`${site.field}: (to): boolean => ${name}(to.path)\``

    return rejectGuard(site, `\`${name}\` is imported from \`${binding.module}\`, and a native guard receives the target path, not the route object. Call it in an inline guard: ${inline}, or ${withPath} with a function that takes the path.`, ctx)
  }
  const written = isHook ? undefined : writtenLater(name, ctx)
  if (written !== undefined) return rejectGuard(site, written, ctx)
  // A module-level `const guard = () => …` / `= function () { … }` is a closure natively, so its guard is a function of
  // its own.
  for (const node of (ctx.programAst?.body as AnyNode[] | undefined) ?? []) {
    for (const d of topLevelDeclarators(node as AstNode) as readonly AnyNode[]) {
      const init = d.id?.name === name ? unwrapTypeLayers(d.init as AnyNode | undefined) : undefined
      if (init?.type !== 'ArrowFunctionExpression' && init?.type !== 'FunctionExpression') continue
      const mark = ctx.warnings.length
      const helperName = guardHelper(init, site, ctx)
      ctx.warnings.length = isHook ? ctx.warnings.length : mark

      return helperName === undefined ? undefined : ctx.helperFns.find((h) => h.name === helperName)
    }
  }
  if (isHook) return 'as written'

  return rejectGuard(site, `\`${name}\` is not a function this file declares in a form the compiler lowers. Declare it at module level: \`function ${name}(to: { path: string }): boolean { … }\`.`, ctx)
}

/** Whether a returned expression can evaluate to a string literal — through `? :` branches and `&&` / `||` / `??`. */
function returnsString(e: unknown): boolean {
  const x = e as { kind?: string; value?: unknown; then?: unknown; otherwise?: unknown; left?: unknown; right?: unknown }
  if (x?.kind === 'literal') return typeof x.value === 'string'
  if (x?.kind === 'ternary') return returnsString(x.then) || returnsString(x.otherwise)
  if (x?.kind === 'logical') return returnsString(x.left) || returnsString(x.right)

  return false
}

function lowerGuardFn(fn: FunctionDecl, site: GuardSite, ctx: ParseCtx): boolean {
  const label = fn.name.startsWith('__pyreonGuard') ? 'an inline guard' : `guard \`${fn.name}\``
  const drop = (why: string): false => rejectGuard(site, `${label} ${why}`, ctx) ?? false
  if (fn.async === true) return drop('is async; a native guard answers synchronously. Load the state first, and read it here.')
  const to = fn.params[0]?.name
  const from = fn.params[1]?.name
  if (fn.params.length > 2) return drop('takes more than (to, from).')
  // `(to: string)` is a guard written for native alone; every other parameter is the web's route object.
  const takesPath = fn.params[0]?.type.kind === 'string'
  const otherMembers = new Set<string>()
  let readsRoute = false
  let readsFrom = false
  let redirects = false
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    const n = node as Record<string, unknown>
    if (n.kind === 'member' && (n.object as { kind?: string; name?: string } | undefined)?.kind === 'identifier') {
      const obj = (n.object as { name: string }).name
      if (obj === to && n.property === 'path') {
        // `to.path` IS the native argument.
        Object.assign(n, { [BOUND]: bindingOf(n.object as ExprIR) })
        delete n.object
        delete n.property
        delete n.optional
        n.kind = 'identifier'
        n.name = to

        return
      }
      if (obj === to) otherMembers.add(String(n.property))
    } else if (n.kind === 'identifier' && to !== undefined && n.name === to) readsRoute = true
    if (n.kind === 'identifier' && from !== undefined && n.name === from) readsFrom = true
    if (n.kind === 'return' && n.expr !== undefined && returnsString(n.expr)) redirects = true
    for (const v of Object.values(n)) visit(v)
  }
  visit(fn.body)
  if (otherMembers.size > 0) {
    return drop(
      `reads ${[...otherMembers].map((m) => `\`${to}.${m}\``).join(', ')}; a native guard receives only the target path (\`${to}.path\`).`,
    )
  }
  if (readsRoute && !takesPath) return drop(`reads \`${to}\` itself; a native guard receives only the target path (\`${to}.path\`).`)
  if (readsFrom) return drop(`reads \`${from}\`; a native guard receives only the target.`)
  if (fn.params.length === 2) fn.params.length = 1
  if (fn.params[0] !== undefined) fn.params[0].type = { kind: 'string' }
  if (!HOOK_FIELDS.has(site.field)) {
    // A web guard may also return a redirect path (or nothing). Native answers allow/block only, so anything the body
    // can return that is not a boolean is refused by name rather than emitted into a `-> Bool` it cannot fit. Returning
    // nothing ALLOWS on the web (a bare `return`, `return undefined`, or falling off the end), so those return `true`.
    // What the other returns are is checked once every helper's return type is known (`checkGuardReturns`): a guard
    // returning `pathFor()` returns whatever that helper does.
    if (redirects) return drop(GUARD_NOT_BOOLEAN)
    fn.returnType = { kind: 'boolean' }
  } else if (fn.returnType.kind === 'unknown') runForEffect(fn.body)

  return true
}

const GUARD_NOT_BOOLEAN =
  'can return something other than true / false; a native guard answers allow or block. Return a boolean, and navigate with `router.replace(…)` where the state changes.'

/** Nobody reads what a hook returns: `(to) => track(to.path)` runs the call, whatever its type. */
function runForEffect(body: StatementIR[]): void {
  const visit = (list: StatementIR[]): void => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      if (s.kind === 'return' && s.expr !== undefined) {
        const last = list === body && i === body.length - 1
        list.splice(i, 1, { kind: 'expr', expr: s.expr }, ...(last ? [] : [{ kind: 'return' as const }]))
      }
      for (const child of childStatementLists(s)) visit(child)
    }
  }
  visit(body)
}

/** A guard's bare `return` / `return undefined` returns `true`, and so does a body that can end without returning. */
function allowWhenNothingIsReturned(body: StatementIR[]): void {
  const allow = (): Extract<StatementIR, { kind: 'return' }> => ({ kind: 'return', expr: { kind: 'literal', value: true } })
  const visit = (list: StatementIR[]): void => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      if (s.kind === 'return' && (s.expr === undefined || (s.expr.kind === 'literal' && s.expr.value === null && s.expr.undefined === true))) {
        list[i] = allow()
      }
      for (const child of childStatementLists(s)) visit(child)
    }
  }
  visit(body)
  if (!alwaysReturns(body)) body.push(allow())
}

/**
 * The second half of a guard function's lowering, run once every helper's return type is inferred: each return must be
 * a boolean. `inferReturnType` sees through calls to other helpers now, so `return pathFor()` (a path) is refused like
 * `return '/login'`. A result the compiler cannot type (a call into another file) is left to the native build, which
 * accepts nothing but a boolean from a function declared to return one; without the author's own `: boolean` it is named.
 */
function checkGuardReturns(guards: ReadonlyMap<FunctionDecl, { site: GuardSite; declared: boolean }>, ctx: ParseCtx, inferCtx: InferenceCtx): void {
  for (const [fn, { site, declared }] of guards) {
    const allowing = cloneIr(fn.body)
    allowWhenNothingIsReturned(allowing)
    const result = inferReturnType(fn.params, allowing, inferCtx).kind
    const label = fn.name.startsWith('__pyreonGuard') ? 'an inline guard' : `guard \`${fn.name}\``
    if (result !== 'boolean' && result !== 'unknown') {
      rejectGuard(site, `${label} ${GUARD_NOT_BOOLEAN}`, ctx)
      continue
    }
    if (result === 'unknown' && !declared) {
      ctx.warnings.push(
        `[pyreon-native] ${guardSiteName(site)}: the compiler cannot tell what ${label} returns, and the native build fails if it is not a boolean. If it is a boolean, annotate it: \`(to): boolean => …\`; otherwise return a comparison.`,
      )
    }
    fn.body = allowing
  }
}

/** A function at file level names nothing a component declares. */
const NO_LOCALS: ReadonlyMap<string, object> = new Map()

/** What a guard cannot run although it lowers: a `JSON.parse` no position gave a type, and anything that waits. */
function lostToAGuard(node: object): string | undefined {
  if ((node as { kind?: unknown }).kind !== 'await') return untypedJsonParse(node)

  return 'It waits (`await`), and a native guard answers synchronously. Load the state first, and read it here.'
}

/**
 * The third: every declaration a guard reaches lowers completely, or the guard is refused with what the parser said
 * about it (`guard-reach.ts`). Names it reads from other files are returned for `compiler.ts`, which holds those files
 * to the same rule. `roots` are the names a guard in another file reads from this one.
 */
function checkGuardBodies(
  file: Pick<ParseResult, 'components' | 'moduleDecls' | 'moduleItems' | 'enums' | 'structs'>,
  roots: readonly GuardRead[],
  ctx: ParseCtx,
  componentCtx: (c: ComponentIR) => InferenceCtx,
): GuardReads | undefined {
  const reads = new Map<string, { from: string; words: Set<string> }>()
  const spelled = new Set<string>()
  const items = new Map(file.moduleItems.map((item) => [item.name, item]))
  const fileDecls = new Map<string, object>([...file.moduleDecls, ...ctx.helperFns].map((d) => [d.name, d]))
  const declared = new Set([...fileDecls.keys(), ...items.keys(), ...[...file.enums, ...file.structs].map((t) => t.name)])
  const follow = (root: unknown, local: ReadonlyMap<string, object>, refuse: (why: string) => void, from?: GuardRead): void => {
    const { lost, names, words } = followGuard(root, { local, decls: fileDecls, items }, lostToAGuard, from?.words)
    if (lost !== undefined) {
      const own = lost.name === undefined || lost.name === from?.name || lost.name.startsWith('__pyreonGuard')
      refuse(own ? unloweredPart(lost.warnings) : `\`${lost.name}\`, which it runs, does not lower completely. ${lost.warnings.join(' ')}`)
    }
    for (const word of words) spelled.add(word)
    for (const name of names) {
      const written = declared.has(name) ? writtenLater(name, ctx) : undefined
      if (written !== undefined) refuse(written)
      const binding = fileDecls.has(name) ? undefined : ctx.moduleBindings.get(name)
      if (binding?.kind === 'import') reads.set(name, { from: binding.module, words: new Set([...(reads.get(name)?.words ?? []), ...words]) })
      else if (binding !== undefined && !declared.has(name)) {
        refuse(`\`${name}\`, which it reads, has no native form. Declare it as a function (\`function ${name}(…) { … }\`) or a constant the compiler lowers.`)
      }
    }
  }
  for (const { name: asExported, words } of roots) {
    const name = ctx.ownNames.has(asExported) ? ownName(asExported) : asExported
    const refuse = (why: string): never => {
      throw new Error(`[Pyreon] ${ctx.filename ?? 'input.tsx'}: \`${name}\`, which a route guard reads, cannot be lowered to iOS/Android: ${why}`)
    }
    if (!declared.has(name)) refuse('it has no native form. Declare it as a function or a constant the compiler lowers.')
    follow({ kind: 'identifier', name }, NO_LOCALS, refuse, { name, words })
  }
  for (const component of file.components) {
    const local = new Map<string, object>()
    for (const d of component.decls) if (d.kind !== 'router' && 'name' in d) local.set(d.name, d)
    for (const decl of component.decls) {
      if (decl.kind !== 'router') continue
      mapRouterGuards(decl, ctx, (guard, site) => {
        if (HOOK_FIELDS.has(site.field)) return guard
        if (guard.kind === 'expr' && notBoolean(guard.expr, componentCtx(component))) return rejectGuard(site, GUARD_NOT_BOOLEAN, ctx)
        const refuse = (why: string): unknown => rejectGuard(site, why, ctx)
        if (guard.kind === 'fn') follow({ kind: 'identifier', name: guard.name }, NO_LOCALS, refuse)
        else follow(guard.expr, local, refuse)

        return guard
      })
    }
  }

  return spelled.size === 0 ? undefined : { imports: [...reads].map(([name, { from, words }]) => ({ name, from, words: [...words].sort() })), words: spelled }
}

/** Whether an expression's value is known to be something other than a boolean, in any of its branches. */
function notBoolean(e: ExprIR, inferCtx: InferenceCtx): boolean {
  if (e.kind === 'ternary') return notBoolean(e.then, inferCtx) || notBoolean(e.otherwise, inferCtx)
  if (e.kind === 'logical') return notBoolean(e.left, inferCtx) || notBoolean(e.right, inferCtx)
  const type = inferType(e, inferCtx)

  return type.kind !== 'boolean' && type.kind !== 'unknown'
}

/**
 * The array literal inside `tabs: routerTabs([...])`, or undefined (with a
 * warning naming the fix) for any other shape. A bare array is the pre-0.54
 * form, which the web router now throws on.
 */
function routerTabsArray(raw: AnyNode | undefined, warnings: string[]): AnyNode | undefined {
  if (raw?.type === 'ArrayExpression') {
    warnings.push(
      '[pyreon-native] createRouter `tabs` takes `routerTabs([...])` from @pyreon/router, not a bare array (the web router throws on one; `pyreon upgrade` rewrites it). Per-tab stacks are DROPPED here, so every route pushes onto one stack.',
    )

    return undefined
  }
  const callee = raw?.type === 'CallExpression' ? (raw.callee as AnyNode | undefined) : undefined
  const arg =
    callee?.type === 'Identifier' && callee.name === 'routerTabs'
      ? ((raw!.arguments as AnyNode[] | undefined)?.[0] as AnyNode | undefined)
      : undefined
  if (arg?.type === 'ArrayExpression') return arg
  warnings.push(
    '[pyreon-native] createRouter `tabs` must be `routerTabs([...])` with an array LITERAL of `{ name, root }` objects on iOS/Android — the router is built with them at compile time. Per-tab stacks are DROPPED here, so every route pushes onto one stack.',
  )

  return undefined
}

/**
 * `createRouter({ tabs: routerTabs([{ name: 'feed', root: '/feed' }, …]) })` →
 * the tab list, or undefined when the config has no `tabs`. The argument of
 * `routerTabs` must be an array literal and every entry an object LITERAL with
 * string-literal `name` and `root`: the native router is constructed with them
 * and each `<Tab value>` is matched against `name` at compile time. Anything
 * else is NAMED and dropped — a tab silently missing from the router would
 * push every one of its routes into another tab. A bare array (the pre-0.54
 * shape) is refused the same way, since the web router throws on it.
 */
function tryExtractRouterTabs(arg: AnyNode | undefined, warnings: string[]): { name: string; root: string }[] | undefined {
  if (!arg || arg.type !== 'ObjectExpression') return undefined
  const prop = (arg.properties as AnyNode[] | undefined)?.find((p) => p?.type === 'Property' && staticPropKey(p) === 'tabs')
  if (!prop) return undefined
  const value = routerTabsArray(prop.value as AnyNode | undefined, warnings)
  if (value === undefined) return undefined
  const out: { name: string; root: string }[] = []
  const literal = (obj: AnyNode, key: string): string | undefined => {
    const p = (obj.properties as AnyNode[] | undefined)?.find((x) => x?.type === 'Property' && staticPropKey(x) === key)
    const v = p?.value as AnyNode | undefined
    if (v?.type === 'Literal' && typeof v.value === 'string') return v.value as string
    if (v?.type === 'TemplateLiteral' && (v.expressions as unknown[]).length === 0) {
      return ((v.quasis as AnyNode[])[0]?.value as { cooked?: string } | undefined)?.cooked
    }

    return undefined
  }
  for (const el of (value.elements as AnyNode[] | undefined) ?? []) {
    const name = el?.type === 'ObjectExpression' ? literal(el, 'name') : undefined
    const root = el?.type === 'ObjectExpression' ? literal(el, 'root') : undefined
    if (name === undefined || root === undefined) {
      warnings.push(
        '[pyreon-native] createRouter `tabs`: each entry must be `{ name: \'…\', root: \'/…\' }` with string-literal name and root — this tab is DROPPED on iOS/Android.',
      )
      continue
    }
    if (out.some((t) => t.name === name)) {
      warnings.push(`[pyreon-native] createRouter \`tabs\`: a second tab named ${JSON.stringify(name)} is DROPPED — tab names must be distinct.`)
      continue
    }
    out.push({ name, root })
  }

  return out.length > 0 ? out : undefined
}

/**
 * `createRouter({ mode: 'memory', initialEntries, initialIndex })`. `mode` needs nothing: the native routers are
 * in-memory stacks already, whatever the web mode. The start position has no native counterpart (the router opens on
 * its root route), so it is NAMED here rather than dropped silently.
 */
function warnRouterStartPosition(arg: AnyNode | undefined, warnings: string[]): void {
  if (!arg || arg.type !== 'ObjectExpression') return
  const keys = ((arg.properties as AnyNode[] | undefined) ?? [])
    .filter((p) => p?.type === 'Property')
    .map((p) => staticPropKey(p))
    .filter((k) => k === 'initialEntries' || k === 'initialIndex')
  if (keys.length === 0) return
  warnings.push(
    `[pyreon-native] createRouter ${keys.map((k) => `\`${k}\``).join(' / ')} (the web memory router's start position) is IGNORED on iOS/Android — the native router always opens on its root route with an empty stack. Navigate from the root page (\`useNavigate()\`) if it must start deeper.`,
  )
}

/**
 * Parse a literal array of route-config objects into RouteIR[]. Shared by
 * the top-level `routes:` extraction and the nested `children:` recursion
 * (Phase 3 nested routes). A route the compiler cannot read may carry a
 * guard, so it is refused (`guardedFields`); one it can read but cannot render
 * (no static `path`, nothing to show) bails the WHOLE array to null with a
 * warning — the compiler never emits a partial route table.
 */
function parseRouteArray(arr: AnyNode, ctx: ParseCtx): RouteIR[] | null {
  const unreadable = (node: AnyNode, what: string): never => {
    throw new Error(
      `[Pyreon] ${ctx.filename ?? 'input.tsx'}:${locOf(node, ctx)}: ${what} cannot be lowered to iOS/Android: the native router is built at compile time, and what the compiler cannot read may carry a guard. Write each route as an inline \`{ path, component }\` object in an array literal.`,
    )
  }
  if (arr.type !== 'ArrayExpression') unreadable(arr, `the route list \`${sourceOf(arr, ctx)}\``)
  const out: RouteIR[] = []
  for (const item of (arr.elements as (AnyNode | null)[] | undefined) ?? []) {
    const el = unwrapTypeLayers(item ?? undefined)
    if (el?.type !== 'ObjectExpression') unreadable(item ?? arr, item === null ? 'an empty slot in a route list' : `the route \`${sourceOf(item!, ctx)}\``)
    const fields = guardedFields(el!, 'a `createRouter` route', ctx)
    // A shared constant (`path: ADMIN_PATH`) is as static as an inline literal, and is the ordinary way to
    // write a path that a guard or a `navigate()` call also names.
    const pathNode = unwrapTypeLayers(fields.get('path'))
    const path = staticStringArg(pathNode, ctx) ?? undefined
    const unresolvedPath = path === undefined && pathNode !== undefined ? sourceOf(pathNode, ctx) : undefined
    let component: ExprIR | undefined
    let redirect: string | undefined
    let guards: RouteGuardIR[] = []
    let children: RouteIR[] | undefined
    let loader: ExprIR | undefined
    let loaderUsesParams = false
    for (const [key, value] of fields) {
      const site: GuardSite = { field: key, route: path ?? unresolvedPath ?? '(no path)', node: value }
      const natively = EXIT_FIELDS.get(key)
      if (natively !== undefined) refuseLoaderExit(value, site, natively, ctx)
      if (key === 'component') {
        component = parseExpr(value, ctx)
      } else if (key === 'redirect') {
        const target = unwrapTypeLayers(value)
        if (isNullishLiteral(target)) continue
        const resolved = staticStringArg(target, ctx)
        if (resolved === null) {
          rejectGuard(
            site,
            `\`${sourceOf(target!, ctx)}\` is not a path known at compile time, and a native redirect is resolved there. Use a string literal or a module-level \`const X = '/path'\`; where the target depends on state, guard the route with \`beforeEnter\`.`,
            ctx,
          )
        }
        redirect = resolved!
      } else if (key === 'beforeEnter') {
        guards = parseGuards(value, site, ctx)
      } else if (key === 'middleware') {
        refuseMiddleware(site, ctx)
      } else if (key === 'beforeLeave') {
        if (!isNullishLiteral(unwrapTypeLayers(value))) rejectGuard(site, 'a native router has no hook for leaving a route.', ctx)
      } else if (key === 'children') {
        // Phase 3 nested routes — recurse into the child array. One with a route
        // the compiler cannot render yields null → treated as no children
        // (the parent still needs its own component to render something).
        const list = unwrapTypeLayers(value)
        const parsed = isNullishLiteral(list) ? null : parseRouteArray(list!, ctx)
        if (parsed !== null && parsed.length > 0) children = parsed
      } else if (key === 'loader') {
        // Phase 3 — per-route data loader. EXPRESSION-body arrows only; the
        // body becomes the runtime load closure fired once on the route's
        // appear (→ `setLoaderData`). Two shapes:
        //   - `() => fetchAll()`            (zero-param)
        //   - `(ctx) => …ctx.params.id…`    (param-using — lowered: every
        //      `ctx.params.X` becomes `params["X"]`, read from the dispatch
        //      branch's `matchPath(path, "/x/:id")` binding; sets
        //      `loaderUsesParams` so the emitter binds `params`).
        // A block-body loader needs statement emit (later arc) and a `ctx`
        // used for anything OTHER than `ctx.params` (e.g. `ctx.request`) has
        // no value source — both leave `loader` undefined + warn (the route
        // renders with no loader; `useLoaderData()` returns nil).
        const v = unwrapTypeLayers(value)
        if (v !== undefined && !isNullishLiteral(v) && v.type !== 'ArrowFunctionExpression') {
          ctx.warnings.push(
            `Route \`loader\` for ${path !== undefined ? `route "${path}"` : 'a route'} is not an inline arrow, so this route emits with NO loader. Call the function from one: \`loader: () => load()\`.`,
          )
        }
        if (v?.type === 'ArrowFunctionExpression') {
          const paramCount = Array.isArray(v.params) ? v.params.length : 0
          const ctxName =
            paramCount > 0 && v.params[0]?.type === 'Identifier'
              ? (v.params[0].name as string)
              : undefined
          if (v.body?.type === 'BlockStatement') {
            ctx.warnings.push(
              `Route \`loader\` for ${path !== undefined ? `route "${path}"` : 'a route'} is a block-body arrow — v1 extracts only expression-body arrows (\`() => fetchAll()\`); this route emits with NO loader. Use the expression-body form or move the logic into a named function called from an expression-body arrow.`,
            )
          } else if (paramCount > 1 || (paramCount === 1 && ctxName === undefined)) {
            ctx.warnings.push(
              `Route \`loader\` for ${path !== undefined ? `route "${path}"` : 'a route'} has an unsupported parameter shape — v1 supports zero-param (\`() => fetchAll()\`) or a single \`(ctx) => …ctx.params.x…\` reader; this route emits with NO loader.`,
            )
          } else if (v.body && ctxName !== undefined) {
            // `(ctx) => …` — parse, then lower `ctx.params.x` → `params["x"]`.
            const lowered = lowerRouteParams(parseExpr(v.body, ctx), ctxName)
            if (lowered.residualCtx) {
              ctx.warnings.push(
                `Route \`loader\` for ${path !== undefined ? `route "${path}"` : 'a route'} reads \`${ctxName}\` for something other than \`${ctxName}.params.*\` — v1 only threads route params into a loader; this route emits with NO loader. Move other context into the component or a named function.`,
              )
            } else {
              loader = lowered.expr
              loaderUsesParams = lowered.usesParams
            }
          } else if (v.body) {
            // Zero-param expression-body loader (unchanged).
            loader = parseExpr(v.body, ctx)
          }
        }
      }
      else if (LEFT_OUT_FIELDS.has(key) && !isNullishLiteral(unwrapTypeLayers(value))) {
        ctx.warnings.push(`[pyreon-native] ${guardSiteName(site)} has no native form and is left out on iOS/Android: ${LEFT_OUT_FIELDS.get(key)}`)
      }
      // Other RouteRecord fields (name, meta, etc.) are intentionally
      // ignored — the rest extends when a real app needs it.
    }
    // A route must render SOMETHING: its own component, a redirect target,
    // OR child routes (a pure layout grouping with no index component).
    // The compiler never emits a partial route table, so any route it cannot read costs the WHOLE router its
    // dispatch. That must be loud: it used to be silent, and a single `path: SOME_CONST` shipped a router that
    // rendered only its home page on both native targets.
    if (path === undefined) {
      ctx.warnings.push(
        unresolvedPath !== undefined
          ? `A \`createRouter\` route's \`path\` (\`${unresolvedPath}\`) is not a string known at compile time — the native router table is built statically, so this router has NO routes on iOS/Android. Use a string literal or a module-level \`const X = '/path'\`.`
          : 'A `createRouter` route has no `path` — the native router table needs one per route, so this router has NO routes on iOS/Android.',
      )

      return null
    }
    if (component === undefined && redirect === undefined && children === undefined) {
      ctx.warnings.push(
        `\`createRouter\` route "${path}" has no \`component\`, literal \`redirect\` or \`children\` the native router can render, so this router has NO routes on iOS/Android.`,
      )

      return null
    }
    const route: RouteIR = { path }
    if (component !== undefined) route.component = component
    if (redirect !== undefined) route.redirect = redirect
    if (guards.length > 0) route.guards = guards
    if (children !== undefined) route.children = children
    if (loader !== undefined) route.loader = loader
    if (loaderUsesParams) route.loaderUsesParams = true
    out.push(route)
  }

  return out
}

/** `run` with every name that `bindings` declare hidden: in there it is that declaration, not the part of a service or store it names outside. */
function withoutAliases<T>(bindings: readonly AnyNode[], ctx: ParseCtx, run: () => T): T {
  const { pluginAliases, hookFieldAliases } = ctx
  ctx.pluginAliases = new Map(pluginAliases)
  ctx.hookFieldAliases = new Map(hookFieldAliases)
  const hide = (node: AnyNode | undefined): void => {
    if (!node) return
    if (node.type === 'Identifier') {
      ctx.pluginAliases.delete(node.name as string)
      ctx.hookFieldAliases.delete(node.name as string)
    } else if (node.type === 'AssignmentPattern') hide(node.left as AnyNode)
    else if (node.type === 'RestElement') hide(node.argument as AnyNode)
    else if (node.type === 'ArrayPattern')
      for (const element of node.elements as AnyNode[]) hide(element)
    else if (node.type === 'ObjectPattern')
      for (const prop of node.properties as AnyNode[])
        hide((prop.value ?? prop.argument) as AnyNode)
  }
  for (const binding of bindings) hide(binding)
  try {
    return run()
  } finally {
    ctx.pluginAliases = pluginAliases
    ctx.hookFieldAliases = hookFieldAliases
  }
}

/**
 * Parse `const fn = (params) => { body }` into a `function` DeclIR.
 * Handles both arrow body forms:
 *   - BlockStatement: multi-statement → StatementIR[] verbatim
 *   - Expression body: wraps in `[{ kind: 'return', expr }]`
 */
function tryFunctionDecl(
  name: string,
  arrow: AnyNode,
  ctx: ParseCtx,
): Extract<DeclIR, { kind: 'function' }> {
  return recordingLosses(ctx, () => withoutAliases((arrow.params as AnyNode[] | undefined) ?? [], ctx, () => tryFunctionDeclBody(name, arrow, ctx)))
}

function tryFunctionDeclBody(
  name: string,
  arrow: AnyNode,
  ctx: ParseCtx,
): Extract<DeclIR, { kind: 'function' }> {
  // Parse parameters with optional type annotations. TS params shape:
  // `(id: T, id2: T2)` where each param is an Identifier with
  // `typeAnnotation.typeAnnotation`.
  //
  // DESTRUCTURED params (`({ a, b }: T) => …`) lower like the hook-result
  // destructure: synthesize a positional param `__pN` (typed from the
  // pattern's annotation — a named type resolves to the declared struct) +
  // PREPEND `let a = __pN.a` per key to the body. So the body references
  // `a`/`b` exactly as written, against the same struct/field access the
  // single-param shape `(p: T) => p.a` already emits. Only all-simple
  // patterns (`{ k }` / renamed `{ k: local }`) lower; a rest element or a
  // nested pattern warns + is left un-destructured (the param still emits
  // so the function stays well-formed).
  const params: { name: string; type: TypeIR; defaultValue?: ExprIR | undefined }[] = []
  const destructurePrelude: StatementIR[] = []
  let synthParamIdx = 0
  for (const p of (arrow.params as AnyNode[] | undefined) ?? []) {
    if (p?.type === 'Identifier') {
      const paramName = p.name as string
      const annot = p.typeAnnotation?.typeAnnotation as AnyNode | undefined
      const base: TypeIR = annot ? parseTypeAnnotation(annot, ctx) : { kind: 'unknown' }
      if (p.optional === true && base.kind !== 'unknown' && !typeIsOptional(base)) {
        // A `format?: Formatter` param is OPTIONAL-typed and omittable at the
        // call site. Dropping the `?` emitted a required non-optional param —
        // every optional-passing caller then failed "must be unwrapped", and
        // every omitting caller failed on arity. Optional type + nil default
        // reproduces both halves of the TS contract natively.
        params.push({
          name: paramName,
          type: { kind: 'union', branches: [base, { kind: 'undefined' }] } as TypeIR,
          defaultValue: { kind: 'literal', value: null } as ExprIR,
        })
      } else {
        params.push({ name: paramName, type: base })
      }
    } else if (p?.type === 'AssignmentPattern' && p.left?.type === 'Identifier') {
      // A defaulted parameter (`places: number = 0`). Swift and Kotlin both
      // have native default parameters, so the default CROSSES rather than
      // being desugared — and dropping the case silently deleted the param
      // while the body kept reading it ("cannot find 'places' in scope" on
      // the real engine's `currency(symbol, places = 0)`).
      const left = p.left as AnyNode
      const paramName = left.name as string
      const annot = left.typeAnnotation?.typeAnnotation as AnyNode | undefined
      const defaultValue = parseExpr(p.right as AnyNode, ctx)
      const type: TypeIR = annot
        ? parseTypeAnnotation(annot, ctx)
        : inferTypeFromInitial(defaultValue)
      params.push({ name: paramName, type, defaultValue })
    } else if (p?.type === 'ObjectPattern') {
      const synthName = `__p${synthParamIdx++}`
      const annot = p.typeAnnotation?.typeAnnotation as AnyNode | undefined
      const type: TypeIR = annot ? parseTypeAnnotation(annot, ctx) : { kind: 'unknown' }
      params.push({ name: synthName, type })
      const props = (p.properties as AnyNode[] | undefined) ?? []
      const allSimple =
        props.length > 0 &&
        props.every(
          (pr) =>
            pr?.type === 'Property' &&
            staticPropKey(pr) !== undefined &&
            pr.value?.type === 'Identifier',
        )
      if (allSimple) {
        for (const pr of props) {
          const key = staticPropKey(pr as AnyNode) as string
          const local = (pr as AnyNode).value.name as string
          destructurePrelude.push({
            kind: 'let',
            name: local,
            expr: {
              kind: 'member',
              object: madeIdentifier(synthName),
              property: key,
            },
          })
        }
      } else {
        ctx.warnings.push(
          'Destructured parameter with a rest element / nested pattern was not lowered — use simple keys (`({ a, b }: T) => …`).',
        )
      }
    }
    // Array patterns + other shapes: skip (unchanged behavior).
  }

  // Return type annotation, if any. oxc carries it on `arrow.returnType.typeAnnotation`.
  const returnTypeNode = arrow.returnType?.typeAnnotation as AnyNode | undefined
  const returnType: TypeIR = returnTypeNode
    ? parseTypeAnnotation(returnTypeNode, ctx)
    : { kind: 'unknown' }

  const body = arrow.body as AnyNode
  let stmts: StatementIR[]
  if (body.type === 'BlockStatement') {
    stmts = parseBlockWithParams(body, params, ctx)
  } else {
    // Concise arrow body (`const fn = () => expr`): wrap as
    // `{ return expr }` for uniformity. The emitter pattern-matches
    // this case to emit `private func fn() -> T { expr }` without
    // the explicit `return` keyword on Swift.
    stmts = [{ kind: 'return', expr: parseExpr(body, ctx) }]
  }
  if (isVoidType(returnType)) stmts = bodyWithoutResult(stmts)

  typeNilLocalsFromReturn(stmts, returnType)

  // Prepend the destructure prelude (`let a = __pN.a`) so the body's
  // references to the destructured locals resolve.
  return {
    kind: 'function',
    name,
    params,
    returnType,
    body: destructurePrelude.length > 0 ? [...destructurePrelude, ...stmts] : stmts,
    ...(arrow.async === true ? { async: true } : {}),
  }
}

/** `value` of `value as T` or `value satisfies T`, which knows its type (`as const` names none). */
function withWrittenType(value: ExprIR, node: AnyNode, ctx: ParseCtx): ExprIR {
  if ((value.kind === 'object' || value.kind === 'array') && node.typeAnnotation?.typeName?.name !== 'const') recordWrittenType(value, parseTypeAnnotation(node.typeAnnotation, ctx))

  return value
}

/** A top-level `{}` that becomes a value: it has no native lowering (see its push site in `parseExpr`). */
const EMPTY_OBJECT_LITERAL_WARNING =
  'An EMPTY object literal `{}` has no native lowering — it emits `()` (Void on Swift), so the value is not an object on either target. Give the literal its fields (`{ name: "" }`), or model the state as separate signals.'

/**
 * The value a binding of type `type` starts with. `{}` for a record (`const r: Record<string, V> = {}`,
 * `signal<Record<string, V>>({})`) is an empty MAP on both targets, typed by the binding, not the Void value the
 * EMPTY-object warning is about, so that warning does not apply to it (#5022).
 */
function parseInitialOf(type: TypeIR, node: AnyNode, ctx: ParseCtx): ExprIR {
  const mark = ctx.warnings.length
  const init = parseExpr(node, ctx)
  if (unwrapOptionalType(type).kind === 'map' && init.kind === 'object' && init.fields.length === 0) {
    const at = ctx.warnings.indexOf(EMPTY_OBJECT_LITERAL_WARNING, mark)
    if (at !== -1) ctx.warnings.splice(at, 1)
  }

  return init
}

/**
 * An un-annotated `let u = undefined` (or `= null`) has no type of its own: Swift's bare `nil` needs a contextual
 * type and Kotlin types `null` as `Nothing?`, so `var u = nil` / `var u = null` did not compile, with no warning
 * (#5077). When the function returns the binding itself (`return u`) and declares an OPTIONAL return type, that type
 * is the binding's. The other source, the values later assigned to it, needs the inference and is read in
 * `seedHandlerLocals`; what neither types is warned by name by the emitters.
 */
function typeNilLocalsFromReturn(stmts: readonly StatementIR[], returnType: TypeIR): void {
  if (returnType.kind === 'unknown' || !typeIsOptional(returnType)) return
  const visit = (list: readonly StatementIR[]): void => {
    for (const s of list) {
      if (s.kind === 'let' && s.declaredType === undefined && nilLocalsReturned.has(s) && isNilLiteral(s.expr)) {
        s.declaredType = returnType
      }
      for (const child of childStatementLists(s)) visit(child)
    }
  }
  visit(stmts)
}

/** `undefined` / `null` as a literal initializer. */
function isNilLiteral(e: ExprIR): boolean {
  return e.kind === 'literal' && e.value === null
}

/**
 * Walk a BlockStatement's statements into a StatementIR[]. Handles
 * the four TodoMVC-relevant kinds (let / if / return / expr); other
 * statement types warn + drop.
 */
function parseStatementBlock(block: AnyNode, ctx: ParseCtx): StatementIR[] {
  const bindings = ((block.body as AnyNode[] | undefined) ?? []).flatMap((stmt) =>
    stmt.type === 'VariableDeclaration'
      ? ((stmt.declarations as AnyNode[] | undefined) ?? []).map((decl) => decl.id as AnyNode)
      : stmt.type === 'FunctionDeclaration'
        ? [stmt.id as AnyNode]
        : [],
  )

  ctx.statementBlockDepth = (ctx.statementBlockDepth ?? 0) + 1
  try {
    return withoutAliases(bindings, ctx, () => parseStatementBlockBody(block, ctx))
  } finally {
    ctx.statementBlockDepth = (ctx.statementBlockDepth ?? 1) - 1
  }
}

/** `scope`: the block the statements stand in, when `block` holds one of them only. */
function parseStatementBlockBody(block: AnyNode, ctx: ParseCtx, scope: AnyNode = block): StatementIR[] {
  const out: StatementIR[] = []
  for (const stmt of (block.body as AnyNode[] | undefined) ?? []) {
    // Multi-declarator (`const a = 1, b = 2`) → split into N single-decl
    // statements (Swift + Kotlin both emit one `let`/`val` per binding;
    // there is no combined-declarator form on either target). Re-parse each
    // declarator through the single-decl path so every binding shape it
    // already supports (incl. value inference) carries over verbatim.
    if (
      stmt.type === 'VariableDeclaration' &&
      ((stmt.declarations as AnyNode[])?.length ?? 0) > 1
    ) {
      // Each declarator re-enters THIS block walker (not bare parseStatement),
      // so a destructured declarator (`const n = 1, { b } = o`) takes the same
      // expansion / warning a lone `const { b } = o` does. Routed through
      // parseStatement it had no `.name` and was dropped with NO warning,
      // leaving every later read of `b` undeclared.
      for (const d of stmt.declarations as AnyNode[]) {
        out.push(
          ...parseStatementBlockBody(
            { type: 'BlockStatement', body: [{ ...stmt, declarations: [d] }] },
            ctx,
            scope,
          ),
        )
      }
      continue
    }
    const copies = stmt.type === 'VariableDeclaration' ? bindParts((stmt.declarations as AnyNode[])[0]!, stmt.kind as string, scope, ctx) : undefined
    if (copies !== undefined) {
      out.push(...copies)
      continue
    }
    // Body-local object destructure — `const { x, y } = <expr>` inside a
    // computed / function body. `parseStatement` drops it (the ObjectPattern
    // id has no `.name`). Expand here into block-scoped `let`s: a synthetic
    // container `let __pyDestrN = <expr>` + one `let <local> = __pyDestrN.<key>`
    // per key. These are real, properly-scoped block bindings (NOT the
    // component-level `hookFieldAliases` map, which would leak across sibling
    // computeds). Mirrors the component-level lowering in
    // tryDeclFromVarDeclarator. Rest / nested patterns bail the whole
    // expansion (allSimple guard) → fall through to the single-statement
    // warn-drop, never half-binding.
    if (
      stmt.type === 'VariableDeclaration' &&
      ((stmt.declarations as AnyNode[])?.length ?? 0) === 1 &&
      (stmt.declarations as AnyNode[])[0]?.id?.type === 'ObjectPattern' &&
      (stmt.declarations as AnyNode[])[0]?.init
    ) {
      const d = (stmt.declarations as AnyNode[])[0]!
      const props = (d.id.properties as AnyNode[] | undefined) ?? []
      const allSimple =
        props.length > 0 &&
        props.every(
          (p) =>
            p?.type === 'Property' &&
            staticPropKey(p) !== undefined &&
            p.value?.type === 'Identifier',
        )
      if (allSimple) {
        const synthName = `__pyDestr${ctx.hookDestructureCounter++}`
        out.push({ kind: 'let', name: synthName, expr: parseExpr(d.init as AnyNode, ctx) })
        for (const p of props) {
          const key = staticPropKey(p as AnyNode) as string
          const local = (p as AnyNode).value.name as string
          // A block-scoped local SHADOWS any component-scope alias of the
          // same name. The component classifier may have parsed this same
          // declarator earlier (before the helper path won) and registered
          // `local -> __pyDestrM.key` in the component-lifetime alias map —
          // without this delete, parseExpr's Identifier case rewrites later
          // reads to the STALE container (referenced but never declared:
          // "cannot find '__pyDestrM' in scope").
          ctx.hookFieldAliases.delete(local)
          out.push({
            kind: 'let',
            name: local,
            expr: {
              kind: 'member',
              object: madeIdentifier(synthName),
              property: key,
            },
          })
        }
        continue
      }
    }
    // Body-local ARRAY destructure — `const [a, b] = <expr>` (the parallel of
    // the object-destructure expansion above). `parseStatement` drops it (the
    // ArrayPattern id has no `.name`). Expand into a synthetic container `let
    // __pyDestrN = <expr>` + one indexed `let <local> = __pyDestrN[i]` per
    // element. Only the all-simple shape lowers — a hole (`[, b]` → null
    // element), rest (`[...r]`), default (`[a = 1]`), or nested pattern bails
    // the whole expansion (allSimple guard) → falls through to the single-
    // statement warn-drop, never a half-binding.
    if (
      stmt.type === 'VariableDeclaration' &&
      ((stmt.declarations as AnyNode[])?.length ?? 0) === 1 &&
      (stmt.declarations as AnyNode[])[0]?.id?.type === 'ArrayPattern' &&
      (stmt.declarations as AnyNode[])[0]?.init
    ) {
      const d = (stmt.declarations as AnyNode[])[0]!
      const els = (d.id.elements as (AnyNode | null)[] | undefined) ?? []
      const allSimple = els.length > 0 && els.every((el) => el?.type === 'Identifier')
      if (allSimple) {
        const synthName = `__pyDestr${ctx.hookDestructureCounter++}`
        out.push({ kind: 'let', name: synthName, expr: parseExpr(d.init as AnyNode, ctx) })
        els.forEach((el, i) => {
          // Same shadowing rule as the object arm above: the block-scoped
          // local must beat any stale component-scope alias for this name.
          ctx.hookFieldAliases.delete((el as AnyNode).name as string)
          out.push({
            kind: 'let',
            name: (el as AnyNode).name as string,
            expr: {
              kind: 'index',
              object: madeIdentifier(synthName),
              index: { kind: 'literal', value: i },
              destructured: true,
            },
          })
        })
        continue
      }
    }
    // A body-local destructure that did NOT match the all-simple expansions
    // above (nested `const {a:{b}} = o`, rest `const {a,...r}` / `[a,...r]`, or
    // default `const {a = 1}`) reaches here. `parseStatement` would SILENTLY
    // drop it (the ObjectPattern/ArrayPattern id has no `.name` → returns null),
    // leaving every later reference to the would-be locals UNBOUND → invalid
    // native code with NO warning (`var x: Any { b }` where `b` was never
    // declared). Fail LOUDLY instead, naming the escape hatch — zero silent
    // drops in the supported vocab. (Flat `const {x, y} = …` / `const [a, b]
    // = …` lower above; this only fires for the shapes that don't.)
    if (
      stmt.type === 'VariableDeclaration' &&
      ((stmt.declarations as AnyNode[])?.length ?? 0) === 1 &&
      ((stmt.declarations as AnyNode[])[0]?.id?.type === 'ObjectPattern' ||
        (stmt.declarations as AnyNode[])[0]?.id?.type === 'ArrayPattern') &&
      (stmt.declarations as AnyNode[])[0]?.init
    ) {
      ctx.warnings.push(
        'Nested / rest / default destructuring in a function body is not lowered to native — bind the fields explicitly (`const a = o().a; const b = a.b`). Only flat `const { x, y } = …` and `const [a, b] = …` lower.',
      )
      continue
    }
    // Statement-position comma operator (`a.set(1), b.set(2);`) — expand
    // each sub-expression into its own statement (the sequence value is
    // discarded here; only VALUE-position sequences keep the warning).
    if (
      stmt.type === 'ExpressionStatement' &&
      (stmt.expression as AnyNode | undefined)?.type === 'SequenceExpression'
    ) {
      for (const x of ((stmt.expression as AnyNode).expressions as AnyNode[]) ?? []) {
        out.push({ kind: 'expr', expr: parseExpr(x, ctx) })
      }
      continue
    }
    const parsed = parseStatement(stmt, ctx)
    if (parsed) {
      out.push(parsed)
      if (parsed.kind === 'let' && typeof stmt.start === 'number') statementOffsets.set(parsed, stmt.start as number)
    }
  }
  splitAbsenceGuards(out)
  foldAbsenceDefaults(out)
  markReassignedLocalsMutable(out)
  markMethodMutatedLocals(out)
  // Judged once per function or handler body (a nested block's writes reach locals of the body around it).
  const bodyLevel = (ctx.statementBlockDepth ?? 0) <= 1
  // A `push` / `unshift` whose result is used on a receiver no body local roots (a parameter, a prop, a constant): it
  // keeps the plain `append` / `add`, whose result is not the web's new length. One rooted at a local lowers in place
  // with the web's result (in-place-methods.ts; Kotlin names a local that is not a `MutableList` itself).
  for (const call of bodyLevel ? pushValueUses(out) : []) {
    if ((inPlaceLocals.get(call)?.length ?? 0) > 0) continue
    const method = call.kind === 'call' && call.callee.kind === 'member' ? String(call.callee.property) : 'push'
    const receiver = call.kind === 'call' && call.callee.kind === 'member' ? describeAccess(call.callee.object) : '…'
    const message =
      `${ctx.filename ?? 'input.tsx'}: The result of \`${receiver}.${method}(…)\` is used as a value. On the web it is the array's new ` +
      `length; Swift's \`append\` returns nothing and Kotlin's \`add\` returns \`true\`, so it does not lower. Call ` +
      `\`.${method}(…)\` as its own statement and read \`.length\` after it.`
    if (!ctx.warnings.includes(message)) ctx.warnings.push(message)
  }
  const verdict = bodyLevel
    ? aliasedValueLocalWarnings(out, {
        params: ctx.blockParams ?? new Set(),
        handles: ctx.referenceHandles ?? new Set(),
        collections: unshadowed(ctx.collectionBindings, ctx.blockParams, ctx.blockCollectionParams),
        arrays: unshadowed(ctx.arrayBindings, ctx.blockParams, ctx.blockArrayParams),
        collectionFields: ctx.blockCollectionFields,
        freshCollectionCalls: unshadowed(ctx.freshCollectionFunctions, ctx.blockParams, undefined),
        handedOnCollections: ctx.handedOnCollections,
      })
    : { warnings: [], errors: [] }
  // A `Map` / `Set` write the check could not prove reaches the only copy stops the compile: on iOS it would change a
  // copy with no sign of it (#5340, until reference semantics, #5305).
  if (verdict.errors.length > 0) throw new Error(verdict.errors.map((e) => `[Pyreon] ${ctx.filename ?? 'input.tsx'}: ${e}`).join('\n'))
  for (const w of verdict.warnings) {
    const message = `${ctx.filename ?? 'input.tsx'}: ${w}`
    if (!ctx.warnings.includes(message)) ctx.warnings.push(message)
  }
  applyDestructureAbsenceToLets(out, (s, m) => {
    const offset = statementOffsets.get(s)
    const where = offset === undefined ? '' : `${ctx.filename ?? 'input.tsx'}:${writtenLocation(ctx.source, offset).split(':')[0]}: `
    const message = `${where}${m}`
    if (!ctx.warnings.includes(message)) ctx.warnings.push(message)
  })

  return out
}

/**
 * The file's bindings of one kind a body sees, plus its own parameters of that kind. A parameter of the same name
 * shadows the file's binding (#5178): it is that kind only when its own type says so.
 */
function unshadowed(
  file: ReadonlySet<string> | undefined,
  params: ReadonlySet<string> | undefined,
  ofKind: ReadonlySet<string> | undefined,
): ReadonlySet<string> {
  return new Set([...[...(file ?? [])].filter((n) => params?.has(n) !== true), ...(ofKind ?? [])])
}

/** The source offset of each parsed `let`, for warnings that name where a binding is declared. */
const statementOffsets = new WeakMap<StatementIR, number>()

/**
 * Kotlin's List has no `add` — a local ARRAY literal that later receives a
 * mutating method (`push`/`pop`/`shift`/`unshift`/`splice`/`reverse`/`sort`/`fill`/`copyWithin`) must emit as
 * `mutableListOf`. Reassignment marking (`mutable`) cannot carry this: `val`
 * is correct for a list that mutates in place (idiomatic Kotlin), only the
 * LIST type must be mutable. Swift needs nothing (collection locals are
 * already `var` value types).
 */
function markMethodMutatedLocals(stmts: StatementIR[]): void {
  // A list changed in place is a Kotlin `mutableListOf`: a mutator on it (`xs.push(v)`) or an element write
  // (`xs[0] = v`, `xs[0]++`), anywhere in the body, closures included (the same write list as the `var` decision).
  // Every in-place method (`reverse` / `sort` / `fill` as well: they change the list itself, #5160).
  const names = new Set<string>()
  for (const w of allWrites(stmts)) {
    const t = w.target
    if (w.kind === 'mutator' && w.collection !== true && t.kind === 'identifier') names.add(t.name)
    if (w.kind !== 'mutator' && t.kind === 'index' && t.object.kind === 'identifier') names.add(t.object.name)
  }
  for (const st of stmts) {
    if (st.kind === 'let' && names.has(st.name)) st.methodMutated = true
  }
}

type LetStatement = Extract<StatementIR, { kind: 'let' }>

/** Statement keys that hold a nested statement LIST — walked as blocks, never as expressions. */
const NESTED_STATEMENT_KEYS = new Set(['then', 'elseBody', 'body', 'cases', 'catchBody', 'finallyBody'])

/**
 * Marks the local each write is rooted at (the innermost `let` of the name in `scopes`), from the ONE list of writes
 * (`write-sites.ts`) the ownership check reads too: a rebind (`x = v`, `x++`, `xs[i] = v`, `xs.push(v)`: a Swift
 * Array / `PyreonMap` is a value type, so a `let` rejects it) makes it `mutable`; a write through a property
 * (`o.tag = x`, #5128, `o.items.push(x)`, `o.n++` anywhere in an expression) puts it in `propertyWrittenLocals`: an
 * object is a struct VALUE natively, which Swift binds with `var` for the write to compile. Whether the write reaches
 * the only copy is `value-alias.ts`'s question, over the same list.
 */
function markWrites(writes: readonly WriteSite[], scopes: readonly Map<string, LetStatement[]>[], mutate: (name: string) => void): void {
  for (const w of writes) {
    // A `Map` / `Set` local is already a Swift `var` by its own lowering; `count.set(v)` on a signal is no write.
    if (w.kind === 'mutator' && w.collection === true) continue
    const r = writtenRoot(w)
    if (r === undefined) continue
    if (r.how === 'rebind') mutate(r.name)
    else markPropertyWrittenName(r.name, scopes)
  }
}

/**
 * Mark each `let` that is written after its declaration `mutable` (emitted `var`), resolving every write to the
 * declaration it actually targets — JavaScript's block scoping.
 *
 * Name-based marking was wrong in both directions of shadowing: a `const ddx` in one loop became `var` because an
 * unrelated `let ddx` in a sibling loop was reassigned, and swiftc warned "variable 'ddx' was never mutated" in every
 * app compiling the output. Resolving through the scope chain marks exactly the written binding. Within a block, every
 * declaration is in scope for every statement of the block (so a closure written before the `let` it assigns still
 * resolves to it); a loop variable, an arrow parameter, a catch parameter or a `declare` shadows like a `let` but
 * has nothing to mark.
 */
function markPropertyWrittenName(name: string, scopes: readonly Map<string, LetStatement[]>[]): void {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const decls = scopes[i]!.get(name)
    if (decls === undefined) continue
    for (const d of decls) propertyWrittenLocals.add(d)

    return
  }
}

// `xs.reverse()` / `o.items.push(v)`: the `let`s its root names here, the only receivers that lower in place
// (in-place-methods.ts). A nested block is walked again from each enclosing body, the outermost last, so the entry
// that stays is resolved against the whole function body.
function recordInPlaceRoot(x: ExprIR, resolve: (name: string) => LetStatement[]): void {
  if (x.kind !== 'call' || x.callee.kind !== 'member' || !IN_PLACE_METHODS.has(x.callee.property)) return
  const root = receiverRootName(x.callee.object)
  inPlaceLocals.set(x, root === undefined ? [] : resolve(root))
}

function markReassignedLocalsMutable(stmts: StatementIR[]): void {
  // name → the `let`s that declare it in this scope (empty: a non-`let` binding that shadows outer ones).
  type Scope = Map<string, LetStatement[]>
  const scopes: Scope[] = []
  let arrowDepth = 0
  const resolve = (name: string): LetStatement[] => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const decls = scopes[i]!.get(name)
      if (decls !== undefined) return decls
    }

    return []
  }
  const mutate = (name: string): void => {
    for (const d of resolve(name)) d.mutable = true
  }
  const withScope = (bindings: readonly string[], run: () => void): void => {
    scopes.push(new Map(bindings.map((b) => [b, []])))
    try {
      run()
    } finally {
      scopes.pop()
    }
  }
  const block = (list: readonly StatementIR[], bindings: readonly string[] = []): void =>
    withScope(bindings, () => {
      const scope = scopes[scopes.length - 1]!
      for (const s of list) {
        if (s.kind === 'let') scope.set(s.name, [...(scope.get(s.name) ?? []), s])
        else if (s.kind === 'declare') scope.set(s.name, scope.get(s.name) ?? [])
      }
      for (const s of list) statement(s)
    })
  // Assignments inside CALLBACK arrows (`nums.forEach(x => { acc = acc + x })`, the accumulate idiom) live in
  // EXPRESSION trees; each arrow is a scope of its own parameters around its statement body.
  const expressions = (n: unknown): void => {
    if (Array.isArray(n)) {
      for (const x of n) expressions(x)
      return
    }
    if (n === null || typeof n !== 'object') return
    const node = n as Record<string, unknown> & { kind?: string }
    recordInPlaceRoot(node as unknown as ExprIR, resolve)
    if (node.kind === 'arrow') {
      const arrow = node as unknown as Extract<ExprIR, { kind: 'arrow' }>
      arrowDepth++
      try {
        withScope(arrow.params, () => {
          if (arrow.stmts !== undefined && arrow.stmts.length > 0) block(arrow.stmts)
          // An expression-bodied closure's own writes (`() => o.n++`, `(v) => xs.push(v)`).
          markWrites(expressionWrites(arrow.body), scopes, mutate)
          expressions(arrow.body)
        })
      } finally {
        arrowDepth--
      }

      return
    }
    for (const v of Object.values(node)) expressions(v)
  }
  // What a plain `x = v` writes, and whether `return x` reads the binding: the evidence an un-annotated
  // `let x = undefined` is typed from (#5077). `xs = ys` on a list local changed in place also makes it a Kotlin
  // `var` `MutableList`, assigned a mutable copy.
  const recordNilEvidence = (s: StatementIR): void => {
    if (s.kind === 'assign' && s.op === '=' && s.target.kind === 'identifier') {
      const lets = resolve(s.target.name)
      assignedLets.set(s, lets)
      // A block re-walks its nested blocks (each was already walked when it was parsed), so record a value once.
      for (const d of lets) {
        // Only a new array keeps it a list of its own; `xs = other` aliases `other`, which a `MutableList` copy would not.
        if (s.value.kind === 'array' || freshArrayCall(s.value)) reassignedLists.add(d)
        const values = nilLocalWrites.get(d) ?? []
        if (!values.includes(s.value)) values.push(s.value)
        nilLocalWrites.set(d, values)
      }
    }
    // A `return` inside a callback returns from the callback, not from the function that declares the binding.
    if (s.kind === 'return' && s.expr?.kind === 'identifier' && arrowDepth === 0) {
      for (const d of resolve(s.expr.name)) nilLocalsReturned.add(d)
    }
  }
  const statement = (s: StatementIR): void => {
    markWrites(statementWrites(s), scopes, mutate)
    for (const [k, v] of Object.entries(s)) if (!NESTED_STATEMENT_KEYS.has(k)) expressions(v)
    recordNilEvidence(s)
    switch (s.kind) {
      case 'for-range':
      case 'for-of':
        block(s.body, [s.item])
        return
      case 'switch':
        for (const c of s.cases) {
          expressions(c.tests)
          block(c.body)
        }

        return
      case 'try':
        block(s.body)
        if (s.catchBody) block(s.catchBody, s.catchParam !== undefined ? [s.catchParam] : [])
        if (s.finallyBody) block(s.finallyBody)

        return
      default:
        for (const l of childStatementLists(s)) block(l)
    }
  }
  block(stmts)
}

/**
 * Classify a ForStatement as the canonical count-loop → `for-range` IR,
 * or null when any part is non-canonical (the caller warns). Canonical:
 * init `let/var i = <expr>`; test `i < LIMIT` / `i <= LIMIT`; update
 * `i++` / `++i` / `i += K` (positive numeric literal K); and the body
 * never REASSIGNS the counter (Swift's range binding is a `let`).
 */
/**
 * `for (let i = 0, n = xs.length; i < n; i++)` — the "cache the bound" idiom. A native range loop evaluates its
 * bound ONCE, which is exactly what caching it in a second declarator achieves in JS, so when every extra
 * declarator is read in the loop TEST and nowhere else, substituting its initialiser into the test and lowering the canonical
 * single-counter loop is semantically identical. Returns `node` unchanged when that does not hold — an extra name
 * used in the body or the update (its value could be read after a mutation), an initialiser that reads the
 * counter or another extra (its value would differ per iteration once inlined), or a non-identifier binding —
 * and the caller's warning stands.
 */
function withCachedBoundsInlined(node: AnyNode): AnyNode {
  const init = node.init as AnyNode | undefined
  const decls = (init?.type === 'VariableDeclaration' ? (init.declarations as AnyNode[] | undefined) : undefined) ?? []
  if (decls.length < 2 || !node.test) return node
  const [counter, ...extras] = decls
  if (counter?.id?.type !== 'Identifier') return node
  const names = new Set<string>()
  for (const d of extras) {
    if (d?.id?.type !== 'Identifier' || !d.init) return node
    names.add(d.id.name as string)
  }
  const replacements = new Map<string, AnyNode>()
  for (const d of extras) {
    if (identifiersRead(d.init).some((n) => n === counter.id.name || names.has(n))) return node
    replacements.set(d.id.name as string, d.init as AnyNode)
  }
  if ([...identifiersRead(node.body), ...identifiersRead(node.update)].some((n) => names.has(n))) return node
  // Every extra name must be READ by the test. An unread one would vanish with the substitution, and with it any
  // side effect of its initialiser (`for (let i = 0, j = tick(); …)`).
  const readByTest = new Set(identifiersRead(node.test))
  if ([...names].some((n) => !readByTest.has(n))) return node

  return {
    ...node,
    init: { ...init, declarations: [counter] },
    test: substituteIdentifiers(node.test, replacements),
  }
}

/** Identifier names READ in a subtree: not a non-computed member property or object key, which are names, not reads. */
function identifiersRead(node: unknown): string[] {
  const out: string[] = []
  const visit = (n: unknown, parentKey?: string, parent?: AnyNode): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) visit(x, parentKey, parent)
      return
    }
    const a = n as AnyNode
    if (a.type === 'Identifier') {
      const isPropertyName =
        (parent?.type === 'MemberExpression' && parentKey === 'property' && !parent.computed) ||
        ((parent?.type === 'Property' || parent?.type === 'ObjectProperty') && parentKey === 'key' && !parent.computed)
      if (!isPropertyName) out.push(a.name as string)
      return
    }
    for (const key of Object.keys(a)) {
      if (key === 'type' || key === 'loc' || key === 'range' || key === 'span' || key === 'start' || key === 'end') {
        continue
      }
      visit(a[key], key, a)
    }
  }
  visit(node)

  return out
}

/** A copy of `node` with every READ of a name in `replacements` swapped for its replacement subtree. */
function substituteIdentifiers(node: AnyNode, replacements: ReadonlyMap<string, AnyNode>): AnyNode {
  const visit = (n: unknown, parentKey?: string, parent?: AnyNode): unknown => {
    if (!n || typeof n !== 'object') return n
    if (Array.isArray(n)) return n.map((x) => visit(x, parentKey, parent))
    const a = n as AnyNode
    if (a.type === 'Identifier') {
      const isPropertyName =
        (parent?.type === 'MemberExpression' && parentKey === 'property' && !parent.computed) ||
        ((parent?.type === 'Property' || parent?.type === 'ObjectProperty') && parentKey === 'key' && !parent.computed)
      const r = isPropertyName ? undefined : replacements.get(a.name as string)
      return r ?? a
    }
    const copy: Record<string, unknown> = { ...a }
    for (const key of Object.keys(a)) copy[key] = visit(a[key], key, a)

    return copy
  }

  return visit(node) as AnyNode
}

function classifyForRange(
  node: AnyNode,
  ctx: ParseCtx,
): Extract<StatementIR, { kind: 'for-range' }> | null {
  const init = node.init as AnyNode | undefined
  const test = node.test as AnyNode | undefined
  const update = node.update as AnyNode | undefined
  if (!init || !test || !update) return null
  if (init.type !== 'VariableDeclaration') return null
  const decls = (init.declarations as AnyNode[] | undefined) ?? []
  if (decls.length !== 1 || decls[0]?.id?.type !== 'Identifier' || !decls[0]?.init) return null
  const item = decls[0].id.name as string
  const testOp = test.operator as string
  // Descending twin: `i > LIMIT` / `i >= LIMIT` paired with `i--` / `i -= k`.
  // The test and update DIRECTIONS must agree — a mixed pair (`i < n; i--`)
  // is an infinite loop in JS and stays a warn-bail.
  const descending = testOp === '>' || testOp === '>='
  if (
    test.type !== 'BinaryExpression' ||
    (testOp !== '<' && testOp !== '<=' && !descending) ||
    (test.left as AnyNode)?.type !== 'Identifier' ||
    (test.left as AnyNode)?.name !== item
  ) {
    return null
  }
  let step: ExprIR | undefined
  if (
    update.type === 'UpdateExpression' &&
    update.operator === (descending ? '--' : '++') &&
    (update.argument as AnyNode)?.type === 'Identifier' &&
    (update.argument as AnyNode)?.name === item
  ) {
    step = undefined
  } else if (
    update.type === 'AssignmentExpression' &&
    update.operator === (descending ? '-=' : '+=') &&
    (update.left as AnyNode)?.type === 'Identifier' &&
    (update.left as AnyNode)?.name === item &&
    ((update.right as AnyNode)?.type === 'Literal' ||
      (update.right as AnyNode)?.type === 'NumericLiteral') &&
    typeof (update.right as AnyNode)?.value === 'number' &&
    ((update.right as AnyNode).value as number) > 0
  ) {
    step = { kind: 'literal', value: (update.right as AnyNode).value as number }
  } else {
    return null
  }
  // The body must not REASSIGN the counter — walk the raw AST before
  // parsing (an inner shadowing loop with the same name is rare enough
  // to accept the conservative bail).
  if (astReassignsIdent(node.body as AnyNode, item)) return null
  const body = parseLoopBody(node.body as AnyNode, ctx)

  return {
    kind: 'for-range',
    item,
    from: parseExpr(decls[0].init as AnyNode, ctx),
    to: parseExpr(test.right as AnyNode, ctx),
    ...(testOp === '<=' || testOp === '>=' ? { inclusive: true } : {}),
    ...(descending ? { down: true } : {}),
    ...(step !== undefined ? { step } : {}),
    body,
  }
}

/** Does any AST node under `root` write to identifier `name`? */
function astReassignsIdent(root: AnyNode, name: string): boolean {
  let found = false
  const walk = (n: unknown): void => {
    if (found || n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) walk(x)
      return
    }
    const node = n as AnyNode
    if (
      (node.type === 'AssignmentExpression' &&
        (node.left as AnyNode)?.type === 'Identifier' &&
        (node.left as AnyNode)?.name === name) ||
      (node.type === 'UpdateExpression' &&
        (node.argument as AnyNode)?.type === 'Identifier' &&
        (node.argument as AnyNode)?.name === name)
    ) {
      found = true
      return
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'loc' || key === 'range' || key === 'span') continue
      walk((node as Record<string, unknown>)[key])
    }
  }
  walk(root)

  return found
}

function parseStatement(node: AnyNode, ctx: ParseCtx): StatementIR | null {
  const head =
    node.type === 'ForStatement'
      ? node.init
      : node.type === 'ForOfStatement'
        ? node.left
        : undefined
  const bindings =
    head?.type === 'VariableDeclaration'
      ? ((head.declarations as AnyNode[] | undefined) ?? []).map((decl) => decl.id as AnyNode)
      : []

  return withoutAliases(bindings, ctx, () => parseStatementBody(node, ctx))
}

function parseStatementBody(node: AnyNode, ctx: ParseCtx): StatementIR | null {
  switch (node.type) {
    case 'VariableDeclaration': {
      // Only single-decl `const`/`let`/`var` for now — multi-declarator
      // (`const a = 1, b = 2`) is rare in real Pyreon code; warn + drop.
      const declarators = (node.declarations as AnyNode[] | undefined) ?? []
      if (declarators.length !== 1) {
        ctx.warnings.push(
          `Unsupported statement: multi-declarator VariableDeclaration (${declarators.length} decls).`,
        )

        return null
      }
      const d = declarators[0]!
      const declName = d.id?.name as string | undefined
      if (!declName) {
        // A destructuring declaration reaching here came from a position the
        // block walker's destructure expansion does not see — an un-braced
        // `if`/`else`/loop body or a `switch` case. It was dropped silently.
        ctx.warnings.push(
          `A destructuring declaration outside a braced block (e.g. an un-braced \`if\` body or a \`switch\` case) is not lowered to native and was dropped — wrap the body in \`{ … }\` so it can be expanded, or bind the fields explicitly.`,
        )

        return null
      }
      const ann = (d.id as AnyNode | undefined)?.typeAnnotation?.typeAnnotation as
        | AnyNode
        | undefined
      const declaredType = ann ? parseTypeAnnotation(ann, ctx) : undefined
      // `let out: string` with no initializer — assigned later, typically once
      // per branch. Dropping it (the old behavior) left every later assignment
      // naming a variable that was never declared, which both toolchains reject
      // and PMTC never warned about. The annotation is REQUIRED: without it
      // there is nothing to declare, so say so rather than guess.
      if (!d.init) {
        if (declaredType === undefined) {
          ctx.warnings.push(
            `\`let ${declName}\` has no initializer and no type annotation, so there is nothing to declare natively — it was dropped, and any later assignment to it will not compile. Annotate it (\`let ${declName}: string\`) or give it an initial value.`,
          )

          return null
        }

        return { kind: 'declare', name: declName, declaredType }
      }
      if (declaredType === undefined) return { kind: 'let', name: declName, expr: parseExpr(d.init, ctx) }
      const init = parseInitialOf(declaredType, d.init as AnyNode, ctx)

      return { kind: 'let', name: declName, expr: typeJsonParse(init, declaredType), declaredType }
    }
    case 'IfStatement': {
      const cond = parseExpr(node.test, ctx)
      const consequent = node.consequent as AnyNode
      const then =
        consequent?.type === 'BlockStatement'
          ? parseStatementBlock(consequent, ctx)
          : ((): StatementIR[] => {
              const s = parseStatement(consequent, ctx)
              return s ? [s] : []
            })()
      const alt = node.alternate as AnyNode | undefined
      let elseBody: StatementIR[] | undefined
      if (alt) {
        elseBody =
          alt.type === 'BlockStatement'
            ? parseStatementBlock(alt, ctx)
            : ((): StatementIR[] => {
                const s = parseStatement(alt, ctx)
                return s ? [s] : []
              })()
      }

      return elseBody ? { kind: 'if', cond, then, elseBody } : { kind: 'if', cond, then }
    }
    case 'ReturnStatement': {
      const arg = node.argument as AnyNode | undefined
      return arg ? { kind: 'return', expr: parseExpr(arg, ctx) } : { kind: 'return' }
    }
    case 'ExpressionStatement': {
      const inner = node.expression as AnyNode
      // Reassignment (`t = t + x`, `acc += 1`) → an `assign` statement.
      // Signals reassign via `.set()` (a CallExpression, handled by parseExpr
      // below), so a raw AssignmentExpression is always a plain local /
      // member / index reassignment. Only `=` + arithmetic compound ops lower
      // cleanly to BOTH targets; exotic ops (`**= &&= ||= ??=` / bitwise)
      // fall through to the warn path.
      if (inner.type === 'AssignmentExpression') {
        const op = inner.operator as string
        const SUPPORTED = ['=', '+=', '-=', '*=', '/=', '%=']
        if (SUPPORTED.includes(op)) {
          warnAssignedParameter(inner.left, ctx)

          return {
            kind: 'assign',
            target: parseExpr(inner.left, ctx),
            op,
            value: parseExpr(inner.right, ctx),
          }
        }
      }

      return { kind: 'expr', expr: parseExpr(node.expression, ctx) }
    }
    case 'WhileStatement': {
      return {
        kind: 'while',
        cond: parseExpr(node.test, ctx),
        body: parseLoopBody(node.body, ctx),
      }
    }
    case 'BreakStatement':
      // Plain or labeled. Pre-fix this warn-DROPPED — a SEMANTIC mis-emit:
      // the emitted loop ran every iteration where JS would exit.
      return node.label?.name
        ? { kind: 'break', label: node.label.name as string }
        : { kind: 'break' }
    case 'ContinueStatement':
      return node.label?.name
        ? { kind: 'continue', label: node.label.name as string }
        : { kind: 'continue' }
    case 'LabeledStatement': {
      // `outer: for (…) { … break outer … }` — both targets support loop
      // labels natively (Swift `outer: for`; Kotlin `outer@ for`). Only a
      // LOOP body lowers; a labeled non-loop statement (rare) warns.
      const labelName = node.label?.name as string | undefined
      const inner = node.body as AnyNode | undefined
      if (
        labelName &&
        inner &&
        (inner.type === 'ForOfStatement' || inner.type === 'WhileStatement')
      ) {
        const loop = parseStatement(inner, ctx)
        if (loop && (loop.kind === 'for-of' || loop.kind === 'while')) {
          loop.label = labelName
          return loop
        }

        return loop
      }
      ctx.warnings.push(
        `A labeled statement is only supported on a LOOP (\`outer: for (…)\` / \`outer: while (…)\`) — other labeled statements have no native lowering.`,
      )

      return null
    }
    case 'DoWhileStatement': {
      // `do { … } while (cond)` — Swift `repeat { } while` / Kotlin
      // `do { } while ( )` map directly. Pre-fix this warn-dropped the
      // WHOLE loop, leaving semantically wrong residue.
      return {
        kind: 'do-while',
        cond: parseExpr(node.test, ctx),
        body: parseLoopBody(node.body, ctx),
      }
    }
    case 'ForStatement': {
      // The canonical C-style COUNT loop — `for (let i = START; i < LIMIT;
      // i++)` (also `<=`, and `i += K` for a positive literal step) —
      // lowers to a native RANGE loop; ranges keep `break`/`continue`
      // semantics intact (a while-desugar would skip the update on
      // `continue` → infinite loop). Anything non-canonical (other
      // conditions/updates, a counter REASSIGNED in the body — Swift's
      // range binding is immutable) warns by name; pre-fix EVERY
      // ForStatement warn-dropped the whole loop.
      const range = classifyForRange(withCachedBoundsInlined(node), ctx)
      if (range !== null) return range
      if (((node.init?.declarations as AnyNode[] | undefined)?.length ?? 0) > 1) {
        ctx.warnings.push(
          `A \`for\` loop with more than one declarator lowers only in the "cached bound" shape — \`for (let i = 0, n = xs.length; i < n; i++)\`, where every extra name is read in the test and nowhere else, and its initialiser does not read the counter. Here an extra name is unused, used in the body or update, or reads the counter — declare it before the loop instead.`,
        )

        return null
      }
      ctx.warnings.push(
        `Only the canonical count-loop lowers to native (\`for (let i = 0; i < n; i++)\` or the descending \`for (let i = n; i >= 0; i--)\`; \`<=\`/\`>=\`, or \`i += k\`/\`i -= k\` with a positive literal step; the test and update must agree in direction and the counter must not be reassigned in the body) — rewrite this \`for\` as a \`while\` (or \`for…of\`).`,
      )

      return null
    }
    case 'ForOfStatement': {
      // `for (const x of items) { … }` — only the single-identifier
      // `const`/`let` binding lowers. Destructured (`for (const {a} of …)`)
      // or C-style `for (let i=0; …)` (a ForStatement, different node)
      // fall through to warn-drop.
      const left = node.left as AnyNode | undefined
      let item: string | undefined
      if (
        left?.type === 'VariableDeclaration' &&
        ((left.declarations as AnyNode[] | undefined) ?? []).length === 1
      ) {
        const d = (left.declarations as AnyNode[])[0]!
        if (d.id?.type === 'Identifier') item = d.id.name as string
      }
      if (item === undefined) {
        ctx.warnings.push(
          'Unsupported for-of binding — only `for (const x of …)` (single identifier) lowers on native.',
        )

        return null
      }

      return {
        kind: 'for-of',
        item,
        iterable: parseExpr(node.right, ctx),
        body: parseLoopBody(node.body, ctx),
      }
    }
    case 'SwitchStatement': {
      // `switch (x) { case 'a': …; break; default: … }`. Consecutive empty
      // `case` labels share the following body (label grouping → Swift
      // `case "a", "b":` / Kotlin `"a", "b" ->`). A trailing `break` per
      // case is stripped — Swift/Kotlin don't fall through, so JS
      // fall-through beyond label-grouping is NOT modeled, and NAMED
      // (`runsPastEnd`): the common break-terminated shape is what real
      // code writes.
      const discriminant = parseExpr(node.discriminant, ctx)
      const cases: { tests: ExprIR[]; body: StatementIR[] }[] = []
      let pendingTests: ExprIR[] = []
      let pendingDefault = false
      const written = (node.cases as AnyNode[] | undefined) ?? []
      for (const [at, sc] of written.entries()) {
        const isDefault = sc.test === null || sc.test === undefined
        if (isDefault) pendingDefault = true
        else pendingTests.push(parseExpr(sc.test, ctx))
        const consequent = (sc.consequent as AnyNode[] | undefined) ?? []
        if (consequent.length === 0) continue // empty label — share next body
        // A braced case body (`case 1: { … }`) is the idiomatic way to scope a
        // `const` to one case; Swift and Kotlin scope every case body on their
        // own, so the braces flatten away. The flattened statements then go
        // through the BLOCK walker, not one `parseStatement` at a time, so the
        // shapes only it handles (a multi-declarator `const a = 1, b = 2`, a
        // destructuring declaration) work in a case exactly as in a function
        // body. Both used to be dropped here.
        const flat: AnyNode[] = []
        for (const st of consequent) {
          if (st.type === 'BlockStatement') flat.push(...((st.body as AnyNode[] | undefined) ?? []))
          else flat.push(st)
        }
        if (at < written.length - 1 && runsPastEnd(flat)) {
          ctx.warnings.push(
            `\`case ${isDefault ? 'default' : sourceOf(sc.test, ctx)}\` can run on into the next case, and a native \`switch\` / \`when\` ends each case where the next begins. End it with \`break\` or \`return\`, and repeat what both cases do.`,
          )
        }
        // A case-level `break` ends the case (no fall-through on either target); nothing after it runs.
        const end = flat.findIndex((st) => st.type === 'BreakStatement' && !st.label)
        const kept = end === -1 ? flat : flat.slice(0, end)
        const body = parseStatementBlock({ type: 'BlockStatement', body: kept }, ctx)
        cases.push({ tests: pendingDefault ? [] : pendingTests, body })
        pendingTests = []
        pendingDefault = false
      }
      // Labels at the end with no statements do nothing; left out, their values would take the `default`.
      if (pendingTests.length > 0 && !pendingDefault && cases.some((c) => c.tests.length === 0)) {
        ctx.warnings.push('The last `case` of a `switch` has no statements, and natively its value would run the `default`. Give it a `break`, and write `default` last.')
      }

      return { kind: 'switch', discriminant, cases }
    }
    case 'ThrowStatement':
      return parseThrow(node.argument as AnyNode | undefined, ctx)
    case 'TryStatement':
      return parseTry(node, ctx)
    default:
      ctx.warnings.push(`Unsupported statement: ${node.type}.`)
      return null
  }
}

/** Whether control can reach the end of a statement list: no statement of it always returns, throws, breaks or continues. */
function runsPastEnd(statements: readonly AnyNode[]): boolean {
  const ends = (s: AnyNode | null | undefined): boolean => {
    if (!s) return false
    if (s.type === 'ReturnStatement' || s.type === 'ThrowStatement' || s.type === 'BreakStatement' || s.type === 'ContinueStatement') return true
    if (s.type === 'BlockStatement') return !runsPastEnd(s.body as AnyNode[])
    if (s.type === 'IfStatement') return ends(s.consequent) && ends(s.alternate)
    if (s.type === 'TryStatement') return ends(s.finalizer) || (ends(s.block) && (!s.handler || ends(s.handler.body)))

    return false
  }

  return !statements.some(ends)
}

/** Parse a loop/branch body that may be a `BlockStatement` or a single statement. */
function parseLoopBody(node: AnyNode | undefined, ctx: ParseCtx): StatementIR[] {
  if (!node) return []
  if (node.type === 'BlockStatement') return parseStatementBlock(node, ctx)
  const s = parseStatement(node, ctx)

  return s ? [s] : []
}

/**
 * The `catch` bindings in scope while a catch body is parsed, innermost last. Strictly nested with the synchronous
 * parse (pushed and popped in a `finally` around the body), so a rethrow (`throw e`) resolves to the binding it names.
 */
const _catchParams: string[] = []

/** `new Error(m)` / `new TypeError(m)` / `Error(m)` → the constructor's message argument (or `''`); otherwise undefined. */
function errorConstructionMessage(arg: AnyNode): AnyNode | null | undefined {
  if (arg.type !== 'NewExpression' && arg.type !== 'CallExpression') return undefined
  const callee = arg.callee as AnyNode | undefined
  const name = callee?.type === 'Identifier' ? (callee.name as string) : undefined
  if (name === undefined || !name.endsWith('Error')) return undefined
  const args = (arg.arguments as AnyNode[] | undefined) ?? []
  if (args.length > 1) return undefined

  return args[0] ?? null
}

/** The message of a `throw` that lowers, `null` for one without; `undefined` for a value with no native shape. */
function thrownMessage(arg: AnyNode): AnyNode | null | undefined {
  const fromCtor = errorConstructionMessage(arg)
  if (fromCtor !== undefined) return fromCtor

  return (arg.type === 'Literal' && typeof arg.value === 'string') || arg.type === 'TemplateLiteral' ? arg : undefined
}

/** Whether `throw arg` lowers: a message, or a rethrow of what a `catch` around it binds. */
const throwLowers = (arg: AnyNode, file: RouteSource): boolean =>
  thrownMessage(arg) !== undefined || (arg.type === 'Identifier' && declaredAt(arg.name as string, arg, file)?.node.type === 'CatchClause')

/**
 * `throw new Error(message)` / `throw 'message'` / a rethrow of the enclosing `catch` binding. Anything else — an
 * arbitrary object, an error value held in some other variable — has no portable native shape and is NAMED rather
 * than dropped silently (a silently dropped throw keeps executing the code after it).
 */
function parseThrow(arg: AnyNode | undefined, ctx: ParseCtx): StatementIR | null {
  if (arg === undefined) return null
  if (isRedirectCall(unwrapTypeLayers(arg), ctx)) refuseThrownRedirect(arg, ctx)
  if (arg.type === 'Identifier' && _catchParams.includes(arg.name as string)) {
    return { kind: 'throw', rethrow: arg.name as string }
  }
  const msgNode = thrownMessage(arg)
  if (msgNode === undefined) {
    ctx.warnings.push(
      `\`throw\` lowers to native for \`throw new Error(message)\` (any \`…Error\` constructor), a string, or rethrowing the enclosing \`catch\` binding — this one throws some other value, so it was dropped and the code after it would keep running. Throw an \`Error\` with a message instead.`,
    )

    return null
  }
  if (msgNode === null) return { kind: 'throw', message: { kind: 'literal', value: '' } }
  const parsed = parseExpr(msgNode, ctx)
  const isText = parsed.kind === 'template' || (parsed.kind === 'literal' && typeof parsed.value === 'string')

  return {
    kind: 'throw',
    // A non-string message is stringified, as `new Error(x)` does.
    message: isText ? parsed : { kind: 'call', callee: madeIdentifier('String'), args: [parsed] },
    // `throw 'plain'` throws the string itself, which describes itself without the `Error: ` prefix.
    ...(msgNode === arg ? { raw: true } : {}),
  }
}

/** `try { … } catch (e) { … } finally { … }` — see `throw-lowering.ts` for the per-target model. */
function parseTry(node: AnyNode, ctx: ParseCtx): StatementIR | null {
  const body = parseLoopBody(node.block as AnyNode, ctx)
  const handler = node.handler as AnyNode | null | undefined
  const out: Extract<StatementIR, { kind: 'try' }> = { kind: 'try', body }
  if (handler) {
    const param = handler.param as AnyNode | null | undefined
    if (param && param.type !== 'Identifier') {
      ctx.warnings.push(
        `A destructured \`catch\` binding (\`catch ({ message })\`) is not lowered to native — bind the error (\`catch (e)\`) and read \`e.message\`. The catch body was kept; the binding was dropped.`,
      )
    }
    const paramName = param?.type === 'Identifier' ? (param.name as string) : undefined
    if (paramName !== undefined) _catchParams.push(paramName)
    try {
      const catchBody = withoutAliases(param ? [param] : [], ctx, () => parseLoopBody(handler.body as AnyNode, ctx))
      out.catchBody = paramName !== undefined ? rewriteCaughtMessage(catchBody, paramName) : catchBody
    } finally {
      if (paramName !== undefined) _catchParams.splice(_catchParams.lastIndexOf(paramName), 1)
    }
    if (paramName !== undefined) out.catchParam = paramName
  }
  const finalizer = node.finalizer as AnyNode | null | undefined
  if (finalizer) {
    const finallyBody = parseLoopBody(finalizer, ctx)
    // Swift runs a `finally` as a `defer`, which cannot leave its scope early.
    if (finallyBody.some((s) => leavesScope(s))) {
      ctx.warnings.push(
        `A \`finally\` block that \`return\`s, \`throw\`s, \`break\`s or \`continue\`s is not lowered to native (Swift runs \`finally\` as a \`defer\`, which cannot leave its scope) — the finally block was dropped. Move that control flow out of \`finally\`.`,
      )
    } else {
      out.finallyBody = finallyBody
    }
  }

  return out
}

/** Whether a statement (or one nested in it, outside arrows) leaves the enclosing scope. */
function leavesScope(s: StatementIR, inLoop = false): boolean {
  if (s.kind === 'return' || s.kind === 'throw') return true
  // A `break`/`continue` belonging to a loop INSIDE the finally block stays inside it — unless it is labeled, when it
  // may name a loop outside.
  if (s.kind === 'break' || s.kind === 'continue') return !inLoop || s.label !== undefined
  const loop = s.kind === 'while' || s.kind === 'do-while' || s.kind === 'for-of' || s.kind === 'for-range'

  return childStatementLists(s).some((l) => l.some((c) => leavesScope(c, inLoop || loop)))
}

/** Extract the `T` from `signal<T>(…)`. oxc exposes generics as `typeArguments`. */
function parseGenericTypeArg(callExpr: AnyNode, ctx: ParseCtx): TypeIR {
  const params = callExpr.typeArguments?.params as AnyNode[] | undefined
  if (!params || params.length === 0) return { kind: 'unknown' }
  return parseTypeAnnotation(params[0]!, ctx)
}

/**
 * TypeScript's complete set of BUILT-IN utility types (the "Utility Types"
 * chapter of the handbook, i.e. everything declared in `lib.es5.d.ts`).
 *
 * The list is CLOSED by the language, which is the only reason enumerating it
 * is honest rather than the usual hand-maintained silent hole: a totality test
 * (`ts-utility-types.test.ts`) pins this array against the documented set, so a
 * name added by a future TS release fails a test instead of silently leaking.
 */
export const TS_UTILITY_TYPE_NAMES = [
  'Awaited',
  'Capitalize',
  'ConstructorParameters',
  'Exclude',
  'Extract',
  'InstanceType',
  'Lowercase',
  'NoInfer',
  'NonNullable',
  'Omit',
  'OmitThisParameter',
  'Parameters',
  'Partial',
  'Pick',
  'Readonly',
  'Record',
  'Required',
  'ReturnType',
  'ThisParameterType',
  'ThisType',
  'Uncapitalize',
  'Uppercase',
] as const

const TS_UTILITY_TYPE_SET: ReadonlySet<string> = new Set(TS_UTILITY_TYPE_NAMES)

/** Push a warning at most once per distinct message — a config type used at ten
 *  sites is ONE thing to fix, and ten identical lines bury the other findings. */
function warnOnce(ctx: ParseCtx, message: string): void {
  if (!ctx.warnings.includes(message)) ctx.warnings.push(message)
}

/** A function body parsed with its parameters in scope for the ownership check (names, collections, arrays, fields). */
function parseBlockWithParams(body: AnyNode, params: readonly { name: string; type: TypeIR }[], ctx: ParseCtx): StatementIR[] {
  const outer = [ctx.blockParams, ctx.blockCollectionParams, ctx.blockArrayParams, ctx.blockCollectionFields] as const
  ctx.blockParams = new Set(params.map((p) => p.name))
  ctx.blockCollectionParams = new Set(params.filter((p) => isCollectionType(p.type)).map((p) => p.name))
  ctx.blockArrayParams = new Set(params.filter((p) => p.type.kind === 'array').map((p) => p.name))
  ctx.blockCollectionFields = collectionFieldPaths(params, ctx)
  try {
    return parseStatementBlock(body, ctx)
  } finally {
    ;[ctx.blockParams, ctx.blockCollectionParams, ctx.blockArrayParams, ctx.blockCollectionFields] = outer
  }
}

/** `b.m`, `b.inner.s`: each field path of a parameter whose declared type is a `Map` / `Set` (three levels deep). */
function collectionFieldPaths(params: readonly { name: string; type: TypeIR }[], ctx: ParseCtx): ReadonlySet<string> {
  const out = new Set<string>()
  const walk = (prefix: string, t: TypeIR, depth: number): void => {
    const shape = depth < 3 ? resolveObjectShape(stripNullish(t), ctx) : undefined
    for (const f of shape?.fields ?? []) {
      const ft = stripNullish(f.type)
      if (isCollectionType(ft)) out.add(`${prefix}.${f.name}`)
      else walk(`${prefix}.${f.name}`, ft, depth + 1)
    }
  }
  for (const p of params) walk(p.name, p.type, 0)

  return out
}

/** The collection TypeIR a `Map` / `Set` type reference names, or undefined (another name, or the file's own type). */
function collectionTypeOf(name: string, args: readonly TypeIR[], ctx: ParseCtx): TypeIR | undefined {
  if (ctx.objectTypeAliases.has(name)) return undefined
  if ((name === 'Map' || name === 'ReadonlyMap') && args.length === 2) return { kind: 'map', key: args[0]!, value: args[1]! }
  if ((name === 'Set' || name === 'ReadonlySet') && args.length === 1) return { kind: 'set', element: args[0]! }

  return undefined
}

/**
 * Resolve a type to the OBJECT shape it names, when we can see one: an inline
 * `{ … }` literal, or a zero-arg reference to a local `type X = { … }` alias.
 * An IMPORTED name resolves to nothing — PMTC does not follow imports — which
 * is exactly the case `Partial<…>` has to decline rather than guess at.
 */
function resolveObjectShape(
  t: TypeIR,
  ctx: ParseCtx,
): Extract<TypeIR, { kind: 'object' }> | undefined {
  if (t.kind === 'object') return t
  if (t.kind === 'typeRef' && t.args.length === 0) return ctx.objectTypeAliases.get(t.name)
  return undefined
}

/** Strip the nullish branches from a union; a non-union passes through. */
function stripNullish(t: TypeIR): TypeIR {
  if (t.kind !== 'union') return t
  const kept = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
  if (kept.length === 0) return { kind: 'unknown' }
  if (kept.length === 1) return kept[0]!

  return { kind: 'union', branches: kept }
}

/**
 * Lower a TS built-in utility type, or DECLINE it by name. Returns `null` when
 * `name` is not a utility type at all (the caller falls through to the ordinary
 * `typeRef` pass-through, which is correct for a user's own generic).
 *
 * The split is by whether the utility has a faithful native form:
 *
 *  - LOWERED. `Record<K, V>` is a dictionary (`[K: V]` / `Map<K, V>`);
 *    `Readonly<X>` is a no-op at the type level because every emitted binding
 *    is already `let` / `val`; `Required<X>` and `NonNullable<X>` narrow, so
 *    erasing to the base is a sound WIDENING; `NoInfer<X>` is a pure inference
 *    marker; `Awaited<Promise<T>>` is `T`; the four string-case utilities are
 *    `string`. `Partial<X>` genuinely CHANGES the field set, so it lowers only
 *    when the field set is visible — every field re-wrapped optional, which is
 *    the same `T | undefined` convention `x?: T` already parses to.
 *
 *  - DECLINED. `Pick`/`Omit`/`Exclude`/`Extract` and the function-introspection
 *    family need type-level computation PMTC has no evaluator for. They warn BY
 *    NAME and degrade to `unknown`, which drops the annotation on a `const`
 *    (the initializer's own type stands, and compiles) rather than emitting a
 *    name no native compiler can resolve.
 *
 * Note what is deliberately NOT done: erasing `Partial<X>` to `X` when `X` is
 * unresolvable. That reads like the obvious move and is UNSOUND — a value of
 * `Partial<X>` may omit fields `X` requires, so `let T: X = <partial literal>`
 * trades "cannot find type" for "cannot convert value", which is no better.
 */
function lowerUtilityType(
  name: string,
  args: TypeIR[],
  node: AnyNode,
  ctx: ParseCtx,
): TypeIR | null {
  if (!TS_UTILITY_TYPE_SET.has(name)) return null
  const spelled = `${name}<…>`
  const decline = (why: string): TypeIR => {
    warnOnce(
      ctx,
      `\`${spelled}\` has no native form in PMTC — ${why} The annotation is dropped, ` +
        `so a \`const\` keeps its initializer's own type; a parameter or field degrades to \`Any\`.`,
    )

    return { kind: 'unknown' }
  }

  switch (name) {
    case 'Record': {
      // `Record<string, number>` IS a dictionary — `[String: Int]` /
      // `Map<String, Int>`. Only the 2-arg spelling; anything else is malformed
      // TS and better declined than guessed at.
      if (args.length !== 2) return decline('it takes a key type and a value type.')
      return { kind: 'map', key: args[0]!, value: args[1]! }
    }
    case 'Readonly':
    case 'NoInfer':
      // Both erase: every emitted binding is already immutable (`let` / `val`),
      // and `NoInfer` exists purely to steer TS's own inference.
      if (args.length !== 1) return decline('it takes exactly one type argument.')
      return args[0]!
    case 'Required': {
      // Narrowing — erasing to the base is a sound widening. When the field set
      // is visible, do the real thing and drop the optional wrappers.
      if (args.length !== 1) return decline('it takes exactly one type argument.')
      const shape = resolveObjectShape(args[0]!, ctx)
      if (shape === undefined) return args[0]!

      return {
        kind: 'object',
        fields: shape.fields.map((f) => ({ name: f.name, type: stripNullish(f.type) })),
      }
    }
    case 'NonNullable':
      if (args.length !== 1) return decline('it takes exactly one type argument.')
      return stripNullish(args[0]!)
    case 'Awaited': {
      // `Awaited<Promise<T>>` is `T`; `Awaited<T>` on a non-thenable is `T`.
      if (args.length !== 1) return decline('it takes exactly one type argument.')
      const inner = args[0]!
      if (inner.kind === 'typeRef' && inner.name === 'Promise' && inner.args.length === 1) {
        return inner.args[0]!
      }

      return inner
    }
    case 'Uppercase':
    case 'Lowercase':
    case 'Capitalize':
    case 'Uncapitalize':
      // String-literal manipulation — the runtime type is just a string.
      return { kind: 'string' }
    case 'Partial':
      // DECLINED, and the reasoning is worth keeping because the two obvious
      // lowerings were both tried and both produce an emit that does not
      // compile. (a) Erase to the base type: UNSOUND, because a `Partial<X>`
      // value may omit fields `X` requires, so `let T: X = <partial literal>`
      // only trades "cannot find type 'Partial'" for "cannot convert value".
      // (b) Re-wrap every field optional: the object literal beside it is
      // struct-synthesized SEPARATELY, and the two are matched by FIELD-NAME
      // SET — so `Partial<Th>` resolves to `Th` while its own literal
      // resolves to a fresh `__Obj0`, and the emit is `let T: Th = __Obj0(…)`.
      // Dropping the annotation is the only one of the three that compiles:
      // the initializer's own synthesized struct stands, which is what the
      // un-annotated spelling already does.
      return decline(
        `a native struct has ONE field set, and \`Partial\` is that set with every ` +
          `field made optional — spell the optional fields directly ` +
          `(\`{ text?: string }\`), which lowers to a struct / data class with ` +
          `\`= nil\` / \`= null\` defaults.`,
      )
    case 'Pick':
    case 'Omit':
      return decline(
        `selecting keys needs a type-level evaluator the native compiler does not have — ` +
          `spell the resulting object type (\`{ a: number }\`), which lowers to a struct / data class.`,
      )
    case 'Exclude':
    case 'Extract':
      return decline(
        `filtering a union needs a type-level evaluator the native compiler does not have — ` +
          `spell the resulting type directly.`,
      )
    default:
      // Parameters / ConstructorParameters / ReturnType / InstanceType /
      // ThisParameterType / OmitThisParameter / ThisType — every one of these
      // reads a type OUT of a function or class, and PMTC lowers neither
      // classes nor top-level generic inference.
      void node
      return decline(
        `it reads a type out of a function or class signature, which the native compiler ` +
          `cannot evaluate — spell the type directly.`,
      )
  }
}

function parseTypeAnnotation(node: AnyNode, ctx: ParseCtx): TypeIR {
  switch (node.type) {
    case 'TSNumberKeyword':
      return { kind: 'number' }
    case 'TSStringKeyword':
      return { kind: 'string' }
    case 'TSBooleanKeyword':
      return { kind: 'boolean' }
    case 'TSNullKeyword':
      return { kind: 'null' }
    case 'TSUndefinedKeyword':
      // `undefined` in TS — both Swift and Kotlin model this as the
      // null-ish branch of an Optional / nullable type.
      return { kind: 'undefined' }
    case 'TSAnyKeyword':
    case 'TSUnknownKeyword':
      return { kind: 'unknown', isAny: true }
    case 'TSNeverKeyword':
      return { kind: 'unknown' }
    case 'TSVoidKeyword':
      return { kind: 'unknown', isVoid: true }
    case 'TSArrayType':
      return { kind: 'array', element: parseTypeAnnotation(node.elementType, ctx) }
    case 'TSParenthesizedType':
      // `(() => void) | undefined` — TS wraps the function type in parens
      // inside the union. The parens are purely syntactic: unwrap to the
      // inner type. Without this the case fell to the `unknown` default and
      // the WHOLE union degraded to `Any?` — silently compilable for
      // assignment, uncompilable the moment the callback is CALLED.
      return parseTypeAnnotation(node.typeAnnotation, ctx)
    case 'TSTypeOperator': {
      // `readonly string[]` — the `readonly` operator is a TS-only annotation
      // on the same runtime value; a Swift array is a value type and a Kotlin
      // `List` is read-only already, so it lowers exactly like `string[]`.
      // (`as const` palettes and `readonly` props are ordinary code; before
      // this case the whole annotation degraded to `Any` with a generic
      // "Unknown type annotation" warning.) `keyof` / `unique` have no native
      // form and stay warned — by name, so the fix is nameable.
      if (node.operator === 'readonly') return parseTypeAnnotation(node.typeAnnotation, ctx)
      const key = constantReadType(node, ctx.moduleStaticExprs)
      if (key !== undefined) return key
      ctx.warnings.push(
        `\`${node.operator}\` types have no native form in PMTC — spell the concrete type (a string-literal union for \`keyof\`).`,
      )

      return { kind: 'unknown' }
    }
    case 'TSTupleType':
      // `[string, number]` — no TypeIR tuple kind (Swift tuples can't be
      // Codable; Kotlin has no tuples beyond Pair/Triple). Name the fix
      // instead of the generic "Unknown type annotation" the default
      // used to emit.
      ctx.warnings.push(
        `Tuple types (\`[string, number]\`) are not supported in native (PMTC) — use an object type (\`{ k: string; v: number }\`), which lowers to a struct / data class.`,
      )

      return { kind: 'unknown' }
    case 'TSTypeLiteral': {
      const members = node.members as AnyNode[]
      for (const m of members) {
        // `{ [K]: string }` — the member name is the runtime VALUE of `K`, so
        // it has no static field name. Pre-fix it was read as a field named
        // `K`. Named, never silently renamed (same class as object literals).
        if (
          m.type === 'TSPropertySignature' &&
          m.computed === true &&
          m.key?.type === 'Identifier'
        ) {
          ctx.warnings.push(
            `Computed type-literal members (\`{ [${m.key.name as string}]: … }\`) aren't supported in native (PMTC) — a struct/data-class needs static field names. Spell the field name literally.`,
          )
        }
      }
      // A member's NAME: an identifier, or a quoted key (`'content-type': string`) — the JSON spelling of an HTTP
      // header or a kebab-case field. The quoted form was dropped from the struct with no warning, so a decoded
      // response simply lost the field; the emitters already map a non-identifier name (Swift CodingKeys, Kotlin
      // backticks), as they do for an object literal's quoted key.
      const memberName = (m: AnyNode): string | undefined => {
        if (m.key?.type === 'Identifier' && m.computed !== true) return m.key.name as string
        if ((m.key?.type === 'Literal' || m.key?.type === 'StringLiteral') && typeof m.key.value === 'string') {
          return m.key.value as string
        }

        return undefined
      }
      const fields = members
        .filter((m) => m.type === 'TSPropertySignature' && memberName(m) !== undefined && m.typeAnnotation)
        .map((m) => {
          const fieldType = parseTypeAnnotation(m.typeAnnotation.typeAnnotation, ctx)
          // `label?: string` — TS marks the member `optional`. Represent it
          // the same way an explicit `string | undefined` parses (union with
          // undefined) so ONE convention carries optionality end-to-end:
          // typeIsOptional/unwrapOptionalType in inference, `T?` in both
          // type emitters, and `= nil` / `= null` field defaults. Dropping
          // it (the pre-fix behavior) emitted a REQUIRED native field for an
          // optional TS one — every call/literal site omitting it failed the
          // real compile. An already-optional type (`x?: string | undefined`)
          // is left as-is — no double wrap.
          //
          // `x?: string | null` keeps its `undefined` too (flat, as one more branch): the native type is the same
          // `T?`, but what a nil MEANS differs (an absent key or `null`), and a schema reading a typed value needs it.
          // That branch is marked `optionalMember`: the one native nil cannot say which it was, so text keeps
          // printing it as `null`, as it did when the `?` was dropped here.
          const hasUndefined = fieldType.kind === 'union' && fieldType.branches.some((b) => b.kind === 'undefined')
          const hasNull = fieldType.kind === 'union' && fieldType.branches.some((b) => b.kind === 'null')
          const added: TypeIR = hasNull ? { kind: 'undefined', optionalMember: true } : { kind: 'undefined' }
          const type: TypeIR =
            m.optional !== true || hasUndefined
              ? fieldType
              : fieldType.kind === 'union'
                ? { kind: 'union', branches: [...fieldType.branches, added] }
                : { kind: 'union', branches: [fieldType, added] }

          return { name: memberName(m)!, type }
        })

      return { kind: 'object', fields }
    }
    case 'TSUnionType': {
      // Flat union — collapse nested unions and preserve branch order.
      const branches: TypeIR[] = []
      for (const t of node.types as AnyNode[]) {
        const parsed = parseTypeAnnotation(t, ctx)
        if (parsed.kind === 'union') branches.push(...parsed.branches)
        else branches.push(parsed)
      }
      // Dedupe structurally-equal branches. Literal types already degrade to
      // their base type above, so 'start' | 'middle' | 'end' arrives here as
      // string | string | string — three branches that are ONE type. Left
      // undeduped, the emitters see a mixed union and degrade the field to
      // Any, which breaks Codable synthesis on the very structs the
      // fat-struct lowering exists to make compile. A single survivor
      // collapses out of the union entirely.
      const seen = new Set<string>()
      const unique: TypeIR[] = []
      for (const b of besideOthers(branches, (name) => ctx.enumTypeNames.has(name) || ctx.importedEnums.has(name))) {
        const k = typeShapeKey(b)
        if (seen.has(k)) continue
        seen.add(k)
        unique.push(b)
      }
      if (unique.length === 1) return unique[0]!


      return { kind: 'union', branches: unique }
    }
    case 'TSTypeReference': {
      // `Foo`, `MyInterface`, `Array<T>`, `Promise<string>`, etc. The
      // Phase 0 parser doesn't follow imports so we preserve the name
      // verbatim + recursively-parsed generic args. Per-target emit
      // decides how to render. Common stdlib references (e.g. `Array`)
      // are handled by the emitter's typeRef case.
      const nameNode = node.typeName as AnyNode
      let name = '(unresolved-typeRef)'
      if (nameNode?.type === 'Identifier') name = nameNode.name as string
      else if (nameNode?.type === 'TSQualifiedName') {
        // namespaced like `Foo.Bar` — keep as-is for now. The LEFT side is
        // itself a TSQualifiedName for a deeper path (`A.B.C`), which has no
        // `.name` — reading it flat rendered `.C`. Walk it.
        const qualified = (q: AnyNode | undefined): string =>
          q?.type === 'TSQualifiedName'
            ? `${qualified(q.left)}.${q.right?.name ?? ''}`
            : ((q?.name as string | undefined) ?? '')
        name = qualified(nameNode)
      }
      const params = node.typeArguments?.params as AnyNode[] | undefined
      const args = params ? params.map((p) => parseTypeAnnotation(p, ctx)) : []
      // `ReadonlyArray<T>` is the long spelling of `readonly T[]` — the same
      // runtime array, lowered as one (see the TSTypeOperator case).
      if (name === 'ReadonlyArray' && args.length === 1) return { kind: 'array', element: args[0]! }
      // `Map<K, V>` / `Set<T>` (and their read-only spellings) are the collection types every other position already
      // lowers to (`PyreonMap` / `MutableMap`), unless the file declares its own type of that name (#5169).
      const collection = collectionTypeOf(name, args, ctx)
      if (collection !== undefined) return collection
      // A `Date` is its epoch milliseconds natively (date-lowering.ts); the mark keeps a `Date` FIELD crossing JSON as
      // its ISO string (date-json.ts).
      if (name === 'Date' && args.length === 0) return { kind: 'number', float: true, date: true }
      // TypeScript's BUILT-IN utility types. Neither Swift nor Kotlin has any
      // of these names, so the pass-through arm below emitted the TS spelling
      // verbatim — `Partial<ChartTheme>` became `private let T:
      // Partial<ChartTheme>`, which is `cannot find type 'Partial' in scope`
      // (swiftc) / `unresolved reference` (kotlinc), with ZERO warnings on
      // either target. Silent-wrong-emit, and `Partial<T>` on a config object
      // is an entirely ordinary thing to write.
      //
      // The set is CLOSED by the language (lib.es5.d.ts), which is what makes
      // an enumeration honest here rather than the usual hand-maintained
      // silent-hole: a totality test pins it against the documented list.
      // Each name is either LOWERED to a native form or DECLINED BY NAME —
      // never emitted.
      const utility = lowerUtilityType(name, args, node, ctx)
      if (utility !== null) return utility
      // A zero-arg typeRef naming a local FUNCTION-type alias substitutes to
      // the function type itself — see ParseCtx.fnTypeAliases for why
      // substitution beats a name-preserving typealias emit.
      if (args.length === 0) {
        const fn = ctx.fnTypeAliases.get(name)
        if (fn !== undefined) return fn
        const plain = plainAliasType(name, ctx)
        if (plain !== undefined) return plain
      }

      return { kind: 'typeRef', name, args }
    }
    case 'TSFunctionType': {
      // `(a: T, b: U) => R` — capture each parameter's name + type,
      // and the return type. Names are kept in IR for debug + future
      // use; Swift / Kotlin function types are positional, so the
      // emitter drops names at emit time.
      const params = ((node.params as AnyNode[]) ?? []).map((p) => {
        const annotation = p.typeAnnotation?.typeAnnotation as AnyNode | undefined
        const written: TypeIR = annotation ? parseTypeAnnotation(annotation, ctx) : { kind: 'unknown' }
        // `(n: number, label?: string) => …` may be called without the last one.
        const type: TypeIR =
          p.optional === true && written.kind !== 'unknown' && !typeIsOptional(written)
            ? { kind: 'union', branches: [...(written.kind === 'union' ? written.branches : [written]), { kind: 'undefined' }] }
            : written
        // Omit `name` when absent — `exactOptionalPropertyTypes` disallows
        // `name: undefined` for an optional property.
        const paramName: string | undefined =
          p.type === 'Identifier' ? (p.name as string | undefined) : undefined

        return paramName !== undefined ? { name: paramName, type } : { type }
      })
      const returnAnnotation = node.returnType?.typeAnnotation as AnyNode | undefined
      const returnType: TypeIR = returnAnnotation
        ? parseTypeAnnotation(returnAnnotation, ctx)
        : { kind: 'unknown' }

      return { kind: 'function', params, returnType }
    }
    case 'TSLiteralType': {
      // String / numeric / boolean literal types — `'a' | 'b' | 'c'`
      // unions are common. Degrade the literal to its base type so the
      // union collapse produces something usable per target.
      //
      // oxc emits the literal child as type 'Literal' with the value
      // carrying the JS-level type. Walk the `value` field to discriminate.
      const lit = node.literal as AnyNode | undefined
      if (!lit) return { kind: 'unknown' }
      if (typeof lit.value === 'string') return { kind: 'string' }
      if (typeof lit.value === 'number') return { kind: 'number' }
      if (typeof lit.value === 'boolean') return { kind: 'boolean' }

      return { kind: 'unknown' }
    }
    default: {
      const read = constantReadType(node, ctx.moduleStaticExprs) ?? memberReadType(node, ctx)
      if (read !== undefined) return read
      ctx.warnings.push(`Unknown type annotation: ${node.type}.`)

      return { kind: 'unknown' }
    }
  }
}

/** `Todo['id']` over an object type this file declares: the type of that field. */
function memberReadType(node: AnyNode, ctx: ParseCtx): TypeIR | undefined {
  if (node.type !== 'TSIndexedAccessType' || node.objectType?.type !== 'TSTypeReference') return undefined
  const fields = ctx.objectTypeAliases.get(node.objectType.typeName?.name as string)?.fields

  return fields?.find((f) => f.name === node.indexType?.literal?.value)?.type
}

/** Alias body → whether it is a plain type: one a reference can be read as, with no declaration of its own. */
function isPlainAliasBody(body: AnyNode | undefined): boolean {
  switch (body?.type) {
    case 'TSParenthesizedType':
      return isPlainAliasBody(body.typeAnnotation as AnyNode | undefined)
    case 'TSStringKeyword':
    case 'TSNumberKeyword':
    case 'TSBooleanKeyword':
    case 'TSLiteralType':
    case 'TSArrayType':
    case 'TSTypeOperator':
    case 'TSTypeQuery':
    case 'TSIndexedAccessType':
    case 'TSTypeReference':
    case 'TSFunctionType':
      return true
    case 'TSUnionType': {
      const present = (body.types as AnyNode[]).filter((t) => t.type !== 'TSNullKeyword' && t.type !== 'TSUndefinedKeyword')

      return present.length === 1 ? isPlainAliasBody(present[0]) : present.every((t) => t.type === 'TSLiteralType' || t.type === 'TSTypeReference' || t.type.endsWith('Keyword'))
    }
    default:
      return false
  }
}

/** `type Int = number`, `type Double = number`: the documented way to pick a native number type. The name IS the type. */
const NATIVE_SCALARS: ReadonlySet<string> = new Set(['Int', 'Long', 'Double', 'Float', 'Bool', 'Boolean', 'String'])

/** See `ParseCtx.plainAliases`. An alias with type parameters keeps its name (it is not one type). */
function collectPlainAliases(body: AnyNode[]): Map<string, AnyNode> {
  const out = new Map<string, AnyNode>()
  for (const node of body) {
    const alias = node.type === 'ExportNamedDeclaration' ? (node.declaration as AnyNode | undefined) : node
    if (alias?.type !== 'TSTypeAliasDeclaration' || alias.typeParameters?.params?.length > 0) continue
    const type = alias.typeAnnotation as AnyNode | undefined
    const name = alias.id.name as string
    if (type !== undefined && isPlainAliasBody(type) && !NATIVE_SCALARS.has(name)) out.set(name, type)
  }

  return out
}

/** `Row | string`: a declared type beside another one, which no native type is. */
function isOfSeveralTypes(type: TypeIR): boolean {
  const values = type.kind === 'union' ? type.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined') : []

  return values.length > 1 && values.some((b) => b.kind === 'typeRef')
}

/**
 * The type a reference to the plain alias `name` is read as, or undefined when it keeps its name: an enum, an alias of
 * an object type (it names a struct), one that reads itself (`type Json = string | Json[]`).
 */
function plainAliasType(name: string, ctx: ParseCtx): TypeIR | undefined {
  const body = ctx.plainAliases?.get(name)
  if (body === undefined || ctx.enumTypeNames.has(name)) return undefined
  const { plainAliases, warnings } = ctx
  const own: string[] = []
  // Without itself, so a self reference inside the body ends as the bare name.
  ctx.plainAliases = new Map([...plainAliases!].filter(([n]) => n !== name))
  ctx.warnings = own
  try {
    const type = parseTypeAnnotation(body, ctx)

    return type.kind === 'object' || isOfSeveralTypes(type) ? undefined : type
  } finally {
    ctx.plainAliases = plainAliases!
    ctx.warnings = warnings
    // One alias is read at every use of it; what is wrong with its body is said once.
    for (const w of own) if (!warnings.includes(w)) warnings.push(w)
  }
}

/**
 * Source location ("line:col", 1-based) of an oxc node in the file as it is
 * written: the parsed text can have renamed or copied parts in it. oxc AST
 * nodes carry `.start`/`.end` but no `.loc`. Used to point every
 * "unsupported construct" diagnostic at the EXACT site instead of a bare
 * node-type name. Returns "?:?" when the offset is absent.
 */
function locOf(node: AnyNode, ctx: ParseCtx): string {
  return typeof node?.start === 'number' ? writtenLocation(ctx.source, node.start) : '?:?'
}

/**
 * Push a LOCATED + ACTIONABLE "unsupported construct" warning and return a
 * safe fallback ExprIR. PMTC compiles a narrow declarative TS subset; before
 * this, out-of-subset expressions degraded to a bare `Unsupported
 * expression: <NodeType>` (no line, no fix) — or, for several constructs, a
 * SILENT `''`. That silent/locationless drop was the #1 trust-killer: the
 * construct vanished and surfaced later as a confusing swiftc/kotlinc failure,
 * or as wrong output with no signal at all. Each call now names the exact site
 * AND how to express the intent inside the supported subset, and the CLI
 * already prints `result.warnings`, so the developer actually sees it.
 */
/**
 * Whether a `Map` VALUE type has a concrete native spelling on both targets.
 * A dictionary value needs no Hashable/Equatable conformance — only a type
 * swiftc/kotlinc can name. That is a scalar, a struct/enum this file declares
 * (`type X = { … }` / `interface X { … }` / a string-literal union — all
 * synthesized into a Swift struct/enum and a Kotlin data class/enum), or an
 * array of those (the group-by idiom, `Map<string, Todo[]>`). An INLINE object
 * type (`Map<string, { x: number }>`) has no name to put in the dictionary
 * type, and an imported/unknown typeRef is not synthesized into this module —
 * both stay a named warning.
 */
/**
 * Recognise the index-by idiom `src.map((x) => [key, value])` as the argument
 * of `new Map(…)`. The callback must take exactly ONE identifier parameter (the
 * index form `(x, i) =>` has no native twin here) and return a two-element
 * array literal, either as its expression body or as a single `return`. Any
 * other argument shape returns `null` and falls through to the literal-pair /
 * warning paths.
 */
function tryParseMapFromPairs(
  arg: AnyNode | undefined,
  ctx: ParseCtx,
): { source: ExprIR; param: string; key: ExprIR; value: ExprIR } | null {
  if (arg?.type !== 'CallExpression') return null
  const callee = arg.callee as AnyNode
  if (callee?.type !== 'MemberExpression' || callee.computed) return null
  if (callee.property?.type !== 'Identifier' || callee.property.name !== 'map') return null
  if ((arg.arguments?.length ?? 0) !== 1) return null
  const fnNode = arg.arguments[0] as AnyNode
  if (fnNode?.type !== 'ArrowFunctionExpression' && fnNode?.type !== 'FunctionExpression') return null
  const params = (fnNode.params as AnyNode[] | undefined) ?? []
  if (params.length !== 1 || params[0]?.type !== 'Identifier') return null
  let bodyNode = fnNode.body as AnyNode
  if (bodyNode?.type === 'BlockStatement') {
    const stmts = (bodyNode.body as AnyNode[] | undefined) ?? []
    if (stmts.length !== 1 || stmts[0]?.type !== 'ReturnStatement') return null
    bodyNode = stmts[0].argument as AnyNode
  }
  while (bodyNode?.type === 'ParenthesizedExpression') bodyNode = bodyNode.expression as AnyNode
  if (bodyNode?.type !== 'ArrayExpression') return null
  const els = (bodyNode.elements as AnyNode[] | undefined) ?? []
  if (els.length !== 2 || !els[0] || !els[1]) return null
  if (els[0].type === 'SpreadElement' || els[1].type === 'SpreadElement') return null
  // Parse the arrow as a whole so its parameter scoping (shadowing, signal
  // auto-call suppression) is exactly what any other callback gets.
  const fn = parseExpr(fnNode, ctx)
  if (fn.kind !== 'arrow' || fn.params.length !== 1) return null
  const returned =
    fn.stmts !== undefined && fn.stmts.length === 1 && fn.stmts[0]!.kind === 'return'
      ? (fn.stmts[0] as Extract<StatementIR, { kind: 'return' }>).expr
      : fn.body
  // The AST check above saw through parens (`(x) => ([k, v])`); the IR keeps them, so this must too, or a
  // parenthesised pair was refused as "not `xs.map((x) => [k, v])`".
  const body = returned === undefined ? undefined : unparenExpr(returned)
  if (body === undefined || body.kind !== 'array' || body.elements.length !== 2) return null

  return {
    source: parseExpr(callee.object as AnyNode, ctx),
    param: fn.params[0]!,
    key: body.elements[0]!,
    value: body.elements[1]!,
  }
}

function isNativeMapValueType(t: TypeIR, ctx: ParseCtx): boolean {
  if (t.kind === 'number' || t.kind === 'string' || t.kind === 'boolean' || isAny(t)) return true
  if (t.kind === 'array') return isNativeMapValueType(t.element, ctx)
  if (t.kind === 'typeRef' && t.args.length === 0) {
    return ctx.objectTypeAliases.has(t.name) || ctx.enumTypeNames.has(t.name)
  }

  return false
}

function describeMapValueType(t: TypeIR): string {
  switch (t.kind) {
    case 'object':
      return '{ … }'
    case 'typeRef':
      return t.name
    case 'array':
      return `${describeMapValueType(t.element)}[]`
    case 'union':
      return 'a union'
    default:
      return t.kind
  }
}

function unsupportedExpr(
  ctx: ParseCtx,
  node: AnyNode,
  what: string,
  hint: string,
  fallback: ExprIR = { kind: 'literal', value: '' },
): ExprIR {
  ctx.warnings.push(`[${locOf(node, ctx)}] ${what} is not supported in native (PMTC) — ${hint}`)
  return fallback
}

/**
 * Whether the call `callee()` at `node` reads a value that stays the same within one expression: a signal, a computed,
 * or a field that a library's declaration reads by a call (`q.error()`).
 */
function readsOneValue(callee: ExprIR, node: AnyNode, ctx: ParseCtx): boolean {
  const owner = callee.kind === 'member' ? callee.object : callee
  if (owner.kind !== 'identifier' || ctx.programAst === undefined) return false
  const near = declarationsAround(ctx.programAst, node).get(owner.name)
  const declared = near === undefined ? declarationsOf(ctx.programAst.body as AnyNode[]).get(owner.name) : near.node
  const init = declared?.init as AnyNode | null | undefined
  const decl = init && ctx.pluginDecls.get(init)
  if (callee.kind === 'member') return decl?.kind === 'ext' && pluginCallReadType(decl, callee.property) !== undefined
  const made = init?.callee as AnyNode | undefined

  return decl?.kind === 'signal' || decl?.kind === 'computed' || (made?.type === 'Identifier' && (made.name === 'signal' || made.name === 'computed'))
}

function parseExpr(node: AnyNode, ctx: ParseCtx): ExprIR {
  const expr = parseExprBody(node, ctx)
  recordSourceOffset(expr, node.start)

  return expr
}

/** Reads what `declarator` declares as `name`: under its own name, or under the container that a pattern is taken apart through. */
const readOf = (name: string, declarator: AnyNode, ctx: ParseCtx): ExprIR =>
  declarator.id?.type === 'Identifier' ? boundIdentifier(name, ctx.names.declaredBy(declarator.id)) : madeIdentifier(name)

/** What `.property` read off `object` stands for: an export of a namespace import, or a property of what the object is. */
function memberBinding(object: ExprIR, property: string, ctx: ParseCtx): Binding | undefined {
  const binding = bindingOf(object)

  return binding === undefined ? undefined : ctx.names.member(binding, property)
}

function parseExprBody(node: AnyNode, ctx: ParseCtx): ExprIR {
  switch (node.type) {
    case 'Literal':
    case 'NumericLiteral':
    case 'StringLiteral':
    case 'BooleanLiteral': {
      // A regex literal (`/pat/flags`) is a `Literal` node carrying a `regex`
      // field. Neither target has JS regex-literal syntax + `.match`/`.test`/
      // regex-`.replace` (Swift uses `Regex`/`.firstMatch(of:)`, Kotlin
      // `Regex(...)`), so pre-fix it emitted the raw `/pat/flags` VERBATIM —
      // uncompilable Swift/Kotlin with ZERO warnings (a silent-drop). Faithful
      // regex lowering is a large semantics undertaking (flags, capture groups,
      // match-API shape); for now turn the silent mis-emit into a NAMED warning
      // + a safe `""` fallback (never the uncompilable verbatim regex).
      const regexNode = node as { regex?: { pattern: string; flags: string }; raw?: string }
      if (regexNode.regex !== undefined) {
        ctx.warnings.push(
          `[${locOf(node, ctx)}] Regex literals aren't supported in native (PMTC) — \`${regexNode.raw ?? '/…/'}\` has no Swift/Kotlin equivalent (it was emitted verbatim and uncompilable before). Rewrite string work without a RegExp, or keep regex logic in a web-only helper.`,
        )

        return { kind: 'literal', value: '' }
      }
      // A numeric literal WRITTEN with a decimal point is a Double even when
      // its value is integral: `10.0` and `0.0` are `Number.isInteger`, so the
      // value alone cannot tell them from `10` and `0`, and they emitted as
      // Int — poisoning every expression they took part in. The source text is
      // the only evidence, so read it off `raw`. (`2.5` needs no help; its
      // value is already fractional.)
      if (typeof node.value === 'number') {
        const raw = (node as { raw?: string }).raw
        if (typeof raw === 'string' && /[.eE]/.test(raw)) {
          return { kind: 'literal', value: node.value, float: true }
        }
      }

      return { kind: 'literal', value: node.value }
    }
    case 'Identifier':
      // `undefined` as a VALUE expression (`x !== undefined`) lowers to
      // the nullish literal — Swift/Kotlin have one nullish value (nil/
      // null), and emitting the bare identifier `undefined` is an
      // unresolved reference on both targets. (The TYPE-level
      // `undefined` is a separate TypeIR kind, handled in the type
      // emitters.)
      // `undefined: true` keeps which nil the source wrote, for the readers that must tell them apart (see ExprIR).
      if (node.name === 'undefined') return { kind: 'literal', value: null, undefined: true }
      {
        // A request binding (an endpoint) has no native value: only its calls lower. Read as a value (`run(other)`,
        // `[other]`, a prop) it named a declaration no native code makes, and neither target built, with no warning.
        const request = requestValueName(node, ctx)
        if (request !== undefined) {
          return unsupportedExpr(
            ctx,
            node,
            `the request \`${request}\` used as a value`,
            `a request (an @pyreon/http endpoint) declares nothing natively; only its calls lower. Call it where it is used (\`await ${request}(…)\`, \`${request}.query()\`, \`${request}.mutation()\`); an alias \`const x = ${request}\` in a component lowers the same calls of \`x\`.`,
          )
        }
      }
      const pluginAlias = ctx.pluginAliases.get(node.name as string)
      // An alias that is the name itself (a service, an instance) only marks it: this place of it has a binding of its own.
      if (pluginAlias !== undefined && !(pluginAlias.kind === 'identifier' && pluginAlias.name === node.name)) return cloneIr(pluginAlias)
      // Hook-field-alias lowering: a name bound via `const { data } =
      // useFetch(url)` rewrites to a `container.field` member access
      // (`__pyHookN.data`), so `data()` / `isPending` lower to the same IR
      // as the supported single-binding `q.data()` / `q.isPending` — emit
      // unchanged. Only destructured locals (which previously warn-dropped)
      // are ever in this map, so no previously-compiling code can change.
      {
        const fieldAlias = ctx.hookFieldAliases.get(node.name as string)
        if (fieldAlias !== undefined) return recordWrittenName(destructureAccess(fieldAlias.object, fieldAlias.path), node.name as string)
      }

      return boundIdentifier(node.name as string, parsedBinding(node))
    case 'CallExpression': {
      const frozen = frozenLiteral(node)
      if (frozen !== undefined) return parseExpr(frozen, ctx)
      // `Date.parse` / `Date.UTC` and the Date methods (`d.getFullYear()`, `d.toISOString()`, …) — see date-lowering.ts.
      {
        const date = lowerDateNode(node, (n) => parseExpr(n, ctx), dateIsShadowed(ctx))
        if (date !== undefined) return date
      }
      // `JSON.parse(x)` / `JSON.stringify(x)` — no native lowering yet
      // (Swift needs a JSONEncoder/Decoder bridge gated on Codable
      // conformance; Kotlin needs kotlinx `Json` + imports). Pre-fix the
      // call emitted VERBATIM (`JSON.stringify(todos)`) — an unresolved
      // `JSON` reference on BOTH targets, with no warning. Fail loudly.
      if (
        node.callee?.type === 'MemberExpression' &&
        node.callee.object?.type === 'Identifier' &&
        node.callee.object.name === 'JSON' &&
        (node.callee.property?.name === 'parse' || node.callee.property?.name === 'stringify')
      ) {
        // `JSON.stringify(x)` LOWERS — the SAFE half. The arg is Encodable on
        // both targets (emitted structs are Codable / @Serializable, and
        // scalars/arrays conform too), so Swift `JSONEncoder().encode` /
        // Kotlin `Json.encodeToString` serialize it. A pretty-print 2nd arg
        // (`JSON.stringify(x, null, 2)`) is ignored in v1 (compact only).
        const argNodes = node.arguments as AnyNode[] | undefined
        if (node.callee.property?.name === 'stringify' && argNodes && argNodes.length >= 1) {
          return { kind: 'json-stringify', arg: parseExpr(argNodes[0], ctx) }
        }
        // `JSON.parse(text)` decodes into the type the source names (see `json-parse` in types.ts). The type is
        // attached by the position that names it — the `as T` cast, a `const x: T` annotation, a typed helper's
        // `return` — so it starts untyped here. A reviver (2nd argument) has no native equivalent.
        if (node.callee.property?.name === 'parse' && argNodes && argNodes.length === 1) {
          return { kind: 'json-parse', arg: parseExpr(argNodes[0], ctx) }
        }
        // A no-arg `JSON.stringify()` / `JSON.parse()`, or a `JSON.parse` reviver, falls here.
        return unsupportedExpr(
          ctx,
          node,
          `\`JSON.${node.callee.property.name}\``,
          node.callee.property?.name === 'parse'
            ? 'only the one-argument form lowers — a reviver function has no native equivalent. Decode into a named type (`JSON.parse(s) as T`) and transform the result instead.'
            : 'no native lowering for this shape yet — a serialization bridge is a tracked follow-up.',
        )
      }
      // A method call a plugin recognizes by shape (`CompilerPlugin.methodCalls`).
      const pluginCall = tryPluginMethodCall(node, ctx)
      if (pluginCall !== undefined) return pluginCall
      // A call a plugin recognizes by a callee it recorded when it scanned the file (`CompilerPlugin.callExprs`).
      const calleeCall = tryPluginCallExpr(node, ctx)
      if (calleeCall !== undefined) return calleeCall
      // A claimed library function keeps the callee spelling its plugin asked for (`FunctionLowering.irName`).
      const parsedCallee0 = parseExpr(node.callee, ctx)
      // `Number.isNaN` / `Number.isFinite` / `Number.parseInt` / `Number.parseFloat` are the namespaced spellings of
      // the globals `isNaN` / `isFinite` / `parseInt` / `parseFloat`. For the numeric arguments native code carries
      // they agree, so they canonicalize to ONE callee here and each emitter keeps ONE lowering per function. Before,
      // only the global spellings lowered and the namespaced ones were emitted verbatim (`Number.isNaN(v)` — a
      // compile error on both targets, with no warning).
      const parsedCallee =
        parsedCallee0.kind === 'member' &&
        parsedCallee0.optional !== true &&
        parsedCallee0.object.kind === 'identifier' &&
        parsedCallee0.object.name === 'Number' &&
        NUMBER_NAMESPACE_ALIASES.has(parsedCallee0.property)
          ? boundIdentifier(parsedCallee0.property, memberBinding(parsedCallee0.object, parsedCallee0.property, ctx))
          : parsedCallee0
      const irName =
        parsedCallee.kind === 'identifier' ? functionIrName(parsedCallee.name) : undefined
      const callee =
        irName === undefined ? parsedCallee : boundIdentifier(irName, bindingOf(parsedCallee))
      const args = (node.arguments as AnyNode[]).map((a) => parseExpr(a, ctx))
      const [each] = args
      if (callee.kind === 'member' && callee.property === 'forEach' && each?.kind === 'arrow' && each.stmts !== undefined) {
        args[0] = { ...each, stmts: withoutReturnedValues(each.stmts) }
      }
      // `node.optional` is set for the `f?.()` link of an optional chain
      // (oxc wraps the chain in a ChainExpression; each call carries its own
      // optional flag). Threaded to the emit → Swift `f?(args)` / Kotlin
      // `f?.invoke(args)`.
      return node.optional === true
        ? { kind: 'call', callee, args, optional: true }
        : { kind: 'call', callee, args }
    }
    case 'MemberExpression': {
      const object = parseExpr(node.object, ctx)
      // Computed access (`xs[i]`) — the property is an EXPRESSION, not
      // a name. Pre-PR-D this fell through to the member case with
      // `property: undefined` → emitted `xs.undefined`.
      if (node.computed === true) {
        // `a?.[i]` — the optional COMPUTED link carries the flag; the emit
        // lowers it to the guarded safe-index idiom (see the index IR doc).
        return node.optional === true
          ? { kind: 'index', object, index: parseExpr(node.property, ctx), optional: true }
          : { kind: 'index', object, index: parseExpr(node.property, ctx) }
      }
      const property = node.property?.name as string
      // `node.optional` is set for the `a?.b` link of an optional chain
      // (oxc wraps the whole chain in a ChainExpression, but each member
      // carries its own optional flag). Plain `a.b` has it false/undefined.
      const read: Extract<ExprIR, { kind: 'member' }> = node.optional === true
        ? { kind: 'member', object, property, optional: true }
        : { kind: 'member', object, property }
      const owner = bindingOf(object)

      return (owner?.kind === 'package' || owner?.kind === 'app') && owner.name === '*' ? { ...read, [BOUND]: ctx.names.member(owner, property) } : read
    }
    case 'BinaryExpression': {
      // Arithmetic operators (existing) + comparison/equality operators
      // (Parser-A slice). Pyreon source uses `===` / `!==` which evaluate
      // the same as `==` / `!=` for the value types signals carry; the
      // emitter coalesces to the native target's `==` / `!=`.
      // Arithmetic + bitwise — both lower to a `binary` IR node. The bitwise
      // operators (`>>>` included) lower to the runtimes' 32-bit helpers
      // (`integer-arithmetic.ts`), which give the web's ToInt32 results.
      const arith = ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>', '>>>', '**'] as const
      const compMap: Record<string, '==' | '!=' | '<' | '>' | '<=' | '>='> = {
        '===': '==',
        '!==': '!=',
        '==': '==',
        '!=': '!=',
        '<': '<',
        '>': '>',
        '<=': '<=',
        '>=': '>=',
      }
      const op = node.operator as string
      if ((arith as readonly string[]).includes(op)) {
        return {
          kind: 'binary',
          op: op as (typeof arith)[number],
          left: parseExpr(node.left, ctx),
          right: parseExpr(node.right, ctx),
        }
      }
      const compOp = compMap[op]
      if (compOp) {
        const cmp: Extract<ExprIR, { kind: 'comparison' }> = { kind: 'comparison', op: compOp, left: parseExpr(node.left, ctx), right: parseExpr(node.right, ctx) }
        // `===` / `!==` tell `null` from `undefined`; `==` / `!=` do not (nil-only.ts).
        if (op === '===' || op === '!==') cmp.strict = true

        return cmp
      }
      // `e instanceof Error` on a `catch` binding — the idiomatic narrowing TypeScript requires (the binding is
      // `unknown`). Natively every caught value IS an error (only an `Error` or a string can be thrown, both lowered to
      // the native error type), so the test is constant. A subclass test (`RangeError`) cannot be answered: the
      // native error does not keep the JavaScript class.
      if (
        op === 'instanceof' &&
        node.left?.type === 'Identifier' &&
        _catchParams.includes(node.left.name as string) &&
        node.right?.type === 'Identifier'
      ) {
        if (node.right.name === 'Error') return { kind: 'literal', value: true }
        ctx.warnings.push(
          `[${locOf(node, ctx)}] \`${node.left.name as string} instanceof ${node.right.name as string}\` is not lowered to native: the native error keeps the message, not the JavaScript error class. Test \`instanceof Error\`, or carry the distinction in the message.`,
        )

        return { kind: 'literal', value: false }
      }
      ctx.warnings.push(
        `[${locOf(node, ctx)}] Binary operator \`${op}\` is not supported in native (PMTC) — emitting \`+\` as a fallback (likely wrong); rewrite using a supported operator.`,
      )

      return {
        kind: 'binary',
        op: '+',
        left: parseExpr(node.left, ctx),
        right: parseExpr(node.right, ctx),
      }
    }
    case 'SequenceExpression': {
      // Plain Mode's TOTAL-TRACKING prologue: `(void (a()), <expr>)` — the
      // `void` reads exist only so the WEB effect subscribes to deps a branch
      // might skip. SwiftUI and Compose track every read of the evaluated
      // expression on their own, so the prologue has no native meaning: lower
      // the sequence to its last element. Any OTHER sequence is a real comma
      // expression with side effects and stays unsupported (warned).
      const exprs = (node.expressions ?? []) as AnyNode[]
      let last = exprs[exprs.length - 1]
      // `(void a, (expr))` — the kept element's own parens are source
      // grouping, exactly what an arrow body `=> (expr)` drops.
      while (last?.type === 'ParenthesizedExpression') last = last.expression as AnyNode
      const prologueOnly =
        exprs.length >= 2 &&
        exprs.slice(0, -1).every((e) => e.type === 'UnaryExpression' && e.operator === 'void')
      if (prologueOnly && last) return parseExpr(last, ctx)

      return unsupportedExpr(
        ctx,
        node,
        'A comma expression (`SequenceExpression`)',
        'evaluate the side effects as separate statements, then use the value.',
      )
    }
    case 'UnaryExpression': {
      // Parser-B: `!t.done`, `-x`, `+x`. Both Swift and Kotlin accept
      // these as prefix unary verbatim. Other unary operators (`typeof`,
      // `void`, `delete`) don't have idiomatic native equivalents —
      // warn + degrade. `++` / `--` are UpdateExpression, not Unary.
      // `typeof x` is the word for x's static type (typeof-lowering.ts); the emitters name a type they cannot say.
      const known: ('!' | '-' | '+' | '~' | 'typeof')[] = ['!', '-', '+', '~', 'typeof']
      const op = node.operator as string
      if (!(known as readonly string[]).includes(op)) {
        return unsupportedExpr(
          ctx,
          node,
          `Unary operator \`${op}\``,
          'only `!`, `-`, `+`, `~` and `typeof` are supported on native.',
        )
      }

      return {
        kind: 'unary',
        op: op as '!' | '-' | '+' | '~' | 'typeof',
        argument: parseExpr(node.argument, ctx),
      }
    }
    case 'LogicalExpression': {
      // Parser-C: `a && b`, `a || b`, `a ?? b`. Short-circuit semantics
      // map identically on Swift and Kotlin for && / ||; `??` (nullish
      // coalescing, also a LogicalExpression in oxc) maps to Swift's
      // own `??` and Kotlin's Elvis `?:` at emit time.
      const knownLogical: ('&&' | '||' | '??')[] = ['&&', '||', '??']
      const op = node.operator as string
      if (!(knownLogical as readonly string[]).includes(op)) {
        return unsupportedExpr(
          ctx,
          node,
          `Logical operator \`${op}\``,
          'only `&&`, `||`, `??` are supported on native.',
        )
      }

      const left = parseExpr(node.left, ctx)
      const right = parseExpr(node.right, ctx)

      return (op === '??' ? undefined : eitherNilTest(op as '&&' | '||', left, right, (callee) => readsOneValue(callee, node, ctx))) ?? { kind: 'logical', op: op as '&&' | '||' | '??', left, right }
    }
    case 'SpreadElement': {
      // Array spread: `[...todos(), newTodo]`. Inside an ArrayExpression's
      // elements list, oxc emits SpreadElement entries. The emitter
      // pattern-matches array elements containing a single spread + N
      // literals to render as `target + [literals]` on Swift,
      // `target + listOf(literals)` on Kotlin (immutable concat).
      return { kind: 'spread', argument: parseExpr(node.argument, ctx) }
    }
    case 'ConditionalExpression': {
      // `cond ? a : b` — ternary. TodoMVC's toggle uses this in the
      // map callback: `t.id === id ? {...t, done: !t.done} : t`.
      return {
        kind: 'ternary',
        cond: parseExpr(node.test, ctx),
        then: parseExpr(node.consequent, ctx),
        otherwise: parseExpr(node.alternate, ctx),
      }
    }
    case 'UpdateExpression': {
      // `nextId++` (post) or `++nextId` (pre). Used by TodoMVC's
      // addTodo in the array-literal id assignment. JS post-increment
      // returns the OLD value while side-effect-incrementing; the
      // emit degrades to `x + 1` for the value (Swift / Kotlin
      // `@State` / `var` don't support `++` in expression position),
      // losing the side-effect.
      const op = node.operator as '++' | '--'
      if (op !== '++' && op !== '--') {
        return unsupportedExpr(
          ctx,
          node,
          `Update operator \`${op}\``,
          'only `++` and `--` are supported on native.',
          { kind: 'literal', value: 0 },
        )
      }

      warnAssignedParameter(node.argument, ctx)

      return { kind: 'update', op, argument: parseExpr(node.argument, ctx), ...(node.prefix === true ? { prefix: true as const } : {}) }
    }
    case 'FunctionExpression': {
      // `function (x) { … }` and method shorthand (`{ purchase(p) { … } }`, a Property with `method: true` whose value
      // is a FunctionExpression) are a closure whenever the body does not depend on what an arrow lacks: its own
      // `this`, `arguments`, its own name (recursion) or a generator. Lowered as the block-bodied arrow it then is.
      if (node.generator !== true && !functionNeedsOwnBinding(node)) {
        return parseExpr({ ...node, type: 'ArrowFunctionExpression', expression: false, id: null }, ctx)
      }
      ctx.warnings.push(
        `[${locOf(node, ctx)}] A \`function\` expression that uses its own \`this\`, \`arguments\` or name, or is a generator, is not supported in native (PMTC): a native closure has none of them. Use an arrow function, and pass what it needs as parameters.`,
      )

      return { kind: 'literal', value: '' }
    }
    case 'ArrowFunctionExpression': {
      return withoutAliases((node.params as AnyNode[] | undefined) ?? [], ctx, () => {
        // A DESTRUCTURED callback param (`.map(([k, v]) => k)` /
        // `.map(({ id }) => id)`) has no lowering — the filter below keeps
        // only identifier params, so pre-fix the body referenced UNBOUND
        // names (`pairs.map({ k })` — uncompilable) with no warning. Warn
        // loudly; the fix is a plain param + member/index reads.
        //
        // An OBJECT pattern whose properties are plain field reads (`({ title, done }) =>`, renames included) DOES
        // lower: the parameter gets a synthesized name and each local is aliased to a member read on it for the
        // body's scope (`title` → `__p0.title`), through the same scoped alias map a plugin alias uses — so a nested
        // binding of the same name still hides it. This is the commonest destructure in JSX (`<For>` items, `.map`
        // callbacks). Defaults, rest, nested and computed keys, and every ARRAY pattern keep the warning: their
        // native meaning is not a plain member read (a default needs a nullish test; tuple vs list access differs).
        const plainObjectFields = (p: AnyNode): { local: string; field: string }[] | null => {
          if (p.type !== 'ObjectPattern') return null
          const out: { local: string; field: string }[] = []
          for (const prop of p.properties as AnyNode[]) {
            if (prop.type !== 'Property' && prop.type !== 'ObjectProperty') return null
            if (prop.computed === true) return null
            const key = prop.key as AnyNode
            const value = prop.value as AnyNode
            if (key?.type !== 'Identifier' || value?.type !== 'Identifier') return null
            out.push({ local: value.name as string, field: key.name as string })
          }

          return out
        }
        const paramNodes = node.params as AnyNode[]
        const loweredPatterns = new Map<AnyNode, string>()
        paramNodes.forEach((p) => {
          const fields = plainObjectFields(p)
          if (fields !== null) {
            const synth = `__p${ctx.destructuredParamSeq++}`
            loweredPatterns.set(p, synth)
            for (const f of fields) {
              ctx.pluginAliases.set(f.local, {
                kind: 'member',
                object: madeIdentifier(synth),
                property: f.field,
              })
            }
          } else if (p.type === 'ArrayPattern' || p.type === 'ObjectPattern') {
            ctx.warnings.push(
              `[${locOf(node, ctx)}] A destructured callback parameter (\`([a, b]) =>\` / \`({ a = 1, ...rest }) =>\`) is not supported in native (PMTC) — take a plain parameter and read fields/indices (\`(pair) => pair.a\`). A plain object pattern (\`({ a, b: c }) =>\`) is supported.`,
            )
          }
        })
        const identParams = paramNodes.filter((p) => p.type === 'Identifier' || loweredPatterns.has(p))
        const params = identParams.map((p) => loweredPatterns.get(p) ?? (p.name as string))
        // Annotations, index-aligned. A standalone Swift closure cannot infer
        // its param types (`let f = { r in … }` is 'cannot infer type of
        // closure parameter'), so what the author wrote must survive to emit.
        const returnAnnotNode = (node.returnType as AnyNode | undefined)?.typeAnnotation
        const returnAnnot = returnAnnotNode
          ? parseTypeAnnotation(returnAnnotNode as AnyNode, ctx)
          : undefined
        const paramTypes = identParams.map((p) => {
          const annot = p.typeAnnotation?.typeAnnotation as AnyNode | undefined
          return annot ? parseTypeAnnotation(annot, ctx) : undefined
        })
        const body = node.body
        const isExpressionBody = body.type !== 'BlockStatement'
        if (isExpressionBody) {
          // Comma-operator arrow body — `() => (a.set(1), b.set(2))`, the
          // compact multi-write handler idiom. A SequenceExpression has no
          // native VALUE lowering, but in an ARROW BODY the value is
          // discarded — lower each sub-expression to its own STATEMENT
          // (pre-fix this warned + emitted a `("")` junk body, dropping
          // BOTH writes). Value-position sequences still warn.
          const seqBody =
            body.type === 'ParenthesizedExpression' &&
            (body.expression as AnyNode | undefined)?.type === 'SequenceExpression'
              ? (body.expression as AnyNode)
              : body.type === 'SequenceExpression'
                ? body
                : undefined
          if (seqBody !== undefined) {
            const stmts: StatementIR[] = ((seqBody.expressions as AnyNode[]) ?? []).map((x) => ({
              kind: 'expr',
              expr: parseExpr(x, ctx),
            }))

            return {
              kind: 'arrow',
              async: node.async === true,
              params,
              paramTypes,
              returnAnnot,
              body: { kind: 'literal', value: '' },
              stmts,
            }
          }

          return {
            kind: 'arrow',
            async: node.async === true,
            params,
            paramTypes,
            returnAnnot,
            body: parseExpr(body, ctx),
          }
        }
        // Block body. The common compact case — a single expression/return
        // statement (`() => { count.set(c() + 1) }`) — keeps the lean
        // single-expr `body` shape (every downstream accessor / `.update` /
        // action emit already handles it; backward-compat).
        const stmts = body.body as AnyNode[]
        if (stmts.length === 0) {
          return {
            kind: 'arrow',
            async: node.async === true,
            params,
            paramTypes,
            returnAnnot,
            body: { kind: 'literal', value: '' },
          }
        }
        // An ASSIGNMENT is a statement in the IR, not an expression, so
        // `() => { flow.config.pannable = false }` must keep the statement path
        // — collapsed to an expression body it reached `parseExpr`, which
        // rejects `AssignmentExpression`, and the handler emitted EMPTY on both
        // targets while the two-statement spelling of the same intent worked.
        const onlyIsAssignment =
          stmts.length === 1 &&
          stmts[0]!.type === 'ExpressionStatement' &&
          (stmts[0]!.expression?.type === 'AssignmentExpression' ||
            stmts[0]!.expression?.type === 'UpdateExpression')
        if (
          stmts.length === 1 &&
          !onlyIsAssignment &&
          (stmts[0]!.type === 'ExpressionStatement' || stmts[0]!.type === 'ReturnStatement')
        ) {
          const only = stmts[0]!
          const inner = only.type === 'ReturnStatement' ? only.argument : only.expression
          if (!inner)
            return {
              kind: 'arrow',
              async: node.async === true,
              params,
              paramTypes,
              returnAnnot,
              body: { kind: 'literal', value: '' },
            }

          const collapsed = parseExpr(inner, ctx)
          // `{ xs.reverse() }` discards the call's result; the collapsed `() => xs.reverse()` would return it.
          if (only.type === 'ExpressionStatement' && collapsed.kind === 'call') discardedCalls.add(collapsed)

          return {
            kind: 'arrow',
            async: node.async === true,
            params,
            paramTypes,
            returnAnnot,
            body: collapsed,
          }
        }
        // MULTIPLE statements (or a single non-expr/return statement like an
        // `if`) — carry the FULL statement list. The pre-fix `.find()` kept
        // only the first matching statement and silently dropped the rest — a
        // HIGH "1 code, all platforms" bug: `onPress={() => { a.set(1);
        // b.set(2) }}` lost the `b` update on both targets. `body` is a
        // sentinel; `emitSwiftAction` / `emitKotlinAction` read `stmts`.
        const blockStmts = parseStatementBlock(body, ctx)

        return {
          kind: 'arrow',
          async: node.async === true,
          params,
          paramTypes,
          returnAnnot,
          body: { kind: 'literal', value: '' },
          stmts: blockStmts,
        }
      })
    }

    case 'ArrayExpression': {
      // A sparse array literal (`[1, , 2]`) is valid TS — oxc represents the
      // hole as a `null` entry, not an AST node — but every downstream reader
      // dereferences `.type` unconditionally, so an unguarded map crashed the
      // WHOLE transform with an opaque `null is not an object`, no filename,
      // no line. Lower a hole to the `undefined` IDENTIFIER (the same shape
      // `undefined` gets everywhere else in this file — `{kind:'undefined'}`
      // is a TYPE-IR variant, not an expr one; using it here as an ExprIR
      // compiles past the `as` cast but crashes downstream readers that
      // switch on the real ExprIR kind set, e.g. `inferType`'s array-element
      // walk, which has no case for it and falls off the end returning
      // `undefined` where a `TypeIR` was expected) — matching what reading
      // the hole produces on both the web and every native target, and
      // keeping element POSITIONS lined up rather than collapsing the array.
      const elements = (node.elements as (AnyNode | null)[]).map((e) =>
        e === null ? madeIdentifier('undefined') : parseExpr(e, ctx),
      )

      return { kind: 'array', elements }
    }
    case 'ObjectExpression': {
      // G4: ObjectExpression carries both regular fields (`a: 1`) AND
      // spread members (`...x`) in `properties`. The parser previously
      // filtered out spreads silently — the partial-update idiom
      // `{ ...t, done: !t.done }` lost the spread data, leaving emit
      // targets unable to produce correct copy-with-overrides shapes.
      const properties = node.properties as AnyNode[]
      const fields: { name: string; value: ExprIR; afterSpreads?: number }[] = []
      const spreads: ExprIR[] = []
      for (const p of properties) {
        // A getter or setter is a Property whose value is a FunctionExpression, like a method. Natively the field is a
        // stored value, so the function became the field itself (`total: { … }` in a number field). Named instead.
        if (p.type === 'Property' && (p.kind === 'get' || p.kind === 'set')) {
          const key = staticPropKey(p) ?? '[…]'
          ctx.warnings.push(
            p.kind === 'get'
              ? `[${locOf(p, ctx)}] A getter in an object literal (\`get ${key}() { … }\`) is not supported in native (PMTC): a native field holds a value and runs no code when it is read, so the field was left out. Write the value (\`${key}: …\`), or a function its readers call (\`${key}: () => …\`).`
              : `[${locOf(p, ctx)}] A setter in an object literal (\`set ${key}(v) { … }\`) is not supported in native (PMTC): assigning a native field runs no code, so the setter was left out. Write a function its writers call (\`set${key.charAt(0).toUpperCase()}${key.slice(1)}: (v) => { … }\`).`,
          )
          continue
        }
        // A COMPUTED key (`{ [k]: v }`) has `computed: true`; its `key` is the
        // key EXPRESSION, not a static name. Pre-fix the `p.key?.name` check
        // below matched an identifier-keyed computed prop (`{ [k]: 1 }` where
        // `k` is a var) and used the VARIABLE NAME `k` as the struct field —
        // a silent mis-emit (`__Obj0(k: 1)`, and a downstream `o[k]` / `o.a`
        // read misses). A native struct/data-class needs static field names, so
        // a computed key has no faithful lowering → a NAMED warning (never the
        // silent wrong field).
        const constant = p.type === 'Property' && p.computed === true ? constantKey(p, ctx.staticExprsAt) : undefined
        if (p.type === 'Property' && p.computed === true && constant === undefined) {
          ctx.warnings.push(
            `[${locOf(p, ctx)}] Computed object keys (\`{ [expr]: … }\`) aren't supported in native (PMTC) — a struct/data-class needs static field names. Use static keys, or build a dictionary with \`new Map()\`.`,
          )
          continue
        }
        // A STRING-LITERAL key (`{ 'posts.*': true }`) is ordinary TS and was
        // dropped here SILENTLY — no field, no warning, unlike the computed
        // key above. Preserve it: consumers that need a static struct field
        // name check the name themselves (a permission map, for instance, is
        // read as data and never becomes a struct).
        const literalKey =
          constant ??
          (p.type === 'Property' && p.key?.type === 'Literal' && typeof p.key.value === 'string'
            ? (p.key.value as string)
            : undefined)
        if (p.type === 'Property' && (p.key?.name || literalKey !== undefined)) {
          _objectLiteralDepth++
          let parsedValue: ExprIR
          try {
            parsedValue = parseExpr(p.value, ctx)
          } finally {
            _objectLiteralDepth--
          }
          fields.push({
            name: literalKey ?? (p.key.name as string),
            value: parsedValue,
            // Source ORDER against the spreads — the half the IR dropped.
            afterSpreads: spreads.length,
          })
        } else if (p.type === 'SpreadElement') {
          // A spread's operand is part of the enclosing literal, never a value of its own: an empty `{}` in it
          // (`...(c ? { tag: null } : {})`) contributes nothing, which the spread lowerings write as such.
          _objectLiteralDepth++
          try {
            spreads.push(parseExpr(p.argument, ctx))
          } finally {
            _objectLiteralDepth--
          }
        } else {
          // What is left is a NUMERIC-literal key (`{ 1: 'a' }`) — neither an
          // identifier nor a string. It was dropped with no signal, the same
          // silent-drop the string-literal key above used to be.
          ctx.warnings.push(
            `[${locOf(p, ctx)}] A numeric object key (\`{ 1: … }\`) is not supported in native (PMTC) — a struct/data-class field needs an identifier name, so the entry was dropped. Use a named key, or build a dictionary with \`new Map()\`.`,
          )
        }
      }
      // An EMPTY object literal has no native lowering and produced no
      // warning. Both emitters render a fieldless object as `()` — Swift's
      // empty TUPLE, i.e. Void — so:
      //
      //   signal({})                    Swift: `@State private var u: Any = ()`
      //                                 compiles, but the value is Void, not an
      //                                 object. SILENT semantic break.
      //                                 Kotlin: fails to infer T.
      //   signal<{ name?: string }>({}) `@State private var u: CU = ()`
      //                                 fails on BOTH targets.
      //
      // Warned rather than lowered. Emitting an empty struct would fix the
      // first shape but NOT the second: there the literal is empty while the
      // TYPE ANNOTATION carries the fields, so a struct synthesized from the
      // literal would drop `name` and the later `u().name` would fail anyway.
      // Synthesizing from the annotation is a real feature; a warning that
      // names the shape and the fix is the honest thing to ship today.
      //
      // NESTED `{}` is excluded, and that exclusion is load-bearing rather than
      // tidy. The problem described above is about a `{}` that becomes a VALUE:
      // a Void state variable, or a `T` Kotlin cannot infer. A `{}` sitting
      // inside a larger literal is not that — `{ xAxis: {…}, yAxis: {}, series:
      // […] }` is an ordinary ECharts option object, valid JSON, and it lowers
      // correctly through the JSON path that `<WebView data=>` now takes. The
      // separate problem such a literal used to have — no synthesizable struct
      // — is diagnosed properly at the emitters' bail site, which can name the
      // field and the reason. Warning here as well would report an unrelated
      // cause for a shape that now works.
      if (fields.length === 0 && spreads.length === 0 && _objectLiteralDepth === 0) {
        ctx.warnings.push(EMPTY_OBJECT_LITERAL_WARNING)
      }

      const literal: ExprIR = spreads.length > 0 ? { kind: 'object', fields, spreads } : { kind: 'object', fields }
      recordSourceLocation(literal, locOf(node, ctx))
      recordSourceLocation(fields, locOf(node, ctx))

      return literal
    }
    case 'ParenthesizedExpression': {
      // Parens around JSX in source (`return (<X>...)`) are syntactic
      // grouping for readability — they carry no semantic weight. Drop
      // the wrap when the inner is JSX so the emitter doesn't produce
      // `(ForEach …)` / `(if …)` parens in target output.
      const inner = parseExpr(node.expression, ctx)
      if (inner.kind === 'jsx-element' || inner.kind === 'jsx-fragment') return inner
      return { kind: 'paren', inner }
    }
    case 'JSXElement':
      return parseJsxElement(node, ctx)
    case 'JSXFragment': {
      const children = (node.children as AnyNode[])
        .map((c) => parseJsxChild(c, ctx))
        .filter((c): c is ChildIR => c !== null)

      return { kind: 'jsx-fragment', children }
    }
    case 'TemplateLiteral': {
      // The single most common out-of-subset expression (string
      // interpolation). LOWERED to native interpolation (Swift `"\(…)"`,
      // Kotlin `"${…}"`) — see the `template` ExprIR in types.ts for why
      // interpolation, not `+`-concat (Swift's `+` doesn't coerce a
      // non-String interpoland). `quasis` are the COOKED segments (resolved
      // escapes — re-escaped per-target at emit); `expressions` interleave.
      const quasis = ((node.quasis as AnyNode[] | undefined) ?? []).map(
        (q) => (q?.value?.cooked ?? q?.value?.raw ?? '') as string,
      )
      const exprs = ((node.expressions as AnyNode[] | undefined) ?? []).map((ex) =>
        parseExpr(ex, ctx),
      )

      return { kind: 'template', quasis, exprs }
    }
    case 'TaggedTemplateExpression':
      return unsupportedExpr(
        ctx,
        node,
        'A tagged template literal',
        'it has no native equivalent — call a plain function with the values instead.',
      )
    case 'ChainExpression': {
      // Optional chaining `a?.b` — oxc wraps the chain in a ChainExpression.
      // All three optional shapes LOWER now, each carrying its own `optional`
      // flag from its own parseExpr case to a per-target emit:
      //   MEMBER (`a?.b`)  → Swift `a?.b`      / Kotlin `a?.b`  (propagated
      //                      down the chain so Kotlin's nullable-access holds;
      //                      Swift accepts the redundant `?.`)
      //   INDEX  (`a?.[i]`)→ Swift `a?[i]` (or the guarded safe-index idiom)
      //                      / Kotlin `getOrNull(i)`
      //   CALL   (`f?.()`) → Swift `f?(args)`  / Kotlin `f?.invoke(args)`
      // so there's nothing to reject here — just unwrap and recurse.
      return parseExpr(node.expression, ctx)
    }
    case 'TSAsExpression':
    case 'TSTypeAssertion': {
      // A type ASSERTION is semantically transparent — the value is the inner
      // expression. Unwrap to its IR (without this, parseExpr hit `default` →
      // `unsupportedExpr` → a `""` string-literal fallback, so `[] as number[]`
      // mis-emitted as `""`). SPECIAL case: an EMPTY array literal carries no
      // element type of its own, so a bare `[]` degrades to `Any` — but the
      // cast `[] as T[]` DOES name the element type, so thread it onto the array
      // IR (`elementType`) → a typed-empty-array emit (`[Int]()` / `emptyList<Int>()`).
      const inner = parseExpr(node.expression, ctx)
      // `JSON.parse(s) as T` — the cast is what names the decode's type.
      if (node.typeAnnotation) {
        const parsedInner = unwrapJsonParse(inner)
        if (parsedInner !== undefined && parsedInner.type === undefined)
          return { ...parsedInner, type: parseTypeAnnotation(node.typeAnnotation, ctx) }
      }
      if (inner.kind === 'array' && inner.elements.length === 0 && node.typeAnnotation) {
        const castType = parseTypeAnnotation(node.typeAnnotation, ctx)
        if (castType.kind === 'array') {
          return { kind: 'array', elements: [], elementType: castType.element }
        }
      }
      // `'a' as string | null`: the literal seeds a value that later holds a nil — keep the cast's type (#5128).
      if (inner.kind === 'literal' && inner.value !== null && node.typeAnnotation) {
        const castType = parseTypeAnnotation(node.typeAnnotation, ctx)
        if (castType.kind === 'union' && castType.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')) {
          optionalLiteralCasts.set(inner, castType)
        }
      }

      return withWrittenType(inner, node, ctx)
    }
    case 'TSSatisfiesExpression':
      // `x satisfies T`: the value is the inner expression.
      return withWrittenType(parseExpr(node.expression, ctx), node, ctx)
    case 'TSNonNullExpression':
      // `x!` is a type assertion in JS, but natively an optional must be unwrapped before a member is read. It used
      // to be dropped here, so `u()!.name` lowered to `u.name` on an optional — "value of optional type must be
      // unwrapped" on Swift, an impossible smart cast on Kotlin — with no warning. Kept as a unary the emitters
      // force-unwrap when the argument is optional (see the `'non-null'` op in types.ts).
      return { kind: 'unary', op: 'non-null', argument: parseExpr(node.expression, ctx) }
    case 'NewExpression': {
      // `new Map<K, V>()` / `new Set<T>()` / `new Set(arr)` — the supported
      // collection constructors. Generic args carry the element types (a
      // bare `new Map()` has none — the local's USE sites can't type it, so
      // it stays a named warning: annotate the generics). Other `new X`
      // falls through to the default unsupported warning.
      // A construction a plugin claims by the callee it recorded when it scanned the file (`CompilerPlugin.callExprs`).
      const constructed = tryPluginCallExpr(node, ctx)
      if (constructed !== undefined) return constructed
      // `new Date(…)` — a date is its epoch milliseconds natively (date-lowering.ts).
      {
        const date = lowerDateNode(node, (n) => parseExpr(n, ctx), dateIsShadowed(ctx))
        if (date !== undefined) return date
      }
      const calleeName = node.callee?.type === 'Identifier' ? (node.callee.name as string) : ''
      const typeArgs = (node.typeArguments?.params ??
        node.typeParameters?.params ??
        []) as AnyNode[]
      // v1 scope: only SCALAR (number/string/boolean) element/key/value types
      // lower to native collections. A non-scalar element (`Set<{x:number}>`, a
      // `typeRef`, a nested array/union) has no `Hashable`/native-key guarantee
      // — Swift `Set<CData>` is a hard `does not conform to Hashable` type error
      // — so those WARN + fall through (never a silent mis-emit). Map VALUE is
      // held to the same scalar bar for v1 (nested struct values are a
      // follow-up); Map KEY must be scalar to be a native dictionary key.
      const isNativeScalarType = (t: TypeIR): boolean =>
        t.kind === 'number' || t.kind === 'string' || t.kind === 'boolean'
      if (calleeName === 'Map' && (node.arguments?.length ?? 0) === 0 && typeArgs.length === 2) {
        const keyType = parseTypeAnnotation(typeArgs[0]!, ctx)
        const valueType = parseTypeAnnotation(typeArgs[1]!, ctx)
        if (!isNativeScalarType(keyType)) {
          return unsupportedExpr(
            ctx,
            node,
            `\`new Map<...>()\` with a non-scalar key type`,
            'only scalar (number/string/boolean) keys lower to a native dictionary — a native dictionary key must be Hashable. Key the map by a scalar id instead.',
          )
        }
        if (!isNativeMapValueType(valueType, ctx)) {
          return unsupportedExpr(
            ctx,
            node,
            `\`new Map<K, ${describeMapValueType(valueType)}>()\` (a map value that is not a scalar, a locally-declared struct, or an array of those)`,
            'a native dictionary value must name a concrete native type — declare the value shape as a top-level `type X = { … }` / `interface X { … }` in this file and use `new Map<K, X>()`, or keep the map behind a `<Web>` escape hatch.',
          )
        }

        return { kind: 'new-collection', collection: 'map', keyType, valueType }
      }
      if (calleeName === 'Map' && (node.arguments?.length ?? 0) === 1) {
        const pairs = tryParseMapFromPairs(node.arguments[0] as AnyNode, ctx)
        if (pairs !== null) {
          if (typeArgs.length === 2) {
            const keyType = parseTypeAnnotation(typeArgs[0]!, ctx)
            const valueType = parseTypeAnnotation(typeArgs[1]!, ctx)
            if (!isNativeScalarType(keyType) || !isNativeMapValueType(valueType, ctx)) {
              return unsupportedExpr(
                ctx,
                node,
                `\`new Map<K, ${describeMapValueType(valueType)}>(…)\` (a non-scalar key, or a value that is not a scalar, a locally-declared struct, or an array of those)`,
                'a native dictionary needs a scalar (Hashable) key and a value of a concrete native type — declare the value shape as a top-level `type X = { … }` in this file.',
              )
            }

            return {
              kind: 'new-collection',
              collection: 'map',
              keyType,
              valueType,
              pairsFrom: pairs,
            }
          }
          // Unannotated: the key / value types come from binding `param` to the
          // source's element type at inference (see infer-type.ts); the emitter
          // checks the inferred types and warns by name when one has no native form.
          return { kind: 'new-collection', collection: 'map', pairsFrom: pairs }
        }
        // Seeded `new Map([[k, v], …])` → a native dict literal. The arg must be
        // an array of 2-element `[key, value]` pairs; key AND value must be
        // scalar (a native dictionary key needs Hashable, and value is held to
        // the same scalar bar as the empty form for v1). Any other shape (a
        // computed pair array, a non-pair element, a non-scalar key/value)
        // stays the named warning — never a mis-emit.
        const seedArg = node.arguments[0] as AnyNode
        // `new Map(other)` — not a literal pair array: a copy of another map (typed at emit).
        if (
          (node.arguments?.length ?? 0) === 1 &&
          (seedArg?.type === 'Identifier' || seedArg?.type === 'CallExpression' || seedArg?.type === 'MemberExpression')
        ) {
          return { kind: 'new-collection', collection: 'map', copyOf: parseExpr(seedArg, ctx) }
        }
        const pairNodes =
          seedArg?.type === 'ArrayExpression'
            ? ((seedArg.elements as AnyNode[] | undefined) ?? [])
            : null
        const entries: [ExprIR, ExprIR][] = []
        let shapeOk = pairNodes !== null && pairNodes.length > 0
        if (shapeOk && pairNodes) {
          for (const p of pairNodes) {
            const els = p?.type === 'ArrayExpression' ? (p.elements as AnyNode[]) : null
            if (!els || els.length !== 2 || !els[0] || !els[1]) {
              shapeOk = false
              break
            }
            entries.push([parseExpr(els[0], ctx), parseExpr(els[1], ctx)])
          }
        }
        if (shapeOk && entries.length > 0) {
          const keyType = inferTypeFromInitial(entries[0]![0])
          const written = typeArgs.length === 2 ? parseTypeAnnotation(typeArgs[1]!, ctx) : undefined
          // `new Map<string, string | number>([['a', 1]])` takes a string later: the first entry says nothing of that.
          const valueType = written !== undefined && isAny(written) ? written : inferTypeFromInitial(entries[0]![1])
          if (isNativeScalarType(keyType) && (isNativeScalarType(valueType) || isAny(valueType))) {
            return { kind: 'new-collection', collection: 'map', keyType, valueType, entries }
          }
        }

        return unsupportedExpr(
          ctx,
          node,
          `seeded \`new Map([...])\``,
          'v1 lowers `new Map([[k, v], …])` with a literal array of SCALAR key/value pairs — other shapes: construct empty and populate with `.set(k, v)`, or keep the seeded map behind a `<Web>` escape hatch.',
        )
      }
      if (calleeName === 'Set') {
        if ((node.arguments?.length ?? 0) === 0 && typeArgs.length === 1) {
          const elementType = parseTypeAnnotation(typeArgs[0]!, ctx)
          if (!isNativeScalarType(elementType)) {
            return unsupportedExpr(
              ctx,
              node,
              `\`new Set<...>()\` with a non-scalar element type`,
              'only scalar (number/string/boolean) elements lower to a native set in v1 — a non-scalar element has no Hashable guarantee. Model it behind a `<Web>` escape hatch, or key a struct array by a scalar id.',
            )
          }

          return { kind: 'new-collection', collection: 'set', elementType }
        }
        if ((node.arguments?.length ?? 0) === 1) {
          const seed = parseExpr(node.arguments[0], ctx)
          // Seed must be a scalar-element array to lower — a non-scalar seed
          // hits the same Hashable wall as an annotated non-scalar element.
          const seedElem = inferTypeFromInitial(seed)
          if (seedElem.kind === 'array' && !isNativeScalarType(seedElem.element)) {
            return unsupportedExpr(
              ctx,
              node,
              `\`new Set([...])\` seeded with non-scalar elements`,
              'only scalar (number/string/boolean) elements lower to a native set in v1. Model it behind a `<Web>` escape hatch, or key a struct array by a scalar id.',
            )
          }

          // `new Set<string>(modes)`: the elements have the type that is written.
          const written = typeArgs.length === 1 ? parseTypeAnnotation(typeArgs[0]!, ctx) : undefined

          return { kind: 'new-collection', collection: 'set', seed, ...(written !== undefined && isNativeScalarType(written) ? { elementType: written } : {}) }
        }
      }
      if (calleeName === 'Map' || calleeName === 'Set') {
        return unsupportedExpr(
          ctx,
          node,
          `\`new ${calleeName}\` without explicit generic type arguments`,
          `annotate the element types — \`new ${calleeName}<...>()\` — so the native collection can be typed.`,
        )
      }

      return unsupportedExpr(
        ctx,
        node,
        `\`new ${calleeName || (node.callee?.type ?? '?')}()\``,
        'class construction is outside the supported declarative subset — model data with plain object/array signals.',
      )
    }
    case 'AwaitExpression':
      // M4.5: `await x.method()` inside an `async () => { … }` event handler.
      // Unwrap to `{ kind: 'await', expr }`; the enclosing async arrow (marked
      // `async: true` below) is wrapped by the action emitters in a
      // `Task { … }` (Swift) / `scope.launch { … }` (Kotlin) async scope where
      // this `await`/suspend call is legal. Valid JS only permits `await`
      // inside an `async` function, so a parsed `await` is always inside such
      // an arrow — a top-level component-body await would be a syntax error
      // upstream. `unwrapAccessorArrow` is applied by the callee-recognition
      // path, so no extra unwrap is needed here.
      return { kind: 'await', expr: parseExpr((node as AnyNode).argument, ctx) }
    default:
      return unsupportedExpr(
        ctx,
        node,
        `\`${node.type}\``,
        'it is outside the supported declarative subset — see the multiplatform supported-TS reference.',
      )
  }
}

function parseJsxElement(node: AnyNode, ctx: ParseCtx): ExprIR {
  const opening = node.openingElement
  const tagNode = opening.name
  let written = 'unknown'
  if (tagNode.type === 'JSXIdentifier') written = tagNode.name as string
  else if (tagNode.type === 'JSXMemberExpression') {
    written = `${tagNode.object.name}.${tagNode.property.name}`
  }
  const binding = tagBinding(tagNode)
  const tag = elementTag(written, binding)

  const attrs: AttrIR[] = []
  for (const attr of opening.attributes as AnyNode[]) {
    const ir = parseJsxAttr(attr, ctx)
    if (ir) attrs.push(ir)
  }

  const children: ChildIR[] = []
  for (const child of (node.children as AnyNode[]) ?? []) {
    const ir = parseJsxChild(child, ctx)
    if (ir) children.push(ir)
  }

  // Round-1 audit fix: surface diagnostic warnings for primitives
  // missing their REQUIRED prop. Pre-fix, omitting (e.g.) `<Icon>`'s
  // `name` or `<Image>`'s `src` silently fell through to the generic
  // emit, producing unbuildable native code (`Icon(size: "lg")` — no
  // such SwiftUI type, no such Compose composable). Users got cryptic
  // `swiftc` / `kotlinc` errors with no Pyreon-side signal.
  //
  // The emit shape is UNCHANGED here (generic fallthrough remains; a
  // proper safe-fallback emit is a larger follow-up). What changes is
  // that the parser now NAMES the missing prop in `result.warnings`,
  // so consumers (CLI, IDE, build scripts) can surface it. Failing
  // loud BEFORE swiftc/kotlinc is the diagnostic-quality win.
  typeGestureHandlerParams(tag, attrs)
  warnIfMissingRequiredProp(tag, attrs, ctx)

  // Round-3 audit fix: when a render callback inside <For>/<Show>
  // declares a hook (`signal()` / `computed()` / `useStorage()` /
  // `useFetch()` / `useForm()`), the parser silently drops it — the
  // ArrowFunctionExpression case in parseExpr only extracts the first
  // expression/return statement and ignores all the `const` decls
  // before it. So the hook body never runs at native runtime,
  // references to its binding emit unbound, and the user has no signal
  // pointing at the cause. Warn at the For/Show site so the path
  // forward (lift the decl to the parent component) is obvious.
  if (tag === 'For' || tag === 'Show') {
    warnIfHookInsideRenderCallback(tag, node.children as AnyNode[] | undefined, ctx)
  }

  // A tag naming a LOCAL binding a plugin recorded when it scanned the file (`const Box = kinetic('div')…`): the binding was
  // skipped, so the tag would otherwise emit as an unresolved `Box { … }`. Rewriting HERE, rather than in each emitter,
  // means both targets pick the replacement up through their existing handling with no emitter change.
  const { elementRewriters } = activeRegistries().scan
  if (elementRewriters.length > 0) {
    const rewriteCtx: JsxRewriteContext = {
      fileState: <T>(key: string, init: () => T): T => {
        if (!ctx.pluginState.has(key)) ctx.pluginState.set(key, init())
        return ctx.pluginState.get(key) as T
      },
      requestComponentDecls: (key, requested) => {
        if (ctx.componentDeclRequests.has(key)) return
        ctx.componentDeclRequests.set(key, {
          head: [...(requested.head ?? [])],
          tail: [...(requested.tail ?? [])],
        })
      },
    }
    // Under the name the file gives it, which is the one `scanModule` saw, then under the one it stands for (`const Row = Box<Item>`).
    for (const name of new Set([written, tag])) {
      const element: JsxElementIR = { kind: 'jsx-element', tag: name, attrs, children, [BOUND]: binding }
      for (const { owner, rewrite } of elementRewriters) {
        const replaced = runPluginHook(owner, 'rewriteElement', () => rewrite(element, rewriteCtx))
        if (replaced !== undefined) return replaced.kind === 'jsx-element' && replaced.tag === name ? { ...replaced, tag } : replaced
      }
    }
  }

  return { kind: 'jsx-element', tag, attrs, children, [BOUND]: binding }
}

/**
 * Round-3 audit helper: scan a <For>/<Show> child's RAW arrow body
 * for hook calls. The walker only descends into the arrow's block
 * statements — nested JSX expressions / nested arrow bodies are left
 * alone (their hooks would already get flagged on the next pass if
 * they're inside their own For/Show, and otherwise are legitimate
 * event-handler closures).
 */
function warnIfHookInsideRenderCallback(
  tag: string,
  children: AnyNode[] | undefined,
  ctx: ParseCtx,
): void {
  if (!children) return
  // Set of hook identifiers we recognise as "component-scope only".
  // Same set the body parser extracts at the top level — if it's here,
  // it should have been declared in the parent component.
  const HOOK_NAMES = new Set([
    // Every service descriptor (services.ts) and every call a plugin recognizes.
    ...activeRegistries().serviceTables.hooks,
    ...activeRegistries().calls.names,
    'signal',
    'computed',
  ])
  for (const child of children) {
    if (child?.type !== 'JSXExpressionContainer') continue
    const expr = child.expression
    if (expr?.type !== 'ArrowFunctionExpression') continue
    if (expr.body?.type !== 'BlockStatement') continue
    for (const stmt of (expr.body.body as AnyNode[] | undefined) ?? []) {
      if (stmt?.type !== 'VariableDeclaration') continue
      for (const d of (stmt.declarations as AnyNode[] | undefined) ?? []) {
        const init = d?.init
        if (init?.type !== 'CallExpression') continue
        const callee = init.callee?.name as string | undefined
        if (callee && HOOK_NAMES.has(callee)) {
          ctx.warnings.push(
            `Hook \`${callee}(…)\` declared inside <${tag}> render callback — PMTC only extracts hooks at component-body scope. Lift the declaration to the parent component (above the <${tag}> JSX); the closure inside <${tag}> can reference the lifted binding.`,
          )
        }
      }
    }
  }
}

/**
 * Round-1 audit helper: when a canonical primitive is used without
 * its required prop, push a clear warning naming the tag + the
 * missing prop into `ctx.warnings`. The emit path is unchanged; this
 * is diagnostic-only.
 *
 * Scoped to the 3 most-hit shapes the audit found:
 *   - `<Icon>` without `name`   (Swift SF Symbols / Compose Icon both need it)
 *   - `<Image>` without `src`   (no image without a source)
 *   - `<Link>` without `to`     (no navigation target = broken nav)
 *
 * `<Field>` without `value` is deliberately NOT warned here — the
 * existing parse path bails to undeclared for non-signal value and
 * the emit produces a generic fall-through; a clean warning there
 * needs the signal-name set which isn't available at parse time
 * (lives in the emit context). Tracked as a separate follow-up.
 */
/**
 * Stamp the payload type onto each `<Gesture onPan|onPinch|onRotate>` handler's
 * parameter, so the float-widening pass and the closure emitters type `e.dx`
 * as a Double. See gesture-events.ts for why the parser, not an emitter, owns
 * this. An explicit annotation is overwritten on purpose: it can only name the
 * package's `PanEvent`, which the compiler cannot resolve, and the payload's
 * shape is fixed by the runtime rather than by the author.
 */
function typeGestureHandlerParams(tag: string, attrs: AttrIR[]): void {
  if (tag !== 'Gesture') return
  for (const a of attrs) {
    if (a.kind !== 'event' || !isGestureEventName(a.name)) continue
    const h = a.handler
    if (h.kind !== 'arrow' || h.params.length === 0) continue
    const types = [...(h.paramTypes ?? [])]
    types[0] = GESTURE_EVENTS[a.name].type
    h.paramTypes = types
  }
}

function warnIfMissingRequiredProp(tag: string, attrs: AttrIR[], ctx: ParseCtx): void {
  const hasAttr = (name: string): boolean => attrs.some((a) => a.kind === 'attr' && a.name === name)
  if (tag === 'Icon' && !hasAttr('name')) {
    ctx.warnings.push(
      '<Icon> requires a `name` prop (e.g. `<Icon name="star"/>`). Without it the emit falls through to generic and produces an unbuildable `Icon(…)` literal on both Swift and Kotlin.',
    )
  } else if (tag === 'Image' && !hasAttr('src')) {
    ctx.warnings.push(
      '<Image> requires a `src` prop (e.g. `<Image src="/a.png"/>`). Without it the emit falls through to generic and produces an unbuildable `Image(…)` / `AsyncImage(…)` call with no source.',
    )
  } else if (tag === 'Link' && !hasAttr('to')) {
    ctx.warnings.push(
      '<Link> requires a `to` prop (e.g. `<Link to="/users"/>`). Without it the nav target is missing on both targets — emit falls through to generic.',
    )
  }
  // Round-2 follow-up: warn on silent-no-op shapes (props that ARE
  // accepted in the type system but currently produce zero emit on
  // both targets). Each of these used to silently drop the prop with
  // no diagnostic — users wrote them assuming they worked.

  // <Press> with NEITHER onPress NOR onLongPress → a no-op clickable
  // element. Real-user trap: it looks interactive but does nothing. A
  // long-press-ONLY `<Press onLongPress={fn}>` is legitimate (the tap
  // action is intentionally empty), so it must NOT warn.
  if (
    tag === 'Press' &&
    !attrs.some(
      (a) =>
        a.kind === 'event' &&
        (a.name === 'press' ||
          a.name === 'longpress' ||
          a.name === 'swipeleft' ||
          a.name === 'swiperight' ||
          a.name === 'swipeup' ||
          a.name === 'swipedown'),
    )
  ) {
    ctx.warnings.push(
      '<Press> without an `onPress`, `onLongPress`, or `onSwipe*` handler emits a no-op clickable element on both targets (button with empty action / Box with no-op clickable modifier). Add `onPress={fn}` or use the plain primitive directly.',
    )
  }

  // <Gesture> with no handler recognises nothing; with a transform on ITSELF
  // its reported values feed back into its own coordinate space (see
  // GestureProps). Both type-check, so both are named here.
  if (tag === 'Gesture') {
    if (!attrs.some((a) => a.kind === 'event' && isGestureEventName(a.name))) {
      ctx.warnings.push(
        '<Gesture> without an `onPan`, `onPinch` or `onRotate` handler recognises nothing on any target. Add a handler, or drop the wrapper.',
      )
    }
    const own = ['translateX', 'translateY', 'scale', 'rotate'].filter(hasAttr)
    if (own.length > 0) {
      ctx.warnings.push(
        `<Gesture ${own.join(' ')}>: a transform on the <Gesture> region itself moves the coordinate space its gestures are measured in, so each update feeds back into the next. Put the transform on a CHILD of <Gesture> instead.`,
      )
    }
  }

  // <Link prefetch=…> — accepted in the web type, silently dropped
  // on native (no equivalent for SwiftUI NavigationLink or Compose
  // navigation). Warn so users know it's a web-only optimization.
  if (tag === 'Link' && hasAttr('prefetch')) {
    ctx.warnings.push(
      '<Link prefetch={…}> is silently ignored on native targets — prefetch is a web-only optimization. The link still renders + navigates correctly; the hint just has no effect on iOS/Android.',
    )
  }

  // <Stack align=…> / <Inline align=…> / <Layer align=…> with an
  // UNKNOWN literal value silently falls back to the default
  // alignment. Warn for the 4 most common typo shapes.
  if (tag === 'Stack' || tag === 'Inline' || tag === 'Layer') {
    const alignAttr = attrs.find((a) => a.kind === 'attr' && a.name === 'align') as
      | Extract<AttrIR, { kind: 'attr' }>
      | undefined
    if (alignAttr && alignAttr.value.kind === 'literal') {
      const v = alignAttr.value.value
      if (typeof v === 'string') {
        // Canonical accepted values per canonical-primitives.ts
        // resolveAlign: 'start' / 'center' / 'end' / 'stretch'
        // (and the per-axis variants Layer uses).
        const validAligns = new Set([
          'start',
          'center',
          'end',
          'stretch',
          'top',
          'bottom',
          'leading',
          'trailing',
        ])
        if (!validAligns.has(v)) {
          ctx.warnings.push(
            `<${tag} align="${v}"> uses an unrecognized align value — silently falls back to the default alignment on both targets. Accepted: start / center / end / stretch (plus top/bottom/leading/trailing for <Layer>).`,
          )
        }
      }
    }
  }
}

function parseJsxAttr(node: AnyNode, ctx: ParseCtx): AttrIR | null {
  // JSX spread attribute: `<Comp {...props} />`. oxc shape:
  // `JSXSpreadAttribute` with `.argument`. Captured as a spread AttrIR; the
  // emitter expands it against the target component's declared props.
  if (node.type === 'JSXSpreadAttribute') {
    return { kind: 'spread', argument: parseExpr(node.argument, ctx) }
  }
  if (node.type !== 'JSXAttribute' || !node.name?.name) return null
  // A NAMESPACED attribute (`xml:lang`, `xlink:href`) is a `JSXNamespacedName`
  // whose `.name` is a node, not a string — read as one it crashed the whole
  // transform (`rawName.startsWith is not a function`). Neither target has an
  // attribute namespace, so it is dropped BY NAME rather than guessed at.
  if (node.name.type === 'JSXNamespacedName') {
    ctx.warnings.push(
      `[${locOf(node, ctx)}] Namespaced JSX attribute \`${node.name.namespace?.name ?? '?'}:${node.name.name?.name ?? '?'}\` is not supported in native (PMTC) — it has no native equivalent and was dropped.`,
    )

    return null
  }
  const rawName = node.name.name as string
  const value = node.value

  const exprValue: ExprIR =
    value?.type === 'JSXExpressionContainer'
      ? parseExpr(value.expression, ctx)
      : value?.type === 'Literal' || value?.type === 'StringLiteral'
        ? { kind: 'literal', value: value.value }
        : { kind: 'literal', value: true }

  if (rawName.startsWith('on') && rawName.length > 2 && rawName[2]! >= 'A' && rawName[2]! <= 'Z') {
    return { kind: 'event', name: rawName.slice(2).toLowerCase(), handler: exprValue }
  }

  return { kind: 'attr', name: rawName, value: exprValue }
}

/**
 * The JSX text rule (Babel's `cleanJSXElementLiteralChild`): split into lines;
 * trim leading whitespace on every line but the first and trailing whitespace
 * on every line but the last; drop empty lines; join the rest with one space.
 * So layout whitespace containing a line break vanishes, while inline
 * whitespace with no line break -- including a lone space between two
 * expression containers, `{a} {b}` -- is content and survives.
 */
export function cleanJsxText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/)
  let lastNonEmpty = 0
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i]!)) lastNonEmpty = i
  let out = ''
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!.replace(/\t/g, ' ')
    if (i !== 0) line = line.replace(/^ +/, '')
    if (i !== lines.length - 1) line = line.replace(/ +$/, '')
    if (line !== '') {
      if (i !== lastNonEmpty) line += ' '
      out += line
    }
  }

  return out
}

function parseJsxChild(node: AnyNode, ctx: ParseCtx): ChildIR | null {
  if (node.type === 'JSXText') {
    // JSX whitespace handling per Babel / React convention:
    //
    //   - JSXText that's ALL whitespace + newlines is dropped
    //   - Multi-line text (formatted JSX with newlines between tags)
    //     collapses whitespace + trims edges — that's just layout
    //     whitespace, not content
    //   - Single-line text preserves whitespace AS-IS — including
    //     the trailing space in `<Text>Count: {count}</Text>` before
    //     the `{count}` expression. Without this, the emit produced
    //     `Text("Count:\(count)")` instead of `"Count: \(count)"`.
    //
    // The naive pre-PR-9 `.trim()` was correct for layout whitespace
    // but wrong for content-adjacent whitespace.
    const raw = node.value as string
    const v = cleanJsxText(raw)
    if (v === '') return null

    return { kind: 'text', value: v }
  }
  if (node.type === 'JSXExpressionContainer') {
    // A comment-only container — `{/* … */}` — has a `JSXEmptyExpression`
    // inside (no real expression). It's idiomatic JSX (inline notes in
    // markup) and produces NO output on any target; skip it silently
    // rather than routing it through parseExpr's default arm, which would
    // warn "Unsupported expression: JSXEmptyExpression".
    if (node.expression?.type === 'JSXEmptyExpression') return null
    return { kind: 'expr', expr: parseExpr(node.expression, ctx) }
  }
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
    return { kind: 'expr', expr: parseExpr(node, ctx) }
  }
  // `{...items}` as a CHILD (a `JSXSpreadChild`) — the only other child kind
  // oxc produces. It was dropped with no signal; say so by name.
  if (node.type === 'JSXSpreadChild') {
    ctx.warnings.push(
      `[${locOf(node, ctx)}] A spread JSX child (\`{...items}\`) is not supported in native (PMTC) — it was dropped. Render the list with <For each={items}>.`,
    )
  }

  return null
}

/** One step from a destructured container to a binding: a field, an index, or a trailing array rest. */
export type DestructureStep = { field: string } | { index: number } | { sliceFrom: number }

/**
 * Every local a destructuring pattern binds, as a path from the destructured
 * value — `{ a, b: { c }, d: [e, , f] }` → `a`: `.a`, `c`: `.b.c`, `e`: `.d[0]`,
 * `f`: `.d[2]`; a trailing `...rest` in an ARRAY pattern is `.slice(n)`, which
 * is what JS produces. Returns `undefined` for a shape an alias cannot express
 * faithfully, so the caller bails the WHOLE pattern rather than half-binding:
 * an OBJECT rest (a new object without the named keys), a default (JS applies
 * it only for `undefined`, which native cannot tell apart from `null`), a
 * computed key, or an empty pattern.
 */
export function destructureBindings(pattern: AnyNode): Map<string, DestructureStep[]> | undefined {
  const out = new Map<string, DestructureStep[]>()
  const walk = (p: AnyNode, path: DestructureStep[]): boolean => {
    if (p?.type === 'Identifier') {
      out.set(p.name as string, path)
      return true
    }
    if (p?.type === 'ObjectPattern') {
      const props = (p.properties as AnyNode[] | undefined) ?? []
      if (props.length === 0) return false
      return props.every((prop) => {
        if (prop?.type !== 'Property') return false
        const key = staticPropKey(prop)
        return key !== undefined && walk(prop.value, [...path, { field: key }])
      })
    }
    if (p?.type === 'ArrayPattern') {
      const els = (p.elements as (AnyNode | null)[] | undefined) ?? []
      if (els.every((el) => el === null)) return false
      return els.every((el, i) => {
        if (el === null) return true
        if (el.type === 'RestElement') return i === els.length - 1 && walk(el.argument, [...path, { sliceFrom: i }])
        return walk(el, [...path, { index: i }])
      })
    }

    return false
  }

  return walk(pattern, []) && out.size > 0 ? out : undefined
}

/**
 * What `node` reads natively when it names a part of a store, a service or a module's instance: `cart.store`,
 * `useCart().store.add`, `auth.signOut`, or another name for one. Each of them is one native object that stands under the
 * name in `pluginAliases`, a service and an instance under their own. `isTaken`: a pattern reads the parts, so `node` may
 * be the service itself (`const { signOut } = auth`).
 */
function partRead(node: AnyNode | undefined, ctx: ParseCtx, isTaken: boolean): ExprIR | undefined {
  const fields: string[] = []
  let at = unwrapTypeLayers(node)
  for (; at?.type === 'MemberExpression' && at.computed !== true && at.optional !== true; at = unwrapTypeLayers(at.object)) fields.unshift(at.property.name as string)
  const isHookCall = at?.type === 'CallExpression' && at.callee?.type === 'Identifier' && at.arguments.length === 0
  const read = at?.type === 'Identifier' ? ctx.pluginAliases.get(at.name as string) : isHookCall ? ctx.aliasFactories.get(at!.callee.name as string)?.alias : undefined
  if (read === undefined) return undefined
  const isPart = isStoreRead(read, ctx) || (read.kind === 'identifier' ? isTaken || fields.length > 0 : fields.length === 0 && isServiceRead(read, ctx))
  if (!isPart) return undefined

  return fields.reduce<ExprIR>((object, property) => ({ kind: 'member', object, property }), cloneIr(read))
}

/** What `e` reads its members off: `cart` for `cart.store.total`. */
function rootOf(e: ExprIR): ExprIR {
  let root = e
  while (root.kind === 'member') root = root.object

  return root
}

/** Whether `e` is read off a service or an instance, which stand under their own name. */
function isServiceRead(e: ExprIR, ctx: ParseCtx): boolean {
  const root = rootOf(e)
  if (root.kind !== 'identifier') return false
  const own = ctx.pluginAliases.get(root.name)

  return own?.kind === 'identifier' && own.name === root.name
}

/** Whether `e` starts at the call of a store hook. */
function isStoreRead(e: ExprIR, ctx: ParseCtx): boolean {
  const root = rootOf(e)

  return root.kind === 'call' && root.callee.kind === 'identifier' && ctx.aliasFactories.has(root.callee.name)
}

/** The names of a `let` or `var` that the scope writes again. */
const writtenAgain = (names: readonly string[], kind: string, scope: AnyNode | readonly AnyNode[]): ReadonlySet<string> =>
  new Set(kind === 'const' ? [] : names.filter((name) => astReassignsIdent(scope as AnyNode, name)))

/**
 * `const add = cart.store.add`, `const { store } = useCart()`, `const out = auth.signOut`: names for parts of a store or
 * a service (`partRead`). A part is read where its name is used, so an action keeps its call and a state its value.
 *
 * `scope` is where the names are declared. A `let` that is written again is a variable of its own. A part of a service may
 * be a plain value, and then the name is declared: in a handler, which copies it there on the web, unless it is called;
 * in the component when it is tested and never called, because Kotlin keeps `if (user !== null)` for a `val` and not for
 * a read of the service. A function above the name can only read the part.
 *
 * Gives the copies that are left to declare, or undefined when `declarator` names no part and is declared as any other.
 */
function bindParts(declarator: AnyNode, kind: string, scope: AnyNode | readonly AnyNode[], ctx: ParseCtx): Extract<StatementIR, { kind: 'let' }>[] | undefined {
  const id = declarator.id as AnyNode
  const read = partRead(declarator.init as AnyNode | undefined, ctx, id.type === 'ObjectPattern')
  if (read === undefined) return undefined
  const bindings = id.type === 'Identifier' ? new Map([[id.name as string, []]]) : id.type === 'ObjectPattern' ? destructureBindings(id) : undefined
  if (bindings === undefined || [...bindings.values()].some((path) => !path.every((step) => 'field' in step))) return undefined
  const names = [...bindings.keys()]
  // `let { copied, text } = clip` with `text` written again: that one is a variable of its own, the others stay parts.
  const changed = writtenAgain(names, kind, scope)
  if (changed.size > 0 && (Array.isArray(scope) || changed.size === names.length)) return undefined
  const above = Array.isArray(scope) ? scope.slice(0, scope.findIndex((stmt) => stmt.type === 'VariableDeclaration' && stmt.declarations.includes(declarator))) : undefined
  const isPart = (name: string): boolean =>
    isStoreRead(read, ctx) ||
    usesName(scope, name, declarator, 'call') ||
    (above !== undefined && (!usesName(scope, name, declarator, 'test') || usesName(above, name, declarator, 'any')))
  if (id.type === 'Identifier' && !isPart(id.name as string)) return undefined
  const copies: Extract<StatementIR, { kind: 'let' }>[] = []
  for (const [name, path] of bindings) {
    const part = readPath(cloneIr(read), path)
    if (changed.has(name)) copies.push({ kind: 'let', name, expr: part, mutable: true })
    else if (isPart(name)) ctx.pluginAliases.set(name, part)
    else if (usesName(scope, name, declarator, 'any')) copies.push({ kind: 'let', name, expr: part })
  }

  return copies
}

/** Each variable that the statements declare, with its `const`, `let` or `var`. */
const declarators = (statements: readonly AnyNode[]): [declarator: AnyNode, kind: string][] =>
  statements.flatMap((node) => (node.type === 'VariableDeclaration' ? (node.declarations as AnyNode[]).map((d): [AnyNode, string] => [d, node.kind as string]) : []))

/** Puts what `body` creates with a hook under its own name, so that a name for a part of it holds above it too. */
function nameServices(body: readonly AnyNode[], ctx: ParseCtx): void {
  for (const [{ id, init }, kind] of declarators(body)) {
    const callee = init?.type === 'CallExpression' ? init.callee : undefined
    if (kind !== 'const' || id.type !== 'Identifier' || callee?.type !== 'Identifier' || !nativeLoweredHooks().has(callee.name as string)) continue
    ctx.pluginAliases.set(id.name as string, boundIdentifier(id.name as string, ctx.names.declaredBy(id)))
  }
}

/** Where a value stands that is tested or read from: what Kotlin and Swift narrow. */
const TESTED: Readonly<Record<string, readonly string[]>> = {
  BinaryExpression: ['left', 'right'],
  ConditionalExpression: ['test'],
  IfStatement: ['test'],
  LogicalExpression: ['left'],
  MemberExpression: ['object'],
  SwitchStatement: ['discriminant'],
  UnaryExpression: ['argument'],
  WhileStatement: ['test'],
}

/** The names that `node` binds for what is inside it: parameters, the declarations of a block, the head of a loop, a caught error. */
function namesBoundBy(node: AnyNode): ReadonlySet<string> {
  const names = new Set<string>()
  const declared = (stmt: AnyNode | null | undefined): void => {
    if (stmt?.type === 'VariableDeclaration') for (const d of stmt.declarations as AnyNode[]) collectPatternNames(d.id, names)
    else if (stmt?.type === 'FunctionDeclaration') collectPatternNames(stmt.id, names)
  }
  if (node.type === 'BlockStatement') for (const stmt of node.body as AnyNode[]) declared(stmt)
  else if (node.type === 'ForStatement') declared(node.init as AnyNode | null)
  else if (node.type === 'ForOfStatement' || node.type === 'ForInStatement') declared(node.left as AnyNode)
  else if (node.type === 'CatchClause' && node.param) collectPatternNames(node.param, names)
  else if (Array.isArray(node.params)) for (const param of node.params as AnyNode[]) collectPatternNames(param, names)

  return names
}

/** The parts of `node` where a name means a variable: `row.name` and `{ name: 1 }` name a field. */
function partsWithNames(node: AnyNode): unknown[] {
  if (node.computed !== true && node.type === 'MemberExpression') return [node.object]
  if (node.computed !== true && node.type === 'Property') return [node.value]

  return Object.values(node)
}

/**
 * Whether the `name` that `declarator` declares in `scope` is called (`name()`), tested or read from (`TESTED`), or
 * stands there in any way. An inner declaration of the same name is another one; what is done with a name for it
 * (`const first = name`) is done with it, looked for in the block that declares it.
 */
function usesName(scope: AnyNode | readonly AnyNode[], name: string, declarator: AnyNode, how: 'call' | 'test' | 'any'): boolean {
  const isIt = (node: AnyNode | null | undefined): boolean => {
    const read = unwrapTypeLayers(node ?? undefined)
    return read?.type === 'Identifier' && read.name === name
  }
  const visit = (value: unknown, around: readonly AnyNode[]): boolean => {
    if (value === null || typeof value !== 'object' || value === declarator) return false
    if (Array.isArray(value)) return value.some((item) => visit(item, around))
    const node = value as AnyNode
    const bound = namesBoundBy(node)
    if (bound.has(name)) return false
    if (how === 'any' ? isIt(node) : how === 'call' ? node.type === 'CallExpression' && isIt(node.callee) : TESTED[node.type]?.some((key) => isIt(node[key]))) return true
    const isNameForIt = how !== 'any' && node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && isIt(node.init) && (node.start as number) > (declarator.start as number)
    const block = bound.size > 0 ? (Object.values(node) as AnyNode[]) : around

    return (isNameForIt && usesName(around, node.id.name as string, node, how)) || partsWithNames(node).some((part) => visit(part, block))
  }
  const statements = (Array.isArray(scope) ? scope : (scope as AnyNode).body) as readonly AnyNode[]

  return visit(statements, statements)
}

/** The constants of the file that hold what a call gave (`const cart = model(…).create()`). */
const moduleInstances = (program: AnyNode): string[] =>
  (program.body as AnyNode[]).flatMap((node) => {
    const declaration = node.type === 'ExportNamedDeclaration' ? (node.declaration as AnyNode | null) : node
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') return []

    return (declaration.declarations as AnyNode[]).flatMap((d) => (d.id?.type === 'Identifier' && unwrapTypeLayers(d.init as AnyNode | undefined)?.type === 'CallExpression' ? [d.id.name as string] : []))
  })

/** The IR for reading a destructured binding: its container followed by each step. */
const destructureAccess = (container: string, path: readonly DestructureStep[]): ExprIR => readPath(madeIdentifier(container), path)

/** `from` with each step read off it. */
function readPath(from: ExprIR, path: readonly DestructureStep[]): ExprIR {
  let e = from
  for (const step of path) {
    if ('field' in step) e = { kind: 'member', object: e, property: step.field }
    else if ('index' in step)
      e = { kind: 'index', object: e, index: { kind: 'literal', value: step.index }, destructured: true }
    else e = { kind: 'call', callee: { kind: 'member', object: e, property: 'slice' }, args: [{ kind: 'literal', value: step.sliceFrom }] }
  }

  return e
}

/** Whether a `function` expression reads its own `this`, `arguments` or name, which an arrow would not give it. */
function functionNeedsOwnBinding(fn: AnyNode): boolean {
  const itsName = (fn.id as AnyNode | null | undefined)?.name as string | undefined
  let found = false
  const visit = (n: unknown, nested: boolean): void => {
    if (found || n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c, nested)
      return
    }
    const node = n as AnyNode
    // A nested `function` has its own `this` / `arguments`; an arrow shares them.
    const inner = node.type === 'FunctionExpression' || node.type === 'FunctionDeclaration'
    if (!nested && (node.type === 'ThisExpression' || (node.type === 'Identifier' && node.name === 'arguments'))) {
      found = true
      return
    }
    if (itsName !== undefined && node.type === 'Identifier' && node.name === itsName) {
      found = true
      return
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'parent' || k === 'loc' || k === 'range') continue
      visit(v, nested || inner)
    }
  }
  visit(fn.params, false)
  visit(fn.body, false)

  return found
}

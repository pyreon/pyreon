// Pyreon IR → Kotlin / Jetpack Compose source.
//
// Mirrors emit-swift.ts but produces idiomatic Compose. Signals map to
// `var x by remember { mutableStateOf(initial) }`, computeds to
// `derivedStateOf { ... }`, JSX elements to Composable function calls.

import { madeElement, madeIdentifier } from './binding'
import { componentReads, componentScope, NO_COMPONENT_SCOPE, type ComponentScope } from './component-reads'
import { describeAccess, freshArrayCall } from './value-alias'
import { isNumericSearchMethod, NUMERIC_SEARCH_HELPERS, searchesNumbersByValue } from './numeric-search'
import { accessorBody, blockOnValuePropWarning } from './block-accessor-lift'
import { unloweredSignalMethodWarning } from './signal-object-methods'
import { bitwiseHelper, integerOpHelper, isNumericConstant, numericKind } from './integer-arithmetic'
import { numberConversion } from './int-to-double'
import { kotlinElvisOperand } from './coalesce-operand'
import { lowerNumberGlobal, lowerNumberStatic } from './number-constants'
import { indexReadsOptionally } from './destructure-absence'
import { dateFieldWarning, kotlinDateSerializer } from './date-json'
import { isDoubleLiteralValue, wholeDoubleLiteral } from './number-literal'
import { looseNilComparison, nilOnlyKind, refuseNilIntoUntyped, refuseNilKindDependentRead, strictNilComparison } from './nil-only'
import { typeofCode, typeofOperandHasEffects, typeofUnknownWarning, typeofWords } from './typeof-lowering'
import { absentSpelling, asReceiver, hasOptionalChain, interpolandAbsentSpelling, isUntypedTextChild, optionalTextCall } from './optional-text'
import { callableNames, functionNames, namesDeclared, isModuleState, moduleStateClassName, moduleStateDecls, shadowingNames } from './module-state'
import { type ComponentScopes, resolveComponentScopes, resolveModuleScopes } from './scope-resolve'
import { GESTURE_EVENT_NAMES, GESTURE_EVENTS } from './gesture-events'
import { effectTriggerPaths, effectUse, unseenCallWarning, type EffectRead } from './effect-deps'
import { NO_FILE, type EffectFile } from './effect-names'
import { effectRings, kotlinRingEffect, kotlinRingLines, type KotlinEffect } from './effect-ring'
import {
  computeThrowingFunctions,
  anonymousCatchBinder,
  containsAwait,
  ERROR_MESSAGE_FN,
  ERROR_STRING_FN,
  exprCallsThrowing,
  isErrorObjectType,
  rethrowingCallbackArgs,
  KOTLIN_THROWN_PREAMBLE,
  statementsThrowUncaught,
  breaksSwitch,
  uncaughtThrowWarning,
} from './throw-lowering'
import { CANVAS_SHAPES, isCanvasShape, shapeColorLiteral } from './canvas-shapes'
import type { GestureEventName } from './gesture-events'
import { classifyFallback, unconsumedSlotWarning } from './jsx-slot-attrs'
import {
  lowerWebViewBackNavigation,
  lowerWebViewDomStorage,
  lowerWebViewReloadKey,
  lowerWebViewSaveDownloads,
  WEBVIEW_DOWNLOAD_PARAM_TYPE,
  webViewDownloadErrorParamType,
  webViewErrorParamType,
  type WebViewOptionEmit,
} from './webview-options'
import { LayoutScopeTracker, lowerWebViewGrow } from './webview-sizing'
import { ElementNames } from './written-names'
import { refuseNameOfBuiltIn, refuseUndeclaredElement } from './refused-elements'
import {
  asyncValueReturnWarning,
  functionResultWarning,
  returnsFunction,
  bodyAwaitsFallible,
  bodyReturns,
  bodyReturnsValue,
  branchesIntoVoidHelperCall,
  isVoidHelperCall,
  indentLines,
  KOTLIN_UNHANDLED_ASYNC,
} from './async-function'
import { isSignalWrite, withoutResult, withoutReturnedValues } from './callback-body'
import { isTypedArrow, updatedValue, updateWarning } from './signal-update'
import { type MapForEach, mapForEach, setForEach } from './collection-for-each'
import { listPatternWarning } from './list-patterns'
import { defaultSortOf } from './default-sort'
import { kotlinStr } from './string-literals'
import { resolveDateFieldShape, type DateBound } from './date-field-shape'
import { functionInJsonWarning } from './function-in-json'
import { callbackProp, calledCallback, calledHandler, componentArities, functionArities, type HandlerScope, NO_ARGUMENTS, readsResult } from './handler-call'
import { componentInReach, memberName, scopeInReach } from './hidden-functions'
import { resolveFieldShape } from './field-shape'
import { resolveSelectOptions } from './select-shape'
import {
  bindServices,
  emitPluginDecl,
  emitPluginRoot,
  pluginDeclFeatures,
  emitPreparations,
  findElementLowering,
  findScopeProvider,
  intrinsicElementAdvice,
  lowerPluginAssignValue,
  lowerPluginFunction,
  lowerPluginIdentifier,
  isThrowingPluginExpr,
  lowerPluginExpr,
  syncThrowingPluginExpr,
  moduleFieldValidators,
  pluginValueBinding,
  pluginIterationBinding,
  moduleFieldValidatorsAdvice,
  itemsInSlot,
  lowerPluginItem,
  lowerPluginIntrinsic,
  lowerPluginMemberCall,
  lowerPluginMemberRead,
  isHeadLifecycleDecl,
  midLifecycleDecls,
  earlyLifecycleDecls,
  lowerItemRead,
  lowerPluginReceiver,
  lowerPluginRefModifiers,
  pluginAsyncState,
  persistenceFor,
  pluginDeclIsCallable,
  pluginDeclIsSnapshot,
  kotlinLifecycleLines,
  tailLifecycleDecls,
  serviceFor,
  isPluginElement,
  retaggedElement,
  emitThroughLowering,
  rewritePluginElement,
} from './registry-lookup'
import { createPluginScope, type PluginScope } from './plugin-scope'
import {
  hidesService,
  moduleFunctionTypes,
  outerFunctionType,
  runtimeStructNamed,
  runtimeStructValue,
  serviceCallArguments,
  typeServiceArgumentsFromUse,
} from './service-arguments'
import { renderKotlinService, type ServiceDescriptor } from './services'
import {
  ICON_MAP,
  isCanonicalPrimitive,
  isElementOf,
  isOfApp,
  FIELD_KEYBOARD_KOTLIN,
  TEXT_SIZE_PT,
  TEXT_WEIGHT_KOTLIN,
  resolveAlign,
  resolveColor,
  resolveRadius,
  resolveSpace,
  CANONICAL_PRIMITIVES,
} from './canonical-primitives'
import { missingTabRootWarning, planRouterTabs, planSplitSidebar, planTabs, tabRootRoute } from './navigation-lowering'
import type { RouterTabIR } from './navigation-lowering'
import { intrinsicElementWarning, isIntrinsicElementTag } from './intrinsic-element-warning'
import { kotlinTruth, optionalTruthTest, truthTest, type TruthTest } from './truthiness'
import {
  buildComponentConstMap,
  chainHasOptional,
  buildJsonLiteralParts,
  type JsonLiteralPart,
  subsetStructName,
  untypeableFieldReason,
  reorderChangesEffects,
  synthLiteralStructName,
  synthTypedStructName,
  namedInlineParamType,
  classifyDynamicStylingAttr,
  exprHasOptionalLink,
  isCompoundExpr,
  structShapeKey as rawStructShapeKey,
  literalShapeKey,
  resolveForElementKey,
  forMissingByWarning,
  classifyNonBooleanLogicalOperand,
  exprContainsJsx,
  jsxInStringifiedChildWarning,
  isNullableType,
  optionalSpreadWarning,
  synthStructName,
  untypeableLiteralConsequence,
  untypeableTupleLabel,
  isReReadableExpr,
} from './expr-utils'
import { guardedName } from './guard-reach'
import {
  nilCoalesceTernary,
  buildArraySpreadConcat,
  buildInferenceCtx,
  computedType,
  buildModuleConstTypes,
  arrayFromMapRewrite,
  classifyNegativeSlice,
  sliceBoundsAreLiteral,
  classifyOptionalCondition,
  indexedArrayCallback,
  inferMapFromPairsType,
  inferReturnType,
  inferType,
  mapFromPairsTypeProblem,
  logicalOrValueKind,
  normalizeNumericAlias,
  objectLengthRangeForm,
  optionalMemberTernary,
  recordObservation,
  rewriteObjectMapCall,
  rewriteObjectKeys,
  rewriteObjectValues,
  isNilLiteral,
  seedHandlerLocals,
  localObjectLiteral,
  localShadowed,
  typeContainsFunction,
  typeAdmitsAbsent,
  typeIsOptional,
  unwrapOptionalType,
  isInlineObjectAnnotation,
  registerComponentFnReturns,
  widenFloatLocals,
  rootedAtExtDecl,
  widenFloatSignals,
  isValueAccessorForFunction,
  enumTyping,
  localBindingType,
  mapAnnotation,
  namedEnum,
  spellsEnumCase,
  bindsCallable,
  exprIsFunctionValued,
  typeIsFunctionOrOptionalFunction,
} from './infer-type'
import type { EnumTyping, InferenceCtx } from './infer-type'
import { emitEnumAsString, enumRawStringEnv } from './enum-raw-string'
import {
  enumBranchesAsString,
  enumFromRawValue,
  enumRawValue,
  enumWithStringFallback,
  isSignalRef,
  isStringKeyedIndex,
  knownNonMemberString,
  nonMemberEnumWarning,
  stringMemberOfEnum,
} from './enum-string'
import {
  enumCaseNames,
  kotlinEnumEntryDeclaration,
  kotlinGetterKey,
  kotlinIdent,
  kotlinLegacyEntryName,
  kotlinMember,
  kotlinSerialName,
  memberCollisions,
  safeIdent,
} from './identifier-safety'
import { KOTLIN_INT } from './spelling'
import { lowerMathCall, lowerMathConstant } from './math-lowering'
import {
  fractionalIntoIntegerFieldWarning,
  isDateNowCall,
  isWholeValued,
  typeWantsInteger,
} from './integer-field-coercion'
import { planMapSpread } from './map-spread'
import { buildObjectConstFields, planObjectSpread, resolveSpreadFields, spreadNilWarning } from './spread-lowering'
import { argumentFitWarning, propertyWriteClashWarning, widenLiteralForSlot } from './type-unify'
import { literalValuesFit, structHoldingWrittenNils, structLiteralNilWarning, untypedNilLocalWarning } from './nil-kind'
import { sourceLocationOf, thrownIn } from './source-location'
import { collectJsxFnNames, jsxHelperCallName, jsxHelperCallWarning } from './jsx-helper-call'
import type { SpreadResolver } from './spread-lowering'
import {
  createKotlinEmitContext,
  helperLiteralOf,
  type ComponentInfo,
  type KotlinEmitContext,
  type MemberEmitScope,
  type StructRegistry,
  type WebViewFacade,
} from './emit-context'
import {
  extractTextTypography,
  kotlinTextTypographyArgs,
  PRESSED_STATE_IDENT,
  styleBoundedAxes,
  styleToNativeModifiers,
  styleUsesPressedState,
} from './style-to-native'
import { recordEmptyValue } from './record-dot-read'
import {
  deniedShowsFallback,
  type FlatRouteEntry,
  declaredParams,
  type DeclaredParams,
  layoutNames,
  planRoutes,
  ROUTE_PARAMS,
  readsParams,
  routedParams,
  type RoutedParams,
  ROUTE_PATH,
  redirectTable,
  refuseGuardWarnings,
  type RoutePlan,
} from './route-ir-helpers'
import { literalColorMode } from './color-mode'
import { readTransitionBounce, transitionBounce, unknownTransitionPresetWarning } from './transition-presets'
import {
  binderName,
  coalesceNeverFires,
  narrowExpr,
  narrowingFor,
  narrowingLogical,
  narrowingTernary,
  narrowStmts,
  planGuard,
  readsName,
  readsSubject,
  statementBinder,
  stmtExprs,
  isNarrowablePath,
  truthinessFor,
  nonPathSubjectWarning,
  truthGapWarning,
  unnarrowableSubject,
  unnarrowableWarning,
  type Narrowing,
} from './optional-narrowing'
import { authorsNames, nativeNames } from './own-names'
import { hiddenNames } from './hidden-names'
import {
  blockBodiedRenderCallbackWarning,
  isRenderArrow,
  isViewShaped,
  moduleViewHelpers,
  forBlockBodyWarning,
  narrowViewBlock,
  planViewBlock,
  propRefName,
  slotPropsOf,
  unlowerableRenderValueWarning,
  viewBlockExprs,
  type ViewBlock,
  viewHelperFromDecl,
  viewHelperFromModuleDecl,
  type SlotProp,
  type ViewHelper,
  unparenExpr,
} from './render-slots'
import {
  addedElements,
  assignedLets,
  copiedReceiverWarning,
  discardedCalls,
  inPlaceGate,
  inPlaceLocals,
  inPlaceReceiverWarning,
  isInPlaceReceiver,
  markForEachBodyDiscarded,
  namedCopyingCall,
  pushValueWarning,
  reassignedLists,
  receiverRootName,
  walkedWriteLets,
  sortComparator,
} from './in-place-methods'
import type { InPlaceCall, InPlaceForm } from './in-place-methods'
import {
  stretchAlignWarning,
  bakedPropDynamicWarning,
  nonBooleanLogicalWarning,
  unloweredSortWarning,
  unmappedMethodWarning,
  structuralPropDynamicWarning,
  unloweredPropWarning,
} from './unlowered-props'
import {
  concatAsPlus,
  arrayElementType,
  concatAppendedText,
  concatNoTextWarning,
  concatPart,
  concatRefusesText,
  concatTypes,
  concatUnknownArgWarning,
  ignoredTrailingArgs,
  foldIndexWarning,
  isFold,
  isOwnMethod,
  methodReceiverKind,
  type MethodReceiver,
  uncoveredMethodShapeWarning,
  unknownReceiverWarning,
} from './method-shapes'
import type {
  AttrIR,
  ChildIR,
  ComponentIR,
  DeclIR,
  EnumIR,
  ExprIR,
  ModuleDeclIR,
  CrossFileFacts,
  RouteGuardIR,
  StatementIR,
  ShapeScope,
  StructIR,
  TypeIR,
  ExtModuleItem,
  JsxElementIR,
} from './types'

// Mirror of emit-swift.ts's enum-state machinery. See that file's
// `_enumNames` / `_signalEnumTypes` / `_activeEnumType` comment for
// the structural rationale (avoiding ctx-threading at all call sites).
let _enumNames: Set<string> = new Set()
/** Mirror of emit-swift's `_enumCases`. */
let _enumCasesKotlin: Map<string, ReadonlySet<string>> = new Map()
/** Mirror of emit-swift's `_enumTyping`. */
let _enumTypingKotlin: EnumTyping | undefined

/** Mirror of emit-swift's `constEnumCase`: a module const holding a case of the active enum, read as that case. */
function constEnumCaseKotlin(name: string): string | undefined {
  if (_activeEnumType === undefined || _kotlinExprInferCtx.locals.has(name) || _signalNames.has(name)) return undefined
  const value = _constStringMapKotlin.get(name)
  return typeof value === 'string' && _enumCasesKotlin.get(_activeEnumType)?.has(value) === true ? value : undefined
}

/**
 * The web's text of a value of type `t` as an ARRAY element, or undefined when Kotlin's own `toString` is it (a string,
 * a Long, a Boolean). An absent element is "", a Double prints as JavaScript prints it, a nested array is its own
 * elements joined by ",". `depth` names the nested lambdas' parameters apart (`it`, then `e1`, `e2`, …).
 */
function kotlinElementText(t: TypeIR, v: string, depth: number): string | undefined {
  if (absentSpelling(t) !== null) return `pyreonOptionalText(${v}, "")`
  const n = normalizeNumericAlias(t)
  if (n.kind === 'number' && n.float === true) return `pyreonNumberString(${v})`
  if (n.kind === 'array') return kotlinArrayText(n, v, '","', '.', depth + 1)

  return undefined
}

/** The web's text of an array (`String(xs)`, `${xs}`, `'a' + xs`, `xs.toString()`, `xs.join(sep)`). */
function kotlinArrayText(t: Extract<TypeIR, { kind: 'array' }>, v: string, sep = '","', dot = '.', depth = 0): string {
  const param = depth === 0 ? 'it' : `e${depth}`
  const text = kotlinElementText(t.element, param, depth)
  const lambda = text === undefined ? '' : depth === 0 ? ` { ${text} }` : ` { ${param} -> ${text} }`

  return `${v}${dot}joinToString(${sep})${lambda}`
}

/**
 * One template-literal interpoland. A Double goes through the runtime's
 * `pyreonNumberString`, because Kotlin interpolation prints a whole-valued
 * Double as `7.0` where JavaScript's `String(number)` prints `7`.
 */
function kotlinTemplatePart(expr: ExprIR, indent: number): string {
  // `${m ?? 'none'}` over an optional enum: its raw-value form (`kotlinEnumRaw`), never `m ?: Mode.none`.
  const fallback = enumWithStringFallback(expr, enumTypeOfExpr) === undefined ? undefined : kotlinEnumRaw(expr, '')
  if (fallback !== undefined) return fallback
  const emitted = emitKotlinExpr(expr, indent)
  // An optional interpoland prints `null` under Kotlin interpolation where the web prints `undefined`.
  const spelling = interpolandAbsentSpelling(expr, (x) => inferType(x, _kotlinExprInferCtx))
  if (spelling !== null) return optionalTextCall(emitted, spelling)
  const t = normalizeNumericAlias(inferType(expr, _kotlinExprInferCtx))
  // An array prints its elements joined by "," (Kotlin's own text is `[7.0, 0.5]`).
  if (t.kind === 'array') return kotlinArrayText(t, asReceiver(expr, emitted))

  return t.kind === 'number' && t.float === true ? `pyreonNumberString(${emitted})` : emitted
}

/**
 * The enum name an expression's INFERRED type names, or undefined.
 * Mirror of the Swift helper — see `enumTypeOfExpr` in emit-swift.ts.
 */
function enumTypeOfExpr(x: ExprIR): string | undefined {
  const named = (raw: TypeIR): string | undefined => {
    // An OPTIONAL field (`side?: Side`) is a union with undefined, so the
    // enum is one branch in. Unwrapping matters for the `??` default
    // position, where the left operand is optional by construction.
    const t = unwrapOptionalType(raw)
    return t.kind === 'typeRef' && t.args.length === 0 && _enumNames.has(t.name)
      ? t.name
      : undefined
  }
  const direct = named(inferType(x, _kotlinExprInferCtx))
  if (direct !== undefined) return direct
  // The inference ctx's struct table is built PER COMPONENT, so a file of
  // pure top-level helpers — which is exactly what a generated engine is —
  // emits against an empty one, and a member read on a declared struct
  // types as `unknown` there. Resolve that shape from the file-level struct
  // table instead, which is populated for every file.
  if (x.kind === 'member') {
    const baseT = inferType(x.object, _kotlinExprInferCtx)
    if (baseT.kind === 'typeRef') {
      const f = _kotlinStructDefs
        .find((s) => s.name === baseT.name)
        ?.fields.find((fl) => fl.name === x.property)
      if (f !== undefined) return named(f.type)
    }
  }

  return undefined
}

/**
 * Struct name → sorted-field-names key. Mirror of emit-swift.ts's
 * `_structFieldsToName`. See that file for the structural rationale.
 */
let _structFieldsToName: Map<string, string> = new Map()
/** Typed shape key -> struct name. Mirror of emit-swift's map. */
let _structTypedKeyToName: Map<string, string> = new Map()
/** The DECLARED data classes for this emit, kept for `subsetStructName` — the
 *  exact field-set index above cannot see a literal that omits an optional
 *  field. */
let _declaredStructs: readonly StructIR[] = []

/**
 * Shape key with declared-struct references EXPANDED (see `typeShapeKey`), so an
 * inline `{ data: { id } }` and the lifted struct that stands for it key alike.
 */
function structShapeKey(fields: readonly { name: string; type: TypeIR }[]): string {
  return rawStructShapeKey(fields, (n) => _declaredStructs.find((s) => s.name === n)?.fields)
}

/**
 * Synthesized data classes for ANONYMOUS all-scalar-literal object
 * EXPRESSIONS (`{ id: 1, name: 'a' }`). Mirror of emit-swift's
 * `_synthExprStructs` — same shared `synthLiteralStructName` helper so the
 * `__Obj0`/`__Obj1`/… names line up across targets. Reset per emitKotlin run.
 */
let _synthExprStructs: StructIR[] = []
/** The data classes synthesised for component state (`AppPt`), by name, so a literal resolved to one can read its field types. Reset per emit run. */
let _synthStateClassesKotlin = new Map<string, { name: string; fields: { name: string; type: TypeIR }[] }>()
let _synthExprStructKeys: Map<string, string> = new Map()

// The active component's inference ctx, exposed to `emitKotlinExpr`'s
// object-literal case (which doesn't receive it as a param) so a
// non-literal field (`{ id: count() }`) can have its type inferred for
// data-class synthesis. Set per `emitKotlinComponent`; empty otherwise.
/** The names of this file that mean more than one thing (hidden-names.ts). */
let _hiddenNamesKt: ReadonlySet<string> = new Set()
let _kotlinExprInferCtx: ReturnType<typeof buildInferenceCtx> = buildInferenceCtx([])
/** Mirror of emit-swift's `_componentNames`. See that file for rationale. */
let _componentNames: Set<string> = new Set()
/** Mirror of emit-swift's `_jsxFnNames`. */
let _jsxFnNames: Set<string> = new Set()
// `styled(Prim)`-wrapped components — a `<X>` use-site is rewritten to `<Prim>`
// + the captured style injected as a synthetic `style` attr (see emitKotlinJsx).
// `rocketstyle()({component})…` components — resolved per use-site (see emitKotlinJsx).
/** Component name → declared props, for `<Comp {...src} />` spread expansion.
 * Mirror of emit-swift's `_componentPropsMap`. */
let _componentPropsMapKotlin: Map<string, { name: string; type: TypeIR }[]> = new Map()
/** Kotlin twin of emit-swift's `_componentSlotsMap` — see its doc comment. */
let _componentSlotsMapKotlin: Map<string, SlotProp[]> = new Map()
/** Mirror of emit-swift's `_importedComponentNames` — components a sibling declares, typed at the call site here. */
let _importedComponentNames: Set<string> = new Set()
/** Mirror of emit-swift's `_exportedNames` — exported bindings are declared `internal`, not file-private. */
let _exportedNames: ReadonlySet<string> = new Set()

/** A component of this app the call site can type: declared in this file, or in the sibling it is imported from. */
function isAppComponentKotlin(e: JsxElementIR): boolean {
  return isComponentNameKotlin(e.tag) && isOfApp(e)
}

const isComponentNameKotlin = (name: string): boolean => _componentNames.has(name) || _importedComponentNames.has(name)

/**
 * Each component's data classes from its PROP types, rendered before any component is emitted — emit-swift's
 * `_componentSynth` twin. The component's own emit starts from this list, so the classes are still declared with it.
 */
let _componentPropClassesKotlin: Map<string, KotlinCtx['synthesizedDataClasses']> = new Map()
let _activeSlotsKotlin: Map<string, SlotProp> = new Map()
let _moduleViewHelpersKotlin: Map<string, ViewHelper> = new Map()
/**
 * File-scope consts (this file's, or a sibling's it imports) holding a CLOSURE (`const stamp = (): string => …`): a
 * call of one is a call (`stamp()`), never the bare value a zero-argument signal read lowers to.
 */
let _moduleClosureNames: ReadonlySet<string> = new Set()
/** Each module function's signature, for one named as a value in a service argument (service-arguments.ts). */
let _moduleFunctionTypes: ReadonlyMap<string, Extract<TypeIR, { kind: 'function' }>> = new Map()
let _viewHelpersKotlin: Map<string, ViewHelper> = new Map()
let _activeComponentName = ''
/** What the component being emitted owns (`ComponentInfo.reads`). */
let _componentScope: ComponentScope = NO_COMPONENT_SCOPE
/** The top-level function being emitted, for a warning that names where it was raised (restored per function). */
let _activeFunctionName: string | undefined

let _signalEnumTypes: Map<string, string> = new Map()
let _activeEnumType: string | undefined

/**
 * Emit at a position whose native type is `String`: no enclosing enum context (`lang.set(…)` on a union signal, a
 * union-typed seed or return) and no expected type may turn a string literal there into an enum case.
 */
function emitAtStringPosition(emit: () => string): string {
  const prevEnum = _activeEnumType
  _activeEnumType = undefined
  try {
    return withExpectedTypeKotlin(undefined, emit)
  } finally {
    _activeEnumType = prevEnum
  }
}

/** `EmitContext.asString`: `value` for a native String / [String] parameter (`enum-raw-string.ts`). */
function emitAsStringParameter(value: ExprIR, at: number): string {
  return emitEnumAsString(
    value,
    enumRawStringEnv({
      target: 'kotlin',
      enums: _enumCasesKotlin,
      infer: _kotlinExprInferCtx,
      componentConsts: _componentValueConstExprsKotlin,
      moduleConsts: _moduleConstExprsKotlin,
      expr: (e) => emitAtStringPosition(() => emitKotlinExpr(e, at)),
      stringLiteral: kotlinStr,
    }),
  )
}

/**
 * A struct field whose NATIVE type is a float — `Double` / `Float`, a float
 * `number`, or an OPTIONAL of one (`value?: Double` is `Double?` natively) — so
 * an Int-valued literal needs widening at the init arg. The optional case is
 * the one that hid: `{ name: 'root', value: 10 }` for a `TreeNode` passed the
 * Swift typecheck (an integer literal infers as Double there) and failed
 * kotlinc with 'actual type is Int, but Double? was expected'.
 */
/**
 * Named constructor args for a DECLARED data class, in declared order, with
 * an integer-valued field coerced into a Double-typed slot — Kotlin widens
 * nothing at a named argument (`CalendarOptions(firstDay = 1)` is an
 * `argument type mismatch: actual type is 'Int', but 'Double?' was expected`).
 * ONE builder for the exact-match AND the optional-subset resolution rungs —
 * the subset rung (every chart `options` literal, which names a few of a
 * struct's optional fields) used to emit raw args and was the one that
 * reached kotlinc. The Swift twin resolves both rungs to one struct name and
 * coerces in a single place; this is that place for Kotlin.
 */
/**
 * Twin of the Swift `warnStructLiteralNil`: an object literal constructing the data class `structName` (declared field
 * types `fieldT`) whose written nil for a key is not the declared one is warned by name (see `nil-kind.ts`).
 */
function warnStructLiteralNilKotlin(structName: string, fields: readonly { name: string; value: ExprIR }[], fieldT: ReadonlyMap<string, TypeIR>): void {
  // Only a DECLARED struct can disagree with the literal: one the compiler synthesized takes its property types from
  // the literals themselves (a merge of rows that omit a key and rows that write \`null\` is its own choice, not the
  // user's, and there is no declaration to annotate).
  if (!_declaredStructs.some((st) => st.name === structName)) return
  const message = structLiteralNilWarning(structName, fields, (name) => fieldT.get(name), (x) => inferType(x, _kotlinExprInferCtx), {
    location: sourceLocationOf(fields),
    scope: _activeFunctionName ?? (_activeComponentName !== '' ? _activeComponentName : undefined),
    omitted: [...fieldT.keys()].filter((name) => !fields.some((f) => f.name === name)),
  })
  if (message !== undefined && !_emitWarnings.includes(message)) _emitWarnings.push(message)
}

function kotlinStructCtorArgs(
  fields: { name: string; value: ExprIR }[],
  structName: string,
  indent: number,
): string {
  const structDef =
    _declaredStructs.find((st) => st.name === structName) ??
    _synthExprStructs.find((st) => st.name === structName) ??
    _synthStateClassesKotlin.get(structName)
  const fieldT = new Map((structDef?.fields ?? []).map((f) => [f.name, f.type]))
  // The ONE struct-literal funnel: a key whose written nil is not the nil the struct declares is named.
  warnStructLiteralNilKotlin(structName, fields, fieldT)
  // Kotlin evaluates named arguments in the order WRITTEN, so a reorder that would move two effectful values
  // (`{ a: f(), b: g() }` into a class declared `b, a`) keeps the literal's source order — JavaScript's order.
  const declared = orderFieldsByStructK(fields, structName)

  return (reorderChangesEffects(fields, declared) ? fields : declared)
    .map((f) => {
      const ft = fieldT.get(f.name)
      const raw = emitKotlinAgainst(ft, f.value, indent)
      const wantsFloat = ft !== undefined && typeWantsFloat(ft)
      const vt = inferType(f.value, _kotlinExprInferCtx)
      // An integer LITERAL always coerces into a Double field (Swift's
      // `Double(1)` twin); the inferred type alone missed it under an
      // optional Double field.
      const isInt =
        (vt.kind === 'number' && vt.float !== true) ||
        (f.value.kind === 'literal' &&
          typeof f.value.value === 'number' &&
          Number.isInteger(f.value.value) &&
          f.value.float !== true)
      if (wantsFloat && isInt) return `${kotlinMember(f.name)} = (${raw}).toDouble()`

      return `${kotlinMember(f.name)} = ${kotlinIntoIntegerField(structName, f.name, ft, f.value, raw)}`
    })
    .join(', ')
}

/**
 * Twin of the Swift `swiftIntoIntegerField` (see integer-field-coercion.ts): a whole-valued Double stored into a
 * `Long` field converts exactly (`(…).toLong()`; `Date.now()` is `System.currentTimeMillis()`), any other Double
 * is named. Everything else is `raw`.
 */
function kotlinIntoIntegerField(
  structName: string,
  field: string,
  ft: TypeIR | undefined,
  value: ExprIR,
  raw: string,
): string {
  if (ft === undefined || !typeWantsInteger(ft) || !isDoubleOperand(value)) return raw
  if (isDateNowCall(value)) return 'System.currentTimeMillis()'
  if (isWholeValued(value, isIntegerOperand)) return `(${raw}).toLong()`
  const w = fractionalIntoIntegerFieldWarning(structName, field, 'Kotlin')
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)

  return raw
}

function isIntegerOperand(x: ExprIR): boolean {
  const t = unwrapOptionalType(inferType(x, _kotlinExprInferCtx))
  return t.kind === 'number' && t.float !== true
}

/** A `.copy(…)` override of a spread SOURCE's field, coerced into that field's type like a constructor argument. */
function kotlinSpreadOverride(source: ExprIR, f: { name: string; value: ExprIR }, indent: number): string {
  const raw = emitKotlinExpr(f.value, indent)
  const st = unwrapOptionalType(inferType(source, _kotlinExprInferCtx))
  if (st.kind !== 'typeRef') return raw
  const def =
    _declaredStructs.find((s) => s.name === st.name) ??
    _synthExprStructs.find((s) => s.name === st.name) ??
    _synthStateClassesKotlin.get(st.name)
  const ft = def?.fields.find((x) => x.name === f.name)?.type

  return kotlinIntoIntegerField(st.name, f.name, ft, f.value, raw)
}

/** The integer value of a literal (or a negated one), else undefined. */
function intLiteralValue(e: ExprIR): number | undefined {
  if (
    e.kind === 'literal' &&
    typeof e.value === 'number' &&
    Number.isInteger(e.value) &&
    e.float !== true
  )
    return e.value
  if (e.kind === 'unary' && e.op === '-') {
    const v = intLiteralValue(e.argument)
    return v === undefined ? undefined : -v
  }
  if (e.kind === 'paren') return intLiteralValue(e.inner)

  return undefined
}

/**
 * An argument to a Kotlin API whose parameter is `Int` — a subscript,
 * `take`/`drop`, `padStart`, `String.repeat`, `List(n)`, a Compose param.
 * TS integers are `Long` on Kotlin (see `KOTLIN_INT`), so the value narrows
 * at exactly the call that needs it; a literal is emitted bare instead, which
 * Kotlin types as Int. The narrowing cannot lose anything these APIs could
 * have accepted: a collection has at most `Int.MAX_VALUE` elements.
 */
function kotlinIntArg(e: ExprIR, indent: number): string {
  const lit = intLiteralValue(e)
  if (lit !== undefined) return String(lit)
  return `(${emitKotlinExpr(e, indent)}).toInt()`
}

/**
 * The subscript of `obj[i]`. A List/String subscript takes `Int` — a TS
 * integer (Long) or a provably-Double index (`Math.floor` returns Double,
 * JS-faithful) narrows. A MAP's key is whatever the map is keyed by, so it is
 * emitted as-is: `counts[42L]` against a `Map<Long, …>` must stay Long.
 */
function kotlinListIndex(obj: ExprIR, index: ExprIR, indent: number): string {
  const objT = inferType(obj, _kotlinExprInferCtx)
  const base =
    objT.kind === 'union'
      ? objT.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined')
      : objT
  if (
    base !== undefined &&
    (base.kind === 'map' ||
      base.kind === 'object' ||
      (base.kind === 'typeRef' && base.name === 'Record'))
  ) {
    // A map keyed by a union takes the key against that enum: `counts['b-x']` is `counts[Mode.B_X]`, never the String.
    if (base.kind === 'map' && namedEnum(base.key, _enumTypingKotlin) !== undefined) return emitKotlinAgainst(base.key, index, indent)
    const key = emitKotlinExpr(index, indent)
    // An enum key into a String-keyed map is its raw value (enum-string.ts).
    return isStringKeyedIndex({ kind: 'index', object: obj, index }, _kotlinExprInferCtx) ? (kotlinEnumRaw(index, key) ?? key) : key
  }
  const idxT = inferType(index, _kotlinExprInferCtx)
  if (idxT.kind === 'string') return emitKotlinExpr(index, indent)

  return kotlinIntArg(index, indent)
}

/** The zero of a numeric type, spelled so Kotlin's `==` accepts it (no implicit Int→Long/Double). */
function kotlinZero(t: TypeIR): string {
  return t.kind === 'number' && t.float === true ? '0.0' : '0L'
}

/** Widen the `Int` a Kotlin API returns (`size`, `length`, `indexOf`) to the `Long` a TS integer is. */
function kotlinLongOf(raw: string, dot = '.'): string {
  return `${raw}${dot}toLong()`
}

/**
 * An integer literal in a position whose type is KNOWN to be Double, marked so
 * it emits `4.0` rather than `4`.
 *
 * `Record<string, Double> = { '2024-01-03': 4 }` is the natural way to write a
 * count — a calendar's values ARE integers — and it emitted an Int-valued map
 * against a Double-valued annotation, which does not compile.
 *
 * Applied at the sites that KNOW the element type (a map literal's values, an
 * array literal's elements), deliberately not at the literal emit reading the
 * ambient expected type: that type describes an ENCLOSING position, so it also
 * covers an array index, the argument of `Double(n - 1)` and the operands of
 * `level == 2` — all Int contexts, all corrupted by a blanket rewrite. That
 * version was written, and the chart engine's drift lock caught it turning
 * `slope[0]` into `slope[0.0]`.
 */
function asFloatLiteral(v: ExprIR, t: TypeIR | undefined): ExprIR {
  if (t === undefined || !typeWantsFloat(t)) return v
  if (
    v.kind !== 'literal' ||
    typeof v.value !== 'number' ||
    !Number.isInteger(v.value) ||
    v.float === true
  )
    return v

  return { ...v, float: true }
}

/** The order of `receiver.sort()` with no comparator (default-sort.ts). `undefined` where it is not known: the caller warns. */
function kotlinDefaultSortOrder(receiver: ExprIR): string | undefined {
  const sort = defaultSortOf(inferType(receiver, _kotlinExprInferCtx), concatTypes(_kotlinExprInferCtx))
  if (sort === undefined) return undefined
  const own = (x: string): string => (sort.element.kind === 'string' ? x : `${x}.toString()`)
  const text = (x: string): string => (sort.isAlike ? '""' : sort.element.kind === 'typeRef' ? enumRawValue(x, false) : (kotlinElementText(sort.element, x, 0) ?? own(x)))
  if (sort.nil === 'undefined') return `compareBy(nullsLast<String>()) { ${sort.element.kind === 'string' ? 'it' : `it?.let { item -> ${text('item')} }`} }`

  return `compareBy { ${sort.nil === 'null' ? 'pyreonOptionalText(it, "null")' : text('it')} }`
}

/**
 * The `Comparator` of `xs.sort(…)` / `xs.toSorted(…)`: the comparator arrow's, or with no argument the default order
 * (each element's JS text; `String.compareTo` is by UTF-16 unit). `undefined` for a shape that does not lower: the
 * caller names it. One owner for the copying form (`sortedWith`), the in-place forms and the statement form.
 */
function kotlinSortOrder(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string | undefined {
  if (e.callee.kind !== 'member') return undefined
  if (e.args.length === 0) return kotlinDefaultSortOrder(e.callee.object)
  const cmp = sortComparator(e)

  return cmp === undefined ? undefined : kotlinSortComparator(e.callee.object, cmp, indent)
}

/** Whether `e` is provably a Double, provably an integer, or neither — the Kotlin twin of the Swift `numericFloatness`. */
function kotlinFloatness(e: ExprIR): 'double' | 'int' | 'other' {
  return numericKind(inferType(e, _kotlinExprInferCtx))
}

/**
 * `emitted` (the emit of `e`) as a Kotlin Double: unchanged when `e` is provably a Double, `(…).toDouble()` otherwise.
 * An Int or UNKNOWN operand keeps the conversion, so a mis-inference can only ever cost a redundant call.
 */
function kotlinAsDouble(e: ExprIR, emitted: string): string {
  return kotlinFloatness(e) === 'double' ? emitted : `(${emitted}).toDouble()`
}

/** `emitted` as a Kotlin Long: unchanged when `e` is provably an integer (a `Long.toLong()` is a redundant call), `(…).toLong()` otherwise. */
function kotlinAsLong(e: ExprIR, emitted: string): string {
  return kotlinFloatness(e) === 'int' ? emitted : `(${emitted}).toLong()`
}

/** An index argument that may be absent, as the runtime's `Long`: the position 0, or `null` where the method reads it as no bound. */
function kotlinIndexArg(e: ExprIR, emitted: string, absent: 'zero' | 'no bound' = 'zero'): string {
  if (isNilLiteral(e)) return absent === 'zero' ? '0L' : 'null'
  const t = inferType(e, _kotlinExprInferCtx)
  if (!typeIsOptional(t)) return kotlinAsLong(e, emitted)
  const index = typeWantsFloat(t) ? `(${emitted})?.toLong()` : isReReadableExpr(e) ? emitted : `(${emitted})`

  return absent === 'zero' ? `(${index} ?: 0L)` : index
}

function typeWantsFloat(t: TypeIR): boolean {
  if (t.kind === 'number') return t.float === true
  if (t.kind === 'typeRef') return t.name === 'Double' || t.name === 'Float'
  if (t.kind === 'union')
    return t.branches.some((b) => b.kind !== 'null' && b.kind !== 'undefined' && typeWantsFloat(b))

  return false
}

/**
 * The type the value being emitted is DECLARED to have — a signal's
 * `signal<T>(…)` annotation, a module const's `: T`, an array's element type,
 * a struct field's type — threaded through the literal emit so an object
 * literal resolves to the struct its annotation NAMES. Without it a literal is
 * matched by field set alone, and a partial literal of a struct with optional
 * fields (`{ name: 'Coal' }` as a `SankeyNode`) is AMBIGUOUS across every
 * struct that accepts it — the resolver bails to a synthesized `__Obj0`, which
 * the annotation then rejects. Saved and RESTORED around each frame (the
 * thread-local frame-restore rule): a nested literal must not leak its
 * expectation into its siblings.
 */
let _expectedTypeKotlin: TypeIR | undefined

/** The struct `_expectedTypeKotlin` names, when it accepts the literal's fields (every unset field may be absent). */
function expectedStructForKotlin(fields: readonly { name: string }[]): string | null {
  // An optional position (`o: O | undefined`, `return … as O | undefined`) wants an `O` all the same (#5198).
  const t = _expectedTypeKotlin === undefined ? undefined : unwrapOptionalType(_expectedTypeKotlin)
  if (t === undefined || t.kind !== 'typeRef') return null
  const st = [..._declaredStructs, ..._synthExprStructs].find((s) => s.name === t.name)
  if (st === undefined) return null
  const given = new Set(fields.map((f) => f.name))
  for (const g of given) if (!st.fields.some((f) => f.name === g)) return null
  for (const f of st.fields) if (!given.has(f.name) && !typeAdmitsAbsent(f.type)) return null

  return st.name
}

/** The declared return type of the top-level function being emitted; steers a `return { … }` literal to its named struct. */
let _currentReturnTypeKotlin: TypeIR | undefined

/** Mirror of emit-swift's `enumAnnotation`: `t` when it names an enum (optionally `| undefined`), else undefined (#4972). */
function enumAnnotationKotlin(t: TypeIR | undefined): TypeIR | undefined {
  const u = t === undefined ? undefined : unwrapOptionalType(t)
  return u?.kind === 'typeRef' && u.args.length === 0 && _enumNames.has(u.name) ? t : undefined
}

/** Mirror of emit-swift's `_returnsFromTypedFunction`: a `return` of the function itself, not of a nested lambda. */
let _returnsFromTypedFunctionKotlin = false

/** Mirror of emit-swift's `outerFunction`. */
const outerFunction = (v: ExprIR): Extract<TypeIR, { kind: 'function' }> | undefined =>
  outerFunctionType(v, _moduleFunctionTypes, (name, ref) => _componentScopes?.resolve(name, ref), _kotlinExprInferCtx)

/** Mirror of emit-swift's `emitSwiftAgainst`: THE funnel for a value written into an enum-typed position (#4972). */
function emitKotlinAgainst(expected: TypeIR | undefined, value: ExprIR, indent: number): string {
  return kotlinIntoEnum(expected, value, indent) ?? withExpectedTypeKotlin(expected, () => emitKotlinExpr(value, indent))
}

/** Mirror of emit-swift's `swiftMapEntry`: the key against the map's key type, the value through the enum funnel. */
function kotlinMapEntry(name: string, value: ExprIR, mt: Extract<TypeIR, { kind: 'map' }>, indent: number): readonly [string, string] {
  const key = namedEnum(mt.key, _enumTypingKotlin) === undefined ? kotlinStr(name) : emitKotlinAgainst(mt.key, { kind: 'literal', value: name }, indent)

  return [key, emitKotlinAgainst(mt.value, asFloatLiteral(value, mt.value), indent)]
}

/** Mirror of emit-swift's `swiftMapSpread`. `also` with a named receiver: `apply` would shadow the `this` a source reads. */
function kotlinMapSpread(e: Extract<ExprIR, { kind: 'object' }>, indent: number): string | undefined {
  const plan = planMapSpread(e, _expectedTypeKotlin, (x) => inferType(x, _kotlinExprInferCtx), (t) => kotlinType(t))
  if (plan === null) return undefined
  if (plan.refusal !== undefined) pushEmitWarning(plan.refusal)
  const mt = plan.type
  const steps = plan.parts.map((part) => {
    if (part.kind === 'entry') {
      const [k, v] = kotlinMapEntry(part.name, part.value, mt, indent)

      return `__pyreonMap[${k}] = ${v}`
    }
    const source = emitKotlinAgainst(mt, part.source, indent)

    return part.optional ? `(${source})?.let { __pyreonMap.putAll(it) }` : `__pyreonMap.putAll(${source})`
  })

  return `mutableMapOf<${kotlinType(mt.key)}, ${kotlinType(mt.value)}>().also { __pyreonMap -> ${steps.join('; ')} }`
}

/**
 * The value written by `target = value` where the target is an element (`r['a'] = 'list-view'`, `xs[0] = m`): against
 * the element's enum type, as an object literal, `new Map` and `.set` already write it. Undefined for any other write.
 */
function kotlinElementWrite(target: ExprIR, op: string, value: ExprIR, indent: number): string | undefined {
  if (op !== '=' || target.kind !== 'index') return undefined
  const element = unwrapOptionalType(inferType(target, _kotlinExprInferCtx))
  if (namedEnum(element, _enumTypingKotlin) === undefined) return undefined

  return emitKotlinAgainst(element, value, indent)
}

/**
 * An optional enum with a String fallback (`m ?? 'none'`, `m ?? s`) in an enum-typed position: the fallback goes
 * through the String → enum funnel on its own (a non-member literal is the first member, named by a warning), where
 * emitting it against the enum spelled a case the enum does not have (`.none`) and failed to compile.
 */
function kotlinIntoEnumFallback(expected: TypeIR, name: string, value: ExprIR, indent: number): string | undefined {
  if (value.kind !== 'logical' || value.op !== '??' || spellsEnumCase(value.right, name, _kotlinExprInferCtx)) return undefined
  if (unwrapOptionalType(inferType(value.right, _kotlinExprInferCtx)).kind !== 'string') return undefined
  if (namedEnum(inferType(value.left, _kotlinExprInferCtx), _enumTypingKotlin) !== name) return undefined
  if (coalesceNeverFires(value.left, _kotlinExprInferCtx, _hiddenNamesKt) !== null) return emitKotlinExpr(value, indent)
  const left = withExpectedTypeKotlin(expected, () => emitKotlinExpr(value.left, indent))

  return `(${kotlinElvisOperand(left, 'left')} ?: ${kotlinElvisOperand(emitKotlinAgainst(unwrapOptionalType(expected), value.right, indent), 'right')})`
}

/** Mirror of emit-swift's `swiftIntoEnum`: a String reaching an enum position, looked up by its raw value. */
function kotlinIntoEnum(expected: TypeIR | undefined, value: ExprIR, indent: number): string | undefined {
  const name = namedEnum(expected, _enumTypingKotlin)
  if (name === undefined || spellsEnumCase(value, name, _kotlinExprInferCtx)) return undefined
  const fallback = kotlinIntoEnumFallback(expected!, name, value, indent)
  if (fallback !== undefined) return fallback
  const t = inferType(value, _kotlinExprInferCtx)
  if (unwrapOptionalType(t).kind !== 'string') return undefined
  const known = knownNonMemberString(value, name, _kotlinExprInferCtx)
  const w = known === undefined ? undefined : nonMemberEnumWarning(name, known, _enumCasesKotlin.get(name) ?? [])
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
  const prevExpected = _expectedTypeKotlin
  const prevEnum = _activeEnumType
  _expectedTypeKotlin = undefined
  _activeEnumType = undefined
  let raw: string
  try {
    raw = emitKotlinExpr(value, indent)
  } finally {
    _expectedTypeKotlin = prevExpected
    _activeEnumType = prevEnum
  }
  const first = kotlinEntryName(name, _enumCasesKotlin.get(name)?.values().next().value ?? '')

  return enumFromRawValue('kotlin', name, first, { text: raw, optional: typeIsOptional(t), wantOptional: typeIsOptional(expected!) })
}

/** Mirror of emit-swift's `swiftEnumRaw`: an enum where a String is read is its raw value, `.rawValue` (enum-string.ts). */
function kotlinEnumRaw(sub: ExprIR, emitted: string): string | undefined {
  const fallback = enumWithStringFallback(sub, enumTypeOfExpr)
  if (fallback !== undefined) {
    const sure = coalesceNeverFires(fallback.left, _kotlinExprInferCtx, _hiddenNamesKt)
    if (sure !== null) return enumRawValue(emitKotlinExpr(sure, 0), false)

    return `(${enumRawValue(emitKotlinExpr(fallback.left, 0), true)} ?: ${kotlinStr(fallback.text)})`
  }
  if (enumTypeOfExpr(sub) === undefined) {
    const branches = enumBranchesAsString(sub, enumTypeOfExpr)
    return branches === undefined ? undefined : emitKotlinExpr(branches, 0)
  }

  return enumRawValue(emitted, typeIsOptional(inferType(sub, _kotlinExprInferCtx)))
}

/** The name a receiver is bound to inside `kotlinAroundReceiver`: `it` would capture a source parameter called `it`. */
const KOTLIN_RECEIVER_PARAM = 'pyreonRecv'

/** Mirror of emit-swift's `swiftAroundReceiver`: a result built around a receiver, null when the receiver is. */
function kotlinAroundReceiver(obj: string, objDot: string, build: (recv: string) => string): string {
  return objDot === '?.' ? `${obj}?.let { ${KOTLIN_RECEIVER_PARAM} -> ${build(KOTLIN_RECEIVER_PARAM)} }` : build(obj)
}

/** Mirror of emit-swift's `swiftTextOr`. */
function kotlinTextOr(arg: ExprIR, emitted: string, fallback: string): string {
  if (isNilLiteral(arg)) return fallback
  const text = kotlinEnumRaw(arg, emitted) ?? emitted

  return typeIsOptional(inferType(arg, _kotlinExprInferCtx)) ? `(${text} ?: ${fallback})` : text
}

/** Mirror of emit-swift's `swiftAtStringPosition`. */
function kotlinAtStringPosition(expected: TypeIR | undefined, value: ExprIR, emitted: string): string {
  if (expected === undefined || unwrapOptionalType(expected).kind !== 'string') return emitted

  return kotlinEnumRaw(value, emitted) ?? emitted
}

/** Mirror of `withEnumReturnCtx` in emit-swift.ts — see that copy. */
function withEnumReturnCtxKotlin<T>(fn: () => T): T {
  const rt = _currentReturnTypeKotlin
  const isEnum = rt !== undefined && rt.kind === 'typeRef' && _enumNames.has(rt.name)
  if (!isEnum) return fn()
  const prev = _activeEnumType
  _activeEnumType = (rt as { name: string }).name
  try {
    return fn()
  } finally {
    _activeEnumType = prev
  }
}

function withExpectedTypeKotlin<T>(t: TypeIR | undefined, fn: () => T): T {
  const prev = _expectedTypeKotlin
  _expectedTypeKotlin = t
  // Mirror of the Swift helper — an enum expected type sets the active-enum
  // context so a string literal in that position emits as a qualified case.
  const prevEnum = _activeEnumType
  const unwrapped = t === undefined ? undefined : unwrapOptionalType(t)
  if (
    unwrapped !== undefined &&
    unwrapped.kind === 'typeRef' &&
    unwrapped.args.length === 0 &&
    _enumNames.has(unwrapped.name)
  ) {
    _activeEnumType = unwrapped.name
  }
  try {
    return fn()
  } finally {
    _expectedTypeKotlin = prev
    _activeEnumType = prevEnum
  }
}

/**
 * `remember` for a computed's `derivedStateOf`, keyed on what the snapshot system cannot see change. A derived state
 * tracks the snapshot STATE it reads (signals, other computeds), but a prop is a plain parameter of the composable
 * and a `value` binding a plain local: without keys the lambda keeps the FIRST composition's values for good, where
 * the web recomputes the computed from the current ones (and the Swift getter does). Keyed on each prop and value
 * binding the body reads, it is rebuilt when one changes.
 */
function computedRemember(body: unknown): string {
  const keys = new Set<string>()
  const visit = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const c of n) visit(c)
      return
    }
    const e = n as { kind?: string; object?: { kind?: string; name?: string }; property?: string; name?: string }
    if (e.kind === 'member' && e.object?.kind === 'identifier' && e.object.name === _activePropsParamName && e.property !== undefined) {
      keys.add(kotlinIdent(e.property))
      return
    }
    if (e.kind === 'identifier' && e.name !== undefined && _componentValueNamesK.has(e.name)) keys.add(kotlinIdent(e.name))
    for (const v of Object.values(n)) visit(v)
  }
  visit(body)

  return keys.size === 0 ? 'remember' : `remember(${[...keys].join(', ')})`
}

/** G1: every signal name in scope — see emit-swift.ts for the rationale. */
let _signalNames: Set<string> = new Set()
/** Plugin-owned module items available to facade consumers and inference. */
let _moduleItems: ExtModuleItem[] = []
/**
 * The component's ASYNC SOURCES in declaration order — its `useFetch` containers plus every plugin
 * declaration that declares an `asyncState` (`useQuery`). `<Suspense>` / `<ErrorBoundary>` OR over them.
 */
let _asyncDeclsKotlin: DeclIR[] = []

/**
 * Is `obj.prop` a Phase-5 native-container reactive field backed by a Compose
 * `MutableState` (read `.value`)? Shared by the member-read emit (`ws.error`)
 * AND the CALL-read emit (`ws.lastMessage()` — the web signal-read idiom: the
 * TS call reads the value; on Kotlin the field is a PROPERTY, so the call's
 * parens must be dropped, not turned into `.value()` which invokes the value).
 */
function isContainerMutableStateField(obj: string, p: string): boolean {
  return _serviceBindingsKotlin.get(obj)?.kotlinState?.includes(p) === true
}

/** G2: every function decl name (Parser-A). Mirrors emit-swift's set. */
let _functionNames: Set<string> = new Set()
/** This component's function declarations: local `fun`s, so a reference used as a VALUE is `::name`. */
let _componentFunNamesK: Set<string> = new Set()
/** File-scope helper-function names (persists across the whole emit) — seeded
 * into each component's `_functionNames` so a `dbl(21)` call resolves as a
 * free-function call regardless of which component emits it. */
let _helperFnNames: Set<string> = new Set()

/** The names a call at module scope resolves as a function call (not a signal read). */
function moduleFunctionNamesKotlin(): Set<string> {
  return new Set([..._helperFnNames, ..._moduleViewHelpersKotlin.keys(), ..._moduleClosureNames])
}

/** The module-level callables (helpers, view helpers, closure consts) of the component being emitted; empty outside one. */
let _scopeModuleFunctions: ReadonlySet<string> = new Set()
/** What each name means where the active component writes it (scope-resolve.ts). */
let _componentScopes: ComponentScopes | undefined
/** The same for the code outside the components: helpers, constants, stores. */
let _moduleScopes: ComponentScopes | undefined
/**
 * The active component's FUNCTION-typed props (name → parameter count) when it reads them as `props.x`. Natively each
 * is a parameter of the composable, and Kotlin resolves `fmt()` to an applicable invocable local before a top-level
 * function, so a module function of the same name is reached through its file-scope alias there
 * (`kotlinModuleCallableRef`). A prop that is not invocable with those arguments does not capture the call: Kotlin
 * goes on to the top-level function.
 */
let _activeFunctionProps: ReadonlyMap<string, number> = new Map()
/** Module callables referenced through their alias in this file: each gets one `private val` at file scope. */
let _kotlinModuleAliases: Set<string> = new Set()

/**
 * Whether `name` is CALLED where it is read (`ref`, the identifier node, says where): a function in scope, unless the
 * innermost binding of that name there (scope-resolve.ts) is a component binding, a handler's local, a callback
 * parameter or a loop variable that is not itself callable.
 */
function isFunctionInScope(name: string, ref?: object): boolean {
  if (!_functionNames.has(name)) return isCallableLocal(name)
  if (!_scopeModuleFunctions.has(name) || _componentScopes === undefined) return true
  const binding = _componentScopes.resolve(name, ref)

  return binding.kind === 'module' || binding.callable || isCallableLocal(name)
}

/**
 * Whether the innermost TYPED binding of `name` (a parameter, a loop variable, a callback parameter, a body local) is a
 * function: `cb()` on a `cb: () => void` parameter is a call, never a signal read (#5161). The inference locals are
 * scoped like the source (set where the binding is introduced, restored where it ends), so a parameter named like a
 * signal is called inside its function and the signal is read outside it.
 */
function isCallableLocal(name: string): boolean {
  return typeIsFunctionOrOptionalFunction(_kotlinExprInferCtx.locals.get(name))
}

/** The file-scope alias of a module callable a prop hides (`__pyreonFn_fmt`). */
const moduleAliasName = (name: string): string => `__pyreonFn_${name}`

/**
 * Whether `x` names a view helper where it is written: a component's own, or a module one no closer binding shadows
 * there (a signal, a handler's local, a callback parameter of the same name is read instead).
 */
function isViewHelperRefKotlin(x: ExprIR): x is Extract<ExprIR, { kind: 'identifier' }> {
  if (x.kind !== 'identifier' || !_viewHelpersKotlin.has(x.name)) return false

  return !_scopeModuleFunctions.has(x.name) || isFunctionInScope(x.name, x)
}

/**
 * How a reference to a module callable is spelled at `ref`: its own name, or its file-scope alias when a
 * function-typed prop of the component taking as many arguments has the same name (`props.fmt() + fmt()` would
 * otherwise call the prop twice).
 */
function kotlinModuleCallableRef(ref: Extract<ExprIR, { kind: 'identifier' }>): string {
  const propArity = _activeFunctionProps.get(nativeNames(ref.name))
  const arity = _componentScopes?.arity(ref)
  if (
    propArity !== undefined &&
    (arity === undefined || arity === propArity) &&
    _scopeModuleFunctions.has(ref.name) &&
    _componentScopes?.resolve(ref.name, ref).kind === 'module'
  ) {
    _kotlinModuleAliases.add(ref.name)

    return moduleAliasName(ref.name)
  }

  return kotlinIdent(ref.name)
}

/**
 * Whether `x` names a function declared with `fun` (a helper of the module, a function of the component) where it is
 * written: by lexical scope, so a loop variable, a callback's parameter, a `catch` or a block's `const` of the same name
 * is that binding, which is a value already.
 */
function isFunDeclRefKotlin(x: ExprIR): x is Extract<ExprIR, { kind: 'identifier' }> {
  if (x.kind !== 'identifier' || (!_helperFnNames.has(x.name) && !_componentFunNamesK.has(x.name))) return false
  const scopes = _componentScopes ?? _moduleScopes
  const written = scopes?.find(x)
  // A node the emit built itself has no place in the source: the names in scope around it decide.
  if (written === undefined && _kotlinExprInferCtx.locals.has(x.name)) return false
  const binding = written ?? scopes?.resolve(x.name)

  return binding?.kind === 'local' ? binding.declared === true : _helperFnNames.has(x.name)
}

/** A branch of an `if` / `when` expression. Braces there are a block that runs, so a lambda as the value stands in parentheses. */
const kotlinBranch = (value: string): string => (value.startsWith('{') ? `(${value})` : value)

/** The store whose member is written, and its own functions. */
let _memberFunctionsKotlin: { readonly owner: string; readonly names: ReadonlySet<string> } | undefined

/** The name of the function that `x` names, when it is one of the store whose member is written, by lexical scope as `isFunDeclRefKotlin` finds it. */
function memberFunctionKotlin(x: ExprIR): string | undefined {
  if (x.kind !== 'identifier' || _memberFunctionsKotlin?.names.has(x.name) !== true) return undefined
  const written = _moduleScopes?.find(x)
  const isOwn = written === undefined ? !_kotlinExprInferCtx.locals.has(x.name) : written.own === true

  return isOwn ? kotlinIdent(x.name) : undefined
}

/** What a call calls: a function by its bare name, where the same name as a value is `::name`. */
function emitKotlinCallee(callee: ExprIR, indent: number): string {
  // `label!(1)` calls `label`: the `!` says nothing about a declared function.
  const fn = callee.kind === 'unary' && callee.op === 'non-null' ? unparenExpr(callee.argument) : callee
  const own = memberFunctionKotlin(fn)
  if (own !== undefined) return own

  return isFunDeclRefKotlin(fn) ? kotlinModuleCallableRef(fn) : emitKotlinExpr(callee, indent)
}

/** Whether a value names a `fun`, directly or as a branch of `?:` / `??`. */
function refersToFunDecl(e: ExprIR): boolean {
  const u = unparenExpr(e)
  if (isFunDeclRefKotlin(u)) return true
  if (u.kind === 'ternary') return refersToFunDecl(u.then) || refersToFunDecl(u.otherwise)

  return u.kind === 'logical' && u.op === '??' && (refersToFunDecl(u.left) || refersToFunDecl(u.right))
}

/**
 * The file-scope alias declaration: a function by reference, a closure const by value, and a composable view helper
 * (which has no function reference) through a forwarding composable.
 */
function kotlinModuleAlias(name: string): string {
  const vh = _moduleViewHelpersKotlin.get(name)
  if (vh !== undefined) {
    const params = vh.params.map((p, i) => `a${i}: ${kotlinParamType(p.type, undefined, p.name)}`).join(', ')
    const args = vh.params.map((_, i) => `a${i}`).join(', ')

    return `@Composable\nprivate fun ${moduleAliasName(name)}(${params}) { ${kotlinIdent(name)}(${args}) }`
  }
  const target = _moduleClosureNames.has(name) ? kotlinIdent(name) : `::${kotlinIdent(name)}`

  return `private val ${moduleAliasName(name)} = ${target}`
}

/** File-scope helper name → return type (parity with the Swift path; Kotlin's
 * `derivedStateOf` mostly self-infers, but a helper call in a typed position
 * still benefits). */
let _helperReturns: Map<string, TypeIR> = new Map()
/** The file-scope helpers by name (what `EmitContext.helperLiteral` reads). */
let _helperDecls: Map<string, Extract<DeclIR, { kind: 'function' }>> = new Map()
/** File-scope `const`/`let` name → type (`InferenceCtx.moduleConsts`); rebuilt per file. */
let _moduleConstTypes: Map<string, TypeIR> = new Map()
let _helperParamTypesKotlin: Map<string, TypeIR[]> = new Map()
const _argExpectedTypesKotlin: WeakMap<object, TypeIR> = new WeakMap()
/**
 * Mirror of emit-swift's `_zeroArgFnNames` — see its doc comment. Kotlin is
 * the LOUD half of that bug: a bare zero-arg fn reference in a Text
 * interpolation is a hard `function invocation 'shout()' expected`, while the
 * same source only WARNS on swiftc. One shared source built on iOS and failed
 * to build on Android.
 */
let _zeroArgFnNames: Set<string> = new Set()
/** File-scope half of `_zeroArgFnNames`, re-seeded per component. */
let _zeroArgHelperNames: Set<string> = new Set()
/** Per-component: the how many parameters each function in scope takes (`handler-call.ts`). */
let _fnArities: Map<string, number> = new Map()
/** File-scope half of `_fnArities`. */
let _helperArities: Map<string, number> = new Map()
/**
 * C5.3: per-component map from router-decl name → its routes array.
 * Populated at the start of each `emitKotlinComponent` from the
 * `kind: 'router'` decls that carry routes. `emitKotlinRouterProvider`
 * reads this to emit the `NavHost { composable(...) }` block.
 *
 * Mirrors emit-swift.ts's `_routerRoutes`. Empty for routerless
 * components AND for C4-style scaffold routers (no `routes` config
 * in source) — both fall back to the existing bare-content emit.
 */
let _routerRoutes: Map<string, RoutePlan> = new Map()
/** #4060: router-decl name → its `tabs` (per-tab back stacks). Mirrors emit-swift. */
let _routerTabs: Map<string, RouterTabIR[]> = new Map()
/** The routers with global `beforeEach` guards, whose root pages the runtime judges (`rootRefused`). */
let _guardedRouters: Set<string> = new Set()

/**
 * #4060: set while emitting the content of a `<RouterProvider>` whose router
 * has `tabs`; `tab` is the `<Tab>` being emitted, so its `<RouterView />`
 * becomes that tab's `PyreonTabStack` + route dispatch. Mirrors emit-swift.
 */
let _activeRouterTabsKotlin: {
  routerName: string
  routerExpr: string
  routes: RoutePlan
  tabs: RouterTabIR[]
  tab: RouterTabIR | null
} | null = null

/**
 * Phase 3 (nested routes) — names of components used as LAYOUT parents. A
 * layout @Composable gains a `content: @Composable () -> Unit` param and its
 * `<RouterView />` becomes `content()`. Computed once per `emitKotlin` call.
 */
let _layoutComponentNames: Set<string> = new Set()
/** True while emitting a layout component's body, so its `<RouterView />`
 * emits `content()` (the child slot) instead of the scaffold `RouterView()`. */
let _emittingLayoutComponentKotlin = false

/**
 * M4.5: set by `emitKotlinAction` when it emits an `async () => { … }` handler
 * (which wraps its body in `pyreonAsyncScope.launch { … }`). Read back by
 * `emitKotlinComponent` AFTER the JSX is emitted to hoist a single
 * `val pyreonAsyncScope = rememberCoroutineScope()` at the composable top.
 */
let _hasAsyncHandler = false
/** A plugin asked for the composable's Android `Context` (`KotlinEmitContext.androidContext`); hoisted beside the async scope. */
let _needsAndroidContext = false
const PYREON_ANDROID_CONTEXT = 'pyreonContext'
const PYREON_ASYNC_SCOPE = 'pyreonAsyncScope'

/** Index declared structs by shape: the first of a shape names it (emit-swift's twin). */
function indexStructShapes(structs: readonly StructIR[]): void {
  for (const s of structs) {
    const key = structShapeKey(s.fields)
    if (!_structTypedKeyToName.has(key)) _structTypedKeyToName.set(key, s.name)
    const nameOnly = s.fields
      .map((f) => f.name)
      .sort()
      .join(',')
    if (!_structFieldsToName.has(nameOnly)) _structFieldsToName.set(nameOnly, s.name)
  }
}

/**
 * Render the prop types of `components`, in order, so each inline shape has its name; returns the classes each component
 * declares. Each is indexed under its TYPED shape, so an object literal of exactly that shape at a call site
 * (`<Card user={{ name: 'a' }} />`) resolves to `CardUser` whichever of caller and callee comes first. Only the typed
 * index: a name-only entry would let a literal of a different field TYPE claim the class.
 */
function namePropShapes(components: readonly ComponentIR[]): Map<string, KotlinCtx['synthesizedDataClasses']> {
  return new Map(
    components.map((c) => {
      const ctx: KotlinCtx = { synthesizedDataClasses: [], componentName: c.name }
      const slotNames = new Set(slotPropsOf(c).map((slot) => slot.name))
      for (const p of c.props) if (!slotNames.has(p.name)) kotlinType(p.type, ctx, p.name)
      for (const cls of ctx.synthesizedDataClasses) {
        const key = structShapeKey(cls.fields)
        if (!_structTypedKeyToName.has(key)) _structTypedKeyToName.set(key, cls.name)
      }

      return [c.name, ctx.synthesizedDataClasses]
    }),
  )
}

/** Run `name` with the shape names of another file (`scope`), or of this one. */
function namedIn(scope: ShapeScope | undefined, name: () => string): string {
  if (scope === undefined) return name()
  const [typed, byFields] = [_structTypedKeyToName, _structFieldsToName]
  _structTypedKeyToName = new Map()
  _structFieldsToName = new Map()
  try {
    indexStructShapes(scope.structs)
    namePropShapes(scope.components)

    return name()
  } finally {
    _structTypedKeyToName = typed
    _structFieldsToName = byFields
  }
}

/**
 * Emit-time warnings. Same shape + rationale as emit-swift's. See
 * `_pushKotlinEmitWarning` for the canonical use site (walled-tag
 * silent-drop diagnostics).
 */
let _emitWarnings: string[] = []

/** The file's helpers that can let an error escape (see throw-lowering.ts). */
let _kotlinThrowingFns: ReadonlySet<string> = new Set()
/** Whether the statement being emitted may throw without terminating the app — the Swift twin's `_swiftThrowCtx`. */
let _kotlinThrowCtx: 'none' | 'throws' | 'do' = 'none'
/** Callbacks of a rethrowing array method that keep the enclosing throw context, and the calls carrying them. */
const _kotlinRethrowingArrows = new Set<ExprIR>()
const _kotlinRethrowingCalls = new WeakSet<ExprIR>()
let _needsKotlinThrown = false

function withKotlinThrowCtx<T>(ctx: 'none' | 'throws' | 'do', fn: () => T): T {
  const prev = _kotlinThrowCtx
  _kotlinThrowCtx = ctx
  try {
    return fn()
  } finally {
    _kotlinThrowCtx = prev
  }
}

/**
 * Module-level `const X = <string|number|boolean literal>` bindings,
 * name → value (Kotlin mirror of emit-swift's `_constStringMap`). Lets
 * a static-attr reader resolve a const-ref attr (`<Image src={API_URL}>`,
 * `<WebView src={chartUrl}>`) to its literal at emit time. `let`
 * (mutable) and non-literal inits are excluded — they fall through to
 * the existing "needs static" emit path.
 */
let _constStringMapKotlin: Map<string, string | number | boolean> = new Map()
/** Module-level const name → its initializer IR (the chart-host literal adapters resolve a typed const through it). */
let _moduleConstExprsKotlin: Map<string, ExprIR> = new Map()
/** Per-COMPONENT const-string map — mirror of emit-swift's
 * `_componentConstMap`. Set per `emitKotlinComponent`; consulted by
 * `readStaticAttrKotlin` after the module-level map. */
let _componentConstMapKotlin: Map<string, string | number | boolean> = new Map()
/** Mirror of the Swift emitter's `_componentObjectConsts`. */
let _componentObjectConstsKotlin: Map<string, Set<string>> = new Map()
/** Immutable component value declarations available for nominal Flow literal lowering. */
let _componentValueConstExprsKotlin: Map<string, ExprIR> = new Map()

export function _peekKotlinEmitWarnings(): string[] {
  return _elementNames.inMessages(_emitWarnings)
}

export function _pushKotlinEmitWarning(msg: string): void {
  _emitWarnings.push(msg)
}

/** Convert integer arguments when a known signature requires fractional number storage. */
function kotlinTypedArgument(arg: ExprIR, expected: TypeIR | undefined, indent: number): string {
  // Through the parameter's type (mirror of the Swift twin): a string literal into an enum parameter is a case.
  const text = emitKotlinAgainst(expected, arg, indent)
  if (expected === undefined) return text
  // Typed as EMITTED: against a `List<Double>`, an array literal already spells its integer literals as Doubles
  // (`listOf(2.0)`), so it needs no `.map { it.toDouble() }`.
  const emitted =
    arg.kind === 'array' && expected.kind === 'array'
      ? { ...arg, elements: arg.elements.map((el) => asFloatLiteral(el, expected.element)) }
      : arg
  const actual = inferType(emitted, _kotlinExprInferCtx)
  if (
    expected.kind === 'number' &&
    expected.float === true &&
    actual.kind === 'number' &&
    actual.float !== true
  )
    return `(${text}).toDouble()`
  if (
    expected.kind === 'array' &&
    expected.element.kind === 'number' &&
    expected.element.float === true &&
    actual.kind === 'array' &&
    actual.element.kind === 'number' &&
    actual.element.float !== true
  )
    return `(${text}).map { it.toDouble() }`
  // An enum into a `string` parameter is its raw value (enum-string.ts).
  return kotlinAtStringPosition(expected, arg, text)
}

export function emitKotlin(
  components: ComponentIR[],
  enums: EnumIR[] = [],
  structs: StructIR[] = [],
  moduleDecls: ModuleDeclIR[] = [],
  moduleItems: ExtModuleItem[] = [],
  // fonts: Android resolves at runtime via pyreonFont(res/font), so
  // the map is accepted for signature symmetry but unused here.
  _fonts: Record<string, string> = {},
  helperFns: Extract<DeclIR, { kind: 'function' }>[] = [],
  crossFile: CrossFileFacts | undefined = undefined,
): { code: string; warnings: string[] } {
  resetKotlinEmitState()
  const typedHelpers = [...helperFns, ...(crossFile?.helperFns ?? [])]
  _exportedNames = new Set(crossFile?.exported ?? [])
  _kotlinModuleAliases = new Set()
  _emitWarnings = []
  _kotlinLayout.reset()
  _elementNames.reset()
  // Module-scope signals / computeds are the file's shared state (module-state.ts).
  const moduleState = moduleStateDecls(moduleDecls)
  moduleDecls = moduleDecls.filter((md) => !isModuleState(md))
  _moduleStateNamesKt = new Set(moduleState.map((d) => (d as { name: string }).name))
  _moduleStateShadowKt = new Set()
  _moduleStateAllKt = moduleState
  _hiddenNamesKt = hiddenNames({
    components,
    helperFns,
    moduleItems,
    moduleDecls: [...moduleState, ...moduleDecls, ...(crossFile?.moduleDecls ?? [])],
  })
  _effectFileKt = { stateOwner: moduleStateClassName(), state: moduleState, functions: helperFns, items: moduleItems, imported: crossFile?.homes ?? new Map() }
  // Per-FILE hook-binding-name sets. They are populated by the pre-pass
  // below (which walks EVERY component at once), so they are file-scoped,
  // not component-scoped — and nothing reset them. Two consequences: the
  // sets grew unbounded across a build (Class C), and a binding name from
  // one file stayed visible while the next was emitted. `_signalNames`
  // resets per component and happens to take precedence in the shapes
  // tested, which is why no wrong emit has been observed — but relying on
  // that is relying on an accident.
  _serviceBindingsKotlin = new Map()
  // Kotlin exceptions are unchecked, so no signature changes — the set only names the calls that can fail where
  // nothing catches them (the warning the Swift twin also gives). See throw-lowering.ts.
  _kotlinThrowingFns = computeThrowingFunctions(
    [...typedHelpers, ...components.flatMap((c) => c.decls)].filter(
      (d): d is Extract<DeclIR, { kind: 'function' }> => d.kind === 'function' && d.async !== true,
    ),
  )
  _kotlinThrowCtx = 'none'
  _needsKotlinThrown = false
  // File-scope pure-logic helper names — seeded into every component's
  // per-component `_functionNames` reset so a `dbl(21)` call resolves as a
  // free-function call in ANY component.
  _helperFnNames = new Set(typedHelpers.map((h) => h.name))
  _helperReturns = new Map(typedHelpers.map((h) => [h.name, h.returnType]))
  _helperDecls = new Map(typedHelpers.map((h) => [h.name, h]))
  _helperParamTypesKotlin = new Map(typedHelpers.map((h) => [h.name, h.params.map((p) => p.type)]))
  _zeroArgHelperNames = new Set(typedHelpers.filter((h) => h.params.length === 0).map((h) => h.name))
  _helperArities = functionArities(typedHelpers)
  _constStringMapKotlin = new Map()
  _enumTypingKotlin = enumTyping(enums, moduleDecls)
  // Declared structs for per-component inference (typed object-array
  // element fields — `todos().map(t => t.id)` resolves `t.id` to Int).
  _kotlinStructDefs = structs
  // File-scope inference baseline. Both contexts are otherwise only assigned
  // PER COMPONENT, so a file of pure top-level helpers — which is exactly what
  // a generated engine is — emitted every expression against an EMPTY one: no
  // structs, so a member read typed as `unknown` and every inference-driven
  // lowering (enum switch, Int×Double coercion, optional handling) silently
  // skipped inside helper bodies. Seeded with the file's structs AND the
  // helper return types, so a local bound from a helper call types too.
  // Overwritten per component, so a component-bearing file is unaffected.
  // File-scope bindings, typed once: a component (or helper) reading
  // `NAMES.indexOf(…)` over a top-level `const NAMES = […]` types its receiver.
  // A const a sibling exports types this file's reads of it exactly as a same-file one does.
  _moduleConstTypes = buildModuleConstTypes([...moduleDecls, ...(crossFile?.moduleDecls ?? [])], structs, _helperReturns)
  _kotlinExprInferCtx = buildInferenceCtx(
    moduleState,
    structs,
    [],
    undefined,
    _helperReturns,
    _moduleConstTypes,
    moduleItems,
    undefined,
    _enumTypingKotlin,
  )
  for (const md of moduleDecls) if (md.mutable) _kotlinVarNames.add(md.name)
  for (const md of moduleDecls) {
    if (md.mutable) continue // `var` (TS `let`) is mutable — unsafe to inline
    if (md.initial.kind !== 'literal') continue // only direct literals
    const v = md.initial.value
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      _constStringMapKotlin.set(md.name, v)
    }
  }
  _moduleConstExprsKotlin = new Map()
  // Per module: a declaration from a previous file must not make this file's `x.dispatch(...)` lower.
  _pluginScope = createPluginScope(undefined, moduleItems)
  _moduleScope = _pluginScope
  for (const md of moduleDecls) {
    if (!md.mutable) _moduleConstExprsKotlin.set(md.name, md.initial)
  }
  _enumNames = new Set(enums.map((e) => e.name))
  _enumCasesKotlin = new Map(enums.map((e) => [e.name, new Set(e.cases)]))
  // Build the struct-fields key map — mirror of emit-swift's logic.
  _structFieldsToName = new Map()
  _structTypedKeyToName = new Map()
  _declaredStructs = structs
  _synthExprStructs = []
  _synthExprStructKeys = new Map()
  _synthStateClassesKotlin = new Map()
  indexStructShapes(structs)
  // Build the user-component name set — mirror of emit-swift's logic.
  _componentNames = new Set(components.map((c) => c.name))
  _jsxFnNames = collectJsxFnNames(components, [], moduleDecls)
  // A same-file component of the same name shadows an imported one (TS would reject the clash anyway).
  const importedComponents = (crossFile?.components ?? []).filter((c) => !_componentNames.has(c.name))
  _importedComponentNames = new Set(importedComponents.map((c) => c.name))
  _componentPropsMapKotlin = new Map([...importedComponents, ...components].map((c) => [c.name, c.props]))
  _componentSlotsMapKotlin = new Map([...importedComponents, ...components].map((c) => [c.name, slotPropsOf(c)]))
  // A view helper a sibling exports is called here exactly like a same-file one (it is declared there).
  _moduleViewHelpersKotlin = moduleViewHelpers([...moduleDecls, ...(crossFile?.moduleDecls ?? [])])
  _moduleClosureNames = new Set(
    [...moduleDecls, ...(crossFile?.moduleDecls ?? [])]
      .filter((md) => md.reactive === undefined && !_moduleViewHelpersKotlin.has(md.name) && isClosureInit(md.initial))
      .map((md) => md.name),
  )
  _moduleFunctionTypes = moduleFunctionTypes(typedHelpers, [...moduleDecls, ...(crossFile?.moduleDecls ?? [])], _moduleClosureNames)
  _scrollFrames = []
  // A component imported from a sibling is judged by its real frames, exactly like a same-file one (#4970).
  const scrollComponents = [...importedComponents, ...components]
  _slotScrollFrames = collectSlotScrollFrames(scrollComponents)
  _scrollRenderers = collectScrollRenderers(scrollComponents, _moduleViewHelpersKotlin, _slotScrollFrames)
  // Module scope (free helper bodies, plugin module items) sees the file's
  // helper functions as CALLABLE, exactly as a component body does: without
  // this, a zero-argument helper called from another helper (`String(k())`)
  // fell through to the signal-read branch and emitted the bare reference
  // `k` — a swiftc and kotlinc error with no warning.
  _functionNames = moduleFunctionNamesKotlin()
  _scopeModuleFunctions = new Set()
  _moduleScopes = resolveModuleScopes(
    { decls: [...helperFns, ...moduleState], values: moduleDecls.map((md) => md.initial), items: moduleItems },
    _functionNames,
  )
  _viewHelpersKotlin = new Map(_moduleViewHelpersKotlin)
  // Per-file library preparations (`CompilerPlugin.prepareEmit`): a plugin records what it learns about the
  // file's components and may add components of its own, emitted after the file's.
  const preparedComponents: ComponentIR[] = []
  for (const { prepare } of emitPreparations()) {
    const result = prepare(
      { components, moduleConst: (name) => _moduleConstExprsKotlin.get(name) },
      kotlinEmitContext(0),
    )
    if (result?.components !== undefined) preparedComponents.push(...result.components)
  }
  for (const prepared of preparedComponents) {
    _componentNames.add(prepared.name)
    _componentPropsMapKotlin.set(prepared.name, prepared.props)
  }
  // Phase 3 — pre-pass: which components are layout parents (nested routes)?
  _layoutComponentNames = new Set([...layoutNames(components), ...(crossFile?.layouts ?? [])])
  // Render every component's prop types before any component is emitted (see `_componentPropClassesKotlin`). An imported
  // component's inline prop shapes take the names ITS file declares them under (`CardUser`), first, so a literal passed
  // here constructs the sibling's class; nothing is declared for them here (#4969).
  namePropShapes(importedComponents)
  _componentPropClassesKotlin = namePropShapes(components)
  _componentParamsInfoKotlin = new Map()
  for (const c of [...importedComponents, ...components]) {
    const info = declaredParams(c, structs, (type) =>
      namedIn(crossFile?.shapeScopes.get(c.name), () => (type.kind === 'object' ? knownKotlinShape(type) : undefined) ?? synthesizeDataClassName(c.name, 'params')),
    )
    if (info !== undefined) _componentParamsInfoKotlin.set(c.name, info)
  }
  const parts: string[] = []
  // The TS-compat prelude. It is file-private, so a file that reads `xs.length` on a list needs its own copy: a file
  // of top-level functions only used to have none, and its `xs.length` did not compile (#5077). Emitted for every
  // file with a component or a struct, as before, and for any other file whose emitted code reads `.length`
  // (decided once the rest of the file is emitted, below).
  const preludeAt = parts.length
  const alwaysPrelude = components.length > 0 || structs.length > 0
  // Gap 4 v1: store-hook → store id map for use-site chain rewriting.
  // Gap 3 PR-3.2 — reset Suspense-wrapper flag per transform run.
  // Gap 3 PR-3.3 — reset ErrorBoundary-wrapper flag per transform.
  // Gap 3 PR-3.4 — reset KeepAlive-wrapper flag.
  _needsKotlinKeepAliveWrapper = false
  for (const e of enums) if (!e.external) parts.push(emitKotlinEnum(e))
  for (const s of structs) if (!s.external) parts.push(emitKotlinStruct(s))
  _signalNames = new Set(_moduleStateNamesKt)
  if (moduleState.length > 0) parts.push(emitKotlinModuleState(moduleState))
  for (const md of moduleDecls) parts.push(emitJudged(md, () => emitKotlinModuleDecl(md)))
  // File-scope items declared before free helper functions.
  for (const item of itemsInSlot(moduleItems, 'bindings'))
    parts.push(...lowerPluginItem(item, 'kotlin', () => kotlinEmitContext(0)))
  // Free helper functions are emitted between the two module-item groups.
  for (const h of helperFns) {
    const helperCtx: KotlinCtx = {
      synthesizedDataClasses: [],
      componentName: 'PyreonHelpers',
    }
    // A synthesized guard is named by its number in THIS file, so it stays private to it: another file may have its own.
    parts.push(`${h.name.startsWith('__pyreonGuard') ? 'private ' : ''}${emitKotlinFunction(h, helperCtx)}`)
    for (const synth of helperCtx.synthesizedDataClasses) {
      parts.push(emitKotlinStruct({ name: synth.name, fields: synth.fields }))
    }
  }
  // Gap 4 v2 follow-up: emit per-model singleton object.
  // Plugin module items that emit right after the models (`ModuleItemEmitter.after: 'models'`).
  for (const item of itemsInSlot(moduleItems, 'models'))
    parts.push(...lowerPluginItem(item, 'kotlin', () => kotlinEmitContext(0)))
  // Plugin module items that emit where the feature declarations used to (`ModuleItemEmitter.after: 'declarations'`).
  for (const item of itemsInSlot(moduleItems, 'declarations'))
    parts.push(...lowerPluginItem(item, 'kotlin', () => kotlinEmitContext(0)))
  // Plugin module items (`CompilerPlugin.items`): schemas and the like.
  // `PyreonSchemaError` and `PyreonParseResult` — what every schema throws
  // and returns — live in the runtime (`PyreonSchema.kt`), NOT in this file.
  // Emitted per file they collided: two schema-bearing files in one Gradle
  // source set are one package, and each declared the same sealed class.
  // `PyreonUrlState*` (router-kotlin) and `LocalPyreonPermissions`
  // (permissions' co-located runtime) are NOT emitted here. Emitted per file
  // the url-state classes collided (`Redeclaration` — one Gradle source set is
  // one package), and the permissions local, being `private`, was a DIFFERENT
  // local in every file: a provider in the app root and a reader on another
  // page never met, so the reader silently denied everything.
  _moduleItems = moduleItems
  for (const item of itemsInSlot(moduleItems, 'data'))
    parts.push(...lowerPluginItem(item, 'kotlin', () => kotlinEmitContext(0)))
  // Emit components — populates _needsKotlin{Suspense,ErrorBoundary,KeepAlive}Wrapper
  // if any of those elements is encountered.
  const componentParts: string[] = []
  for (const c of [...components, ...preparedComponents])
    componentParts.push(componentInReach(c, 'kotlin', emitKotlinComponent))
  // consulted AFTER helper + component emission — the flag is set during it
  if (_needsKotlinThrown) parts.push(KOTLIN_THROWN_PREAMBLE)
  // Emit synthesized anonymous-object data classes (collected during
  // component emit) at module scope — Kotlin allows top-level forward refs.
  for (const s of _synthExprStructs) parts.push(emitKotlinStruct(s))
  // Gap 3 PR-3.2/3.3/3.4 — prepend wrapper composables if needed.
  if (_needsKotlinKeepAliveWrapper) parts.push(KOTLIN_KEEP_ALIVE_WRAPPER)
  for (const cp of componentParts) parts.push(cp)
  // A module function a function prop hides inside a component is called there through its file-scope alias.
  for (const name of _kotlinModuleAliases) parts.push(kotlinModuleAlias(name))
  if (alwaysPrelude || parts.some((part) => /\.length\b/.test(part))) parts.splice(preludeAt, 0, KOTLIN_TS_COMPAT_PRELUDE)
  _kotlinModuleAliases = new Set()
  _enumNames = new Set()
  _enumCasesKotlin = new Map()
  _structFieldsToName = new Map()
  _synthExprStructs = []
  _synthExprStructKeys = new Map()
  _synthStateClassesKotlin = new Map()
  _componentNames = new Set()
  _importedComponentNames = new Set()
  _exportedNames = new Set()
  _componentSlotsMapKotlin = new Map()
  _activeSlotsKotlin = new Map()
  _moduleViewHelpersKotlin = new Map()
  _moduleClosureNames = new Set()
  _scrollRenderers = new Map()
  _slotScrollFrames = new Map()
  _scrollFrames = []
  _viewHelpersKotlin = new Map()
  _jsxFnNames = new Set()
  _componentParamsInfoKotlin = new Map()
  _componentPropClassesKotlin = new Map()
  _layoutComponentNames = new Set()
  _serviceBindingsKotlin = new Map()
  _needsKotlinKeepAliveWrapper = false
  const warnings = _elementNames.inMessages(_emitWarnings)
  _emitWarnings = []

  return { code: parts.join('\n\n'), warnings }
}

/**
 * Per-emit-run: component name → typed-`params`-prop info for router
 * dispatcher construction. See the pre-pass in `emitKotlin` + the
 * mirror declaration in emit-swift.ts for the full contract.
 */
let _componentParamsInfoKotlin: Map<string, DeclaredParams> = new Map()

/** Map of model instance name → modelId for Kotlin use-site rewriting. */
/** `useToggle`/`useCounter` bindings — their members rewrite at use sites. */
/**
 * Per-component: binding name → service descriptor for every `service`
 * declaration (services.ts). Drives the read-site rewrites: `accessorReads`
 * (web accessor call → property), `callRead`, and `kotlinState` (a Compose
 * `MutableState` member reads `.value`). Rebuilt at the start of each
 * component, so a binding in one component can't rewrite another's values.
 */
let _serviceBindingsKotlin: Map<string, ServiceDescriptor> = new Map()
/** Mirror of the Swift flag — set while emitting a model view/action body. */
let _activeMemberReceiverKotlin: string | undefined

/**
 * Emit a Kotlin `enum class X(val rawValue: String) { a("a"), textPlain("text/plain"); … }` (#4972 review).
 *
 * A Kotlin entry has no raw value of its own, so the original string is declared as one, the twin of Swift's
 * `enum X: String`. Everything that reads the value as a string reads `rawValue` (enum-string.ts), and `toString()`
 * returns it, so string interpolation prints the original string too. The entry NAME is only a name
 * (`enumCaseNames`: a plain identifier, unique within the union): before, a value that is not an identifier was the
 * backticked string itself, which Kotlin cannot spell for `. / : ; < > [ ] \` (they were mangled to `_`, and `.name`
 * then read `text_plain`), not at all for `''`, and alike for `'a.b' | 'a_b'`. Where a name differs from its value
 * the entry carries `@SerialName(value)` (and the class `@Serializable`, which kotlinx requires for it), so JSON and
 * storage still carry the original string.
 */
function emitKotlinEnum(e: EnumIR): string {
  const names = enumCaseNames(e.cases, 'kotlin')
  const renamed = (v: string): boolean => names.get(v)!.replace(/`/g, '') !== v
  // Data written by an app built before the entries declared their raw value carries the entry NAME Kotlin gave a
  // value it could not backtick (`text/plain` was the entry `text_plain`): still read it, as an alternative name, so
  // stored values survive the upgrade (`useStorage` resets an undecodable value to its default). Only when that name
  // is no value of the union and no other entry's alternative: kotlinx rejects a name claimed twice.
  const legacy = new Map<string, string>()
  const claimed = new Set(e.cases)
  for (const v of e.cases) {
    const old = kotlinLegacyEntryName(v)
    if (old === v || claimed.has(old)) continue
    legacy.set(v, old)
    claimed.add(old)
  }
  const entries = e.cases
    .map((v) => {
      const serial = renamed(v) ? `@SerialName(${kotlinStr(v)}) ` : ''
      const alt = legacy.has(v) ? `@JsonNames(${kotlinStr(legacy.get(v)!)}) ` : ''

      return `${serial}${alt}${kotlinEnumEntryDeclaration(names.get(v)!)}(${kotlinStr(v)})`
    })
    .join(', ')
  const head = e.cases.some(renamed) ? `${legacy.size > 0 ? '@OptIn(ExperimentalSerializationApi::class)\n' : ''}@Serializable\n` : ''

  return `${head}enum class ${e.name}(val rawValue: String) { ${entries}; override fun toString(): String = this.rawValue }`
}

/** The entry name of `value` in the union `enumName` (`enumCaseNames`: unique within the union); the value alone otherwise. */
function kotlinEntryName(enumName: string | undefined, value: string): string {
  const cases = enumName === undefined ? undefined : _enumCasesKotlin.get(enumName)
  return enumCaseNames(cases?.has(value) === true ? [...cases] : [value], 'kotlin').get(value)!
}

/**
 * Emit a Kotlin `@Serializable data class X(var a: T, var b: U)` from
 * a StructIR. `var` (not `val`) keeps fields mutable, mirroring the
 * Swift `struct` emit. Data classes get `.copy(...)` for free —
 * already used by G4's partial-update emit for the same struct.
 *
 * **kotlinx-serialization `@Serializable` annotation** is always
 * emitted — the Kotlin parallel to Swift's Codable conformance.
 * Requires the consumer's Compose project to include the
 * `kotlinx-serialization` plugin + runtime dep. Foundational for:
 *   - Compose `Saver` glue (next Phase 2 PR) — `rememberSaveable`
 *     persistence of `List<Todo>` and other complex types
 *   - DataStore / SharedPreferences serialization
 *   - Cross-platform binding-package compatibility
 *
 * The annotation requires `import kotlinx.serialization.Serializable`
 * at the file top, which this emit doesn't currently produce — Kotlin
 * emit leaves imports to the consumer's project configuration (same
 * convention as the Compose imports). Phase 2 may add an automatic
 * import-emission step if real-app shape surfaces drift.
 */
/**
 * Twin of emit-swift's orderFieldsByStruct. Kotlin named arguments accept any
 * order, so nothing here is load-bearing for kotlinc — the two backends must
 * simply not disagree about emitted bytes for the same source.
 */
function orderFieldsByStructK(
  fields: { name: string; value: ExprIR }[],
  structName: string,
): { name: string; value: ExprIR }[] {
  const struct =
    _declaredStructs.find((st) => st.name === structName) ??
    _synthExprStructs.find((st) => st.name === structName)
  if (struct === undefined) return fields
  const pos = new Map<string, number>()
  struct.fields.forEach((f, i) => pos.set(f.name, i))

  return [...fields].sort((a, b) => {
    const pa = pos.get(a.name)
    const pb = pos.get(b.name)
    if (pa === undefined && pb === undefined) return 0
    if (pa === undefined) return 1
    if (pb === undefined) return -1

    return pa - pb
  })
}

function emitKotlinStruct(s: StructIR): string {
  // Optional field (`label?: string` → union-with-undefined) gets an
  // explicit `= null` default so a literal that skips the field compiles
  // (`P(qty = 3)`) — and kotlinx.serialization decodes a missing JSON key
  // to the default for defaulted properties. Mirrors emit-swift's
  // `var label: String? = nil`.
  const serializable = !s.fields.some((f) => typeContainsFunction(f.type, _declaredStructs))
  // Two properties with one JVM getter (`a` / `A` → `getA`) cannot both be declared: name the keys (twin of the
  // Swift struct's redeclaration warning) rather than leave kotlinc's "platform declaration clash".
  for (const group of memberCollisions(s.fields.map((f) => f.name), kotlinGetterKey)) {
    const w =
      `struct \`${s.name}\`: the keys ${group.map((k) => JSON.stringify(k)).join(' and ')} are all the Kotlin property ` +
      `getter \`${kotlinGetterKey(group[0] as string)}()\`, so the generated Kotlin does NOT compile (platform declaration ` +
      `clash). Rename one of the keys in the source type (for a generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  // Kotlin reserves every all-underscore name (twin of the Swift struct's `_` warning).
  for (const f of s.fields.filter((field) => /^_+$/.test(field.name))) {
    const w =
      `struct \`${s.name}\`: the key ${JSON.stringify(f.name)} is a name Kotlin reserves, so the generated Kotlin does NOT ` +
      `compile. Rename the key in the source type (for a generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  // kotlinx-serialization gives a `@Serializable` class a `companion object` (the nested class `Companion`, holding
  // `serializer()`); a property of that name conflicts with it on the real build. The kotlinc stubs run no plugin, so
  // only this warning says so.
  if (serializable && s.fields.some((f) => f.name === 'Companion')) {
    const w =
      `struct \`${s.name}\`: the key "Companion" is the name of the companion object kotlinx-serialization generates for a ` +
      `@Serializable class, so the generated Kotlin does NOT compile on the real build (conflicting declarations). ` +
      `Rename the key in the source type (for a generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  const params = s.fields
    .map((f) => {
      const suffix = typeIsOptional(f.type) ? ' = null' : ''
      // A rewritten name (the empty key, an unquotable one) keeps its JSON key.
      const key = serializable ? kotlinSerialName(f.name) : undefined
      const serialName = key === undefined ? '' : `@SerialName(${kotlinStr(key)}) `

      return `${serialName}${kotlinDateField(s.name, f, serializable)}var ${kotlinMember(f.name)}: ${kotlinType(f.type, undefined, f.name)}${suffix}`
    })
    .join(', ')
  // A FUNCTION-typed property can't be @Serializable — the kotlinx
  // serialization plugin hard-errors on the REAL Compose build
  // ("Serializer has not been found for type '() -> Unit'"); the kotlinc
  // validate stubs MASK it (no plugin runs there), so this was a
  // device-gate-only failure. Emit the plain data class instead.
  // Function-free structs keep @Serializable byte-identically.
  const ser = serializable ? '@Serializable\n' : ''

  return `${ser}data class ${kotlinIdent(s.name)}(${params})`
}

/**
 * The kotlinx serializer annotation of a `Date` property, which reads and writes the web's ISO string (date-json.ts;
 * its value is still the `Double`), or `''`. A date with no codec is warned about.
 */
function kotlinDateField(struct: string, f: { name: string; type: TypeIR }, serializable: boolean): string {
  if (!serializable) return ''
  const warning = dateFieldWarning(struct, f.name, f.type)
  if (warning !== undefined && !_emitWarnings.includes(warning)) _emitWarnings.push(warning)

  return kotlinDateSerializer(f.type)
}

/**
 * Emit a module-level mutable / immutable binding at file scope.
 * Mirror of emit-swift's `emitSwiftModuleDecl` — same TS-mutability
 * preservation, different syntax.
 *
 *   source: let nextId = 1     →  private var nextId: Int = 1
 *   source: const APP = '1.0'  →  private val APP: String = "1.0"
 */
function emitKotlinModuleDecl(md: ModuleDeclIR): string {
  // An EXPORTED binding is `internal`: the app's files compile into one Kotlin package, and a file that imports it
  // must reach it (#4968). Anything else stays file-private, as the TS module keeps it.
  const visibility = _exportedNames.has(md.name) ? 'internal ' : 'private '
  // A file-scope `const renderRow = (r: Row) => <…/>` is a composable, not a
  // lambda value — a plain lambda cannot call `Text`, and a composable
  // function REFERENCE is not supported by the Compose compiler.
  const vh = viewHelperFromModuleDecl(md)
  if (vh !== null) return emitKotlinViewHelper(vh, visibility, 0)
  const kw = md.mutable ? 'var' : 'val'
  const initial = emitKotlinAgainst(md.type, md.initial, 0)
  if (md.type.kind === 'unknown') {
    return `${visibility}${kw} ${kotlinIdent(md.name)} = ${initial}`
  }

  return `${visibility}${kw} ${kotlinIdent(md.name)}: ${kotlinType(md.type)} = ${initial}`
}

/** The component being emitted's `KotlinCtx` — what `EmitContext.statements` emits statements against. */
let _activeKotlinCtx: KotlinCtx | undefined
/**
 * The ctx of the component being emitted, set for exactly its emit (unlike `_activeKotlinCtx`, which a member scope
 * swaps and nothing clears): where an inline object type at a position that passes no ctx synthesizes its class.
 */
let _componentSynthKotlin: KotlinCtx | undefined
/** Set while a caller asked for a type's spelling WITHOUT synthesis (`typeText(t, { synthesize: false })`). */
let _typeSynthesisSuppressedKotlin = false

function withoutTypeSynthesisKotlin<T>(run: () => T): T {
  const outer = _typeSynthesisSuppressedKotlin
  _typeSynthesisSuppressedKotlin = true
  try {
    return run()
  } finally {
    _typeSynthesisSuppressedKotlin = outer
  }
}

/** The warning for an inline object type with no data class to become (shared wording with emit-swift). */
function inlineObjectTypeWarningKotlin(t: Extract<TypeIR, { kind: 'object' }>): string {
  return (
    `an inline object type \`{ ${t.fields.map((f) => f.name).join('; ')} }\` is used where no struct can be synthesized ` +
    `for it (outside a component), so it has no native type. Declare it as a named \`interface\` or \`type\` and use the name.`
  )
}

interface KotlinCtx {
  /** Anonymous object types synthesized as named data classes. */
  synthesizedDataClasses: { name: string; fields: { name: string; type: TypeIR }[] }[]
  /** Component name, used to derive synthesized data class names. */
  componentName: string
  /**
   * K2: when emitting a multi-statement body inside a Kotlin lambda
   * passed to a higher-order call (`derivedStateOf { … }`,
   * `remember { … }`, etc.), bare `return` is prohibited — it would
   * try to return from the enclosing function, not the lambda. Kotlin's
   * labeled-return syntax `return@<label> X` solves it; the label is
   * conventionally the receiver function's name.
   *
   * When non-null, `emitKotlinStatement`'s `return` case emits
   * `return@<label> expr` instead of `return expr`. Propagates
   * through nested `if`/`else` blocks via the ctx pass-through.
   */
  lambdaLabel?: string
  /**
   * Type-inference context for the active component (signals / computeds /
   * fetches / locals / stores). Used by `emitKotlinFunction` to INFER a
   * block-body helper's return type when the TS source didn't declare one:
   * Kotlin does NOT infer return types for block bodies, so a value-
   * returning `fun f() { … return x }` emitted without a `: T` clause is a
   * kotlinc error (`Unit` expected). Concise `= expr` bodies still infer
   * natively and are left un-annotated.
   */
  inferCtx?: InferenceCtx
}

// Module-scoped state for the active component's props-param-name —
// same pattern as emit-swift.ts. Set at the start of each component
// emit so the `member` case can rewrite `props.title` → `title`.
// Reset to undefined after each component.
let _activePropsParamName: string | undefined
/** The component's plain `value` bindings — recomputed on every composition, not snapshot state. */
let _componentValueNamesK: ReadonlySet<string> = new Set()

// Module-scoped store definitions for the active module emit — mirrors
// emit-swift's `_storeDefs`. Feeds `buildInferenceCtx` so a block-body
// helper returning a `useX().store.field()` read can have its return type
// inferred. Set once at the top of the emit entrypoint.
// Declared module structs — mirrors emit-swift's `_structDefs`. Feeds
// `buildInferenceCtx` so member access on a typed object-array element
// (`t.id` where `t: Todo`) resolves the field type instead of degrading
// to `Any`. Set once at the top of the emit entrypoint.
let _kotlinStructDefs: StructIR[] = []

/**
 * Compose `Key` constant for a parsed hotkey base key.
 *
 * `null` for a key Compose does not name, so the caller warns instead of
 * emitting an identifier that will not resolve.
 */

function emitKotlinComponent(c: ComponentIR): string {
  // A fresh plugin scope per component; the outer one is restored at the end (and a file start installs a new module scope).
  const outerPluginScope = _pluginScope
  _pluginScope = createPluginScope(c.decls, _moduleItems)
  // Local binding names may repeat in unrelated components. Seed the kind,
  // bounds and reset value together, and release them with this component.
  _activeComponentName = c.name
  _componentScope = componentScope(c, pluginDeclIsSnapshot)
  // Component-scope const literals → static-attr resolution (mirror of Swift).
  _componentConstMapKotlin = buildComponentConstMap(c.decls)
  _componentObjectConstsKotlin = buildObjectConstFields(c.decls)
  for (const n of collectJsxFnNames([], c.decls)) _jsxFnNames.add(n)
  const mutatedValueNames = new Set<string>()
  const visitMutation = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const value of node) visitMutation(value)
      return
    }
    const value = node as { kind?: string; argument?: unknown; target?: unknown }
    const candidate =
      value.kind === 'update' ? value.argument : value.kind === 'assign' ? value.target : undefined
    if (
      candidate &&
      typeof candidate === 'object' &&
      (candidate as { kind?: string }).kind === 'identifier'
    )
      mutatedValueNames.add((candidate as { name: string }).name)
    for (const child of Object.values(value as Record<string, unknown>)) visitMutation(child)
  }
  for (const decl of c.decls) {
    if (decl.kind === 'function') visitMutation(decl.body)
    else if (decl.kind === 'computed') visitMutation(decl)
  }
  _componentValueConstExprsKotlin = new Map(
    c.decls.flatMap((decl) =>
      decl.kind === 'value' && !mutatedValueNames.has(decl.name)
        ? [[decl.name, decl.expr] as const]
        : [],
    ),
  )
  _activePropsParamName = c.propsParamName
  _componentValueNamesK = new Set(c.decls.flatMap((d) => (d.kind === 'value' ? [d.name] : [])))
  // Build the per-component signal-name → enum-type-name map for use
  // at `.set()` call sites — mirrors Swift emit. Note: the type field
  // is read BEFORE emitKotlinDecl runs so the decl emit can see the
  // enum context.
  _signalEnumTypes = new Map()
  // Module state the component does not shadow reads like a signal (module-state.ts).
  _signalNames = new Set([..._moduleStateNamesKt].filter((n) => !shadowingNames(c.decls, c.props).has(n)))
  // Seed with file-scope helper names so a `dbl(21)` call in this component
  // resolves as a free function.
  // File-scope view helpers are CALLED (`row()`), never read like a signal.
  // Which of them a call reaches is decided per reference, by lexical scope (`isFunctionInScope`).
  _functionNames = moduleFunctionNamesKotlin()
  _scopeModuleFunctions = new Set(_functionNames)
  _componentScopes = resolveComponentScopes(c, _scopeModuleFunctions, pluginDeclIsCallable)
  _activeFunctionProps = new Map(
    c.propsParamName === undefined
      ? []
      : c.props.flatMap((p) => (p.type.kind === 'function' ? [[nativeNames(p.name), p.type.params.length] as const] : [])),
  )
  _componentFunNamesK = new Set(c.decls.flatMap((d) => (d.kind === 'function' ? [d.name] : [])))
  _zeroArgFnNames = new Set(_zeroArgHelperNames)
  _fnArities = componentArities(c, _helperArities)
  _serviceBindingsKotlin = bindServices(c.decls)
  _asyncDeclsKotlin = []
  // M4.5: fresh per component — set by emitKotlinAction if an async handler emits.
  _hasAsyncHandler = false
  _needsAndroidContext = false
  // C5.3: reset router-routes map (mirrors Swift emit's same state).
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  // Phase 2 follow-up — track function-typed props so handler emit
  // calls them inside closures. Mirrors emit-swift.ts.
  for (const p of c.props) {
    if (typeIsFunctionOrOptionalFunction(p.type)) _functionNames.add(p.name)
  }
  // Render props / view slots + view helpers in scope — see emit-swift.
  _activeSlotsKotlin = new Map(slotPropsOf(c).map((sl) => [sl.name, sl]))
  _viewHelpersKotlin = new Map(_moduleViewHelpersKotlin)
  for (const d of c.decls) {
    const vh = viewHelperFromDecl(d)
    if (vh !== null) _viewHelpersKotlin.set(vh.name, vh)
  }
  for (const d of c.decls) {
    if (d.kind === 'signal' && d.type.kind === 'typeRef' && _enumNames.has(d.type.name)) {
      _signalEnumTypes.set(d.name, d.type.name)
    }
    // signal + computed both map to Kotlin `var`/`val`/`derivedStateOf`
    // properties read without parens — same disambiguation as Swift.
    if (d.kind === 'signal' || d.kind === 'computed') _signalNames.add(d.name)
    if (d.kind === 'function') {
      _functionNames.add(d.name)
      if (d.params.length === 0) _zeroArgFnNames.add(d.name)
    }
    // C4: `const router = createRouter(...)` is a remembered router
    // instance — name reads bare (no parens) like a signal. Add to
    // `_signalNames` so JSX `<RouterProvider router={router}>` emits
    // the property reference correctly.
    // C5.3: also stash the routes list (if parsed) so RouterProvider
    // emit can produce a NavHost { composable(...) } block.
    if (d.kind === 'router') {
      _signalNames.add(d.name)
      if (d.routes !== undefined) {
        const plan = planRoutes(d.routes, d.beforeEach !== undefined)
        _routerRoutes.set(d.name, plan)
        _emitWarnings.push(...plan.leftOut)
      }
      if (d.tabs !== undefined) _routerTabs.set(d.name, d.tabs)
      if ((d.beforeEach ?? []).length > 0) _guardedRouters.add(d.name)
    }
    // C4: `const navigate = useNavigate()` returns a `(String) -> Unit`
    // closure — register under `_functionNames` so call sites
    // (`navigate("/dashboard")`) emit with parens. `useParams()`
    // returns a Map, which uses `[...]` subscript syntax — NOT a
    // function call, so it stays out of `_functionNames`.
    // A CALLABLE plugin declaration (`q` through `operator fun invoke`) keeps its parens at every reference — the Swift
    // mirror adds it for the same reason.
    if (d.kind === 'ext' && pluginDeclIsCallable(d)) _functionNames.add(d.name)
    // A plugin declaration that is an async source (`useFetch`, `useQuery`) joins the Suspense / ErrorBoundary set, in declaration order.
    if (pluginAsyncState(d, 'kotlin', kotlinEmitContext(0)) !== undefined) _asyncDeclsKotlin.push(d)
  }
  // Write-site float widening — mirror of the Swift emitter's call; see
  // infer-type.ts:widenFloatSignals. Idempotent (safe if Swift ran first).
  widenFloatSignals(c, _kotlinStructDefs, _moduleConstTypes, _moduleItems)
  _moduleStateShadowKt = shadowingNames(c.decls, c.props)
  // Before inference: a binding passed to a service argument takes the argument's type (#5105).
  typeServiceArgumentsFromUse(c, bindServices(c.decls))
  const inferCtx = buildInferenceCtx(
    [..._moduleStateAllKt.filter((d) => !_moduleStateShadowKt.has((d as { name: string }).name)), ...c.decls],
    _kotlinStructDefs,
    c.props,
    c.propsParamName,
    _helperReturns,
    _moduleConstTypes,
    _moduleItems,
    undefined,
    _enumTypingKotlin,
  )
  const ctx: KotlinCtx = {
    synthesizedDataClasses: [...(_componentPropClassesKotlin.get(c.name) ?? [])],
    componentName: c.name,
    inferCtx,
  }
  // The component's emit context, for a plugin that emits a statement list (`EmitContext.statements`).
  _activeKotlinCtx = ctx
  _componentSynthKotlin = ctx
  // Expose the component's inference ctx to the object-literal emit so a
  // non-literal field (`{ id: count() }`) gets its data-class field type
  // inferred (mirrors the Swift `_exprInferCtx`).
  // Mirror of the Swift emitter's call — see infer-type.ts:widenFloatLocals.
  for (const d of c.decls) {
    if (d.kind === 'function') widenFloatLocals(d.body, inferCtx)
  }
  // AFTER the widening: register un-annotated component-local function
  // returns, so a call to one types precisely instead of `Any`. Before the
  // widening the body still reads `let acc = 0` as Int.
  registerComponentFnReturns(c.decls, inferCtx)
  _kotlinExprInferCtx = inferCtx
  // A component value bound to a function (`const h = go`, `const pick = c ? f : g`) is CALLED (`h()`, and `{ h() }`
  // as a handler), never read bare.
  for (const d of c.decls) if (d.kind === 'value' && bindsCallableHere(d.expr)) _functionNames.add(d.name)
  // Pass 1: walk decls — emits decl bodies AND discovers synthesized
  // types from decl annotations. The actual decl text is buffered into
  // `declTexts` so it can be emitted later inside the function body
  // (after the signature line).
  // on-mount decls emit at the harness level (LaunchedEffect(Unit), below).
  const declTexts = c.decls
    .filter((d) => d.kind !== 'on-mount' && d.kind !== 'effect' && pluginDeclFeatures(d)?.lifecycleOnly !== true)
    .map((d) => emitJudged(d, () => emitKotlinDecl(d, ctx)))
  // Pass 2: walk props — formats prop annotations AND ALSO discovers
  // synthesized types from PROP annotations. This pass must run BEFORE
  // emitting synth-class declarations: a prop like
  // `items: { id: number; name: string }[]` registers `MyListItem` into
  // `ctx.synthesizedDataClasses`. Pre-fix this pass ran AFTER the
  // synth-class emit, so prop-discovered types were silently dropped
  // from the emit and kotlinc reported `unresolved reference 'MyListItem'`.
  // Closes Gap 5 scaffold limitation #1 + #3 (showcase-tasks.tsx's
  // `tasks: { id, title, done }[]` prop type).
  //
  // Compose canonical pattern — parent code calls
  // `Card(title = "...", body = "...")`, params are immutable per call.
  //
  // `kotlinIdent` backtick-escapes Kotlin-reserved keywords. User code
  // commonly accepts `class` as a prop name (React/HTML attr leakage)
  // or names functions colliding with `fun` / `val` / etc. — Kotlin
  // accepts ``\`class\`: String`` etc. as a normal identifier.
  // Optional props (`label?: string` → union-with-undefined) get an
  // explicit `= null` default so call sites can omit them — mirrors the
  // Swift emit's `var label: String? = nil` memberwise default.
  // A render prop / view slot is a COMPOSABLE lambda — a plain function
  // type cannot call `Text`, and the caller's lambda literal is inferred
  // composable from this parameter type. Optional stays optional here (a
  // nullable lambda invoked with `?.invoke`), unlike Swift.
  const propsParts = c.props.map((p) => {
    const slot = _activeSlotsKotlin.get(p.name)
    if (slot !== undefined) {
      const params = slot.params.map((t, i) => kotlinType(t, ctx, `${p.name}${i}`)).join(', ')
      const fnType = `@Composable (${params}) -> Unit`
      return slot.optional
        ? `${kotlinIdent(p.name)}: (${fnType})? = null`
        : `${kotlinIdent(p.name)}: ${fnType}`
    }

    return typeIsOptional(p.type)
      ? `${kotlinIdent(p.name)}: ${kotlinType(p.type, ctx, p.name)} = null`
      : `${kotlinIdent(p.name)}: ${kotlinType(p.type, ctx, p.name)}`
  })
  // Pass 3: emit ALL synthesized data classes (from BOTH decl pass +
  // prop pass) at the top of the output, ahead of the @Composable
  // function. Kotlin requires data class declarations before any
  // reference, and since props + decls can both reference them, this
  // emit MUST come after both discovery passes complete.
  const lines: string[] = []
  for (const synth of ctx.synthesizedDataClasses) {
    lines.push(emitKotlinDataClass(synth))
    lines.push('')
  }
  // A class synthesized AFTER this point (a plugin's `typeText` over an inline object type, emitted with the body)
  // is spliced in here once the component is done, so it is declared rather than referenced and silently dropped.
  const synthClassesAt = lines.length
  const synthClassesEmitted = ctx.synthesizedDataClasses.length
  // Phase 3 (nested routes) — a LAYOUT component gains a trailing
  // `content: @Composable () -> Unit` slot; its `<RouterView />` becomes
  // `content()` so the matched child fills it.
  const isLayout = _layoutComponentNames.has(c.name)
  if (isLayout) propsParts.push('content: @Composable () -> Unit')
  const propsList = propsParts.join(', ')
  lines.push(`@Composable`)
  lines.push(`fun ${kotlinIdent(c.name)}(${propsList}) {`)
  // A component-local `async` function launches on the scope, and a local declaration can only see what precedes it —
  // so the scope goes ABOVE the decls when one of them needs it (an inline handler's goes below, before the JSX).
  const declsNeedAsyncScope = _hasAsyncHandler
  const declsNeedAndroidContext = _needsAndroidContext
  const declStartIndex = lines.length
  for (const declText of declTexts) {
    lines.push(`  ${declText}`)
  }
  // Callback wiring after declarations are available, before component mount effects.
  for (const d of earlyLifecycleDecls(c.decls)) {
    for (const line of kotlinLifecycleLines(d, kotlinEmitContext(2)))
      lines.push(line === '' ? '' : `  ${line}`)
  }
  // A plugin container that binds its source and sinks here (`midOrder`): closures over the component's own state,
  // which is not in scope inside the container's own initializer.
  for (const d of midLifecycleDecls(c.decls)) {
    for (const line of kotlinLifecycleLines(d, kotlinEmitContext(2)))
      lines.push(line === '' ? '' : `  ${line}`)
  }
  // Phase 4: a `LaunchedEffect(Unit)` per useFetch decl runs the fetch on
  // first composition (Compose's async-on-mount hook), driving the
  // PyreonFetch state machine begin → resolve|reject. The suspendable HTTP
  // runs off the main thread; decode goes through kotlinx-serialization.
  // onMount bodies → LaunchedEffect(Unit) (Compose's run-once-on-mount
  // hook — keyed by the stable Unit, not cancelled by recomposition).
  // Mirror of the Swift .task: LaunchedEffect(Unit) is cancelled when the
  // composable leaves composition, which IS the web hooks' onUnmount.
  // LaunchedEffect(key) cancels the previous when the key changes — the
  // Compose mirror of .task(id:), and the same restarting trailing edge.
  // effect(fn) → `DisposableEffect(<reads>)`: it runs the body when the composable enters composition and again —
  // disposing the previous run first — whenever a key changes; its `onDispose` is the cleanup the body returned.
  // The keys are the body's reactive reads (`effect-deps.ts`), the same set the Swift `.onChange(of:)` list uses.
  // Emitted BEFORE the onMount hooks: the web runs an effect during setup, before mount.
  const effects = kotlinEffects(c)
  const rings = effectRings(effects)
  for (const effect of effects) {
    // An error nothing in the body catches escapes the composition and terminates the app — as on Swift.
    if (_kotlinThrowingFns.has(effect.fn)) _pushKotlinEmitWarning(uncaughtThrowWarning('An `effect()` body, which can throw,'))
    const ring = rings.find((one) => one.includes(effect))
    if (ring !== undefined) {
      for (const line of [...(ring[0] === effect ? kotlinRingLines(ring) : []), ...kotlinRingEffect(effect, ring)]) lines.push(`  ${line}`)
      continue
    }
    lines.push(`  DisposableEffect(${effect.triggers.length > 0 ? effect.triggers.join(', ') : 'Unit'}) {`)
    if (effect.cleanup) {
      lines.push(`    val cleanup = ${effect.run}`)
      lines.push(`    onDispose { cleanup?.invoke() }`)
    } else {
      lines.push(`    ${effect.run}`)
      lines.push(`    onDispose { }`)
    }
    lines.push(`  }`)
  }
  for (const d of c.decls) {
    if (d.kind !== 'on-mount') continue
    const saved = seedHandlerLocals(d.body, _kotlinExprInferCtx)
    // Kotlin leaves a lambda early by its label: the function it is given to.
    const bodyLines = emitKotlinStmtLines(d.body, 4, { ...ctx, lambdaLabel: 'LaunchedEffect' }).join('\n')
    _kotlinExprInferCtx.locals = saved
    lines.push(`  LaunchedEffect(Unit) {`)
    lines.push(bodyLines)
    lines.push(`  }`)
    // The teardown `onMount` returned: runs when the composable leaves composition. A separate effect, so the mount
    // body keeps its LaunchedEffect semantics.
    if (d.cleanup !== undefined) {
      lines.push(`  DisposableEffect(Unit) {`)
      lines.push(`    onDispose {`)
      lines.push(emitKotlinStmtLines(d.cleanup, 6, { ...ctx, lambdaLabel: 'onDispose' }).join('\n'))
      lines.push(`    }`)
      lines.push(`  }`)
    }
  }
  // A plugin's own declarations may release what they hold when the composable leaves composition
  // (`useFlow` disposes its listeners; a caller-owned `createFlow` does not).
  for (const d of c.decls) {
    if (!isHeadLifecycleDecl(d)) continue
    for (const line of kotlinLifecycleLines(d, kotlinEmitContext(2)))
      lines.push(line === '' ? '' : `  ${line}`)
  }
  // A plugin's lifecycle that is emitted AFTER the compiler's own (`useQuery`, `useStream`), ordered by
  // `tailOrder` then declaration order — the fetch → query → stream grouping these harnesses always had.
  for (const d of tailLifecycleDecls(c.decls)) {
    for (const line of kotlinLifecycleLines(d, kotlinEmitContext(2)))
      lines.push(line === '' ? '' : `  ${line}`)
  }
  // While emitting a layout's body, its `<RouterView />` emits `content()`.
  _emittingLayoutComponentKotlin = isLayout
  // M4.5: capture the composable-top insertion point (after decls + the
  // LaunchedEffect harness, before the JSX). If the JSX below emits an async
  // handler, one `rememberCoroutineScope()` val is spliced in here.
  const asyncScopeInsertIndex = lines.length
  // A harness above that asked for the scope (`useQuery` registers a launcher for `refetch()`) reads it, so it goes
  // above the harnesses too — a local declaration can only see what precedes it.
  const harnessesNeedAsyncScope = _hasAsyncHandler && !declsNeedAsyncScope
  // A component that returns `null` / `undefined` renders NOTHING — a @Composable
  // returns Unit, so emit an empty body rather than a stray `null` expression
  // statement (valid-but-pointless in Kotlin; the Swift sibling `nil` was a hard
  // error — see emit-swift.ts:emitSwiftReturnExpr).
  if (!(c.returnExpr.kind === 'literal' && c.returnExpr.value == null)) {
    lines.push(
      emitPluginRoot(
        c.decls,
        'kotlin',
        kotlinEmitContext,
        (at) => emitKotlinRoot(c.returnExpr, at),
        2,
      ),
    )
  }
  _emittingLayoutComponentKotlin = false
  // M4.5: an `async () => { await … }` handler emitted
  // `pyreonAsyncScope.launch { … }`; hoist its coroutine scope to the composable
  // top (rememberCoroutineScope() must run at composable scope, not in a lambda).
  if (_hasAsyncHandler) {
    lines.splice(declsNeedAsyncScope || harnessesNeedAsyncScope ? declStartIndex : asyncScopeInsertIndex, 0, `  val ${PYREON_ASYNC_SCOPE} = rememberCoroutineScope()`)
  }
  // A composition local must be read at composable scope, never inside the `onClick` lambda that uses it.
  if (_needsAndroidContext) {
    lines.splice(declsNeedAndroidContext ? declStartIndex : asyncScopeInsertIndex, 0, `  val ${PYREON_ANDROID_CONTEXT} = LocalContext.current`)
  }
  lines.push(`}`)
  if (ctx.synthesizedDataClasses.length > synthClassesEmitted) {
    const late: string[] = []
    for (let i = synthClassesEmitted; i < ctx.synthesizedDataClasses.length; i++) late.push(emitKotlinDataClass(ctx.synthesizedDataClasses[i]!), '')
    lines.splice(synthClassesAt, 0, ...late)
  }
  _componentSynthKotlin = undefined
  _activePropsParamName = undefined
  _signalNames = new Set()
  _functionNames = moduleFunctionNamesKotlin()
  _scopeModuleFunctions = new Set()
  _componentScopes = undefined
  _activeFunctionProps = new Map()
  _serviceBindingsKotlin = new Map()
  _asyncDeclsKotlin = []
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  const finished = _pluginScope.finalize(lines.join('\n'))
  _pluginScope = outerPluginScope

  return finished
}

function emitKotlinDataClass(synth: {
  name: string
  fields: { name: string; type: TypeIR }[]
}): string {
  const serializable = !synth.fields.some((f) => typeContainsFunction(f.type, _declaredStructs))
  const params = synth.fields
    // `kotlinMember`, not the bare name: a quoted object key (`'my-key'`,
    // `'class'`) reaches this synth path unescaped, and the named data
    // class beside it (`emitKotlinStruct`) escapes — two contradictory
    // declarations of one shape.
    .map(
      (f) =>
        `${kotlinDateField(synth.name, f, serializable)}val ${kotlinMember(f.name)}: ${kotlinType(f.type)}${typeIsOptional(f.type) ? ' = null' : ''}`,
    )
    .join(', ')
  // `@Serializable` for consistency with emitKotlinStruct (named `type X
  // = {...}` structs always carry it). Without it, a synthesized class
  // reachable from a fetch decode (`useFetch<{ name: string }[]>(url)`
  // → `Json.decodeFromString<List<AppData>>`) compiles against the
  // kotlinc validate stubs but FAILS a real Compose build ("Serializer
  // for class 'AppData' not found" — the serialization plugin only
  // generates serializers for annotated classes).
  const ser = serializable ? '@Serializable\n' : ''

  return `${ser}data class ${synth.name}(${params})`
}

/** The row struct's Kotlin type name — a named typeRef, or the synthesized
 *  struct whose fields match an inline object (matching what the data list
 *  actually holds, e.g. `__Obj0`). */
function resolveKotlinRowTypeName(elem: TypeIR): string {
  if (elem.kind === 'typeRef') return elem.name
  if (elem.kind === 'object') {
    const names = new Set(elem.fields.map((f) => f.name))
    const match = [..._synthExprStructs, ..._kotlinStructDefs, ..._synthStateClassesKotlin.values()].find(
      (st) => st.fields.length === names.size && st.fields.every((f) => names.has(f.name)),
    )
    if (match) return match.name
  }
  // SCALAR rows. A table always has object rows (columns read fields), so this
  // never mattered there — but a sortable over `string[]` / `number[]` is an
  // ordinary shape, and `Any` would make the emitted generic uselessly wide
  // (a `List<Any>` does not assign to a `List<String>` sink).
  if (elem.kind === 'string') return 'String'
  if (elem.kind === 'number') return elem.float === true ? 'Double' : KOTLIN_INT
  if (elem.kind === 'boolean') return 'Boolean'

  return 'Any'
}

/** The row struct's fields, whether inline-object or a named struct. */
function resolveKotlinStructFields(elem: TypeIR): { name: string; type: TypeIR }[] {
  if (elem.kind === 'object') return elem.fields
  if (elem.kind === 'typeRef') {
    const s =
      _kotlinStructDefs.find((st) => st.name === elem.name) ??
      _synthExprStructs.find((st) => st.name === elem.name)
    if (s) return s.fields
  }

  return []
}

/** The pending / failed conditions of one async source (a plugin declaration that declares `asyncState`). */
function asyncStateKotlin(d: DeclIR, indent: number): { pending: string; error: string } {
  return pluginAsyncState(d, 'kotlin', kotlinEmitContext(indent))!
}

/** This file, as its effects reach into it (`effect-deps.ts`). */
let _effectFileKt: EffectFile = NO_FILE

function kotlinEffectRead(r: EffectRead): string {
  if (r.kind === 'state') return `${r.file.stateOwner}.${kotlinIdent(r.decl.name)}`
  if (r.kind === 'item') return lowerItemRead(r.item, r.expr, 'kotlin', () => kotlinEmitContext(0)) ?? ''

  return emitKotlinExpr(r.expr, 0)
}

/**
 * The effects of component `c` with their `DisposableEffect` keys: what each reads while it runs itself, lowered and
 * deduplicated. Compose compares keys with `equals`, which every value has, so no read is ever left out (Swift's
 * `.onChange` can be).
 */
function kotlinEffects(c: ComponentIR): KotlinEffect[] {
  return c.decls.flatMap((d) => {
    if (d.kind !== 'effect') return []
    const fn = kotlinIdent(d.fn)
    const at = sourceLocationOf(d)
    const name = escapeKotlinStringSegment(at === undefined ? c.name : `${c.name} (${at})`)
    const none = { fn, run: `${fn}()`, cleanup: d.cleanup, name, triggers: [], reads: [], writes: [] }
    if (!d.tracked) return [none]
    const use = effectUse(c, d.fn, _effectFileKt)
    for (const call of use.unseen) _pushKotlinEmitWarning(unseenCallWarning(c.name, call, 'kotlin'))
    const triggers = effectTriggerPaths(use.reads.map(kotlinEffectRead))

    return [{ ...none, triggers, reads: [...triggers, ...use.inside.map(kotlinEffectRead)], writes: use.writes.map(kotlinEffectRead) }]
  })
}

/** The file's module-state names (module-state.ts) and the names the current component binds itself. */
let _moduleStateNamesKt: Set<string> = new Set()
let _moduleStateShadowKt: Set<string> = new Set()
let _moduleStateAllKt: DeclIR[] = []

/** Whether `name` here reads the module state (declared there, bound by no component or local of its own). */
function isModuleStateReadKt(name: string): boolean {
  if (!_moduleStateNamesKt.has(name) || _moduleStateShadowKt.has(name)) return false
  return !_kotlinExprInferCtx.locals.has(name)
}

/** The singleton holding the file's module-scope signals and computeds — the shape a store's state takes. */
function emitKotlinModuleState(state: DeclIR[]): string {
  const lines = [`object ${moduleStateClassName()} {`]
  for (const d of state) {
    if (d.kind === 'signal') {
      const t = d.type.kind === 'unknown' ? inferType(d.initial, _kotlinExprInferCtx) : d.type
      const init = emitKotlinAgainst(t, d.initial, 0)
      lines.push(`    var ${kotlinIdent(d.name)} by mutableStateOf<${kotlinType(t)}>(${init})`)
    } else if (d.kind === 'computed' && d.expr !== undefined) {
      const t = computedType(d, inferType(d.expr, _kotlinExprInferCtx), _kotlinExprInferCtx)
      // An object-literal value (`computed(() => ({ v: base(), w: 2 }))`) constructs its own data class: let the getter
      // infer it, as a component's `derivedStateOf` does. `Any` failed the first field read.
      let ex = d.expr
      while (ex.kind === 'paren') ex = ex.inner
      const literal = ex.kind === 'object' || (ex.kind === 'array' && ex.elements.length > 0)
      const typeText = literal && (t.kind === 'unknown' || isInlineObjectAnnotation(t)) ? '' : `: ${kotlinType(t)}`
      lines.push(`    val ${kotlinIdent(d.name)}${typeText} get() = ${emitKotlinExpr(d.expr, 0)}`)
    }
  }
  lines.push('}')

  return lines.join('\n')
}

/**
 * `<T>` for a computed whose DECLARED type is the one it gets (its inference is incomplete, #5212): `derivedStateOf`
 * infers from its body, and a body kotlinc cannot type alone (`listOf()`, a read of an untyped value) needs it.
 */
function declaredKotlinTypeArg(d: { name: string; type?: TypeIR | undefined }): string {
  return d.type !== undefined && _kotlinExprInferCtx.computeds.get(d.name) === d.type ? `<${kotlinType(d.type)}>` : ''
}

function emitKotlinDecl(d: DeclIR, ctx: KotlinCtx): string {
  // on-mount / effect emit at the harness level (LaunchedEffect / DisposableEffect) — defensive narrow.
  if (d.kind === 'on-mount' || d.kind === 'effect') return ''
  // Phase 5b: a plain value const → a composable-body `val` (captures-once).
  if (d.kind === 'value') {
    // An enum annotation does not retype the binding (#4972, see emit-swift's `emitSwiftValueLet`).
    const steer =
      d.type !== undefined && (d.expr.kind === 'object' || d.expr.kind === 'array')
        ? d.type
        : undefined
    const value = withExpectedTypeKotlin(steer, () => emitKotlinExpr(d.expr, 0))

    return `val ${kotlinIdent(d.name)} = ${kotlinAtStringPosition(d.type, d.expr, value)}`
  }
  if (d.kind === 'signal') {
    // When the signal's declared type is a known enum, set the active-
    // enum context so the initial-value emit rewrites a string literal
    // (`"all"`) as an enum case (`Filter.all`).
    const isEnumTyped = d.type.kind === 'typeRef' && _enumNames.has(d.type.name)
    if (isEnumTyped) _activeEnumType = (d.type as { name: string }).name
    // Type FIRST: rendering it synthesises (and indexes) the data class an inline object type becomes, which the
    // initial value's object literals must then resolve to. Emitting the value first left every literal to
    // synthesise its own `__ObjN` — see `registerKotlinSynthClass`. Swift already collects its structs up front.
    const typeStr = kotlinType(d.type, ctx, d.name)
    const initial = emitKotlinAgainst(d.type, d.initial, 0)
    _activeEnumType = undefined
    // A signal that outlives the process (`storageKey`): the loaded plugin's persistence backend either owns the whole
    // declaration (its own runtime, for the types Compose cannot save) or names the `remember`-like delegate and keeps
    // the core's own `mutableStateOf` line (null seeds, empty lists and all). The core decides only WHICH: native iff
    // `kind in {string, number, boolean}` or a known enum (Bundle-friendly String raw value).
    let wrapperFn = 'remember'
    if (d.storageKey !== undefined) {
      const persisted = persistenceFor(d.storageKey).kotlin(
        {
          name: d.name,
          key: d.storageKey,
          type: typeStr,
          initial,
          nativeType: isRememberSaveableNativeType(d.type),
          emptyList:
            d.type.kind === 'array' &&
            d.initial.kind === 'array' &&
            d.initial.elements.length === 0,
        },
        kotlinEmitContext(0),
      )
      if ('line' in persisted) return persisted.line
      wrapperFn = persisted.wrapper
    }
    if (d.type.kind === 'array' && d.initial.kind === 'array' && d.initial.elements.length === 0) {
      return `var ${kotlinIdent(d.name)} by ${wrapperFn} { mutableStateOf<${typeStr}>(listOf()) }`
    }
    // A `null` initial needs an EXPLICIT nullable type param. `mutableStateOf(null)`
    // alone infers `MutableState<Nothing?>`, which poisons every downstream
    // read — `p?.field` in a `derivedStateOf` then fails with "cannot infer
    // type for T". The declared type (`signal<Box | null>`) already resolves
    // to a nullable `Box?` via `kotlinType`/`kotlinUnionType`; force the `?`
    // so even a defensive non-nullable declaration stays sound. (Swift needs
    // no equivalent — it already emits `@State var x: Box? = nil`.)
    if (d.initial.kind === 'literal' && d.initial.value === null) {
      const nullableType = typeStr.endsWith('?') ? typeStr : `${typeStr}?`
      return `var ${kotlinIdent(d.name)} by ${wrapperFn} { mutableStateOf<${nullableType}>(null) }`
    }

    return `var ${kotlinIdent(d.name)} by ${wrapperFn} { mutableStateOf(${initial}) }`
  }
  if (d.kind === 'function') {
    return emitKotlinFunction(d, ctx)
  }
  // C4: router instance — `const router = createRouter({...})` →
  // `val router = remember { PyreonRouter() }`. Compose's `remember`
  // hoists the instance across recompositions; PyreonRouter holds
  // path stack + params as MutableState fields so changes propagate
  // through CompositionLocal to RouterProvider / RouterView.
  // The createRouter() routes config is dropped — routes are wired
  // by the host via `NavHost { composable("/path") { ... } }`.
  if (d.kind === 'router') {
    // The constructor takes everything the config declares (see the Swift emit): a guard must be there WHEN the router is
    // built, because the constructor commits the initial path and gates it like any other navigation. The list's element
    // type is written out: `listOf(::fn)` alone infers a KFunction, and a hook that returns a value is not one of Unit.
    const args: string[] = []
    if (d.tabs !== undefined) {
      args.push(`tabs = listOf(${d.tabs.map((t) => `PyreonRouterTab(${kotlinStr(t.name)}, ${kotlinStr(t.root)})`).join(', ')})`)
    }
    // The router calls a guard with the target path; a parameterless one is adapted, not passed bare. With redirects in
    // the table, the path it judges is where the navigation lands (see the Swift emit).
    const readsPath = [...(d.beforeEach ?? []), ...(d.afterEach ?? [])].some((fn) => !(d.zeroArgGuards ?? []).includes(fn))
    const redirects = d.routes === undefined || !readsPath ? undefined : redirectTable(planRoutes(d.routes))
    const guardRef = (fn: string): string => {
      if ((d.zeroArgGuards ?? []).includes(fn)) return `{ _ -> ${kotlinIdent(fn)}() }`

      return redirects === undefined ? `::${kotlinIdent(fn)}` : `{ to -> ${kotlinIdent(fn)}(__pyreonLanding(to)) }`
    }
    for (const [label, fns, result] of [['beforeEach', d.beforeEach, 'Boolean'], ['afterEach', d.afterEach, 'Unit']] as const) {
      if (fns !== undefined && fns.length > 0) args.push(`${label} = listOf<(String) -> ${result}>(${fns.map(guardRef).join(', ')})`)
    }
    if (redirects !== undefined) {
      const lines = [...kotlinRedirects(redirects), `PyreonRouter(${args.join(', ')})`]

      return `val ${kotlinIdent(d.name)} = remember {\n${lines.map((l) => `    ${l}`).join('\n')}\n  }`
    }

    return `val ${kotlinIdent(d.name)} = remember { PyreonRouter(${args.join(', ')}) }`
  }
  // Phase B6: `const data = useLoaderData<User>()` → a `val` that calls
  // the runtime helper. The reified-generic `useLoaderData<T>()` reads
  // `LocalPyreonRouter.current` internally, then returns
  // `router.loaderData.value[router.currentPath] as? T`.
  //
  // Emit shape:
  //   val data = useLoaderData<User>()
  //
  // The helper's reified generic does the cast at the call site. No
  // remember{} needed — the read is per-composition, the value is a
  // simple snapshot of the loaderData entry at that frame (recomposes
  // when loaderData.value changes — Compose's reactive map read).
  // Phase 3: `const { id } = useParams()` → one `val` per field, each reading
  // the active router's params map (useParams() reads LocalPyreonRouter).
  // Mirror of the Swift pure-state emit: a plain mutableStateOf field, with
  // the mutators rewritten at their use sites.
  // FFI: `const bt = useNativeModule<T>('Bluetooth')` → a remembered
  // instance of the APP's own class. A Context is hoisted and injected
  // unconditionally (the same shape clipboard/share/linking use): nearly
  // every Android platform capability needs one, a module that doesn't
  // can ignore the parameter, and a single fixed constructor signature
  // keeps the contract predictable. `remember` keeps the instance stable
  // across recomposition; back it with `mutableStateOf` for reactive state.
  // M3.2: `const share = useShare()` → a remembered PyreonShare. Android
  // sharing goes through `context.startActivity(Intent.createChooser(…))`,
  // so it needs a Context — hoisted from `LocalContext.current` into a
  // sibling val (can't live in the non-Composable `remember` lambda) and
  // injected, the same shape clipboard uses. Methods (`share.text("hi")`)
  // flow through unchanged.
  // A declaration a plugin recognized (`CompilerPlugin.calls`) — emitted by its owner.
  if (d.kind === 'ext') return emitPluginDecl(d, 'kotlin', kotlinEmitContext(2))
  // Plain service containers — one generic branch rendered from the
  // descriptor in services.ts (see `renderKotlinService`).
  if (d.kind === 'service') {
    return renderKotlinService(serviceFor(d.hook), kotlinIdent(d.name))
  }
  // Phase 4 follow-up: `const scheme = useColorScheme()` →
  // `val ${name} = if (isSystemInDarkTheme()) "dark" else "light"`.
  // Compose's `isSystemInDarkTheme()` is a `@Composable` function
  // (lives in `androidx.compose.foundation`) — no runtime port
  // needed. Returns the same `"light" | "dark"` string shape Swift
  // emits so cross-platform comparisons work identically.
  // M2.2: `const sizeClass = useSizeClass()` →
  // `val ${name} = if (LocalConfiguration.current.screenWidthDp >= 600) "regular" else "compact"`.
  // `LocalConfiguration` (androidx.compose.ui.platform, conditional-imported
  // in cli/build.ts like LocalContext) recomposes on configuration change
  // (rotation / split-screen), so the read is reactive — no runtime port
  // needed. 600dp is the standard expanded-width breakpoint, matching the
  // web hook's `(min-width: 600px)`. Returns the same `"compact" | "regular"`
  // string shape Swift + web emit.
  // C4: router hook — `const navigate = useNavigate()` → as-is.
  // Compose's `useNavigate()` is a `@Composable` function that reads
  // `LocalPyreonRouter.current` directly via CompositionLocal — no
  // explicit router arg needed (unlike Swift). `useParams()` follows
  // the same shape.
  // computed → derivedStateOf, accessed via the `by` delegate.
  // Phase 2 follow-up: multi-statement body emits as a block lambda
  // with explicit statements + return. Single-expression form stays
  // inline.
  //
  // K2: the multi-statement body's `return X` statements must use
  // Kotlin's labeled-return form (`return@derivedStateOf X`) because
  // bare `return` inside a lambda passed to a higher-order function
  // tries to return from the enclosing function — kotlinc rejects with
  //   error: 'return' is prohibited here
  // Setting `lambdaLabel` on the per-body ctx threads the label through
  // nested `if`/`else` branches via `emitKotlinStatement`'s recursive
  // ctx-pass.
  if (d.body !== undefined) {
    const bodyCtx: KotlinCtx = { ...ctx, lambdaLabel: 'derivedStateOf' }
    // Seed this computed body's LOCAL `const`/`let` types so a later
    // type-dependent emit resolves them — `const found = todos.find(…); return
    // found ? … : …` lowers the ternary condition to `found != null`. The
    // computed-body emit is the third statement-body path (after handler /
    // function-decl decls). Restored after. Mirror of the Swift side.
    const savedLocals = seedHandlerLocals(d.body, _kotlinExprInferCtx)
    const bodyLines = emitKotlinStmtLines(d.body, 6, bodyCtx).join('\n')
    _kotlinExprInferCtx.locals = savedLocals

    return [`val ${kotlinIdent(d.name)} by ${computedRemember(d.body)} { derivedStateOf${declaredKotlinTypeArg(d)} {`, bodyLines, `    } }`].join(
      '\n',
    )
  }

  return `val ${kotlinIdent(d.name)} by ${computedRemember(d.expr!)} { derivedStateOf${declaredKotlinTypeArg(d)} { ${emitKotlinExpr(d.expr!, 0)} } }`
}

/**
 * Emit `const fn = () => { ... }` as a Kotlin local function inside the
 * Composable. Parser-A from the TodoMVC walkthrough. Mirrors the Swift
 * emit's body shape.
 *
 * Body rendering:
 *   - Single \`{ kind: 'return', expr }\` → \`fun fn(): T = expr\` (
 *     single-expression body form; idiomatic Kotlin)
 *   - Multi-statement → full block with explicit returns
 */
/**
 * Does this emitted-expression string denote a Kotlin ASSIGNMENT
 * (`target = value`) rather than a value expression? Drives the
 * expression-body vs block-body decision in `emitKotlinFunction` —
 * Kotlin assignments are statements, so `fun f() = x = v` is a syntax
 * error. String-level check on the lowered output (the assignment
 * lowerings — signal/store `.set` and `.update` — all produce
 * `<ident-chain> = …` with a single space-equals-space at the top
 * level); an `==`/`!=`/`<=`/`>=` comparison never matches because of
 * the surrounding-space requirement plus the leading ident-chain
 * anchor.
 */
function kotlinExprIsAssignment(expr: string): boolean {
  // A TOP-LEVEL bare `=` only — named struct-init arguments carry ` = `
  // INSIDE parens (`Pt(x = 1.0)`), and misreading those dropped the
  // `return` from every object-literal-returning helper (the emit fell
  // into the Unit block form: "missing return statement" / return-type
  // mismatch on the charts engine). Depth-scan, and exclude the
  // comparison spellings (== <= >= !=).
  //
  // String and char LITERALS are skipped too: `fun fmt(n: Long): String = "v=" + n` carries its `=` inside a
  // quote, and reading it as an assignment dropped the `return` the same way — every helper returning text that
  // contains `=` (`'v=' + String(n)`, `` `${k}=${v}` ``) emitted a Unit block and failed with "missing return
  // statement". A `${…}` template inside a string is code again, so it is scanned with its own brace depth.
  let depth = 0
  // Brace depth of each open `${` template; the innermost decides when the string resumes.
  const templates: number[] = []
  let inString = false
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i]!
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
      else if (c === '$' && expr[i + 1] === '{') {
        templates.push(depth)
        depth++
        inString = false
        i++
      }
      continue
    }
    if (c === '"') inString = true
    else if (c === "'") {
      // A char literal: `'='`, `'\\''`.
      i += expr[i + 1] === '\\' ? 3 : 2
    } else if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      depth--
      if (c === '}' && templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop()
        inString = true
      }
    } else if (c === '=' && depth === 0) {
      const prev = expr[i - 1] ?? ''
      const next = expr[i + 1] ?? ''
      if (prev !== '=' && prev !== '<' && prev !== '>' && prev !== '!' && next !== '=') return true
    }
  }

  return false
}

/**
 * Run `fn` with the given names typed in the inference context, restoring
 * them after — see emit-swift's `withSwiftLocals`.
 */
function withKotlinLocals<T>(
  bindings: readonly (readonly [string, TypeIR | undefined])[],
  fn: () => T,
): T {
  const saved = bindings.map(([name]) => ({
    name,
    had: _kotlinExprInferCtx.locals.has(name),
    prev: _kotlinExprInferCtx.locals.get(name),
  }))
  for (const [name, t] of bindings) if (t !== undefined) _kotlinExprInferCtx.locals.set(name, t)
  try {
    return _pluginScope.withBindings(
      bindings.map(([name]) => ({ name })),
      fn,
    )
  } finally {
    for (const sv of saved.reverse()) {
      if (sv.had) _kotlinExprInferCtx.locals.set(sv.name, sv.prev!)
      else _kotlinExprInferCtx.locals.delete(sv.name)
    }
  }
}

// ---------------------------------------------------------------------------
// Optional narrowing — see optional-narrowing.ts. Kotlin smart-casts only a
// STABLE value: a parameter or local. A `by mutableStateOf` signal, a
// `derivedStateOf` computed and a `var` field of a data class (every emitted
// struct field) are not, so those subjects bind the value once instead.

/** Does kotlinc smart-cast this narrowing on its own? */
/**
 * Whether a `&&` / `||` rewritten as its narrowing ternary (`narrowingLogical`) must be emitted as that ternary on
 * Kotlin: some operand tests truthiness (`!v`, `v && …` — more than the nil test the operator would spell), or narrows
 * a subject kotlinc does not smart-cast (a data-class `var` field, a signal). Otherwise the operator stays as written.
 */
function kotlinNeedsNarrowingTernary(x: ExprIR): boolean {
  if (x.kind === 'logical') return kotlinNeedsNarrowingTernary(x.right)
  if (x.kind !== 'ternary') return false
  const n = narrowingFor(x.cond, _kotlinExprInferCtx, _activePropsParamName)
  if (n !== null && (n.truth !== null || !kotlinSmartCasts(n))) return true

  return kotlinNeedsNarrowingTernary(x.then) || kotlinNeedsNarrowingTernary(x.otherwise)
}

/** The stable identifiers a narrowing ternary chain (`narrowingLogical`) unwraps for what follows each test, typed. */
function kotlinSmartCastBindings(x: ExprIR): (readonly [string, TypeIR])[] {
  if (x.kind !== 'ternary') return []
  const n = narrowingFor(x.cond, _kotlinExprInferCtx, _activePropsParamName)
  if (n === null || n.subject.kind !== 'identifier' || !kotlinSmartCasts(n)) return []

  return [[n.subject.name, n.unwrapped], ...kotlinSmartCastBindings(n.presentWhenTrue ? x.then : x.otherwise)]
}

function kotlinSmartCasts(n: Narrowing): boolean {
  const x = n.subject
  // A stable identifier smart-casts even under a truthiness test, because
  // `kotlinCondition` spells it `x != null && x.isNotEmpty()`.
  if (x.kind === 'identifier') return !_signalNames.has(x.name)
  if (n.truth !== null) return false
  // `props.maybe` is the composable's own PARAMETER after the props rewrite.
  return (
    x.kind === 'member' &&
    x.optional !== true &&
    x.object.kind === 'identifier' &&
    x.object.name === _activePropsParamName
  )
}

/** The bound subject, carrying JS truthiness for a string / number / boolean. */
function kotlinBoundSubject(n: Narrowing, indent: number): string {
  const subj = emitKotlinExpr(n.subject, indent)
  if (n.truth !== null) noteTruthTest(n.subject, !n.presentWhenTrue, false)
  if (n.truth === 'string') return `${subj}?.takeIf { it.isNotEmpty() }`
  if (n.truth === 'number') return `${subj}?.takeIf { it.toDouble() != 0.0 }`
  if (n.truth === 'boolean') return `${subj}?.takeIf { it }`

  return subj
}

function warnNonPathSubjectKotlin(cond: ExprIR, readers: readonly ExprIR[], indent: number): void {
  const subj = unnarrowableSubject(cond, readers, _kotlinExprInferCtx, _activePropsParamName)
  if (subj === null) return
  const w = nonPathSubjectWarning(emitKotlinExpr(subj, indent))
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

function warnUnnarrowableKotlin(n: Narrowing, indent: number): void {
  const w = unnarrowableWarning(emitKotlinExpr(n.subject, indent), 'kotlin')
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

interface KotlinNarrowPlan {
  n: Narrowing
  binder: string
}

/** Plan a narrowing for `cond` over the branch that will read the subject; null = nothing to do (or kotlinc smart-casts it). */
function planKotlinNarrowing(cond: ExprIR, readers: readonly ExprIR[], body?: readonly StatementIR[]): KotlinNarrowPlan | null {
  const n = narrowingFor(cond, _kotlinExprInferCtx, _activePropsParamName)
  if (n === null || kotlinSmartCasts(n)) return null
  if (!readers.some((r) => readsSubject(r, n.subject))) return null

  return { n, binder: body === undefined ? binderName(n.subject, readers) : statementBinder(n.subject, body) }
}

/**
 * A ternary that narrows (value or view position): `x == null ? a : f(x)` →
 * `when (val x = x) { null -> a else -> f(x) }`. The `when` subject binding
 * is stable, so the else branch smart-casts it.
 */
function emitKotlinNarrowedTernary(
  e: Extract<ExprIR, { kind: 'ternary' }>,
  indent: number,
): string | null {
  const probe = narrowingFor(e.cond, _kotlinExprInferCtx, _activePropsParamName)
  if (probe === null) {
    warnNonPathSubjectKotlin(e.cond, [e.then, e.otherwise], indent)
    return null
  }
  const narrowed = probe.presentWhenTrue ? e.then : e.otherwise
  const other = probe.presentWhenTrue ? e.otherwise : e.then
  const plan = planKotlinNarrowing(e.cond, [narrowed])
  if (plan === null) return null
  const rewritten = narrowExpr(narrowed, plan.n.subject, plan.binder)
  if (rewritten === null) {
    warnUnnarrowableKotlin(plan.n, indent)
    return null
  }
  const b = kotlinIdent(plan.binder)
  const inner = withKotlinLocals([[plan.binder, plan.n.unwrapped]], () =>
    emitKotlinExpr(rewritten, indent),
  )

  return `when (val ${b} = ${kotlinBoundSubject(plan.n, indent)}) { null -> ${kotlinBranch(emitKotlinExpr(other, indent))} else -> ${kotlinBranch(inner)} }`
}

/** `{x && <B x/>}` → `x?.let { x -> B(x) }`. */
function emitKotlinNarrowedAnd(cond: ExprIR, view: ExprIR, indent: number): string | null {
  const probe = narrowingFor(cond, _kotlinExprInferCtx, _activePropsParamName)
  if (probe === null) warnNonPathSubjectKotlin(cond, [view], indent)
  if (probe === null || !probe.presentWhenTrue) return null
  const plan = planKotlinNarrowing(cond, [view])
  if (plan === null) return null
  const rewritten = narrowExpr(view, plan.n.subject, plan.binder)
  if (rewritten === null) {
    warnUnnarrowableKotlin(plan.n, indent)
    return null
  }
  const pad = ' '.repeat(indent + 2)
  const inner = withKotlinLocals([[plan.binder, plan.n.unwrapped]], () =>
    emitKotlinChild({ kind: 'expr', expr: rewritten }, indent + 2),
  )

  return `${kotlinBoundSubject(plan.n, indent)}?.let { ${kotlinIdent(plan.binder)} ->\n${pad}${inner}\n${' '.repeat(indent)}}`
}

/**
 * A local declared in a statement list as `const f = () => { … }` is a CLOSURE
 * on both targets, so a zero-argument call to it must keep its parentheses.
 * Zero-argument identifier calls otherwise emit bare, because at component
 * scope `x()` is a signal or computed READ. Without this, `f()` emitted `f`:
 * a swiftc error on iOS and, worse, a silent no-op on Android.
 */
function isClosureInit(e: ExprIR): boolean {
  return unparenExpr(e).kind === 'arrow'
}

/**
 * Whether a binding holds a function, so a zero-argument call of it is a CALL (`cb()`), never the bare read a signal's
 * `count()` lowers to. By its declared type (a function, optional or not) or by what its initialiser evaluates to
 * (`bindsCallable`): `const cb = c() ? f : g` and `let g: (() => string) | undefined` were emitted as `cb`, a
 * closure where a value was expected.
 */
function bindsFunction(s: { expr: ExprIR; declaredType?: TypeIR | undefined }): boolean {
  return typeIsFunctionOrOptionalFunction(s.declaredType) || bindsCallableHere(s.expr)
}

/** `bindsCallable` with this emitter's view of which names are functions where `e` is written. */
function bindsCallableHere(e: ExprIR): boolean {
  return bindsCallable(e, (ref) => isFunctionInScope(ref.name, ref), _kotlinExprInferCtx)
}

/** A statement list with the early-return guard lowered (`val x = a.b ?: run { return 0 }`). */
function emitKotlinStmtLines(
  stmts: readonly StatementIR[],
  indent: number,
  ctx: KotlinCtx,
): string[] {
  // A local declared in a NESTED list (a loop body, a switch case) is typed as
  // it is declared, scoped to the list — the callers seed only a body's
  // top-level locals. Mirror of the Swift side.
  const saved = _kotlinExprInferCtx.locals
  _kotlinExprInferCtx.locals = new Map(saved)
  // The closure names a list declares are callable for the rest of that list only.
  const savedFunctions = _functionNames
  _functionNames = new Set(savedFunctions)
  try {
    return emitJudged(stmts, () => emitKotlinStmtLinesScoped(stmts, indent, ctx))
  } finally {
    _functionNames = savedFunctions
    _kotlinExprInferCtx.locals = saved
  }
}

/** Whether a guard's exit body contains a `break` or `continue` (at any depth). */
function exitJumpsOutOfLoop(stmts: readonly StatementIR[]): boolean {
  return /"kind":"(break|continue)"/.test(JSON.stringify(stmts))
}

function emitKotlinStmtLinesScoped(
  stmts: readonly StatementIR[],
  indent: number,
  ctx: KotlinCtx,
): string[] {
  const pad = ' '.repeat(indent)
  const out: string[] = []
  for (let i = 0; i < stmts.length; i++) {
    const s = stmts[i]!
    const g = planGuard(s, stmts.slice(i + 1), _kotlinExprInferCtx, _activePropsParamName)
    if (g?.isRead === false) {
      out.push(`${pad}${emitKotlinStatement(s, indent, ctx)}`, ...emitKotlinStmtLinesScoped(g.rest, indent, ctx))

      return out
    }
    if (g !== null && !kotlinSmartCasts(g.narrowing)) {
      const exitLines = emitKotlinStmtLines(g.exitBody, indent + 2, ctx).join('\n')
      const binder = kotlinIdent(g.binder)
      const subject = kotlinBoundSubject(g.narrowing, indent)
      // `break` / `continue` inside the `?: run { }` lambda is a non-local
      // jump that Kotlin only stabilised in 2.2 ("break continue in inline
      // lambdas is experimental" before it). A loop-jump exit therefore binds
      // first and tests after: the binder is a local `val`, so the `if` whose
      // body always exits smart-casts it to non-null on every Kotlin version.
      out.push(
        exitJumpsOutOfLoop(g.exitBody)
          ? `${pad}val ${binder} = ${subject}\n${pad}if (${binder} == null) {\n${exitLines}\n${pad}}`
          : `${pad}val ${binder} = ${subject} ?: run {\n${exitLines}\n${pad}}`,
      )
      out.push(
        ...withKotlinLocals([[g.binder, g.narrowing.unwrapped]], () =>
          emitKotlinStmtLinesScoped(g.rest, indent, ctx),
        ),
      )

      return out
    }
    // A guard on a stable LOCAL (`if (v === undefined) return …`): Kotlin smart-casts `v` itself for the rest of the
    // block, so the guard emits as written — but the INFERENCE must see the narrowed type too, or every type-gated
    // lowering after it (`Number.isFinite(v)`, `String(v)`) still treats `v` as optional and declines or prints
    // `pyreonOptionalText`.
    if (g !== null && g.narrowing.subject.kind === 'identifier') {
      const name = g.narrowing.subject.name
      out.push(`${pad}${emitKotlinStatement(s, indent, ctx)}`)
      out.push(
        ...withKotlinLocals([[name, g.narrowing.unwrapped]], () => emitKotlinStmtLinesScoped(stmts.slice(i + 1), indent, ctx)),
      )

      return out
    }
    out.push(`${pad}${emitKotlinStatement(s, indent, ctx)}`)
    if (s.kind === 'let' && !_kotlinExprInferCtx.locals.has(s.name)) {
      const t = inferType(s.expr, _kotlinExprInferCtx)
      const typed = localBindingType(s, t, _kotlinExprInferCtx)
      // Any known type, not only an optional one: every type-gated lowering of a nested local
      // (`Object.keys(r)` over a `Record`, a numeric coercion) needs it (#4588).
      if (typed.kind !== 'unknown') _kotlinExprInferCtx.locals.set(s.name, typed)
    }
  }

  return out
}

/**
 * `const renderRow = (r: Row) => <Text>{r.name}</Text>` →
 * `@Composable fun renderRow(r: Row) { Text(…) }` — a local composable at
 * component scope, a private top-level one at file scope. Twin of
 * emit-swift's `emitSwiftViewHelper`.
 */
function emitKotlinViewHelper(
  h: ViewHelper,
  visibility: string,
  indent: number,
  ctx?: KotlinCtx,
): string {
  const params = h.params
    .map((p) => `${kotlinIdent(p.name)}: ${kotlinParamType(p.type, ctx, p.name)}`)
    .join(', ')
  const locals = h.params.map((p) => [p.name, p.type] as const)
  const head = `@Composable\n${' '.repeat(indent)}${visibility}fun ${kotlinIdent(h.name)}(${params}) {`
  if (h.block !== undefined) {
    const block = h.block
    const lines = withKotlinLocals(locals, () => emitKotlinViewBlock(block, indent + 2))
    return `${head}\n${lines.join('\n')}\n${' '.repeat(indent)}}`
  }
  const body = withKotlinLocals(locals, () =>
    emitKotlinChild({ kind: 'expr', expr: unparenExpr(h.body) }, indent + 2),
  )

  return `${head}\n${' '.repeat(indent + 2)}${body}\n${' '.repeat(indent)}}`
}

/**
 * The component's root view, padded to `indent`. A block-bodied reactive
 * accessor (`return () => { const t = …; return <X/> }`) lowers to its
 * statements — a composable re-runs on every state change, so the block IS
 * the body.
 */
function emitKotlinRoot(expr: ExprIR, indent: number): string {
  const block = kotlinAccessorViewBlock(expr)
  if (block !== null) return emitKotlinViewBlock(block, indent).join('\n')
  return `${' '.repeat(indent)}${emitKotlinSlotUse(expr, indent) ?? emitKotlinExpr(expr, indent)}`
}

/**
 * A planned BLOCK-bodied view as composable statements — twin of emit-swift's
 * `emitSwiftViewBlock`. A composable lambda takes statements natively, so
 * `const` → `val`, an early-return branch → `if` / `else`, a `return view` →
 * the view, and `return null` → nothing. A branch an optional test narrowed
 * binds the subject to a local `val` first when kotlinc cannot smart-cast it.
 */
function emitKotlinViewBlock(b: ViewBlock, indent: number): string[] {
  const pad = ' '.repeat(indent)
  switch (b.kind) {
    case 'empty':
      return []
    case 'view':
      return [`${pad}${emitKotlinChild({ kind: 'expr', expr: unparenExpr(b.expr) }, indent)}`]
    case 'let': {
      const ctx: KotlinCtx = { synthesizedDataClasses: [], componentName: '' }
      const line = `${pad}${emitKotlinStatement(b.stmt, indent, ctx)}`
      const t = b.stmt.declaredType ?? inferType(b.stmt.expr, _kotlinExprInferCtx)

      return [
        line,
        ...withKotlinLocals([[b.stmt.name, t.kind === 'unknown' ? undefined : t]], () =>
          emitKotlinViewBlock(b.rest, indent),
        ),
      ]
    }
    case 'if': {
      // An empty arm is an empty block — `return null` renders nothing.
      const inner = (x: ViewBlock): string => {
        const lines = emitKotlinViewBlock(x, indent + 2)
        return lines.length === 0 ? `\n${pad}` : `\n${lines.join('\n')}\n${pad}`
      }
      const branches = (cond: string, then: ViewBlock, other: ViewBlock): string => {
        const head = `${pad}if (${cond}) {${inner(then)}}`
        return other.kind === 'empty' ? head : `${head} else {${inner(other)}}`
      }
      const probe = narrowingFor(b.cond, _kotlinExprInferCtx, _activePropsParamName)
      if (probe !== null) {
        const present = probe.presentWhenTrue ? b.then : b.otherwise
        const other = probe.presentWhenTrue ? b.otherwise : b.then
        const plan = planKotlinNarrowing(b.cond, viewBlockExprs(present))
        if (plan !== null) {
          const binder = binderName(plan.n.subject, [
            ...viewBlockExprs(present),
            ...viewBlockExprs(other),
          ])
          const rewritten = narrowViewBlock(present, plan.n.subject, binder)
          if (rewritten !== null) {
            const bound = `${pad}val ${kotlinIdent(binder)} = ${kotlinBoundSubject(plan.n, indent)}`
            const body = withKotlinLocals([[binder, plan.n.unwrapped]], () =>
              branches(`${kotlinIdent(binder)} != null`, rewritten, other),
            )

            return [bound, body]
          }
          warnUnnarrowableKotlin(plan.n, indent)
        }
      }

      return [
        branches(
          kotlinCondition(b.cond, (x) => emitKotlinExpr(x, indent)),
          b.then,
          b.otherwise,
        ),
      ]
    }
  }
}

/** A zero-parameter arrow with a plannable block body — a block-bodied reactive-accessor return. */
function kotlinAccessorViewBlock(e: ExprIR): ViewBlock | null {
  const x = unparenExpr(e)
  if (x.kind !== 'arrow' || x.params.length > 0 || x.stmts === undefined || x.stmts.length === 0)
    return null

  return planViewBlock(x.stmts)
}

function activeSlotRefKotlin(e: ExprIR): SlotProp | undefined {
  const name = propRefName(e, _activePropsParamName)
  return name === null ? undefined : _activeSlotsKotlin.get(name)
}

function kotlinCallRendersView(e: ExprIR): boolean {
  const x = e.kind === 'paren' ? e.inner : e
  if (x.kind !== 'call') return false
  const slot = activeSlotRefKotlin(x.callee)
  if (slot !== undefined && !slot.bare) return true

  return isViewHelperRefKotlin(x.callee)
}

/**
 * A use of one of this component's render props / view slots in view
 * position — twin of emit-swift's `emitSwiftSlotUse`. An OPTIONAL slot is a
 * nullable composable lambda here, so it is invoked with `?.invoke`.
 */
function emitKotlinSlotUse(e: ExprIR, indent: number): string | null {
  const x = e.kind === 'paren' ? e.inner : e
  const bare = activeSlotRefKotlin(x)
  if (bare !== undefined) {
    if (!bare.bare) return null
    return bare.optional ? `${kotlinIdent(bare.name)}?.invoke()` : `${kotlinIdent(bare.name)}()`
  }
  if (x.kind !== 'call') return null
  const slot = activeSlotRefKotlin(x.callee)
  if (slot === undefined || slot.bare) return null
  const args = x.args
    .map((a, i) => emitKotlinAgainst(slot.params[i], a, indent))
    .join(', ')

  return slot.optional
    ? `${kotlinIdent(slot.name)}?.invoke(${args})`
    : `${kotlinIdent(slot.name)}(${args})`
}

/** A render-prop VALUE at a call site — twin of emit-swift's `emitSwiftSlotArg`. */
function emitKotlinSlotArg(
  value: ExprIR,
  slot: SlotProp | undefined,
  where: string,
  indent: number,
): string {
  const x = value.kind === 'paren' ? value.inner : value
  const base = ' '.repeat(indent)
  const pad = ' '.repeat(indent + 2)
  if (x.kind === 'arrow') {
    const arity = Math.max(slot?.params.length ?? 0, x.params.length)
    const names = Array.from({ length: arity }, (_, i) => x.params[i] ?? '_')
    const head =
      arity === 0 ? '{' : `{ ${names.map((n) => (n === '_' ? '_' : kotlinIdent(n))).join(', ')} ->`
    const block = x.stmts !== undefined && x.stmts.length > 0 ? planViewBlock(x.stmts) : undefined
    if (block === null) {
      const w = blockBodiedRenderCallbackWarning(where)
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      return `${head} }`
    }
    const types = names.map((_, i) => slot?.params[i] ?? x.paramTypes?.[i])
    const params = names.map((n, i) => [n, types[i]] as const).filter(([n]) => n !== '_')
    if (block !== undefined) {
      const lines = withKotlinLocals(params, () => emitKotlinViewBlock(block, indent + 2))
      return `${head}\n${lines.join('\n')}\n${base}}`
    }
    const body = withKotlinLocals(params, () =>
      emitKotlinChild({ kind: 'expr', expr: unparenExpr(x.body) }, indent + 2),
    )

    return `${head}\n${pad}${body}\n${base}}`
  }
  const forwarded = activeSlotRefKotlin(x)
  if (forwarded !== undefined) return kotlinIdent(forwarded.name)
  if (isViewHelperRefKotlin(x)) {
    // Passed by reference (`render={rowsView}`), the helper renders where the slot does: checked here, inside the
    // frames the component puts around that slot (`withSlotScrollFrames`).
    viewHelperScrollHazards(x.name)
    // Wrapped, never `::renderRow` — the Compose compiler rejects a function
    // reference to a @Composable.
    const h = _viewHelpersKotlin.get(x.name)!
    // The lambda must name every parameter the SLOT passes, even when the
    // helper takes fewer (JS ignores extra arguments) — the same padding the
    // inline-arrow branch above does. `{ a0 -> cell(a0) }` handed to a
    // `@Composable (User, Int) -> Unit` slot is a kotlinc arity error.
    const arity = Math.max(slot?.params.length ?? 0, h.params.length)
    const args = Array.from({ length: arity }, (_, i) => (i < h.params.length ? `a${i}` : '_'))
    const callArgs = args.filter((a) => a !== '_')

    return arity === 0
      ? `{ ${kotlinIdent(h.name)}() }`
      : `{ ${args.join(', ')} -> ${kotlinIdent(h.name)}(${callArgs.join(', ')}) }`
  }
  if (isViewShaped(x) || kotlinCallRendersView(x)) {
    return `{\n${pad}${emitKotlinChild({ kind: 'expr', expr: x }, indent + 2)}\n${base}}`
  }
  const w = unlowerableRenderValueWarning(where)
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)

  return emitKotlinExpr(x, indent)
}

function isKotlinSlotValue(value: ExprIR): boolean {
  const x = value.kind === 'paren' ? value.inner : value
  if (isRenderArrow(x) || isViewShaped(x)) return true
  return isViewHelperRefKotlin(x)
}

/**
 * A helper function's PARAMETER type: an inline object shape names the data
 * class its call-site literal resolves to (see `namedInlineParamType`) rather
 * than a per-helper `PyreonHelpers<Param>` class the literal never constructs.
 */
function kotlinParamType(t: TypeIR, ctx: KotlinCtx | undefined, name: string): string {
  return kotlinType(
    namedInlineParamType(
      t,
      (fields) =>
        _structTypedKeyToName.get(structShapeKey(fields)) ??
        _structFieldsToName.get(
          fields
            .map((f) => f.name)
            .sort()
            .join(','),
        ),
      _synthExprStructs,
      _synthExprStructKeys,
    ),
    ctx,
    name,
  )
}

function emitKotlinFunction(d: Extract<DeclIR, { kind: 'function' }>, ctx: KotlinCtx): string {
  const outerFunctionName = _activeFunctionName
  _activeFunctionName = d.name
  try {
    // Any Kotlin function may throw — the error reaches its caller, as in JavaScript.
    return withKotlinThrowCtx('throws', () => emitJudged(d, () => emitKotlinFunctionBody(d, ctx)))
  } finally {
    _activeFunctionName = outerFunctionName
  }
}

function emitKotlinFunctionBody(d: Extract<DeclIR, { kind: 'function' }>, ctx: KotlinCtx): string {
  // `async` → fire-and-forget on the composition's coroutine scope (the Swift twin wraps in `Task`). Emit the body as a
  // plain synchronous block, then move it inside `pyreonAsyncScope.launch { … }`.
  if (d.async === true) {
    if (bodyReturnsValue(withoutReturnedValues(d.body, (e) => isSignalWrite(e, (name) => _kotlinExprInferCtx.signals.has(name))))) _pushKotlinEmitWarning(asyncValueReturnWarning(d.name))
    if (ctx.componentName === 'PyreonHelpers') {
      _pushKotlinEmitWarning(
        `async function \`${d.name}\` is a top-level helper: there is no composition scope to launch its coroutine on. Move it inside the component, or call it from an inline async handler.`,
      )
    } else {
      const only = d.body.length === 1 ? d.body[0]! : undefined
      const body: typeof d.body =
        only !== undefined && only.kind === 'return' && only.expr !== undefined
          ? [{ kind: 'expr', expr: only.expr }]
          : d.body
      // The body moves inside `launch { … }`, where a bare `return` is prohibited (it would target the enclosing
      // composable), so an early return is emitted as `return@launch`.
      const sync = emitKotlinFunction(
        { ...d, async: false, returnType: { kind: 'unknown' }, body },
        { ...ctx, lambdaLabel: 'launch' },
      )
      const m = /^(fun [^\n]*\{)\n([\s\S]*)\n {2}\}$/.exec(sync)
      if (m !== null) {
        _hasAsyncHandler = true
        const inner = m[2]!.split('\n').map((l) => `  ${l}`).join('\n')
        // A fallible await (a request) must not escape `launch`: uncaught there it crashes the app.
        const launched =
          bodyAwaitsFallible(d.body, isThrowingPluginExpr) || statementsThrowUncaught(d.body, _kotlinThrowingFns)
          ? `      try {\n${indentLines(inner, 4)}\n      } ${KOTLIN_UNHANDLED_ASYNC}`
          : inner

        return `${m[1]}\n    ${PYREON_ASYNC_SCOPE}.launch {\n${launched}\n    }\n  }`
      }

      return sync
    }
  }
  // A function whose whole body returns a view is a composable — see
  // render-slots.ts. As a plain `fun` it could not call `Text` at all.
  const vh = viewHelperFromDecl(d)
  if (vh !== null) return emitKotlinViewHelper(vh, '', 2, ctx)
  const params = d.params
    .map((p) => {
      // A default of an enum parameter (`m: Mode = 'grid'`) is written into that enum: its case (#4972).
      const dflt =
        p.defaultValue === undefined
          ? ''
          : ` = ${namedEnum(p.type, _enumTypingKotlin) !== undefined ? emitKotlinAgainst(p.type, p.defaultValue, 0) : emitKotlinExpr(p.defaultValue, 0)}`

      return `${kotlinIdent(p.name)}: ${kotlinParamType(p.type, ctx, p.name)}${dflt}`
    })
    .join(', ')

  // Register PARAM types in the infer ctx for the body emit — the Swift
  // twin's paramSaved: a `n: Double` fn param otherwise infers unknown, so
  // a count-loop over it cannot wrap its Double bound (`0 until n`).
  let prevReturnType: TypeIR | undefined
  let prevReturnsFromTyped = false
  const kParamSaved = d.params.map((p) => ({
    name: p.name,
    had: _kotlinExprInferCtx.locals.has(p.name),
    prev: _kotlinExprInferCtx.locals.get(p.name),
  }))
  for (const p of d.params) _kotlinExprInferCtx.locals.set(p.name, p.type)
  const kParamRestore = (): void => {
    _currentReturnTypeKotlin = prevReturnType
    _returnsFromTypedFunctionKotlin = prevReturnsFromTyped
    for (const sv of kParamSaved) {
      if (sv.had) _kotlinExprInferCtx.locals.set(sv.name, sv.prev!)
      else _kotlinExprInferCtx.locals.delete(sv.name)
    }
  }
  // An ANONYMOUS object return type is not representable coherently: the
  // return-type render synthesizes a data class from the enclosing name
  // (`PyreonHelpersData`) while the returned literal synthesizes its own
  // (`__Obj0`), so the emit is `fun pair(…): PyreonHelpersData = __Obj0(…)` —
  // two identical data classes and a "return type mismatch" from kotlinc.
  // Warn rather than guess which name wins: NAMING the type is a one-line
  // source fix that makes both halves agree, and it is what PMTC resolves
  // best anyway (a named object shape in the same file becomes one struct).
  // Swift is unaffected — it emits a tuple, which is valid there.
  if (d.returnType.kind === 'object') {
    _pushKotlinEmitWarning(
      `Function \`${d.name}\` returns an ANONYMOUS object type, which Kotlin cannot represent coherently — the return type and the returned value synthesize two different data classes, so the emit does not compile ("return type mismatch"). Declare a named shape (\`interface ${d.name.charAt(0).toUpperCase() + d.name.slice(1)}Result { … }\`) and annotate the return with it.`,
    )
  }
  // Kotlin function return-type clause. Unknown return type degrades
  // to `Unit` (void); a known return type emits as `: T`.
  const retType = d.returnType.kind === 'unknown' ? '' : `: ${kotlinType(d.returnType, ctx)}`
  prevReturnType = _currentReturnTypeKotlin
  prevReturnsFromTyped = _returnsFromTypedFunctionKotlin
  _currentReturnTypeKotlin = d.returnType.kind === 'unknown' ? undefined : d.returnType
  _returnsFromTypedFunctionKotlin = true
  if (d.body.length === 1 && d.body[0]!.kind === 'return' && d.body[0]!.expr !== undefined) {
    const conciseExpr = (d.body[0]! as { expr: ExprIR }).expr
    const concise = kotlinAtStringPosition(
      _currentReturnTypeKotlin,
      conciseExpr,
      kotlinIntoEnum(_currentReturnTypeKotlin, conciseExpr, 0) ??
        withEnumReturnCtxKotlin(() =>
          withExpectedTypeKotlin(unparenExpr(conciseExpr).kind === 'object' ? _currentReturnTypeKotlin : undefined, () => emitKotlinExpr(conciseExpr, 0)),
        ),
    )
    // An expression that LOWERS to an assignment (`.set` / `.update` on
    // a signal or store field → `x = v`) cannot use the
    // expression-body form — Kotlin assignments are statements, so
    // `fun reset() = count = 0` is a syntax error. Pre-existing gap
    // exposed the moment a fixture used an expression-body arrow for a
    // mutation (`const reset = () => count.set(0)`); all earlier
    // fixtures used block bodies. Block form is always-correct here.
    if (kotlinExprIsAssignment(concise)) {
      kParamRestore()
      return `fun ${kotlinIdent(d.name)}(${params})${retType} {\n    ${concise}\n  }`
    }
    kParamRestore()

    return `fun ${kotlinIdent(d.name)}(${params})${retType} = ${concise}`
  }
  // `= expr` above takes its type from the value; a block body needs it written.
  const isFunction = (value: ExprIR, isOwn: (name: string) => boolean): boolean => exprIsFunctionValued(value, (ref) => !isOwn(ref.name) && isFunctionInScope(ref.name, ref), _kotlinExprInferCtx)
  if (d.returnType.kind === 'unknown' && returnsFunction(d, isFunction)) _pushKotlinEmitWarning(functionResultWarning(d.name, 'Android'))
  // Multi-statement block body. Unlike the concise `= expr` form (which
  // Kotlin type-infers) and the unwrapped-assignment form (which returns
  // Unit), a value-returning block body MUST declare its return type —
  // `fun f() { … return x }` with no `: T` is a kotlinc error (`Unit`
  // expected). When the TS source didn't declare one, INFER it from the
  // body's first value-`return` (`function double(n) { return n * 2 }`
  // → `: Int`); `inferReturnType` yields `unknown` for a void body or an
  // un-inferable return, leaving the clause off (correct — void → Unit).
  let blockRet = d.returnType
  if (blockRet.kind === 'unknown' && ctx.inferCtx !== undefined) {
    blockRet = inferReturnType(d.params, d.body, ctx.inferCtx)
  }
  const blockRetType = blockRet.kind === 'unknown' ? '' : `: ${kotlinType(blockRet, ctx)}`
  // Seed this function's LOCAL `const`/`let` types into the infer ctx so a later
  // type-dependent emit in the body resolves them (named-handler analog of the
  // inline seeding in emitKotlinAction). Restored after. Mirror of the Swift
  // function-decl seeding.
  const savedLocals = seedHandlerLocals(d.body, _kotlinExprInferCtx)
  const bodyLines = emitKotlinStmtLines(d.body, 4, ctx).join('\n')
  _kotlinExprInferCtx.locals = savedLocals
  kParamRestore()

  return `fun ${kotlinIdent(d.name)}(${params})${blockRetType} {\n${bodyLines}\n  }`
}

/**
 * Emit a CONDITION expression with optional-truthiness lowering. Kotlin's `if`
 * condition must be `Boolean`; JS coerces an optional to truthy-when-present
 * (and `!optional` truthy-when-absent). So a bare nullable `t` → `t != null`, a
 * `!t` → `t == null`, everything else verbatim. `emit` is the caller's expr
 * emitter (`emitKotlinExpr` for ternary / `&&` / `if` / `while`; the accessor-
 * aware `emitKotlinSignalRead` for `<Show when>`). Mirror of `swiftCondition`.
 */
function kotlinCondition(e: ExprIR, emit: (x: ExprIR) => string): string {
  const absent = kotlinAbsentTest(e, emit)
  if (absent !== undefined) return absent
  // `if (v && v.length > 1)`: as a condition, a truthiness `&&` / `||` that narrows is its ternary (#5078).
  const narrowing = narrowingLogical(e, _kotlinExprInferCtx, _activePropsParamName, true, kotlinStaleSink)
  if (narrowing !== null && kotlinNeedsNarrowingTernary(narrowing)) return emit(narrowing)
  // JS truthiness on an optional string / number / boolean — see the Swift
  // twin. A stable identifier keeps the explicit `x != null && …` form so the
  // branch still smart-casts it.
  const t = truthinessFor(e, _kotlinExprInferCtx, _activePropsParamName)
  if (t !== null && t.truth !== null) {
    return kotlinTruthOf(optionalTruthTest(t.subject, t.presentWhenTrue, t.unwrapped), emit)
  }
  const c = classifyOptionalCondition(e, _kotlinExprInferCtx)
  if (c !== null && e.kind !== 'comparison') noteTruthTest(c.argument ?? e, c.form === 'absent', true)
  if (c?.form === 'absent') return `${emit(c.argument)} == null`
  if (c?.form === 'present') return `${emit(c.argument ?? e)} != null`
  // A non-optional string or number is coerced too: `''`, `0` and `NaN` are falsy (truthiness.ts). A plain boolean
  // is its own condition.
  const test = truthTest(e, _kotlinExprInferCtx)
  if (test !== null && !(test.kind === 'boolean' && !test.optional)) return kotlinTruthOf(test, emit)

  return emit(e)
}

/**
 * The truth of an always-absent value (a nil-only helper's result, `Nothing?`, nil-only.ts) and of its `!`, through
 * `pyreonIsAbsent`: kotlinc warns "condition is always 'true'" on `maybe(1L) == null`, and the build fails on warnings.
 */
function kotlinAbsentTest(e: ExprIR, emit: (x: ExprIR) => string): string | undefined {
  // `!x`, `!!x`, …: each `!` flips the test.
  let x = unparenExpr(e)
  let negated = false
  while (x.kind === 'unary' && x.op === '!') {
    negated = !negated
    x = unparenExpr(x.argument)
  }
  if (x.kind === 'literal' || nilOnlyKind(inferType(x, _kotlinExprInferCtx)) === undefined) return undefined

  return `${negated ? '' : '!'}pyreonIsAbsent(${emit(x)})`
}

/**
 * `kotlinTruth` over `test`, its subject emitted by `emit`. A local that is not a signal read is stable: the explicit
 * `x != null && …` form lets the branch smart-cast it.
 */
function kotlinTruthOf(test: TruthTest, emit: (x: ExprIR) => string): string {
  if (test.kind === 'presence') noteTruthTest(test.subject, !test.truthy, true)
  const x = test.subject
  const stable = x.kind === 'identifier' && !_signalNames.has(x.name)
  const path = isNarrowablePath(x, _activePropsParamName)
  const zero = kotlinZero(normalizeNumericAlias(unwrapOptionalType(inferType(x, _kotlinExprInferCtx))))

  return kotlinTruth(test, { raw: emit(x), path, stable, zero })
}

// Kotlin twin of emit-swift's `_typedClosureLet`: only a let-bound arrow
// (a standalone lambda, where kotlinc cannot infer param types) emits the
// typed `{ p: Pt -> }` form; callback arguments stay bare (call-site
// inference). Consumed by the first arrow emitted.
let _typedLambdaLet = false

function emitKotlinStatement(s: StatementIR, indent: number, ctx: KotlinCtx): string {
  switch (s.kind) {
    // Mirror of the Swift branch — `var`, since a later statement assigns it.
    // Kotlin's definite-assignment analysis accepts an uninitialised local
    // whose every path assigns before use.
    case 'declare':
      _kotlinExprInferCtx.locals.set(s.name, s.declaredType)
      _kotlinVarNames.add(s.name)
      // `let cb: () => string` is CALLED later (`cb()`), never read as a value.
      if (typeIsFunctionOrOptionalFunction(s.declaredType)) _functionNames.add(s.name)
      // An OPTIONAL starts as `undefined` on the web, so a path that never assigns it reads absent; Kotlin has no
      // implicit null (Swift's `var x: T?` does), and the bare declaration was "variable 'x' must be initialized".
      return `var ${kotlinIdent(s.name)}: ${kotlinType(s.declaredType, ctx)}${typeIsOptional(s.declaredType) ? ' = null' : ''}`
    case 'let':
      if (s.mutable === true) _kotlinVarNames.add(s.name)
      // Kotlin types a bare `null` as `Nothing?`, which only a binding that is never written can live with.
      if (s.declaredType === undefined && s.mutable === true && s.expr.kind === 'literal' && s.expr.value === null) {
        _emitWarnings.push(untypedNilLocalWarning(s.name))
      }
      if (bindsFunction(s)) {
        _functionNames.add(s.name)
        // A function's value: `::go` for a `fun`. An OPTIONAL annotation is kept (`var cb: (() -> String)? = ::go`), so a
        // later `cb = undefined` has a nullable binding to write; otherwise the reference types itself.
        if (refersToFunDecl(s.expr)) {
          const fnAnn =
            s.declaredType !== undefined && typeIsOptional(s.declaredType) ? `: ${kotlinType(s.declaredType, ctx)}` : ''

          return `${s.mutable ? 'var' : 'val'} ${kotlinIdent(s.name)}${fnAnn} = ${emitKotlinExpr(s.expr, indent)}`
        }
      }
    // `var` when a later `assign` reassigns this local (markReassigned-
    // LocalsMutable), else immutable `val`.
    {
      // Kotlin infers `List<Nothing>` for a bare `listOf()`, which then
      // rejects every add and every use as the declared element type. The
      // declaration's annotation is the only place that type exists.
      // A non-empty literal types itself and is left alone.
      // A `Double`-annotated local initialized with an INTEGER literal:
      // `const scale: Double = 1`. The literal's own value is integral, so
      // nothing about it says Double, and it emitted `1` — an Int, which
      // then poisons every expression it takes part in ("binary operator '*'
      // cannot be applied to operands of type 'Int' and 'Double'"). The
      // annotation is the only evidence, so emit the literal AS a Double.
      // Writing `1.0` in the source does not help: its VALUE is integral too.
      if (
        s.declaredType !== undefined &&
        // Either a resolved float number, or the `Double`/`Float` alias the
        // source spells directly — the annotation arrives as a typeRef here
        // because the alias is not resolved at this point.
        ((s.declaredType.kind === 'number' && s.declaredType.float === true) ||
          (s.declaredType.kind === 'typeRef' &&
            (s.declaredType.name === 'Double' || s.declaredType.name === 'Float'))) &&
        s.expr.kind === 'literal' &&
        typeof s.expr.value === 'number' &&
        Number.isInteger(s.expr.value)
      ) {
        const kw = s.mutable ? 'var' : 'val'
        return `${kw} ${kotlinIdent(s.name)} = ${wholeDoubleLiteral(s.expr.value)}`
      }
      const emptyLiteral =
        (s.expr.kind === 'array' && s.expr.elements.length === 0) ||
        (s.expr.kind === 'object' && s.expr.fields.length === 0)
      // A MUTATED empty array needs the mutable pair: `List` has no `add`,
      // and `listOf()` is immutable. `val` stays correct — it is the LIST
      // that mutates, not the binding, which is the idiomatic Kotlin form.
      if (
        emptyLiteral &&
        (s.mutable === true || kotlinListChanged(s)) &&
        s.declaredType !== undefined &&
        s.declaredType.kind === 'array' &&
        s.expr.kind === 'array'
      ) {
        const el = kotlinType(s.declaredType.element)
        return `${kotlinListKeyword(s)} ${kotlinIdent(s.name)}: MutableList<${el}> = mutableListOf()`
      }
      // A NON-empty array literal that is method-mutated: mutableListOf
      // infers its element type from the elements — no annotation needed.
      if (kotlinListChanged(s) && s.expr.kind === 'array' && s.expr.elements.length > 0) {
        // Reassigned as well (`xs.reverse(); xs = xs.concat(ys)`): a `var`, given a `MutableList` each time.
        const kw = kotlinListKeyword(s)
        // A spread is not an element: the list it builds, made mutable.
        if (s.expr.elements.some((el2) => el2.kind === 'spread')) return `${kw} ${kotlinIdent(s.name)} = (${emitKotlinExpr(s.expr, indent)}).toMutableList()`
        const els = s.expr.elements.map((el2) => emitKotlinExpr(el2, indent)).join(', ')

        return `${kw} ${kotlinIdent(s.name)} = mutableListOf(${els})`
      }
      // A NEW array from a call (`s.split(',')`, `xs.filter(f)`, `xs.map(f)`) that is then mutated: Kotlin's are
      // read-only `List`s with no `add`. Nothing else holds it, so a mutable copy is the same value.
      if (kotlinListChanged(s) && freshArrayCall(s.expr)) {
        return `${kotlinListKeyword(s)} ${kotlinIdent(s.name)} = (${emitKotlinExpr(s.expr, indent)}).toMutableList()`
      }
      // A declared OPTIONAL type over a non-optional value (`const m: string | null = n ?? null`, which emits `n`)
      // keeps its annotation: without it the local is a non-null `String`, and a later `m === null ? … : m` is
      // kotlinc's "elvis operator always returns the left operand".
      const keepsOptional =
        s.declaredType !== undefined &&
        typeIsOptional(s.declaredType) &&
        ((s.expr.kind === 'logical' && s.expr.op === '??' && s.expr.right.kind === 'literal' && s.expr.right.value === null) ||
          !typeIsOptional(inferType(s.expr, _kotlinExprInferCtx)))
      // An optional ENUM annotation over a String value keeps the binding a String (#4972): `String?`.
      const optionalEnumString =
        s.declaredType !== undefined && namedEnum(s.declaredType, _enumTypingKotlin) !== undefined && !enumTypeOfExpr(s.expr)
      const annType = optionalEnumString
          ? 'String?'
          : s.declaredType !== undefined
            ? kotlinType(s.declaredType)
            : ''
      // (Its value is an optional string now that `flag ? undefined : 'off'` is typed, so it is kept for the enum too.)
      const ann =
        (emptyLiteral || keepsOptional || (optionalEnumString && typeIsOptional(s.declaredType!))) && s.declaredType !== undefined
          ? `: ${annType}`
          : ''
      const prevTyped = _typedLambdaLet
      if (s.expr.kind === 'arrow') _typedLambdaLet = true
      // The annotation steers an object/array literal to its named struct —
      // mirror of the Swift let emit (see there for the two failure shapes).
      const steer =
        s.declaredType !== undefined && (s.expr.kind === 'object' || s.expr.kind === 'array')
          ? s.declaredType
          : undefined
      try {
        const value = withExpectedTypeKotlin(steer, () => emitKotlinExpr(s.expr, indent))
        return `${s.mutable ? 'var' : 'val'} ${kotlinIdent(s.name)}${ann} = ${kotlinAtStringPosition(s.declaredType, s.expr, value)}`
      } finally {
        _typedLambdaLet = prevTyped
      }
    }
    case 'assign': {
      warnPropertyWriteClash(s.target, s.op, s.value, _kotlinExprInferCtx)
      const value = kotlinElementWrite(s.target, s.op, s.value, indent) ?? emitKotlinExpr(s.value, indent)
      // A plugin that owns the assignment's receiver may re-spell the VALUE (a Double-typed
      // config property takes a Double: a whole-number literal or an Int expression would not compile).
      const coerced =
        lowerPluginAssignValue(
          { target: s.target, op: s.op, value: s.value, emitted: value },
          'kotlin',
          _pluginScope,
          () => kotlinEmitContext(indent),
        ) ?? value
      const target = emitKotlinExpr(s.target, indent)
      // A list local changed in place is a `MutableList`: a new value assigned to it is made one (a copy, as the web's
      // `xs = xs.concat(ys)` is a new array).
      const lists = assignedLets.get(s)
      if (s.op === '=' && lists !== undefined && lists.length > 0 && lists.every(kotlinLetIsMutableList)) return `${target} = (${coerced}).toMutableList()`
      // `x += y` over two integers through the overflow-safe helper, as the binary operator is (Kotlin's wraps).
      if (coerced === value && s.op.length === 2 && kotlinNumericKind(s.target) === 'int' && kotlinNumericKind(s.value) === 'int') {
        const helper = integerOpHelper(s.op[0]!, s.target, s.value)
        if (helper !== undefined) return `${target} = ${helper}(${target}, ${value})`
      }

      return `${target} ${s.op} ${coerced}`
    }
    case 'return': {
      // K2: emit `return@<label> expr` inside labeled lambda contexts
      // (e.g. multi-statement `derivedStateOf { … }` bodies) so kotlinc
      // doesn't reject with "'return' is prohibited here".
      const keyword = ctx.lambdaLabel ? `return@${ctx.lambdaLabel}` : 'return'
      if (s.expr === undefined) return keyword
      // Kotlin does not widen `0` to a Double result.
      const ex = _returnsFromTypedFunctionKotlin ? asFloatLiteral(s.expr, _currentReturnTypeKotlin) : s.expr
      // A returned object literal takes the enclosing function's declared struct;
      // a returned string LITERAL takes its declared ENUM. Mirror of the Swift
      // branch — kotlinc rejects the raw string with "return type mismatch:
      // expected 'Side', actual 'String'".
      // A returned String (not a case literal) from a function declared to return an enum is looked up by its raw value.
      const intoEnum = _returnsFromTypedFunctionKotlin ? kotlinIntoEnum(_currentReturnTypeKotlin, ex, indent) : undefined
      if (intoEnum !== undefined) return `${keyword} ${intoEnum}`

      const value = withEnumReturnCtxKotlin(() => withExpectedTypeKotlin(unparenExpr(ex).kind === 'object' ? _currentReturnTypeKotlin : undefined, () => emitKotlinExpr(ex, indent)))
      // `return n.set(1)` is an assignment, which is a statement in Kotlin and gives no value.
      if (kotlinExprIsAssignment(value)) return `${value}\n${' '.repeat(indent)}${keyword}`

      return `${keyword} ${value}`
    }
    case 'expr':
      // A bare `i++` / `i--` STATEMENT is side-effect-only → `i += 1` /
      // `i -= 1` (uniform with Swift). The general `update` expr emit returns
      // the OLD value (value-position form) and mis-compiles as a statement.
      if (s.expr.kind === 'update') {
        const target = emitKotlinExpr(s.expr.argument, indent)
        if (kotlinNumericKind(s.expr.argument) === 'int') {
          return `${target} = ${s.expr.op === '++' ? 'pyreonAdd' : 'pyreonSub'}(${target}, 1L)`
        }

        return `${target} ${s.expr.op === '++' ? '+=' : '-='} 1`
      }
      // A statement discards its value: an in-place method on it takes the plain mutating form (`xs.reverse()`), not
      // the value form (`run { xs.reverse(); xs }`).
      _discardedKotlin.add(unparenExpr(s.expr))
      // A bare `arr.sort(cmp)` STATEMENT on a receiver that is not a `MutableList` local (in-place-methods.ts) sorts in
      // place too: the mutating `sortWith`, not the value-position `sortedWith` whose result a statement discards
      // (the array stayed unsorted, silently). Mirror of Swift.
      if (
        s.expr.kind === 'call' &&
        s.expr.callee.kind === 'member' &&
        s.expr.callee.property === 'sort'
      ) {
        const obj = emitKotlinExpr(s.expr.callee.object, indent)
        const out = emitKotlinExpr(s.expr, indent)
        if (out.startsWith(`${obj}.sortedWith(`))
          return `${obj}.sortWith(${out.slice(obj.length + '.sortedWith('.length)}`

        return out
      }

      return emitKotlinExpr(s.expr, indent)
    case 'if': {
      const pad = ' '.repeat(indent)
      let { then, elseBody } = s
      // An optional kotlinc cannot smart-cast, read by the narrowed body:
      // bind it once with `when (val x = …)` — see optional-narrowing.ts.
      {
        const probe = narrowingFor(s.cond, _kotlinExprInferCtx, _activePropsParamName)
        if (probe === null) {
          warnNonPathSubjectKotlin(
            s.cond,
            [...stmtExprs(s.then), ...stmtExprs(s.elseBody ?? [])],
            indent,
          )
        }
        const narrowedBody =
          probe === null ? undefined : probe.presentWhenTrue ? s.then : s.elseBody
        const otherBody = probe === null ? undefined : probe.presentWhenTrue ? s.elseBody : s.then
        const plan =
          narrowedBody === undefined ? null : planKotlinNarrowing(s.cond, stmtExprs(narrowedBody), narrowedBody)
        if (plan !== null && narrowedBody !== undefined) {
          const rewritten = narrowStmts(narrowedBody, plan.n.subject, plan.binder)
          if (rewritten === null) warnUnnarrowableKotlin(plan.n, indent)
          else if (readsName(rewritten, plan.binder)) {
            const inner = withKotlinLocals([[plan.binder, plan.n.unwrapped]], () =>
              emitKotlinStmtLines(rewritten, indent + 4, ctx).join('\n'),
            )
            const otherLines =
              otherBody === undefined
                ? ''
                : emitKotlinStmtLines(otherBody, indent + 4, ctx).join('\n')

            return (
              `when (val ${kotlinIdent(plan.binder)} = ${kotlinBoundSubject(plan.n, indent)}) {\n` +
              `${pad}  null -> {${otherLines === '' ? '}' : `\n${otherLines}\n${pad}  }`}\n` +
              `${pad}  else -> {\n${inner}\n${pad}  }\n${pad}}`
            )
          } else if (plan.n.presentWhenTrue) then = rewritten
          else elseBody = rewritten
        }
      }
      const cond = kotlinCondition(s.cond, (x) => emitKotlinExpr(x, indent))
      // Mirror of the Swift if-let narrowing, for the EMITTER's own eyes:
      // kotlinc smart-casts a val local inside `if (token != null)` by
      // language rule, but OUR type-dependent emits (struct-literal field
      // synthesis, optional-interpolation guards) consult the infer ctx —
      // narrow the bare-identifier optional for the then-body so they see
      // the non-null type (restored after).
      const optC = classifyOptionalCondition(s.cond, _kotlinExprInferCtx)
      const narrowName =
        optC?.form === 'present'
          ? s.cond.kind === 'identifier'
            ? s.cond.name
            : optC.argument?.kind === 'identifier'
              ? optC.argument.name
              : undefined
          : undefined
      const narrowPrev =
        narrowName !== undefined ? _kotlinExprInferCtx.locals.get(narrowName) : undefined
      if (narrowName !== undefined && narrowPrev !== undefined) {
        _kotlinExprInferCtx.locals.set(narrowName, unwrapOptionalType(narrowPrev))
      }
      let thenLines: string
      try {
        thenLines = emitKotlinStmtLines(then, indent + 2, ctx).join('\n')
      } finally {
        if (narrowName !== undefined && narrowPrev !== undefined) {
          _kotlinExprInferCtx.locals.set(narrowName, narrowPrev)
        }
      }
      const head = `if (${cond}) {\n${thenLines}\n${pad}}`
      if (!elseBody) return head
      const elseLines = emitKotlinStmtLines(elseBody, indent + 2, ctx).join('\n')

      return `${head} else {\n${elseLines}\n${pad}}`
    }
    case 'while': {
      const pad = ' '.repeat(indent)
      const cond = kotlinCondition(s.cond, (x) => emitKotlinExpr(x, indent))
      const lines = emitKotlinStmtLines(s.body, indent + 2, ctx).join('\n')
      // Loop label — Kotlin spells it `outer@ while … { break@outer }`.
      const lbl = s.label !== undefined ? `${kotlinIdent(s.label)}@ ` : ''

      return `${lbl}while (${cond}) {\n${lines}\n${pad}}`
    }
    case 'for-of': {
      const pad = ' '.repeat(indent)
      const iter = emitKotlinExpr(s.iterable, indent)
      // The item carries the iterated array's element type in the body, so a
      // narrowing guard over `item.field` can see that it is optional. Mirror
      // of the Swift for-of.
      const iterT = inferType(s.iterable, _kotlinExprInferCtx)
      const hadItem = _kotlinExprInferCtx.locals.has(s.item)
      const prevItem = _kotlinExprInferCtx.locals.get(s.item)
      if (iterT.kind === 'array') _kotlinExprInferCtx.locals.set(s.item, iterT.element)
      const lines = emitKotlinStmtLines(s.body, indent + 2, ctx).join('\n')
      if (hadItem) _kotlinExprInferCtx.locals.set(s.item, prevItem!)
      else _kotlinExprInferCtx.locals.delete(s.item)
      const lbl2 = s.label !== undefined ? `${kotlinIdent(s.label)}@ ` : ''

      return `${lbl2}for (${kotlinIdent(s.item)} in ${iter}) {\n${lines}\n${pad}}`
    }
    case 'break':
      // Plain or labeled — pre-fix these warn-DROPPED (a semantic
      // mis-emit: the loop ran every iteration where JS would exit).
      return s.label !== undefined ? `break@${kotlinIdent(s.label)}` : 'break'
    case 'continue':
      return s.label !== undefined ? `continue@${kotlinIdent(s.label)}` : 'continue'
    case 'for-range': {
      // Canonical count-loop. Step 1 → `F until T` / `F..T` (inclusive);
      // a literal step > 1 appends `step K`. Ranges keep break/continue.
      const pad = ' '.repeat(indent)
      const fromT = inferType(s.from, _kotlinExprInferCtx)
      const fromRaw = emitKotlinExpr(s.from, indent)
      const fromIsFloat =
        (fromT.kind === 'number' && fromT.float === true) ||
        (fromT.kind === 'typeRef' && (fromT.name === 'Double' || fromT.name === 'Float'))
      // A float FROM bound cannot seed an IntRange — `Double downTo Int` does
      // not resolve, and `0.5..n` is a ClosedFloatingPointRange with an
      // ambiguous iterator. Int walk by contract (identity for
      // integral-valued Doubles); descending starts at floor(f), ascending
      // at ceil(f).
      const from = fromIsFloat
        ? s.down === true
          ? `Math.floor(${fromRaw}).toInt()`
          : `Math.ceil(${fromRaw}).toInt()`
        : fromRaw
      const toT = inferType(s.to, _kotlinExprInferCtx)
      const toRaw = emitKotlinExpr(s.to, indent)
      // A Double bound cannot form an IntRange. JS `i < n` trips ceil(n)
      // times for fractional n (identity for integral); the INCLUSIVE
      // `i <= n` trips floor(n)+1 — both wrap toInt on the right rounding.
      const toIsFloat =
        (toT.kind === 'number' && toT.float === true) ||
        (toT.kind === 'typeRef' && (toT.name === 'Double' || toT.name === 'Float'))
      // Descending mirror of the rounding: exclusive `i > n` bottoms out at
      // floor(n)+1 (the `+ 1` is added in the range below), inclusive `i >= n`
      // reaches down to ceil(n).
      const to = toIsFloat
        ? s.down === true
          ? s.inclusive === true
            ? `Math.ceil(${toRaw}).toInt()`
            : `Math.floor(${toRaw}).toInt()`
          : s.inclusive === true
            ? `Math.floor(${toRaw}).toInt()`
            : `Math.ceil(${toRaw}).toInt()`
        : toRaw
      // The counter is an Int local in the body's scope — registering it
      // lets type-gated lowerings coerce (`Tick(value = i)` into a Double
      // field, `bh * i` against a Double). Mirror of the Swift count-loop.
      const hadI = _kotlinExprInferCtx.locals.has(s.item)
      const prevI = _kotlinExprInferCtx.locals.get(s.item)
      _kotlinExprInferCtx.locals.set(s.item, { kind: 'number' })
      const lines = emitKotlinStmtLines(s.body, indent + 2, ctx).join('\n')
      if (hadI) _kotlinExprInferCtx.locals.set(s.item, prevI!)
      else _kotlinExprInferCtx.locals.delete(s.item)
      // Kotlin `downTo` is inclusive-only — an exclusive descending bound
      // (`i > n`) shifts to `downTo (n + 1)`.
      const range =
        s.down === true
          ? s.inclusive === true
            ? `${from} downTo ${to}`
            : `${from} downTo (${to} + 1)`
          : s.inclusive === true
            ? `${from}..${to}`
            : `${from} until ${to}`
      const stepPart = s.step !== undefined ? ` step ${emitKotlinExpr(s.step, indent)}` : ''

      return `for (${kotlinIdent(s.item)} in ${range}${stepPart}) {\n${lines}\n${pad}}`
    }
    case 'do-while': {
      const pad = ' '.repeat(indent)
      const cond = kotlinCondition(s.cond, (x) => emitKotlinExpr(x, indent))
      const lines = emitKotlinStmtLines(s.body, indent + 2, ctx).join('\n')

      return `do {\n${lines}\n${pad}} while (${cond})`
    }
    case 'switch': {
      const pad = ' '.repeat(indent)
      if (s.cases.some((c) => breaksSwitch(c.body))) {
        _pushKotlinEmitWarning(
          'A `break` inside an `if` in a `case` ends the `switch` on the web; Kotlin\'s `when` has no `break`, so on Android it ends the loop around the `switch`, or does not compile. Put what follows it in the case into an `else`.',
        )
      }
      const disc = emitKotlinExpr(s.discriminant, indent)
      const discT = inferType(s.discriminant, _kotlinExprInferCtx)
      const discEnumName =
        discT.kind === 'typeRef' && _enumNames.has(discT.name) ? discT.name : undefined
      const caseLines = s.cases
        .map((c) => {
          const bodyLines = emitKotlinStmtLines(c.body, indent + 4, ctx).join('\n')
          const body = bodyLines.length > 0 ? `{\n${bodyLines}\n${pad}  }` : '{}'
          if (c.tests.length === 0) return `${pad}  else -> ${body}`
          // ENUM-typed discriminant: emit the case LABELS with the
          // active-enum context set so string-literal tests rewrite to
          // `Status.case` — a raw `"busy" ->` against an enum subject is
          // a kotlinc "incompatible types" error. Labels ONLY — case
          // BODIES must keep string literals as strings.
          const prevEnum = _activeEnumType
          if (discEnumName !== undefined) _activeEnumType = discEnumName
          const labels = c.tests.map((t) => emitKotlinExpr(t, indent)).join(', ')
          _activeEnumType = prevEnum

          return `${pad}  ${labels} -> ${body}`
        })
        .join('\n')
      // Kotlin `when` as a STATEMENT need not be exhaustive — no forced else.
      return `when (${disc}) {\n${caseLines}\n${pad}}`
    }
    case 'throw': {
      if (_kotlinThrowCtx === 'none') _pushKotlinEmitWarning(uncaughtThrowWarning('A `throw`'))
      if (s.rethrow !== undefined) return `throw ${kotlinIdent(s.rethrow)}`
      _needsKotlinThrown = true

      return `throw PyreonThrown(${emitKotlinExpr(s.message ?? { kind: 'literal', value: '' }, indent)}${s.raw === true ? ', raw = true' : ''})`
    }
    case 'try': {
      const pad = ' '.repeat(indent)
      const caught = s.catchBody !== undefined
      const bodyLines = withKotlinThrowCtx(caught ? 'do' : _kotlinThrowCtx, () =>
        emitKotlinStmtLines(s.body, indent + 2, ctx).join('\n'),
      )
      let out = `try {\n${bodyLines}\n${pad}}`
      if (caught) {
        const binder = s.catchParam !== undefined ? kotlinIdent(s.catchParam) : anonymousCatchBinder(s.catchBody)
        // A catch-all inside a coroutine must not swallow its cancellation, or a disposed composition's work keeps
        // running. Only a body that suspends can be cancelled there.
        const cancel = containsAwait(s.body)
          ? `${pad}  if (${binder} is kotlin.coroutines.cancellation.CancellationException) throw ${binder}\n`
          : ''
        const catchLines = emitKotlinStmtLines(s.catchBody!, indent + 2, ctx).join('\n')
        out += ` catch (${binder}: Exception) {\n${cancel}${catchLines}\n${pad}}`
      }
      if (s.finallyBody !== undefined) {
        const finallyLines = withKotlinThrowCtx('none', () =>
          emitKotlinStmtLines(s.finallyBody!, indent + 2, ctx).join('\n'),
        )
        out += ` finally {\n${finallyLines}\n${pad}}`
      }

      return out
    }
  }
}

/**
 * Exported for unit-testable coverage of the TS→Kotlin type mapper
 * surface (roadmap PR 5a). Internal callers should still go through
 * `emitKotlin()` for the full component-level emit.
 */
/**
 * Predicate: is this type natively Saveable by Compose's
 * `rememberSaveable` without a custom Saver? Native types are:
 *   - primitives (Int, Long, Float, Double, Boolean, String, Char)
 *   - known enums (G6 emit produces `enum class X` which is
 *     bundleable via the enum's name/ordinal)
 *   - Optional<T> where T is native (`T | null` / `T | undefined`)
 *
 * Non-native types (arrays of data classes, nested objects, mixed
 * unions) need a custom Saver — Phase 2's Compose Saver glue emits
 * a kotlinx-serialization JSON-backed `Saver<T, String>` for those.
 *
 * Mirror of emit-swift.ts's `isAppStorageNativeType`. The two
 * predicates are structurally similar but reflect each platform's
 * native-saveable type set (which differ slightly — Compose's
 * Bundle accepts more types than @AppStorage's UserDefaults).
 */
function isRememberSaveableNativeType(t: TypeIR): boolean {
  switch (t.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      return true
    case 'typeRef':
      return t.args.length === 0 && _enumNames.has(t.name)
    case 'union': {
      const nulls = t.branches.filter((b) => b.kind === 'null' || b.kind === 'undefined').length
      const others = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
      return nulls > 0 && others.length === 1 && isRememberSaveableNativeType(others[0]!)
    }
    default:
      return false
  }
}

export function kotlinType(t: TypeIR, ctx?: KotlinCtx, signalName?: string): string {
  switch (t.kind) {
    case 'number':
      // Fractional → Double; integer → Long. NOT `Int`: Swift's `Int` is
      // 64-bit on every Apple target, so an `Int` here made the SAME source
      // hold a narrower value on Android — any integer past 2147483647 (an
      // epoch-milliseconds timestamp, a snowflake id) failed to DECODE from
      // JSON and overflowed in arithmetic, on one platform only. Positions
      // whose Kotlin API is Int-only convert at the call (`kotlinIntArg` /
      // `kotlinLongOf`).
      return t.float === true ? 'Double' : KOTLIN_INT
    case 'string':
      return 'String'
    case 'boolean':
      return 'Boolean'
    case 'map':
      return `MutableMap<${kotlinType(t.key, ctx)}, ${kotlinType(t.value, ctx)}>`
    case 'set':
      return `MutableSet<${kotlinType(t.element, ctx)}>`
    case 'array':
      return `List<${kotlinType(t.element, ctx, signalName)}>`
    case 'object': {
      // Anonymous object types are synthesized as named data classes per
      // component. Class name derives from the component + signal name:
      // `Sum` + `items` → `SumItem`. Idempotent across decls in the same
      // component (same shape ⇒ same name). NESTED object / array-of-object
      // fields recurse into their OWN data class (`Profile` + `meta` →
      // `ProfileMeta`) and the field is rewritten to a typeRef — without the
      // rewrite `emitKotlinDataClass` renders the nested object as `Any`,
      // which is NOT `@Serializable` and breaks a real Android build.
      // A shape the file already names — declared, lifted from a prop, or
      // synthesized earlier — IS that type. Synthesizing a second class for it
      // gave one value two nominal types (`GetItemDataData` vs
      // `GetItemDataChildrenData`), which kotlinc rejects at the first place
      // the two meet. Mirrors emit-swift's `swiftType` object case.
      const known = knownKotlinShape(t)
      if (known !== undefined) return known
      // A position that passes no context still sits inside the component being emitted (a lambda parameter, a
      // local's annotation, a `JSON.parse<…>` target): the shape is one of that component's data classes, spliced in
      // when the component finishes if it was synthesized after the class list was written.
      const synthCtx = ctx ?? (_typeSynthesisSuppressedKotlin ? undefined : _componentSynthKotlin)
      if (synthCtx === undefined) {
        if (t.fields.length > 0 && !_typeSynthesisSuppressedKotlin) {
          const message = inlineObjectTypeWarningKotlin(t)
          if (!_emitWarnings.includes(message)) _emitWarnings.push(message)
        }

        return 'Any'
      }

      return registerKotlinSynthClass(
        t,
        synthCtx,
        synthesizeDataClassName(synthCtx.componentName, signalName),
      )
    }
    case 'null':
    case 'undefined':
      // Bare null/undefined outside a union — Kotlin has no first-class
      // null type; degrade to `Any?`.
      return 'Any?'
    case 'union':
      return kotlinUnionType(t.branches, ctx, signalName)
    case 'typeRef': {
      // `Foo` → `Foo`; `Array<T>` → `List<T>` (Kotlin's stdlib uses
      // List/Set/Map for these). Other typeRefs pass through verbatim.
      if (t.name === 'Array' && t.args.length === 1) {
        return `List<${kotlinType(t.args[0]!, ctx, signalName)}>`
      }
      if (t.name === 'Promise' && t.args.length === 1) {
        // Kotlin's coroutines model — Promise<T> ≈ suspend function
        // returning T, OR Deferred<T> from kotlinx.coroutines. PR 5e
        // (async) decides; for now emit `Deferred<T>` as the closest
        // shape.
        return `Deferred<${kotlinType(t.args[0]!, ctx, signalName)}>`
      }
      // A service `error` (see infer-type.ts `ERROR_OBJECT`) is `Throwable?`
      // on Android — `kotlin.Error` is a narrower subclass the runtime never
      // declares.
      if (
        t.name === 'Error' &&
        t.args.length === 0 &&
        !_declaredStructs.some((st) => st.name === 'Error')
      )
        return 'Throwable'
      // `SseEvent<T>` (`@pyreon/http/stream`) is the native stream runtime's
      // `PyreonSseEvent<T>` — same three fields, same meaning.
      if (t.name === 'SseEvent' && t.args.length === 1) {
        return `PyreonSseEvent<${kotlinType(t.args[0]!, ctx, signalName)}>`
      }
      // The cross-target `Int` (`type Int = number`) is PMTC's integer, which is `Long` on Kotlin for the reason the
      // `number` case gives: Swift's `Int` is 64-bit. Spelled verbatim it was the 32-bit `kotlin.Int`, so the integer
      // literals and `number` values PMTC emits as `Long` (`qty = 1L`, `row.qty + 1L`) failed to compile against it.
      if (t.name === 'Int' && t.args.length === 0 && !_declaredStructs.some((st) => st.name === 'Int')) return KOTLIN_INT
      // A name that is not an identifier (`Book$`) is spelled as its declaration spells it (`kotlinIdent`), #5269.
      const name = /^[A-Za-z_][\w.]*$/.test(t.name) ? t.name : kotlinIdent(t.name)
      if (t.args.length === 0) return name

      return `${name}<${t.args.map((a) => kotlinType(a, ctx, signalName)).join(', ')}>`
    }
    case 'function': {
      // Kotlin function types: `(P1, P2) -> R`. `unknown` return →
      // `Unit` (Kotlin's void equivalent).
      const paramTypes = t.params.map((p) => kotlinType(p.type, ctx, signalName)).join(', ')
      const returnTypeName =
        t.returnType.kind === 'unknown' ? 'Unit' : kotlinType(t.returnType, ctx, signalName)

      return `(${paramTypes}) -> ${returnTypeName}`
    }
    default:
      return 'Any'
  }
}

/**
 * Kotlin handles nullability via `T?`. Common-case mapping:
 *   - `T | null` / `T | undefined` → `T?`
 *   - Mixed-type union → `Any?` (Kotlin has no structural union; the
 *     `Any?` floor is the safe Kotlin equivalent)
 */
function kotlinUnionType(
  branches: TypeIR[],
  ctx: KotlinCtx | undefined,
  signalName: string | undefined,
): string {
  const nonNullBranches = branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
  const hasNullish = branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
  if (nonNullBranches.length === 1 && hasNullish) {
    // A FUNCTION branch must be parenthesized before the `?` — a bare
    // `(Int) -> Unit?` is a function RETURNING `Unit?`, not a nullable
    // function. `((Int) -> Unit)?` is the nullable-function type.
    const only = nonNullBranches[0]!
    const inner = kotlinType(only, ctx, signalName)
    return only.kind === 'function' ? `(${inner})?` : `${inner}?`
  }
  // Only nils (a helper that returns only `null` / `undefined`): `Nothing?`, which every nullable type accepts.
  if (nonNullBranches.length === 0) return 'Nothing?'

  return 'Any'
}

function synthesizeDataClassName(componentName: string, signalName?: string): string {
  // `TodoList` + `items` → `TodoListItem`
  // `TodoList` + `entries` → `TodoListEntry`
  // Fallback: `TodoListData`
  if (!signalName) return `${componentName}Data`
  const name = authorsNames(signalName)
  // A one-letter `s` must not strip to nothing: the name would be the component's own.
  const stripped = name.endsWith('s') && name.length > 1 ? name.slice(0, -1) : name

  return componentName + stripped.charAt(0).toUpperCase() + stripped.slice(1)
}

/**
 * Register a data class for an object TypeIR under `name`, recursing into any
 * NESTED object / array-of-object field so those become their OWN data classes
 * (`Profile` + `meta` → `ProfileMeta`) and the field is rewritten to a typeRef.
 * `emitKotlinDataClass` renders field types with NO ctx, so a nested object
 * left un-rewritten degrades to `Any` (not `@Serializable`); the rewrite keeps
 * the whole nested tree serialization-safe. Returns `name`.
 */
function knownKotlinShape(t: Extract<TypeIR, { kind: 'object' }>): string | undefined {
  if (t.fields.length === 0) return undefined
  return _structTypedKeyToName.get(structShapeKey(t.fields))
}

/**
 * The component-state data class (`AppPt`) an object literal belongs to when its field NAMES match and every value
 * fits the field's type. The fit check is what makes a names match safe: a whole number fits a Double field (the
 * constructor-argument emit coerces it), while a String does not fit a Long one, so `{ id: 'id' }` does not claim
 * `CRow { id: Long }`. A value whose type cannot be inferred is not counted against the match.
 */
function stateClassForLiteralKotlin(fields: readonly { name: string; value: ExprIR }[]): string | undefined {
  const names = new Set(fields.map((f) => f.name))
  for (const cls of _synthStateClassesKotlin.values()) {
    if (cls.fields.length !== names.size || !cls.fields.every((f) => names.has(f.name))) continue
    const fieldType = new Map(cls.fields.map((f) => [f.name, f.type]))
    if (fields.every((f) => valueFitsKotlinField(f.value, fieldType.get(f.name)!))) return cls.name
  }

  return undefined
}

function valueFitsKotlinField(value: ExprIR, field: TypeIR): boolean {
  const ft = unwrapOptionalType(field)
  if (value.kind === 'literal' && value.value === null) return typeIsOptional(field)
  const vt = inferType(value, _kotlinExprInferCtx)
  if (vt.kind === 'unknown' || ft.kind === 'unknown') return true
  if (ft.kind === 'number') return vt.kind === 'number' && (vt.float !== true || typeWantsFloat(ft))
  if (ft.kind === 'string' || ft.kind === 'boolean') return vt.kind === ft.kind
  if (ft.kind === 'array') return vt.kind === 'array'
  // A nested object field is a typeRef to its own class; the nested literal resolves on its own.
  if (ft.kind === 'typeRef') return vt.kind === 'object' || vt.kind === 'typeRef'

  return true
}

function registerKotlinSynthClass(
  t: Extract<TypeIR, { kind: 'object' }>,
  ctx: KotlinCtx,
  derivedName: string,
): string {
  let name = derivedName
  const taken = ctx.synthesizedDataClasses.find((s) => s.name === name)
  if (taken !== undefined) {
    // Same name, same shape: the class this type already is. A DIFFERENT shape under the derived name (two inline
    // type arguments in one component both derive `<Component>Data`) gets its own class — returning the taken name
    // silently retyped the second value as the first shape.
    if (_structTypedKeyToName.get(structShapeKey(t.fields)) === name) return name
    name = uniqueKotlinClassName(ctx, name)
  }
  // Index the class under BOTH keys, as `registerSwiftSynthStruct` does, so an object literal of this shape emits as
  // `AppPt(…)`. Kotlin registered it under neither, so every literal synthesised its own `__ObjN` instead: harmless
  // while every row had identical value types, but a column mixing `1.5` and `3` gave the rows DIFFERENT classes,
  // the list became `List<Any>`, and the first field read (`pts[0].x`) was "unresolved reference" on Kotlin while
  // Swift compiled. The typed key catches the rows whose values match exactly; a row that differs only by an
  // integer in a Double field is caught by `stateClassForLiteralKotlin`, which matches by field names but only
  // when every value FITS the field — a blanket name-only key let `{ id: 'id' }` claim `CRow { id: Long }`.
  const typedKey = structShapeKey(t.fields)
  if (!_structTypedKeyToName.has(typedKey)) _structTypedKeyToName.set(typedKey, name)
  // Reserve the name BEFORE recursing so a nested field can't re-derive it.
  const entry: { name: string; fields: { name: string; type: TypeIR }[] } = { name, fields: [] }
  ctx.synthesizedDataClasses.push(entry)
  _synthStateClassesKotlin.set(name, entry)
  entry.fields = t.fields.map((f) => ({
    name: f.name,
    type: resolveKotlinSynthFieldType(f.type, ctx, name, f.name),
  }))

  return name
}

/** Rewrite a data-class field's TypeIR: a nested object → typeRef to its own
 *  synthesized data class; an array-of-object → array of that typeRef. */
function resolveKotlinSynthFieldType(
  ft: TypeIR,
  ctx: KotlinCtx,
  parentName: string,
  fieldName: string,
): TypeIR {
  if (ft.kind === 'union') {
    return {
      ...ft,
      branches: ft.branches.map((branch) =>
        resolveKotlinSynthFieldType(branch, ctx, parentName, fieldName),
      ),
    }
  }
  if (ft.kind === 'array' && ft.element.kind === 'union') {
    const singular = fieldName.endsWith('s') ? fieldName.slice(0, -1) : fieldName
    return { ...ft, element: resolveKotlinSynthFieldType(ft.element, ctx, parentName, singular) }
  }
  const suffix = fieldName.charAt(0).toUpperCase() + fieldName.slice(1)
  if (ft.kind === 'object') {
    const known = knownKotlinShape(ft)
    if (known !== undefined) return { kind: 'typeRef', name: known, args: [] }
    const nested = registerKotlinSynthClass(
      ft,
      ctx,
      uniqueKotlinClassName(ctx, parentName + suffix),
    )

    return { kind: 'typeRef', name: nested, args: [] }
  }
  if (ft.kind === 'array' && ft.element.kind === 'object') {
    const known = knownKotlinShape(ft.element)
    if (known !== undefined)
      return { kind: 'array', element: { kind: 'typeRef', name: known, args: [] } }
    const singular = suffix.endsWith('s') ? suffix.slice(0, -1) : suffix
    const nested = registerKotlinSynthClass(
      ft.element,
      ctx,
      uniqueKotlinClassName(ctx, parentName + singular),
    )

    return { kind: 'array', element: { kind: 'typeRef', name: nested, args: [] } }
  }

  return ft
}

/** A data class name not already taken (counter suffix on a rare collision). */
function uniqueKotlinClassName(ctx: KotlinCtx, base: string): string {
  if (!ctx.synthesizedDataClasses.some((s) => s.name === base)) return base
  let i = 2
  while (ctx.synthesizedDataClasses.some((s) => s.name === `${base}${i}`)) i++

  return `${base}${i}`
}

/**
 * Emit the BODY of an index-callback lambda for the withIndex()/`*Indexed`
 * array methods (map / forEach / filter / any / all / firstOrNull). Handles a
 * MULTI-statement block body via `cb.stmts` (mirroring `emitKotlinAction`), not
 * just a single expression — reading only `cb.body` (the empty-literal SENTINEL
 * a block body parses to) silently DROPPED the whole body and compiled clean.
 * Returns the text that goes right after `->` (leading/trailing space for the
 * single-expr case; a newline-wrapped block for multi-statement), so each call
 * site keeps its own lambda head (`{ (idx, el) ->` vs `{ idx, el ->`).
 *
 * `label` is the enclosing method (`filterIndexed` / `any` / `mapIndexed` / …):
 * a bare `return` inside a Kotlin lambda is prohibited (it targets the enclosing
 * function), so `emitKotlinStatement` emits `return@<label>` when `lambdaLabel`
 * is set — correct for both trailing AND early/nested returns.
 */
function emitKotlinIndexedBody(
  cb: Extract<ExprIR, { kind: 'arrow' }>,
  indent: number,
  label: string,
  /** The callback's index binding — rebound from the lambda's `Int`
   *  (`KOTLIN_INDEX_PARAM`) to the `Long` a TS integer is (see KOTLIN_INT). */
  indexName?: string,
): string {
  const bindIdx = indexName === undefined ? '' : `val ${indexName} = ${KOTLIN_INDEX_PARAM}.toLong()`
  if (cb.stmts !== undefined && cb.stmts.length > 0) {
    const stmtCtx: KotlinCtx = {
      synthesizedDataClasses: [],
      componentName: '',
      lambdaLabel: label,
    }
    const pad = ' '.repeat(indent + 2)
    const savedLocals = seedHandlerLocals(cb.stmts, _kotlinExprInferCtx)
    const lines = emitKotlinStmtLines(cb.stmts, indent + 2, stmtCtx).join('\n')
    _kotlinExprInferCtx.locals = savedLocals

    return `\n${bindIdx === '' ? '' : `${pad}${bindIdx}\n`}${lines}\n${' '.repeat(indent)}`
  }

  return ` ${bindIdx === '' ? '' : `${bindIdx}; `}${emitKotlinExpr(cb.body, indent)} `
}

/** The lambda of `m.forEach((value, key) => …)`: over a list of the pairs, key first. */
function emitKotlinPairLambda(call: Extract<ExprIR, { kind: 'call' }>, each: MapForEach, indent: number): string {
  markForEachBodyDiscarded(call, _discardedKotlin)
  const body = withKotlinLocals(each.locals, () => emitKotlinIndexedBody(each.callback, indent, 'forEach'))

  return `{ (${kotlinIdent(each.key)}, ${kotlinIdent(each.value)}) ->${body}}`
}

/** The Kotlin lambda parameter an index callback receives (an `Int`), rebound
 *  to the callback's own name as a `Long` by `emitKotlinIndexedBody`. */
const KOTLIN_INDEX_PARAM = 'pyreonIdx'

/**
 * Emit a PLAIN (1-param) callback arg with Kotlin's labeled-return support —
 * the plain-path sibling of `emitKotlinIndexedBody`. A multi-statement body
 * with early returns needs `return@<label>` (a bare `return` inside a lambda
 * is prohibited); the label is the EMITTED Kotlin method name, which only
 * the call site knows. Expression bodies + non-arrows fall through to the
 * generic emit. Pre-fix the multi-statement plain callback silently dropped
 * its body (the block-body `""` sentinel — the dedup idiom
 * `filter(x => { if (seen.has(x)) return false; seen.add(x); return true })`
 * emitted `{ x -> "" }`).
 */
function emitKotlinPlainCallback(arg: ExprIR, indent: number, label: string): string {
  if (arg.kind !== 'arrow' || arg.stmts === undefined || arg.stmts.length === 0) {
    return emitKotlinExpr(arg, indent)
  }
  const head = arg.params.length > 0 ? `${arg.params.map(kotlinIdent).join(', ')} ->` : ''
  return `{ ${head}${emitKotlinIndexedBody(arg, indent, label)}}`
}

/** True when the inferencer proves the operand is a fractional number. */
function isDoubleOperand(x: ExprIR): boolean {
  // The `type Double = number` alias arrives as a typeRef (a parameter or
  // local annotated `Double`), and `Double | null` compares the same way:
  // Kotlin rejects `Double? == Long` exactly as it rejects `Double == Long`.
  const t = unwrapOptionalType(inferType(x, _kotlinExprInferCtx))
  if (t.kind === 'number') return t.float === true
  return t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float') && t.args.length === 0
}

/**
 * `0` / `-1` written as an integer literal, emitted as `0.0` / `-1.0` when the
 * OTHER comparison operand is a Double; null when it does not apply.
 */
function intLiteralAsDouble(x: ExprIR, otherIsDouble: boolean): string | null {
  if (!otherIsDouble) return null
  const lit = x.kind === 'unary' && x.op === '-' ? x.argument : x
  if (lit.kind !== 'literal' || typeof lit.value !== 'number' || lit.float === true) return null
  if (!Number.isInteger(lit.value)) return null

  return `${x === lit ? '' : '-'}${wholeDoubleLiteral(lit.value)}`
}

/**
 * `new Map(src.map((x) => [k, v]))` → `src.associate { x -> k to v }.toMutableMap()`.
 * `associate` keeps the LAST value for a repeated key (in a LinkedHashMap,
 * whose order matches JS `Map`'s first-insertion order), and `toMutableMap`
 * gives the `MutableMap` every other Map lowering produces.
 */
function emitKotlinMapFromPairs(
  e: Extract<ExprIR, { kind: 'new-collection' }>,
  pairs: NonNullable<Extract<ExprIR, { kind: 'new-collection' }>['pairsFrom']>,
  indent: number,
): string {
  const mt =
    e.keyType !== undefined && e.valueType !== undefined
      ? ({ kind: 'map', key: e.keyType, value: e.valueType } as const)
      : inferMapFromPairsType(pairs, _kotlinExprInferCtx)
  const problem = mapFromPairsTypeProblem(mt)
  if (problem !== null) {
    const w = `\`new Map(src.map((x) => [key, value]))\` cannot lower to a native dictionary: ${problem}.`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  const src = emitKotlinExpr(pairs.source, indent)
  const srcT = inferType(pairs.source, _kotlinExprInferCtx)
  const elT = srcT.kind === 'array' || srcT.kind === 'set' ? srcT.element : undefined
  const p = pairs.param
  const had = _kotlinExprInferCtx.locals.has(p)
  const prev = _kotlinExprInferCtx.locals.get(p)
  if (elT !== undefined) _kotlinExprInferCtx.locals.set(p, elT)
  const prevEnum = _activeEnumType
  _activeEnumType = undefined
  try {
    const k = withExpectedTypeKotlin(mt.kind === 'map' ? mt.key : undefined, () =>
      emitKotlinExpr(pairs.key, indent),
    )
    const v = emitKotlinAgainst(mt.kind === 'map' ? mt.value : undefined, pairs.value, indent)

    return `${src}.associate { ${kotlinIdent(p)} -> ${k} to ${v} }.toMutableMap()`
  } finally {
    _activeEnumType = prevEnum
    if (had) _kotlinExprInferCtx.locals.set(p, prev!)
    else _kotlinExprInferCtx.locals.delete(p)
  }
}

/** Array methods with an arm for a callback that takes the index. */
const INDEXED_CALLBACK_METHODS: ReadonlySet<string> = new Set(['map', 'filter', 'forEach', 'some', 'every'])

/** Array methods whose callback's FIRST param is the element (mirror of the Swift set). */
const KOTLIN_ELEMENT_FIRST_CALLBACK_METHODS = new Set([
  'map',
  'filter',
  'forEach',
  'find',
  'findLast',
  'findIndex',
  'findLastIndex',
  'some',
  'every',
  'flatMap',
])

/** Calls whose callback params are currently seeded — the re-entry guard for `withKotlinCallbackParamTypes`. */
const _kotlinSeededCalls = new WeakSet<ExprIR>()

/**
 * The callback-param bindings a member call implies: an element-first array method binds its first param to
 * the receiver's element type, and `reduce((acc, el) => …, seed)` binds the accumulator to the seed's type and
 * the element to the receiver's.
 *
 * A JS callback param is neither a signal nor a const, so without this it infers `unknown` inside the lambda,
 * and every TYPE-dependent lowering in the body silently picks its untyped spelling. The load-bearing case is
 * `.length`: Kotlin's `String.length` is a 32-bit `Int` and a TS integer is `Long`, so the member emit widens
 * a PROVABLY-string receiver with `.toLong()` — and an untyped one is left alone. `names.map((n) => n.length)`
 * therefore produced a `List<Int>` where every consumer expects `List<Long>`, a kotlinc error with no PMTC
 * warning. Swift has always seeded these (`emitSwiftMemberCallArgs`); Kotlin assumed it did not need to,
 * because Kotlin auto-promotes Int×Double arithmetic — which was true, and beside the point for every other
 * type-dependent lowering.
 */
function kotlinCallbackParamBindings(e: ExprIR): [string, TypeIR][] {
  if (e.kind !== 'call' || e.callee.kind !== 'member') return []
  const cb = e.args[0]
  if (cb === undefined || cb.kind !== 'arrow') return []
  const prop = e.callee.property
  if (KOTLIN_ELEMENT_FIRST_CALLBACK_METHODS.has(prop) && cb.params.length >= 1) {
    const recvT = unwrapOptionalType(inferType(e.callee.object, _kotlinExprInferCtx))
    if (recvT.kind !== 'array' || recvT.element.kind === 'unknown') return []
    // The second param is the INDEX — bound too, or an outer binding of the same name (`const k = s.trim()`)
    // would type it, now that the element beside it is typed.
    const out: [string, TypeIR][] = [[cb.params[0]!, recvT.element]]
    if (cb.params.length >= 2) out.push([cb.params[1]!, { kind: 'number' }])

    return out
  }
  if (isFold(prop) && cb.params.length >= 2) {
    const recvT = unwrapOptionalType(inferType(e.callee.object, _kotlinExprInferCtx))
    if (recvT.kind !== 'array') return []
    const seed = e.args[1]
    const accT = seed !== undefined ? inferType(seed, _kotlinExprInferCtx) : recvT.element
    const out: [string, TypeIR][] = []
    if (accT.kind !== 'unknown') out.push([cb.params[0]!, accT])
    if (recvT.element.kind !== 'unknown') out.push([cb.params[1]!, recvT.element])

    return out
  }

  return []
}

/** The callback of a timer: a function by its name is called, a body that leaves early gets a label. */
function kotlinTimerClosure(cb: ExprIR, indent: number, name: string): string {
  if (cb.kind === 'identifier') return `{ ${kotlinIdent(cb.name)}() }`
  if (cb.kind !== 'arrow') return `{ ${emitKotlinCallee(cb, indent)}() }`
  const leavesEarly = cb.async !== true && cb.stmts !== undefined && bodyReturns(cb.stmts)

  return leavesEarly ? emitKotlinPlainCallback(withoutResult(cb), indent, name) : emitKotlinExpr(cb, indent)
}

/** The `PyreonTimers` lowering of a timer call, or `undefined` when `e` is not one (mirror of `swiftTimerCall`). */
function kotlinTimerCall(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string | undefined {
  if (e.callee.kind !== 'identifier') return undefined
  const name = e.callee.name
  if (name === 'clearTimeout' || name === 'clearInterval') {
    if (e.args.length !== 1) return undefined
    return `PyreonTimers.clear(${emitKotlinExpr(e.args[0]!, indent)})`
  }
  if (name !== 'setTimeout' && name !== 'setInterval') return undefined
  const cb = e.args[0]
  if (cb === undefined) return undefined
  if (e.args.length > 2) {
    _emitWarnings.push(
      `${name}(fn, ms, …args): the extra arguments (which the web passes to the callback) have no native lowering — they are dropped. Close over the values in the callback instead.`,
    )
  }
  const closure = kotlinTimerClosure(cb, indent, name)
  const ms = e.args[1] === undefined ? '0L' : emitKotlinExpr(e.args[1], indent)

  return `PyreonTimers.${name}(${ms}) ${closure}`
}

/** The `console` methods that lower to the platform print (the browser's log levels have no native split). */
const CONSOLE_LEVELS: ReadonlySet<string> = new Set(['log', 'info', 'debug', 'warn', 'error'])

/** Mirror of the Swift `swiftParseFailureTest`: a NaN test on a parse call checks whether the native parse failed. */
function kotlinParseFailureTest(arg: ExprIR, indent: number, test: 'isNaN' | 'isFinite'): string | null {
  if (arg.kind !== 'call' || arg.callee.kind !== 'identifier' || arg.callee.name !== 'parseInt') return null
  if (arg.args.length < 1 || inferType(arg.args[0]!, _kotlinExprInferCtx).kind !== 'string') return null
  const s = emitKotlinExpr(arg.args[0]!, indent)
  const radix = arg.args[1]
  const parsed = radix === undefined ? `pyreonParseInt(${s})` : `pyreonParseInt(${s}, ${kotlinIntArg(radix, indent)})`

  return test === 'isNaN' ? `(${parsed} == null)` : `(${parsed} != null)`
}

/** Mirror of the Swift `warnIntegerNaNTest`. */
function warnKotlinIntegerNaNTest(test: 'isNaN' | 'isFinite', arg: ExprIR, shown: string): void {
  if (arg.kind === 'literal') return
  _emitWarnings.push(
    `${test}(${shown}): the argument is an integer natively, and a native integer is never NaN, so this folds to \`${test === 'isNaN' ? 'false' : 'true'}\`. ` +
      `If it holds a parseInt result, a failed parse is 0 natively, not NaN — test the parse itself (\`${test}(parseInt(text))\`), which lowers to a check that the native parse failed.`,
  )
}

/** Mirror of `swiftReactivityPassthrough`. */
function kotlinReactivityPassthrough(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string | undefined {
  if (e.args.length === 0 && e.callee.kind === 'member' && e.callee.property === 'peek' && !e.callee.optional && propRefName(e.callee, _activePropsParamName) === null) {
    const read: ExprIR = { kind: 'call', callee: e.callee.object, args: [] }
    return emitKotlinExpr(read, indent)
  }
  if (e.callee.kind !== 'identifier' || (e.callee.name !== 'untrack' && e.callee.name !== 'batch')) return undefined
  const fn = e.args[0]
  if (e.args.length !== 1 || fn === undefined || fn.kind !== 'arrow' || fn.params.length !== 0) return undefined
  if (fn.stmts === undefined) {
    const body = emitKotlinExpr(fn.body, indent)

    // `batch(() => n.set(0))`: an assignment is a statement in Kotlin, which parentheses can't hold.
    return kotlinExprIsAssignment(body) ? `run { ${body} }` : `(${body})`
  }
  if (fn.stmts.some((st) => st.kind === 'return' && st.expr !== undefined)) {
    _emitWarnings.push(
      `${e.callee.name}(() => { …; return value }): a block body that returns a value has no native lowering — write the value as an expression body (\`${e.callee.name}(() => value)\`), or run the statements and read the value after.`,
    )

    return undefined
  }
  const pad = ' '.repeat(indent)

  return `run {\n${emitKotlinStmtLines(fn.stmts, indent + 2, { synthesizedDataClasses: [], componentName: '', lambdaLabel: 'run' }).join('\n')}\n${pad}}`
}

function emitKotlinExpr(e: ExprIR, indent: number): string {
  const guarded = guardedName(e)
  try {
    return guarded === undefined ? emitKotlinExprIn(e, indent) : guardedEmit(() => emitKotlinExprIn(e, indent), guarded)
  } catch (cause) {
    throw thrownIn(e, cause)
  }
}

function emitKotlinExprIn(e: ExprIR, indent: number): string {
  // A lambda is its own throw context (see the Swift twin).
  // A callback of a rethrowing array method (`xs.map { … throw … }`) is not its own throw context: Kotlin's inline
  // lambdas propagate the exception out of the call, as JS does (see `case 'call'`).
  if (e.kind === 'arrow' && _kotlinThrowCtx !== 'none' && !_kotlinRethrowingArrows.has(e))
    return withKotlinThrowCtx('none', () => emitKotlinExpr(e, indent))
  // A read whose web answer depends on which nil a value holds is a named error (see the Swift twin, nil-only.ts).
  refuseNilKindDependentRead(e, (x) => inferType(x, _kotlinExprInferCtx))
  // A member of an enum value is a STRING member, read on its raw value (see the Swift twin, enum-string.ts).
  const onString = stringMemberOfEnum(e, (x) => (isSignalRef(x, _kotlinExprInferCtx, _signalNames) ? undefined : enumTypeOfExpr(x)))
  if (onString !== undefined) return emitKotlinExpr(onString, indent)
  // Every view-helper call is emitted here, whatever position it sits in (a child, a ternary branch, a <For> row, a
  // render prop's body): THE place its scrollers are checked against the frames around it (#4970).
  if (e.kind === 'call' && e.callee.kind === 'identifier') viewHelperScrollHazards(e.callee.name)
  if (e.kind === 'call' && !_kotlinSeededCalls.has(e)) {
    const bindings = kotlinCallbackParamBindings(e)
    if (bindings.length > 0) {
      const saved = bindings.map(([n]) => ({
        n,
        had: _kotlinExprInferCtx.locals.has(n),
        prev: _kotlinExprInferCtx.locals.get(n),
      }))
      for (const [n, t] of bindings) _kotlinExprInferCtx.locals.set(n, t)
      _kotlinSeededCalls.add(e)
      try {
        return emitKotlinExpr(e, indent)
      } finally {
        _kotlinSeededCalls.delete(e)
        for (const x of saved.reverse()) {
          if (x.had) _kotlinExprInferCtx.locals.set(x.n, x.prev!)
          else _kotlinExprInferCtx.locals.delete(x.n)
        }
      }
    }
  }
  switch (e.kind) {
    case 'literal':
      if (typeof e.value === 'string') {
        // Rewrite string-literal → enum-case (`Filter.all`) when in a
        // known enum-typed context. Kotlin requires the enum-name
        // qualifier (vs Swift's `.case` type-inferred shorthand).
        if (_activeEnumType !== undefined) {
          return `${_activeEnumType}.${kotlinEntryName(_activeEnumType, e.value)}`
        }

        return kotlinStr(e.value)
      }
      if (typeof e.value === 'boolean') return e.value ? 'true' : 'false'
      // Nullish literal (JS null, or `undefined` lowered by the
      // parser) — Kotlin's nullish value IS spelled `null`; explicit
      // so the Swift-side `nil` divergence is visible here.
      if (e.value === null) return 'null'
      // `float: true` forces an integer-valued literal to Double (`0` →
      // `0.0`) — set by the reduce-seed refinement so a `fold(0.0, …)`
      // seed matches a Double accumulation. A genuinely-fractional value
      // already renders with its decimal (`12.5`).
      if (typeof e.value === 'number' && e.float === true && Number.isInteger(e.value)) {
        return wholeDoubleLiteral(e.value)
      }
      // An integer literal is a `Long` — the Kotlin width of a TS integer
      // `number` (see `kotlinType`). The suffix is what makes it one where
      // Kotlin has no expected type to adapt it to (`mutableStateOf(0L)`,
      // `x == 5L`, `fold(0L, …)`, an untyped `var total = 0L`); a position
      // that REQUIRES a 32-bit Int (a subscript, `take(n)`, a Compose param)
      // goes through `kotlinIntArg`, which drops it again.
      // A whole literal past the 32-bit range is a Double everywhere it is typed (`number-literal.ts`): spell it as one,
      // not as a `Long` the inferred Double type then disagrees with.
      if (typeof e.value === 'number' && Number.isInteger(e.value) && isDoubleLiteralValue(e.value)) {
        return wholeDoubleLiteral(e.value)
      }
      if (typeof e.value === 'number' && Number.isInteger(e.value)) {
        return `${e.value}L`
      }

      return String(e.value)
    case 'identifier': {
      const constant = lowerPluginIdentifier(e.name, 'kotlin', () => kotlinEmitContext(0))
      if (constant !== undefined) return constant
      const asCase = constEnumCaseKotlin(e.name)
      if (asCase !== undefined) return `${_activeEnumType}.${kotlinEntryName(_activeEnumType, asCase)}`
      const numberGlobal = _kotlinExprInferCtx.locals.has(e.name) ? undefined : lowerNumberGlobal(e.name, 'kotlin')
      if (numberGlobal !== undefined) return numberGlobal
      if (isModuleStateReadKt(e.name)) return `${moduleStateClassName()}.${kotlinIdent(e.name)}`
      const own = memberFunctionKotlin(e)
      if (own !== undefined) return `this@${_memberFunctionsKotlin!.owner}::${own}`
      const name = kotlinModuleCallableRef(e)

      // THE place a function is written as a value, whatever holds it (a field, a list or map entry, a branch, a
      // result). A call's own callee goes through `emitKotlinCallee`; the file-scope alias is a `val` already.
      return isFunDeclRefKotlin(e) && name === kotlinIdent(e.name) ? `::${name}` : name
    }
    case 'await':
      // M4.5: a Kotlin suspend call carries NO `await` keyword — the enclosing
      // `scope.launch { … }` coroutine provides the suspension context. Emit
      // just the inner call.
      return emitKotlinExpr(e.expr, indent)
    case 'ext-expr': {
      // A synchronous throwing plugin call (`Pet.parse(x)`): unchecked in Kotlin, so only the uncaught position warns.
      const throwsSync = syncThrowingPluginExpr(e)
      if (throwsSync !== undefined && _kotlinThrowCtx === 'none') _pushKotlinEmitWarning(uncaughtThrowWarning(throwsSync))
      return lowerPluginExpr(e, 'kotlin', () => kotlinEmitContext(indent))
    }
    case 'json-stringify':
      // `JSON.stringify(x)` → the runtime's web-identical serializer. kotlinx
      // keeps declaration order (the source literal's), but writes a whole
      // Double as `1.0`, exponents as `1.0E21`, and throws on NaN — so the
      // bytes that leave the device would differ from the web's.
      // `PyreonJson.stringify` rewrites those leaves into ECMAScript form.
      return kotlinJson('stringify', '`JSON.stringify(…)`', e.arg, indent)
    case 'json-parse':
      // A decode into the type the source named. Kotlin exceptions are unchecked, so only the uncaught position
      // needs saying — exactly as for a call to a throwing helper.
      // Untyped: the parser already named it (`warnUntypedJsonParse`); emit the inert fallback it promised.
      if (e.type === undefined) return '""'
      if (_kotlinThrowCtx === 'none')
        _pushKotlinEmitWarning(uncaughtThrowWarning('`JSON.parse(…)`, which throws on malformed input,'))

      return `PyreonJson.parse<${kotlinType(e.type)}>(${emitKotlinExpr(e.arg, indent)})`
    case 'call': {
      if (isTypedArrow(e.callee)) return emitKotlinCalledArrow(e.callee, e.callee.returnAnnot, e.args, indent)
      if (_kotlinThrowCtx !== 'none' && !_kotlinRethrowingCalls.has(e)) {
        const throwingCallbacks = rethrowingCallbackArgs(e, _kotlinThrowingFns)
        if (throwingCallbacks.length > 0) {
          _kotlinRethrowingCalls.add(e)
          for (const cb of throwingCallbacks) _kotlinRethrowingArrows.add(cb as ExprIR)
          try {
            return emitKotlinExpr(e, indent)
          } finally {
            _kotlinRethrowingCalls.delete(e)
            for (const cb of throwingCallbacks) _kotlinRethrowingArrows.delete(cb as ExprIR)
          }
        }
      }
      if (e.callee.kind === 'identifier') {
        if (_kotlinThrowingFns.has(e.callee.name) && _kotlinThrowCtx === 'none')
          _pushKotlinEmitWarning(uncaughtThrowWarning(`The call to \`${e.callee.name}()\`, which can throw,`))
        if (e.callee.name === ERROR_MESSAGE_FN || e.callee.name === ERROR_STRING_FN) _needsKotlinThrown = true
      }
      // `handle.dispatch(…)` and any other call on a binding a plugin's declaration created.
      const pluginLowered = lowerPluginMemberCall(e, 'kotlin', _pluginScope, () =>
        kotlinEmitContext(indent),
      )
      if (pluginLowered !== undefined) return pluginLowered
      // A call, or a chain, rooted at a binding a plugin's declaration created (`flow.nodes.set(x)`).
      const rooted = lowerPluginReceiver(
        e,
        'kotlin',
        _pluginScope,
        () => kotlinEmitContext(indent),
        isLocalModuleReceiver,
      )
      if (rooted !== undefined) return rooted
      if (e.callee.kind === 'identifier') {
        const paramTypes = _helperParamTypesKotlin.get(e.callee.name)
        if (paramTypes !== undefined) {
          e.args.forEach((arg, idx) => {
            const pt = paramTypes[idx]
            if (pt !== undefined && pt.kind === 'typeRef' && arg.kind === 'object')
              _argExpectedTypesKotlin.set(arg, pt)
          })
        }
        // A plain `name(args)` call a plugin claims (a library helper function).
        const helper = lowerPluginFunction(e.callee.name, e.args, 'kotlin', () =>
          kotlinEmitContext(indent),
        )
        if (helper !== undefined) return helper
      }
      // Chart decimators consume `List<Double>`; TypeScript `number[]` can be
      // represented as `List<Int>` when its initializer is wholly integral.
      if (
        e.callee.kind === 'identifier' &&
        (e.callee.name === 'lttbIndices' || e.callee.name === 'minMaxBuckets') &&
        e.args.length >= 2
      ) {
        const args = e.args.map((arg, i) =>
          i === 1
            ? `(${emitKotlinExpr(arg, indent)}).map { it.toDouble() }`
            : emitKotlinExpr(arg, indent),
        )

        return `${kotlinIdent(e.callee.name)}(${args.join(', ')})`
      }
      // `Object.keys(<object-typed expr>)` → `listOf("a","b")` of the
      // struct field names (statically known). Recurse into the rewritten
      // array literal so the array emit produces the `List<String>`.
      {
        const record = recordObservation(e, _kotlinExprInferCtx)
        if (record !== null) return `${record.fn}(${emitKotlinExpr(record.arg, indent)})`
        const rw = rewriteObjectMapCall(e, _kotlinExprInferCtx) ?? rewriteObjectKeys(e, _kotlinExprInferCtx)
        if (rw !== null) return emitKotlinExpr(rw, indent)
      }
      // `Object.values(<object-typed expr>)` → a static member-access array
      // (listOf(p.a, p.b)) — mirror of the Swift lowering.
      {
        const rw = rewriteObjectValues(e, _kotlinExprInferCtx)
        if (rw !== null) return emitKotlinExpr(rw, indent)
      }
      // Any other `Object.<method>(...)` — `keys` on a non-data-class arg,
      // `values` / `entries` (heterogeneous → `List<Any>`), `assign` /
      // `fromEntries` — has no native analog: a Kotlin data class carries no
      // runtime key reflection. The generic fall-through emits
      // `Object.keys(...)` (unresolved reference). Degrade to a typed empty
      // list (always compiles) and warn so the drop is loud.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Object'
      ) {
        _emitWarnings.push(
          `Object.${e.callee.property}(...) has no native equivalent — only Object.keys() / Object.values() on a statically-known HOMOGENEOUS object shape are supported (it lowers to a literal key list). Emitting an empty list; restructure to avoid runtime object reflection on native.`,
        )

        return e.callee.property === 'keys' ? 'emptyList<String>()' : 'emptyList<Any>()'
      }
      // `untrack` / `batch` / `.peek()` — their plain evaluation (mirror of the Swift lowering).
      {
        const passthrough = kotlinReactivityPassthrough(e, indent)
        if (passthrough !== undefined) return passthrough
      }
      // `console.log(…)` (and `info` / `debug` / `warn` / `error`) → `println(…)` — the universal TS debug call maps
      // to Kotlin's stdlib print (Swift mirror: `print`). `println` takes ONE value, so several arguments are joined
      // with a space, as the console prints them; passing them through (`println(a, b)`) did not compile, and the
      // non-`log` levels were emitted verbatim (`console.error(…)`), which did not compile either.
      if (
        e.callee.kind === 'member' &&
        CONSOLE_LEVELS.has(e.callee.property) &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'console'
      ) {
        // An absent argument prints the web's `undefined` / `null`, not Kotlin's `null` for both (optional-text.ts).
        const parts = e.args.map((a) => {
          const spelling = interpolandAbsentSpelling(a, (x) => inferType(x, _kotlinExprInferCtx))
          const text = emitKotlinExpr(a, indent)
          return spelling !== null ? optionalTextCall(text, spelling) : text
        })
        if (parts.length === 0) return 'println()'
        if (parts.length === 1) return `println(${parts[0]!})`

        return `println(listOf<Any?>(${parts.join(', ')}).joinToString(" "))`
      }
      // `String(x)` — JS number/value → string coercion. Kotlin has NO
      // `String(Any)` constructor (only `String(CharArray)`), so the
      // verbatim emit is invalid. Map to `(x).toString()`. Common in
      // every numeric table cell (`String(row.revenue)`). Swift's
      // `String(x)` IS valid, so only the Kotlin backend needs this.
      if (e.callee.kind === 'identifier' && e.callee.name === 'String' && e.args.length === 1) {
        // A FLOAT-typed arg routes through the JS-faithful formatter —
        // Kotlin's `3.0.toString()` is "3.0", the web prints "3".
        const sArgT = inferType(e.args[0]!, _kotlinExprInferCtx)
        // An OPTIONAL arg prints the web's `undefined`, not Kotlin's `null` (optional-text.ts).
        const sSpelling = interpolandAbsentSpelling(e.args[0]!, (x) => inferType(x, _kotlinExprInferCtx))
        // An enum is its raw value, `.rawValue` (enum-string.ts).
        // The argument is emitted ONCE and every spelling below reuses it: emitting records warnings (an uncaught
        // throwing call), so a second emission named the same call twice.
        const sText = emitKotlinExpr(e.args[0]!, indent)
        const sRaw = kotlinEnumRaw(e.args[0]!, sText)
        if (sRaw !== undefined) return sSpelling !== null ? optionalTextCall(sRaw, sSpelling) : sRaw
        if (sSpelling !== null) return optionalTextCall(sText, sSpelling)
        if (
          (sArgT.kind === 'number' && sArgT.float === true) ||
          (sArgT.kind === 'typeRef' && (sArgT.name === 'Double' || sArgT.name === 'Float'))
        ) {
          return `pyreonNumberString(${sText})`
        }
        if (sArgT.kind === 'array') return kotlinArrayText(sArgT, asReceiver(e.args[0]!, sText))

        return `(${sText}).toString()`
      }
      // Timers → the runtime's `PyreonTimers` (`PyreonTimers.kt`) — the mirror of the Swift lowering.
      {
        const timer = kotlinTimerCall(e, indent)
        if (timer !== undefined) return timer
      }
      // `Date.now()` — JS ms-since-epoch. `Date` is an unresolved reference
      // on Kotlin (verbatim emit failed) — lower to
      // `System.currentTimeMillis().toDouble()` (Double: Kotlin Int is
      // 32-bit, ms-since-epoch overflows it; the inference types this
      // float). `Date.parse` / `Date.UTC` lower at parse time
      // (date-lowering.ts); any other `Date.*` static that reaches here → NAMED
      // warning (mirror of Swift).
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Date'
      ) {
        if (e.callee.property === 'now' && e.args.length === 0) {
          return 'System.currentTimeMillis().toDouble()'
        }
        _emitWarnings.push(
          `Date.${e.callee.property}(...) has no native lowering — the supported statics are Date.now(), Date.parse(text) and Date.UTC(year, month, …) with up to seven arguments (a date is its epoch milliseconds, a Double). Format or parse dates in display logic on the platform side.`,
        )
      }
      // `Math.<fn>(args)` — DOUBLE-DOMAIN math. The generic passthrough
      // `Math.sqrt(16)` resolves to `java.lang.Math.sqrt(double)` but rejects
      // an Int arg ("type mismatch") — Kotlin does NOT auto-widen Int→Double
      // for a java method call — and `sign`/`trunc`/`log2` don't exist on
      // java.lang.Math at all. Coerce every arg `.toDouble()` (identity on a
      // Double, so it's safe regardless of the arg's type) and remap the
      // three non-java fns to `kotlin.math`. Int-friendly fns (abs/max/min)
      // and constants (PI/E)/random + floor/ceil/round are left to the
      // generic emit (they already validate). Swift parses its Math fine
      // (free functions + literal inference), so this is Kotlin-only.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Math'
      ) {
        // TOTALITY seam — see the Swift twin. Every ECMAScript `Math` member
        // the two sets below do NOT carry is lowered (or named) in
        // `math-lowering.ts`; it returns null for everything they do.
        if (e.args.every((a) => a.kind !== 'spread')) {
          const lowered = lowerMathCall({
            target: 'kotlin',
            member: e.callee.property,
            args: e.args.map((a) => emitKotlinExpr(a, indent)),
            argIsFloat: e.args.map((a) => {
              const t = inferType(a, _kotlinExprInferCtx)
              if (t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float')) return true
              return t.kind === 'number' && t.float === true
            }),
          })
          if (lowered !== null) {
            if ('warn' in lowered) _emitWarnings.push(lowered.warn)
            else return lowered.code
          }
        }
        // 2-arg mixed Int/Double: java.lang.Math has no (Int, Double)
        // overload (Kotlin literals do not adapt like Swift's) —
        // `Math.max(2, Math.ceil(x))` fails. Coerce the int side.
        if (
          (e.callee.property === 'max' || e.callee.property === 'min') &&
          e.args.length === 2 &&
          e.args.every((a) => a.kind !== 'spread')
        ) {
          const fl = (x: ExprIR): 'double' | 'int' | 'other' => {
            const t2 = inferType(x, _kotlinExprInferCtx)
            if (t2.kind === 'typeRef' && (t2.name === 'Double' || t2.name === 'Float'))
              return 'double'
            if (t2.kind !== 'number') return 'other'

            return t2.float === true ? 'double' : 'int'
          }
          const f0 = fl(e.args[0]!)
          const f1 = fl(e.args[1]!)
          if ((f0 === 'double' && f1 === 'int') || (f0 === 'int' && f1 === 'double')) {
            const a0 = emitKotlinExpr(e.args[0]!, indent)
            const a1 = emitKotlinExpr(e.args[1]!, indent)
            const w0 = f0 === 'int' ? `(${a0}).toDouble()` : a0
            const w1 = f1 === 'int' ? `(${a1}).toDouble()` : a1

            return `Math.${e.callee.property}(${w0}, ${w1})`
          }
        }
        // `Math.max(...arr)` / `Math.min(...arr)` — spread form (mirror of the
        // Swift lowering; raw emit was a SILENT "unresolved reference").
        if (
          (e.callee.property === 'max' || e.callee.property === 'min') &&
          e.args.length === 1 &&
          e.args[0]!.kind === 'spread'
        ) {
          // -Infinity / Infinity for an EMPTY list, as on the web — a Double (`Long.MIN_VALUE` was the old answer).
          const spreadArg = (e.args[0]! as { kind: 'spread'; argument: ExprIR }).argument
          return `${e.callee.property === 'max' ? 'pyreonMax' : 'pyreonMin'}(${emitKotlinExpr(spreadArg, indent)})`
        }
        const fn = e.callee.property
        // java.lang.Math Double-domain fns — keep `Math.<fn>`, coerce args.
        const JAVA_MATH_DOUBLE = new Set([
          'sqrt',
          'cbrt',
          'pow',
          'hypot',
          'sin',
          'cos',
          'tan',
          'asin',
          'acos',
          'atan',
          'atan2',
          'sinh',
          'cosh',
          'tanh',
          'log',
          'log10',
          'exp',
        ])
        // Not on java.lang.Math (or differently named) — use kotlin.math.
        const KOTLIN_MATH_REMAP: Record<string, string> = {
          sign: 'kotlin.math.sign',
          trunc: 'kotlin.math.truncate',
          log2: 'kotlin.math.log2',
        }
        if (JAVA_MATH_DOUBLE.has(fn) || KOTLIN_MATH_REMAP[fn] !== undefined) {
          const args = e.args.map((a) => kotlinAsDouble(a, emitKotlinExpr(a, indent))).join(', ')
          const callee = KOTLIN_MATH_REMAP[fn] ?? `Math.${fn}`
          return `${callee}(${args})`
        }
      }
      // `Array.from(x)` → `(x).toList()` (shallow copy). `Array.from(x, fn)` →
      // `x.map(fn)` (reuses the `.map` emit). `Array.isArray(x)` → `true` (a
      // typed source IS statically an array). The generic emit would produce
      // `Array.from(...)` / `Array.isArray(...)` → INVALID Kotlin ("cannot
      // infer type for type parameter 'T'", confirmed via kotlinc).
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Array'
      ) {
        if (e.callee.property === 'isArray') return 'true'
        if (e.callee.property === 'from') {
          // `Array.from({ length: n }, (_, i) => body)` → `(0 until n).map { i -> body }`.
          const range = objectLengthRangeForm(e)
          if (range !== null) {
            // Seed the INDEX param as Int for the body emit — the Swift
            // twin's comment has the rationale; here the bailed synthesis
            // emitted `(id = i, …)` NAMED-TUPLE syntax, which is not Kotlin
            // at all (a syntax error at the site).
            const had = _kotlinExprInferCtx.locals.has(range.indexParam)
            const prev = _kotlinExprInferCtx.locals.get(range.indexParam)
            _kotlinExprInferCtx.locals.set(range.indexParam, { kind: 'number' })
            try {
              return `(0 until ${emitKotlinExpr(range.lenExpr, indent)}).map({ ${kotlinIdent(range.indexParam)} -> ${emitKotlinExpr(range.body, indent)} })`
            } finally {
              if (had) _kotlinExprInferCtx.locals.set(range.indexParam, prev!)
              else _kotlinExprInferCtx.locals.delete(range.indexParam)
            }
          }
          const mapForm = arrayFromMapRewrite(e)
          if (mapForm !== null) return emitKotlinExpr(mapForm, indent)
          if (e.args.length === 1 && e.args[0]!.kind !== 'object') {
            // A string iterates by CODE POINT on the web; `.toList()` gave Chars (UTF-16 units).
            if (unwrapOptionalType(inferType(e.args[0]!, _kotlinExprInferCtx)).kind === 'string') {
              return `pyreonCodePoints(${emitKotlinExpr(e.args[0]!, indent)})`
            }

            return `(${emitKotlinExpr(e.args[0]!, indent)}).toList()`
          }
          // Any OTHER `Array.from({ length: n }, …)` shape — the 1-arg form (no
          // map fn), a block-body callback, or one that references the
          // (always-`undefined`) element param — is not lowered: name it loudly
          // rather than drop it.
          _emitWarnings.push(
            '`Array.from({ length: n })` without an `(_, index) => expr` map callback is not supported on native — this call keeps the raw `Array.from(` emit (a kotlinc error at the site). Use `Array.from({ length: n }, (_, i) => …)`, `(0 until n).map { … }`, or a numeric loop.',
          )
        }
      }
      // `Number.isInteger(x)` — mirror of the Swift lowering (raw emit was
      // a SILENT "unresolved reference 'Number'").
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Number' &&
        e.callee.property === 'isInteger' &&
        e.args.length === 1
      ) {
        const nt0 = inferType(e.args[0]!, _kotlinExprInferCtx)
        const nt =
          nt0.kind === 'typeRef' && (nt0.name === 'Double' || nt0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : nt0
        const argStr = emitKotlinExpr(e.args[0]!, indent)
        if (nt.kind === 'number' && nt.float !== true) return 'true'
        if (nt.kind === 'number') {
          return `((${argStr}) % 1.0 == 0.0)`
        }
        _emitWarnings.push(
          `Number.isInteger(${argStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively. Give the argument a resolvable number type.`,
        )
      }
      // `isNaN(x)` — mirror of the Swift lowering (SILENT fail).
      if (e.callee.kind === 'identifier' && e.callee.name === 'isNaN' && e.args.length === 1) {
        const nT0 = inferType(e.args[0]!, _kotlinExprInferCtx)
        const nT =
          nT0.kind === 'typeRef' && (nT0.name === 'Double' || nT0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : nT0
        const parseTest = kotlinParseFailureTest(e.args[0]!, indent, 'isNaN')
        if (parseTest !== null) return parseTest
        const nStr = emitKotlinExpr(e.args[0]!, indent)
        if (nT.kind === 'number' && nT.float !== true) {
          warnKotlinIntegerNaNTest('isNaN', e.args[0]!, nStr)
          return 'false'
        }
        if (nT.kind === 'number') return `(${nStr}).isNaN()`
        _emitWarnings.push(
          `isNaN(${nStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively.`,
        )
      }
      // `isFinite(x)` / `Number.isFinite(x)` — mirror of the Swift lowering.
      if (e.callee.kind === 'identifier' && e.callee.name === 'isFinite' && e.args.length === 1) {
        const fT0 = inferType(e.args[0]!, _kotlinExprInferCtx)
        const fT =
          fT0.kind === 'typeRef' && (fT0.name === 'Double' || fT0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : fT0
        const parseTest = kotlinParseFailureTest(e.args[0]!, indent, 'isFinite')
        if (parseTest !== null) return parseTest
        const fStr = emitKotlinExpr(e.args[0]!, indent)
        if (fT.kind === 'number' && fT.float !== true) {
          warnKotlinIntegerNaNTest('isFinite', e.args[0]!, fStr)
          return 'true'
        }
        if (fT.kind === 'number') return `(${fStr}).isFinite()`
        _emitWarnings.push(
          `isFinite(${fStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively.`,
        )
      }
      // `crypto.randomUUID()` — mirror of the Swift lowering; `java.util.UUID` prints lower-case like the web.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'crypto' &&
        e.callee.property === 'randomUUID' &&
        e.args.length === 0
      ) {
        return 'java.util.UUID.randomUUID().toString()'
      }
      // `Boolean(x)` — JS truthiness coercion as a VALUE. Kotlin has no
      // `Boolean(x)` function (the raw emit fails "unresolved reference"),
      // so lower by the arg's INFERRED type — the mirror of the Swift
      // lowering (see emit-swift.ts): bool → identity; number → `!= 0`;
      // string → `.isNotEmpty()`; optional number/string → check the inner
      // value ((x ?: 0) != 0 — JS Boolean(undefined)=Boolean(0)=false);
      // other optionals → `!= null`. Unresolvable arg type → raw emit + a
      // NAMED warning (kotlinc names the site — never a silent drop).
      if (e.callee.kind === 'identifier' && e.callee.name === 'Boolean' && e.args.length === 1) {
        // The same truthiness as `!!v` and a condition (truthiness.ts); a non-path argument is parenthesized, so an
        // `if` expression keeps its grouping (`Boolean(c ? a : b)`, #5207).
        const test = truthTest(e.args[0]!, _kotlinExprInferCtx)
        if (test !== null) {
          const truth = kotlinTruthOf(test, (x) => emitKotlinExpr(x, indent))

          return test.kind === 'boolean' && !test.optional && test.truthy ? truth : `(${truth})`
        }
        const arg = emitKotlinExpr(e.args[0]!, indent)
        _emitWarnings.push(
          `Boolean(${arg}): the argument's type could not be inferred, so the JS-truthiness lowering (!= 0 / isNotEmpty / != null) cannot be chosen — emitting the raw call, which does not compile on Kotlin. Give the argument a resolvable type (signal<T>, a typed param, a declared struct field).`,
        )

        return `Boolean(${arg})`
      }
      // A member-scope receiver exposes signal reads as stored properties.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        _activeMemberReceiverKotlin !== undefined &&
        e.callee.object.name === _activeMemberReceiverKotlin &&
        e.args.length === 0 &&
        _signalNames.has(e.callee.property)
      ) {
        return kotlinIdent(memberName(e.callee.property))
      }
      // Service accessor reads (services.ts `accessorReads`) — the web spells
      // them as accessors (`bt.scanning()`), the native container stores them as
      // properties, so the parens drop. A member also listed in `kotlinState` is
      // Compose `MutableState` and takes `.value`; a plain getter
      // (`available`, `supported`, every `useDeviceInfo` read) takes neither
      // parens nor `.value`.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.args.length === 0
      ) {
        const svc = _serviceBindingsKotlin.get(e.callee.object.name)
        if (svc?.accessorReads?.includes(e.callee.property) === true) {
          const base = `${kotlinIdent(e.callee.object.name)}.${kotlinIdent(e.callee.property)}`
          return svc.kotlinState?.includes(e.callee.property) === true ? `${base}.value` : base
        }
      }
      // Swift twin: a service method's arguments built as its declared parameter types (#5105).
      if (e.callee.kind === 'member' && e.callee.object.kind === 'identifier') {
        const svc = hidesService(e.callee.object) ? undefined : _serviceBindingsKotlin.get(e.callee.object.name)
        const args =
          svc === undefined
            ? undefined
            : serviceCallArguments(svc, `${e.callee.object.name}.${e.callee.property}`, e.callee.property, e.args, {
                target: 'kotlin',
                against: (t, v) => emitKotlinAgainst(t, v, indent),
                closureHead: (ps) => (ps.length === 0 ? '{' : `{ ${ps.map(kotlinIdent).join(', ')} ->`),
                typeOf: (v) => inferType(v, _kotlinExprInferCtx),
                outerFunction,
              })
        if (args !== undefined) return `${kotlinIdent(e.callee.object.name)}.${kotlinIdent(e.callee.property)}(${args.join(', ')})`
      }
      // `parseInt(s)` / `parseFloat(s)` / `Number(s)` → Kotlin
      // `(s).toIntOrNull() ?: 0` / `(s).toDoubleOrNull() ?: 0.0`. JS returns
      // NaN on failure; the `?:` default keeps a non-null Int/Double.
      // `Number(x)` coerces to a float-capable number → Double. A radix arg
      // is ignored.
      if (
        e.callee.kind === 'identifier' &&
        (e.callee.name === 'parseInt' ||
          e.callee.name === 'parseFloat' ||
          e.callee.name === 'Number') &&
        e.args.length >= 1
      ) {
        const arg = emitKotlinExpr(e.args[0]!, indent)
        // A STRING argument goes through the runtime's ECMAScript algorithms (`PyreonNumber.kt`) — the mirror of the
        // Swift lowering; `toLongOrNull()` / `toDoubleOrNull()` demand the whole string in Kotlin's grammar.
        if (inferType(e.args[0]!, _kotlinExprInferCtx).kind === 'string') {
          if (e.callee.name === 'parseInt') {
            const radix = e.args[1]
            return radix === undefined
              ? `(pyreonParseInt(${arg}) ?: 0L)`
              : `(pyreonParseInt(${arg}, ${kotlinIntArg(radix, indent)}) ?: 0L)`
          }

          return e.callee.name === 'parseFloat' ? `pyreonParseFloat(${arg})` : `pyreonToNumber(${arg})`
        }
        if (e.callee.name === 'parseInt') {
          // The radix used to be DROPPED: `parseInt(hex, 16)` decoded as base
          // 10 and returned 0 for `'ff'` — a plausible number that flowed on.
          const radix = e.args[1]
          if (radix !== undefined) {
            const r = kotlinIntArg(radix, indent)
            return `((${arg}).toLongOrNull(${r}) ?: 0L)`
          }

          return `((${arg}).toLongOrNull() ?: 0L)`
        }
        if (e.callee.name === 'Number') {
          // `Number(n)` over a NUMBER: the int→double conversion (`int-to-double.ts`). `toDoubleOrNull` exists only
          // on String, so the generic emit below did not compile for one.
          const conv = numberConversion(e.args[0]!, kotlinFloatness)
          if (conv === 'identity') return arg
          if (conv === 'widen') return `(${arg}).toDouble()`
          // `Number(true)` is 1 on the web; Kotlin has no Boolean→Double conversion (Swift's twin emits `b ? 1 : 0`).
          if (inferType(e.args[0]!, _kotlinExprInferCtx).kind === 'boolean') return `(if (${arg}) 1.0 else 0.0)`
        }

        return `((${arg}).toDoubleOrNull() ?: 0.0)`
      }
      // Phase-5 native-container reactive FIELD read via the web signal-read
      // idiom `ws.lastMessage()` → `ws.lastMessage.value` (drop the call parens
      // — the field is a Compose MutableState property, so `.value()` would
      // invoke the value as a function). Method calls (`ws.send(...)`, args
      // present) and Bool getters read bare via the generic emit below.
      if (
        e.args.length === 0 &&
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        isContainerMutableStateField(e.callee.object.name, e.callee.property)
      ) {
        return `${kotlinIdent(e.callee.object.name)}.${kotlinIdent(e.callee.property)}.value`
      }
      // `count.subscribe(fn)`, `theme.remove()`, … — the rest of the signal OBJECT's API, called on the signal itself,
      // has no native counterpart: natively the name is a plain property holding the value (signal-object-methods.ts).
      if (e.callee.kind === 'member' && e.callee.object.kind === 'identifier' && _signalNames.has(e.callee.object.name)) {
        const w = unloweredSignalMethodWarning(e.callee.object.name, e.callee.property, 'kotlin')
        if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
      }
      // `.update(fn)` lowering — mirror of emit-swift's (see its doc
      // comment): IR-level param substitution into an assignment.
      if (e.callee.kind === 'member' && e.callee.property === 'update' && e.args.length === 1) {
        const target = e.callee.object
        if (target.kind === 'identifier' && _signalNames.has(target.name)) {
          const value = updatedValue(e.args[0]!, target, inferType(target, _kotlinExprInferCtx))
          if (value !== undefined) return `${emitKotlinExpr(target, indent)} = ${emitKotlinExpr(value, indent)}`
          _emitWarnings.push(updateWarning('kotlin'))
        }
      }
      // `signal.set(x)` → `signal = x` (Kotlin's `by mutableStateOf` is a var).
      // Gated to ONE argument — a 2-arg `.set(k, v)` is a Map write.
      if (
        e.callee.kind === 'member' &&
        e.callee.property === 'set' &&
        e.args.length === 1 &&
        // DENY-BY-DEFAULT for an identifier receiver — mirror of the Swift
        // emit. Rewrite only when the name is a KNOWN signal/computed. The
        // previous allow-by-default exclusion list was a silent-hole
        // generator: every binding whose `set` is a REAL method had to be
        // remembered, and a forgotten one emitted `x = v` against a `val`
        // ("val cannot be reassigned"). Member-expression receivers keep the
        // old behaviour — they are not tracked in _signalNames.
        (e.callee.object.kind !== 'identifier' || _signalNames.has(e.callee.object.name))
      ) {
        const target = emitKotlinExpr(e.callee.object, indent)
        // Enum-aware: when the target signal is enum-typed, set the
        // active-enum context so a string-literal arg rewrites to a
        // qualified enum case. Mirrors the Swift emit's pattern.
        const outerEnumType = _activeEnumType
        if (e.callee.object.kind === 'identifier') _activeEnumType = _signalEnumTypes.get(e.callee.object.name)
        // Typed by the SIGNAL, not by the literal's shape — see the Swift twin.
        const targetType = inferType(e.callee.object, _kotlinExprInferCtx)
        // The enum ↔ String boundary (enum-string.ts): a String set on an enum signal is looked up by its raw value, an
        // enum set on a String signal is its raw value.
        const value = e.args[0]
          ? kotlinAtStringPosition(targetType, e.args[0], emitKotlinAgainst(targetType.kind === 'unknown' ? undefined : targetType, e.args[0], indent))
          : '0'
        _activeEnumType = outerEnumType

        return `${target} = ${value}`
      }
      // Disambiguate signal/computed read vs function call for zero-
      // arg identifier calls — same rationale as emit-swift.ts.
      // Known function decl: keep parens (function call). Everything
      // else (signal/computed/undeclared): bare emit so undeclared
      // identifiers continue to round-trip via Kotlin's auto-read
      // delegated `var by` shape.
      if (e.callee.kind === 'identifier' && e.args.length === 0) {
        if (isFunctionInScope(e.callee.name, e.callee)) {
          // `cb?.()` on an optional callback invokes through `?.invoke()`, like the general call tail.
          return `${kotlinModuleCallableRef(e.callee)}${e.optional === true ? '?.invoke' : ''}()`
        }
        // A web service accessor is CALLED (`net()`, `state()`, `s()`);
        // natively the container exposes the value as a property (services.ts
        // `callRead`): `net()` → `net.isOnline.value` (the MutableState-backed
        // reactive Bool on PyreonNetworkStatus), `s()` → `s.insets`. The bare
        // identifier would fall through to `if (net)` — uncompilable, the
        // container isn't a Bool. `.value` is appended when the property is
        // listed in `kotlinState`.
        const svc = _serviceBindingsKotlin.get(e.callee.name)
        if (svc?.callRead !== undefined) {
          const read = `${kotlinIdent(e.callee.name)}.${svc.callRead}`
          return svc.kotlinState?.includes(svc.callRead) === true ? `${read}.value` : read
        }
        if (isModuleStateReadKt(e.callee.name)) return `${moduleStateClassName()}.${kotlinIdent(e.callee.name)}`

        return kotlinIdent(e.callee.name)
      }
      // TS-method translation (Phase 2 follow-up). When the callee is a
      // member expression naming a known TS method with a different
      // Kotlin name, rewrite. Closes the remaining TS-method typecheck
      // blockers beyond what the `length` extension preamble handles:
      //
      //   X.some(p)     →  X.any(p)
      //   X.every(p)    →  X.all(p)
      //   X.includes(v) →  X.contains(v)
      //   X.indexOf(v)  →  X.indexOf(v)  (same name, passes through)
      //   X.find(p)     →  X.find(p)     (same name + same lambda contract)
      //   X.trim()      →  X.trim()      (same name + same contract)
      //
      // `.filter` / `.map` / `.forEach` already match semantically and
      // pass through unchanged. `.reduce` does NOT: Kotlin's `reduce`
      // takes ONLY a combiner (no initial value, reduces to the element
      // type), so the JS 2-arg `reduce(reducer, initial)` form must
      // lower to `fold(initial, reducer)` — handled below.
      // The warning count after the method arms' operands are emitted — an arm
      // that already named its shape suppresses the generic shape warning.
      let warningsBeforeArms = -1
      // What a component calls on its props is the caller's function, also under the name of a method: `props.reverse()`.
      const isProp = propRefName(e.callee, _activePropsParamName) !== null
      if (e.callee.kind === 'member' && !isProp) {
        const obj = emitKotlinExpr(e.callee.object, indent)
        // A method call whose RECEIVER chain is optional must keep the chain
        // optional: `m?.handles?.filter(…)`. The member emit already
        // propagates `?.` for a property read, but every array/string method
        // below hard-coded a plain dot, so `m?.handles.filter(…)` reached
        // kotlinc as "only safe (?.) or non-null asserted (!!.) calls are
        // allowed on a nullable receiver" — with no warning from PMTC.
        //
        // The INDEX form (`${obj}[i]`) is deliberately untouched: Kotlin has no
        // `?[`, so an optional receiver there needs `?.get(i)`, which is a
        // different rewrite and is left as a named gap rather than half-done.
        const objDot = e.callee.optional === true || chainHasOptional(e.callee.object) ? '?.' : '.'
        const prop = e.callee.property
        // Arguments JS itself ignores (a `thisArg`, any argument to
        // `toUpperCase()` / `trim()` / `reverse()`) — lower the core arity,
        // named. See method-shapes.ts.
        const recvKind = methodReceiverKind(inferType(e.callee.object, _kotlinExprInferCtx))
        const ignored = ignoredTrailingArgs(prop, e.args.length, recvKind)
        if (ignored !== undefined) {
          if (!_emitWarnings.includes(ignored.warning)) _emitWarnings.push(ignored.warning)
          return emitKotlinExpr({ ...e, args: e.args.slice(0, ignored.core) }, indent)
        }
        const pattern = listPatternWarning(e, _kotlinExprInferCtx)
        if (pattern !== undefined && !_emitWarnings.includes(pattern)) _emitWarnings.push(pattern)
        const foldIndex = recvKind === 'array' ? foldIndexWarning(prop, e.args[0]) : undefined
        if (foldIndex !== undefined && !_emitWarnings.includes(foldIndex)) _emitWarnings.push(foldIndex)
        const receiverType = inferType(e.callee.object, _kotlinExprInferCtx)
        const overPairs = mapForEach(e, receiverType)
        if (overPairs) return `${obj}${objDot}toList()${objDot}forEach(${emitKotlinPairLambda(e, overPairs, indent)})`
        const overValues = setForEach(e, receiverType)
        if (overValues) return emitKotlinExpr(overValues, indent)
        // Labeled-return wiring for MULTI-STATEMENT plain (1-param)
        // callbacks — the call site knows the emitted Kotlin method name
        // (the return label). 2-param INDEX callbacks keep their own
        // dedicated paths (emitKotlinIndexedBody call sites below); this
        // block only fires for 1-param arrows with statement bodies. It
        // runs BEFORE the eager `argExprs` emission below — emitting a
        // multi-statement arrow as a plain expression would push a
        // spurious "body DROPPED" warning before this block could rewrite it.
        {
          const PLAIN_CALLBACK_LABELS: Record<string, string> = {
            filter: 'filter',
            map: 'map',
            forEach: 'forEach',
            flatMap: 'flatMap',
            find: 'find',
            findLast: 'findLast',
            some: 'any',
            every: 'all',
          }
          const label = PLAIN_CALLBACK_LABELS[prop]
          const cb = e.args[0]
          if (
            label !== undefined &&
            e.args.length === 1 &&
            cb !== undefined &&
            cb.kind === 'arrow' &&
            cb.params.length === 1 &&
            cb.stmts !== undefined &&
            cb.stmts.length > 0
          ) {
            return `${obj}${objDot}${label}(${emitKotlinPlainCallback(cb, indent, label)})`
          }
        }
        markForEachBodyDiscarded(e, _discardedKotlin)
        // The arm of such a method writes its index callback itself: emitted here too, a body that returns would warn.
        const indexed = recvKind === 'array' && INDEXED_CALLBACK_METHODS.has(prop) ? indexedArrayCallback(e.args) : null
        const argExprs = e.args.map((a) => (a === indexed ? '' : emitKotlinExpr(a, indent)))
        const byValue = kotlinNumericSearch(e, prop, objDot, obj, argExprs)
        if (byValue !== undefined) return byValue
        warningsBeforeArms = _emitWarnings.length
        // Map/Set method vocabulary — mirror of the Swift rewrites, typed
        // off the receiver's inferred kind.
        {
          const rawRecvT = inferType(e.callee.object, _kotlinExprInferCtx)
          // An OPTIONAL `Map` / `Set` receiver (`find(1)?.has(k)`) reads through `?.`, as on Swift (#5340).
          const optionalRecv = e.callee.optional === true || typeIsOptional(rawRecvT)
          const recvT = optionalRecv ? unwrapOptionalType(rawRecvT) : rawRecvT
          const recvDot = optionalRecv ? '?.' : objDot
          if (optionalRecv && recvT.kind === 'map' && prop === 'get' && e.args.length === 1) {
            return `${obj}?.get(${emitKotlinAgainst(recvT.key, e.args[0]!, indent)})`
          }
          if (optionalRecv && recvT.kind === 'map' && prop === 'has' && e.args.length === 1) {
            return `${obj}?.containsKey(${emitKotlinAgainst(recvT.key, e.args[0]!, indent)})`
          }
          if (optionalRecv && recvT.kind === 'set' && prop === 'has' && e.args.length === 1) return `${obj}${recvDot}contains(${argExprs[0]!})`
          if (recvT.kind === 'map') {
            // Mirror of the Swift twin: key / value args take the MAP's types,
            // never the surrounding expectation (an enum comparison leaked
            // into the key as `m[Status.a]`).
            // The surrounding enum context is CLEARED first: `withExpectedTypeKotlin` sets
            // it for an enum type but never unsets an outer one.
            const typedArg = (i: number, t: TypeIR): string => {
              const prevEnum = _activeEnumType
              _activeEnumType = undefined
              try {
                return emitKotlinAgainst(t, e.args[i]!, indent)
              } finally {
                _activeEnumType = prevEnum
              }
            }
            const k = (i: number) => typedArg(i, recvT.key)
            const v = (i: number) => typedArg(i, recvT.value)
            if (prop === 'set' && e.args.length === 2) return `${obj}[${k(0)}] = ${v(1)}`
            if (prop === 'get' && e.args.length === 1) return `${obj}[${k(0)}]`
            // The keys / values as a list, in insertion order (`mutableMapOf` is a LinkedHashMap).
            if (prop === 'keys' && e.args.length === 0) return `${obj}${objDot}keys.toList()`
            if (prop === 'values' && e.args.length === 0) return `${obj}${objDot}values.toList()`
            if (prop === 'has' && e.args.length === 1)
              return `${obj}${objDot}containsKey(${k(0)})`
            if (prop === 'delete' && e.args.length === 1) return `${obj}${objDot}remove(${k(0)})`
            if (prop === 'clear' && e.args.length === 0) return `${obj}${objDot}clear()`
          }
          if (recvT.kind === 'set') {
            if (prop === 'add' && e.args.length === 1) return `${obj}${objDot}add(${argExprs[0]!})`
            if (prop === 'has' && e.args.length === 1)
              return `${obj}${objDot}contains(${argExprs[0]!})`
            if (prop === 'delete' && e.args.length === 1)
              return `${obj}${objDot}remove(${argExprs[0]!})`
            if (prop === 'clear' && e.args.length === 0) return `${obj}${objDot}clear()`
          }
          // `d.toJSON()` / `d.valueOf()` — natively a date IS its epoch milliseconds (date-lowering.ts). No JavaScript
          // number has a `toJSON`, so on a number receiver it is a date's: the ISO string `d.toISOString()` lowers to. An
          // UNKNOWN receiver is a date too: a signal seeded with `new Date(…)` infers no type here, and a plugin binding
          // whose runtime defines `toJSON` (a flow) was lowered above. `valueOf()` is the receiver itself for every
          // value — a date's milliseconds, a number, a string — so it needs no type.
          if (e.args.length === 0 && e.callee.optional !== true) {
            if (prop === 'toJSON' && (recvT.kind === 'number' || (recvT.kind === 'unknown' && !rootedAtExtDecl(e.callee.object, _kotlinExprInferCtx)))) {
              return emitKotlinExpr({ kind: 'call', callee: madeIdentifier('pyreonDateISO'), args: [e.callee.object] }, indent)
            }
            if (prop === 'valueOf') return `(${obj})`
          }
        }
        // An in-place method on a place (`xs.reverse()`, `o.items.push(v)`) changes that place, as on the web, and
        // gives the web's result (in-place-methods.ts).
        {
          const inPlace = emitKotlinInPlace({ e, prop, obj, argExprs, recvKind, indent })
          if (inPlace !== undefined) return inPlace
        }
        const unknownReceiver = unknownReceiverWarning(prop, recvKind)
        if (unknownReceiver !== undefined && !isOwnMethod(receiverType, prop, _kotlinExprInferCtx.structs) && !_emitWarnings.includes(unknownReceiver)) _emitWarnings.push(unknownReceiver)
        switch (unknownReceiver === undefined ? prop : '') {
          case 'some': {
            // 2-param INDEX callback `.some((el, idx) => …)`: `withIndex()`
            // yields `IndexedValue(index, value)` (destructured `(idx, el)`,
            // index-FIRST) → `.any { (idx, el) -> … }`. Mirrors mapIndexed +
            // the shared `indexedArrayCallback` gate (#1934). Checked BEFORE the
            // 1-arg branch — a 2-PARAM arrow is still ONE argument.
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = kotlinIdent(cb.params[0]!)
              const idx = kotlinIdent(cb.params[1]!)
              return `${obj}${objDot}withIndex().any({ (${KOTLIN_INDEX_PARAM}, ${el}) ->${emitKotlinIndexedBody(cb, indent, 'any', idx)}})`
            }
            if (e.args.length === 1) {
              return `${obj}${objDot}any(${argExprs[0]!})`
            }
            break
          }
          case 'every': {
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = kotlinIdent(cb.params[0]!)
              const idx = kotlinIdent(cb.params[1]!)
              return `${obj}${objDot}withIndex().all({ (${KOTLIN_INDEX_PARAM}, ${el}) ->${emitKotlinIndexedBody(cb, indent, 'all', idx)}})`
            }
            if (e.args.length === 1) {
              return `${obj}${objDot}all(${argExprs[0]!})`
            }
            break
          }
          case 'filter': {
            // 1-arg `.filter(pred)` passes through unchanged; the 2-param INDEX
            // form is Kotlin's `filterIndexed { idx, el -> … }` (index-FIRST).
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = kotlinIdent(cb.params[0]!)
              const idx = kotlinIdent(cb.params[1]!)
              return `${obj}${objDot}filterIndexed({ ${KOTLIN_INDEX_PARAM}, ${el} ->${emitKotlinIndexedBody(cb, indent, 'filterIndexed', idx)}})`
            }
            if (e.args.length === 1) return `${obj}${objDot}filter(${argExprs[0]!})`
            break
          }
          case 'map':
          case 'forEach': {
            // JS `.map((el, idx) => …)` / `.forEach((el, idx) => …)` pass
            // (element, index); Kotlin's `.map`/`.forEach` lambda takes ONLY
            // the element, so a 2-param callback fails to infer. The
            // index-aware form is `mapIndexed { idx, el -> … }` /
            // `forEachIndexed { idx, el -> … }` — both are index-FIRST `(index,
            // element)`, so bind `idx, el` SWAPPED from the JS `(el, idx)`
            // order. 1-param callbacks fall through to the generic emit.
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = kotlinIdent(cb.params[0]!)
              const idx = kotlinIdent(cb.params[1]!)
              const fn = prop === 'map' ? 'mapIndexed' : 'forEachIndexed'

              return `${obj}${objDot}${fn}({ ${KOTLIN_INDEX_PARAM}, ${el} ->${emitKotlinIndexedBody(cb, indent, fn, idx)}})`
            }
            break
          }
          case 'includes':
            if (e.args.length === 1) {
              return `${obj}${objDot}contains(${argExprs[0]!})`
            }
            if (e.args.length === 2) {
              const lowered = kotlinPositionedSearch(
                'includes',
                recvKind,
                e,
                obj,
                objDot,
                argExprs,
                indent,
              )
              if (lowered !== null) return lowered
            }
            break
          // `startsWith` / `endsWith` / `split` pass through VERBATIM in
          // their 1-argument forms (the Kotlin stdlib spells them the same
          // way). The positioned forms do not: `startsWith(p, i)` returns
          // false for a negative `i` where JS clamps it to 0, `endsWith` has
          // no `endPosition`, and Kotlin's `split` limit means "at most n
          // parts, the last holding the rest" where JS TRUNCATES to n parts.
          // `indexOf` / `lastIndexOf` are also Int-typed on both sides of the
          // call in Kotlin — a TS integer is Long (see KOTLIN_INT), so the
          // 1-argument result widens; `List.indexOf` additionally has no
          // `fromIndex`, so the 2-argument positioned form applies to
          // `indexOf` only, not `lastIndexOf`.
          case 'localeCompare':
            // Mirror of the Swift lowering: the default locale's collator (`java.text.Collator` is ICU-backed on
            // Android), its Int result widened to the Long a TS number is.
            if (e.args.length === 1) {
              return kotlinAroundReceiver(obj, objDot, (recv) => kotlinLongOf(`java.text.Collator.getInstance().compare(${recv}, ${argExprs[0]!})`))
            }
            _emitWarnings.push(
              `.localeCompare(…) with a locale or options argument has no native lowering — only \`a.localeCompare(b)\` (the default locale) lowers. Emitting the raw call, which fails to compile.`,
            )
            break
          case 'indexOf':
          case 'lastIndexOf':
            // A STRING's last match of an empty search is its length on the web (`pyreonLastIndexOf`).
            if (prop === 'lastIndexOf' && recvKind === 'string' && e.args.length === 1) {
              return objDot === '?.' ? `${obj}?.let { pyreonLastIndexOf(it, ${argExprs[0]!}) }` : `pyreonLastIndexOf(${obj}, ${argExprs[0]!})`
            }
            if (e.args.length === 1) return kotlinLongOf(`${obj}${objDot}${prop}(${argExprs[0]!})`)
            if (prop === 'indexOf' && e.args.length === 2) {
              const lowered = kotlinPositionedSearch(
                prop,
                recvKind,
                e,
                obj,
                objDot,
                argExprs,
                indent,
              )
              if (lowered !== null) return lowered
            }
            break
          case 'startsWith':
          case 'endsWith':
          case 'split':
            // A STRING separator goes through `pyreonSplit`: Kotlin's `split("")` adds an empty string at each end,
            // where the web splits into UTF-16 code units (twin of the Swift arm).
            if (
              prop === 'split' &&
              recvKind === 'string' &&
              objDot === '.' &&
              (e.args.length === 1 || e.args.length === 2) &&
              inferType(e.args[0]!, _kotlinExprInferCtx).kind === 'string'
            ) {
              return `pyreonSplit(${obj}, ${argExprs.join(', ')})`
            }
            if (e.args.length === 2) {
              const lowered = kotlinPositionedSearch(
                prop,
                recvKind,
                e,
                obj,
                objDot,
                argExprs,
                indent,
              )
              if (lowered !== null) return lowered
            }
            break
          // `arr.push(x)` is Kotlin's `add` on a MutableList. Mirrors the
          // Swift `append` mapping; see that comment for why this shape
          // matters.
          case 'push': {
            warnPushFit(e.callee.object, e.args, _kotlinExprInferCtx)
            // Re-emitted: the fit check may have widened an integer literal into the list's `Double`.
            const pushed = e.args.map((a) => emitKotlinExpr(a, indent))
            // A struct's array FIELD (`o.items.push(x)`) is a read-only `List` property of a data class: append by
            // assigning the property (`var`), and answer the new length as the web does.
            if (objDot === '.' && (recvKind === 'array' || recvKind === undefined) && e.args.length > 0 && isStructFieldOfLocal(e.callee.object)) {
              return `run { ${obj} = ${obj} + listOf(${pushed.join(', ')}); ${obj}.size.toLong() }`
            }
            if (e.args.length === 1) {
              return `${obj}${objDot}add(${pushed[0]!})`
            }
            if (e.args.length > 1) {
              return `${obj}${objDot}addAll(listOf(${pushed.join(', ')}))`
            }
            break
          }
          case 'charAt':
            // JS `str.charAt(i)` returns the UTF-16 unit at `i` as a STRING, or "" out of range. Kotlin indexes
            // UTF-16 units natively; `getOrNull` gives the web's "" where `str[i]` threw (Swift: `pyreonCharAt`).
            if (e.args.length === 1)
              return kotlinAroundReceiver(obj, objDot, (recv) => `(${recv}.getOrNull(${kotlinIntArg(e.args[0]!, indent)})?.toString() ?: "")`)
            break
          case 'charCodeAt':
            // JS `s.charCodeAt(i)` → the UTF-16 code unit as Double (the JS
            // number). `.toInt()` on the index tolerates a Double-typed
            // engine index (valid on Int too); out-of-range crashes (JS
            // returns NaN) — caller's concern, same v1 rule as `charAt`.
            if (e.args.length === 1) return `${obj}[(${argExprs[0]!}).toInt()].code.toDouble()`
            break
          case 'padStart':
          case 'padEnd': {
            // Kotlin `String.padStart(len, padChar)` / `padEnd` ARE native —
            // but the pad arg is a Char, not a String. JS passes a String, so
            // a single-char string literal (`"0"`) becomes a Char (`'0'`);
            // omitted → native `padStart(len)` (Kotlin's default pad is a
            // space, matching JS). A multi-char/dynamic pad can't map to a
            // Char → falls through to the generic emit (mirrors the Swift
            // single-char-pad restriction).
            // The runtime's `pyreonPadStart` / `pyreonPadEnd` (Kotlin's own take one `Char` and throw for a negative
            // length): the pad repeated and cut to the gap, a space when omitted.
            if (e.args.length === 1 || e.args.length === 2) {
              const fn = prop === 'padStart' ? 'pyreonPadStart' : 'pyreonPadEnd'
              const rest = [kotlinAsLong(e.args[0]!, argExprs[0]!), ...e.args.slice(1).map((a, i) => kotlinTextOr(a, argExprs[i + 1]!, '" "'))].join(', ')

              return kotlinAroundReceiver(obj, objDot, (recv) => `${fn}(${recv}, ${rest})`)
            }
            break
          }
          case 'join':
            // JS `arr.join(sep?)` → Kotlin `joinToString(sep)`. JS's
            // default separator is "," — emit it explicitly when omitted
            // (Kotlin's joinToString default is ", ", which differs).
            // (Kotlin String.split / .replace already match JS as-is.)
            if (e.args.length <= 1) {
              const sep = e.args.length === 1 ? argExprs[0]! : '","'
              // A number prints as JavaScript prints it: `2.0.toString()` is "2.0" where the web gives "2" (#5199).
              const jt = inferType(e.callee.object, _kotlinExprInferCtx)
              // Each element as the web's `String(x)` gives it: an absent one as "" (`[undefined, 'x'].join('-')` is
              // "-x"; Kotlin's is "null"), a Double as JavaScript prints it, a nested array as its elements joined by ",".
              if (jt.kind === 'array') return kotlinArrayText(jt, obj, sep, objDot)

              return `${obj}${objDot}joinToString(${sep})`
            }
            break
          case 'find':
          case 'findLast': {
            // A callback that also takes the INDEX: `withIndex()` pairs, searched from the matching end. The
            // one-parameter form is Kotlin's own `find` / `findLast`.
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = kotlinIdent(cb.params[0]!)
              const idx = kotlinIdent(cb.params[1]!)
              const fn = prop === 'find' ? 'firstOrNull' : 'lastOrNull'

              return `${obj}${objDot}withIndex()${objDot}${fn}({ (${KOTLIN_INDEX_PARAM}, ${el}) ->${emitKotlinIndexedBody(cb, indent, fn, idx)}})?.value`
            }
            break
          }
          case 'concat': {
            // JS `arr.concat(other)` → Kotlin `list + other` (immutable
            // concat). Parenthesised so a following operator / `.method()`
            // binds to the whole concatenation. (Swift mirror: `arr + other`.)
            // A STRING: `a.concat(b, c)` is `a + b + c`, so it is emitted as that `+` chain and every operand takes
            // the binary operator's own text rule (a number's JS text).
            const plainArgs = e.args.length > 0 && !e.args.some((a) => a.kind === 'spread')
            const types = concatTypes(_kotlinExprInferCtx)
            const refuse = (warning: string): string => {
              if (!_emitWarnings.includes(warning)) _emitWarnings.push(warning)

              return `${obj}${objDot}concat(${argExprs.join(', ')})`
            }
            if (recvKind === 'string' && plainArgs) {
              if (e.args.some((a) => concatRefusesText(types.typeOf(a), types))) return refuse(concatNoTextWarning())
              if (objDot === '.') return `(${emitKotlinExpr(concatAsPlus(e.callee.object, e.args), indent)})`
              const text = emitKotlinExpr(concatAppendedText(e.args), indent)

              return kotlinAroundReceiver(obj, objDot, (recv) => `(${recv} + (${text}))`)
            }
            // An ARRAY: an array argument is appended element by element, any other value as one element.
            if (recvKind === 'array' && plainArgs) {
              const element = arrayElementType(types.typeOf(e.callee.object))
              const kinds = e.args.map((a) => concatPart(a, element, types))
              if (kinds.includes(undefined)) return refuse(concatUnknownArgWarning())
              const parts = argExprs.map((a, i) => (kinds[i] === 'item' ? `listOf(${a})` : isCompoundExpr(e.args[i]!) ? `(${a})` : a))

              return kotlinAroundReceiver(obj, objDot, (recv) => `(${[recv, ...parts].join(' + ')})`)
            }
            if (e.args.length === 1) {
              const arg = isCompoundExpr(e.args[0]!) ? `(${argExprs[0]!})` : argExprs[0]!

              return kotlinAroundReceiver(obj, objDot, (recv) => `(${recv} + ${arg})`)
            }
            break
          }
          case 'fill': {
            // JS `arr.fill(v)` → Kotlin `List(<n>) { v }` (immutable). The
            // canonical `Array(n).fill(v)` create-and-fill → count is the
            // `Array(n)` arg; a generic `arr.fill(v)` fills `arr.size` slots.
            // (Swift mirror: Array(repeating:count:).)
            if (e.args.length === 1) {
              const objExpr = e.callee.object
              if (
                objExpr.kind === 'call' &&
                objExpr.callee.kind === 'identifier' &&
                objExpr.callee.name === 'Array' &&
                objExpr.args.length === 1
              ) {
                const count = kotlinIntArg(objExpr.args[0]!, indent)
                return `List(${count}) { ${argExprs[0]!} }`
              }

              return `List(${obj}${objDot}size) { ${argExprs[0]!} }`
            }
            break
          }
          case 'at': {
            // JS `arr.at(i)` → Optional element with NEGATIVE indices from the
            // end. Kotlin `getOrNull` is null-safe but not negative-aware, so
            // resolve the index first. (Swift mirror: indices.contains check.)
            if (e.args.length === 1) {
              // ARRAY receivers only — String.getOrNull returns Char? (JS
              // returns a STRING) and .size doesn't exist on String — a
              // SILENT fail. String `.at` warns NAMED (mirror of Swift).
              const atT = inferType(e.callee.object, _kotlinExprInferCtx)
              // A STRING: the UTF-16 unit at the index as a one-unit string, or null out of range (`pyreonStringAt`).
              if (unwrapOptionalType(atT).kind === 'string') {
                const at = kotlinIndexArg(e.args[0]!, argExprs[0]!)

                return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonStringAt(${recv}, ${at})`)
              }
              const i = kotlinIntArg(e.args[0]!, indent)

              return kotlinAroundReceiver(obj, objDot, (recv) => `${recv}.getOrNull(if ((${i}) < 0) ${recv}.size + (${i}) else (${i}))`)
            }
            break
          }
          case 'slice': {
            // JS `arr.slice(start, end?)` / `str.slice(start, end?)`. Kotlin
            // has NO `slice(start, end)` (its `slice` takes a range/indices),
            // so the bare emit is invalid. `drop`/`take` lower uniformly —
            // both `List.drop(n).take(m)` → List and `String.drop(n).take(m)`
            // → String, and both CLAMP like JS (no out-of-range crash):
            //   slice(s, e) → drop(s).take(maxOf(0, e - s))
            //   slice(s)    → drop(s)
            //   slice()     → a copy (toList() for List; the String itself)
            // Negative indices (rare in JS) fall through to the generic emit.
            const sliceObjType = inferType(e.callee.object, _kotlinExprInferCtx)
            // A bound whose sign is not known at compile time: JavaScript's semantics, from the runtime.
            if (!sliceBoundsAreLiteral(e.args)) {
              const inner = sliceObjType.kind === 'union'
                ? (sliceObjType.branches.find((b) => b.kind !== 'undefined' && b.kind !== 'null') ?? sliceObjType)
                : sliceObjType
              if (inner.kind === 'string' || inner.kind === 'array') {
                const rest = argExprs.map((a, i) => kotlinAsLong(e.args[i]!, a)).join(', ')

                return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonSlice(${recv}, ${rest})`)
              }
            }
            const noNegative = e.args.every((a) => a.kind !== 'unary')
            // Negative-index idioms (Kotlin drop/take count from the front):
            //   slice(-m)    → takeLast(m)   (last m)
            //   slice(0, -n) → dropLast(n)   (drop last n)
            const negSlice = classifyNegativeSlice(e.args, (a) => kotlinIntArg(a, indent))
            if (negSlice) {
              switch (negSlice.kind) {
                case 'last':
                  return `${obj}${objDot}takeLast(${negSlice.n})`
                case 'dropLast':
                  return `${obj}${objDot}dropLast(${negSlice.n})`
                case 'dropFirstLast':
                  return `${obj}${objDot}drop(${negSlice.s}).dropLast(${negSlice.n})`
                case 'suffixDropLast':
                  return `${obj}${objDot}takeLast(${negSlice.m}).dropLast(${negSlice.n})`
              }
            }
            if (noNegative) {
              const s0 = e.args[0] !== undefined ? kotlinIntArg(e.args[0], indent) : ''
              if (e.args.length === 1) return `${obj}${objDot}drop(${s0})`
              if (e.args.length === 2) {
                return `${obj}${objDot}drop(${s0}).take(maxOf(0, (${kotlinIntArg(e.args[1]!, indent)}) - (${s0})))`
              }
              if (e.args.length === 0) {
                if (sliceObjType.kind === 'string') return obj
                if (sliceObjType.kind === 'array') return `${obj}${objDot}toList()`
              }
            }
            break
          }
          case 'findIndex':
            // JS `arr.findIndex(pred)` → Kotlin `indexOfFirst(pred)`
            // (Swift: `firstIndex(where:)`). Kotlin's `String.repeat(n)`
            // already matches JS, so `repeat` needs no Kotlin mapping.
            {
              // 2-param INDEX callback `.findIndex((el, idx) => …)`:
              // `indexOfFirst` takes only the element, so use `withIndex()
              // .firstOrNull { (idx, el) -> … }?.index ?: -1` to keep the JS
              // not-found sentinel + a plain `Int`. Checked BEFORE the 1-arg
              // branch (a 2-param arrow is still one argument).
              const cb = indexedArrayCallback(e.args)
              if (cb) {
                const el = kotlinIdent(cb.params[0]!)
                const idx = kotlinIdent(cb.params[1]!)
                return `(${obj}${objDot}withIndex().firstOrNull({ (${KOTLIN_INDEX_PARAM}, ${el}) ->${emitKotlinIndexedBody(cb, indent, 'firstOrNull', idx)}})?.index ?: -1).toLong()`
              }
            }
            if (e.args.length === 1)
              return kotlinLongOf(`${obj}${objDot}indexOfFirst(${argExprs[0]!})`, objDot)
            break
          case 'replaceAll':
            // JS `str.replaceAll(a, b)` → Kotlin `String.replace(a, b)`
            // (Kotlin's `replace` is replace-ALL — faithful; Swift uses
            // `replacingOccurrences`).
            if (e.args.length === 2)
              return `${obj}${objDot}replace(${argExprs[0]!}, ${argExprs[1]!})`
            break
          case 'replace':
            // JS `str.replace(a, b)` with a STRING pattern replaces only the
            // FIRST occurrence — Kotlin's `replace` replaces every one, so the
            // identical-looking call is the wrong function. `replaceFirst` with
            // String args is the literal, first-only twin.
            //
            // This arm used to be absent on the reasoning that the first-vs-all
            // mismatch made `replace` unmappable. The decision was right and
            // the FALLTHROUGH was not: an unmapped method is emitted verbatim,
            // so `s.replace(a, b)` compiled here and quietly replaced ALL
            // occurrences, while Swift emitted a method that does not exist
            // (`missing argument label 'with:'`) — one target silently wrong,
            // the other uncompilable, and no warning on either. "Deliberately
            // not mapped" only holds if something catches the shape.
            if (e.args.length === 2) {
              return `${obj}${objDot}replaceFirst(${argExprs[0]!}, ${argExprs[1]!})`
            }
            break
          case 'flat':
            // JS `arr.flat()` (one level) → Kotlin `flatten()` (Swift:
            // `flatMap { $0 }`). No-arg (depth-1) form only.
            if (e.args.length === 0) return `${obj}${objDot}flatten()`
            break
          case 'findLastIndex':
            if (e.args.length === 1 && indexedArrayCallback(e.args) === null) {
              return kotlinLongOf(`${obj}${objDot}indexOfLast(${argExprs[0]!})`, objDot)
            }
            break
          // `toReversed` is `reverse` on a copy, and `reversed()` below already returns a new list.
          case 'toReversed':
          case 'reverse':
            // JS `arr.reverse()` → Kotlin `reversed()` (non-mutating, returns
            // a new List<T> — render-safe, mirrors `rx.reverse`; Swift:
            // `Array(reversed())`).
            if (e.args.length === 0) return `${obj}${objDot}reversed()`
            break
          case 'reduce':
            // JS `arr.reduce(reducer, initial)` → Kotlin `fold(initial,
            // reducer)`. Kotlin's `reduce` takes ONLY a combiner (no
            // initial), so the 2-arg JS form needs `fold`. Mirrors
            // rx.reduce. The 1-arg form (`arr.reduce(cb)`) IS valid
            // Kotlin `reduce {}` → falls through to the generic emit.
            if (e.args.length === 2) {
              return `${obj}${objDot}fold(${argExprs[1]!}, ${argExprs[0]!})`
            }
            break
          case 'toFixed': {
            // JS `n.toFixed(d)` → the runtime's `pyreonToFixed` (PyreonNumber.kt), never
            // `"%.<d>f".format(…)`: `java.util.Formatter` rounds the SHORTEST decimal form half up, so
            // `(1.005).toFixed(2)` printed "1.01" and `(1.45).toFixed(1)` "1.5" with no warning (the web prints
            // "1.00" / "1.4", because it rounds the double's exact value). Locale-invariant by construction — the
            // 1-arg `String.format` used `Locale.getDefault()` and printed `1234,57` under a German locale.
            if (e.args.length === 0) return `pyreonToFixed(${obj}, 0)`
            if (e.args.length === 1) return `pyreonToFixed(${obj}, ${argExprs[0]!})`
            break
          }
          case 'toPrecision':
            if (e.args.length === 0) return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonNumberString(${recv})`)
            if (e.args.length === 1) return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonToPrecision(${recv}, ${argExprs[0]!})`)
            break
          case 'toString': {
            // `n.toString(radix)` is native Kotlin on an INTEGER (lowercase
            // digits, as JS). A fractional receiver has no `toString(radix)`
            // and is named by the shape warning below; `x.toString()` passes
            // through verbatim.
            const tsT = inferType(e.callee.object, _kotlinExprInferCtx)
            if (e.args.length === 1 && tsT.kind === 'number' && tsT.float !== true) {
              // The radix is a Kotlin `Int` parameter — narrow the same way
              // `kotlinIntArg` narrows every other Int-typed position (a TS
              // integer is Long by default now; see KOTLIN_INT).
              return `${obj}${objDot}toString(${kotlinIntArg(e.args[0]!, indent)})`
            }
            // A fractional number prints as JavaScript prints it, as `String(x)` does: `2.0.toString()` is "2.0" (#5199).
            const fractional =
              (tsT.kind === 'number' && tsT.float === true) || (tsT.kind === 'typeRef' && (tsT.name === 'Double' || tsT.name === 'Float'))
            if (e.args.length === 0 && fractional && objDot === '.') return `pyreonNumberString(${obj})`
            if (e.args.length === 0 && tsT.kind === 'array' && objDot === '.') return kotlinArrayText(tsT, obj)
            break
          }
          case 'toUpperCase':
            if (e.args.length === 0) return `${obj}${objDot}uppercase()`
            break
          case 'toLowerCase':
            if (e.args.length === 0) return `${obj}${objDot}lowercase()`
            break
          // `toSorted` is `sort` on a copy, and `sortedWith` below already returns a new list.
          case 'toSorted':
          case 'sort': {
            // JS `arr.sort((a,b) => <numeric>)` → Kotlin
            // `sortedWith(Comparator { a, b -> <numeric> })`. Kotlin's
            // `sort` mutates in place and has no lambda overload;
            // `sortedWith` returns a new list and the Comparator lambda
            // returns the JS comparator's Int directly (negative if a
            // should come first — same convention). v1: a 2-param arrow
            // comparator with an expression body; else falls through.
            const cmp = e.args[0]
            if (e.args.length === 1 && cmp!.kind === 'arrow' && cmp!.params.length === 2) {
              // Multi-statement comparator — the Comparator lambda COULD
              // take a labeled block, but the Swift side can't (Bool
              // conversion), so both targets warn for cross-target parity
              // (never silent; was the block-body sentinel drop).
              if (cmp!.stmts !== undefined && cmp!.stmts.length > 0) {
                _emitWarnings.push(
                  `.sort with a multi-statement comparator is not lowered — use an expression-body comparator ((a, b) => a - b) or precompute the key.`,
                )
                break
              }
            }
            // A comparator, or with no comparator the elements' JS text: `kotlinSortOrder`, shared with the in-place
            // forms.
            {
              const order = kotlinSortOrder(e, indent)
              if (order !== undefined) return `${obj}${objDot}sortedWith(${order})`
            }
            // Swift twin's rationale — any other shape broke out of this case
            // into the verbatim re-emit, silently.
            _emitWarnings.push(unloweredSortWarning(e.args.length === 0 ? 'no-comparator' : 'shape', prop === 'toSorted' ? prop : 'sort'))
            break
          }
          case 'repeat':
            if (e.args.length === 1)
              return `${obj}${objDot}repeat(${kotlinIntArg(e.args[0]!, indent)})`
            break
          case 'substr':
          case 'codePointAt': {
            // The runtime's `pyreonSubstr` / `pyreonCodePointAt` are out-of-range safe, as the web is
            // (`java.lang.String.codePointAt` throws past the end, where the web gives `undefined`).
            const max = prop === 'substr' ? 2 : 1
            if (e.args.length >= 1 && e.args.length <= max) {
              const fn = prop === 'substr' ? 'pyreonSubstr' : 'pyreonCodePointAt'
              const idx = e.args.map((a, i) => kotlinIndexArg(a, argExprs[i]!, i === 1 ? 'no bound' : 'zero')).join(', ')

              return kotlinAroundReceiver(obj, objDot, (recv) => `${fn}(${recv}, ${idx})`)
            }
            break
          }
          case 'normalize':
            // The runtime's `pyreonNormalize` maps the form's name to `java.text.Normalizer`'s; no argument is NFC.
            if (e.args.length <= 1) {
              const rest = e.args.map((a, i) => `, ${kotlinTextOr(a, argExprs[i]!, '"NFC"')}`).join('')

              return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonNormalize(${recv}${rest})`)
            }
            break
          case 'toLocaleLowerCase':
          case 'toLocaleUpperCase': {
            // The locale-aware case mapping: the device's locale with no argument, as the web uses the host's.
            const fn = prop === 'toLocaleLowerCase' ? 'lowercase' : 'uppercase'
            if (e.args.length === 0) return `${obj}${objDot}${fn}(java.util.Locale.getDefault())`
            if (e.args.length === 1 && inferType(e.args[0]!, _kotlinExprInferCtx).kind === 'string') {
              return `${obj}${objDot}${fn}(java.util.Locale.forLanguageTag(${argExprs[0]!}))`
            }
            break
          }
          case 'toSpliced': {
            // `splice` on a copy, which is the result (`pyreonToSpliced`).
            if (e.args.some((a) => a.kind === 'spread')) break
            if (e.args.length > 2) warnPushFit(e.callee.object, e.args.slice(2), _kotlinExprInferCtx)
            const rest = kotlinSpliceArgs(e, e.args.map((a) => emitKotlinExpr(a, indent)))

            return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonToSpliced(${recv}, ${rest})`)
          }
          case 'with': {
            // A copy with one element replaced (`pyreonWith`). Arrays only: `with` is an ordinary method name.
            if (e.args.length !== 2 || recvKind !== 'array') break
            warnPushFit(e.callee.object, e.args.slice(1), _kotlinExprInferCtx)
            const rest = `${kotlinIndexArg(e.args[0]!, argExprs[0]!)}, ${emitKotlinExpr(e.args[1]!, indent)}`

            return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonWith(${recv}, ${rest})`)
          }
          case 'reduceRight':
            // `fold` / `reduce` over the elements last to first (Kotlin's own `reduceRight` swaps the lambda's
            // parameters, so it is not the web's).
            if (e.args.length === 2) return `${obj}${objDot}asReversed()${objDot}fold(${argExprs[1]!}, ${argExprs[0]!})`
            if (e.args.length === 1) return `${obj}${objDot}asReversed()${objDot}reduce(${argExprs[0]!})`
            break
          case 'substring':
            // Kotlin's `String.substring` throws for a bound past the end, a negative bound and `start > end`,
            // where JavaScript clamps and swaps — `title.substring(0, 10)` on a shorter title crashed the app.
            // The runtime's `pyreonSubstring` has JavaScript's semantics; a Double bound truncates via `toLong()`.
            if (e.args.length === 1 || e.args.length === 2) {
              const rest = e.args.map((a) => kotlinAsLong(a, emitKotlinExpr(a, indent))).join(', ')

              return kotlinAroundReceiver(obj, objDot, (recv) => `pyreonSubstring(${recv}, ${rest})`)
            }
            break
          case 'toLocaleString':
            // No native locale-number-formatting equivalent. Degrade to
            // `.toString()` (valid, loses grouping) + warn — mirror of
            // the Swift backend.
            if (e.args.length === 0) {
              _emitWarnings.push(
                '.toLocaleString() reached the emitter unlowered — the built-in `ecmascript-intl` plugin (which lowers it to PyreonNumberFormat) is not active in this compiler. Emitting a plain string conversion (no locale, no grouping).',
              )

              return `(${obj}).toString()`
            }
            break
        }
      }
      // Swift twin's rationale — a JS Array/String method with no lowering
      // reaches this verbatim re-emit; name it.
      if (!isProp) warnUnmappedMemberMethod(e)
      // A MAPPED method whose arm did not cover this argument shape (and did
      // not already name it) — see method-shapes.ts.
      if (e.callee.kind === 'member' && !isProp && _emitWarnings.length === warningsBeforeArms) {
        const w = uncoveredMethodShapeWarning(
          e.callee.property,
          e.args.length,
          methodReceiverKind(inferType(e.callee.object, _kotlinExprInferCtx)),
          'kotlin',
        )
        if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
      }
      const callee = emitKotlinCallee(e.callee, indent)
      const params =
        e.callee.kind === 'identifier' ? _helperParamTypesKotlin.get(e.callee.name) : undefined
      if (params !== undefined && e.callee.kind === 'identifier') {
        for (const [i, a] of e.args.entries()) {
          const p = params[i]
          refuseNilIntoUntyped(a, inferType(a, _kotlinExprInferCtx), p, `the parameter ${i + 1} of \`${e.callee.name}\``)
          const w = p === undefined ? undefined : argumentFitWarning(e.callee.name, i, p, inferType(a, _kotlinExprInferCtx), a)
          if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
        }
      }
      const args = e.args.map((a, i) => kotlinTypedArgument(a, params?.[i], indent)).join(', ')
      // Optional call `f?.()` → Kotlin's nullable-function invocation
      // `f?.invoke(args)` (a bare `f?()` is not Kotlin syntax — a nullable
      // function is invoked via `.invoke` under `?.`).
      if (e.optional === true) return `${callee}?.invoke(${args})`

      return `${callee}(${args})`
    }
    case 'index': {
      // The subscript of an enum-typed read (`box.tags['k'] === 'plain'`, a map of union values) sits inside a
      // comparison / funnel that set the ENUM context for its literal side; the container and its key are not that
      // enum (`'k'` is a String key, never `.k`). Emit them outside it.
      if (_activeEnumType !== undefined) {
        const prevEnum = _activeEnumType
        _activeEnumType = undefined
        try {
          return emitKotlinExpr(e, indent)
        } finally {
          _activeEnumType = prevEnum
        }
      }
      // `xs[i]` — Kotlin lists share the subscript syntax verbatim. An
      // OPTIONAL read — the source's `xs?.[i]`, or a read it tests for
      // absence (`xs[i] ?? d`, `xs[i] === undefined`; destructure-absence.ts)
      // → `getOrNull(i)` (stdlib, single-eval — no re-readability guard
      // needed, unlike the Swift idiom).
      if (indexReadsOptionally(e, inferType(e.object, _kotlinExprInferCtx))) {
        // An optional-typed object (an upstream `?.` chain — `sel?.tags` is
        // `List<String>?`) needs the SAFE call: `?.getOrNull`.
        const dot =
          exprHasOptionalLink(e.object) || typeIsOptional(inferType(e.object, _kotlinExprInferCtx))
            ? '?.'
            : '.'
        // A NUMBER index: `xs[0.5]` / `xs[NaN]` / `xs[Infinity]` are undefined on the web; `getOrNull(i.toInt())`
        // truncated them to a real element. The runtime's `pyreonAt` reads only a whole, in-range index.
        if (kotlinFloatness(e.index) === 'double') {
          const objStr = emitKotlinExpr(e.object, indent)
          const idxStr = emitKotlinExpr(e.index, indent)
          return dot === '?.' ? `${objStr}?.let { pyreonAt(it, ${idxStr}) }` : `pyreonAt(${objStr}, ${idxStr})`
        }

        return `${emitKotlinExpr(e.object, indent)}${dot}getOrNull(${kotlinListIndex(e.object, e.index, indent)})`
      }
      // A provably-Double index (Math.floor returns Double, JS-faithful)
      // needs `.toInt()` — Kotlin's List subscript takes Int only (the
      // Swift twin wraps `Int(...)`).
      return `${emitKotlinExpr(e.object, indent)}[${kotlinListIndex(e.object, e.index, indent)}]`
    }
    case 'member': {
      // Reads rooted at a plugin declaration's binding (`flow.config.zoom`), then reads a plugin recognises by shape.
      const rooted = lowerPluginReceiver(
        e,
        'kotlin',
        _pluginScope,
        () => kotlinEmitContext(0),
        isLocalModuleReceiver,
      )
      if (rooted !== undefined) return rooted
      const shaped = lowerPluginMemberRead(e, 'kotlin', () => kotlinEmitContext(0))
      if (shaped !== undefined) return shaped
      // `Math.PI` member READ — java.lang.Math.PI is valid on the JVM, but
      // emit the fully-qualified stdlib constant so no import is needed and
      // the kotlinc stub gate sees a real symbol.
      // `Number.NaN` / `Number.POSITIVE_INFINITY` / `Number.EPSILON` / … (number-constants.ts).
      if (e.object.kind === 'identifier' && e.object.name === 'Number' && !_kotlinExprInferCtx.locals.has('Number')) {
        const k = lowerNumberStatic(e.property, 'kotlin')
        if (k !== undefined) return k
      }
      if (e.object.kind === 'identifier' && e.object.name === 'Math' && e.property === 'PI') {
        return 'kotlin.math.PI'
      }
      // The other Math constants: `Math.E` happens to resolve on the JVM,
      // but LN2 / LN10 / LOG2E / LOG10E / SQRT2 / SQRT1_2 are NOT on
      // java.lang.Math — they fell through as unresolved references. Emit the
      // ECMAScript double literals so a shared source agrees with the web.
      if (e.object.kind === 'identifier' && e.object.name === 'Math') {
        const k = lowerMathConstant(e.property)
        if (k !== null) return k
      }
      // `rec.fields.title` on a string-keyed record → a subscript (see record-dot-read.ts).
      if (e.optional !== true && !KOTLIN_RECORD_MAP_MEMBERS.has(e.property)) {
        const mapT = inferType(e.object, _kotlinExprInferCtx)
        if (mapT.kind === 'map' && mapT.key.kind === 'string') {
          const empty = recordEmptyValue(mapT.value, 'kotlin')
          if (empty !== null) return `(${emitKotlinExpr(e.object, indent)}[${kotlinStr(e.property)}] ?: ${empty})`
          const w = `A dot read \`.${e.property}\` of a string-keyed record whose values are not strings, numbers or booleans has no native lowering (a dictionary / map has no \`.${e.property}\`). It does not compile on iOS or Android; read it with \`record['${e.property}']\` from a typed shape instead.`
          if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
        }
      }
      // v2 (form-binding arc) — per-field dict access on a form
      // container: `form.values.email` → `form.values.value["email"
      // ?: ""` (the MutableState map needs `.value` + the subscript;
      // `touched` defaults false). Mirror of the Swift rewrite.
      // The WEB API is a CALL: `@pyreon/form` types `values: () => TValues`,
      // so idiomatic shared source reads `form.values().email`. Only the
      // PROPERTY form was lowered, which made a form non-shared in BOTH
      // directions — the web shape emitted uncompilable native code with NO
      // warning, and the shape that did work natively (`form.values.email`)
      // is a type error on web. Unwrap a zero-arg call on the accessor so
      // Rewrite `<propsParamName>.X` → `X`. The active component's
      // props-param binding is exposed as direct function parameters
      // in the Composable signature, so the user-source `props.title`
      // becomes a bare `title` reference in the function body.
      if (
        _activePropsParamName !== undefined &&
        e.object.kind === 'identifier' &&
        e.object.name === _activePropsParamName
      ) {
        return kotlinIdent(memberName(e.property))
      }
      // Phase 5: native data/services hooks. Each container's reactive fields
      // are Compose `MutableState` (read `.value`); Bool getters
      // (isTracking/isOpen/isAuthenticated/isSigningIn/isRegistered/
      // selectedMarker) + method calls read bare. Swift's @Observable needs
      // no rewrite (handled by the default member emit on that target).
      if (e.object.kind === 'identifier') {
        const obj = e.object.name
        const p = e.property
        const isMutableStateField = isContainerMutableStateField(obj, p)
        if (isMutableStateField) {
          return `${kotlinIdent(obj)}.${kotlinIdent(p)}.value`
        }
      }
      // Optional chaining: `?.` when this link is optional OR its object
      // chain already carried one. Kotlin REQUIRES `?.` on every access
      // after the first optional one (`a?.b.c` → `a?.b?.c`; a plain `.c` on
      // a nullable is a type error) — `chainHasOptional` propagates it.
      const dot = e.optional === true || chainHasOptional(e.object) ? '?.' : '.'
      // `<error>.message` on a value typed `Error`: a Kotlin `Throwable.message` is `String?`, which a `String` sink
      // rejects, so the read goes through the emitted accessor (`e.message ?: e.toString()`) the catch-binding rewrite
      // uses — the Swift twin. An optional error keeps its `?.` (`q.error()?.message` stays `String?`).
      if (e.property === 'message') {
        const t = inferType(e.object, _kotlinExprInferCtx)
        if (isErrorObjectType(t)) {
          _needsKotlinThrown = true
          const obj = emitKotlinExpr(e.object, indent)
          const optional = dot === '?.' || t.kind === 'union'

          return optional ? `${obj}?.let { ${ERROR_MESSAGE_FN}(it) }` : `${ERROR_MESSAGE_FN}(${obj})`
        }
      }
      // `String.length` is Kotlin's 32-bit Int; a TS integer is Long (see
      // KOTLIN_INT). A List's `.length` is the TS-compat extension, already
      // Long. The optional form keeps the `?.` (`s?.length?.toLong()`).
      if (
        e.property === 'length' &&
        unwrapOptionalType(inferType(e.object, _kotlinExprInferCtx)).kind === 'string'
      ) {
        return `${emitKotlinExpr(e.object, indent)}${dot}length${dot === '?.' ? '?.' : '.'}toLong()`
      }
      // A Map's / Set's `.size` is Kotlin's Int too (a member, so no extension can make it Long): `count.set(m.size)`
      // into a TS-integer (Long) signal did not compile ("actual type is 'Int', but 'Long' was expected").
      if (e.property === 'size') {
        const t = unwrapOptionalType(inferType(e.object, _kotlinExprInferCtx))
        if (t.kind === 'map' || t.kind === 'set') {
          return `${emitKotlinExpr(e.object, indent)}${dot}size${dot === '?.' ? '?.' : '.'}toLong()`
        }
      }

      return `${emitKotlinExpr(e.object, indent)}${dot}${kotlinIdent(e.property)}`
    }
    case 'binary': {
      const bl = emitKotlinExpr(e.left, indent)
      const br = emitKotlinExpr(e.right, indent)
      // JS `/` is ALWAYS float division (`7 / 2 === 3.5`). Kotlin integer
      // `/` truncates (`7 / 2 == 3`) — even assigned to a Double — so
      // coerce both operands with `.toDouble()` to match JS semantics. `/`
      // is only valid on numbers, so this is always sound. Other ops
      // (`+ - * %`) match JS for integers and are emitted verbatim.
      //
      // A PROVABLY-Double operand takes no conversion — kotlinc flags each `Double.toDouble()` as a "redundant call
      // of conversion method", and the Swift twin already skips its `Double(…)` wrap on the same inference.
      if (e.op === '/') {
        return `${kotlinAsDouble(e.left, bl)} / ${kotlinAsDouble(e.right, br)}`
      }
      // Exponent (`a ** b`) — Kotlin has no `**` operator; `Math.pow`
      // (java.lang.Math, always on the classpath) is Double-domain. Coerce
      // both operands so an Int base/exponent works; the result is Double
      // (matches JS, where `**` yields a Number).
      if (e.op === '**') {
        return `Math.pow(${kotlinAsDouble(e.left, bl)}, ${kotlinAsDouble(e.right, br)})`
      }
      // JS `+` where EITHER operand is a string is string CONCATENATION.
      // Kotlin's `String.plus(Any?)` coerces a RIGHT-hand non-string
      // (`"n=" + 5` works), but a non-string on the LEFT (`5 + "items"`,
      // `Int.plus(String)`) has no candidate and is a hard type error. Coerce
      // each CONCRETE non-string operand with `.toString()` so the concat is
      // correct regardless of operand order (harmless String+String when the
      // right is already coerced); a purely numeric `+` never enters here and
      // falls through unchanged, and `string + unknown` leaves the unknown be.
      // An ENUM operand is a string too (see the Swift twin): `m + "!"` has no `Mode.plus`.
      if (
        e.op === '+' &&
        (inferType(e.left, _kotlinExprInferCtx).kind === 'string' ||
          inferType(e.right, _kotlinExprInferCtx).kind === 'string' ||
          enumTypeOfExpr(e.left) !== undefined ||
          enumTypeOfExpr(e.right) !== undefined)
      ) {
        const coerce = (sub: ExprIR, emitted: string): string => {
          // An OPTIONAL operand: `"n=" + u.nick` printed `n=null` where the web prints `n=undefined`.
          const spelling = interpolandAbsentSpelling(sub, (x) => inferType(x, _kotlinExprInferCtx))
          const raw = kotlinEnumRaw(sub, emitted)
          if (raw !== undefined) return spelling !== null ? optionalTextCall(raw, spelling) : raw
          if (spelling !== null) return optionalTextCall(emitted, spelling)
          const t = normalizeNumericAlias(inferType(sub, _kotlinExprInferCtx))
          // A DOUBLE operand takes the JS-faithful formatter (`250.0` →
          // `"250"`, as JS prints it) — see the Swift twin.
          if (t.kind === 'number' && t.float === true) {
            return `pyreonNumberString(${emitted})`
          }
          if (t.kind === 'array') return kotlinArrayText(t, emitted)

          return t.kind === 'number' || t.kind === 'boolean' ? `(${emitted}).toString()` : emitted
        }

        return `${coerce(e.left, bl)} + ${coerce(e.right, br)}`
      }
      // The web's integer and bitwise results (`integer-arithmetic.ts`): a Long `+ - * %` through the runtime's
      // overflow-safe helpers (Kotlin's operators wrap, and `%` by zero throws), every bitwise operator through the
      // 32-bit ones (Kotlin's `shl` / `and` … are 64-bit on a Long).
      {
        const bit = bitwiseHelper(e.op)
        if (bit !== undefined) return `${bit}(${bl}, ${br})`
        if (kotlinNumericKind(e.left) === 'int' && kotlinNumericKind(e.right) === 'int') {
          const helper = integerOpHelper(e.op, e.left, e.right)
          if (helper !== undefined) return `${helper}(${bl}, ${br})`
        }
      }

      return `${bl} ${e.op} ${br}`
    }
    case 'template': {
      // Template literal → native Kotlin string interpolation
      // `"<quasi>${expr}<quasi>…"`. Always `${…}` (valid for any
      // expression; a bare `$name` only works for a simple identifier).
      // Interpolation coerces any interpoland to String. Quasis are COOKED
      // → re-escaped with control-char additions (a cooked quasi can carry
      // a real newline a single-line literal can't hold raw).
      let s = '"'
      for (let i = 0; i < e.quasis.length; i++) {
        s += escapeKotlinStringSegment(e.quasis[i] ?? '')
        if (i < e.exprs.length) s += `\${${kotlinTemplatePart(e.exprs[i]!, indent)}}`
      }

      return s + '"'
    }
    case 'comparison': {
      // `maybe(1) === null` over a helper that always returns a nil: the web's answer comes from which nil it returns.
      // When the kinds match it is `== null` (true), else `!= null` (false); the call still runs (nil-only.ts).
      // Through `pyreonIsAbsent`, which kotlinc cannot fold into an "always true" warning (`kotlinAbsentTest`).
      const nilCmp = strictNilComparison(e, (x) => inferType(x, _kotlinExprInferCtx)) ?? looseNilComparison(e, (x) => inferType(x, _kotlinExprInferCtx))
      if (nilCmp !== undefined) return `(${(e.op === '==') === nilCmp.sameKind ? '' : '!'}pyreonIsAbsent(${emitKotlinExpr(nilCmp.value, indent)}))`
      // Pyreon `===` / `!==` already coalesced to `==` / `!=` at parse;
      // Kotlin's `==` is structural-equality (matches what Pyreon source
      // expects). `!=` is the negation.
      //
      // K1: enum-aware comparison. When the LHS is a known enum-typed
      // signal read (`filter()` where `filter: Filter`), wrap the RHS
      // emit with `_activeEnumType` so a string literal rewrites to a
      // qualified case (`"active"` → `Filter.active`). Mirrors the
      // existing `.set()` enum-aware emit and the iOS comparison branch
      // (search `_activeEnumType` in emit-swift.ts for the structural
      // reference).
      //
      // Without this rewrite, kotlinc rejects the emit with
      //   "operator '==' cannot be applied to 'Filter' and 'String'"
      // because Kotlin's `==` is type-checked (unlike JS's `===`,
      // which the source uses freely across the enum/string boundary).
      //
      // Detection, in two tiers — mirror of the Swift branch (read its
      // comment for the full rationale). Tier 1 is the signal-read shape;
      // tier 2 asks the type inferencer, which covers a function
      // PARAMETER, a struct FIELD, a local, or an enum-typed array
      // element. Tier 1 alone left those emitting `p == "top"`, which
      // kotlinc rejects with "operator '==' cannot be applied to
      // 'Position' and 'String'". Either side may be the enum.
      const left = e.left
      let enumType: string | undefined
      if (left.kind === 'call' && left.callee.kind === 'identifier' && left.args.length === 0) {
        enumType = _signalEnumTypes.get(left.callee.name)
      }
      enumType ??= enumTypeOfExpr(e.left) ?? enumTypeOfExpr(e.right)
      // The operands are emitted against THEIR enum (or none), and the surrounding one is put back (see the Swift twin).
      const outerEnumType = _activeEnumType
      _activeEnumType = enumType
      // An INTEGER literal beside a Double operand must emit as a Double
      // literal: Kotlin has no Int/Double `==`/`!=` (`d != 0` is "operator
      // '!=' cannot be applied to 'Double' and 'Int'"), unlike JS where both
      // are Number. Swift coerces a bare literal to the other operand's type,
      // so only this target needs the widening.
      const leftIsDouble = isDoubleOperand(e.left)
      const rightIsDouble = isDoubleOperand(e.right)
      let leftStr = intLiteralAsDouble(e.left, rightIsDouble) ?? emitKotlinExpr(e.left, indent)
      let rightStr = intLiteralAsDouble(e.right, leftIsDouble) ?? emitKotlinExpr(e.right, indent)
      _activeEnumType = outerEnumType
      // An enum against a String that is not a case literal: compare its raw value (see the Swift twin).
      if (enumType !== undefined) {
        const isString = (x: ExprIR): boolean =>
          enumTypeOfExpr(x) === undefined && x.kind !== 'literal' && !spellsEnumCase(x, enumType, _kotlinExprInferCtx) && inferType(x, _kotlinExprInferCtx).kind === 'string'
        if (isString(e.right)) leftStr = kotlinEnumRaw(e.left, leftStr) ?? leftStr
        else if (isString(e.left)) rightStr = kotlinEnumRaw(e.right, rightStr) ?? rightStr
      }

      return `${leftStr} ${e.op} ${rightStr}`
    }
    case 'unary': {
      // `typeof x`: the word for x's static type (typeof-lowering.ts).
      if (e.op === 'typeof') {
        const words = typeofWords(e.argument, normalizeNumericAlias(inferType(e.argument, _kotlinExprInferCtx)), enumTypeOfExpr(e.argument) !== undefined)
        if (words === undefined) {
          const w = typeofUnknownWarning(describeAccess(e.argument))
          if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
          return '""'
        }

        return typeofCode(words, emitKotlinExpr(e.argument, indent), typeofOperandHasEffects(e.argument), 'kotlin')
      }
      // Mirror of the Swift truthiness lowering — JS `!x` / `!!x` on
      // non-Boolean args were SILENT fails ("argument type mismatch").
      // `x!` — Kotlin's `!!` on an optional only; on a non-null type it is a warning-level no-op we do not emit.
      if (e.op === 'non-null') {
        const arg = emitKotlinExpr(e.argument, indent)
        return typeIsOptional(inferType(e.argument, _kotlinExprInferCtx)) ? `(${arg})!!` : arg
      }
      // `+s` / `-s` on a string is `Number(s)` (and its negation), as on the web; verbatim it did not build.
      if ((e.op === '+' || e.op === '-') && normalizeNumericAlias(inferType(e.argument, _kotlinExprInferCtx)).kind === 'string') {
        const n = `pyreonToNumber(${emitKotlinExpr(e.argument, indent)})`
        return e.op === '+' ? n : `(-${n})`
      }
      if (e.op === '!') {
        const absent = kotlinAbsentTest(e, (x) => emitKotlinExpr(x, indent))
        if (absent !== undefined) return `(${absent})`
        // JS truthiness of the operand by its type (truthiness.ts): `!''`, `!0`, `!NaN`, `!false` and `!undefined`
        // are all true, an optional included.
        const test = truthTest(e, _kotlinExprInferCtx)
        if (test !== null) {
          if (test.kind === 'boolean' && !test.optional) {
            return test.truthy ? emitKotlinExpr(test.subject, indent) : `!${emitKotlinExpr(e.argument, indent)}`
          }

          return `(${kotlinTruthOf(test, (x) => emitKotlinExpr(x, indent))})`
        }
      }
      // `~x` is 32-bit on the web; `-x` of a Long never wraps (`integer-arithmetic.ts`).
      if (e.op === '~') return `pyreonBitNot(${emitKotlinExpr(e.argument, indent)})`
      if (e.op === '-' && !isNumericConstant(e.argument) && kotlinNumericKind(e.argument) === 'int') {
        return `pyreonNeg(${emitKotlinExpr(e.argument, indent)})`
      }

      return `${e.op}${emitKotlinExpr(e.argument, indent)}`
    }
    case 'logical':
      // Parser-C: short-circuit logical. Kotlin `&&` / `||` semantics
      // match JS. `??` lowers to the Elvis operator, which binds TIGHTER than
      // comparison, equality, `&&` and `||` (`a ?: b > 0` is `(a ?: b) > 0`),
      // where JS's `??` binds looser: the whole is parenthesized, and so is an
      // operand whose own top-level operator is one of those (coalesce-operand.ts).
      if (e.op === '??') {
        // `x ?? null` (the web's undefined → null) is just `x` natively: one nullable stands for both, and kotlinc
        // flags `x ?: null` ("right operand of elvis operator is useless if it is null").
        if (e.right.kind === 'literal' && e.right.value === null) return emitKotlinExpr(e.left, indent)
        // A left side that is never absent: the fallback never fires.
        const sure = coalesceNeverFires(e.left, _kotlinExprInferCtx, _hiddenNamesKt)
        if (sure !== null) return `(${emitKotlinExpr(sure, indent)})`
        // Mirror of the Swift branch: an enum-typed optional's DEFAULT is
        // written as the literal the union declares, and Kotlin rejects the
        // raw string just as swiftc does.
        const enumType = enumTypeOfExpr(e.left)
        const prev = _activeEnumType
        if (enumType !== undefined) _activeEnumType = enumType
        try {
          return `(${kotlinElvisOperand(emitKotlinExpr(e.left, indent), 'left')} ?: ${kotlinElvisOperand(emitKotlinExpr(e.right, indent), 'right')})`
        } finally {
          _activeEnumType = prev
        }
      }
      {
        // `v !== undefined && v.length > 0`: the narrowing ternary it is (optional-narrowing.ts), #5078.
        // kotlinc smart-casts a stable subject (a local, a parameter) itself, so only a subject it cannot (a data-class
        // `var` field, a signal) is bound; the operator stays as written otherwise.
        const narrowing = narrowingLogical(e, _kotlinExprInferCtx, _activePropsParamName, false, kotlinStaleSink)
        if (narrowing !== null && kotlinNeedsNarrowingTernary(narrowing)) return emitKotlinExpr(narrowing, indent)
        // The operator as written: kotlinc smart-casts the right side, so it is emitted with the subjects unwrapped
        // too (an argument it passes them to sees `String`, not `String?`).
        const smart = narrowing === null ? [] : kotlinSmartCastBindings(narrowing)
        if (smart.length > 0 && withKotlinLocals(smart, () => inferType(e.right, _kotlinExprInferCtx)).kind === 'boolean') {
          return `${emitKotlinExpr(e.left, indent)} ${e.op} ${withKotlinLocals(smart, () => emitKotlinExpr(e.right, indent))}`
        }
      }
      if (e.op === '||') {
        const lt = inferType(e.left, _kotlinExprInferCtx)
        const rt = inferType(e.right, _kotlinExprInferCtx)
        const k = logicalOrValueKind(lt, rt)
        if (k !== null) {
          // Bind the left once (it is often a call), evaluate the right only when it is falsy — JS semantics.
          const asDouble = (x: ExprIR, t: TypeIR): string => {
            const code = emitKotlinExpr(x, indent)
            const n = normalizeNumericAlias(t)
            return k === 'double' && !(n.kind === 'number' && n.float === true) ? `(${code}).toDouble()` : code
          }
          const falsy =
            k === 'string' ? '__or.isEmpty()' : k === 'int' ? '__or == 0L' : '__or == 0.0 || __or.isNaN()'

          return `(${asDouble(e.left, lt)}).let { __or -> if (${falsy}) ${asDouble(e.right, rt)} else __or }`
        }
      }
      warnNonBooleanLogical(e.op, e.left, e.right, (x) => inferType(x, _kotlinExprInferCtx))

      return `${emitKotlinExpr(e.left, indent)} ${e.op} ${emitKotlinExpr(e.right, indent)}`
    case 'ternary': {
      {
        // `a !== undefined && b !== undefined ? a > b : false` on subjects kotlinc does not smart-cast: one nested
        // ternary per test, each narrowing what follows (#5078).
        const nested = narrowingTernary(e, _kotlinExprInferCtx, _activePropsParamName)
        if (nested !== null && kotlinNeedsNarrowingTernary(nested)) return emitKotlinExpr(nested, indent)
      }
      // Kotlin doesn't have a ternary operator; the idiomatic form is an
      // if-expression. The `if` condition must be `Boolean`; JS treats an
      // OPTIONAL as truthy-when-present (`const t = todos.find(...); t ? a : b`)
      // and `!optional` truthy-when-absent. `kotlinCondition` lowers an optional
      // cond → `<cond> != null` and a `!optional` cond → `<inner> == null`.
      //
      // `opt ? opt.prop : else` → `(opt?.prop ?: else)`. A bare-`val` local
      // smart-casts inside the if-branch, but a `selected()` read is a `by
      // remember { derivedStateOf }` DELEGATED property whose getter can't be
      // smart-cast ("smart cast … impossible … delegated property") — the
      // dominant master-detail shape. Optional-chaining sidesteps it uniformly
      // (and matches the Swift lowering). `optionalMemberTernary` (infer-type.ts
      // — the ONE bisect point) matches any structurally-equal optional cond.
      // The Swift twin rewrites `x === undefined ? fb : x` to `(x ?? fb)`;
      // Kotlin's elvis is the same idiom, and although smart-casting makes
      // the plain if-expression compile for a bare val, the delegated-read
      // shapes (`selected()`) cannot smart-cast — and the two backends must
      // not disagree about which ternaries the pattern claims.
      const nc = nilCoalesceTernary(e, _kotlinExprInferCtx)
      if (nc) {
        return `(${kotlinElvisOperand(emitKotlinExpr(nc.opt, indent), 'left')} ?: ${kotlinElvisOperand(emitKotlinExpr(nc.fallback, indent), 'right')})`
      }
      // `s ? s.length : -1` on an optional STRING is a truthiness test, not a
      // nil test — `s?.length ?: -1` would answer 0 for '' where the web
      // answers -1. The generic if-expression below carries the truthiness.
      const omt =
        narrowingFor(e.cond, _kotlinExprInferCtx, _activePropsParamName)?.truth != null
          ? null
          : optionalMemberTernary(e, _kotlinExprInferCtx)
      if (omt) {
        return `(${emitKotlinExpr(omt.opt, indent)}?.${kotlinIdent(omt.property)} ?: ${kotlinElvisOperand(emitKotlinExpr(e.otherwise, indent), 'right')})`
      }
      // A ternary whose surviving branch reads an optional kotlinc cannot
      // smart-cast (a signal, a computed, a data-class `var` field) binds it
      // with `when (val x = …)` — see optional-narrowing.ts.
      {
        const narrowed = emitKotlinNarrowedTernary(e, indent)
        if (narrowed !== null) return narrowed
      }
      const condStr = kotlinCondition(e.cond, (x) => emitKotlinExpr(x, indent))
      // kotlinc smart-casts the subject in the branch where it is present, so that branch is inferred with the
      // unwrapped type too (an argument or a slot it reaches sees `Double`, not `Double?`).
      const smart = narrowingFor(e.cond, _kotlinExprInferCtx, _activePropsParamName)
      const smartName = smart !== null && kotlinSmartCasts(smart) && smart.subject.kind === 'identifier' ? smart.subject.name : undefined
      const inBranch = (branch: ExprIR, present: boolean): string =>
        smartName !== undefined && smart !== null && present
          ? withKotlinLocals([[smartName, smart.unwrapped]], () => emitKotlinExpr(branch, indent))
          : emitKotlinExpr(branch, indent)
      let thenStr = inBranch(e.then, smart?.presentWhenTrue === true)
      let elseStr = inBranch(e.otherwise, smart?.presentWhenTrue === false)
      // Mixed Int/Double branches — Kotlin's `if`-expression does NOT
      // auto-widen (unlike its arithmetic), so `if (b) 1 else 2.5` infers the
      // `{Comparable<*> & Number}` LUB rather than Double. Coerce the Int
      // branch `.toDouble()` when its sibling is Double so the whole
      // expression is a genuine Double (parity with the Swift emit, which the
      // shared inferType now annotates Double). Only fires when exactly one
      // branch is a non-float number and the other is a float number.
      {
        const tt = inferType(e.then, _kotlinExprInferCtx)
        const ot = inferType(e.otherwise, _kotlinExprInferCtx)
        const tf = tt.kind === 'number' ? (tt.float === true ? 'double' : 'int') : 'other'
        const of = ot.kind === 'number' ? (ot.float === true ? 'double' : 'int') : 'other'
        if (tf === 'double' && of === 'int') elseStr = `(${elseStr}).toDouble()`
        else if (tf === 'int' && of === 'double') thenStr = `(${thenStr}).toDouble()`
      }

      return `if (${condStr}) ${kotlinBranch(thenStr)} else ${kotlinBranch(elseStr)}`
    }
    case 'update':
      // `x++` / `x--` post-increment/decrement in expression position.
      // Returns the OLD value and mutates the variable (JS semantics).
      //
      // Kotlin natively supports `++` / `--` as both statements AND
      // expressions on `var` bindings — same semantics as JS post-
      // increment. Emit verbatim.
      //
      // Pre-fix shape was `x + 1` / `x - 1` — DOUBLY broken:
      //   1. Returns the NEW value (x+1) instead of the OLD value (x) —
      //      off-by-one. TodoMVC's `id: nextId++` got id=2 on first
      //      call (should be id=1).
      //   2. Drops the side-effect entirely — `nextId` never
      //      incremented. Every new Todo got id=2 forever.
      if (kotlinNumericKind(e.argument) === 'int') {
        // A Long `++` wraps at `Long.MAX_VALUE`; the web's never does (`integer-arithmetic.ts`).
        const arg = emitKotlinExpr(e.argument, indent)
        const stepped = `${e.op === '++' ? 'pyreonAdd' : 'pyreonSub'}(${arg}, 1L)`

        // `++x` yields the value AFTER the step (#5287): the stepped value is both stored and returned.
        return e.prefix === true ? `${stepped}.also { ${arg} = it }` : `${arg}.also { ${arg} = ${stepped} }`
      }

      // Kotlin's own `++x` / `x++` carry the same value semantics as JavaScript's.
      return e.prefix === true ? `${e.op}${emitKotlinExpr(e.argument, indent)}` : `${emitKotlinExpr(e.argument, indent)}${e.op}`
    case 'arrow':
      return emitKotlinArrow(e, indent)
    case 'new-collection': {
      // Mirror of the Swift emit. `val` is fine on Kotlin (the reference is
      // final; contents mutate through it).
      if (e.collection === 'map') {
        if (e.copyOf !== undefined) {
          const src = emitKotlinExpr(e.copyOf, indent)
          if (unwrapOptionalType(inferType(e.copyOf, _kotlinExprInferCtx)).kind !== 'map') {
            _emitWarnings.push(
              `new Map(${src}): only a copy of another Map / Record lowers natively (or a literal \`[[k, v], …]\` array, or \`xs.map((x) => [k, v])\`) — the argument here is not one. Construct the map empty and populate it with \`.set(k, v)\`.`,
            )
          }

          return `${src}.toMutableMap()`
        }
        if (e.pairsFrom !== undefined) return emitKotlinMapFromPairs(e, e.pairsFrom, indent)
        // Seeded `new Map([[k,v],…])` → `mutableMapOf(k to v, …)`.
        if (e.entries && e.entries.length > 0) {
          const body = e.entries
            .map(([k, v]) => `${emitKotlinExpr(k, indent)} to ${emitKotlinAgainst(_expectedTypeKotlin?.kind === 'map' ? _expectedTypeKotlin.value : undefined, v, indent)}`)
            .join(', ')

          return `mutableMapOf(${body})`
        }

        return `mutableMapOf<${kotlinType(e.keyType!)}, ${kotlinType(e.valueType!)}>()`
      }
      if (e.seed !== undefined) return `(${emitKotlinExpr(e.seed, indent)}).toMutableSet()`
      return `mutableSetOf<${kotlinType(e.elementType!)}>()`
    }
    case 'jsx-element':
      return emitKotlinJsx(e, indent)
    case 'jsx-fragment': {
      const pad = ' '.repeat(indent + 2)
      const body = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
      return `Column {\n${body}\n${' '.repeat(indent)}}`
    }
    case 'array': {
      // A TYPED-EMPTY array (`[] as T[]` → `elementType` set) emits a typed empty
      // literal so Kotlin can infer the element type (a bare `listOf()` is
      // `List<Nothing>`, which breaks a downstream `+ listOf(x)` / element read).
      if (e.elements.length === 0 && e.elementType !== undefined) {
        return `emptyList<${kotlinType(e.elementType)}>()`
      }
      // Array spread → Kotlin `+` concat (value-semantics). General form, ANY
      // position / count of spreads: emit each SPREAD's argument bare and group
      // consecutive NON-spread elements into a `listOf(...)`, then join with
      // ` + `:
      //   [...a, ...b]    → a + b
      //   [...a, 9]       → (a + listOf(9))
      //   [9, ...a]       → (listOf(9) + a)
      //   [...a, 9, ...b] → (a + listOf(9) + b)
      //   [...a]          → a.toList() (a copy, as on the web)
      // Parenthesised for ≥2 parts so a method on the literal binds to the
      // whole concat (`[...a, ...b].map { … }` → `(a + b).map { … }`, not the
      // pre-fix `a + listOf(b).map { … }` which both wrapped b — a kotlinc
      // "cannot infer type R" — AND would only map the tail). Mirror of the
      // Swift array-spread fix.
      // `[...str]` iterates a string by CODE POINT (`pyreonCodePoints`), not by UTF-16 Char.
      const stringSpreads = new Set(
        e.elements.flatMap((el) =>
          el.kind === 'spread' && inferType(el.argument, _kotlinExprInferCtx).kind === 'string' ? [el.argument] : [],
        ),
      )
      const spreadConcat = buildArraySpreadConcat(
        e.elements,
        (el) => (stringSpreads.has(el) ? `pyreonCodePoints(${emitKotlinExpr(el, indent)})` : emitKotlinExpr(el, indent)),
        (r) => `listOf(${r})`,
      )
      // `[...a]` alone is a COPY on the web; bare `a` would share a `MutableList` (written by index or a mutator). A
      // spread that already lowers to a new list (`[...m.keys()]` → `m.keys.toList()`) is left as it is.
      const lone = e.elements.length === 1 && e.elements[0]!.kind === 'spread' && !stringSpreads.has(e.elements[0]!.argument)
      if (spreadConcat !== null) return lone && !/\.to(Mutable)?List\(\)$/.test(spreadConcat) ? `${spreadConcat}.toList()` : spreadConcat
      // With no expected type, the literal's own element type: an integer beside a fractional number (`[2, 0.5]`) is
      // one JS number, so the list is a `List<Double>`, not a `List<Number>` that arithmetic and `filter` reject.
      const own = inferType(e, _kotlinExprInferCtx)
      const ownFloat = own.kind === 'array' && own.element.kind === 'number' && own.element.float === true ? own.element : undefined
      const elT = _expectedTypeKotlin?.kind === 'array' ? _expectedTypeKotlin.element : ownFloat

      // An integer literal element of a `List<Double>` is spelled as a Double (`listOf(2L)` is a `List<Long>`); an
      // enum-typed element goes through the String → enum funnel.
      return `listOf(${e.elements.map((el) => emitKotlinAgainst(elT, asFloatLiteral(el, elT), indent)).join(', ')})`
    }
    case 'spread':
      // A bare spread node reaching the expr emitter is a CALL-ARGUMENT
      // spread (`f(...xs)` / `o.h(...xs)`). Every legitimate spread
      // consumer — array-literal concat (`[...a, x]` → `a + listOf(x)`),
      // object partial-update (`{...t, b}` → `.copy(...)`), and
      // `Math.max(...arr)` / `Math.min(...arr)` — extracts its spread
      // BEFORE emitting, so it never routes through here. A call-arg
      // spread has no faithful native lowering (Kotlin calls take a fixed
      // argument list, not a variadic spread) — degrading to the bare
      // argument silently passed the LIST as one scalar arg (`f(xs)`), an
      // uncompilable mis-emit. Mirror of the Swift emitter's guard; the
      // emitter is the correct layer to warn (parse can't tell a call-arg
      // spread from an array-element spread — both are `SpreadElement`).
      _emitWarnings.push(
        "Spread arguments (`f(...args)`) aren't supported in native (PMTC) — a Swift/Kotlin call takes a fixed argument list, not a variadic spread. Pass arguments explicitly, e.g. `f(a, b)`.",
      )

      return emitKotlinExpr(e.argument, indent)
    case 'object': {
      const argExpected = _argExpectedTypesKotlin.get(e)
      if (_expectedTypeKotlin === undefined && argExpected !== undefined)
        return withExpectedTypeKotlin(argExpected, () => emitKotlinExpr(e, indent))
      // Swift twin's rationale: a MAP-typed expectation wants a dictionary, not
      // a data class. `kotlinType` renders `map` as `MutableMap<K, V>`, so the
      // literal has to be `mutableMapOf(…)` for the two to agree.
      const mt = _expectedTypeKotlin === undefined ? undefined : unwrapOptionalType(_expectedTypeKotlin)
      if (mt?.kind === 'map' && (!e.spreads || e.spreads.length === 0)) {
        // Kotlin infers an empty map's types from nowhere (`mutableStateOf(mutableMapOf())` does not build).
        if (e.fields.length === 0) return `mutableMapOf<${kotlinType(mt.key)}, ${kotlinType(mt.value)}>()`
        const entries = e.fields.map((f) => kotlinMapEntry(f.name, f.value, mt, indent)).map(([k, v]) => `${k} to ${v}`)

        return `mutableMapOf(${entries.join(', ')})`
      }
      // Swift twin: a literal typed as a service's runtime struct is built by the service-argument funnel (#5105).
      const runtimeStruct = runtimeStructNamed(_expectedTypeKotlin)
      if (runtimeStruct !== undefined) {
        return runtimeStructValue(runtimeStruct, e, {
          target: 'kotlin',
          against: (t, v) => emitKotlinAgainst(t, v, indent),
          closureHead: (ps) => (ps.length === 0 ? '{' : `{ ${ps.map(kotlinIdent).join(', ')} ->`),
          typeOf: (v) => inferType(v, _kotlinExprInferCtx),
          outerFunction,
        }, `an object literal typed \`${runtimeStruct.name}\``)
      }
      const mapSpread = kotlinMapSpread(e, indent)
      if (mapSpread !== undefined) return mapSpread
      // G4 — partial-update form. When the object has EXACTLY ONE
      // spread and that spread argument is a bare identifier (typical
      // shape: `{ ...t, done: !t.done }` inside a `.map(t => ...)`
      // callback), emit Kotlin's idiomatic data class `.copy(...)`:
      //
      //   { ...t, done: !t.done }   →   t.copy(done = !t.done)
      //
      // Other shapes (multi-spread, non-identifier spread, no spread
      // with overrides) fall through to the existing `(field = value)`
      // tuple-literal emit.
      // TOTALITY seam for spreads — see the Swift twin. Same shared plan, so
      // the two targets cannot disagree about which field wins.
      if (e.spreads && e.spreads.length > 0) {
        const plan = planObjectSpread(e.fields, e.spreads, kotlinSpreadResolver(indent))
        if (plan !== null) {
          // An expression can be emitted more than once (type probing, then the value); name it once.
          if (plan.warn !== undefined && !_emitWarnings.includes(plan.warn)) _emitWarnings.push(plan.warn)
          const nilWarn = spreadNilWarning(
            plan,
            (x) => inferType(x, _kotlinExprInferCtx),
            (source, name) => {
              const t = inferType(source, _kotlinExprInferCtx)
              return t.kind === 'typeRef' ? _kotlinStructDefs.find((st) => st.name === t.name)?.fields.find((f) => f.name === name)?.type : undefined
            },
            (x) => emitKotlinExpr(x, indent),
          )
          if (nilWarn !== undefined && !_emitWarnings.includes(nilWarn)) _emitWarnings.push(nilWarn)
          // Swift twin: optionality is warned on every arm.
          if (isNullableType(inferType(plan.source, _kotlinExprInferCtx))) {
            _emitWarnings.push(
              optionalSpreadWarning(
                plan.source.kind === 'identifier'
                  ? plan.source.name
                  : emitKotlinExpr(plan.source, indent),
              ),
            )
          }
          if (plan.kind === 'copy') {
            return `${emitKotlinExpr(plan.source, indent)}.copy()`
          } else {
            const target = emitKotlinExpr(plan.source, indent)
            const overrides = plan.fields
              .map((f) => `${kotlinMember(f.name)} = ${kotlinSpreadOverride(plan.source, f, indent)}`)
              .join(', ')

            return `${target}.copy(${overrides})`
          }
        }
      }
      if (e.spreads && e.spreads.length === 1 && e.spreads[0]!.kind === 'identifier') {
        const spreadSource = e.spreads[0]!
        const target = emitKotlinExpr(spreadSource, indent)
        // Mirror of the Swift emitter: `.copy` on a nullable receiver is
        // rejected outright, and TypeScript accepts the spread, so without
        // this the first signal is a kotlinc gate naming generated Kotlin.
        if (isNullableType(inferType(e.spreads[0]!, _kotlinExprInferCtx))) {
          _emitWarnings.push(
            optionalSpreadWarning((e.spreads[0]! as Extract<ExprIR, { kind: 'identifier' }>).name),
          )
        }
        const overrides = e.fields
          .map((f) => `${kotlinMember(f.name)} = ${kotlinSpreadOverride(spreadSource, f, indent)}`)
          .join(', ')

        return `${target}.copy(${overrides})`
      }
      // Phase 2 follow-up — when no spread + field-set matches a known
      // struct exactly, emit as data-class constructor call. Kotlin's
      // data-class constructor uses named arguments so the source order
      // can differ from the declared order (clearer than Swift's struct
      // init which requires order match). See emit-swift.ts for the
      // structural rationale.
      if (!e.spreads || e.spreads.length === 0) {
        // Mirror of the Swift literal site: typed key from the literal's own
        // values first, name-only fallback. Both emitters must resolve a shape
        // to the SAME declared struct, so this stays byte-for-byte parallel.
        const typedKey = literalShapeKey(e.fields)
        const fieldSet = e.fields
          .map((f) => f.name)
          .sort()
          .join(',')
        const typeOf = (x: ExprIR): TypeIR => inferType(x, _kotlinExprInferCtx)
        // A struct picked by NAMES must also hold the literal's values (`literalValuesFit`).
        const fitting = _declaredStructs.filter((st) => literalValuesFit(e.fields, st, typeOf))
        const byName = _structFieldsToName.get(fieldSet)
        const structName =
          expectedStructForKotlin(e.fields) ??
          (typedKey !== null ? _structTypedKeyToName.get(typedKey) : undefined) ??
          structHoldingWrittenNils(e.fields, _kotlinStructDefs, typeOf) ??
          (byName !== undefined && (fitting.some((st) => st.name === byName) || !_declaredStructs.some((st) => st.name === byName)) ? byName : undefined) ??
          stateClassForLiteralKotlin(e.fields)
        if (structName !== undefined) {
          const args = kotlinStructCtorArgs(e.fields, structName, indent)
          return `${kotlinIdent(structName)}(${args})`
        }
        // The exact index missed. Before synthesizing, try a DECLARED data
        // class whose omitted fields are all optional. Kotlin is the SILENT
        // half of this one: the binding is `var v by remember { mutableStateOf(…) }`
        // with no written type, so Kotlin happily infers the synthesized
        // `__Obj0` and it compiles — while the value's real type is not the one
        // the annotation says, so `encode` serializes the wrong shape and any
        // site expecting `T` fails elsewhere. Swift, which writes the type out,
        // rejects it at the declaration.
        const subset = subsetStructName(
          e.fields.map((f) => f.name),
          fitting,
          typeAdmitsAbsent,
        )
        if (subset !== null) {
          const args = kotlinStructCtorArgs(e.fields, subset, indent)
          return `${kotlinIdent(subset)}(${args})`
        }
        // No declared data class matches — SYNTHESIZE one for an all-scalar-
        // literal object (`{ id: 1, name: 'a' }`) instead of the broken
        // `(field = value)` tuple emit (tuple key-paths break `items.map { it.id }`
        // / can't go through a Saver). Non-literal / nested fields keep the
        // tuple emit below (unchanged). Shared helper → names match Swift.
        const synthName = synthLiteralStructName(
          e.fields,
          _synthExprStructs,
          _synthExprStructKeys,
          (ex) => inferType(ex, _kotlinExprInferCtx),
          (name) => _enumNames.has(name),
        )
        if (synthName !== null) {
          // Through the struct's own field types, as the Swift twin does: a nested literal then constructs the
          // struct the FIELD names (`[__Obj4(name = "a")]`), not a declared look-alike it matches by name
          // (`listOf(Tag(name = "a"))` for a `List<__Obj4>` field, which kotlinc rejects).
          return `${kotlinIdent(synthName)}(${kotlinStructCtorArgs(e.fields, synthName, indent)})`
        }
        // Last resort before the (INVALID-Kotlin) tuple: match an
        // already-synthesized struct by field-NAME-set. `synthLiteralStructName`
        // keys on field name:TYPE, so it bails when a field value is a
        // body-local the emit-time inferCtx can't type — the dominant
        // "add an item" shape `todos.set([...todos(), { id: 3, text, done:
        // false }])` (where `text` is a `const` in the handler body). The field
        // NAMES still uniquely identify the struct synthesized for the signal's
        // initial value, so reuse it — otherwise Kotlin emitted the bogus
        // `(id = 3, text = text, done = false)` (named-args with no constructor),
        // while Swift's equivalent fallback is a VALID labelled tuple, so only
        // Kotlin broke. Reuses the SAME `__ObjN` the initial value used → no
        // struct-name mismatch.
        const fieldNames = e.fields
          .map((f) => f.name)
          .slice()
          .sort()
          .join(',')
        const byNames = _synthExprStructs.find(
          (s) =>
            s.fields
              .map((f) => f.name)
              .slice()
              .sort()
              .join(',') === fieldNames,
        )
        if (byNames !== undefined) {
          warnStructLiteralNilKotlin(byNames.name, e.fields, new Map(byNames.fields.map((f) => [f.name, f.type])))
          const args = e.fields
            .map((f) => `${kotlinMember(f.name)} = ${emitKotlinExpr(f.value, indent)}`)
            .join(', ')

          return `${kotlinIdent(byNames.name)}(${args})`
        }
      }
      warnUntypeableObjectLiteral(e.fields)
      const fields = e.fields
        .map((f) => `${untypeableTupleLabel(f.name, 'kotlin')} = ${emitKotlinExpr(f.value, indent)}`)
        .join(', ')

      return `(${fields})`
    }
    case 'paren':
      return `(${emitKotlinExpr(e.inner, indent)})`
  }
}

/**
 * About to emit the tuple fallback for an object literal that could not be
 * given a struct — say so, and say WHY, per field.
 *
 * This is the LAST stop before both targets emit something structurally wrong,
 * and they go wrong differently, which is what kept the whole class hidden:
 *
 *   Kotlin  `(id = "a", parent = null)` — named arguments with no constructor.
 *           Not valid Kotlin; the Gradle build dies on it.
 *   Swift   `(id: "a", tags: [1, "x"])` typed `Any` — a labelled tuple, which
 *           COMPILES. Tuples are not `Codable`, so `PyreonJSON.encode`, a
 *           `<WebView data=>` push, or a Saver silently produce the wrong bytes.
 *           Compiling and being wrong is worse than not compiling. (A ONE-field
 *           `(a: …)` and a `nil` field do not compile:
 *           `untypeableLiteralConsequence` words each case.)
 *
 * Warning HERE rather than in the parser is the point. The first version of
 * this diagnostic pattern-matched the one shape that had been observed — an
 * un-annotated empty array field. A sweep then found five more that fail
 * identically and just as silently (`null`/`undefined` fields, a nested empty
 * array, a mixed scalar array, an array of arrays), each an ordinary data model
 * and each needing its own parser rule. The bail site already knows; asking it
 * is one rule for the whole class, including the shapes nobody has hit yet.
 *
 * The remedy is verified rather than suggested: annotating the declaration
 * lowers correctly today (the annotation supplies the missing types and both
 * targets emit a real struct), and a spec asserts it still does.
 */
function warnUntypeableObjectLiteral(fields: { name: string; value: ExprIR }[]): void {
  const causes: string[] = []
  for (const f of fields) {
    const why = untypeableFieldReason(
      f.value,
      _synthExprStructs,
      _synthExprStructKeys,
      (ex) => inferType(ex, _kotlinExprInferCtx),
      (name) => _enumNames.has(name),
    )
    if (why !== null) causes.push(`\`${f.name}\`: ${why}`)
  }
  if (causes.length === 0) return
  const consequence = untypeableLiteralConsequence('Kotlin', fields)
  _emitWarnings.push(
    `object literal { ${fields.map((f) => f.name).join(', ')} }: no struct could be synthesized ` +
      `because ${causes.join('; ')}. So ${consequence}. Annotate the declaration ` +
      `(\`signal<Shape>({ … })\`, or \`const x: Shape = { … }\`) — an annotated literal lowers ` +
      `to a real struct on both targets.`,
  )
}

/** The facade element lowerings emit through — closes over this emitter's state. */
function kotlinMemberScope<T>(scope: MemberEmitScope, run: () => T): T {
  const savedSignals = _signalNames
  const savedFunctions = _functionNames
  const savedInfer = _kotlinExprInferCtx
  const savedParams = _helperParamTypesKotlin
  const savedProps = _activePropsParamName
  const savedReceiver = _activeMemberReceiverKotlin
  const savedContext = _activeKotlinCtx
  const savedMember = _memberFunctionsKotlin
  const savedShadow = _moduleStateShadowKt
  const decls = [...scope.declarations]
  const inference = buildInferenceCtx(
    decls,
    [..._declaredStructs],
    [],
    undefined,
    _helperReturns,
    _moduleConstTypes,
    [...(savedInfer.moduleItems?.values() ?? [])],
    scope.receiver,
    _enumTypingKotlin,
  )
  _signalNames = new Set(
    decls.flatMap((d) => (d.kind === 'signal' || d.kind === 'computed' ? [d.name] : [])),
  )
  _functionNames = callableNames(decls, scope.leftOut, moduleFunctionNamesKotlin())
  _kotlinExprInferCtx = inference
  _helperParamTypesKotlin = new Map([
    ...savedParams,
    ...decls.flatMap((d) =>
      d.kind === 'function' ? [[d.name, d.params.map((p) => p.type)] as const] : [],
    ),
  ])
  _activePropsParamName = scope.receiver
  _activeMemberReceiverKotlin = scope.receiver
  _activeKotlinCtx = { componentName: scope.name, synthesizedDataClasses: [] }
  // Behind a receiver (`self.add`) a bare name is the file's.
  _moduleStateShadowKt = scope.receiver === undefined ? namesDeclared(decls, scope.leftOut) : new Set()
  _memberFunctionsKotlin = scope.receiver === undefined ? { owner: scope.name, names: new Set(functionNames(decls)) } : undefined
  try {
    return scopeInReach(run(), scope, 'kotlin')
  } finally {
    _signalNames = savedSignals
    _functionNames = savedFunctions
    _kotlinExprInferCtx = savedInfer
    _helperParamTypesKotlin = savedParams
    _activePropsParamName = savedProps
    _activeMemberReceiverKotlin = savedReceiver
    _activeKotlinCtx = savedContext
    _memberFunctionsKotlin = savedMember
    _moduleStateShadowKt = savedShadow
  }
}

type KotlinPluginHooks = Parameters<typeof createKotlinEmitContext>[0]

/** The label an early `return` of a callback written in place leaves by. */
const KOTLIN_CALLBACK_LABEL = 'pyreonCallback'

/** A plugin's statement block, emitted with its extra locals and callback control in scope. */
const emitKotlinPluginStatements: KotlinPluginHooks['statements'] = (given, at, locals, options) => {
  const saved = _kotlinExprInferCtx.locals
  const isCallback = options?.callback === true
  const stmts = isCallback || options?.kotlin?.discardReturnValue === true ? withoutReturnedValues(given) : given
  if (locals !== undefined) {
    _kotlinExprInferCtx.locals = new Map([...saved, ...locals])
    seedHandlerLocals([...stmts], _kotlinExprInferCtx)
  }
  const endsEarly = isCallback && bodyReturns(stmts)
  const label = endsEarly ? KOTLIN_CALLBACK_LABEL : options?.kotlin?.returnLabel
  const callbackCtx: KotlinCtx = label === undefined ? _activeKotlinCtx! : { ..._activeKotlinCtx!, lambdaLabel: label }
  try {
    // `kotlin.run`, because an app may have a function named `run`.
    if (endsEarly) return [`kotlin.run ${KOTLIN_CALLBACK_LABEL}@{\n${emitKotlinStmtLines(stmts, at + 2, callbackCtx).join('\n')}\n${' '.repeat(at)}}`]

    return emitKotlinStmtLines(stmts, at, callbackCtx).map((l) => l.slice(at))
  } finally {
    _kotlinExprInferCtx.locals = saved
  }
}

function kotlinEmitContext(indent: number): KotlinEmitContext {
  return createKotlinEmitContext(
    {
      emit: emitKotlinJsx,
      staticAttr: readStaticAttrKotlin,
      stringLiteral: kotlinStr,
      identifier: kotlinIdent,
      warn: (message) => {
        _emitWarnings.push(message)
      },
      expr: emitKotlinExpr,
      exprAs: (type, e, at) => withExpectedTypeKotlin(type, () => emitKotlinExpr(e, at)),
      scope: () => _pluginScope,
      withBindings: (bindings, emit) =>
        withKotlinLocals(
          bindings.map(
            (binding) => [binding.name, binding.type ?? ({ kind: 'unknown' } as TypeIR)] as const,
          ),
          () => _pluginScope.withBindings(bindings, emit),
        ),
      fieldValidators: (name) => {
        const provided = moduleFieldValidators(_moduleItems, name)
        return provided === undefined
          ? undefined
          : {
              fields: provided.fields,
              body: (field, value) => provided.validators.kotlin(provided.item, field, value),
            }
      },
      fieldValidatorsAdvice: moduleFieldValidatorsAdvice,
      stringAttr: readStringAttrExprKotlin,
      layoutModifiers: (el) => emitKotlinLayoutModifier(el),
      action: emitKotlinAction,
      constExpr: (name) => _moduleConstExprsKotlin.get(name),
      argument: (value, type, at) => kotlinTypedArgument(value, type, at),
      asString: emitAsStringParameter,
      colorScope: () => _colorScope ?? undefined,
      withColorScope: (el, emit) => {
        const outer = _colorScope
        try {
          _colorScope = enterColorScope(el, outer)
          return emit()
        } finally {
          _colorScope = outer
        }
      },
      component: () => kotlinComponentInfo,
      isFunctionName: (name) => isFunctionInScope(name),
      child: emitKotlinChild,
      generic: emitKotlinGeneric,
      // Against the component's own `KotlinCtx`: an inline object type (a query's `{ data: { id: string } }`) synthesizes a named data class there.
      typeText: (type, options) =>
        options?.synthesize === false
          ? withoutTypeSynthesisKotlin(() => kotlinType(type))
          : kotlinType(type, _activeKotlinCtx),
      rowType: resolveKotlinRowTypeName,
      rowFields: resolveKotlinStructFields,
      inferType: (e) => inferType(e, _kotlinExprInferCtx),
      localLiteral: (name) => localObjectLiteral(name, _kotlinExprInferCtx),
      localShadowed: (name) => localShadowed(name, _kotlinExprInferCtx),
      helperLiteral: (name) => helperLiteralOf(_helperDecls.get(name), (e, locals) => inferType(e, { ..._kotlinExprInferCtx, locals })),
      structs: kotlinStructRegistry,
      warnOnce: (message) => {
        if (!_emitWarnings.includes(message)) _emitWarnings.push(message)
      },
      webView: kotlinWebViewFacade,
      fileState: (key, init) => _moduleScope.state(key, init),
      layoutModifiersFor: (el, handled) => emitKotlinLayoutModifier(el, handled),
      memberScope: kotlinMemberScope,
      observableIdent: kotlinIdent,
      functionDeclaration: (decl) => emitKotlinFunction(decl, _activeKotlinCtx!),
      statements: emitKotlinPluginStatements,
      intArg: kotlinIntArg,
      coroutineScope: () => {
        _hasAsyncHandler = true
        return PYREON_ASYNC_SCOPE
      },
      androidContext: () => {
        _needsAndroidContext = true
        return PYREON_ANDROID_CONTEXT
      },
    },
    indent,
  )
}

/** The component being emitted, as a plugin reads it (live getters — the emitter's state moves under it). */
const kotlinComponentInfo: ComponentInfo = {
  get name() {
    return _activeComponentName
  },
  get propsParamName() {
    return _activePropsParamName
  },
  get valueConsts() {
    return _componentValueConstExprsKotlin
  },
  isDeclared: (tag) => _componentNames.has(tag),
  reads: (body, params) => componentReads(body, params, _componentScope),
}

/** The file's struct registry, as a plugin reads it. */
const kotlinStructRegistry: StructRegistry = {
  forTypeFields(fields) {
    const declared =
      _structTypedKeyToName.get(structShapeKey([...fields])) ??
      _structFieldsToName.get(
        fields
          .map((f) => f.name)
          .sort()
          .join(','),
      )

    return declared ?? synthTypedStructName([...fields], _synthExprStructs, _synthExprStructKeys)
  },
  forLiteralFields(fields) {
    const typedKey = literalShapeKey([...fields])
    return (
      (typedKey !== null ? _structTypedKeyToName.get(typedKey) : undefined) ??
      _structFieldsToName.get(
        fields
          .map((f) => f.name)
          .sort()
          .join(','),
      ) ??
      subsetStructName(
        fields.map((f) => f.name),
        _declaredStructs,
        typeAdmitsAbsent,
      ) ??
      synthLiteralStructName(
        [...fields],
        _synthExprStructs,
        _synthExprStructKeys,
        (ex) => inferType(ex, _kotlinExprInferCtx),
        (name) => _enumNames.has(name),
      )
    )
  },
  synthesize(fields) {
    const name = synthStructName(_synthExprStructs.length)
    _synthExprStructs.push({ name, fields: [...fields] })
    return name
  },
}

/** The WebView plumbing a plugin that hosts a page in `<WebView>` reuses. */
const kotlinWebViewFacade: WebViewFacade = {
  dynamicAttr: dynamicWebViewAttrKotlin,
  dataArg: kotlinWebViewDataArg,
  messageHandler: emitKotlinMessageHandler,
  grow: (el, chain) => ({ chain: withKotlinWebViewGrow(el, chain), arg: undefined }),
}

/**
 * The two "an attribute no emitter reads would vanish" checks every element
 * passes before its emitter runs — the Kotlin twin of `warnUnreadSwiftAttrs`.
 * They run at the top of dispatch for the generic path AND before a
 * registry-claimed `emit` lowering (a plugin reads attributes by name exactly
 * as the dedicated emitters do, so a spread or a JSX-valued attribute is
 * dropped by it just the same). A `retag` lowering skips them: the element it
 * returns is checked as the one that is emitted.
 */
function warnUnreadKotlinAttrs(e: Extract<ExprIR, { kind: 'jsx-element' }>): void {
  const tag = e.tag
  // Mirror of the Swift dispatcher's spread guard. A spread (`<Stack
  // {...cfg()}>`) lowers to native ONLY on a USER component (expanded
  // against its declared props at the call — see expandKotlinSpread). On
  // a canonical primitive / control-flow tag a Compose composable takes
  // fixed layout args, not a runtime prop-bag, so the spread's props
  // would be SILENTLY DROPPED. Warn loudly. One guard here covers every
  // dedicated emitter AND the emitKotlinGeneric fallthrough.
  if (!isAppComponentKotlin(e) && e.attrs.some((a) => a.kind === 'spread')) {
    _emitWarnings.push(
      `<${tag} {...}> spread is not lowered to native — its props are DROPPED (a runtime prop-bag can't apply to a static Compose composable). Pass props explicitly, e.g. <${tag} gap="md" padding={4}>.`,
    )
  }

  // A JSX-valued attribute no emitter reads would vanish silently — name it.
  if (!isUserComponentKotlin(e)) {
    for (const a of e.attrs) {
      const w = unconsumedSlotWarning(tag, a)
      if (w !== undefined) pushEmitWarning(w)
    }
  }
}

/**
 * Which Compose container each JSX element is a DIRECT child of — so `<WebView
 * grow>` can emit `Modifier.weight(1f)`, which only compiles inside the
 * `ColumnScope` / `RowScope` of its parent. See `webview-sizing.ts`.
 */
const _kotlinLayout = new LayoutScopeTracker()

/** Whose names the messages have (`written-names.ts`). */
const _elementNames = new ElementNames()

function emitKotlinJsx(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  try {
    return _elementNames.element(e, _emitWarnings, () => _kotlinLayout.element(e.tag, () => emitKotlinJsxElement(e, indent)))
  } catch (cause) {
    throw thrownIn(e, cause)
  }
}

function emitKotlinJsxElement(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Library elements claimed by a registered element lowering — see the Swift
  // dispatcher; the registry and import guard are shared.
  const lowering = findElementLowering(e)
  if (lowering === undefined) refuseNameOfBuiltIn(e, isComponentNameKotlin, 'kotlin')
  else {
    const retagged = retaggedElement(lowering, e, _pluginScope, { warn: pushEmitWarning })
    // It takes the place of `e`, at the same depth and in the same parent, and nothing claims it any more.
    if (retagged !== undefined) {
      _elementNames.becomes(retagged.tag)

      return emitKotlinUnclaimedElement(retagged, indent)
    }
    const emitLowered = lowering.emit?.kotlin
    if (emitLowered !== undefined) {
      warnUnreadKotlinAttrs(e)
      return emitThroughLowering(lowering, e, () => emitLowered(e, kotlinEmitContext(indent)))
    }
  }

  const rewritten = rewritePluginElement(e, _pluginScope, () => kotlinEmitContext(indent))
  if (rewritten !== undefined) {
    _elementNames.becomes(rewritten.tag)

    return emitKotlinJsxElement(rewritten, indent)
  }

  return emitKotlinUnclaimedElement(e, indent)
}

/** An element that no plugin claims: the built-in one of its tag, or else a component. */
function emitKotlinUnclaimedElement(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  warnUnreadKotlinAttrs(e)

  // The element as Compose's scrollable rule sees it (a scroller, a size bound, a component that renders scrollers),
  // checked and tracked where it is emitted, whatever position it sits in (#4970).
  return withScrollRole(e, () => emitKotlinJsxTag(e, indent))
}

function emitKotlinJsxTag(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const tag = e.tag
  if (tag === 'For') return emitKotlinFor(e, indent)
  if (tag === 'Show') return emitKotlinShow(e, indent)
  if (tag === 'Transition') return emitKotlinTransition(e, indent)
  if (tag === 'TransitionGroup') return emitKotlinTransitionGroup(e, indent)
  // Escape-hatch primitives (Layer 4) — mirror of the Swift dispatcher.
  // On the Kotlin/Compose target only `<NativeAndroid>` renders its
  // children; `<NativeIOS>` and `<Web>` are other-platform branches →
  // render nothing (a no-op comment, valid in any Composable context).
  if (tag === 'NativeAndroid') return emitKotlinEscapeHatch(e, indent, /*matched*/ true)
  if (tag === 'NativeIOS' || tag === 'Web') {
    return emitKotlinEscapeHatch(e, indent, /*matched*/ false)
  }
  // <WebView> — native host (Android WebView via PyreonWebView) for
  // embedding web-only-rich viz inside a Compose native shell.
  if (tag === 'WebView') return emitKotlinWebView(e)
  // Library element hosts (e.g. the `@pyreon/charts` family) lower in the plugin that owns
  // them — claimed by the registry lookup at the top of this function.
  // `<ColorModeProvider mode>` (@pyreon/core) pins the framework-wide colour
  // mode; natively a compile-time scope the plugins' own elements read
  // (`EmitContext.colorScope`). Children render as they are.
  if (isElementOf(e, 'ColorModeProvider', '@pyreon/core')) {
    const prevScope = _colorScope
    _colorScope = enterColorScope(e, prevScope)
    try {
      const inner = ' '.repeat(indent + 2)
      const box = `Box {\n${e.children.map((c) => inner + emitKotlinChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}`
      // A literal mode also pins the configuration's night bit for the subtree,
      // which is what `isSystemInDarkTheme()` (the lowered `useColorMode()`)
      // and Material read — the Compose twin of SwiftUI's `.environment(\.colorScheme)`.
      const pinned = literalColorMode(e)
      if (pinned === undefined) return box
      const night = pinned === 'dark' ? 'UI_MODE_NIGHT_YES' : 'UI_MODE_NIGHT_NO'
      const cfg = `Configuration(LocalConfiguration.current).apply { uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or Configuration.${night} }`

      return `CompositionLocalProvider(LocalConfiguration provides ${cfg}) {\n${inner}${box}\n${' '.repeat(indent)}}`
    } finally {
      _colorScope = prevScope
    }
  }
  // A scope-only provider element (a library's own, e.g. a chart theme provider): transparent wrapper, children under the scope.
  const scopeProvider = findScopeProvider(e)
  if (scopeProvider?.transparent === true) {
    const prev = _colorScope
    _colorScope =
      scopeProvider.enter(e, { warn: pushEmitWarning, outer: prev ?? undefined }) ?? null
    try {
      const inner = ' '.repeat(indent + 2)
      return `Box {\n${e.children.map((c) => inner + emitKotlinChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}`
    } finally {
      _colorScope = prev
    }
  }
  // Phase 5 — walled tags. Mirror of the Swift dispatcher entry.
  // Compose has no equivalent for Suspense / ErrorBoundary / KeepAlive
  // either; previously these emitted FAKE composables (`Suspense(…) {}`)
  // that swiftc/kotlinc reject as unresolved. Graceful emit: a Box {}
  // wrapping the children + a leading comment surfacing the limitation.
  // Gap 3 PR-3.2 — real Suspense emit (mount-time splash semantic).
  // Gap 3 PR-3.3 — real ErrorBoundary emit (structural fallback).
  // Gap 3 PR-3.4 — real KeepAlive emit (visibility-preservation).
  if (tag === 'Suspense') {
    return emitKotlinSuspense(e, indent)
  }
  if (tag === 'ErrorBoundary') {
    return emitKotlinErrorBoundary(e, indent)
  }
  if (tag === 'KeepAlive') {
    return emitKotlinKeepAlive(e, indent)
  }
  if (tag === 'Text') return emitKotlinText(e, indent)
  if (tag === 'Button') return emitKotlinButton(e, indent)
  if (tag === 'TextField') return emitKotlinTextField(e, indent)
  // Phase B — canonical multi-platform primitives (@pyreon/primitives).
  // Mirror of emit-swift.ts's Phase B dispatcher entries. Per-primitive
  // emit functions consult the shared canonical-primitives.ts helpers
  // (token resolution, name maps) so iOS + Android stay in lockstep.
  if (tag === 'Stack') return emitKotlinStack(e, indent, /*defaultDirection*/ 'column')
  if (tag === 'Inline') return emitKotlinStack(e, indent, /*defaultDirection*/ 'row')
  if (tag === 'Layer') return emitKotlinLayer(e, indent)
  if (tag === 'Scroll') return emitKotlinScroll(e, indent)
  if (tag === 'Spacer') return emitKotlinSpacer(e)
  if (tag === 'Heading') return emitKotlinHeading(e, indent)
  if (tag === 'Icon') return emitKotlinIcon(e, indent)
  if (tag === 'Image') return emitKotlinImage(e, indent)
  if (tag === 'Video') return emitKotlinVideo(e, indent)
  if (tag === 'Audio') return emitKotlinAudio(e, indent)
  if (tag === 'Modal') return emitKotlinModal(e, indent)
  if (tag === 'Tabs') return emitKotlinTabs(e, indent)
  if (tag === 'Split') return emitKotlinSplit(e, indent)
  if (tag === 'Press') return emitKotlinPress(e, indent)
  if (tag === 'Gesture') return emitKotlinGesture(e, indent)
  if (tag === 'Canvas') return emitKotlinCanvas(e, indent)
  if (tag === 'CanvasText') return emitKotlinCanvasText(e, indent)
  if (isCanvasShape(tag)) return emitKotlinCanvasShape(e)
  if (tag === 'Field') return emitKotlinField(e, indent)
  if (tag === 'Toggle') return emitKotlinToggle(e, indent)
  if (tag === 'Select') return emitKotlinSelect(e, indent)
  // Lowercase DOM tags a plugin gives meaning inside its own renderers (a flow's `<path>` / `<svg>`).
  const intrinsic = lowerPluginIntrinsic(e, 'kotlin', () => kotlinEmitContext(indent))
  if (intrinsic !== undefined) return intrinsic
  // One lowering for both web links: `Link` of @pyreon/primitives and of @pyreon/router.
  if (tag === 'Link') return emitKotlinLink(e, indent)
  if (tag === 'RouterProvider') return emitKotlinRouterProvider(e, indent)
  if (tag === 'RouterView') return emitKotlinRouterView(e, indent)
  refuseUndeclaredElement(e)

  return emitKotlinGeneric(e, indent)
}

/**
 * Emit `<TextField value={signal} onInput={...}>` as a Compose
 * `TextField(value, onValueChange)`. G1 from the TodoMVC walkthrough.
 *
 * Compose's idiom maps to Pyreon's directly: `value` + `onValueChange`
 * is the structural equivalent of Pyreon's `value` + `onInput`. The
 * pattern detection here is symmetric to the Swift emitter, but the
 * emit shape is simpler — no binding-projection magic needed.
 *
 * Pattern: bare-identifier `value` attr matching a known signal in
 * scope → emit `TextField(value = signal, onValueChange = { signal = it })`.
 * Anything else → generic emit.
 */
function emitKotlinTextField(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  const placeholderAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'placeholder',
  )
  if (
    valueAttr &&
    valueAttr.value.kind === 'identifier' &&
    _signalNames.has(valueAttr.value.name)
  ) {
    const sig = kotlinIdent(valueAttr.value.name)
    // Placeholder maps to Compose's `placeholder = { Text(...) }` slot.
    const placeholder =
      placeholderAttr && placeholderAttr.value.kind === 'literal'
        ? `, placeholder = { Text(${kotlinStr(String(placeholderAttr.value.value))}) }`
        : ''
    // G2 — pattern-match onKeyDown={(e) => e.key === 'Enter' && action()}
    // and pair Compose's `keyboardOptions` (so the IME shows "Done") with
    // `keyboardActions = KeyboardActions(onDone = { action() })`.
    const submit = extractEnterSubmitAction(e.attrs)
    const keyboardArgs = submit
      ? `, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { ${emitKotlinExpr(submit, indent + 2)} })`
      : ''

    return `TextField(value = ${sig}, onValueChange = { ${sig} = it }${keyboardArgs}${placeholder})`
  }

  return emitKotlinGeneric(e, indent)
}

/**
 * G2 — pattern-match the canonical "submit on Enter" shape:
 *
 *   onKeyDown={(e) => e.key === 'Enter' && action()}
 *
 * Same shape as Swift's helper — see emit-swift.ts:extractEnterSubmitAction
 * for the contract.
 */
function extractEnterSubmitAction(attrs: AttrIR[]): ExprIR | undefined {
  const onKey = attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'keydown',
  )
  if (!onKey || onKey.handler.kind !== 'arrow') return undefined
  const arrow = onKey.handler
  if (arrow.params.length !== 1) return undefined
  const paramName = arrow.params[0]!
  const body = arrow.body
  if (body.kind !== 'logical' || body.op !== '&&') return undefined
  const left = body.left
  if (left.kind !== 'comparison' || left.op !== '==') return undefined
  if (
    left.left.kind !== 'member' ||
    left.left.object.kind !== 'identifier' ||
    left.left.object.name !== paramName ||
    left.left.property !== 'key'
  ) {
    return undefined
  }
  if (left.right.kind !== 'literal' || left.right.value !== 'Enter') return undefined

  return body.right
}

function emitKotlinText(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Thread the layout modifier so `data-testid` reaches the node as
  // Modifier.testTag — its absence on Text was the device-found bug
  // behind the tasks Espresso failure (the error-path assert queried
  // onNodeWithTag("login-error") and the tag was silently dropped;
  // iOS passed because the Swift Text emit carries the identifier).
  // Same fix shape as Field (a43599f01).
  // Typography (fontSize/fontWeight/color/textAlign/fontStyle) in a Text's
  // style object → Text() CONSTRUCTOR ARGS (Compose has no text modifier); the
  // REST of the style (background/padding/border) still flows through the
  // layout modifier.
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )
  let typoArgs = ''
  let eForMod = e
  if (styleAttr !== undefined) {
    // `target: 'kotlin'` also unpacks a REACTIVE colour (a two-literal-branch
    // ternary, which is what a rocketstyle dimension flip on a <Text> resolves
    // to). Compose has no text-colour modifier, so without this it fell through
    // to the container path and was DROPPED with a warning — while Swift's
    // `.foregroundColor` handled it, making the same source render a coloured
    // badge on iOS and an uncoloured one on Android.
    const { typo, rest } = extractTextTypography(styleAttr.value, 'kotlin')
    typoArgs = kotlinTextTypographyArgs(typo, (c) => emitKotlinExpr(c, 0))
    eForMod = { ...e, attrs: e.attrs.map((a) => (a === styleAttr ? { ...a, value: rest } : a)) }
  }
  const mod = emitKotlinLayoutModifier(eForMod)
  const modArg = mod === '' ? '' : `, modifier = ${mod}`
  // `truncate` — see the Swift mirror. Compose needs BOTH: `maxLines` alone
  // clips mid-glyph, `overflow` alone has no line bound to overflow past.
  const truncArgs =
    readStaticAttrKotlin(e, 'truncate') === true
      ? `, maxLines = 1, overflow = TextOverflow.Ellipsis`
      : ''
  {
    const _w = bakedPropDynamicWarning(
      'Text',
      'truncate',
      readStaticAttrKotlin(e, 'truncate') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'truncate'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  // Custom font → fontFamily = pyreonFont("<resource-name>") — a
  // runtime res/font lookup (PyreonAssets.kt), so no PostScript map is
  // needed on Android (Compose loads the font file directly).
  const font = readStaticAttrKotlin(e, 'font')
  const fontArg =
    typeof font === 'string'
      ? `, fontFamily = pyreonFont(${kotlinStr(sanitizeKotlinFontName(font))})`
      : ''
  // `size` / `weight` — documented props on the canonical Text that produced NO
  // emit on either target, with no warning, exactly like `truncate` above did.
  // A heading written `<Text size="lg" weight="bold">` rendered at body size and
  // regular weight on native while the web showed it large and bold: the same
  // source, a visibly different screen, and nothing said so.
  //
  // The point sizes mirror the WEB impl's own scale rather than inventing one —
  // a scale that drifts from the web's is a divergence that looks like a design
  // choice. A `style` object still wins: it is the more specific instruction,
  // and this only fills in when the prop is the only thing said.
  // `color` — documented on Text, implemented on its SIBLING Heading in this
  // same file and not here. A coloured label rendered in the default colour on
  // native while the web showed it coloured, with no warning. Reuses Heading's
  // exact call so the two agree on the static token, the two-literal ternary,
  // and the named warning for anything else.
  const textColor = kotlinStylingValue(e, 'color', (v) => resolveColor(String(v), 'kotlin'))
  const colorArg =
    textColor !== undefined && !typoArgs.includes('color =') ? `, color = ${textColor}` : ''
  // Through the styling machinery, not the static-only reader — see the Swift
  // twin. A two-literal ternary emits `(if (c) 14 else 20)`, which is valid
  // where either value would sit; the static form is byte-identical.
  const sizePt = kotlinStylingValue(e, 'size', (v) =>
    String(TEXT_SIZE_PT[String(v)] ?? TEXT_SIZE_PT.md),
  )
  const sizeArg =
    sizePt !== undefined && !typoArgs.includes('fontSize') ? `, fontSize = ${sizePt}.sp` : ''
  const weightVal = kotlinStylingValue(
    e,
    'weight',
    (v) => TEXT_WEIGHT_KOTLIN[String(v)] ?? 'FontWeight.Normal',
  )
  const weightArg =
    weightVal !== undefined && !typoArgs.includes('fontWeight') ? `, fontWeight = ${weightVal}` : ''
  return `Text(text = ${kotlinTextArg(e, indent)}${typoArgs}${colorArg}${sizeArg}${weightArg}${fontArg}${truncArgs}${modArg})`
}

/**
 * Interpolation segment for a VALUE expression inside a Text string. An
 * OPTIONAL-typed expr (an optional prop, a `.find` result) renders EMPTY
 * when null — matching JSX, where `{undefined}` renders nothing — instead
 * of Kotlin's literal `"null"`. Mirror of emit-swift's
 * `swiftInterpSegment`.
 */
function kotlinInterpSegment(e: ExprIR, indent: number): string {
  // Unwrap a zero-arg accessor arrow FIRST — `<Text>{() => sig()}</Text>`
  // arrives as an arrow and would otherwise emit `${{ sig }}` (a Kotlin lambda
  // in the string template), which renders the lambda's toString at runtime.
  // Same unwrap the `<Show when>` / modifier paths apply; unwrapping before
  // inferType also fixes optional inference (an arrow's type is never optional).
  const expr = resolveAccessorChild(e)
  // `{m ?? 'none'}` over an optional enum: its raw-value form, as a template part takes it, never `m ?: Mode.none`.
  const fallback = enumWithStringFallback(expr, enumTypeOfExpr) === undefined ? undefined : kotlinEnumRaw(expr, '')
  if (fallback !== undefined) return `\${${fallback}}`
  const emitted = emitKotlinExpr(expr, indent)
  // A helper that only returns `null` / `undefined` has no result natively: the web renders its nil as nothing, so
  // the call runs and the text gets "" (an interpolated `Unit` printed `kotlin.Unit`).
  if (isVoidHelperCall(expr, _helperDecls, (x) => inferType(x, _kotlinExprInferCtx))) return `\${run { ${emitted}; "" }}`
  const t = normalizeNumericAlias(inferType(expr, _kotlinExprInferCtx))
  // An absent JSX text child renders nothing on the web; a present Double prints `7`, not `7.0` (the old `?: ""`
  // printed `7.0`). An optional — an optional chain, or a read the inference cannot type (a plugin's `q.data`) —
  // goes through `pyreonOptionalText`; a bare `${q.data}` printed `null` (optional-text.ts).
  if (typeIsOptional(t) || isUntypedTextChild(t) || hasOptionalChain(expr)) return `\${${optionalTextCall(emitted, '')}}`
  // A Double prints as JavaScript does (`7`, not `7.0`) — see kotlinTemplatePart.
  if (t.kind === 'number' && t.float === true) return `\${pyreonNumberString(${emitted})}`

  return `\${${emitted}}`
}

/** Android resource-name sanitize (mirror of the fonts materializer). */
function sanitizeKotlinFontName(name: string): string {
  const cleaned = name.toLowerCase().replace(/[^a-z0-9_]/g, '_')
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned
}

/**
 * Whether a `<Button>`'s children are a text label: text and expressions only,
 * with no JSX anywhere inside them. Such a label is ONE string on the web
 * (`Tapped {n}` reads "Tapped 2"), so it must lower to ONE native Text —
 * the same fusion `<Text>` applies. Emitting a view per child split it: two
 * Texts in a Compose Button announce as two fragments and match no single
 * string, and a SwiftUI Button label with several views is a TupleView laid
 * out per view rather than as one running label.
 */
function buttonLabelIsTextOnly(children: readonly ChildIR[]): boolean {
  if (children.length === 0) return false
  const hasJsx = (n: unknown): boolean => {
    if (n === null || typeof n !== 'object') return false
    if (Array.isArray(n)) return n.some(hasJsx)
    const k = (n as { kind?: unknown }).kind
    if (k === 'jsx-element' || k === 'jsx-fragment') return true

    return Object.values(n).some(hasJsx)
  }

  return children.every(
    (c) =>
      c.kind === 'text' ||
      (!hasJsx(c.expr) && jsxHelperCallName(resolveAccessorChild(c.expr), _jsxFnNames) === null),
  )
}

function emitKotlinButton(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Phase B: accept canonical `onPress` AND legacy `onClick` event names
  // — same Compose Button shape (`onClick = ...`) either way. The
  // canonical name lets multi-platform PMTC source align across iOS +
  // Android (Phase E migrates TodoMVC source from onClick to onPress).
  const handler = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> =>
      a.kind === 'event' && (a.name === 'click' || a.name === 'press'),
  )
  const labelText = extractStaticText(e.children)
  const action = handler ? emitKotlinAction(handler.handler, indent) : '{}'
  // Round-1 audit fix: `disabled={true}` was SILENTLY dropped — Button
  // stayed enabled regardless of the prop. Compose's idiomatic disable
  // shape is the `enabled = <bool>` constructor argument (inverse of
  // `disabled`, defaulting to true).
  const enabledArg = kotlinEnabledArg(e)
  // Layout modifier chain INCLUDING `data-testid` → Modifier.testTag.
  // Mirror of the Swift Button fix — Button was the one interactive
  // primitive that dropped the testid (onNodeWithTag("login-submit")
  // found nothing while the Field's tag worked).
  const modifier = emitKotlinLayoutModifier(e)
  const pressed = kotlinUsesPressedStyle(e)
  const args = [
    `onClick = ${action}`,
    ...(enabledArg ? [enabledArg] : []),
    ...(modifier ? [`modifier = ${modifier}`] : []),
    ...(pressed ? [`interactionSource = ${PRESS_SOURCE_IDENT}`] : []),
  ]
  // `variant` — the visual role. Compose expresses it by swapping the
  // COMPOSABLE (Button / OutlinedButton / TextButton) rather than by a
  // modifier, so it changes the callee, not the arg list. `danger` keeps
  // Button and overrides its container colour.
  //
  // Material 2 spellings throughout (`backgroundColor`, `MaterialTheme.colors`)
  // — the emit's base is androidx.compose.material.*, and the M3 names are
  // exactly the trap that shipped once with <Heading> typography.
  const variant = kotlinButtonVariant(e)
  if (variant.colorsArg !== '') args.push(variant.colorsArg)
  const buttonArgs = args.join(', ')
  const inner = indent + (pressed ? 2 : 0)
  const pad = ' '.repeat(inner + 2)
  let body: string
  if (labelText !== null) {
    body = `${variant.composable}(${buttonArgs}) {\n${pad}Text(${kotlinStr(labelText)})\n${' '.repeat(inner)}}`
  } else if (buttonLabelIsTextOnly(e.children)) {
    // A mixed text label (`Tapped {n}`): one fused Text, built exactly as
    // `<Text>` builds it.
    const label = emitKotlinText(madeElement('Text', [], e.children, e), inner + 2)
    body = `${variant.composable}(${buttonArgs}) {\n${pad}${label}\n${' '.repeat(inner)}}`
  } else {
    body = `${variant.composable}(${buttonArgs}) {\n${e.children.map((c) => pad + emitKotlinChild(c, inner + 2)).join('\n')}\n${' '.repeat(inner)}}`
  }

  return pressed ? kotlinWrapPressState(body, indent) : body
}

/**
 * `<Button variant>` → the Material 2 composable that expresses that role.
 * Absent (or `primary`, the documented default) keeps the plain `Button`, so
 * every existing app's output is byte-identical.
 */
function kotlinButtonVariant(e: Extract<ExprIR, { kind: 'jsx-element' }>): {
  composable: string
  colorsArg: string
} {
  const plain = { composable: 'Button', colorsArg: '' }
  const attr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'variant',
  )
  if (attr === undefined) return plain
  const v = readStaticAttrKotlin(e, 'variant')
  if (typeof v !== 'string') {
    _emitWarnings.push(
      `<Button variant>: only a static literal lowers (primary | secondary | ghost | danger) — the variant selects a different composable, which a runtime value cannot. The button falls back to the default style.`,
    )

    return plain
  }
  switch (v) {
    case 'primary':
      return plain
    case 'secondary':
      return { composable: 'OutlinedButton', colorsArg: '' }
    case 'ghost':
      return { composable: 'TextButton', colorsArg: '' }
    case 'danger':
      return {
        composable: 'Button',
        colorsArg:
          'colors = ButtonDefaults.buttonColors(backgroundColor = MaterialTheme.colors.error)',
      }
    default:
      _emitWarnings.push(
        `<Button variant=${kotlinStr(v)}>: not one of primary | secondary | ghost | danger — the button falls back to the default style.`,
      )

      return plain
  }
}

/**
 * Round-1 audit fix shared helper: resolve `disabled={…}` to a Compose
 * `enabled = <inverse-bool>` argument string. Returns the empty string
 * when the attr is absent or literal `false` (default-enabled, no arg
 * needed).
 *
 * Shapes:
 *   - `disabled` (boolean shorthand)         → `enabled = false`
 *   - `disabled={true}` / `disabled={false}` → `enabled = false` / ''
 *   - `disabled={signalOrExpr}`              → `enabled = !<expr>`
 *
 * Note the inverse: Compose's `enabled` is the OPPOSITE of Pyreon's
 * `disabled` (matching SwiftUI's `.disabled()` modifier semantically
 * AND HTML's `<input disabled>` attribute), so a signal-bound case
 * negates the expression with `!`.
 */
function kotlinEnabledArg(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const attr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'disabled',
  )
  if (!attr) return ''
  if (attr.value.kind === 'literal') {
    if (attr.value.value === false) return ''
    return 'enabled = false'
  }
  // Signal-bound / expression — negate to convert Pyreon's `disabled`
  // semantic to Compose's `enabled`. `emitKotlinSignalRead` handles
  // signal-name membership + plain-identifier emit.
  //
  // An OPERATOR expression must be parenthesised: `!` binds tighter than `==`
  // / `&&` / `?:`, so `disabled={tab() === ''}` emitted `enabled = !tab == ""`
  // — `!` applied to a String, which does not compile. Swift has no inversion
  // to get wrong (`.disabled(tab == "")`), so this broke on Android only.
  const read = emitKotlinSignalRead(unwrapAccessorArrow(attr.value))

  return /^[A-Za-z_][\w.]*(\(\))?$/.test(read) ? `enabled = !${read}` : `enabled = !(${read})`
}

/** A value written as JSON by the runtime. A type that holds a function cannot be, and is named (function-in-json.ts). */
function kotlinJson(fn: 'encode' | 'stringify', use: string, value: ExprIR, indent: number): string {
  const warning = functionInJsonWarning(use, inferType(value, _kotlinExprInferCtx), _declaredStructs)
  if (warning !== undefined && !_emitWarnings.includes(warning)) _emitWarnings.push(warning)

  return `PyreonJson.${fn}(${emitKotlinExpr(value, indent)})`
}

/** What the active component knows about the names a handler reads (handler-call.ts). */
const kotlinHandlerScope = (): HandlerScope => ({
  arity: (ref) => {
    const name = typeof ref === 'string' ? ref : ref.name

    return isFunctionInScope(name, typeof ref === 'string' ? undefined : ref) ? _fnArities.get(name) : undefined
  },
  isState: (name) => _signalNames.has(name),
  propsParam: _activePropsParamName,
  infer: (e) => inferType(e, _kotlinExprInferCtx),
  warn: (message) => void (_emitWarnings.includes(message) || _emitWarnings.push(message)),
})

/** A value-change event (`<Field onChangeText>`, `<Toggle|Select|Tabs onChange>`) as a call that passes the value (#4544). */
function kotlinValueChangeEvent<A extends Extract<AttrIR, { kind: 'event' }> | undefined>(attr: A, value: TypeIR): A {
  return attr === undefined ? attr : { ...attr, handler: calledHandler(attr.handler, [value], kotlinHandlerScope()) }
}

/** `isRead`: the component a callback is given to reads its result (`readsResult`). */
function emitKotlinAction(handler: ExprIR, indent: number, isRead = false): string {
  return withKotlinThrowCtx('none', () => emitKotlinActionBody(handler, indent, isRead))
}

function emitKotlinActionBody(given: ExprIR, indent: number, isRead: boolean): string {
  // An arrow, or the name of a function that takes no argument here (handler-call.ts).
  const handler = withoutResult(calledHandler(given, NO_ARGUMENTS, kotlinHandlerScope()), isRead)
  if (handler.kind === 'arrow') {
    // Multi-statement block body (`() => { a.set(1); b.set(2) }`) — emit
    // EVERY statement. Pre-fix the parse kept only the first statement and
    // silently dropped the rest (a HIGH "1 code, all platforms" bug). A
    // local minimal ctx suffices: handler statements are `sig = …`
    // expressions (the `expr` case reads no ctx field); object-literal
    // data-class synthesis from a handler body isn't collected — the same
    // limitation the single-expr path has (it emits via `emitKotlinExpr`,
    // which also doesn't synthesize), so this is not a regression.
    if (handler.stmts !== undefined && handler.stmts.length > 0) {
      const isAsync = handler.async === true
      // A bare `return` is prohibited inside a Kotlin lambda (it would target the enclosing composable). An early
      // return in an async handler leaves the coroutine (`return@launch`); in a synchronous one the handler lambda
      // itself is labelled so the return can name it (`pyreonHandler@{ … return@pyreonHandler }`). Only a body that
      // returns gets the label, so every other handler emits exactly as before.
      const syncLabel = !isAsync && bodyReturns(handler.stmts) ? KOTLIN_HANDLER_LABEL : undefined
      const stmtCtx: KotlinCtx = {
        synthesizedDataClasses: [],
        componentName: '',
        ...(isAsync ? { lambdaLabel: 'launch' } : syncLabel !== undefined ? { lambdaLabel: syncLabel } : {}),
      }
      const pad = ' '.repeat(indent + 2)
      // Seed handler-LOCAL `const`/`let` types into the infer ctx so a later
      // type-dependent emit inside this body resolves them — e.g. `const t =
      // todos.find(…); if (t) { … }` now lowers to `if (t != null)`. Restored
      // after (scoped to this body, re-entrant-safe). Mirror of the Swift side.
      const savedLocals = seedHandlerLocals(handler.stmts, _kotlinExprInferCtx)
      // M4.5: an `async () => { await … }` handler wraps its body in
      // `pyreonAsyncScope.launch { … }` (the hoisted rememberCoroutineScope())
      // so a synchronous `onClick: () -> Unit` slot can run suspend calls.
      const bodyIndent = isAsync ? indent + 4 : indent + 2
      const asyncMayThrow = isAsync && statementsThrowUncaught(handler.stmts, _kotlinThrowingFns)
      const lines = withKotlinThrowCtx(asyncMayThrow ? 'do' : 'none', () =>
        emitKotlinStmtLines(handler.stmts!, bodyIndent, stmtCtx).join('\n'),
      )
      _kotlinExprInferCtx.locals = savedLocals
      const labelPrefix = syncLabel === undefined ? '' : `${syncLabel}@`
      const head =
        handler.params.length === 0
          ? `${labelPrefix}{`
          : `${labelPrefix}{ ${handler.params.map(kotlinIdent).join(', ')} ->`
      if (isAsync) {
        _hasAsyncHandler = true
        if (bodyAwaitsFallible(handler.stmts, isThrowingPluginExpr) || asyncMayThrow) {
          return `${head}\n${pad}${PYREON_ASYNC_SCOPE}.launch {\n${pad}  try {\n${indentLines(lines, 4)}\n${pad}  } ${KOTLIN_UNHANDLED_ASYNC}\n${pad}}\n${' '.repeat(indent)}}`
        }

        return `${head}\n${pad}${PYREON_ASYNC_SCOPE}.launch {\n${lines}\n${pad}}\n${' '.repeat(indent)}}`
      }

      return `${head}\n${lines}\n${' '.repeat(indent)}}`
    }
    // Preserve arrow parameter names in the Kotlin lambda.
    // `(t) => draft.set(t)` → `{ t -> draft = t }` (NOT
    // `{ draft = t }` which leaves `t` unresolved). Kotlin lambdas
    // expose the single param as `it` by default; named params via
    // `name -> body`. Multi-param: `(a, b) -> body`.
    //
    // Round-1 audit fix (mirror of emitSwiftAction): empty arrow body
    // `() => {}` parses to `body: { kind: 'literal', value: '' }`.
    // Without this branch the emit is `{ "" }` — a lambda RETURNING
    // an empty String, which violates Compose's `() -> Unit` onClick
    // contract. Emit a truly empty lambda instead. Only applies to
    // zero-param arrows (a parameterized arrow with empty body is
    // exceedingly unusual and would still need its `param ->`
    // syntactic position).
    if (
      handler.body.kind === 'literal' &&
      handler.body.value === '' &&
      handler.params.length === 0
    ) {
      return '{ }'
    }
    // M4.5: single-expression async handler (`async () => await x.method()`)
    // still needs the `pyreonAsyncScope.launch { … }` coroutine scope.
    if (handler.params.length === 0) {
      if (handler.async === true) {
        _hasAsyncHandler = true
        return `{ ${PYREON_ASYNC_SCOPE}.launch { ${kotlinLaunchBody(handler.body, indent)} } }`
      }

      return `{ ${emitKotlinExpr(handler.body, indent)} }`
    }
    const paramList = handler.params.map(kotlinIdent).join(', ')
    if (handler.async === true) {
      _hasAsyncHandler = true
      return `{ ${paramList} -> ${PYREON_ASYNC_SCOPE}.launch { ${kotlinLaunchBody(handler.body, indent)} } }`
    }

    return `{ ${paramList} -> ${emitKotlinExpr(handler.body, indent)} }`
  }
  // Resolve to a function-typed identifier (bare OR props-member),
  // mirroring emit-swift.ts:resolveFunctionHandler. Closes the
  // `Button { onRemove }` no-op trap for both handler shapes.
  if (handler.kind === 'identifier' && isFunctionInScope(handler.name, handler)) {
    if (_kotlinThrowingFns.has(handler.name))
      _pushKotlinEmitWarning(uncaughtThrowWarning(`The handler \`${handler.name}\`, which can throw,`))

    return `{ ${kotlinModuleCallableRef(handler)}() }`
  }
  if (
    handler.kind === 'member' &&
    _activePropsParamName !== undefined &&
    handler.object.kind === 'identifier' &&
    handler.object.name === _activePropsParamName &&
    isFunctionInScope(handler.property)
  ) {
    return `{ ${kotlinIdent(handler.property)}() }`
  }

  return `{ ${emitKotlinCallee(handler, indent)}() }`
}

/** The label a synchronous handler lambda carries when its body returns early (`return@pyreonHandler`). */
const KOTLIN_HANDLER_LABEL = 'pyreonHandler'

/** A single-expression async handler's coroutine body; a fallible await is caught so it cannot crash the app. */
function kotlinLaunchBody(body: ExprIR, indent: number): string {
  const mayThrow = exprCallsThrowing(body, _kotlinThrowingFns)
  const inner = withKotlinThrowCtx(mayThrow ? 'do' : 'none', () => emitKotlinExpr(body, indent))
  return bodyAwaitsFallible(body, isThrowingPluginExpr) || mayThrow
    ? `try { ${inner} } ${KOTLIN_UNHANDLED_ASYNC}`
    : inner
}

/**
 * Push a named warning when a `&&` / `||` operand is provably not a Bool.
 * The classification is shared with the other target so the two can never
 * disagree about which shapes are loud.
 */
function warnNonBooleanLogical(
  op: '&&' | '||',
  left: ExprIR,
  right: ExprIR,
  infer: (e: ExprIR) => TypeIR,
): void {
  for (const [side, operand] of [
    ['left', left],
    ['right', right],
  ] as const) {
    const bad = classifyNonBooleanLogicalOperand(infer(operand))
    if (bad !== undefined) {
      const w = nonBooleanLogicalWarning(op, side, bad.name)
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
    }
  }
}

/**
 * The positioned-search forms — Kotlin twin of emit-swift's
 * `swiftPositionedSearch`; see its doc comment for the JS clamping rules. A
 * `run { }` block binds the receiver and the position once. Null (the caller
 * names the shape) on an optional receiver or an unknown kind.
 */
function kotlinPositionedSearch(
  method: string,
  recvKind: MethodReceiver | undefined,
  e: Extract<ExprIR, { kind: 'call' }>,
  obj: string,
  objDot: string,
  argExprs: readonly string[],
  indent: number,
): string | null {
  if (e.callee.kind !== 'member' || objDot !== '.') return null
  if (recvKind !== 'array' && recvKind !== 'string') return null
  const recvT = inferType(e.callee.object, _kotlinExprInferCtx)
  if (
    recvT.kind === 'union' &&
    recvT.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
  )
    return null
  const x = argExprs[0]!
  // Every use of `pos` below is a Kotlin `Int` position — `String.indexOf`'s
  // startIndex, `drop`/`take`'s count, `List.take`'s limit. A TS integer is
  // Long by default now (see KOTLIN_INT), so this narrows exactly here,
  // matching `kotlinIntArg`'s own bare-literal-vs-`.toInt()` split.
  const pos = kotlinIntArg(e.args[1]!, indent)
  if (recvKind === 'array') {
    if (method !== 'indexOf' && method !== 'includes') return null
    const from = `val __pyRecv = ${obj}; val __pyPos = ${pos}; val __pyFrom = if (__pyPos < 0) maxOf(0, __pyRecv.size + __pyPos) else minOf(__pyPos, __pyRecv.size)`
    return method === 'indexOf'
      ? `run { ${from}; val __pyAt = __pyRecv.subList(__pyFrom, __pyRecv.size).indexOf(${x}); if (__pyAt < 0) -1 else __pyAt + __pyFrom }`
      : `run { ${from}; __pyRecv.subList(__pyFrom, __pyRecv.size).contains(${x}) }`
  }
  switch (method) {
    // Kotlin's `String.indexOf(s, startIndex)` IS JS's: both clamp a negative
    // start to 0 and a past-the-end one to the length.
    case 'indexOf':
      return `${obj}.indexOf(${x}, ${pos})`
    case 'includes':
      return `(${obj}.indexOf(${x}, ${pos}) >= 0)`
    case 'startsWith':
      return `run { val __pyRecv = ${obj}; __pyRecv.drop(maxOf(0, ${pos})).startsWith(${x}) }`
    case 'endsWith':
      return `run { val __pyRecv = ${obj}; __pyRecv.take((${pos}).coerceIn(0, __pyRecv.length)).endsWith(${x}) }`
    case 'split':
      return `run { val __pyParts = ${obj}.split(${x}); val __pyLimit = ${pos}; if (__pyLimit < 0) __pyParts else __pyParts.take(__pyLimit) }`
    default:
      return null
  }
}

/** A `<For>` row's content — twin of emit-swift's `forRowBodySwift`. */
function forRowBodyKotlin(
  arrow: Extract<ExprIR, { kind: 'arrow' }>,
  body: ExprIR,
  indent: number,
): string {
  if (arrow.stmts === undefined || arrow.stmts.length === 0) return emitKotlinExpr(body, indent + 4)
  const block = planViewBlock(arrow.stmts)
  if (block === null) {
    const w = forBlockBodyWarning()
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
    return ''
  }

  return emitKotlinViewBlock(block, indent + 4)
    .join('\n')
    .trimStart()
}

/** Mirror of emit-swift's `warnUnmappedMemberMethod` — see its doc comment. */
function warnUnmappedMemberMethod(e: Extract<ExprIR, { kind: 'call' }>): void {
  if (e.callee.kind !== 'member') return
  const t = inferType(e.callee.object, _kotlinExprInferCtx)
  const base =
    t.kind === 'union' ? t.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined') : t
  const recv = base?.kind === 'array' ? 'array' : base?.kind === 'string' ? 'string' : undefined
  if (recv === undefined) return
  const w = unmappedMethodWarning(e.callee.property, recv)
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
}

function emitKotlinFor(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const each = e.attrs.find((a) => a.kind === 'attr' && a.name === 'each') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const by = e.attrs.find((a) => a.kind === 'attr' && a.name === 'by') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const renderArrow = e.children.find((c) => c.kind === 'expr' && c.expr.kind === 'arrow') as
    | Extract<ChildIR, { kind: 'expr' }>
    | undefined

  const items = each ? emitKotlinSignalRead(each.value) : 'items'
  // `by` keying — mirror of the Swift resolver: identity ((n) => n) →
  // `key = { it }`; member ((i) => i.id) → `key = { it.id }`; anything else →
  // NAMED warning + the `it.id` fallback (never a silent mis-emit).
  let kotlinKey = 'it.id'
  if (by && by.value.kind === 'arrow') {
    const b = by.value
    if (b.body !== undefined && b.body.kind === 'identifier' && b.params[0] === b.body.name) {
      kotlinKey = 'it'
    } else if (b.body !== undefined && b.body.kind === 'member') {
      kotlinKey = `it.${kotlinMember(b.body.property)}`
    } else {
      _emitWarnings.push(
        `<For by={…}>: only an identity key ((x) => x) or a member key ((x) => x.field) lowers to a Compose items() key — this by-callback matches neither; emitting key = { it.id } which likely fails to compile. Key on a field or the element itself.`,
      )
    }
  } else if (by) {
    // Swift twin's rationale: `by` present but not an arrow silently kept the
    // `it.id` default.
    _emitWarnings.push(
      `<For by={…}>: only an inline arrow lowers to a Compose items() key — a function REFERENCE cannot be read as a key here; emitting key = { it.id } which likely fails to compile. Inline the key ((x) => x.field).`,
    )
  } else {
    const elemT = each ? inferType(unwrapAccessorArrow(each.value), _kotlinExprInferCtx) : undefined
    const verdict = resolveForElementKey(
      elemT?.kind === 'array' ? elemT.element : undefined,
      _kotlinExprInferCtx.structs,
    )
    if (verdict.kind === 'self') kotlinKey = 'it'
    else if (verdict.kind === 'no-id')
      _emitWarnings.push(forMissingByWarning(verdict.what, 'kotlin'))
  }
  const idPath = kotlinKey

  if (!renderArrow || renderArrow.expr.kind !== 'arrow') {
    return `LazyColumn {\n${' '.repeat(indent + 2)}items(${items}, key = { ${idPath} }) {}\n${' '.repeat(indent)}}`
  }
  const arrow = renderArrow.expr as Extract<ExprIR, { kind: 'arrow' }>
  const param = arrow.params[0] ?? 'item'
  const body = arrow.body
  const pad = ' '.repeat(indent + 4)
  const close = ' '.repeat(indent + 2)
  const outerClose = ' '.repeat(indent)
  // Seed the ROW param with the element type — the Swift twin carries the
  // rationale (an unknown row type silently mis-lowers `.length` there).
  // Kotlin's own emit is unaffected today, but the two inference ctxs must
  // stay in step or the next type-dependent lowering diverges by target.
  const rowT = each ? inferType(unwrapAccessorArrow(each.value), _kotlinExprInferCtx) : undefined
  const rowElem = rowT?.kind === 'array' ? rowT.element : undefined
  const hadRow = _kotlinExprInferCtx.locals.has(param)
  const prevRow = _kotlinExprInferCtx.locals.get(param)
  if (rowElem !== undefined) _kotlinExprInferCtx.locals.set(param, rowElem)
  let bodyText: string
  try {
    bodyText = _pluginScope.withBindings(
      [
        pluginIterationBinding(
          each ? unwrapAccessorArrow(each.value) : undefined,
          param,
          _pluginScope,
        ),
      ],
      () => forRowBodyKotlin(arrow, body, indent),
    )
  } finally {
    if (rowElem !== undefined) {
      if (hadRow) _kotlinExprInferCtx.locals.set(param, prevRow!)
      else _kotlinExprInferCtx.locals.delete(param)
    }
  }
  // An EAGER <For> (`pyreonEager`, set by a lowering whose list is a plain
  // flex container — elements `<List>`) lays its rows out in the ENCLOSING
  // Row / Column instead of its own LazyColumn: a LazyColumn inside a Row stacks
  // the rows vertically, and inside another scrolling or unbounded parent it
  // measures with infinite height. `key(…)` keeps each row's identity across
  // updates, as `items(key = …)` does for the lazy form.
  if (e.attrs.some((a) => a.kind === 'attr' && a.name === FOR_EAGER_ATTR)) {
    const rowName = kotlinIdent(param)
    const keyExpr = idPath === 'it' ? rowName : idPath.startsWith('it.') ? `${rowName}.${idPath.slice(3)}` : rowName
    return (
      `for (${rowName} in ${items}) {\n` +
      `${' '.repeat(indent + 2)}key(${keyExpr}) {\n` +
      `${pad}${bodyText}\n` +
      `${close}}\n` +
      `${outerClose}}`
    )
  }

  return (
    `LazyColumn {\n` +
    `${' '.repeat(indent + 2)}items(${items}, key = { ${idPath} }) { ${kotlinIdent(param)} ->\n` +
    `${pad}${bodyText}\n` +
    `${close}}\n` +
    `${outerClose}}`
  )
}

/** The marker attribute a lowering sets on a `<For>` it wants laid out eagerly in its parent. */
export const FOR_EAGER_ATTR = 'pyreonEager'

/** Push an emit warning once (the same site can be reached twice by re-entrant dispatch). */
/**
 * The colour scope a provider element (registered provider element) opens for its children:
 * whatever the plugin that claims the tag returns, or the enclosing scope unchanged when none does.
 */
function enterColorScope(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  outer: object | null,
): object | null {
  const provider = findScopeProvider(e)
  if (provider === undefined) return outer
  return provider.enter(e, { warn: pushEmitWarning, outer: outer ?? undefined }) ?? null
}

/**
 * The emitted arguments of a method call. A search on a fractional array (`[1, 2.5].indexOf(1)`) takes a `Double`:
 * Kotlin's `List<Double>.indexOf` rejects the `Long` an integer argument emits as ("type inference failed"), so the
 * searched value is converted to the element type (`1.0`, `(n).toDouble()`), as JS compares one number type.
 */
/** A numeric list search compared by value (`numeric-search.ts`), or undefined. */
function kotlinNumericSearch(
  e: Extract<ExprIR, { kind: 'call' }>,
  prop: string,
  objDot: string,
  obj: string,
  args: readonly string[],
): string | undefined {
  if (!isNumericSearchMethod(prop) || objDot !== '.' || e.args.length < 1 || e.args.length > 2) return undefined
  const recv = inferType((e.callee as { object: ExprIR }).object, _kotlinExprInferCtx)
  if (!searchesNumbersByValue('kotlin', recv, inferType(e.args[0]!, _kotlinExprInferCtx))) return undefined

  return `${NUMERIC_SEARCH_HELPERS[prop]}(${[obj, ...args].join(', ')})`
}

function pushEmitWarning(w: string): void {
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/**
 * Locals and module bindings emitted as a Kotlin `var` in this file. kotlinc does not smart-cast such a root inside a
 * closure that may run after a write; a `val` local or a parameter it does. Conservative across functions: a name
 * that is a `var` anywhere in the file counts as one.
 */
let _kotlinVarNames: Set<string> = new Set()

/**
 * The sink for a declined narrowing (`StaleSink`). A closure that reads the subject is named only where the read it
 * leaves does not build on Kotlin: a root kotlinc will not smart-cast (a `var`, a signal, a property). A parameter
 * or a `val` local smart-casts inside the closure, which builds and gives the web's value with no warning, as on main.
 */
function kotlinStaleSink(w: string, closureSubject?: ExprIR): void {
  if (closureSubject !== undefined && kotlinClosureSmartCasts(closureSubject)) return
  pushEmitWarning(w)
}

function kotlinClosureSmartCasts(subject: ExprIR): boolean {
  const x = unparenExpr(subject)
  if (x.kind === 'identifier') return !_signalNames.has(x.name) && !_kotlinVarNames.has(x.name)
  // `props.maybe` is the composable's own parameter after the props rewrite.
  return x.kind === 'member' && x.optional !== true && x.object.kind === 'identifier' && x.object.name === _activePropsParamName
}

/** A tag the user (or a styled/rocketstyle/attrs factory) defined — its view-typed props lower as slot parameters. */
function isUserComponentKotlin(e: JsxElementIR): boolean {
  return isAppComponentKotlin(e) || (isOfApp(e) && isPluginElement(e.tag, _pluginScope))
}

function emitKotlinShow(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const when = e.attrs.find((a) => a.kind === 'attr' && a.name === 'when') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  // Same optional-truthiness lowering as the ternary / `&&`: `<Show when={t}>`
  // where `t` is NULLABLE → `if (t != null) { … }` (and `when={!t}` → `if (t ==
  // null) { … }`), not the bare `if (t)`. Uses the accessor-aware
  // `emitKotlinSignalRead` as the operand emitter.
  const whenExpr = when ? unwrapAccessorArrow(when.value) : undefined
  const cond = whenExpr ? kotlinCondition(whenExpr, emitKotlinSignalRead) : 'true'
  const pad = ' '.repeat(indent + 2)
  const body = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
  // `fallback` → the `else` branch (see the Swift twin).
  const fb = classifyFallback('Show', e.attrs)
  if (fb.kind === 'unsupported') pushEmitWarning(fb.warning)
  if (fb.kind === 'view') {
    const fbBody = fb.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
    return `if (${cond}) {\n${body}\n${' '.repeat(indent)}} else {\n${fbBody}\n${' '.repeat(indent)}}`
  }

  return `if (${cond}) {\n${body}\n${' '.repeat(indent)}}`
}

/**
 * Phase 5 — `<Transition show={cond}>children</Transition>` → Compose's
 * built-in `AnimatedVisibility(visible = cond) { … }` (default fade+expand
 * enter / fade+shrink exit). The web-only `enter`/`leave` CSS-class props
 * are ignored — Compose drives animation through its own system, not CSS
 * classes. Mirror of the SwiftUI `.transition`-on-a-show-gate shape.
 */
/**
 * Phase 5 — graceful emit for walled tags (Suspense / ErrorBoundary /
 * KeepAlive). Compose has no native equivalent for any of these:
 *   - Suspense: no async-render-suspend mechanism
 *   - ErrorBoundary: no render-time try/catch around composables
 *   - KeepAlive: no built-in state-cache across unmount
 *
 * Mirror of `emitSwiftWalledTagAsChildren`. Emits a `Box { … }`
 * (Compose's neutral container) wrapping the children + a leading
 * comment naming the limitation. Happy path renders the inner
 * content; fallback/cache behaviour is inert until a runtime-model
 * design lands.
 */
/**
 * Phase 2 — real `<Suspense fallback={X}>` emit for Compose
 * (loading-state semantic). Mirror of emitSwiftSuspense. Emits an
 * INLINE `if (<pending>) { fallback } else { children }` where
 * `<pending>` ORs every `useFetch` container's `.isPending.value`.
 * Reading the MutableState DIRECTLY in this composable's body
 * subscribes THIS scope, so it recomposes when the fetch settles —
 * passing the value to a child composable subscribes the wrong scope
 * (device-found; mirrors the Swift fix). No fetch → `false`.
 */
function emitKotlinSuspense(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const fallbackAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'fallback') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!fallbackAttr) {
    return emitKotlinWalledTagAsChildren(e, indent, 'Suspense')
  }
  const fbPlan = classifyFallback('Suspense', e.attrs)
  if (fbPlan.kind !== 'view') {
    if (fbPlan.kind === 'unsupported') {
      _emitWarnings.push(
        '<Suspense fallback={…}> on Kotlin target: only JSX-literal fallback is supported in v1 (e.g. `fallback={<Spinner/>}`). Falling back to walled emit.',
      )
    }

    return emitKotlinWalledTagAsChildren(e, indent, 'Suspense')
  }
  const fallbackChildren = fbPlan.children
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const childrenBody = e.children
    .map((c) => inner + '  ' + emitKotlinChild(c, indent + 4))
    .join('\n')
  const fallbackBody = fallbackChildren
    .map((c) => inner + '  ' + emitKotlinChild(c, indent + 4))
    .join('\n')
  // Real semantics (Phase 2), emitted INLINE — NOT via a child
  // composable. Reading the isPending MutableState DIRECTLY in this
  // composable's body subscribes THIS scope, so it recomposes when the
  // fetch settles. Passing the value to a child composable subscribes
  // the wrong scope (device-found, mirrors the Swift fix). No fetch →
  // `false`.
  const isLoading =
    _asyncDeclsKotlin.length > 0
      ? _asyncDeclsKotlin.map((d) => asyncStateKotlin(d, indent).pending).join(' || ')
      : 'false'

  return (
    `if (${isLoading}) {\n` + `${fallbackBody}\n` + `${p}} else {\n` + `${childrenBody}\n` + `${p}}`
  )
}

/**
 * Phase 2 — real `<ErrorBoundary fallback={X}>` emit on Compose.
 * Mirror of emitSwiftErrorBoundary. Emits an INLINE
 * `if (<errored>) { fallback } else { children }` where `<errored>`
 * ORs every `useFetch` container's `.error.value != null`, read
 * directly in this composable's body so it recomposes when a fetch
 * fails. No fetch → `false`.
 */
function emitKotlinErrorBoundary(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const fallbackAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'fallback') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!fallbackAttr) {
    return emitKotlinWalledTagAsChildren(e, indent, 'ErrorBoundary')
  }
  const fbPlan = classifyFallback('ErrorBoundary', e.attrs)
  if (fbPlan.kind !== 'view') {
    if (fbPlan.kind === 'unsupported') {
      _emitWarnings.push(
        '<ErrorBoundary fallback={…}> on Kotlin target: only JSX-literal fallback is supported in v1 (e.g. `fallback={<ErrorView/>}`). Falling back to walled emit.',
      )
    }

    return emitKotlinWalledTagAsChildren(e, indent, 'ErrorBoundary')
  }
  const fallbackChildren = fbPlan.children
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const childrenBody = e.children
    .map((c) => inner + '  ' + emitKotlinChild(c, indent + 4))
    .join('\n')
  const fallbackBody = fallbackChildren
    .map((c) => inner + '  ' + emitKotlinChild(c, indent + 4))
    .join('\n')
  const hasError =
    _asyncDeclsKotlin.length > 0
      ? _asyncDeclsKotlin.map((d) => asyncStateKotlin(d, indent).error).join(' || ')
      : 'false'

  return (
    `if (${hasError}) {\n` + `${fallbackBody}\n` + `${p}} else {\n` + `${childrenBody}\n` + `${p}}`
  )
}

/**
 * Gap 3 PR-3.4 — real `<KeepAlive when={X}>` emit on Compose.
 * Mirror of emitSwiftKeepAlive. Children stay composed across
 * `when` toggles; hidden via alpha modifier when off so child
 * state (remember / mutableStateOf) survives intact.
 */
function emitKotlinKeepAlive(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const whenAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'when') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!whenAttr) {
    return emitKotlinWalledTagAsChildren(e, indent, 'KeepAlive')
  }
  _needsKotlinKeepAliveWrapper = true
  const whenExpr = emitKotlinSignalRead(unwrapAccessorArrow(whenAttr.value))
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const childrenBody = e.children
    .map((c) => inner + '  ' + emitKotlinChild(c, indent + 4))
    .join('\n')

  return `PyreonKeepAliveWrapper(when_ = ${whenExpr}) {\n` + `${childrenBody}\n` + `${p}}`
}

/**
 * Compose KeepAlive wrapper composable — emitted once at module
 * scope when any KeepAlive site is encountered. Once shown, the
 * children stay composed across `when_` toggles (alpha-hidden when
 * off so state survives).
 */
const KOTLIN_KEEP_ALIVE_WRAPPER = `@Composable
private fun PyreonKeepAliveWrapper(
    when_: Boolean,
    content: @Composable () -> Unit,
) {
    var hasShown by remember { mutableStateOf(false) }
    LaunchedEffect(when_) { if (when_) hasShown = true }
    if (when_ || hasShown) {
        Box(modifier = Modifier.alpha(if (when_) 1f else 0f)) {
            content()
        }
    }
}`

let _needsKotlinKeepAliveWrapper = false

/**
 * Escape-hatch primitive emit (`<NativeAndroid>` / `<NativeIOS>` / `<Web>`).
 * `matched` = this branch targets Kotlin/Compose (`<NativeAndroid>`): emit
 * its children. Otherwise it's an other-platform branch → render nothing
 * (a no-op comment — valid wherever a Composable call is expected, since a
 * Composable that calls nothing renders nothing). Mirror of
 * `emitSwiftEscapeHatch`.
 */
function emitKotlinEscapeHatch(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  matched: boolean,
): string {
  if (!matched || e.children.length === 0) {
    return `// escape-hatch: ${e.tag} branch renders nothing on Android`
  }
  const inner = ' '.repeat(indent + 2)
  return e.children
    .map((c) => inner + emitKotlinChild(c, indent + 2))
    .join('\n')
    .trimStart()
}

function emitKotlinWalledTagAsChildren(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  tag: 'Suspense' | 'ErrorBoundary' | 'KeepAlive',
): string {
  const inner = ' '.repeat(indent + 2)
  const body = e.children.map((c) => inner + emitKotlinChild(c, indent + 2)).join('\n')
  const p = ' '.repeat(indent)
  const limitation =
    tag === 'Suspense'
      ? 'no async-render-suspend on Compose'
      : tag === 'ErrorBoundary'
        ? 'no render-time try/catch on Compose'
        : 'no native state-cache across unmount on Compose'
  // Phase 3 native-readiness gap fix (2026-06-05) — mirror of Swift.
  // Surface dropped feature-bearing props as user-visible warnings.
  // Same catalog + rationale; see emit-swift.ts for the full doc.
  const droppableProps =
    tag === 'Suspense' || tag === 'ErrorBoundary' ? ['fallback'] : ['when', 'include', 'exclude']
  const droppedAttrs = e.attrs
    .filter((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr')
    .map((a) => a.name)
    .filter((name) => droppableProps.includes(name))
  if (droppedAttrs.length > 0) {
    _emitWarnings.push(
      `<${tag}> on Kotlin target: dropped prop(s) [${droppedAttrs.join(', ')}] — ` +
        `${limitation}; children render but ${
          tag === 'Suspense'
            ? 'fallback never shows during async loads'
            : tag === 'ErrorBoundary'
              ? 'fallback never shows on render errors'
              : 'cache behaviour is inert (children re-create on every mount)'
        }. Use a per-target adapter (Layer 4: <NativeAndroid>) for full semantic parity.`,
    )
  }

  return (
    `// [Pyreon] <${tag}> unsupported on Android — rendering children only (${limitation}); fallback / cache behaviour inert.\n` +
    `${p}Box {\n${body}\n${p}}`
  )
}

/** CSS-easing → Compose Easing constant. The CSS names map onto Compose's
 * canonical curves: ease-in (accelerate) → FastOutLinearInEasing, ease-out
 * (decelerate) → LinearOutSlowInEasing, ease-in-out → FastOutSlowInEasing
 * (also the no-easing default when a duration is set — CSS's `ease`
 * analog), linear → LinearEasing. */
/**
 * The Compose animation spec for one side of a `<Transition>`: a `tween` with
 * the mapped easing, or for `spring` the same physical spring SwiftUI's
 * `.spring(duration:bounce:)` runs — damping ratio `1 - bounce`, stiffness
 * `(2π / response)²` with the response in seconds.
 */
function kotlinTransitionSpec(durationMs: number | undefined, easing: string | undefined, bounce: number): string {
  if (easing === 'spring') {
    const secs = (durationMs ?? 300) / 1000
    const stiffness = ((2 * Math.PI) / secs) ** 2
    return `spring(dampingRatio = ${kotlinFloatLiteral(1 - transitionBounce(bounce))}, stiffness = ${kotlinFloatLiteral(Math.round(stiffness * 1000) / 1000)})`
  }

  return `tween(durationMillis = ${durationMs ?? 300}, easing = ${kotlinEasingFor(easing)})`
}

function kotlinFloatLiteral(n: number): string {
  const s = String(Math.round(n * 1e6) / 1e6)

  return `${s.includes('.') ? s : `${s}.0`}f`
}

function kotlinEasingFor(easing: string | undefined): string {
  return easing === 'linear'
    ? 'LinearEasing'
    : easing === 'ease-in'
      ? 'FastOutLinearInEasing'
      : easing === 'ease-out'
        ? 'LinearOutSlowInEasing'
        : 'FastOutSlowInEasing'
}

/**
 * Map a `<Transition name>` to Compose enter/exit transitions — the Kotlin
 * mirror of `swiftTransitionForName`.
 *
 * `name` is the Vue-style prop `@pyreon/runtime-dom`'s Transition already
 * honours on the web, and `@pyreon/kinetic` ships presets under the same
 * vocabulary, so an author writes it once and each target resolves it
 * natively. Before this the emit ignored `name` and every transition became a
 * fade — an authored slide-up ran as a fade on device, silently.
 *
 * An UNKNOWN name falls back to fade, which is the previous behaviour: a
 * custom CSS animation has no native translation, and a fade beats refusing
 * to compile.
 *
 * Returns the enter/exit EXPRESSIONS; the caller composes the spec so the
 * duration/easing plumbing stays in one place.
 */
function kotlinTransitionForName(
  name: string | undefined,
  spec: string,
): { enter: string; exit: string } {
  const fade = {
    enter: `fadeIn(animationSpec = ${spec})`,
    exit: `fadeOut(animationSpec = ${spec})`,
  }
  // Accept BOTH spellings. `@pyreon/kinetic` names its presets in camelCase
  // (`slideUp`, `scaleIn`) while the CSS-class convention on the web is
  // kebab-case (`slide-up`), and an author reaches for whichever vocabulary
  // they are already holding. Matching only one meant `name="slideUp"`
  // silently fell back to a FADE -- the exact bug this mapping exists to fix,
  // re-entering through a spelling.
  const key = name?.toLowerCase().replace(/[-_]/g, '')
  switch (key) {
    case 'scale':
    case 'scalein':
      return {
        enter: `fadeIn(animationSpec = ${spec}) + scaleIn(animationSpec = ${spec})`,
        exit: `fadeOut(animationSpec = ${spec}) + scaleOut(animationSpec = ${spec})`,
      }
    // `{ it }` is the full height/width, so the content travels its own size.
    // A "slide-up" rises INTO place, which in Compose is a positive initial
    // offset on the vertical axis.
    case 'slideup':
      return {
        enter: `slideInVertically(animationSpec = ${spec}) { it } + fadeIn(animationSpec = ${spec})`,
        exit: `slideOutVertically(animationSpec = ${spec}) { it } + fadeOut(animationSpec = ${spec})`,
      }
    case 'slidedown':
      return {
        enter: `slideInVertically(animationSpec = ${spec}) { -it } + fadeIn(animationSpec = ${spec})`,
        exit: `slideOutVertically(animationSpec = ${spec}) { -it } + fadeOut(animationSpec = ${spec})`,
      }
    case 'slideleft':
      return {
        enter: `slideInHorizontally(animationSpec = ${spec}) { it } + fadeIn(animationSpec = ${spec})`,
        exit: `slideOutHorizontally(animationSpec = ${spec}) { it } + fadeOut(animationSpec = ${spec})`,
      }
    case 'slideright':
      return {
        enter: `slideInHorizontally(animationSpec = ${spec}) { -it } + fadeIn(animationSpec = ${spec})`,
        exit: `slideOutHorizontally(animationSpec = ${spec}) { -it } + fadeOut(animationSpec = ${spec})`,
      }
    default:
      return fade
  }
}

function emitKotlinTransition(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const show = e.attrs.find((a) => a.kind === 'attr' && a.name === 'show') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const cond = show ? emitKotlinSignalRead(unwrapAccessorArrow(show.value)) : 'true'
  // Animation CONFIG (v1) — mirror of the Swift emitter: `duration` (ms,
  // static literal) + `easing`. Absent props emit the byte-identical bare
  // AnimatedVisibility shipped since M2.7; a configured one gets explicit
  // fade specs (`fadeIn/fadeOut(tween(ms, easing = …))` — tween is the
  // Compose analog of a CSS timing function).
  const durRaw = readStaticAttrKotlin(e, 'duration')
  const easeRaw = readStaticAttrKotlin(e, 'easing')
  const durAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'duration')
  if (durAttr !== undefined && typeof durRaw !== 'number') {
    _emitWarnings.push(
      `<Transition duration>: must be a static number of milliseconds; got a non-literal — falling back to the default animation.`,
    )
  }
  const duration = typeof durRaw === 'number' ? durRaw : undefined
  const easing = typeof easeRaw === 'string' ? easeRaw : undefined
  // ASYMMETRIC timing — mirror of the Swift twin. Compose already takes
  // SEPARATE enter/exit specs, so this is a per-side spec rather than a
  // different transition shape.
  const enterDurRaw = readStaticAttrKotlin(e, 'enterDuration')
  const leaveDurRaw = readStaticAttrKotlin(e, 'leaveDuration')
  const enterEaseRaw = readStaticAttrKotlin(e, 'enterEasing')
  const leaveEaseRaw = readStaticAttrKotlin(e, 'leaveEasing')
  for (const [name, raw] of [
    ['enterDuration', enterDurRaw],
    ['leaveDuration', leaveDurRaw],
  ] as const) {
    if (e.attrs.some((a) => a.kind === 'attr' && a.name === name) && typeof raw !== 'number') {
      _emitWarnings.push(
        `<Transition ${name}>: must be a static number of milliseconds; got a non-literal — falling back to the symmetric duration.`,
      )
    }
  }
  const enterDur = typeof enterDurRaw === 'number' ? enterDurRaw : undefined
  const leaveDur = typeof leaveDurRaw === 'number' ? leaveDurRaw : undefined
  const enterEase = typeof enterEaseRaw === 'string' ? enterEaseRaw : undefined
  const leaveEase = typeof leaveEaseRaw === 'string' ? leaveEaseRaw : undefined
  const asymmetric =
    enterDur !== undefined ||
    leaveDur !== undefined ||
    enterEase !== undefined ||
    leaveEase !== undefined
  // The generic modifier tail. `AnimatedVisibility` takes a `modifier`, so
  // there is somewhere for it to go; this emitter simply never passed one, and
  // dropped `data-testid` plus both a11y props. Emitted only when non-empty,
  // so the byte-identical default shape below is preserved.
  const tMod = emitKotlinLayoutModifier(e)
  const tModArg = tMod === '' ? '' : `, modifier = ${tMod}`
  const pad = ' '.repeat(indent + 2)
  const body = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
  const nameRaw = readStaticAttrKotlin(e, 'name')
  const transitionName = typeof nameRaw === 'string' ? nameRaw : undefined
  // Warn HERE, once, rather than inside `kotlinTransitionForName` — that
  // helper is called twice on the asymmetric path (enter spec and exit spec),
  // which would double-report the same name.
  const nameWarning = unknownTransitionPresetWarning(transitionName)
  if (nameWarning !== undefined) _emitWarnings.push(nameWarning)
  if (duration === undefined && easing === undefined && !asymmetric) {
    // No animation config AND no name → the byte-identical default shape that
    // has shipped since M2.7. A name opts into an explicit enter/exit pair.
    if (transitionName === undefined) {
      return `AnimatedVisibility(visible = ${cond}${tModArg}) {\n${body}\n${' '.repeat(indent)}}`
    }
    const dflt = `tween(durationMillis = 300, easing = ${kotlinEasingFor(undefined)})`
    const t = kotlinTransitionForName(transitionName, dflt)

    return (
      `AnimatedVisibility(visible = ${cond}, enter = ${t.enter}, exit = ${t.exit}${tModArg}) {\n` +
      `${body}\n${' '.repeat(indent)}}`
    )
  }
  const bounce = readTransitionBounce(e, readStaticAttrKotlin(e, 'bounce'), (m) => _emitWarnings.push(m))
  if (asymmetric) {
    const enterSpec = kotlinTransitionSpec(enterDur ?? duration, enterEase ?? easing, bounce)
    const exitSpec = kotlinTransitionSpec(leaveDur ?? duration, leaveEase ?? easing, bounce)
    return (
      `AnimatedVisibility(visible = ${cond}, enter = ${kotlinTransitionForName(transitionName, enterSpec).enter}, exit = ${kotlinTransitionForName(transitionName, exitSpec).exit}) {\n` +
      `${body}\n${' '.repeat(indent)}}`
    )
  }
  const spec = kotlinTransitionSpec(duration, easing, bounce)

  return (
    `AnimatedVisibility(visible = ${cond}, enter = ${kotlinTransitionForName(transitionName, spec).enter}, exit = ${kotlinTransitionForName(transitionName, spec).exit}) {\n` +
    `${body}\n${' '.repeat(indent)}}`
  )
}

/**
 * Phase 5.3 — `<TransitionGroup>{children}</TransitionGroup>` → a `Column`
 * carrying `Modifier.animateContentSize()`, Compose's built-in "animate this
 * container when its content changes" primitive. TransitionGroup's web
 * contract is "animate the enter/leave of a keyed list" (its child is
 * typically a `<For each={items}>`); `animateContentSize()` animates the
 * column's layout as items add/remove — the Compose-idiomatic analog of the
 * SwiftUI `.animation(.default, value:)`-on-a-VStack shape. Needs no explicit
 * driver value (unlike SwiftUI), so it works for any child content.
 */
function emitKotlinTransitionGroup(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const pad = ' '.repeat(indent + 2)
  const body = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
  return `Column(modifier = Modifier.animateContentSize()) {\n${body}\n${' '.repeat(indent)}}`
}

/**
 * K3: map SwiftUI-flavored layout container names that the canonical
 * TodoMVC source uses (`VStack`, `HStack`, `ZStack`) to their
 * Jetpack Compose equivalents (`Column`, `Row`, `Box`). Without this
 * the emit ships `VStack { … }` literally — kotlinc rejects with
 *   error: unresolved reference 'VStack'.
 *
 * The mapping deliberately runs ONLY on generic-element emit, AFTER
 * the dispatcher in `emitKotlinJsx` has carved out the
 * framework-recognized tags (`Text`, `Button`, `TextField`, `For`,
 * `Show`). Those tags use universal naming and would map to themselves
 * anyway; carving them out first keeps the mapping table small.
 *
 * Strategic note: the long-term PMTC story is to define a CANONICAL
 * layout DSL (probably `Column`/`Row`/`Box` since they map most
 * cleanly onto Compose AND swiftc accepts them as user-defined names)
 * and have the iOS emit translate the other direction. This table is
 * a tactical fix that closes the K3 typecheck error TODAY; the DSL
 * decision is still open.
 *
 * Single source of truth: user-defined Composables that happen to be
 * named `VStack`/`HStack`/`ZStack` will collide with this rewrite.
 * Acceptable cost for the multi-target demo phase — apps can rename.
 */
const SWIFTUI_TO_COMPOSE_LAYOUT_NAMES: Record<string, string> = {
  VStack: 'Column',
  HStack: 'Row',
  ZStack: 'Box',
}

function mapJsxTagToCompose(tag: string): string {
  return SWIFTUI_TO_COMPOSE_LAYOUT_NAMES[tag] ?? tag
}

// ============================================================================
// Phase B — canonical multi-platform primitive emit functions.
//
// Each function reads canonical Pyreon props (per `@pyreon/primitives`)
// and emits the idiomatic Compose shape. Token resolution
// (padding/gap/color/etc.) routes through the shared
// `canonical-primitives.ts` helpers so iOS + Android stay in lockstep.
// ============================================================================

/**
 * Read an attr as an emitted Kotlin STRING EXPRESSION — the dynamic
 * companion to `readStaticAttrKotlin` for string-slot modifiers
 * (`Modifier.testTag(...)` / `semantics { contentDescription = ... }`
 * accept any String expr). A literal / resolvable const emits the
 * quoted literal; a TEMPLATE emits the native interpolated string; any
 * other expression interpolates (`"${expr}"` — matches JS string
 * coercion). Pre-fix these attrs were static-only, so a dynamic
 * testid/label (`data-testid={\`row-\${i}\`}`) was SILENTLY DROPPED —
 * the a11y/e2e-critical shape inside For rows. Mirror of emit-swift's
 * `readStringAttrExpr`.
 */
function readStringAttrExprKotlin(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
  indent: number,
): string | undefined {
  const stat = readStaticAttrKotlin(e, name)
  if (stat !== undefined) return kotlinStr(String(stat))
  for (const a of e.attrs) {
    if (a.kind === 'attr' && a.name === name) {
      if (a.value.kind === 'template') return emitKotlinExpr(a.value, indent)
      return `"\${${emitKotlinExpr(a.value, indent)}}"`
    }
  }

  return undefined
}

/**
 * Resolve a STYLING attr to emitted Kotlin source — mirror of
 * emit-swift's `swiftStylingValue`. Static → resolved token; TERNARY OF
 * TWO LITERALS → `(if (cond) 8 else 16)` with both branches
 * compile-resolved; other dynamic → NAMED warning + undefined (pre-fix
 * the whole modifier was SILENTLY dropped).
 */
function kotlinStylingValue(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
  resolve: (v: string | number) => string | number,
): string | undefined {
  const stat = readStaticAttrKotlin(e, name)
  if (typeof stat === 'number' || typeof stat === 'string') return String(resolve(stat))
  const dyn = classifyDynamicStylingAttr(e, name)
  if (dyn.kind === 'ternary') {
    const cond = kotlinCondition(dyn.cond, (x) => emitKotlinExpr(x, 0))
    return `(if (${cond}) ${resolve(dyn.a)} else ${resolve(dyn.b)})`
  }
  if (dyn.kind === 'dynamic') {
    _emitWarnings.push(
      `<${e.tag} ${name}={…}>: styling tokens resolve at COMPILE time — a fully-dynamic ${name} has no native lowering (it was silently dropped before). Use a fixed token, or a ternary of two literal tokens (${name}={cond ? "sm" : "lg"}).`,
    )
  }

  return undefined
}

/**
 * Read a static attribute as a literal, ignoring spreads + dynamic exprs.
 * Returns undefined when absent or not a static literal.
 */
function readStaticAttrKotlin(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
): string | number | boolean | undefined {
  for (const a of e.attrs) {
    if (a.kind === 'attr' && a.name === name) {
      if (a.value.kind === 'literal') return a.value.value as string | number | boolean
      // `-1` parses as a unary minus over a literal; it is as static as `1`.
      // Without the fold every negative literal read as dynamic, so a
      // lowering that needs a literal warned on it or took the dynamic path.
      if (
        a.value.kind === 'unary' &&
        (a.value.op === '-' || a.value.op === '+') &&
        a.value.argument.kind === 'literal' &&
        typeof a.value.argument.value === 'number'
      ) {
        return a.value.op === '-' ? -a.value.argument.value : a.value.argument.value
      }
      // Const-ref: `src={API_URL}` → resolve a module-level `const`
      // string/number/boolean binding to its literal. Unknown /
      // component-scope / non-const identifiers aren't in the map →
      // return undefined → existing "needs static" emit path.
      if (a.value.kind === 'identifier') {
        const resolved = _constStringMapKotlin.get(a.value.name)
        if (resolved !== undefined) return resolved
        // Component-scope const (set per emitKotlinComponent).
        const compResolved = _componentConstMapKotlin.get(a.value.name)
        if (compResolved !== undefined) return compResolved
      }
    }
  }

  return undefined
}

/**
 * The cross-platform a11y vocabulary as Compose modifiers, extracted so a
 * SPECIAL-CASE emitter can apply it too.
 *
 * `<Link>` and `<Modal>` both return before the generic modifier tail, so an
 * `accessibilityLabel` on either was dropped on Android — and on Modal, so was
 * `accessibilityHidden` and the test tag, leaving the dialog unselectable by
 * `onNodeWithTag` as well. Split in two because the two halves sit at opposite
 * ends of the chain: the label first, `clearAndSetSemantics` LAST, so a
 * contradictory label+hidden pair resolves to hidden, matching web and iOS.
 */
function kotlinAccessibilityLabelModifier(e: Extract<ExprIR, { kind: 'jsx-element' }>): string[] {
  const label = readStringAttrExprKotlin(e, 'accessibilityLabel', 0)
  return label === undefined ? [] : [`.semantics { contentDescription = ${label} }`]
}

function kotlinAccessibilityHiddenModifier(e: Extract<ExprIR, { kind: 'jsx-element' }>): string[] {
  return readStaticAttrKotlin(e, 'accessibilityHidden') === true
    ? ['.clearAndSetSemantics { }']
    : []
}

/**
 * Build the Compose `Modifier` chain for the canonical layout-prop
 * subset. Returns a string ready to pass as the `modifier =` constructor
 * arg, OR empty string when no relevant props are present.
 *
 * Compose uses `Modifier` chains; Swift uses trailing modifiers — the
 * key per-target difference. Both consume the same canonical input
 * via the shared `resolveSpace`/`resolveColor`/`resolveRadius` helpers.
 */
const EMPTY_OMIT: ReadonlySet<string> = new Set()

/**
 * The {@link TransformProps} as Compose modifiers, in the fixed cross-target
 * order. Compose applies a chain OUTSIDE-IN, so the translation comes FIRST
 * (`Modifier.offset(…).scale(…).rotate(…)`): it moves the already-scaled box,
 * and is therefore not multiplied by the scale — the same visual result as the
 * Swift `.rotationEffect().scaleEffect().offset()` chain written in reverse.
 *
 * `offset` takes `Dp` (`Int.dp` / `Double.dp` both exist), `scale` / `rotate`
 * take `Float`, so an expression is converted rather than assumed — a signal
 * written only with integers is an `Int` here. A special-case emitter that
 * returns before the generic tail must apply these itself
 * (generic-tail-completeness.test.ts checks every primitive).
 */
function kotlinTransformModifiers(e: Extract<ExprIR, { kind: 'jsx-element' }>): string[] {
  const value = (name: string): { lit?: number; expr?: string } | undefined => {
    const a = e.attrs.find(
      (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === name,
    )
    if (a === undefined) return undefined
    const v = unwrapAccessorArrow(a.value)
    if (v.kind === 'literal' && typeof v.value === 'number') return { lit: v.value }
    if (v.kind === 'unary' && v.op === '-' && v.argument.kind === 'literal' && typeof v.argument.value === 'number') {
      return { lit: -v.argument.value }
    }

    return { expr: emitKotlinExpr(v, 0) }
  }
  const dp = (v: { lit?: number; expr?: string }): string =>
    v.lit !== undefined ? `(${v.lit}).dp` : `(${v.expr}).dp`
  const float = (v: { lit?: number; expr?: string }): string =>
    v.lit !== undefined ? `${v.lit}f` : `(${v.expr}).toFloat()`
  const out: string[] = []
  const tx = value('translateX')
  const ty = value('translateY')
  if (tx !== undefined || ty !== undefined) {
    out.push(`.offset(${[tx === undefined ? '' : `x = ${dp(tx)}`, ty === undefined ? '' : `y = ${dp(ty)}`].filter(Boolean).join(', ')})`)
  }
  const scale = value('scale')
  if (scale !== undefined) out.push(`.scale(${float(scale)})`)
  const rotate = value('rotate')
  if (rotate !== undefined) out.push(`.rotate(${float(rotate)})`)

  return out
}

function emitKotlinLayoutModifier(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  // Attrs the HOST consumes itself (a hosted `<FlowWebView background>` is
  // the PAGE's background, not a view styling token). Skipped here so the
  // generic tail never double-lowers a prop the host already lowered.
  omit: ReadonlySet<string> = EMPTY_OMIT,
): string {
  const parts: string[] = []
  // One guard for every styling prop the HOST lowers itself (only
  // `background` is consumed by a host today), rather than a per-prop
  // `omit.has(…)` arm that no host ever reaches.
  const stylingValue = (name: string, resolve: Parameters<typeof kotlinStylingValue>[2]) =>
    omit.has(name) ? undefined : kotlinStylingValue(e, name, resolve)
  // Transform props — a render transform of the WHOLE box, so outermost of
  // all (see kotlinTransformModifiers for why translation leads).
  parts.push(...kotlinTransformModifiers(e))
  // `margin` — the OUTERMOST inset, so it goes FIRST.
  //
  // Compose's `Modifier` chain applies outside-IN: the leading entries wrap
  // the later ones. So an initial `.padding()` insets the whole element,
  // before any background is drawn — which is margin. The Swift mirror
  // APPENDS its margin for the same reason in reverse (SwiftUI wraps
  // outward), an asymmetry worth stating in both files.
  //
  // Never implemented until now, though the Swift twin's docblock claimed it
  // was in scope. `margin` is on the shared `BaseLayoutProps`, so this was
  // silently dropped on Stack, Inline, Layer and Scroll, on both targets.
  const margin = stylingValue('margin', resolveSpace)
  if (margin !== undefined) {
    parts.push(`.padding(${margin}.dp)`)
  }
  const marginX = stylingValue('marginX', resolveSpace)
  if (marginX !== undefined) {
    parts.push(`.padding(horizontal = ${marginX}.dp)`)
  }
  const marginY = stylingValue('marginY', resolveSpace)
  if (marginY !== undefined) {
    parts.push(`.padding(vertical = ${marginY}.dp)`)
  }
  // Inline `style={{ … }}` → Compose Modifier calls (the CSS-in-JS connector).
  // Read the raw object literal off the attr (an object value isn't reachable
  // via `readStaticAttrKotlin`, which returns only string/number/boolean).
  // Static-only; a dynamic style value / field warns + drops (Phase-3 reactive
  // emit). The `Modifier` prefix is added below; each entry begins with `.`.
  // See style-to-native.ts.
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )
  if (styleAttr !== undefined) {
    // No `needsSizeClass` here: Compose reads `LocalConfiguration.current`
    // inline at the use site, so unlike SwiftUI there is no property to
    // declare and nothing for the caller to hoist.
    const { modifiers, warnings } = styleToNativeModifiers(
      styleAttr.value,
      'kotlin',
      e.tag,
      (cond) => kotlinCondition(cond, (x) => emitKotlinExpr(x, 0)),
    )
    parts.push(...modifiers)
    for (const w of warnings) _emitWarnings.push(w)
  }
  // The token surface (`radius`, `background`, `padding` / `paddingX` / `paddingY`) is the INNERMOST layer, in
  // Compose's canonical order `.clip().background().padding()`: clip first so the fill is rounded, padding last so it
  // insets the content INSIDE the fill. This is the exact reverse of the Swift chain, which applies the same tokens
  // first (`.padding().background().cornerRadius()`, SwiftUI wraps outward) and the `style={{…}}` modifiers around
  // them. The tokens used to lead the chain here, so the padding sat OUTSIDE a style background on Android only, a
  // token background was not rounded by a token radius, and a style `width` excluded the token padding (#4345).
  const radius = stylingValue('radius', (v) => resolveRadius(String(v)))
  if (radius !== undefined) {
    // Bare `RoundedCornerShape` — consumer imports from
    // androidx.compose.foundation.shape. Same convention as Color +
    // @Serializable.
    parts.push(`.clip(RoundedCornerShape(${radius}.dp))`)
  }
  const background = stylingValue('background', (v) => resolveColor(String(v), 'kotlin'))
  if (background !== undefined) {
    parts.push(`.background(${background})`)
  }
  const padding = stylingValue('padding', resolveSpace)
  if (padding !== undefined) {
    parts.push(`.padding(${padding}.dp)`)
  }
  const paddingX = stylingValue('paddingX', resolveSpace)
  if (paddingX !== undefined) {
    parts.push(`.padding(horizontal = ${paddingX}.dp)`)
  }
  const paddingY = stylingValue('paddingY', resolveSpace)
  if (paddingY !== undefined) {
    parts.push(`.padding(vertical = ${paddingY}.dp)`)
  }
  // E3.1 — `data-testid` becomes Compose's `Modifier.testTag()` (from
  // androidx.compose.ui.platform). Same string the web e2e selects
  // on (`getByTestId`) reaches Android UIAutomator / Espresso via
  // testTag. Other `data-*` attrs are silently dropped.
  const testid = readStringAttrExprKotlin(e, 'data-testid', 0)
  if (testid !== undefined) {
    parts.push(`.testTag(${testid})`)
  }
  // Cross-platform a11y vocabulary (`@pyreon/primitives` AccessibilityProps)
  // → Compose semantics — the Android lowering of the same neutral props the
  // web lowers to `aria-label` / `aria-hidden` (`collectPassthroughAttrs`) and
  // iOS to `.accessibilityLabel` / `.accessibilityHidden`.
  //
  // `accessibilityLabel` → `.semantics { contentDescription = … }` (TalkBack
  // content description — icon-only buttons, images).
  parts.push(...kotlinAccessibilityLabelModifier(e))
  // `accessibilityRole` → Compose semantics. button/image map to the `Role`
  // enum; header to `heading()` (Compose has no `Role.Header`). Constrained to
  // the roles that map 1:1 across targets. Emitted BEFORE clearAndSetSemantics
  // so a contradictory role+hidden combo still resolves to hidden.
  const a11yRole = readStaticAttrKotlin(e, 'accessibilityRole')
  const kotlinSemanticsBody =
    a11yRole === 'button'
      ? 'role = Role.Button'
      : a11yRole === 'image'
        ? 'role = Role.Image'
        : a11yRole === 'header'
          ? 'heading()'
          : null
  if (kotlinSemanticsBody !== null) {
    parts.push(`.semantics { ${kotlinSemanticsBody} }`)
  }
  // `accessibilityHidden` → `.clearAndSetSemantics { }` — clears this node + its
  // descendants from the semantics (accessibility) tree, so TalkBack skips the
  // decorative element + its subtree (matching `aria-hidden` / iOS
  // `.accessibilityHidden`). `clearAndSetSemantics` is STABLE in the targeted
  // Compose 1.7 BOM — chosen deliberately over `invisibleToUser()`
  // (`@ExperimentalComposeUiApi` in 1.7, would need a file `@OptIn`) and
  // `hideFromAccessibility()` (only lands in 1.8). Emitted LAST so a
  // contradictory label+hidden combo resolves to hidden (parity with web/iOS).
  parts.push(...kotlinAccessibilityHiddenModifier(e))
  // A modifier a plugin derives from the element's `ref` (`@pyreon/dnd`'s `ref={s.containerRef}`), LAST so it wraps the
  // element's own padding / background.
  parts.push(...lowerPluginRefModifiers(e, 'kotlin', () => kotlinEmitContext(0)))
  if (parts.length === 0) return ''

  return `Modifier${parts.join('')}`
}

/**
 * Emit `<Stack>` / `<Inline>` as Compose `Column` / `Row`.
 *
 * - `direction="row"` switches Column → Row on Stack
 * - `gap={N}` → `verticalArrangement = Arrangement.spacedBy(N.dp)` on
 *   Column / `horizontalArrangement = ...` on Row
 * - `align="..."` → `horizontalAlignment = Alignment.X` on Column /
 *   `verticalAlignment = Alignment.Y` on Row
 * - `padding`/`background`/`radius` → `modifier = Modifier...` chain
 *
 * `justify` is intentionally NOT mapped here — Compose's
 * `verticalArrangement` / `horizontalArrangement` already covers most
 * justify-style placement (and `gap` consumes the verticalArrangement
 * slot). Deferred to a future arc; v1 silently no-ops `justify` on
 * Kotlin to match Swift's deferral.
 */
function emitKotlinStack(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  defaultDirection: 'column' | 'row',
): string {
  const direction = readStaticAttrKotlin(e, 'direction')
  const isRow = direction === 'row' || (direction === undefined && defaultDirection === 'row')
  const composable = isRow ? 'Row' : 'Column'

  const initArgs: string[] = []
  // `justify` / `wrap` reach here and lower to NOTHING on either target.
  // Compose COULD express justify on its own (Arrangement.SpaceBetween), but
  // shipping only the Compose half would put the two platforms out of
  // agreement — see unlowered-layout-props.ts.
  for (const prop of ['justify', 'wrap'] as const) {
    const w = unloweredPropWarning(
      isRow ? 'Inline' : 'Stack',
      prop,
      e.attrs.some((a) => a.kind === 'attr' && a.name === prop),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }
  // gap → arrangement
  const gap = kotlinStylingValue(e, 'gap', resolveSpace)
  if (gap !== undefined) {
    const arrangementSlot = isRow ? 'horizontalArrangement' : 'verticalArrangement'
    initArgs.push(`${arrangementSlot} = Arrangement.spacedBy(${gap}.dp)`)
  }
  // align → cross-axis alignment. Static token OR a ternary of two literal
  // tokens (`align={rtl() ? "end" : "start"}`) — pre-fix static-only, so a
  // dynamic value SILENTLY dropped the alignment. kotlinStylingValue reuses
  // the #2005 machinery (static byte-identical, ternary → a Kotlin
  // if-expression, other dynamic → a NAMED warning).
  const align = kotlinStylingValue(e, 'align', (v) =>
    resolveAlign(String(v), 'kotlin', isRow ? 'vertical' : 'horizontal'),
  )
  if (align !== undefined) {
    const alignSlot = isRow ? 'verticalAlignment' : 'horizontalAlignment'
    initArgs.push(`${alignSlot} = ${align}`)
  }
  {
    // Silently wrong, not merely inert — see stretchAlignWarning.
    const w = stretchAlignWarning(isRow ? 'Inline' : 'Stack', readStaticAttrKotlin(e, 'align'))
    if (w !== undefined) _emitWarnings.push(w)
  }
  // Modifier chain
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier !== '') {
    initArgs.push(`modifier = ${modifier}`)
  }
  const initSignature = initArgs.length > 0 ? `(${initArgs.join(', ')})` : ''

  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `${composable}${initSignature} {}`
  }
  const contentLines = _kotlinLayout.children(isRow ? 'row' : 'column', () =>
    e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n'),
  )

  return `${composable}${initSignature} {\n${contentLines}\n${' '.repeat(indent)}}`
}

/**
 * Map a canonical `<Heading level>` to a Compose **Material 2**
 * typography role — the emit's whole base is Material 2 (the import
 * header is `androidx.compose.material.*`; Button / Text / Icon all
 * resolve from there), so `MaterialTheme.typography` is Material 2's
 * `Typography` (h1–h6 / subtitle / body / …). The Material 3 names
 * (`headlineLarge`, …) do NOT exist on it — emitting them compiled in
 * the kotlinc validate loop (the stub faked them) but failed a real
 * `gradle assembleDebug` with "Unresolved reference 'headlineLarge'"
 * (the stub-masked-symbol class; no example used `<Heading>` so the
 * device gate never caught it). The roles below mirror the web scale
 * (32/24/20/18/16/14px) onto the closest Material 2 sizes
 * (h4≈34 / h5≈24 / h6≈20 / subtitle1≈16 / body1≈16 / body2≈14sp).
 */
const HEADING_TYPOGRAPHY: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: 'h4',
  2: 'h5',
  3: 'h6',
  4: 'subtitle1',
  5: 'body1',
  6: 'body2',
}

/**
 * The Compose `Text(text = …)` string from a primitive's children — static text or `${expr}` interpolation. The ONE
 * builder of `<Text>` and `<Heading>` text: a second, Heading-only copy interpolated a nil-only helper's result as
 * `null` and a Double as `2.0`, where the Text path had long given "" and `2` (#5253).
 */
function kotlinTextArg(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  if (e.children.length === 0) return '""'
  if (e.children.length === 1 && e.children[0]!.kind === 'text') return kotlinStr(e.children[0]!.value)
  const parts: string[] = []
  for (const c of e.children) {
    if (c.kind === 'text') {
      parts.push(escapeKotlinInterp(c.value))
      continue
    }
    // Unwrap a zero-arg accessor arrow so `{() => `Hi ${n}`}` still hits the
    // template fast-path below (and `{() => sig()}` the value path) — see
    // kotlinInterpSegment.
    const childExpr = resolveAccessorChild(c.expr)
    if (childExpr.kind === 'template') {
      // Splice a template child's segments directly into the Text's own
      // interpolation so `<Text>{`Hi ${n}`}</Text>` emits `Text(text = "Hi
      // ${n}")` — not the redundant `Text(text = "${"Hi ${n}"}")`.
      const t = childExpr
      for (let i = 0; i < t.quasis.length; i++) {
        parts.push(escapeKotlinStringSegment(t.quasis[i] ?? ''))
        if (i < t.exprs.length) parts.push(`\${${kotlinTemplatePart(t.exprs[i]!, indent)}}`)
      }
      continue
    }
    // A CALL to a JSX-returning helper reaches `<Text>{row("a")}</Text>`
    // through this seam too, not only the container-child one — the same
    // View-into-a-string interpolation, one emitter function over.
    const helperInText = jsxHelperCallName(childExpr, _jsxFnNames)
    if (helperInText !== null) {
      const w = jsxHelperCallWarning(helperInText, 'kotlin')
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      continue
    }
    parts.push(kotlinInterpSegment(childExpr, indent))
  }

  return `"${parts.join('')}"`
}

/**
 * Emit `<Heading level={N}>text</Heading>` as Compose
 * `Text(text = ..., style = MaterialTheme.typography.h4|…, fontWeight = FontWeight.Bold)`.
 * `level` → Material 2 typography role; `color` → `color =` arg.
 */
function emitKotlinHeading(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // `level` maps to a typography style. Static number OR a ternary of two
  // literal levels (`level={compact() ? 3 : 1}`). Pre-fix a dynamic level
  // SILENTLY defaulted to level 1 — a silent mis-emit. kotlinStylingValue
  // resolves each branch's level→style; a fully-dynamic level warns + falls
  // back to `h4` (the map is not runtime-indexable).
  const style =
    kotlinStylingValue(
      e,
      'level',
      (v) =>
        `MaterialTheme.typography.${HEADING_TYPOGRAPHY[(typeof v === 'number' ? v : 1) as 1 | 2 | 3 | 4 | 5 | 6] ?? 'h4'}`,
    ) ?? 'MaterialTheme.typography.h4'
  // Bold at every level, as on web (weight 700) and iOS (`.bold()`): the
  // Material 2 roles above are mostly `FontWeight.Normal`, so the role alone
  // rendered a regular-weight heading on Android only.
  const args = [`text = ${kotlinTextArg(e, indent)}`, `style = ${style}`, 'fontWeight = FontWeight.Bold']
  // Heading `color` — static token OR a ternary of two literal tokens
  // (`color={err() ? "danger" : "text"}`); pre-fix static-only, so a dynamic
  // value SILENTLY dropped the color (same class as Icon color, #2032).
  const color = kotlinStylingValue(e, 'color', (v) => resolveColor(String(v), 'kotlin'))
  if (color !== undefined) args.push(`color = ${color}`)
  // Same data-testid threading as Text (device-found bug class).
  const mod = emitKotlinLayoutModifier(e)
  if (mod !== '') args.push(`modifier = ${mod}`)

  return `Text(${args.join(', ')})`
}

const ICON_SIZE_DP: Record<string, number> = { sm: 16, md: 20, lg: 24 }

/**
 * Emit `<Icon name="..." />` as Compose
 * `Icon(imageVector = pyreonIcon("name"), contentDescription = "name", …)`.
 *
 * `pyreonIcon(name)` (from `@pyreon/native-runtime-kotlin`, stubbed for
 * typecheck) resolves the platform-agnostic name to a Material
 * `ImageVector` — the Compose analog of the web sprite-by-name + the
 * `rememberPyreonStorage` helper precedent (Compose has no string-keyed
 * icon API in core, unlike SwiftUI's `Image(systemName:)`). `size` →
 * `Modifier.size`, `color` → `tint`.
 */
function emitKotlinIcon(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const name = readStaticAttrKotlin(e, 'name')
  if (typeof name !== 'string') {
    return emitKotlinGeneric(e, indent)
  }
  // Canonical name → COMPILE-TIME Icons.Filled reference via ICON_MAP.
  // This replaced the phantom `pyreonIcon(name)` runtime lookup, which
  // existed ONLY as a kotlinc stub — any real Gradle build with an
  // <Icon> failed on the unresolved reference (the same stub-masked
  // class as the fetch arc's missing imports; no example used Icon, so
  // the device gate never saw it). Compile-time refs also mean the
  // host needs only the small material-icons-core artifact. Unmapped
  // names warn and render the `warning` placeholder glyph — visible,
  // never silent.
  const mapped = ICON_MAP[name]
  if (!mapped) {
    _emitWarnings.push(
      `<Icon name=${kotlinStr(name)}>: not in the canonical icon map — rendering the warning placeholder on Android (raw SF id pass-through is iOS-only). See ICON_MAP in canonical-primitives.ts.`,
    )
  }
  const args = [
    `imageVector = Icons.Filled.${mapped ? mapped.material : 'Warning'}`,
    `contentDescription = ${kotlinStr(name)}`,
  ]
  // `color` (tint) / `size` accept a static token OR a ternary of two literal
  // tokens (`color={on() ? "primary" : "muted"}`) — pre-fix static-only, so a
  // dynamic value was SILENTLY dropped. kotlinStylingValue reuses the #2005
  // machinery (static byte-identical, ternary → a Kotlin if-expression, any
  // other dynamic → a NAMED warning; never silent).
  const tint = kotlinStylingValue(e, 'color', (v) => resolveColor(String(v), 'kotlin'))
  if (tint !== undefined) args.push(`tint = ${tint}`)
  // Layout modifier FIRST so data-testid threads (the Text/Heading
  // lesson — the size-only modifier used to drop the tag entirely).
  const layoutMod = emitKotlinLayoutModifier(e)
  const size = kotlinStylingValue(e, 'size', (v) => `${ICON_SIZE_DP[String(v)] ?? 20}.dp`)
  const sizeMod = size !== undefined ? `.size(${size})` : ''
  const modifier =
    layoutMod !== '' ? `${layoutMod}${sizeMod}` : sizeMod !== '' ? `Modifier${sizeMod}` : ''
  if (modifier !== '') args.push(`modifier = ${modifier}`)

  return `Icon(${args.join(', ')})`
}

/**
 * Emit `<Image src alt width? height?>` as Compose
 * `AsyncImage(model = "src", contentDescription = "alt", …)` (Coil).
 * Numeric `width`/`height` → `Modifier.width/height(N.dp)` (string web
 * units skipped). `fit` deferred (needs `contentScale` — type-level
 * prop accepted, silent no-op, mirrors Swift). Non-literal `src` →
 * generic fallthrough.
 */
/** Mirror of emit-swift's imageSrcKind — the canonical src dispatch. */
function imageSrcKindKotlin(src: string): 'remote' | 'bundled' | 'path' {
  if (/^https?:\/\//.test(src)) return 'remote'
  if (src.includes('/')) return 'path'
  return 'bundled'
}

const KOTLIN_CONTENT_SCALE: Record<string, string> = {
  cover: 'ContentScale.Crop',
  contain: 'ContentScale.Fit',
  fill: 'ContentScale.FillBounds',
  none: 'ContentScale.None',
}

/**
 * The `modifier = …` arg for a WebView-family host: the generic layout tail
 * (`padding`/`margin`, `data-testid` → `Modifier.testTag`, a11y props) every
 * primitive gets. `PyreonWebView` accepts `modifier` on the real runtime AND
 * the stub; a host that omitted it was unselectable by `onNodeWithTag` — the
 * same class the `<Toggle>` emitter had. Empty when nothing applies.
 */
function kotlinWebViewModifierArg(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  omit?: ReadonlySet<string>,
): string {
  const chain = withKotlinWebViewGrow(e, emitKotlinLayoutModifier(e, omit))
  return chain === '' ? '' : `, modifier = ${chain}`
}

/**
 * Prefix a WebView-family host's modifier chain with its `grow` sizing:
 * `Modifier.weight(1f)` as a DIRECT child of a Column / Row (the only place
 * the `ColumnScope` / `RowScope` extension compiles), `Modifier.fillMaxSize()`
 * anywhere else. Must run while the host element is being dispatched, since it
 * reads the layout scope. See webview-sizing.ts.
 */
function withKotlinWebViewGrow(e: Extract<ExprIR, { kind: 'jsx-element' }>, chain: string): string {
  const grow = lowerWebViewGrow(e.attrs, () => readStaticAttrKotlin(e, 'grow'), _kotlinLayout, e.tag)
  if (grow.warning !== undefined) _emitWarnings.push(grow.warning)
  if (grow.axis === undefined) return chain
  const head = grow.weighted ? 'Modifier.weight(1f)' : 'Modifier.fillMaxSize()'

  return chain === '' ? head : `${head}${chain.replace(/^Modifier/, '')}`
}

/**
 * `<WebView html="…" />` / `<WebView src="…" />` → `PyreonWebView(html = …)`
 * / `PyreonWebView(src = …)` (the Android WebView host in
 * @pyreon/native-runtime-kotlin). Mirror of `emitSwiftWebView`.
 */
function emitKotlinWebView(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  // Content arg — `html` or `src`, static (literal / module-const) or
  // dynamic (signal-derived → reloads reactively; accessor arrows unwrap).
  const content = kotlinWebViewContentArg(e)
  // Live-data bridge — `data={signal}` is JSON-encoded (PyreonJson.encode)
  // + PUSHED into the running page (window.__pyreonData) on load + on
  // every change WITHOUT reloading, so the chart updates in place.
  const dataExpr = dynamicWebViewAttrKotlin(e, 'data')
  const dataArg = dataExpr !== undefined ? `data = ${kotlinWebViewDataArg(dataExpr)}` : undefined
  // Reverse bridge — `onMessage={(m) => …}` receives the string the page
  // sends via `window.pyreonPostMessage(...)`.
  const onMsg = e.attrs.find((a) => a.kind === 'event' && a.name === 'message')
  const onMsgArg =
    onMsg?.kind === 'event' ? `onMessage = ${emitKotlinMessageHandler(onMsg.handler)}` : undefined
  if (content === undefined) {
    _emitWarnings.push(
      '<WebView>: needs an `html` or `src` attribute on native; emitting an empty PyreonWebView().',
    )

    return `PyreonWebView(${kotlinWebViewModifierArg(e).replace(/^, /, '')})`
  }
  const domStorage = lowerWebViewDomStorage(e, readStaticAttrKotlin, 'kotlin')
  if (domStorage.warning !== undefined) _emitWarnings.push(domStorage.warning)
  // Downloads — `onDownload={(d) => …}` receives the runtime's
  // `PyreonWebViewDownload`; `saveDownloads={false}` turns the built-in save off.
  const onDl = e.attrs.find((a) => a.kind === 'event' && a.name === 'download')
  const onDlArg =
    onDl?.kind === 'event'
      ? `onDownload = ${emitKotlinMessageHandler(onDl.handler, WEBVIEW_DOWNLOAD_PARAM_TYPE)}`
      : undefined
  const saveDownloads = lowerWebViewSaveDownloads(e, readStaticAttrKotlin, 'kotlin')
  if (saveDownloads.warning !== undefined) _emitWarnings.push(saveDownloads.warning)
  const args = [content, dataArg, onMsgArg].filter((a) => a !== undefined).join(', ')
  // Whether it grows decides the `backNavigation` default. The modifier arg
  // below reports the warning, so this read discards it.
  const grows =
    lowerWebViewGrow(e.attrs, () => readStaticAttrKotlin(e, 'grow'), _kotlinLayout, e.tag).axis !== undefined
  const modifierArg = kotlinWebViewModifierArg(e)
  // Load outcome + retry + back navigation (#4827, #4829).
  const onLoad = e.attrs.find((a) => a.kind === 'event' && a.name === 'load')
  const onError = e.attrs.find((a) => a.kind === 'event' && a.name === 'error')
  const onDlError = e.attrs.find((a) => a.kind === 'event' && a.name === 'downloaderror')
  const options: WebViewOptionEmit = {
    readStatic: readStaticAttrKotlin,
    dynamicAttr: dynamicWebViewAttrKotlin,
    emitExpr: (x) => emitKotlinExpr(x, 0),
    quote: kotlinStr,
    target: 'kotlin',
  }
  // `domStorage`, the download options and the rest ride after `modifier`
  // (their position in the runtime signature).
  const trailing = [
    domStorage.arg,
    onDlArg,
    saveDownloads.arg,
    onLoad?.kind === 'event' ? `onLoad = ${emitKotlinAction(onLoad.handler, 0)}` : undefined,
    onError?.kind === 'event'
      ? `onError = ${emitKotlinMessageHandler(onError.handler, webViewErrorParamType(onError.handler.kind === 'arrow' ? onError.handler.paramTypes?.[0] : undefined))}`
      : undefined,
    lowerWebViewReloadKey(e, options),
    lowerWebViewBackNavigation(e, options, grows),
    // A download the host could not save (#4957): last in the runtime signature.
    onDlError?.kind === 'event'
      ? `onDownloadError = ${emitKotlinMessageHandler(onDlError.handler, webViewDownloadErrorParamType(onDlError.handler.kind === 'arrow' ? onDlError.handler.paramTypes?.[0] : undefined))}`
      : undefined,
  ].filter((a) => a !== undefined)

  return `PyreonWebView(${args}${modifierArg}${trailing.map((a) => `, ${a}`).join('')})`
}

function emitKotlinMessageHandler(given: ExprIR, defaultParamType: TypeIR = { kind: 'string' }): string {
  const handler = calledHandler(given, [defaultParamType], kotlinHandlerScope(), 'pyreonMsg')
  // The page-posted payload is ALWAYS a string (the runtime bridge hands over `String(m)`), so
  // an unannotated parameter is a `String`. Without that the receiver of `m.slice(2)` /
  // `m.startsWith(…)` is unknown and the string lowerings never fire: Kotlin happened to
  // survive (`drop` exists on Collection and String), Swift emitted `m.slice(2)` verbatim —
  // an uncompilable line with zero warnings. Bound here, around the WHOLE handler, because the
  // block-body path emits through the generic action emitter, which seeds handler-local consts
  // but not the closure's own parameter.
  const messageParam = handler.kind === 'arrow' ? handler.params[0] : undefined
  const paramType: TypeIR =
    defaultParamType.kind === 'string'
      ? ((handler.kind === 'arrow' ? handler.paramTypes?.[0] : undefined) ?? defaultParamType)
      : defaultParamType

  return withKotlinLocals(messageParam !== undefined ? [[messageParam, paramType]] : [], () => {
    if (handler.kind === 'arrow') {
      // A BLOCK body parses to an empty `body` with its statements in `stmts`;
      // reading `body` alone emitted `{ _ -> }` and DROPPED the handler (mirror
      // of the Swift fix). The generic action emitter already binds the lambda
      // parameters and handles multi-statement / `async` bodies.
      if (handler.stmts !== undefined && handler.stmts.length > 0) {
        return emitKotlinAction(handler, 0)
      }
      if (handler.body.kind === 'literal' && handler.body.value === '') {
        return '{ _ -> }'
      }
      const param = handler.params.length > 0 ? kotlinIdent(handler.params[0]!) : '_'

      return `{ ${param} -> ${emitKotlinExpr(handler.body, 0)} }`
    }

    return emitKotlinAction(handler, 0)
  })
}

/**
 * The `data` value for `<WebView>` (Kotlin). Mirror of `swiftWebViewDataArg`.
 *
 * An object/array LITERAL here is JSON, not a model: the value goes straight to
 * `PyreonJson.encode`. Routing it through struct synthesis is a detour, and the
 * detour fails on exactly the payloads JSON exists to carry — an ECharts option
 * object has heterogeneous nesting and empty objects, so no struct exists for
 * it and the emit fell back to a tuple. In Kotlin a tuple is named arguments
 * with no constructor, and `encode` is `inline fun <reified T>`, so the build
 * died on `cannot infer type for type parameter 'T'`. That is why
 * `examples/native-viz` (now the `showcase-viz.tsx` compiler fixture), the charts webview example, did not build on Android.
 *
 * So build the JSON at COMPILE time and interpolate the runtime parts. Anything
 * else (an identifier, a signal read, a call) keeps the plain `encode(expr)`
 * form it always had.
 */
function kotlinWebViewDataArg(dataExpr: ExprIR): string {
  const parts = buildJsonLiteralParts(dataExpr)
  if (parts === null) return kotlinJson('encode', '`<WebView data>`', dataExpr, 0)
  const render = (pieces: JsonLiteralPart[]): string => {
    const body = pieces
      .map((p) => {
        if ('static' in p)
          return p.static.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')
        if ('dyn' in p) return `\${${kotlinJson('encode', '`<WebView data>`', p.dyn, 0)}}`
        const segments = p.array.map((segment) =>
          'spread' in segment
            ? `${kotlinJson('encode', '`<WebView data>`', segment.spread, 0)}.drop(1).dropLast(1)`
            : render(segment.parts),
        )

        return `\${"[" + listOf(${segments.join(', ')}).filter { it.isNotEmpty() }.joinToString(",") + "]"}`
      })
      .join('')

    return `"${body}"`
  }

  return render(parts)
}

/** The `html` / `src` constructor arg for `<WebView>` (Kotlin). Mirror of
 * `swiftWebViewContentArg`. `html` wins over `src`; undefined when neither. */
function kotlinWebViewContentArg(e: Extract<ExprIR, { kind: 'jsx-element' }>): string | undefined {
  const html = readStaticAttrKotlin(e, 'html')
  if (typeof html === 'string') return `html = ${kotlinStr(html)}`
  const dynHtml = dynamicWebViewAttrKotlin(e, 'html')
  if (dynHtml !== undefined) return `html = ${emitKotlinExpr(dynHtml, 0)}`
  const src = readStaticAttrKotlin(e, 'src')
  if (typeof src === 'string') return `src = ${kotlinStr(src)}`
  const dynSrc = dynamicWebViewAttrKotlin(e, 'src')
  if (dynSrc !== undefined) return `src = ${emitKotlinExpr(dynSrc, 0)}`

  return undefined
}

/** Mirror of emit-swift's `dynamicWebViewAttr` — see there. */
function dynamicWebViewAttrKotlin(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
): ExprIR | undefined {
  for (const a of e.attrs) {
    if (a.kind === 'attr' && a.name === name) {
      const v = a.value
      return accessorBody(v, _emitWarnings)
    }
  }

  return undefined
}

/**
 * A `<Image width|height>` dimension — RAW pixels, not a compile-time token.
 * Static number → `N.dp`; any DYNAMIC value (a ternary of literals OR a runtime
 * signal/expr) → the runtime `(<expr>).dp` (Compose's `.dp` extension applies
 * to Int/Double). Pre-fix static-only → a dynamic dim was SILENTLY dropped. A
 * string literal (web-only) is skipped.
 */
function kotlinImageDim(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
): string | undefined {
  const stat = readStaticAttrKotlin(e, name)
  if (typeof stat === 'number') return `${stat}.dp`
  const attr = e.attrs.find((a) => a.kind === 'attr' && a.name === name)
  if (attr !== undefined && attr.kind === 'attr' && attr.value.kind !== 'literal') {
    // `.toDouble()`: Compose has `Int.dp`/`Double.dp` but no `Long.dp`, and a
    // TS integer is a Long (see KOTLIN_INT). Identity on a Double.
    return `(${emitKotlinExpr(attr.value, 0)}).toDouble().dp`
  }

  return undefined
}

/**
 * Emit `<Video src autoPlay? loop? muted? onStatusChange?>` as the runtime
 * `PyreonVideoPlayer(url = …)` (Media3 ExoPlayer in an AndroidView). The
 * `onStatusChange` handler reuses the WebView message-handler closure shape;
 * the status vocabulary (`waiting`/`playing`/`paused`) mirrors the web
 * `<video>` events and the Swift `timeControlStatus` observation. Modifier
 * threads through the generic layout tail (the `<Link>`/`<Toggle>` lesson —
 * an early return drops `data-testid` and the element becomes unassertable).
 */
/**
 * Emit `<Audio …>` as `PyreonAudioPlayer(url = …)`. Mirror of
 * emitKotlinVideo minus the size modifiers: audio has no view, so there is
 * nothing to lay out.
 */
function emitKotlinAudio(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttrKotlin(e, 'src')
  if (typeof src !== 'string') return emitKotlinGeneric(e, indent)
  const args = [`url = ${kotlinStr(src)}`]
  if (readStaticAttrKotlin(e, 'autoPlay') === true) args.push('autoPlay = true')
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'autoPlay',
      readStaticAttrKotlin(e, 'autoPlay') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'autoPlay'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'loop',
      readStaticAttrKotlin(e, 'loop') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'loop'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'muted',
      readStaticAttrKotlin(e, 'muted') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'muted'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'volume',
      readStaticAttrKotlin(e, 'volume') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'volume'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  if (readStaticAttrKotlin(e, 'loop') === true) args.push('loop = true')
  if (readStaticAttrKotlin(e, 'muted') === true) args.push('muted = true')
  const volume = readStaticAttrKotlin(e, 'volume')
  if (typeof volume === 'number') {
    // Clamped at emit time as well as in the runtime — see the Swift twin.
    args.push(`volume = ${Math.min(1, Math.max(0, volume))}`)
  }
  args.push('engine = Media3AudioEngine(LocalContext.current)')
  const statusAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'statuschange',
  )
  if (statusAttr !== undefined) {
    args.push(`onStatusChange = ${emitKotlinMessageHandler(statusAttr.handler)}`)
  }
  // Carries the modifier, exactly as its sibling <Video> does — see the Swift
  // twin for why this was missing.
  const audioMod = emitKotlinLayoutModifier(e)
  if (audioMod !== '') args.push(`modifier = ${audioMod}`)

  return `PyreonAudioPlayer(${args.join(', ')})`
}

function emitKotlinVideo(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttrKotlin(e, 'src')
  if (typeof src !== 'string') return emitKotlinGeneric(e, indent)
  const args = [`url = ${kotlinStr(src)}`]
  if (readStaticAttrKotlin(e, 'autoPlay') === true) args.push('autoPlay = true')
  if (readStaticAttrKotlin(e, 'loop') === true) args.push('loop = true')
  if (readStaticAttrKotlin(e, 'muted') === true) args.push('muted = true')
  // Emitted when explicitly FALSE — see the Swift twin. `controls` defaults to
  // true, unlike every other boolean here, and had no runtime parameter to
  // land on until now (`useController` was hardcoded).
  if (readStaticAttrKotlin(e, 'controls') === false) args.push('controls = false')
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'autoPlay',
      readStaticAttrKotlin(e, 'autoPlay') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'autoPlay'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'loop',
      readStaticAttrKotlin(e, 'loop') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'loop'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'muted',
      readStaticAttrKotlin(e, 'muted') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'muted'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'controls',
      readStaticAttrKotlin(e, 'controls') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'controls'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  const statusAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'statuschange',
  )
  if (statusAttr !== undefined) {
    args.push(`onStatusChange = ${emitKotlinMessageHandler(statusAttr.handler)}`)
  }
  const layoutMod = emitKotlinLayoutModifier(e)
  const modParts: string[] = []
  const width = kotlinImageDim(e, 'width')
  if (width !== undefined) modParts.push(`.width(${width})`)
  const height = kotlinImageDim(e, 'height')
  if (height !== undefined) modParts.push(`.height(${height})`)
  const modifier =
    layoutMod !== ''
      ? `${layoutMod}${modParts.join('')}`
      : modParts.length > 0
        ? `Modifier${modParts.join('')}`
        : ''
  if (modifier !== '') args.push(`modifier = ${modifier}`)

  return `PyreonVideoPlayer(${args.join(', ')})`
}

function emitKotlinImage(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttrKotlin(e, 'src')
  const srcAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'src')
  if (typeof src === 'string' && imageSrcKindKotlin(src) === 'path') {
    _emitWarnings.push(
      `<Image src=${kotlinStr(src)}>: path-style src is web-only — use a bare asset name (bundled via the assets pipeline) or a full http(s) URL on native.`,
    )
  }
  const alt = readStaticAttrKotlin(e, 'alt')
  const fit = readStaticAttrKotlin(e, 'fit')
  {
    const w = structuralPropDynamicWarning(
      'Image',
      'fit',
      typeof fit === 'string',
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'fit'),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }
  // Layout modifier FIRST in the chain so data-testid threads (the
  // Text/Heading lesson — its absence is device-invisible until a tag
  // query fails), then explicit sizes.
  const layoutMod = emitKotlinLayoutModifier(e)
  const modParts: string[] = []
  const width = kotlinImageDim(e, 'width')
  if (width !== undefined) modParts.push(`.width(${width})`)
  const height = kotlinImageDim(e, 'height')
  if (height !== undefined) modParts.push(`.height(${height})`)
  const modifier =
    layoutMod !== ''
      ? `${layoutMod}${modParts.join('')}`
      : modParts.length > 0
        ? `Modifier${modParts.join('')}`
        : ''
  if (typeof src === 'string' && imageSrcKindKotlin(src) === 'bundled') {
    // `pyreonDrawable(name)` (runtime helper) resolves the drawable id
    // by NAME via the app context — no `R.drawable` reference, so the
    // emitted file doesn't depend on the host's namespace and the
    // kotlinc validate stubs stay fixture-agnostic.
    const args = [
      `painter = painterResource(pyreonDrawable(${kotlinStr(bundledAssetNameKotlin(src))}))`,
      `contentDescription = ${kotlinStr(typeof alt === 'string' ? alt : '')}`,
      `contentScale = ${KOTLIN_CONTENT_SCALE[typeof fit === 'string' ? fit : 'cover'] ?? 'ContentScale.Crop'}`,
    ]
    if (modifier !== '') args.push(`modifier = ${modifier}`)
    return `Image(${args.join(', ')})`
  }
  // Network image — a static URL OR a dynamic src expression (signal / prop /
  // member). The dynamic case previously fell through to a generic,
  // non-rendering emit, so a data-driven remote image (a feed item / avatar
  // URL held in state) did NOT display; it now lowers to a Coil
  // `AsyncImage(model = <expr>)` just like a static URL.
  let model: string
  if (typeof src === 'string') {
    model = kotlinStr(src)
  } else if (
    srcAttr !== undefined &&
    srcAttr.kind === 'attr' &&
    srcAttr.value.kind !== 'identifier'
  ) {
    // Genuine runtime read (signal call / member / index) — see the Swift
    // twin. A bare `identifier` is excluded: it's the unresolvable
    // const-ref case that falls through to the generic emit.
    model = emitKotlinSignalRead(srcAttr.value)
  } else {
    return emitKotlinGeneric(e, indent)
  }
  const args = [
    `model = ${model}`,
    `contentDescription = ${kotlinStr(typeof alt === 'string' ? alt : '')}`,
  ]
  // An ABSENT `fit` is `cover`, not Compose's default.
  //
  // `ImageProps` documents "Default `cover`", the web arm reads
  // `props.fit ?? 'cover'`, and the bundled Kotlin branch already defaults to
  // Crop. Only this branch left it off — so `AsyncImage` fell back to
  // `ContentScale.Fit` and an image that FILLS its box on web and iOS
  // LETTERBOXED on Android. Visible, silent, and from one source.
  //
  // The Swift twin had the mirror-image version of this bug, fixed earlier in
  // the same pass; leaving the sibling would be the same one-call-site fix that
  // let it survive here.
  const scale = typeof fit === 'string' ? KOTLIN_CONTENT_SCALE[fit] : KOTLIN_CONTENT_SCALE['cover']
  if (scale !== undefined) args.push(`contentScale = ${scale}`)
  if (modifier !== '') args.push(`modifier = ${modifier}`)

  return `AsyncImage(${args.join(', ')})`
}

/** Asset-catalog name: basename sans extension (mirror of emit-swift). */
function bundledAssetNameKotlin(src: string): string {
  return src.replace(/\.[A-Za-z0-9]+$/, '')
}

/**
 * Map a canonical 1-D `align` to a Compose `Box` 2-D `contentAlignment`.
 * Mirrors the Swift `ZStack(alignment:)` mapping — the web `<Layer>`
 * maps `align` to grid `place-items` (both axes), so start → top-start,
 * center → center, end → bottom-end; `stretch` → center (no Box analog).
 */
const BOX_ALIGNMENT: Record<string, string> = {
  start: 'Alignment.TopStart',
  center: 'Alignment.Center',
  end: 'Alignment.BottomEnd',
  stretch: 'Alignment.Center',
}

/**
 * Emit `<Layer>` as Compose `Box` — children stack on the z-axis
 * (overlay), matching the web contract + the Swift `ZStack` emit.
 * `align` → `contentAlignment`; padding/background/radius/data-testid
 * via `emitKotlinLayoutModifier`.
 */
function emitKotlinLayer(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const initArgs: string[] = []
  const align = kotlinStylingValue(
    e,
    'align',
    (v) => BOX_ALIGNMENT[String(v)] ?? 'Alignment.Center',
  )
  if (align !== undefined) {
    initArgs.push(`contentAlignment = ${align}`)
  }
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier !== '') initArgs.push(`modifier = ${modifier}`)
  const initSignature = initArgs.length > 0 ? `(${initArgs.join(', ')})` : ''
  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `Box${initSignature} {}`
  }
  const contentLines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')

  return `Box${initSignature} {\n${contentLines}\n${' '.repeat(indent)}}`
}

/**
 * Emit `<Scroll>` as a Compose `Column`/`Row` with a scroll modifier.
 * `axis="horizontal"` → `Row(Modifier.horizontalScroll(rememberScrollState()))`;
 * vertical (default) → `Column(Modifier.verticalScroll(rememberScrollState()))`.
 * The scroll modifier leads the chain; padding/background/radius from
 * `emitKotlinLayoutModifier` append after it (its `Modifier` prefix is
 * stripped so the chain stays single-rooted).
 */
/**
 * Does this child lower to a Compose LAZY list (i.e. its own vertical
 * scroller)? Today that is `<For>` → `LazyColumn`.
 *
 * Used by `emitKotlinScroll` to avoid nesting a lazy list inside a
 * `Column(Modifier.verticalScroll())`, which Compose rejects at MEASURE time
 * rather than at compile time — see the note at the call site.
 */
function isKotlinLazyListChild(e: ExprIR): boolean {
  return e.kind === 'jsx-element' && e.tag === 'For'
}

/**
 * Compose's scrollable-container rule, the one rule both the emit and the per-component summary apply: a scrollable
 * (a `LazyColumn`, a `Column(Modifier.verticalScroll())`, a `Row(Modifier.horizontalScroll())`) must be measured with
 * a BOUNDED maximum along its own axis, or `checkScrollableContainerConstraints` throws an IllegalStateException at
 * MEASURE time ("measured with an infinity maximum height"). Compile-only validation cannot see it (#3294, #4970).
 *
 * Two things make a maximum infinite: the content of a kept `<Scroll>` along its axis, and each row of a lazy `<For>`
 * (a `LazyColumn` item) vertically. One thing makes it finite again on the way down: an element whose emitted size
 * modifier caps that axis (`styleBoundedAxes`: `height` / `maxHeight`, `width` / `maxWidth`). An element across the
 * other axis passes the constraint through unchanged, so only the NEAREST frame of the same axis decides.
 */
type ScrollAxis = 'vertical' | 'horizontal'
/** What a nested scrollable is, for the advice: a lazy list (`<For>`) or a scroll container (`<Scroll>`). */
type InnerScroller = 'list' | 'scroll'
/** Per axis, the scrollers a component or view helper renders with no bound of that axis inside it. */
type ExposedScrollers = ReadonlyMap<ScrollAxis, InnerScroller>

/** What an element is to the rule. */
type ScrollRole =
  /**
   * A scrollable of `axis`: it needs a bounded maximum along it, and lays its own content out unbounded along it —
   * unless its own size caps its content again (`contentBounds`, a kept `<Scroll>`'s `style` size: see `scrollRole`).
   */
  | { kind: 'scroller'; axis: ScrollAxis; frame: 'scroll' | 'for'; inner: InnerScroller; contentBounds: readonly ScrollAxis[] }
  /** An app component (same-file, or a compiled sibling's) whose view holds scrollers that nothing inside it bounds. */
  | { kind: 'renders'; exposed: ExposedScrollers }
  /** A layout primitive with a definite maximum size along `axes`. */
  | { kind: 'bound'; axes: readonly ScrollAxis[] }
  | { kind: 'none' }

const NO_SCROLL_ROLE: ScrollRole = { kind: 'none' }

/**
 * The scrollers being emitted around the current position, innermost last. Per file; each frame is removed when the
 * element that opened it has been emitted.
 */
let _scrollFrames: { axis: ScrollAxis; kind: FrameKind; warned: boolean; via?: string }[] = []
/** App components and view helpers whose view renders scrollers nothing inside it bounds (transitively). */
let _scrollRenderers: ReadonlyMap<string, ExposedScrollers> = new Map()
/** Per app component, per slot (`children`, a named slot, a render prop), the frames it puts around that slot. */
let _slotScrollFrames: ReadonlyMap<string, ReadonlyMap<string, SlotFrames>> = new Map()

/**
 * What a frame does to the maximum along its axis: unbounded by a scroller (`scroll`, `for`), capped (`bounded`), or
 * decided by a component this file cannot see (`unknown`: a package or plugin component, whose own frames around
 * the content it is given are not known here). `unknown` never warns: it is not evidence of an unbounded maximum,
 * and such content was never judged before #4970 either.
 */
type FrameKind = 'scroll' | 'for' | 'bounded' | 'unknown'

/** Whether a frame of `kind` lays its content out unbounded along its axis. */
function isScrollerFrame(kind: FrameKind | undefined): kind is 'scroll' | 'for' {
  return kind === 'scroll' || kind === 'for'
}

/**
 * Per axis, the nearest frame a component puts around one of its slots. The slot's content is emitted at the CALL
 * site (`Clamp(children = { … })`), outside the component's own frames, so the call site opens these around it. An
 * axis left out has no frame there: the call site's own frames decide it.
 */
type SlotFrames = ReadonlyMap<ScrollAxis, FrameKind>

/** A `<Scroll>` whose only child is a lazy `<For>` emits no scroll modifier: the `LazyColumn` IS the scroller. */
function scrollUnwrapsToLazyList(e: Extract<ExprIR, { kind: 'jsx-element' }>): boolean {
  return (
    readStaticAttrKotlin(e, 'axis') !== 'horizontal' &&
    e.children.length === 1 &&
    e.children[0]!.kind === 'expr' &&
    isKotlinLazyListChild(e.children[0]!.expr)
  )
}

function scrollRole(e: Extract<ExprIR, { kind: 'jsx-element' }>, renderers: ReadonlyMap<string, ExposedScrollers>): ScrollRole {
  if (isAppComponentKotlin(e)) {
    const exposed = renderers.get(e.tag)
    return exposed === undefined ? NO_SCROLL_ROLE : { kind: 'renders', exposed }
  }
  if (e.tag === 'For') {
    // An EAGER <For> (`pyreonEager`, elements' `<List>`) lays its rows out in the enclosing container: no LazyColumn.
    if (e.attrs.some((a) => a.kind === 'attr' && a.name === FOR_EAGER_ATTR)) return NO_SCROLL_ROLE
    return { kind: 'scroller', axis: 'vertical', frame: 'for', inner: 'list', contentBounds: [] }
  }
  if (e.tag === 'Scroll' && !scrollUnwrapsToLazyList(e)) {
    // The scroll modifier LEADS the chain (`Modifier.verticalScroll(…).height(300.dp)`), and a modifier earlier in a
    // Compose chain wraps the ones after it. So the <Scroll>'s own size does NOT bound the <Scroll>: the scroll node
    // runs `checkScrollableContainerConstraints` on the constraints arriving from OUTSIDE, before the size node sees
    // them (an outer scroller still makes it throw). It DOES bound the content: the scroll node measures what it
    // wraps with an infinite max height (`constraints.copy(maxHeight = Constraints.Infinity)`), the `height` node
    // inside it then fixes the height (`SizeNode` with `enforceIncoming` constrains 300..300 into 0..∞, giving
    // 300..300), and the Column lays its children out within that. A `<For>` among them gets a finite maximum.
    const axis = readStaticAttrKotlin(e, 'axis') === 'horizontal' ? 'horizontal' : 'vertical'
    const style = e.attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style')
    return { kind: 'scroller', axis, frame: 'scroll', inner: 'scroll', contentBounds: style === undefined ? [] : styleBoundedAxes(style.value) }
  }
  // A `<Modal open>` is a Compose `Dialog`: its content is measured in a window of its own, bounded by the screen.
  if (e.tag === 'Modal' && e.attrs.some((a) => a.kind === 'attr' && a.name === 'open')) {
    return { kind: 'bound', axes: ['vertical', 'horizontal'] }
  }
  // Every other canonical primitive (an unwrapped `<Scroll>` included) writes its `style` size onto its own container.
  if (!CANONICAL_PRIMITIVES.has(e.tag)) return NO_SCROLL_ROLE
  const style = e.attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style')
  const axes = style === undefined ? [] : styleBoundedAxes(style.value)

  return axes.length === 0 ? NO_SCROLL_ROLE : { kind: 'bound', axes }
}

/** Apply the rule to `e` where it is emitted: check it against the frames around it, and open its own around `run`. */
function withScrollRole<T>(e: Extract<ExprIR, { kind: 'jsx-element' }>, run: () => T): T {
  const role = scrollRole(e, _scrollRenderers)
  if (role.kind === 'scroller') {
    nestedScrollHazard(role.axis, role.inner, role.inner === 'list' ? 'A <For> (a LazyColumn)' : `A ${role.axis} <Scroll>`)
    const content = role.contentBounds.reduce<() => T>((next, axis) => () => withScrollFrame(axis, 'bounded', next), run)
    return withScrollFrame(role.axis, role.frame, content)
  }
  if (role.kind === 'renders') {
    renderedScrollHazards(role.exposed, `<${e.tag}>, a component that renders`)
    return run()
  }
  // A bound only matters inside a scroller.
  if (role.kind === 'bound' && _scrollFrames.length > 0) {
    return role.axes.reduce<() => T>((next, axis) => () => withScrollFrame(axis, 'bounded', next), run)()
  }

  return run()
}

/** A call to (or reference rendered as) the view helper `name`: its exposed scrollers, checked where it is emitted. */
function viewHelperScrollHazards(name: string): void {
  if (!_viewHelpersKotlin.has(name) || _kotlinExprInferCtx.locals.has(name)) return
  const exposed = _scrollRenderers.get(name)
  if (exposed !== undefined) renderedScrollHazards(exposed, `${name}(…), a view helper that renders`)
}

/** The call site of a component or view helper that renders `exposed`, checked as if they were written there. */
function renderedScrollHazards(exposed: ExposedScrollers, what: string): void {
  for (const [axis, inner] of exposed) {
    nestedScrollHazard(axis, inner, `${what} ${inner === 'list' ? 'a <For>' : `a ${axis} <Scroll>`},`)
  }
}

/**
 * Emit the content a call site passes into `slot` of the app component `tag` inside the frames that component
 * puts around that slot — so `<For>{() => <Clamp><For/></Clamp>}</For>`, with `Clamp` capping its children's height,
 * is judged bounded, and a list passed into a component's own kept `<Scroll>` is named.
 */
function withSlotScrollFrames<T>(e: JsxElementIR, slot: string, run: () => T): T {
  const { tag } = e
  if (isUnseenComponent(e)) return withUnseenComponentFrames(run)
  const frames = _slotScrollFrames.get(tag)?.get(slot)
  if (frames === undefined || frames.size === 0) return run()
  const via = `<${tag}> puts around its ${slot === 'children' ? 'children' : `\`${slot}\``}`

  return [...frames].reduce<() => T>((next, [axis, kind]) => () => withScrollFrame(axis, kind, next, via), run)()
}

/**
 * A component this file cannot see: one from a package or a module the build does not compile, or one a plugin lowers
 * (a component a compiled sibling declares is an app component: its IR reaches this file through the module index).
 * Its frames around the content it is given are unknown, so that content is judged as before #4970: not at all.
 */
function isUnseenComponent(e: JsxElementIR): boolean {
  const { tag } = e

  return /^[A-Z]/.test(tag) && !isAppComponentKotlin(e) && !isCanonicalPrimitive(tag) && !TRANSPARENT_BUILTIN_TAGS.has(tag)
}

/**
 * Built-in tags with an emitter of their own that render their children in place, so the frames around them reach
 * their children unchanged (`<For>` is a scroller, classified by `scrollRole`). Any other tag that is neither a
 * same-file component nor a canonical primitive is an unseen component.
 */
const TRANSPARENT_BUILTIN_TAGS: ReadonlySet<string> = new Set([
  'For', 'Show', 'Suspense', 'ErrorBoundary', 'KeepAlive', 'Transition', 'TransitionGroup', 'ColorModeProvider', 'NativeAndroid',
])

/** Run `run` (content passed into an unseen component) inside `unknown` frames on both axes: unknown ≠ unbounded. */
function withUnseenComponentFrames<T>(run: () => T): T {
  return withScrollFrame('vertical', 'unknown', () => withScrollFrame('horizontal', 'unknown', run))
}

function withScrollFrame<T>(axis: ScrollAxis, kind: FrameKind, run: () => T, via?: string): T {
  const frame = via === undefined ? { axis, kind, warned: false } : { axis, kind, warned: false, via }
  _scrollFrames.push(frame)
  try {
    return run()
  } finally {
    // By identity (leak class A): a frame is removed as itself, whatever order an emit unwinds in.
    _scrollFrames.splice(_scrollFrames.lastIndexOf(frame), 1)
  }
}

/** Name `what`, a scrollable of `axis`, when the nearest frame of that axis leaves it unbounded — once per frame. */
function nestedScrollHazard(axis: ScrollAxis, inner: InnerScroller, what: string): void {
  const frame = _scrollFrames.findLast((f) => f.axis === axis)
  if (frame === undefined || frame.warned || !isScrollerFrame(frame.kind)) return
  frame.warned = true
  _emitWarnings.push(nestedScrollWarning(axis, inner, frame.kind, what, frame.via))
}

/** The warning, with the fix that fits the shape. `via`: the component whose frame around a slot it is. */
function nestedScrollWarning(axis: ScrollAxis, inner: InnerScroller, outer: 'scroll' | 'for', what: string, via?: string): string {
  const size = axis === 'vertical' ? 'height' : 'width'
  const bound = `style={{ ${size}: 240 }} or ${axis === 'vertical' ? 'maxHeight' : 'maxWidth'} on a <Stack> around it`
  const shape =
    outer === 'for'
      ? 'a <For> row (a LazyColumn item)'
      : axis === 'vertical'
        ? 'a <Scroll> that keeps its Column(Modifier.verticalScroll())'
        : 'a horizontal <Scroll> (Row(Modifier.horizontalScroll()))'
  const where = via === undefined ? shape : `${shape}, the one ${via}`
  const fix =
    outer === 'for'
      ? inner === 'list'
        ? `Give the inner list a fixed height (${bound}), or lay its rows out in the row without a lazy list (<List> from @pyreon/elements).`
        : `Give the inner <Scroll> a fixed height (${bound}), or drop it: the outer list already scrolls.`
      : inner === 'list'
        ? `Give the list its own <Scroll>: one whose ONLY child is the <For> is the LazyColumn alone, so render the other children as siblings above it; or give the list a fixed height (${bound}).`
        : `Give the inner <Scroll> a fixed ${size} (${bound}), or drop one of the two scrollers.`

  return `${what} is rendered inside ${where}, so on Android it is measured with an infinity maximum ${size} and throws an IllegalStateException at MEASURE time, the moment it renders. ${fix}`
}

/**
 * Per app component (same-file, or one a compiled sibling declares) and view helper (module-level, or a component's own local view function), the scrollers its
 * view renders that nothing inside it bounds, by axis — `scrollRole` walked over the IR with the frames simulated, to
 * a fixed point so a component rendering a component that renders a list counts. A scroller with a frame of its own
 * axis above it inside the same view is decided there (warned or bounded) by the emit, so it is not exposed. Content
 * passed into an app component's slot is walked inside the frames that component puts around the slot
 * (`collectSlotScrollFrames`, computed first), exactly as the emit opens them.
 */
function collectScrollRenderers(
  components: readonly ComponentIR[],
  helpers: ReadonlyMap<string, unknown>,
  slotFrames: ReadonlyMap<string, ReadonlyMap<string, SlotFrames>>,
): Map<string, ExposedScrollers> {
  // Helpers and local view functions first, then components callee first (`calleeFirst`): one pass settles what an
  // acyclic file renders, where caller-first source order grew one link per pass.
  const bodies = new Map<string, unknown>(helpers)
  for (const c of components) {
    for (const d of c.decls) if (d.kind === 'function' && !bodies.has(d.name)) bodies.set(d.name, d.body)
  }
  for (const c of calleeFirst(components)) bodies.set(c.name, [c.returnExpr, c.decls.filter((d) => d.kind === 'value')])
  const out = new Map<string, ExposedScrollers>()
  let grew = true
  while (grew) {
    grew = false
    for (const [name, body] of bodies) {
      const exposed = new Map<ScrollAxis, InnerScroller>()
      walkScrollFrames(body, new Map(), { renderers: out, slotFrames, exposed })
      if (exposed.size <= (out.get(name)?.size ?? 0)) continue
      out.set(name, exposed)
      grew = true
    }
  }

  return out
}

/**
 * Per app component, per slot prop (`children`, a named view slot, a render prop), the frames its view puts
 * around every place it renders that slot, merged (`mergeSlotFrames`). A component's own local view functions are
 * followed, and a slot forwarded into another component's slot takes that component's frames too, to a fixed point
 * (bounded: a summary that has not settled after one round per component is left as it stands).
 */
function collectSlotScrollFrames(components: readonly ComponentIR[]): Map<string, ReadonlyMap<string, SlotFrames>> {
  let out = new Map<string, ReadonlyMap<string, SlotFrames>>()
  const key = (m: ReadonlyMap<string, ReadonlyMap<string, SlotFrames>>): string =>
    // A settle check, never emitted source (so not JSON.stringify, which the quoting gate reserves for emit).
    [...m].map(([c, s]) => `${c}{${[...s].map(([n, f]) => `${n}[${[...f].map(([axis, kind]) => `${axis}:${kind}`).join(',')}]`).join(';')}}`).join('|')
  // Callee first, so a round reads the frames of every component it renders as already computed this round: a
  // wrapper chain declared caller-first settled one link per round (N rounds × N components) otherwise.
  const ordered = calleeFirst(components)
  for (let round = 0; round <= components.length; round++) {
    const next = new Map<string, ReadonlyMap<string, SlotFrames>>()
    for (const c of ordered) {
      const names = new Set((_componentSlotsMapKotlin.get(c.name) ?? []).map((sl) => sl.name))
      if (names.size === 0) continue
      const local = new Map<string, unknown>()
      for (const d of c.decls) if (d.kind === 'function') local.set(d.name, d.body)
      const slots = new Map<string, SlotFrames>()
      const slotUse = { names, propsParamName: c.propsParamName, local, followed: new Set<string>(), walked: new Set<string>(), slots }
      // `next` already holds this round's frames of every component rendered by `c` (callee first); `out` the rest.
      walkScrollFrames([c.returnExpr, c.decls.filter((d) => d.kind === 'value')], new Map(), {
        renderers: new Map(),
        slotFrames: { get: (tag) => next.get(tag) ?? out.get(tag) },
        slotUse,
      })
      if (slots.size > 0) next.set(c.name, slots)
    }
    const settled = key(next) === key(out)
    out = next
    if (settled) break
  }

  return out
}

/**
 * `components` in depth-first post-order over "renders" (a JSX element naming another same-file component): each one
 * after the components it renders, so one pass over the order settles an acyclic file. A cycle keeps source order
 * inside it (the fixed-point rounds settle it).
 */
function calleeFirst(components: readonly ComponentIR[]): ComponentIR[] {
  const byName = new Map(components.map((c) => [c.name, c]))
  const out: ComponentIR[] = []
  const seen = new Set<string>()
  const renders = (node: unknown, into: Set<string>): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) renders(n, into)
      return
    }
    const n = node as ExprIR
    if (n.kind === 'jsx-element' && byName.has(n.tag)) into.add(n.tag)
    for (const v of Object.values(node)) renders(v, into)
  }
  const visit = (c: ComponentIR): void => {
    if (seen.has(c.name)) return
    seen.add(c.name)
    const callees = new Set<string>()
    renders([c.returnExpr, c.decls], callees)
    for (const name of callees) visit(byName.get(name)!)
    out.push(c)
  }
  for (const c of components) visit(c)

  return out
}

/**
 * Two places a slot is rendered, as one: a scroller frame (`scroll`, `for`) in either is a hazard whatever the call
 * site has; an axis with no frame in either passes the call site's through; it is `bounded` only when both bound it.
 */
function mergeSlotFrames(a: SlotFrames, b: SlotFrames): SlotFrames {
  const out = new Map<ScrollAxis, FrameKind>()
  for (const axis of ['vertical', 'horizontal'] as const) {
    const x = a.get(axis)
    const y = b.get(axis)
    if (isScrollerFrame(x)) out.set(axis, x)
    else if (isScrollerFrame(y)) out.set(axis, y)
    else if (x !== undefined && y !== undefined) out.set(axis, x === 'bounded' && y === 'bounded' ? 'bounded' : 'unknown')
  }

  return out
}

interface ScrollWalk {
  renderers: ReadonlyMap<string, ExposedScrollers>
  slotFrames: { get(tag: string): ReadonlyMap<string, SlotFrames> | undefined }
  /** Record each scroller with no frame of its axis between it and the view's root. */
  exposed?: Map<ScrollAxis, InnerScroller>
  /** Record the frames around each read of the walked component's own slots. */
  slotUse?: {
    names: ReadonlySet<string>
    propsParamName: string | undefined
    local: ReadonlyMap<string, unknown>
    followed: Set<string>
    /**
     * `name|frames` of every local view function already walked inside those frames in THIS walk: walking it again
     * records nothing new (slot reads merge, exposures are a set), and a chain of functions each calling the next
     * twice was walked 2^depth times without it. Lives on the walk, so it ends with the compile.
     */
    walked: Set<string>
    slots: Map<string, SlotFrames>
  }
}

/** `frames` with the nearest frame of each of `axes` replaced by `kind`. */
function framesWith(frames: SlotFrames, axes: readonly ScrollAxis[], kind: FrameKind): SlotFrames {
  const out = new Map(frames)
  for (const axis of axes) out.set(axis, kind)
  return out
}

/** Walk `node` with `frames` (per axis, the nearest frame above it inside this view) as the emit would see them. */
function walkScrollFrames(node: unknown, frames: SlotFrames, w: ScrollWalk): void {
  if (node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const n of node) walkScrollFrames(n, frames, w)
    return
  }
  const n = node as ExprIR
  if (recordSlotUse(n, frames, w)) return
  let inside = frames
  if (n.kind === 'jsx-element') {
    inside = elementScrollFrames(n, frames, w)
    if (isAppComponentKotlin(n)) {
      walkComponentSlots(n, inside, w)
      return
    }
    // The content of a component this file cannot see sits in frames it cannot see either (`isUnseenComponent`).
    if (isUnseenComponent(n)) inside = framesWith(inside, ['vertical', 'horizontal'], 'unknown')
  } else if (n.kind === 'call' && n.callee.kind === 'identifier') walkScrollCall(n.callee.name, inside, w)
  for (const v of Object.values(node)) walkScrollFrames(v, inside, w)
}

/** Record in `w.exposed` each of `exposed` with no frame of its axis around it. */
function exposeScrollers(exposed: ExposedScrollers, frames: SlotFrames, w: ScrollWalk): void {
  if (w.exposed === undefined) return
  for (const [axis, inner] of exposed) if (!frames.has(axis) && !w.exposed.has(axis)) w.exposed.set(axis, inner)
}

/** A read of the walked component's own slot: record the frames around it (merged with its other reads). */
function recordSlotUse(n: ExprIR, frames: SlotFrames, w: ScrollWalk): boolean {
  const use = w.slotUse
  if (use === undefined || (n.kind !== 'identifier' && n.kind !== 'member')) return false
  const name = propRefName(n, use.propsParamName)
  if (name === null || !use.names.has(name)) return false
  const seen = use.slots.get(name)
  use.slots.set(name, seen === undefined ? frames : mergeSlotFrames(seen, frames))

  return true
}

/** The frames inside element `n`, exposing it (or what it renders) when it is a scroller nothing above it frames. */
function elementScrollFrames(n: Extract<ExprIR, { kind: 'jsx-element' }>, frames: SlotFrames, w: ScrollWalk): SlotFrames {
  const role = scrollRole(n, w.renderers)
  if (role.kind === 'scroller') {
    exposeScrollers(new Map([[role.axis, role.inner]]), frames, w)
    return framesWith(framesWith(frames, [role.axis], role.frame), role.contentBounds, 'bounded')
  }
  if (role.kind === 'renders') exposeScrollers(role.exposed, frames, w)

  return role.kind === 'bound' ? framesWith(frames, role.axes, 'bounded') : frames
}

/** The content passed into a component's slots is emitted at the call site, inside the frames it puts around them. */
function walkComponentSlots(n: Extract<ExprIR, { kind: 'jsx-element' }>, inside: SlotFrames, w: ScrollWalk): void {
  const into = (slot: string): SlotFrames => {
    const f = w.slotFrames.get(n.tag)?.get(slot)
    return f === undefined ? inside : new Map([...inside, ...f])
  }
  for (const a of n.attrs) walkScrollFrames(a, a.kind === 'attr' ? into(a.name) : inside, w)
  walkScrollFrames(n.children, into('children'), w)
}

/** A call: a view helper exposes what it renders; a component's own local view function renders its slots here. */
function walkScrollCall(name: string, inside: SlotFrames, w: ScrollWalk): void {
  const exposed = w.renderers.get(name)
  if (exposed !== undefined) exposeScrollers(exposed, inside, w)
  const use = w.slotUse
  const body = use?.local.get(name)
  if (use === undefined || body === undefined || use.followed.has(name)) return
  const key = `${name}|${[...inside].map(([axis, kind]) => `${axis}:${kind}`).sort().join(',')}`
  if (use.walked.has(key)) return
  use.walked.add(key)
  use.followed.add(name)
  walkScrollFrames(body, inside, w)
  use.followed.delete(name)
}

function emitKotlinScroll(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const horizontal = readStaticAttrKotlin(e, 'axis') === 'horizontal'
  // Children are unbounded along the scroll axis — a `<WebView grow>` there has
  // no free space to take (see webview-sizing.ts).
  return _kotlinLayout.scroll(horizontal ? 'horizontal' : 'vertical', horizontal ? 'row' : 'column', () =>
    emitKotlinScrollBody(e, indent, horizontal),
  )
}

function emitKotlinScrollBody(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number, horizontal: boolean): string {
  const composable = horizontal ? 'Row' : 'Column'
  const scrollMod = horizontal
    ? '.horizontalScroll(rememberScrollState())'
    : '.verticalScroll(rememberScrollState())'
  const layoutMod = emitKotlinLayoutModifier(e)
  const modifier = `Modifier${scrollMod}${layoutMod === '' ? '' : layoutMod.replace(/^Modifier/, '')}`
  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `${composable}(modifier = ${modifier}) {}`
  }
  // `<Scroll><For/></Scroll>` — the canonical list idiom — must NOT emit a
  // scroll modifier: `<For>` lowers to a LazyColumn, which is ITSELF the
  // scrolling container, and Compose forbids nesting one inside a
  // `Column(Modifier.verticalScroll())`. It does not merely look wrong; it
  // throws at MEASURE time:
  //
  //   IllegalStateException: Vertically scrollable component was measured with
  //   an infinity maximum height constraints … nesting layouts like LazyColumn
  //   and Column(Modifier.verticalScroll())
  //
  // SwiftUI has no such rule — `ScrollView { LazyVStack { … } }` is the
  // idiomatic pair — so the SAME shared source rendered fine on iOS and
  // crashed the Android app. Found by running the finance example on an
  // emulator; compile-only validation cannot see a measure-time constraint.
  //
  // The lazy child already scrolls on its own axis, so dropping the redundant
  // wrapper preserves the behaviour the author asked for. A MIXED child list
  // (a header plus a `<For>`) keeps the scroll modifier: there the outer
  // scroller is doing real work, and the nested-lazy hazard is the author's to
  // resolve — the compiler warns rather than silently restructuring their tree.
  const lazyOnly = scrollUnwrapsToLazyList(e)
  if (lazyOnly) {
    // No wrapper at all — the LazyColumn IS the scroll container. Emitted at
    // the PARENT's indent, since it takes the wrapper's place.
    if (layoutMod === '') return emitKotlinChild(e.children[0]!, indent)
    // The <Scroll> carries layout (padding/testTag): keep the wrapper for
    // that layout but WITHOUT the scroll modifier. The prior "keep the
    // wrapper and accept the author's own nesting" emitted the exact
    // measure-time crash this branch documents — device-found on the
    // 10k-row BigListPage, whose `data-testid` was all it took to route a
    // single-For <Scroll> onto the crashing path with zero diagnostics.
    // A plain (non-scrolling) Column around a LazyColumn is legal; the
    // lazy child scrolls itself.
    return `${composable}(modifier = ${layoutMod}) {\n${pad}${emitKotlinChild(e.children[0]!, indent + 2)}\n${' '.repeat(indent)}}`
  }
  // MIXED children including a lazy list (a header + a <For>): the outer scroller is doing real work for the non-lazy
  // siblings, so the tree is kept — but a <For> anywhere in its content (at any depth, through a render-prop callback,
  // a conditional, a component) is a LazyColumn measured with an infinite height, the MEASURE-time crash. It is named
  // where that <For> is emitted, against the frame `withScrollRole` opened for this <Scroll> (`nestedScrollHazard`):
  // a direct walk of these children once missed every position but `<Stack>`s and fragments (#3294, #4970).
  const contentLines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
  if (!horizontal) unseenContentScrollHazard(e.children)

  return `${composable}(modifier = ${modifier}) {\n${contentLines}\n${' '.repeat(indent)}}`
}

/**
 * Content passed into a component this file cannot see is emitted in `unknown` frames (`withUnseenComponentFrames`),
 * so the emit-time rule never names a list in it. Inside a kept vertical `<Scroll>` it is judged as before #4970
 * instead: main's direct walk of the `<Scroll>`'s JSX children (`lazyListInUnseenContent`) — no warning main gave
 * there is lost. One per `<Scroll>`. Only a package or plugin component is unseen: a compiled sibling's component is
 * judged by its real frames like a same-file one, so an imported bounding wrapper (`Clamp`) is silent.
 */
function unseenContentScrollHazard(children: readonly ChildIR[]): void {
  const unseen = lazyListInUnseenContent(children, undefined)
  if (unseen === undefined) return
  const frame = _scrollFrames.findLast((f) => f.axis === 'vertical' && f.kind === 'scroll')
  if (frame === undefined || frame.warned) return
  frame.warned = true
  _emitWarnings.push(nestedScrollWarning('vertical', 'list', 'scroll', `A <For> (a LazyColumn) passed into <${unseen}>`))
}

/**
 * Main's `containsLazyListDeep`, unchanged in what it walks (JSX elements and fragments, any depth; a nested `<Scroll>`
 * transparent only when it unwraps to its lone `<For>`), answering only for a list inside the content of a component
 * this file cannot see: that component's tag. A list outside such content is the emit-time rule's.
 */
function lazyListInUnseenContent(children: readonly ChildIR[], unseen: string | undefined): string | undefined {
  for (const c of children) {
    if (c.kind !== 'expr') continue
    const e = c.expr
    if (e.kind === 'jsx-fragment') {
      const found = lazyListInUnseenContent(e.children, unseen)
      if (found !== undefined) return found
    }
    if (e.kind !== 'jsx-element') continue
    if (e.tag === 'For' || e.tag === 'Scroll') {
      const lone = e.children.filter((k) => k.kind === 'expr')
      const unwraps =
        e.tag === 'Scroll' &&
        lone.length === 1 &&
        lone[0]!.kind === 'expr' &&
        isKotlinLazyListChild(lone[0]!.expr) &&
        readStaticAttrKotlin(e, 'axis') !== 'horizontal'
      if ((e.tag === 'For' || unwraps) && unseen !== undefined) return unseen
      continue
    }
    const found = lazyListInUnseenContent(e.children, unseen ?? (isUnseenComponent(e) ? e.tag : undefined))
    if (found !== undefined) return found
  }

  return undefined
}

/**
 * Emit `<Spacer />` as Compose `Spacer(Modifier.weight(1f))` — the
 * flexible-gap primitive that pushes siblings apart in a Row/Column.
 * Self-closing; a `data-testid` chains via `emitKotlinLayoutModifier`
 * (its `Modifier` prefix stripped onto the weight chain).
 */
function emitKotlinSpacer(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const layoutMod = emitKotlinLayoutModifier(e)
  const modifier = `Modifier.weight(1f)${layoutMod === '' ? '' : layoutMod.replace(/^Modifier/, '')}`
  return `Spacer(modifier = ${modifier})`
}

/**
 * Emit `<Modal open={...} onClose={...}>content</Modal>` as a Compose
 * `Dialog`, conditionally composed behind an `if (open)` guard.
 *
 * Unlike SwiftUI's `.sheet(isPresented:)` (a modifier with two-way
 * binding), Compose shows a dialog by COMPOSING it conditionally and
 * relies on `onDismissRequest` to change the state that gates it — so
 * there is no signal-vs-expr split here: `open` becomes the `if`
 * condition (via `emitKotlinSignalRead`, same as `<Show when>`), and
 * `onClose` becomes `onDismissRequest` (the consumer flips `open`).
 * `Dialog` provides the scrim + back-press dismissal natively.
 *
 * `open` missing → generic fallthrough.
 */
function emitKotlinModal(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const openAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'open',
  )
  if (!openAttr) {
    return emitKotlinGeneric(e, indent)
  }
  const cond = emitKotlinSignalRead(unwrapAccessorArrow(openAttr.value))
  const onClose = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'close',
  )
  const onDismiss = onClose ? emitKotlinAction(onClose.handler, indent + 2) : '{}'
  const dialogPad = ' '.repeat(indent + 2)
  // Compose's `Dialog` takes NO modifier, so the test tag and the a11y props
  // have nowhere to go on the call itself — which is why this emitter dropped
  // all three, leaving a `<Modal>` unselectable by `onNodeWithTag` and its
  // `accessibilityLabel` unread by TalkBack. Both are honoured on iOS, where
  // the sheet host reaches the generic tail.
  //
  // The fix is the same shape Swift uses for the same reason: carry them on a
  // wrapper INSIDE the dialog's content. Emitted only when at least one is
  // present, so a plain `<Modal>` is byte-identical to before.
  const testid = readStringAttrExprKotlin(e, 'data-testid', 0)
  const modParts =
    kotlinTransformModifiers(e).join('') +
    kotlinAccessibilityLabelModifier(e).join('') +
    (testid === undefined ? '' : `.testTag(${testid})`) +
    kotlinAccessibilityHiddenModifier(e).join('')
  const open = modParts === '' ? '' : `Box(modifier = Modifier${modParts}) {`
  if (e.children.length === 0) {
    const body = modParts === '' ? '{}' : `{\n${' '.repeat(indent + 4)}${open} }\n${dialogPad}}`
    return `if (${cond}) {\n${dialogPad}Dialog(onDismissRequest = ${onDismiss}) ${body}\n${' '.repeat(indent)}}`
  }
  const extra = modParts === '' ? 0 : 2
  const contentPad = ' '.repeat(indent + 4 + extra)
  const contentLines = e.children
    .map((c) => contentPad + emitKotlinChild(c, indent + 4 + extra))
    .join('\n')

  return (
    `if (${cond}) {\n` +
    `${dialogPad}Dialog(onDismissRequest = ${onDismiss}) {\n` +
    (modParts === '' ? '' : `${' '.repeat(indent + 4)}${open}\n`) +
    `${contentLines}\n` +
    (modParts === '' ? '' : `${' '.repeat(indent + 4)}}\n`) +
    `${dialogPad}}\n` +
    `${' '.repeat(indent)}}`
  )
}

function pushKotlinNavWarning(w: string): void {
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/**
 * One tab / pane body. Several children are wrapped in ONE `Column`: the
 * runtime hosts each pane in a `Box`, which would otherwise STACK loose
 * children on top of each other.
 */
function emitKotlinNavPane(children: readonly ChildIR[], indent: number): string {
  const pad = ' '.repeat(indent)
  if (children.length === 1) return pad + emitKotlinChild(children[0]!, indent)
  if (children.length === 0) return `${pad}// empty pane`
  const inner = children.map((c) => ' '.repeat(indent + 2) + emitKotlinChild(c, indent + 2)).join('\n')

  return `${pad}Column {\n${inner}\n${pad}}`
}

/**
 * Emit `<Tabs value onChange>` + its `<Tab>` children as the runtime
 * `PyreonTabs(selected, onSelect, items, modifier) { pyreonTab -> when … }`
 * (PyreonNavigation.kt → `BottomNavigation` / `NavigationRail` by window
 * width). Mirror of `emitSwiftTabs`; the tab bar is built at compile time and
 * each tab's content is one `when` branch.
 *
 * `value` follows `<Toggle>`'s two shapes: a bare signal auto-derives the
 * write-back when there is no `onChange`; any other expression needs
 * `onChange`.
 */
function emitKotlinTabs(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const routerBound = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'router',
  )
  if (routerBound !== undefined) return emitKotlinRouterTabs(e, routerBound, indent)
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  const onChange = kotlinValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    { kind: 'string' },
  )
  const { tabs, warnings } = planTabs(e)
  for (const w of warnings) pushKotlinNavWarning(w)
  const isSignal =
    valueAttr !== undefined && valueAttr.value.kind === 'identifier' && _signalNames.has(valueAttr.value.name)
  if (valueAttr === undefined || (!isSignal && onChange === undefined)) {
    pushKotlinNavWarning(
      '<Tabs>: needs `value` bound to a signal (`value={tab}`) or `value` + `onChange` — without one the selection cannot change on Android, so nothing is rendered.',
    )

    return '// <Tabs> without a selection binding renders nothing on Android'
  }
  const selected = isSignal
    ? kotlinIdent((valueAttr.value as Extract<ExprIR, { kind: 'identifier' }>).name)
    : emitKotlinExpr(unwrapAccessorArrow(valueAttr.value), indent + 2)
  const onSelect = onChange !== undefined ? emitKotlinAction(onChange.handler, indent + 2) : `{ ${selected} = it }`
  if (tabs.length === 0) return '// <Tabs> with no <Tab> entries renders nothing on Android'
  // A selection typed by a string-literal union is a native enum class here,
  // so the tab values must be its entries (the runtime is generic over it).
  const enumType = enumTypeOfExpr(unwrapAccessorArrow(valueAttr.value))
  const tabValue = (v: string): string => (enumType === undefined ? kotlinStr(v) : `${enumType}.${kotlinEntryName(enumType, v)}`)
  const p = ' '.repeat(indent)
  const a1 = ' '.repeat(indent + 2)
  const a2 = ' '.repeat(indent + 4)
  const items = tabs
    .map((t) => {
      const args = [
        `value = ${tabValue(t.value)}`,
        `label = ${t.label.kind === 'literal' ? kotlinStr(t.label.text) : emitKotlinExpr(t.label.expr, indent + 4)}`,
      ]
      if (t.icon !== undefined) args.push(`icon = Icons.Filled.${t.icon.material}`)
      if (t.testId !== undefined) args.push(`testTag = ${kotlinStr(t.testId)}`)

      return `${a2}PyreonTabItem(${args.join(', ')}),`
    })
    .join('\n')
  const modifier = emitKotlinLayoutModifier(e)
  const branches = tabs
    .map((t) => `${a2}${tabValue(t.value)} -> {\n${emitKotlinNavPane(t.children, indent + 6)}\n${a2}}`)
    .join('\n')

  return (
    `PyreonTabs(\n` +
    `${a1}selected = ${selected},\n` +
    `${a1}onSelect = ${onSelect},\n` +
    `${a1}items = listOf(\n${items}\n${a1}),\n` +
    (modifier === '' ? '' : `${a1}modifier = ${modifier},\n`) +
    `${p}) { pyreonTab ->\n` +
    `${a1}when (pyreonTab) {\n${branches}\n${a1}}\n` +
    `${p}}`
  )
}

/**
 * #4060 — `<Tabs router={r}>` bound to a tab-bar router → `PyreonTabs` whose
 * selection is the router's active tab; a tap and a RE-tap both go through
 * `selectTab` (a re-tap pops the tab to its root). Mirror of
 * `emitSwiftRouterTabs`.
 */
function emitKotlinRouterTabs(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  routerAttr: Extract<AttrIR, { kind: 'attr' }>,
  indent: number,
): string {
  const ctx = _activeRouterTabsKotlin
  if (
    ctx === null ||
    routerAttr.value.kind !== 'identifier' ||
    routerAttr.value.name !== ctx.routerName ||
    ctx.tab !== null
  ) {
    pushKotlinNavWarning(
      '<Tabs router={…}>: the router must be the `createRouter({ routes, tabs })` router of the enclosing <RouterProvider>, named directly (and <Tabs> may not sit inside one of its own tabs) — otherwise there are no per-tab stacks to bind, so nothing is rendered on Android.',
    )

    return '// <Tabs router> without a tab-bar router renders nothing on Android'
  }
  const { tabs, warnings } = planRouterTabs(e, ctx.tabs)
  for (const w of warnings) pushKotlinNavWarning(w)
  if (tabs.length === 0) return '// <Tabs> with no <Tab> entries renders nothing on Android'
  const r = ctx.routerExpr
  const p = ' '.repeat(indent)
  const a1 = ' '.repeat(indent + 2)
  const a2 = ' '.repeat(indent + 4)
  const items = tabs
    .map((t) => {
      const args = [
        `value = ${kotlinStr(t.value)}`,
        `label = ${t.label.kind === 'literal' ? kotlinStr(t.label.text) : emitKotlinExpr(t.label.expr, indent + 4)}`,
      ]
      if (t.icon !== undefined) args.push(`icon = Icons.Filled.${t.icon.material}`)
      if (t.testId !== undefined) args.push(`testTag = ${kotlinStr(t.testId)}`)

      return `${a2}PyreonTabItem(${args.join(', ')}),`
    })
    .join('\n')
  const modifier = emitKotlinLayoutModifier(e)
  const branches = tabs
    .map((t) => {
      ctx.tab = ctx.tabs.find((x) => x.name === t.value) ?? null
      try {
        return `${a2}${kotlinStr(t.value)} -> {\n${emitKotlinNavPane(t.children, indent + 6)}\n${a2}}`
      } finally {
        ctx.tab = null
      }
    })
    .join('\n')

  return (
    `PyreonTabs(\n` +
    `${a1}selected = ${r}.activeTab.value ?: ${kotlinStr(tabs[0]!.value)},\n` +
    `${a1}onSelect = { ${r}.selectTab(it) },\n` +
    `${a1}items = listOf(\n${items}\n${a1}),\n` +
    (modifier === '' ? '' : `${a1}modifier = ${modifier},\n`) +
    `${a1}onReselect = { ${r}.selectTab(it) },\n` +
    `${p}) { pyreonTab ->\n` +
    `${a1}when (pyreonTab) {\n${branches}\n${a2}else -> {}\n${a1}}\n` +
    `${p}}`
  )
}

/**
 * #4060 — one tab's stack: `PyreonTabStack(router, "feed") { <dispatch> }`,
 * where the dispatch reads the TAB's top entry (`router.tabTop("feed")`), so a
 * hidden tab keeps showing its own page. `PyreonTabStack` owns the system Back
 * while its tab is active. Mirror of `emitSwiftTabStack`.
 */
function emitKotlinTabStack(ctx: NonNullable<typeof _activeRouterTabsKotlin>, indent: number): string {
  const tab = ctx.tab
  if (tab === null) {
    pushKotlinNavWarning(
      '<RouterView /> inside a tab-bar router (createRouter({ tabs })) must sit inside a <Tab> of its <Tabs router> — each tab owns one stack. This one renders nothing on Android.',
    )

    return '// <RouterView> outside a <Tab> of a tab-bar router renders nothing on Android'
  }
  const rootRoute = tabRootRoute(ctx.routes.routes, tab.root)
  if (rootRoute === undefined) pushKotlinNavWarning(missingTabRootWarning(tab))
  const name = kotlinStr(tab.name)
  const refusedRoot = _guardedRouters.has(ctx.routerName)
    ? `${ctx.routerExpr}.tabPath(${name}).isEmpty() && ${ctx.routerExpr}.rootRefused(${name})`
    : undefined
  const dispatch = emitKotlinRouteDispatch(ctx.routes, indent + 2, `${ctx.routerExpr}.tabTop(${name})`, refusedRoot)

  return `PyreonTabStack(${ctx.routerExpr}, ${kotlinStr(tab.name)}) {\n${dispatch}\n${' '.repeat(indent)}}`
}

/**
 * Emit `<Split sidebar showDetail onBack>detail</Split>` as the runtime
 * `PyreonSplit(showDetail, onBack, modifier, sidebar = { … }) { detail }`
 * (PyreonNavigation.kt → two panes at 600dp+, else one pane + BackHandler).
 * Mirror of `emitSwiftSplit`.
 */
function emitKotlinSplit(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const showAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'showDetail',
  )
  const onBack = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'back',
  )
  const sidebar = planSplitSidebar(e)
  if (sidebar.kind === 'unsupported') pushKotlinNavWarning(sidebar.warning)
  if (showAttr === undefined) {
    pushKotlinNavWarning(
      '<Split>: no `showDetail` — on a compact Android width the detail can never be shown, only the sidebar.',
    )
  }
  if (onBack === undefined) {
    pushKotlinNavWarning(
      '<Split>: no `onBack` — the system back gesture on a compact Android width cannot leave the detail, so it falls through to the activity (the app closes).',
    )
  }
  const show = showAttr === undefined ? 'false' : emitKotlinSignalRead(unwrapAccessorArrow(showAttr.value))
  const back = onBack === undefined ? '{}' : emitKotlinAction(onBack.handler, indent + 2)
  const p = ' '.repeat(indent)
  const a1 = ' '.repeat(indent + 2)
  const modifier = emitKotlinLayoutModifier(e)
  const side = emitKotlinNavPane(sidebar.kind === 'view' ? sidebar.children : [], indent + 4)
  const detail = emitKotlinNavPane(e.children, indent + 2)

  return (
    `PyreonSplit(\n` +
    `${a1}showDetail = ${show},\n` +
    `${a1}onBack = ${back},\n` +
    (modifier === '' ? '' : `${a1}modifier = ${modifier},\n`) +
    `${a1}sidebar = {\n${side}\n${a1}},\n` +
    `${p}) {\n${detail}\n${p}}`
  )
}

/**
 * Emit `<Press onPress={fn}>{anything}</Press>` as a clickable Box.
 *
 * Idiomatic Compose for the "make this clickable but don't add chrome"
 * pattern is `Box(modifier = Modifier.clickable(onClick = fn)) { ... }`.
 *
 * Accepts both canonical `onPress` and legacy `onClick` to ease
 * migration from existing PMTC source.
 */
/**
 * A `<Gesture onPan|onPinch|onRotate>` handler as a Kotlin `(PyreonXEvent) -> Unit`
 * lambda, its parameter typed (gesture-events.ts) so `e.dx` infers Double. A
 * zero-parameter arrow becomes a lambda that ignores its single argument (Kotlin
 * binds it to `it`), and a bare function reference is called with the event.
 */
function emitKotlinGestureHandler(given: ExprIR, name: GestureEventName, indent: number): string {
  const handler = calledHandler(given, [GESTURE_EVENTS[name].type], kotlinHandlerScope(), 'pyreonEvent')
  const param = handler.kind === 'arrow' ? handler.params[0] : undefined
  if (param === undefined) return emitKotlinAction(handler, indent)

  return withKotlinLocals([[param, GESTURE_EVENTS[name].type]], () => emitKotlinAction(handler, indent))
}

/**
 * `<Gesture>` → `PyreonGesture(onPan = …, modifier = …) { … }`
 * (@pyreon/native-runtime-kotlin). The runtime runs one `pointerInput` loop
 * over calculatePan / calculateZoom / calculateRotation and owns the
 * start/change/end bookkeeping (`PyreonGestureTracker`).
 */
function emitKotlinGesture(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const args: string[] = []
  for (const name of GESTURE_EVENT_NAMES) {
    const attr = e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === name,
    )
    if (attr !== undefined) {
      args.push(`${GESTURE_EVENTS[name].param} = ${emitKotlinGestureHandler(attr.handler, name, indent)}`)
    }
  }
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier !== '') args.push(`modifier = ${modifier}`)
  const head = `PyreonGesture(${args.join(', ')})`
  if (e.children.length === 0) return `${head} {}`
  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')

  return `${head} {\n${contentLines}\n${' '.repeat(indent)}}`
}

/** The interaction-source lambda parameter `PyreonPressState` hands its content. */
const PRESS_SOURCE_IDENT = '__pySrc'

/**
 * Whether this pressable's `style` keys on the press state (a rocketstyle
 * `active:` block — see `PRESSED_STATE_IDENT`). When it does, the element is
 * wrapped in `PyreonPressState { __pyPressed, __pySrc -> … }`: the runtime
 * hoists a `MutableInteractionSource`, collects `isPressed` from it, and the
 * clickable / Button is handed that same source so the state reflects THIS
 * element's presses. The style condition then reads the lambda parameter.
 */
function kotlinUsesPressedStyle(e: Extract<ExprIR, { kind: 'jsx-element' }>): boolean {
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )

  return styleAttr !== undefined && styleUsesPressedState(styleAttr.value)
}

/** Wrap an emitted pressable in the press-state scope (see above). */
function kotlinWrapPressState(body: string, indent: number): string {
  // `body` was emitted one level deeper already; only its first line needs the
  // indent it would have had as a statement.
  const ind = ' '.repeat(indent)
  return `PyreonPressState { ${PRESSED_STATE_IDENT}, ${PRESS_SOURCE_IDENT} ->\n${ind}  ${body}\n${ind}}`
}

/**
 * A numeric shape / canvas prop as a Kotlin `Double` argument. An integer
 * literal gains `.0` (Kotlin does not widen an Int literal to a Double
 * parameter); an expression is converted with `.toDouble()` since a signal
 * written only with integers is a `Long` here.
 */
function kotlinCanvasNumber(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  prop: string,
  fallback: number | undefined,
): string {
  const lit = (v: number): string => (Number.isInteger(v) ? wholeDoubleLiteral(v) : String(v))
  const a = e.attrs.find(
    (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === prop,
  )
  if (a === undefined) {
    if (fallback !== undefined) return lit(fallback)
    _emitWarnings.push(`<${e.tag}> is missing its required \`${prop}\` prop — drawn with ${prop}=0 on native.`)
    return '0.0'
  }
  const v = unwrapAccessorArrow(a.value)
  if (v.kind === 'literal' && typeof v.value === 'number') return lit(v.value)
  if (v.kind === 'unary' && v.op === '-' && v.argument.kind === 'literal' && typeof v.argument.value === 'number') {
    return `-${lit(v.argument.value)}`
  }

  return `(${emitKotlinExpr(v, 0)}).toDouble()`
}

/** A shape colour prop (token / `#hex`, static or a two-literal ternary) → `Color(…)` or undefined. */
function kotlinShapeColor(e: Extract<ExprIR, { kind: 'jsx-element' }>, prop: string): string | undefined {
  return kotlinStylingValue(e, prop, (v) => {
    const c = shapeColorLiteral(String(v), 'kotlin')
    if (c !== null) return c
    _emitWarnings.push(
      `<${e.tag} ${prop}="${String(v)}">: not a colour token or #hex literal — drawn with the \`text\` colour on native.`,
    )

    return resolveColor('text', 'kotlin')
  })
}

/** `<Canvas width height>` → `PyreonCanvas(width = …, height = …, modifier = …) { … }`. */
function emitKotlinCanvas(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const args = [
    `width = ${kotlinCanvasNumber(e, 'width', undefined)}`,
    `height = ${kotlinCanvasNumber(e, 'height', undefined)}`,
  ]
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier !== '') args.push(`modifier = ${modifier}`)
  const head = `PyreonCanvas(${args.join(', ')})`
  if (e.children.length === 0) return `${head} {}`
  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')

  return `${head} {\n${contentLines}\n${' '.repeat(indent)}}`
}

/** A `<Canvas>` shape → `PyreonShape(PyreonShapeSpec.X(…), fill =, stroke =, strokeWidth =)`. Same paint rules as Swift. */
function emitKotlinCanvasShape(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const spec = CANVAS_SHAPES[e.tag]!
  const args = spec.args.map((arg) => {
    if (arg.kind === 'number') return kotlinCanvasNumber(e, arg.prop, arg.default)
    const a = e.attrs.find(
      (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === arg.prop,
    )
    if (a === undefined) {
      _emitWarnings.push(`<${e.tag}> is missing its required \`${arg.prop}\` prop — nothing is drawn on native.`)
      return '""'
    }

    return emitKotlinExpr(unwrapAccessorArrow(a.value), 0)
  })
  const fill = spec.strokeOnly ? undefined : kotlinShapeColor(e, 'fill')
  let stroke = kotlinShapeColor(e, 'stroke')
  if (spec.strokeOnly && stroke === undefined) stroke = resolveColor('text', 'kotlin')
  const fillArg = fill ?? (stroke === undefined ? resolveColor('text', 'kotlin') : 'null')
  const width = stroke === undefined ? '0.0' : kotlinCanvasNumber(e, 'strokeWidth', 1)

  return `PyreonShape(${spec.kotlin}(${args.join(', ')}), fill = ${fillArg}, stroke = ${stroke ?? 'null'}, strokeWidth = ${width})`
}

/** `<CanvasText x y size fill>` → `PyreonCanvasText(x =, y =, size =, color =) { Text(…) }`. */
function emitKotlinCanvasText(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const text = emitKotlinText(madeElement('Text', [], e.children, e), indent + 2)
  const color = kotlinShapeColor(e, 'fill') ?? resolveColor('text', 'kotlin')
  const head = `PyreonCanvasText(x = ${kotlinCanvasNumber(e, 'x', undefined)}, y = ${kotlinCanvasNumber(e, 'y', undefined)}, size = ${kotlinCanvasNumber(e, 'size', 14)}, color = ${color})`

  return `${head} {\n${' '.repeat(indent + 2)}${text}\n${' '.repeat(indent)}}`
}

function emitKotlinPress(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const handler = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> =>
      a.kind === 'event' && (a.name === 'press' || a.name === 'click'),
  )
  const action = handler ? emitKotlinAction(handler.handler, indent) : '{}'
  const onLongPress = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'longpress',
  )

  // Combine the click modifier with the layout modifier chain. With
  // `onLongPress`, `.combinedClickable(onClick, onLongClick)` is the
  // idiomatic Compose long-press surface (stable since Compose 1.6); the
  // conditional import for it is added in build.ts's
  // `conditionalKotlinImports` keyed on `combinedClickable(`.
  const layoutModifier = emitKotlinLayoutModifier(e)
  // `disabled` — the SAME prop `<Button>` has honoured all along, and `<Press>`
  // never did. Not a cosmetic drop: a disabled Press stayed CLICKABLE and fired
  // its handler on both targets, while the sibling primitive in this same file
  // got it right. One handled and one not, from one prop.
  //
  // `clickable`/`combinedClickable` both take `enabled`, so the fix is the
  // existing helper rather than a new path — it already handles the literal,
  // the `disabled={false}` no-op, and a signal-bound expression (negated into
  // Compose's `enabled` sense).
  const enabledArg = kotlinEnabledArg(e)
  // A pressed style needs THIS element's interaction source. The indication is
  // dropped with it: the author's pressed style is the press feedback, exactly
  // as on the web, where `:active` styling replaces nothing but adds no ripple.
  const pressed = kotlinUsesPressedStyle(e)
  const sourcePrefix = pressed ? `interactionSource = ${PRESS_SOURCE_IDENT}, indication = null, ` : ''
  const enabledPrefix = `${sourcePrefix}${enabledArg === '' ? '' : `${enabledArg}, `}`
  const clickable = onLongPress
    ? `.combinedClickable(${enabledPrefix}onClick = ${action}, onLongClick = ${emitKotlinAction(onLongPress.handler, indent)})`
    : `.clickable(${enabledPrefix}onClick = ${action})`

  // `onSwipeLeft` / `onSwipeRight` → `pointerInput { detectHorizontalDragGestures }`
  // (`onSwipeUp` / `onSwipeDown` → `detectVerticalDragGestures`).
  // The detector is direction-locked (only claims horizontally-dominant
  // drags), so taps still reach `.clickable` and vertical scrolls pass
  // through. Deltas ACCUMULATE across the gesture (`onHorizontalDrag`
  // fires per-move); the end-total threshold is 40 DP, converted with the
  // scope's density (`40.dp.toPx()` — `PointerInputScope` is a `Density`),
  // because drag deltas are PIXELS: a raw `40f` fired at ~13 dp on a 3x
  // screen, three times as easily as SwiftUI's 40 pt (#4364). 40 dp matches
  // the SwiftUI emit's 40 pt and the web polyfill's 40 CSS px. The detector loop lives for the
  // composable's lifetime, so `onDragStart` must reset the accumulator
  // per gesture. Handlers are `() -> Unit` lambdas from
  // `emitKotlinAction` — invoked via the stdlib non-extension `run(block)`.
  const swipeAttr = (name: string) =>
    e.attrs.find((a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === name)
  // One direction-locked detector per axis, each its own `pointerInput` with
  // its own accumulator: a horizontal and a vertical detector on one node
  // compete for the touch slop, and the one whose axis the drag crosses first
  // consumes it, so one gesture is at most one swipe.
  const swipeAxis = (detector: string, onDrag: string, neg: string, pos: string): string => {
    const onNeg = swipeAttr(neg)
    const onPos = swipeAttr(pos)
    if (!onNeg && !onPos) return ''
    const branches: string[] = []
    if (onNeg) branches.push(`if (dragTotal < -swipeThreshold) run(${emitKotlinAction(onNeg.handler, indent)})`)
    if (onPos) {
      branches.push(
        `${onNeg ? 'else ' : ''}if (dragTotal > swipeThreshold) run(${emitKotlinAction(onPos.handler, indent)})`,
      )
    }

    return `.pointerInput(Unit) { val swipeThreshold = 40.dp.toPx(); var dragTotal = 0f; ${detector}(onDragStart = { dragTotal = 0f }, onDragEnd = { ${branches.join(' ')} }, ${onDrag} = { _, amount -> dragTotal += amount }) }`
  }
  // `onSwipeUp` / `onSwipeDown`: drag deltas are positive DOWNWARD, as on the web.
  const swipeInput =
    swipeAxis('detectHorizontalDragGestures', 'onHorizontalDrag', 'swipeleft', 'swiperight') +
    swipeAxis('detectVerticalDragGestures', 'onVerticalDrag', 'swipeup', 'swipedown')
  const gestures = `${clickable}${swipeInput}`
  const modifier = layoutModifier !== '' ? `${layoutModifier}${gestures}` : `Modifier${gestures}`

  const pad = ' '.repeat(indent + (pressed ? 4 : 2))
  let body: string
  if (e.children.length === 0) {
    body = `Box(modifier = ${modifier}) {}`
  } else {
    const contentLines = e.children
      .map((c) => pad + emitKotlinChild(c, indent + (pressed ? 4 : 2)))
      .join('\n')
    body = `Box(modifier = ${modifier}) {\n${contentLines}\n${' '.repeat(indent + (pressed ? 2 : 0))}}`
  }

  return pressed ? kotlinWrapPressState(body, indent) : body
}

/**
/**
 * A `<Field placeholder>` — a RUNTIME String, not a compile-time token. Static
 * string literal → the quoted literal (`Text("name")`). Any DYNAMIC value (a
 * ternary of two literals OR a runtime signal/expr) lowers to the raw expression
 * (`Text(hint)`) — Compose's `Text(text: String)` takes any runtime String.
 * Pre-fix this read STATIC-only, so a dynamic placeholder was SILENTLY dropped
 * (no `placeholder =` arg at all). Returns a ready-to-emit expression string
 * (already quoted for the static case); `undefined` when absent (→ no arg).
 * Mirrors `swiftFieldPlaceholder` — a runtime value lowers with no warning.
 */
function kotlinFieldPlaceholder(e: Extract<ExprIR, { kind: 'jsx-element' }>): string | undefined {
  const stat = readStaticAttrKotlin(e, 'placeholder')
  if (typeof stat === 'string') return kotlinStr(stat)
  const attr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'placeholder')
  if (attr !== undefined && attr.kind === 'attr' && attr.value.kind !== 'literal') {
    // Unwrap a zero-arg accessor arrow: `placeholder={() => hint()}` is a
    // reactive VALUE → `Text(hint)`, not `Text({ hint })` (a lambda where a
    // String is expected).
    return emitKotlinExpr(unwrapAccessorArrow(attr.value), 0)
  }

  return undefined
}

/**
 * The `<Field kind>` → Compose `visualTransformation` arg. `kind="password"`
 * masks the text via `PasswordVisualTransformation()`; other kinds leave it
 * unmasked. UNLIKE Swift (where kind switches the view TYPE), Compose keeps ONE
 * `TextField` and toggles a PARAMETER — so the show/hide-password toggle
 * `kind={reveal() ? "text" : "password"}` lowers cleanly to a runtime
 * conditional `if (reveal) VisualTransformation.None else
 * PasswordVisualTransformation()` (pre-fix `readStaticAttrKotlin` dropped the
 * dynamic value → the password rendered in CLEARTEXT). A ternary of two literal
 * kinds where one branch is "password" lowers to that conditional; a
 * fully-dynamic (non-ternary) kind → a NAMED warning; a static/plain kind →
 * `undefined` (no arg). Returns the full `visualTransformation = …` arg string.
 */
function kotlinFieldVisualTransformation(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
): string | undefined {
  const vtFor = (k: string | number): string =>
    k === 'password' ? 'PasswordVisualTransformation()' : 'VisualTransformation.None'
  const dyn = classifyDynamicStylingAttr(e, 'kind')
  if (dyn.kind === 'ternary' && (dyn.a === 'password' || dyn.b === 'password')) {
    const cond = kotlinCondition(dyn.cond, (x) => emitKotlinExpr(x, 0))
    return `visualTransformation = if (${cond}) ${vtFor(dyn.a)} else ${vtFor(dyn.b)}`
  }
  if (dyn.kind === 'dynamic') {
    _emitWarnings.push(
      `<Field kind={…}>: a fully-dynamic kind has no native lowering. Use a static kind, or a ternary of two literal kinds (kind={reveal ? "text" : "password"}). Rendered as a plain text field.`,
    )
  }
  const kind = readStaticAttrKotlin(e, 'kind')
  {
    const w = structuralPropDynamicWarning(
      'Field',
      'kind',
      typeof kind === 'string',
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'kind'),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }

  return kind === 'password' ? 'visualTransformation = PasswordVisualTransformation()' : undefined
}

/**
 * A date / time kind is a different control — the runtime's PyreonDateField (Material 3 date / time picker dialogs) over
 * the same String value. Mirror of the Swift branch; decided by date-field-shape.ts.
 */
function emitKotlinDateField(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  shape: NonNullable<ReturnType<typeof resolveDateFieldShape>>,
  valueExpr: string,
  onValueChange: string,
): string {
  _emitWarnings.push(...shape.warnings)
  const bound = (b: DateBound | undefined) =>
    b === undefined ? undefined : b.kind === 'static' ? kotlinStr(b.value) : emitKotlinExpr(b.expr, 0)
  const KIND: Record<string, string> = { date: 'Date', time: 'Time', datetime: 'DateTime' }
  const args = [`value = ${valueExpr}`, `onValueChange = ${onValueChange}`, `kind = PyreonDateFieldKind.${KIND[shape.kind]}`]
  const min = bound(shape.min)
  const max = bound(shape.max)
  if (min !== undefined) args.push(`min = ${min}`)
  if (max !== undefined) args.push(`max = ${max}`)
  const placeholder = kotlinFieldPlaceholder(e)
  if (placeholder !== undefined) args.push(`placeholder = ${placeholder}`)
  const enabled = kotlinEnabledArg(e)
  if (enabled) args.push(enabled)
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier) args.push(`modifier = ${modifier}`)

  return `PyreonDateField(${args.join(', ')})`
}

/**
 * Emit `<Field value={signal} onChangeText={fn} kind?>` as Compose
 * `TextField(value = signal, onValueChange = { ... })`.
 *
 * Mirrors the legacy `<TextField>` emit shape but uses canonical
 * `onChangeText` instead of `onInput`. `kind` selects KeyboardOptions
 * (Compose has no separate SecureField — uses
 * `visualTransformation = PasswordVisualTransformation()` instead).
 *
 * `value` MUST name a signal in scope (canonical contract); otherwise
 * falls through to generic emit to preserve current behaviour.
 */
function emitKotlinField(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  // Canonical Pyreon `<Field>` event is `onChangeText` (event name
  // `'changetext'`) — distinct from web's overloaded `onChange`.
  // G1 contract: when present, the user's arrow callback is threaded
  // verbatim with arrow-param preservation, producing the idiomatic
  // shape `onValueChange = { t -> sig = t }` (NOT auto-derived).
  // Accept BOTH `onChangeText` (canonical) AND web-style `onChange` — the Swift
  // Field emit already accepts both (`changetext || change`). Without `change`
  // here, a shared source using `onChange` compiled to a controlled TextField on
  // iOS but fell through to a literal `Field(...)` (uncompilable) on Android —
  // a one-source-two-outcomes cross-platform break.
  const onChangeText = kotlinValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> =>
        a.kind === 'event' && (a.name === 'changetext' || a.name === 'change'),
    ),
    { kind: 'string' },
  )
  // Signal-bound `value` is the contract that distinguishes the
  // specialized emit from the generic fallback. `onChangeText` is
  // OPTIONAL: when absent, auto-bind via `{ sig = it }` (mirrors
  // Swift's `emitSwiftField`, which similarly auto-binds via SwiftUI's
  // `$sig` binding). Previously the function required `onChangeText`,
  // making the bare `<Field value={sig}/>` shape fall through to
  // `emitKotlinGeneric` and emit a literal `Field(value = sig)` — no
  // such Compose composable, so the generated code was unbuildable.
  const formBinding =
    valueAttr === undefined
      ? undefined
      : pluginValueBinding(valueAttr.value, 'kotlin', _pluginScope, () => kotlinEmitContext(indent))

  const isBareSignal =
    valueAttr !== undefined &&
    valueAttr.value.kind === 'identifier' &&
    _signalNames.has(valueAttr.value.name)
  // Controlled shape — `value={expr()} onChangeText={(v) => …}` (parity with
  // Swift's `emitSwiftField` shape 3): the value reads from any expression and
  // writes route through the explicit handler. Without this the idiomatic
  // call-form `value={draft()} onChangeText={…}` fell through to the invalid
  // `Field(value = draft)` (no such Compose composable) — it worked on iOS
  // (after the Swift fix) but not Android, a "one code, run everywhere" break.
  const isControlled = valueAttr !== undefined && onChangeText !== undefined
  if (formBinding === undefined && !isBareSignal && !isControlled) {
    return emitKotlinGeneric(e, indent)
  }
  const sig = isBareSignal
    ? kotlinIdent((valueAttr!.value as Extract<ExprIR, { kind: 'identifier' }>).name)
    : ''
  const valueExpr =
    formBinding?.value ??
    (isBareSignal ? sig : emitKotlinExpr(unwrapAccessorArrow(valueAttr!.value), indent))
  const onValueChange =
    formBinding?.onChange ??
    (onChangeText ? emitKotlinAction(onChangeText.handler, indent + 2) : `{ ${sig} = it }`)

  const dateShape = resolveDateFieldShape(e, readStaticAttrKotlin)
  if (dateShape !== undefined) return emitKotlinDateField(e, dateShape, valueExpr, onValueChange)

  const args: string[] = [`value = ${valueExpr}`, `onValueChange = ${onValueChange}`]

  const placeholderExpr = kotlinFieldPlaceholder(e)
  if (placeholderExpr !== undefined) {
    args.push(`placeholder = { Text(${placeholderExpr}) }`)
  }
  // `multiline` / `lines` — the shared helper (see field-shape.ts) decides, so
  // Swift and Kotlin cannot disagree about what a text area is.
  const shape = resolveFieldShape(e, readStaticAttrKotlin)
  _emitWarnings.push(...shape.warnings)
  if (shape.multiline) {
    // Fixed at `lines` rows and scrolling past them — a web `<textarea rows>`.
    // minLines alone would let it grow without bound; maxLines alone would let
    // it start at one row.
    const lines =
      shape.lines.kind === 'static'
        ? String(shape.lines.n)
        : `maxOf(1, (${emitKotlinExpr(shape.lines.expr, 0)}).toInt())`
    args.push('singleLine = false', `minLines = ${lines}`, `maxLines = ${lines}`)
  } else {
    // Material's TextField defaults to singleLine = false: Return inserted a
    // newline and long input wrapped onto more rows, where the web `<input>`
    // and the iOS TextField are one line. Say single-line explicitly.
    args.push('singleLine = true')
    const vtArg = kotlinFieldVisualTransformation(e)
    if (vtArg !== undefined) {
      args.push(vtArg)
    }
  }
  const onSubmitAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'submit',
  )
  const onSubmit = shape.honourSubmit ? onSubmitAttr : undefined
  // `kind` → the software KEYBOARD, which the web gets free from `<input type>`
  // and native did not: a phone showed full QWERTY where the same source showed
  // a numeric pad in a browser. Previously deferred on both targets.
  //
  // MERGED with the imeAction rather than pushed separately — `KeyboardOptions`
  // is one argument, so a second `keyboardOptions =` would be a duplicate named
  // arg, and building it in two places is how one silently replaces the other.
  const kindForKeyboard = shape.honourKind ? readStaticAttrKotlin(e, 'kind') : undefined
  const kbType =
    typeof kindForKeyboard === 'string' ? FIELD_KEYBOARD_KOTLIN[kindForKeyboard] : undefined
  const kbParts: string[] = []
  if (kbType !== undefined) kbParts.push(`keyboardType = ${kbType}`)
  if (onSubmit) kbParts.push('imeAction = ImeAction.Done')
  if (kbParts.length > 0) {
    args.push(`keyboardOptions = KeyboardOptions(${kbParts.join(', ')})`)
  }
  if (onSubmit) {
    args.push(
      `keyboardActions = KeyboardActions(onDone = ${emitKotlinAction(onSubmit.handler, indent + 2)})`,
    )
  }
  // Shared helper (like Button) — a DYNAMIC `disabled={busy()}` lowers to
  // `enabled = !<expr>` instead of being silently dropped by readStaticAttrKotlin.
  const enabledArg = kotlinEnabledArg(e)
  if (enabledArg) {
    args.push(enabledArg)
  }
  // Layout modifier chain INCLUDING `data-testid` → Modifier.testTag —
  // the Field was dropping its tag (latent device failure: the Android
  // instrumented tests query onNodeWithTag("login-username") but the
  // emit never carried it; never surfaced because no Android
  // instrumented run had reached the assertion yet).
  const fieldModifier = emitKotlinLayoutModifier(e)
  if (fieldModifier) args.push(`modifier = ${fieldModifier}`)

  return `TextField(${args.join(', ')})`
}

/**
 * `<Select value options onChange placeholder? disabled?>` → the runtime's
 * `PyreonSelect` composable (a Material 3 `ExposedDropdownMenuBox`). Mirror of
 * `emitSwiftSelect`; the option list comes from the shared `select-shape.ts`.
 */
function emitKotlinSelect(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const attr = (n: string) =>
    e.attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === n)
  const valueAttr = attr('value')
  const onChange = kotlinValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    { kind: 'string' },
  )
  if (valueAttr === undefined || onChange === undefined) {
    _emitWarnings.push(
      '<Select> needs both `value` and `onChange` to lower — without them there is no selection to show or write. Rendered as nothing on Android.',
    )

    return 'Box {}'
  }
  const optionsAttr = attr('options')
  const optionsExpr = optionsAttr === undefined ? undefined : unwrapAccessorArrow(optionsAttr.value)
  const elementType = (() => {
    if (optionsExpr === undefined) return undefined
    const t = inferType(optionsExpr, _kotlinExprInferCtx)
    return t.kind === 'array' ? t.element : undefined
  })()
  const shape = resolveSelectOptions(optionsExpr, elementType, (name) => _kotlinStructDefs.find((d) => d.name === name))
  _emitWarnings.push(...shape.warnings)
  let options: string
  if (shape.options === null) {
    options = 'emptyList()'
  } else if (shape.options.kind === 'literal') {
    const items = shape.options.items.map((it) => {
      const disabled = it.disabled !== undefined ? `, disabled = ${emitKotlinExpr(it.disabled, indent + 2)}` : ''
      return `PyreonSelectOption(value = ${emitKotlinExpr(it.value, indent + 2)}, label = ${emitKotlinExpr(it.label, indent + 2)}${disabled})`
    })
    options = items.length === 0 ? 'emptyList()' : `listOf(${items.join(', ')})`
  } else if (shape.options.kind === 'passthrough') {
    options = emitKotlinExpr(shape.options.source, indent + 2)
  } else {
    const disabled =
      shape.options.disabled === 'optional'
        ? ', disabled = it.disabled ?: false'
        : shape.options.disabled === 'required'
          ? ', disabled = it.disabled'
          : ''
    options = `(${emitKotlinExpr(shape.options.source, indent + 2)}).map { PyreonSelectOption(value = it.value, label = it.label${disabled}) }`
  }
  const args = [
    `value = ${emitKotlinExpr(unwrapAccessorArrow(valueAttr.value), indent + 2)}`,
    `options = ${options}`,
    `onChange = ${emitKotlinAction(onChange.handler, indent + 2)}`,
  ]
  const stat = readStaticAttrKotlin(e, 'placeholder')
  const placeholderAttr = attr('placeholder')
  if (typeof stat === 'string') args.push(`placeholder = ${kotlinStr(stat)}`)
  else if (placeholderAttr !== undefined) args.push(`placeholder = ${emitKotlinExpr(unwrapAccessorArrow(placeholderAttr.value), 0)}`)
  const enabledArg = kotlinEnabledArg(e)
  if (enabledArg) args.push(enabledArg)
  const modifier = emitKotlinLayoutModifier(e)
  if (modifier) args.push(`modifier = ${modifier}`)

  return `PyreonSelect(${args.join(', ')})`
}

/**
 * Emit `<Toggle value={signal} onChange={fn}>` as Compose
 * `Switch(checked = signal, onCheckedChange = { fn })`. Mirror of
 * `emitSwiftToggle` for Android.
 *
 * Compose's `Switch` is the Material binary-toggle component (NOT
 * `Toggle` — Compose has no `Toggle`). Per the canonical-primitives
 * name map (`Toggle: 'Switch'`), this is the idiomatic Android
 * equivalent.
 *
 * Unlike Swift (which uses `$signal` binding-projection so the
 * `onChange` handler is redundant), Compose requires the
 * `onCheckedChange` callback explicitly because Kotlin has no
 * property-wrapper bindings — the handler must write back to the
 * signal manually. The user-supplied `onChange` is threaded through
 * with arrow-param preservation.
 */
function emitKotlinToggle(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  if (!valueAttr) {
    return emitKotlinGeneric(e, indent)
  }
  // Two shapes mirroring `emitSwiftToggle`:
  //
  // 1. `value={signal}` — bare identifier matching a signal in scope.
  //    onChange optional; auto-derives write-back to the signal.
  //
  // 2. `value={expr}` — non-signal expression (member access, function
  //    call). Used for parent-owns-state patterns like
  //    `<Toggle value={props.todo.done} onChange={onToggle} />` in a
  //    TodoRow component. Requires `onChange` to handle writes
  //    (Compose `Switch` has no binding-projection equivalent —
  //    onCheckedChange is mandatory). Unblocks Checkbox→Toggle
  //    migration for the parent-owns-state shape.
  const onChange = kotlinValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    { kind: 'boolean' },
  )
  const isSignalShape =
    valueAttr.value.kind === 'identifier' && _signalNames.has(valueAttr.value.name)
  // Unwrap a zero-arg accessor arrow: `value={() => on()}` is a reactive read →
  // Compose `checked = on` (+ `onCheckedChange = { on = it }`), not the lambda
  // `checked = { on }` (a `() -> Boolean` where a `Boolean` is expected).
  const checkedExpr = isSignalShape
    ? kotlinIdent((valueAttr.value as Extract<typeof valueAttr.value, { kind: 'identifier' }>).name)
    : emitKotlinExpr(unwrapAccessorArrow(valueAttr.value), indent)
  if (!isSignalShape && !onChange) {
    return emitKotlinGeneric(e, indent)
  }
  const args: string[] = [`checked = ${checkedExpr}`]
  if (onChange) {
    args.push(`onCheckedChange = ${emitKotlinAction(onChange.handler, indent + 2)}`)
  } else {
    // Signal shape with no onChange — auto-derive write-back.
    args.push(`onCheckedChange = { ${checkedExpr} = it }`)
  }
  // Shared helper (like Button) — a DYNAMIC `disabled={busy()}` lowers to
  // `enabled = !<expr>` instead of being silently dropped by readStaticAttrKotlin.
  const enabledArg = kotlinEnabledArg(e)
  if (enabledArg) {
    args.push(enabledArg)
  }
  // Generic modifier tail (same as TextField/Text) — without it a
  // `data-testid` on <Toggle> was silently DROPPED, so the Switch was
  // unselectable by `onNodeWithTag` (the Android sibling of the <Link>
  // special-case-emitter bug: a dedicated emitter returning before the
  // generic tail). The Swift half already chains its modifiers.
  const toggleModifier = emitKotlinLayoutModifier(e)
  if (toggleModifier !== '') {
    args.push(`modifier = ${toggleModifier}`)
  }

  return `Switch(${args.join(', ')})`
}

/**
 * Emit `<Link to="/path">label</Link>` as the runtime-kotlin
 * `PyreonLink("/path") { navigate -> Box(modifier=Modifier.clickable
 * { navigate() }) { ... } }`. Maps to `@pyreon/native-router-kotlin`'s
 * `PyreonLink` with the caller-wraps-clickable shape.
 *
 * The `to` prop must be a string literal or string-typed expression.
 * Children are wrapped in a clickable Box that triggers the navigate
 * action (the canonical-link UX). Apps that want different chrome
 * (Material Surface, etc.) can call PyreonLink directly with custom
 * content, bypassing the compiler emit.
 */
function emitKotlinLink(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // `external` reaches here and lowers to NOTHING on either target — see
  // unlowered-props.ts. Warn rather than drop it silently.
  {
    const w = unloweredPropWarning(
      'Link',
      'external',
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'external'),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }
  const toAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'to',
  )
  if (!toAttr) {
    return emitKotlinGeneric(e, indent)
  }
  // Unwrap a zero-arg accessor arrow: `to={() => url()}` is a reactive read →
  // PyreonLink's `to` (a String) must be `url`, not the lambda `{ url }`
  // (a `() -> String` where a String is expected).
  const toExpr = emitKotlinExpr(unwrapAccessorArrow(toAttr.value), indent)
  const pad = ' '.repeat(indent + 2)
  const inner = ' '.repeat(indent + 4)
  // Mirrors the Swift fix: `<Link>` is a special-case emitter that never
  // reaches the generic modifier tail, so `data-testid` was dropped and the
  // link could not be selected by `onNodeWithTag` — the Compose half of the
  // same "Link not individually asserted" gap.
  const testid = readStringAttrExprKotlin(e, 'data-testid', 0)
  // The a11y props come from the SHARED helpers. Adding the test tag alone —
  // which is what this did — left `accessibilityLabel` on a link dropped for
  // the life of this emitter, on the one element where an icon or the word
  // "here" is a normal thing to write.
  const mod =
    // Transforms first: Compose applies the chain outside-in, so the link's
    // tap target moves (and scales) with what it draws.
    'Modifier' +
    kotlinTransformModifiers(e).join('') +
    '.clickable { navigate() }' +
    kotlinAccessibilityLabelModifier(e).join('') +
    (testid === undefined ? '' : `.testTag(${testid})`) +
    kotlinAccessibilityHiddenModifier(e).join('')
  if (e.children.length === 0) {
    return `PyreonLink(${toExpr}) { navigate ->\n${pad}Box(modifier = ${mod}) { }\n${' '.repeat(indent)}}`
  }
  const contentLines = e.children.map((c) => inner + emitKotlinChild(c, indent + 4)).join('\n')

  return `PyreonLink(${toExpr}) { navigate ->\n${pad}Box(modifier = ${mod}) {\n${contentLines}\n${pad}}\n${' '.repeat(indent)}}`
}

/**
 * Emit `<RouterProvider router={r}>...</RouterProvider>` as the
 * runtime-kotlin `RouterProvider(r) { ... }`.
 *
 * C5.3 extension — when the router-attr names a `kind: 'router'` decl
 * carrying a `routes` array, the content block is wrapped in a Compose
 * `NavHost { composable(...) }` per-route dispatch:
 *
 *   RouterProvider(router) {
 *     val navController = rememberNavController()
 *     NavHost(navController = navController, startDestination = "/") {
 *       composable("/") { HomePage() }
 *       composable("/users/{id}") { entry ->
 *         val params = entry.arguments?.let { args ->
 *           args.keySet().associateWith { key -> args.getString(key) ?: "" }
 *         } ?: emptyMap()
 *         UserPage(params = params)
 *       }
 *     }
 *   }
 *
 * Path patterns convert from Pyreon's `:id` syntax to Compose's `{id}`
 * syntax in-place; Compose's own NavHost extracts named args, which
 * the emit wraps into a `Map<String, String>` for the matched
 * component's `params:` arg.
 *
 * Falls back to the bare-content emit when routes aren't resolvable
 * (back-compat with C4 scaffold + foreign-router-attr shapes).
 */
function emitKotlinRouterProvider(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const routerAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'router',
  )
  if (!routerAttr) {
    return emitKotlinGeneric(e, indent)
  }
  const routerExpr = emitKotlinExpr(routerAttr.value, indent)
  const pad = ' '.repeat(indent + 2)

  // C5.3 → R1.2: look up the named router-decl's routes. Same
  // fallback rules as Swift emit — non-identifier router-attr or
  // no routes → bare emit. R1.2 switched from NavHost to a
  // `when`-on-currentPath dispatch — simpler, no nav-compose dep,
  // closes the state-disconnect bug + no-match throw.
  let routesBlock = ''
  let refusedRoot: string | undefined
  if (routerAttr.value.kind === 'identifier') {
    const routes = _routerRoutes.get(routerAttr.value.name)
    if (_guardedRouters.has(routerAttr.value.name)) {
      refusedRoot = `${routerExpr}.path.value.isEmpty() && ${routerExpr}.rootRefused()`
    }
    if (routes !== undefined && routes.routes.length > 0) {
      routesBlock = emitKotlinRouteDispatch(routes, indent + 2, `${routerExpr}.currentPath`, refusedRoot)
    }
  }

  // #4060 — a TAB-BAR router: the content emits AS WRITTEN; a `<Tabs router>`
  // inside lowers to router-driven `PyreonTabs`, each `<RouterView />` in a
  // `<Tab>` to that tab's `PyreonTabStack` dispatching on the tab's own top.
  const tabsCfg =
    routerAttr.value.kind === 'identifier' ? _routerTabs.get(routerAttr.value.name) : undefined
  const tabRoutes =
    routerAttr.value.kind === 'identifier' ? _routerRoutes.get(routerAttr.value.name) : undefined
  if (tabsCfg !== undefined && tabRoutes !== undefined && tabRoutes.routes.length > 0) {
    const prevTabs = _activeRouterTabsKotlin
    _activeRouterTabsKotlin = {
      routerName: (routerAttr.value as Extract<ExprIR, { kind: 'identifier' }>).name,
      routerExpr,
      routes: tabRoutes,
      tabs: tabsCfg,
      tab: null,
    }
    try {
      if (e.children.length === 0) return `RouterProvider(${routerExpr}) { }`
      const lines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
      return `RouterProvider(${routerExpr}) {\n${lines}\n${' '.repeat(indent)}}`
    } finally {
      _activeRouterTabsKotlin = prevTabs
    }
  }
  if (e.children.length === 0) {
    return `RouterProvider(${routerExpr}) { }`
  }
  // With routes resolved and a `<RouterView />` somewhere in the content, the
  // content emits AS WRITTEN and the RouterView itself becomes the dispatch —
  // the web contract, where RouterView marks the routed slot and its siblings
  // (a header, a nav bar, a `<Toaster />`) persist across navigation.
  // Replacing the whole content with the dispatch dropped every sibling with
  // no warning: an app's `<Toaster />` beside its RouterView never rendered on
  // Android, so every `toast()` call compiled and showed nothing.
  if (routesBlock !== '' && subtreeHasRouterView(e.children)) {
    const routes = _routerRoutes.get((routerAttr.value as { name: string }).name)!
    const prevDispatch = _activeRouteDispatchKotlin
    _activeRouteDispatchKotlin = (at) => emitKotlinRouteDispatch(routes, at, `${routerExpr}.currentPath`, refusedRoot).trimStart()
    try {
      const lines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
      return `RouterProvider(${routerExpr}) {\n${lines}\n${' '.repeat(indent)}}`
    } finally {
      _activeRouteDispatchKotlin = prevDispatch
    }
  }
  // Routes resolved but no `<RouterView />` to mark the slot: the dispatch is
  // the whole content (the shape every app emitted before siblings were kept).
  if (routesBlock !== '') {
    return `RouterProvider(${routerExpr}) {\n${routesBlock}\n${' '.repeat(indent)}}`
  }
  const contentLines = e.children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')

  return `RouterProvider(${routerExpr}) {\n${contentLines}\n${' '.repeat(indent)}}`
}

/**
 * The route dispatch for the `<RouterProvider>` currently emitting, or null.
 * `<RouterView />` reads it to emit the dispatch at its own position; saved and
 * restored around each provider so a nested provider cannot leak its table.
 */
let _activeRouteDispatchKotlin: ((indent: number) => string) | null = null

/** Whether a `<RouterView />` appears anywhere in this JSX subtree. */
function subtreeHasRouterView(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(subtreeHasRouterView)
  const n = node as { kind?: unknown; tag?: unknown }
  if (n.kind === 'jsx-element' && n.tag === 'RouterView') return true

  return Object.values(node).some(subtreeHasRouterView)
}

const KOTLIN_RECORD_MAP_MEMBERS: ReadonlySet<string> = new Set(['get', 'set', 'has', 'delete', 'clear', 'keys', 'values', 'entries', 'forEach', 'size'])

/**
 * R1.2 — emit a Compose `when`-dispatch block for the given routes.
 *
 * Replaces the C5.3 NavHost-based emit. NavHost had three real problems:
 *   1. **State disconnect** — NavHost has its OWN navController; calling
 *      `router.push("/x")` updated `router.path` but NOT the navController,
 *      so navigation didn't drive UI updates.
 *   2. **No-match throw** — NavHost.navigate("/unknown") throws
 *      IllegalArgumentException at runtime.
 *   3. **AndroidX dep** — NavHost requires androidx.navigation.compose,
 *      pulling an Android-SDK dependency into emitted code.
 *
 * The when-dispatch shape solves all three:
 *   - Directly observes `router.currentPath` → Compose recomposes on
 *     any router.push/back/replace; no nav state to sync
 *   - Else-branch handles no-match gracefully (renders a 404 Text)
 *   - Uses only stable Compose primitives (no nav-compose dep)
 *   - Symmetric to Swift's emit (if/else if + else fallback) — same
 *     architecture across both native targets
 *
 * Emit shape:
 *   val __pyreonPath = router.currentPath
 *   when {
 *     PyreonRouter.matchPath(__pyreonPath, "/about") != null -> AboutPage()
 *     PyreonRouter.matchPath(__pyreonPath, "/users/:id") != null -> {
 *       val __pyreonParams = PyreonRouter.matchPath(__pyreonPath, "/users/:id") ?: emptyMap()
 *       UserPage(params = __pyreonParams)
 *     }
 *     else -> Text("Pyreon Router: no route for \${__pyreonPath}")
 *   }
 */
function emitKotlinRouteDispatch(
  plan: RoutePlan,
  indent: number,
  // The provided router's path; a tab's stack dispatches on THAT tab's top entry, not the URL's (#4060).
  pathExpr: string,
  // The stack shows its root page and the global guards refuse it: what every refused route shows, before any route.
  refusedRoot?: string,
): string {
  const pad = ' '.repeat(indent)
  const innerPad = ' '.repeat(indent + 2)
  const at = indent + 4
  // `if (<guards>) … else …`, checked at navigation time, so a guarded page never renders for a failing guard. A
  // redirect's page is judged as the route it leads to, every other on the path guards are given (`canonicalPath`).
  const guarded = (entry: FlatRouteEntry, page: string, denied: string): string => {
    const judged = entry.redirectTo === undefined ? `PyreonRouter.canonicalPath(${ROUTE_PATH})` : kotlinStr(entry.redirectTo)
    const condition = kotlinGuardCondition(entry.guards, judged, at)

    return condition === undefined ? page : `if (${condition}) ${page} else ${denied}`
  }
  const deniedText = `Text(text = "Pyreon Router: access denied to \${${ROUTE_PATH}}")`
  // The wildcard's page (the app's own 404) stands in for a denied one, unless it has guards of its own.
  const denied = deniedShowsFallback(plan) ? kotlinPage(plan.fallback!, at) : deniedText
  const lines: string[] = [`${pad}val ${ROUTE_PATH} = ${pathExpr}`, `${pad}when {`]
  if (refusedRoot !== undefined) lines.push(`${innerPad}${refusedRoot} -> ${denied}`)
  for (const entry of plan.entries) {
    const match = `PyreonRouter.matchPath(${ROUTE_PATH}, ${kotlinStr(entry.path)})`
    const page = guarded(entry, kotlinPage(entry, at), denied)
    if (!entry.isPattern) {
      lines.push(`${innerPad}${match} != null -> ${page}`)
      continue
    }
    lines.push(`${innerPad}${match} != null -> {`)
    // The match is re-run inside the branch: the helper is pure.
    if (readsParams(entry, (component) => kotlinRoutedParams(component, entry))) lines.push(`${innerPad}  val ${ROUTE_PARAMS} = ${match} ?: emptyMap()`)
    lines.push(`${innerPad}  ${page}`, `${innerPad}}`)
  }
  // Symmetric to Swift's else-branch: the wildcard's page, or a text naming the unmatched path.
  const { fallback } = plan
  const unmatched =
    fallback === undefined ? `Text(text = "Pyreon Router: no route for \${${ROUTE_PATH}}")` : guarded(fallback, kotlinPage(fallback, at), deniedText)
  lines.push(`${innerPad}else -> ${unmatched}`, `${pad}}`)

  return lines.join('\n')
}

/** A guard that throws gives no answer, so it refuses, as on the web. */
const refusingThrow = (check: string): string => `runCatching { ${check} }.getOrDefault(false)`

/** The condition a guard list compiles to, for the path expression it judges; undefined without guards. */
function kotlinGuardCondition(guards: readonly RouteGuardIR[], path: string, indent: number): string | undefined {
  if (guards.length === 0) return undefined
  const conditions = guards.map((g) => {
    if (g.kind === 'fn') {
      const call = `${kotlinIdent(g.name)}(${g.zeroArg === true ? '' : path})`

      return _kotlinThrowingFns.has(g.name) ? refusingThrow(call) : call
    }
    const throwing = exprCallsThrowing(g.expr, _kotlinThrowingFns)
    const expr = guardedEmit(() => withKotlinThrowCtx(throwing ? 'do' : 'none', () => emitKotlinExpr(g.expr, indent)))

    return throwing ? refusingThrow(expr) : expr
  })

  return conditions.length === 1 ? conditions[0] : conditions.map((c) => `(${c})`).join(' && ')
}

/** Emit `node`; when a route guard evaluates it (`guard-reach.ts`), a construct only warned about is a compile error. */
function emitJudged<T>(node: object, emit: () => T): T {
  const name = guardedName(node)

  return name === undefined ? emit() : guardedEmit(emit, name)
}

/** Run a guard's emit; a construct it could only warn about is a compile error (`refuseGuardWarnings`). */
function guardedEmit<T>(emit: () => T, name?: string): T {
  const before = _emitWarnings
  const wasJudged = _judged
  _emitWarnings = []
  _judged = true
  try {
    const code = emit()
    refuseGuardWarnings(_emitWarnings, name)

    return code
  } finally {
    _emitWarnings = before
    _judged = wasJudged
  }
}

/** Whether a route guard evaluates what is being emitted. */
let _judged = false

/** `e` decides as a truth value: in a guard, name what its native test (of nil alone: `nilTest`) lets through. */
function noteTruthTest(e: ExprIR, negated: boolean, nilTest: boolean): void {
  const gap = _judged ? truthGapWarning(e, negated, nilTest, _kotlinExprInferCtx) : undefined
  if (gap !== undefined && !_emitWarnings.includes(gap)) _emitWarnings.push(gap)
}

/** `__pyreonLanding`: the path a navigation lands on, through the route table's redirects (`redirectTable`). */
function kotlinRedirects(table: NonNullable<ReturnType<typeof redirectTable>>): string[] {
  const rows = table.rows.map((r) => `${kotlinStr(r.path)} to ${r.to === undefined ? 'null' : kotlinStr(r.to)}`).join(', ')
  const otherwise = table.unmatched === undefined ? 'to' : kotlinStr(table.unmatched)

  return [
    `val __pyreonRedirects = listOf<Pair<String, String?>>(${rows})`,
    `val __pyreonLanding = { to: String -> __pyreonRedirects.firstOrNull { PyreonRouter.matchPath(to, it.first) != null }.let { if (it == null) ${otherwise} else it.second ?: to } }`,
  ]
}

/**
 * A route's page, with its loader, inside its layouts: `Outer { Inner { Leaf() } }`, through each layout's `content`
 * lambda. A layout that is itself the page (its own index) shows its chrome with an empty child slot.
 */
function kotlinPage(entry: FlatRouteEntry, indent: number): string {
  const isLayout = entry.component.kind === 'identifier' && _layoutComponentNames.has(entry.component.name)
  const leaf = kotlinRouted(entry.component, entry, isLayout ? '' : undefined, indent)

  return entry.layoutChain.reduceRight((inner, layout) => kotlinRouted(layout, entry, inner, indent), kotlinLoaderHost(entry, leaf, indent))
}

/**
 * The leaf route's loader wraps the LEAF, inside its layouts: a `PyreonRouteLoader` whose `LaunchedEffect` fires the
 * loader once and stores the result via `router.setLoaderData(path, …)` — the key `useLoaderData()` reads.
 */
function kotlinLoaderHost(entry: FlatRouteEntry, leafCall: string, indent: number): string {
  return entry.loader === undefined
    ? leafCall
    : `PyreonRouteLoader(path = ${ROUTE_PATH}, load = { ${emitKotlinExpr(entry.loader, indent)} }) { ${leafCall} }`
}

/**
 * Per-field coercion from matchPath's `Map<String, String>` to the
 * component's typed `params` field. Mirror of emit-swift's
 * `swiftParamFieldExpr` — route params are path segments (strings on
 * the wire); number/boolean fields coerce with safe defaults.
 */
function kotlinParamFieldExpr(f: { name: string; type: TypeIR }): string {
  const read = `${ROUTE_PARAMS}[${kotlinStr(f.name)}]`
  const { kind } = unwrapOptionalType(f.type)
  if (typeIsOptional(f.type)) return kind === 'number' ? `${read}?.toLongOrNull()` : kind === 'boolean' ? `${read}?.let { it == "true" }` : read
  if (kind === 'number') return `(${read} ?: "").toLongOrNull() ?: 0L`
  if (kind === 'boolean') return `(${read} ?: "") == "true"`

  return `${read} ?: ""`
}

/** The `params` a page or a layout takes from the path of `entry` (`routedParams`). */
function kotlinRoutedParams(component: ExprIR, entry: FlatRouteEntry): RoutedParams {
  const name = component.kind === 'identifier' ? component.name : undefined

  return routedParams(component, entry, {
    info: name === undefined ? undefined : _componentParamsInfoKotlin.get(name),
    known: name !== undefined && (_componentNames.has(name) || _importedComponentNames.has(name)),
    none: 'emptyMap()',
    struct: (typeName, fields) => `${typeName}(${fields.map((f) => `${kotlinIdent(f.name)} = ${f.value}`).join(', ')})`,
    field: kotlinParamFieldExpr,
    missing: (type) => (typeIsOptional(type) ? 'null' : type.kind === 'number' ? '0L' : type.kind === 'boolean' ? 'false' : '""'),
    warn: (message) => void (_emitWarnings.includes(message) || _emitWarnings.push(message)),
  })
}

/** A routed component's call: a page (`User(params = …)`), or a layout around `content` (`Shell(params = …) { … }`). */
function kotlinRouted(component: ExprIR, entry: FlatRouteEntry, content: string | undefined, indent: number): string {
  const { arg } = kotlinRoutedParams(component, entry)
  const args = arg === undefined ? '' : `(params = ${arg})`

  return `${emitKotlinExpr(component, indent)}${content === undefined ? args || '()' : content === '' ? `${args} {}` : `${args} { ${content} }`}`
}

/**
 * Emit `<RouterView />` as the runtime-kotlin `RouterView()`.
 */
function emitKotlinRouterView(
  _e: Extract<ExprIR, { kind: 'jsx-element' }>,
  _indent: number,
): string {
  // Phase 3 — inside a layout component's body, `<RouterView />` is the child
  // slot: it invokes the `content` composable lambda.
  if (_emittingLayoutComponentKotlin) {
    return `content()`
  }
  // #4060 — inside a tab-bar router: this tab's own stack.
  if (_activeRouterTabsKotlin !== null) return emitKotlinTabStack(_activeRouterTabsKotlin, _indent)
  // Inside a routes-bearing `<RouterProvider>`: this is the routed slot.
  if (_activeRouteDispatchKotlin !== null) return _activeRouteDispatchKotlin(_indent)

  return `RouterView()`
}

/** Expand a `<Comp {...src} />` spread into per-prop named args (Kotlin).
 * Mirror of emit-swift's `expandSwiftSpread`. */
function expandKotlinSpread(
  spreadArg: ExprIR,
  targetTag: string,
  explicitNames: Set<string>,
  indent: number,
): string[] {
  const out: string[] = []
  if (
    spreadArg.kind === 'object' &&
    (spreadArg.spreads === undefined || spreadArg.spreads.length === 0)
  ) {
    for (const f of spreadArg.fields) {
      if (explicitNames.has(f.name)) continue
      out.push(`${kotlinIdent(safeIdent(f.name))} = ${emitKotlinExpr(f.value, indent)}`)
    }

    return out
  }
  if (spreadArg.kind === 'identifier' || spreadArg.kind === 'member') {
    const targetProps = _componentPropsMapKotlin.get(targetTag)
    if (targetProps !== undefined) {
      for (const p of targetProps) {
        if (explicitNames.has(p.name)) continue
        out.push(
          `${kotlinIdent(safeIdent(p.name))} = ${emitKotlinExpr({ kind: 'member', object: spreadArg, property: p.name }, indent)}`,
        )
      }

      return out
    }
  }
  _emitWarnings.push(
    `<${targetTag} {...}> spread could not be expanded — the target's props are unknown (or the source isn't an object literal / known binding). Pass props explicitly.`,
  )

  return out
}

/**
 * A canonical primitive reached the GENERIC component emit — which cannot be
 * right, so say so.
 *
 * Generic emit renders `<Tag a={b}>` as a constructor call. That is correct for
 * a user component (it becomes a real struct / composable) and can never be
 * correct for a canonical primitive: `Field` and `Toggle` are not SwiftUI
 * types, and `Field` is not a Compose composable either. The build then fails
 * with `cannot find 'Field' in scope` / `unresolved reference 'Field'` — a raw
 * toolchain error naming a symbol the user never wrote.
 *
 * Each specialized emitter falls through to generic when the element matches no
 * shape it lowers, and there are more than a dozen such fall-throughs per
 * target. Four were covered, by a hand-maintained list of required props that
 * warns for `<Icon>` without `name` and `<Image>` without `src`. The list was
 * missing `<Field>` without `onChangeText` and `<Toggle>` without `onChange` —
 * the same mistake, uncompilable in the same way, with nothing said. A list
 * kept in sync by hand with a growing set of primitives is a hole generator.
 *
 * So the check is on the OUTCOME, not the cause: arriving here IS the failure,
 * whatever produced it. No list to maintain, and a primitive added tomorrow is
 * covered the day it is added.
 *
 * Shadowing is respected — a user component named `Toggle` is a real type, and
 * generic emit is exactly right for it.
 */
function warnCanonicalPrimitiveFellThrough(tag: string): void {
  const note =
    `<${tag}> matched no shape the Kotlin emitter lowers, so it fell through to the ` +
    `generic component emit and is written as a \`${tag}(…)\` constructor call — not a ` +
    `Kotlin type, so the build fails with a raw toolchain error naming a symbol you never ` +
    `wrote. The usual cause is a REQUIRED prop that is missing, or written in a form the ` +
    `emitter does not recognise — for \`<Field>\` that is \`onChangeText\`, for \`<Toggle>\` ` +
    `\`onChange\`. Supply it, or drop to \`<NativeIOS>\` / \`<NativeAndroid>\` and hand-write ` +
    `this element.`
  if (!_emitWarnings.includes(note)) _emitWarnings.push(note)
}

function emitKotlinGeneric(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  if (isCanonicalPrimitive(e.tag) && !isAppComponentKotlin(e)) {
    warnCanonicalPrimitiveFellThrough(e.tag)
  }
  if (isIntrinsicElementTag(e.tag) && !isAppComponentKotlin(e)) {
    const note = intrinsicElementWarning(e.tag, intrinsicElementAdvice())
    if (!_emitWarnings.includes(note)) _emitWarnings.push(note)
  }
  const pad = ' '.repeat(indent + 2)
  const isUserComponent = isAppComponentKotlin(e)
  // Phase 2 follow-up: include event handlers as constructor args for
  // user-defined Composables. Mirror of emit-swift.ts:emitSwiftGeneric.
  // Explicit attrs win over a spread's props (React override rule).
  const explicitNames = new Set<string>()
  for (const a of e.attrs) {
    if (a.kind === 'attr') explicitNames.add(a.name)
    else if (a.kind === 'event') {
      explicitNames.add(`on${a.name[0]!.toUpperCase()}${a.name.slice(1)}`)
    }
  }
  const argParts: string[] = []
  // Render props — twin of emit-swift's `emitSwiftGeneric` block.
  const calleeSlots = _componentSlotsMapKotlin.get(e.tag)
  const slotFor = (name: string) => calleeSlots?.find((sl) => sl.name === name)
  const isSlot = (name: string, v: ExprIR): boolean =>
    calleeSlots !== undefined ? slotFor(name) !== undefined : isKotlinSlotValue(v)
  for (const a of e.attrs) {
    if (
      a.kind === 'attr' &&
      (isUserComponent || !isCanonicalPrimitive(e.tag)) &&
      isSlot(a.name, a.value)
    ) {
      // Emitted here, inside the frames the component puts around that slot (#4970).
      const arg = withSlotScrollFrames(e, a.name, () =>
        emitKotlinSlotArg(a.value, slotFor(a.name), `<${e.tag} ${a.name}={…}>`, indent),
      )
      argParts.push(`${kotlinIdent(safeIdent(a.name))} = ${arg}`)
      continue
    }
    if (a.kind === 'attr') {
      // `safeIdent` converts kebab-case HTML attrs (`data-test`,
      // `aria-label`) to camelCase. Kotlin rejects `-` in named
      // arguments the same way Swift does.
      // An accessor passed uncalled to a `() => T` prop is a VALUE natively (`data`, a signal): pass it as a lambda.
      const expected = isUserComponent
        ? _componentPropsMapKotlin.get(e.tag)?.find((p) => p.name === a.name)?.type
        : undefined
      // A block arrow on a value prop is named BY ITS SHAPE; the arrow emit's own "multi-statement callback" warning
      // describes a different case, so it is replaced rather than added to.
      if (isUserComponent) refuseNilIntoUntyped(a.value, inferType(a.value, _kotlinExprInferCtx), expected, `the prop \`${a.name}\` of \`${e.tag}\``)
      const blockOnValue = blockOnValuePropWarning(e.tag, a.name, a.value, expected && unwrapOptionalType(expected))
      const before = _emitWarnings.length
      // An enum-typed prop takes its case, an object literal for a record prop is the map (`<Badge mode="on" />` → `mode = Mode.on`).
      const value = kotlinAtStringPosition(
        expected,
        a.value,
        kotlinIntoEnum(expected, a.value, indent) ?? withExpectedTypeKotlin(enumAnnotationKotlin(expected) ?? mapAnnotation(expected), () => emitKotlinExpr(a.value, indent)),
      )
      if (blockOnValue !== undefined) {
        _emitWarnings.length = before
        if (!_emitWarnings.includes(blockOnValue)) _emitWarnings.push(blockOnValue)
      }
      argParts.push(
        `${kotlinIdent(safeIdent(a.name))} = ${isValueAccessorForFunction(a.value, expected, _kotlinExprInferCtx) ? `{ ${value} }` : value}`,
      )
    } else if (a.kind === 'event' && isUserComponent) {
      const { name, type } = callbackProp(a.name, _componentPropsMapKotlin.get(e.tag) ?? [])
      argParts.push(`${kotlinIdent(name)} = ${emitKotlinAction(calledCallback(a.handler, type, kotlinHandlerScope()), indent, readsResult(type))}`)
    } else if (a.kind === 'spread' && isUserComponent) {
      argParts.push(...expandKotlinSpread(a.argument, e.tag, explicitNames, indent))
    }
    // A spread on a non-user-component tag is warned once at the top of
    // emitKotlinJsx — no warning needed here.
  }
  // Function-as-children and a same-file `children` slot — passed NAMED, so
  // it binds regardless of where `children` sits in the parameter list.
  let children = e.children
  const childrenSlot = slotFor('children')
  const lone = children.length === 1 && children[0]!.kind === 'expr' ? children[0]!.expr : undefined
  const loneIsCallback =
    lone !== undefined &&
    (isRenderArrow(lone) ||
      activeSlotRefKotlin(lone) !== undefined ||
      isViewHelperRefKotlin(lone))
  if (loneIsCallback && (calleeSlots === undefined || childrenSlot !== undefined)) {
    const arg = withSlotScrollFrames(e, 'children', () =>
      emitKotlinSlotArg(lone!, childrenSlot, `<${e.tag}>{…}</${e.tag}>`, indent),
    )
    argParts.push(`children = ${arg}`)
    children = []
  } else if (childrenSlot !== undefined && childrenSlot.bare && children.length > 0) {
    const inner = withSlotScrollFrames(e, 'children', () =>
      children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n'),
    )
    argParts.push(`children = {\n${inner}\n${' '.repeat(indent)}}`)
    children = []
  }
  const attrPairs = argParts.join(', ')
  // `kotlinIdent`-escape the tag too — covers user-defined components
  // whose name collides with a Kotlin keyword. K3: map SwiftUI-flavored
  // layout names (VStack/HStack/ZStack) to Compose equivalents
  // (Column/Row/Box) first — user-defined components named the same
  // will collide (documented trade-off).
  const tag = kotlinIdent(mapJsxTagToCompose(e.tag))
  if (children.length === 0) {
    return attrPairs ? `${tag}(${attrPairs})` : `${tag}()`
  }
  // Trailing content of a component this file cannot see is judged as before #4970 (`isUnseenComponent`).
  const emitContent = (): string => children.map((c) => pad + emitKotlinChild(c, indent + 2)).join('\n')
  const contentLines = isUnseenComponent(e) ? withUnseenComponentFrames(emitContent) : emitContent()
  if (attrPairs) {
    return `${tag}(${attrPairs}) {\n${contentLines}\n${' '.repeat(indent)}}`
  }

  return `${tag} {\n${contentLines}\n${' '.repeat(indent)}}`
}

/**
 * Mirror of emit-swift's `swiftExprProducesView` — see its doc comment.
 * On Kotlin the unwrapped bug is WORSE than Swift's type error: a bare
 * String expression statement in a Composable lambda COMPILES and
 * silently renders nothing.
 */
function kotlinExprProducesView(e: ExprIR): boolean {
  if (e.kind === 'jsx-element' || e.kind === 'jsx-fragment') return true
  if (kotlinCallRendersView(e)) return true
  if (activeSlotRefKotlin(e)?.bare === true) return true
  if (e.kind === 'ternary') {
    return kotlinExprProducesView(e.then) || kotlinExprProducesView(e.otherwise)
  }
  if (e.kind === 'logical') return kotlinExprProducesView(e.right)
  // See through parens so `{cond && (a ? <X/> : <Y/>)}` is recognised
  // as view-producing (and lowered to `if (cond) { … }`) rather than
  // stringified into a Text interpolation.
  if (e.kind === 'paren') return kotlinExprProducesView(e.inner)

  return false
}

function emitKotlinChild(c: ChildIR, indent: number): string {
  if (c.kind === 'text') return `Text(text = ${kotlinStr(c.value)})`
  // A parenthesized child is its inner expression (a nested conditional branch arrives as `(c ? a : b)`).
  if (c.expr.kind === 'paren') return emitKotlinChild({ kind: 'expr', expr: unparenExpr(c.expr) }, indent)
  // A fragment child is transparent, as on the web and as SwiftUI's `Group`: its children are emitted in the parent's
  // place. Wrapping them in a `Column` (the fragment's expression form) would stack them vertically inside a `Row`.
  // It was stringified into `Text(text = "${Column { … }}")`, which does not compile.
  if (c.kind === 'expr' && c.expr.kind === 'jsx-fragment') {
    return c.expr.children.map((k) => emitKotlinChild(k, indent)).join(`\n${' '.repeat(indent)}`)
  }
  const slotUse = emitKotlinSlotUse(c.expr, indent)
  if (slotUse !== null) return slotUse
  if (!kotlinExprProducesView(c.expr) && !branchesIntoVoidHelperCall(c.expr, _helperDecls, (x) => inferType(x, _kotlinExprInferCtx))) {
    // Swift twin's rationale. Compose is the WORSE half of this bug: the
    // stringified list compiles and renders a debug description, where Swift
    // at least produces something visibly wrong in the same place.
    if (exprContainsJsx(c.expr)) {
      const w = jsxInStringifiedChildWarning('kotlin')
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
    }
    // Swift twin: a call to a helper that returns nothing renders nothing; it runs as a statement (#5152).
    if (isVoidHelperCall(c.expr, _helperDecls, (x) => inferType(x, _kotlinExprInferCtx))) return emitKotlinExpr(c.expr, indent)
    // Swift twin — a CALL to a JSX-returning helper. Here the emit was not
    // merely wrong but uncompilable (`row("a")` against a `fun row()` the
    // component emit gave no parameters), so the shape never shipped; it
    // still has to be NAMED rather than left as a kotlinc error about
    // generated code.
    const jsxHelper = jsxHelperCallName(c.expr, _jsxFnNames)
    if (jsxHelper !== null) {
      const w = jsxHelperCallWarning(jsxHelper, 'kotlin')
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      // A Compose container accepts an empty statement position; a comment
      // keeps the emitted file readable about WHY the view is missing.
      return `// (pyreon) ${jsxHelper}(…) — see the emit warning`
    }
    // Value expression child of a container — wrap in Text string-
    // interpolation, the same shape `<Text>{expr}</Text>` emits.
    // A template child already emits a Kotlin String literal, so use it as
    // the Text content directly (no redundant `Text(text = "${"…"}")` wrap).
    if (c.expr.kind === 'template') {
      return `Text(text = ${emitKotlinExpr(c.expr, indent)})`
    }

    return `Text(text = "${kotlinInterpSegment(c.expr, indent)}")`
  }
  // `{cond && <View/>}` — the dominant React/Solid conditional-render
  // idiom. A raw `cond && View` is `Boolean && Unit`, which won't compile
  // in a Compose `@Composable` block, so lower it to the SAME
  // `if (cond) { view }` form `<Show>` emits. The RHS recurses through
  // `emitKotlinChild` so a nested `a && b && <X/>` lowers correctly.
  // Swift twin: a call with no result on the right runs only when the left holds.
  if (
    c.expr.kind === 'logical' &&
    c.expr.op === '&&' &&
    (kotlinExprProducesView(c.expr.right) || isVoidHelperCall(c.expr.right, _helperDecls, (x) => inferType(x, _kotlinExprInferCtx)) || branchesIntoVoidHelperCall(c.expr.right, _helperDecls, (x) => inferType(x, _kotlinExprInferCtx)))
  ) {
    // Same optional-truthiness lowering as the ternary: `{t && <X/>}` where
    // `t` is NULLABLE (e.g. a `.find` result) → `if (t != null) { … }` (and `{!t
    // && <X/>}` → `if (t == null) { … }`), not the bare `if (t) { … }` kotlinc
    // rejects as a non-Boolean condition.
    const narrowedAnd = emitKotlinNarrowedAnd(c.expr.left, c.expr.right, indent)
    if (narrowedAnd !== null) return narrowedAnd
    const cond = kotlinCondition(c.expr.left, (x) => emitKotlinExpr(x, indent))
    const pad = ' '.repeat(indent + 2)
    const inner = emitKotlinChild({ kind: 'expr', expr: c.expr.right }, indent + 2)

    return `if (${cond}) {\n${pad}${inner}\n${' '.repeat(indent)}}`
  }
  // `{c ? <><A/><B/></> : <C/>}`: a fragment BRANCH is transparent too. The expression form wrapped it in a `Column`,
  // which inside a `Row` stacked A and B vertically where the web and SwiftUI's `Group` keep them in the row. Each
  // branch becomes a block of children in the parent's place (`if (c) { A; B } else { C }`). A ternary whose branch
  // reads an optional kotlinc cannot smart-cast keeps its `when (val …)` lowering.
  // The same per-branch form for a ternary with a branch that is not itself a view (#5253): a value (`'x'`, which
  // becomes a `Text`), a call with no result (a statement), or a nested conditional. The expression form put the value
  // in a Compose block bare (`if (on) maybe(1L) else "x"`, which shows nothing for "x").
  {
    const t = unparenExpr(c.expr)
    const plainView = (x: ExprIR): boolean => {
      const u = unparenExpr(x)
      return u.kind !== 'jsx-fragment' && u.kind !== 'ternary' && u.kind !== 'logical' && kotlinExprProducesView(u)
    }
    if (
      t.kind === 'ternary' &&
      !(plainView(t.then) && plainView(t.otherwise)) &&
      emitKotlinNarrowedTernary(t, indent) === null
    ) {
      const cond = kotlinCondition(t.cond, (x) => emitKotlinExpr(x, indent))
      const pad = ' '.repeat(indent + 2)
      const branch = (x: ExprIR): string =>
        `{\n${pad}${emitKotlinChild({ kind: 'expr', expr: unparenExpr(x) }, indent + 2)}\n${' '.repeat(indent)}}`

      return `if (${cond}) ${branch(t.then)} else ${branch(t.otherwise)}`
    }
  }

  return emitKotlinExpr(c.expr, indent)
}

/**
 * Mirror of emit-swift's `unwrapAccessorArrow` — see its doc comment.
 * A zero-param arrow in a CONDITION position is the web accessor form;
 * the native condition takes its body.
 */
function unwrapAccessorArrow(e: ExprIR): ExprIR {
  return accessorBody(e, _emitWarnings)
}

/** Mirror of emit-swift's `callBareAccessorFn` — see its doc comment. */
function callBareAccessorFn(e: ExprIR): ExprIR {
  if (e.kind !== 'identifier' || !_zeroArgFnNames.has(e.name)) return e
  return { kind: 'call', callee: e, args: [] }
}

/** Mirror of emit-swift's `resolveAccessorChild`. */
function resolveAccessorChild(e: ExprIR): ExprIR {
  return callBareAccessorFn(unwrapAccessorArrow(e))
}

function emitKotlinSignalRead(e: ExprIR): string {
  // Unwrap a zero-arg accessor arrow FIRST — see emit-swift's
  // emitSwiftSignalRead. A JSX value arriving as `() => sig()` (e.g.
  // `<Image src={() => url()} />`) must READ the value, not emit a Kotlin
  // lambda `{ url }` (→ `model = { url }`, which Coil renders wrong).
  // Idempotent for the callers that already pre-unwrap.
  const expr = unwrapAccessorArrow(e)
  if (expr.kind === 'identifier') return kotlinIdent(expr.name)
  return emitKotlinExpr(expr, 0)
}

function extractStaticText(children: ChildIR[]): string | null {
  if (children.length === 0) return ''
  if (children.length === 1 && children[0]!.kind === 'text') return children[0]!.value
  return null
}

function escapeKotlinInterp(s: string): string {
  // Escape backslashes, double-quotes, and `$` (Kotlin's interp marker).
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')
}

/**
 * Escape a COOKED string segment for a Kotlin interpolated string literal.
 * Builds on `escapeKotlinInterp` (\, ", $) and additionally escapes real
 * control characters — a cooked template quasi can carry an actual newline /
 * CR / tab (e.g. a multiline `` `a\nb` ``) that a single-line Kotlin string
 * literal cannot hold raw. The added escapes run AFTER escapeKotlinInterp so
 * their backslashes aren't double-escaped.
 */
function escapeKotlinStringSegment(s: string): string {
  return escapeKotlinInterp(s).replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
}

/**
 * The current component's plugin scope (its ext declarations, plugin state,
 * deferred substitutions) — a fresh one per component and per file, see
 * `plugin-scope.ts`.
 */
let _pluginScope: PluginScope = createPluginScope()

function isLocalModuleReceiver(name: string): boolean {
  return (
    _kotlinExprInferCtx.locals.has(name) ||
    _kotlinExprInferCtx.props?.has(name) === true ||
    name === _activePropsParamName
  )
}

/** The current FILE's scope: `_pluginScope` while no component is being emitted, and what `fileState` reads from inside one. */
let _moduleScope: PluginScope = _pluginScope

/** The compile-time colour scope the enclosing provider opened (mirror of the Swift emitter). */
let _colorScope: object | null = null

/** Mirror of `swiftSpreadResolver` against the Kotlin inference ctx. */
function kotlinSpreadResolver(indent: number): SpreadResolver {
  return {
    fieldsOf(e) {
      return resolveSpreadFields(
        e,
        inferType(e, _kotlinExprInferCtx),
        _kotlinStructDefs,
        _componentObjectConstsKotlin,
        _kotlinExprInferCtx,
      )
    },
    typeKeyOf(e) {
      const t = inferType(e, _kotlinExprInferCtx)
      if (t.kind === 'typeRef') return t.name
      const f = resolveSpreadFields(
        e,
        t,
        _kotlinStructDefs,
        _componentObjectConstsKotlin,
        _kotlinExprInferCtx,
      )

      return f === null ? null : `{${[...f].sort().join(',')}}`
    },
    label: (e) => emitKotlinExpr(e, indent),
  }
}

/** `int` / `double` / `other` for an operand, through the Kotlin inference context (`integer-arithmetic.ts`). */
function kotlinNumericKind(e: ExprIR): 'int' | 'double' | 'other' {
  return numericKind(inferType(e, _kotlinExprInferCtx))
}

/** `result`: the type its `return`s are written for, when it is the type of the function itself. */
function emitKotlinArrow(e: Extract<ExprIR, { kind: 'arrow' }>, indent: number, result?: TypeIR): string {
  // An ANNOTATED parameter's type is in scope for the body's inference (`(n: Double) => Math.trunc(n)`): unseeded, `n`
  // inferred unknown and every numeric use converted it again (`n.toDouble()` on a Double — kotlinc's "redundant call of
  // conversion method").
  const seeded = (e.paramTypes ?? []).flatMap((t, i) =>
    t !== undefined && t.kind !== 'unknown' && e.params[i] !== undefined ? [[e.params[i]!, t] as const] : [],
  )
  const paramCtx = _kotlinExprInferCtx
  const restore = seeded.map(([n]) => [n, paramCtx.locals.has(n), paramCtx.locals.get(n)] as const)
  for (const [n, t] of seeded) paramCtx.locals.set(n, t)
  const outer = [_returnsFromTypedFunctionKotlin, _currentReturnTypeKotlin] as const
  _returnsFromTypedFunctionKotlin = result !== undefined
  if (result !== undefined) _currentReturnTypeKotlin = result
  try {
    return emitKotlinArrowBody(e, indent)
  } finally {
    ;[_returnsFromTypedFunctionKotlin, _currentReturnTypeKotlin] = outer
    for (const [n, had, prev] of restore.reverse()) {
      if (had) paramCtx.locals.set(n, prev!)
      else paramCtx.locals.delete(n)
    }
  }
}

/** A function that is called where it stands, written with the types it states. */
function emitKotlinCalledArrow(arrow: Extract<ExprIR, { kind: 'arrow' }>, result: TypeIR, args: readonly ExprIR[], indent: number): string {
  const fn = emitKotlinArrow(arrow, indent, result)

  return `(${fn})(${args.map((arg) => emitKotlinExpr(arg, indent)).join(', ')})`
}

/** The lambda / anonymous-function emit of an arrow. */
function emitKotlinArrowBody(e: Extract<ExprIR, { kind: 'arrow' }>, indent: number): string {
  return _pluginScope.withBindings(
    e.params.map((name) => ({ name })),
    () => {
      // Typed per-param when annotations survive parse — Kotlin allows
      // `{ r: Rect -> … }` per param, and a standalone lambda cannot infer.
      const standaloneLambda = _typedLambdaLet
      _typedLambdaLet = false
      const ktLambdaParams = (): string => {
        const types = e.paramTypes
        if (
          standaloneLambda &&
          types !== undefined &&
          types.length === e.params.length &&
          types.every((t) => t !== undefined && t.kind !== 'unknown')
        ) {
          return e.params
            .map((n, i2) => `${kotlinIdent(n)}: ${kotlinType(types[i2]!, undefined, n)}`)
            .join(', ')
        }

        return e.params.map((n) => kotlinIdent(n)).join(', ')
      }
      // A BLOCK body carries `stmts` — mirror of the Swift plain-path fix
      // (the sentinel `""` silently dropped multi-statement 1-param
      // callbacks). Kotlin lambdas return the LAST expression; explicit
      // `return` inside a lambda needs a label — emitKotlinStatement's
      // return handling covers the shapes the statement parser produces.
      if (e.stmts !== undefined && e.stmts.length > 0) {
        // A body containing RETURN statements needs Kotlin's labeled-return
        // form (`return@filter`), and the generic arrow emit can't know its
        // enclosing method label (only call sites can — the indexed path
        // threads it via emitKotlinIndexedBody). Return-free bodies are
        // safe: a Kotlin lambda yields its LAST expression. Return-bearing
        // bodies get a NAMED warning (previously a SILENT sentinel drop) —
        // the labeled-callback call-site wiring is the tracked follow-up.
        const hasReturn = JSON.stringify(e.stmts).includes('"kind":"return"')
        if (hasReturn) {
          // An ANONYMOUS FUNCTION allows plain `return` (a lambda needs a
          // call-site label). When every param carries an annotation and the
          // return type is declared, emit `fun(p: T): R { ... }` — the
          // returned-formatter factory shape the charts engine ships.
          const types = e.paramTypes
          const allTyped =
            types !== undefined &&
            types.length === e.params.length &&
            types.every((t) => t !== undefined && t.kind !== 'unknown')
          if (allTyped && e.returnAnnot !== undefined && e.returnAnnot.kind !== 'unknown') {
            const savedAF = seedHandlerLocals(e.stmts, _kotlinExprInferCtx)
            const pbind: Array<[string, boolean, TypeIR | undefined]> = []
            e.params.forEach((pn, pi) => {
              const pt = types![pi]!
              pbind.push([
                pn,
                _kotlinExprInferCtx.locals.has(pn),
                _kotlinExprInferCtx.locals.get(pn),
              ])
              _kotlinExprInferCtx.locals.set(pn, pt)
            })
            const fnCtx: KotlinCtx = { synthesizedDataClasses: [], componentName: '' }
            const lines = emitKotlinStmtLines(e.stmts, indent + 2, fnCtx).join('\n')
            for (const [pn, had, prev] of pbind.reverse()) {
              if (had) _kotlinExprInferCtx.locals.set(pn, prev!)
              else _kotlinExprInferCtx.locals.delete(pn)
            }
            _kotlinExprInferCtx.locals = savedAF
            const sig = e.params
              .map((pn, pi) => `${kotlinIdent(pn)}: ${kotlinType(types![pi]!, undefined, pn)}`)
              .join(', ')

            return `fun(${sig}): ${kotlinType(e.returnAnnot)} {\n${lines}\n${' '.repeat(indent)}}`
          }
          _emitWarnings.push(
            `a multi-statement callback with early returns is not lowered on Kotlin at this call site yet (labeled-return wiring) — the body was DROPPED; annotate every param AND the return type for the anonymous-function form, or restructure as an expression body.`,
          )

          return `{ ${ktLambdaParams()} -> Unit }`
        }
        const saved = seedHandlerLocals(e.stmts, _kotlinExprInferCtx)
        const stmtCtx: KotlinCtx = { synthesizedDataClasses: [], componentName: '' }
        const lines = emitKotlinStmtLines(e.stmts, indent + 2, stmtCtx).join('\n')
        _kotlinExprInferCtx.locals = saved
        const params = e.params.length > 0 ? `${ktLambdaParams()} ->` : ''

        return `{ ${params}\n${lines}\n${' '.repeat(indent)}}`
      }
      if (e.params.length === 0) return `{ ${emitKotlinExpr(e.body, indent)} }`
      // ktLambdaParams, not the raw names — the single-EXPRESSION branch
      // bypassed the typed standalone form entirely (a let-bound
      // `(n: Double) => expr` emitted `{ n -> }`, which kotlinc rejects
      // with "an explicit type is required on a value parameter").
      return `{ ${ktLambdaParams()} -> ${emitKotlinExpr(e.body, indent)} }`
    },
  )
}

/**
 * Every piece of module-level emitter state, back to its declared initial value (#5076).
 *
 * The emitter keeps its per-transform state in module-level bindings, so whatever one transform leaves in them is
 * read by the next one in the same process (a multi-file build, the dev server, a test runner). A component const
 * from one file (`_componentValueConstExprs`) was substituted into an unrelated helper of the next file with a local
 * of the same name — wrong code, no warning. Resetting a hand-picked subset at entry is how that happened: a new
 * binding was added and nobody added it to the list. So `emitKotlin` calls this first, and
 * `emitter-state-reset.test.ts` fails when a top-level `let` (or a mutable top-level collection) is missing here,
 * and transforms unrelated fixtures in both orders against a fresh process.
 */
function resetKotlinEmitState(): void {
  _judged = false
  _hiddenNamesKt = new Set()
  _kotlinVarNames = new Set()
  _enumNames = new Set()
  _enumCasesKotlin = new Map()
  _enumTypingKotlin = undefined
  _structFieldsToName = new Map()
  _structTypedKeyToName = new Map()
  _declaredStructs = []
  _synthExprStructs = []
  _synthStateClassesKotlin = new Map<string, { name: string; fields: { name: string; type: TypeIR }[] }>()
  _synthExprStructKeys = new Map()
  _kotlinExprInferCtx = buildInferenceCtx([])
  _componentNames = new Set()
  _jsxFnNames = new Set()
  _componentPropsMapKotlin = new Map()
  _componentSlotsMapKotlin = new Map()
  _importedComponentNames = new Set()
  _exportedNames = new Set()
  _componentPropClassesKotlin = new Map()
  _activeSlotsKotlin = new Map()
  _moduleViewHelpersKotlin = new Map()
  _moduleFunctionTypes = new Map()
  _moduleClosureNames = new Set()
  _viewHelpersKotlin = new Map()
  _activeComponentName = ''
  _componentScope = NO_COMPONENT_SCOPE
  _memberFunctionsKotlin = undefined
  _activeFunctionName = undefined
  _signalEnumTypes = new Map()
  _activeEnumType = undefined
  _expectedTypeKotlin = undefined
  _currentReturnTypeKotlin = undefined
  _returnsFromTypedFunctionKotlin = false
  _signalNames = new Set()
  _moduleItems = []
  _asyncDeclsKotlin = []
  _functionNames = new Set()
  _componentFunNamesK = new Set()
  _helperFnNames = new Set()
  _scopeModuleFunctions = new Set()
  _componentScopes = undefined
  _moduleScopes = undefined
  _activeFunctionProps = new Map()
  _kotlinModuleAliases = new Set()
  _helperReturns = new Map()
  _helperDecls = new Map()
  _moduleConstTypes = new Map()
  _helperParamTypesKotlin = new Map()
  _zeroArgFnNames = new Set()
  _zeroArgHelperNames = new Set()
  _fnArities = new Map()
  _helperArities = new Map()
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  _activeRouterTabsKotlin = null
  _layoutComponentNames = new Set()
  _emittingLayoutComponentKotlin = false
  _hasAsyncHandler = false
  _needsAndroidContext = false
  _emitWarnings = []
  _kotlinThrowingFns = new Set()
  _kotlinThrowCtx = 'none'
  _needsKotlinThrown = false
  _constStringMapKotlin = new Map()
  _moduleConstExprsKotlin = new Map()
  _componentConstMapKotlin = new Map()
  _componentObjectConstsKotlin = new Map()
  _componentValueConstExprsKotlin = new Map()
  _componentParamsInfoKotlin = new Map()
  _serviceBindingsKotlin = new Map()
  _activeMemberReceiverKotlin = undefined
  _activeKotlinCtx = undefined
  _componentSynthKotlin = undefined
  _typeSynthesisSuppressedKotlin = false
  _activePropsParamName = undefined
  _componentValueNamesK = new Set()
  _kotlinStructDefs = []
  _moduleStateNamesKt = new Set()
  _moduleStateShadowKt = new Set()
  _moduleStateAllKt = []
  _typedLambdaLet = false
  _needsKotlinKeepAliveWrapper = false
  _scrollFrames = []
  _scrollRenderers = new Map()
  _slotScrollFrames = new Map()
  _activeRouteDispatchKotlin = null
  _pluginScope = createPluginScope()
  _moduleScope = _pluginScope
  _colorScope = null
  _kotlinRethrowingArrows.clear()
  _kotlinLayout.reset()
  _elementNames.reset()
  _effectFileKt = NO_FILE
}

/** The file-private TS-compat extensions (`xs.length` on a `List`). */
const KOTLIN_TS_COMPAT_PRELUDE = '// Pyreon TS-compat extensions\nprivate val <T> List<T>.length: Long get() = size.toLong()'

/** `propertyWriteClashWarning` for a plain `o.v = value` statement, once per build. */
function warnPropertyWriteClash(target: ExprIR, op: string, value: ExprIR, ctx: InferenceCtx): void {
  if (op !== '=' || (target.kind !== 'member' && target.kind !== 'index')) return
  const slot = inferType(target, ctx)
  widenLiteralForSlot(value, slot)
  const w = propertyWriteClashWarning(target, slot, inferType(value, ctx), value)
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/**
 * `o.items` / `o.inner.items` where `o` is a local holding a struct value: every step a property of a declared or
 * synthesized data class, whose properties are `var`.
 */
function isStructFieldOfLocal(e: ExprIR): boolean {
  if (e.kind !== 'member' || e.optional === true) return false
  let root = e.object
  while (root.kind === 'member' && root.optional !== true) root = root.object
  if (root.kind !== 'identifier') return false
  const own = _kotlinExprInferCtx.locals.get(root.name)
  if (own === undefined) return false

  return own.kind === 'typeRef' || own.kind === 'object' || own.kind === 'unknown'
}

/**
 * The `Comparator` a JS comparator `(a, b) => <number>` lowers to (an expression body; the caller has checked the
 * shape): Kotlin's `compare` returns an `Int`, so a `Long` or `Double` difference is turned into its sign.
 */
function kotlinSortComparator(receiver: ExprIR, cmp: Extract<ExprIR, { kind: 'arrow' }>, indent: number): string {
  const ps = cmp.params.map((p) => kotlinIdent(p)).join(', ')
  const body = emitKotlinExpr(cmp.body, indent)
  // A JS comparator returns any NUMBER — only its sign matters.
  // Kotlin's `Comparator.compare` must return Int, so the natural
  // `(a, b) => a.price - b.price` over a DOUBLE column emitted a
  // Double where Int was required: a hard compile error, on
  // Kotlin only (Swift converts the difference to the Bool its
  // `sorted(by:)` wants, so it never saw the type). Sorting a
  // ledger by amount is ordinary app code.
  //
  // Convert the sign explicitly when the body is fractional:
  // `Double.compareTo(0.0)` IS the Int sign. Gated on inferred
  // float rather than applied always, because a comparator body
  // need not be numeric at all (`a.name > b.name ? 1 : -1`), and
  // `compareTo(0.0)` would be wrong on those. An Int body keeps
  // the raw difference — same sign, same order, unchanged emit.
  const srcT = inferType(receiver, _kotlinExprInferCtx)
  const elemT = srcT.kind === 'array' ? srcT.element : undefined
  let bodyT: TypeIR = { kind: 'unknown' }
  if (elemT !== undefined) {
    const cmpCtx = {
      ..._kotlinExprInferCtx,
      locals: new Map(_kotlinExprInferCtx.locals),
    }
    for (const pn of cmp.params) cmpCtx.locals.set(pn, elemT)
    bodyT = inferType(cmp.body, cmpCtx)
  }
  // An INTEGER body is Long (see KOTLIN_INT), which `Comparator`
  // cannot return either — `compareTo(0L)` is its Int sign.
  // A body the inference cannot type (the elements are object literals no struct names yet, `a.k - b.k`) is still a
  // JS number: its sign, whatever numeric type kotlinc gives it.
  const cmpBody =
    bodyT.kind === 'number' && bodyT.float === true
      ? `(${body}).compareTo(0.0)`
      : bodyT.kind === 'number'
        ? `(${body}).compareTo(0L)`
        : bodyT.kind === 'unknown'
          ? `((${body}) as Number).toDouble().compareTo(0.0)`
          : body

  return `Comparator { ${ps} -> ${cmpBody} }`
}

/**
 * Whether a body `let` is emitted as a Kotlin `MutableList` (`emitKotlinStatement`): an array literal or a fresh list
 * that is changed in place. Only such a local lowers an in-place method through the list's own methods.
 */
function kotlinLetIsMutableList(s: Extract<StatementIR, { kind: 'let' }>): boolean {
  if (s.expr.kind === 'array' && s.expr.elements.length === 0) {
    return (s.mutable === true || kotlinListChanged(s)) && s.declaredType?.kind === 'array'
  }
  if (!kotlinListChanged(s)) return false

  return s.expr.kind === 'array' || freshArrayCall(s.expr)
}

/**
 * A local array changed through its own methods (parse.ts `methodMutated`), a `MutableList`, unless one of those changes
 * happens while a loop or callback walks it: there a `MutableList` would throw ConcurrentModificationException, so it
 * stays the read-only `List` it was before in-place lowering (named by the ownership pass).
 */
function kotlinListChanged(s: Extract<StatementIR, { kind: 'let' }>): boolean {
  return s.methodMutated === true && !walkedWriteLets.has(s)
}

/** A `MutableList` local that is assigned a whole new value as well: a `var`. */
function kotlinListKeyword(s: Extract<StatementIR, { kind: 'let' }>): 'var' | 'val' {
  return reassignedLists.has(s) ? 'var' : 'val'
}

/** Calls whose result is discarded (a statement's own expression, a `forEach` callback's expression body). */
const _discardedKotlin = new WeakSet<ExprIR>()

/**
 * `xs.reverse()`, `xs.push(v)`, `o.items.sort(cmp)` … on a place: the place changes in place, and the call gives the
 * web's result (`push` / `unshift` the new length, `pop` / `shift` the removed element or `null`, `reverse` / `sort` /
 * `fill` the array). A local array changed in place is a `MutableList` (parse.ts `methodMutated`), changed through
 * its own methods; a struct's array field is a read-only `List` property, so it is assigned the changed list. Any
 * other place (an element of a list of lists) is named. `undefined` leaves the call to the method arms.
 */
function emitKotlinInPlace(c: InPlaceCall): string | undefined {
  const { e, prop } = c
  if (e.callee.kind !== 'member') return undefined
  const receiver = e.callee.object
  const discarded = _discardedKotlin.has(e) || discardedCalls.has(e)
  // A list local changes through its own methods (a `MutableList`); a field chain is assigned the changed list, on
  // a local holding the data class (`kotlinFieldInPlace`).
  const direct = unparenExpr(receiver).kind === 'identifier'
  const gate = inPlaceGate(c, 'Kotlin', describeAccess, direct ? kotlinLetIsMutableList : () => true)
  if (gate === 'copy') warnKotlinCopiedReceiver(e, discarded)
  else if (gate !== 'go' && gate !== 'skip' && gate !== '' && !_emitWarnings.includes(gate)) _emitWarnings.push(gate)
  if (gate !== 'go') return undefined
  if (!isInPlaceReceiver(receiver, (x) => inferType(x.object, _kotlinExprInferCtx).kind === 'array')) return undefined
  let args = c.argExprs
  const added = addedElements(c)
  if (added.length > 0) {
    // Each added value must fit the element (`fits`); the check may widen an integer literal into a `Double` list.
    warnPushFit(receiver, added, _kotlinExprInferCtx)
    args = e.args.map((a) => emitKotlinExpr(a, c.indent))
  }
  if (direct) {
    // A `MutableList`: its own in-place methods, and `run` for the web's result.
    const lowered = kotlinListInPlaceForm(c, args)
    if (lowered === undefined) return undefined
    // `pop` / `shift` give the removed element and `splice` the removed elements: the statement's own result.
    if (discarded || prop === 'pop' || prop === 'shift' || prop === 'splice') return lowered.stmt

    return `run { ${lowered.stmt}; ${lowered.value!} }`
  }
  if (!isStructFieldOfLocal(unparenExpr(receiver))) {
    const w = inPlaceReceiverWarning(prop, describeAccess(receiver), 'Kotlin', 'it is an element of a read-only `List`')
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)

    return undefined
  }

  return kotlinFieldInPlace(c, args, discarded)
}

/**
 * An in-place call whose receiver keeps its copying form (in-place-methods.ts), named where that differs from the
 * web: `reverse` / `sort` / `fill` (a `sort` statement is the mutating `sortWith`, `emitKotlinStatement`), and a used
 * `push` / `unshift` result on a body local that is not a `MutableList` (the parse names the other receivers).
 */
function warnKotlinCopiedReceiver(e: Extract<ExprIR, { kind: 'call' }>, discarded: boolean): void {
  if (e.callee.kind !== 'member') return
  const prop = e.callee.property
  const root = receiverRootName(e.callee.object)
  if (root === undefined) return
  let w: string | undefined
  if (prop === 'push' || prop === 'unshift') {
    if (!discarded && (inPlaceLocals.get(e)?.length ?? 0) > 0) w = pushValueWarning(prop, describeAccess(e.callee.object))
  } else if (prop === 'sort' && e.args.length === 0 && kotlinDefaultSortOrder(e.callee.object) === undefined) {
    // A default sort over elements with no text key does not lower at all: its own arm names it.
  } else if (namedCopyingCall(e, prop, discarded)) {
    // A local that is not a `MutableList` (`const b = a`) is named by the ownership pass (value-alias.ts) instead.
    w = copiedReceiverWarning(prop, describeAccess(e.callee.object), 'Kotlin', { statement: discarded, isProp: root === _activePropsParamName, bare: e.args.length === 0 })
  }
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/** A `MutableList` local's in-place statement, and the value the web's call gives. */
function kotlinListInPlaceForm(c: InPlaceCall, args: readonly string[]): InPlaceForm | undefined {
  const { obj } = c
  const size = `${obj}.size.toLong()`
  switch (c.prop) {
    case 'push':
      if (args.length === 0) return undefined
      return { stmt: args.length === 1 ? `${obj}.add(${args[0]!})` : `${obj}.addAll(listOf(${args.join(', ')}))`, value: size }
    case 'unshift':
      if (args.length === 0) return undefined
      return { stmt: args.length === 1 ? `${obj}.add(0, ${args[0]!})` : `${obj}.addAll(0, listOf(${args.join(', ')}))`, value: size }
    case 'pop':
      return args.length === 0 ? { stmt: `${obj}.removeLastOrNull()`, value: undefined } : undefined
    case 'shift':
      return args.length === 0 ? { stmt: `${obj}.removeFirstOrNull()`, value: undefined } : undefined
    case 'reverse':
      return args.length === 0 ? { stmt: `${obj}.reverse()`, value: obj } : undefined
    case 'fill': {
      if (args.length === 1) return { stmt: `${obj}.fill(${args[0]!})`, value: obj }
      const filled = kotlinRangedFill(c, args)

      return filled === undefined ? undefined : { stmt: `pyreonAssignAll(${obj}, ${filled})`, value: obj }
    }
    case 'splice':
      return c.e.args.some((a) => a.kind === 'spread') ? undefined : { stmt: `pyreonSplice(${obj}, ${kotlinSpliceArgs(c.e, args)})`, value: undefined }
    case 'copyWithin': {
      const copied = kotlinCopiedWithin(c, args)

      return copied === undefined ? undefined : { stmt: `pyreonAssignAll(${obj}, ${copied})`, value: obj }
    }
    case 'sort': {
      const order = kotlinSortOrder(c.e, c.indent)

      return order === undefined ? undefined : { stmt: `${obj}.sortWith(${order})`, value: obj }
    }
    default:
      return undefined
  }
}

/** A struct's `List` field: it is assigned the changed list; the call gives the web's result. */
function kotlinFieldInPlace(c: InPlaceCall, args: readonly string[], discarded: boolean): string | undefined {
  const { obj, prop } = c
  const next = kotlinFieldNextList(c, args)
  if (next === undefined) return undefined
  if (discarded) return `${obj} = ${next.stmt}`
  if (prop === 'pop' || prop === 'shift') {
    const taken = prop === 'pop' ? `${obj}.lastOrNull()` : `${obj}.firstOrNull()`

    return `run { val taken = ${taken}; ${obj} = ${next.stmt}; taken }`
  }
  // `splice` gives the removed elements, read before the field is assigned the spliced list. Both read the start and the
  // count, so one that does something when it is read (`q.shift()`) is read once, in front of them.
  if (prop === 'splice') {
    const once = c.e.args.slice(0, 2).every(isPlainIndex) ? [] : args.slice(0, 2).map((arg, i) => `pyreonAt${i} = ${kotlinIndexArg(c.e.args[i]!, arg)}`)
    const bounds = once.length === 0 ? kotlinSpliceBounds(c.e, args) : once.map((_, i) => `pyreonAt${i}`).join(', ')
    const list = `pyreonToSpliced(${obj}, ${bounds}${kotlinSpliceItems(args)})`

    return `run { ${once.map((one) => `val ${one}; `).join('')}val pyreonTaken = pyreonSpliceRemoved(${obj}, ${bounds}); ${obj} = ${list}; pyreonTaken }`
  }

  return `run { ${obj} = ${next.stmt}; ${next.value!} }`
}

/** The `start, deleteCount?, items` arguments of the runtime's `pyreonSplice` / `pyreonToSpliced`. */
const kotlinSpliceArgs = (e: Extract<ExprIR, { kind: 'call' }>, args: readonly string[]): string => `${kotlinSpliceBounds(e, args)}${kotlinSpliceItems(args)}`

const kotlinSpliceBounds = (e: Extract<ExprIR, { kind: 'call' }>, args: readonly string[]): string =>
  args.length === 0 ? '0L, 0L' : args.slice(0, 2).map((arg, i) => kotlinIndexArg(e.args[i]!, arg)).join(', ')

const kotlinSpliceItems = (args: readonly string[]): string => (args.length > 2 ? `, listOf(${args.slice(2).join(', ')})` : '')

/** A number or a name: reading it again does nothing and gives the same. */
const isPlainIndex = (e: ExprIR): boolean => e.kind === 'literal' || e.kind === 'identifier' || (e.kind === 'unary' && e.argument.kind === 'literal')

/** `xs.fill(v, start, end?)`: the filled copy (`pyreonFilled`), or undefined for another argument count. */
function kotlinRangedFill(c: InPlaceCall, args: readonly string[]): string | undefined {
  if (args.length !== 2 && args.length !== 3) return undefined
  const bounds = c.e.args.slice(1).map((a, i) => kotlinIndexArg(a, args[i + 1]!, i === 1 ? 'no bound' : 'zero'))

  return `pyreonFilled(${[c.obj, args[0]!, ...bounds].join(', ')})`
}

/** `xs.copyWithin(target, start?, end?)`: the changed copy (`pyreonCopiedWithin`). */
function kotlinCopiedWithin(c: InPlaceCall, args: readonly string[]): string | undefined {
  if (args.length < 1 || args.length > 3) return undefined
  const idx = c.e.args.map((a, i) => kotlinIndexArg(a, args[i]!, i === 2 ? 'no bound' : 'zero'))
  if (idx.length === 1) idx.push('0L')

  return `pyreonCopiedWithin(${[c.obj, ...idx].join(', ')})`
}

/** The list a struct's `List` field is assigned by an in-place call (`stmt`), and the value the web's call gives. */
function kotlinFieldNextList(c: InPlaceCall, args: readonly string[]): InPlaceForm | undefined {
  const { obj } = c
  switch (c.prop) {
    case 'push':
      return args.length === 0 ? undefined : { stmt: `${obj} + listOf(${args.join(', ')})`, value: `${obj}.size.toLong()` }
    case 'unshift':
      return args.length === 0 ? undefined : { stmt: `listOf(${args.join(', ')}) + ${obj}`, value: `${obj}.size.toLong()` }
    case 'pop':
      return args.length === 0 ? { stmt: `${obj}.dropLast(1)`, value: undefined } : undefined
    case 'shift':
      return args.length === 0 ? { stmt: `${obj}.drop(1)`, value: undefined } : undefined
    case 'reverse':
      return args.length === 0 ? { stmt: `${obj}.reversed()`, value: obj } : undefined
    case 'fill': {
      if (args.length === 1) return { stmt: `run { val pyreonFill = ${args[0]!}; List(${obj}.size) { pyreonFill } }`, value: obj }
      const filled = kotlinRangedFill(c, args)

      return filled === undefined ? undefined : { stmt: filled, value: obj }
    }
    case 'splice':
      return c.e.args.some((a) => a.kind === 'spread') ? undefined : { stmt: `pyreonToSpliced(${obj}, ${kotlinSpliceArgs(c.e, args)})`, value: undefined }
    case 'copyWithin': {
      const copied = kotlinCopiedWithin(c, args)

      return copied === undefined ? undefined : { stmt: copied, value: obj }
    }
    case 'sort': {
      const order = kotlinSortOrder(c.e, c.indent)

      return order === undefined ? undefined : { stmt: `${obj}.sortedWith(${order})`, value: obj }
    }
    default:
      return undefined
  }
}

/** `xs.push(v)`: each pushed value must fit the array's element (`fits`), as an element write must. */
function warnPushFit(receiver: ExprIR, args: readonly ExprIR[], ctx: InferenceCtx): void {
  const t = inferType(receiver, ctx)
  const element = t.kind === 'array' ? t.element : undefined
  if (element === undefined) return
  for (const a of args) {
    if (a.kind === 'spread') continue
    widenLiteralForSlot(a, element)
    const w = propertyWriteClashWarning({ kind: 'index', object: receiver, index: { kind: 'literal', value: 0 } }, element, inferType(a, ctx), a)
    if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
}

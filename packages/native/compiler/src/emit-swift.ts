// Pyreon IR → Swift / SwiftUI source.
//
// Per the chosen-direction plan, signals map to `@State`, computeds to
// computed properties, JSX elements to SwiftUI Views, event handlers
// to Swift closures.
//
// Phase 0 scope: enough to handle the seven starter fixtures cleanly.
// Type inference is deliberately naive — numeric assumption for
// computed properties. Phase 1 grows a real inference pass.

import { argumentTypes, checkLiteral, placeType, placeTypeName } from './argument-types'
import { madeElement, madeIdentifier } from './binding'
import { componentReads, componentScope, NO_COMPONENT_SCOPE, type ComponentScope } from './component-reads'
import { computedTypeOf, swiftAnnotationIsUntyped, untypedComputedWarning } from './computed-type'
import { accessorBody, blockOnValuePropWarning, returnExprs } from './block-accessor-lift'
import { unloweredSignalMethodWarning } from './signal-object-methods'
import { bitwiseHelper, integerOpHelper, isNumericConstant } from './integer-arithmetic'
import { numberConversion } from './int-to-double'
import { swiftCoalesceOperand } from './coalesce-operand'
import { lowerNumberGlobal, lowerNumberStatic } from './number-constants'
import { indexReadsOptionally } from './destructure-absence'
import { dateFieldWarning, swiftDateWrapper } from './date-json'
import { isDoubleLiteralValue, wholeDoubleLiteral } from './number-literal'
import { nilKindsOf, nilOnlyKind, refuseNilIntoUntyped, refuseNilKindDependentRead, strictNilComparison } from './nil-only'
import { typeofCode, typeofOperandHasEffects, typeofUnknownWarning, typeofWords } from './typeof-lowering'
import { absentSpelling, asReceiver, childTextCall, hasOptionalChain, interpolandAbsentSpelling, isUntypedTextChild, optionalTextCall } from './optional-text'
import { callableNames, functionNames, membersBehindReceiver, namesDeclared, isModuleState, moduleConstsByName, moduleStateClassName, moduleStateDecls, shadowingNames, type StateDecl } from './module-state'
import { bindingAt, isWritten, markFunction, nearestOwner, ownerOfName, resolveComponentScopes, resolveModuleScopes, type ComponentScopes, walkScoped, writtenOwnNames } from './scope-resolve'
import { GESTURE_EVENT_NAMES, GESTURE_EVENTS } from './gesture-events'
import { CANVAS_SHAPES, isCanvasShape, shapeColorLiteral } from './canvas-shapes'
import type { GestureEventName } from './gesture-events'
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
import { classifyFallback, unconsumedSlotWarning } from './jsx-slot-attrs'
import { swiftStr } from './string-literals'
import { resolveDateFieldShape, type DateBound } from './date-field-shape'
import { functionInJsonWarning } from './function-in-json'
import { callbackProp, calledCallback, calledHandler, componentParameters, functionParameters, type FunctionParameters, type HandlerScope, NO_ARGUMENTS, readsResult } from './handler-call'
import { anyType, holdsFunctions, listElementType } from './function-types'
import { asOperand, logicalValue, sidesAsConditions, type LogicalValue } from './logical-value'
import { mixedValue, type MixedPlace } from './mixed-text'
import { componentInReach, memberName, scopeInReach } from './hidden-functions'
import { resolveFieldShape } from './field-shape'
import { comparesAny, keyOfSeveralKindsWarning, searchOfAny } from './same-value'
import { resolveSelectOptions } from './select-shape'
import { effectTriggerPaths, effectUse, unseenCallWarning, type EffectRead } from './effect-deps'
import { NO_FILE, type EffectFile } from './effect-names'
import { appearCalls, effectRings, settleCall, swiftRingLines, SWIFT_SAME_READS, type EmittedEffect } from './effect-ring'
import {
  allServices,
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
  swiftInitDecls,
  midLifecycleDecls,
  earlyLifecycleDecls,
  lowerItemRead,
  lowerPluginReceiver,
  lowerPluginRefModifiers,
  pluginAsyncState,
  tailLifecycleDecls,
  swiftLifecycleLines,
  persistenceFor,
  hasBareMembers,
  pluginDeclIsCallable,
  pluginDeclIsSnapshot,
  pluginDeclUsesRouter,
  pluginNeedsStableHost,
  serviceFor,
  serviceLifecycle,
  isPluginElement,
  retaggedElement,
  emitThroughLowering,
  rewritePluginElement,
} from './registry-lookup'
import { createPluginScope, type PluginScope } from './plugin-scope'
import type { ServiceDescriptor } from './services'
import {
  moduleFunctionTypes,
  outerFunctionType,
  runtimeStructNamed,
  runtimeStructValue,
  serviceCallArguments,
  typeServiceArgumentsFromUse,
} from './service-arguments'
import {
  ICON_MAP,
  isCanonicalPrimitive,
  isElementOf,
  isOfApp,
  FIELD_KEYBOARD_SWIFT,
  TEXT_SIZE_PT,
  TEXT_WEIGHT_SWIFT,
  resolveAlign,
  resolveColor,
  resolveRadius,
  resolveSpace,
} from './canonical-primitives'
import { missingTabRootWarning, planRouterTabs, planSplitSidebar, planTabs, tabRootRoute } from './navigation-lowering'
import type { RouterTabIR } from './navigation-lowering'
import { intrinsicElementWarning, isIntrinsicElementTag } from './intrinsic-element-warning'
import { optionalTruthTest, swiftTruth, truthTest, type TruthTest } from './truthiness'
import {
  nextFreeName,
  buildComponentConstMap,
  isLiteralOfParts,
  isReReadableExpr,
  substituteMatching,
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
  exprReferencesIdent,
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
  propertyWrittenLocals,
} from './expr-utils'
import {
  asyncValueReturnWarning,
  bodyAwaits,
  functionResultWarning,
  returnsFunction,
  bodyAwaitsFallible,
  bodyReturns,
  bodyReturnsValue,
  branchesIntoVoidHelperCall,
  isVoidHelperCall,
  indentLines,
  SWIFT_TASK,
  SWIFT_UNHANDLED_ASYNC,
} from './async-function'
import { isSignalWrite, withoutResult, withoutReturnedValues } from './callback-body'
import { isTypedArrow, updatedValue, updateWarning } from './signal-update'
import {
  ERROR_MESSAGE_FN,
  ERROR_STRING_FN,
  exprCallsThrowing,
  isErrorObjectType,
  rethrowingCallbackArgs,
  statementsThrowUncaught,
  ThrowingScopes,
  SWIFT_THROWN_PREAMBLE,
  uncaughtThrowWarning,
} from './throw-lowering'
import { guardedName } from './guard-reach'
import {
  nilCoalesceTernary,
  buildArraySpreadConcat,
  buildInferenceCtx,
  buildModuleConstTypes,
  computedType,
  declaredTypeCanFill,
  classifyNegativeSlice,
  sliceBoundsAreLiteral,
  arrayFromMapRewrite,
  classifyOptionalCondition,
  emptyInferenceCtx,
  indexedArrayCallback,
  inferMapFromPairsType,
  inferReturnType,
  inferType,
  isListOfNumbers,
  methodReceiverType,
  mapFromPairsTypeProblem,
  normalizeNumericAlias,
  inferTypeValue,
  objectLengthRangeForm,
  optionalMemberTernary,
  recordObservation,
  rewriteObjectMapCall,
  rewriteObjectKeys,
  rewriteObjectValues,
  bindLet,
  bindLocal,
  enterList,
  namesOfStatement,
  paramsOf,
  seedHandlerLocals,
  localObjectLiteral,
  localShadowed,
  staysOutOfJson,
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
  annotatedBindingType,
  isListOfWords,
  keepsWrittenType,
  keepsWrittenOptional,
  mapAnnotation,
  namedEnum,
  spellsEnumCase,
  bindsCallable,
  exprIsFunctionValued,
  typeIsFunctionOrOptionalFunction,
} from './infer-type'
import { enterSubmit } from './enter-submit'
import { emitEnumAsString, enumRawStringEnv } from './enum-raw-string'
import type { EnumTyping, InferenceCtx, LocalNames } from './infer-type'
import {
  enumFromRawValue,
  enumRawValue,
  isSignalRef,
  isStringKeyedIndex,
  knownNonMemberString,
  listForPlace,
  nonMemberEnumWarning,
  stringMemberOfEnum,
} from './enum-string'
import { choiceAsText, defaultedAsText, elementOfTexts, listOfTextsType } from './enum-beside-text'
import {
  memberCollisions,
  safeIdent,
  swiftArgLabel,
  swiftIdent,
  swiftMemberKey,
  enumCaseNames,
  swiftObservableIdent,
  withObservableMembers,
} from './identifier-safety'
import { swiftCodingKeysLines } from './spelling'

import { lowerMathCall, lowerMathConstant } from './math-lowering'
import {
  fractionalIntoIntegerFieldWarning,
  isDateNowCall,
  isWholeValued,
  typeWantsInteger,
} from './integer-field-coercion'
import { planMapSpread } from './map-spread'
import { buildObjectConstFields, planObjectSpread, resolveSpreadFields, spreadNilWarning } from './spread-lowering'
import { ANY, argumentFitWarning, fullyKnown, isAny, propertyWriteClashWarning, widenLiteralForSlot } from './type-unify'
import { literalValuesFit, structHoldingWrittenNils, structLiteralNilWarning, untypedNilLocalWarning } from './nil-kind'
import { sourceLocationOf, thrownIn } from './source-location'
import { collectJsxFnNames, jsxHelperCallName, jsxHelperCallWarning } from './jsx-helper-call'
import type { SpreadResolver } from './spread-lowering'
import {
  createSwiftEmitContext,
  helperLiteralOf,
  type ComponentInfo,
  type HostStateSlot,
  type MemberEmitScope,
  type StructRegistry,
  type SwiftEmitContext,
  type WebViewFacade,
} from './emit-context'
import {
  extractTextTypography,
  PRESSED_STATE_IDENT,
  styleDrawsSurface,
  styleToNativeModifiers,
  styleUsesPressedState,
  swiftTextTypographyModifiers,
} from './style-to-native'
import { receiverText } from './receiver-text'
import { recordEmptyValue } from './record-dot-read'
import { keyOfRowIsAny } from './row-key'
import {
  deniedShowsFallback,
  type FlatRouteEntry,
  declaredParams,
  type DeclaredParams,
  layoutNames,
  homePath,
  planRoutes,
  ROUTE_PARAMS,
  readsParams,
  routedParams,
  type RoutedParams,
  ROUTE_PATH,
  redirectTable,
  refuseGuardWarnings,
  rootEntry,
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
import { authorsNames, nativeNames, spellingsOf } from './own-names'
import { hiddenNames } from './hidden-names'
import {
  blockBodiedRenderCallbackWarning,
  isRenderArrow,
  isViewShaped,
  moduleViewHelpers,
  forBlockBodyWarning,
  narrowViewBlock,
  optionalSlotSwiftWarning,
  mapViewBlock,
  planViewBlock,
  propRefName,
  slotPropsOf,
  viewBlockExprs,
  type ViewBlock,
  unlowerableRenderValueWarning,
  viewHelperFromDecl,
  viewHelperFromModuleDecl,
  usedSlot,
  type SlotProp,
  type SlotUse,
  type ViewHelper,
  unparenExpr,
} from './render-slots'
import { ifsApart, shownApart, viewApart, type TestScope } from './several-tests'
import { expressionWrites } from './write-sites'
import {
  copiedReceiverWarning,
  copyingShape,
  discardedCalls,
  inPlaceGate,
  isInPlaceReceiver,
  markForEachBodyDiscarded,
  receiverRootName,
  sortComparator,
} from './in-place-methods'
import type { InPlaceCall, InPlaceForm } from './in-place-methods'
import { collectionWriteError, collectionWrittenLets, describeAccess, judgedCollectionLets, unjudgedCollectionWarning, unprovenCollectionCalls } from './value-alias'
import { isNumericSearchMethod, NUMERIC_SEARCH_HELPERS, searchesNumbersByValue } from './numeric-search'
import { SWIFTUI_VIEW_MEMBERS } from './swiftui-view-members'
import { keepsUntypedCall } from './untyped-call'
import { memberNames, selfCapture } from './closure-self'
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
  ignoredTrailingArgs,
  methodReceiverKind,
  type MethodReceiver,
  uncoveredMethodShapeWarning,
} from './method-shapes'
import type {
  AttrIR,
  ChildIR,
  ComponentIR,
  DeclIR,
  EnumIR,
  ExprIR,
  IdentifierIR,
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

// String-literal-union enums recognised by the parser. Built at the
// emit() entry; threaded as module-state to per-expression emit code
// that needs to know whether `"all"` should rewrite to `.all`:
//
//   - `@State private var filter: Filter = .all` — the signal decl's
//     initial value when the declared type is a known enum.
//   - `filter = .active` — the .set() call's argument when the
//     target is a signal whose type is a known enum.
//
// Identical module-state pattern to `_activePropsParamName` below —
// the emitter avoids ctx-threading at 22+ call sites.
let _enumNames: Set<string> = new Set()
/** Enum name → its cases (the union's string literals), for a const reference read as a case (`constEnumCase`). */
let _enumCases: Map<string, ReadonlySet<string>> = new Map()
/** The file's enums as the inference contexts see them (`InferenceCtx.enums`), so a binding typed as one is one. */
let _enumTyping: EnumTyping | undefined

/**
 * In an enum position, a module `const` holding one of that enum's literals (`export const Shelf = 'reading'` read as
 * `const s: Shelf = Shelf`) IS that case: the literal it names, not the String binding it is natively (#4972).
 */
function constEnumCase(ref: IdentifierIR): string | undefined {
  if (_activeEnumType === undefined || ownerHere(ref.name, ref) !== 'module') return undefined
  const value = _constStringMap.get(ref.name)
  return typeof value === 'string' && _enumCases.get(_activeEnumType)?.has(value) === true ? value : undefined
}

/**
 * The enum name an expression's INFERRED type names, or undefined.
 * Only a bare (non-generic) `typeRef` that is a known emitted enum
 * qualifies — this is the "is a string literal on the other side of this
 * comparison actually an enum case?" question.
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
  const direct = named(inferType(x, _activeInferCtx))
  if (direct !== undefined) return direct
  // The inference ctx's struct table is built PER COMPONENT, so a file of
  // pure top-level helpers — which is exactly what a generated engine is —
  // emits against an empty one, and a member read on a declared struct
  // types as `unknown` there. Resolve that shape from the file-level struct
  // table instead, which is populated for every file.
  if (x.kind === 'member') {
    const baseT = inferType(x.object, _activeInferCtx)
    if (baseT.kind === 'typeRef') {
      const f = _structDefs
        .find((s) => s.name === baseT.name)
        ?.fields.find((fl) => fl.name === x.property)
      if (f !== undefined) return named(f.type)
    }
  }

  return undefined
}

/**
 * Component names emitted in this transform. Used by the generic
 * JSX emit to distinguish user-defined components (`<TodoRow>`,
 * `<MyCard>`) from SwiftUI primitives (`<HStack>`, `<VStack>`).
 *
 * For user-defined components, the emit passes ALL attrs INCLUDING
 * event handlers (`onToggle={...}`) as constructor arguments —
 * SwiftUI Views are struct-initialized with all props at construction
 * time. For SwiftUI primitives, events stay dropped since they don't
 * accept event-handler args (HStack has no `onClick:` parameter).
 *
 * Closes the TodoMVC `TodoRow(todo: t)` missing-args typecheck blocker
 * (the `onToggle`/`onRemove` event handlers were silently dropped).
 */
let _componentNames: Set<string> = new Set()
/**
 * Names whose VALUE is a JSX-returning function — the file's components plus
 * component-scope `const row = (x) => <Text/>` arrows. Consulted where a child
 * expression is about to be STRINGIFIED; see `jsx-helper-call.ts`.
 */
let _jsxFnNames: Set<string> = new Set()
// `styled(Prim)`-wrapped components — a `<X>` use-site is rewritten to `<Prim>`
// + the captured style injected as a synthetic `style` attr (see emitSwiftJsx).
// `rocketstyle()({component})…` components — resolved per use-site (state/size/
// variant merged) and rewritten to `<Prim style={merged}>` (see emitSwiftJsx).
/** Component name → its declared props, for expanding `<Comp {...src} />`
 * spread attrs into per-prop constructor args. Built in the emitSwift pre-pass. */
let _componentPropsMap: Map<string, { name: string; type: TypeIR }[]> = new Map()
/**
 * Render props / view slots per same-file component (see render-slots.ts),
 * so a call site knows the receiving closure's arity and parameter types.
 * A component from ANOTHER file is absent — its call sites still lower, from
 * the shape of the value alone.
 */
let _componentSlotsMap: Map<string, SlotProp[]> = new Map()
/**
 * Components a SIBLING file declares and this file renders (`ParseResult.crossFile`, module-index.ts). Their call
 * sites lower exactly like a same-file component's — `on*` callbacks, spreads, slots, the memberwise argument order —
 * from the props the sibling's own parse declares; they are never declared here.
 */
let _importedComponentNames: Set<string> = new Set()
/** The value names this file exports — declared module-visible (internal) instead of file-private. */
let _exportedNames: ReadonlySet<string> = new Set()

/** A component of this app the call site can type: declared in this file, or in the sibling it is imported from. */
function isAppComponentSwift(e: JsxElementIR): boolean {
  return isComponentNameSwift(e.tag) && isOfApp(e)
}

const isComponentNameSwift = (name: string): boolean => _componentNames.has(name) || _importedComponentNames.has(name)

/** The slots of the component being emitted, by prop name. */
let _activeSlots: Map<string, SlotProp> = new Map()
/** Optional slots of the active component emitted as REQUIRED (the fallback) — invoked without `?`. */
let _optionalSlotsAsRequired: Set<string> = new Set()
/**
 * View helpers in scope — file-scope ones plus the current component's —
 * by name. Lowered to `@ViewBuilder func`, so a call is a VIEW and a
 * reference can be handed to a render prop.
 */
let _moduleViewHelpersSwift: Map<string, ViewHelper> = new Map()
/**
 * File-scope consts (this file's, or a sibling's it imports) holding a CLOSURE (`const stamp = (): string => …`): a
 * call of one is a call (`stamp()`), never the bare value a zero-argument signal read lowers to.
 */
let _moduleClosureNames: ReadonlySet<string> = new Set()
/** Each module function's signature, for one named as a value in a service argument (service-arguments.ts). */
let _moduleFunctionTypes: ReadonlyMap<string, Extract<TypeIR, { kind: 'function' }>> = new Map()
let _viewHelpersSwift: Map<string, ViewHelper> = new Map()
let _activeComponentName = ''
/** What the component being emitted owns (`ComponentInfo.reads`). */
let _componentScope: ComponentScope = NO_COMPONENT_SCOPE
/** The top-level function being emitted, for a warning that names where it was raised (restored per function). */
let _activeFunctionName: string | undefined

/**
 * Struct name → sorted-field-names key. Phase 2 follow-up to the
 * struct-emit PR. Used by the object-expression emit to detect when
 * an anonymous object literal (`{ id: ..., text: ..., done: false }`)
 * matches a known struct's fields exactly. If so, emit as a struct
 * initializer (`Todo(id: ..., text: ..., done: false)`) instead of
 * a labelled tuple. Matches by EXACT field-name set — superset /
 * partial matches conservatively fall through to tuple emit.
 *
 * The sorted-fields key (`'done,id,text'`) is stored as a comma-
 * joined string so a `Map<string, string>` lookup is O(1) per object
 * expression. Multiple structs with the same field-set would collide;
 * we keep the first-seen struct (alphabetical via Map insertion).
 */
let _structFieldsToName: Map<string, string> = new Map()
/** Typed shape key -> struct name. Disambiguates two declared structs that
 *  share field NAMES but differ in field TYPES; the name-only map above keeps
 *  its first-wins entry so every match that works today still works. */
let _structTypedKeyToName: Map<string, string> = new Map()
/** The DECLARED structs for this emit, kept for `subsetStructName` — the exact
 *  field-set index above cannot see a literal that omits an optional field. */
let _declaredStructs: readonly StructIR[] = []

/**
 * Shape key with declared-struct references EXPANDED (see `typeShapeKey`), so an
 * inline `{ data: { id } }` and the lifted struct that stands for it key alike.
 */
function structShapeKey(fields: readonly { name: string; type: TypeIR }[]): string {
  return rawStructShapeKey(fields, (n) => _declaredStructs.find((s) => s.name === n)?.fields)
}

/**
 * Synthesized structs for ANONYMOUS all-scalar-literal object EXPRESSIONS
 * (`{ id: 1, name: 'a' }`) that match no declared struct. Without this they
 * degrade to a labelled tuple — and a single-field labelled tuple `(id: 1)`
 * is illegal Swift, while tuple key-paths break `ForEach(items, id: \.id)`
 * and Codable bridges. Each synthesized struct is emitted at module scope
 * (after components). Keyed by the field name:type SHAPE so two literals with
 * the same shape share one struct AND two with the same names but different
 * scalar types don't collide. Reset per emitSwift run. (Scope: FLAT scalar
 * literals — string / number / boolean — only; a non-literal or nested-object
 * field keeps the tuple emit, unchanged.)
 */
let _synthExprStructs: StructIR[] = []
let _synthExprStructKeys: Map<string, string> = new Map()

// The active component's inference ctx, exposed to `emitSwiftExpr`'s
// object-literal case (which doesn't receive it as a param) so a
// non-literal field (`{ id: count() }`) can have its type inferred for
// struct synthesis. Set per `emitSwiftComponent`; empty otherwise (a
// literal-only object still synthesizes against the empty ctx).
let _exprInferCtx: ReturnType<typeof buildInferenceCtx> = buildInferenceCtx([])

/**
 * Per-emit-run: component name → typed-`params`-prop info for router
 * dispatcher construction. Populated by a PRE-PASS in `emitSwift` (the
 * dispatcher may emit before/after the target component's own emit, so
 * the registry can't live on a per-component ctx). Mirrors emit-kotlin's
 * `synthesizedDataClasses` design.
 *
 *   - `{ typeName, fields }` — `params` prop is an anonymous object type
 *     (or matches a declared struct); the dispatcher constructs the typed
 *     value from `matchPath`'s `[String: String]` dict.
 *   - `'opaque'` — `params` prop declared with a non-object type; the
 *     dispatcher passes the raw dict (legacy emit).
 *   - absent — component has NO `params` prop; the dispatcher calls the
 *     component with no `params:` argument (passing one would be a
 *     compile error on both targets).
 */
let _componentParamsInfo: Map<string, DeclaredParams> = new Map()

/** Per-component: signal/computed name → enum-type-name when typed as one. */
let _signalEnumTypes: Map<string, string> = new Map()
/** Set when emitting a signal initial value that's an enum-typed signal. */
let _activeEnumType: string | undefined

/** The case name of `value` in the union `enumName` (`enumCaseNames`: unique within the union); the value alone otherwise. */
function swiftCaseName(enumName: string | undefined, value: string): string {
  const cases = enumName === undefined ? undefined : _enumCases.get(enumName)
  return enumCaseNames(cases?.has(value) === true ? [...cases] : [value], 'swift').get(value)!
}

/**
 * Emit at a position whose native type is `String`: no enclosing enum context (`lang.set(…)` on a union signal, a
 * union-typed seed or return) and no expected type may turn a string literal there into an enum case.
 */
function emitAtStringPosition(emit: () => string): string {
  return withoutEnumContext(() => withExpectedType(undefined, emit))
}

/**
 * Whether the place has a type that says nothing about what a value there is read from: in `show(['a'].map((t) => of(t)))`
 * the list holds texts, whatever `show` takes. A list of numbers does say it: where the place wants fractions, a whole
 * number written in the list is one.
 */
const isPlaceOfResult = (): boolean => _activeEnumType !== undefined || (_expectedType !== undefined && !isListOfNumbers(_expectedType))

/** A string literal in what `emit` writes is a text, whatever union stands around it. */
function withoutEnumContext(emit: () => string): string {
  const prevEnum = _activeEnumType
  _activeEnumType = undefined
  try {
    return emit()
  } finally {
    _activeEnumType = prevEnum
  }
}

/** `EmitContext.asString`: `value` for a native String / [String] parameter (`enum-raw-string.ts`). */
function emitAsStringParameter(value: ExprIR, at: number): string {
  return emitEnumAsString(
    value,
    enumRawStringEnv({
      target: 'swift',
      enums: _enumCases,
      infer: _activeInferCtx,
      componentConsts: _componentValueConstExprs,
      moduleConsts: _moduleConstExprs,
      expr: (e) => emitAtStringPosition(() => emitSwiftExpr(e, at)),
      stringLiteral: swiftStr,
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
let _expectedType: TypeIR | undefined
/** The declared return type of the top-level function being emitted; steers a `return { … }` literal to its named struct. */
let _currentReturnType: TypeIR | undefined
/**
 * Whether a `return` being emitted returns from the function `_currentReturnType` describes, not from a closure nested
 * in it (an arrow clears it): only then is a returned String looked up as that function's enum (`emitSwiftAgainst`).
 */
let _returnsFromTypedFunction = false

/**
 * Run `fn` with the active-enum context set to the enclosing function's
 * declared return type when that type is a known enum, so a returned string
 * literal emits as a case. Restores the previous context — a nested closure
 * inside the returned expression has its own return type.
 */
function withEnumReturnCtx<T>(fn: () => T): T {
  const rt = _currentReturnType === undefined ? undefined : unwrapOptionalType(_currentReturnType)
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

/**
 * `t` when it names an ENUM (a string-literal union, optionally `| undefined`): a value written against it must be
 * emitted against it, or a string literal (`const m: Mode = 'off'`) stays a String the enum position rejects (#4972).
 */
function enumAnnotation(t: TypeIR | undefined): TypeIR | undefined {
  const u = t === undefined ? undefined : unwrapOptionalType(t)
  return u?.kind === 'typeRef' && u.args.length === 0 && _enumNames.has(u.name) ? t : undefined
}

type ConstIR = Extract<DeclIR, { kind: 'value' }>

/** `value`, which is what the constant `d` holds. Its annotation names the struct of an object or a list literal. */
function swiftConstValue(d: ConstIR, value: ExprIR, indent: number): string {
  const steer = d.type !== undefined && (value.kind === 'object' || value.kind === 'array') ? d.type : undefined

  return withExpectedType(steer, () => emitSwiftExpr(value, indent))
}

/**
 * A plain value const as a `let`. The written annotation steers an object/array literal to its named struct (see the
 * `let` statement emit for the two failure shapes it closes). An enum annotation does NOT retype the binding: `const
 * m: Mode = 'off'` is the String it was before #4972, and becomes the case where an enum-typed position reads it
 * (`swiftIntoEnum`). An enum value under a `string` annotation is its raw value.
 */
function emitSwiftValueLet(d: ConstIR, indent: number): string {
  const value = swiftConstValue(d, d.expr, indent)

  return `let ${swiftIdent(d.name)}${keepsWrittenType(d, _enumTyping) ? `: ${swiftType(d.type!)}` : ''} = ${swiftAtStringPosition(d.type, d.expr, value)}`
}

/** A module function or store action where it is named as a value (`ServiceArgumentEmit.outerFunction`). */
const outerFunction = (v: ExprIR): Extract<TypeIR, { kind: 'function' }> | undefined =>
  outerFunctionType(v, _moduleFunctionTypes, (name, ref) => bindingAt(_componentScopes, name, ref, isLocalHere), _activeInferCtx)

/**
 * `value` written into a position typed `expected` (a parameter, prop, struct field, `.set`, signal seed, array
 * element, return): THE funnel for the String → enum boundary (#4972). When `expected` names an enum and `value` does
 * not spell one of its cases (`spellsEnumCase`: a literal case, a module const holding one, a conditional of those, or
 * already the enum), a String value is looked up by its raw value (`enumFromRawValue`); otherwise the value is emitted
 * against `expected` as every typed position is, so a case literal is the case.
 */
function emitSwiftAgainst(expected: TypeIR | undefined, value: ExprIR, indent: number): string {
  const text = swiftIntoEnum(expected, value, indent) ?? swiftAtStringPosition(expected, value, withExpectedType(expected, () => emitSwiftExpr(value, indent)))
  // An always-absent value (`Never?`) where a typed optional is expected takes that type (nil-only.ts).
  if (expected !== undefined && expected.kind !== 'unknown' && nilOnlyKind(expected) === undefined) return swiftAbsentAs(value, text)

  return text
}

/** The key of `obj[index]` emitted against the map's enum key type, or undefined when the map is not keyed by an enum. */
function swiftEnumMapKey(obj: ExprIR, index: ExprIR, indent: number): string | undefined {
  const mapT = unwrapOptionalType(inferType(obj, _activeInferCtx))
  if (mapT.kind !== 'map' || namedEnum(mapT.key, _enumTyping) === undefined) return undefined

  return emitSwiftAgainst(mapT.key, index, indent)
}

/**
 * The value written by `target = value`, for the type of the target: a record, a list, a case of an enum (`r['a'] =
 * 'list-view'`), the text of one (`o.label = mode`, `s += mode`). Undefined where the target has no type.
 */
function swiftWrittenValue(target: ExprIR, op: string, value: ExprIR, indent: number): string | undefined {
  const type = inferType(target, _activeInferCtx)
  if (type.kind === 'unknown') return undefined
  if (op === '=') return emitSwiftAgainst(target.kind === 'index' ? unwrapOptionalType(type) : type, value, indent)

  return op === '+=' ? swiftAtStringPosition(type, value, emitSwiftExpr(value, indent)) : undefined
}

/**
 * An optional enum with a String fallback (`m ?? 'none'`, `m ?? s`) in an enum-typed position: the fallback goes
 * through the String → enum funnel on its own (a non-member literal is the first member, named by a warning), where
 * emitting it against the enum spelled a case the enum does not have (`.none`) and failed to compile.
 */
function swiftIntoEnumFallback(expected: TypeIR, name: string, value: ExprIR, indent: number): string | undefined {
  if (value.kind !== 'logical' || value.op !== '??' || spellsEnumCase(value.right, name, _activeInferCtx)) return undefined
  if (unwrapOptionalType(inferType(value.right, _activeInferCtx)).kind !== 'string') return undefined
  if (namedEnum(inferType(value.left, _activeInferCtx), _enumTyping) !== name) return undefined
  if (coalesceNeverFires(value.left, _activeInferCtx, _hiddenNames) !== null) return emitSwiftExpr(value, indent)
  const left = withExpectedType(expected, () => emitSwiftExpr(value.left, indent))

  return `(${swiftCoalesceOperand(left)} ?? ${swiftCoalesceOperand(emitSwiftAgainst(unwrapOptionalType(expected), value.right, indent))})`
}

/** The raw-value lookup of `emitSwiftAgainst`, or undefined when `value` is not a String reaching an enum position. */
function swiftIntoEnum(expected: TypeIR | undefined, value: ExprIR, indent: number): string | undefined {
  const name = namedEnum(expected, _enumTyping)
  if (name === undefined || spellsEnumCase(value, name, _activeInferCtx)) return undefined
  const fallback = swiftIntoEnumFallback(expected!, name, value, indent)
  if (fallback !== undefined) return fallback
  const t = inferType(value, _activeInferCtx)
  if (unwrapOptionalType(t).kind !== 'string') return undefined
  const known = knownNonMemberString(value, name, _activeInferCtx)
  const w = known === undefined ? undefined : nonMemberEnumWarning(name, known, _enumCases.get(name) ?? [])
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
  const prevExpected = _expectedType
  const prevEnum = _activeEnumType
  _expectedType = undefined
  _activeEnumType = undefined
  let raw: string
  try {
    raw = emitSwiftExpr(value, indent)
  } finally {
    _expectedType = prevExpected
    _activeEnumType = prevEnum
  }
  const first = swiftCaseName(name, _enumCases.get(name)?.values().next().value ?? '')

  return enumFromRawValue('swift', name, first, { text: raw, optional: typeIsOptional(t), wantOptional: typeIsOptional(expected!) })
}

/**
 * An enum-typed `sub` (emitted as `emitted`) where a String is read: its raw value (`list-view`), never the case —
 * `"\(m)"` prints the case NAME (`listView`) and every other String position rejects the enum (enum-string.ts).
 * Undefined when `sub` is not an enum.
 */
function swiftEnumRaw(sub: ExprIR, emitted: string): string | undefined {
  const defaulted = defaultedAsText(sub, _activeInferCtx, _hiddenNames)
  if (defaulted !== undefined) return emitAtStringPosition(() => emitSwiftExpr(defaulted, 0))

  return enumTypeOfExpr(sub) === undefined ? undefined : enumRawValue(emitted, typeIsOptional(inferType(sub, _activeInferCtx)))
}

/** `emitted` for a position typed `expected`: the raw value when that type is a String and the value an enum, and of each element of a list. */
function swiftAtStringPosition(expected: TypeIR | undefined, value: ExprIR, emitted: string): string {
  const own = expected === undefined ? undefined : unwrapOptionalType(expected)
  if (own?.kind === 'string') return swiftEnumRaw(value, emitted) ?? emitted

  const list = own?.kind === 'array' ? listForPlace(value, own.element, (x) => inferType(x, _activeInferCtx), _enumTyping) : undefined

  return list === undefined ? emitted : withExpectedType(own, () => emitSwiftExpr(list, 0))
}

/** A conditional or a `??` of a union of texts and a text, both sides in the one type the choice has (enum-beside-text.ts). */
function swiftEnumOrText(e: ExprIR, indent: number): string | undefined {
  const name = enumTypeOfExpr(e)
  if (name !== undefined) return _activeEnumType === name ? undefined : withExpectedType({ kind: 'typeRef', name, args: [] }, () => emitSwiftExpr(e, indent))
  const texts = choiceAsText(e, _activeInferCtx, _hiddenNames)

  return texts === undefined ? undefined : emitAtStringPosition(() => emitSwiftExpr(texts, indent))
}

/** `e` where a control of the platform takes a String: `<Select value={mode()}>`. */
function swiftTextExpr(e: ExprIR, indent: number): string {
  return swiftAtStringPosition({ kind: 'string' }, e, emitSwiftExpr(e, indent))
}

/**
 * An object literal constructing the struct `structName` (declared field types `fieldT`): any key whose written nil is
 * not the one the struct declares is warned by name (see `nil-kind.ts`). Every struct-literal emit calls this.
 */
function warnStructLiteralNil(structName: string, fields: readonly { name: string; value: ExprIR }[], fieldT: ReadonlyMap<string, TypeIR>): void {
  // Only a DECLARED struct can disagree with the literal: one the compiler synthesized takes its property types from
  // the literals themselves (a merge of rows that omit a key and rows that write \`null\` is its own choice, not the
  // user's, and there is no declaration to annotate).
  if (!_declaredStructs.some((st) => st.name === structName)) return
  const message = structLiteralNilWarning(structName, fields, (name) => fieldT.get(name), (x) => inferType(x, _activeInferCtx), {
    location: sourceLocationOf(fields),
    scope: _activeFunctionName ?? (_activeComponentName !== '' ? _activeComponentName : undefined),
    omitted: [...fieldT.keys()].filter((name) => !fields.some((f) => f.name === name)),
  })
  if (message !== undefined && !_emitWarnings.includes(message)) _emitWarnings.push(message)
}

/** The struct `_expectedType` names, when it accepts the literal's fields (every unset field may be absent). */
function expectedStructFor(fields: readonly { name: string }[]): string | null {
  // An optional position (`o: O | undefined`, `return … as O | undefined`) wants an `O` all the same (#5198).
  const t = _expectedType === undefined ? undefined : unwrapOptionalType(_expectedType)
  if (t === undefined || t.kind !== 'typeRef') return null
  const st = [..._declaredStructs, ..._synthExprStructs].find((s) => s.name === t.name)
  if (st === undefined) return null
  const given = new Set(fields.map((f) => f.name))
  for (const g of given) if (!st.fields.some((f) => f.name === g)) return null
  for (const f of st.fields) if (!given.has(f.name) && !typeAdmitsAbsent(f.type)) return null

  return st.name
}

function withExpectedType<T>(t: TypeIR | undefined, fn: () => T): T {
  const prev = _expectedType
  _expectedType = t
  // An expected type that IS an enum also sets the active-enum context, so a
  // string literal in that position emits as a case. This is the general form
  // of a rewrite that had been added one POSITION at a time — comparison,
  // return, `??` — each time a new position turned up in a real emit. Every
  // remaining position (a struct field, a call argument, an array element)
  // already threads its expected type through here, so hooking it once covers
  // them and any position added later.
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
    _expectedType = prev
    _activeEnumType = prevEnum
  }
}

/**
 * Per-component: every signal name in scope. Used by G1 (TextField
 * two-way binding) to know which `value={x}` attr identifiers match
 * a real \`@State\` declaration that supports SwiftUI's binding-
 * projection (\`$x\`) syntax. Also load-bearing at the call site:
 * `signal()` (zero-arg call) emits as bare `signal` for signal reads.
 */
let _signalNames: Set<string> = new Set()
/**
 * Per-component: binding name → service descriptor for every `service`
 * declaration (services.ts). The read-site rewrites consult it: `accessorReads`
 * (web accessor call → native property), `callRead` (`net()` → `net.isOnline`).
 * Rebuilt at the start of each component, so a name bound to a service in one
 * component can never rewrite a same-named value in another.
 */
let _serviceBindings: Map<string, ServiceDescriptor> = new Map()
/** Plugin-owned module items available to facade consumers and inference. */
let _moduleItems: ExtModuleItem[] = []
/**
 * The component's ASYNC SOURCES in declaration order — every plugin
 * declaration that declares an `asyncState` (`useFetch`, `useQuery`). `<Suspense>` / `<ErrorBoundary>` OR over them.
 */
let _asyncDeclsSwift: DeclIR[] = []
/**
 * Per-component: every function decl name in scope (DeclIR.function —
 * Parser-A). Disambiguates `addTodo()` (function call — keeps parens)
 * from `count()` (signal read — drops parens). Without this set the
 * call-emit can't tell the two shapes apart, since both arrive as
 * `call(callee=identifier, args=[])` in the IR.
 */
let _functionNames: Set<string> = new Set()
/** File-scope helper-function names (module-level, persists across the whole
 * emit) — seeded into each component's `_functionNames` so a `dbl(21)` call
 * resolves as a free-function call regardless of which component emits it. */
let _helperFnNames: Set<string> = new Set()

/** The names a call at module scope resolves as a function call (not a signal read). */
function moduleFunctionNamesSwift(): Set<string> {
  return new Set([..._helperFnNames, ..._moduleViewHelpersSwift.keys(), ..._moduleClosureNames])
}

/** The module-level callables (helpers, view helpers, closure consts) of the component being emitted; empty outside one. */
let _scopeModuleFunctions: ReadonlySet<string> = new Set()
/** What each name means where the active component writes it (scope-resolve.ts). */
let _componentScopes: ComponentScopes | undefined
/** The same for the code outside the components: helpers, constants, stores. */
let _moduleScopes: ComponentScopes | undefined

const isLocalHere = (name: string): boolean => _activeInferCtx.locals.has(name) || _exprInferCtx.locals.has(name)

/** Whose name `name` is where the emit stands (`ownerOfName`). */
const ownerHere = (name: string, ref?: IdentifierIR) => ownerOfName(_componentScopes ?? _moduleScopes, name, ref, isLocalHere)

/** Who has the name that native code writes for the key `key` of `owner`: a key keeps the author's name, a binding can have an own one. */
const ownerOfKey = (key: string, owner: IdentifierIR) => nearestOwner(spellingsOf(key).map((name) => ownerHere(name, owner)))

/** Whether `ref` names a parameter or a local of a nested scope (`InferenceCtx.isNested`). */
function isNestedName(ref: IdentifierIR): boolean {
  const binding = (_componentScopes ?? _moduleScopes)?.find(ref)

  return binding?.kind === 'local' && binding.own !== true
}

/** Whether `ref` is the parameter that holds the component's props: a nearer binding may have its name. */
const isPropsRef = (ref: ExprIR): boolean => ref.kind === 'identifier' && _activePropsParamName !== undefined && ref.name === _activePropsParamName && ownerHere(ref.name, ref) !== 'nested'

/** Whether `ref` is a bare name that the code of a model has: none of the model's own, which are read through `self`. */
const isBareInModel = (ref: IdentifierIR | undefined): boolean => _activeMemberReceiver !== undefined && ref !== undefined && isWritten(ref)

/** The signal or computed that `ref` names where it is written: a nearer parameter or local of its name is another value. */
const isStateRef = (ref: IdentifierIR): boolean => _signalNames.has(ref.name) && !isBareInModel(ref) && !isNestedName(ref)

/** The parameter types of the file's function that `callee` names where it is written. */
const helperParamTypes = (callee: IdentifierIR): readonly TypeIR[] | undefined => (ownerHere(callee.name, callee) === 'module' ? _helperParamTypes.get(callee.name) : undefined)

/** The native service behind `ref`, when that is what the name stands for where it is written. */
const serviceOf = (ref: IdentifierIR) => (isNestedName(ref) ? undefined : _serviceBindings.get(ref.name))

/**
 * The prop that `props.x` reads, or the member that a model's `self.x` does: a property of the struct or the class,
 * written with `self.` where a nearer binding has its name.
 */
function swiftOwnedRead(owner: IdentifierIR, name: string): string {
  return `${ownerOfKey(name, owner) === 'module' ? '' : 'self.'}${swiftIdent(name)}`
}

/**
 * The active component's props when it reads them as `props.x`, and a model's members, which it reads through `self`.
 * Natively each is a property of the struct or the class, so inside it a bare `fmt` names that, and what the module
 * declares under the name is reached through its file-scope alias (`swiftModuleCallableRef`).
 */
let _activeMemberPropNames: ReadonlySet<string> = new Set()
/** Module callables referenced through their alias in this file: each gets one `private let` at file scope. */
let _swiftModuleAliases: Set<string> = new Set()

/**
 * Whether `name` is CALLED where it is read (`ref`, the identifier node, says where): a function in scope, unless the
 * innermost binding of that name there (scope-resolve.ts) is a component binding, a handler's local, a callback
 * parameter or a loop variable that is not itself callable.
 */
function isFunctionInScope(name: string, ref?: IdentifierIR): boolean {
  if (!_functionNames.has(name) || (isBareInModel(ref) && !_scopeModuleFunctions.has(name))) return isCallableLocal(name)
  const binding = bindingAt(_componentScopes ?? _moduleScopes, name, ref, isLocalHere)

  return binding.kind === 'module' || binding.callable || isCallableLocal(name)
}

/**
 * Whether the innermost TYPED binding of `name` (a parameter, a loop variable, a callback parameter, a body local) is a
 * function: `cb()` on a `cb: () => void` parameter is a call, never a signal read (#5161). The inference locals are
 * scoped like the source (set where the binding is introduced, restored where it ends), so a parameter named like a
 * signal is called inside its function and the signal is read outside it.
 */
function isCallableLocal(name: string): boolean {
  return typeIsFunctionOrOptionalFunction(typeOfLocal(name))
}

/** The type of the innermost TYPED binding of `name`. A callback parameter is seeded into the active context only (`emitSwiftMemberCallArgs`); a parameter into both. */
const typeOfLocal = (name: string): TypeIR | undefined => _activeInferCtx.locals.get(name) ?? _exprInferCtx.locals.get(name)

/**
 * The alias of a file-scope constant: a second name for the value, or for the variable where the value changes in place
 * (a `let`, a map or a set, which are values in Swift).
 */
function swiftValueAlias(name: string): string {
  const md = _moduleConsts.get(name)
  const type = md === undefined || !isSwiftVar(md) ? undefined : md.type.kind === 'unknown' ? _moduleConstTypes.get(name) : md.type
  if (type === undefined) return `private let ${moduleAliasName(name)} = ${swiftIdent(name)}`

  return `private var ${moduleAliasName(name)}: ${swiftType(type)} { get { ${swiftIdent(name)} } set(pyreonValue) { ${swiftIdent(name)} = pyreonValue } }`
}

/**
 * The file-scope alias declaration. A function or closure const is bound by reference; a view helper (an opaque
 * `some View` result, which a stored property cannot hold) gets a forwarding view function instead.
 */
function swiftModuleAlias(name: string): string {
  const vh = _moduleViewHelpersSwift.get(name)
  // A helper function: a forwarding `func` with the helper's own parameters, so a call that leaves a defaulted
  // parameter out still builds (a `let` alias is a closure value, which has no default arguments).
  const fn = vh === undefined ? _helperDecls.get(name) : undefined
  if (fn !== undefined && fn.async !== true) {
    const ret = fn.returnType.kind === 'unknown' ? '' : ` -> ${swiftType(fn.returnType)}`
    const throwing = _swiftThrowingFns.hasHelper(name)
    const call = `${throwing ? 'try ' : ''}${swiftIdent(name)}(${fn.params.map((p) => swiftIdent(p.name)).join(', ')})`
    const discardable = nilOnlyKind(fn.returnType) !== undefined ? '@discardableResult ' : ''

    return `${discardable}private func ${moduleAliasName(name)}(${swiftFunctionParams(fn)})${throwing ? ' throws' : ''}${ret} { ${call} }`
  }
  if (vh === undefined) return swiftValueAlias(name)
  const params = vh.params.map((p, i) => `_ a${i}: ${swiftFunctionParamType(p.type, p.name, [vh.body, vh.block])}`).join(', ')
  const args = vh.params.map((_, i) => `a${i}`).join(', ')

  return `@ViewBuilder private func ${moduleAliasName(name)}(${params}) -> some View { ${swiftIdent(name)}(${args}) }`
}

/** The file-scope alias of a module callable or constant a prop or a `View` member hides (`__pyreonFn_fmt`). */
const moduleAliasName = (name: string): string => `__pyreonFn_${name}`

/**
 * Whether `x` names a view helper where it is written: a component's own, or a module one no closer binding shadows
 * there (a signal, a handler's local, a callback parameter of the same name is read instead).
 */
function isViewHelperRefSwift(x: ExprIR): x is Extract<ExprIR, { kind: 'identifier' }> {
  if (x.kind !== 'identifier' || !_viewHelpersSwift.has(x.name)) return false

  return !_scopeModuleFunctions.has(x.name) || isFunctionInScope(x.name, x)
}

/**
 * How a reference to a module callable is spelled at `ref`: its own name, or its file-scope alias when a prop of the
 * component (a stored property of the struct) has the same name. Swift resolves a bare name to the member first and
 * does not fall back to the free function, so `props.fmt + fmt()` emitted as `fmt + fmt()` failed to compile.
 */
function swiftModuleCallableRef(ref: IdentifierIR): string {
  // A helper or a module constant named like a SwiftUI `View` member (`hidden`, `padding`, `opacity`, …) is captured by
  // that member inside the component's struct, as a prop is (`swiftui-view-members.ts`). One named `self` would be the
  // struct itself, in backticks too.
  const native = nativeNames(ref.name)
  if (
    (_activeMemberPropNames.has(native) || (_componentScopes !== undefined && (SWIFTUI_VIEW_MEMBERS.has(native) || native === 'self'))) &&
    (_scopeModuleFunctions.has(ref.name) || _moduleConsts.has(ref.name)) &&
    ownerHere(ref.name, ref) === 'module'
  ) {
    _swiftModuleAliases.add(ref.name)

    return moduleAliasName(ref.name)
  }

  return swiftIdent(ref.name)
}

/** File-scope helper name → return type, assigned onto each component's infer
 * ctx so a computed over a helper call infers its return type (not `Any`). */
let _helperReturns: Map<string, TypeIR> = new Map()
/** The file-scope helpers by name (what `EmitContext.helperLiteral` reads). */
let _helperDecls: Map<string, Extract<DeclIR, { kind: 'function' }>> = new Map()
/** The file-scope `const`s and `let`s by name, those a sibling exports included; rebuilt per file. */
let _moduleConsts: ReadonlyMap<string, ModuleDeclIR> = new Map()
/** File-scope `const`/`let` name → type (`InferenceCtx.moduleConsts`); rebuilt per file. */
let _moduleConstTypes: Map<string, TypeIR> = new Map()
/** Top-level helper name → its parameter types; steers an object-literal ARGUMENT to the parameter's named struct. */
let _helperParamTypes: Map<string, TypeIR[]> = new Map()
/**
 * Names of ZERO-ARG functions in scope (file-scope helpers + component-scope
 * `const f = () => …` decls). Used ONLY by the text/child-interpolation path,
 * to CALL a bare reference: `<Text>{shout}</Text>` where `const shout = () =>
 * raw().toUpperCase()`.
 *
 * On web that child is an ACCESSOR — Pyreon renders `shout()`. Natively there
 * is no accessor concept (the body re-runs), so the equivalent is the call.
 * Emitting the bare name instead interpolates the FUNCTION: swiftc only warns
 * ("string interpolation produces a debug description for a function value")
 * and renders garbage, while kotlinc hard-errors ("function invocation
 * 'shout()' expected") — so one shared source built on iOS and did not build
 * on Android, with nothing said at emit time.
 *
 * A bare SIGNAL child (`{raw}`) already worked, which is what made this
 * invisible: the two shapes look identical in the source and only one of them
 * was handled. Deliberately NOT applied in prop position — `onPress={handler}`
 * passes a reference and must stay one. Arity zero only: a bare reference to a
 * function that takes arguments is not an accessor.
 */
let _zeroArgFnNames: Set<string> = new Set()
/** File-scope half of `_zeroArgFnNames`, re-seeded per component. */
let _zeroArgHelperNames: Set<string> = new Set()
/** Per-component: the parameters each function in scope takes (`handler-call.ts`). */
let _fnParameters: FunctionParameters = new Map()
/** File-scope half of `_fnParameters`. */
let _helperParameters: FunctionParameters = new Map()
/**
 * Per-component: set to true when the component declares any router
 * hook (`useNavigate()` / `useParams()`). When set, the View struct
 * gains `@Environment(\.pyreonRouter) private var pyreonRouter:
 * PyreonRouter?` so the hook calls can pass the active router through
 * to the runtime functions (which take `router:` as a parameter —
 * SwiftUI Environment isn't readable from free functions directly).
 */
let _usesRouter = false
/**
 * Per-component: set to true when the component declares `useColorScheme`.
 * When set, the View struct gains `@Environment(\.colorScheme) private
 * var pyreonColorScheme: ColorScheme` so the computed property emit can
 * read it. Same constraint as @Environment(\.pyreonRouter) — env reads
 * aren't available at stored-let init time, hence the computed-property
 * wrapper.
 */
let _usesColorScheme = false
/**
 * Per-component: set to true when the component declares `useSizeClass`.
 * When set, the View struct gains `@Environment(\.horizontalSizeClass)
 * private var pyreonSizeClass: UserInterfaceSizeClass?` so the computed
 * property emit can read it. Same @Environment-init constraint as
 * `_usesColorScheme`.
 */
let _usesSizeClass = false
/**
 * C5.2: per-component map from router-decl name → its routes array.
 * Populated at the start of each `emitSwiftComponent` from the
 * `kind: 'router'` decls that carry routes. `emitSwiftRouterProvider`
 * reads this to emit the `.navigationDestination(for:)` block — the
 * router-attr value gives the name (e.g. `router={appRouter}`); we
 * look up `_routerRoutes.get('appRouter')` to find the route list.
 *
 * Empty for routerless components AND for C4-style scaffold routers
 * (no `routes` config in source). In both cases the existing
 * RouterProvider emit shape (bare content closure) is preserved —
 * additive, back-compat.
 */
let _routerRoutes: Map<string, RoutePlan> = new Map()
/** #4060: router-decl name → its `tabs` (per-tab back stacks), when any. */
let _routerTabs: Map<string, RouterTabIR[]> = new Map()
/** The routers with global `beforeEach` guards, whose root pages the runtime judges (`rootRefused`). */
let _guardedRouters: Set<string> = new Set()

/**
 * #4060: set while emitting the content of a `<RouterProvider>` whose router
 * has `tabs`. `<Tabs router>` lowers to `PyreonRouterTabs` and records the tab
 * being emitted in `tab`, so a `<RouterView />` inside a `<Tab>` becomes THAT
 * tab's `PyreonTabStack`.
 */
let _activeRouterTabsSwift: {
  routerName: string
  routerExpr: string
  routes: RoutePlan
  tabs: RouterTabIR[]
  tab: RouterTabIR | null
} | null = null

/**
 * R1.1 — when emitting the content of a `<RouterProvider router={r}>` whose
 * router-decl carries routes, the inner `<RouterView />` becomes the
 * NavigationStack initial body. SwiftUI's NavigationStack renders its
 * body content as the INITIAL view; `.navigationDestination` only fires
 * for PUSHED paths. Without this rewrite the body is `RouterView()` =
 * `EmptyView()` → iOS apps launch BLANK.
 *
 * Set per-RouterProvider emit. `emitSwiftRouterView` reads it: if non-null,
 * emit the home-route component's invocation instead of `RouterView()`.
 * Cleared after the children are emitted.
 */
let _activeHomeRouteSwift: string | null = null

/**
 * Phase 3 (nested routes) — names of components used as LAYOUT parents
 * (they appear in some route's `layoutChain`). A layout component is emitted
 * as a generic `struct X<Content: View>: View` with a `@ViewBuilder content`
 * slot, and its internal `<RouterView />` becomes `content()`. Computed once
 * per `emitSwift` call (pre-pass over all components' router decls), read by
 * `emitSwiftComponent`.
 */
let _layoutComponentNames: Set<string> = new Set()
/** True while emitting a layout component's body, so its `<RouterView />`
 * emits `content()` (the child slot) instead of the scaffold `RouterView()`. */
let _emittingLayoutComponentSwift = false

/** Index declared structs by shape: the first of a shape names it. */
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
 * Render the prop types of `components`, in order, so each inline shape has its name; returns the structs each component
 * declares. Slots are skipped: their parameter types render in the component's own slot handling.
 */
function namePropShapes(components: readonly ComponentIR[]): Map<string, SwiftSynthCtx> {
  return new Map(
    components.map((c) => {
      const synth: SwiftSynthCtx = { componentName: c.name, structs: [] }
      const slotNames = new Set(slotPropsOf(c).map((slot) => slot.name))
      for (const p of c.props) if (!slotNames.has(p.name)) swiftType(p.type, synth, p.name)

      return [c.name, synth]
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
 * Emit-time warnings. Populated by walled-tag emit (Suspense /
 * ErrorBoundary / KeepAlive) when a feature-bearing prop (e.g.
 * `fallback`) is silently dropped on this target. Module-level to
 * avoid threading a warnings parameter through every emit function;
 * reset + returned by `emitSwift()`.
 *
 * Phase 3 of the 2026-06-05 native-readiness gap-fix: stop the silent
 * drop. The walled emit STILL renders children (the existing behaviour
 * — apps' inner content always shows), but a user-visible diagnostic
 * surfaces the dropped feature so silent divergence from web becomes
 * loud at compile time.
 */
let _emitWarnings: string[] = []
/** Canonical font name → iOS PostScript name (asset-pipeline arc PR-1.4). */
let _fontMap: Record<string, string> = {}
/**
 * Module-level `const X = <string|number|boolean literal>` bindings,
 * name → value. Lets a static-attr reader resolve a const-ref attr
 * (`<Image src={API_URL}>`, `<WebView src={chartUrl}>`) to its literal
 * at emit time — so the canonical pattern of naming a URL/constant once
 * works on native, not just an inline literal. `let` (mutable) bindings
 * are excluded (could change), as are non-literal inits (`const x = f()`)
 * — those fall through to the existing "needs static" emit path.
 */
let _constStringMap: Map<string, string | number | boolean> = new Map()
/** Module-level const name → its initializer IR (the chart-host literal adapters resolve a typed const through it). */
let _moduleConstExprs: Map<string, ExprIR> = new Map()
/**
 * Per-COMPONENT const-string map — component-body `const` literal bindings
 * (+ transitive aliases) so `readStaticAttr` resolves `<Image src={logo}>`
 * where `logo` is a component-scope const, not just a module-level one. Set
 * at the top of each `emitSwiftComponent`; consulted by `readStaticAttr`
 * after `_constStringMap`.
 */
let _componentConstMap: Map<string, string | number | boolean> = new Map()
/** The literal of the `const` that `ref` names: the module's, or one of the component's own. */
function constLiteral(ref: IdentifierIR): string | number | boolean | undefined {
  switch (ownerHere(ref.name, ref)) {
    case 'module':
      return _constStringMap.get(ref.name)
    case 'own':
      return _componentConstMap.get(ref.name)
    case 'nested':
      return undefined
  }
}

/**
 * Component-scope `const` whose initializer is an OBJECT LITERAL → its field
 * names. The literal's struct (`__ObjN`) is synthesized at EMIT time, so
 * `inferType` answers `unknown` for the binding — which left the spread
 * planner unable to tell an override from an ADDED key for the commonest
 * source of all, an un-annotated object const.
 */
let _componentObjectConsts: Map<string, Set<string>> = new Map()
/**
 * Per-component: value-const name → its full ExprIR. Component-body value
 * consts (`const base = 10`) emit as body-local `let`s in the ViewBuilder
 * (a stored property can't reference @State at init), so a STRUCT-LEVEL
 * computed property that references one (`computed(() => base + 5)` →
 * `private var n: Int { base + 5 }`) can't see it → `swiftc -typecheck`
 * fails with `cannot find 'base' in scope`. We fix that by INLINING the
 * value-const's expression into the computed's emitted body (`{ 10 + 5 }`),
 * via `substituteMatching`. Kotlin has no such bug — there the const
 * `val` and the `derivedStateOf` computed live in the same Composable
 * body (in scope), so this is a Swift-only inline.
 */
let _componentValueConstExprs: Map<string, ExprIR> = new Map()
/** The same constants as they are declared. */
let _componentConsts: Map<string, ConstIR> = new Map()

/**
 * The current component's inference ctx, exposed to `emitSwiftExpr` (which
 * doesn't take it as a param) so the binary case can coerce a mixed
 * Int×Double operand pair. Set per `emitSwiftComponent`; an empty ctx
 * otherwise (literal operands still self-type). */
/** The names of this file that mean more than one thing (hidden-names.ts). */
let _hiddenNames: ReadonlySet<string> = new Set()
let _activeInferCtx: ReturnType<typeof buildInferenceCtx> = emptyInferenceCtx()

/** 'double' / 'int' / 'other' for an expr, via the active inference ctx. */
/**
 * A value stored into an INTEGER struct field (see integer-field-coercion.ts): a whole-valued Double converts
 * through `pyreonInt(…)` (`Date.now()` in integer milliseconds), any other Double is named. Everything else is `raw`.
 */
function swiftIntoIntegerField(
  structName: string,
  field: string,
  ft: TypeIR | undefined,
  value: ExprIR,
  raw: string,
): string {
  if (ft === undefined || !typeWantsInteger(ft) || numericFloatness(value) !== 'double') return raw
  if (isDateNowCall(value)) return 'Int(Date().timeIntervalSince1970 * 1000)'
  // `pyreonInt`, not `Int(…)`: `Int(_:)` traps on the NaN / ±Infinity a `Math.floor(x / 0)` can reach.
  if (isWholeValued(value, (x) => numericFloatness(x) === 'int')) return `pyreonInt(${raw})`
  const w = fractionalIntoIntegerFieldWarning(structName, field, 'Swift')
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)

  return raw
}

/** A spread override (`{ ...t, id: … }`) of the SOURCE struct's field, coerced into that field's type like an init argument. */
function swiftSpreadOverride(source: ExprIR, f: { name: string; value: ExprIR }, indent: number): string {
  const st = inferType(source, _activeInferCtx)
  const base = st.kind === 'union' ? st.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined') : st
  if (base?.kind !== 'typeRef') return emitSwiftExpr(f.value, indent)
  const def =
    _declaredStructs.find((s) => s.name === base.name) ?? _synthExprStructs.find((s) => s.name === base.name)
  const ft = def?.fields.find((x) => x.name === f.name)?.type

  return swiftIntoIntegerField(base.name, f.name, ft, f.value, emitSwiftAgainst(ft, f.value, indent))
}

/**
 * The binding a Swift `for … in` loop declares: the loop variable, or `_` when the emitted body never names it.
 * swiftc warns "immutable value 'i' was never used" for every counted loop whose body ignores the counter
 * (`for (let i = 0; i < n; i++) retry()`), and the warning reaches every app that compiles the output. Decided on the
 * EMITTED body text, so whatever lowering produced the body, a mention keeps the name: a false "mentioned" (the name
 * inside a string literal, a same-named member) only keeps a binding, it can never drop one the body reads.
 */
function swiftLoopBinding(item: string, body: string): string {
  const ident = swiftIdent(item)
  const escaped = ident.replace(/[.*+?^${}()|[\]\\`]/g, '\\$&')
  return new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`).test(body) ? ident : '_'
}

function numericFloatness(e: ExprIR): 'double' | 'int' | 'other' {
  const t = inferType(e, _activeInferCtx)
  // The `Double`/`Float` ALIAS arrives as an unresolved typeRef (a param
  // annotated `: Double` infers typeRef, not number+float) — it is exactly
  // as float as a resolved float number, and missing it defeated the
  // Int×Double coercion for every alias-annotated operand (the charts
  // engine's `step * i` tick loop).
  if (t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float')) return 'double'
  if (t.kind !== 'number') return 'other'

  return t.float === true ? 'double' : 'int'
}

/**
 * The positioned-search forms of a JS method — `indexOf` / `includes` with a
 * `fromIndex`, `startsWith` with a `position`, `endsWith` with an
 * `endPosition`, and `split` with a `limit` — as an immediately-applied
 * closure, so the receiver and the position are each evaluated ONCE and the
 * JS clamping rules can be spelled out:
 *
 *   - an ARRAY `fromIndex` counts from the end when negative, clamped to 0;
 *   - a STRING position is clamped to `[0, length]` (JS ToIntegerOrInfinity +
 *     clamp), so a negative one searches from the start;
 *   - a negative `split` limit means "no limit" (JS ToUint32 wraps it).
 *
 * The searched-for value is emitted inline, in its native call, so it keeps
 * the contextual typing the 1-argument forms rely on (`firstIndex(of: 1)` on a
 * `[Double]`). Null — the caller names the shape — when the receiver is
 * optional (the closure would bind an optional) or of an unknown kind.
 */
function swiftPositionedSearch(
  method: 'indexOf' | 'includes' | 'startsWith' | 'endsWith' | 'split',
  recvKind: MethodReceiver | undefined,
  e: Extract<ExprIR, { kind: 'call' }>,
  argExprs: readonly string[],
): string | null {
  if (e.callee.kind !== 'member' || e.callee.optional === true) return null
  if (recvKind !== 'array' && recvKind !== 'string') return null
  if (typeIsOptional(inferType(e.callee.object, _activeInferCtx))) return null
  const obj = emitSwiftExpr(e.callee.object, 0)
  const x = argExprs[0]!
  const posArg = e.args[1]!
  // A fractional position is the web's ToIntegerOrInfinity of it (NaN is 0, ±Infinity saturates): `Int(_:)` trapped.
  const pos = isFloatTypeIR(inferType(posArg, _activeInferCtx))
    ? `pyreonSliceIndex(${argExprs[1]!})`
    : argExprs[1]!
  if (recvKind === 'array') {
    if (method !== 'indexOf' && method !== 'includes') return null
    const found =
      method === 'indexOf'
        ? `__pyRecv[__pyFrom...].firstIndex(of: ${x}) ?? -1`
        : `__pyRecv[__pyFrom...].contains(${x})`

    return (
      `{ () -> ${method === 'indexOf' ? 'Int' : 'Bool'} in let __pyRecv = ${obj}; let __pyPos = ${pos}; ` +
      `let __pyFrom = __pyPos < 0 ? max(0, __pyRecv.count + __pyPos) : min(__pyPos, __pyRecv.count); return ${found} }()`
    )
  }
  // A STRING position and the result are UTF-16 offsets (JavaScript's, and `.length`'s via `utf16.count`) — the
  // runtime helpers count code units, where `String.Index` arithmetic counts Characters.
  switch (method) {
    case 'indexOf':
      return `pyreonIndexOf(${obj}, ${x}, ${pos})`
    case 'includes':
      return `(pyreonIndexOf(${obj}, ${x}, ${pos}) >= 0)`
    case 'startsWith':
      return `pyreonStartsWith(${obj}, ${x}, ${pos})`
    case 'endsWith':
      return `pyreonEndsWith(${obj}, ${x}, ${pos})`
    case 'split':
      return (
        `{ () -> [String] in let __pyParts = ${obj}.components(separatedBy: ${x}); let __pyLimit = ${pos}; ` +
        `return __pyLimit < 0 ? __pyParts : Array(__pyParts.prefix(__pyLimit)) }()`
      )
  }
}

/**
 * A helper function's PARAMETER type: an inline object shape names the struct
 * its call-site literal resolves to (see `namedInlineParamType`) instead of the
 * context-free tuple `swiftType` falls back to.
 */
function swiftParamType(t: TypeIR): string {
  return swiftType(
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
  )
}

/** Calls whose result is discarded (a statement's own expression, a `forEach` callback's expression body). */
const _discardedSwift = new WeakSet<ExprIR>()

/**
 * `xs.reverse()`, `xs.push(v)`, `o.items.sort(cmp)` … on a place: the place changes in place, and the call gives the
 * web's result (`push` / `unshift` the new length, `pop` / `shift` the removed element or `nil`, `reverse` / `sort` /
 * `fill` the array). A Swift array is a value, so the place is written directly (the local is a `var`, parse.ts).
 * `undefined` leaves the call to the method arms (a receiver that is not a place, a shape those arms name).
 */
function emitSwiftInPlace(c: InPlaceCall): string | undefined {
  const { e, prop, obj } = c
  if (e.callee.kind !== 'member') return undefined
  const receiver = e.callee.object
  const discarded = _discardedSwift.has(e) || discardedCalls.has(e)
  const gate = inPlaceGate(c, 'Swift', describeAccess, swiftLetIsVar)
  if (gate === 'copy') warnSwiftCopiedReceiver(e, discarded)
  else if (gate !== 'go' && gate !== 'skip' && gate !== '' && !_emitWarnings.includes(gate)) _emitWarnings.push(gate)
  if (gate !== 'go') return undefined
  if (!isInPlaceReceiver(receiver, (x) => inferType(x.object, _activeInferCtx).kind === 'array')) return undefined
  let args = c.argExprs
  if (prop === 'push' || prop === 'unshift') {
    // Each added value must fit the element (`fits`); the check may widen an integer literal into a `Double` array.
    warnPushFit(receiver, e.args, _exprInferCtx)
    args = e.args.map((a, i) => emitSwiftAgainst(argumentTypes(e)?.[i], a, c.indent))
  }
  const lowered = swiftInPlaceForm(c, args)
  if (lowered === undefined) return undefined
  if (discarded) return lowered.stmt
  // `pop` / `shift` give the removed element, or `nil` on an empty array, as the web's `undefined`.
  if (prop === 'pop') return `${obj}.popLast()`
  if (prop === 'shift') return `(${obj}.isEmpty ? nil : ${obj}.removeFirst())`

  return `{ ${lowered.stmt}; return ${lowered.value!} }()`
}

/**
 * `reverse` / `sort` / `fill` on a place that is not a local `var` keeps its copying form: named where it differs from
 * the web (in-place-methods.ts). A `sort` statement is not: its form is the mutating `sort(by:)` (`emitSwiftStatement`).
 */
function warnSwiftCopiedReceiver(e: Extract<ExprIR, { kind: 'call' }>, discarded: boolean): void {
  if (e.callee.kind !== 'member') return
  const prop = e.callee.property
  if ((prop !== 'reverse' && prop !== 'sort' && prop !== 'fill') || !copyingShape(e, prop)) return
  if (discarded && prop === 'sort') return
  const root = receiverRootName(e.callee.object)
  if (root === undefined) return
  const w = copiedReceiverWarning(prop, describeAccess(e.callee.object), 'Swift', discarded, root === _activePropsParamName)
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/** The `Map` / `Set` methods that change the receiver. */
const COLLECTION_WRITE_METHODS: ReadonlySet<string> = new Set(['set', 'add', 'delete', 'clear'])

/** Whether a body `let` is emitted as a Swift `var` (`emitSwiftStatement`): an in-place method may change it. */
function swiftLetIsVar(s: Extract<StatementIR, { kind: 'let' }>): boolean {
  return s.mutable === true || s.expr.kind === 'new-collection' || propertyWrittenLocals.has(s) || judgedCollectionLets.has(s)
}

/**
 * A `Map` / `Set` local changed through `set` / `add` / `delete` / `clear` that stays a Swift `let`: the ownership
 * check could not tell it holds a collection, so it could not prove the write, and a `var` could then change a copy
 * with no sign of it (#5172, #5340). A compile error that names the local, never a silent build failure or a copy.
 */
function warnUnjudgedCollectionLet(s: Extract<StatementIR, { kind: 'let' }>, kw: 'var' | 'let'): void {
  if (kw === 'var' || !collectionWrittenLets.has(s)) return
  const t = inferType(s.expr, _activeInferCtx)
  if (t.kind !== 'map' && t.kind !== 'set') return
  throw thrownIn(s.expr, new Error(unjudgedCollectionWarning(s.name, t.kind === 'map' ? 'Map' : 'Set')))
}

/** The Swift statement of an in-place call on a place, and the value the web's call gives. */
function swiftInPlaceForm(c: InPlaceCall, args: readonly string[]): InPlaceForm | undefined {
  const { obj } = c
  switch (c.prop) {
    case 'push':
    case 'unshift': {
      if (args.length === 0) return undefined
      const [one, many] =
        c.prop === 'push'
          ? [`${obj}.append(${args[0]!})`, `${obj}.append(contentsOf: [${args.join(', ')}])`]
          : [`${obj}.insert(${args[0]!}, at: 0)`, `${obj}.insert(contentsOf: [${args.join(', ')}], at: 0)`]

      return { stmt: args.length === 1 ? one : many, value: `${obj}.count` }
    }
    case 'pop':
      return args.length === 0 ? { stmt: `_ = ${obj}.popLast()`, value: undefined } : undefined
    case 'shift':
      return args.length === 0 ? { stmt: `if !${obj}.isEmpty { ${obj}.removeFirst() }`, value: undefined } : undefined
    case 'reverse':
      return args.length === 0 ? { stmt: `${obj}.reverse()`, value: obj } : undefined
    case 'fill':
      return args.length === 1 ? { stmt: `${obj} = Array(repeating: ${args[0]!}, count: ${obj}.count)`, value: obj } : undefined
    case 'sort': {
      const cmp = sortComparator(c.e)
      if (cmp === undefined) return undefined
      const ps = cmp.params.map((p) => swiftIdent(p)).join(', ')

      return { stmt: `${obj}.sort(by: { ${ps} in (${emitSwiftOrder(cmp, c.e, c.indent)}) < 0 })`, value: obj }
    }
    default:
      return undefined
  }
}

/**
 * A function's parameter type. A function-typed parameter the body does anything with but call directly is
 * `@escaping`: a closure that captures it (`let g = { cb() }`), a field or local that stores it, or another function it
 * is passed to may keep it, and Swift rejects that for a non-escaping parameter ("escaping closure captures
 * non-escaping parameter"). One that is only called stays non-escaping, Swift's default. An optional function type is
 * escaping already, and the attribute is not allowed on it.
 */
function swiftFunctionParamType(t: TypeIR, name: string, body: unknown): string {
  const rendered = swiftParamType(t)

  return t.kind === 'function' && paramEscapes(name, body) ? `@escaping ${rendered}` : rendered
}

/** The type of an initializer's parameter that a property keeps, for the property's own type `t`, rendered. */
const swiftStoredParamType = (t: TypeIR, rendered: string): string => (t.kind === 'function' ? `@escaping ${rendered}` : rendered)

/**
 * Whether the parameter `name` is used in `body` (any IR: statements, expressions, a view block) other than as the
 * callee of a direct call outside every closure. A use inside an arrow, as a value, or a rebinding all count; a shadowing
 * inner binding is not told apart, which only adds an `@escaping` that is never wrong.
 */
function paramEscapes(name: string, body: unknown): boolean {
  const visit = (node: unknown, inClosure: boolean): boolean => {
    if (Array.isArray(node)) return node.some((n) => visit(n, inClosure))
    if (node === null || typeof node !== 'object') return false
    const n = node as { kind?: unknown; name?: unknown; callee?: unknown }
    if (n.kind === 'identifier' && n.name === name) return true
    const closure = inClosure || n.kind === 'arrow'
    for (const [key, value] of Object.entries(node)) {
      const directCallee =
        !closure && n.kind === 'call' && key === 'callee' &&
        (value as { kind?: unknown; name?: unknown }).kind === 'identifier' &&
        (value as { name?: unknown }).name === name
      if (!directCallee && visit(value, closure)) return true
    }

    return false
  }

  return visit(body, false)
}

/** number+float OR the source-spelled `Double`/`Float` alias typeRef. */
function isFloatTypeIR(t: TypeIR): boolean {
  return (
    (t.kind === 'number' && t.float === true) ||
    (t.kind === 'typeRef' && (t.name === 'Double' || t.name === 'Float'))
  )
}

/**
 * Methods whose FIRST callback param IS the array element, so the emit can
 * bind that param to the receiver's element type while emitting the closure.
 * Excludes `.reduce`/`.sort` (the element is NOT the 1st param there).
 */
const ELEMENT_FIRST_CALLBACK_METHODS = new Set([
  'map',
  'filter',
  'forEach',
  'find',
  'findLast',
  'findIndex',
  'some',
  'every',
  'flatMap',
])

/**
 * Emit a member-call's args, temporarily binding an element-callback's first
 * arrow param to the receiver's element type in `_activeInferCtx.locals`. A JS
 * `.map((x) => …)` param `x` is neither a signal nor a const, so inside the
 * closure it otherwise infers `unknown` — which makes `numericFloatness(x)`
 * return `'other'` and DEFEATS the Int×Double coercion (`x * 1.5` emits bare,
 * a Swift "cannot convert value of type 'Int' to expected argument type
 * 'Double'"). Binding `x → element` makes the coercion fire (`Double(x) * 1.5`)
 * AND fixes any other body inference that reads the param. Restored after via
 * try/finally, so nested/sibling closures (`a.map(x => b.map(x => …))`) each
 * see their own element type. Only fires for an ARRAY receiver + an arrow with
 * ≥1 param. Swift-only (Kotlin auto-promotes Int×Double arithmetic).
 */
function emitSwiftMemberCallArgs(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string[] {
  const callee = e.callee
  const cb = e.args[0]
  const valueTypes = argumentTypes(e)
  if (valueTypes !== undefined) return e.args.map((a, i) => swiftTypedArgument(a, valueTypes[i], indent))
  markForEachBodyDiscarded(e, _discardedSwift)
  if (
    callee.kind === 'member' &&
    ELEMENT_FIRST_CALLBACK_METHODS.has(callee.property) &&
    cb !== undefined &&
    cb.kind === 'arrow' &&
    cb.params.length >= 1
  ) {
    const recvT = inferType(callee.object, _activeInferCtx)
    // Typed in BOTH contexts (`withSwiftLocals`): a narrowing over the element (`v !== undefined && v.length > 1`,
    // #5078) reads the expression context.
    if (recvT.kind === 'array') return withSwiftLocals([[cb.params[0]!, recvT.element]], () => e.args.map((a) => emitSwiftExpr(a, indent)))
  }
  // `reduce((acc, el) => …, seed)` — the element is the SECOND param and the
  // accumulator the first, so the element-first seeding above misses it and
  // `s + m.qty * RATE` emitted a bare `Int * Double`. Bind the element to the
  // receiver's element type and the accumulator to the seed's type (the
  // element's, when seedless — JS seeds from `arr[0]`).
  if (
    callee.kind === 'member' &&
    callee.property === 'reduce' &&
    cb !== undefined &&
    cb.kind === 'arrow' &&
    cb.params.length >= 2
  ) {
    const recvT = inferType(callee.object, _activeInferCtx)
    if (recvT.kind === 'array') {
      const seed = e.args[1]
      const accT = seed !== undefined ? inferType(seed, _activeInferCtx) : recvT.element

      return withSwiftLocals([[cb.params[0]!, accT], [cb.params[1]!, recvT.element]], () => e.args.map((a) => emitSwiftExpr(a, indent)))
    }
  }

  return e.args.map((a) => emitSwiftExpr(a, indent))
}

/** What the comparator of `list.sort(…)` gives. Two elements of any type are read as such: `String(a) < String(b)`. */
function emitSwiftOrder(comparator: Extract<ExprIR, { kind: 'arrow' }>, { callee }: Extract<ExprIR, { kind: 'call' }>, indent: number): string {
  const type = callee.kind === 'member' ? unwrapOptionalType(inferType(callee.object, _activeInferCtx)) : undefined
  const elements = type?.kind === 'array' && isAny(type.element) ? comparator.params.map((p): [string, TypeIR] => [p, type.element]) : []

  return withSwiftLocals(elements, () => emitSwiftExpr(comparator.body, indent))
}

/** Test/debug-only helper to read accumulated warnings without
 *  going through the full emit pipeline. Returns a copy. */
export function _peekSwiftEmitWarnings(): string[] {
  return _elementNames.inMessages(_emitWarnings)
}

/** Whether Swift has no type for a value of `type`, which is written `annotation`. A value of several kinds is an `Any?` on purpose. */
const isUntyped = (annotation: string, type: TypeIR): boolean => swiftAnnotationIsUntyped(annotation) && !isAny(type) && !fullyKnown(type)

/** A computed property's Swift type text, warned when it still contains `Any` (#5212) for a value nobody could type. */
function untypedComputedCheck(
  d: { name: string; type?: TypeIR | undefined; expr?: ExprIR | undefined; body?: readonly StatementIR[] | undefined },
  annotation: string,
  ctx: InferenceCtx,
  type: TypeIR,
): string {
  if (isUntyped(annotation, type)) {
    const w = untypedComputedWarning(d.name, d.type, annotation, declaredTypeCanFill(d, ctx))
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }

  return annotation
}

/** Internal: called by walled-tag emit to record a silent-drop. */
export function _pushSwiftEmitWarning(msg: string): void {
  _emitWarnings.push(msg)
}

/** Convert integer arguments when a known signature requires fractional number storage. */
function swiftTypedArgument(arg: ExprIR, expected: TypeIR | undefined, indent: number): string {
  // Through the parameter's type, like every other typed position: a string literal into an enum parameter is a case
  // (`show(.on)`), a String is looked up by its raw value (`emitSwiftAgainst`).
  const text = emitSwiftAgainst(expected, arg, indent)
  if (expected === undefined) return text
  const actual = inferType(arg, _activeInferCtx)
  if (
    expected.kind === 'number' &&
    expected.float === true &&
    actual.kind === 'number' &&
    actual.float !== true
  )
    return `Double(${text})`
  if (
    expected.kind === 'array' &&
    expected.element.kind === 'number' &&
    expected.element.float === true &&
    actual.kind === 'array' &&
    actual.element.kind === 'number' &&
    actual.element.float !== true
  )
    return `(${text}).map { Double($0) }`

  return text
}

export function emitSwift(
  components: ComponentIR[],
  enums: EnumIR[] = [],
  structs: StructIR[] = [],
  moduleDecls: ModuleDeclIR[] = [],
  moduleItems: ExtModuleItem[] = [],
  fonts: Record<string, string> = {},
  helperFns: Extract<DeclIR, { kind: 'function' }>[] = [],
  crossFile: CrossFileFacts | undefined = undefined,
): { code: string; warnings: string[] } {
  resetSwiftEmitState()
  const importedHelpers = crossFile?.helperFns ?? []
  const typedHelpers = [...helperFns, ...importedHelpers]
  _exportedNames = new Set(crossFile?.exported ?? [])
  _swiftModuleAliases = new Set()
  // Per-FILE counters: reset on every emit so generated names depend only on
  // THIS source — not on what else the process compiled before it (a CLI
  // build, a watcher, a test file compiling twice all saw drifting names).
  _swiftHostStateSeq = 0
  // Module-scope signals / computeds are the file's shared state (module-state.ts): emitted as one singleton, read and
  // written through it — never as plain bindings.
  const moduleState = moduleStateDecls(moduleDecls)
  moduleDecls = moduleDecls.filter((md) => !isModuleState(md))
  _moduleStateNames = new Set(moduleState.map((d) => (d as { name: string }).name))
  _moduleStateShadow = new Set()
  _moduleStateAll = moduleState
  _hiddenNames = hiddenNames({
    components,
    helperFns,
    moduleItems,
    moduleDecls: [...moduleState, ...moduleDecls, ...(crossFile?.moduleDecls ?? [])],
  })
  _effectFile = { stateOwner: moduleStateClassName(), state: moduleState, functions: helperFns, items: moduleItems, imported: crossFile?.homes ?? new Map() }
  // A host's `@State` lines are spliced into its component's struct when the component ends; a component that is not a struct (a stateless `@ViewBuilder func`) never reaches that splice, so what it registered must not survive into the next compile.
  _hostStateDecls = []
  _emitWarnings = []
  _swiftLayout.reset()
  _elementNames.reset()
  // Per-FILE hook-binding-name sets. They are populated by the pre-pass
  // below (which walks EVERY component at once), so they are file-scoped,
  // not component-scoped — and nothing reset them. Two consequences: the
  // sets grew unbounded across a build (Class C), and a binding name from
  // one file stayed visible while the next was emitted. `_signalNames`
  // resets per component and happens to take precedence in the shapes
  // tested, which is why no wrong emit has been observed — but relying on
  // that is relying on an accident.
  _serviceBindings = new Map()
  _swiftThrowCtx = 'none'
  _needsSwiftThrown = false
  _needsSwiftSameReads = false
  // File-scope pure-logic helper names — seeded into every component's
  // per-component `_functionNames` reset so a call `dbl(21)` resolves as a
  // free-function call in ANY component (not a signal read / unknown ref).
  _helperFnNames = new Set(typedHelpers.map((h) => h.name))
  // Helper name → return type, so a computed over a helper call
  // (`computed(() => dbl(21))`) infers `Int` instead of `Any`.
  _helperReturns = new Map(typedHelpers.map((h) => [h.name, h.returnType]))
  _helperDecls = new Map(typedHelpers.map((h) => [h.name, h]))
  _helperParamTypes = new Map(typedHelpers.map((h) => [h.name, h.params.map((p) => p.type)]))
  _exprInferCtx.helperReturns = _helperReturns
  _activeInferCtx.helperReturns = _helperReturns
  // The module-level infer ctxs used OUTSIDE component emission (top-level
  // helper bodies, closures) must see the helper return types too — without
  // this, `const step = niceStep(...)` seeded UNKNOWN and every
  // type-gated lowering downstream of it went dark.

  _zeroArgHelperNames = new Set(typedHelpers.filter((h) => h.params.length === 0).map((h) => h.name))
  _helperParameters = functionParameters(typedHelpers)
  _fontMap = fonts
  _constStringMap = new Map()
  for (const md of moduleDecls) {
    if (md.mutable) continue // `let` is mutable — unsafe to inline
    if (md.initial.kind !== 'literal') continue // only direct literals
    const v = md.initial.value
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      _constStringMap.set(md.name, v)
    }
  }
  _moduleConstExprs = new Map()
  // Per module: a declaration from a previous file must not make this file's `x.dispatch(...)` lower.
  _pluginScope = createPluginScope(undefined, moduleItems, isNestedName)
  _moduleScope = _pluginScope
  for (const md of moduleDecls) {
    if (!md.mutable) _moduleConstExprs.set(md.name, md.initial)
  }
  _enumNames = new Set(enums.map((e) => e.name))
  _enumCases = new Map(enums.map((e) => [e.name, new Set(e.cases)]))
  _enumTyping = enumTyping(enums, moduleDecls)
  _structFieldsToName = new Map()
  _structTypedKeyToName = new Map()
  _declaredStructs = structs
  _synthExprStructs = []
  _synthExprStructKeys = new Map()
  indexStructShapes(structs)
  _componentNames = new Set(components.map((c) => c.name))
  _jsxFnNames = collectJsxFnNames(components, [], moduleDecls)
  // A same-file component of the same name shadows an imported one (TS would reject the clash anyway).
  const importedComponents = (crossFile?.components ?? []).filter((c) => !_componentNames.has(c.name))
  _importedComponentNames = new Set(importedComponents.map((c) => c.name))
  _componentPropsMap = new Map([...importedComponents, ...components].map((c) => [c.name, c.props]))
  _componentSlotsMap = new Map([...importedComponents, ...components].map((c) => [c.name, slotPropsOf(c)]))
  // A view helper a sibling exports is called here exactly like a same-file one (it is declared there).
  _moduleViewHelpersSwift = moduleViewHelpers([...moduleDecls, ...(crossFile?.moduleDecls ?? [])])
  _moduleClosureNames = new Set(
    [...moduleDecls, ...(crossFile?.moduleDecls ?? [])]
      .filter((md) => md.reactive === undefined && !_moduleViewHelpersSwift.has(md.name) && isClosureInit(md.initial))
      .map((md) => md.name),
  )
  _moduleFunctionTypes = moduleFunctionTypes(typedHelpers, [...moduleDecls, ...(crossFile?.moduleDecls ?? [])], _moduleClosureNames)
  // Module scope (free helper bodies, plugin module items) sees the file's
  // helper functions as CALLABLE, exactly as a component body does: without
  // this, a zero-argument helper called from another helper (`String(k())`)
  // fell through to the signal-read branch and emitted the bare reference
  // `k` — a swiftc and kotlinc error with no warning.
  _functionNames = moduleFunctionNamesSwift()
  _scopeModuleFunctions = new Set()
  _moduleScopes = resolveModuleScopes({ decls: [...helperFns, ...moduleState], values: moduleDecls.map((md) => md.initial), items: moduleItems, hasBareMembers })
  // Which helpers' Swift signatures carry `throws` — a fixed point over every helper in the file (see
  // throw-lowering.ts). An `async` function is fire-and-forget, so its own signature never throws.
  _swiftThrowingFns.enterModule(typedHelpers)
  _viewHelpersSwift = new Map(_moduleViewHelpersSwift)
  // Per-file library preparations (`CompilerPlugin.prepareEmit`): a plugin records what it learns about the
  // file's components and may add components of its own, emitted after the file's.
  const preparedComponents: ComponentIR[] = []
  for (const { prepare } of emitPreparations()) {
    const result = prepare(
      { components, moduleConst: (name) => _moduleConstExprs.get(name) },
      swiftEmitContext(0),
    )
    if (result?.components !== undefined) preparedComponents.push(...result.components)
  }
  for (const prepared of preparedComponents) {
    _componentNames.add(prepared.name)
    _componentPropsMap.set(prepared.name, prepared.props)
  }
  _layoutComponentNames = new Set([...layoutNames(components), ...(crossFile?.layouts ?? [])])
  // Render every component's prop types before any component is emitted (see `_componentSynth`). An imported component's
  // inline prop shapes take the names ITS file declares them under (`CardUser`), first, so a literal passed here
  // constructs the sibling's struct; nothing is declared for them here (#4969).
  namePropShapes(importedComponents)
  _componentSynth = namePropShapes(components)
  _componentParamsInfo = new Map()
  for (const c of [...importedComponents, ...components]) {
    const info = declaredParams(c, structs, (type) => namedIn(crossFile?.shapeScopes.get(c.name), () => swiftType(type)))
    if (info !== undefined) _componentParamsInfo.set(c.name, info)
  }
  // Gap 4 v1: track store-hook names → store id so the use-site chain
  // rewriter (`<hook>().store.<X>`) can map to the right singleton class.
  // Full store defs for per-component inference (field types).
  // Declared structs for per-component inference (typed object-array
  // element fields — `todos().map(t => t.id)` resolves `t.id` to Int).
  _structDefs = structs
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
  _moduleConsts = moduleConstsByName([...moduleDecls, ...(crossFile?.moduleDecls ?? [])])
  _moduleConstTypes = buildModuleConstTypes([...moduleDecls, ...(crossFile?.moduleDecls ?? [])], structs, _helperReturns)
  _activeInferCtx = buildInferenceCtx(
    moduleState,
    structs,
    [],
    undefined,
    _helperReturns,
    _moduleConstTypes,
    moduleItems,
    undefined,
    _enumTyping,
    isNestedName,
  )
  // BOTH contexts: Swift keeps two (`_activeInferCtx` for the type-gated call
  // lowerings, `_exprInferCtx` for the condition + optional lowerings), and
  // they alias only inside a component. A helper-only file has two distinct
  // objects, so seeding one leaves the other empty — which is how an optional
  // field read still emitted `if hs {` after the structs were available.
  _exprInferCtx = buildInferenceCtx(
    moduleState,
    structs,
    [],
    undefined,
    _helperReturns,
    _moduleConstTypes,
    moduleItems,
    undefined,
    _enumTyping,
    isNestedName,
  )
  // Gap 3 PR-3.4 — reset KeepAlive-wrapper flag per transform.
  _needsSwiftKeepAliveWrapper = false
  const parts: string[] = []
  for (const e of enums) if (!e.external) parts.push(emitSwiftEnum(e))
  for (const s of structs) if (!s.external) parts.push(emitSwiftStruct(s))
  _signalNames = new Set(_moduleStateNames)
  if (moduleState.length > 0) parts.push(emitSwiftModuleState(moduleState))
  for (const md of moduleDecls) parts.push(emitJudged(md, () => emitSwiftModuleDecl(md)))
  // File-scope items declared before free helper functions.
  for (const item of itemsInSlot(moduleItems, 'bindings'))
    parts.push(...lowerPluginItem(item, 'swift', () => swiftEmitContext(0)))
  // Free helper functions are emitted between the two module-item groups.
  // A synthesized guard is named by its number in THIS file, so it stays private to it: another file may have its own.
  for (const h of helperFns) parts.push(emitSwiftFunction(h, h.name.startsWith('__pyreonGuard') ? 'private' : 'internal'))
  // Plugin module items that emit right after the models (`ModuleItemEmitter.after: 'models'`).
  for (const item of itemsInSlot(moduleItems, 'models'))
    parts.push(...lowerPluginItem(item, 'swift', () => swiftEmitContext(0)))
  // Plugin module items that emit where the feature declarations used to (`ModuleItemEmitter.after: 'declarations'`).
  for (const item of itemsInSlot(moduleItems, 'declarations'))
    parts.push(...lowerPluginItem(item, 'swift', () => swiftEmitContext(0)))
  // Plugin module items (`CompilerPlugin.items`): schemas and the like. What every schema throws and
  // returns (`PyreonSchemaError`, `PyreonParseResult`) lives in the runtime (`PyreonSchema.swift`), NOT in the
  // emitted file — emitted per file they collided: two schema-bearing files in one Xcode target each
  // declared the enum → `invalid redeclaration`.
  // `PyreonUrlState*` (router-swift) and the `\.pyreonPermissions` environment
  // key (permissions' co-located runtime) are NOT emitted here. Emitted per
  // file they collided: two files using `useUrlState` in one Xcode target each
  // declared `struct PyreonUrlState` → `invalid redeclaration`, and the same
  // for the `EnvironmentValues.pyreonPermissions` extension. The permissions
  // key has a second reason to be app-wide: a provider in one file and a
  // reader in another must name the SAME key, which no per-file declaration
  // can guarantee.
  _moduleItems = moduleItems
  for (const item of itemsInSlot(moduleItems, 'data'))
    parts.push(...lowerPluginItem(item, 'swift', () => swiftEmitContext(0)))
  // Emit components — populates _needsSwift{Suspense,ErrorBoundary,KeepAlive}Wrapper
  // if any of those elements is encountered.
  const componentParts: string[] = []
  for (const c of [...components, ...preparedComponents]) componentParts.push(componentInReach(c, 'swift', emitSwiftComponent))
  // Emit synthesized anonymous-object structs (collected during component
  // emit) at module scope. Swift allows top-level type forward refs, so
  // ordering vs the components is irrelevant.
  for (const s of _synthExprStructs) parts.push(emitSwiftStruct(s))
  // `.onChange(of:)` needs an Equatable value: a struct an effect depends on gets the synthesized conformance, in an
  // extension so every other struct's emit is unchanged.
  for (const name of _effectEquatableStructs) parts.push(`extension ${swiftIdent(name)}: Equatable {}`)
  _effectEquatableStructs = new Set()
  // Gap 3 PR-3.2/3.3/3.4 — prepend wrapper helper structs if needed.
  if (_needsSwiftKeepAliveWrapper) parts.push(SWIFT_KEEP_ALIVE_WRAPPER)
  // consulted AFTER helper + component emission — the flag is set during it
  if (_needsSwiftThrown) parts.push(SWIFT_THROWN_PREAMBLE)
  if (_needsSwiftSameReads) parts.push(SWIFT_SAME_READS)
  for (const cp of componentParts) parts.push(cp)
  // A module callable a prop hides inside a component is called there through its file-scope alias.
  for (const name of _swiftModuleAliases) parts.push(swiftModuleAlias(name))
  _swiftModuleAliases = new Set()
  _enumNames = new Set()
  _enumCases = new Map()
  _structFieldsToName = new Map()
  _synthExprStructs = []
  _synthExprStructKeys = new Map()
  _activeInferCtx = emptyInferenceCtx()
  // `_exprInferCtx` was NOT reset here, so after an emit it kept pointing at
  // the last component's context — structs, locals and all — and the NEXT
  // file's top-level helpers inferred against it. Harmless while nothing read
  // it during a helper emit; the moment helper params are seeded into it (so
  // an optional param lowers its condition) the staleness becomes a
  // cross-FILE wrong answer. Reset it with its sibling.
  _exprInferCtx = emptyInferenceCtx()
  _componentNames = new Set()
  _importedComponentNames = new Set()
  _exportedNames = new Set()
  _jsxFnNames = new Set()
  _componentSlotsMap = new Map()
  _activeSlots = new Map()
  _optionalSlotsAsRequired = new Set()
  _moduleViewHelpersSwift = new Map()
  _moduleClosureNames = new Set()
  _viewHelpersSwift = new Map()
  _componentParamsInfo = new Map()
  _componentSynth = new Map()
  _layoutComponentNames = new Set()
  _structDefs = []
  _serviceBindings = new Map()
  _needsSwiftKeepAliveWrapper = false
  const warnings = _elementNames.inMessages(_emitWarnings)
  _emitWarnings = []

  return { code: parts.join('\n\n'), warnings }
}

/** Structs an effect's `.onChange(of:)` compares — each gets `extension X: Equatable {}` (see the module emit). */
let _effectEquatableStructs: Set<string> = new Set()

/** This file, as its effects reach into it (`effect-deps.ts`). */
let _effectFile: EffectFile = NO_FILE

/** An effect's read in Swift, with its type where the compiler can see it. */
function swiftEffectRead(r: EffectRead): { readonly code: string; readonly type: TypeIR } {
  if (r.kind === 'state') {
    const type = r.decl.type ?? { kind: 'unknown' }
    // Only the file that declares a struct can make it Equatable, so another file's is compared by its description.
    const known = r.file === _effectFile ? inferStateType(r.decl) : type.kind === 'number' || type.kind === 'string' || type.kind === 'boolean' ? type : undefined

    return { code: `${r.file.stateOwner}.shared.${swiftObservableIdent(r.decl.name)}`, type: known ?? { kind: 'unknown' } }
  }
  const code = r.kind === 'item' ? lowerItemRead(r.item, r.expr, 'swift', () => swiftEmitContext(0)) : emitSwiftExpr(r.expr, 0)

  return { code: code ?? '', type: inferType(r.expr, _activeInferCtx) }
}

function inferStateType(d: StateDecl): TypeIR {
  if (d.type !== undefined && d.type.kind !== 'unknown') return d.type
  const value = d.kind === 'signal' ? d.initial : d.expr

  return value === undefined ? { kind: 'unknown' } : inferType(value, _activeInferCtx)
}

/**
 * The effects of component `c` with their `.onChange(of:)` values: what each reads while it runs itself, lowered and
 * deduplicated. A read whose value Swift cannot compare (a closure, an opaque runtime type) cannot be an `.onChange`
 * value. It is named in a warning instead of being dropped silently, since the effect then does not re-run when it changes.
 */
function swiftEffects(c: ComponentIR): EmittedEffect[] {
  return c.decls.flatMap((d) => {
    if (d.kind !== 'effect') return []
    const run = d.cleanup ? `${swiftIdent(d.fn)}Run()` : swiftEffectCall(d.fn)
    const at = sourceLocationOf(d)
    const name = escapeSwiftStringSegment(at === undefined ? c.name : `${c.name} (${at})`)
    const none: EmittedEffect = { fn: swiftIdent(d.fn), run, name, triggers: [], reads: [], writes: [] }
    if (!d.tracked) return [none]
    const use = effectUse(c, d.fn, _effectFile)
    for (const call of use.unseen) _emitWarnings.push(unseenCallWarning(c.name, call, 'swift'))
    const lowered = use.reads.map(swiftEffectRead)
    const paths = effectTriggerPaths(lowered.map((one) => one.code))
    const triggers = paths.flatMap((path) => swiftTrigger(c, path, lowered.find((one) => one.code === path)!.type))

    return [{ ...none, triggers, reads: [...paths, ...use.inside.map((one) => swiftEffectRead(one).code)], writes: use.writes.map((one) => swiftEffectRead(one).code) }]
  })
}

/** The value `.onChange(of:)` compares for the read `code` of type `t`; none when Swift cannot compare it. */
function swiftTrigger(c: ComponentIR, code: string, t: TypeIR): string[] {
  // A runtime container's field (`online.isOnline`, `ws.lastMessage`) has no type the compiler can see. Compare its
  // description instead: a String, so always Equatable, and it changes whenever the scalar / string / optional /
  // collection value those fields hold changes.
  if (t.kind === 'unknown') return [`String(describing: ${code})`]
  const structs = new Set<string>()
  if (!swiftEquatable(t, structs, new Set())) {
    _emitWarnings.push(
      `Component ${c.name}: effect() reads \`${code}\`, whose value Swift cannot compare, so on iOS the effect does NOT re-run when it changes (\`.onChange(of:)\` needs an Equatable value). Read a comparable field of it instead (an id, a count, a string).`,
    )

    return []
  }
  for (const name of structs) _effectEquatableStructs.add(name)

  return [code]
}

/**
 * The call that runs effect body `fn`. An error nothing in the body catches has nowhere to go from `.onAppear` /
 * `.onChange` — like an event handler, it terminates (as an uncaught Kotlin exception does) and says so.
 */
function swiftEffectCall(fn: string): string {
  if (!_swiftThrowingFns.has(fn)) return `${swiftIdent(fn)}()`
  _pushSwiftEmitWarning(uncaughtThrowWarning('An `effect()` body, which can throw,'))
  return `try! ${swiftIdent(fn)}()`
}

/** Whether a value of type `t` is Equatable in the emitted Swift; collects the structs that need the conformance. */
function swiftEquatable(t: TypeIR, structs: Set<string>, seen: Set<string>): boolean {
  switch (t.kind) {
    case 'number':
    case 'string':
    case 'boolean':
      return true
    case 'array':
    case 'set':
      return swiftEquatable(t.element, structs, seen)
    case 'map':
      return swiftEquatable(t.key, structs, seen) && swiftEquatable(t.value, structs, seen)
    case 'union':
      return t.branches.every(
        (b) => b.kind === 'undefined' || b.kind === 'null' || swiftEquatable(b, structs, seen),
      )
    case 'typeRef': {
      if (t.name === 'Int' || t.name === 'Double' || t.name === 'String' || t.name === 'Bool') return true
      if (_enumNames.has(t.name)) return true
      const st = [..._declaredStructs, ..._synthExprStructs].find((x) => x.name === t.name)
      if (st === undefined) return false
      if (seen.has(st.name)) return true
      seen.add(st.name)
      if (!st.fields.every((f) => swiftEquatable(f.type, structs, seen))) return false
      structs.add(st.name)

      return true
    }
    default:
      return false
  }
}

/** The file's module-state names (module-state.ts) and the names the current component binds itself. */
let _moduleStateNames: Set<string> = new Set()
let _moduleStateShadow: Set<string> = new Set()
let _moduleStateAll: DeclIR[] = []

function _moduleStateDeclsVisible(): DeclIR[] {
  return _moduleStateAll.filter((d) => !_moduleStateShadow.has((d as { name: string }).name))
}

/** Whether `ref` reads the module state: declared there, and bound by no component, handler or helper local. */
function isModuleStateRead(ref: IdentifierIR): boolean {
  return _moduleStateNames.has(ref.name) && !_moduleStateShadow.has(ref.name) && ownerHere(ref.name, ref) === 'module'
}

/** The singleton holding the file's module-scope signals and computeds. */
function emitSwiftModuleState(state: DeclIR[]): string {
  const cls = moduleStateClassName()
  const lines = ['@available(iOS 17.0, macOS 14.0, *)', '@Observable', `final class ${cls} {`, `    static let shared = ${cls}()`]
  for (const d of state) {
    if (d.kind === 'signal') {
      const init = emitSwiftAgainst(d.type, d.initial, 0)
      const t = d.type.kind === 'unknown' ? inferType(d.initial, _activeInferCtx) : d.type
      lines.push(`    var ${swiftObservableIdent(d.name)}: ${swiftType(t)} = ${init}`)
    } else if (d.kind === 'computed' && d.expr !== undefined) {
      const t = computedType(d, inferType(d.expr, _activeInferCtx), _activeInferCtx)
      const value = emitSwiftExpr(d.expr, 0)
      // An object-literal value (`computed(() => ({ v: base(), w: 2 }))`) has no named type to infer: annotate the
      // struct its value emit used, as a component computed does. `Any` (or a tuple) failed the first field read.
      const annotated =
        t.kind === 'unknown' || isInlineObjectAnnotation(t) ? annotateComputedLiteral(d.name, d.expr, _activeInferCtx) : null
      lines.push(`    var ${swiftObservableIdent(d.name)}: ${untypedComputedCheck(d, annotated ?? swiftType(t), _activeInferCtx, t)} { ${value} }`)
    }
  }
  lines.push('    private init() {}', '}')

  return lines.join('\n')
}

/** Declared module structs — feeds per-component inference ctx so member
 * access on a typed object-array element (`t.id` where `t: Todo`) resolves
 * the field type instead of degrading to `Any`. Set at the emit entrypoint. */
let _structDefs: StructIR[] = []

/** Map of model instance name → modelId (e.g. `counter` → `"counter"`). */
/** `useToggle`/`useCounter` bindings — their members rewrite at use sites. */
/**
 * `useDebouncedValue` bindings → the SOURCE signal's own initial expression.
 *
 * The seed cannot be the source PROPERTY: a `@State` initializer runs before
 * `self` exists, so `@State var d = query` is "cannot use instance member
 * within property initializer". Seeding with the signal's initial gives the
 * same value without touching self — and the immediate seed is a measured
 * web contract, so falling back to a type default (and a delay-long gap on
 * every mount) would be a visible divergence.
 */

// Signal decls whose initializer READS SIBLING SIGNALS (`signal(count() * 2)`)
// cannot emit that read: a stored-property initializer runs before `self`
// exists ("cannot use instance member within property initializer" — and the
// zero-arg-call emit drops the parens, so it surfaced as a bare `count`
// reference, warning-free). Per component, this maps such a decl's name to an
// EFFECTIVE initializer with each sibling read replaced by that sibling's own
// construction-time seed expression — semantically faithful, because Pyreon
// reads the sibling exactly once at construction. Built in emitSwiftComponent
// (source order IS a valid topological order — JS forward refs are source
// errors); consumed by the signal branch of emitSwiftDecl. Shapes that cannot
// be substituted faithfully (storage-keyed source — its runtime value is NOT
// its default; enum-typed source/target — the string→case rewrite window is
// per-decl; non-pure seeds; walker-uncovered nodes) warn LOUDLY and keep the
// old emit, which the residual check guarantees is never silently wrong-er.
let _siblingSignalSeeds: Map<string, ExprIR> = new Map()
/**
 * Each component's struct-synthesis context, created with its PROP types already rendered (see the pre-pass beside
 * `_componentParamsInfo`). An inline object prop type (`user?: { name: string }`) is registered as `CardUser` here,
 * before any component is emitted, so an object literal at a call site resolves to it whichever of caller and callee
 * comes first in the file. The component's own emit reuses this context, so the struct is still declared with it.
 */
let _componentSynth: Map<string, SwiftSynthCtx> = new Map()
/**
 * Signals whose initializer reads a PROP (`signal(props.start)`), mapped to the emitted initial value. A `@State`
 * initializer is a stored-property initializer, which cannot read another member — and a prop IS a member — so these
 * are declared typed with no initializer and seeded in the generated `init`, where the prop is the init parameter:
 * `_n = State(initialValue: start)`. Populated while the declarations are emitted; consumed by the init block.
 */
let _propSeededSignals: Set<string> = new Set()
let _propSeedInits: Map<string, string> = new Map()
/** Set while emitting a model view/action body — the factory's `self`
 * param name. Distinct from `_activePropsParamName` (which also carries it,
 * for the member-expression rewrite) so the signal-READ rewrite below can
 * never fire on an ordinary component whose prop happens to share a name
 * with one of its signals. */
let _activeMemberReceiver: string | undefined
/** The names through which a store or a model reads its members, while its class is written. */
let _classMemberNames: ReadonlySet<string> = new Set()

/**
 * Emit a Swift `enum X: String { case a, b, c }`. The `: String` raw-
 * value backing lets Swift convert between the string literal source
 * and the enum case via init?(rawValue:) — useful for storage / URL
 * round-trips later, no cost in the canonical match-on-enum usage.
 */
function emitSwiftEnum(e: EnumIR): string {
  // Each case is a valid IDENTIFIER (`top-left` → `topLeft`, a keyword
  // backticked); the raw value keeps the original string whenever the two
  // differ, so the `: String` round-trip this enum exists for is unchanged.
  // Pre-fix the raw union strings were joined verbatim — a kebab-case union
  // (the documented recommended shape) was a compile error.
  const names = enumCaseNames(e.cases, 'swift')
  const cases = e.cases
    .map((v) => {
      const ident = names.get(v)!
      return ident === v ? ident : `${ident} = ${swiftStr(v)}`
    })
    .join(', ')
  // `, Codable`: a struct emitted `: Codable` (which is every synthesized
  // struct) does NOT conform once it holds an enum-typed field, because Swift
  // synthesizes Codable for a RawRepresentable enum only when the enum
  // DECLARES it. A geometry struct with a `position: Position` field therefore
  // failed with "type 'HandleConfig' does not conform to protocol 'Decodable'"
  // — an error about the struct, pointing nowhere near the enum that caused
  // it. Free for an unused enum, and it keeps the storage / URL round-trip the
  // `: String` raw value exists for.
  return `enum ${e.name}: String, Codable {\n  case ${cases}\n}`
}

/**
 * Emit a Swift `struct X: Codable { var a: T; var b: U; ... }` from
 * a StructIR. `var` (not `let`) keeps the G4 IIFE-copy mutation idiom
 * working — `{ var c = t; c.field = value; return c }()` mutates the
 * field, which requires the field to be `var`.
 *
 * **Codable conformance** is always emitted. For primitive-field
 * structs (Int / String / Bool / etc.) Swift auto-synthesizes
 * `Encodable` + `Decodable`. For structs with non-Codable fields
 * (function types, raw `Any`, etc.), `swiftc -typecheck` raises a
 * clear error pointing at the offending field — the compiler can't
 * know upfront which fields are Codable (named typeRefs could resolve
 * to anything in the consumer's compile environment), so the emit
 * delegates to swiftc. Phase 2 follow-up could add a field-type
 * filter to selectively drop Codable conformance.
 *
 * Codable is foundational for:
 *   - `@AppStorage` Codable-Data bridge (next Phase 2 PR)
 *   - JSON encode/decode round-trip in user code
 *   - Pyreon's storage / network adapter layers
 */
function emitSwiftStruct(s: StructIR): string {
  const lines: string[] = []
  // A FUNCTION-typed field can't derive Codable — closures aren't
  // Codable, so `struct X: Codable { var cb: () -> Void }` is a hard
  // swiftc error ("does not conform to protocol 'Decodable'"). Emit the
  // plain struct instead: it still works as a value type everywhere
  // except JSON decode — which a type carrying functions can't do in ANY
  // language. Function-free structs keep Codable byte-identically.
  const codable = s.fields.some((f) => staysOutOfJson(f.type, _declaredStructs)) ? '' : ': Codable'
  // Two keys one Swift property spells (`'x-m'` and `xM`) cannot both be declared, and a struct is a public shape —
  // renaming one would change what code reads. Say which keys, rather than leave swiftc's "invalid redeclaration".
  for (const group of memberCollisions(s.fields.map((f) => f.name), swiftMemberKey)) {
    const w =
      `struct \`${s.name}\`: the keys ${group.map((k) => JSON.stringify(k)).join(' and ')} are all the Swift property ` +
      `\`${swiftMemberKey(group[0] as string)}\`, so the generated Swift does NOT compile (invalid redeclaration). ` +
      `Rename one of the keys in the source type (for a generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  // `_` is the wildcard in every position that reads a member (`x._`, a memberwise label), so it cannot be renamed
  // here alone: name it instead of leaving "property declaration does not bind any variables".
  for (const f of s.fields.filter((field) => /^_+$/.test(field.name))) {
    const w =
      `struct \`${s.name}\`: the key ${JSON.stringify(f.name)} is no Swift property name (\`var ${f.name}\` binds nothing), so ` +
      `the generated Swift does NOT compile. Rename the key in the source type (for a generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  // A Codable struct's synthesized conformance looks up the nested `CodingKeys`; a property of that name breaks it.
  if (codable !== '' && s.fields.some((f) => f.name === 'CodingKeys')) {
    const w =
      `struct \`${s.name}\`: the key "CodingKeys" is the name of the nested enum \`Codable\` synthesizes, so the generated ` +
      `Swift does NOT compile (the struct no longer conforms to Decodable). Rename the key in the source type (for a ` +
      `generated client, in the spec).`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  lines.push(`struct ${swiftIdent(s.name)}${codable} {`)
  for (const f of s.fields) {
    // Optional field (`label?: string` → union-with-undefined) gets an
    // explicit `= nil` default so the memberwise initializer's parameter
    // is omittable — an object literal that skips the field
    // (`{ qty: 3 }` → `P(qty: 3)`) compiles. Codable synthesis also
    // decodes a missing JSON key to nil for defaulted optionals.
    const suffix = typeIsOptional(f.type) ? ' = nil' : ''
    // A `Date` field reads and writes the web's ISO string (date-json.ts); its value is still the `Double`.
    const dateWarning = codable === '' ? undefined : dateFieldWarning(s.name, f.name, f.type)
    if (dateWarning !== undefined && !_emitWarnings.includes(dateWarning)) _emitWarnings.push(dateWarning)
    const wrapper = codable === '' ? '' : swiftDateWrapper(f.type)
    lines.push(`  ${wrapper}var ${swiftIdent(f.name)}: ${swiftType(f.type)}${suffix}`)
  }
  // A field whose JS name is not a Swift identifier (`'my-key'`) was renamed
  // by `swiftIdent`; keep the JSON key by declaring CodingKeys for the whole
  // struct so Codable round-trips the ORIGINAL names.
  if (codable !== '')
    lines.push(
      ...swiftCodingKeysLines(
        s.fields.map((f) => f.name),
        '  ',
      ),
    )
  lines.push(`}`)

  return lines.join('\n')
}

/**
 * Whether a file-scope binding is a Swift `var`: a TS `let`, and a `PyreonMap` / `PyreonSet`. Those are value types: a
 * `const` one is still written through `set` / `add` / `delete` / `clear`, which a Swift `let` rejects (#5169).
 */
function isSwiftVar(md: ModuleDeclIR): boolean {
  return md.mutable || md.initial.kind === 'new-collection' || md.type.kind === 'map' || md.type.kind === 'set'
}

/**
 * Emit a module-level mutable / immutable binding at file scope.
 *
 *   source: let nextId = 1            →  private var nextId: Int = 1
 *   source: export const APP = '1.0'  →  let APP: String = "1.0"
 *
 * `private` (at top level = file-private in Swift) keeps the binding
 * scoped to the emitted file — matches the TS source's module-level
 * privacy. An EXPORTED binding is internal instead: the app's files compile
 * into one Swift module, and a file that imports it must reach it (#4968).
 * Type annotation is inferred from the initial when source
 * omits it (TypeIR `unknown` → Swift type inferred from `= value`).
 */
function emitSwiftModuleDecl(md: ModuleDeclIR): string {
  const exported = _exportedNames.has(md.name)
  // A file-scope `const renderRow = (r: Row) => <…/>` is a VIEW function, not
  // a closure value: a Swift closure `let` with an untyped parameter does not
  // compile at all, and a view cannot be a stored value anyway.
  const vh = viewHelperFromModuleDecl(md)
  if (vh !== null) return emitSwiftViewHelper(vh, exported ? 'internal' : 'private', 0)
  const kw = isSwiftVar(md) ? 'var' : 'let'
  const visibility = exported ? '' : 'private '
  const initial = emitSwiftAgainst(md.type, md.initial, 0)
  if (md.type.kind === 'unknown') {
    // Omit explicit type annotation when source didn't carry one.
    // Swift infers from `= initial`.
    return `${visibility}${kw} ${swiftIdent(md.name)} = ${initial}`
  }

  return `${visibility}${kw} ${swiftIdent(md.name)}: ${swiftType(md.type)} = ${initial}`
}

// Module-scoped state for the active component's props-param-name. Set at
// the start of each `emitSwiftComponent` and read by `emitSwiftExpr`'s
// member case to rewrite `props.title` → `title`. Reset to undefined
// after each component to avoid leaking state across emit calls.
//
// Threading this via an explicit ctx parameter would require touching 22
// call sites in this file; a module-scoped variable keeps the emitter
// readable. Safe because emit is synchronous within a single call.
let _activePropsParamName: string | undefined

/**
 * Decl kinds whose Swift emit appends a LIFECYCLE modifier to the component
 * body — `.task`, `.onAppear`, `.onDisappear`, or the `.background(Button…)`
 * a keyboard shortcut rides on.
 *
 * Every one of them needs a STABLE-IDENTITY host. SwiftUI redistributes a
 * modifier attached to a transparent `Group { if … else … }` onto the
 * conditional's BRANCHES, so the modifier is torn down and re-applied on every
 * state flip: a `.task` is cancelled and restarted (the device-found fetch
 * thrash), an `.onDisappear { stop() }` fires while the view is still on
 * screen. `emitSwiftComponent` wraps the body in a concrete `ZStack` when any
 * of these is present.
 *
 * Kotlin needs no equivalent — its harness is a `LaunchedEffect(Unit)` SIBLING
 * node keyed on a stable `Unit`, which recomposition does not cancel.
 */
const LIFECYCLE_HOST_DECL_KINDS: ReadonlySet<DeclIR['kind']> = new Set(['on-mount', 'effect'])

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
 * Warn when a member call reaching the GENERIC (verbatim) emit is a JS
 * Array/String method PMTC has no lowering for. Gated on a PROVABLY array or
 * string receiver so a same-named method on a user type or a service container
 * never fires.
 */
function warnUnmappedMemberMethod(e: Extract<ExprIR, { kind: 'call' }>): void {
  if (e.callee.kind !== 'member') return
  const t = inferType(e.callee.object, _activeInferCtx)
  const base =
    t.kind === 'union' ? t.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined') : t
  const recv = base?.kind === 'array' ? 'array' : base?.kind === 'string' ? 'string' : undefined
  if (recv === undefined) return
  const w = unmappedMethodWarning(e.callee.property, recv)
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/**
 * A component's own binding or prop named `body` becomes a member of the emitted SwiftUI `View`, whose `body` is its
 * required content property: `@State private var body` beside `var body: some View` is "invalid redeclaration", and
 * nothing named it. Named here so the author renames it (Kotlin functions have no such member, so it compiles there).
 */
function warnSwiftViewMemberCollision(c: ComponentIR): void {
  const names = [
    ...c.decls.map((d) => ('name' in d && typeof d.name === 'string' ? d.name : undefined)),
    ...c.props.map((p) => p.name),
  ]
  if (!names.includes('body')) return
  const w = `Component ${c.name}: a binding or prop named \`body\` collides with SwiftUI's \`View.body\` and does not compile on iOS ("invalid redeclaration of 'body'"). Rename it (\`content\`, \`text\`, …).`
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

function emitSwiftComponent(c: ComponentIR): string {
  // A fresh plugin scope per component; the outer one is restored at the end (and a file start installs a new module scope).
  const outerPluginScope = _pluginScope
  _pluginScope = createPluginScope(c.decls, _moduleItems, isNestedName)
  // Local binding names may repeat in unrelated components. Seed the kind,
  // bounds and reset value together, and release them with this component.
  _activeComponentName = c.name
  _componentScope = componentScope(c, pluginDeclIsSnapshot)
  _componentScopes = resolveComponentScopes(c, pluginDeclIsCallable)
  _swiftThrowingFns.enterComponent(c.decls)
  warnSwiftViewMemberCollision(c)
  // Store field types thread into the inference ctx so computeds over
  // store reads (`useApp().store.tasks().filter(...).length`) infer a
  // concrete return type instead of degrading to Any.
  // Write-site float widening BEFORE the ctx build — a signal whose writes
  // are fractional (`start.set(Date.now())`) must DECLARE Double. Mutates
  // the decls in place (idempotent). See infer-type.ts:widenFloatSignals.
  widenFloatSignals(c, _structDefs, _moduleConstTypes, _moduleItems)
  // Shape A: pass file-scope helper return types so the computeds pre-inference
  // resolves `computed(() => dbl(21))` to `Int`, not `Any` (assigning after the
  // build would be too late — the computed type is already cached).
  _moduleStateShadow = shadowingNames(c)
  // Before inference: a binding passed to a service argument takes the argument's type (#5105).
  typeServiceArgumentsFromUse(c, bindServices(c.decls))
  const inferCtx = buildInferenceCtx(
    [..._moduleStateDeclsVisible(), ...c.decls],
    _structDefs,
    c.props,
    c.propsParamName,
    _helperReturns,
    _moduleConstTypes,
    _moduleItems,
    undefined,
    _enumTyping,
    isNestedName,
  )
  // Expose it to the object-literal emit so a non-literal field
  // (`{ id: count() }`) gets its struct-field type inferred.
  _exprInferCtx = inferCtx
  // Component-scope const literals → static-attr resolution (`<Image
  // src={logo}>` where `logo` is a component-body const).
  _componentConstMap = buildComponentConstMap(c.decls)
  _componentObjectConsts = buildObjectConstFields(c.decls)
  for (const n of collectJsxFnNames([], c.decls)) _jsxFnNames.add(n)
  // value-const name → ExprIR, for inlining into struct-level computeds AND
  // handler bodies (neither can reference the body-local `let`s — see the
  // field's doc). EXCLUDE any value-const that is REASSIGNED anywhere (a
  // `let nextId = 1; nextId++` counter): reassignment is only legal on a
  // non-const binding, so inlining it (substituting its INITIAL value) is
  // wrong — `nextId++` would inline to `(1)++`. Those stay body-local + read
  // by name (their emit is unchanged; the Swift mutable-counter shape is a
  // separate pre-existing concern). Immutable consts (`steps`, `factor`) still
  // inline. Inference seeding (infer-type.ts `valueConsts`) keeps ALL of them —
  // a mutated counter's TYPE is still correct; only INLINING is unsafe.
  const mutatedVars = writtenOwnNames(c.decls, _componentScopes)
  _componentConsts = new Map(c.decls.filter((d): d is ConstIR => d.kind === 'value' && !mutatedVars.has(d.name)).map((d) => [d.name, withItsWords(d)]))
  _componentValueConstExprs = new Map([..._componentConsts].map(([name, d]) => [name, d.expr]))
  _membersOfConsts = new Map()
  // Expose the inference ctx to the expr-emit (which doesn't receive it as a
  // param) so the binary case can detect a mixed Int×Double operand pair and
  // coerce. Reset to empty after the component so non-component expr emits
  // (store/module) don't read a stale ctx (a literal-only mix still types
  // correctly against the empty ctx).
  // Same write-site widening as `widenFloatSignals` above, for the plain
  // imperative accumulator (`let acc = 0; for (…) acc += it.price`). Runs with
  // the component's inference context so a for-of item's field type is
  // resolvable. Idempotent + mirrored in the Kotlin emitter, like its sibling.
  for (const d of c.decls) {
    if (d.kind === 'function') widenFloatLocals(d.body, inferCtx)
  }
  // AFTER the widening: register un-annotated component-local function
  // returns, so a call to one types precisely instead of `Any`. Before the
  // widening the body still reads `let acc = 0` as Int.
  registerComponentFnReturns(c.decls, inferCtx)
  _activeInferCtx = inferCtx
  _activePropsParamName = c.propsParamName
  // Build the per-component signal-name → enum-type-name map for use
  // at `.set()` call sites later in the body.
  _signalEnumTypes = new Map()
  // G1: track every signal name so TextField's pattern-detection can
  // recognise binding-eligible identifiers. Module state the component does not shadow reads like a signal too.
  _signalNames = new Set([..._moduleStateNames].filter((n) => !_moduleStateShadow.has(n)))
  // G2 (related correctness): track every function decl name so the
  // call-emit keeps parens for `addTodo()` (function call) and drops
  // them only for `count()` (signal read). Seed with the file-scope helper
  // names so a `dbl(21)` call in this component resolves as a free function.
  // File-scope view helpers are CALLED (`row()`), never read like a signal.
  // Which of them a call reaches is decided per reference, by lexical scope (`isFunctionInScope`).
  _functionNames = moduleFunctionNamesSwift()
  _scopeModuleFunctions = new Set(_functionNames)
  _activeMemberPropNames = new Set(c.propsParamName === undefined ? [] : c.props.map((p) => nativeNames(p.name)))
  _zeroArgFnNames = new Set(_zeroArgHelperNames)
  _fnParameters = componentParameters(c, _helperParameters)
  _serviceBindings = bindServices(c.decls)
  _asyncDeclsSwift = []
  // C4: reset router-usage tracking. Set during decl-pass if any
  // useNavigate/useParams binding is present.
  _usesRouter = false
  // Same shape for useColorScheme — set during decl-pass if any
  // `kind: 'color-scheme'` binding is present.
  _usesColorScheme = false
  // Same shape for useSizeClass — set during decl-pass if any
  // `kind: 'size-class'` binding is present.
  _usesSizeClass = false
  // C5.2: reset router-routes map. Populated during decl-pass for
  // each `kind: 'router'` decl with a non-undefined routes array.
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  // Phase 2 follow-up: also track props whose type is a function
  // (`onToggle: () -> Void`). Inside the component body, references
  // to these props are CALL SITES that need explicit `()` —
  // `Button { onRemove }` should be `Button { onRemove() }`.
  // Closes the TodoMVC TodoRow `Button("Remove") { onRemove }`
  // typecheck-or-no-op trap.
  for (const p of c.props) {
    if (typeIsFunctionOrOptionalFunction(p.type)) _functionNames.add(p.name)
  }
  // Render props / view slots of THIS component, and the view helpers in
  // scope (file-scope + this component's own). Both must be known before any
  // of the body is emitted — a call to either is a view, not a value.
  const slots = slotPropsOf(c)
  _activeSlots = new Map(slots.map((sl) => [sl.name, sl]))
  _viewHelpersSwift = new Map(_moduleViewHelpersSwift)
  for (const d of c.decls) {
    const vh = viewHelperFromDecl(d)
    if (vh !== null) _viewHelpersSwift.set(vh.name, vh)
  }
  for (const d of c.decls) {
    if (d.kind === 'signal' && d.type.kind === 'typeRef' && _enumNames.has(d.type.name)) {
      _signalEnumTypes.set(d.name, d.type.name)
    }
    // Both signal AND computed map to Swift properties (read without
    // parens). Track both under `_signalNames` so the call-emit drops
    // parens for both. (Naming is a slight misnomer kept for continuity
    // with G1; could rename to `_propertyNames` in a follow-up cleanup.)
    if (d.kind === 'signal' || d.kind === 'computed') _signalNames.add(d.name)
    if (d.kind === 'function') {
      _functionNames.add(d.name)
      if (d.params.length === 0) _zeroArgFnNames.add(d.name)
    }
    // A plugin declaration that is an async source (`useFetch`, `useQuery`) joins the Suspense / ErrorBoundary set, in declaration order.
    if (pluginAsyncState(d, 'swift', swiftEmitContext(0)) !== undefined) _asyncDeclsSwift.push(d)
    // C4: router-instance decls (`const r = createRouter({...})`) map to
    // `@State` properties, so the identifier reads bare like a signal —
    // add to `_signalNames` so `router` in JSX (e.g. `<RouterProvider
    // router={router}>`) emits as a property reference, not a call.
    // C5.2: also stash the routes list (if parsed) so the matching
    // <RouterProvider> emit can produce a navigationDestination block.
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
    // C4: router-hook decls (`const navigate = useNavigate()`). The
    // resulting binding IS a function value (returns `(String) -> Void`
    // / `[String: String]`), so register it under `_functionNames`
    // for the navigate-style call sites. `useParams()` returns a map,
    // not a function — keep it OUT of `_functionNames` so `params["id"]`
    // emits as a subscript without surprise parens.
    // Phase 3: `const { id } = useParams()` reads via useParams(router:),
    // so the View needs the @Environment(\.pyreonRouter) injection.
    // A plugin declaration that reads the active router's query (`useUrlState`) needs the View's router injection,
    // and a CALLABLE one keeps its parens (`q()` through callAsFunction — unlike useParams, which returns a dictionary).
    if (pluginDeclUsesRouter(d)) _usesRouter = true
    if (d.kind === 'ext' && pluginDeclIsCallable(d)) _functionNames.add(d.name)
    // Phase 4 follow-up: useColorScheme reads SwiftUI's
    // @Environment(\.colorScheme), so the View needs the injection.
    if (pluginDeclFeatures(d)?.usesColorScheme === true) _usesColorScheme = true
    // M2.2: useSizeClass reads SwiftUI's @Environment(\.horizontalSizeClass),
    // so the View needs that injection.
    if (pluginDeclFeatures(d)?.usesSizeClass === true) _usesSizeClass = true
    // Phase B6: `const data = useLoaderData<T>()` reads via the runtime
    // helper `useLoaderData(router:)` which takes the @Environment-injected
    // pyreonRouter. Mark _usesRouter so the View struct gets the
    // injection in its body.
  }
  // A component value bound to a function (`const h = go`, `const pick = c ? f : g`) is CALLED (`h()`, and `{ h() }` as
  // a handler), never read bare: after the loop, so a function declared below the value is known.
  for (const d of c.decls) {
    if (d.kind !== 'value' || !bindsCallableHere(d.expr)) continue
    _functionNames.add(d.name)
    markFunction(d)
  }
  const lines: string[] = []
  // `swiftIdent` backtick-escapes Swift-reserved keywords. Pyreon
  // user code commonly exports functions named `guard` (route guard
  // convention) and accepts `class` as a prop name (React/HTML attr);
  // both crash swiftc as bare identifiers. Backticks let Swift treat
  // the colliding name as a normal identifier (`struct \`guard\`: View`).
  // Phase 3 (nested routes) — a LAYOUT component (a route parent) is emitted
  // as a generic struct with a `@ViewBuilder content` slot; its internal
  // `<RouterView />` becomes `content()` so the matched child fills it.
  const isLayout = _layoutComponentNames.has(c.name)
  // Props become `let X: T` stored properties on the SwiftUI View struct.
  // SwiftUI canonical pattern — parent code constructs `Card(title: ...)`,
  // props are immutable per instance.
  //
  // Anonymous object types in props synthesize named structs (mirrors
  // emit-kotlin's data-class synthesis). The prop lines are computed
  // BEFORE the struct header is pushed so the synthesized struct
  // declarations land ahead of the component struct in the output —
  // Swift doesn't require that ordering at file scope, but it keeps the
  // file readable and byte-mirrors the Kotlin emit's layout.
  const synth: SwiftSynthCtx = _componentSynth.get(c.name) ?? { componentName: c.name, structs: [] }
  _activeSynth = synth
  // Optional props (`label?: string` → union-with-undefined) emit as
  // `var label: String? = nil` — the explicit `= nil` default is what
  // makes the MEMBERWISE initializer's parameter omittable, so a call
  // site that skips the prop (`Card(qty: 2)`) compiles. A defaultless
  // `let label: String?` would still REQUIRE the argument. Required
  // props stay `let` (immutable per instance).
  // A render prop / view slot is a generic `@ViewBuilder` closure whose view
  // type is a type parameter of the struct, inferred from the caller's closure
  // — the shape SwiftUI's own containers use. `@ViewBuilder` on the stored
  // property carries over to the memberwise initializer's parameter, so a
  // caller's closure body is a view builder (if/else, several views).
  const slotGenerics: string[] = []
  // An OPTIONAL render prop is stored as an optional closure, and the struct
  // gains one initializer per subset of its optional slots — the omitted ones
  // pinned to `EmptyView` by a constrained extension, the SwiftUI idiom for a
  // defaulted view parameter (`Label` / `Button(action:)`). A caller that
  // omits the slot then has a concrete view type, which the plain generic
  // cannot infer from nothing. See `emitSwiftOptionalSlotInits`.
  const optionalSlotNames = slots.filter((sl) => sl.optional).map((sl) => sl.name)
  const optionalSlotFallback =
    optionalSlotNames.length === 0
      ? null
      : optionalSlotNames.length > MAX_SWIFT_OPTIONAL_SLOTS
        ? `it has ${optionalSlotNames.length} optional render props, and each subset needs its own initializer (at most ${MAX_SWIFT_OPTIONAL_SLOTS} are lowered, ${2 ** MAX_SWIFT_OPTIONAL_SLOTS} initializers)`
        : (swiftInitDecls(c.decls)[0]?.init.optionalSlotReason ?? null)
  _optionalSlotsAsRequired = optionalSlotFallback === null ? new Set() : new Set(optionalSlotNames)
  const initParams: SwiftInitParam[] = []
  const propLines = c.props.map((p) => {
    const slot = _activeSlots.get(p.name)
    if (slot !== undefined) {
      const generic = `${p.name.charAt(0).toUpperCase()}${p.name.slice(1)}Content`
      slotGenerics.push(`${generic}: View`)
      const params = slot.params.map((t, i) => swiftType(t, synth, `${p.name}${i}`)).join(', ')
      const closure = `(${params}) -> ${generic}`
      if (slot.optional && optionalSlotFallback === null) {
        initParams.push({
          name: p.name,
          decl: `@ViewBuilder ${swiftIdent(p.name)}: @escaping ${closure}`,
          omittable: generic,
        })

        return `  let ${swiftIdent(p.name)}: (${closure})?`
      }
      if (slot.optional) {
        const w = optionalSlotSwiftWarning(c.name, p.name, optionalSlotFallback!)
        if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      }
      initParams.push({
        name: p.name,
        decl: `@ViewBuilder ${swiftIdent(p.name)}: @escaping ${closure}`,
      })

      return `  @ViewBuilder let ${swiftIdent(p.name)}: ${closure}`
    }
    const t = swiftType(p.type, synth, p.name)
    if (typeIsOptional(p.type)) {
      initParams.push({ name: p.name, decl: `${swiftIdent(p.name)}: ${t} = nil` })
      return `  var ${swiftIdent(p.name)}: ${t} = nil`
    }
    initParams.push({ name: p.name, decl: `${swiftIdent(p.name)}: ${swiftStoredParamType(p.type, t)}` })

    return `  let ${swiftIdent(p.name)}: ${t}`
  })
  // Pre-walk signal decl types through the synth ctx so INLINE anonymous
  // object types in signal generics (`signal<{ price: number }[]>`)
  // synthesize a struct — collected here so they emit BEFORE the View
  // struct opens (the decl loop runs later). Without this, the signal
  // type emit (emitSwiftDecl → swiftType, no synth) degrades: a
  // single-field inline object can't form a 1-element labeled tuple →
  // falls back to the bare field type (`[Int]`), so member access
  // (`item.price`) fails `swiftc -typecheck`. Side-effect only — the
  // returned string is discarded; emitSwiftDecl re-resolves to the same
  // (deterministic) synthesized name below.
  for (const d of c.decls) {
    if (d.kind === 'signal') swiftType(d.type, synth, d.name)
  }
  // Resolve each debounced binding's seed from the SOURCE signal's own
  // cannot be used.
  // Resolve sibling-signal reads OUT of signal initializers — a stored
  // property cannot read `self`. See _siblingSignalSeeds. Source order is a
  // valid topological order, so one forward pass with cumulative seeds
  // handles chains (`b = signal(a() * 2); c = signal(b() + 1)`).
  _siblingSignalSeeds = new Map()
  const propNameSet = new Set(c.props.map((p) => p.name))
  {
    const signalsSoFar = new Set<string>()
    const seedable = new Map<string, ExprIR>()
    for (const d of c.decls) {
      if (d.kind !== 'signal') continue
      let eff = inlineValueConsts(d.initial)
      const refs = [...signalsSoFar].filter((n) => exprReferencesIdent(eff, n))
      for (const n of refs) {
        const seed = seedable.get(n)
        if (seed === undefined) continue
        const next = substituteSiblingRead(eff, n, seed)
        if (next !== null) eff = next
      }
      const residual = [...signalsSoFar].filter((n) => exprReferencesIdent(eff, n))
      if (residual.length > 0) {
        _emitWarnings.push(
          `signal '${d.name}': its initializer reads sibling signal(s) ` +
            `${residual.map((n) => `'${n}'`).join(', ')} that cannot be substituted ` +
            `(a storage-backed source's runtime value is not its default, an enum-typed ` +
            `decl's case rewrite is per-declaration, or the seed is not a pure ` +
            `construction-time expression). The Swift emit references a sibling @State ` +
            `inside a stored-property initializer, which does not compile ` +
            `("cannot use instance member within property initializer"). Seed '${d.name}' ` +
            `from a literal/pure expression, or derive it with computed() instead.`,
        )
      } else if (refs.length > 0) {
        _siblingSignalSeeds.set(d.name, eff)
      }
      const isEnum = d.type.kind === 'typeRef' && _enumNames.has(d.type.name)
      if (d.storageKey === undefined && !isEnum && residual.length === 0 && isPureSeedExpr(eff, propNameSet, c.propsParamName)) {
        seedable.set(d.name, { kind: 'paren', inner: eff })
      }
      signalsSoFar.add(d.name)
    }
  }
  // Signals seeded from a prop — after sibling substitution, so `b = signal(a() * 2)` with `a = signal(props.x)` is one.
  _propSeededSignals = new Set()
  _propSeedInits = new Map()
  {
    const propNames = c.props.map((p) => p.name)
    if (c.propsParamName !== undefined) propNames.push(c.propsParamName)
    for (const d of c.decls) {
      if (d.kind !== 'signal') continue
      const eff = _siblingSignalSeeds.get(d.name) ?? inlineValueConsts(d.initial)
      if (!propNames.some((n) => exprReferencesIdent(eff, n))) continue
      if (d.storageKey === undefined) {
        _propSeededSignals.add(d.name)
        continue
      }
      // A persisted signal's declaration belongs to the persistence plugin (`@AppStorage` / the runtime wrapper), which
      // has no init-seeding form yet — say so rather than emit a stored initializer that reads a prop.
      _emitWarnings.push(
        `persisted signal '${d.name}' (storage key '${d.storageKey}') is seeded from a prop. Its Swift declaration is a ` +
          `stored-property initializer, which cannot read a prop ("cannot use instance member within property ` +
          `initializer"). Seed it from a literal and write the prop's value in onMount if the key is still unset.`,
      )
    }
    if (_propSeededSignals.size > 0 && isLayout) {
      _emitWarnings.push(
        `${c.name}: signal(s) ${[..._propSeededSignals].map((n) => `'${n}'`).join(', ')} are seeded from a prop in a ` +
          `layout component, which has no generated init to seed them in. Seed from a literal and set the value ` +
          `in onMount.`,
      )
      _propSeededSignals = new Set()
    }
  }
  for (const s of synth.structs) {
    lines.push(emitSwiftStruct(s))
    lines.push('')
  }
  // Structs synthesized while the declarations and body emit (a plugin's inline type argument) land here at the end.
  const synthStructsAt = lines.length
  const synthStructsEmitted = synth.structs.length
  const generics = [...slotGenerics, ...(isLayout ? ['Content: View'] : [])]
  lines.push(
    generics.length > 0
      ? `struct ${swiftIdent(c.name)}<${generics.join(', ')}>: View {`
      : `struct ${swiftIdent(c.name)}: View {`,
  )
  lines.push(...propLines)
  if (isLayout) {
    lines.push(`  @ViewBuilder var content: () -> Content`)
  }
  // C4: when the component uses router hooks (useNavigate/useParams),
  // inject the SwiftUI Environment property so the hook call sites can
  // pass the active router to the runtime `useNavigate(router:)` /
  // `useParams(router:)` functions. Without this, SwiftUI's Environment
  // isn't readable from free functions — the runtime APIs take router
  // as an explicit arg.
  if (_usesRouter) {
    lines.push(`  @Environment(\\.pyreonRouter) private var pyreonRouter: PyreonRouter?`)
  }
  // Phase 4 follow-up: useColorScheme injection. SwiftUI's
  // `@Environment(\.colorScheme)` is the system-supplied "light"
  // or "dark" appearance — no runtime port needed (the platform
  // ships the primitive). Each useColorScheme decl's computed
  // property reads `pyreonColorScheme` to derive the "light"/"dark"
  // string.
  // Reserved rather than filled: a chart host with no theme reads the scheme
  // too (its colours become `pyreonColorScheme == .dark ? …` conditionals),
  // and that is only discovered while the BODY is emitted — the same slot
  // shape `useSizeClass` needs below.
  const colorSchemeSlot = lines.length
  const colorSchemeDeclared = _usesColorScheme
  if (_usesColorScheme) {
    lines.push(`  @Environment(\\.colorScheme) private var pyreonColorScheme: ColorScheme`)
  }
  // M2.2: useSizeClass injection. SwiftUI's `@Environment(\.horizontalSizeClass)`
  // is the system-supplied compact/regular width class — no runtime port
  // needed. Each useSizeClass decl's computed property reads
  // `pyreonSizeClass` to derive the "compact"/"regular" string. Optional
  // because the environment value is `UserInterfaceSizeClass?` (nil on
  // platforms/contexts without a class → treated as compact).
  // The slot is RESERVED rather than filled here, because a responsive
  // `style={{ x: [compact, regular] }}` also lowers to a size-class
  // conditional — and that is only discovered while the BODY is emitted,
  // which happens further down this same array. Splicing at the end lets the
  // real lowering be the single source of truth for whether the injection is
  // needed; a second "does this component use responsive styles?" scanner
  // here would be a parallel implementation free to drift from it.
  const sizeClassSlot = lines.length
  for (const d of c.decls) {
    // Phase 5b: value consts are body-local `let`s (a stored `let` property
    // can't reference @State at init), emitted just below — skip here.
    if (d.kind === 'value' || pluginDeclFeatures(d)?.lifecycleOnly === true) continue
    // on-mount decls emit at the HARNESS level (.onAppear after the body,
    // on the stable-identity host) — no stored property.
    if (d.kind === 'on-mount' || pluginDeclFeatures(d)?.lifecycleOnly === true) continue
    // An effect's body is its sibling `function` decl; with a cleanup, the closure it returned is held between runs
    // so the next run (and the view going away) can call it first.
    if (d.kind === 'effect') {
      if (d.cleanup) {
        const fn = swiftIdent(d.fn)
        lines.push(`  @State private var ${fn}Cleanup: (() -> Void)? = nil`)
        lines.push(`  private func ${fn}Run() { ${fn}Cleanup?(); ${fn}Cleanup = ${swiftEffectCall(d.fn)} }`)
      }
      continue
    }
    lines.push(`  ${emitJudged(d, () => emitSwiftDecl(d, inferCtx, synth))}`)
  }
  // A plugin's declarations that are declared TYPED with no initializer (a `@State` initializer cannot reference another
  // property) are seeded in a generated init() (`DeclEmitter.swiftInit`). Props are threaded as init params (reproducing
  // SwiftUI's memberwise init) so the component can still take props.
  const seededDecls = swiftInitDecls(c.decls)
  if ((seededDecls.length > 0 || _propSeedInits.size > 0) && !isLayout) {
    const params = c.props
      .map((p) =>
        typeIsOptional(p.type)
          ? `${swiftIdent(p.name)}: ${swiftType(p.type, synth, p.name)} = nil`
          : `${swiftIdent(p.name)}: ${swiftStoredParamType(p.type, swiftType(p.type, synth, p.name))}`,
      )
      .join(', ')
    lines.push(`  init(${params}) {`)
    for (const p of c.props) {
      lines.push(`    self.${swiftIdent(p.name)} = ${swiftIdent(p.name)}`)
    }
    for (const { decl, init } of seededDecls) {
      for (const line of init.lines(decl, swiftEmitContext(2))) lines.push(`    ${line}`)
    }
    // Inside init the prop names are the init PARAMETERS, so the initial value reads them directly.
    for (const [name, initial] of _propSeedInits) {
      lines.push(`    _${swiftIdent(name)} = State(initialValue: ${initial})`)
    }
    lines.push(`  }`)
  }
  // Hosts that need component state (<PlotChart dataZoom>) register it while
  // the body is emitted; it is spliced in here, before `var body`, afterwards.
  const pyreonHostStateAt = lines.length
  lines.push(`  var body: some View {`)
  // Phase 5b: plain value consts as body-local `let`s at the top of the
  // ViewBuilder (Swift infers the type; they may read @State properties).
  // Source order preserved so a value const can reference an earlier one.
  for (const d of c.decls) {
    if (d.kind === 'value') {
      lines.push(`    ${emitSwiftValueLet(d, 4)}`)
    }
  }
  // While emitting a layout's body, its `<RouterView />` emits `content()`.
  _emittingLayoutComponentSwift = isLayout
  // When the component has an async-source decl (`useFetch`), the appended `.task { }` MUST
  // attach to a STABLE-identity view. A bare `Group { if isPending … }`
  // (what `<Suspense>` / `<ErrorBoundary>` emit) is transparent —
  // SwiftUI redistributes `.task` onto the if/else BRANCH, so every time
  // the loading/error flag flips the branch's identity changes and the
  // task is cancelled + restarted → the fetch perpetually thrashes and
  // never settles (device-found: the boundary renders nothing — not even
  // its fallback). Wrapping the body in a concrete `ZStack` gives `.task`
  // a stable host that fires ONCE on appear; the inner conditional's
  // flips no longer touch the ZStack's identity. (Non-fetch components
  // keep the bare body — no `.task`, no restart hazard.)
  // The list is a SET declared beside the harness, not a chain of `_has*`
  // booleans. It was the latter, and had already been widened five times —
  // each widening adding one more thing to remember, in a place ~60 lines
  // from the emit that creates the requirement. Four kinds that DO emit a
  // lifecycle modifier were never added: `rate-limited`, `form`, `hotkey`
  // and `sortable` — the last of which carries a comment saying it has "the
  // same `.onAppear` rationale as table-state", which IS in the list. So a
  // `useSortable` beside a `<Suspense>` emitted `.onAppear` on exactly the
  // transparent `Group { if … else … }` every comment above says must never
  // happen.
  //
  // The invariant to hold when adding a decl kind: if its emit appends
  // `.task` / `.onAppear` / `.onDisappear` / `.background(Button…)` to the
  // component body, it belongs here. `lifecycleHostKinds.test.ts` derives
  // the answer from the emitter source rather than trusting this list.
  //
  // `form` is in the set unconditionally although it only emits `.onAppear`
  // when it carries an `onSubmit`: over-wrapping is a redundant `ZStack`
  // around a body that did not need a stable host, which is inert, while
  // under-wrapping is the device-found restart bug.
  const needsStableLifecycleHost = c.decls.some(
    (d) =>
      LIFECYCLE_HOST_DECL_KINDS.has(d.kind) ||
      serviceLifecycle(d) !== undefined ||
      pluginNeedsStableHost(d),
  )
  if (needsStableLifecycleHost) {
    lines.push(`    ZStack {`)
    lines.push(
      `      ${emitPluginRoot(c.decls, 'swift', swiftEmitContext, (at) => emitSwiftReturnExpr(c.returnExpr, at), 6)}`,
    )
    lines.push(`    }`)
  } else {
    lines.push(
      `    ${emitPluginRoot(c.decls, 'swift', swiftEmitContext, (at) => emitSwiftReturnExpr(c.returnExpr, at), 4)}`,
    )
  }
  _emittingLayoutComponentSwift = false
  // Form-binding arc: attach env/instance-capturing onSubmit callbacks
  // post-init (see the form-decl emit's comment for why init can't).
  // Rate limiters: attach the state-capturing action post-init, exactly as
  // the form's onSubmit below.
  for (const d of earlyLifecycleDecls(c.decls)) {
    for (const line of swiftLifecycleLines(d, swiftEmitContext(2)))
      lines.push(line === '' ? '' : `      ${line}`)
  }
  // onMount bodies → .onAppear on the stable host (sync statements; the
  // async-on-mount hook stays .task/useFetch). Multiple onMount calls emit
  // in source order.
  // useInterval / useTimeout → `.task`, which SwiftUI cancels when the view
  // disappears. That cancellation IS the web hooks' onUnmount cleanup, so no
  // handle has to be stored and no runtime is needed.
  // `.task(id:)` cancels and RESTARTS when the id changes, which is exactly
  // a restarting trailing-edge debounce — measured as the web contract
  // before this was written. No stored timer handle, no runtime.
  // effect(fn) → run on appear, and again on `.onChange(of:)` each reactive read the body can perform
  // (`effect-deps.ts`). Emitted BEFORE the onMount hooks: the web runs an effect during setup, before mount.
  const effects = swiftEffects(c)
  const rings = effectRings(effects)
  for (const effect of effects) {
    const ring = rings.find((one) => one.includes(effect))
    lines.push(`      .onAppear { ${ring === undefined ? effect.run : appearCalls(effect, ring)} }`)
    for (const trigger of effect.triggers) lines.push(`      .onChange(of: ${trigger}) { ${ring === undefined ? effect.run : settleCall(ring)} }`)
    if (effect.run === `${effect.fn}Run()`) lines.push(`      .onDisappear { ${effect.fn}Cleanup?(); ${effect.fn}Cleanup = nil }`)
  }
  for (const ring of rings) _hostStateDecls.push(...swiftRingLines(ring))
  _needsSwiftSameReads ||= rings.length > 0
  for (const d of c.decls) {
    if (d.kind !== 'on-mount') continue
    const bodyLines = withBodyLocals(d.body, () => emitSwiftStmtLines(d.body, 8).join('\n'))
    lines.push(`      .onAppear {`)
    lines.push(bodyLines)
    lines.push(`      }`)
    // The teardown `onMount` returned: runs when the view goes away, pairing with `.onAppear` re-running the body
    // when it comes back.
    if (d.cleanup !== undefined) {
      lines.push(`      .onDisappear {`)
      lines.push(emitSwiftStmtLines(d.cleanup, 8).join('\n'))
      lines.push(`      }`)
    }
  }
  // A plugin's own declarations may release what they hold when the view goes away
  // (`useFlow` disposes its listeners; a caller-owned `createFlow` does not).
  for (const d of c.decls) {
    if (!isHeadLifecycleDecl(d)) continue
    for (const line of swiftLifecycleLines(d, swiftEmitContext(2)))
      lines.push(line === '' ? '' : `      ${line}`)
  }
  // useHotkey → a hidden shortcut Button in `.background`.
  //
  // `.keyboardShortcut` attaches to a CONTROL, not to an arbitrary view: the
  // shortcut fires that control's action, so the Button's action IS the
  // handler. `.background` is what puts a control in the hierarchy from a
  // modifier position, and the zero frame plus zero opacity keep it from
  // affecting layout or being seen.
  //
  // (`.onKeyPress` would attach to any view but is iOS 17+ and has no modifier
  // overload, so it cannot express `mod+s` at all.)
  // A plugin container that binds its source and sinks here (`midOrder`) — closures over the component's own state,
  // which a property initializer cannot capture.
  for (const d of midLifecycleDecls(c.decls)) {
    for (const line of swiftLifecycleLines(d, swiftEmitContext(2)))
      lines.push(line === '' ? '' : `      ${line}`)
  }
  // Service lifecycle (services.ts `lifecycle`): START the live monitor. These
  // runtimes shipped a real monitor behind `start()` — NWPathMonitor, the
  // UIApplication lifecycle notifications, the uncaught-exception hook, the
  // push receipt pipeline — and nothing ever called it, so `useOnline()`
  // stayed frozen at its initial `true`, `usePush()` / `useAppState()` at
  // their seed (the NEVER-WIRED class; masked because a simulator is always
  // online and no test toggled connectivity). `.onDisappear { stop() }`
  // releases the monitor with the screen; both attach to the ZStack host
  // above, so branch flips can't spuriously stop it. `'start'` services
  // (the crash reporter) have nothing to release. The set of services that
  // need this is DATA, so a new reactive container cannot ship frozen by
  // omission: `check-native-lifecycle-wiring` gates the registry against it.
  // Emitted in service-registry order (not declaration order), so a component with
  // several keeps one stable modifier order.
  for (const svc of allServices()) {
    if (svc.lifecycle === undefined) continue
    for (const d of c.decls) {
      if (d.kind !== 'service' || d.hook !== svc.hook) continue
      const name = swiftIdent(d.name)
      if (svc.lifecycle !== 'stop') lines.push(`      .onAppear { ${name}.start() }`)
      if (svc.lifecycle !== 'start') lines.push(`      .onDisappear { ${name}.stop() }`)
    }
  }
  // A plugin's lifecycle that is emitted AFTER the compiler's own (`useQuery`, `useStream`), ordered by
  // `tailOrder` then declaration order — the fetch → query → stream grouping these harnesses always had.
  for (const d of tailLifecycleDecls(c.decls)) {
    for (const line of swiftLifecycleLines(d, swiftEmitContext(2)))
      lines.push(line === '' ? '' : `      ${line}`)
  }
  lines.push(`  }`, ...swiftMembersOfConsts(inferCtx), `}`)
  if (optionalSlotNames.length > 0 && optionalSlotFallback === null) {
    if (isLayout)
      initParams.push({ name: 'content', decl: '@ViewBuilder content: @escaping () -> Content' })
    lines.push(...emitSwiftOptionalSlotInits(c.name, initParams))
  }
  // Fill the reserved slot now that the body has been lowered — a responsive
  // style anywhere in it sets `_usesSizeClass`, and the property has to be
  // declared before the body that references it.
  if (_usesSizeClass) {
    lines.splice(
      sizeClassSlot,
      0,
      `  @Environment(\\.horizontalSizeClass) private var pyreonSizeClass: UserInterfaceSizeClass?`,
    )
  }
  // The colour-scheme slot, when a chart host in the body was the first reader (see its reservation above).
  if (_usesColorScheme && !colorSchemeDeclared) {
    lines.splice(
      colorSchemeSlot,
      0,
      `  @Environment(\\.colorScheme) private var pyreonColorScheme: ColorScheme`,
    )
  }
  _activePropsParamName = undefined
  _signalEnumTypes = new Map()
  _signalNames = new Set()
  _functionNames = moduleFunctionNamesSwift()
  _scopeModuleFunctions = new Set()
  _componentScopes = undefined
  _activeMemberPropNames = new Set()
  _usesRouter = false
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  if (_hostStateDecls.length > 0) {
    lines.splice(pyreonHostStateAt, 0, ..._hostStateDecls.map((l) => `  ${l}`))
    _hostStateDecls = []
  }
  if (synth.structs.length > synthStructsEmitted) {
    // Emitting a struct can synthesize a nested one, so drain until the list stops growing.
    const late: string[] = []
    for (let i = synthStructsEmitted; i < synth.structs.length; i++) late.push(emitSwiftStruct(synth.structs[i]!), '')
    lines.splice(synthStructsAt, 0, ...late)
  }
  // A plugin's deferred values (a chart handle's series count) are known only once the body has emitted.
  const joined = _pluginScope.finalize(lines.join('\n'))
  _pluginScope = outerPluginScope
  _activeSynth = undefined

  return joined
}

/**
 * Inline component-body value-consts into an expression by substituting
 * each value-const identifier with its defining expression (recursively,
 * to a fixpoint — so a const referencing another const fully resolves).
 * Used when emitting struct-level computeds, which can't reference the
 * body-local `let`s the value-consts emit as. Bounded passes guard
 * against a (malformed) cyclic const chain. Returns the expr unchanged
 * when there are no value-consts (zero cost for the common case).
 */
/** Pure construction-time seed: safe to duplicate into another initializer. */
/**
 * A seed is pure when it is fixed at construction: literals, and — when the component's prop names are given — a prop
 * read (`start`, `props.start`), since props do not change while the view is being constructed. A seed that reads a
 * prop is then seeded in the generated init rather than in a stored-property initializer (see `_propSeededSignals`).
 */
function isPureSeedExpr(e: ExprIR, props?: ReadonlySet<string>, propsParam?: string): boolean {
  switch (e.kind) {
    case 'literal':
      return true
    case 'identifier':
      return props?.has(e.name) === true
    case 'member':
      return propsParam !== undefined && e.object.kind === 'identifier' && e.object.name === propsParam
    case 'paren':
      return isPureSeedExpr(e.inner, props, propsParam)
    case 'unary':
      return isPureSeedExpr(e.argument, props, propsParam)
    case 'binary':
      return isPureSeedExpr(e.left, props, propsParam) && isPureSeedExpr(e.right, props, propsParam)
    case 'ternary':
      return (
        isPureSeedExpr(e.cond, props, propsParam) &&
        isPureSeedExpr(e.then, props, propsParam) &&
        isPureSeedExpr(e.otherwise, props, propsParam)
      )
    default:
      return false
  }
}

/**
 * Replace every zero-arg CALL of `name` (`count()`) in `expr` with
 * `replacement`. Deliberately PARTIAL — it covers the expression kinds a
 * signal initializer realistically carries; anything it misses leaves the
 * read in place, and the caller's TOTAL residual check
 * (`exprReferencesIdent`) then downgrades the decl to a loud warning instead
 * of a silent mis-emit. A nested arrow re-binding `name` shadows it — bail
 * (null) like `substituteIdentifier` does.
 */
function substituteSiblingRead(expr: ExprIR, name: string, replacement: ExprIR): ExprIR | null {
  if (
    expr.kind === 'call' &&
    expr.callee.kind === 'identifier' &&
    expr.callee.name === name &&
    expr.args.length === 0
  ) {
    return replacement
  }
  switch (expr.kind) {
    case 'call': {
      const args: ExprIR[] = []
      for (const arg of expr.args) {
        const n = substituteSiblingRead(arg, name, replacement)
        if (n === null) return null
        args.push(n)
      }
      const callee = substituteSiblingRead(expr.callee, name, replacement)
      if (callee === null) return null

      return { ...expr, callee, args }
    }
    case 'paren': {
      const inner = substituteSiblingRead(expr.inner, name, replacement)
      return inner === null ? null : { ...expr, inner }
    }
    case 'unary': {
      const argument = substituteSiblingRead(expr.argument, name, replacement)
      return argument === null ? null : { ...expr, argument }
    }
    case 'binary': {
      const left = substituteSiblingRead(expr.left, name, replacement)
      const right = substituteSiblingRead(expr.right, name, replacement)
      return left === null || right === null ? null : { ...expr, left, right }
    }
    case 'ternary': {
      const cond = substituteSiblingRead(expr.cond, name, replacement)
      const then = substituteSiblingRead(expr.then, name, replacement)
      const otherwise = substituteSiblingRead(expr.otherwise, name, replacement)

      return cond === null || then === null || otherwise === null
        ? null
        : { ...expr, cond, then, otherwise }
    }
    case 'member': {
      const object = substituteSiblingRead(expr.object, name, replacement)
      return object === null ? null : { ...expr, object }
    }
    case 'index': {
      const object = substituteSiblingRead(expr.object, name, replacement)
      const index = substituteSiblingRead(expr.index, name, replacement)
      return object === null || index === null ? null : { ...expr, object, index }
    }
    case 'array': {
      const elements: ExprIR[] = []
      for (const el of expr.elements) {
        const n = substituteSiblingRead(el, name, replacement)
        if (n === null) return null
        elements.push(n)
      }

      return { ...expr, elements }
    }
    case 'object': {
      const fields: { name: string; value: ExprIR }[] = []
      for (const f of expr.fields) {
        const v = substituteSiblingRead(f.value, name, replacement)
        if (v === null) return null
        fields.push({ ...f, value: v })
      }

      return { ...expr, fields }
    }
    case 'arrow': {
      if (expr.params.includes(name)) return null
      const body = substituteSiblingRead(expr.body, name, replacement)
      return body === null ? null : { ...expr, body }
    }
    default:
      // Uncovered kind: leave untouched — the residual check warns.
      return expr
  }
}

/**
 * The constants of the component that code reads where a nearer binding has a name that their value reads, each with the
 * member that holds the value. `const k = props.a + 1` cannot be written into `(a: number) => a + k`: `a` is the
 * parameter there.
 */
let _membersOfConsts: Map<ConstIR, string> = new Map()

/** The member for the constant `d`, under a name that nothing in the component reads or binds. */
function memberOfConst(d: ConstIR): string {
  const known = _membersOfConsts.get(d)
  if (known !== undefined) return known
  const others = new Set(_membersOfConsts.values())
  const member = nextFreeName(`__pyreonConst_${d.name}`, (taken) => others.has(taken) || _componentScopes?.uses(taken) === true)
  _membersOfConsts.set(d, member)
  const held = _activeInferCtx.valueConsts.get(d.name)
  const type = computedTypeOf(d.type, held === undefined || held.kind === 'unknown' ? inferType(d.expr, { ..._activeInferCtx, locals: new Map() }) : held, true)
  _activeInferCtx.valueConsts.set(member, type)
  if (typeIsFunctionOrOptionalFunction(type)) _functionNames.add(member)

  return member
}

/** The members of `memberOfConst`. Each value is written where only the component's own names are, and may need another member. */
function swiftMembersOfConsts(inferCtx: InferenceCtx): string[] {
  const members: string[] = []
  for (const [d, member] of _membersOfConsts) {
    const type = inferCtx.valueConsts.get(member)!
    const value = swiftConstValue(d, inlineValueConsts(d.expr), 2)
    const annotation = (type.kind === 'unknown' ? annotateComputedLiteral(member, d.expr, inferCtx) : null) ?? swiftType(type)
    if (isUntyped(annotation, type)) _pushSwiftEmitWarning(untypedConstMemberWarning(d.name))
    members.push(`  private var ${member}: ${annotation} { ${value} }`)
  }

  return members
}

/** A constant of the component. A list of words says of which union they are: where it is read, the start of a signal for one, it is written out. */
const withItsWords = (d: ConstIR): ConstIR =>
  isListOfWords(d, _enumTyping) && d.expr.kind === 'array' && d.type?.kind === 'array' ? { ...d, expr: { ...d.expr, elementType: d.type.element } } : d

const untypedConstMemberWarning = (name: string): string =>
  `The constant \`${name}\` is read where something nearer has a name that its value reads, so on iOS it is a property of the view, and the compiler cannot tell its type: this does not compile. Give the parameter or the local that stands nearer another name.`

/** The names that the value of the component's constant `name` reads, with those that the constants in it read. */
function readsOfConst(name: string, reads: Set<string> = new Set()): ReadonlySet<string> {
  const d = _componentConsts.get(name)
  if (d === undefined) return reads
  walkScoped(d.expr, [], (e, isBound) => {
    const read = e.kind === 'member' && isPropsRef(e.object) ? memberName(e.property) : e.kind === 'identifier' && !isBound(e.name) ? e.name : undefined
    if (read !== undefined && !reads.has(read)) readsOfConst(read, reads.add(read))

    return false
  })

  return reads
}

function inlineValueConsts(expr: ExprIR): ExprIR {
  if (_componentValueConstExprs.size === 0) return expr
  let cur = expr
  for (let pass = 0; pass <= _componentValueConstExprs.size; pass++) {
    const before = JSON.stringify(cur)
    for (const [name, d] of _componentConsts) {
      // Wrap the inlined definition in parens so precedence is preserved:
      // `b * 10` with `b = a + 1` must inline to `(a + 1) * 10`, NOT
      // `a + 1 * 10`. Redundant parens on a bare literal/identifier are
      // harmless and compile fine.
      const isHidden = (at: ExprIR): boolean => at.kind === 'identifier' && [...readsOfConst(name)].some((read) => ownerOfKey(read, at) === 'nested')
      const next = substituteMatching(cur, {
        matches: (e) => e.kind === 'identifier' && e.name === name && ownerHere(name, e) !== 'nested',
        replacement: (e) => (isHidden(e) ? madeIdentifier(memberOfConst(d)) : { kind: 'paren', inner: d.expr }),
        shadow: name,
      })
      if (next !== null) cur = next
    }
    if (JSON.stringify(cur) === before) break
  }

  return cur
}

/**
 * Apply `inlineValueConsts` to every expression inside a statement tree
 * (multi-statement computed bodies). Recurses into nested blocks. Same
 * rationale as the single-expression path — a struct-level computed
 * getter can't see body-local value-const `let`s.
 */
function inlineValueConstsInStmts(stmts: StatementIR[]): StatementIR[] {
  if (_componentValueConstExprs.size === 0) return stmts
  const mapStmt = (s: StatementIR): StatementIR => {
    switch (s.kind) {
      // A declaration-only `let out: string` carries no expression to inline.
      case 'declare':
        return s
      case 'let':
        return { ...s, expr: inlineValueConsts(s.expr) }
      case 'assign':
        return { ...s, target: inlineValueConsts(s.target), value: inlineValueConsts(s.value) }
      case 'if':
        return {
          ...s,
          cond: inlineValueConsts(s.cond),
          then: s.then.map(mapStmt),
          ...(s.elseBody ? { elseBody: s.elseBody.map(mapStmt) } : {}),
        }
      case 'return':
        return s.expr ? { ...s, expr: inlineValueConsts(s.expr) } : s
      case 'expr':
        return { ...s, expr: inlineValueConsts(s.expr) }
      case 'break':
      case 'continue':
        return s
      case 'while':
        return { ...s, cond: inlineValueConsts(s.cond), body: s.body.map(mapStmt) }
      case 'do-while':
        return { ...s, cond: inlineValueConsts(s.cond), body: s.body.map(mapStmt) }
      case 'for-range':
        return {
          ...s,
          from: inlineValueConsts(s.from),
          to: inlineValueConsts(s.to),
          ...(s.step ? { step: inlineValueConsts(s.step) } : {}),
          body: s.body.map(mapStmt),
        }
      case 'for-of':
        return { ...s, iterable: inlineValueConsts(s.iterable), body: s.body.map(mapStmt) }
      case 'switch':
        return {
          ...s,
          discriminant: inlineValueConsts(s.discriminant),
          cases: s.cases.map((c) => ({
            tests: c.tests.map(inlineValueConsts),
            body: c.body.map(mapStmt),
          })),
        }
      case 'throw':
        return s.message ? { ...s, message: inlineValueConsts(s.message) } : s
      case 'try':
        return {
          ...s,
          body: s.body.map(mapStmt),
          ...(s.catchBody ? { catchBody: s.catchBody.map(mapStmt) } : {}),
          ...(s.finallyBody ? { finallyBody: s.finallyBody.map(mapStmt) } : {}),
        }
    }
  }

  return stmts.map(mapStmt)
}

/**
 * One template-literal interpoland. A Double goes through the runtime's
 * `pyreonNumberString`, because Swift interpolation prints a whole-valued
 * Double as `7.0` where JavaScript's `String(number)` prints `7` — every axis
 * tick, counter and label built from arithmetic would otherwise read
 * differently on iOS than on the web.
 */
/**
 * The web's text of a value of type `t` as an ARRAY element (`String(x)` on it, as `join` and an array's own text do):
 * an absent element is "", a Double prints as JavaScript prints it, a nested array is its own elements joined by ",".
 */
function swiftElementText(t: TypeIR, v: string): string {
  const optional = absentSpelling(t) !== null
  const present = unwrapOptionalType(t)
  // A string union is an enum here, and its text is its raw value: an interpolation would print the name of the case.
  const text = present.kind === 'typeRef' && _enumNames.has(present.name) ? enumRawValue(v, optional) : v
  if (optional) return `pyreonOptionalText(${text}, "")`
  if (text !== v) return text
  const n = normalizeNumericAlias(t)
  if (n.kind === 'string') return v
  if (n.kind === 'number' && n.float === true) return `pyreonNumberString(${v})`
  if (n.kind === 'array') return swiftArrayText(n, v)
  if (namedEnum(n, _enumTyping) !== undefined) return enumRawValue(v, false)

  // `String(…)` has no form for a struct, and an interpolation takes every value.
  if (n.kind === 'typeRef') return `"\\(${v})"`

  return n.kind === 'number' || n.kind === 'boolean' ? `String(${v})` : `pyreonOptionalText(${v}, "")`
}

/** The web's text of an array (`String(xs)`, `${xs}`, `'a' + xs`, `xs.toString()`, `xs.join(sep)`). */
function swiftArrayText(t: Extract<TypeIR, { kind: 'array' }>, v: string, sep = '","'): string {
  const el = normalizeNumericAlias(t.element)
  if (el.kind === 'string' && absentSpelling(t.element) === null) return `${v}.joined(separator: ${sep})`

  return `${v}.map { ${swiftElementText(t.element, '$0')} }.joined(separator: ${sep})`
}

type BinaryIR = Extract<ExprIR, { kind: 'binary' }>

/** Whether it is a `+` that joins text: one side is a string, or an enum (a string on the web). */
function isTextPlus(e: BinaryIR): boolean {
  return e.op === '+' && [e.left, e.right].some((side) => inferType(side, _activeInferCtx).kind === 'string' || enumTypeOfExpr(side) !== undefined)
}

/** An operand of a text `+` as Swift text. */
function swiftTextPart(sub: ExprIR, emitted: string): string {
  // An OPTIONAL operand: `"n=" + u.nick` did not compile on Swift, and prints `n=null` on Kotlin.
  const spelling = interpolandAbsentSpelling(sub, (x) => inferType(x, _activeInferCtx))
  // An enum operand is its raw value (enum-string.ts).
  const raw = swiftEnumRaw(sub, emitted)
  if (raw !== undefined) return spelling !== null ? optionalTextCall(raw, spelling) : raw
  if (spelling !== null) return optionalTextCall(emitted, spelling)
  const t = normalizeNumericAlias(inferType(sub, _activeInferCtx))
  // A DOUBLE operand takes the JS-faithful formatter: `String(250.0)`
  // is `"250.0"` in Swift but `"250"` in JS, and the int-division →
  // Double coercion makes almost every computed number a Double — so
  // `'pct=' + a / b * 100` rendered `pct=250.0`, on both targets.
  if (t.kind === 'number' && t.float === true) {
    return `pyreonNumberString(${emitted})`
  }
  if (t.kind === 'array') return swiftArrayText(t, emitted)

  return t.kind === 'number' || t.kind === 'boolean' ? `String(${emitted})` : emitted
}

/**
 * The parts of a text `+`, left to right. Swift solves a chain of `+` as one expression, and with a closure or a `??` in
 * one part (or many calls) its type checker gives up: "unable to type-check this expression in reasonable time" (Swift 6.1).
 * Such a chain is one call, whose arguments are solved one by one.
 */
function swiftTextChain(e: BinaryIR, indent: number): string {
  const parts: ExprIR[] = [e.right]
  let first = e.left
  while (first.kind === 'binary' && isTextPlus(first)) {
    parts.unshift(first.right)
    first = first.left
  }
  parts.unshift(first)
  const texts = parts.map((part) => swiftMixedText(part, indent) ?? swiftTextPart(part, emitSwiftExpr(part, indent)))
  const computed = texts.filter((text, i) => parts[i]!.kind !== 'literal' && text.includes('('))
  const heavy = computed.some((text) => text.includes('{') || text.includes('.joined(') || text.includes(' ?? '))

  return computed.length > (heavy ? 1 : 6) ? `pyreonText(${texts.join(', ')})` : texts.join(' + ')
}

/**
 * An always-absent value (`Never?`, a helper that returns only `null` / `undefined`, nil-only.ts) where a position
 * needs an optional of some other type: `pyreonAbsent(<emitted>)`, which takes that type from its context.
 */
function swiftAbsentAs(expr: ExprIR, emitted: string): string {
  const x = expr.kind === 'paren' ? expr.inner : expr
  if (x.kind === 'literal') return emitted

  return nilOnlyKind(inferType(x, _activeInferCtx)) !== undefined ? `pyreonAbsent(${emitted})` : emitted
}

function swiftTemplatePart(expr: ExprIR, indent: number): string {
  const mixed = swiftMixedText(expr, indent)
  if (mixed !== undefined) return mixed
  const emitted = emitSwiftExpr(expr, indent)
  // An optional interpoland prints `Optional(3)` / `nil` under Swift interpolation (optional-text.ts).
  const spelling = interpolandAbsentSpelling(expr, (x) => inferType(x, _activeInferCtx))
  // An enum interpolates its raw value (`list-view`), never the case name `listView` (enum-string.ts).
  const raw = swiftEnumRaw(expr, emitted)
  if (raw !== undefined) return spelling !== null ? optionalTextCall(raw, spelling) : raw
  if (spelling !== null) return optionalTextCall(emitted, spelling)
  const t = normalizeNumericAlias(inferType(expr, _activeInferCtx))
  // An array prints its elements joined by "," (Swift's own text is its debug description, `[7.0, 0.5]`).
  if (t.kind === 'array') return swiftArrayText(t, asReceiver(expr, emitted))

  return t.kind === 'number' && t.float === true ? `pyreonNumberString(${emitted})` : emitted
}

/** The row struct's fields, whether inline-object or a named struct. */
function resolveSwiftStructFields(
  elem: TypeIR,
  synth: SwiftSynthCtx | undefined,
): { name: string; type: TypeIR }[] {
  if (elem.kind === 'object') return elem.fields
  if (elem.kind === 'typeRef') {
    // A file-level `type X = { … }` / `interface X` is a DECLARED struct, not one synthesised for this component —
    // the Kotlin resolver has always checked both; this one only checked the component's own, so `rowFields` came
    // back empty for every declared type.
    const s =
      synth?.structs.find((st) => st.name === elem.name) ??
      _structDefs.find((st) => st.name === elem.name) ??
      _synthExprStructs.find((st) => st.name === elem.name)
    if (s) return s.fields
  }

  return []
}

/**
 * SwiftUI `KeyEquivalent` for a parsed hotkey base key.
 *
 * Named keys have STATIC members (`.escape`, `.upArrow`); everything else is a
 * character literal. Returning `null` for a key with no SwiftUI spelling lets
 * the caller warn by name instead of emitting something that will not compile.
 */

/** The pending / failed conditions of one async source (a plugin declaration that declares `asyncState`). */
function asyncStateSwift(d: DeclIR, indent: number): { pending: string; error: string } {
  return pluginAsyncState(d, 'swift', swiftEmitContext(indent))!
}

/**
 * The router calls a guard with the target path; a parameterless one is adapted, not passed bare. So is one that can
 * throw: a guard that gives no answer refuses, as on the web, and a hook that fails ends there. `redirected`: the table
 * has redirects, so the path a guard judges is where the navigation lands (`swiftRedirects`).
 */
function swiftGuardRef(field: 'beforeEach' | 'afterEach', zeroArg: readonly string[] | undefined, fn: string, redirected: boolean): string {
  const takesPath = !(zeroArg ?? []).includes(fn)
  const throwing = _swiftThrowingFns.has(fn)
  if (takesPath && !throwing && !redirected) return swiftIdent(fn)
  const call = `${swiftIdent(fn)}(${!takesPath ? '' : redirected ? '__pyreonLanding(to)' : 'to'})`
  const body = !throwing ? call : field === 'beforeEach' ? `(try? ${call}) ?? false` : `_ = try? ${call}`

  return `{ ${takesPath ? 'to' : '_'} in ${body} }`
}

/** `__pyreonLanding`: the path a navigation lands on, through the route table's redirects (`redirectTable`). */
function swiftRedirects(table: NonNullable<ReturnType<typeof redirectTable>>): string[] {
  const rows = table.rows.map((r) => `(${swiftStr(r.path)}, ${r.to === undefined ? 'nil' : swiftStr(r.to)})`).join(', ')
  const otherwise = table.unmatched === undefined ? 'to' : swiftStr(table.unmatched)

  return [
    `let __pyreonRedirects: [(String, String?)] = [${rows}]`,
    `let __pyreonLanding: (String) -> String = { to in __pyreonRedirects.first { PyreonRouter.matchPath(to, $0.0) != nil }.map { $0.1 ?? to } ?? ${otherwise} }`,
  ]
}

/** The redirects a router's guards judge through, when one of them takes the path. */
function swiftGuardRedirects(d: Extract<DeclIR, { kind: 'router' }>): ReturnType<typeof redirectTable> {
  const readsPath = [...(d.beforeEach ?? []), ...(d.afterEach ?? [])].some((fn) => !(d.zeroArgGuards ?? []).includes(fn))
  if (d.routes === undefined || !readsPath) return undefined
  const plan = planRoutes(d.routes)
  const table = redirectTable(plan)
  // An app without a `/` route opens on its first page (`homePath`), so that page is what `/` asks for.
  const home = homePath(plan)
  const opened = home === undefined || home === '/' ? undefined : rootEntry(plan, home)
  if (opened === undefined) return table

  return { ...table, rows: [{ path: '/', to: opened.path }, ...(table?.rows ?? [])] }
}

/**
 * A dot read of a STRING-KEYED record (`rec.fields.title` on `Record<string, string>`, `PyreonRecord.fields`). Natively
 * the record is a dictionary / map, which has no `.title`: the read was emitted verbatim and failed both builds with no
 * warning. It lowers to a subscript with the value type's empty value for an absent key, as `useParams` fields do.
 * `null` when the receiver is not such a map, or its value type has no empty value (the caller then warns).
 */
const RECORD_MAP_MEMBERS: ReadonlySet<string> = new Set(['get', 'set', 'has', 'delete', 'clear', 'keys', 'values', 'entries', 'forEach', 'size'])

function pushRecordDotWarning(property: string): void {
  const w = `A dot read \`.${property}\` of a string-keyed record whose values are not strings, numbers or booleans has no native lowering (a dictionary / map has no \`.${property}\`). It does not compile on iOS or Android; read it with \`record['${property}']\` from a typed shape instead.`
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

function emitSwiftDecl(
  d: DeclIR,
  inferCtx: ReturnType<typeof buildInferenceCtx>,
  synth?: SwiftSynthCtx,
): string {
  // on-mount emits at the harness level (see emitSwiftComponent) — the
  // caller skips it; this defensive return keeps the union narrowed.
  // Harness-level: emitted as a `.task` modifier after the body, not as a
  // declaration.
  // `hotkey` joins them — it becomes a hidden shortcut Button in `.background`,
  // and it carries a `body` like a computed does, so without this narrow it
  // reaches the `if (d.body !== undefined)` branch below and is treated as one.
  if (d.kind === 'on-mount' || d.kind === 'effect') return ''
  // Seeded with the SOURCE, so the value is available immediately — the web
  // hook has no first-delay gap and a field that rendered empty for the
  // delay on every mount would be a visible divergence. The debounce itself
  // is the .task(id:) appended after the body.
  // The runtime holds the cancellable handle and the latest-args slot, so
  // the binding is a plain @State instance the call sites reach through.
  // Phase 5b: a plain value const. Normally emitted as a body-local `let` by
  // emitSwiftComponent (a stored property can't reference @State at init);
  // this defensive case keeps the emit total if reached elsewhere.
  if (d.kind === 'value') {
    return emitSwiftValueLet(d, 2)
  }
  if (d.kind === 'signal') {
    // Pass the synth ctx so an inline anonymous object type in the
    // signal generic synthesizes (or reuses) a struct instead of
    // degrading — the structs were pre-collected + emitted by
    // emitSwiftComponent; `synthesizeSwiftTypeName` is deterministic so
    // this resolves to the same name. `d.name` drives the struct name.
    const type = swiftType(d.type, synth, d.name)
    // If the signal's declared type is a known enum, set the active-enum
    // context so the initial-value emit knows to rewrite a string literal
    // (`"all"`) as an enum case (`.all`).
    const isEnumTyped = d.type.kind === 'typeRef' && _enumNames.has(d.type.name)
    if (isEnumTyped) _activeEnumType = (d.type as { name: string }).name
    // A @State initializer is a STORED-PROPERTY initializer: it cannot
    // reference the body-local `let`s that value-consts emit as (`cannot
    // find 'start' in scope` — warning-free, real-SDK-typecheck-only).
    // Inline them, exactly as struct-level computeds and handler bodies
    // already do; mutated (`let x = 1; x++`) vars are excluded upstream.
    const effInitial = _siblingSignalSeeds.get(d.name) ?? inlineValueConsts(d.initial)
    const initial = emitSwiftAgainst(d.type, effInitial, 0)
    _activeEnumType = undefined
    // Parse-time inference returned unknown for an object-literal (or
    // array-of-object-literal) initializer, but the VALUE emit above just
    // synthesized/resolved a struct for it — annotate with THAT name.
    // `@State var items: Any = [__Obj0(...)]` is a silent broken build:
    // `items[0].name` → "value of type 'Any' has no subscripts" under the
    // real-SDK typecheck, with zero warnings (parse-only validation passes).
    let anno = type
    if (type === 'Any' || type === '[Any]') {
      // Ctx inference first (the debounced-value precedent): a scalar seed
      // (`signal(start)`, `signal(a * 2)`) types through `valueConsts` /
      // signal types in the component ctx. Object literals fall through to
      // the shared struct-name resolution.
      const t = inferType(effInitial, _exprInferCtx)
      anno =
        t.kind !== 'unknown'
          ? swiftType(t, synth, d.name)
          : (synthSwiftSignalAnnotation(d.initial) ?? type)
    }
    // A signal that outlives the process (`storageKey`): the loaded plugin's persistence backend owns the declaration —
    // its own runtime wrapper, or SwiftUI's `@AppStorage` for the types the platform persists directly (scalars,
    // RawRepresentable enums, optionals of them). The core decides only WHICH, not what the primitive is called.
    if (d.storageKey !== undefined) {
      return persistenceFor(d.storageKey).swift(
        {
          name: d.name,
          key: d.storageKey,
          type: anno,
          initial,
          nativeType: isAppStorageNativeType(d.type),
          emptyList: false,
        },
        swiftEmitContext(0),
      )
    }
    // Seeded from a prop: declared without an initializer and seeded in the generated init (see _propSeededSignals).
    if (_propSeededSignals.has(d.name) && anno !== 'Any' && anno !== '[Any]') {
      _propSeedInits.set(d.name, initial)
      return `@State private var ${swiftIdent(d.name)}: ${anno}`
    }

    return `@State private var ${swiftIdent(d.name)}: ${anno} = ${initial}`
  }
  if (d.kind === 'function') {
    return emitSwiftFunction(d, 'private', inferCtx)
  }
  // C4: router instance — `const router = createRouter({...})` →
  // `@State private var router = PyreonRouter()`. SwiftUI's `@State`
  // is the canonical wrapper for view-owned mutable state; the
  // PyreonRouter class is @Observable so changes to its `path` stack
  // propagate to NavigationStack(path:) via SwiftUI's Observation
  // framework. The createRouter() routes config is dropped — routes
  // are wired by the host via `.navigationDestination(for:)`.
  if (d.kind === 'router') {
    // The constructor takes everything the config declares: the tabs of a tab-bar router (one stack each, #4060) and the
    // global guards and hooks. A guard must be there WHEN the router is built, because the constructor commits the
    // initial path (the link that opened the app) and gates it like any other navigation.
    const args: string[] = []
    if (d.tabs !== undefined) {
      args.push(`tabs: [${d.tabs.map((t) => `PyreonRouterTab(name: ${swiftStr(t.name)}, root: ${swiftStr(t.root)})`).join(', ')}]`)
    }
    const redirects = swiftGuardRedirects(d)
    for (const [label, fns] of [['beforeEach', d.beforeEach], ['afterEach', d.afterEach]] as const) {
      if (fns !== undefined && fns.length > 0) {
        args.push(`${label}: [${fns.map((fn) => swiftGuardRef(label, d.zeroArgGuards, fn, redirects !== undefined)).join(', ')}]`)
      }
    }
    if (redirects !== undefined) {
      const lines = [...swiftRedirects(redirects), `return PyreonRouter(${args.join(', ')})`]

      return `@State private var ${swiftIdent(d.name)} = {\n${lines.map((l) => `    ${l}`).join('\n')}\n  }()`
    }

    return `@State private var ${swiftIdent(d.name)} = PyreonRouter(${args.join(', ')})`
  }
  // C4: router hook — `const navigate = useNavigate()` →
  // `private var navigate: (String) -> Void { useNavigate(router:
  // pyreonRouter) }`. MUST be a computed property (not stored `let`):
  // SwiftUI @Environment properties aren't readable at struct-init
  // time (when stored let-initializers run), only at body-resolution
  // time. Computed properties are called on every body access AFTER
  // @Environment is set — the canonical SwiftUI pattern for
  // env-dependent derivations. `useParams()` follows the same shape;
  // return types are per the runtime's signature ((String) -> Void
  // for navigate, [String: String] for params).
  // Phase B6: `const data = useLoaderData<User>()` → a COMPUTED
  // property reading the active router's loaderData entry for the
  // current path, type-cast to T?. MUST be computed (not stored let):
  // the initializer references `pyreonRouter` (@Environment), which
  // isn't readable at stored-let-init time — same constraint
  // useParams + useColorScheme document.
  //
  // Emit shape:
  //   private var data: User? { useLoaderData(router: pyreonRouter) }
  //
  // The runtime's `useLoaderData<T>(router:)` helper handles the
  // optional-router + cast-on-mismatch defensive defaults — returns
  // nil when router is absent, when no loaderData entry exists for
  // currentPath, or when the stored value doesn't cast to T.
  // Phase 3: `const { id } = useParams()` → one COMPUTED property per field,
  // each reading the active router's params map. MUST be computed (not stored
  // `let`): the initializer references `pyreonRouter` (@Environment), which
  // isn't readable at stored-property-init time — same constraint the
  // useNavigate/useParams router-hook emit documents above. Multi-field
  // destructures emit one line each (caller indents the first; rest self-indent).
  // `useToggle` / `useCounter` — a plain @State field. The mutators are
  // rewritten at their use sites (see the call case), so there is no runtime
  // and no wrapper type.
  // FFI: `const bt = useNativeModule<T>('Bluetooth')` → an @State
  // instance of the APP's own class. Identical shape to the built-in
  // fire-and-forget services above — the only difference is that the
  // type comes from the user's Swift sources, not PyreonRuntime, so the
  // app's own `swiftc` run is what validates it (methods and property
  // reads pass through unchanged). Requires a no-argument initialiser;
  // mark the class `@Observable` if its state should drive the view.
  // Plain service containers (share, linking, haptics, notifications, biometrics,
  // pickers, camera) — one generic branch rendered from the descriptor in
  // services.ts. Methods flow through unchanged (no `.value` rewrite, no ctor
  // arg from the call).
  if (d.kind === 'service') {
    return `@State private var ${swiftIdent(d.name)} = ${serviceFor(d.hook).swift}`
  }
  // A declaration a plugin recognized (`CompilerPlugin.calls`) — emitted by its owner.
  if (d.kind === 'ext') return emitPluginDecl(d, 'swift', swiftEmitContext(2))
  // Phase 4 follow-up: `const scheme = useColorScheme()` → a computed
  // property reading the View's @Environment(\.colorScheme) injection
  // (added at the component-emit level via _usesColorScheme). Returns
  // a `"light" | "dark"` string for parity with the web hook so
  // cross-platform code reading `scheme === 'dark'` works on all
  // three targets. Computed (not stored let) because @Environment
  // isn't readable at stored-property-init time — same constraint
  // the router hooks document.
  // M2.2: `const sizeClass = useSizeClass()` → a computed property
  // reading the View's @Environment(\.horizontalSizeClass) injection
  // (added via _usesSizeClass). Returns a `"compact" | "regular"`
  // string for parity with the web hook so cross-platform code reading
  // `sizeClass === 'regular'` works on all three targets. `.regular`
  // is the expanded (iPad / landscape / split) width; nil or `.compact`
  // → "compact". Computed for the same @Environment-init reason as
  // color-scheme.
  // computed — infer the return type from the expression body so we
  // can emit a typed computed property. Falls back to `Any` for cases
  // the inference can't resolve (the emit still produces compilable
  // code via the fallback `swiftType` for `unknown`).
  //
  // Phase 2 follow-up: when the IR carries `body` (multi-statement
  // BlockStatement form), emit a multi-statement Swift getter
  // preserving `let` bindings, `if` early-returns, and the final
  // return. Closes the TodoMVC `visible: Any { xs }` typecheck
  // blocker where the parser used to silently drop pre-return
  // statements.
  if (d.body !== undefined) {
    // Use the pre-computed type from buildInferenceCtx's Pass 2
    // (which populates `locals` from the body's `let` bindings before
    // walking to the first return). Falls back to `unknown` (→ `Any`)
    // if the computed wasn't pre-inferred for some reason — defensive.
    const inferred = inferCtx.computeds.get(d.name) ?? { kind: 'unknown' as const }
    const swiftReturnType = swiftType(inferred)
    // Seed this computed body's LOCAL `const`/`let` types into the infer ctx so
    // a later type-dependent emit inside the body resolves them — e.g. `const
    // found = todos.find(…); return found ? found.text : "…"` now sees `found`
    // is optional and lowers the ternary condition to `found != nil`. The
    // computed-body emit is the third statement-body path (after handler /
    // function-decl decls) — without this, a computed-body-LOCAL optional in a
    // condition emitted the bare optional (a non-Bool condition). Restored
    // after (scoped to this body).
    const inlinedStmts = inlineValueConstsInStmts(d.body)
    const bodyLines = withBodyLocals(inlinedStmts, () => emitSwiftStmtLines(inlinedStmts, 4).join('\n'))
    const last = inlinedStmts[inlinedStmts.length - 1]
    const returned = inferred.kind === 'unknown' && last?.kind === 'return' ? last.expr : undefined
    const annotated = returned === undefined ? null : withBodyLocals(inlinedStmts, () => annotateComputedLiteral(d.name, returned, inferCtx))

    return [`private var ${swiftIdent(d.name)}: ${untypedComputedCheck(d, annotated ?? swiftReturnType, inferCtx, inferred)} {`, bodyLines, `  }`].join('\n')
  }
  // Legacy single-expression shape — same pre-computed lookup. Inline any
  // referenced value-consts (body-local `let`s the struct-level computed
  // can't see) so the emitted getter compiles.
  // A precomputed `unknown` is re-inferred here: an EARLIER computed returning an object literal may have registered
  // its synthesized struct since (`annotateComputedLiteral`), so `stats().sum + 1` now resolves.
  const pre = inferCtx.computeds.get(d.name)
  const inferred = pre === undefined || pre.kind === 'unknown' ? computedType(d, inferType(d.expr!, inferCtx), inferCtx) : pre
  const swiftReturnType = swiftType(inferred)
  const value = emitSwiftExpr(inlineValueConsts(d.expr!), 0)
  const annotated = inferred.kind === 'unknown' ? annotateComputedLiteral(d.name, d.expr!, inferCtx) : null
  if (annotated === null && inferred.kind !== 'unknown') inferCtx.computeds.set(d.name, inferred)

  return `private var ${swiftIdent(d.name)}: ${untypedComputedCheck(d, annotated ?? swiftReturnType, inferCtx, inferred)} { ${value} }`
}

/**
 * A computed whose value is an object literal (or an array of same-shaped ones) has no NAMED type to infer — the
 * emit synthesizes `__ObjN` for it — so its getter was annotated `Any`, and the first field read on it failed the
 * typecheck (`value of type 'Any' has no member 'sum'`) with no warning. Kotlin never had this: `derivedStateOf`
 * infers its own type. Resolve the struct the VALUE emit already used (called after it, so this is a dedup lookup
 * that cannot move `__ObjN` numbering — the signal twin, `synthSwiftSignalAnnotation`, makes the same argument), and
 * register its fields + the computed's type so a downstream `stats().sum` infers too.
 */
function annotateComputedLiteral(
  name: string,
  expr: ExprIR,
  inferCtx: ReturnType<typeof buildInferenceCtx>,
): string | null {
  let ex = expr
  while (ex.kind === 'paren') ex = ex.inner
  const anno = synthSwiftSignalAnnotation(ex)
  if (anno === null) return null
  const isArray = anno.startsWith('[')
  const structName = isArray ? anno.slice(1, -1) : anno
  const st = [..._declaredStructs, ..._synthExprStructs].find((x) => x.name === structName)
  if (st !== undefined && !inferCtx.structs.has(structName)) {
    inferCtx.structs.set(structName, new Map(st.fields.map((f) => [f.name, f.type])))
  }
  const ref: TypeIR = { kind: 'typeRef', name: structName, args: [] }
  inferCtx.computeds.set(name, isArray ? { kind: 'array', element: ref } : ref)

  return anno
}

/** The text of a value of two kinds (mixed-text.ts), or undefined for any other value. */
function swiftMixedText(e: ExprIR, indent: number, place: MixedPlace = 'string'): string | undefined {
  const mixed = mixedValue(e, _activeInferCtx, place)

  return mixed === null ? undefined : emitSwiftLogicalValue(mixed, indent)
}

/** Whether the place says that it holds a value of any type. */
const isToldAny = (): boolean => _expectedType !== undefined && isAny(_expectedType)

/** A choice between two kinds as a value (`Any?`). Swift has to be told its type where the place, or a closure, does not say it. */
const swiftAsAny = (value: string): string => (isToldAny() || value.startsWith('{') ? value : `(${value} as Any?)`)

function swiftMixedValue(e: Extract<ExprIR, { kind: 'logical' | 'ternary' }>, indent: number): string | undefined {
  if (isToldAny() && e.kind === 'ternary') return undefined
  const value = swiftMixedText(e, indent, 'value')

  return value === undefined ? undefined : swiftAsAny(value)
}

/** `a && b` / `a || b` as the operand it gives (logical-value.ts). */
function emitSwiftLogicalValue({ choice, type, bound }: LogicalValue, indent: number): string {
  if (bound === undefined) return `(${emitSwiftAgainst(type, choice, indent)})`
  const value = withSwiftLocals([[bound.name, bound.type]], () => emitSwiftAgainst(type, choice, indent))

  return `{ () -> ${swiftType(type)} in let ${bound.name} = ${emitSwiftExpr(bound.value, indent)}; return ${value} }()`
}

const NO_NAMES: ReadonlySet<string> = new Set()

/** The names whose types a caller gives for the function that is emitted next: it does not hide them as its parameters (`paramsOf`). */
let _namesGivenTypes = NO_NAMES

/**
 * Write the body `stmts` with the types of its own `const`s and `let`s known to both inference contexts. Inside a
 * component the two are one object, which is typed and restored once.
 */
function withBodyLocals<T>(stmts: StatementIR[], write: () => T): T {
  const contexts = [...new Set([_exprInferCtx, _activeInferCtx])]
  const saved = contexts.map((c) => seedHandlerLocals(stmts, c))
  try {
    return write()
  } finally {
    contexts.forEach((c, at) => {
      c.locals = saved[at]!
    })
  }
}

/** `price?.toString()`, `cell.toString()` (receiver-text.ts); `obj` is the emitted receiver. Undefined for another call. */
function swiftReceiverText(e: Extract<ExprIR, { kind: 'call' }>, obj: string, indent: number): string | undefined {
  const written = receiverText(e, (x) => inferType(x, _activeInferCtx))
  if (written?.bound === undefined) return written && emitSwiftExpr(written.text, indent)
  const { name, type } = written.bound

  return `(${obj}).map({ ${name} in ${withSwiftLocals([[name, type]], () => emitSwiftExpr(written.text, indent))} })`
}

/**
 * Run `fn` with the given names typed in BOTH inference contexts (they alias
 * inside a component and differ at file scope), restoring them after. Every
 * closure / function body that binds parameters needs this, or a type-gated
 * lowering inside it (`.length`, an optional condition, Int×Double) sees the
 * parameter as unknown.
 */
function withSwiftLocals<T>(
  bindings: readonly (readonly [string, TypeIR | undefined])[],
  fn: () => T,
): T {
  const saved = bindings.map(([name]) => ({
    name,
    had: _activeInferCtx.locals.has(name),
    prev: _activeInferCtx.locals.get(name),
    hadExpr: _exprInferCtx.locals.has(name),
    prevExpr: _exprInferCtx.locals.get(name),
  }))
  for (const [name, t] of bindings) for (const c of [_activeInferCtx, _exprInferCtx]) bindLocal(c, name, t)
  const outer = _namesGivenTypes
  _namesGivenTypes = new Set([...outer, ...bindings.map(([name]) => name)])
  try {
    return _pluginScope.withBindings(
      bindings.map(([name]) => ({ name })),
      fn,
    )
  } finally {
    _namesGivenTypes = outer
    for (const s of saved.reverse()) {
      if (s.had) _activeInferCtx.locals.set(s.name, s.prev!)
      else _activeInferCtx.locals.delete(s.name)
      if (s.hadExpr) _exprInferCtx.locals.set(s.name, s.prevExpr!)
      else _exprInferCtx.locals.delete(s.name)
    }
  }
}

// ---------------------------------------------------------------------------
// Optional narrowing — see optional-narrowing.ts. Swift never narrows through
// a nil test, so every branch that TypeScript narrowed reads an unwrapped
// BINDING here instead.

/** The truth of the bound value `b`, by its kind. */
const isTruthy = {
  any: (b: string) => `pyreonTruthy(${b})`,
  boolean: (b: string) => b,
  case: (b: string) => `!${b}.rawValue.isEmpty`,
  number: (b: string) => `${b} != 0`,
  string: (b: string) => `!${b}.isEmpty`,
} as const

/** The binding clause of an `if let` / `guard let`: `let x` / `let x = a.b`, plus the JS-truthiness check a string / number / boolean needs. */
function swiftBindClause(n: Narrowing, binder: string, indent: number): string {
  const subj = emitSwiftExpr(n.subject, indent)
  if (n.truth !== null) noteTruthTest(n.subject, !n.presentWhenTrue, false)
  const b = swiftIdent(binder)
  const head = subj === b ? `let ${b}` : `let ${b} = ${subj}`

  return n.truth === null ? head : `${head}, ${isTruthy[n.truth](b)}`
}

/** Name an optional that is re-read but is not a path (see `unnarrowableSubject`). */
function warnNonPathSubject(cond: ExprIR, readers: readonly ExprIR[], indent: number): void {
  const subj = unnarrowableSubject(cond, readers, _exprInferCtx, _activePropsParamName)
  if (subj === null) return
  const w = nonPathSubjectWarning(emitSwiftExpr(subj, indent))
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/** What a condition of several tests asks (several-tests.ts). */
const swiftTestScope = (indent: number): TestScope => ({ ctx: _exprInferCtx, propsParamName: _activePropsParamName, unbound: (n) => warnUnnarrowable(n, indent) })

function warnUnnarrowable(n: Narrowing, indent: number): void {
  const w = unnarrowableWarning(emitSwiftExpr(n.subject, indent), 'swift')
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/** What a truthiness test adds to the test for presence, by the kind of the value. */
const KEEPS_TRUTHY = {
  any: '.flatMap { pyreonTruthy($0) ? $0 : nil }',
  boolean: '.flatMap { $0 ? true : nil }',
  case: '.flatMap { $0.rawValue.isEmpty ? nil : $0 }',
  number: '.flatMap { $0 == 0 ? nil : $0 }',
  string: '.flatMap { $0.isEmpty ? nil : $0 }',
} as const

/**
 * A VALUE ternary that narrows: `books === undefined ? 0 : books.length` →
 * `(books.map { books in books.count } ?? 0)`. The payload filter carries JS
 * truthiness for a string / number / boolean subject. Null when the condition
 * narrows nothing the surviving branch reads.
 */
function emitSwiftNarrowedTernary(
  e: Extract<ExprIR, { kind: 'ternary' }>,
  indent: number,
): string | null {
  const n = narrowingFor(e.cond, _exprInferCtx, _activePropsParamName)
  if (n === null) {
    warnNonPathSubject(e.cond, [e.then, e.otherwise], indent)
    return null
  }
  const narrowed = n.presentWhenTrue ? e.then : e.otherwise
  const other = n.presentWhenTrue ? e.otherwise : e.then
  if (!readsSubject(narrowed, n.subject)) return null
  const binder = binderName(n.subject, [narrowed])
  const rewritten = narrowExpr(narrowed, n.subject, binder)
  if (rewritten === null) {
    warnUnnarrowable(n, indent)
    return null
  }
  const filter = n.truth === null ? '' : KEEPS_TRUTHY[n.truth]
  if (n.truth !== null) noteTruthTest(n.subject, !n.presentWhenTrue, false)
  const b = swiftIdent(binder)
  // An optional chain (`o?.items`) is parenthesized: `o?.items.map { … }` would chain `.map` onto the ARRAY.
  const raw = emitSwiftExpr(n.subject, indent)
  const subject = raw.includes('?.') ? `(${raw})` : raw
  const { inner, innerOptional } = withSwiftLocals([[binder, n.unwrapped]], () => ({
    inner: emitSwiftExpr(rewritten, indent),
    innerOptional: typeIsOptional(inferType(rewritten, _exprInferCtx)),
  }))

  // An OPTIONAL present branch (`v === undefined ? v : keepFinite(v)`) must not be flattened: `flatMap { … } ?? other`
  // turned the branch's own nil into `other` (the web keeps `undefined`). `.map` yields `T??`, whose outer nil is
  // exactly "subject absent", so `?? other` fires only then; a non-optional `other` is lifted with `.some(…)`.
  if (innerOptional) {
    const otherOptional = typeIsOptional(inferType(other, _exprInferCtx)) || (other.kind === 'literal' && other.value === null)
    const fallback = otherOptional ? emitSwiftExpr(other, indent) : `.some(${emitSwiftExpr(other, indent)})`
    return `(${subject}${filter}.map { ${b} in ${inner} } ?? ${swiftCoalesceOperand(fallback)})`
  }

  return `(${subject}${filter}.map { ${b} in ${inner} } ?? ${swiftCoalesceOperand(emitSwiftExpr(other, indent))})`
}

/**
 * A VIEW conditional that narrows — `x == nil ? <A/> : <B x/>`, `{x && <B x/>}`
 * — lowered to `if let x { B } else { A }`. `whenFalse` is undefined for the
 * `&&` form. Null when there is nothing to narrow.
 */
function emitSwiftNarrowedView(
  cond: ExprIR,
  whenTrue: ExprIR,
  whenFalse: ExprIR | undefined,
  indent: number,
): string | null {
  const n = narrowingFor(cond, _exprInferCtx, _activePropsParamName)
  if (n === null) {
    warnNonPathSubject(cond, whenFalse === undefined ? [whenTrue] : [whenTrue, whenFalse], indent)
    return null
  }
  const narrowed = n.presentWhenTrue ? whenTrue : whenFalse
  const other = n.presentWhenTrue ? whenFalse : whenTrue
  if (narrowed === undefined || !readsSubject(narrowed, n.subject)) return null
  const binder = binderName(n.subject, [narrowed])
  const rewritten = narrowExpr(narrowed, n.subject, binder)
  if (rewritten === null) {
    warnUnnarrowable(n, indent)
    return null
  }
  const pad = ' '.repeat(indent + 2)
  const base = ' '.repeat(indent)
  const head = `if ${swiftBindClause(n, binder, indent)} {\n${pad}${withSwiftLocals(
    [[binder, n.unwrapped]],
    () => emitSwiftBranch(rewritten, indent + 2),
  )}\n${base}}`
  if (other === undefined) return head

  return `${head} else {\n${pad}${emitSwiftBranch(other, indent + 2)}\n${base}}`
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
/** An untyped value, or an optional string (`flag ? undefined : 'off'`, typed by its branches). */
const stringOrUntyped = (t: TypeIR): boolean =>
  t.kind === 'unknown' || (t.kind === 'union' && t.branches.every((b) => b.kind === 'string' || b.kind === 'null' || b.kind === 'undefined'))

function bindsFunction(s: { expr: ExprIR; declaredType?: TypeIR | undefined }): boolean {
  return typeIsFunctionOrOptionalFunction(s.declaredType) || bindsCallableHere(s.expr)
}

/** `bindsCallable` with this emitter's view of which names are functions where `e` is written. */
function bindsCallableHere(e: ExprIR): boolean {
  return bindsCallable(e, (ref) => isFunctionInScope(ref.name, ref), _exprInferCtx)
}

/**
 * A statement list, with the early-return guard lowered:
 * `if (b.tags === undefined) return 0` followed by reads of `b.tags` →
 * `guard let tags = b.tags else { return 0 }` and the rest reading `tags`.
 */
function emitSwiftStmtLines(stmts: readonly StatementIR[], indent: number, names?: LocalNames): string[] {
  // A local declared in a NESTED list (a loop body, a switch case, an if
  // branch) is typed here as it is declared, scoped to the list. The callers
  // seed only a body's TOP-LEVEL locals, so `for (const x of xs) { const v =
  // x; if (v === null) continue; use(v) }` left `v` untyped — the guard could
  // not see that it is optional, and Swift got `use(v)` with a `Double?`.
  // The two contexts may be one object, or two sharing one `locals` map; the
  // scoped copy must keep whatever sharing there was, or a local registered
  // through one would stop reaching the other.
  const ctxs = [_exprInferCtx, _activeInferCtx] as const
  const saved = ctxs.map((c) => c.locals)
  enterList(stmts, _exprInferCtx, names)
  if (saved[1] === saved[0]) _activeInferCtx.locals = _exprInferCtx.locals
  else enterList(stmts, _activeInferCtx, names)
  // The closure names a list declares are callable for the rest of that list only.
  const savedFunctions = _functionNames
  _functionNames = new Set(savedFunctions)
  try {
    return emitJudged(stmts, () => emitSwiftStmtLinesScoped(stmts, indent))
  } finally {
    _functionNames = savedFunctions
    ctxs.forEach((c, i) => {
      c.locals = saved[i]!
    })
  }
}

function emitSwiftStmtLinesScoped(stmts: readonly StatementIR[], indent: number): string[] {
  const pad = ' '.repeat(indent)
  const out: string[] = []
  for (let i = 0; i < stmts.length; i++) {
    const s = stmts[i]!
    const split = ifsApart(s, stmts.slice(i + 1), swiftTestScope(indent))
    if (split !== null) return [...out, ...emitSwiftStmtLinesScoped([...split, ...stmts.slice(i + 1)], indent)]
    const g = planGuard(s, stmts.slice(i + 1), _exprInferCtx, _activePropsParamName)
    if (g?.isRead === false) {
      out.push(`${pad}${emitSwiftStatement(s, indent)}`, ...emitSwiftStmtLinesScoped(g.rest, indent))

      return out
    }
    if (g !== null) {
      const exitLines = emitSwiftStmtLines(g.exitBody, indent + 2).join('\n')
      out.push(
        `${pad}guard ${swiftBindClause(g.narrowing, g.binder, indent)} else {\n${exitLines}\n${pad}}`,
      )
      out.push(
        ...withSwiftLocals([[g.binder, g.narrowing.unwrapped]], () =>
          emitSwiftStmtLinesScoped(g.rest, indent),
        ),
      )

      return out
    }
    out.push(`${pad}${emitSwiftStatement(s, indent)}`)
    if (s.kind === 'let') for (const c of [_exprInferCtx, _activeInferCtx]) bindLet(s, c)
  }

  return out
}

/**
 * `const renderRow = (r: Row) => <Text>{r.name}</Text>` →
 * `@ViewBuilder private func renderRow(_ r: Row) -> some View { Text(…) }`.
 *
 * The unlabeled parameters match the JS call shape `renderRow(r)`, the same
 * convention every other emitted function follows. `some View` is a concrete
 * type to the caller, so a REFERENCE to the function satisfies a render prop's
 * generic `(Row) -> Content` as well.
 */
function emitSwiftViewHelper(
  h: ViewHelper,
  visibility: 'private' | 'internal',
  indent: number,
): string {
  const params = h.params
    .map((p) => `_ ${swiftIdent(p.name)}: ${swiftFunctionParamType(p.type, p.name, [h.body, h.block])}`)
    .join(', ')
  const vis = visibility === 'private' ? 'private ' : ''
  const locals = h.params.map((p) => [p.name, p.type] as const)
  const head = `@ViewBuilder ${vis}func ${swiftIdent(h.name)}(${params}) -> some View {`
  if (h.block !== undefined) {
    // A struct-level func cannot see the body-local `let`s value consts emit as — inline them, as the expression form does.
    const block = mapViewBlock(h.block, inlineValueConsts)
    const lines = withSwiftLocals(locals, () => emitSwiftViewBlock(block, indent + 2))
    return `${head}\n${lines.join('\n')}\n${' '.repeat(indent)}}`
  }
  const body = withSwiftLocals(locals, () =>
    emitSwiftChild({ kind: 'expr', expr: unparenExpr(inlineValueConsts(h.body)) }, indent + 2),
  )

  return `${head}\n${' '.repeat(indent + 2)}${body}\n${' '.repeat(indent)}}`
}

/**
 * A planned BLOCK-bodied view (see `planViewBlock`) as view-builder lines,
 * each padded to `indent`: `const` → `let`, an early-return branch → `if` /
 * `if let` (the branch the test narrowed reads an unwrapped binding), a
 * `return view` → the view. SwiftUI's result builders take local declarations
 * and conditionals directly, so this is a statement-for-statement lowering.
 */
function emitSwiftViewBlock(b: ViewBlock, indent: number): string[] {
  const pad = ' '.repeat(indent)
  switch (b.kind) {
    case 'empty':
      return [`${pad}EmptyView()`]
    case 'view':
      return [`${pad}${emitSwiftChild({ kind: 'expr', expr: unparenExpr(b.expr) }, indent)}`]
    case 'let': {
      const line = `${pad}${emitSwiftStatement(b.stmt, indent)}`
      const t = b.stmt.declaredType ?? inferType(b.stmt.expr, _exprInferCtx)
      return [
        line,
        ...withSwiftLocals([[b.stmt.name, t.kind === 'unknown' ? undefined : t]], () =>
          emitSwiftViewBlock(b.rest, indent),
        ),
      ]
    }
    case 'if': {
      const inner = (x: ViewBlock): string => emitSwiftViewBlock(x, indent + 2).join('\n')
      const tail = (other: ViewBlock): string =>
        other.kind === 'empty' ? `\n${pad}}` : `\n${pad}} else {\n${inner(other)}\n${pad}}`
      const split = viewApart(b, swiftTestScope(indent))
      if (split !== null) return emitSwiftViewBlock(split, indent)
      const n = narrowingFor(b.cond, _exprInferCtx, _activePropsParamName)
      if (n !== null) {
        const present = n.presentWhenTrue ? b.then : b.otherwise
        const other = n.presentWhenTrue ? b.otherwise : b.then
        const readers = viewBlockExprs(present)
        if (readers.some((r) => readsSubject(r, n.subject))) {
          const binder = binderName(n.subject, [...readers, ...viewBlockExprs(other)])
          const rewritten = narrowViewBlock(present, n.subject, binder)
          if (rewritten !== null) {
            const body = withSwiftLocals([[binder, n.unwrapped]], () => inner(rewritten))
            return [`${pad}if ${swiftBindClause(n, binder, indent)} {\n${body}${tail(other)}`]
          }
          warnUnnarrowable(n, indent)
        }
      }
      const cond = swiftCondition(b.cond, (x) => emitSwiftExpr(x, indent))

      return [`${pad}if ${cond} {\n${inner(b.then)}${tail(b.otherwise)}`]
    }
  }
}

/** A zero-parameter arrow with a plannable block body — a block-bodied reactive-accessor return. */
function swiftAccessorViewBlock(e: ExprIR): ViewBlock | null {
  const x = unparenExpr(e)
  if (x.kind !== 'arrow' || x.params.length > 0 || x.stmts === undefined || x.stmts.length === 0)
    return null

  return planViewBlock(x.stmts)
}

/** A component initializer parameter; `omittable` = the generic an OPTIONAL slot pins to `EmptyView` when omitted. */
interface SwiftInitParam {
  name: string
  decl: string
  omittable?: string
}

/** Optional render props lowered per component — each subset needs its own initializer. */
const MAX_SWIFT_OPTIONAL_SLOTS = 3

/**
 * The initializers of a component with OPTIONAL render props: one per subset
 * of them, each in an extension. The subset the caller passes takes
 * `@ViewBuilder` closures; the rest are stored `nil` and their generics pinned
 * to `EmptyView` by the extension's `where` clause, so a call site that omits
 * them has a concrete type to infer. Declared in extensions so the memberwise
 * initializer survives — it is what a caller FORWARDING an optional slot
 * (`render: render`, itself optional) binds to.
 */
function emitSwiftOptionalSlotInits(
  component: string,
  params: readonly SwiftInitParam[],
): string[] {
  const optional = params.filter((p) => p.omittable !== undefined)
  const head = `${swiftIdent(component)}`
  const out: string[] = []
  for (let mask = 0; mask < 2 ** optional.length; mask++) {
    const omitted = new Set(optional.filter((_, i) => (mask & (1 << i)) !== 0).map((p) => p.name))
    const pinned = optional
      .filter((p) => omitted.has(p.name))
      .map((p) => `${p.omittable} == EmptyView`)
    const kept = params.filter((p) => !omitted.has(p.name))
    out.push('')
    out.push(
      pinned.length > 0 ? `extension ${head} where ${pinned.join(', ')} {` : `extension ${head} {`,
    )
    out.push(`  init(${kept.map((p) => p.decl).join(', ')}) {`)
    for (const p of params) {
      out.push(
        `    self.${swiftIdent(p.name)} = ${omitted.has(p.name) ? 'nil' : swiftIdent(p.name)}`,
      )
    }
    out.push('  }')
    out.push('}')
  }

  return out
}

/** The slot of the component being emitted that `e` references, if any. */
const activeSlotRef = (e: ExprIR): SlotUse | undefined => usedSlot(e, _activeSlots, { isProps: isPropsRef, isNested: isNestedName, owned: swiftOwnedRead, ident: swiftIdent })

/** Is `e` a call to something that renders — a render prop of this component, or a view helper? */
function swiftCallRendersView(e: ExprIR): boolean {
  const x = e.kind === 'paren' ? e.inner : e
  if (x.kind !== 'call') return false
  const slot = activeSlotRef(x.callee)
  if (slot !== undefined && !slot.bare) return true

  return isViewHelperRefSwift(x.callee)
}

/**
 * Invoke a render prop from the component body: `props.render(item)` →
 * `render(item)`, with each argument emitted against the declared parameter
 * type so an object literal constructs the parameter's struct.
 */
function emitSwiftSlotInvocation(slot: SlotUse, args: readonly ExprIR[], indent: number): string {
  const parts = args.map((a, i) => emitSwiftAgainst(slot.params[i], a, indent))
  return `${slot.written}${swiftSlotCallMark(slot)}(${parts.join(', ')})`
}

/**
 * A render-prop VALUE at a call site — what the receiving component's
 * `@ViewBuilder` closure parameter is handed.
 *
 *   (u) => <Text>{u.name}</Text>   →  { u in Text(…) }
 *   renderRow                      →  { a0 in renderRow(a0) }   (a view helper)
 *   props.render                   →  render                    (forwarded)
 *   <Text>hi</Text>                →  { Text("hi") }            (a bare slot)
 *
 * `slot` is the receiving declaration when it is in this file; otherwise the
 * value is lowered from its own shape, which is what lets a generated data
 * component in another module receive it.
 */
function emitSwiftSlotArg(
  value: ExprIR,
  slot: SlotProp | undefined,
  where: string,
  indent: number,
): string {
  const x = value.kind === 'paren' ? value.inner : value
  const base = ' '.repeat(indent)
  const pad = ' '.repeat(indent + 2)
  if (x.kind === 'arrow') {
    const block = x.stmts !== undefined && x.stmts.length > 0 ? planViewBlock(x.stmts) : undefined
    if (block === null) {
      const w = blockBodiedRenderCallbackWarning(where)
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      const arity = slot?.params.length ?? x.params.length

      return arity === 0
        ? '{ EmptyView() }'
        : `{ ${Array.from({ length: arity }, () => '_').join(', ')} in EmptyView() }`
    }
    // A callback may declare FEWER parameters than it is passed (JS ignores
    // the rest); a Swift closure must name every one, so pad with `_`.
    const arity = Math.max(slot?.params.length ?? 0, x.params.length)
    const names = Array.from({ length: arity }, (_, i) => x.params[i] ?? '_')
    const types = names.map((_, i) => slot?.params[i] ?? x.paramTypes?.[i])
    const head =
      arity === 0 ? '{' : `{ ${names.map((n) => (n === '_' ? '_' : swiftIdent(n))).join(', ')} in`
    const params = names.map((n, i) => [n, types[i]] as const).filter(([n]) => n !== '_')
    if (block !== undefined) {
      // A block body: its `const`s and early returns become the closure's
      // view-builder statements (the slot parameter is `@ViewBuilder`).
      const lines = withSwiftLocals(params, () => emitSwiftViewBlock(block, indent + 2))
      return `${head}\n${lines.join('\n')}\n${base}}`
    }
    const body = withSwiftLocals(params, () =>
      emitSwiftChild({ kind: 'expr', expr: unparenExpr(x.body) }, indent + 2),
    )

    return `${head}\n${pad}${body}\n${base}}`
  }
  // Forwarding the enclosing component's own render prop: same closure type.
  const forwarded = activeSlotRef(x)
  if (forwarded !== undefined) return forwarded.written
  if (isViewHelperRefSwift(x)) {
    const h = _viewHelpersSwift.get(x.name)!
    // The closure must name every parameter the SLOT passes, even when the
    // helper takes fewer (JS ignores the extra arguments) — the same padding
    // the inline-arrow branch above does. `{ a0 in cell(a0) }` handed to a
    // `(User, Int) -> C` slot is a swiftc arity error.
    const arity = Math.max(slot?.params.length ?? 0, h.params.length)
    const args = Array.from({ length: arity }, (_, i) => (i < h.params.length ? `a${i}` : '_'))
    const callArgs = args.filter((a) => a !== '_')

    return arity === 0
      ? `{ ${swiftIdent(h.name)}() }`
      : `{ ${args.join(', ')} in ${swiftIdent(h.name)}(${callArgs.join(', ')}) }`
  }
  if (isViewShaped(x) || swiftCallRendersView(x)) {
    return `{\n${pad}${emitSwiftChild({ kind: 'expr', expr: x }, indent + 2)}\n${base}}`
  }
  const w = unlowerableRenderValueWarning(where)
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)

  return emitSwiftExpr(x, indent)
}

/**
 * Is `value` passed to a render prop? Yes when the receiving declaration (same
 * file) says the prop is a slot, or when the value can only be a view — an
 * arrow returning JSX, a view helper, or an element.
 */
function isSwiftSlotValue(value: ExprIR): boolean {
  const x = value.kind === 'paren' ? value.inner : value
  if (isRenderArrow(x) || isViewShaped(x)) return true
  return isViewHelperRefSwift(x)
}

/**
 * Emit `const fn = () => { ... }` as a Swift `private func` on the
 * SwiftUI View struct. Parser-A from the TodoMVC walkthrough.
 *
 * Body rendering:
 *   - Single-statement body that's `{ kind: 'return', expr }` →
 *     `private func fn() -> T { expr }` (no explicit `return`)
 *   - Single `{ kind: 'expr' }` → `private func fn() { expr }`
 *     (no return type if `returnType` was unknown)
 *   - Multi-statement → full block with explicit returns
 */
function emitSwiftFunction(
  d: Extract<DeclIR, { kind: 'function' }>,
  visibility: 'private' | 'internal' = 'private',
  inferCtx?: ReturnType<typeof buildInferenceCtx>,
): string {
  const outerFunctionName = _activeFunctionName
  _activeFunctionName = d.name
  try {
    return emitJudged(d, () => emitSwiftFunctionIn(d, visibility, inferCtx))
  } finally {
    _activeFunctionName = outerFunctionName
  }
}

type FunctionIR = Extract<DeclIR, { kind: 'function' }>
type ParamIR = FunctionIR['params'][number]

/** The default of `p` in Swift. One of an enum parameter (`m: Mode = 'grid'`) is written into that enum: its case (#4972). */
function swiftDefaultValue(p: ParamIR, value: ExprIR): string {
  return namedEnum(p.type, _enumTyping) !== undefined ? emitSwiftAgainst(p.type, value, 0) : emitSwiftExpr(value, 0)
}

/** Whether a default reads what a Swift signature cannot: a parameter (`b = a`), or a member of the component. */
function isDefaultOfBody({ defaultValue }: ParamIR): boolean {
  let isOfBody = false
  if (defaultValue !== undefined) {
    walkScoped(defaultValue, [], (e, isBound) => {
      isOfBody ||= e.kind === 'identifier' && !isBound(e.name) && (isPropsRef(e) || ownerHere(e.name, e) !== 'module')

      return isOfBody
    })
  }

  return isOfBody
}

/** A function's Swift parameter list, defaults included (`_ n: Int = 1`). A default of the body leaves `nil` here. */
function swiftFunctionParams(d: FunctionIR): string {
  return d.params
    .map((p) => {
      const isOfBody = isDefaultOfBody(p)
      const type: TypeIR = isOfBody && !typeIsOptional(p.type) ? { kind: 'union', branches: [p.type, { kind: 'undefined' }] } : p.type
      const dflt = p.defaultValue === undefined ? '' : ` = ${isOfBody ? 'nil' : swiftDefaultValue(p, p.defaultValue)}`

      return `_ ${swiftIdent(p.name)}: ${swiftFunctionParamType(type, p.name, d.body)}${dflt}`
    })
    .join(', ')
}

/** `let b = b ?? a` for each default that the signature cannot hold: the first lines of the body. */
function swiftDefaultsOfBody(d: FunctionIR): string[] {
  return d.params.filter(isDefaultOfBody).map((p) => {
    const value = inlineValueConsts(p.defaultValue!)
    if (nilKindsOf(p.type).null) {
      throw thrownIn(value, new Error(`[Pyreon] The default value of \`${p.name}\` in \`${d.name}\` reads a parameter or the component, and \`${p.name}\` may be \`null\`. iOS has one missing value, so it cannot tell a \`null\` from a call without \`${p.name}\`. Take the \`null\` out of its type, or choose the value in the body.`))
    }

    // With its type where the app declares one that may be missing: the body tests it like any other value of that type.
    const type = typeIsOptional(p.type) ? `: ${swiftType(p.type)}` : ''

    return `let ${swiftIdent(p.name)}${type} = ${swiftIdent(p.name)} ?? ${swiftCoalesceOperand(swiftDefaultValue(p, value))}`
  })
}

function emitSwiftFunctionIn(
  d: Extract<DeclIR, { kind: 'function' }>,
  visibility: 'private' | 'internal',
  inferCtx: ReturnType<typeof buildInferenceCtx> | undefined,
): string {
  // A function whose whole body returns a view is a VIEW function — see
  // render-slots.ts. Emitted as a plain `func` it returned Void, and every
  // call to it interpolated a View into a string.
  const vh = viewHelperFromDecl(d)
  if (vh !== null) return emitSwiftViewHelper(vh, visibility, 2)
  // Use `_` (no external label) so call sites match the JS-style
  // unnamed-arg shape `toggle(t.id)` instead of requiring Swift's
  // labeled-call shape `toggle(id: t.id)`. The TS source doesn't
  // carry argument labels at call sites — Pyreon's compile path
  // preserves the call-site shape verbatim, so the function decl
  // must also opt out of Swift's default external labeling.
  const params = swiftFunctionParams(d)
  // Render return-type clause. If the declared type is `unknown`, INFER it
  // from the body's return expr (`(x: number) => x * 2` → `-> Int`) so a
  // value-returning function isn't emitted as a Void func (which drops the
  // result — a real-build error when the call is used as a value). Inference
  // returns `unknown` when unsure → still no annotation (current behavior).
  let returnType = d.returnType
  if (returnType.kind === 'unknown' && inferCtx !== undefined) {
    returnType = inferReturnType(d.params, d.body, inferCtx)
  }
  // An `async` function is fire-and-forget (`Task { … }`), so it has no result to type.
  const isAsync = d.async === true
  const isWrite = (e: ExprIR): boolean => isSignalWrite(e, (name) => _activeInferCtx.signals.has(name))
  if (isAsync && bodyReturnsValue(withoutReturnedValues(d.body, isWrite))) _pushSwiftEmitWarning(asyncValueReturnWarning(d.name))
  const isFunction = (value: ExprIR, isOwn: (name: string) => boolean): boolean => exprIsFunctionValued(value, (ref) => !isOwn(ref.name) && isFunctionInScope(ref.name, ref), _exprInferCtx)
  if (!isAsync && returnType.kind === 'unknown' && returnsFunction(d, isFunction)) _pushSwiftEmitWarning(functionResultWarning(d.name, 'iOS'))
  if (isAsync) returnType = { kind: 'unknown' } as typeof returnType
  const throwsKw = !isAsync && _swiftThrowingFns.has(d.name) ? ' throws' : ''
  const retType = `${throwsKw}${returnType.kind === 'unknown' ? '' : ` -> ${swiftType(returnType)}`}`
  // A helper that returns only nils is mostly called for its effects (`maybe(1)` as a statement): no unused-result warning.
  const discardable = nilOnlyKind(returnType) !== undefined ? '@discardableResult ' : ''
  // An async function's body runs inside a `do`/`catch` when it can fail (see below); a sync one throws only when its
  // signature says so.
  const asyncMayThrow = isAsync && statementsThrowUncaught(d.body, _swiftThrowingFns)
  const prevThrowCtx = _swiftThrowCtx
  _swiftThrowCtx = throwsKw !== '' || asyncMayThrow ? (isAsync ? 'do' : 'throws') : 'none'
  const prevReturnType = _currentReturnType
  const prevReturnsFromTyped = _returnsFromTypedFunction
  _currentReturnType = returnType.kind === 'unknown' ? undefined : returnType
  _returnsFromTypedFunction = true
  // Single-statement single-return concise form.
  // Seed this function's PARAM types into the infer ctx `numericFloatness`
  // reads (`_activeInferCtx`), so an Int-typed param used in fractional
  // arithmetic inside the body COERCES: `x * 1.5` on an `Int` param →
  // `Double(x) * 1.5` (Swift has no implicit Int→Double). This is the same
  // element-callback coercion (a `.map((x) => x * 1.5)` param is bound to the
  // receiver element type), extended to a top-level helper / function body —
  // WITHOUT it, a helper param is neither a signal nor a const, so it infers
  // `unknown` and the coercion never fires. Restored in `finally` (scoped to
  // this body), mirroring the element-callback seed+restore.
  //
  // Seeded into BOTH inference contexts. They are the same object for a
  // component, and different for a file of top-level helpers — and the
  // condition lowering (`swiftCondition` → `classifyOptionalCondition`) reads
  // `_exprInferCtx`, so seeding only `_activeInferCtx` left an optional PARAM
  // untyped there: `function widthOf(first: H | undefined) { if (first) … }`
  // emitted `if first {`, which swiftc rejects ("optional type 'H?' cannot be
  // used as a boolean; test for '!= nil' instead") — with no warning.
  const paramSaved = d.params.map((p) => ({
    name: p.name,
    had: _activeInferCtx.locals.has(p.name),
    prev: _activeInferCtx.locals.get(p.name),
    hadExpr: _exprInferCtx.locals.has(p.name),
    prevExpr: _exprInferCtx.locals.get(p.name),
  }))
  for (const p of d.params) {
    _activeInferCtx.locals.set(p.name, p.type)
    _exprInferCtx.locals.set(p.name, p.type)
  }
  try {
    const defaults = swiftDefaultsOfBody(d)
    if (d.body.length === 1 && d.body[0]!.kind === 'return' && d.body[0]!.expr !== undefined) {
      const conciseExpr = inlineValueConsts((d.body[0]! as { expr: ExprIR }).expr)
      const conciseRaw = swiftAtStringPosition(
        _currentReturnType,
        conciseExpr,
        swiftIntoEnum(_currentReturnType, conciseExpr, 0) ??
          withEnumReturnCtx(() => withExpectedType(isLiteralOfParts(conciseExpr) ? _currentReturnType : undefined, () => emitSwiftExpr(conciseExpr, 0))),
      )
      // An always-absent value returned as a declared optional takes its type (nil-only.ts).
      const concise =
        _currentReturnType !== undefined && nilOnlyKind(_currentReturnType) === undefined ? swiftAbsentAs(conciseExpr, conciseRaw) : conciseRaw
      const vis = visibility === 'private' ? 'private ' : ''
      if (isAsync) {
        const body = bodyAwaitsFallible(d.body, isThrowingPluginExpr) || asyncMayThrow
          ? `do { ${concise} } ${SWIFT_UNHANDLED_ASYNC}`
          : concise

        return `${vis}func ${swiftIdent(d.name)}(${params}) { ${[...defaults, `${SWIFT_TASK} { ${body} }`].join('; ')} }`
      }

      return `${discardable}${vis}func ${swiftIdent(d.name)}(${params})${retType} { ${defaults.length === 0 ? concise : `${defaults.join('; ')}; return ${concise}`} }`
    }
    // Inline component value-consts into the body — a `private func` handler,
    // like a struct-level computed, can't reference the body-local `let`s the
    // value-consts emit as (`if step < steps.count` where `const steps = […]`
    // → "cannot find 'steps' in scope"). Same inline the computed path uses.
    const inlinedBody = inlineValueConstsInStmts(d.body)
    // Seed this function's LOCAL `const`/`let` types into the infer ctx so a
    // later type-dependent emit in the body resolves them — the named-handler
    // analog of the inline-handler seeding in emitSwiftAction. Restored after.
    const defaultLines = defaults.map((line) => `    ${line}`)
    const bodyLines = withBodyLocals(inlinedBody, () => emitSwiftStmtLines(inlinedBody, 4)).join('\n')
    const vis2 = visibility === 'private' ? 'private ' : ''
    if (isAsync) {
      const task = bodyAwaitsFallible(d.body, isThrowingPluginExpr) || asyncMayThrow
        ? `    ${SWIFT_TASK} {\n      do {\n${indentLines(bodyLines, 2)}\n      } ${SWIFT_UNHANDLED_ASYNC}\n    }`
        : `    ${SWIFT_TASK} {\n${bodyLines}\n    }`

      // The defaults are values of the call, so they stand before the task.
      return `${vis2}func ${swiftIdent(d.name)}(${params}) {\n${[...defaultLines, task].join('\n')}\n  }`
    }

    return `${discardable}${vis2}func ${swiftIdent(d.name)}(${params})${retType} {\n${[...defaultLines, bodyLines].join('\n')}\n  }`
  } finally {
    _currentReturnType = prevReturnType
    _returnsFromTypedFunction = prevReturnsFromTyped
    _swiftThrowCtx = prevThrowCtx
    for (const s of paramSaved) {
      if (s.had) _activeInferCtx.locals.set(s.name, s.prev!)
      else _activeInferCtx.locals.delete(s.name)
      if (s.hadExpr) _exprInferCtx.locals.set(s.name, s.prevExpr!)
      else _exprInferCtx.locals.delete(s.name)
    }
  }
}

/**
 * Emit a CONDITION expression with optional-truthiness lowering. JS coerces an
 * optional to truthy-when-present (and `!optional` truthy-when-absent), but
 * Swift requires a `Bool` — so a bare optional `t` → `t != nil`, a `!t` → `t ==
 * nil`, everything else verbatim. `emit` is the caller's expr emitter (the
 * standard `emitSwiftExpr` for ternary / `&&` / `if` / `while`; the accessor-
 * aware `emitSwiftSignalRead` for `<Show when>`). One helper, all condition
 * sites — see `classifyOptionalCondition` for the shared form definition.
 */
function swiftCondition(e: ExprIR, emit: (x: ExprIR) => string): string {
  // `if (v && v.length > 1)`: as a condition, a truthiness `&&` / `||` that narrows is its ternary (#5078).
  const narrowing = narrowingLogical(e, _activeInferCtx, _activePropsParamName, true, pushEmitWarning)
  if (narrowing !== null) return emit(narrowing)
  const sides = sidesAsConditions(e, _activeInferCtx)
  if (sides !== null) return emit(sides)
  // JS truthiness on an optional string / number / boolean is more than a nil
  // test: '' / 0 / false are falsy too. Without this, `if (s)` took the branch
  // on an empty string, which the web never does.
  const t = truthinessFor(e, _exprInferCtx, _activePropsParamName)
  if (t !== null && t.truth !== null) {
    // A non-path subject (`items().find(…)?.note`) is parenthesized so the
    // appended `?.isEmpty` / `??` binds to the whole expression.
    return swiftTruthOf(optionalTruthTest(t), emit)
  }
  const c = classifyOptionalCondition(e, _exprInferCtx)
  if (c !== null && e.kind !== 'comparison') noteTruthTest(c.argument ?? e, c.form === 'absent', true)
  if (c?.form === 'absent') return `${emit(c.argument)} == nil`
  if (c?.form === 'present') return `${emit(c.argument ?? e)} != nil`
  // A non-optional string or number is coerced too: `''`, `0` and `NaN` are falsy (truthiness.ts). A plain boolean
  // is its own condition.
  const test = truthTest(e, _exprInferCtx)
  if (test !== null && !(test.kind === 'boolean' && !test.optional)) return swiftTruthOf(test, emit)

  return emit(e)
}

/** `swiftTruth` over `test`, its subject emitted by `emit`. */
function swiftTruthOf(test: TruthTest, emit: (x: ExprIR) => string): string {
  if (test.kind === 'presence') noteTruthTest(test.subject, !test.truthy, true)

  const emitted = emit(test.subject)
  const raw = swiftEnumRaw(test.subject, emitted)
  // A union that is a text here already (a variable that keeps the string it was written as) is tested as one.
  const own: TruthTest = test.kind === 'case' && raw === undefined ? { ...test, kind: 'string' } : test

  return swiftTruth(own, { raw: own.kind === 'case' ? emitted : (raw ?? emitted), path: isNarrowablePath(test.subject, _activePropsParamName) })
}

// A let-bound arrow is a STANDALONE closure — Swift cannot infer its param
// types, so annotated params emit the typed parenthesized form there. A
// callback ARGUMENT gets its types from the call site, and a typed form
// there is churn (and can disagree with the receiver's element type — an
// annotated `(x: number)` on `[Int].map` must stay bare). The flag is set by
// the let-statement emit and CONSUMED by the first arrow emitted, so nested
// callback arrows inside the bound closure's body see it false.
let _typedClosureLet = false

/** `const v: unknown = on ? [] : 1`: no single type is the value's, so the variable needs the declared one. */
const isAnyOfNoType = (declared: TypeIR | undefined, value: ExprIR): boolean => declared !== undefined && isAny(declared) && !fullyKnown(inferType(value, _activeInferCtx))

function emitSwiftStatement(s: StatementIR, indent: number): string {
  switch (s.kind) {
    // `let out: string` with no initializer. Always `var`: the whole point of
    // the shape is that a later statement assigns it. Swift's definite-
    // initialization analysis accepts this as long as every path assigns
    // before use, which is exactly what the source already guarantees.
    case 'declare':
      _activeInferCtx.locals.set(s.name, s.declaredType)
      _exprInferCtx.locals.set(s.name, s.declaredType)
      // `let cb: () => string` is CALLED later (`cb()`), never read as a value.
      if (typeIsFunctionOrOptionalFunction(s.declaredType)) _functionNames.add(s.name)

      return `var ${swiftIdent(s.name)}: ${swiftType(s.declaredType)}`
    case 'let':
      if (bindsFunction(s)) {
        _functionNames.add(s.name)
        markFunction(s)
      }
      if (s.declaredType === undefined && s.expr.kind === 'literal' && s.expr.value === null) _emitWarnings.push(untypedNilLocalWarning(s.name))
    // `var` when a later `assign` reassigns this local (markReassigned-
    // LocalsMutable), else immutable `let`.
    // A collection local is ALWAYS `var` — subscript-assign (`m[k] = v`)
    // and `insert` are mutating, and the reassignment tracker only sees
    // `=` assignments, not method mutation. (A never-mutated var is a
    // swiftc warning, not an error.)
    {
      // An EMPTY array/map literal carries no element type, and swiftc
      // rejects it outright ("empty collection literal requires an explicit
      // type"). The declaration's annotation is the only place that type
      // exists, so it is emitted when the initializer cannot supply one.
      // A NON-empty literal is left alone: its elements already type it, and
      // annotating would only risk disagreeing with them.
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
        const kw = s.mutable ? 'var' : 'let'
        return `${kw} ${swiftIdent(s.name)} = ${wholeDoubleLiteral(s.expr.value)}`
      }
      const emptyLiteral =
        (s.expr.kind === 'array' && s.expr.elements.length === 0) ||
        (s.expr.kind === 'object' && s.expr.fields.length === 0)
      // An OPTIONAL enum annotation over a value the inference cannot type (`flag ? undefined : 'off'`) is a `String?`
      // binding (#4972: never retyped as the enum): without it `nil` has no type to resolve against.
      const optionalEnumString =
        s.declaredType !== undefined &&
        typeIsOptional(s.declaredType) &&
        namedEnum(s.declaredType, _enumTyping) !== undefined &&
        stringOrUntyped(inferType(s.expr, _activeInferCtx))
      // `let tag: string | undefined = undefined` — a bare `nil` has no type of its own, so the annotation must stay.
      const nilInit = s.expr.kind === 'literal' && s.expr.value === null
      // An always-absent value (`const v = u(1)`, nil-only.ts) is spelled `Never?`: swiftc warns that the inferred type
      // "may be unexpected".
      const absentInit = s.declaredType === undefined && !nilInit && nilOnlyKind(inferType(s.expr, _activeInferCtx)) !== undefined
      const bindsAnnotated = optionalEnumString || keepsWrittenOptional(s, inferType(s.expr, _activeInferCtx), _activeInferCtx)
      const spelledType =
        (emptyLiteral || nilInit || holdsFunctions(s.declaredType) || isAnyOfNoType(s.declaredType, s.expr)) && s.declaredType !== undefined ? s.declaredType : bindsAnnotated ? annotatedBindingType(s.declaredType!, _enumTyping) : undefined
      const absentAnn = absentInit ? ': Never?' : ''
      const ann = spelledType === undefined ? absentAnn : `: ${swiftType(spelledType)}`
      // A literal written through a property later (`o.tag = x`, #5128) is a struct value: `let` rejects the write.
      const kw = swiftLetIsVar(s) ? 'var' : 'let'
      warnUnjudgedCollectionLet(s, kw)
      const prevTyped = _typedClosureLet
      if (unparenExpr(s.expr).kind === 'arrow') _typedClosureLet = true
      // `const e: LegendEntry = { label, color }` — the ANNOTATION names the
      // struct, so it steers the literal exactly as a declared return type
      // steers a `return { … }`. Without it the literal resolved by its
      // field set alone: `{ label, value, color }` picked `Slice` over the
      // annotated `TooltipRow` (same names, same types), and a literal that
      // omitted an optional field matched nothing and emitted a TUPLE.
      // An enum annotation does not retype the binding (#4972): see `emitSwiftValueLet`.
      // An array of enum elements is a String array the same way (`const xs: V[] = ['a']` is `["a"]`): steered to the
      // enum, its elements were cases with no type to resolve against (`[.a]`, which does not compile).
      const steer =
        s.declaredType !== undefined && (s.expr.kind === 'object' || s.expr.kind === 'array')
          ? listOfTextsType(s.declaredType, s.expr, _activeInferCtx)
          : undefined
      try {
        const value = withExpectedType(steer, () => emitSwiftExpr(s.expr, indent))
        return `${kw} ${swiftIdent(s.name)}${ann} = ${swiftAtStringPosition(s.declaredType, s.expr, value)}`
      } finally {
        _typedClosureLet = prevTyped
      }
    }
    case 'assign': {
      warnPropertyWriteClash(s.target, s.op, s.value, _activeInferCtx)
      const value = swiftWrittenValue(s.target, s.op, s.value, indent) ?? emitSwiftExpr(s.value, indent)
      // A plugin that owns the assignment's receiver may re-spell the VALUE (a Double-typed
      // config property takes a Double; an Int expression would not compile).
      const spelled = lowerPluginAssignValue(
        { target: s.target, op: s.op, value: s.value, emitted: value },
        'swift',
        _pluginScope,
        () => swiftEmitContext(indent),
      )
      const target = emitSwiftExpr(s.target, indent)
      // `x += y` over two integers through the overflow-safe helper, as the binary operator is.
      if (spelled === undefined && s.op.length === 2 && numericFloatness(s.target) === 'int') {
        const op = s.op[0]!
        if (numericFloatness(s.value) === 'int') {
          const helper = integerOpHelper(op, s.target, s.value)
          if (helper !== undefined) return `${target} = ${helper}(${target}, ${value})`
        }
      }

      return `${target} ${s.op} ${spelled ?? value}`
    }
    case 'return': {
      const ex = s.expr
      if (ex === undefined) return 'return'
      // A returned object literal takes the enclosing function's declared struct.
      // A returned string LITERAL takes the enclosing function's declared ENUM:
      // `function sideFor(): Side { return 'bottom' }` is how the source states
      // an enum result, and emitting the raw string is a swiftc type error
      // ("cannot convert value of type 'String' to specified type 'Side'").
      // Comparisons already rewrite the literal; the return position did not.
      // A returned String (not a case literal) from a function declared to return an enum is looked up by its raw value.
      const intoEnum = _returnsFromTypedFunction ? swiftIntoEnum(_currentReturnType, ex, indent) : undefined
      if (intoEnum !== undefined) return `return ${intoEnum}`
      // An always-absent value returned from a function with a declared result: an optional of that type.
      if (_currentReturnType !== undefined && nilOnlyKind(_currentReturnType) === undefined && nilOnlyKind(inferType(ex, _activeInferCtx)) !== undefined) {
        return `return ${swiftAbsentAs(ex, emitSwiftExpr(ex, indent))}`
      }

      const value = withEnumReturnCtx(() => withExpectedType(isLiteralOfParts(ex) ? _currentReturnType : undefined, () => emitSwiftExpr(ex, indent)))

      return `return ${_returnsFromTypedFunction ? swiftAtStringPosition(_currentReturnType, ex, value) : value}`
    }
    case 'expr':
      // A bare `i++` / `i--` STATEMENT is side-effect-only → `i += 1` /
      // `i -= 1`. The general `update` expr emit is a value-position IIFE
      // (returns the OLD value), correct in value position but mis-compiles
      // as a statement (`{ let v = i; i += 1; return v }()` → "cannot call
      // value of non-function type"). Swift removed `++`/`--` in Swift 3.
      if (s.expr.kind === 'update') {
        const target = emitSwiftExpr(s.expr.argument, indent)
        if (numericFloatness(s.expr.argument) === 'int') {
          return `${target} = ${s.expr.op === '++' ? 'pyreonAdd' : 'pyreonSub'}(${target}, 1)`
        }

        return `${target} ${s.expr.op === '++' ? '+=' : '-='} 1`
      }
      // A statement discards its value: an in-place method on it takes the plain mutating form (`xs.reverse()`), not
      // the value form (`{ xs.reverse(); return xs }()`).
      _discardedSwift.add(unparenExpr(s.expr))
      // A bare `arr.sort(cmp)` STATEMENT on a receiver that is not a local `var` (in-place-methods.ts) sorts in place
      // too. The value-position lowering is the non-mutating `sorted(by:)`, whose result a statement throws away —
      // the array stayed unsorted with only an "unused result" warning. Statement position takes the mutating
      // `sort(by:)`.
      if (
        s.expr.kind === 'call' &&
        s.expr.callee.kind === 'member' &&
        s.expr.callee.property === 'sort'
      ) {
        const obj = emitSwiftExpr(s.expr.callee.object, indent)
        const out = emitSwiftExpr(s.expr, indent)
        if (out.startsWith(`${obj}.sorted(by: `))
          return `${obj}.sort(by: ${out.slice(obj.length + '.sorted(by: '.length)}`

        return out
      }

      return emitSwiftExpr(s.expr, indent)
    case 'if': {
      const pad = ' '.repeat(indent)
      // JS truthiness on a bare-identifier OPTIONAL local must BOTH nil-test
      // AND unwrap on Swift: `if token != nil` alone leaves the then-body
      // reading `String?` where `String` is expected (the session-rehydrate
      // shape `if (token) { auth.signInSucceeded(User(name: token)) }` fails
      // swiftc on the ARGUMENT even with the condition lowered). So the
      // identifier form lowers to the shorthand binding `if let token {`
      // (Swift 5.7+ — the runtime floor is iOS 17), and the then-body emits
      // with the local NARROWED to its unwrapped type (restored after), so
      // downstream type-dependent emits see the non-optional. Kotlin needs no
      // twin: `if (token != null)` smart-casts a val local by language rule.
      // Non-identifier optional conditions keep the `!= nil` lowering below.
      // Generalised in optional-narrowing.ts: the subject may be a signal
      // read or a member chain (`if (b.tags) { b.tags.length }`), not just an
      // identifier, and the `=== undefined` form binds with the bodies swapped.
      const optN = narrowingFor(s.cond, _exprInferCtx, _activePropsParamName)
      if (optN === null)
        warnNonPathSubject(s.cond, [...stmtExprs(s.then), ...stmtExprs(s.elseBody ?? [])], indent)
      let { then, elseBody } = s
      if (optN !== null) {
        const narrowedBody = optN.presentWhenTrue ? s.then : s.elseBody
        const otherBody = optN.presentWhenTrue ? s.elseBody : s.then
        // Bind only when the narrowed body READS the value: a binding nothing
        // reads is swiftc's "value 't' was defined but never used" warning,
        // and the plain test (`t != nil`, or the truthiness form) says the
        // same thing. A body that does read it gets `if let`.
        if (
          narrowedBody !== undefined &&
          stmtExprs(narrowedBody).some((x) => readsSubject(x, optN.subject))
        ) {
          const binder = statementBinder(optN.subject, narrowedBody)
          const rewritten = narrowStmts(narrowedBody, optN.subject, binder)
          if (rewritten === null) warnUnnarrowable(optN, indent)
          else if (readsName(rewritten, binder)) {
            const thenLines = withSwiftLocals([[binder, optN.unwrapped]], () =>
              emitSwiftStmtLines(rewritten, indent + 2).join('\n'),
            )
            const head = `if ${swiftBindClause(optN, binder, indent)} {\n${thenLines}\n${pad}}`
            if (!otherBody) return head

            return `${head} else {\n${emitSwiftStmtLines(otherBody, indent + 2).join('\n')}\n${pad}}`
          } else if (optN.presentWhenTrue) then = rewritten
          else elseBody = rewritten
        }
      }
      const cond = swiftCondition(s.cond, (x) => emitSwiftExpr(x, indent))
      const thenLines = emitSwiftStmtLines(then, indent + 2).join('\n')
      const head = `if ${cond} {\n${thenLines}\n${pad}}`
      if (!elseBody) return head
      const elseLines = emitSwiftStmtLines(elseBody, indent + 2).join('\n')

      return `${head} else {\n${elseLines}\n${pad}}`
    }
    case 'while': {
      const pad = ' '.repeat(indent)
      const cond = swiftCondition(s.cond, (x) => emitSwiftExpr(x, indent))
      const lines = emitSwiftStmtLines(s.body, indent + 2).join('\n')
      // Loop label — Swift spells it `outer: while … { break outer }`.
      const lbl = s.label !== undefined ? `${swiftIdent(s.label)}: ` : ''

      return `${lbl}while ${cond} {\n${lines}\n${pad}}`
    }
    case 'for-of': {
      const pad = ' '.repeat(indent)
      const iter = emitSwiftExpr(s.iterable, indent)
      // The item carries the iterated array's element type in the body's
      // scope — the sibling of the `for-range` counter registration below.
      // Unregistered, `acc += it * RATE` over an `[Int]` inferred `it` as
      // unknown, the binary coercion never fired, and swiftc rejected
      // `Int * Double` (Kotlin promotes, so only iOS failed).
      // Both contexts: the narrowing guard reads the expression context, so an
      // item typed only in the active one could not be seen as optional.
      const lines = emitSwiftStmtLines(s.body, indent + 2, namesOfStatement(s, _activeInferCtx)).join('\n')
      const lbl = s.label !== undefined ? `${swiftIdent(s.label)}: ` : ''

      return `${lbl}for ${swiftLoopBinding(s.item, lines)} in ${iter} {\n${lines}\n${pad}}`
    }
    case 'break':
      // Plain or labeled — pre-fix these warn-DROPPED (a semantic
      // mis-emit: the loop ran every iteration where JS would exit).
      return s.label !== undefined ? `break ${swiftIdent(s.label)}` : 'break'
    case 'continue':
      return s.label !== undefined ? `continue ${swiftIdent(s.label)}` : 'continue'
    case 'for-range': {
      // Canonical count-loop. Step 1 → the range literals (`0..<n` /
      // `0...n`); a literal step > 1 → `stride(from:to:by:)`
      // (inclusive → `through:`). Ranges keep break/continue semantics.
      const pad = ' '.repeat(indent)
      const fromT = inferType(s.from, _activeInferCtx)
      const fromRaw = emitSwiftExpr(s.from, indent)
      // A float FROM bound cannot seed an Int range/stride (and a Double
      // stride would type the counter Double, breaking the Int-counter
      // contract the body coercion relies on). Identity for integral-valued
      // Doubles — the dominant shape, a Math.ceil/max result typed Double by
      // JS `number`. Descending starts at floor(f), ascending at ceil(f).
      const from = isFloatTypeIR(fromT)
        ? s.down === true
          ? `Int(floor(Double(${fromRaw})))`
          : `Int(ceil(Double(${fromRaw})))`
        : fromRaw
      const toT = inferType(s.to, _activeInferCtx)
      const toRaw = emitSwiftExpr(s.to, indent)
      // A Double TO-bound makes `0..<n` a Range<Double> — not a Sequence at
      // all. JS `i < n` trips ceil(n) times for fractional n (identity for
      // integral), so the bound wraps `Int(ceil(...))`.
      // Descending mirror: exclusive `i > n` stops ABOVE n (floor), the
      // inclusive `i >= n` reaches down to ceil(n).
      const to = isFloatTypeIR(toT)
        ? s.down === true && s.inclusive !== true
          ? `Int(floor(Double(${toRaw})))`
          : `Int(ceil(Double(${toRaw})))`
        : toRaw
      // The counter is an Int in the body's scope — registering it lets the
      // binary-op coercion wrap `Double(i)` when it meets a Double
      // (`first + step * i` was 'Int * Double' on the charts engine; an
      // unregistered counter inferred unknown, so the coercion never fired).
      const lines = emitSwiftStmtLines(s.body, indent + 2, namesOfStatement(s, _activeInferCtx)).join('\n')
      // Swift has no descending range literal — a `down` loop is always a
      // negative-step stride (`stride(from: n, through: 0, by: -1)`).
      const head =
        s.down === true
          ? `stride(from: ${from}, ${s.inclusive === true ? 'through' : 'to'}: ${to}, by: ${s.step !== undefined ? `-${emitSwiftExpr(s.step, indent)}` : '-1'})`
          : s.step !== undefined
            ? `stride(from: ${from}, ${s.inclusive === true ? 'through' : 'to'}: ${to}, by: ${emitSwiftExpr(s.step, indent)})`
            : s.inclusive === true
              ? `${from}...${to}`
              : `${from}..<${to}`

      return `for ${swiftLoopBinding(s.item, lines)} in ${head} {\n${lines}\n${pad}}`
    }
    case 'do-while': {
      const pad = ' '.repeat(indent)
      const cond = swiftCondition(s.cond, (x) => emitSwiftExpr(x, indent))
      const lines = emitSwiftStmtLines(s.body, indent + 2).join('\n')

      return `repeat {\n${lines}\n${pad}} while ${cond}`
    }
    case 'switch': {
      const pad = ' '.repeat(indent)
      const disc = emitSwiftExpr(s.discriminant, indent)
      const discT = inferType(s.discriminant, _activeInferCtx)
      const discEnumName =
        discT.kind === 'typeRef' && _enumNames.has(discT.name) ? discT.name : undefined
      const caseLines = s.cases
        .map((c) => {
          const bodyLines = emitSwiftStmtLines(c.body, indent + 4).join('\n')
          // A Swift `case` body cannot be empty — emit `break` as a no-op.
          const body = bodyLines.length > 0 ? bodyLines : `${pad}    break`
          if (c.tests.length === 0) return `${pad}  default:\n${body}`
          // ENUM-typed discriminant: emit the case LABELS with the
          // active-enum context set so string-literal tests rewrite to
          // `.case` — a raw `case "busy":` against an enum subject is a
          // swiftc type error (String pattern vs enum). Labels ONLY —
          // case BODIES must keep string literals as strings.
          const prevEnum = _activeEnumType
          if (discEnumName !== undefined) _activeEnumType = discEnumName
          // A test that WRITES (`case o.n++:`) is an expression, not a pattern: Swift parses a closure in pattern
          // position as a pattern and cannot build it. Bound to the subject and compared in a `where`, it runs in the
          // same order and only when the cases before it did not match, as on the web. Every item of the case binds
          // the subject then, since the items of one case must bind the same names.
          const writes = c.tests.some((t) => expressionWrites(t).length > 0)
          const labels = c.tests
            .map((t) =>
              isAny(discT)
                ? `let __subject where pyreonSame(__subject, ${emitSwiftExpr(t, indent)})`
                : writes
                  ? `let __subject where __subject == ${emitSwiftExpr(t, indent)}`
                  : emitSwiftExpr(t, indent),
            )
            .join(', ')
          _activeEnumType = prevEnum

          return `${pad}  case ${labels}:\n${body}`
        })
        .join('\n')
      // Swift `switch` must be EXHAUSTIVE — a String/Int discriminant needs
      // a `default`. Append one (no-op) when the source omitted it.
      const hasDefault = s.cases.some((c) => c.tests.length === 0)
      const defaultClause = hasDefault ? '' : `\n${pad}  default:\n${pad}    break`

      return `switch ${disc} {\n${caseLines}${defaultClause}\n${pad}}`
    }
    case 'throw': {
      const thrown =
        s.rethrow !== undefined
          ? swiftIdent(s.rethrow)
          : `PyreonThrown(message: ${emitSwiftExpr(s.message ?? { kind: 'literal', value: '' }, indent)}${s.raw === true ? ', raw: true' : ''})`
      if (s.rethrow === undefined) _needsSwiftThrown = true
      if (_swiftThrowCtx !== 'none') return `throw ${thrown}`
      _pushSwiftEmitWarning(uncaughtThrowWarning('A `throw`'))

      return `fatalError(String(describing: ${thrown}))`
    }
    case 'try':
      return emitSwiftTry(s, indent)
  }
}

/**
 * `try { B } catch (e) { C } finally { F }` →
 *
 *     do {
 *       defer { F }
 *       do { B } catch let e { C }
 *     }
 *
 * A `defer` runs when its scope exits by ANY path — falling off the end, `return`, or an error escaping the catch —
 * which is exactly when JavaScript runs `finally`, and in the same order (after the catch). `B` may throw (it is a
 * `do` body) only when a catch follows it; otherwise it inherits the enclosing context. The `defer` body cannot
 * throw at all.
 */
function emitSwiftTry(s: Extract<StatementIR, { kind: 'try' }>, indent: number): string {
  const pad = ' '.repeat(indent)
  const caught = s.catchBody !== undefined
  const inner = s.finallyBody !== undefined ? indent + 2 : indent
  const ipad = ' '.repeat(inner)
  const bodyLines = withSwiftThrowCtx(caught ? 'do' : _swiftThrowCtx, () =>
    emitSwiftStmtLines(s.body, caught ? inner + 2 : inner).join('\n'),
  )
  let core: string
  // A `do` body that cannot throw (no `try` / `throw` in its emit) never reaches its catch — swiftc: "'catch' block is
  // unreachable because no errors are thrown in 'do' block". Natively nothing in it can raise what a JS `catch`
  // catches, so the catch is dropped and the body keeps its own scope.
  if (caught && !/(?<![\w$])(?:try|throw)(?![\w$])/.test(bodyLines)) {
    core = `${ipad}do {\n${bodyLines}\n${ipad}}`
  } else if (caught) {
    // A source `catch { … }` with no binding becomes `catch _`, never a bare `catch`: Swift binds a bare catch's error
    // to an implicit `error`, which shadowed any user identifier named `error` in the body (a signal assigned there
    // failed `swiftc` with "cannot assign to value: 'error' is immutable"). `_` binds nothing.
    const binder = s.catchParam !== undefined ? ` let ${swiftIdent(s.catchParam)}` : ' _'
    const names: LocalNames = s.catchParam === undefined ? [] : [[s.catchParam, undefined]]
    const catchLines = emitSwiftStmtLines(s.catchBody!, inner + 2, names).join('\n')
    core = `${ipad}do {\n${bodyLines}\n${ipad}} catch${binder} {\n${catchLines}\n${ipad}}`
  } else {
    core = bodyLines
  }
  if (s.finallyBody === undefined) return core.slice(indent)
  const finallyLines = withSwiftThrowCtx('none', () =>
    emitSwiftStmtLines(s.finallyBody!, indent + 4).join('\n'),
  )

  return `do {\n${pad}  defer {\n${finallyLines}\n${pad}  }\n${core}\n${pad}}`
}

/**
 * Exported for unit-testable coverage of the TS→Swift type mapper
 * surface (roadmap PR 5a). Internal callers should still go through
 * `emitSwift()` for the full component-level emit.
 */
/**
 * Predicate: is this type one that SwiftUI's `@AppStorage` property
 * wrapper accepts natively? Per SwiftUI docs, native types are:
 *   - String, Int, Double, Bool, URL, Data
 *   - RawRepresentable types where RawValue is String or Int
 *     (typically enums with raw-value backing — Pyreon's G6 enum
 *     emit produces these via `: String` raw-value annotation)
 *
 * Non-native types (arrays of structs, nested objects, complex
 * unions) need a Codable-Data bridge — Phase 2's @AppStorage bridge
 * emits a `Data`-backed slot + computed-property accessor that
 * round-trips via JSON.
 *
 * Returns `true` for native, `false` for "needs bridge".
 *
 * Note: `Optional<T>` where T is native (e.g. `String?`) is also
 * supported by @AppStorage. The IR's `union` kind models this as
 * `T | null` / `T | undefined`; native iff every non-null branch
 * is native AND the union is exactly one non-null + one null.
 * For Phase 2 simplicity, only the most common shape (single
 * non-null branch + null) is treated as native; everything else
 * routes through the bridge.
 */
function isAppStorageNativeType(t: TypeIR): boolean {
  switch (t.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      return true
    case 'typeRef':
      // Generic-free named typeRef: native iff it's a known enum
      // (G6 emits `enum X: String` → RawRepresentable<String>). Other
      // typeRefs (user structs, library types we can't resolve) are
      // conservative non-native — they're routed through the bridge.
      // `Array<T>` and `Promise<T>` are handled at the swiftType layer;
      // here they're typeRefs but we treat them via the array case for
      // Array (the parser canonicalizes `T[]` → `kind: 'array'`).
      return t.args.length === 0 && _enumNames.has(t.name)
    case 'union': {
      // `T | null` / `T | undefined` → Optional<T>; native iff T is.
      const nulls = t.branches.filter((b) => b.kind === 'null' || b.kind === 'undefined').length
      const others = t.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
      return nulls > 0 && others.length === 1 && isAppStorageNativeType(others[0]!)
    }
    default:
      // array / object / function / null / undefined / unknown → non-native
      return false
  }
}

/**
 * Synthesis context for anonymous-object prop types — mirrors
 * emit-kotlin's `KotlinCtx.synthesizedDataClasses`. When `swiftType`
 * hits an `object` TypeIR with a ctx present, it registers a named
 * struct (emitted before the component) instead of degrading to a
 * tuple. Tuples were the original placeholder and are BROKEN for the
 * real shapes: a single-field labeled tuple `(id: String)` is a Swift
 * PARSE error, and key paths (`ForEach(items, id: \.id)`) cannot
 * reference tuple elements at all.
 */
/**
 * The object-literal STRUCT-NAME resolution — the three rungs the value
 * emit dispatches through (exact declared/synth field-set index, declared
 * struct with optional omitted fields, synthesized `__ObjN`). Shared by the
 * value emit (`case 'object'`) AND the signal-decl ANNOTATION refinement so
 * the two can never disagree: an annotation naming a different struct than
 * the value initializer is exactly the `Any`-decl class this exists to kill.
 * Returns null when no rung matches (caller falls to the tuple emit /
 * keeps its prior annotation).
 */
/**
 * Sort a literal's fields into the resolved struct's declaration order —
 * Swift's memberwise init accepts omitted defaults but not reordered
 * arguments. Stable for unknown names (kept total, though the resolution
 * rungs make them unreachable).
 */
function orderFieldsByStruct(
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

function resolveSwiftObjectStructName(fields: { name: string; value: ExprIR }[]): string | null {
  // Rung 0 — the literal's OWN values. That is what tells `{x: 1.5, y: 2.5}`
  // (Px) apart from `{x: 1, y: 2}` (Idx) when both shapes are declared with
  // the same field NAMES; the name-only index below cannot, and silently
  // returns whichever was registered first. Only fires when every value is a
  // literal, so nothing that resolves today stops resolving.
  const typedKey = literalShapeKey(fields)
  if (typedKey !== null) {
    const typed = _structTypedKeyToName.get(typedKey)
    if (typed !== undefined) return typed
  }
  const fieldSet = fields
    .map((f) => f.name)
    .sort()
    .join(',')
  const typeOf = (x: ExprIR): TypeIR => inferType(x, _exprInferCtx)
  // A struct picked by NAMES must also hold the literal's values (`literalValuesFit`).
  const fitting = _declaredStructs.filter((st) => literalValuesFit(fields, st, typeOf))
  const byName = _structFieldsToName.get(fieldSet)
  const exact =
    structHoldingWrittenNils(fields, _declaredStructs, typeOf) ??
    (byName !== undefined && (fitting.some((st) => st.name === byName) || !_declaredStructs.some((st) => st.name === byName)) ? byName : undefined)
  if (exact !== undefined) return exact
  const subset = subsetStructName(
    fields.map((f) => f.name),
    fitting,
    typeAdmitsAbsent,
  )
  if (subset !== null) return subset

  return synthLiteralStructName(
    fields,
    _synthExprStructs,
    _synthExprStructKeys,
    (ex) => inferType(ex, _exprInferCtx),
    (name) => _enumNames.has(name),
  )
}

/**
 * Annotation twin of the value path for a SIGNAL DECL whose parse-time type
 * is unknown (`Any`): resolve the struct name the initializer's VALUE emit
 * used, so the decl reads `: __Obj0` / `: [__Obj0]` instead of `: Any` —
 * on `Any`, every member access and subscript fails the real-SDK typecheck
 * (`value of type 'Any' has no subscripts`) with ZERO compiler warnings,
 * while the parse-only gate passes it (the documented asymmetry). Called
 * AFTER the initializer value has been emitted, so the synth rung is a pure
 * dedup lookup — `__ObjN` numbering (and cross-target name alignment, which
 * both targets derive from value-emit encounter order) cannot move.
 * A spread-bearing object, a mixed-shape array, or an empty array returns
 * null (annotation stays as it was — those shapes have no single name).
 */
function synthSwiftSignalAnnotation(initial: ExprIR): string | null {
  if (initial.kind === 'object') {
    if (initial.spreads !== undefined && initial.spreads.length > 0) return null
    return placeTypeName(initial) ?? resolveSwiftObjectStructName(initial.fields)
  }
  if (initial.kind === 'array' && initial.elements.length > 0) {
    let name: string | null = null
    for (const el of initial.elements) {
      if (el.kind !== 'object') return null
      if (el.spreads !== undefined && el.spreads.length > 0) return null
      const n = placeTypeName(el) ?? resolveSwiftObjectStructName(el.fields)
      if (n === null) return null
      if (name === null) name = n
      else if (name !== n) return null
    }

    return `[${name}]`
  }

  return null
}

interface SwiftSynthCtx {
  componentName: string
  structs: StructIR[]
}

/** The struct-synthesis context of the component being emitted — what `EmitContext.rowType` / `rowFields` resolve against. */
let _activeSynth: SwiftSynthCtx | undefined
/** Set while a caller asked for a type's spelling WITHOUT synthesis (`typeText(t, { synthesize: false })`). */
let _typeSynthesisSuppressed = false

function withoutTypeSynthesis<T>(run: () => T): T {
  const outer = _typeSynthesisSuppressed
  _typeSynthesisSuppressed = true
  try {
    return run()
  } finally {
    _typeSynthesisSuppressed = outer
  }
}

/** The warning for an inline object type with no struct to become (shared wording with emit-kotlin). */
function inlineObjectTypeWarning(t: Extract<TypeIR, { kind: 'object' }>): string {
  return (
    `an inline object type \`{ ${t.fields.map((f) => f.name).join('; ')} }\` is used where no struct can be synthesized ` +
    `for it (outside a component), so it has no native type. Declare it as a named \`interface\` or \`type\` and use the name.`
  )
}

/**
 * `UserPage` + `params` → `UserPageParam`; `TasksListPage` + `tasks` →
 * `TasksListPageTask`. EXACT mirror of emit-kotlin's
 * `synthesizeDataClassName` so the two targets agree on names —
 * cross-target symmetry is load-bearing for docs + tests.
 */
function synthesizeSwiftTypeName(componentName: string, declName?: string): string {
  if (!declName) return `${componentName}Data`
  const name = authorsNames(declName)
  // A one-letter `s` must not strip to nothing: the name would be the component's own.
  const stripped = name.endsWith('s') && name.length > 1 ? name.slice(0, -1) : name

  return componentName + stripped.charAt(0).toUpperCase() + stripped.slice(1)
}

/**
 * Register a synthesized struct for an object TypeIR (the type-path twin of
 * the value-path `synthLiteralStructName`) — push it into `synth.structs`,
 * map its field-shape key → name in `_structFieldsToName` (so the object-
 * literal VALUE emit reuses the SAME name), THEN recurse into every NESTED
 * object / array-of-object field so those nested shapes are synthesized and
 * registered too. `emitSwiftStruct` renders each field type via a no-synth
 * `swiftType`, which resolves a nested object type through `_structFieldsToName`
 * (populated here) — so a nested field emits its struct NAME, not a degraded
 * `(…)` tuple / `Any`. Swift resolves type names across the whole file, so the
 * inner-after-outer declaration order is fine.
 */
function registerSwiftSynthStruct(
  t: Extract<TypeIR, { kind: 'object' }>,
  synth: SwiftSynthCtx,
  name: string,
  key: string,
): void {
  // BOTH maps: `key` is the TYPED shape key, and the literal site still falls
  // back to the name-only map when a literal's values are not locally
  // decidable. Registering only one leaves synthesized structs invisible to
  // the other lookup — which is exactly the regression the split introduced.
  if (!_structTypedKeyToName.has(key)) _structTypedKeyToName.set(key, name)
  const nameOnlyKey = t.fields
    .map((f) => f.name)
    .sort()
    .join(',')
  if (!_structFieldsToName.has(nameOnlyKey)) _structFieldsToName.set(nameOnlyKey, name)
  if (!synth.structs.some((s) => s.name === name)) {
    synth.structs.push({ name, fields: t.fields })
  }
  for (const f of t.fields) registerNestedSwiftStruct(f.type, synth, name, f.name)
}

/** Recurse a struct field's TypeIR, synthesizing a NESTED object struct
 *  (`Profile` + `meta` → `ProfileMeta`, array-of-object element singularized)
 *  when its shape isn't already registered. */
function registerNestedSwiftStruct(
  ft: TypeIR,
  synth: SwiftSynthCtx,
  parentName: string,
  fieldName: string,
): void {
  ft = unwrapOptionalType(ft)
  const suffix = fieldName.charAt(0).toUpperCase() + fieldName.slice(1)
  let inner: Extract<TypeIR, { kind: 'object' }> | undefined
  let base: string | undefined
  if (ft.kind === 'object') {
    inner = ft
    base = parentName + suffix
  } else if (ft.kind === 'array' && unwrapOptionalType(ft.element).kind === 'object') {
    inner = unwrapOptionalType(ft.element) as Extract<TypeIR, { kind: 'object' }>
    const singular = suffix.endsWith('s') ? suffix.slice(0, -1) : suffix
    base = parentName + singular
  }
  if (inner === undefined || base === undefined) return
  const key = structShapeKey(inner.fields)
  if (_structTypedKeyToName.has(key)) return // identical typed shape already synthesized
  registerSwiftSynthStruct(inner, synth, uniqueSwiftStructName(synth, base), key)
}

/** A struct name not already taken in `synth.structs` (append a counter on
 *  the rare path-name collision between two distinct nested shapes). */
function uniqueSwiftStructName(synth: SwiftSynthCtx, base: string): string {
  if (!synth.structs.some((s) => s.name === base)) return base
  let i = 2
  while (synth.structs.some((s) => s.name === `${base}${i}`)) i++

  return `${base}${i}`
}

export function swiftType(t: TypeIR, synth?: SwiftSynthCtx, declName?: string): string {
  switch (t.kind) {
    case 'number':
      // Fractional literal → Double; integer → Int (ergonomic default).
      return t.float === true ? 'Double' : 'Int'
    case 'string':
      return 'String'
    case 'boolean':
      return 'Bool'
    // A JS `Map` / `Set` / `Record` keeps INSERTION order; Swift's `Dictionary` / `Set` do not (their order
    // follows a per-process-seeded hash). The ordered runtime twins keep the same spelling (literals, subscripts,
    // `insert` / `contains` / `removeValue`), so only the order changes — see `PyreonCollections.swift`.
    case 'map':
      if (isAny(t.key)) pushEmitWarning(keyOfSeveralKindsWarning('Map'))

      return `PyreonMap<${swiftType(t.key, synth)}, ${swiftType(t.value, synth)}>`
    case 'set':
      if (isAny(t.element)) pushEmitWarning(keyOfSeveralKindsWarning('Set'))

      return `PyreonSet<${swiftType(t.element, synth)}>`
    case 'array':
      return `[${listElementType(t.element, swiftType(t.element, synth, declName))}]`
    case 'object': {
      // Structural match against a DECLARED struct first (same lookup
      // the object-literal expression emit uses) so a prop typed
      // `{ id: number; text: string; done: boolean }` resolves to the
      // user's own `Todo` struct when one exists — prop type and
      // literal construction then agree on one nominal type.
      const key = structShapeKey(t.fields)
      // This is a TYPE site: a name-only match may have incompatible fields.
      const declared = _structTypedKeyToName.get(key)
      if (declared !== undefined) return declared
      // A position that passes no context still sits inside the component being emitted (a plugin's type argument,
      // a lambda parameter, a local's annotation): the shape belongs to that component's structs. Any struct
      // synthesized after the component's struct list was written is spliced in when the component finishes.
      const ctx = synth ?? (_typeSynthesisSuppressed ? undefined : _activeSynth)
      if (ctx !== undefined) {
        let name = synthesizeSwiftTypeName(ctx.componentName, declName)
        // The derived name already names a DIFFERENT shape (two inline type arguments in one component both derive
        // `<Component>Data`): this shape gets its own struct. Reusing the name retyped one value as the other shape.
        if (ctx.structs.some((s) => s.name === name)) name = uniqueSwiftStructName(ctx, name)
        registerSwiftSynthStruct(t, ctx, name, key)

        return name
      }
      if (t.fields.length === 0) return 'Any'
      // No struct can be declared here. Several fields spell a labelled tuple, which has the same members. A
      // single-field labelled tuple is illegal Swift, and collapsing it to the field's own type silently retyped the
      // value (`{ ok: boolean }` decoded as `Bool`), so that position is named instead.
      if (t.fields.length === 1) {
        if (!_typeSynthesisSuppressed) {
          const message = inlineObjectTypeWarning(t)
          if (!_emitWarnings.includes(message)) _emitWarnings.push(message)
        }

        return 'Any'
      }
      // Several fields would spell a labelled tuple: the right members, but not `Codable` (decoding into it fails) and
      // not the struct an object literal of the shape constructs. Every source-written module-scope shape is a declared
      // struct by now (module-inline-object-types.ts), so this is a position nothing named — say so, never a silent tuple.
      if (!_typeSynthesisSuppressed) {
        const message = inlineObjectTypeWarning(t)
        if (!_emitWarnings.includes(message)) _emitWarnings.push(message)
      }
      const fields = t.fields.map((f) => `${swiftIdent(f.name)}: ${swiftType(f.type)}`).join(', ')

      return `(${fields})`
    }
    case 'null':
      // Swift has no first-class `null` type — only Optional. A bare
      // `null` shows up inside unions ({ kind: 'union' } handles that
      // case). Bare `null` outside a union is a TS type-system edge
      // case; degrade to `Any?`.
      return 'Any?'
    case 'undefined':
      return 'Any?'
    case 'union':
      return swiftUnionType(t.branches, synth, declName)
    case 'typeRef': {
      // `Foo` → `Foo`; `Array<T>` → `[T]`; `Promise<T>` → emit a
      // sentinel that compiles in Swift (the actual async lowering
      // happens in PR 5e). Other typeRefs pass through verbatim.
      if (t.name === 'Array' && t.args.length === 1) {
        return `[${swiftType(t.args[0]!, synth, declName)}]`
      }
      if (t.name === 'Promise' && t.args.length === 1) {
        // Promise<T> → Task<T, Error> on Swift. For Phase 0 we emit
        // `Task<T, Error>` and document the limitation; PR 5e refines.
        return `Task<${swiftType(t.args[0]!, synth, declName)}, Error>`
      }
      // `SseEvent<T>` (`@pyreon/http/stream`) is the native stream runtime's
      // `PyreonSseEvent<T>` — same three fields, same meaning.
      if (t.name === 'SseEvent' && t.args.length === 1) {
        return `PyreonSseEvent<${swiftType(t.args[0]!, synth, declName)}>`
      }
      // A name that is not an identifier (`Book$`) is spelled as its declaration spells it (`swiftIdent`), #5269.
      const name = /^[A-Za-z_][\w.]*$/.test(t.name) ? t.name : swiftIdent(t.name)
      if (t.args.length === 0) return name
      // Explicit lambda — point-free `.map(swiftType)` would pass the
      // array index into the `synth` parameter slot.
      return `${name}<${t.args.map((a) => swiftType(a, synth, declName)).join(', ')}>`
    }
    case 'function': {
      // Swift function types: `(P1, P2) -> R`. Parameter NAMES from
      // the TS source are dropped — Swift function TYPES are positional
      // (Swift FUNCTIONS support labels, but function types don't).
      // `unknown` return (void / missing annotation) → `Void`.
      const paramTypes = t.params.map((p) => swiftType(p.type)).join(', ')
      const returnTypeName = t.returnType.kind === 'unknown' ? 'Void' : swiftType(t.returnType)
      return `(${paramTypes}) -> ${returnTypeName}`
    }
    default:
      return anyType(t)
  }
}

/**
 * Swift's type system has no structural union. We model the common
 * cases:
 *   - `T | null` / `T | undefined` → `T?` (Optional)
 *   - `T1 | T2` where both are non-null → `Any` with a doc-comment
 *     hint to refine via an enum at the Pyreon source level
 */
function swiftUnionType(branches: TypeIR[], synth?: SwiftSynthCtx, declName?: string): string {
  const nonNullBranches = branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')
  const hasNullish = branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
  if (nonNullBranches.length === 1 && hasNullish) {
    // A FUNCTION branch must be parenthesized before the `?` — a bare
    // `() -> Void?` is a function RETURNING `Void?`, not an optional
    // function. `(() -> Void)?` is the optional-closure type. For a
    // non-function branch, thread synth/declName so an OPTIONAL
    // anonymous-object type (`config?: { a: number }`) still synthesizes
    // a named struct (`Config?`) instead of degrading.
    const only = nonNullBranches[0]!
    const inner = swiftType(only, synth, declName)
    if (inner === 'Any?') return inner

    return only.kind === 'function' ? `(${inner})?` : `${inner}?`
  }
  // Only nils (a helper that returns only `null` / `undefined`): an optional of no value, which `pyreonAbsent` turns
  // into an optional of whatever type the position needs.
  if (nonNullBranches.length === 0) return 'Never?'
  // Mixed-type union — Swift can't express it structurally; degrade.
  return hasNullish || isAny({ kind: 'union', branches }) ? 'Any?' : 'Any'
}

/**
 * Emit an index-callback closure `{ (idx, el) in <body> }` for the enumerated()
 * array methods (map / forEach / filter / contains / allSatisfy / first-where).
 * Handles a MULTI-statement block body via `cb.stmts` (mirroring
 * `emitSwiftAction`), not just a single expression — reading only `cb.body` (the
 * empty-literal SENTINEL a block body parses to) silently DROPPED the whole body
 * and compiled clean.
 */
function emitSwiftIndexedClosure(
  cb: Extract<ExprIR, { kind: 'arrow' }>,
  idx: string,
  el: string,
  indent: number,
  receiver?: ExprIR,
): string {
  // Bind the callback params' TYPES for the body emit — the indexed sibling
  // of `emitSwiftMemberCallArgs`'s element scoping: without it the element
  // param inferred `unknown` inside the closure, so the Int×Double coercion
  // never fired (`.map((x, i) => x * 1.5)` emitted the bare `x * 1.5` —
  // "cannot convert value of type 'Int' to expected argument type
  // 'Double'"). The element param gets the receiver's element type; the
  // index param is always Int (enumerated()'s offset). Bound by the JS
  // param names (inference looks identifiers up by IR name, not the
  // swiftIdent-mapped emit name). Restored via try/finally so sibling /
  // nested closures each see their own bindings.
  const elJs = cb.params[0]
  const idxJs = cb.params[1]
  const recvT = receiver !== undefined ? inferType(receiver, _activeInferCtx) : undefined
  const bind: Array<[string, boolean, TypeIR | undefined]> = []
  const setLocal = (name: string | undefined, t: TypeIR) => {
    if (name === undefined) return
    bind.push([name, _exprInferCtx.locals.has(name), _exprInferCtx.locals.get(name)])
    _exprInferCtx.locals.set(name, t)
  }
  if (recvT !== undefined && recvT.kind === 'array') setLocal(elJs, recvT.element)
  setLocal(idxJs, { kind: 'number' })
  try {
    if (cb.stmts !== undefined && cb.stmts.length > 0) {
      const inlinedStmts = inlineValueConstsInStmts(cb.stmts)
      const lines = withBodyLocals(inlinedStmts, () => emitSwiftStmtLines(inlinedStmts, indent + 2).join('\n'))

      return `{ (${idx}, ${el}) in\n${lines}\n${' '.repeat(indent)}}`
    }

    return `{ (${idx}, ${el}) in ${emitSwiftExpr(cb.body, indent)} }`
  } finally {
    for (const [name, had, prev] of bind.reverse()) {
      if (had) _exprInferCtx.locals.set(name, prev!)
      else _exprInferCtx.locals.delete(name)
    }
  }
}

/**
 * A `Map` / `Record` LITERAL, typed by itself: `PyreonMap<K, V>([(k, v), …])`, never the bare dictionary literal
 * `[k: v, …]`. A bare literal is a `PyreonMap` only where something pins the type (an annotation, a typed
 * parameter); anywhere else — an unannotated local, `[…].keys` — Swift makes it a `Dictionary`, whose iteration
 * order follows a per-process-seeded hash, so `Object.keys(record)` / `[...map.keys()]` came out in a different
 * order on every launch, and a repeated key trapped. The pair list keeps the web's rule for a repeated key (first
 * position, last value). Without a known map type the generic arguments are left to Swift's inference.
 */
function swiftMapLiteral(pairs: (readonly [key: string, text: string, value: ExprIR])[], mt: Extract<TypeIR, { kind: 'map' }> | undefined): string {
  const ctor = mt === undefined ? 'PyreonMap' : swiftType(mt)
  if (pairs.length === 0) return `${ctor}()`
  // Swift gives a list of pairs of two kinds no type of its own.
  const isOfAny = mt !== undefined && isAny(mt.value)
  const valueText = (text: string, value: ExprIR): string => (isOfAny ? `${asOperand(text, value, _activeInferCtx)} as Any?` : text)

  return `${ctor}([${pairs.map(([k, text, value]) => `(${k}, ${valueText(text, value)})`).join(', ')}])`
}

/**
 * One entry of a map-typed object literal. The key is written against the map's key type (`Record<Mode, number>` is
 * keyed by the enum, and its reads and writes by index are) and the value through the enum funnel.
 */
function swiftMapEntry(name: string, value: ExprIR, mt: Extract<TypeIR, { kind: 'map' }>, indent: number): readonly [string, string] {
  const key = namedEnum(mt.key, _enumTyping) === undefined ? swiftStr(name) : emitSwiftAgainst(mt.key, { kind: 'literal', value: name }, indent)

  return [key, emitSwiftAgainst(mt.value, asFloatLiteral(value, mt.value), indent)]
}

/** `{ ...counts, b: 2 }` in a map-typed position: a map built part by part, in source order (map-spread.ts). */
function swiftMapSpread(e: Extract<ExprIR, { kind: 'object' }>, indent: number): string | undefined {
  const plan = planMapSpread(e, _expectedType, (x) => inferType(x, _activeInferCtx), (t) => swiftType(t))
  if (plan === null) return undefined
  if (plan.refusal !== undefined) pushEmitWarning(plan.refusal)
  const mt = plan.type
  const ctor = swiftType(mt)
  const steps = plan.parts.map((part) => {
    if (part.kind === 'entry') {
      const [k, v] = swiftMapEntry(part.name, part.value, mt, indent)

      return `__pyreonMap[${k}] = ${v}`
    }
    const source = emitSwiftAgainst(mt, part.source, indent)

    return `for (k, v) in ${part.optional ? `((${source}) ?? ${ctor}())` : source} { __pyreonMap[k] = v }`
  })

  return `{ () -> ${ctor} in var __pyreonMap = ${ctor}(); ${steps.join('; ')}; return __pyreonMap }()`
}

/**
 * `new Map(src.map((x) => [k, v]))` → `PyreonMap(src.map { x in (k, v) })`. A repeated key keeps its
 * first position and takes the last value, as JS `Map` does (`Dictionary(uniqueKeysWithValues:)` trapped). `x` is bound to the source's element type while the two
 * halves emit, so a type-gated lowering inside them sees a typed receiver.
 */
function emitSwiftMapFromPairs(
  e: Extract<ExprIR, { kind: 'new-collection' }>,
  pairs: NonNullable<Extract<ExprIR, { kind: 'new-collection' }>['pairsFrom']>,
  indent: number,
): string {
  const mt =
    e.keyType !== undefined && e.valueType !== undefined
      ? ({ kind: 'map', key: e.keyType, value: e.valueType } as const)
      : inferMapFromPairsType(pairs, _activeInferCtx)
  const problem = mapFromPairsTypeProblem(mt)
  if (problem !== null) {
    const w = `\`new Map(src.map((x) => [key, value]))\` cannot lower to a native dictionary: ${problem}.`
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
  }
  const src = emitSwiftExpr(pairs.source, indent)
  const srcT = inferType(pairs.source, _activeInferCtx)
  const elT = srcT.kind === 'array' || srcT.kind === 'set' ? srcT.element : undefined
  const p = pairs.param
  const had: [boolean, TypeIR | undefined, boolean, TypeIR | undefined] = [
    _exprInferCtx.locals.has(p),
    _exprInferCtx.locals.get(p),
    _activeInferCtx.locals.has(p),
    _activeInferCtx.locals.get(p),
  ]
  if (elT !== undefined) {
    _exprInferCtx.locals.set(p, elT)
    _activeInferCtx.locals.set(p, elT)
  }
  const prevEnum = _activeEnumType
  _activeEnumType = undefined
  try {
    const k = withExpectedType(mt.kind === 'map' ? mt.key : undefined, () =>
      emitSwiftExpr(pairs.key, indent),
    )
    const v = emitSwiftAgainst(mt.kind === 'map' ? mt.value : undefined, pairs.value, indent)

    // Written type arguments are spelled: a case literal (`.textPlain`) has no type to resolve against otherwise.
    const typed = e.keyType !== undefined && e.valueType !== undefined ? `<${swiftType(e.keyType)}, ${swiftType(e.valueType)}>` : ''

    return `PyreonMap${typed}(${src}.map { ${swiftIdent(p)} in (${k}, ${v}) })`
  } finally {
    _activeEnumType = prevEnum
    if (had[0]) _exprInferCtx.locals.set(p, had[1]!)
    else _exprInferCtx.locals.delete(p)
    if (had[2]) _activeInferCtx.locals.set(p, had[3]!)
    else _activeInferCtx.locals.delete(p)
  }
}

/** The `PyreonTimers` lowering of a timer call, or `undefined` when `e` is not one (see the call site). */
function swiftTimerCall(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string | undefined {
  if (e.callee.kind !== 'identifier') return undefined
  const name = e.callee.name
  if (name === 'clearTimeout' || name === 'clearInterval') {
    if (e.args.length !== 1) return undefined
    return `PyreonTimers.clear(${emitSwiftExpr(e.args[0]!, indent)})`
  }
  if (name !== 'setTimeout' && name !== 'setInterval') return undefined
  const cb = e.args[0]
  if (cb === undefined) return undefined
  if (e.args.length > 2) {
    _emitWarnings.push(
      `${name}(fn, ms, …args): the extra arguments (which the web passes to the callback) have no native lowering — they are dropped. Close over the values in the callback instead.`,
    )
  }
  const kept = selfCapture(cb, _classMemberNames, ownerHere)
  const keptIn = kept === '' ? '' : `${kept}in `
  const closure =
    cb.kind === 'arrow'
      ? emitSwiftExpr(withoutResult(cb), indent)
      : cb.kind === 'identifier'
        ? `{ ${keptIn}${swiftIdent(cb.name)}() }`
        : `{ ${keptIn}${emitSwiftExpr(cb, indent)}() }`
  const ms = e.args[1] === undefined ? '0' : emitSwiftExpr(e.args[1], indent)

  return `PyreonTimers.${name}(${ms}, ${closure})`
}

/** The `console` methods that lower to the platform print (the browser's log levels have no native split). */
const SWIFT_CONSOLE_LEVELS: ReadonlySet<string> = new Set(['log', 'info', 'debug', 'warn', 'error'])

/**
 * `isNaN(parseInt(s))` (and `isFinite(parseInt(s))`) — the web's "is this text an integer?" test. `parseFloat` /
 * `Number` return a Double that IS NaN on failure, so their tests need nothing special; `parseInt` returns an Int,
 * which falls back to 0 on failure, so testing its RESULT would always say "a number". The test is lowered on the
 * parse itself instead: did the runtime's `pyreonParseInt` fail.
 */
function swiftParseFailureTest(arg: ExprIR, indent: number, test: 'isNaN' | 'isFinite'): string | null {
  if (arg.kind !== 'call' || arg.callee.kind !== 'identifier' || arg.callee.name !== 'parseInt') return null
  if (arg.args.length < 1 || inferType(arg.args[0]!, _activeInferCtx).kind !== 'string') return null
  const s = emitSwiftExpr(arg.args[0]!, indent)
  const radix = arg.args[1]
  const parsed = radix === undefined ? `pyreonParseInt(${s})` : `pyreonParseInt(${s}, ${emitSwiftExpr(radix, indent)})`

  return test === 'isNaN' ? `(${parsed} == nil)` : `(${parsed} != nil)`
}

/**
 * A NaN test on an integer that is not a literal. Native integers cannot be NaN, so the test folds to a constant —
 * right for a real integer, but wrong for one that came from a failed `parseInt` (0 natively, NaN on the web).
 */
function warnIntegerNaNTest(test: 'isNaN' | 'isFinite', arg: ExprIR, shown: string): void {
  if (arg.kind === 'literal') return
  _emitWarnings.push(
    `${test}(${shown}): the argument is an integer natively, and a native integer is never NaN, so this folds to \`${test === 'isNaN' ? 'false' : 'true'}\`. ` +
      `If it holds a parseInt result, a failed parse is 0 natively, not NaN — test the parse itself (\`${test}(parseInt(text))\`), which lowers to a check that the native parse failed.`,
  )
}

/** `untrack(fn)` / `batch(fn)` / `sig.peek()` as their plain evaluation (see the call site), or `undefined`. */
function swiftReactivityPassthrough(e: Extract<ExprIR, { kind: 'call' }>, indent: number): string | undefined {
  if (e.args.length === 0 && e.callee.kind === 'member' && e.callee.property === 'peek' && !e.callee.optional && propRefName(e.callee, isPropsRef) === null) {
    const read: ExprIR = { kind: 'call', callee: e.callee.object, args: [] }
    return emitSwiftExpr(read, indent)
  }
  if (e.callee.kind !== 'identifier' || (e.callee.name !== 'untrack' && e.callee.name !== 'batch')) return undefined
  const fn = e.args[0]
  if (e.args.length !== 1 || fn === undefined || fn.kind !== 'arrow' || fn.params.length !== 0) return undefined
  if (fn.stmts === undefined) return `(${emitSwiftExpr(fn.body, indent)})`
  if (fn.stmts.some((st) => st.kind === 'return' && st.expr !== undefined)) {
    _emitWarnings.push(
      `${e.callee.name}(() => { …; return value }): a block body that returns a value has no native lowering — write the value as an expression body (\`${e.callee.name}(() => value)\`), or run the statements and read the value after.`,
    )

    return undefined
  }
  const pad = ' '.repeat(indent)

  return `{ () in\n${emitSwiftStmtLines(fn.stmts, indent + 2).join('\n')}\n${pad}}()`
}

function emitSwiftExpr(e: ExprIR, indent: number): string {
  const guarded = guardedName(e)
  try {
    return guarded === undefined ? emitSwiftExprIn(e, indent) : guardedEmit(() => emitSwiftExprIn(e, indent), guarded)
  } catch (cause) {
    throw thrownIn(e, cause)
  }
}

function emitSwiftExprIn(e: ExprIR, indent: number): string {
  // A closure is its own throw context: a throw or throwing call inside it cannot propagate to the enclosing
  // `throws` helper or `do` body.
  // The exception is a callback of a rethrowing array method (`xs.map(s => { throw … })`): Swift's `map` is
  // `rethrows`, so the closure inherits the context and the CALL is marked `try` (see `case 'call'`).
  if (e.kind === 'arrow' && _swiftThrowCtx !== 'none' && !_swiftRethrowingArrows.has(e))
    return withSwiftThrowCtx('none', () => emitSwiftExpr(e, indent))
  // A read whose web answer depends on which nil a value holds is a named error, never a different value (nil-only.ts).
  refuseNilKindDependentRead(e, (x) => inferType(x, _activeInferCtx))
  // A member of an enum value is a STRING member (`m.length`, `m.toUpperCase()`): TypeScript has no other on a
  // string-literal union. Read on its raw value, typed as the String it is (enum-string.ts).
  const onString = stringMemberOfEnum(e, (x) => (isSignalRef(x, _activeInferCtx, _signalNames) ? undefined : enumTypeOfExpr(x)))
  if (onString !== undefined) return emitSwiftExpr(onString, indent)
  switch (e.kind) {
    case 'literal':
      if (typeof e.value === 'string') {
        // Rewrite string-literal → enum-case (`.all`) when in a known
        // enum-typed context. Conservative: only when the literal is
        // actually a valid case for the active enum. Falls back to
        // the raw string so non-enum String literals (`placeholder:
        // "..."`) emit unchanged.
        if (_activeEnumType !== undefined) {
          return `.${swiftCaseName(_activeEnumType, e.value)}`
        }

        return swiftStr(e.value)
      }
      // Nullish literal (JS null, or `undefined` lowered by the
      // parser) — Swift's nullish value is `nil`; the previous
      // String(e.value) fallthrough emitted the invalid token `null`.
      if (e.value === null) return 'nil'
      // `float: true` forces an integer-valued literal to Double (`0` →
      // `0.0`) — set by the reduce-seed refinement so the seed matches a
      // Double accumulation. A genuinely-fractional value already renders
      // with its decimal (`12.5`), so only integer values need the `.0`.
      if (typeof e.value === 'number' && e.float === true && Number.isInteger(e.value)) {
        return wholeDoubleLiteral(e.value)
      }
      // A whole literal past the 32-bit range is a Double everywhere it is typed (`number-literal.ts`): spell it as one.
      if (typeof e.value === 'number' && Number.isInteger(e.value) && isDoubleLiteralValue(e.value)) {
        return wholeDoubleLiteral(e.value)
      }

      return String(e.value)
    case 'identifier': {
      const constant = lowerPluginIdentifier(e.name, 'swift', () => swiftEmitContext(0))
      if (constant !== undefined) return constant
      const asCase = constEnumCase(e)
      if (asCase !== undefined) return `.${swiftCaseName(_activeEnumType, asCase)}`
      const numberGlobal = _activeInferCtx.locals.has(e.name) ? undefined : lowerNumberGlobal(e.name, 'swift')
      if (numberGlobal !== undefined) return numberGlobal
      if (isModuleStateRead(e)) return `${moduleStateClassName()}.shared.${swiftObservableIdent(e.name)}`

      return swiftModuleCallableRef(e)
    }
    case 'await':
      // M4.5: `await x.method()` — emit the `await` keyword before the awaited
      // expression. Only reachable inside an `async` arrow, whose action
      // emitter wraps the body in a `Task { … }` async scope.
      // A FALLIBLE plugin expression (a request) is `try await`: the enclosing Task body is
      // wrapped in a `do`/`catch` for it (see `swiftTaskBody`), so a failure ends the handler.
      if (isThrowingPluginExpr(e.expr)) return `try await ${emitSwiftExpr(e.expr, indent)}`
      return `await ${emitSwiftExpr(e.expr, indent)}`
    case 'ext-expr': {
      const lowered = lowerPluginExpr(e, 'swift', () => swiftEmitContext(indent))
      // A synchronous throwing plugin call (`Pet.parse(x)`) takes the same `try` / `try!` a throwing helper does.
      const throwsSync = syncThrowingPluginExpr(e)
      if (throwsSync === undefined) return lowered
      if (_swiftThrowCtx !== 'none') return `(try ${lowered})`
      _pushSwiftEmitWarning(uncaughtThrowWarning(throwsSync))

      return `(try! ${lowered})`
    }
    case 'json-stringify':
      // `JSON.stringify(x)` → the runtime's web-identical serializer. Not
      // `JSONEncoder`: the bytes leave the device (a request body, a cache key)
      // and JSONEncoder differs from the web in key ORDER, `/` → `\/`, and
      // NaN (throws where JS writes `null`). `PyreonJSON.stringify` keeps the
      // order the struct encodes in — declaration order, i.e. the source
      // literal's — and writes every leaf the way ECMAScript does.
      return swiftJson('stringify', '`JSON.stringify(…)`', e.arg, indent)
    case 'json-parse': {
      // A decode into the type the source named — and a throwing one, so it takes the same `try` / `try!` the
      // call to a throwing helper does.
      // Untyped: the parser already named it (`warnUntypedJsonParse`); emit the inert fallback it promised.
      if (e.type === undefined) return '""'
      const decode = `PyreonJSON.parse(${swiftType(e.type)}.self, ${emitSwiftExpr(e.arg, indent)})`
      if (_swiftThrowCtx !== 'none') return `(try ${decode})`
      _pushSwiftEmitWarning(uncaughtThrowWarning('`JSON.parse(…)`, which throws on malformed input,'))

      return `(try! ${decode})`
    }
    case 'call': {
      // What a call gives may be written for a union; its arguments are written for its parameters.
      if (_activeEnumType !== undefined) return withoutEnumContext(() => emitSwiftExpr(e, indent))
      const search = searchOfAny(e, _activeInferCtx)
      if (search !== null) return emitSwiftExpr(search, indent)
      if (isTypedArrow(e.callee)) return emitSwiftCalledArrow(e.callee, e.callee.returnAnnot, e.args, indent)
      // `xs.map(s => { if (!s) throw new Error('bad'); return s.length })` inside a `throws` helper or a `do` body:
      // the error propagates out of the call, as it does on the web and in Kotlin. Before this, the closure was its
      // own throw context and the `throw` became `fatalError` — iOS alone terminated where Android caught it.
      if (_swiftThrowCtx !== 'none' && !_swiftTryWrapping.has(e)) {
        const throwingCallbacks = rethrowingCallbackArgs(e, _swiftThrowingFns)
        if (throwingCallbacks.length > 0) {
          _swiftTryWrapping.add(e)
          for (const cb of throwingCallbacks) _swiftRethrowingArrows.add(cb as ExprIR)
          try {
            return `(try ${emitSwiftExpr(e, indent)})`
          } finally {
            _swiftTryWrapping.delete(e)
            for (const cb of throwingCallbacks) _swiftRethrowingArrows.delete(cb as ExprIR)
          }
        }
      }
      if (
        e.callee.kind === 'identifier' &&
        _swiftThrowingFns.has(e.callee.name, e.callee) &&
        !_swiftTryWrapping.has(e)
      ) {
        _swiftTryWrapping.add(e)
        try {
          const call = emitSwiftExpr(e, indent)
          if (_swiftThrowCtx !== 'none') return `(try ${call})`
          _pushSwiftEmitWarning(uncaughtThrowWarning(`The call to \`${e.callee.name}()\`, which can throw,`))

          return `(try! ${call})`
        } finally {
          _swiftTryWrapping.delete(e)
        }
      }
      if (e.callee.kind === 'identifier' && (e.callee.name === ERROR_MESSAGE_FN || e.callee.name === ERROR_STRING_FN)) _needsSwiftThrown = true
      // `handle.dispatch(…)` and any other call on a binding a plugin's declaration created.
      const pluginLowered = lowerPluginMemberCall(e, 'swift', _pluginScope, () =>
        swiftEmitContext(indent),
      )
      if (pluginLowered !== undefined) return pluginLowered
      // A call, or a chain, rooted at a binding a plugin's declaration created (`flow.nodes.set(x)`).
      const rooted = lowerPluginReceiver(
        e,
        'swift',
        _pluginScope,
        () => swiftEmitContext(indent),
        isLocalModuleReceiver,
      )
      if (rooted !== undefined) return rooted
      if (e.callee.kind === 'identifier') {
        // A plain `name(args)` call a plugin claims (a library helper function).
        const helper = ownerHere(e.callee.name, e.callee) === 'module' ? lowerPluginFunction(e.callee.name, e.args, 'swift', () => swiftEmitContext(indent)) : undefined
        if (helper !== undefined) return helper
      }
      // Chart decimators consume `[Double]`; TypeScript `number[]` can be
      // represented as `[Int]` when its initializer is wholly integral.
      if (
        e.callee.kind === 'identifier' &&
        (e.callee.name === 'lttbIndices' || e.callee.name === 'minMaxBuckets') &&
        e.args.length >= 2
      ) {
        const args = e.args.map((arg, i) =>
          i === 1
            ? `(${emitSwiftExpr(arg, indent)}).map { pyreonChartDouble($0) }`
            : emitSwiftExpr(arg, indent),
        )

        return `${swiftIdent(e.callee.name)}(${args.join(', ')})`
      }
      // `Object.keys(<object-typed expr>)` → static `[String]` of the
      // struct field names. A synthesized struct's keys are statically
      // known, so the rewrite lowers to a plain string-array literal;
      // recursing into the array emit produces the precise `[String]`.
      {
        const record = recordObservation(e, _exprInferCtx)
        if (record !== null) return `${record.fn}(${emitSwiftExpr(record.arg, indent)})`
        const rw = rewriteObjectMapCall(e, _exprInferCtx) ?? rewriteObjectKeys(e, _exprInferCtx)
        if (rw !== null) return emitSwiftExpr(rw, indent)
      }
      // `Object.values(<object-typed expr>)` → a static member-access array
      // ([p.a, p.b]) when the fields are homogeneous + the arg re-readable.
      {
        const rw = rewriteObjectValues(e, _exprInferCtx)
        if (rw !== null) return emitSwiftExpr(rw, indent)
      }
      // Any other `Object.<method>(...)` — `keys` on a non-struct arg
      // (dictionary/unknown), `values` / `entries` (heterogeneous value
      // arrays → `[Any]`, type-lossy), `assign` / `fromEntries` — has no
      // native analog: Swift structs carry no runtime key reflection. The
      // generic fall-through emits `Object.keys(...)`, which is "cannot find
      // 'Object' in scope" — silently uncompilable. Degrade to a TYPED empty
      // array (always compiles, even in an `Any` computed context, unlike a
      // bare `[]` which Swift can't type-infer) and warn so the drop is loud.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Object'
      ) {
        _emitWarnings.push(
          `Object.${e.callee.property}(...) has no native equivalent — only Object.keys() / Object.values() on a statically-known HOMOGENEOUS object shape are supported (they lower to a literal key / member-access array). Emitting an empty array; restructure to avoid runtime object reflection on native.`,
        )

        return e.callee.property === 'keys' ? '[String]()' : '[Any]()'
      }
      // `untrack(() => x)` / `batch(() => { … })` / `sig.peek()` — the reactivity helpers that only steer the web's
      // dependency tracking and flushing. Native has neither to steer: an effect's triggers are read off its body
      // statically (and `effect-deps.ts` leaves these reads out), and writes inside one action already coalesce. So
      // each is its plain evaluation: the closure's value, the closure run, the signal read.
      {
        const passthrough = swiftReactivityPassthrough(e, indent)
        if (passthrough !== undefined) return passthrough
      }
      // `console.log(…)` (and `info` / `debug` / `warn` / `error`) → `print(…)` — the universal TS debug call maps to
      // Swift's stdlib print, which joins its arguments with a space as the console does (Kotlin mirror: `println`).
      if (
        e.callee.kind === 'member' &&
        SWIFT_CONSOLE_LEVELS.has(e.callee.property) &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'console'
      ) {
        // An absent argument prints the web's `undefined` / `null`, not Swift's `nil` / `Optional(…)` (optional-text.ts).
        const parts = e.args.map((a) => {
          const spelling = interpolandAbsentSpelling(a, (x) => inferType(x, _activeInferCtx))
          const text = emitSwiftExpr(a, indent)
          return spelling !== null ? optionalTextCall(text, spelling) : text
        })

        return `print(${parts.join(', ')})`
      }
      // `setTimeout(fn, ms)` / `setInterval(fn, ms)` / `clearTimeout(id)` / `clearInterval(id)` → the runtime's
      // `PyreonTimers` (`PyreonTimers.swift`), which keeps the web's contract: main-thread callbacks, positive
      // never-reused ids, a clear of an unknown id is a no-op. A named function reference is wrapped in a closure that
      // calls it; extra arguments (passed through to the callback on the web) have no lowering and warn.
      {
        const timer = swiftTimerCall(e, indent)
        if (timer !== undefined) return timer
      }
      // `Date.now()` — JS ms-since-epoch. Foundation's `Date` resolves as a
      // TYPE, so the verbatim emit failed "cannot call value of non-function
      // type 'Date'" — a clean-parse silent mis-emit. Lower to the epoch-ms
      // Double (the inference types it float — see infer-type.ts: Kotlin's
      // Int is 32-bit, ms-since-epoch needs Double). `Date.parse` / `Date.UTC`
      // lower at parse time (date-lowering.ts); any other `Date.*` static that
      // reaches here (or one of those with an unsupported arity) has no
      // faithful mapping → NAMED build-failing warning, never a silent drop.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Date'
      ) {
        if (e.callee.property === 'now' && e.args.length === 0) {
          return '(Date().timeIntervalSince1970 * 1000)'
        }
        _emitWarnings.push(
          `Date.${e.callee.property}(...) has no native lowering — the supported statics are Date.now(), Date.parse(text) and Date.UTC(year, month, …) with up to seven arguments (a date is its epoch milliseconds, a Double). Format or parse dates in display logic on the platform side.`,
        )
      }
      // `Math.X(...)` — JS has the `Math` namespace; Swift does not.
      // Map the common functions to their Swift stdlib / Foundation
      // equivalents (Foundation is in the CLI import header). Kotlin
      // needs no mapping — java.lang.Math is valid on Android/JVM. An
      // unmapped `Math.X` falls through to the generic emit.
      // `String(x)` over a FLOAT-typed arg → the JS-faithful formatter
      // (integral Doubles print without .0, like the web). Non-float args
      // keep the verbatim `String(...)` — valid Swift, byte-identical.
      // `String(x)` over an OPTIONAL: the web's text (`undefined` / the value), never a compile error or a debug
      // description (optional-text.ts).
      if (e.callee.kind === 'identifier' && e.callee.name === 'String' && e.args.length === 1) {
        const arg = e.args[0]!
        const mixed = swiftMixedText(arg, indent)
        if (mixed !== undefined) return mixed
        const spelling = interpolandAbsentSpelling(arg, (x) => inferType(x, _activeInferCtx))
        // The argument is emitted ONCE and every spelling below reuses it: emitting records warnings (an uncaught
        // throwing call), so a second emission named the same call twice.
        const text = emitSwiftExpr(arg, indent)
        // `String(m)` over an enum is its raw value (enum-string.ts); `String(m)` does not compile on a Swift enum.
        const raw = swiftEnumRaw(arg, text)
        if (raw !== undefined) return spelling !== null ? optionalTextCall(raw, spelling) : raw
        if (spelling !== null) return optionalTextCall(text, spelling)
        const argT = inferType(arg, _activeInferCtx)
        if (isFloatTypeIR(argT)) return `pyreonNumberString(${text})`
        if (argT.kind === 'array') return swiftArrayText(argT, asReceiver(arg, text))
        // A struct has no `String(…)` of its own.
        const isStruct = ['typeRef', 'object'].includes(normalizeNumericAlias(argT).kind)

        return `String(${isStruct ? 'describing: ' : ''}${text})`
      }
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Math'
      ) {
        // TOTALITY seam — every ECMAScript `Math` member the hand-maintained
        // sets below do NOT carry is lowered (or named) in `math-lowering.ts`.
        // It returns null for every shape those sets already handle, so this
        // call is behaviour-preserving for anything that compiles today.
        if (e.args.every((a) => a.kind !== 'spread')) {
          const lowered = lowerMathCall({
            target: 'swift',
            member: e.callee.property,
            args: e.args.map((a) => emitSwiftExpr(a, indent)),
            argIsFloat: e.args.map((a) => isFloatTypeIR(inferType(a, _activeInferCtx))),
          })
          if (lowered !== null) {
            if ('warn' in lowered) _emitWarnings.push(lowered.warn)
            else return lowered.code
          }
        }
        // `Math.max(...arr)` / `Math.min(...arr)` — the SPREAD form bypassed
        // the fixed-arity mapping and emitted the raw `Math.max(arr)`
        // ("cannot find 'Math' in scope" — a SILENT fail; the idiom-sweep
        // canary caught it). Lower to the collection max()/min() with the
        // JS empty-array sentinel (`Math.max() === -Infinity`): Int arrays
        // use Int.min/Int.max (no Int infinity — the ergonomic analog,
        // noted in the emitted expression's doc), Double arrays the real
        // ±infinity.
        if (
          (e.callee.property === 'max' || e.callee.property === 'min') &&
          e.args.length === 1 &&
          e.args[0]!.kind === 'spread'
        ) {
          // The web's answer for an EMPTY list is -Infinity / Infinity, which no Int holds, so the result is a
          // Double (`pyreonMax` / `pyreonMin`, which also make a NaN element NaN, as the web does).
          const spreadArg = (e.args[0]! as { kind: 'spread'; argument: ExprIR }).argument
          return `${e.callee.property === 'max' ? 'pyreonMax' : 'pyreonMin'}(${emitSwiftExpr(spreadArg, indent)})`
        }
        const args = e.args.map((a) => emitSwiftExpr(a, indent))
        switch (e.callee.property) {
          // DOUBLE-DOMAIN functions (`.rounded()` is a Double method;
          // floor/ceil/sqrt/pow are Foundation free functions over Double):
          // their args MUST be coerced to Double. Swift has no implicit
          // Int→Double, so `Math.sqrt(n())` on an Int signal emitted the
          // bare `sqrt(n)` → "cannot convert 'Int' to 'Double'". `Double(x)`
          // is identity on a Double, so coercion is safe for any arg type
          // (matches the `SWIFT_MATH_DOUBLE` set below). `abs`/`min`/`max` are
          // GENERIC over SignedNumeric/Comparable — they accept Int directly,
          // and coercing them would wrongly force a Double result (e.g.
          // `Math.abs(intCount)` must stay Int) — so they are NOT coerced.
          //
          // `ceil`/`floor`/`round`/`trunc` are INTEGER-VALUED in JS (page
          // counts, indices). Note the emit does NOT wrap them in `Int(…)` —
          // the Foundation funcs return Double and an `Int(…)` wrap poisoned
          // every downstream mixed expression (see the `floor` comment below);
          // `inferMathCall` still types them Int so an Int-typed binding is
          // coerced at its own site.
          //
          // `Math.round` is NOT `.rounded()`. Swift's default rounding rule is
          // `.toNearestOrAwayFromZero`; JS `Math.round` is `floor(x + 0.5)`,
          // which breaks ties toward POSITIVE infinity. They disagree on every
          // negative half — executed on real toolchains over
          // [-0.5, -1.5, 2.5, -2.5]: JS/Kotlin `0 -1 3 -2`, `.rounded()`
          // `-1 -2 3 -3`. Nor is `(x + 0.5).rounded(.down)`: `0.49999999999999994 + 0.5` rounds to 1.0 first. Both targets
          // call the runtime's `pyreonRound`, which is JS's rule and lets NaN / ±Infinity through (#4258).
          case 'round':
            if (args.length === 1) return `pyreonRound(Double(${args[0]!}))`
            break
          // floor/ceil/trunc return DOUBLE — JS Math.floor returns a
          // NUMBER, and the old `Int(floor(...))` wrap poisoned every
          // downstream mixed expression (`Math.floor(min/step) * step`
          // → 'Int * Double' — 18 errors on the charts engine bundle).
          // Index positions coerce back via the 'index' emit's
          // float-index Int() wrap; Kotlin was always JS-faithful here
          // (java.lang.Math.floor returns double, Int×Double promotes).
          case 'floor':
            if (args.length === 1) return `floor(Double(${args[0]!}))`
            break
          case 'ceil':
            if (args.length === 1) return `ceil(Double(${args[0]!}))`
            break
          case 'trunc':
            if (args.length === 1) return `trunc(Double(${args[0]!}))`
            break
          case 'abs':
            if (args.length === 1) return `abs(${args[0]!})`
            break
          case 'sqrt':
            if (args.length === 1) return `sqrt(Double(${args[0]!}))`
            break
          case 'min':
            if (args.length === 2) return `min(${args[0]!}, ${args[1]!})`
            break
          case 'max':
            if (args.length === 2) return `max(${args[0]!}, ${args[1]!})`
            break
          case 'pow':
            if (args.length === 2) return `pow(Double(${args[0]!}), Double(${args[1]!}))`
            break
        }
        // Additional Double-domain Foundation free functions NOT in the
        // switch above. Without this they fall through to the generic emit
        // as `Math.hypot(...)` etc. — INVALID Swift ("cannot find 'Math' in
        // scope", confirmed via swiftc -typecheck). Map to the Swift free
        // function with each arg coerced to Double (Swift has no implicit
        // Int→Double, so a bare Int arg would mistype; `Double(x)` is
        // identity on a Double, so coercion is safe for any arg type).
        // (`trunc` is NOT here — it's integer-valued, handled by the explicit
        // `Int(trunc(…))` case in the switch above.)
        const SWIFT_MATH_DOUBLE: Record<string, number> = {
          cbrt: 1,
          hypot: 2,
          sin: 1,
          cos: 1,
          tan: 1,
          asin: 1,
          acos: 1,
          atan: 1,
          atan2: 2,
          sinh: 1,
          cosh: 1,
          tanh: 1,
          log: 1,
          log10: 1,
          log2: 1,
          exp: 1,
        }
        const arity = SWIFT_MATH_DOUBLE[e.callee.property]
        if (arity !== undefined && args.length === arity) {
          return `${e.callee.property}(${args.map((a) => `Double(${a})`).join(', ')})`
        }
      }
      // `Array.from(x)` → `Array(x)` (shallow copy). `Array.from(x, fn)` →
      // `x.map(fn)` (reuses the `.map` emit). `Array.isArray(x)` → `true` (a
      // typed source IS statically an array). The generic emit would produce
      // `Array.from(...)` / `Array.isArray(...)` → INVALID Swift (`type
      // 'Array<Element>' has no member 'from'` / "generic parameter 'Element'
      // could not be inferred", confirmed via swiftc -typecheck).
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Array'
      ) {
        if (e.callee.property === 'isArray') return 'true'
        if (e.callee.property === 'from') {
          // `Array.from({ length: n }, (_, i) => body)` → `(0..<n).map { i in body }`.
          const range = objectLengthRangeForm(e)
          if (range !== null) {
            // Seed the INDEX param as Int for the body emit — without it,
            // every type-dependent lowering inside the body sees the param
            // as unknown; the load-bearing case is the object-literal
            // struct synthesis (`{ id: i, label: … }` bailed to a labelled
            // TUPLE, whose key paths break `ForEach(id: \\.id)` — the 10k
            // list-row shape). Save/restore mirrors the element-callback
            // seeding idiom.
            const had = _exprInferCtx.locals.has(range.indexParam)
            const prev = _exprInferCtx.locals.get(range.indexParam)
            _exprInferCtx.locals.set(range.indexParam, { kind: 'number' })
            try {
              return `(0..<${emitSwiftExpr(range.lenExpr, indent)}).map({ ${swiftIdent(range.indexParam)}${swiftCaseClause(range.result, [range.body])} in ${emitSwiftAgainst(range.result, range.body, indent)} })`
            } finally {
              if (had) _exprInferCtx.locals.set(range.indexParam, prev!)
              else _exprInferCtx.locals.delete(range.indexParam)
            }
          }
          const mapForm = arrayFromMapRewrite(e)
          if (mapForm !== null) return emitSwiftExpr(mapForm, indent)
          if (e.args.length === 1 && e.args[0]!.kind !== 'object') {
            // A string iterates by CODE POINT on the web; `Array(str)` gave Characters (grapheme clusters).
            if (unwrapOptionalType(inferType(e.args[0]!, _activeInferCtx)).kind === 'string') {
              return `pyreonCodePoints(${emitSwiftExpr(e.args[0]!, indent)})`
            }

            return `Array(${emitSwiftExpr(e.args[0]!, indent)})`
          }
          // Any OTHER `Array.from({ length: n }, …)` shape — the 1-arg form (no
          // map fn), a block-body callback, or one that references the
          // (always-`undefined`) element param — is not lowered: name it loudly
          // (the raw emit below then fails at the site) rather than drop it.
          _emitWarnings.push(
            '`Array.from({ length: n })` without an `(_, index) => expr` map callback is not supported on native — this call keeps the raw `Array.from(` emit (a swiftc error at the site). Use `Array.from({ length: n }, (_, i) => …)`, `Array(0..<n).map { … }`, or a numeric loop.',
          )
        }
      }
      // `Number.isInteger(x)` — no `Number` namespace exists natively (raw
      // emit was a SILENT fail). By the arg's INFERRED type: Int → `true`
      // (statically integral); Double → the remainder check; unknown →
      // NAMED warning + raw emit (loud).
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'Number' &&
        e.callee.property === 'isInteger' &&
        e.args.length === 1
      ) {
        const nt0 = inferType(e.args[0]!, _activeInferCtx)
        const nt =
          nt0.kind === 'typeRef' && (nt0.name === 'Double' || nt0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : nt0
        const argStr = emitSwiftExpr(e.args[0]!, indent)
        if (nt.kind === 'number' && nt.float !== true) return 'true'
        if (nt.kind === 'number') {
          // Parenthesize — a compound arg (`a / b`) would bind the method
          // to its LAST term only.
          return `((${argStr}).truncatingRemainder(dividingBy: 1) == 0)`
        }
        _emitWarnings.push(
          `Number.isInteger(${argStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively. Give the argument a resolvable number type.`,
        )
      }
      // `isNaN(x)` — no global exists natively (a SILENT fail). Int-typed
      // arg → statically `false`; Double → the native `.isNaN`; unknown →
      // NAMED warning + raw emit (loud).
      if (e.callee.kind === 'identifier' && e.callee.name === 'isNaN' && e.args.length === 1) {
        const nT0 = inferType(e.args[0]!, _activeInferCtx)
        const nT =
          nT0.kind === 'typeRef' && (nT0.name === 'Double' || nT0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : nT0
        const parseTest = swiftParseFailureTest(e.args[0]!, indent, 'isNaN')
        if (parseTest !== null) return parseTest
        const nStr = emitSwiftExpr(e.args[0]!, indent)
        if (nT.kind === 'number' && nT.float !== true) {
          warnIntegerNaNTest('isNaN', e.args[0]!, nStr)
          return 'false'
        }
        if (nT.kind === 'number') return `(${nStr}).isNaN`
        _emitWarnings.push(
          `isNaN(${nStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively.`,
        )
      }
      // `isFinite(x)` / `Number.isFinite(x)` (the parser canonicalizes the namespaced spelling). Same shape as
      // `isNaN`: an Int is always finite; a Double asks the native `.isFinite`; an argument whose numeric type is not
      // known keeps the raw call with a NAMED warning.
      if (e.callee.kind === 'identifier' && e.callee.name === 'isFinite' && e.args.length === 1) {
        const fT0 = inferType(e.args[0]!, _activeInferCtx)
        const fT =
          fT0.kind === 'typeRef' && (fT0.name === 'Double' || fT0.name === 'Float')
            ? ({ kind: 'number', float: true } as TypeIR)
            : fT0
        const parseTest = swiftParseFailureTest(e.args[0]!, indent, 'isFinite')
        if (parseTest !== null) return parseTest
        const fStr = emitSwiftExpr(e.args[0]!, indent)
        if (fT.kind === 'number' && fT.float !== true) {
          warnIntegerNaNTest('isFinite', e.args[0]!, fStr)
          return 'true'
        }
        if (fT.kind === 'number') return `(${fStr}).isFinite`
        _emitWarnings.push(
          `isFinite(${fStr}): the argument's numeric type could not be inferred — emitting the raw call, which does not compile natively.`,
        )
      }
      // `crypto.randomUUID()` — the web's RFC 4122 v4 id, lower-case. Foundation's `UUID` is v4 too but prints
      // upper-case, so it is lowered to match the web's spelling (ids are compared and persisted as strings).
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.callee.object.name === 'crypto' &&
        e.callee.property === 'randomUUID' &&
        e.args.length === 0
      ) {
        return 'UUID().uuidString.lowercased()'
      }
      // `Boolean(x)` — JS truthiness coercion as a VALUE. Swift has no
      // `Boolean` initializer ("cannot find 'Boolean' in scope" — the raw
      // emit failed to compile), so lower by the arg's INFERRED type,
      // JS-exact for the scalar shapes: bool → identity; number → `!= 0`
      // (NaN edge: JS Boolean(NaN)=false, Swift NaN != 0 is true — no
      // native NaN analog, same simplification the parseInt `?? 0` makes);
      // string → non-empty; OPTIONAL number/string ALSO check the inner
      // value ((x ?? 0) != 0 — JS Boolean(undefined)=Boolean(0)=false);
      // other optionals → presence (`!= nil`, the same simplification the
      // optional-truthiness condition lowering uses). An arg whose type
      // can't be resolved keeps the raw emit + a NAMED warning (swiftc
      // names the site loudly — never a silent drop).
      if (e.callee.kind === 'identifier' && e.callee.name === 'Boolean' && e.args.length === 1) {
        // The same truthiness as `!!v` and a condition (truthiness.ts); a non-path argument is parenthesized, so a
        // ternary keeps its grouping (`Boolean(c ? a : b)`, #5207).
        const test = truthTest(e.args[0]!, _activeInferCtx)
        if (test !== null) {
          const truth = swiftTruthOf(test, (x) => emitSwiftExpr(x, indent))

          return test.kind === 'boolean' && !test.optional && test.truthy ? truth : `(${truth})`
        }
        const arg = emitSwiftExpr(e.args[0]!, indent)
        _emitWarnings.push(
          `Boolean(${arg}): the argument's type could not be inferred, so the JS-truthiness lowering (!= 0 / !isEmpty / != nil) cannot be chosen — emitting the raw call, which does not compile on Swift. Give the argument a resolvable type (signal<T>, a typed param, a declared struct field).`,
        )

        return `Boolean(${arg})`
      }
      // A member-scope receiver exposes signal reads as stored properties.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        _activeMemberReceiver !== undefined &&
        e.callee.object.name === _activeMemberReceiver &&
        e.args.length === 0 &&
        _signalNames.has(e.callee.property)
      ) {
        return swiftOwnedRead(e.callee.object, memberName(e.callee.property))
      }
      // Service accessor reads (services.ts `accessorReads`). On the web these
      // members are ACCESSORS (`bt.scanning()`, `cb.copied()`, and the hook's
      // own documented example is `{() => copied() ? …}`); on Swift the same
      // members are stored properties, so the web-correct spelling would CALL a
      // Bool ("cannot call value of non-function type 'Bool'") and the parens
      // drop. Same inversion `model()`'s state fields had.
      if (
        e.callee.kind === 'member' &&
        e.callee.object.kind === 'identifier' &&
        e.args.length === 0 &&
        serviceOf(e.callee.object)?.accessorReads?.includes(e.callee.property) ===
          true
      ) {
        return `${swiftIdent(e.callee.object.name)}.${swiftIdent(e.callee.property)}`
      }
      // A service method whose parameters the service declares (services.ts `methodParams`): each argument is built
      // as its parameter's type, a runtime struct from an object literal (#5105).
      if (e.callee.kind === 'member' && e.callee.object.kind === 'identifier') {
        const svc = serviceOf(e.callee.object)
        const receiver = swiftIdent(e.callee.object.name)
        const args =
          svc === undefined
            ? undefined
            : serviceCallArguments(svc, `${e.callee.object.name}.${e.callee.property}`, e.callee.property, e.args, {
                target: 'swift',
                against: (t, v) => emitSwiftAgainst(t, v, indent),
                closureHead: (ps) => (ps.length === 0 ? '{' : `{ ${ps.map(swiftIdent).join(', ')} in`),
                typeOf: (v) => inferType(v, _activeInferCtx),
                outerFunction,
              })
        if (args !== undefined) return `${receiver}.${swiftIdent(e.callee.property)}(${args.join(', ')})`
      }
      // `parseInt(s)` / `parseFloat(s)` / `Number(s)` → Swift `Int(s) ?? 0`
      // / `Double(s) ?? 0`. JS returns NaN on failure; the `?? 0` default
      // keeps the result a non-optional Int/Double (NaN has no native
      // analog). `Number(x)` coerces to a float-capable number → `Double`.
      // A radix 2nd arg (rare) is ignored.
      if (
        e.callee.kind === 'identifier' &&
        (e.callee.name === 'parseInt' ||
          e.callee.name === 'parseFloat' ||
          e.callee.name === 'Number') &&
        e.args.length >= 1
      ) {
        const arg = emitSwiftExpr(e.args[0]!, indent)
        // A STRING argument goes through the runtime's ECMAScript algorithms (`PyreonNumber.swift`): Foundation's
        // `Int(_:)` / `Double(_:)` demand the whole string in Swift's grammar, so `parseInt("3.5")` was 0 natively
        // and 3 on the web, `parseFloat("12px")` 0 and 12, `Number("")` 0 by accident and `Number(" 7 ")` 0 vs 7.
        // `parseFloat` / `Number` are Doubles, so their failure is the web's NaN; `parseInt` is an Int, which cannot be
        // NaN, so a failed parse is 0 (a NaN TEST on the call checks the parse itself — `swiftParseFailureTest`).
        if (inferType(e.args[0]!, _activeInferCtx).kind === 'string') {
          if (e.callee.name === 'parseInt') {
            const radix = e.args[1]
            return radix === undefined
              ? `(pyreonParseInt(${arg}) ?? 0)`
              : `(pyreonParseInt(${arg}, ${emitSwiftExpr(radix, indent)}) ?? 0)`
          }

          return e.callee.name === 'parseFloat' ? `pyreonParseFloat(${arg})` : `pyreonToNumber(${arg})`
        }
        if (e.callee.name === 'parseInt') {
          // The radix used to be DROPPED: `parseInt(hex, 16)` decoded as base
          // 10 and returned 0 for `'ff'` — a plausible number that flowed on.
          const radix = e.args[1]
          if (radix !== undefined) {
            const r =
              radix.kind === 'literal' && typeof radix.value === 'number'
                ? String(radix.value)
                : emitSwiftExpr(radix, indent)

            return `(Int(${arg}, radix: ${r}) ?? 0)`
          }

          return `(Int(${arg}) ?? 0)`
        }
        // `Number(boolean)` — Swift has NO `Double(Bool)` initializer
        // (`cannot convert value of type 'Bool'`). JS `Number(true) === 1`,
        // `Number(false) === 0`; the integer literals coerce to Double or Int
        // in whatever the consuming computed annotates.
        if (
          e.callee.name === 'Number' &&
          inferType(e.args[0]!, _activeInferCtx).kind === 'boolean'
        ) {
          return `(${arg} ? 1 : 0)`
        }
        // `Number(n)` over a NUMBER is the documented int→double conversion (`int-to-double.ts`): the identity on the
        // web, `Double(n)` natively. The string form's `Double(s) ?? 0` would not even compile over a `Double`
        // argument cleanly (`??` on a non-optional) and has no reason to: a number never fails to convert.
        if (e.callee.name === 'Number') {
          const conv = numberConversion(e.args[0]!, (x) => numericFloatness(x))
          if (conv === 'identity') return arg
          if (conv === 'widen') return `Double(${arg})`
        }

        return `(Double(${arg}) ?? 0)`
      }
      // `count.subscribe(fn)`, `theme.remove()`, … — the rest of the signal OBJECT's API, called on the signal itself,
      // has no native counterpart: natively the name is a plain property holding the value (signal-object-methods.ts).
      if (e.callee.kind === 'member' && e.callee.object.kind === 'identifier' && isStateRef(e.callee.object)) {
        const w = unloweredSignalMethodWarning(e.callee.object.name, e.callee.property, 'swift')
        if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
      }
      // `.update(fn)` lowering — `x.update((list) => EXPR)` lowers to
      // `x = EXPR[list := <read of x>]` by IR-level param substitution,
      // producing the SAME idiomatic emit the hand-written
      // `.set(x().map(...))` form produces. Covers local signals AND
      // store fields (`useApp().store.tasks.update(fn)` — the
      // substituted READ re-enters the store-chain rewrite; the LHS
      // uses the singleton form explicitly, since a bare member chain
      // would emit the un-rewritten `useApp().store.tasks`).
      // Conservative bails (non-arrow callback, parameterless arrow,
      // shadowed param) emit a warning + keep the raw `.update(` emit
      // so swiftc names the site loudly.
      if (e.callee.kind === 'member' && e.callee.property === 'update' && e.args.length === 1) {
        const target = e.callee.object
        if (target.kind === 'identifier' && isStateRef(target)) {
          const value = updatedValue(e.args[0]!, target, inferType(target, _activeInferCtx))
          // Written like `set`: for the type of the signal.
          if (value !== undefined) return emitSwiftExpr({ ...e, callee: { ...e.callee, property: 'set' }, args: [value] }, indent)
          _emitWarnings.push(updateWarning('swift'))
        }
      }
      // Special case: `signal.set(x)` → `signal = x` (Swift @State is a var).
      // Gated to ONE argument — a 2-arg `.set(k, v)` is a Map write (its
      // rewrite runs in the member switch below), never a signal write.
      if (
        e.callee.kind === 'member' &&
        e.callee.property === 'set' &&
        e.args.length === 1 &&
        // DENY-BY-DEFAULT for an identifier receiver: rewrite only when the
        // name is a KNOWN signal/computed declaration. The previous shape was
        // allow-by-default with an exclusion list, which is a silent-hole
        // generator — every binding kind whose `set` is a REAL method has to be
        // remembered, and a forgotten one emits `x = v` against a non-assignable
        // receiver. Three had to be remembered (useUrlState, syncedSignal, and
        // usePermissions, found only because a stub-parity sweep happened to
        // compile `perms.set(...)`). Keying on _signalNames instead means the
        // next one is correct without anyone noticing it exists.
        //
        // Member-expression receivers (`store.field.set(v)`) keep the old
        // behaviour: they are not tracked in _signalNames, and narrowing them
        // here would break working code rather than reveal a hole.
        (e.callee.object.kind !== 'identifier' || isStateRef(e.callee.object))
      ) {
        const target = emitSwiftExpr(e.callee.object, indent)
        // Look up whether the target signal is enum-typed (e.g.
        // `filter.set('active')` where `filter` is declared as
        // `signal<Filter>('all')` with Filter in `_enumNames`). If so,
        // emit the argument with the active-enum context set so a
        // string literal arg rewrites to `.case`. Conservative — non-
        // identifier callees stay as plain emit.
        const outerEnumType = _activeEnumType
        if (e.callee.object.kind === 'identifier') _activeEnumType = _signalEnumTypes.get(e.callee.object.name)
        // The written value is typed by the SIGNAL, not by its own shape: an
        // object literal in `options.set([{ value, label }])` must construct
        // the signal's element type. Typed by shape alone it took the first
        // struct whose fields matched exactly — in a file that also imports
        // @pyreon/charts that was the chart engine's `PolarTick`, assigned to a
        // `[SelectOption]` state (a type error the initializer did not have,
        // because a declaration IS typed by its annotation).
        const targetType = inferType(e.callee.object, _activeInferCtx)
        // The enum ↔ String boundary (enum-string.ts): a String set on an enum signal is looked up by its raw value
        // (`emitSwiftAgainst`), an enum set on a String signal is its raw value.
        const value = e.args[0]
          ? emitSwiftAgainst(targetType.kind === 'unknown' ? undefined : targetType, e.args[0], indent)
          : '0'
        _activeEnumType = outerEnumType

        return `${target} = ${value}`
      }
      // Disambiguate signal/computed read vs function call for zero-
      // arg identifier calls. Both arrive as `call(ident, [])` in the
      // IR — `_functionNames` (Parser-A function decls) distinguishes.
      //
      //   count()      → count       (signal/computed read — Swift @State /
      //                                computed property accessed directly)
      //   addTodo()    → addTodo()   (function call — parens preserved)
      //
      // Pre-G2 this branch unconditionally dropped parens for every
      // zero-arg identifier call — a real bug for function decls, e.g.
      // `Button { clearCompleted }` (closure returning the function
      // reference, never calling it). Unknown identifiers (including
      // dropped-from-parser shapes like `useStorage` returns that the
      // type-mapper doesn't yet handle) keep the pre-G2 bare-emit so
      // the snapshot doesn't expose lurking gaps prematurely.
      if (e.callee.kind === 'identifier' && e.args.length === 0) {
        if (isFunctionInScope(e.callee.name, e.callee) || (isNestedName(e.callee) && keepsUntypedCall(e.callee, typeOfLocal(e.callee.name), _emitWarnings))) {
          // `cb?.()` on an optional callback is Swift's optional call (`cb?()`), like the general call tail.
          return `${swiftModuleCallableRef(e.callee)}${e.optional === true ? '?' : ''}()`
        }
        // A web service accessor is CALLED (`net()`, `state()`, `s()`); natively
        // the container exposes the value as a property (services.ts
        // `callRead`). The bare identifier would fall through to `if net { }` —
        // uncompilable, the container isn't a Bool — so the call lowers to the
        // property read (`net.isOnline`, `state.phase`, `s.insets`).
        const callRead = serviceOf(e.callee)?.callRead
        if (callRead !== undefined) {
          return `${swiftIdent(e.callee.name)}.${callRead}`
        }
        // A read of module state (module-state.ts) goes through the file's singleton.
        if (isModuleStateRead(e.callee)) return `${moduleStateClassName()}.shared.${swiftObservableIdent(e.callee.name)}`

        return swiftIdent(e.callee.name)
      }
      // TS-method translation (Phase 2 follow-up). When the callee is a
      // member expression naming a known TS method that doesn't exist
      // (or differs semantically) in Swift, rewrite to the platform
      // equivalent. Closes the bulk of TodoMVC's typecheck blockers
      // beyond the @AppStorage bridge:
      //
      //   X.trim()    →  X.trimmingCharacters(in: .whitespacesAndNewlines)
      //   X.some(p)   →  X.contains(where: p)
      //   X.every(p)  →  X.allSatisfy(p)
      //   X.find(p)   →  X.first(where: p)
      //   X.includes(v) → X.contains(v)
      //   X.indexOf(v)  → X.firstIndex(of: v)
      //
      // Each rewrite preserves the semantic intent. Methods with the
      // same name AND semantics on both targets (`.filter`, `.map`,
      // `.reduce`) pass through unchanged.
      // What a component calls on its props is the caller's function, also under the name of a method: `props.reverse()`.
      const isProp = propRefName(e.callee, isPropsRef) !== null
      if (e.callee.kind === 'member' && !isProp) {
        const receiver = e.callee.object
        const obj = isPlaceOfResult() ? emitAtStringPosition(() => emitSwiftExpr(receiver, indent)) : emitSwiftExpr(receiver, indent)
        // A method call on an OPTIONAL receiver keeps the chain optional:
        // `m.handles?.filter(…)`. The member-READ emit decides this per link,
        // but every array/string method below hard-coded a plain dot, so the
        // `?.` the source wrote was dropped and swiftc rejected the result
        // ("value of optional type '[H]?' must be unwrapped to refer to member
        // 'filter'") — with no warning from PMTC.
        //
        // Gated on the source's OWN `?.` rather than on inference: Swift
        // auto-propagates after the first link, and adding a `?.` to a
        // chain-unwrapped non-optional field is itself an error (the
        // `find()?.name?.length` regression the member-read comment records).
        // The INDEX form (`${obj}[i]`) is untouched — an optional receiver
        // there needs a different rewrite, left as a named gap.
        const text = swiftReceiverText(e, obj, indent)
        if (text !== undefined) return text
        const objDot = e.callee.optional === true ? '?.' : '.'
        const prop = e.callee.property
        // Arguments JS itself ignores (a `thisArg`, any argument to
        // `toUpperCase()` / `trim()` / `reverse()`) — lower the core arity,
        // named. See method-shapes.ts.
        const recvKind = methodReceiverKind(inferType(e.callee.object, _activeInferCtx))
        const ignored = ignoredTrailingArgs(prop, e.args.length, recvKind)
        if (ignored !== undefined) {
          if (!_emitWarnings.includes(ignored.warning)) _emitWarnings.push(ignored.warning)
          return emitSwiftExpr({ ...e, args: e.args.slice(0, ignored.core) }, indent)
        }
        const argExprs = emitSwiftMemberCallArgs(e, indent)
        const byValue = swiftNumericSearch(e, prop, objDot, obj, argExprs)
        if (byValue !== undefined) return byValue
        const warningsBeforeArms = _emitWarnings.length
        // Map/Set method vocabulary — typed off the receiver's inferred
        // kind (locals seed via seedHandlerLocals). Value-position-only
        // semantics differences (JS .set returns the map, .delete a Bool)
        // are fine in the dominant STATEMENT position; chaining warns via
        // swiftc loudly if used.
        {
          const recvT = inferType(e.callee.object, _activeInferCtx)
          // A write through a field of a local the ownership check could not prove (#5340): stop, never a copy.
          if ((recvT.kind === 'map' || recvT.kind === 'set') && unprovenCollectionCalls.has(e) && COLLECTION_WRITE_METHODS.has(prop)) {
            throw new Error(`[Pyreon] ${collectionWriteError(describeAccess(e.callee.object), recvT.kind === 'map' ? 'Map' : 'Set')}`)
          }
          // An OPTIONAL `Map` / `Set` receiver (`find(1)?.has(k)`, a `Map | undefined` local): the read keeps the
          // web's `undefined` when the receiver is absent (#5340). Without this the receiver was not seen as a
          // collection and `has` / `get` / `size` reached swiftc unmapped, a build failure with no message.
          const optRecvT = e.callee.optional === true || typeIsOptional(recvT) ? unwrapOptionalType(recvT) : undefined
          if (optRecvT !== undefined && (optRecvT.kind === 'map' || optRecvT.kind === 'set')) {
            const arg0 = (): string => (optRecvT.kind === 'map' ? emitSwiftAgainst(optRecvT.key, e.args[0]!, indent) : argExprs[0]!)
            if (optRecvT.kind === 'map' && prop === 'get' && e.args.length === 1) return `${obj}?[${arg0()}]`
            if (optRecvT.kind === 'map' && prop === 'has' && e.args.length === 1) return `(${obj}).map { $0[${arg0()}] != nil }`
            if (optRecvT.kind === 'set' && prop === 'has' && e.args.length === 1) return `${obj}?.contains(${arg0()})`
          }
          if (recvT.kind === 'map') {
            // Key / value args are emitted under the MAP's own key and value
            // types, not whatever expectation the surrounding expression
            // carries. Without this a comparison against an enum-valued map
            // (`m.get('a') === 'done'`) leaked the enum expectation into the
            // KEY and emitted `m[.a]`; the value arg of `.set` gets the value
            // type so a literal lowers to the declared struct / enum.
            // The surrounding enum context is CLEARED first: `withExpectedType` sets
            // it for an enum type but never unsets an outer one.
            const typedArg = (i: number, t: TypeIR): string => {
              const prevEnum = _activeEnumType
              _activeEnumType = undefined
              try {
                return emitSwiftAgainst(t, e.args[i]!, indent)
              } finally {
                _activeEnumType = prevEnum
              }
            }
            const k = (i: number) => typedArg(i, recvT.key)
            const v = (i: number) => typedArg(i, recvT.value)
            if (prop === 'set' && e.args.length === 2) return `${obj}[${k(0)}] = ${v(1)}`
            if (prop === 'get' && e.args.length === 1) return `${obj}[${k(0)}]`
            if (prop === 'has' && e.args.length === 1) return `(${obj}[${k(0)}] != nil)`
            if (prop === 'delete' && e.args.length === 1)
              return `${obj}${objDot}removeValue(forKey: ${k(0)})`
            if (prop === 'clear' && e.args.length === 0) return `${obj}${objDot}removeAll()`
            // The keys / values as an array, in insertion order (`PyreonMap` keeps it).
            if (prop === 'keys' && e.args.length === 0) return `${obj}${objDot}keys`
            if (prop === 'values' && e.args.length === 0) return `${obj}${objDot}values`
          }
          if (recvT.kind === 'set') {
            if (prop === 'add' && e.args.length === 1)
              return `${obj}${objDot}insert(${argExprs[0]!})`
            if (prop === 'has' && e.args.length === 1)
              return `${obj}${objDot}contains(${argExprs[0]!})`
            if (prop === 'delete' && e.args.length === 1)
              return `${obj}${objDot}remove(${argExprs[0]!})`
            if (prop === 'clear' && e.args.length === 0) return `${obj}${objDot}removeAll()`
          }
          // `d.toJSON()` / `d.valueOf()` — natively a date IS its epoch milliseconds (date-lowering.ts). No JavaScript
          // number has a `toJSON`, so on a number receiver it is a date's: the ISO string `d.toISOString()` lowers to. An
          // UNKNOWN receiver is a date too: a signal seeded with `new Date(…)` infers no type here, and a plugin binding
          // whose runtime defines `toJSON` (a flow) was lowered above. `valueOf()` is the receiver itself for every
          // value — a date's milliseconds, a number, a string — so it needs no type.
          if (e.args.length === 0 && e.callee.optional !== true) {
            if (prop === 'toJSON' && (recvT.kind === 'number' || (recvT.kind === 'unknown' && !rootedAtExtDecl(e.callee.object, _activeInferCtx)))) {
              return emitSwiftExpr({ kind: 'call', callee: madeIdentifier('pyreonDateISO'), args: [e.callee.object] }, indent)
            }
            if (prop === 'valueOf') return `(${obj})`
          }
        }
        // An in-place method on a place (`xs.reverse()`, `o.items.push(v)`) changes that place, as on the web, and
        // gives the web's result (in-place-methods.ts).
        {
          const inPlace = emitSwiftInPlace({ e, prop, obj, argExprs, recvKind, indent })
          if (inPlace !== undefined) return inPlace
        }
        switch (prop) {
          case 'toString':
            // JS `x.toString()` on a NUMBER → Swift `String(x)` (Int has no
            // `toString` member — a SILENT fail). Kotlin's `toString()` is
            // native on every type — no Kotlin change. Non-number
            // receivers keep the generic emit (loud if unsupported).
            if (e.args.length === 0) {
              const tsT = inferType(e.callee.object, _activeInferCtx)
              // A fractional number prints as JavaScript prints it, as `String(x)` does: `String(2.0)` is "2.0" (#5199).
              if (isFloatTypeIR(tsT)) return `pyreonNumberString(${obj})`
              if (tsT.kind === 'number') return `String(${obj})`
              // A string's `toString()` is the string itself.
              if (tsT.kind === 'string') return obj
              if (tsT.kind === 'array' && objDot === '.') return swiftArrayText(tsT, obj)
            }
            // `n.toString(radix)` on an INTEGER — Swift's `String(_:radix:)`
            // spells digits past 9 in lowercase, as JS does. A fractional
            // receiver (JS prints a radix FRACTION) has no equivalent and is
            // named by the shape warning below.
            if (e.args.length === 1) {
              const tsT = inferType(e.callee.object, _activeInferCtx)
              if (tsT.kind === 'number' && tsT.float !== true && objDot === '.') {
                const r = isFloatTypeIR(inferType(e.args[0]!, _activeInferCtx))
                  ? `Int(${argExprs[0]!})`
                  : argExprs[0]!

                return `String(${obj}, radix: ${r})`
              }
            }
            break
          // JS `trimStart()` / `trimEnd()` — Swift has only the both-ends
          // `trimmingCharacters`. `Character.isWhitespace` covers the JS
          // WhiteSpace + LineTerminator set. (Kotlin's are native.)
          case 'trimStart':
            if (e.args.length === 0 && objDot === '.')
              return `String(${obj}.drop(while: { $0.isWhitespace }))`
            break
          case 'trimEnd':
            if (e.args.length === 0 && objDot === '.') {
              return `String(${obj}.reversed().drop(while: { $0.isWhitespace }).reversed())`
            }
            break
          case 'trim':
            if (e.args.length === 0) {
              return `${obj}${objDot}trimmingCharacters(in: .whitespacesAndNewlines)`
            }
            break
          case 'some': {
            // 2-param INDEX callback `.some((el, idx) => …)` → the index-aware
            // form. `enumerated()` yields (offset, element) index-FIRST, so bind
            // `(idx, el)` SWAPPED from JS's `(el, idx)` — mirrors the map/forEach
            // handling + the shared `indexedArrayCallback` gate (#1934). Checked
            // BEFORE the 1-arg branch: a 2-PARAM arrow is still ONE argument, so
            // `e.args.length === 1` is true — the gate discriminates on params.
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = swiftIdent(cb.params[0]!)
              const idx = swiftIdent(cb.params[1]!)
              return `${obj}${objDot}enumerated().contains(where: ${emitSwiftIndexedClosure(cb, idx, el, indent, e.callee.object)})`
            }
            if (e.args.length === 1) {
              return `${obj}${objDot}contains(where: ${argExprs[0]!})`
            }
            break
          }
          case 'every': {
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = swiftIdent(cb.params[0]!)
              const idx = swiftIdent(cb.params[1]!)
              return `${obj}${objDot}enumerated().allSatisfy(${emitSwiftIndexedClosure(cb, idx, el, indent, e.callee.object)})`
            }
            if (e.args.length === 1) {
              return `${obj}${objDot}allSatisfy(${argExprs[0]!})`
            }
            break
          }
          case 'filter': {
            // 1-arg `.filter(pred)` passes through unchanged (Swift `.filter`
            // matches JS); the 2-param INDEX form needs `enumerated().filter{…}`
            // which yields (offset, element) tuples, so `.map({ $0.element })`
            // recovers `[Element]` to match JS's `.filter` result.
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = swiftIdent(cb.params[0]!)
              const idx = swiftIdent(cb.params[1]!)
              return `${obj}${objDot}enumerated().filter(${emitSwiftIndexedClosure(cb, idx, el, indent, e.callee.object)}).map({ $0.element })`
            }
            if (e.args.length === 1) return `${obj}${objDot}filter(${argExprs[0]!})`
            break
          }
          case 'map':
          case 'forEach': {
            // JS `.map((el, idx) => …)` / `.forEach((el, idx) => …)` pass
            // (element, index); Swift's `.map`/`.forEach` closure takes ONLY
            // the element (`{ x in … }`), so a 2-param callback fails
            // ("expects 1 argument, but 2 were used"). The index-aware form is
            // `enumerated().map { (idx, el) in … }` — `enumerated()` yields
            // (offset, element) tuples (index-FIRST), so bind `(idx, el)`,
            // SWAPPED from the JS `(el, idx)` order, keeping the body's names
            // valid. 1-param callbacks fall through to the generic emit (which
            // already works).
            const cb = indexedArrayCallback(e.args)
            if (cb) {
              const el = swiftIdent(cb.params[0]!)
              const idx = swiftIdent(cb.params[1]!)
              return `${obj}${objDot}enumerated().${prop}(${emitSwiftIndexedClosure(cb, idx, el, indent, e.callee.object)})`
            }
            break
          }
          case 'find':
            if (e.args.length === 1) {
              return `${obj}${objDot}first(where: ${argExprs[0]!})`
            }
            break
          case 'findLast':
            // JS `arr.findLast(pred)` → Swift `last(where:)` (Swift has no
            // `.findLast`). Both return Optional (`T?`) — the inference side
            // mirrors `.find` (`T | undefined`). Kotlin's `findLast` matches
            // JS as-is, so no Kotlin mapping.
            if (e.args.length === 1) {
              return `${obj}${objDot}last(where: ${argExprs[0]!})`
            }
            break
          case 'includes':
            if (e.args.length === 1) {
              return `${obj}${objDot}contains(${argExprs[0]!})`
            }
            if (e.args.length === 2) {
              const lowered = swiftPositionedSearch('includes', recvKind, e, argExprs)
              if (lowered !== null) return lowered
            }
            break
          // `arr.push(x)` is Swift's `append`. Unmapped, it emitted a verbatim
          // `.push`, which does not exist on Array — the accumulate-into-a-local
          // shape (`const out: T[] = []` then push in a loop) is how most
          // non-trivial pure logic is written, so this blocked it outright.
          case 'push':
            warnPushFit(e.callee.object, e.args, _exprInferCtx)
            if (e.args.length === 1) {
              return `${obj}${objDot}append(${argExprs[0]!})`
            }
            // Multi-arg push appends them all, in order.
            if (e.args.length > 1) {
              return `${obj}${objDot}append(contentsOf: [${argExprs.join(', ')}])`
            }
            break
          case 'lastIndexOf':
            // JS `.lastIndexOf(x)` → Swift `lastIndex(of:) ?? -1` (ARRAY form —
            // the mirror of indexOf's array branch). The raw emit was a
            // SILENT fail ("no dynamic member 'lastIndexOf'"). String
            // receivers keep the generic emit + a named warning below.
            if (e.args.length === 1) {
              const liT = inferType(e.callee.object, _activeInferCtx)
              if (liT.kind === 'array') {
                return `(${obj}${objDot}lastIndex(of: ${argExprs[0]!}) ?? -1)`
              }
              _emitWarnings.push(
                `.lastIndexOf on a non-array receiver has no Swift lowering yet — emitting the raw call, which fails to compile. Use a supported shape or compute the index differently.`,
              )
            }
            break
          case 'indexOf': {
            // JS `.indexOf(x)` returns an Int index, or -1 when not found.
            // ARRAY: Swift `firstIndex(of:)` returns `Int?` — wrap `?? -1` to
            // match the JS sentinel AND the inferred `Int` annotation (the
            // bare emit was `Int?`-vs-`Int` mismatch). STRING: `firstIndex`
            // wants a Character + returns `String.Index?` (NOT a JS Int
            // offset), so use `range(of:)` + `distance(from:startIndex,
            // to:lowerBound) ?? -1` (Foundation — in the CLI Swift header).
            // Kotlin's `indexOf` already returns Int (-1) for both → no map.
            if (e.args.length === 1) {
              const idxType = inferType(e.callee.object, _activeInferCtx)
              // A STRING offset counts UTF-16 units (see `pyreonIndexOf`); `range(of:)` + `distance` counted Characters
              // and matched canonically-equivalent text, so `'a👍b'.indexOf('b')` was 2 natively and 3 on the web.
              if (idxType.kind === 'string') {
                return `pyreonIndexOf(${obj}, ${argExprs[0]!})`
              }

              return `(${obj}${objDot}firstIndex(of: ${argExprs[0]!}) ?? -1)`
            }
            if (e.args.length === 2) {
              const lowered = swiftPositionedSearch('indexOf', recvKind, e, argExprs)
              if (lowered !== null) return lowered
            }
            break
          }
          case 'localeCompare':
            // JS `a.localeCompare(b)` orders by the default locale's collation and returns a negative number, 0 or a
            // positive number. Foundation's `localizedCompare` is the same collation against the current locale; its
            // `ComparisonResult` raw value is -1 / 0 / 1, which is what a sort comparator reads. The locale and
            // options arguments are not lowered (the default locale is what the web uses without them).
            if (e.args.length === 1) {
              if (objDot === '?.') return `${obj}.map { $0.localizedCompare(${argExprs[0]!}).rawValue }`
              return `${obj}.localizedCompare(${argExprs[0]!}).rawValue`
            }
            _emitWarnings.push(
              `.localeCompare(…) with a locale or options argument has no native lowering — only \`a.localeCompare(b)\` (the default locale) lowers. Emitting the raw call, which fails to compile.`,
            )
            break
          case 'charAt':
            // JS `str.charAt(i)` returns the UTF-16 unit at `i` as a string, or "" out of range. Indexing
            // `Array(str)` counted Characters (disagreeing with `.length`) and trapped out of range.
            if (e.args.length === 1) {
              const i = isFloatTypeIR(inferType(e.args[0]!, _activeInferCtx))
                ? `pyreonSliceIndex(${argExprs[0]!})`
                : argExprs[0]!
              if (objDot === '?.') return `${obj}.map { pyreonCharAt($0, ${i}) }`
              return `pyreonCharAt(${obj}, ${i})`
            }
            break
          case 'charCodeAt':
            // JS `s.charCodeAt(i)` → the UTF-16 code unit as Double
            // (matching the JS number). `Array(s.utf16)` gives O(1)
            // integer indexing; out-of-range crashes (JS returns NaN) —
            // bounds are the caller's concern, same v1 rule as `charAt`.
            if (e.args.length === 1)
              return `Double(Array(${obj}${objDot}utf16)[Int(${argExprs[0]!})])`
            break
          case 'startsWith':
            // JS String.startsWith → Swift `hasPrefix` (Kotlin's
            // startsWith is valid as-is, no mapping there).
            if (e.args.length === 1) return `${obj}${objDot}hasPrefix(${argExprs[0]!})`
            if (e.args.length === 2) {
              const lowered = swiftPositionedSearch('startsWith', recvKind, e, argExprs)
              if (lowered !== null) return lowered
            }
            break
          case 'endsWith':
            if (e.args.length === 1) return `${obj}${objDot}hasSuffix(${argExprs[0]!})`
            if (e.args.length === 2) {
              const lowered = swiftPositionedSearch('endsWith', recvKind, e, argExprs)
              if (lowered !== null) return lowered
            }
            break
          case 'join':
            // JS `arr.join(sep?)` → Swift `[String].joined(separator:)`.
            // JS's default separator is "," — emit it explicitly when
            // omitted. (Requires the array element to be String, as Swift
            // `joined` does — map non-string arrays to strings first.)
            if (e.args.length <= 1) {
              const sep = e.args.length === 1 ? argExprs[0]! : '","'
              // Swift `joined(separator:)` exists ONLY on [String] — JS join
              // stringifies elements, so a non-String element array maps
              // through `String.init` first (the emit's own long-documented
              // gap: it compiled clean in tests with String arrays and
              // failed SILENT on [Int] — caught by the idiom-sweep canary).
              const jt = methodReceiverType(e.callee, _activeInferCtx)
              // Each element as the web's `String(x)` gives it: an absent one as "" (`[undefined, 'x'].join('-')` is
              // "-x"), a Double as JavaScript prints it (`String(2.0)` is "2.0" in Swift, #5199), a nested array as its
              // elements joined by ",". After `?.` the whole chain runs on the list that is there.
              if (jt.kind === 'array' && (normalizeNumericAlias(jt.element).kind !== 'string' || absentSpelling(jt.element) !== null)) {
                return swiftArrayText(jt, `${obj}${objDot === '?.' ? '?' : ''}`, sep)
              }

              return `${obj}${objDot}joined(separator: ${sep})`
            }
            break
          case 'split':
            // JS `str.split(sep)` → Swift `components(separatedBy:)`
            // (Foundation; multi-char separator, returns [String], faithful
            // to JS string-separator split). Kotlin's `split` matches JS
            // as-is, so it needs no mapping there.
            // A STRING separator goes through `pyreonSplit`: `components(separatedBy: "")` returned the whole string
            // as one element, where the web splits into UTF-16 code units.
            if (
              recvKind === 'string' &&
              objDot === '.' &&
              (e.args.length === 1 || e.args.length === 2) &&
              inferType(e.args[0]!, _activeInferCtx).kind === 'string'
            ) {
              return `pyreonSplit(${obj}, ${argExprs.join(', ')})`
            }
            if (e.args.length === 1)
              return `${obj}${objDot}components(separatedBy: ${argExprs[0]!})`
            if (e.args.length === 2) {
              const lowered = swiftPositionedSearch('split', recvKind, e, argExprs)
              if (lowered !== null) return lowered
            }
            break
          case 'substring': {
            // JS `str.substring(start, end?)` — Swift String has NO
            // `.substring`. Lower like the String branch of `.slice` (clamp
            // via dropFirst/prefix; rewrap to String). Faithful for the
            // common forward, non-negative case — JS substring's arg-SWAP
            // (start>end) and negative→0 quirks are not modeled; a unary-
            // minus arg falls through to the generic emit. Kotlin's
            // `String.substring(start, end?)` matches JS, so no Kotlin map.
            // The platform idiom is exact only for non-negative integer LITERALS in order: `dropFirst(-1)` traps,
            // and JS clamps a negative bound to 0 and swaps `start > end`. Anything else (a variable bound, whose
            // sign and order are unknown) goes through the runtime's `pyreonSubstring`, which does what JS does.
            //
            // ALWAYS the runtime: a String bound is a UTF-16 offset, and the platform idiom (`dropFirst`/`prefix`)
            // counts Characters, so even an in-order literal (`'a👍b'.substring(0, 3)`) cut at a different place.
            if (e.args.length === 1 || e.args.length === 2) {
              const bounds = e.args.map((a, i) => {
                const t = inferType(a, _activeInferCtx)
                return t.kind === 'number' && t.float === true ? `pyreonSliceIndex(${argExprs[i]!})` : argExprs[i]!
              })
              if (objDot === '?.') return `${obj}.map { pyreonSubstring($0, ${bounds.join(', ')}) }`
              return `pyreonSubstring(${[obj, ...bounds].join(', ')})`
            }
            break
          }
          case 'padStart':
          case 'padEnd': {
            // JS `str.padStart(len, pad?)` / `padEnd` — Swift has no native.
            // Build the pad run manually: repeat the pad to fill the gap
            // `max(0, len - str.count)`, then prepend (start) / append (end).
            // ONLY the common cases map exactly: pad OMITTED → " " (JS
            // default), or a SINGLE-char string literal (`"0"`). A multi-char
            // pad would over-pad (Swift `String(repeating:count:)` repeats
            // the WHOLE string, JS truncates to fit) and a dynamic pad can't
            // be length-checked — both fall through to the generic emit.
            const padArg = e.args[1]
            const okPad =
              e.args.length === 1 ||
              (padArg !== undefined &&
                padArg.kind === 'literal' &&
                typeof padArg.value === 'string' &&
                padArg.value.length === 1)
            if (e.args.length >= 1 && okPad) {
              const len = argExprs[0]!
              const pad = e.args.length >= 2 ? argExprs[1]! : '" "'
              // The target length is in UTF-16 units, like `.length`.
              const fill = `String(repeating: ${pad}, count: max(0, (${len}) - ${obj}${objDot}utf16.count))`

              return prop === 'padStart' ? `(${fill} + ${obj})` : `(${obj} + ${fill})`
            }
            break
          }
          case 'repeat':
            // JS `str.repeat(n)` → Swift `String(repeating:count:)`.
            // Kotlin's `String.repeat(n)` matches JS as-is.
            if (e.args.length === 1) return `String(repeating: ${obj}, count: ${argExprs[0]!})`
            break
          case 'concat':
            // JS `arr.concat(other)` → Swift `arr + other` (immutable
            // concat). Parenthesised so a following `.method()` / operator
            // binds to the whole concatenation, not just `other`.
            if (e.args.length === 1) return `(${obj} + ${argExprs[0]!})`
            break
          case 'fill': {
            // JS `arr.fill(v)` → Swift `Array(repeating: v, count: <n>)`
            // (immutable, render-safe; Swift has no `.fill`). The canonical
            // shape is `Array(n).fill(v)` (create-and-fill) → count is the
            // `Array(n)` arg; a generic `arr.fill(v)` on an existing array
            // fills `arr.count` slots. (A range-limited `fill(v, start, end)`
            // is rare → falls through to the generic emit.)
            if (e.args.length === 1) {
              const objExpr = e.callee.object
              if (
                objExpr.kind === 'call' &&
                objExpr.callee.kind === 'identifier' &&
                objExpr.callee.name === 'Array' &&
                objExpr.args.length === 1
              ) {
                const count = emitSwiftExpr(objExpr.args[0]!, indent)
                return `Array(repeating: ${argExprs[0]!}, count: ${count})`
              }

              return `Array(repeating: ${argExprs[0]!}, count: ${obj}${objDot}count)`
            }
            break
          }
          case 'at': {
            // JS `arr.at(i)` → Optional element, with NEGATIVE indices
            // counting from the end (`arr.at(-1)` = last). Swift has no `.at`;
            // resolve the index (count + i when negative) and bounds-check
            // via `indices.contains` → `nil` when out of range (matching JS's
            // `undefined`). Inferred as `T?` (see infer-type). `obj` + the
            // index expr are pure (signal reads / literals), so repeating
            // them is safe.
            if (e.args.length === 1) {
              // ARRAY receivers only — Swift String indices aren't Int, so
              // the same lowering on a string emitted uncompilable garbage
              // (a SILENT fail). String `.at` warns NAMED.
              const atT = inferType(e.callee.object, _activeInferCtx)
              if (atT.kind === 'string') {
                _emitWarnings.push(
                  `${obj}${objDot}at(...): String.at has no Swift lowering yet (String indices are not integers) — emitting the raw call, which fails to compile. Use string slicing or restructure.`,
                )
                break
              }
              const i = argExprs[0]!
              const resolved = `(${i} < 0 ? ${obj}${objDot}count + (${i}) : (${i}))`

              return `(${obj}${objDot}indices.contains(${resolved}) ? ${obj}[${resolved}] : nil)`
            }
            break
          }
          case 'slice': {
            // JS `arr.slice(start, end?)` / `str.slice(start, end?)`. Swift
            // arrays AND Strings have NO `.slice` method, so the bare emit
            // fails ("[T] has no member 'slice'"). Lower to dropFirst/prefix,
            // which CLAMP (like JS) instead of crashing on out-of-range:
            //   slice(s, e) → dropFirst(s).prefix(max(0, e - s))
            //   slice(s)    → dropFirst(s)
            //   slice()     → a copy
            // Array<T> rewraps via `Array(...)`, String via `String(...)`
            // (dropFirst/prefix yield ArraySlice / Substring). Negative
            // indices (a rare JS shape) are NOT lowered — a unary-minus arg
            // falls through to the generic emit.
            const sliceObjTypeRaw = inferType(e.callee.object, _activeInferCtx)
            // Unwrap an optional receiver (`T | undefined`, e.g. from
            // `.find()`/`.findLast()`) to its inner type for the wrap decision —
            // a `xs.find(...)?.slice(...)` receiver is still a string/array.
            const sliceObjType =
              sliceObjTypeRaw.kind === 'union'
                ? (sliceObjTypeRaw.branches.find((b) => b.kind !== 'undefined') ?? sliceObjTypeRaw)
                : sliceObjTypeRaw
            const wrap =
              sliceObjType.kind === 'string'
                ? 'String'
                : sliceObjType.kind === 'array'
                  ? 'Array'
                  : null
            const noNegative = e.args.every((a) => a.kind !== 'unary')
            if (wrap !== null) {
              // For an OPTIONAL-chained receiver (`f?.slice(...)`), apply the
              // slice INSIDE Swift's optional `.map { }` operating on the
              // unwrapped `$0`, so the result stays `WRAP?` (matches the `?.`
              // chain). Pre-fix `inferType` returned a `union` for the receiver,
              // `wrap` was null, the lowering was skipped, and the raw `.slice`
              // survived → `value of type 'String' has no member 'slice'`.
              const optional = e.callee.optional === true
              const recv = optional ? '$0' : obj
              // A bound whose sign is not known at compile time: JavaScript's semantics, from the runtime. A STRING
              // always goes there: its bounds are UTF-16 offsets, and every literal idiom below (`dropFirst`,
              // `suffix`, …) counts Characters.
              if (wrap === 'String' || !sliceBoundsAreLiteral(e.args)) {
                // A fractional bound (`xs.length / 2`, `Math.floor(n * r)`) is a Swift `Double`, and `pyreonSlice`
                // takes `Int`. JavaScript truncates it (`ToIntegerOrInfinity`: NaN → 0, ±Infinity clamps) — so does
                // `pyreonSliceIndex`; a bare `Int(x)` would TRAP on NaN or an infinity instead.
                const bounds = e.args.map((a, i) => {
                  const t = inferType(a, _activeInferCtx)
                  return t.kind === 'number' && t.float === true ? `pyreonSliceIndex(${argExprs[i]!})` : argExprs[i]!
                })
                // `str.slice()` copies: the runtime needs an explicit start.
                const body = `pyreonSlice(${[recv, ...(bounds.length === 0 ? ['0'] : bounds)].join(', ')})`
                return optional ? `${obj}.map { ${body} }` : body
              }
              // Negative-index idioms (Swift indices count from the front):
              //   slice(-m)    → suffix(m)    (last m)
              //   slice(0, -n) → dropLast(n)  (drop last n)
              const negSlice = classifyNegativeSlice(e.args, (a) => emitSwiftExpr(a, indent))
              if (negSlice) {
                let tail: string
                switch (negSlice.kind) {
                  case 'last':
                    tail = `suffix(${negSlice.n})`
                    break
                  case 'dropLast':
                    tail = `dropLast(${negSlice.n})`
                    break
                  case 'dropFirstLast':
                    tail = `dropFirst(${negSlice.s}).dropLast(${negSlice.n})`
                    break
                  case 'suffixDropLast':
                    tail = `suffix(${negSlice.m}).dropLast(${negSlice.n})`
                    break
                }
                const body = `${wrap}(${recv}.${tail})`
                // NOT `objDot`: this is Swift's `Optional.map`, which unwraps the
                // optional itself — a `?.map` would unwrap FIRST and then hit
                // `Sequence.map`, so `$0` becomes a Character on a `String?`
                // ("value of type 'String.Element' has no member 'dropFirst'").
                return optional ? `${obj}.map { ${body} }` : body
              }
              if (noNegative) {
                let body: string | null = null
                if (e.args.length === 0) body = `${wrap}(${recv})`
                else if (e.args.length === 1) body = `${wrap}(${recv}.dropFirst(${argExprs[0]!}))`
                else if (e.args.length === 2)
                  body = `${wrap}(${recv}.dropFirst(${argExprs[0]!}).prefix(max(0, (${argExprs[1]!}) - (${argExprs[0]!}))))`
                // NOT `objDot`: this is Swift's `Optional.map`, which unwraps the
                // optional itself — a `?.map` would unwrap FIRST and then hit
                // `Sequence.map`, so `$0` becomes a Character on a `String?`
                // ("value of type 'String.Element' has no member 'dropFirst'").
                if (body !== null) return optional ? `${obj}.map { ${body} }` : body
              }
            }
            break
          }
          case 'findIndex':
            // JS `arr.findIndex(pred)` → Swift `firstIndex(where:)`, but JS
            // returns the SENTINEL `-1` (an Int) when not found while Swift
            // returns `Int?` (nil). Wrap in `?? -1` to preserve the JS
            // contract — the result is a plain `Int`, so a downstream
            // `=== -1` / index use compiles. (Kotlin's `indexOfFirst`
            // already returns -1 when not found — faithful as-is.)
            {
              // 2-param INDEX callback `.findIndex((el, idx) => …)`: `firstIndex
              // (where:)` takes only the element, so use `enumerated().first
              // (where:)` (index-FIRST tuples) and read `.offset`, `?? -1` to
              // keep the JS not-found sentinel + a plain `Int` result. Checked
              // BEFORE the 1-arg branch (a 2-param arrow is still one argument).
              const cb = indexedArrayCallback(e.args)
              if (cb) {
                const el = swiftIdent(cb.params[0]!)
                const idx = swiftIdent(cb.params[1]!)
                return `(${obj}${objDot}enumerated().first(where: ${emitSwiftIndexedClosure(cb, idx, el, indent, e.callee.object)})?.offset ?? -1)`
              }
            }
            if (e.args.length === 1)
              return `(${obj}${objDot}firstIndex(where: ${argExprs[0]!}) ?? -1)`
            break
          case 'replaceAll':
            // JS `str.replaceAll(a, b)` → Swift `replacingOccurrences(of:with:)`
            // (both replace EVERY occurrence — faithful, unlike `replace`,
            // which is first-only in JS and handled below). Kotlin's
            // `String.replace(a, b)` is also replace-all.
            if (e.args.length === 2) {
              return `${obj}${objDot}replacingOccurrences(of: ${argExprs[0]!}, with: ${argExprs[1]!})`
            }
            break
          case 'replace':
            // JS `str.replace(a, b)` with a STRING pattern replaces only the
            // FIRST occurrence. Swift has no stdlib one-liner for that, so this
            // is an IIFE (the same shape the single-spread object copy uses)
            // over `replacingOccurrences(of:with:options:range:)` bounded to the
            // first match: a non-nil range replaces INSIDE it, i.e. once; a nil
            // range means the needle is absent, where replace-all is also a
            // no-op. Every operand is bound as a parameter so the receiver and
            // the search string are each evaluated exactly ONCE — the receiver
            // appears twice in the body (as the string and to locate the range).
            //
            // This arm used to be absent on the reasoning that the first-vs-all
            // mismatch made `replace` unmappable. The decision was right and the
            // FALLTHROUGH was not: an unmapped method is emitted verbatim, so
            // `s.replace(a, b)` became a Swift call with no such signature
            // (`missing argument label 'with:'`) — a HARD compile error — while
            // Kotlin compiled the identical-looking line and quietly replaced
            // ALL occurrences. No warning on either. "Deliberately not mapped"
            // only holds if something catches the shape.
            if (e.args.length === 2) {
              return (
                `{ (s: String, f: String, r: String) -> String in ` +
                `s.replacingOccurrences(of: f, with: r, options: [], range: s.range(of: f)) }` +
                `(${obj}, ${argExprs[0]!}, ${argExprs[1]!})`
              )
            }
            break
          case 'flat':
            // JS `arr.flat()` (one level) → Swift `flatMap { $0 }` (Kotlin:
            // `flatten()`). Only the no-arg (depth-1) form maps cleanly; a
            // numeric `flat(depth)` falls through to the generic emit.
            if (e.args.length === 0) return `${obj}${objDot}flatMap { $0 }`
            break
          case 'reverse':
            // JS `arr.reverse()` → Swift `Array(reversed())`. JS reverse
            // mutates in place AND returns the array; the native idiom is the
            // non-mutating `reversed()` (render-safe, matches `rx.reverse`),
            // wrapped in `Array(...)` so the result is a concrete `[T]`.
            if (e.args.length === 0) return `Array(${obj}${objDot}reversed())`
            break
          case 'reduce':
            // JS `arr.reduce(reducer, initial)` → Swift `reduce(initial,
            // reducer)` — Swift takes the initial value FIRST (the
            // opposite of JS). Mirrors the rx.reduce flip. Only the
            // 2-arg (explicit-initial) form maps cleanly — the
            // no-initial form (`arr.reduce(cb)`) needs a seed-from-first
            // shape, so it falls through to the generic emit.
            if (e.args.length === 2) {
              return `${obj}${objDot}reduce(${argExprs[1]!}, ${argExprs[0]!})`
            }
            // Seedless `arr.reduce(fn)` — JS uses arr[0] as the seed and folds
            // over the REST. Swift has no 1-arg reduce (the bare `reduce({…})`
            // binds to `reduce(into:)` → "missing argument for parameter 'into'").
            // Lower to `obj.dropFirst().reduce(obj[0], fn)` — but that names
            // `obj` TWICE, so only when the receiver is RE-READABLE (identifier /
            // signal / store read); a receiver with a real method call
            // (`filter(...)`) would re-run that work → warn + defer instead.
            // (Empty-array parity: `obj[0]` traps on empty like JS's
            // "Reduce of empty array with no initial value" throw.)
            if (
              e.args.length === 1 &&
              e.callee.kind === 'member' &&
              isReReadableExpr(e.callee.object)
            ) {
              return `${obj}${objDot}dropFirst().reduce(${obj}[0], ${argExprs[0]!})`
            }
            if (e.args.length === 1) {
              _emitWarnings.push(
                'seedless `.reduce(fn)` on a non-trivial receiver (a chained method call) is not supported on Swift — the native lowering would re-evaluate the receiver. Provide an initial value (`.reduce(fn, seed)`) or bind the receiver to a `const` first.',
              )
            }
            break
          case 'toFixed': {
            // JS `n.toFixed(d)` → the runtime's `pyreonToFixed` (PyreonNumber.swift), never
            // `String(format: "%.<d>f", n)`: printf breaks an EXACT tie toward the even digit where toFixed rounds
            // half up, so `(2.5).toFixed(0)` printed "2" and `(0.125).toFixed(2)` "0.12" with no warning (the web
            // prints "3" / "0.13"). An Int receiver and an Int count both have an overload.
            if (e.args.length === 0) return `pyreonToFixed(${obj}, 0)`
            if (e.args.length === 1) {
              const d = isFloatTypeIR(inferType(e.args[0]!, _activeInferCtx))
                ? `Int(${argExprs[0]!})`
                : argExprs[0]!

              return `pyreonToFixed(${obj}, ${d})`
            }
            break
          }
          case 'toUpperCase':
            if (e.args.length === 0) return `${obj}${objDot}uppercased()`
            break
          case 'toLowerCase':
            if (e.args.length === 0) return `${obj}${objDot}lowercased()`
            break
          case 'sort': {
            // JS `arr.sort((a,b) => <numeric>)` → Swift
            // `sorted(by: { a, b in (<numeric>) < 0 })`. A JS comparator
            // returns a NUMBER (negative if a should come first); Swift's
            // `areInIncreasingOrder` wants a Bool, so wrap the body in
            // `< 0`. `.sorted` is non-mutating (returns a new array) —
            // the render-safe shape, and the canonical use is sorting a
            // table for display (`[...rows].sort(cmp)`). v1: a 2-param
            // arrow comparator with an expression body; anything else
            // falls through to the generic emit.
            const cmp = e.args[0]
            if (e.args.length === 1 && cmp!.kind === 'arrow' && cmp!.params.length === 2) {
              // A MULTI-STATEMENT comparator can't wrap in the `< 0` Bool
              // conversion (the block-body sentinel made it a SILENT drop —
              // idiom-sweep batch 2). NAMED warning; expression bodies only.
              if (cmp!.stmts !== undefined && cmp!.stmts.length > 0) {
                _emitWarnings.push(
                  `.sort with a multi-statement comparator is not lowered — Swift's sorted(by:) needs a Bool expression; use an expression-body comparator ((a, b) => a - b) or precompute the key.`,
                )
                break
              }
              const ps = cmp!.params.map((p) => swiftIdent(p)).join(', ')
              return `${obj}${objDot}sorted(by: { ${ps} in (${emitSwiftOrder(cmp!, e, indent)}) < 0 })`
            }
            // Every OTHER shape — `sort()` with no comparator above all —
            // used to break out silently into the verbatim re-emit. `sort` is
            // MAPPED, so the unmapped-method guard at the fallthrough cannot
            // see it; the warning has to live in its own case.
            _emitWarnings.push(
              unloweredSortWarning(e.args.length === 0 ? 'no-comparator' : 'shape'),
            )
            break
          }
          case 'toLocaleString':
            // No native locale-number-formatting equivalent (would need
            // a NumberFormatter instance). Degrade to a plain string
            // conversion (valid, but loses thousands grouping) + warn so
            // the loss is visible rather than a silent invalid emit.
            if (e.args.length === 0) {
              _emitWarnings.push(
                '.toLocaleString() reached the emitter unlowered — the built-in `ecmascript-intl` plugin (which lowers it to PyreonNumberFormat) is not active in this compiler. Emitting a plain string conversion (no locale, no grouping).',
              )

              return `String(${obj})`
            }
            break
        }
        // Generic member call — no specific rewrite matched. Reuse the
        // element-scoped `argExprs` (from `emitSwiftMemberCallArgs`) so a
        // 1-param element-callback that falls through to here (`.map` /
        // `.forEach`) emits its closure body with the param bound to the
        // receiver's element type — enabling the Int×Double coercion
        // (`.map(x => x * 1.5)` → `.map({ x in Double(x) * 1.5 })`) that the
        // plain, unscoped `e.args` re-emit below misses. Byte-identical to
        // the generic emit otherwise (same callee emit; scoped args).
        //
        // Optional invocation `props.onDone?.()` / `props.fmt?.(5)` — the
        // callee is a MEMBER (a function-typed field/prop), so it short-
        // circuits here BEFORE the bare-identifier generic tail below. Mirror
        // that tail's optional-call lowering (`f?(args)`) or the `?` is
        // silently dropped and the emit invokes a nil closure at runtime.
        // A JS Array/String method with NO lowering falls through to this
        // verbatim re-emit. Name it — see `unmappedMethodWarning` for why the
        // set is explicit rather than a blanket fallthrough warning (several
        // methods legitimately reach here and compile).
        warnUnmappedMemberMethod(e)
        // A MAPPED method whose arm did not cover this argument shape (and did
        // not already name it) — see method-shapes.ts.
        if (_emitWarnings.length === warningsBeforeArms) {
          const w = uncoveredMethodShapeWarning(prop, e.args.length, recvKind, 'swift')
          if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
        }
        if (e.optional === true)
          return `${emitSwiftExpr(e.callee, indent)}?(${argExprs.join(', ')})`

        return `${emitSwiftExpr(e.callee, indent)}(${argExprs.join(', ')})`
      }
      const callee = emitSwiftExpr(e.callee, indent)
      const params = argumentTypes(e) ?? (e.callee.kind === 'identifier' ? helperParamTypes(e.callee) : undefined)
      if (params !== undefined && e.callee.kind === 'identifier') {
        for (const [i, a] of e.args.entries()) {
          const p = params[i]
          refuseNilIntoUntyped(a, inferType(a, _exprInferCtx), p, `the parameter ${i + 1} of \`${e.callee.name}\``)
          const w = p === undefined ? undefined : argumentFitWarning(e.callee.name, i, p, inferType(a, _exprInferCtx), a)
          if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
        }
      }
      const args = e.args.map((a, i) => swiftTypedArgument(a, params?.[i], indent)).join(', ')
      // Optional call `f?.()` → Swift's optional-call syntax `f?(args)`
      // (short-circuits to nil if the callee is nil). The optional-function
      // field type already parenthesizes `(() -> Void)?`, so `f?()` is valid.
      if (e.optional === true) return `${callee}?(${args})`

      return `${callee}(${args})`
    }
    case 'index': {
      // The subscript of an enum-typed read (`box.tags['k'] === 'plain'`, a map of union values) sits inside a
      // comparison / funnel that set the ENUM context for its literal side; the container and its key are not that
      // enum (`'k'` is a String key, never `.k`). Emit them outside it.
      if (isPlaceOfResult()) return emitAtStringPosition(() => emitSwiftExpr(e, indent))
      // `xs[i]` — Swift arrays share the subscript syntax verbatim. An
      // OPTIONAL read — the source's `xs?.[i]`, or a read it tests for
      // absence (`xs[i] ?? d`, `xs[i] === undefined`; destructure-absence.ts)
      // — is the web's `undefined` out of bounds: the guarded idiom
      // `(xs.indices.contains(i) ? xs[i] : nil)` when receiver and index are
      // RE-READABLE (each is named twice), the runtime's single-evaluation
      // `pyreonAt(xs, i)` otherwise. An OPTIONAL receiver would need flatMap
      // plumbing — named warning, unguarded index. Kotlin's `getOrNull` is
      // single-eval and covers every shape.
      {
        const objT = inferType(e.object, _activeInferCtx)
        if (indexReadsOptionally(e, objT)) {
          const objStr = emitSwiftExpr(e.object, indent)
          const idxT = inferType(e.index, _activeInferCtx)
          const idxRaw = emitSwiftExpr(e.index, indent)
          const floatIndex = isFloatTypeIR(idxT)
          const idxStr = floatIndex ? `Int(${idxRaw})` : idxRaw
          if (!exprHasOptionalLink(e.object) && !typeIsOptional(objT)) {
            // A NUMBER index: `xs[0.5]` / `xs[NaN]` / `xs[Infinity]` are undefined on the web — the runtime's Double
            // overload reads them as nil, where `Int(i)` truncated (or trapped).
            if (floatIndex) return `pyreonAt(${objStr}, ${idxRaw})`
            if (isReReadableExpr(e.object) && isReReadableExpr(e.index)) {
              return `(${objStr}.indices.contains(${idxStr}) ? ${objStr}[${idxStr}] : nil)`
            }
            // Receiver or index named once: the runtime's single-evaluation twin (`PyreonSlice.swift`).
            return `pyreonAt(${objStr}, ${idxStr})`
          }
          _emitWarnings.push(
            `${objStr}?.[${idxStr}]: the safe-index lowering needs a non-optional receiver — emitting the UNGUARDED native index, which TRAPS out-of-bounds instead of returning nil. Bind the receiver to a const first, or guard the bounds explicitly.`,
          )

          return `${objStr}[${idxStr}]`
        }
      }
      // A provably-Double index (Math.floor now returns Double) needs the
      // Int() wrap Swift subscripts demand; unknown/Int stays bare.
      {
        const idxT = inferType(e.index, _activeInferCtx)
        // A map keyed by a union takes the key against that enum: `counts['b-x']` is `counts[.bX]`, never the String.
        const enumKey = swiftEnumMapKey(e.object, e.index, indent)
        if (enumKey !== undefined) return `${emitSwiftExpr(e.object, indent)}[${enumKey}]`
        const idxRaw = emitSwiftExpr(e.index, indent)
        const idxOut = isFloatTypeIR(idxT) ? `Int(${idxRaw})` : (isStringKeyedIndex(e, _activeInferCtx) ? swiftEnumRaw(e.index, idxRaw) : undefined) ?? idxRaw

        return `${emitSwiftExpr(e.object, indent)}[${idxOut}]`
      }
    }
    case 'member': {
      if (isPlaceOfResult()) return emitAtStringPosition(() => emitSwiftExpr(e, indent))
      // Reads rooted at a plugin declaration's binding (`flow.config.zoom`), then reads a plugin recognises by shape.
      const rooted = lowerPluginReceiver(
        e,
        'swift',
        _pluginScope,
        () => swiftEmitContext(0),
        isLocalModuleReceiver,
      )
      if (rooted !== undefined) return rooted
      const shaped = lowerPluginMemberRead(e, 'swift', () => swiftEmitContext(0))
      if (shaped !== undefined) return shaped
      // `Math.PI` is a member READ (the Math CALL mapping never sees it) —
      // emitted verbatim it is "cannot find 'Math' in scope". Swift's
      // constant is `Double.pi`.
      // `Number.NaN` / `Number.POSITIVE_INFINITY` / `Number.EPSILON` / … (number-constants.ts).
      if (e.object.kind === 'identifier' && e.object.name === 'Number' && !_activeInferCtx.locals.has('Number')) {
        const k = lowerNumberStatic(e.property, 'swift')
        if (k !== undefined) return k
      }
      if (e.object.kind === 'identifier' && e.object.name === 'Math' && e.property === 'PI') {
        return 'Double.pi'
      }
      // Every OTHER Math constant (E / LN2 / LN10 / LOG2E / LOG10E / SQRT2 /
      // SQRT1_2) fell through verbatim — "cannot find 'Math' in scope".
      if (e.object.kind === 'identifier' && e.object.name === 'Math') {
        const k = lowerMathConstant(e.property)
        if (k !== null) return k
      }

      // `rec.fields.title` on a string-keyed record → a subscript (see `swiftRecordDotRead`).
      if (e.optional !== true && !RECORD_MAP_MEMBERS.has(e.property)) {
        const mapT = inferType(e.object, _activeInferCtx)
        if (mapT.kind === 'map' && mapT.key.kind === 'string') {
          const empty = recordEmptyValue(mapT.value, 'swift')
          if (empty !== null) return `(${emitSwiftExpr(e.object, indent)}[${swiftStr(e.property)}] ?? ${empty})`
          pushRecordDotWarning(e.property)
        }
      }
      // `m.size` (Map/Set property) → Swift `.count`, typed off the receiver.
      if (e.property === 'size') {
        const rawSzT = inferType(e.object, _activeInferCtx)
        // An optional receiver (`find(1)?.size`) keeps the chain optional: `?.count`, nil where the web reads undefined.
        const optional = e.optional === true || typeIsOptional(rawSzT)
        const szT = optional ? unwrapOptionalType(rawSzT) : rawSzT
        if (szT.kind === 'map' || szT.kind === 'set') {
          return `${emitSwiftExpr(e.object, indent)}${optional ? '?' : ''}.count`
        }
      }
      // Rewrite `<propsParamName>.X` → `X`. The active component's
      // props-param binding is exposed as direct struct properties in
      // Swift (`let title: String`), so the user-source-level
      // `props.title` becomes a bare `title` reference at the
      // SwiftUI View body.
      if (e.object.kind === 'identifier' && isPropsRef(e.object)) return swiftOwnedRead(e.object, memberName(e.property))
      // TS-method translation (property side). `.length` doesn't exist
      // on Swift String / Array — both use `.count` for the size
      // property. Phase 2 follow-up. Closes TodoMVC's
      // `todos.filter(...).length` and `text.length == 0` typecheck
      // blockers.
      // Optional chaining: `?.` when this link is optional OR its object
      // chain already carried one (`a?.b.c` → `a?.b?.c`). Swift accepts the
      // propagated `?.`; Kotlin requires it (see emit-kotlin).
      //
      // BUT a redundant `?.` on a PROVABLY non-optional receiver (`o?.a`
      // where `o` is a concrete struct/number/etc., not a `T | null` union)
      // is a Swift ERROR ("cannot use optional chaining on non-optional
      // value") — TS allows the redundant `?.`, Swift does not. Strip it to
      // `.` when the receiver type is provably non-nullable. Conservative:
      // keep `?.` for union-with-null receivers, `Any`/unknown (can't prove),
      // and propagated-optional chains — so a genuinely-nullable receiver is
      // never wrongly de-optionalized (no null-deref risk).
      // Swift unwraps the earlier link inside a chain. Decide from the field's
      // own optionality, while computed annotations retain the whole chain's type.
      const recvType =
        e.object.kind === 'member' && exprHasOptionalLink(e.object)
          ? inferTypeValue(e.object, _exprInferCtx)
          : inferType(e.object, _exprInferCtx)
      const recvProvablyNonNull =
        recvType.kind !== 'unknown' &&
        recvType.kind !== 'null' &&
        recvType.kind !== 'undefined' &&
        !(
          recvType.kind === 'union' &&
          recvType.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
        )
      // NO chain propagation on Swift (unlike Kotlin, which REQUIRES it):
      // after the first `?.`, Swift auto-propagates — member access inside a
      // chain continues with `.`, and a redundant `?.` on a chain-unwrapped
      // NON-optional field is an ERROR ("cannot use optional chaining on
      // non-optional value of type 'String'" — `find()?.name?.length` was a
      // SILENT fail; the codified `p?.addr?.city` spec was itself broken,
      // masked by an emit-shape-only assertion with no Swift compile
      // proof). Genuinely-optional MID-chain fields still get `?.` via the
      // recvProvablyNonNull arm (their declared union type is visible).
      const dot = e.optional === true && !recvProvablyNonNull ? '?.' : '.'
      // `<error>.message` on a value typed `Error` (a query / mutation `error()`, an `onError` parameter): a Swift
      // `Error` has no `message`, so the read goes through the emitted accessor the catch-binding rewrite uses — the
      // `LocalizedError` description (`PyreonHttpMessageError` carries the server's message there), as the web reads
      // `error.message`. An optional error maps, so `q.error()?.message` stays `String?`.
      if (e.property === 'message' && isErrorObjectType(recvType)) {
        _needsSwiftThrown = true
        const obj = emitSwiftExpr(e.object, indent)
        return recvProvablyNonNull ? `${ERROR_MESSAGE_FN}(${obj})` : `${obj}.map { ${ERROR_MESSAGE_FN}($0) }`
      }
      if (e.property === 'length') {
        // `.utf16.count`, NOT `.count`, for a STRING receiver. Swift's
        // `String.count` counts GRAPHEME CLUSTERS; JS `.length` and Kotlin
        // `.length` both count UTF-16 code units. Executed on all three:
        // `"👍".length` is 2 in JS and Kotlin, `.count` is 1 in Swift and
        // `.utf16.count` is 2. Every string-length comparison in shared
        // source therefore answered differently on iOS — silently, since
        // both spellings compile.
        //
        // The same correction already shipped at ONE call site (the form
        // min/max-length validator, `emitSwiftScalarConstraints`, which
        // carries this exact 👍 rationale); this is the general member emit
        // it was never applied to — a fix that stayed folklore instead of
        // becoming the rule.
        //
        // ARRAY `.length` keeps `.count` (correct there), so the switch is
        // gated on a PROVABLY-string receiver: an `unknown` receiver keeps
        // the old spelling rather than guessing, since `.utf16` does not
        // exist on an array and a wrong guess would break the compile
        // instead of the answer.
        const lenRecv =
          recvType.kind === 'union'
            ? recvType.branches.find((b) => b.kind !== 'null' && b.kind !== 'undefined')
            : recvType
        const suffix = lenRecv?.kind === 'string' ? 'utf16.count' : 'count'
        // RESIDUAL, deliberately SILENT: a receiver nothing can type keeps
        // `.count`, which is right for an array and wrong for a string with
        // any non-BMP character. A warning here was written and MEASURED
        // before being removed: it fires 44 times on the generated chart
        // engine (whose generator refuses any warning at all) and, across the
        // ten native example files, 4 of its 7 hits were arrays where
        // `.count` is already correct. A diagnostic that cannot tell the two
        // apart is not worth its false-positive rate; the answer is more type
        // information, which is what the inference fixes in this change
        // actually deliver. See `.agents/rules/anti-patterns.md`.
        return `${emitSwiftExpr(e.object, indent)}${dot}${suffix}`
      }

      return `${emitSwiftExpr(e.object, indent)}${dot}${swiftIdent(e.property)}`
    }
    case 'binary': {
      // JS `+` where EITHER operand is a string is string CONCATENATION —
      // the non-string operand is coerced to text (`"n=" + 5 === "n=5"`).
      // Swift has NO implicit String↔Int/Double/Bool conversion, so
      // `"n=" + count` (String + Int) is a hard type error. When the `+` is
      // genuinely a concat (one side infers `string`), coerce each CONCRETE
      // non-string operand via `String(...)` — Int/Double/Bool all conform to
      // LosslessStringConvertible, so `String(5)` / `String(true)` are sound.
      // A purely numeric `+` (neither side a string) never enters here and
      // falls through to the Int×Double arithmetic handling below unchanged;
      // a `string + unknown` leaves the unknown operand alone (best-effort).
      // An ENUM operand is a string too (a string-literal union): `m + '!'`, `'mode: ' + m`, `a + b` all concatenate.
      if (isTextPlus(e)) return swiftTextChain(e, indent)
      const bl = emitSwiftExpr(e.left, indent)
      const br = emitSwiftExpr(e.right, indent)
      // JS `/` is ALWAYS float division (`7 / 2 === 3.5`). Swift integer
      // `/` truncates (`7 / 2 == 3`) — even assigned to a Double — so
      // coerce both operands to Double to match JS semantics. `/` is only
      // valid on numbers, so `Double(...)` is always sound here. Other ops
      // (`+ - * %`) match JS for integers and are emitted verbatim.
      if (e.op === '/') {
        // Skip the wrap for a PROVABLY-float operand: `Double(x)` over an
        // already-Double is a no-op that stacks overload-resolution work —
        // a chained interpolation (`r0 + (a - lo) / (hi - lo) * (r1 - r0)`
        // over Double bindings) blew swiftc's expression budget purely on
        // redundant wraps ("unable to type-check in reasonable time").
        // Int and UNKNOWN operands keep the wrap (JS float division).
        const lw = numericFloatness(e.left) === 'double' ? bl : `Double(${bl})`
        const rw = numericFloatness(e.right) === 'double' ? br : `Double(${br})`
        return `${lw} / ${rw}`
      }
      // Exponent (`a ** b`) — Swift has no `**` operator; `pow(_:_:)` is
      // Double-domain (Foundation, re-exported by SwiftUI). Coerce both
      // operands so an Int base/exponent works; the result is Double (which
      // matches JS, where `**` yields a Number).
      if (e.op === '**') {
        return `pow(Double(${bl}), Double(${br}))`
      }
      // Mixed Int×Double — Swift has no implicit Int→Double conversion, so
      // `count() * 0.5` (Int signal × fractional literal) is a type error.
      // Coerce the INT side to Double when EXACTLY one operand is Double.
      // `%` is excluded (Swift Double `%` needs `.truncatingRemainder`, a
      // separate nuance); `+ - *` accept `Double op Double`.
      if (e.op === '+' || e.op === '-' || e.op === '*') {
        const lf = numericFloatness(e.left)
        const rf = numericFloatness(e.right)
        if (lf === 'double' && rf === 'int') return `${bl} ${e.op} Double(${br})`
        if (lf === 'int' && rf === 'double') return `Double(${bl}) ${e.op} ${br}`
      }
      // The web's integer and bitwise results (`integer-arithmetic.ts`): an Int `+ - * %` through the runtime's
      // overflow-safe helpers (Swift's operators trap), every bitwise operator through the 32-bit ones.
      {
        const bit = bitwiseHelper(e.op)
        if (bit !== undefined) return `${bit}(${bl}, ${br})`
        const lf = numericFloatness(e.left)
        const rf = numericFloatness(e.right)
        if (lf === 'int' && rf === 'int') {
          const helper = integerOpHelper(e.op, e.left, e.right)
          if (helper !== undefined) return `${helper}(${bl}, ${br})`
        } else if (e.op === '%' && (lf === 'double' || rf === 'double')) {
          // Swift has no `%` on Double; the web's remainder is `truncatingRemainder` (NaN for a zero divisor).
          return `pyreonRem(${lf === 'int' ? `Double(${bl})` : bl}, ${rf === 'int' ? `Double(${br})` : br})`
        }
      }

      return `${bl} ${e.op} ${br}`
    }
    case 'template': {
      // Template literal → native Swift string interpolation
      // `"<quasi>\(expr)<quasi>…"`. Interpolation (not `+`-concat) coerces
      // any interpoland to String — `"n=\(count)"` works for an Int where
      // `"n=" + count` is a Swift type error. Quasis are COOKED, so they
      // re-escape with the control-char additions (cooked may carry real
      // newlines/tabs that a single-line string literal can't hold raw).
      let s = '"'
      for (let i = 0; i < e.quasis.length; i++) {
        s += escapeSwiftStringSegment(e.quasis[i] ?? '')
        if (i < e.exprs.length) s += `\\(${swiftTemplatePart(e.exprs[i]!, indent)})`
      }

      return s + '"'
    }
    case 'comparison': {
      // `maybe(1) === null` over a helper that always returns a nil: the web's answer comes from which nil it returns.
      // When the kinds match it is `== nil` (true), else `!= nil` (false); the call still runs (nil-only.ts).
      const nilCmp = strictNilComparison(e, (x) => inferType(x, _activeInferCtx))
      if (nilCmp !== undefined) return `(${emitSwiftExpr(nilCmp.value, indent)} ${(e.op === '==') === nilCmp.sameKind ? '==' : '!='} nil)`
      if (comparesAny(e, _activeInferCtx)) return withoutEnumContext(() => `${e.op === '==' ? '' : '!'}pyreonSame(${emitSwiftExpr(e.left, indent)}, ${emitSwiftExpr(e.right, indent)})`)
      // Pyreon `===` / `!==` already coalesced to `==` / `!=` at parse;
      // Swift takes them verbatim.
      //
      // Phase 2 follow-up: enum-aware comparison. When the LHS is a
      // known enum-typed signal read (`filter()` where `filter: Filter`),
      // wrap the RHS emit with `_activeEnumType` so a string literal
      // rewrites to a qualified case (`"active"` → `.active`). Mirrors
      // the existing `.set()` enum-aware emit (search `_activeEnumType`
      // in this file for the structural reference).
      //
      // Detection, in two tiers. Tier 1 is the signal-read shape
      // (`call(callee=identifier, args=[])` whose identifier is in
      // `_signalEnumTypes`) — the canonical `filter()` read. Tier 2 asks
      // the type inferencer, which covers EVERY OTHER enum-typed operand:
      // a function PARAMETER (`p: Position`), a struct FIELD
      // (`node.sourcePosition`), a local, an element of an enum-typed
      // array. Tier 1 alone left those emitting `p == "top"`, which is a
      // hard swiftc error ("cannot convert value of type 'Position' to
      // expected argument type 'String'") — see the anti-patterns entry
      // "a lowering that ships COMPLETE but that no import path can
      // reach": the only in-tree consumer of a union-alias enum declared
      // one and never compared against it, so this had never been run.
      //
      // Either SIDE may be the enum (`p === 'top'` and `'top' === p` are
      // both idiomatic), so the context is taken from whichever operand
      // resolves. Setting it for both emits is safe: the enum-typed
      // operand is by construction not a string literal, so the rewrite
      // can only ever land on the literal side.
      const left = e.left
      let enumType: string | undefined
      if (left.kind === 'call' && left.callee.kind === 'identifier' && left.args.length === 0 && isStateRef(left.callee)) {
        enumType = _signalEnumTypes.get(left.callee.name)
      }
      enumType ??= enumTypeOfExpr(e.left) ?? enumTypeOfExpr(e.right)
      // The operands are compared, never written into the position around the comparison, so they are emitted against
      // THEIR enum (or none), and the surrounding one is put back: in `r['a'] = on === true ? 'plain' : 'list-view'`
      // the condition must neither read the branches' enum nor clear it.
      const outerEnumType = _activeEnumType
      _activeEnumType = enumType
      let leftStr = emitSwiftExpr(e.left, indent)
      let rightStr = emitSwiftExpr(e.right, indent)
      _activeEnumType = outerEnumType
      // An enum against a String that is not a case literal (a variable, a template): compare its raw value — the
      // literal side already became a case above (enum-string.ts).
      if (enumType !== undefined) {
        const isString = (x: ExprIR): boolean =>
          enumTypeOfExpr(x) === undefined && x.kind !== 'literal' && !spellsEnumCase(x, enumType, _activeInferCtx) && inferType(x, _activeInferCtx).kind === 'string'
        if (isString(e.right)) leftStr = swiftEnumRaw(e.left, leftStr) ?? leftStr
        else if (isString(e.left)) rightStr = swiftEnumRaw(e.right, rightStr) ?? rightStr
      }
      // Mixed Int×Double comparison — Swift requires SAME-type operands for
      // `> < >= <= == !=` (JS compares numbers freely). The arithmetic ops
      // already coerce (the `binary` case); comparisons hit the same wall
      // the moment one side is Double — `x * 1.5 > i` inside an indexed
      // filter callback failed "referencing operator function '>' on
      // 'BinaryInteger' requires…". Coerce the INT side when EXACTLY one
      // operand is Double (numericFloatness returns 'other' for
      // non-numbers, so string/enum/bool comparisons are untouched).
      // A numeric LITERAL never needs the wrap — Swift self-types integer
      // literals in a Double context (ExpressibleByIntegerLiteral), so
      // `Double(x) * 1.5 > 2` already compiles; coercing it would churn
      // every existing emit for zero gain. Only NON-literal Int operands
      // (params, signal reads, member chains) get wrapped.
      {
        const lf = numericFloatness(e.left)
        const rf = numericFloatness(e.right)
        if (lf === 'double' && rf === 'int' && e.right.kind !== 'literal') {
          return `${leftStr} ${e.op} Double(${rightStr})`
        }
        if (lf === 'int' && rf === 'double' && e.left.kind !== 'literal') {
          return `Double(${leftStr}) ${e.op} ${rightStr}`
        }
      }

      return `${leftStr} ${e.op} ${rightStr}`
    }
    case 'unary': {
      // `typeof x`: the word for x's static type (typeof-lowering.ts).
      if (e.op === 'typeof') {
        const words = typeofWords(e.argument, normalizeNumericAlias(inferType(e.argument, _activeInferCtx)), enumTypeOfExpr(e.argument) !== undefined)
        if (words === undefined) {
          const w = typeofUnknownWarning(describeAccess(e.argument))
          if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
          return '""'
        }

        return typeofCode(words, emitSwiftExpr(e.argument, indent), typeofOperandHasEffects(e.argument), 'swift')
      }
      // Parser-B: prefix unary. `-x` / `+x` verbatim. JS `!x` is TRUTHINESS
      // negation — on a non-Bool it needs the typed lowering ("type 'Int'
      // cannot be used as a boolean"), and `!!x` (truthiness→Bool) is
      // doubly broken (juxtaposed unary is a Swift parse error). Both were
      // SILENT fails (idiom-sweep batch 2). By the arg's inferred type;
      // unknown args keep the raw emit (loud).
      // `x!` — force-unwrap only an optional; on a non-optional the `!` would itself be a compile error.
      if (e.op === 'non-null') {
        const arg = emitSwiftExpr(e.argument, indent)
        return typeIsOptional(inferType(e.argument, _activeInferCtx)) ? `(${arg})!` : arg
      }
      // `+s` / `-s` on a string is `Number(s)` (and its negation), as on the web; verbatim it did not build.
      if ((e.op === '+' || e.op === '-') && normalizeNumericAlias(inferType(e.argument, _activeInferCtx)).kind === 'string') {
        const n = `pyreonToNumber(${emitSwiftExpr(e.argument, indent)})`
        return e.op === '+' ? n : `(-${n})`
      }
      if (e.op === '!') {
        // JS truthiness of the operand by its type (truthiness.ts): `!''`, `!0`, `!NaN`, `!false` and `!undefined`
        // are all true, an optional included.
        const test = truthTest(e, _activeInferCtx)
        if (test !== null) {
          if (test.kind === 'boolean' && !test.optional) {
            return test.truthy ? emitSwiftExpr(test.subject, indent) : `!${emitSwiftExpr(e.argument, indent)}`
          }

          return `(${swiftTruthOf(test, (x) => emitSwiftExpr(x, indent))})`
        }
      }
      // `~x` is 32-bit on the web; `-x` of an integer never traps (`integer-arithmetic.ts`).
      if (e.op === '~') return `pyreonBitNot(${emitSwiftExpr(e.argument, indent)})`
      if (e.op === '-' && !isNumericConstant(e.argument) && numericFloatness(e.argument) === 'int') {
        return `pyreonNeg(${emitSwiftExpr(e.argument, indent)})`
      }

      return `${e.op}${emitSwiftExpr(e.argument, indent)}`
    }
    case 'logical': {
      const mixed = swiftMixedValue(e, indent)
      if (mixed !== undefined) return mixed
      // Parser-C: short-circuit logical. Swift `&&` / `||` semantics
      // match JS for the value types Pyreon signals carry. `??` is
      // Swift's own nil-coalescing, which binds TIGHTER than comparison,
      // `&&`, `||` and the ternary, where JS's `??` binds looser: the whole is
      // parenthesized, and so is an operand whose own top-level operator is
      // one of those (coalesce-operand.ts).
      if (e.op === '??') {
        const oneOfTexts = swiftEnumOrText(e, indent)
        if (oneOfTexts !== undefined) return oneOfTexts
        // `x ?? null` (the web's undefined → null) over a NON-optional `x` is `Optional(x)`: the same optional type
        // the inference gives the expression, without swiftc's "left side of nil coalescing operator has
        // non-optional type" (`x ?? nil`). An optional `x` keeps the `?? nil`. Kotlin drops it (no nested optional).
        if (e.right.kind === 'literal' && e.right.value === null) {
          const lt = inferType(e.left, _activeInferCtx)
          if (lt.kind !== 'unknown' && !typeIsOptional(lt)) return `Optional(${emitSwiftExpr(e.left, indent)})`
        }
        // A left side that is never absent: the fallback never fires. One that may be a nil makes the type optional still.
        const sure = coalesceNeverFires(e.left, _activeInferCtx, _hiddenNames)
        if (sure !== null) return `${typeIsOptional(inferType(e.right, _activeInferCtx)) ? 'Optional' : ''}(${emitSwiftExpr(sure, indent)})`
        // A DEFAULT for an enum-typed optional is written as the literal the
        // union declares (`params.sourcePosition ?? 'bottom'`), and emitting it
        // raw is a type error on both targets ("binary operator '??' cannot be
        // applied to operands of type 'Position?' and 'String'"). Same rewrite
        // the comparison and return positions take — this is the third and
        // last place a bare literal stands in for a case.
        const enumType = enumTypeOfExpr(e.left)
        const prev = _activeEnumType
        if (enumType !== undefined) _activeEnumType = enumType
        try {
          return `(${swiftCoalesceOperand(swiftAbsentAs(e.left, emitSwiftExpr(e.left, indent)))} ?? ${swiftCoalesceOperand(swiftAbsentAs(e.right, emitSwiftExpr(e.right, indent)))})`
        } finally {
          _activeEnumType = prev
        }
      }
      {
        // `v !== undefined && v.length > 0`: the narrowing ternary it is (optional-narrowing.ts), #5078.
        const narrowing = narrowingLogical(e, _activeInferCtx, _activePropsParamName, false, pushEmitWarning)
        if (narrowing !== null) return emitSwiftExpr(narrowing, indent)
      }
      {
        const value = logicalValue(e, _activeInferCtx)
        if (value !== null) return isAny(value.type) ? swiftAsAny(emitSwiftLogicalValue(value, indent)) : emitSwiftLogicalValue(value, indent)
      }
      warnNonBooleanLogical(e.op, e.left, e.right, (x) => inferType(x, _activeInferCtx))

      return `${emitSwiftExpr(e.left, indent)} ${e.op} ${emitSwiftExpr(e.right, indent)}`
    }
    case 'ternary': {
      const mixed = swiftMixedValue(e, indent)
      if (mixed !== undefined) return mixed
      const oneOfTexts = swiftEnumOrText(e, indent)
      if (oneOfTexts !== undefined) return oneOfTexts
      {
        // `a !== undefined && b !== undefined ? a > b : false`: one nested ternary per test, each narrowing what follows (#5078).
        const nested = narrowingTernary(e, _activeInferCtx, _activePropsParamName)
        if (nested !== null) return emitSwiftExpr(nested, indent)
      }
      // Swift ternary syntax is identical to JS — EXCEPT Swift requires the
      // condition to be a `Bool`. JS treats an OPTIONAL as truthy-when-present
      // (`const t = todos.find(...); t ? a : b`) and `!optional` as truthy-
      // when-absent, both of which Swift rejects as a Bool. `swiftCondition`
      // lowers an optional cond → `<cond> != nil` and a `!optional` cond →
      // `<inner> == nil` (other JS coercions — `0`/`""` falsy — left as-is).
      // Swift idiom: `opt ? opt.prop : else` → `(opt?.prop ?? else)`. Swift
      // does NOT narrow the optional inside a ternary then-branch, so the
      // straight `opt != nil ? opt.prop : else` would still fail ("value of
      // optional type 'T?' must be unwrapped to refer to member 'prop'");
      // optional-chaining + nil-coalescing expresses the same intent cleanly.
      // Kotlin SMART-CASTS the then-branch (`if (opt != null) opt.prop else
      // …` compiles), so this is a Swift-only refinement. `optionalMemberTernary`
      // (infer-type.ts — the ONE bisect point) detects the simplest `opt` cond +
      // `opt.prop` then shape (the find-then-field idiom).
      // TS narrows `x === undefined ? fb : x` (and the `!==` mirror); Swift
      // does not, so the straight emit fails "must be unwrapped". The idiom
      // IS Swift's nil-coalescing — rewrite to `(x ?? fb)` when the branch
      // that survives the check is STRUCTURALLY the checked expression and
      // the checked expression is provably optional (a `??` on a non-optional
      // is its own swiftc complaint, so an unprovable case emits as before).
      const nc = nilCoalesceTernary(e, _exprInferCtx)
      if (nc) {
        return `(${swiftCoalesceOperand(emitSwiftExpr(nc.opt, indent))} ?? ${swiftCoalesceOperand(emitSwiftExpr(nc.fallback, indent))})`
      }
      // A ternary whose surviving branch READS the optional it tested
      // (`books === undefined ? 0 : books.length`, `sel() ? sel().title : …`,
      // `b.tags ? b.tags.length : 0`): Swift has no ternary narrowing, so the
      // narrowed branch runs inside `.map { x in … }` on an unwrapped binding
      // and the other branch is the `??` fallback. See optional-narrowing.ts.
      // `opt ? opt.title : fb` whose member emits VERBATIM keeps the plainer
      // optional-chaining form below; a member that LOWERS (`s.length` →
      // `s.utf16.count`) cannot be chained that way and narrows instead.
      {
        const omtProbe = optionalMemberTernary(e, _exprInferCtx)
        const truthProbe = narrowingFor(e.cond, _exprInferCtx, _activePropsParamName)?.truth ?? null
        const verbatim =
          omtProbe !== null &&
          truthProbe === null &&
          emitSwiftExpr(
            { kind: 'member', object: omtProbe.opt, property: omtProbe.property },
            indent,
          ) === `${emitSwiftExpr(omtProbe.opt, indent)}.${swiftIdent(omtProbe.property)}`
        const narrowed = verbatim ? null : emitSwiftNarrowedTernary(e, indent)
        if (narrowed !== null) return narrowed
      }
      const omt = optionalMemberTernary(e, _exprInferCtx)
      if (omt) {
        return `(${emitSwiftExpr(omt.opt, indent)}?.${swiftIdent(omt.property)} ?? ${swiftCoalesceOperand(emitSwiftExpr(e.otherwise, indent))})`
      }
      const condStr = swiftCondition(e.cond, (x) => emitSwiftExpr(x, indent))
      let thenStr = emitSwiftExpr(e.then, indent)
      let elseStr = emitSwiftExpr(e.otherwise, indent)
      // Mixed Int×Double branches — Swift has no implicit Int→Double, so a
      // NON-literal Int branch (`cond ? n : 2.5`, n: Int) fails against the
      // Double the sibling forces, and the Double-typed annotation can't
      // rescue it. Coerce the Int-typed branch when its sibling is Double
      // (mirrors the binary `+ - *` coercion). Literal Int branches are
      // already Double-compatible, but `Double(1)` is idempotent-safe.
      {
        const tf = numericFloatness(e.then)
        const of = numericFloatness(e.otherwise)
        if (tf === 'double' && of === 'int') elseStr = `Double(${elseStr})`
        else if (tf === 'int' && of === 'double') thenStr = `Double(${thenStr})`
      }
      // An always-absent arm (`on ? maybe(1) : 'x'`, nil-only.ts) beside a value: an optional of the other arm's type.
      {
        const absent = (x: ExprIR): boolean => nilOnlyKind(inferType(x, _activeInferCtx)) !== undefined
        if (absent(e.then) && !absent(e.otherwise)) thenStr = swiftAbsentAs(e.then, thenStr)
        else if (absent(e.otherwise) && !absent(e.then)) elseStr = swiftAbsentAs(e.otherwise, elseStr)
      }

      return `${condStr} ? ${thenStr} : ${elseStr}`
    }
    case 'update': {
      // `x++` / `x--` post-increment/decrement in expression position.
      // Returns the OLD value and mutates the variable (JS semantics).
      //
      // Swift removed `++`/`--` operators in Swift 3 — they're not
      // available even as statements, let alone expressions. The
      // canonical Swift workaround is an IIFE (immediately-invoked
      // closure expression) that captures the old value, mutates the
      // var, then returns the captured value. The closure captures
      // module-scoped vars by reference automatically.
      //
      // Pre-fix shape was `x + 1` / `x - 1` — DOUBLY broken:
      //   1. Returns the NEW value (x+1) instead of the OLD value (x) —
      //      off-by-one. TodoMVC's `id: nextId++` got id=2 on first
      //      call (should be id=1).
      //   2. Drops the side-effect entirely — `nextId` never
      //      incremented. Every new Todo got id=2 forever, causing
      //      duplicate-ID bugs.
      //
      // Fixed shape: IIFE that returns the OLD value AND increments:
      //   { () -> Int in let v = x; x += 1; return v }()
      //
      // The `() -> Int` type annotation is omitted when the result
      // type is inferable from the expression context (which is
      // usually the case in struct-init args). Swift's closure-return
      // inference covers it without annotation.
      const arg = emitSwiftExpr(e.argument, indent)
      const whole = numericFloatness(e.argument) === 'int'
      const step = whole ? `= ${e.op === '++' ? 'pyreonAdd' : 'pyreonSub'}(${arg}, 1)` : e.op === '++' ? '+= 1' : '-= 1'
      // `++x` yields the value AFTER the step (#5287): step first, then read.
      // Parenthesized: in a statement condition (`while { … }() < n {`) a leading brace is parsed as the statement's
      // body, so the bare closure call does not build there.
      if (e.prefix === true) return `({ ${arg} ${step}; return ${arg} }())`

      return `({ let __v = ${arg}; ${arg} ${step}; return __v }())`
    }
    case 'arrow':
      return emitSwiftArrow(e, indent)
    case 'new-collection': {
      // `new Map<K,V>()` → `PyreonMap<K, V>()`; `new Set<T>()` → `PyreonSet<T>()`;
      // `new Set(arr)` → `PyreonSet(arr)` (the ordered twins — see `swiftType`). See the local-let mutability note in
      // the statement emit (collections force `var` — subscript-assign and
      // insert are mutating).
      if (e.collection === 'map') {
        if (e.copyOf !== undefined) {
          const src = emitSwiftExpr(e.copyOf, indent)
          if (unwrapOptionalType(inferType(e.copyOf, _activeInferCtx)).kind !== 'map') {
            _emitWarnings.push(
              `new Map(${src}): only a copy of another Map / Record lowers natively (or a literal \`[[k, v], …]\` array, or \`xs.map((x) => [k, v])\`) — the argument here is not one. Construct the map empty and populate it with \`.set(k, v)\`.`,
            )
          }

          return `${src}`
        }
        if (e.pairsFrom !== undefined) return emitSwiftMapFromPairs(e, e.pairsFrom, indent)
        // Seeded `new Map([[k,v],…])` → `PyreonMap([(k, v), …])`. Never a bare dictionary literal: where nothing
        // pins its type (an unannotated local, a chained read) Swift makes it a `Dictionary`, whose order is a
        // per-process hash (see `swiftMapLiteral`).
        if (e.entries && e.entries.length > 0) {
          const ofAny = e.valueType !== undefined && isAny(e.valueType) ? { kind: 'map' as const, key: e.keyType!, value: e.valueType } : undefined
          const mt = _expectedType?.kind === 'map' ? _expectedType : ofAny
          return swiftMapLiteral(
            e.entries.map(([k, v]) => [
              withExpectedType(mt?.key, () => emitSwiftExpr(k, indent)),
              emitSwiftAgainst(mt?.value, mt ? asFloatLiteral(v, mt.value) : v, indent),
              v,
            ]),
            mt,
          )
        }

        return `PyreonMap<${swiftType(e.keyType!)}, ${swiftType(e.valueType!)}>()`
      }
      if (e.seed !== undefined) {
        const seed = inferType(e.seed, _activeInferCtx)
        if (seed.kind === 'array' && isAny(seed.element)) pushEmitWarning(keyOfSeveralKindsWarning('Set'))

        return `PyreonSet(${emitSwiftAgainst(e.elementType === undefined ? undefined : { kind: 'array', element: e.elementType }, e.seed, indent)})`
      }
      return `PyreonSet<${swiftType(e.elementType!)}>()`
    }
    case 'jsx-element':
      return emitSwiftJsx(e, indent)
    case 'jsx-fragment': {
      const pad = ' '.repeat(indent + 2)
      return `Group {\n${e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}`
    }
    case 'array': {
      // A TYPED-EMPTY array (`[] as T[]` → `elementType` set) emits a typed empty
      // literal so Swift can infer the element type (a bare `[]` is `Any`).
      if (e.elements.length === 0 && e.elementType !== undefined) {
        return `[${swiftType(e.elementType)}]()`
      }
      // Array spread → Swift `+` concat (preserves value-semantics). General
      // form, ANY position / count of spreads: walk the elements, emit each
      // SPREAD's argument bare and group consecutive NON-spread elements into
      // an array literal, then join the parts with ` + `:
      //   [...a, ...b]    → a + b
      //   [...a, 9]       → (a + [9])      (the add-to-list idiom)
      //   [9, ...a]       → ([9] + a)
      //   [...a, 9, ...b] → (a + [9] + b)
      //   [...a]          → a
      // The whole concat is PARENTHESISED when there are ≥2 parts so a method
      // applied directly to the literal binds to the concat result, not just
      // the trailing array (`[...a, 9].length` → `(a + [9]).count`, not the
      // pre-fix `a + [9].count` where `.count` bound to `[9]` → a type error).
      // Pre-fix only a single LEADING spread + literal tail emitted, multi-
      // spread emitted `a + [b]` (wrapping b), and nothing was parenthesised.
      // `[...str]` iterates a string by CODE POINT (`pyreonCodePoints`), not by Swift Character.
      const stringSpreads = new Set(
        e.elements.flatMap((el) =>
          el.kind === 'spread' && inferType(el.argument, _activeInferCtx).kind === 'string' ? [el.argument] : [],
        ),
      )
      // What is added has the type of the list: the one of the place, or of the lists it goes on with.
      const listType = _expectedType ?? inferType(e, _activeInferCtx)
      const ofList = listType.kind === 'array' && listType.element.kind !== 'unknown' ? listType : undefined
      const spreadConcat = buildArraySpreadConcat(
        e.elements,
        (el) => (stringSpreads.has(el) ? `pyreonCodePoints(${emitSwiftExpr(el, indent)})` : emitSwiftAgainst(e.elements.includes(el) ? ofList?.element : ofList, el, indent)),
        (r) => `[${r}]`,
      )
      if (spreadConcat !== null) return spreadConcat
      const elT = _expectedType?.kind === 'array' ? _expectedType.element : (e.elementType ?? elementOfTexts(e.elements, _activeInferCtx))
      // An always-absent element (`[u(1), 'x']`) is an optional of the others' type (nil-only.ts).
      const own = inferType(e, _activeInferCtx)
      const absentAs = own.kind === 'array' && nilOnlyKind(own.element) === undefined && absentSpelling(own.element) !== null

      if (own.kind === 'array' && isAny(elT ?? own.element)) {
        // Several kinds are a list of `Any?`: swiftc wants that written where no type is expected.
        const values = e.elements.map((el) => swiftMixedText(el, indent, 'value') ?? swiftAbsentAs(el, emitSwiftAgainst(elT, el, indent)))

        return elT === undefined || listElementType(elT, swiftType(elT)) === 'Any?' ? `([${values.join(', ')}] as [Any?])` : `[${values.join(', ')}]`
      }

      const list = `[${e.elements.map((el) => (absentAs ? swiftAbsentAs(el, emitSwiftAgainst(elT, el, indent)) : emitSwiftAgainst(elT, el, indent))).join(', ')}]`

      // `.a` alone names no type: the words of a constant (`withItsWords`) that are written where it is read.
      return namedEnum(e.elementType, _enumTyping) === undefined || namedEnum(elT, _enumTyping) === undefined ? list : `${list} as [${swiftType(e.elementType!)}]`
    }
    case 'spread':
      // A bare spread node reaching the expr emitter is a CALL-ARGUMENT
      // spread (`f(...xs)` / `o.h(...xs)`). Every legitimate spread
      // consumer — array-literal concat (`[...a, x]` → `a + [x]`),
      // object partial-update (`{...t, b}` → copy/mutate), and
      // `Math.max(...arr)` / `Math.min(...arr)` — extracts its spread
      // BEFORE emitting, so it never routes through here. A call-arg
      // spread has no faithful native lowering (Swift/Kotlin calls take
      // a fixed argument list, no variadic spread) — degrading to the
      // bare argument silently passed the ARRAY as one scalar arg
      // (`f(xs)`), an uncompilable mis-emit. The emitter is the correct
      // layer to warn: parse can't distinguish a call-arg spread from an
      // array-element spread (both are `SpreadElement`), so the IR only
      // carries the disambiguating context down here.
      _emitWarnings.push(
        "Spread arguments (`f(...args)`) aren't supported in native (PMTC) — a Swift/Kotlin call takes a fixed argument list, not a variadic spread. Pass arguments explicitly, e.g. `f(a, b)`.",
      )

      return emitSwiftExpr(e.argument, indent)
    case 'object': {
      // A literal whose CALL parameter names a struct is emitted as one.
      checkLiteral(e)
      const argExpected = placeType(e)
      if ((_expectedType === undefined || _expectedType.kind === 'unknown') && argExpected !== undefined)
        return withExpectedType(argExpected, () => emitSwiftExpr(e, indent))
      // A MAP-typed expectation (`Record<string, number>`, `Map<K, V>`) wants a
      // DICTIONARY, not a struct. Without this the annotation and the value
      // disagreed — `let M: [String: Int] = __Obj0(a: 1)` — because the type
      // lowered to a dictionary while the literal beside it was still
      // struct-synthesized. A literal with spreads is `swiftMapSpread`'s.
      const mt = _expectedType === undefined ? undefined : unwrapOptionalType(_expectedType)
      if (mt?.kind === 'map' && (!e.spreads || e.spreads.length === 0)) {
        return swiftMapLiteral(
          e.fields.map((f) => [...swiftMapEntry(f.name, f.value, mt, indent), f.value]),
          mt,
        )
      }
      // A literal typed as a service's runtime struct (an annotated binding or return, or one typed from its use as a
      // service argument) is built by the one funnel the service arguments use (#5105).
      const runtimeStruct = runtimeStructNamed(_expectedType)
      if (runtimeStruct !== undefined) {
        return runtimeStructValue(runtimeStruct, e, {
          target: 'swift',
          against: (t, v) => emitSwiftAgainst(t, v, indent),
          closureHead: (ps) => (ps.length === 0 ? '{' : `{ ${ps.map(swiftIdent).join(', ')} in`),
          typeOf: (v) => inferType(v, _activeInferCtx),
          outerFunction,
        }, `an object literal typed \`${runtimeStruct.name}\``)
      }
      const mapSpread = swiftMapSpread(e, indent)
      if (mapSpread !== undefined) return mapSpread
      // G4 — partial-update form. When the object has EXACTLY ONE
      // spread and that spread argument is a bare identifier (typical
      // shape: `{ ...t, done: !t.done }` inside `.map(t => ...)`),
      // emit Swift's immediately-invoked closure that copies the source
      // and applies the overrides:
      //
      //   { ...t, done: !t.done }   →   { var c = t; c.done = !t.done; return c }()
      //
      // Works for BOTH struct sources (`struct Todo { var ... }`) and
      // labelled tuple sources (`let t: (id: Int, text: String, done:
      // Bool) = (...)`), which is what Pyreon currently emits for
      // anonymous record types. Swift accepts `copy.field = value` on
      // tuples with labelled fields, so the partial-update form is
      // semantically equivalent to JS's object spread.
      //
      // Other shapes (multi-spread, non-identifier spread) fall through
      // to the existing tuple-literal emit — those require richer
      // type-context the Phase 1 inferer doesn't yet carry.
      // TOTALITY seam for spreads — every spelling the single-identifier
      // branch below never claimed (a plain copy, a NEW key, several sources,
      // a field written BEFORE the spread, a non-identifier source) is
      // decided in `spread-lowering.ts`, shared with the Kotlin emitter so
      // the two cannot disagree about which field wins.
      if (e.spreads && e.spreads.length > 0) {
        const plan = planObjectSpread(e.fields, e.spreads, swiftSpreadResolver(indent))
        if (plan !== null) {
          // An expression can be emitted more than once (type probing, then the value); name it once.
          if (plan.warn !== undefined && !_emitWarnings.includes(plan.warn)) _emitWarnings.push(plan.warn)
          const nilWarn = spreadNilWarning(
            plan,
            (x) => inferType(x, _activeInferCtx),
            (source, name) => {
              const t = inferType(source, _activeInferCtx)
              return t.kind === 'typeRef' ? _structDefs.find((st) => st.name === t.name)?.fields.find((f) => f.name === name)?.type : undefined
            },
            (x) => emitSwiftExpr(x, indent),
          )
          if (nilWarn !== undefined && !_emitWarnings.includes(nilWarn)) _emitWarnings.push(nilWarn)
          // An OPTIONAL source is a warning on EVERY arm, not just the
          // override one: `let r = o` where `o` is `T?` mistypes exactly as
          // `var c = o` did, and the copy arm is reachable for the shape the
          // existing optional-spread lock uses (`{ a: "x", ...o }`, whose
          // field is dead once the spread wins).
          if (isNullableType(inferType(plan.source, _activeInferCtx))) {
            _emitWarnings.push(
              optionalSpreadWarning(
                plan.source.kind === 'identifier'
                  ? plan.source.name
                  : emitSwiftExpr(plan.source, indent),
              ),
            )
          }
          if (plan.kind === 'copy') {
            // Structs and labelled tuples are VALUE types, so the binding
            // itself is the copy — and it avoids the empty-statement emit
            // (`{ var c = p; ; return c }()`) the override form produced with
            // no overrides left.
            return emitSwiftExpr(plan.source, indent)
          } else {
            const target = emitSwiftExpr(plan.source, indent)
            const overrides = plan.fields
              .map((f) => `c.${swiftIdent(f.name)} = ${swiftSpreadOverride(plan.source, f, indent)}`)
              .join('; ')

            return `{ var c = ${target}; ${overrides}; return c }()`
          }
        }
      }
      if (e.spreads && e.spreads.length === 1 && e.spreads[0]!.kind === 'identifier') {
        const spreadSource = e.spreads[0]!
        const target = emitSwiftExpr(spreadSource, indent)
        // An OPTIONAL source lowers to `var c = o` where `o` is `T?`, so the
        // member assignment and the return type both fail. TypeScript accepts
        // the spread, so without this the first signal is a swiftc gate whose
        // error names generated Swift rather than the source line.
        if (isNullableType(inferType(e.spreads[0]!, _activeInferCtx))) {
          _emitWarnings.push(
            optionalSpreadWarning((e.spreads[0]! as Extract<ExprIR, { kind: 'identifier' }>).name),
          )
        }
        const overrides = e.fields
          .map((f) => `c.${swiftIdent(f.name)} = ${swiftSpreadOverride(spreadSource, f, indent)}`)
          .join('; ')

        return `{ var c = ${target}; ${overrides}; return c }()`
      }
      // Phase 2 follow-up to the struct-emit PR — object literal with
      // no spread + field-name set matching a known struct EXACTLY
      // emits as a struct initializer `Todo(id: ..., text: ..., done: ...)`
      // instead of the labelled tuple. The fields are emitted in the
      // ORDER the source wrote them (struct init accepts arg-label
      // ordering matching the struct's declared order; Swift compiler
      // raises a clear error if the user-source order doesn't match).
      // Falls through to tuple emit when:
      //   - any spread is present (G4 handles those above)
      //   - field-set doesn't match any known struct exactly
      //   - multiple structs have the same field-set (collision —
      //     can't disambiguate without type-context)
      if (!e.spreads || e.spreads.length === 0) {
        // Rungs 0-3 live in the SHARED `resolveSwiftObjectStructName` — the
        // signal-decl annotation refinement resolves through the same
        // function, so the decl's `: __Obj0` and its `__Obj0(...)` value can
        // never disagree. Rung 0 is the typed key added here; putting it at
        // the call site instead would let the two paths pick DIFFERENT
        // structs for the same literal.
        const structName = expectedStructFor(e.fields) ?? resolveSwiftObjectStructName(e.fields)
        if (structName !== null) {
          // Swift's memberwise initializer demands arguments in DECLARATION
          // order — defaults let a subset OMIT fields, never REORDER them. A
          // fat-struct variant literal writes fields in its own order
          // (`{ kind, text, at, fill }`) while the merged struct declares
          // them union-wide, so emitting literal order produced
          // "argument 'fill' must precede argument 'text'". Sort by the
          // struct's field order; a name the struct lacks (unreachable via
          // the resolution rungs, kept total anyway) sorts last in literal
          // order. Kotlin named arguments are order-free, but the twin
          // reorders identically — the two backends must not disagree about
          // emitted bytes for the same source.
          const ordered = orderFieldsByStruct(e.fields, structName)
          // Coerce an INT-valued arg into a FLOAT-typed field —
          // `Tick(value: i)` over a loop counter is 'cannot convert Int to
          // Double' (Swift has no implicit widening at init args either).
          const structDef =
            _declaredStructs.find((st) => st.name === structName) ??
            _synthExprStructs.find((st) => st.name === structName)
          const fieldT = new Map((structDef?.fields ?? []).map((f) => [f.name, f.type]))
          // The ONE struct-literal funnel: a key whose written nil is not the nil the struct declares is named.
          warnStructLiteralNil(structName, e.fields, fieldT)
          const valueOf = (f: { name: string; value: ExprIR }): string => {
            const ft = fieldT.get(f.name)
            const raw = emitSwiftAgainst(ft, f.value, indent)
            const wantsFloat = ft !== undefined && typeWantsFloat(ft)
            if (wantsFloat && numericFloatness(f.value) === 'int') return `Double(${raw})`

            return swiftIntoIntegerField(structName, f.name, ft, f.value, raw)
          }
          // The memberwise initializer takes declaration order; JavaScript runs the literal's values in SOURCE order.
          // When that moves two effectful values (`{ a: f(), b: g() }` into a struct declared `b, a`), bind them in
          // source order first.
          if (reorderChangesEffects(e.fields, ordered)) {
            const local = new Map(e.fields.map((f, i) => [f.name, `__field${i}`]))
            const binds = e.fields.map((f) => `let ${local.get(f.name)!} = ${valueOf(f)}`).join('; ')
            const args = ordered.map((f) => `${swiftArgLabel(f.name)}: ${local.get(f.name)!}`).join(', ')

            return `{ ${binds}; return ${swiftIdent(structName)}(${args}) }()`
          }
          const args = ordered.map((f) => `${swiftArgLabel(f.name)}: ${valueOf(f)}`).join(', ')

          return `${swiftIdent(structName)}(${args})`
        }
      }
      warnUntypeableObjectLiteral(e.fields)
      const fields = e.fields
        .map((f) => `${untypeableTupleLabel(f.name, 'swift')}: ${emitSwiftExpr(f.value, indent)}`)
        .join(', ')

      return `(${fields})`
    }
    case 'paren':
      // A `??` has parentheses of its own.
      return (e.inner.kind === 'logical' && e.inner.op === '??' ? swiftEnumOrText(e.inner, indent) : undefined) ?? `(${emitSwiftExpr(e.inner, indent)})`
  }
}

/**
 * About to emit the tuple fallback for an object literal that could not be
 * given a struct — say so, and say WHY, per field. Mirror of emit-kotlin's.
 *
 * Swift is the DANGEROUS half of this class. Kotlin's tuple emit
 * (`(id = "a", parent = null)`) is named arguments with no constructor: not
 * valid Kotlin, so the Gradle build dies on it and you find out. Swift's
 * equivalent is a labelled tuple typed `Any`, which COMPILES — and a tuple is
 * not `Codable`, so `PyreonJSON.encode`, a `<WebView data=>` push, or a Saver
 * silently produce the wrong bytes at runtime. One target refuses to build and
 * the other ships wrong data, from the same source line. A ONE-field literal is
 * the exception: Swift has no one-element labelled tuple, so `(a: …)` fails to
 * compile too, and so does a `nil` field, which has no type of its own
 * (`untypeableLiteralConsequence` words each case).
 *
 * Warning at the BAIL SITE rather than by pattern-matching shapes in the parser
 * is deliberate: the failure is a class (empty array, `null`/`undefined` field,
 * nested empty array, mixed scalar array, array of arrays — all ordinary data
 * models), and the bail site already knows which field defeated it.
 */
function warnUntypeableObjectLiteral(fields: { name: string; value: ExprIR }[]): void {
  const causes: string[] = []
  for (const f of fields) {
    const why = untypeableFieldReason(
      f.value,
      _synthExprStructs,
      _synthExprStructKeys,
      (ex) => inferType(ex, _exprInferCtx),
      (name) => _enumNames.has(name),
    )
    if (why !== null) causes.push(`\`${f.name}\`: ${why}`)
  }
  if (causes.length === 0) return
  _emitWarnings.push(
    `object literal { ${fields.map((f) => f.name).join(', ')} }: no struct could be synthesized ` +
      `because ${causes.join('; ')}. So ${untypeableLiteralConsequence('Swift', fields)}. Annotate the declaration ` +
      `(\`signal<Shape>({ … })\`, or \`const x: Shape = { … }\`) — an annotated literal lowers ` +
      `to a real struct on both targets.`,
  )
}

/**
 * The two "an attribute no emitter reads would vanish" checks every element
 * passes before its emitter runs. They run at the top of dispatch for the
 * generic path AND before a registry-claimed `emit` lowering (a plugin reads
 * attributes by name exactly as the dedicated emitters do, so a spread or a
 * JSX-valued attribute is dropped by it just the same). A `retag` lowering
 * skips them: the element it returns is checked as the one that is emitted.
 */
function warnUnreadSwiftAttrs(e: Extract<ExprIR, { kind: 'jsx-element' }>): void {
  const tag = e.tag
  // Spread attrs (`<Stack {...cfg()}>`) lower to native ONLY on a USER
  // component, where they expand against the component's declared props
  // at the constructor call (see expandSwiftSpread). On a canonical
  // primitive / control-flow tag a SwiftUI view takes fixed layout args
  // via modifier chains — there is no arbitrary runtime prop-bag — so a
  // spread's props would be SILENTLY DROPPED (the dedicated emitters read
  // attrs by name through readStaticAttr and never consult a spread,
  // producing a clean-compiling but WRONG layout). Surface that loudly as
  // a named build-failing warning. One guard here covers every dedicated
  // emitter AND the emitSwiftGeneric fallthrough, since emitSwiftJsx is
  // the single entry point for every jsx-element (top-level and nested).
  if (!isAppComponentSwift(e) && e.attrs.some((a) => a.kind === 'spread')) {
    _emitWarnings.push(
      `<${tag} {...}> spread is not lowered to native — its props are DROPPED (a runtime prop-bag can't apply to a static SwiftUI view). Pass props explicitly, e.g. <${tag} gap="md" padding={4}>.`,
    )
  }

  // A JSX-valued attribute no emitter reads would vanish silently — name it.
  if (!isUserComponentSwift(e)) {
    for (const a of e.attrs) {
      const w = unconsumedSlotWarning(tag, a)
      if (w !== undefined) pushEmitWarning(w)
    }
  }
}

/** The facade element lowerings emit through — closes over this emitter's state. */
function swiftMemberScope<T>(scope: MemberEmitScope, run: () => T): T {
  const savedSignals = _signalNames
  const savedFunctions = _functionNames
  const savedInfer = _activeInferCtx
  const savedExprInfer = _exprInferCtx
  const savedParams = _helperParamTypes
  const savedProps = _activePropsParamName
  const savedReceiver = _activeMemberReceiver
  const savedShadow = _moduleStateShadow
  const savedModuleFunctions = _scopeModuleFunctions
  const savedMembers = _activeMemberPropNames
  const savedClass = _classMemberNames
  _classMemberNames = memberNames(scope)
  const decls = [...scope.declarations]
  _moduleStateShadow = namesDeclared(scope)
  const inference = buildInferenceCtx(
    decls,
    _structDefs,
    [],
    undefined,
    _helperReturns,
    _moduleConstTypes,
    [...(savedInfer.moduleItems?.values() ?? [])],
    scope.receiver,
    _enumTyping,
    isNestedName,
  )
  _signalNames = new Set(
    decls.flatMap((d) => (d.kind === 'signal' || d.kind === 'computed' ? [d.name] : [])),
  )
  _functionNames = callableNames(scope, moduleFunctionNamesSwift())
  _activeMemberPropNames = new Set(membersBehindReceiver(scope).keys())
  _activeInferCtx = inference
  _exprInferCtx = inference
  const ownParams = decls.flatMap((d) => (d.kind === 'function' ? [[d.name, d.params.map((p) => p.type)] as const] : []))
  _helperParamTypes = new Map(scope.receiver === undefined ? [...savedParams, ...ownParams] : [...ownParams, ...savedParams])
  if (scope.receiver !== undefined) _scopeModuleFunctions = moduleFunctionNamesSwift()
  _activePropsParamName = scope.receiver
  _activeMemberReceiver = scope.receiver
  try {
    const code = scope.observable
      ? withObservableMembers([..._signalNames, ...functionNames(decls)], run)
      : run()

    return scopeInReach(code, scope, 'swift')
  } finally {
    _signalNames = savedSignals
    _functionNames = savedFunctions
    _activeInferCtx = savedInfer
    _exprInferCtx = savedExprInfer
    _helperParamTypes = savedParams
    _activePropsParamName = savedProps
    _activeMemberReceiver = savedReceiver
    _moduleStateShadow = savedShadow
    _scopeModuleFunctions = savedModuleFunctions
    _activeMemberPropNames = savedMembers
    _classMemberNames = savedClass
  }
}

function swiftEmitContext(indent: number): SwiftEmitContext {
  return createSwiftEmitContext(
    {
      emit: emitSwiftJsx,
      staticAttr: readStaticAttr,
      stringLiteral: swiftStr,
      identifier: swiftIdent,
      warn: (message) => {
        _emitWarnings.push(message)
      },
      expr: emitSwiftExpr,
      exprAs: (type, e, at) => withExpectedType(type, () => emitSwiftExpr(e, at)),
      scope: () => _pluginScope,
      withBindings: (bindings, emit) =>
        withSwiftLocals(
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
              body: (field, value) => provided.validators.swift(provided.item, field, value),
            }
      },
      fieldValidatorsAdvice: moduleFieldValidatorsAdvice,
      stringAttr: readStringAttrExpr,
      layoutModifiers: (el) => emitSwiftLayoutModifiers(el),
      action: emitSwiftAction,
      handlerName: resolveFunctionHandler,
      constExpr: (name) => (ownerHere(name) === 'module' ? _moduleConstExprs.get(name) : undefined),
      argument: (value, type, at) => swiftTypedArgument(value, type, at),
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
      markColorSchemeUsed: () => {
        _usesColorScheme = true
      },
      hostState: swiftHostState,
      component: () => swiftComponentInfo,
      isFunctionName: (name) => isFunctionInScope(name),
      child: emitSwiftChild,
      generic: emitSwiftGeneric,
      // Against the component's own synthesis context, like the Kotlin twin: an inline object type argument
      // (`useMutation<{ ok: boolean }>`) is a named Codable struct, never a degraded tuple or a single field's type.
      typeText: (type, options) =>
        options?.synthesize === false ? withoutTypeSynthesis(() => swiftType(type)) : swiftType(type, _activeSynth),
      rowType: (element) => swiftType(element, _activeSynth),
      rowFields: (element) => resolveSwiftStructFields(element, _activeSynth),
      inferType: (e) => inferType(e, _activeInferCtx),
      localLiteral: (name) => localObjectLiteral(name, _activeInferCtx),
      localShadowed: (name) => localShadowed(name, _activeInferCtx),
      helperLiteral: (name) => helperLiteralOf(_helperDecls.get(name), (e, locals) => inferType(e, { ..._activeInferCtx, locals })),
      structs: swiftStructRegistry,
      warnOnce: (message) => {
        if (!_emitWarnings.includes(message)) _emitWarnings.push(message)
      },
      webView: swiftWebViewFacade,
      fileState: (key, init) => _moduleScope.state(key, init),
      layoutModifiersFor: (el, handled) => emitSwiftLayoutModifiers(el, handled),
      memberScope: swiftMemberScope,
      observableIdent: swiftObservableIdent,
      functionDeclaration: (decl) => emitSwiftFunction(decl, 'internal', _activeInferCtx),
      statements: (given, at, locals, options) => {
        const stmts = options?.callback === true ? withoutReturnedValues(given) : given
        // The parameter is typed for inference, and the body's own `let`s are seeded on top; the
        // restore below drops both layers.
        const savedA = _exprInferCtx.locals
        const savedB = _activeInferCtx.locals
        if (locals !== undefined) {
          _exprInferCtx.locals = new Map([...savedA, ...locals])
          _activeInferCtx.locals = new Map([...savedB, ...locals])
          seedHandlerLocals([...stmts], _exprInferCtx)
          seedHandlerLocals([...stmts], _activeInferCtx)
        }
        try {
          if (options?.callback === true && bodyReturns(stmts)) {
            const [effect, wait] = bodyAwaits(stmts) ? ['async ', 'await '] : ['', '']

            return [`let pyreonCallback = { () ${effect}-> Void in\n${emitSwiftStmtLines(stmts, at + 2).join('\n')}\n${' '.repeat(at)}}`, `${wait}pyreonCallback()`]
          }

          return emitSwiftStmtLines(stmts, at).map((l) => l.slice(at))
        } finally {
          _exprInferCtx.locals = savedA
          _activeInferCtx.locals = savedB
        }
      },
      inlineConsts: inlineValueConsts,
    },
    indent,
  )
}

/** The component being emitted, as a plugin reads it (live getters — the emitter's state moves under it). */
const swiftComponentInfo: ComponentInfo = {
  get name() {
    return _activeComponentName
  },
  get propsParamName() {
    return _activePropsParamName
  },
  get valueConsts() {
    return _componentValueConstExprs
  },
  isDeclared: (tag) => _componentNames.has(tag),
  reads: (body, params) => componentReads(body, params, _componentScope),
}

/** The file's struct registry, as a plugin reads it. */
const swiftStructRegistry: StructRegistry = {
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
  forLiteralFields: (fields) => resolveSwiftObjectStructName([...fields]),
  synthesize(fields) {
    const name = synthStructName(_synthExprStructs.length)
    _synthExprStructs.push({ name, fields: [...fields] })
    return name
  },
}

/** The WebView plumbing a plugin that hosts a page in `<WebView>` reuses. */
const swiftWebViewFacade: WebViewFacade = {
  dynamicAttr: dynamicWebViewAttr,
  dataArg: swiftWebViewDataArg,
  messageHandler: emitSwiftMessageHandler,
  grow: (el, chain) => ({ chain, arg: swiftWebViewGrowArg(el) }),
}

/**
 * The component's `@State` declaration list, as the facade exposes it. Reads
 * and writes `_hostStateDecls` (spliced into the struct by `emitSwiftComponent`
 * once the body has been emitted) and `_swiftHostStateSeq` (per file).
 */
const swiftHostState: HostStateSlot = {
  declare: (line) => {
    _hostStateDecls.push(line)
  },
  lines: () => _hostStateDecls,
  replaceFrom: (start, lines) => {
    _hostStateDecls = [..._hostStateDecls.slice(0, start), ...lines]
  },
  freshSuffix: () => ++_swiftHostStateSeq,
}

/**
 * Which SwiftUI stack each JSX element is a DIRECT child of — so `<WebView
 * grow>` grows along its parent's main axis only. See `webview-sizing.ts`.
 */
const _swiftLayout = new LayoutScopeTracker()

/** Whose names the messages have (`written-names.ts`). */
const _elementNames = new ElementNames()

function emitSwiftJsx(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  try {
    return _elementNames.element(e, _emitWarnings, () => _swiftLayout.element(e.tag, () => emitSwiftJsxElement(e, indent)))
  } catch (cause) {
    throw thrownIn(e, cause)
  }
}

function emitSwiftJsxElement(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Library elements claimed by a registered element lowering (the built-ins
  // are `@pyreon/elements` Element — what makes the whole ui-system lower — and
  // the `@pyreon/coolgrid` Container/Row/Col). A lowering either RETAGS to a
  // built-in element, or emits through the facade.
  const lowering = findElementLowering(e)
  if (lowering === undefined) refuseNameOfBuiltIn(e, isComponentNameSwift, 'swift')
  else {
    const retagged = retaggedElement(lowering, e, _pluginScope, { warn: pushEmitWarning })
    // It takes the place of `e`, at the same depth and in the same parent, and nothing claims it any more.
    if (retagged !== undefined) {
      _elementNames.becomes(retagged.tag)

      return emitSwiftUnclaimedElement(retagged, indent)
    }
    const emitLowered = lowering.emit?.swift
    if (emitLowered !== undefined) {
      warnUnreadSwiftAttrs(e)
      return emitThroughLowering(lowering, e, () => emitLowered(e, swiftEmitContext(indent)))
    }
  }

  const rewritten = rewritePluginElement(e, _pluginScope, () => swiftEmitContext(indent))
  if (rewritten !== undefined) {
    _elementNames.becomes(rewritten.tag)

    return emitSwiftJsxElement(rewritten, indent)
  }

  return emitSwiftUnclaimedElement(e, indent)
}

/** An element that no plugin claims: the built-in one of its tag, or else a component. */
function emitSwiftUnclaimedElement(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const tag = e.tag
  warnUnreadSwiftAttrs(e)

  if (tag === 'For') return emitSwiftFor(e, indent)
  if (tag === 'Show') return emitSwiftShow(e, indent)
  if (tag === 'Transition') return emitSwiftTransition(e, indent)
  if (tag === 'TransitionGroup') return emitSwiftTransitionGroup(e, indent)
  // Escape-hatch primitives (Layer 4) — per-platform branch selection.
  // On the Swift target only `<NativeIOS>` renders its children; `<Web>`
  // and `<NativeAndroid>` are other-platform branches → render nothing.
  // Lets one source carry a platform-specific subtree (e.g. a native
  // chart view inside <NativeIOS>, the @pyreon/charts version inside
  // <Web>). On web, @pyreon/primitives renders the mirror (<Web> shows
  // children, <NativeIOS>/<NativeAndroid> render null).
  if (tag === 'NativeIOS') return emitSwiftEscapeHatch(e, indent, /*matched*/ true)
  if (tag === 'NativeAndroid' || tag === 'Web') {
    return emitSwiftEscapeHatch(e, indent, /*matched*/ false)
  }
  // <WebView> — native host (WKWebView via PyreonWebView) for embedding
  // web-only-rich viz (charts / flow / tables) inside a native shell.
  if (tag === 'WebView') return emitSwiftWebView(e)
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
      // A literal mode also pins SwiftUI's colour scheme for the subtree, so a
      // component's own `useColorMode()` (lowered to @Environment(\.colorScheme))
      // and every system control below agree with it, as on the web.
      const pinned = literalColorMode(e)
      const env = pinned === undefined ? '' : `.environment(\\.colorScheme, .${pinned})`

      return `Group {\n${e.children.map((c) => inner + emitSwiftChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}${env}`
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
      return `Group {\n${e.children.map((c) => inner + emitSwiftChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}`
    } finally {
      _colorScope = prev
    }
  }
  // Phase 5 — walled tags. SwiftUI has no equivalent for these three:
  //   - <Suspense fallback>:   no async-render-suspend mechanism
  //   - <ErrorBoundary fallback>: no render-time try/catch
  //   - <KeepAlive>:           no state-cache across unmount
  // Previously these emitted FAKE identifiers (Suspense(fallback: …) {})
  // that don't exist in SwiftUI → cryptic "unresolved identifier" at
  // swiftc time. The graceful behaviour is to emit just the children
  // (the happy path: the inner content always renders) + a leading
  // comment surfacing the limitation at code-read time. The
  // fallback / cache behaviour is inert until a runtime-model design
  // lands (tracked in the multiplatform plan as Phase 5 frontier).
  // Gap 3 PR-3.2 — real Suspense emit (mount-time splash semantic).
  // Gap 3 PR-3.3 — real ErrorBoundary emit (structural fallback).
  // Gap 3 PR-3.4 — real KeepAlive emit (visibility-preservation).
  if (tag === 'Suspense') {
    return emitSwiftSuspense(e, indent)
  }
  if (tag === 'ErrorBoundary') {
    return emitSwiftErrorBoundary(e, indent)
  }
  if (tag === 'KeepAlive') {
    return emitSwiftKeepAlive(e, indent)
  }
  if (tag === 'Text') return emitSwiftText(e, indent)
  if (tag === 'Button') return emitSwiftButton(e, indent)
  if (tag === 'TextField') return emitSwiftTextField(e, indent)
  if (tag === 'Checkbox') return emitSwiftCheckbox(e, indent)
  // Phase B — canonical multi-platform primitives (@pyreon/primitives).
  // Per the architectural plan, these route through dedicated
  // emit functions BEFORE the generic-tag fallthrough so each maps to
  // its idiomatic SwiftUI shape (props → modifier chains; canonical
  // `onPress` → `action:`; tokens → resolved CGFloats).
  if (tag === 'Stack') return emitSwiftStack(e, indent, /*defaultDirection*/ 'column')
  if (tag === 'Inline') return emitSwiftStack(e, indent, /*defaultDirection*/ 'row')
  if (tag === 'Layer') return emitSwiftLayer(e, indent)
  if (tag === 'Scroll') return emitSwiftScroll(e, indent)
  if (tag === 'Spacer') return emitSwiftSpacer(e)
  if (tag === 'Heading') return emitSwiftHeading(e, indent)
  if (tag === 'Icon') return emitSwiftIcon(e, indent)
  if (tag === 'Image') return emitSwiftImage(e, indent)
  if (tag === 'Video') return emitSwiftVideo(e, indent)
  if (tag === 'Audio') return emitSwiftAudio(e, indent)
  if (tag === 'Modal') return emitSwiftModal(e, indent)
  if (tag === 'Tabs') return emitSwiftTabs(e, indent)
  if (tag === 'Split') return emitSwiftSplit(e, indent)
  if (tag === 'Press') return emitSwiftPress(e, indent)
  if (tag === 'Gesture') return emitSwiftGesture(e, indent)
  if (tag === 'Canvas') return emitSwiftCanvas(e, indent)
  if (tag === 'CanvasText') return emitSwiftCanvasText(e, indent)
  if (isCanvasShape(tag)) return emitSwiftCanvasShape(e)
  if (tag === 'Field') return emitSwiftField(e, indent)
  if (tag === 'Toggle') return emitSwiftToggle(e, indent)
  if (tag === 'Select') return emitSwiftSelect(e, indent)
  // Lowercase DOM tags a plugin gives meaning inside its own renderers (a flow's `<path>` / `<svg>`).
  const intrinsic = lowerPluginIntrinsic(e, 'swift', () => swiftEmitContext(indent))
  if (intrinsic !== undefined) return intrinsic
  // One lowering for both web links: `Link` of @pyreon/primitives and of @pyreon/router.
  if (tag === 'Link') return emitSwiftLink(e, indent)
  if (tag === 'RouterProvider') return emitSwiftRouterProvider(e, indent)
  if (tag === 'RouterView') return emitSwiftRouterView(e, indent)
  // 9 other canonical primitives (Layer, Scroll, Spacer, Heading,
  // Image, Icon, Link, Modal) DON'T have dedicated emit functions
  // yet — they fall through to generic emit, which produces the
  // LITERAL tag name in output (not typecheck-clean against the
  // real platform). Ship as real apps demand each.
  refuseUndeclaredElement(e)
  // Generic SwiftUI View by tag name.
  return emitSwiftGeneric(e, indent)
}

/**
 * Emit Pyreon's `<Checkbox checked={x}>` as a SwiftUI `Image` with
 * the conditional system symbol. SwiftUI doesn't ship a non-
 * interactive Checkbox primitive; the closest typecheck-clean
 * read-only display is:
 *
 *   Image(systemName: x ? "checkmark.square.fill" : "square")
 *
 * For the interactive case (`onChange` handler), Phase 3 could
 * extend this to emit a Toggle with a `Binding<Bool>`, but that
 * requires the checked expression to BE a binding — currently the
 * source passes a plain bool (`todo.done`), which doesn't fit a
 * Binding without wrapping. The read-only Image is the structural
 * closure for the current TodoMVC shape; `onChange` is silently
 * dropped (matches the existing generic-primitive event-drop
 * convention).
 *
 * Closes the TodoMVC `Checkbox not in scope` typecheck blocker —
 * the LAST remaining typecheck error after #871/#872.
 */
function emitSwiftCheckbox(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const checked = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'checked',
  )
  if (!checked) {
    // No `checked` attr — degrade to an empty square. Conservative;
    // unlikely shape in real Pyreon source.
    return `Image(systemName: "square")`
  }
  const checkedExpr = emitSwiftExpr(checked.value, indent)

  return `Image(systemName: ${checkedExpr} ? "checkmark.square.fill" : "square")`
}

/**
 * Emit `<TextField value={signal} onInput={...}>` as a SwiftUI
 * two-way-binding TextField. G1 from the TodoMVC walkthrough.
 *
 * Pyreon's one-way value+onInput idiom doesn't map directly to
 * SwiftUI's `TextField(_, text: Binding)`. Pattern detection:
 *
 *   1. `value` attr present + value is a bare identifier matching a
 *      `@State` signal in scope → emit `TextField("...", text: $signal)`
 *      using Swift's binding-projection (`$`) syntax. The `onInput`
 *      handler becomes redundant since SwiftUI's binding writes back
 *      automatically — drop it.
 *   2. Anything else (value is a literal / non-identifier expression /
 *      no signal match) → fall through to the generic emit shape.
 *
 * Placeholder: takes from the `placeholder` attr if present, else `""`.
 *
 * Without G1 (baseline emit): `TextField(value: draft, placeholder: "...")`
 *   — syntactically valid Swift but binding is one-way (the typed text
 *   doesn't propagate back to the signal). User-typed text would be
 *   silently dropped on every change.
 *
 * With G1: `TextField("...", text: $draft)` — full SwiftUI two-way
 *   binding. User-typed text writes back to the @State automatically.
 */
function emitSwiftTextField(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  const placeholderAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'placeholder',
  )
  // Pattern-match: value attr is a bare Identifier that names a
  // known @State signal in scope. If yes → emit the binding.
  if (
    valueAttr &&
    valueAttr.value.kind === 'identifier' &&
    isStateRef(valueAttr.value)
  ) {
    const signalName = valueAttr.value.name
    const placeholder =
      placeholderAttr && placeholderAttr.value.kind === 'literal'
        ? swiftStr(String(placeholderAttr.value.value))
        : '""'
    let out = `TextField(${placeholder}, text: $${swiftIdent(signalName)})`
    const submit = enterSubmit(e.attrs)
    if (submit) {
      const pad = ' '.repeat(indent + 2)
      out += `\n${pad}.onSubmit ${emitSwiftAction(submit, indent + 2)}`
    }

    return out
  }
  // Fall through to generic emit when the pattern doesn't match.
  return emitSwiftGeneric(e, indent)
}

/**
 * The bare `Text(...)` construction WITHOUT layout modifiers — shared
 * by `emitSwiftText` (which appends them) and `emitSwiftHeading`
 * (which appends font/bold/color BEFORE its own modifier pass; calling
 * the modifier-appending variant from Heading would double-emit the
 * accessibility identifier).
 */
/**
 * Interpolation segment for a VALUE expression inside a Text string. An
 * OPTIONAL-typed expr (an optional prop, a `.find` result) renders EMPTY
 * when nil — matching JSX, where `{undefined}` renders nothing — instead
 * of Swift's `Optional(x)` debug description (which also trips the swiftc
 * "string interpolation produces a debug description" warning). The
 * receiver is parenthesized so `.map` binds to the WHOLE expr — an
 * optional CHAIN (`a?.b`) would otherwise flatten and `.map` would land
 * on the non-optional link.
 */
function swiftInterpSegment(e: ExprIR, indent: number): string {
  // Unwrap a zero-arg accessor arrow FIRST — the web-idiomatic reactive-text
  // shape `<Text>{() => sig()}</Text>` (and `{() => a() + b()}`, `{() => cond ? …}`)
  // arrives as an arrow. Without this it emits `\({ sig })` — a Swift CLOSURE
  // interpolated into the string, which renders "(Function)" at runtime (swiftc
  // only WARNS, so -typecheck can't catch it). Same unwrap the `<Show when>` /
  // modifier paths already apply. Unwrapping before inferType also matters: an
  // arrow's type is a function (never optional), so the nil-render path below
  // would never fire for an arrow-wrapped optional.
  const expr = resolveAccessorChild(e)
  const mixed = swiftMixedText(expr, indent, 'child')
  if (mixed !== undefined) return `\\(${mixed})`
  const emitted = emitSwiftExpr(expr, indent)
  // A helper that only returns `null` / `undefined` has no result natively: the web renders its nil as nothing, so
  // the call runs and the text gets "" (an interpolated `()` printed `()`).
  if (isVoidHelperCall(expr, _helperDecls, (x) => inferType(x, _activeInferCtx))) return `\\({ _ = ${emitted}; return "" }())`
  // An enum renders its raw value (`list-view`), never the case name `listView` (enum-string.ts).
  const raw = swiftEnumRaw(expr, emitted)
  if (raw !== undefined) return typeIsOptional(inferType(expr, _activeInferCtx)) ? `\\(${optionalTextCall(raw, '')})` : `\\(${raw})`
  const t = normalizeNumericAlias(inferType(expr, _activeInferCtx))
  // An absent JSX text child renders nothing on the web. An OPTIONAL — an optional chain, or a read the inference
  // cannot type (a plugin's `q.data`, which is optional until the query resolves) — goes through
  // `pyreonOptionalText`, which also prints a present Double as the web does; the old `.map { "\\($0)" }` printed
  // `7.0`, and a bare `"\\(q.data)"` printed `Optional(…)` / `nil` (optional-text.ts).
  if (typeIsOptional(t) || isUntypedTextChild(t) || hasOptionalChain(expr)) return `\\(${childTextCall(emitted, t)})`
  // A Double prints as JavaScript does (`7`, not `7.0`) — see swiftTemplatePart.
  if (t.kind === 'number' && t.float === true) return `\\(pyreonNumberString(${emitted}))`

  return `\\(${emitted})`
}

function emitSwiftTextCore(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  if (e.children.length === 0) return 'Text("")'
  if (e.children.length === 1 && e.children[0]!.kind === 'text') {
    return `Text(${swiftStr(e.children[0]!.value)})`
  }
  const parts: string[] = []
  for (const c of e.children) {
    if (c.kind === 'text') {
      parts.push(escapeSwiftInterp(c.value))
      continue
    }
    // Unwrap a zero-arg accessor arrow so `{() => `Hi ${n}`}` still hits the
    // template fast-path below (and `{() => sig()}` the value path) — see
    // swiftInterpSegment. Same pass calls a BARE zero-arg fn reference.
    const childExpr = resolveAccessorChild(c.expr)
    if (childExpr.kind === 'template') {
      // Splice a template child's segments directly into the Text's own
      // interpolation so `<Text>{`Hi ${n}`}</Text>` emits `Text("Hi \(n)")`
      // — not the redundant `Text("\("Hi \(n)")")` (a string interpolated
      // into a string).
      const t = childExpr
      for (let i = 0; i < t.quasis.length; i++) {
        parts.push(escapeSwiftStringSegment(t.quasis[i] ?? ''))
        if (i < t.exprs.length) parts.push(`\\(${swiftTemplatePart(t.exprs[i]!, indent)})`)
      }
    } else {
      // A CALL to a JSX-returning helper reaches `<Text>{row("a")}</Text>`
      // through this seam too, not only the container-child one — the same
      // View-into-a-string interpolation, one emitter function over.
      const helperInText = jsxHelperCallName(childExpr, _jsxFnNames)
      if (helperInText !== null) {
        const w = jsxHelperCallWarning(helperInText, 'swift')
        if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
        continue
      }
      parts.push(swiftInterpSegment(childExpr, indent))
    }
  }
  // A sole child that is ALREADY a String passes through directly, with no
  // interpolation wrapper: `<Text>{String(a + b)}</Text>` becomes
  // `Text(verbatim: String(a + b))`, not `Text(verbatim: "\(String(a + b))")`.
  //
  // Redundant either way, but not merely cosmetic — wrapping a String in a
  // string interpolation re-opens `DefaultStringInterpolation`'s overload set
  // around the inner expression, and on a non-trivial one (a 4-term sum of
  // `.count`s) swiftc gives up: "unable to type-check this expression in
  // reasonable time". Passing it through keeps the argument a single, already
  // well-typed expression. Same spirit as the template-child splice above,
  // which exists to avoid the identical double-wrap.
  if (parts.length === 1 && parts[0]!.startsWith('\\(String(') && parts[0]!.endsWith(')')) {
    return `Text(verbatim: ${parts[0]!.slice(2, -1)})`
  }
  const content = parts.join('')
  // No actual interpolation (e.g. a template literal with no `${}`, or several
  // adjacent literal children) → nothing to format, so keep the plain form and
  // its .strings-table lookup. `verbatim:` is reserved for content that really
  // does interpolate.
  if (!content.includes('\\(')) return `Text("${content}")`
  // `Text(verbatim:)`, NOT `Text("…")`, whenever the content INTERPOLATES.
  //
  // A Swift string literal containing interpolation resolves to SwiftUI's
  // `Text(_ key: LocalizedStringKey)` overload, and `LocalizedStringKey`'s
  // interpolation FORMATS its arguments through the current locale. So
  // `Text("\(balance)")` with `balance == 2700` renders "2 700" (or "2,700",
  // per region) instead of "2700" — the emitted app silently disagrees with
  // the web and Android targets that render the same source, and the output
  // changes with the device's region.
  //
  // Invisible below 1000, which is why every existing device app missed it:
  // the counter renders "Count: 0". A REAL app's first four-figure number
  // surfaces it (found by the finance ledger's 2700 balance on a Simulator).
  //
  // `verbatim:` takes a plain `String` and performs no localization or
  // formatting, which is the correct semantic here: PMTC text comes from the
  // app's source, and localization goes through `PyreonI18n.t(...)` — whose
  // result is an already-resolved String. A pure literal (no interpolation)
  // keeps the plain form: it has no arguments to format, and staying on the
  // LocalizedStringKey overload preserves .strings-table lookup for anyone
  // who wants it.
  return `Text(verbatim: "${content}")`
}

function emitSwiftText(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // `<Text>Hello</Text>` → `Text("Hello")`
  // `<Text>{count}</Text>` → `Text("\(count)")`
  // mixed text + expr is built as an interpolated Swift string.
  //
  // Layout modifiers INCLUDING `data-testid` → .accessibilityIdentifier
  // thread on every shape — their absence on Text was the same
  // device-found bug class as Button (#1506) and Field (a43599f01):
  // `app.staticTexts["login-error"]` invisible to XCUITest while
  // label-based queries worked, so the iOS smoke (label-querying)
  // passed and only the tag-querying Android smoke caught it.
  const font = readStaticAttr(e, 'font')
  let result = emitSwiftTextCore(e, indent)
  // `truncate` — a documented prop on the canonical Text that produced NO
  // emit at all, on either target, with no warning. A label that should
  // ellipsize instead wrapped to as many lines as it needed, silently
  // reflowing the surrounding layout. `.lineLimit(1)` alone would clip
  // rather than ellipsize, so the truncation mode is part of the contract.
  if (readStaticAttr(e, 'truncate') === true) {
    result += `.lineLimit(1).truncationMode(.tail)`
  }
  {
    const _w = bakedPropDynamicWarning(
      'Text',
      'truncate',
      readStaticAttr(e, 'truncate') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'truncate'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  // `size` / `weight` — documented props on the canonical Text that produced NO
  // emit on either target, with no warning, exactly like `truncate` above did.
  // A heading written `<Text size="lg" weight="bold">` rendered at body size and
  // regular weight on native while the web showed it large and bold: the same
  // source, a visibly different screen, and nothing said so.
  //
  // Point sizes mirror the WEB impl's own scale rather than inventing one — a
  // scale that drifts from the web's is a divergence that looks like a design
  // choice. Emitted as ONE `.font(.system(size:weight:))` because two separate
  // `.font` modifiers do not compose in SwiftUI: the later one replaces the
  // earlier, so a size set after a weight would silently drop the weight.
  //
  // Skipped entirely when a custom `font` is present — that path emits its own
  // `.font(.custom(...))`, and adding a system font would overwrite it.
  // `color` — documented on Text, implemented on its SIBLING Heading in this
  // same file and not here. A coloured label rendered in the default colour on
  // native while the web showed it coloured, with no warning. Reuses Heading's
  // exact call so the two agree on the static token, the two-literal ternary
  // (a state-driven colour), and the named warning for anything else.
  const textColor = swiftStylingValue(e, 'color', (v) => resolveColor(String(v), 'swift'))
  if (textColor !== undefined) {
    result += `.foregroundColor(${textColor})`
  }
  // Read through the styling machinery, not `readStaticAttr`.
  //
  // That reader is static-ONLY, so `size={dense() ? "sm" : "lg"}` — the
  // two-literal ternary the machinery exists to support — was silently
  // dropped. `align` and `gap` were migrated off it after exactly that bug;
  // these two were added later and reached for the old reader, which is how a
  // fixed class comes back. The helper emits a native conditional
  // (`(c ? 12 : 20)`), which is valid in the argument position either value
  // would occupy.
  const sizePt = swiftStylingValue(e, 'size', (v) =>
    String(TEXT_SIZE_PT[String(v)] ?? TEXT_SIZE_PT.md),
  )
  const weightVal = swiftStylingValue(
    e,
    'weight',
    (v) => TEXT_WEIGHT_SWIFT[String(v)] ?? '.regular',
  )
  if (typeof font !== 'string' && (sizePt !== undefined || weightVal !== undefined)) {
    // `md` is the default size, so a weight-only Text still needs a size to
    // hang the weight on.
    const pt = sizePt ?? String(TEXT_SIZE_PT.md)
    const w = weightVal === undefined ? '' : `, weight: ${weightVal}`
    result += `.font(.system(size: ${pt}${w}))`
  }
  if (typeof font === 'string') {
    // Custom font → .font(.custom("<PostScriptName>", size: 17)). The
    // PostScript name (not the canonical/filename) is what Font.custom
    // registers against — supplied by the CLI from the sfnt name table.
    // A font not in the map (materialization didn't run) falls back to
    // the canonical name + a warning, so it's visible, not a silent
    // system-font swap.
    const ps = _fontMap[font]
    if (ps === undefined) {
      _emitWarnings.push(
        `<Text font=${swiftStr(font)}>: no bundled font by that name — run the assets/fonts step (Font.custom will fall back to the system font on-device).`,
      )
    }
    result += `.font(.custom(${swiftStr(ps ?? font)}, size: 17))`
  }
  // Typography (fontSize/fontWeight/color/textAlign/fontStyle) in a Text's
  // style object → `.font(.system(size:weight:))` etc. modifiers; the REST of
  // the style (background/padding/border) still flows through the connector.
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )
  if (styleAttr !== undefined) {
    const { typo, rest } = extractTextTypography(styleAttr.value)
    result += swiftTextTypographyModifiers(typo)
    const eForLayout = {
      ...e,
      attrs: e.attrs.map((a) => (a === styleAttr ? { ...a, value: rest } : a)),
    }

    return `${result}${emitSwiftLayoutModifiers(eForLayout)}`
  }

  return `${result}${emitSwiftLayoutModifiers(e)}`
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

function emitSwiftButton(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // <Button onClick={() => …}>Label</Button>  →  Button("Label") { … }
  // Phase B: also accept the canonical `onPress` event name (per
  // `@pyreon/primitives`). Either prop name resolves to the same
  // SwiftUI Button shape — `onPress` is the cross-platform canonical
  // (Phase E migrates TodoMVC source from onClick to onPress).
  const handler = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> =>
      a.kind === 'event' && (a.name === 'click' || a.name === 'press'),
  )
  const labelText = extractStaticText(e.children)
  const action = handler ? emitSwiftAction(handler.handler, indent) : '{}'
  // Round-1 audit fix: `disabled={true}` / `disabled={signal}` was
  // SILENTLY dropped — Button stayed enabled regardless of the prop.
  // SwiftUI's idiomatic disable shape is `.disabled(<bool>)` modifier.
  // Skip when absent or literal `false` (default-enabled).
  const disabledModifier = swiftDisabledModifier(e)
  let result: string
  if (labelText !== null) {
    result = `Button(${swiftStr(labelText)}) ${action}`
  } else if (buttonLabelIsTextOnly(e.children)) {
    // A mixed text label (`Tapped {n}`): one fused Text, built exactly as
    // `<Text>` builds it.
    const label = emitSwiftText(madeElement('Text', [], e.children, e), indent + 2)
    result = `Button(action: ${action}) {\n${' '.repeat(indent + 2)}${label}\n${' '.repeat(indent)}}`
  } else {
    // Complex content; emit Button { action } label: { content }.
    const pad = ' '.repeat(indent + 2)
    const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
    result = `Button(action: ${action}) {\n${contentLines}\n${' '.repeat(indent)}}`
  }
  // Layout modifiers INCLUDING `data-testid` → .accessibilityIdentifier.
  // Pre-fix, Button was the one interactive primitive that dropped the
  // testid entirely — `app.buttons["login-submit"]` timed out at device
  // scope while label-based queries (`app.buttons["Continue"]`) worked,
  // which is why router-demo's label-querying smoke passed and the
  // tasks identifier-querying smoke failed.
  // `variant` — the visual role. SwiftUI expresses all four through
  // buttonStyle (+ a tint for danger), so this lowers rather than warns.
  // `danger` matters most: without it a destructive button was
  // indistinguishable from a confirm button, and the visual difference IS
  // the safeguard.
  // A pressed style REPLACES the variant's button style — both decide how the
  // button draws itself, and only one ButtonStyle can apply. The pressed one
  // was authored for this component; a variant beside it is named, not mixed.
  const pressedStyle = swiftPressedStyle(e)
  if (pressedStyle !== null && e.attrs.some((a) => a.kind === 'attr' && a.name === 'variant')) {
    _emitWarnings.push(
      `<Button variant> with a pressed style: the pressed style draws the button on native, so the variant was not applied.`,
    )
  }
  result = `${result}${pressedStyle?.buttonStyle ?? swiftButtonVariantModifier(e)}`
  const layoutModifiers = emitSwiftLayoutModifiers(pressedStyle?.rest ?? e)
  result = layoutModifiers ? `${result}${layoutModifiers}` : result

  return disabledModifier ? `${result}\n${' '.repeat(indent)}  ${disabledModifier}` : result
}

/**
 * Whether the app draws this element's surface itself: a canonical
 * `background` prop, or an inline `style` that sets a background or border
 * (`styleDrawsSurface`). The web primitives merge `style` over their built-in
 * chrome, so the app's surface replaces the default one; on iOS the system
 * chrome is then left off rather than drawn underneath the app's.
 */
function swiftDrawsOwnSurface(e: Extract<ExprIR, { kind: 'jsx-element' }>): boolean {
  for (const a of e.attrs) {
    if (a.kind !== 'attr') continue
    if (a.name === 'background') return true
    if (a.name === 'style' && styleDrawsSurface(a.value)) return true
  }

  return false
}

/**
 * `<Button variant>` → SwiftUI buttonStyle. Every variant draws an explicit
 * style, the same role Compose and the web give it:
 *
 * | variant             | SwiftUI                       | Compose          | web                  |
 * | ------------------- | ----------------------------- | ---------------- | -------------------- |
 * | absent / `primary`  | `.borderedProminent` (filled) | `Button` (filled)| filled blue          |
 * | `secondary`         | `.bordered`                   | `OutlinedButton` | white, grey outline  |
 * | `ghost`             | `.borderless` (tinted text)   | `TextButton`     | blue text            |
 * | `danger`            | `.borderedProminent` + red    | `Button` + error | filled red           |
 *
 * The default used to emit NOTHING, which left SwiftUI's `.automatic` style:
 * outside a List or toolbar that is a borderless tinted-text button, so the
 * documented "styled CTA" drew as a link on iOS only (#4482).
 *
 * The default (absent / `primary`) yields to the app: when the button draws
 * its own surface (`swiftDrawsOwnSurface`), no system chrome is added, exactly
 * as the web's merged `style` replaces its built-in fill. An explicit
 * secondary / ghost / danger is the author's request and is kept.
 *
 * A DYNAMIC variant is deliberately not resolved here: it would need a
 * conditional over two different opaque `some View` styles, which swiftc
 * rejects for the same reason the adaptive Stack/Inline ternary does. It
 * warns instead of silently picking one.
 */
function swiftButtonVariantModifier(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const defaultStyle = swiftDrawsOwnSurface(e) ? '' : '.buttonStyle(.borderedProminent)'
  const attr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'variant',
  )
  if (attr === undefined) return defaultStyle
  const v = readStaticAttr(e, 'variant')
  if (typeof v !== 'string') {
    _emitWarnings.push(
      `<Button variant>: only a static literal lowers (primary | secondary | ghost | danger) — a dynamic value would need a conditional over two different opaque button styles, which swiftc rejects. The button falls back to the default style.`,
    )

    return defaultStyle
  }
  switch (v) {
    case 'primary':
      return defaultStyle
    case 'secondary':
      return '.buttonStyle(.bordered)'
    case 'ghost':
      return '.buttonStyle(.borderless)'
    case 'danger':
      return '.buttonStyle(.borderedProminent).tint(.red)'
    default:
      _emitWarnings.push(
        `<Button variant=${swiftStr(v)}>: not one of primary | secondary | ghost | danger — the button falls back to the default style.`,
      )

      return defaultStyle
  }
}

/**
 * Round-1 audit fix shared helper: resolve a `disabled={…}` attr to a
 * SwiftUI `.disabled(<bool-expr>)` modifier suffix. Returns the empty
 * string when the attr is absent or a literal `false` (default-enabled).
 *
 * Shapes recognized:
 *   - `disabled` (boolean shorthand)         → `.disabled(true)`
 *   - `disabled={true}` / `disabled={false}` → `.disabled(true)` / ''
 *   - `disabled={signalOrExpr}`              → `.disabled(<emitted-expr>)`
 *
 * Symmetric with `<Field>`'s existing `disabled` handling.
 */
function swiftDisabledModifier(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const attr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'disabled',
  )
  if (!attr) return ''
  // Boolean-shorthand `<Button disabled>` (no value) parses as attr-with
  // literal `true` (consistent with HTML `<input disabled>`).
  if (attr.value.kind === 'literal') {
    if (attr.value.value === false) return ''
    return '.disabled(true)'
  }
  // Signal-bound / expression form → emit the expression, wrap in
  // `.disabled(...)`. `emitSwiftSignalRead` handles signal-name
  // membership + plain-identifier vs `.value`-rewrite distinction.
  return `.disabled(${swiftCondition(unwrapAccessorArrow(attr.value), emitSwiftSignalRead)})`
}

/**
 * A callback passed to a USER component's `on…` prop. `emitSwiftAction` builds a closure for a SwiftUI action slot,
 * which takes no arguments, so it emits the body alone — and a callback that receives a value
 * (`onPick={(x) => v.set(x)}`) lost its parameter: `{ v = x }`, "cannot find 'x' in scope". Kotlin was always
 * right (`{ x -> v = x }`). Bind the arrow's parameters; a zero-parameter callback is unchanged.
 */
function emitSwiftCallbackArg(handler: ExprIR, indent: number, isRead: boolean): string {
  const action = emitSwiftAction(handler, indent, isRead)
  if (handler.kind !== 'arrow' || handler.params.length === 0) return action
  const params = handler.params.map((p) => swiftIdent(p)).join(', ')

  return `{ ${params} in${action.slice(1)}`
}

/** A value written as JSON by the runtime. A type that holds a function cannot be, and is named (function-in-json.ts). */
function swiftJson(fn: 'encode' | 'stringify', use: string, value: ExprIR, indent: number): string {
  const warning = functionInJsonWarning(use, inferType(value, _exprInferCtx), _declaredStructs)
  if (warning !== undefined && !_emitWarnings.includes(warning)) _emitWarnings.push(warning)

  return `PyreonJSON.${fn}(${emitSwiftExpr(value, indent)})`
}

/** What the active component knows about the names a handler reads (handler-call.ts). */
const swiftHandlerScope = (): HandlerScope => ({
  parameters: (ref) => {
    const name = typeof ref === 'string' ? ref : ref.name

    return isFunctionInScope(name, typeof ref === 'string' ? undefined : ref) ? _fnParameters.get(name) : undefined
  },
  isState: isStateRef,
  isProps: isPropsRef,
  infer: (e) => inferType(e, _exprInferCtx),
  warn: (message) => void (_emitWarnings.includes(message) || _emitWarnings.push(message)),
})

/** A value-change event (`<Field onChangeText>`, `<Toggle|Select|Tabs onChange>`) as a call that passes the value (#4544). */
function swiftValueChangeEvent<A extends Extract<AttrIR, { kind: 'event' }> | undefined>(attr: A, value: TypeIR): A {
  return attr === undefined ? attr : { ...attr, handler: calledHandler(attr.handler, [value], swiftHandlerScope()) }
}

/** `isRead`: the component a callback is given to reads its result (`readsResult`). */
function emitSwiftAction(handler: ExprIR, indent: number, isRead = false): string {
  const emit = (): string => withSwiftThrowCtx('none', () => emitSwiftActionBody(handler, indent, isRead))

  return handler.kind === 'arrow' ? withSwiftArrowTypes(handler, undefined, emit) : emit()
}

function emitSwiftActionBody(given: ExprIR, indent: number, isRead: boolean): string {
  // An arrow, or the name of a function that takes no argument here (handler-call.ts).
  const handler = withoutResult(calledHandler(given, NO_ARGUMENTS, swiftHandlerScope()), isRead)
  // Strip outer arrow if present — Button takes a closure body directly.
  if (handler.kind === 'arrow') {
    // Multi-statement block body (`() => { a.set(1); b.set(2) }`) — emit
    // EVERY statement. Pre-fix the parse kept only the first statement and
    // silently dropped the rest (a HIGH "1 code, all platforms" bug).
    if (handler.stmts !== undefined && handler.stmts.length > 0) {
      const pad = ' '.repeat(indent + 2)
      // Inline component value-consts — an inline handler closure lives outside
      // the ViewBuilder body too, so it can't see the body-local `let`s the
      // value-consts emit as (same "cannot find in scope" as named handlers).
      const inlinedStmts = inlineValueConstsInStmts(handler.stmts)
      // Seed the handler-LOCAL `const`/`let` types into the infer ctx so a
      // later type-dependent emit inside this body resolves them — e.g. `const
      // t = todos.find(…); if (t) { … }` now sees `t` is optional and lowers
      // the condition to `if t != nil`. Restored after, so the seeding is
      // scoped to this body (re-entrant-safe for nested handlers).
      // M4.5: an `async () => { … await … }` handler wraps its body in a
      // `Task { … }` so the synchronous SwiftUI action slot (`() -> Void`) can
      // launch async work. The `await` sub-expressions emit inside it.
      const isAsync = handler.async === true
      const bodyIndent = isAsync ? indent + 4 : indent + 2
      // An async handler whose body can let an error escape runs it inside the same `do`/`catch` a failing request
      // gets — the web reports it as an unhandled rejection and stops; so does this.
      const asyncMayThrow = isAsync && statementsThrowUncaught(inlinedStmts, _swiftThrowingFns)
      const lines = withBodyLocals(inlinedStmts, () =>
        withSwiftThrowCtx(asyncMayThrow ? 'do' : 'none', () => emitSwiftStmtLines(inlinedStmts, bodyIndent).join('\n')),
      )
      if (isAsync) {
        if (bodyAwaitsFallible(inlinedStmts, isThrowingPluginExpr) || asyncMayThrow) {
          return `{\n${pad}${SWIFT_TASK} {\n${pad}  do {\n${indentLines(lines, 4)}\n${pad}  } ${SWIFT_UNHANDLED_ASYNC}\n${pad}}\n${' '.repeat(indent)}}`
        }

        return `{\n${pad}${SWIFT_TASK} {\n${lines}\n${pad}}\n${' '.repeat(indent)}}`
      }

      return `{\n${lines}\n${' '.repeat(indent)}}`
    }
    // Round-1 audit fix: empty arrow body `() => {}` parses (see
    // parse.ts ArrowFunctionExpression) to `body: { kind: 'literal',
    // value: '' }`. Without this branch the emit is `{ "" }` — a
    // closure RETURNING an empty String, which is a type error in
    // Swift's `() -> Void` action slot (`Button("X") { "" }` would
    // fail swiftc). Emit a truly empty closure instead.
    if (handler.body.kind === 'literal' && handler.body.value === '') {
      return '{ }'
    }
    // M4.5: single-expression async handler (`async () => await x.method()`)
    // still needs the `Task { … }` async scope.
    if (handler.async === true) {
      const asyncMayThrow = exprCallsThrowing(handler.body, _swiftThrowingFns)
      const inner = withSwiftThrowCtx(asyncMayThrow ? 'do' : 'none', () => emitSwiftExpr(handler.body, indent))
      if (bodyAwaitsFallible(handler.body, isThrowingPluginExpr) || asyncMayThrow) {
        return `{ ${SWIFT_TASK} { do { ${inner} } ${SWIFT_UNHANDLED_ASYNC} } }`
      }

      return `{ ${SWIFT_TASK} { ${inner} } }`
    }

    return `{ ${swiftClosureResult(handler.body, indent)} }`
  }
  // Resolve the handler to a function-typed identifier if it is one,
  // accounting for the two common shapes in JSX handler position:
  //
  //   <Button onClick={onRemove}>      → bare identifier
  //   <Button onClick={props.onRemove}> → member access (props.X — the
  //                                       props-param is rewritten away
  //                                       at emit time, so the effective
  //                                       handler is `onRemove`)
  //
  // When the resolved name is in `_functionNames` (component-level
  // function decl OR function-typed prop), emit as a CALL inside the
  // trailing closure: `{ name() }`. Without this, Swift evaluates
  // `{ onRemove }` as a closure that RETURNS the function reference,
  // never calling it — the Button click becomes a silent no-op.
  // Closes the TodoMVC `Button("Remove") { onRemove }` trap.
  const resolved = resolveFunctionHandler(handler)
  if (resolved !== undefined) {
    const callee = emitSwiftExpr(handler, indent)
    // A throwing helper used directly as a handler: nothing can catch it there.
    if (handler.kind === 'identifier' && _swiftThrowingFns.has(resolved, handler)) {
      _pushSwiftEmitWarning(uncaughtThrowWarning(`The handler \`${resolved}\`, which can throw,`))
      return `{ try! ${callee}() }`
    }

    return `{ ${callee}() }`
  }

  return `{ ${emitSwiftExpr(handler, indent)}() }`
}

// Extract the body from an `emitSwiftAction` closure string
// (`{ body }` -> `body`). Used where the body must be embedded inside
// another closure — e.g. `Binding(set: { _ in <body> })`.
//
// ReDoS-safe by construction. The previous form stripped the braces with
// an unanchored trailing "zero-or-more-whitespace then brace then end"
// match, which re-scanned the run of whitespace from every start index —
// O(n^2) on a string of n trailing spaces with no closing brace
// (CodeQL js/polynomial-redos). The closure here is library-emitted Swift
// source derived from the `.tsx` input, so the input string is
// attacker-influenceable. This form strips the braces with single-char
// anchored matches (no quantifier) and lets the native, linear `.trim()`
// handle the surrounding whitespace — behaviourally identical
// (`emitSwiftAction` always returns a `{ ... }` closure, including `{ }`).
function stripSwiftClosureBody(closure: string): string {
  return closure.replace(/^\{/, '').replace(/\}$/, '').trim()
}

/**
 * The signal a `value` attribute binds through SwiftUI's `$signal` projection,
 * or `undefined` when the element needs a custom `Binding(get:set:)`.
 *
 * `value={sig}` binds two-way by itself, so a change handler is redundant ONLY
 * when it is absent or does exactly what the binding does (`(v) => sig.set(v)`).
 * Any other handler (`draft.set(t.trim())`, a second write, a call) must run on
 * every edit: projecting `$sig` dropped it on iOS while Compose ran it, a silent
 * divergence with no warning. Those handlers go through the `Binding` shape.
 *
 * The called read `value={sig()}` with exactly that setter is the same binding,
 * so it projects too: both spellings emit `$sig`. Without a handler the called
 * read stays a read (nothing writes the signal back), so it does not project.
 */
function swiftProjectedSignal(value: ExprIR, handler: ExprIR | undefined): string | undefined {
  const called =
    value.kind === 'call' && value.args.length === 0 && value.optional !== true && value.callee.kind === 'identifier'
  const ref = value.kind === 'identifier' ? value : called ? value.callee : undefined
  if (ref?.kind !== 'identifier' || !isStateRef(ref)) return undefined
  const name = ref.name
  if (handler === undefined) return called ? undefined : name
  // A handler passed by reference whose callee takes the value arrives here as
  // `(newValue) => save(newValue)` (swiftValueChangeEvent), so it takes the
  // Binding below. A zero-parameter function reference (`onChange={props.onToggle}`)
  // must run too, as it does on Android and the web, so it takes the Binding
  // (`set: { _ in onToggle() }`). Any other reference keeps the projection on a
  // bare signal and the Binding on the called read.
  if (handler.kind !== 'arrow') return called || resolveFunctionHandler(handler) !== undefined ? undefined : name
  if (handler.params.length !== 1) return undefined
  const body = stripSwiftClosureBody(emitSwiftAction(handler, 0))

  return body === `${swiftIdent(name)} = ${swiftIdent(handler.params[0]!)}` ? name : undefined
}

/**
 * Resolve a handler expression to a function-typed identifier name,
 * if it is one. Handles bare identifiers AND props-member accesses
 * (`props.onRemove` where `props` is the active component's first
 * parameter binding name).
 */
function resolveFunctionHandler(handler: ExprIR): string | undefined {
  if (handler.kind === 'identifier' && isFunctionInScope(handler.name, handler)) {
    return handler.name
  }
  if (
    handler.kind === 'member' &&
    handler.object.kind === 'identifier' &&
    isPropsRef(handler.object) &&
    isFunctionInScope(handler.property)
  ) {
    return handler.property
  }

  return undefined
}

function emitSwiftFor(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // <For each={items} by={(i) => i.id}>{(item) => <Text>{item.label}</Text>}</For>
  // → ForEach(items, id: \.id) { item in ...body... }
  const each = e.attrs.find((a) => a.kind === 'attr' && a.name === 'each') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const by = e.attrs.find((a) => a.kind === 'attr' && a.name === 'by') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const renderArrow = e.children.find((c) => c.kind === 'expr' && c.expr.kind === 'arrow') as
    | Extract<ChildIR, { kind: 'expr' }>
    | undefined

  const items = each ? emitSwiftSignalRead(each.value) : 'items'
  // `by` keying: a member body ((i) => i.id) → key path \.id; an IDENTITY
  // body ((n) => n, the plain-string-list shape) → \.self (String/Int are
  // Hashable) — pre-fix extractMemberPath silently fell back to \.id for
  // the identity lambda, an uncompilable SILENT mis-emit ("value of type
  // 'String' has no member 'id'"). Any OTHER by-shape (computed keys) has
  // no Swift KeyPath analog → NAMED warning + the \.id fallback so swiftc
  // names the site (never silent).
  let idKey = 'id'
  if (by && by.value.kind === 'arrow') {
    const b = by.value
    if (b.body !== undefined && b.body.kind === 'identifier' && b.params[0] === b.body.name) {
      idKey = 'self'
    } else if (b.body !== undefined && b.body.kind === 'member') {
      idKey = swiftIdent(b.body.property)
    } else {
      _emitWarnings.push(
        `<For by={…}>: only an identity key ((x) => x) or a member key ((x) => x.field) lowers to a SwiftUI ForEach id — this by-callback matches neither; emitting id: \\.id which likely fails to compile. Key on a field or the element itself.`,
      )
    }
  } else if (by) {
    // `by` present but NOT an arrow (`by={keyFn}`) — the block above is
    // skipped and `idKey` silently keeps 'id'. Same silent-fallback hole as
    // the missing-`by` case below, one guard over.
    _emitWarnings.push(
      `<For by={…}>: only an inline arrow lowers to a SwiftUI ForEach id — a function REFERENCE has no KeyPath analog; emitting id: \\.id which likely fails to compile. Inline the key ((x) => x.field).`,
    )
  } else {
    // No `by` at all. Resolve the ELEMENT type and key on the element itself
    // when it is a primitive — see `resolveForElementKey` for why an
    // unresolvable element stays silent.
    const elemT = each ? inferType(unwrapAccessorArrow(each.value), _activeInferCtx) : undefined
    const verdict = resolveForElementKey(
      elemT?.kind === 'array' ? elemT.element : undefined,
      _activeInferCtx.structs,
    )
    if (verdict.kind === 'self') idKey = 'self'
    else if (verdict.kind === 'no-id')
      _emitWarnings.push(forMissingByWarning(verdict.what, 'swift'))
  }
  const rowT = each ? inferType(unwrapAccessorArrow(each.value), _activeInferCtx) : undefined
  const rowElem = rowT?.kind === 'array' ? rowT.element : undefined
  const idPath = keyOfRowIsAny(rowElem, by?.value, _activeInferCtx) ? `${idKey}.pyreonKey` : idKey

  if (!renderArrow || renderArrow.expr.kind !== 'arrow') {
    return `ForEach(${items}, id: \\.${idPath}) { _ in EmptyView() }`
  }
  const param = (renderArrow.expr as Extract<ExprIR, { kind: 'arrow' }>).params[0] ?? 'item'
  const body = (renderArrow.expr as Extract<ExprIR, { kind: 'arrow' }>).body
  const pad = ' '.repeat(indent + 2)
  // Seed the ROW param with the element type for the body emit. Without it
  // every type-dependent lowering inside a `<For>` body saw the row as
  // `unknown` — the load-bearing case being `.length`, where an unknown
  // receiver silently picks `.count` (grapheme clusters) over `.utf16.count`
  // (UTF-16 units), so `<For each={names}>{(v) => v.length}` over a
  // `string[]` answered 3 on iOS where web and Android answer 4. Same
  // save/restore idiom as the `Array.from({length})` index-param seeding.
  const hadRow = _activeInferCtx.locals.has(param)
  const prevRow = _activeInferCtx.locals.get(param)
  if (rowElem !== undefined) _activeInferCtx.locals.set(param, rowElem)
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
      () => forRowBodySwift(renderArrow.expr as Extract<ExprIR, { kind: 'arrow' }>, body, indent),
    )
  } finally {
    if (rowElem !== undefined) {
      if (hadRow) _activeInferCtx.locals.set(param, prevRow!)
      else _activeInferCtx.locals.delete(param)
    }
  }

  return `ForEach(${items}, id: \\.${idPath}) { ${swiftIdent(param)} in\n${pad}${bodyText}\n${' '.repeat(indent)}}`
}

/**
 * A `<For>` row's content. An expression body emits as before; a BLOCK body
 * (`(r) => { const x = …; return <Text>{x}</Text> }`) is planned into
 * view-builder statements (`planViewBlock`, the render-prop callbacks' shape)
 * — it used to emit the arrow's empty `body` sentinel, a row rendering `""`,
 * with no warning. A block with no view-builder spelling is named and emits
 * an `EmptyView()`.
 */
function forRowBodySwift(
  arrow: Extract<ExprIR, { kind: 'arrow' }>,
  body: ExprIR,
  indent: number,
): string {
  if (arrow.stmts === undefined || arrow.stmts.length === 0) return emitSwiftExpr(body, indent + 2)
  const block = planViewBlock(arrow.stmts)
  if (block === null) {
    const w = forBlockBodyWarning()
    if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
    return 'EmptyView()'
  }

  return emitSwiftViewBlock(block, indent + 2)
    .join('\n')
    .trimStart()
}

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

function pushEmitWarning(w: string): void {
  if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
}

/** A tag the user (or a styled/rocketstyle/attrs factory) defined — its view-typed props lower as slot parameters. */
function isUserComponentSwift(e: JsxElementIR): boolean {
  return isAppComponentSwift(e) || (isOfApp(e) && isPluginElement(e.tag, _pluginScope))
}

function emitSwiftShow(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // <Show when={visible}>{children}</Show> → if visible { ...children... }
  const when = e.attrs.find((a) => a.kind === 'attr' && a.name === 'when') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  // Same optional-truthiness lowering as the ternary / `&&`: `<Show when={t}>`
  // where `t` is OPTIONAL → `if t != nil { … }` (and `when={!t}` → `if t == nil
  // { … }`), not the bare `if t` swiftc rejects as a non-Bool condition. Uses
  // the accessor-aware `emitSwiftSignalRead` as the operand emitter.
  const whenExpr = when ? unwrapAccessorArrow(when.value) : undefined
  const cond = whenExpr ? swiftCondition(whenExpr, emitSwiftSignalRead) : 'true'
  const pad = ' '.repeat(indent + 2)
  const body = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
  // `fallback` → the `else` branch. Reading it here (not just `when`) is the
  // whole fix: the attr used to vanish with no diagnostic. The condition is the
  // same expression, so the fallback toggles with the signal exactly as the
  // children do.
  const fb = classifyFallback('Show', e.attrs)
  if (fb.kind === 'unsupported') pushEmitWarning(fb.warning)
  if (fb.kind === 'view') {
    const fbBody = fb.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
    return `if ${cond} {\n${body}\n${' '.repeat(indent)}} else {\n${fbBody}\n${' '.repeat(indent)}}`
  }

  return `if ${cond} {\n${body}\n${' '.repeat(indent)}}`
}

/**
 * Phase 5 — `<Transition show={cond}>children</Transition>` → an animated
 * show-gate. SwiftUI has no CSS-class transition system, so the web-only
 * `enter`/`enterFrom`/`leave`/… class props are ignored; the native
 * translation animates the children's insertion/removal with the platform
 * animation system. v1 uses a `.transition(.opacity)` fade driven by an
 * `.animation(.default, value:)` on a stable `ZStack` container (the
 * conditional itself can't carry the value-driver — it isn't stable across
 * the flip). Mirrors the Compose `AnimatedVisibility` shape.
 */
/**
 * Phase 5 — graceful emit for walled tags (Suspense / ErrorBoundary /
 * KeepAlive). SwiftUI has no native equivalent for any of these:
 *   - Suspense needs an async-render-suspend mechanism
 *   - ErrorBoundary needs render-time try/catch
 *   - KeepAlive needs a state-cache across unmount
 *
 * Instead of emitting a FAKE `Suspense(fallback: …) { … }` identifier
 * (no such SwiftUI type → cryptic "unresolved identifier" at swiftc),
 * we wrap the children in a single `Group { … }` (the SwiftUI-idiomatic
 * neutral container) and prefix a comment naming the limitation. The
 * happy path renders the inner content; the fallback / cache behaviour
 * is inert until a runtime-model design lands.
 */
/**
 * Phase 2 — real `<Suspense fallback={X}>` emit (loading-state
 * semantic). Emits an INLINE `Group { if <pending> { fallback } else
 * { children } }` where `<pending>` ORs every `useFetch` container's
 * `.isPending` in the component. The condition is read DIRECTLY in the
 * component body so SwiftUI's Observation tracks the dependency on THIS
 * view and re-renders when the fetch settles — passing the same value
 * as an argument to a child wrapper struct does NOT reliably establish
 * that tracking (a device-found subtlety; the earlier
 * `PyreonSuspenseWrapper` child-struct approach was abandoned for it).
 *
 *   <Suspense fallback={<Spinner/>}>
 *     <Content/>
 *   </Suspense>
 *
 * emits as
 *
 *   Group {
 *     if quotes.isPending {
 *       Spinner()
 *     } else {
 *       Content()
 *     }
 *   }
 *
 * No fetch in the component → condition is `false` (content always
 * shows). Bail to walled emit + warning if no fallback prop is present
 * (the contract is "fallback OR no point" — a Suspense with no
 * fallback is just a Group wrapper).
 */
function emitSwiftSuspense(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const fallbackAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'fallback') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!fallbackAttr) {
    // No fallback → fall back to walled emit (children-only render).
    return emitSwiftWalledTagAsChildren(e, indent, 'Suspense')
  }
  const fbPlan = classifyFallback('Suspense', e.attrs)
  if (fbPlan.kind !== 'view') {
    if (fbPlan.kind === 'unsupported') {
      _emitWarnings.push(
        '<Suspense fallback={…}> on Swift target: only JSX-literal fallback is supported in v1 (e.g. `fallback={<Spinner/>}`). Falling back to walled emit.',
      )
    }

    return emitSwiftWalledTagAsChildren(e, indent, 'Suspense')
  }
  const fallbackChildren = fbPlan.children
  // Real semantics (Phase 2), emitted INLINE — NOT via a child wrapper
  // struct. The fallback shows while ANY useFetch container in the
  // component is pending. Critically the `isLoading` condition is read
  // DIRECTLY in the component's body (`if <fetch>.isPending`), so
  // SwiftUI's Observation tracks the dependency on THIS view and
  // re-renders when the fetch settles. Passing the same value as an
  // argument to a child View does NOT reliably establish that tracking
  // (the child reads its own stored Bool, not the @Observable) — a
  // device-found subtlety. No fetch → `false` (content always shows).
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const childrenBody = e.children
    .map((c) => inner + '    ' + emitSwiftChild(c, indent + 6))
    .join('\n')
  const fallbackBody = fallbackChildren
    .map((c) => inner + '    ' + emitSwiftChild(c, indent + 6))
    .join('\n')
  const isLoading =
    _asyncDeclsSwift.length > 0
      ? _asyncDeclsSwift.map((d) => asyncStateSwift(d, indent).pending).join(' || ')
      : 'false'
  // Group wraps the if/else so it's a single View in any context.
  return (
    `Group {\n` +
    `${inner}  if ${isLoading} {\n` +
    `${fallbackBody}\n` +
    `${inner}  } else {\n` +
    `${childrenBody}\n` +
    `${inner}  }\n` +
    `${p}}`
  )
}

/**
 * Gap 3 PR-3.3 — real `<ErrorBoundary fallback={X}>` emit (structural
 * boundary primitive). SwiftUI has no try/catch around View body
 * construction, so v1 ships the boundary infrastructure: children
 * render by default; the wrapper holds `@State hasError` that can be
 * flipped to swap to fallback.
 *
 *   <ErrorBoundary fallback={<ErrorView/>}>
 *     <RiskyContent/>
 *   </ErrorBoundary>
 *
 * emits as
 *
 *   Group {
 *     if quotes.error != nil {
 *       ErrorView()
 *     } else {
 *       RiskyContent()
 *     }
 *   }
 *
 * The `<cond>` ORs every `useFetch` container's `.error != nil` in the
 * component, read INLINE in the body so SwiftUI Observation tracks it
 * (same device-found requirement as Suspense). This is honestly less
 * than the web's auto-catch-thrown-render semantic (which native can't
 * deliver), but a failed fetch's error DOES drive the fallback. No
 * fetch → `false` (content always shows).
 *
 * Bails to walled emit + warning when no `fallback` prop is present
 * (a no-fallback ErrorBoundary is just a Group wrapper).
 */
function emitSwiftErrorBoundary(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const fallbackAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'fallback') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!fallbackAttr) {
    return emitSwiftWalledTagAsChildren(e, indent, 'ErrorBoundary')
  }
  const fbPlan = classifyFallback('ErrorBoundary', e.attrs)
  if (fbPlan.kind !== 'view') {
    if (fbPlan.kind === 'unsupported') {
      _emitWarnings.push(
        '<ErrorBoundary fallback={…}> on Swift target: only JSX-literal fallback is supported in v1 (e.g. `fallback={<ErrorView/>}`). Falling back to walled emit.',
      )
    }

    return emitSwiftWalledTagAsChildren(e, indent, 'ErrorBoundary')
  }
  const fallbackChildren = fbPlan.children
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const hasError =
    _asyncDeclsSwift.length > 0
      ? _asyncDeclsSwift.map((d) => asyncStateSwift(d, indent).error).join(' || ')
      : 'false'
  // Inline (see emitSwiftSuspense) — the @Observable .error read must be
  // in the component body to be tracked; a child-wrapper arg isn't.
  const childrenBody = e.children
    .map((c) => inner + '    ' + emitSwiftChild(c, indent + 6))
    .join('\n')
  const fallbackBody = fallbackChildren
    .map((c) => inner + '    ' + emitSwiftChild(c, indent + 6))
    .join('\n')

  return (
    `Group {\n` +
    `${inner}  if ${hasError} {\n` +
    `${fallbackBody}\n` +
    `${inner}  } else {\n` +
    `${childrenBody}\n` +
    `${inner}  }\n` +
    `${p}}`
  )
}

/**
 * Gap 3 PR-3.4 — real `<KeepAlive when={X}>` emit (visibility-
 * preservation semantic). SwiftUI's `if cond { child }` would unmount
 * the child when `cond` flips false — losing all child state. v1
 * emits a wrapper that keeps the children mounted across `when`
 * toggles, hidden via opacity + hit-testing disabled when off. The
 * children's `@State` / `@StateObject` survive intact across toggles
 * — the closest faithful translation of the web KeepAlive contract.
 *
 *   <KeepAlive when={isActive}>
 *     <ExpensiveChild/>
 *   </KeepAlive>
 *
 * emits as
 *
 *   PyreonKeepAliveWrapper(when_: isActive) {
 *     ExpensiveChild()
 *   }
 *
 * Falls back to walled emit when no `when` prop (the no-flag shape
 * means "always show" — equivalent to inlining the children).
 */
function emitSwiftKeepAlive(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const whenAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'when') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  if (!whenAttr) {
    return emitSwiftWalledTagAsChildren(e, indent, 'KeepAlive')
  }
  _needsSwiftKeepAliveWrapper = true
  const whenExpr = emitSwiftSignalRead(unwrapAccessorArrow(whenAttr.value))
  const inner = ' '.repeat(indent + 2)
  const p = ' '.repeat(indent)
  const childrenBody = e.children
    .map((c) => inner + '  ' + emitSwiftChild(c, indent + 4))
    .join('\n')

  return `PyreonKeepAliveWrapper(when_: ${whenExpr}) {\n` + `${childrenBody}\n` + `${p}}`
}

/**
 * Helper struct emitted once at module scope when any KeepAlive
 * site is encountered. Once the children have been shown once,
 * they stay in the View tree across `when_` toggles — hidden via
 * opacity + hit-testing disabled when off. Children's @State
 * survives intact.
 */
const SWIFT_KEEP_ALIVE_WRAPPER = `@available(iOS 17.0, macOS 14.0, *)
private struct PyreonKeepAliveWrapper<Content: View>: View {
    let when_: Bool
    let content: () -> Content
    @State private var hasShown = false
    init(when_: Bool, @ViewBuilder content: @escaping () -> Content) {
        self.when_ = when_
        self.content = content
    }
    var body: some View {
        Group {
            if when_ || hasShown {
                content()
                    .opacity(when_ ? 1 : 0)
                    .allowsHitTesting(when_)
                    .onAppear { hasShown = true }
            }
        }
    }
}`

let _needsSwiftKeepAliveWrapper = false

/** The functions that can throw (throw-lowering.ts), asked where a name is written. */
const _swiftThrowingFns = new ThrowingScopes(ownerHere)
/** Callbacks of a rethrowing array method that keep the enclosing throw context (`case 'call'`). */
const _swiftRethrowingArrows = _swiftThrowingFns.rethrowing
/**
 * Whether the statement being emitted may throw: inside a `throws` helper, inside a `do` body, or neither (a closure
 * that cannot throw — an event handler, an effect, a callback). Saved and restored around every scope that changes it.
 */
let _swiftThrowCtx: 'none' | 'throws' | 'do' = 'none'
let _needsSwiftThrown = false

/** Whether the file has effects that start one another (`effect-ring.ts`). */
let _needsSwiftSameReads = false
/** Calls already being wrapped in `try`, so the re-entrant emit of the same call produces the bare form. */
const _swiftTryWrapping = new WeakSet<ExprIR>()

/** Run `fn` with the throw context set to `ctx`, restoring the previous one. */
function withSwiftThrowCtx<T>(ctx: 'none' | 'throws' | 'do', fn: () => T): T {
  const prev = _swiftThrowCtx
  _swiftThrowCtx = ctx
  try {
    return fn()
  } finally {
    _swiftThrowCtx = prev
  }
}

/**
 * Escape-hatch primitive emit (`<NativeIOS>` / `<NativeAndroid>` / `<Web>`).
 * `matched` = this branch targets the Swift platform (i.e. `<NativeIOS>`):
 * emit its children as the platform-specific subtree. Otherwise it's an
 * other-platform branch (`<Web>` / `<NativeAndroid>`) → render nothing
 * (`EmptyView()`), so the source's web / Android content is dropped from
 * the iOS build. Children are emitted concatenated (ViewBuilder context),
 * mirroring the walled-tag helper.
 */
function emitSwiftEscapeHatch(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  matched: boolean,
): string {
  if (!matched || e.children.length === 0) return 'EmptyView()'
  const inner = ' '.repeat(indent + 2)
  return e.children
    .map((c) => inner + emitSwiftChild(c, indent + 2))
    .join('\n')
    .trimStart()
}

function emitSwiftWalledTagAsChildren(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  tag: 'Suspense' | 'ErrorBoundary' | 'KeepAlive',
): string {
  const inner = ' '.repeat(indent + 2)
  const body = e.children.map((c) => inner + emitSwiftChild(c, indent + 2)).join('\n')
  const p = ' '.repeat(indent)
  const limitation =
    tag === 'Suspense'
      ? 'no async-render-suspend on SwiftUI'
      : tag === 'ErrorBoundary'
        ? 'no render-time try/catch on SwiftUI'
        : 'no native state-cache across unmount on SwiftUI'
  // Phase 3 native-readiness gap fix (2026-06-05): surface dropped
  // feature-bearing props as user-visible warnings. The walled emit
  // STILL renders children — apps' inner content always shows — but
  // the dropped fallback / error-handler / cache contract is now LOUD
  // at compile time instead of silent. Same pattern #1235 used for
  // useLoaderData.
  //
  // Feature-bearing prop catalog per walled tag (web-source shape):
  //   <Suspense fallback={X}>      — fallback is the dropped feature
  //   <ErrorBoundary fallback={X}> — same
  //   <KeepAlive when={X}>         — when toggles cache, dropped
  // The check is for ANY attr presence — boolean / accessor / literal
  // all qualify because all communicate user intent that the dropped
  // emit can't honor.
  const droppableProps =
    tag === 'Suspense' || tag === 'ErrorBoundary' ? ['fallback'] : ['when', 'include', 'exclude']
  const droppedAttrs = e.attrs
    .filter((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr')
    .map((a) => a.name)
    .filter((name) => droppableProps.includes(name))
  if (droppedAttrs.length > 0) {
    _emitWarnings.push(
      `<${tag}> on Swift target: dropped prop(s) [${droppedAttrs.join(', ')}] — ` +
        `${limitation}; children render but ${
          tag === 'Suspense'
            ? 'fallback never shows during async loads'
            : tag === 'ErrorBoundary'
              ? 'fallback never shows on render errors'
              : 'cache behaviour is inert (children re-create on every mount)'
        }. Use a per-target adapter (Layer 4: <NativeIOS>) for full semantic parity.`,
    )
  }

  return (
    `// [Pyreon] <${tag}> unsupported on iOS — rendering children only (${limitation}); fallback / cache behaviour inert.\n` +
    `${p}Group {\n${body}\n${p}}`
  )
}

/** CSS-easing → SwiftUI Animation factory. `duration` is SECONDS here
 * (converted from the ms prop). A duration with no easing takes
 * `.easeInOut` — the closest analog of CSS's default `ease`. */
function swiftAnimationFor(
  durationMs: number | undefined,
  easing: string | undefined,
  bounce = 0,
): string {
  if (durationMs === undefined && easing === undefined) return '.default'
  const secs = ((durationMs ?? 300) / 1000).toString()
  // `spring`: SwiftUI's own definition is the cross-target one (the duration
  // is the response, `bounce` the overshoot), so this is a direct spelling.
  if (easing === 'spring') return `.spring(duration: ${secs}, bounce: ${transitionBounce(bounce)})`
  const fn =
    easing === 'linear'
      ? 'linear'
      : easing === 'ease-in'
        ? 'easeIn'
        : easing === 'ease-out'
          ? 'easeOut'
          : 'easeInOut'

  return `.${fn}(duration: ${secs})`
}

/**
 * Map a `<Transition name>` to a SwiftUI transition.
 *
 * `name` is the Vue-style prop `@pyreon/runtime-dom`'s Transition already
 * honours on the web (it derives `${name}-enter-from` and friends), and
 * `@pyreon/kinetic` ships presets under the same vocabulary. That makes it the
 * one shape an author can write ONCE: the web resolves it to CSS classes, and
 * this resolves it to the platform's own transition.
 *
 * Before this, the emit ignored `name` entirely and every transition became a
 * fade. An author who wrote a slide-up got a fade on device, silently — the
 * animation ran, so nothing looked broken enough to investigate.
 *
 * An UNKNOWN name falls back to `.opacity`, which is the previous behaviour:
 * a custom CSS animation has no native translation, and a fade is a better
 * answer than refusing to compile.
 */
function swiftTransitionForName(name: string | undefined): string {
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
      return '.scale.combined(with: .opacity)'
    // The edge is where the content comes FROM, so a "slide-up" (content
    // rising into place) inserts from the BOTTOM.
    case 'slideup':
      return '.move(edge: .bottom).combined(with: .opacity)'
    case 'slidedown':
      return '.move(edge: .top).combined(with: .opacity)'
    case 'slideleft':
      return '.move(edge: .trailing).combined(with: .opacity)'
    case 'slideright':
      return '.move(edge: .leading).combined(with: .opacity)'
    default:
      return '.opacity'
  }
}

function emitSwiftTransition(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const show = e.attrs.find((a) => a.kind === 'attr' && a.name === 'show') as
    | Extract<AttrIR, { kind: 'attr' }>
    | undefined
  const cond = show ? emitSwiftSignalRead(unwrapAccessorArrow(show.value)) : 'true'
  // Animation CONFIG (v1): `duration` (ms, static literal) + `easing`
  // (linear | ease-in | ease-out | ease-in-out). Absent props emit the
  // byte-identical `.default` shape shipped since M2.7. A non-literal
  // duration warns + falls back to default (the useWebSocket literal rule —
  // a native animation spec must be static).
  const durRaw = readStaticAttr(e, 'duration')
  const easeRaw = readStaticAttr(e, 'easing')
  const durAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'duration')
  if (durAttr !== undefined && typeof durRaw !== 'number') {
    _emitWarnings.push(
      `<Transition duration>: must be a static number of milliseconds; got a non-literal — falling back to the default animation.`,
    )
  }
  const nameRaw = readStaticAttr(e, 'name')
  // A name with no native translation still falls back to a fade — the right
  // behaviour — but SAY SO. The web runs the author's CSS and the device
  // fades, and a fade that played leaves no symptom to investigate.
  const nameWarning = unknownTransitionPresetWarning(
    typeof nameRaw === 'string' ? nameRaw : undefined,
  )
  if (nameWarning !== undefined) _emitWarnings.push(nameWarning)
  const swiftTransition = swiftTransitionForName(typeof nameRaw === 'string' ? nameRaw : undefined)
  const duration = typeof durRaw === 'number' ? durRaw : undefined
  const easing = typeof easeRaw === 'string' ? easeRaw : undefined
  // ASYMMETRIC timing — `enterDuration`/`leaveDuration` (+ easings), each
  // falling back to the symmetric `duration`/`easing`. A quick enter with a
  // slow leave is the common real shape and had no vocabulary on any target.
  //
  // SwiftUI expresses it with `.asymmetric(insertion:removal:)`, each side
  // carrying its OWN `.animation(...)`. That is why the symmetric case keeps
  // emitting the container-level `.animation(_:value:)` byte-identically:
  // per-side animations only exist inside a transition, and rewriting the
  // symmetric shape would churn every already-proven emit.
  const enterDurRaw = readStaticAttr(e, 'enterDuration')
  const leaveDurRaw = readStaticAttr(e, 'leaveDuration')
  const enterEaseRaw = readStaticAttr(e, 'enterEasing')
  const leaveEaseRaw = readStaticAttr(e, 'leaveEasing')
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
  const bounce = readTransitionBounce(e, readStaticAttr(e, 'bounce'), (m) => _emitWarnings.push(m))
  const anim = swiftAnimationFor(duration, easing, bounce)
  const inner = ' '.repeat(indent + 6)
  const body = e.children.map((c) => inner + emitSwiftChild(c, indent + 6)).join('\n')
  const p = ' '.repeat(indent)
  // The generic modifier tail. Every specialized emitter has to apply it
  // itself, and this one did not — so `data-testid` and both a11y props were
  // dropped, on both targets. Applied to the outer ZStack, which is the stable
  // host: putting it on the inner Group would make the identifier come and go
  // with `show`, and a device test would see it flicker rather than exist.
  const tTail = emitSwiftLayoutModifiers(e)
  if (asymmetric) {
    // Both sides carry the PRESET, not a hard-coded fade. `swiftTransition`
    // always starts with `.` (`.opacity`, `.scale.combined(with: .opacity)`,
    // `.move(edge: …)…`), so prefixing `AnyTransition` gives the explicit
    // receiver the per-side `.animation(_:)` needs. This used to emit
    // `AnyTransition.opacity` unconditionally, so adding `enterDuration` to a
    // `name="slideUp"` transition silently turned it into a fade on iOS while
    // Android kept the slide.
    const insertion = swiftAnimationFor(enterDur ?? duration, enterEase ?? easing, bounce)
    const removal = swiftAnimationFor(leaveDur ?? duration, leaveEase ?? easing, bounce)
    return (
      `ZStack {\n` +
      `${p}  if ${cond} {\n` +
      `${p}    Group {\n${body}\n${p}    }\n` +
      `${p}      .transition(.asymmetric(\n` +
      `${p}        insertion: AnyTransition${swiftTransition}.animation(${insertion}),\n` +
      `${p}        removal: AnyTransition${swiftTransition}.animation(${removal})\n` +
      `${p}      ))\n` +
      `${p}  }\n` +
      // NO container `.animation(_:value:)` here, unlike the symmetric branch
      // below: `AnyTransition.animation(_:)` is self-contained — each side
      // carries its own curve — so an ambient animation would be redundant and
      // would also apply to unrelated property changes on this container.
      // (I first added one on the theory that a transition needs an ambient
      // trigger scope; bisecting it out proved that wrong, so it is not here.)
      `${p}}` +
      tTail
    )
  }

  return (
    `ZStack {\n` +
    `${p}  if ${cond} {\n` +
    `${p}    Group {\n${body}\n${p}    }\n` +
    `${p}      .transition(${swiftTransition})\n` +
    `${p}  }\n` +
    `${p}}\n` +
    `${p}.animation(${anim}, value: ${cond})` +
    tTail
  )
}

/**
 * Phase 5.3 — `<TransitionGroup>{children}</TransitionGroup>` → an animated
 * list container. TransitionGroup's web contract is "animate the enter/leave
 * of a KEYED list" — its child is typically a `<For each={items}>`. SwiftUI
 * animates `ForEach` insert/remove with the default transition when the
 * container carries an `.animation(.default, value:)` keyed on the list.
 *
 * We render the children inside a `VStack` and drive the animation off the
 * For child's `each` signal (the list whose mutation triggers the
 * enter/leave). When no For child is present there is nothing whose change
 * could animate, so the container renders plain — honest no-op rather than a
 * value-less `.animation` that SwiftUI deprecates. Mirror of the Compose
 * `Modifier.animateContentSize()` shape (which needs no explicit driver).
 */
function emitSwiftTransitionGroup(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const p = ' '.repeat(indent)
  const inner = ' '.repeat(indent + 2)
  const body = e.children.map((c) => inner + emitSwiftChild(c, indent + 2)).join('\n')
  // Start-aligned like every other column the emit draws (#4482).
  const container = `VStack(alignment: .leading) {\n${body}\n${p}}`
  const driver = findForEachDriverSwift(e)
  // Drive the animation off the list's `.count`, NOT the list itself:
  // SwiftUI's `.animation(_:value:)` requires an `Equatable` value, and the
  // list element (a PMTC-emitted struct like `Todo`) does NOT conform to
  // `Equatable` — `.animation(.default, value: theList)` fails to compile with
  // "referencing instance method 'animation(_:value:)' on 'Array' requires that
  // 'Todo' conform to 'Equatable'". `.count` is `Int` (Equatable) and changes
  // exactly on enter/leave — which IS `<TransitionGroup>`'s documented contract
  // ("animate the enter/leave of a keyed list"). Device-found: the string-match
  // R2 test never compiled the emit, so the uncompilable form shipped; a real
  // `xcodebuild` (M2.8 device-assertion) surfaced it.
  return driver !== undefined
    ? `${container}\n${p}.animation(.default, value: ${driver}.count)`
    : container
}

/**
 * Find the `each` list signal of a direct `<For>` child, emitted as a Swift
 * read — the value that drives a `<TransitionGroup>`'s list animation.
 * Returns undefined when no For child is present (static content — nothing
 * to animate).
 */
function findForEachDriverSwift(e: Extract<ExprIR, { kind: 'jsx-element' }>): string | undefined {
  for (const c of e.children) {
    if (c.kind !== 'expr' || c.expr.kind !== 'jsx-element' || c.expr.tag !== 'For') continue
    const each = c.expr.attrs.find((a) => a.kind === 'attr' && a.name === 'each') as
      | Extract<AttrIR, { kind: 'attr' }>
      | undefined
    if (each) return emitSwiftSignalRead(each.value)
  }

  return undefined
}

// ============================================================================
// Phase B — canonical multi-platform primitive emit functions.
//
// Each function reads canonical Pyreon props (per `@pyreon/primitives`)
// and emits the idiomatic SwiftUI shape for the target. Token
// resolution (padding/gap/color/etc.) routes through the shared
// `canonical-primitives.ts` helpers so iOS + Android stay in lockstep.
// ============================================================================

/**
 * Extract a static-attr value as a known type, ignoring spreads.
 * Returns undefined when the prop isn't present or isn't a static literal.
 */
function readStaticAttr(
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
      // Const-ref: `src={API_URL}` where API_URL is a module-level
      // `const` string/number/boolean binding. Resolve it to its
      // literal so naming a constant works as well as inlining it.
      // So does a component's own const. Any other name (a parameter,
      // a local, a prop) → undefined → existing "needs static" path.
      if (a.value.kind === 'identifier') {
        const resolved = constLiteral(a.value)
        if (resolved !== undefined) return resolved
      }
    }
  }

  return undefined
}

/**
 * Read an attr as an emitted Swift STRING EXPRESSION — the dynamic
 * companion to `readStaticAttr` for string-slot modifiers
 * (`.accessibilityIdentifier(...)` / `.accessibilityLabel(...)` accept
 * any String expr, not just literals). A literal / resolvable const
 * emits the quoted literal; a TEMPLATE emits the native interpolated
 * string; any other expression interpolates (`"\(expr)"` — matches JS
 * string coercion). Pre-fix these attrs were read via `readStaticAttr`
 * only, so a dynamic testid/label (`data-testid={\`row-\${i}\`}`) was
 * SILENTLY DROPPED — the a11y/e2e-critical shape inside For rows.
 */
function readStringAttrExpr(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
  indent: number,
): string | undefined {
  const stat = readStaticAttr(e, name)
  if (stat !== undefined) return swiftStr(String(stat))
  for (const a of e.attrs) {
    if (a.kind === 'attr' && a.name === name) {
      if (a.value.kind === 'template') return emitSwiftExpr(a.value, indent)
      return `"\\(${emitSwiftExpr(a.value, indent)})"`
    }
  }

  return undefined
}

/**
 * Resolve a STYLING attr (`gap`/`padding*`/`background`/`radius`) to
 * emitted Swift source. Static (literal / resolvable const) → the
 * resolved token; TERNARY OF TWO LITERALS → a native conditional with
 * both branches compile-resolved (`(dense ? 8 : 16)`); any other
 * dynamic value → NAMED warning + undefined (pre-fix the whole
 * modifier was SILENTLY dropped — zero warnings).
 */
function swiftStylingValue(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
  resolve: (v: string | number) => string | number,
): string | undefined {
  const stat = readStaticAttr(e, name)
  if (typeof stat === 'number' || typeof stat === 'string') return String(resolve(stat))
  const dyn = classifyDynamicStylingAttr(e, name)
  if (dyn.kind === 'ternary') {
    const cond = swiftCondition(dyn.cond, (x) => emitSwiftExpr(x, 0))
    return `(${cond} ? ${resolve(dyn.a)} : ${resolve(dyn.b)})`
  }
  if (dyn.kind === 'dynamic') {
    _emitWarnings.push(
      `<${e.tag} ${name}={…}>: styling tokens resolve at COMPILE time — a fully-dynamic ${name} has no native lowering (it was silently dropped before). Use a fixed token, or a ternary of two literal tokens (${name}={cond ? "sm" : "lg"}).`,
    )
  }

  return undefined
}

/**
 * Tags that emit a plain SwiftUI layout CONTAINER (VStack / HStack /
 * ZStack / ScrollView). Used by the `data-testid` emit: containers
 * need `.accessibilityElement(children: .contain)` for their
 * identifier to be XCUITest-queryable. Canonical vocabulary + the
 * legacy SwiftUI-flavored tags (still accepted per the additive
 * migration contract).
 */
const SWIFT_CONTAINER_TAGS = new Set([
  // The navigation primitives WRAP their content, so a bare identifier on
  // them would be flattened out of the accessibility tree like a VStack's.
  'Tabs',
  'Split',
  'Stack',
  'Inline',
  'Layer',
  'Scroll',
  'VStack',
  'HStack',
  'ZStack',
  'ScrollView',
  // PyreonGesture WRAPS its content, so SwiftUI flattens it out of the
  // accessibility tree exactly like a plain stack.
  'Gesture',
  // PyreonCanvas is a ZStack.
  'Canvas',
])

/**
 * The {@link TransformProps} (`translateX` / `translateY` / `scale` /
 * `rotate`) as SwiftUI render-transform modifiers, in the fixed cross-target
 * order: rotate, then scale, then translate (`.offset` last so a translation is
 * NOT multiplied by the scale — CSS `translate() scale() rotate()`).
 *
 * Every value is wrapped in a numeric conversion. A signal written only with
 * integers is an `Int` on Swift, and none of these modifiers takes one —
 * `.offset(x: count)` is "cannot convert Int to CGFloat". `CGFloat(_:)` and
 * `Double(_:)` accept both Int and Double, so the conversion is correct for
 * either inferred type. A literal is passed bare (Swift literals coerce).
 *
 * A special-case emitter that returns before the generic tail must apply it
 * itself — generic-tail-completeness.test.ts checks every primitive.
 */
function swiftTransformModifiers(e: Extract<ExprIR, { kind: 'jsx-element' }>): string[] {
  const value = (name: string, conv: string): string | undefined => {
    const a = e.attrs.find(
      (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === name,
    )
    if (a === undefined) return undefined
    const v = unwrapAccessorArrow(a.value)
    if (v.kind === 'literal' && typeof v.value === 'number') return String(v.value)
    if (v.kind === 'unary' && v.op === '-' && v.argument.kind === 'literal' && typeof v.argument.value === 'number') {
      return `-${v.argument.value}`
    }

    return `${conv}(${emitSwiftExpr(v, 0)})`
  }
  const out: string[] = []
  const rotate = value('rotate', 'Double')
  if (rotate !== undefined) out.push(`.rotationEffect(.degrees(${rotate}))`)
  const scale = value('scale', 'CGFloat')
  if (scale !== undefined) out.push(`.scaleEffect(${scale})`)
  const tx = value('translateX', 'CGFloat')
  const ty = value('translateY', 'CGFloat')
  if (tx !== undefined || ty !== undefined) {
    out.push(`.offset(${[tx === undefined ? '' : `x: ${tx}`, ty === undefined ? '' : `y: ${ty}`].filter(Boolean).join(', ')})`)
  }

  return out
}

/**
 * The cross-platform a11y vocabulary (`AccessibilityProps`) as SwiftUI
 * modifiers, extracted so a SPECIAL-CASE emitter can apply it too.
 *
 * The generic modifier tail is where every element picks these up, and an
 * emitter that returns before reaching it drops them silently. `<Link>` did:
 * its own comment already said "`<Link>` is a SPECIAL-CASE emitter, so it never
 * reaches the generic modifier tail", and then hand-added only the test
 * identifier — so an `accessibilityLabel` on a link vanished on both targets.
 * That is the label VoiceOver reads, on the one element where "here" or an icon
 * is a normal thing to write.
 *
 * Shared rather than copied for the obvious reason: the copy is what made the
 * omission possible in the first place.
 */
function swiftAccessibilityModifiers(e: Extract<ExprIR, { kind: 'jsx-element' }>): string[] {
  const out: string[] = []
  const label = readStringAttrExpr(e, 'accessibilityLabel', 0)
  if (label !== undefined) out.push(`.accessibilityLabel(${label})`)
  if (readStaticAttr(e, 'accessibilityHidden') === true) {
    out.push('.accessibilityHidden(true)')
  }

  return out
}

/**
 * Build the SwiftUI modifier-chain tail for the canonical layout-prop
 * subset. Returns a string that begins with `.` (modifier-call) and is
 * appended after the View constructor.
 *
 * Empty result when no relevant props are present — the View renders
 * without any trailing modifier.
 *
 * Scope: padding/paddingX/paddingY/margin/marginX/marginY/background/radius
 * plus the inline `style={{…}}` connector. Margin is real now — this line
 * claimed it for a long time while nothing implemented it.
 */
const EMPTY_OMIT: ReadonlySet<string> = new Set()

function emitSwiftLayoutModifiers(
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
  const stylingValue = (name: string, resolve: Parameters<typeof swiftStylingValue>[2]) =>
    omit.has(name) ? undefined : swiftStylingValue(e, name, resolve)
  const padding = stylingValue('padding', resolveSpace)
  if (padding !== undefined) {
    parts.push(`.padding(${padding})`)
  }
  const paddingX = stylingValue('paddingX', resolveSpace)
  if (paddingX !== undefined) {
    parts.push(`.padding(.horizontal, ${paddingX})`)
  }
  const paddingY = stylingValue('paddingY', resolveSpace)
  if (paddingY !== undefined) {
    parts.push(`.padding(.vertical, ${paddingY})`)
  }
  const background = stylingValue('background', (v) => resolveColor(String(v), 'swift'))
  if (background !== undefined) {
    parts.push(`.background(${background})`)
  }
  const radius = stylingValue('radius', (v) => resolveRadius(String(v)))
  if (radius !== undefined) {
    parts.push(`.cornerRadius(${radius})`)
  }
  // Inline `style={{ … }}` → SwiftUI modifiers (the CSS-in-JS connector). Read
  // the raw object literal off the attr — `readStaticAttr` only returns
  // string/number/boolean literals, so an object value isn't reachable through
  // it. Static-only; a dynamic style value / field warns + drops (Phase-3
  // reactive emit). See style-to-native.ts.
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )
  if (styleAttr !== undefined) {
    const { modifiers, warnings, needsSizeClass } = styleToNativeModifiers(
      styleAttr.value,
      'swift',
      e.tag,
      (cond) => swiftCondition(cond, (x) => emitSwiftExpr(x, 0)),
    )
    parts.push(...modifiers)
    for (const w of warnings) _emitWarnings.push(w)
    // A responsive array lowered to a size-class conditional, so the View
    // needs the @Environment(\.horizontalSizeClass) injection — the same
    // one useSizeClass() uses.
    if (needsSizeClass === true) _usesSizeClass = true
  }
  // `margin` — the OUTERMOST inset, so it is appended LAST.
  //
  // This function's own docblock has claimed margin was in scope since it was
  // written ("margin (alias to padding outside a parent layout)") and it was
  // never implemented: a typed, documented prop of the shared
  // `BaseLayoutProps` — so present on Stack, Inline, Layer and Scroll alike —
  // that produced no output at all, on either target, with no warning. A
  // layout written with margin rendered flush on device while the web showed
  // it spaced.
  //
  // SwiftUI has no margin, but it does not need one: modifiers wrap OUTWARD,
  // so a `.padding()` applied after `.background()` insets the whole visual
  // box rather than its content. That is margin, exactly. It must therefore
  // come after background, radius AND the `style={{…}}` block, since a style
  // can set a background of its own.
  //
  // Note the Kotlin mirror does the OPPOSITE: Compose's chain applies
  // outside-IN, so there margin is PREPENDED. Same semantics, reversed
  // position — the kind of asymmetry that reads as a bug in whichever file you
  // are not looking at.
  const margin = stylingValue('margin', resolveSpace)
  if (margin !== undefined) {
    parts.push(`.padding(${margin})`)
  }
  const marginX = stylingValue('marginX', resolveSpace)
  if (marginX !== undefined) {
    parts.push(`.padding(.horizontal, ${marginX})`)
  }
  const marginY = stylingValue('marginY', resolveSpace)
  if (marginY !== undefined) {
    parts.push(`.padding(.vertical, ${marginY})`)
  }
  // Transform props — a RENDER transform of the whole box (background and
  // margin included), so after everything that draws. See
  // swiftTransformModifiers.
  parts.push(...swiftTransformModifiers(e))
  // E3.1 — `data-testid` becomes SwiftUI's `.accessibilityIdentifier()`
  // so the same string the web e2e selects on (`getByTestId`) is also
  // reachable to XCUITest. Other `data-*` attrs are silently dropped
  // (consistent with HTML where they're untyped author data).
  //
  // CONTAINER views additionally need `.accessibilityElement(children:
  // .contain)` BEFORE the identifier: SwiftUI flattens plain layout
  // containers (VStack/HStack/ZStack/ScrollView) out of the
  // accessibility tree, so an identifier on a bare VStack is INVISIBLE
  // to XCUITest — `app.otherElements["todo-app"]` times out even
  // though the app renders perfectly. This was the first real-device
  // finding past app LAUNCH: every UITest's root-view assertion failed
  // against a fully-working app. `.contain` (NOT `.combine`) keeps the
  // children individually queryable — the smokes also select child
  // buttons/fields by their own testids. Leaf views (Button/Text/
  // Field) are accessibility elements already; adding a container
  // semantic to them would BREAK their tap targeting, hence the
  // tag-gated emit. Compose is unaffected (`Modifier.testTag` adds
  // its own semantics node on any composable).
  const testid = readStringAttrExpr(e, 'data-testid', 0)
  if (testid !== undefined) {
    if (SWIFT_CONTAINER_TAGS.has(e.tag)) {
      parts.push('.accessibilityElement(children: .contain)')
    }
    parts.push(`.accessibilityIdentifier(${testid})`)
  }
  // Cross-platform a11y vocabulary (`@pyreon/primitives` AccessibilityProps)
  // → SwiftUI a11y modifiers — the iOS lowering of the same neutral props the
  // web lowers to aria-* (`collectPassthroughAttrs`). `accessibilityLabel`
  // sets the VoiceOver name (icon-only buttons, images); `accessibilityHidden`
  // removes the element + its subtree from the accessibility tree.
  parts.push(...swiftAccessibilityModifiers(e))
  // `accessibilityRole` → SwiftUI accessibility traits. Constrained to the
  // roles that map 1:1 across targets (button/image/header → web `role`,
  // Android Compose `Role`/`heading()`). `.isHeader` marks a heading for the
  // VoiceOver rotor.
  const a11yRole = readStaticAttr(e, 'accessibilityRole')
  const swiftTrait =
    a11yRole === 'button'
      ? '.isButton'
      : a11yRole === 'image'
        ? '.isImage'
        : a11yRole === 'header'
          ? '.isHeader'
          : null
  if (swiftTrait !== null) {
    parts.push(`.accessibilityAddTraits(${swiftTrait})`)
  }
  // A modifier a plugin derives from the element's `ref` (`@pyreon/dnd`'s `ref={s.containerRef}`), LAST so it wraps the
  // element's own padding / background — which is what an author writing the SwiftUI by hand would do.
  parts.push(...lowerPluginRefModifiers(e, 'swift', () => swiftEmitContext(0)))

  return parts.join('')
}

/**
 * Emit `<Stack>` / `<Inline>` as `VStack` / `HStack`.
 *
 * - `direction="row"` overrides VStack → HStack on Stack
 * - `gap={N}` → `spacing: <px>` constructor arg (VStack/HStack accept
 *   spacing as the canonical inter-child gap)
 * - `align="..."` → `alignment: .<axis>` constructor arg
 * - `padding`/`background`/`radius` → modifier chain via
 *   emitSwiftLayoutModifiers
 *
 * `justify` is intentionally NOT mapped to a VStack/HStack init arg —
 * SwiftUI doesn't have a single-arg equivalent (you typically insert
 * Spacer() children for distribution). The prop is accepted at the type
 * level and produces no modifier on Swift; a warning names it.
 */
function emitSwiftStack(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
  defaultDirection: 'column' | 'row',
): string {
  const direction = readStaticAttr(e, 'direction')
  const isRow = direction === 'row' || (direction === undefined && defaultDirection === 'row')
  const viewName = isRow ? 'HStack' : 'VStack'

  const initArgs: string[] = []
  // `align` accepts a static token OR a ternary of two literal tokens
  // (`align={rtl() ? "end" : "start"}`). Pre-fix static-only (readStaticAttr),
  // so a dynamic value SILENTLY dropped the alignment. swiftStylingValue
  // reuses the #2005 machinery (static byte-identical, ternary → a native
  // conditional inside the constructor arg, other dynamic → a NAMED warning).
  const align = swiftStylingValue(e, 'align', (v) =>
    resolveAlign(String(v), 'swift', isRow ? 'vertical' : 'horizontal'),
  )
  // No `align` → the cross-platform default, EXPLICITLY. SwiftUI's stacks
  // centre on the cross axis by default; web flex defaults to `stretch` (a
  // column's children start at the left, a row's at the top) and Compose's
  // Column / Row to Start / Top. Left implicit, every iOS line was centred and
  // two columns of unequal length in an Inline were centred against each other
  // (the staggered action columns of #4482). `stretch` itself is approximated
  // as start on both native targets, so this is the same value an explicit
  // `align="stretch"` / `align="start"` emits.
  initArgs.push(`alignment: ${align ?? (isRow ? '.top' : '.leading')}`)
  {
    // Silently wrong, not merely inert — see stretchAlignWarning.
    const w = stretchAlignWarning(isRow ? 'Inline' : 'Stack', readStaticAttr(e, 'align'))
    if (w !== undefined) _emitWarnings.push(w)
  }
  // `justify` / `wrap` reach here and lower to NOTHING on either target.
  // Warn rather than drop silently — see unlowered-layout-props.ts for why
  // they are declared instead of half-implemented.
  for (const prop of ['justify', 'wrap'] as const) {
    const w = unloweredPropWarning(
      isRow ? 'Inline' : 'Stack',
      prop,
      e.attrs.some((a) => a.kind === 'attr' && a.name === prop),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }
  const gap = swiftStylingValue(e, 'gap', resolveSpace)
  if (gap !== undefined) {
    initArgs.push(`spacing: ${gap}`)
  }
  const initSignature = initArgs.length > 0 ? `(${initArgs.join(', ')})` : ''
  const modifiers = emitSwiftLayoutModifiers(e)

  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `${viewName}${initSignature} {}${modifiers}`
  }
  const contentLines = _swiftLayout.children(isRow ? 'row' : 'column', () =>
    e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n'),
  )

  return `${viewName}${initSignature} {\n${contentLines}\n${' '.repeat(indent)}}${modifiers}`
}

/**
 * Map a canonical 1-D `align` to SwiftUI's 2-D `Alignment` enum for
 * `ZStack(alignment:)`. The web `<Layer>` maps `align` to grid
 * `place-items` (both axes), so `start` → top-leading corner, `center`
 * → center, `end` → bottom-trailing; `stretch` has no ZStack analog
 * (children size themselves) → center.
 */
const ZSTACK_ALIGNMENT: Record<string, string> = {
  start: '.topLeading',
  center: '.center',
  end: '.bottomTrailing',
  stretch: '.center',
}

/**
 * Emit `<Layer>` as SwiftUI `ZStack` — children stack on the z-axis
 * (later children render in front), matching the web overlay contract.
 * `align` → `ZStack(alignment:)`; padding/background/radius/data-testid
 * chain via `emitSwiftLayoutModifiers`.
 */
function emitSwiftLayer(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const align = swiftStylingValue(e, 'align', (v) => ZSTACK_ALIGNMENT[String(v)] ?? '.center')
  const initSignature = align !== undefined ? `(alignment: ${align})` : ''
  const modifiers = emitSwiftLayoutModifiers(e)
  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `ZStack${initSignature} {}${modifiers}`
  }
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')

  return `ZStack${initSignature} {\n${contentLines}\n${' '.repeat(indent)}}${modifiers}`
}

/**
 * Emit `<Scroll>` as SwiftUI `ScrollView`. `axis="horizontal"` →
 * `ScrollView(.horizontal)`; vertical is the SwiftUI default (emitted
 * bare). Children render inside; padding/background/radius/data-testid
 * chain via `emitSwiftLayoutModifiers`.
 */
function emitSwiftScroll(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Children are unbounded along the scroll axis — a `<WebView grow>` there has
  // no free space to take (see webview-sizing.ts).
  const horizontal = readStaticAttr(e, 'axis') === 'horizontal'
  return _swiftLayout.scroll(horizontal ? 'horizontal' : 'vertical', horizontal ? 'row' : 'column', () =>
    emitSwiftScrollBody(e, indent),
  )
}

function emitSwiftScrollBody(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const axis = readStaticAttr(e, 'axis')
  const initSignature = axis === 'horizontal' ? '(.horizontal)' : ''
  const modifiers = emitSwiftLayoutModifiers(e)
  const pad = ' '.repeat(indent + 2)
  if (e.children.length === 0) {
    return `ScrollView${initSignature} {}${modifiers}`
  }
  // List virtualization: a `<For>` rendered DIRECTLY inside a ScrollView lowers
  // to a bare `ForEach`, which SwiftUI builds EAGERLY — every row is
  // instantiated up front, so a long list blows memory (the iOS counterpart of
  // Android's already-lazy `LazyColumn`). Wrapping the content in a
  // `LazyVStack`/`LazyHStack` makes the enclosed `ForEach` lazy (rows built as
  // they scroll into view). Applied ONLY when a `<For>` child is present, so
  // non-list scrollable content (the device-proven shape) emits byte-identically
  // — zero change to existing apps. `spacing: 0` preserves the current
  // no-inter-row-gap layout. NOTE: this fixes the documented Swift eager-list
  // OOM for the `<For>`-in-`<Scroll>` shape; runtime virtualization is reasoned,
  // not yet exercised by a device test (no example uses For-in-Scroll). The
  // Kotlin counterpart of this shape needs a separate fix (a `LazyColumn` nested
  // in a `verticalScroll` Column is a Compose runtime crash) — tracked.
  const hasFor = e.children.some(
    (c) => c.kind === 'expr' && c.expr.kind === 'jsx-element' && c.expr.tag === 'For',
  )
  //
  // Alignment (#4482): a ScrollView lays its content out in an implicit stack
  // CENTRED on the cross axis, and a vertical one centres content narrower
  // than the screen. The web `<Scroll>` is a block container (children start
  // at the left) and Compose's `Column(verticalScroll)` / `Row` default to
  // Start / Top, so the content is wrapped in an explicit start-aligned stack,
  // pinned to the leading edge on a vertical scroll. The wrapper keeps the
  // implicit stack's default spacing, so only the alignment changes.
  const horizontal = axis === 'horizontal'
  const pin = horizontal ? '' : '.frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)'
  const innerPad = ' '.repeat(indent + 4)
  if (hasFor) {
    const lazyStack = horizontal ? 'LazyHStack(alignment: .top' : 'LazyVStack(alignment: .leading'
    const lazyContent = e.children.map((c) => innerPad + emitSwiftChild(c, indent + 4)).join('\n')
    return (
      `ScrollView${initSignature} {\n` +
      `${pad}${lazyStack}, spacing: 0) {\n${lazyContent}\n${pad}}${pin}\n` +
      `${' '.repeat(indent)}}${modifiers}`
    )
  }
  const stack = horizontal ? 'HStack(alignment: .top)' : 'VStack(alignment: .leading)'
  const contentLines = e.children.map((c) => innerPad + emitSwiftChild(c, indent + 4)).join('\n')

  return `ScrollView${initSignature} {\n${pad}${stack} {\n${contentLines}\n${pad}}${pin}\n${' '.repeat(indent)}}${modifiers}`
}

/**
 * Emit `<Spacer />` as SwiftUI `Spacer()` — the flexible-gap primitive
 * that pushes siblings apart inside a VStack/HStack. Self-closing (no
 * children, no layout props in v1). A `data-testid` still chains via
 * `emitSwiftLayoutModifiers` for XCUITest reachability.
 */
function emitSwiftSpacer(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  return `Spacer()${emitSwiftLayoutModifiers(e)}`
}

/**
 * Map a canonical `<Heading level>` to the SwiftUI font role. Mirrors
 * the web typographic scale (32/24/20/18/16/14px) onto SwiftUI's
 * semantic font roles so iOS uses native Dynamic Type sizing.
 */
const HEADING_FONT: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: '.largeTitle',
  2: '.title',
  3: '.title2',
  4: '.title3',
  5: '.headline',
  6: '.subheadline',
}

/**
 * Emit `<Heading level={N}>text</Heading>` as SwiftUI
 * `Text("text").font(.largeTitle | .title | …).bold()`. Reuses
 * `emitSwiftText` to build the `Text(...)` content (static text OR
 * interpolated `\(expr)`), then chains the level font + bold weight +
 * optional `.foregroundColor` + layout modifiers.
 */
function emitSwiftHeading(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // `level` maps to a font size. Static number OR a ternary of two literal
  // levels (`level={compact() ? 3 : 1}`). Pre-fix a dynamic level SILENTLY
  // defaulted to level 1 (`typeof levelRaw === 'number' ? … : 1`) — a silent
  // MIS-emit (the heading rendered `.largeTitle` regardless). swiftStylingValue
  // resolves each branch's level→font; a fully-dynamic level warns + falls back
  // to `.largeTitle` (the font map is not runtime-indexable).
  const font =
    swiftStylingValue(
      e,
      'level',
      (v) =>
        HEADING_FONT[(typeof v === 'number' ? v : 1) as 1 | 2 | 3 | 4 | 5 | 6] ?? '.largeTitle',
    ) ?? '.largeTitle'
  let result = `${emitSwiftTextCore(e, indent)}.font(${font}).bold()`
  // Heading `color` accepts a static token OR a ternary of two literal tokens
  // (`color={err() ? "danger" : "text"}` — a state-driven heading). Pre-fix
  // static-only (readStaticAttr), so a dynamic value SILENTLY dropped the
  // color (same class as Icon color, #2032). swiftStylingValue → static
  // byte-identical, ternary → a native conditional, other dynamic → NAMED warn.
  const color = swiftStylingValue(e, 'color', (v) => resolveColor(String(v), 'swift'))
  if (color !== undefined) {
    result += `.foregroundColor(${color})`
  }

  return result + emitSwiftLayoutModifiers(e)
}

/**
 * Map a canonical `<Icon size>` to a SwiftUI SF-Symbol image scale.
 */
const ICON_SCALE: Record<string, string> = {
  sm: '.small',
  md: '.medium',
  lg: '.large',
}

/**
 * Emit `<Icon name="..." />` as SwiftUI `Image(systemName: "...")` —
 * the SF Symbols family. `size` → `.imageScale(.small|.medium|.large)`;
 * `color` → `.foregroundColor`. The `name` must be a string literal
 * (SF Symbol id). Falls through to generic emit when `name` is missing
 * or non-literal.
 */
function emitSwiftIcon(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const name = readStaticAttr(e, 'name')
  if (typeof name !== 'string') {
    return emitSwiftGeneric(e, indent)
  }
  // Canonical name → SF Symbol via ICON_MAP. Unmapped names warn and
  // pass through raw — SF Symbols are string-keyed, so direct SF ids
  // (the pre-mapping convention) keep working.
  const mapped = ICON_MAP[name]
  if (!mapped) {
    _emitWarnings.push(
      `<Icon name=${swiftStr(name)}>: not in the canonical icon map — passing through as a raw SF Symbol id on iOS (renders a placeholder on Android). See ICON_MAP in canonical-primitives.ts.`,
    )
  }
  let result = `Image(systemName: ${swiftStr(mapped ? mapped.sf : name)})`
  // `size` / `color` accept a static token OR a ternary of two literal tokens
  // (`color={on() ? "primary" : "muted"}` — the common state-driven icon).
  // Pre-fix these read STATIC-only (readStaticAttr), so a dynamic value was
  // SILENTLY dropped (the modifier vanished, no warning). swiftStylingValue
  // reuses the #2005 machinery — static byte-identical, ternary → a native
  // conditional, any other dynamic → a NAMED warning (never silent).
  const size = swiftStylingValue(e, 'size', (v) => ICON_SCALE[String(v)] ?? '.medium')
  if (size !== undefined) {
    result += `.imageScale(${size})`
  }
  const color = swiftStylingValue(e, 'color', (v) => resolveColor(String(v), 'swift'))
  if (color !== undefined) {
    result += `.foregroundColor(${color})`
  }

  return result + emitSwiftLayoutModifiers(e)
}

/**
 * Emit `<Image src alt fit? width? height?>` as SwiftUI
 * `AsyncImage(url: URL(string: "<src>"))` — the cross-platform remote-
 * image shape (works for local paths served over the dev server too).
 *
 * - `alt` (required) → `.accessibilityLabel("<alt>")` (VoiceOver).
 * - `width`/`height` → `.frame(width:height:)` (numbers are points;
 *   string values like "50%" are web-only and skipped on native).
 *
 * `fit` (object-fit on web) maps on BOTH src kinds. It used to apply only to
 * bundled assets, because the remote branch needs AsyncImage's content-closure
 * form to reach the inner Image with `.resizable()`. That deferral was
 * described as "mirroring how `justify` is handled on `<Stack>`", which was
 * wrong in the two ways that mattered: `justify` WARNS by name, and it is
 * dropped on BOTH targets. `fit` warned about nothing and Kotlin implemented
 * it — so one source rendered differently per platform, silently, and only for
 * remote URLs.
 *
 * `src` must resolve to a static string — a string literal OR a
 * module-level `const` string binding (`const LOGO = "logo.png"`),
 * which `readStaticAttr` resolves to its literal. A non-const /
 * component-scope / dynamic value falls through to generic emit.
 */
/**
 * The canonical `src` dispatch (asset-pipeline arc, 2026-06-11) —
 * shared contract across all three targets:
 *
 *   - `http(s)://…`  → REMOTE: `AsyncImage(url:)` / Coil / `<img>`.
 *   - bare name (`logo.png` — no scheme, no slash) → BUNDLED asset:
 *     `Image("logo")` (asset-catalog name, extension stripped) /
 *     `painterResource(pyreonDrawable("logo"))` / `<img src="/assets/logo.png">`.
 *     The `pyreon-native assets` CLI step materializes the files into
 *     Assets.xcassets / res/drawable* from the shared `assets/` dir.
 *   - path-style (`/img/x.png`, `img/x.png`) → web-only; native warns
 *     and falls through to the remote emit (which will fail visibly,
 *     not silently).
 */
function imageSrcKind(src: string): 'remote' | 'bundled' | 'path' {
  if (/^https?:\/\//.test(src)) return 'remote'
  if (src.includes('/')) return 'path'
  return 'bundled'
}

/** Asset-catalog name: basename sans extension. */
function bundledAssetName(src: string): string {
  return src.replace(/\.[A-Za-z0-9]+$/, '')
}

/**
 * CSS `object-fit` → the SwiftUI modifier chain applied after `.resizable()`.
 *
 * `fill` is NOT `.scaledToFill()`. CSS `fill` stretches to the content box and
 * DISTORTS; `.scaledToFill()` preserves the aspect ratio and crops, which is
 * `cover`. They were the same entry here, so `fit="fill"` and `fit="cover"`
 * rendered identically on iOS while web (`object-fit: fill`) and Android
 * (`ContentScale.FillBounds`) both distorted — one source, two answers.
 *
 * A bare `.resizable()` with no aspect modifier is the faithful `fill`: the
 * image takes its frame exactly, aspect ratio be damned.
 */
const SWIFT_CONTENT_MODE: Record<string, string> = {
  cover: '.scaledToFill()',
  contain: '.scaledToFit()',
  fill: '',
}

/**
 * Wrap a remote `AsyncImage` in its content-closure form so `fit` applies.
 *
 * `AsyncImage(url:)` hands back a view whose inner `Image` is NOT resizable, so
 * no modifier on the outside can scale it — `.scaledToFill()` on the AsyncImage
 * itself does nothing. The content closure is the only place `.resizable()` can
 * reach the image, which is why this was deferred when the prop was added.
 *
 * The mapping is deliberately the SAME table the BUNDLED branch already used.
 * That branch has implemented `fit` all along, so on Swift the prop worked for
 * `src="logo.png"` and silently did nothing for `src="https://…"` — one prop,
 * one platform, two answers depending on the shape of an unrelated attribute.
 * Kotlin implemented both. Keeping one table is what stops those three from
 * drifting apart again.
 *
 * `fit="none"` keeps the plain init: intrinsic size, no scaling, matching both
 * the bundled branch and CSS `object-fit: none`.
 */
function swiftAsyncImageWithFit(urlExpr: string, fit: unknown, indent: number): string {
  const mode = SWIFT_CONTENT_MODE[typeof fit === 'string' ? fit : 'cover']
  if (fit === 'none' || mode === undefined) {
    return `AsyncImage(url: URL(string: ${urlExpr}))`
  }
  const pad = ' '.repeat(indent + 2)
  const inner = ' '.repeat(indent + 4)

  return (
    `AsyncImage(url: URL(string: ${urlExpr})) { image in\n` +
    `${inner}image.resizable()${mode}\n` +
    `${pad}} placeholder: {\n` +
    // Color.clear rather than ProgressView: an image slot that reserves its
    // space without announcing itself, which is what a plain <img> does.
    `${inner}Color.clear\n` +
    `${pad}}`
  )
}

/**
 * `<WebView html="…" />` / `<WebView src="…" />` → `PyreonWebView(html:)` /
 * `PyreonWebView(src:)` (the WKWebView host in @pyreon/native-runtime-swift).
 * `html` wins if both present. v1 requires a static string; a dynamic value
 * warns + emits a bare `PyreonWebView()` (renders nothing) rather than an
 * unbound reference.
 */
function emitSwiftWebView(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  // Content arg — `html` or `src`, static (literal / module-const) or
  // dynamic (signal-derived → reloads reactively; accessor arrows unwrap).
  const content = swiftWebViewContentArg(e)
  // Live-data bridge — `data={signal}` is JSON-encoded (PyreonJSON.encode
  // runtime helper) + PUSHED into the running page (window.__pyreonData)
  // on load + on every change WITHOUT reloading, so the chart updates in
  // place. Always a reactive expression; accessor arrows unwrap.
  const dataExpr = dynamicWebViewAttr(e, 'data')
  const dataArg = dataExpr !== undefined ? `data: ${swiftWebViewDataArg(dataExpr)}` : undefined
  // Reverse bridge — `onMessage={(m) => …}` receives the string the page
  // sends via `window.pyreonPostMessage(...)`.
  const onMsg = e.attrs.find((a) => a.kind === 'event' && a.name === 'message')
  const onMsgArg =
    onMsg?.kind === 'event' ? `onMessage: ${emitSwiftMessageHandler(onMsg.handler)}` : undefined
  if (content === undefined) {
    _emitWarnings.push(
      '<WebView>: needs an `html` or `src` attribute on native; emitting an empty PyreonWebView().',
    )

    return `PyreonWebView()${emitSwiftLayoutModifiers(e)}`
  }
  const domStorage = lowerWebViewDomStorage(e, readStaticAttr, 'swift')
  if (domStorage.warning !== undefined) _emitWarnings.push(domStorage.warning)
  const growArg = swiftWebViewGrowArg(e)
  // Downloads — `onDownload={(d) => …}` receives the runtime's
  // `PyreonWebViewDownload`; `saveDownloads={false}` turns the built-in save off.
  const onDl = e.attrs.find((a) => a.kind === 'event' && a.name === 'download')
  const onDlArg =
    onDl?.kind === 'event'
      ? `onDownload: ${emitSwiftMessageHandler(onDl.handler, WEBVIEW_DOWNLOAD_PARAM_TYPE)}`
      : undefined
  const saveDownloads = lowerWebViewSaveDownloads(e, readStaticAttr, 'swift')
  if (saveDownloads.warning !== undefined) _emitWarnings.push(saveDownloads.warning)
  // Load outcome + retry + back navigation (#4827, #4829).
  const onLoad = e.attrs.find((a) => a.kind === 'event' && a.name === 'load')
  const onLoadArg = onLoad?.kind === 'event' ? `onLoad: ${emitSwiftAction(onLoad.handler, 0)}` : undefined
  const onError = e.attrs.find((a) => a.kind === 'event' && a.name === 'error')
  const onDlError = e.attrs.find((a) => a.kind === 'event' && a.name === 'downloaderror')
  const onErrorArg =
    onError?.kind === 'event'
      ? `onError: ${emitSwiftMessageHandler(onError.handler, webViewErrorParamType(onError.handler.kind === 'arrow' ? onError.handler.paramTypes?.[0] : undefined))}`
      : undefined
  const options: WebViewOptionEmit = {
    readStatic: readStaticAttr,
    dynamicAttr: dynamicWebViewAttr,
    emitExpr: (x) => emitSwiftExpr(x, 0),
    quote: swiftStr,
    target: 'swift',
  }
  // Swift labels are positional: this order is the runtime initializer's.
  const args = [
    content,
    dataArg,
    onMsgArg,
    domStorage.arg,
    growArg,
    onDlArg,
    saveDownloads.arg,
    onLoadArg,
    onErrorArg,
    lowerWebViewReloadKey(e, options),
    lowerWebViewBackNavigation(e, options, growArg !== undefined),
    // A download the host could not save (#4957): last in the initializer.
    onDlError?.kind === 'event'
      ? `onDownloadError: ${emitSwiftMessageHandler(onDlError.handler, webViewDownloadErrorParamType(onDlError.handler.kind === 'arrow' ? onDlError.handler.paramTypes?.[0] : undefined))}`
      : undefined,
  ]
    .filter((a) => a !== undefined)
    .join(', ')
  // The generic tail (`padding`/`margin`, `data-testid` →
  // `.accessibilityIdentifier`, a11y props) every primitive gets. A WebView
  // host that returned before it was structurally unassertable by XCUITest —
  // the same class the `<Link>`/`<Toggle>` emitters had.
  return `PyreonWebView(${args})${emitSwiftLayoutModifiers(e)}`
}

/**
 * The `grow:` argument of a WebView-family host (`grow: .vertical` /
 * `.horizontal` / `.both`), or undefined when it keeps the unsized default.
 * SwiftUI sizing has to happen INSIDE the runtime view: the unsized default is
 * an exact 150-high frame there, and an outer `.frame(maxHeight: .infinity)`
 * cannot enlarge a fixed inner frame. Must run while the host element is being
 * dispatched, since it reads the layout scope. See webview-sizing.ts.
 */
function swiftWebViewGrowArg(e: Extract<ExprIR, { kind: 'jsx-element' }>): string | undefined {
  const grow = lowerWebViewGrow(e.attrs, () => readStaticAttr(e, 'grow'), _swiftLayout, e.tag)
  if (grow.warning !== undefined) _emitWarnings.push(grow.warning)
  return grow.axis === undefined ? undefined : `grow: .${grow.axis}`
}

/**
 * Emit a `<WebView onMessage={…}>` handler as a Swift `(String) -> Void`
 * closure. The single param is the page-posted string. An arrow with a
 * param keeps it (`{ m in … }`); a zero-param arrow ignores it
 * (`{ _ in … }`); a bare function reference is called with the message.
 */
function emitSwiftMessageHandler(given: ExprIR, defaultParamType: TypeIR = { kind: 'string' }): string {
  const handler = calledHandler(given, [defaultParamType], swiftHandlerScope(), 'pyreonMsg')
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

  return withSwiftLocals(messageParam !== undefined ? [[messageParam, paramType]] : [], () => {
    if (handler.kind === 'arrow') {
      // A BLOCK body (`(event) => { a.set(x); b.set(y) }`) parses to an empty
      // `body` with its statements in `stmts`. Reading `body` alone emitted
      // `{ _ in }` — the whole handler silently DROPPED on both targets (found
      // by the first real device consumer of `<FlowWebView onEvent>`). Route it
      // through the generic action emitter, which already handles multi-
      // statement bodies, `async`, and handler-local consts, and bind the
      // closure parameter it does not know about.
      if (handler.stmts !== undefined && handler.stmts.length > 0) {
        const param = handler.params.length > 0 ? swiftIdent(handler.params[0]!) : '_'
        return `{ ${param} in${emitSwiftAction(handler, 0).slice(1)}`
      }
      if (handler.body.kind === 'literal' && handler.body.value === '') {
        return '{ _ in }'
      }
      const param = handler.params.length > 0 ? swiftIdent(handler.params[0]!) : '_'

      return `{ ${param} in ${emitSwiftExpr(handler.body, 0)} }`
    }

    return `{ _ in${emitSwiftAction(handler, 0).slice(1)}`
  })
}

/** The `html` / `src` constructor arg for `<WebView>` (static literal /
 * module-const → quoted; dynamic signal-derived → the emitted expression,
 * which reloads reactively). `html` wins over `src`. Undefined when
 * neither is present. */

/**
 * The `data` value for `<WebView>` (Swift). Mirror of `kotlinWebViewDataArg`.
 *
 * An object/array LITERAL here is JSON, not a model: the value goes straight to
 * `PyreonJSON.encode`. Routing it through struct synthesis is a detour, and the
 * detour fails on exactly the payloads JSON exists to carry — an ECharts option
 * object has heterogeneous nesting and empty objects, so no struct exists for
 * it and the emit fell back to a labelled tuple. A tuple is not `Encodable`, so
 * `encode` cannot serialize it; on Swift that is the SILENT half (the code
 * compiles and the hosted page receives the wrong bytes), while Kotlin at least
 * fails the build.
 *
 * So build the JSON at COMPILE time and interpolate the runtime parts. Anything
 * else (an identifier, a signal read, a call) keeps the plain `encode(expr)`
 * form it always had.
 */
function swiftWebViewDataArg(dataExpr: ExprIR): string {
  const parts = buildJsonLiteralParts(dataExpr)
  if (parts === null) return swiftJson('encode', '`<WebView data>`', dataExpr, 0)
  const render = (pieces: JsonLiteralPart[]): string => {
    const body = pieces
      .map((p) => {
        if ('static' in p) return p.static.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        if ('dyn' in p) return `\\(${swiftJson('encode', '`<WebView data>`', p.dyn, 0)})`
        const segments = p.array.map((segment) =>
          'spread' in segment
            ? `String(${swiftJson('encode', '`<WebView data>`', segment.spread, 0)}.dropFirst().dropLast())`
            : render(segment.parts),
        )

        return `\\(({ () -> String in let fragments: [String] = [${segments.join(', ')}]; return "[" + fragments.filter { !$0.isEmpty }.joined(separator: ",") + "]" })())`
      })
      .join('')

    return `"${body}"`
  }

  return render(parts)
}

function swiftWebViewContentArg(e: Extract<ExprIR, { kind: 'jsx-element' }>): string | undefined {
  const html = readStaticAttr(e, 'html')
  if (typeof html === 'string') return `html: ${swiftStr(html)}`
  const dynHtml = dynamicWebViewAttr(e, 'html')
  if (dynHtml !== undefined) return `html: ${emitSwiftExpr(dynHtml, 0)}`
  const src = readStaticAttr(e, 'src')
  if (typeof src === 'string') return `src: ${swiftStr(src)}`
  const dynSrc = dynamicWebViewAttr(e, 'src')
  if (dynSrc !== undefined) return `src: ${emitSwiftExpr(dynSrc, 0)}`

  return undefined
}

/**
 * The dynamic value-expr of a `<WebView>` html/src/data attr, unwrapping a
 * zero-param accessor arrow (`html={() => …}`) to its body — the reactive
 * read idiom. Returns undefined when the attr is absent.
 */
function dynamicWebViewAttr(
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
 * Static number → the bare literal (`.frame(width: 100)`). Any DYNAMIC value
 * (a ternary of two literals OR a runtime signal/expr) lowers to a runtime
 * `CGFloat(<expr>)` — SwiftUI's `.frame(width:)` takes `CGFloat?`, and an
 * Int/Double runtime value (or an Int-literal ternary) needs the explicit
 * init. Pre-fix these read STATIC-only, so a dynamic dim was SILENTLY dropped.
 * A string literal (`"50%"`, web-only) is skipped, matching the old gate.
 */
function swiftImageDim(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  name: string,
): string | undefined {
  const stat = readStaticAttr(e, name)
  if (typeof stat === 'number') return String(stat)
  const attr = e.attrs.find((a) => a.kind === 'attr' && a.name === name)
  if (attr !== undefined && attr.kind === 'attr' && attr.value.kind !== 'literal') {
    return `CGFloat(${emitSwiftExpr(attr.value, 0)})`
  }

  return undefined
}

/**
 * A `<Field placeholder>` — a RUNTIME String, not a compile-time token. Static
 * string literal → the quoted literal (`TextField("name", …)`). Any DYNAMIC
 * value (a ternary of two literals OR a runtime signal/expr) lowers to the raw
 * expression (`TextField(hint, …)`) — SwiftUI's `TextField(_:text:)` accepts a
 * `LocalizedStringKey` (literal) OR a `StringProtocol` (runtime String), so both
 * shapes compile. Pre-fix this read STATIC-only, so a dynamic placeholder was
 * SILENTLY dropped to `""`. Returns a ready-to-emit expression string (already
 * quoted for the static case); `""` when absent. Mirrors `swiftImageDim` — a
 * runtime value lowers with no warning (unlike the compile-time token props).
 */
function swiftFieldPlaceholder(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const stat = readStaticAttr(e, 'placeholder')
  if (typeof stat === 'string') return swiftStr(stat)
  const attr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'placeholder')
  if (attr !== undefined && attr.kind === 'attr' && attr.value.kind !== 'literal') {
    // Unwrap a zero-arg accessor arrow: `placeholder={() => hint()}` is a
    // reactive VALUE, so the SwiftUI TextField title must be `hint`, not the
    // closure `{ hint }` (a type error — the title parameter wants a String).
    return emitSwiftExpr(unwrapAccessorArrow(attr.value), 0)
  }

  return '""'
}

/**
 * Build the `<Field>` view expression, resolving `kind`. `kind="password"` →
 * `SecureField`, else `TextField`. STRUCTURAL (the view TYPE changes), so a
 * DYNAMIC kind — the show/hide-password toggle `kind={reveal() ? "text" :
 * "password"}` — can't just swap a param: pre-fix it read STATIC-only, so the
 * dynamic form SILENTLY fell back to `TextField` (the password rendered in
 * CLEARTEXT regardless of the toggle — a SECURITY silent-drop).
 *
 * SecureField and TextField are different View types, so a bare ternary of the
 * two won't typecheck ("mismatching types"); the branches are erased through
 * `AnyView` so the conditional is a single well-typed expression the caller can
 * still chain modifiers onto (parenthesised). A ternary of two literal kinds
 * where one branch is "password" lowers to that conditional; a fully-dynamic
 * (non-ternary) kind can't map a runtime string to a structural view choice →
 * a NAMED warning + a plain `TextField` fallback (never silent). A ternary with
 * NEITHER branch "password" is plain either way → a bare `TextField`.
 */
function swiftFieldViewExpr(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  placeholder: string,
  textArg: string,
): string {
  const viewFor = (k: string | number): string =>
    k === 'password'
      ? `SecureField(${placeholder}, text: ${textArg})`
      : `TextField(${placeholder}, text: ${textArg})`
  const dyn = classifyDynamicStylingAttr(e, 'kind')
  if (dyn.kind === 'ternary' && (dyn.a === 'password' || dyn.b === 'password')) {
    const cond = swiftCondition(dyn.cond, (x) => emitSwiftExpr(x, 0))
    return `(${cond} ? AnyView(${viewFor(dyn.a)}) : AnyView(${viewFor(dyn.b)}))`
  }
  if (dyn.kind === 'dynamic') {
    _emitWarnings.push(
      `<Field kind={…}>: a fully-dynamic kind has no native lowering (the password/plain distinction is the view TYPE — SecureField vs TextField). Use a static kind, or a ternary of two literal kinds (kind={reveal ? "text" : "password"}). Rendered as a plain text field.`,
    )
  }
  const kind = readStaticAttr(e, 'kind')
  {
    const w = structuralPropDynamicWarning(
      'Field',
      'kind',
      typeof kind === 'string',
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'kind'),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }

  return viewFor(typeof kind === 'string' ? kind : '')
}

function emitSwiftImage(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttr(e, 'src')
  const srcAttr = e.attrs.find((a) => a.kind === 'attr' && a.name === 'src')
  const alt = readStaticAttr(e, 'alt')
  const fit = readStaticAttr(e, 'fit')
  {
    const w = structuralPropDynamicWarning(
      'Image',
      'fit',
      typeof fit === 'string',
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'fit'),
    )
    if (w !== undefined) _emitWarnings.push(w)
  }
  let result: string
  if (typeof src === 'string') {
    const kind = imageSrcKind(src)
    if (kind === 'path') {
      _emitWarnings.push(
        `<Image src=${swiftStr(src)}>: path-style src is web-only — use a bare asset name (bundled via the assets pipeline) or a full http(s) URL on native.`,
      )
    }
    if (kind === 'bundled') {
      // Asset-catalog image. `.resizable()` + the fit mapping make the
      // web `object-fit` contract hold (web default is cover);
      // `fit="none"` keeps the intrinsic-size bare Image.
      result = `Image(${swiftStr(bundledAssetName(src))})`
      if (fit !== 'none') {
        result += `.resizable()${SWIFT_CONTENT_MODE[typeof fit === 'string' ? fit : 'cover'] ?? '.scaledToFill()'}`
      }
    } else {
      result = swiftAsyncImageWithFit(swiftStr(src), fit, indent)
    }
  } else if (
    srcAttr !== undefined &&
    srcAttr.kind === 'attr' &&
    srcAttr.value.kind !== 'identifier'
  ) {
    // Dynamic src — a genuine runtime READ (signal call `url()`, member
    // `props.url` / `item.url`, index). Lowers to a network AsyncImage;
    // previously it fell through to a generic, non-rendering emit, so a
    // data-driven remote image (a feed item / avatar URL held in state) did
    // NOT display. A runtime value can't be told apart bundled-vs-URL, so a
    // dynamic src is treated as a URL.
    //
    // A bare `identifier` is EXCLUDED on purpose: an unresolvable identifier
    // src is the const-ref/unknown case that `readStaticAttr` already routes
    // to the generic fall-through (resolvable module-consts are returned as a
    // static literal above and never reach here) — see const-ref-attr.test.ts.
    result = swiftAsyncImageWithFit(emitSwiftSignalRead(srcAttr.value), fit, indent)
  } else {
    return emitSwiftGeneric(e, indent)
  }
  const frameArgs: string[] = []
  const width = swiftImageDim(e, 'width')
  if (width !== undefined) frameArgs.push(`width: ${width}`)
  const height = swiftImageDim(e, 'height')
  if (height !== undefined) frameArgs.push(`height: ${height}`)
  if (frameArgs.length > 0) {
    result += `.frame(${frameArgs.join(', ')})`
    // `.frame` sizes the layout box, not the drawing. A `cover` image scaled
    // past its frame (`.scaledToFill()` on a frame with a different aspect
    // ratio) and an unscaled `none` image both draw outside it, over their
    // neighbours. Web (`object-fit` clips to the content box) and Android
    // (`ContentScale.Crop` clips to the bounds) both crop. `contain` and
    // `fill` never leave the frame, so they stay unclipped.
    if (fit !== 'contain' && fit !== 'fill') result += '.clipped()'
  }
  if (typeof alt === 'string') {
    result += `.accessibilityLabel(${swiftStr(alt)})`
  }

  return result + emitSwiftLayoutModifiers(e)
}

/**
 * Emit `<Video src autoPlay? loop? muted? onStatusChange?>` as the runtime
 * `PyreonVideoPlayer(url:…)` (AVKit VideoPlayer over AVPlayer). The
 * `onStatusChange` handler receives the runtime's three-value status string
 * (`waiting`/`playing`/`paused`) — the same vocabulary the web `<video>`
 * events map to, and the observable surface the device tests assert.
 * Ends with the generic modifier tail (the `<Link>`/`<Toggle>` lesson:
 * a special-case emitter that returns early drops `data-testid` and makes
 * the element structurally unassertable).
 */
/**
 * Emit `<Audio src autoPlay? loop? muted? volume? onStatusChange?>` as the
 * runtime `PyreonAudioPlayer(url:…)`.
 *
 * Mirrors emitSwiftVideo, minus the frame: audio has NO view here, so there
 * is nothing to size. The runtime's host is a concrete zero-size Color.clear
 * rather than EmptyView, because a modifier on EmptyView is silently inert —
 * the bug that shipped a Modal sheet which never presented.
 */
function emitSwiftAudio(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttr(e, 'src')
  if (typeof src !== 'string') return emitSwiftGeneric(e, indent)
  const args = [`url: URL(string: ${swiftStr(src)})`]
  if (readStaticAttr(e, 'autoPlay') === true) args.push('autoPlay: true')
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'autoPlay',
      readStaticAttr(e, 'autoPlay') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'autoPlay'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'loop',
      readStaticAttr(e, 'loop') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'loop'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'muted',
      readStaticAttr(e, 'muted') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'muted'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Audio',
      'volume',
      readStaticAttr(e, 'volume') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'volume'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  if (readStaticAttr(e, 'loop') === true) args.push('loop: true')
  if (readStaticAttr(e, 'muted') === true) args.push('muted: true')
  const volume = readStaticAttr(e, 'volume')
  if (typeof volume === 'number') {
    // Clamp at EMIT time as well as in the runtime: a literal out of range is
    // knowable here, and baking the legal value keeps the emitted source
    // honest about what will actually play.
    args.push(`volume: ${Math.min(1, Math.max(0, volume))}`)
  }
  args.push('engine: AVFoundationAudioEngine()')
  const statusAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'statuschange',
  )
  if (statusAttr !== undefined) {
    const body = stripSwiftClosureBody(emitSwiftAction(statusAttr.handler, indent + 2))
    const param =
      statusAttr.handler.kind === 'arrow' && statusAttr.handler.params.length > 0
        ? swiftIdent(statusAttr.handler.params[0]!)
        : '_'
    args.push(`onStatusChange: { ${param} in ${body} }`)
  }
  // Ends with the generic modifier tail, exactly as its sibling <Video> does.
  // It did not, so `data-testid` and both a11y props were dropped and an audio
  // element was unselectable by XCUITest — the same "you cannot assert on an
  // element you cannot select" that kept <Link> off the capability matrix.
  // <Video>'s docblock cites that lesson by name; the near-identical emitter
  // beside it never had it applied.
  return `PyreonAudioPlayer(${args.join(', ')})` + emitSwiftLayoutModifiers(e)
}

function emitSwiftVideo(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const src = readStaticAttr(e, 'src')
  if (typeof src !== 'string') return emitSwiftGeneric(e, indent)
  const args = [`url: URL(string: ${swiftStr(src)})`]
  if (readStaticAttr(e, 'autoPlay') === true) args.push('autoPlay: true')
  if (readStaticAttr(e, 'loop') === true) args.push('loop: true')
  if (readStaticAttr(e, 'muted') === true) args.push('muted: true')
  // `controls` is the one boolean on this element that DEFAULTS TO TRUE, so it
  // is emitted when explicitly FALSE — the mirror of its siblings. Compared
  // with `=== false` rather than a falsy test, so an absent prop stays absent.
  //
  // It had nowhere to land at all until now: neither runtime took the
  // parameter, and the Kotlin one hardcoded `useController = true`. Typed and
  // documented on all three targets, honoured on none.
  if (readStaticAttr(e, 'controls') === false) args.push('controls: false')
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'autoPlay',
      readStaticAttr(e, 'autoPlay') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'autoPlay'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'loop',
      readStaticAttr(e, 'loop') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'loop'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'muted',
      readStaticAttr(e, 'muted') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'muted'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  {
    const _w = bakedPropDynamicWarning(
      'Video',
      'controls',
      readStaticAttr(e, 'controls') !== undefined,
      e.attrs.some((a) => a.kind === 'attr' && a.name === 'controls'),
    )
    if (_w !== undefined) _emitWarnings.push(_w)
  }
  const statusAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'statuschange',
  )
  if (statusAttr !== undefined) {
    const body = stripSwiftClosureBody(emitSwiftAction(statusAttr.handler, indent + 2))
    const param =
      statusAttr.handler.kind === 'arrow' && statusAttr.handler.params.length > 0
        ? swiftIdent(statusAttr.handler.params[0]!)
        : '_'
    args.push(`onStatusChange: { ${param} in ${body} }`)
  }
  let result = `PyreonVideoPlayer(${args.join(', ')})`
  const frameArgs: string[] = []
  const width = swiftImageDim(e, 'width')
  if (width !== undefined) frameArgs.push(`width: ${width}`)
  const height = swiftImageDim(e, 'height')
  if (height !== undefined) frameArgs.push(`height: ${height}`)
  if (frameArgs.length > 0) result += `.frame(${frameArgs.join(', ')})`

  return result + emitSwiftLayoutModifiers(e)
}

/**
 * Emit `<Modal open={...} onClose={...}>content</Modal>` as a SwiftUI
 * `.sheet(isPresented:)` modifier attached to a ZERO-SIZED `Color.clear`
 * host (the standalone-element analog of the declarative web `<Modal>`).
 *
 * DEVICE-FOUND (the Core-UI row closure): the host used to be `EmptyView()`,
 * and the sheet then NEVER PRESENTED on iOS. `EmptyView` contributes nothing
 * to the render tree, so there is no view in the hierarchy for SwiftUI to
 * anchor the presentation to — the modifier is silently inert. The emit
 * compiled and `swiftc -typecheck`ed clean the whole time, which is why only a
 * real simulator run caught it: an XCUITest accessibility dump after tapping
 * the open button showed no sheet, no dialog, and no modal body anywhere.
 *
 * `Color.clear` IS a real view, so it anchors the presentation; the
 * `.frame(width: 0, height: 0)` keeps it layout-neutral so adding it cannot
 * shift the surrounding stack.
 *
 * Two shapes, mirroring `<Toggle>`:
 *
 * 1. `open={signal}` — bare signal identifier in scope, with no `onClose`
 *    or one that only sets that signal to `false`. Emits the two-way
 *    binding projection `$signal`, which SwiftUI flips on dismiss.
 * 2. `open={expr}` — any other expression (e.g. `props.open`). Emits a
 *    custom `Binding(get: { expr }, set: { if !$0 { onClose() } })` so
 *    dismissal routes through the consumer's `onClose`. Requires
 *    `onClose`; falls through to generic emit without it.
 *
 * iOS `.sheet` provides the focus trap + backdrop + dismissal natively,
 * matching the web `<dialog>`-modal contract.
 */
function emitSwiftModal(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const openAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'open',
  )
  if (!openAttr) {
    return emitSwiftGeneric(e, indent)
  }

  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
  const content = e.children.length === 0 ? ' ' : `\n${contentLines}\n${' '.repeat(indent)}`

  const onClose = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'close',
  )
  const closeBody = onClose === undefined ? undefined : stripSwiftClosureBody(emitSwiftAction(onClose.handler, indent + 4))

  // Shape 1 — the signal's own binding, which does what the handler does: closing sets the signal to `false`. A handler
  // that does anything else has to run, so it takes the custom Binding.
  if (openAttr.value.kind === 'identifier' && isStateRef(openAttr.value)) {
    const sig = swiftIdent(openAttr.value.name)
    if (closeBody === undefined || closeBody === `${sig} = false`) {
      return `Color.clear.frame(width: 0, height: 0).sheet(isPresented: $${sig}) {${content}}${emitSwiftLayoutModifiers(e)}`
    }
  }

  // Shape 2 — custom Binding; needs onClose for the dismiss write.
  if (closeBody === undefined) {
    return emitSwiftGeneric(e, indent)
  }
  const openExpr = emitSwiftExpr(unwrapAccessorArrow(openAttr.value), indent)
  const inner = ' '.repeat(indent + 4)
  const bindPad = ' '.repeat(indent + 2)
  const binding =
    `Binding(\n` +
    `${inner}get: { ${openExpr} },\n` +
    `${inner}set: { if !$0 { ${closeBody} } }\n` +
    `${bindPad})`

  return `Color.clear.frame(width: 0, height: 0).sheet(isPresented: ${binding}) {${content}}${emitSwiftLayoutModifiers(e)}`
}

/**
 * Several children in one tab / pane are wrapped in ONE container. A SwiftUI
 * modifier applied to a multi-view `@ViewBuilder` result is applied to EACH
 * view, so `.tabItem { … }` over two loose views would create two tabs.
 */
function emitSwiftNavPane(children: readonly ChildIR[], indent: number): string {
  const pad = ' '.repeat(indent)
  if (children.length === 1) return pad + emitSwiftChild(children[0]!, indent)
  if (children.length === 0) return `${pad}EmptyView()`
  const inner = children.map((c) => ' '.repeat(indent + 2) + emitSwiftChild(c, indent + 2)).join('\n')

  return `${pad}VStack(alignment: .leading, spacing: 0) {\n${inner}\n${pad}}`
}

/**
 * Emit `<Tabs value onChange>` + its `<Tab>` children as the runtime
 * `PyreonTabs(selection:items:) { pyreonTab in switch pyreonTab { … } }`
 * (PyreonNavigation.swift → `TabView`). The tab bar is built at compile time
 * from the literal `<Tab>` entries; each tab's content is one `case`.
 *
 * `value` follows `<Toggle>`'s two shapes: a bare signal binds two-way
 * (`$tab`, when `onChange` is absent or only sets that signal), anything else
 * needs `onChange` and becomes a custom `Binding` (see `swiftProjectedSignal`).
 */
function emitSwiftTabs(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const routerBound = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'router',
  )
  if (routerBound !== undefined) return emitSwiftRouterTabs(e, routerBound, indent)
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  // A selection typed by a string-literal union (`signal<Section>('feed')`)
  // is a native ENUM here, so the tab values must be its cases — the runtime
  // is generic over the selection type for exactly this reason.
  const enumType = valueAttr === undefined ? undefined : enumTypeOfExpr(unwrapAccessorArrow(valueAttr.value))
  const onChange = swiftValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    enumType === undefined ? { kind: 'string' } : { kind: 'typeRef', name: enumType, args: [] },
  )
  const { tabs, warnings } = planTabs(e)
  for (const w of warnings) pushEmitWarning(w)
  let binding: string
  const projected = valueAttr === undefined ? undefined : swiftProjectedSignal(valueAttr.value, onChange?.handler)
  if (valueAttr !== undefined && projected !== undefined) {
    binding = `$${swiftIdent(projected)}`
  } else if (valueAttr !== undefined && onChange !== undefined) {
    const getExpr = emitSwiftExpr(unwrapAccessorArrow(valueAttr.value), indent)
    const setter = emitSwiftCallbackArg(onChange.handler, indent + 4, false)
    binding = `Binding(get: { ${getExpr} }, set: ${onChange.handler.kind === 'arrow' && onChange.handler.params.length > 0 ? setter : `{ _ in ${stripSwiftClosureBody(setter)} }`})`
  } else {
    pushEmitWarning(
      '<Tabs>: needs `value` bound to a signal (`value={tab}`) or `value` + `onChange` — without one the selection cannot change on iOS, so it renders as an empty view.',
    )

    return `EmptyView()${emitSwiftLayoutModifiers(e)}`
  }
  if (tabs.length === 0) return `EmptyView()${emitSwiftLayoutModifiers(e)}`
  const tabValue = (v: string): string => (enumType === undefined ? swiftStr(v) : `${enumType}.${swiftCaseName(enumType, v)}`)
  const p = ' '.repeat(indent)
  const itemPad = ' '.repeat(indent + 2)
  const items = tabs
    .map((t) => {
      const label = t.label.kind === 'literal' ? swiftStr(t.label.text) : emitSwiftExpr(t.label.expr, indent + 2)
      const image = t.icon === undefined ? '' : `, systemImage: ${swiftStr(t.icon.sf)}`
      return `${itemPad}PyreonTabItem(value: ${tabValue(t.value)}, label: ${label}${image}),`
    })
    .join('\n')
  const cases = tabs
    .map((t) => `${itemPad}case ${tabValue(t.value)}:\n${emitSwiftNavPane(t.children, indent + 4)}`)
    .join('\n')

  return (
    `PyreonTabs(selection: ${binding}, items: [\n${items}\n${p}]) { pyreonTab in\n` +
    `${itemPad}switch pyreonTab {\n${cases}\n${itemPad}default:\n${itemPad}  EmptyView()\n${itemPad}}\n` +
    `${p}}${emitSwiftLayoutModifiers(e)}`
  )
}

/**
 * #4060 — `<Tabs router={r}>` bound to a tab-bar router (`createRouter({ tabs })`)
 * → `PyreonRouterTabs(router:items:)`: the selection IS the router's active
 * tab, a tap goes through `selectTab` (a re-tap pops that tab to its root), and
 * each `<Tab>`'s `<RouterView />` becomes the tab's own `PyreonTabStack`.
 */
function emitSwiftRouterTabs(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  routerAttr: Extract<AttrIR, { kind: 'attr' }>,
  indent: number,
): string {
  const ctx = _activeRouterTabsSwift
  if (
    ctx === null ||
    routerAttr.value.kind !== 'identifier' ||
    routerAttr.value.name !== ctx.routerName ||
    ctx.tab !== null
  ) {
    pushEmitWarning(
      '<Tabs router={…}>: the router must be the `createRouter({ routes, tabs })` router of the enclosing <RouterProvider>, named directly (and <Tabs> may not sit inside one of its own tabs) — otherwise there are no per-tab stacks to bind, so it renders as an empty view on iOS.',
    )

    return `EmptyView()${emitSwiftLayoutModifiers(e)}`
  }
  const { tabs, warnings } = planRouterTabs(e, ctx.tabs)
  for (const w of warnings) pushEmitWarning(w)
  if (tabs.length === 0) return `EmptyView()${emitSwiftLayoutModifiers(e)}`
  const p = ' '.repeat(indent)
  const itemPad = ' '.repeat(indent + 2)
  const items = tabs
    .map((t) => {
      const label = t.label.kind === 'literal' ? swiftStr(t.label.text) : emitSwiftExpr(t.label.expr, indent + 2)
      const image = t.icon === undefined ? '' : `, systemImage: ${swiftStr(t.icon.sf)}`
      return `${itemPad}PyreonTabItem(value: ${swiftStr(t.value)}, label: ${label}${image}),`
    })
    .join('\n')
  const cases = tabs
    .map((t) => {
      ctx.tab = ctx.tabs.find((x) => x.name === t.value) ?? null
      try {
        return `${itemPad}case ${swiftStr(t.value)}:\n${emitSwiftNavPane(t.children, indent + 4)}`
      } finally {
        ctx.tab = null
      }
    })
    .join('\n')

  return (
    `PyreonRouterTabs(router: ${ctx.routerExpr}, items: [\n${items}\n${p}]) { pyreonTab in\n` +
    `${itemPad}switch pyreonTab {\n${cases}\n${itemPad}default:\n${itemPad}  EmptyView()\n${itemPad}}\n` +
    `${p}}${emitSwiftLayoutModifiers(e)}`
  )
}

/**
 * #4060 — one tab's navigation stack: `PyreonTabStack(router:tab:) { root }`
 * where `root` is the route at the tab's root path, carrying the router's
 * whole `navigationDestination` dispatch for whatever the tab pushes.
 */
function emitSwiftTabStack(
  ctx: NonNullable<typeof _activeRouterTabsSwift>,
  indent: number,
): string {
  const tab = ctx.tab
  if (tab === null) {
    pushEmitWarning(
      '<RouterView /> inside a tab-bar router (createRouter({ tabs })) must sit inside a <Tab> of its <Tabs router> — each tab owns one stack. This one renders nothing on iOS.',
    )

    return 'EmptyView()'
  }
  const pad = ' '.repeat(indent + 2)
  const rootRoute = tabRootRoute(ctx.routes.routes, tab.root)
  let rootView = rootRoute === undefined ? undefined : swiftStackRoot(ctx.routes, rootRoute.path, indent + 2)
  if (rootView === undefined) {
    pushEmitWarning(missingTabRootWarning(tab))
    rootView = `Text(verbatim: ${swiftStr(`Pyreon Router: no route for ${tab.root}`)})`
  }

  if (_guardedRouters.has(ctx.routerName)) {
    rootView = swiftJudgedRoot(ctx.routes, ctx.routerExpr, tab, rootView, indent + 2)
  }

  return `PyreonTabStack(router: ${ctx.routerExpr}, tab: ${swiftStr(tab.name)}) {\n${pad}${rootView}${SWIFT_SCREEN_FRAME}${emitSwiftNavigationDestination(ctx.routes, indent + 4, swiftBackButton(ctx.routerName, ctx.routerExpr))}\n${' '.repeat(indent)}}`
}

/** Over a refused root page there is nothing to go back to, so a screen pushed there shows no back button. */
function swiftBackButton(routerName: string, routerExpr: string): string {
  return _guardedRouters.has(routerName) ? `.navigationBarBackButtonHidden(!${routerExpr}.canGoBack)` : ''
}

/**
 * The page a stack opens on (a tab's own, or the app's), for a router with global guards: refused by them, it shows what
 * every refused route does, until a navigation the guards allow.
 */
function swiftJudgedRoot(plan: RoutePlan, routerExpr: string, tab: { readonly name: string; readonly root: string } | undefined, page: string, indent: number): string {
  const refused = `${routerExpr}.rootRefused(${tab === undefined ? '' : swiftStr(tab.name)})`

  return `Group { if ${refused} { ${swiftDenied(plan, swiftStr(tab?.root ?? '/'), indent)} } else { ${page} } }`
}

/**
 * Emit `<Split sidebar showDetail onBack>detail</Split>` as the runtime
 * `PyreonSplit(showDetail:onBack:) { sidebar } detail: { detail }`
 * (PyreonNavigation.swift → `NavigationSplitView`, or a pushed detail on a
 * compact `NavigationStack`).
 */
function emitSwiftSplit(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const showAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'showDetail',
  )
  const onBack = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'back',
  )
  const sidebar = planSplitSidebar(e)
  if (sidebar.kind === 'unsupported') pushEmitWarning(sidebar.warning)
  if (showAttr === undefined) {
    pushEmitWarning(
      '<Split>: no `showDetail` — on a compact iPhone width the detail can never be shown, only the sidebar.',
    )
  }
  if (onBack === undefined) {
    pushEmitWarning(
      '<Split>: no `onBack` — the system back button and swipe-back on a compact width cannot clear your `showDetail` state, so the detail is pushed again on the next render.',
    )
  }
  const show = showAttr === undefined ? 'false' : emitSwiftSignalRead(unwrapAccessorArrow(showAttr.value))
  const back = onBack === undefined ? '{ }' : emitSwiftAction(onBack.handler, indent + 2)
  const p = ' '.repeat(indent)
  const side = emitSwiftNavPane(sidebar.kind === 'view' ? sidebar.children : [], indent + 2)
  const detail = emitSwiftNavPane(e.children, indent + 2)

  return (
    `PyreonSplit(showDetail: ${show}, onBack: ${back}) {\n${side}\n${p}} detail: {\n${detail}\n${p}}` +
    emitSwiftLayoutModifiers(e)
  )
}

/**
 * Emit `<Press onPress={fn}>{anything}</Press>` as a chrome-less
 * SwiftUI `Button(action: { handler }) { content }`.
 *
 * The "make this clickable but don't add button styling" pattern is the
 * explicit-`action:` Button initializer combined with
 * `.buttonStyle(.plain)` so the system button chrome doesn't override
 * the content's existing styling. (NOT the label-first
 * `Button { content } action: { … }` multiple-trailing-closure form —
 * that crashed swiftc's argument-label diagnoser; see the emit site.)
 *
 * `onPress` is the canonical Pyreon event name (mapped to `action:`
 * here per the per-platform-event-name table in the plan).
 */
/**
 * A `<Gesture onPan|onPinch|onRotate>` handler as a Swift `(PyreonXEvent) -> Void`
 * closure. The parameter is typed (gesture-events.ts) so `e.dx` infers Double
 * inside the body; a zero-parameter arrow ignores the event (`_ in`), and a
 * bare function reference is called with it.
 */
function emitSwiftGestureHandler(given: ExprIR, name: GestureEventName, indent: number): string {
  const handler = calledHandler(given, [GESTURE_EVENTS[name].type], swiftHandlerScope(), 'pyreonEvent')
  const param = handler.kind === 'arrow' ? handler.params[0] : undefined
  if (param === undefined) return `{ _ in${emitSwiftAction(handler, indent).slice(1)}`

  return withSwiftLocals([[param, GESTURE_EVENTS[name].type]], () =>
    emitSwiftCallbackArg(handler, indent, false),
  )
}

/**
 * `<Gesture>` → `PyreonGesture(onPan:onPinch:onRotate:) { … }`
 * (@pyreon/native-runtime-swift). The runtime owns the recognisers — a
 * SIMULTANEOUS DragGesture / MagnifyGesture / RotateGesture, each attached only
 * when its handler is non-nil — and the start/change/end bookkeeping, so the
 * emit is the handlers and the content. The generic tail carries testid,
 * a11y and transforms (a transform on the region itself is warned at parse).
 */
function emitSwiftGesture(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const args: string[] = []
  for (const name of GESTURE_EVENT_NAMES) {
    const attr = e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === name,
    )
    if (attr !== undefined) {
      args.push(`${GESTURE_EVENTS[name].param}: ${emitSwiftGestureHandler(attr.handler, name, indent)}`)
    }
  }
  const head = `PyreonGesture(${args.join(', ')})`
  const tail = emitSwiftLayoutModifiers(e)
  if (e.children.length === 0) return `${head} { EmptyView() }${tail}`
  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')

  return `${head} {\n${contentLines}\n${' '.repeat(indent)}}${tail}`
}

/**
 * A pressable whose `style` keys on the press state (a rocketstyle `active:`
 * block — see `PRESSED_STATE_IDENT`). The style half is lowered INSIDE a
 * `PyreonPressStyle` ButtonStyle, whose closure receives the label and
 * SwiftUI's own `configuration.isPressed` under that name, so the connector's
 * ordinary reactive-condition path does the rest. The remaining modifiers
 * (testid, a11y, margin, …) stay on the button itself, where XCUITest and
 * VoiceOver read them.
 *
 * Deliberately a ButtonStyle and not a `DragGesture(minimumDistance: 0)`
 * tracker: a zero-distance drag attached to a Button blocks the enclosing
 * ScrollView and can swallow the tap. `isPressed` is the platform's own state —
 * it ends on scroll-cancel exactly as the button's highlight does.
 */
function swiftPressedStyle(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
): { buttonStyle: string; rest: Extract<ExprIR, { kind: 'jsx-element' }> } | null {
  const styleAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'style',
  )
  if (styleAttr === undefined || !styleUsesPressedState(styleAttr.value)) return null
  const { modifiers, warnings, needsSizeClass } = styleToNativeModifiers(
    styleAttr.value,
    'swift',
    e.tag,
    (cond) => swiftCondition(cond, (x) => emitSwiftExpr(x, 0)),
  )
  for (const w of warnings) _emitWarnings.push(w)
  if (needsSizeClass === true) _usesSizeClass = true

  return {
    buttonStyle: `.buttonStyle(PyreonPressStyle { label, ${PRESSED_STATE_IDENT} in label${modifiers.join('')} })`,
    rest: { ...e, attrs: e.attrs.filter((a) => a !== styleAttr) },
  }
}

/**
 * A numeric shape / canvas prop as a Swift `Double` argument. A literal is
 * passed bare; an expression is wrapped in `Double(…)` because a signal written
 * only with integers is an `Int` here and the runtime builders take Double.
 * Absent → `fallback`, or a named warning and `0` for a required prop.
 */
function swiftCanvasNumber(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  prop: string,
  fallback: number | undefined,
): string {
  const a = e.attrs.find(
    (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === prop,
  )
  if (a === undefined) {
    if (fallback !== undefined) return String(fallback)
    _emitWarnings.push(`<${e.tag}> is missing its required \`${prop}\` prop — drawn with ${prop}=0 on native.`)
    return '0'
  }
  const v = unwrapAccessorArrow(a.value)
  if (v.kind === 'literal' && typeof v.value === 'number') return String(v.value)
  if (v.kind === 'unary' && v.op === '-' && v.argument.kind === 'literal' && typeof v.argument.value === 'number') {
    return `-${v.argument.value}`
  }

  return `Double(${emitSwiftExpr(v, 0)})`
}

/** A shape colour prop (token / `#hex`, static or a two-literal ternary) → `Color(…)` or undefined. */
function swiftShapeColor(e: Extract<ExprIR, { kind: 'jsx-element' }>, prop: string): string | undefined {
  return swiftStylingValue(e, prop, (v) => {
    const c = shapeColorLiteral(String(v), 'swift')
    if (c !== null) return c
    _emitWarnings.push(
      `<${e.tag} ${prop}="${String(v)}">: not a colour token or #hex literal — drawn with the \`text\` colour on native.`,
    )

    return resolveColor('text', 'swift')
  })
}

/**
 * `<Canvas width height>` → `PyreonCanvas(width:height:) { … }`
 * (@pyreon/native-runtime-swift): a clipped top-leading ZStack, so every child
 * draws in the canvas's own coordinates. The generic tail carries background,
 * testid, a11y and transforms.
 */
function emitSwiftCanvas(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const head = `PyreonCanvas(width: ${swiftCanvasNumber(e, 'width', undefined)}, height: ${swiftCanvasNumber(e, 'height', undefined)})`
  const tail = emitSwiftLayoutModifiers(e)
  if (e.children.length === 0) return `${head} { EmptyView() }${tail}`
  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')

  return `${head} {\n${contentLines}\n${' '.repeat(indent)}}${tail}`
}

/**
 * A `<Canvas>` shape → `PyreonShape(<path builder>, fill:, stroke:, lineWidth:)`.
 * With no paint at all a shape is filled with the `text` colour (the web impl
 * applies the same rule), and `<CanvasLine>` is only ever stroked.
 */
function emitSwiftCanvasShape(e: Extract<ExprIR, { kind: 'jsx-element' }>): string {
  const spec = CANVAS_SHAPES[e.tag]!
  const args = spec.args.map((arg) => {
    let value: string
    if (arg.kind === 'string') {
      const a = e.attrs.find(
        (x): x is Extract<AttrIR, { kind: 'attr' }> => x.kind === 'attr' && x.name === arg.prop,
      )
      if (a === undefined) {
        _emitWarnings.push(`<${e.tag}> is missing its required \`${arg.prop}\` prop — nothing is drawn on native.`)
        value = '""'
      } else {
        value = emitSwiftExpr(unwrapAccessorArrow(a.value), 0)
      }
    } else {
      value = swiftCanvasNumber(e, arg.prop, arg.default)
    }

    return arg.label === '' ? value : `${arg.label}: ${value}`
  })
  const fill = spec.strokeOnly ? undefined : swiftShapeColor(e, 'fill')
  let stroke = swiftShapeColor(e, 'stroke')
  if (spec.strokeOnly && stroke === undefined) stroke = resolveColor('text', 'swift')
  const fillArg = fill ?? (stroke === undefined ? resolveColor('text', 'swift') : 'nil')
  const width = stroke === undefined ? '0' : swiftCanvasNumber(e, 'strokeWidth', 1)

  return `PyreonShape(${spec.swift}(${args.join(', ')}), fill: ${fillArg}, stroke: ${stroke ?? 'nil'}, lineWidth: ${width})`
}

/**
 * `<CanvasText x y size fill>` → `PyreonCanvasText(x:y:size:color:) { Text(…) }`.
 * The content is the ordinary `<Text>` emit (interpolation, signal reads); the
 * runtime positions its TOP-LEFT at (x, y), the same as the web's
 * `dominant-baseline="hanging"`.
 */
function emitSwiftCanvasText(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const text = emitSwiftText(madeElement('Text', [], e.children, e), indent + 2)
  const color = swiftShapeColor(e, 'fill') ?? resolveColor('text', 'swift')
  const head = `PyreonCanvasText(x: ${swiftCanvasNumber(e, 'x', undefined)}, y: ${swiftCanvasNumber(e, 'y', undefined)}, size: ${swiftCanvasNumber(e, 'size', 14)}, color: ${color})`

  return `${head} {\n${' '.repeat(indent + 2)}${text}\n${' '.repeat(indent)}}`
}

function emitSwiftPress(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  // Recognize both `onPress` (canonical) and the legacy `onClick`
  // shape so PMTC source migrating from the SwiftUI-flavored vocab
  // (where <Button> takes onClick) compiles without rewrites.
  const onPress = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> =>
      a.kind === 'event' && (a.name === 'press' || a.name === 'click'),
  )
  const action = onPress ? emitSwiftAction(onPress.handler, indent) : '{}'
  // `onLongPress` → a `.simultaneousGesture(LongPressGesture(...))`. A bare
  // `.onLongPressGesture { }` on a Button does NOT fire — the Button's own
  // tap recognizer swallows the press (device-found: the emit typechecks
  // but the gesture never triggers on a real Simulator). A SIMULTANEOUS
  // LongPressGesture coexists with the button, so a quick tap still fires
  // `action` and a >=0.5s hold fires the long-press. `emitSwiftAction`
  // returns a `() -> Void` closure `{ … }`; `.onEnded` wants `(Bool) ->
  // Void`, so inject `_ in` after the opening brace.
  const onLongPress = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'longpress',
  )
  const longGesture = onLongPress
    ? `.simultaneousGesture(LongPressGesture(minimumDuration: 0.5).onEnded ${emitSwiftAction(
        onLongPress.handler,
        indent,
      ).replace(/^\{/, '{ _ in')})`
    : ''

  // `onSwipeLeft` / `onSwipeRight` (and `onSwipeUp` / `onSwipeDown`) → a HIGH-PRIORITY DragGesture — NOT
  // `.simultaneousGesture` like long-press. Device-found: a SwiftUI
  // Button fires on touch-up-INSIDE regardless of drag distance, so a
  // simultaneous drag and the tap BOTH fired on a real swipe and the tap
  // won the state write (XCUITest read `Swiped: tap` after a swipe).
  // `.highPriorityGesture` CLAIMS the gesture once it exceeds
  // `minimumDistance: 20`, so the Button never fires for drags; a real
  // tap moves <20pt, the drag fails, and the tap passes through to the
  // Button — exactly the swipe/tap split. (Long-press must stay
  // SIMULTANEOUS: a high-priority hold would delay every tap.)
  // Horizontal-dominance guard so a sloppy vertical scroll never fires a
  // swipe; ±40pt end-translation threshold matches the Compose emit and
  // the web polyfill. Handlers are `() -> Void` closures from
  // `emitSwiftAction` — invoked in place via `(<closure>)()`.
  const swipeAttr = (name: string) =>
    e.attrs.find((a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === name)
  // One axis's branches: the negative direction, then (`else`) the positive one.
  const swipeAxis = (axis: 'width' | 'height', neg: string, pos: string): string[] => {
    const onNeg = swipeAttr(neg)
    const onPos = swipeAttr(pos)
    const out: string[] = []
    if (onNeg) out.push(`if value.translation.${axis} < -40 { (${emitSwiftAction(onNeg.handler, indent)})() }`)
    if (onPos) {
      out.push(
        `${onNeg ? 'else ' : ''}if value.translation.${axis} > 40 { (${emitSwiftAction(onPos.handler, indent)})() }`,
      )
    }

    return out
  }
  // `onSwipeUp` / `onSwipeDown` ride the SAME drag behind a vertical-dominance
  // guard (SwiftUI's translation.height is positive downward, like the web's
  // clientY), so one gesture is at most one swipe.
  const horizontal = swipeAxis('width', 'swipeleft', 'swiperight')
  const vertical = swipeAxis('height', 'swipeup', 'swipedown')
  const guarded: string[] = []
  if (horizontal.length > 0) {
    guarded.push(`if abs(value.translation.width) > abs(value.translation.height) { ${horizontal.join(' ')} }`)
  }
  if (vertical.length > 0) {
    guarded.push(
      `${guarded.length > 0 ? 'else ' : ''}if abs(value.translation.height) > abs(value.translation.width) { ${vertical.join(' ')} }`,
    )
  }
  const swipeGesture =
    guarded.length > 0
      ? `.highPriorityGesture(DragGesture(minimumDistance: 20).onEnded { value in ${guarded.join(' ')} })`
      : ''

  const pad = ' '.repeat(indent + 2)
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
  const pressedStyle = swiftPressedStyle(e)
  const modifiers = emitSwiftLayoutModifiers(pressedStyle?.rest ?? e)
  const buttonStyle = pressedStyle?.buttonStyle ?? '.buttonStyle(.plain)'
  // `.buttonStyle(.plain)` strips system chrome; matches the canonical
  // "Press = un-styled clickable wrapper" contract.
  //
  // Form: `Button(action: { … }) { <content> }`. The earlier
  // `Button { <content> } action: { … }` (label-first multiple-trailing-
  // closure) shape CRASHED swiftc's argument-label diagnoser
  // (`diagnoseArgumentLabelError` assertion) — it parsed fine (so the
  // `-parse` gate waved it through) but failed real `-typecheck`. The
  // explicit `action:` argument form is the unambiguous canonical
  // SwiftUI Button initializer and type-checks clean. (`action` already
  // carries its `{ … }` braces from `emitSwiftAction`.)
  // `disabled` — the SAME prop `<Button>` has honoured all along, and `<Press>`
  // never did. Not a cosmetic drop: a disabled Press stayed tappable and fired
  // its handler on both targets, while the sibling primitive in this same file
  // got it right. Uses the existing helper, which already handles the literal,
  // the `disabled={false}` no-op, and a signal-bound expression.
  const disabledMod = swiftDisabledModifier(e)

  return `Button(action: ${action}) {\n${contentLines}\n${' '.repeat(indent)}}${buttonStyle}${disabledMod}${modifiers}${longGesture}${swipeGesture}`
}

/**
 * Emit `<Field value={signal} onChangeText={fn} kind?>` as
 * `TextField("...", text: $signal)` (or `SecureField` for
 * `kind="password"`).
 *
 * - `value` MUST be a known signal in scope — emits as `$signal` per
 *   the SwiftUI binding-projection contract (same shape G1 #841 used
 *   for legacy <TextField>).
 * - `placeholder` → first positional arg of TextField/SecureField
 * - `kind="password"` → SecureField; other kinds → TextField (Swift
 *   has no built-in numeric/email keyboard distinction at the type
 *   level — that's a `.keyboardType(.emailAddress)` modifier; deferred
 *   to a future arc).
 * - `disabled` → `.disabled(true)` modifier.
 * - `onSubmit` → `.onSubmit { handler() }` modifier (Phase 2 G2 shape).
 */
function emitSwiftField(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  const placeholder = swiftFieldPlaceholder(e)

  const bindingExpr =
    valueAttr === undefined
      ? undefined
      : pluginValueBinding(valueAttr.value, 'swift', _pluginScope, () => swiftEmitContext(indent))

  // `value` MUST name a signal in scope (canonical contract) OR a form
  // dict field (above). Anything else falls through to the generic emit
  // to preserve current behaviour and avoid silently producing broken
  // Swift.
  // Three supported shapes set `textArg`; anything else falls through to
  // generic emit (avoid silently producing broken Swift):
  //   1. form binding (`bindingExpr`, above)
  //   2. bare-signal value (`value={signal}` → `$signal`)
  //   3. controlled value + onChange (`value={expr()} onChange={(v)=>…}`)
  //      → a custom `Binding(get:set:)`, mirroring Toggle's Shape 2.
  // Shape 3 closes a real silent-corruption hole the `-typecheck` gate
  // surfaced: the controlled shape previously fell to generic emit →
  // invalid `Field(value: …)` (`-parse` accepted it; `-typecheck`
  // rejected with `cannot find 'Field' in scope`).
  // The CANONICAL `<Field>` change event is `onChangeText` (event name
  // `'changetext'`) — what native-tasks + the docs use, and what the Kotlin
  // emit already detects. Swift previously checked only `'change'` (the web
  // overload), so the idiomatic controlled field `value={s()}
  // onChangeText={(v) => s.set(v)}` ran on Android but fell through to the
  // broken generic `Field(value: …)` on iOS — a "one code, run everywhere"
  // break. Accept both (canonical `changetext` first, web-style `change` for
  // compat).
  const onChangeAttr = swiftValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> =>
        a.kind === 'event' && (a.name === 'changetext' || a.name === 'change'),
    ),
    { kind: 'string' },
  )
  const projected = valueAttr === undefined ? undefined : swiftProjectedSignal(valueAttr.value, onChangeAttr?.handler)
  let textArg: string
  if (bindingExpr !== undefined) {
    textArg = bindingExpr
  } else if (projected !== undefined) {
    textArg = `$${swiftIdent(projected)}`
  } else if (valueAttr !== undefined && onChangeAttr !== undefined) {
    // Unwrap a zero-arg accessor arrow: `value={() => v()}` is a reactive read,
    // so the Binding get must return `v`, not the closure `{ v }` (which would
    // make the get return `() -> String`, not `String` — a type error).
    const getExpr = swiftTextExpr(unwrapAccessorArrow(valueAttr.value), indent + 4)
    const writeBody = stripSwiftClosureBody(emitSwiftAction(onChangeAttr.handler, indent + 4))
    const handlerParam =
      onChangeAttr.handler.kind === 'arrow' && onChangeAttr.handler.params.length > 0
        ? swiftIdent(onChangeAttr.handler.params[0]!)
        : '_'
    const inner = ' '.repeat(indent + 4)
    const pad = ' '.repeat(indent + 2)
    textArg = `Binding(\n${inner}get: { ${getExpr} },\n${inner}set: { ${handlerParam} in ${writeBody} }\n${pad})`
  } else {
    return emitSwiftGeneric(e, indent)
  }

  // A date / time kind is a different control — the runtime's PyreonDateField
  // (a SwiftUI DatePicker) over the same String binding. Decided by the helper
  // both emitters share (date-field-shape.ts).
  const dateShape = resolveDateFieldShape(e, readStaticAttr)
  if (dateShape !== undefined) {
    _emitWarnings.push(...dateShape.warnings)
    const bound = (b: DateBound | undefined) =>
      b === undefined ? undefined : b.kind === 'static' ? swiftStr(b.value) : emitSwiftExpr(b.expr, 0)
    const args = [`value: ${textArg}`, `kind: .${dateShape.kind}`]
    const min = bound(dateShape.min)
    const max = bound(dateShape.max)
    if (min !== undefined) args.push(`min: ${min}`)
    if (max !== undefined) args.push(`max: ${max}`)
    if (e.attrs.some((a) => a.kind === 'attr' && a.name === 'placeholder')) {
      args.push(`placeholder: ${placeholder}`)
    }
    let dateResult = `PyreonDateField(${args.join(', ')})`
    const disabledDate = swiftDisabledModifier(e)
    if (disabledDate) dateResult += `\n${' '.repeat(indent + 2)}${disabledDate}`
    dateResult += emitSwiftLayoutModifiers(e)

    return dateResult
  }

  // `multiline` / `lines` — resolved by the helper both emitters share, so the
  // text-area decision (and what a text area drops) cannot drift per target.
  const shape = resolveFieldShape(e, readStaticAttr)
  _emitWarnings.push(...shape.warnings)
  let result: string
  if (shape.multiline) {
    // `axis: .vertical` makes the field wrap and take newlines; `.lineLimit(n,
    // reservesSpace: true)` makes it exactly `n` rows tall and scroll past them
    // — a web `<textarea rows=n>`, not an auto-growing field. Both are iOS 16;
    // the runtime targets 17.
    const lines =
      shape.lines.kind === 'static'
        ? String(shape.lines.n)
        : `max(1, Int(${emitSwiftExpr(shape.lines.expr, 0)}))`
    result = `TextField(${placeholder}, text: ${textArg}, axis: .vertical)\n${' '.repeat(indent + 2)}.lineLimit(${lines}, reservesSpace: true)`
  } else {
    result = swiftFieldViewExpr(e, placeholder, textArg)
  }
  // Field chrome (#4482). The iOS default text-field style is borderless — a
  // placeholder floating on the page that does not read as an input — while
  // the web Field draws a 1px grey rounded border and Compose's TextField a
  // filled box with an underline. `.roundedBorder` is SwiftUI's bordered
  // field. It is an environment style, so it reaches both views of the
  // `kind` ternary's AnyView branches and a multiline `axis: .vertical` field.
  // An app that draws the field's surface itself (a `background` prop, or a
  // background / border in `style`) keeps its own look, as on the web, where
  // `style` merges over the built-in border.
  if (!swiftDrawsOwnSurface(e)) {
    result += `\n${' '.repeat(indent + 2)}.textFieldStyle(.roundedBorder)`
  }

  // onSubmit modifier (Pyreon canonical event for keyboard "done").
  const onSubmit = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'submit',
  )
  if (onSubmit && shape.honourSubmit) {
    result += `\n${' '.repeat(indent + 2)}.onSubmit ${emitSwiftAction(onSubmit.handler, indent + 2)}`
  }
  // `kind` → the software KEYBOARD. The web gets this free from `<input type>`;
  // SwiftUI needs the modifier, and its absence meant a phone raised full
  // QWERTY where the same source showed a numeric pad in a browser. Previously
  // deferred ("that's a `.keyboardType(.emailAddress)` modifier; deferred to a
  // future arc") — the view TYPE already switches for `password`, so only the
  // keyboard half was missing.
  //
  // `password` is deliberately absent from the map: it selects SecureField, and
  // a masked field keeps the default keyboard.
  const kindForKeyboard = shape.honourKind ? readStaticAttr(e, 'kind') : undefined
  const kb = typeof kindForKeyboard === 'string' ? FIELD_KEYBOARD_SWIFT[kindForKeyboard] : undefined
  if (kb !== undefined) {
    result += `\n${' '.repeat(indent + 2)}.keyboardType(${kb})`
  }
  // Use the shared helper (like Button) so a DYNAMIC `disabled={busy()}` lowers
  // to `.disabled(<expr>)` instead of being silently dropped by readStaticAttr.
  const disabledMod = swiftDisabledModifier(e)
  if (disabledMod) {
    result += `\n${' '.repeat(indent + 2)}${disabledMod}`
  }
  result += emitSwiftLayoutModifiers(e)

  return result
}

/**
 * `<Select value options onChange placeholder? disabled?>` → the runtime's
 * `PyreonSelect` (a menu-style `Picker`). The option list is resolved by the
 * helper both emitters share (`select-shape.ts`).
 *
 * Writes always go through `onChange`, even for a bare-signal `value`: the web
 * calls `onChange` for every user choice, so a `$signal` projection — which
 * would write the signal and skip the handler — would drop whatever else the
 * handler does.
 */
function emitSwiftSelect(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const attr = (n: string) =>
    e.attrs.find((a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === n)
  const valueAttr = attr('value')
  const onChange = swiftValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    { kind: 'string' },
  )
  if (valueAttr === undefined || onChange === undefined) {
    _emitWarnings.push(
      '<Select> needs both `value` and `onChange` to lower — without them there is no selection to show or write. Rendered as nothing on iOS.',
    )

    return 'EmptyView()'
  }
  const optionsAttr = attr('options')
  const optionsExpr = optionsAttr === undefined ? undefined : unwrapAccessorArrow(optionsAttr.value)
  const elementType = (() => {
    if (optionsExpr === undefined) return undefined
    const t = inferType(optionsExpr, _activeInferCtx)
    return t.kind === 'array' ? t.element : undefined
  })()
  const shape = resolveSelectOptions(optionsExpr, elementType, (name) => _structDefs.find((d) => d.name === name), (name) => _enumNames.has(name))
  _emitWarnings.push(...shape.warnings)
  const pad = ' '.repeat(indent + 2)
  const inner = ' '.repeat(indent + 4)
  let options: string
  if (shape.options === null) {
    options = '[]'
  } else if (shape.options.kind === 'literal') {
    const items = shape.options.items.map((it) => {
      const disabled = it.disabled !== undefined ? `, disabled: ${emitSwiftExpr(it.disabled, indent + 4)}` : ''
      return `PyreonSelectOption(value: ${swiftTextExpr(it.value, indent + 4)}, label: ${swiftTextExpr(it.label, indent + 4)}${disabled})`
    })
    options = items.length === 0 ? '[]' : `[\n${items.map((i) => inner + i).join(',\n')}\n${pad}]`
  } else if (shape.options.kind === 'passthrough') {
    options = emitSwiftExpr(shape.options.source, indent + 2)
  } else {
    const disabled =
      shape.options.disabled === 'optional'
        ? ', disabled: $0.disabled ?? false'
        : shape.options.disabled === 'required'
          ? ', disabled: $0.disabled'
          : ''
    options = `(${emitSwiftExpr(shape.options.source, indent + 2)}).map { PyreonSelectOption(value: $0.${shape.options.value}, label: $0.${shape.options.label}${disabled}) }`
  }
  const getExpr = swiftTextExpr(unwrapAccessorArrow(valueAttr.value), indent + 4)
  const writeBody = stripSwiftClosureBody(emitSwiftAction(onChange.handler, indent + 4))
  const param =
    onChange.handler.kind === 'arrow' && onChange.handler.params.length > 0
      ? swiftIdent(onChange.handler.params[0]!)
      : '_'
  const placeholder = (() => {
    const stat = readStaticAttr(e, 'placeholder')
    if (typeof stat === 'string') return `, placeholder: ${swiftStr(stat)}`
    const a = attr('placeholder')

    return a !== undefined ? `, placeholder: ${emitSwiftExpr(unwrapAccessorArrow(a.value), 0)}` : ''
  })()
  let result =
    `PyreonSelect(\n` +
    `${pad}selection: Binding(get: { ${getExpr} }, set: { ${param} in ${writeBody} }),\n` +
    `${pad}options: ${options}${placeholder}\n` +
    `${' '.repeat(indent)})`
  const disabledMod = swiftDisabledModifier(e)
  if (disabledMod) result += `\n${pad}${disabledMod}`
  result += emitSwiftLayoutModifiers(e)

  return result
}

/**
 * Emit `<Toggle value={signal} onChange={fn}>` as SwiftUI's
 * `Toggle("", isOn: $signal)` with a two-way binding to the signal.
 *
 * `<Toggle>` has no label prop, so the emit always chains `.labelsHidden()`:
 * a SwiftUI `Toggle` with an empty label still lays out label + spacer +
 * switch and takes the free width of its row, where the web checkbox and the
 * Compose `Switch` hug the control (#4344).
 *
 * Canonical contract: `value` MUST name a signal in scope (matches the
 * `<Field value={signal}>` shape). The two-way binding via SwiftUI's
 * `$signal` projection writes back automatically, so an `onChange` that only
 * sets that signal is redundant on Swift and the binding is emitted directly;
 * a handler that does more goes through a custom `Binding` so it still runs
 * (`swiftProjectedSignal`). (Compose Switch needs `onCheckedChange` explicitly
 * because Kotlin doesn't have property-wrapper bindings; per-target
 * idiom split, mirrors the Field emit pattern.)
 *
 * `disabled` translates to `.disabled(true)` modifier. Layout
 * modifiers from `padding` / `radius` / `background` token props
 * chain via `emitSwiftLayoutModifiers`.
 */
function emitSwiftToggle(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  const valueAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'value',
  )
  if (!valueAttr) {
    return emitSwiftGeneric(e, indent)
  }

  // Two shapes:
  //
  // 1. `value={signal}` — bare identifier matching a signal in scope.
  //    Emit as SwiftUI's two-way binding-projection (`$signal`).
  //    Idiomatic + minimal; used only when `onChange` is absent or only
  //    sets the same signal, since the binding writes back automatically.
  //
  // 2. `value={expr}` — any other expression (member access, function
  //    call, complex expr). Used for parent-owns-state patterns like
  //    `<Toggle value={props.todo.done} onChange={onToggle} />` in a
  //    TodoRow component. Emit as a SwiftUI custom `Binding` that
  //    reads via the expression + writes via the `onChange` handler.
  //    This unblocks <Checkbox> → <Toggle> migration for the common
  //    parent-owns-state shape.
  const onChange = swiftValueChangeEvent(
    e.attrs.find(
      (a): a is Extract<AttrIR, { kind: 'event' }> => a.kind === 'event' && a.name === 'change',
    ),
    { kind: 'boolean' },
  )
  const projected = swiftProjectedSignal(valueAttr.value, onChange?.handler)
  if (projected !== undefined) {
    // Shape 1 — signal binding projection.
    const sig = swiftIdent(projected)
    let result = `Toggle("", isOn: $${sig})\n${' '.repeat(indent + 2)}.labelsHidden()`
    const disabledMod = swiftDisabledModifier(e)
    if (disabledMod) {
      result += `\n${' '.repeat(indent + 2)}${disabledMod}`
    }
    result += emitSwiftLayoutModifiers(e)

    return result
  }

  // Shape 2 — custom Binding. Requires `onChange` to handle writes.
  if (!onChange) {
    // No onChange handler — can't write back. Fall through to generic.
    return emitSwiftGeneric(e, indent)
  }
  // Unwrap a zero-arg accessor arrow: `value={() => on()}` is a reactive read,
  // so the Binding get must return `on`, not the closure `{ on }` (which makes
  // `get: { { on } }` a double closure returning `() -> Bool`, not `Bool`).
  const valueExpr = emitSwiftExpr(unwrapAccessorArrow(valueAttr.value), indent)
  // emitSwiftAction returns a `{ body }` closure — extract the body
  // so we can embed it inside `Binding(set: { _ in body })`.
  const writeClosure = emitSwiftAction(onChange.handler, indent + 4)
  const writeBody = stripSwiftClosureBody(writeClosure)
  // The set-closure must BIND the handler's parameter name to the
  // incoming value, or the body references an undefined identifier.
  // `onChange={(v) => on.set(v)}` lowers its body to `on = v`; the
  // earlier `set: { _ in <body> }` discarded the value (`_`) AND left
  // `v` unbound → swiftc `cannot find 'v' in scope`. (`-parse` waved it
  // through; real `-typecheck` caught it.) Bind the arrow's first param
  // as the closure parameter so `v` resolves; fall back to `_` when the
  // handler takes no param (the body then can't reference the value).
  const handlerParam =
    onChange.handler.kind === 'arrow' && onChange.handler.params.length > 0
      ? swiftIdent(onChange.handler.params[0]!)
      : '_'
  const pad = ' '.repeat(indent + 2)
  const inner = ' '.repeat(indent + 4)
  let result =
    `Toggle("", isOn: Binding(\n` +
    `${inner}get: { ${valueExpr} },\n` +
    `${inner}set: { ${handlerParam} in ${writeBody} }\n` +
    `${pad}))\n` +
    `${pad}.labelsHidden()`
  const disabledMod = swiftDisabledModifier(e)
  if (disabledMod) {
    result += `\n${pad}${disabledMod}`
  }
  result += emitSwiftLayoutModifiers(e)

  return result
}

/**
 * Emit `<Link to="/path">label</Link>` as the runtime-swift
 * `PyreonLink("/path") { Text("label") }`. Maps to
 * `@pyreon/native-router-swift`'s `PyreonLink` (NOT SwiftUI's `Link`
 * which is for external URLs).
 *
 * The `to` prop must be a string literal or string-typed expression.
 * Children render inside the closure body.
 */
function emitSwiftLink(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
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
    // No `to` prop — fall through to generic emit (preserves current
    // behaviour; user gets a clear kind of error from the compiler).
    return emitSwiftGeneric(e, indent)
  }
  // Unwrap a zero-arg accessor arrow: `to={() => url()}` is a reactive read, so
  // PyreonLink's `to` (a String) must be `url`, not the closure `{ url }`
  // (a `() -> String` where a String is expected — a compile error).
  const toExpr = emitSwiftExpr(unwrapAccessorArrow(toAttr.value), indent)
  const pad = ' '.repeat(indent + 2)
  // `<Link>` is a SPECIAL-CASE emitter, so it never reaches the generic
  // modifier tail that turns `data-testid` into `.accessibilityIdentifier`.
  // Without this the identifier is silently dropped and the link is
  // UNQUERYABLE from XCUITest — which is why `Link` sat in the capability
  // matrix's "not individually asserted" list: you cannot assert on an element
  // you cannot select. Every other primitive carries its testid through.
  //
  // `.accessibilityElement(children: .contain)` is added because PyreonLink
  // WRAPS its content: SwiftUI flattens a plain wrapper out of the
  // accessibility tree, so an identifier on it is invisible even though the
  // link renders (the same trap already documented for VStack/ScrollView).
  // `.contain` keeps the child Text individually queryable.
  const testid = readStringAttrExpr(e, 'data-testid', 0)
  // The a11y props come from the SHARED helper. Hand-adding the identifier and
  // stopping there is what dropped `accessibilityLabel` here for the life of
  // this emitter, on both targets — the very audit this comment block calls for.
  const a11y = swiftAccessibilityModifiers(e).join('')
  const tail =
    swiftTransformModifiers(e).join('') +
    (testid === undefined
      ? ''
      : `.accessibilityElement(children: .contain).accessibilityIdentifier(${testid})`) + a11y
  if (e.children.length === 0) {
    return `PyreonLink(${toExpr}) { }${tail}`
  }
  const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')

  return `PyreonLink(${toExpr}) {\n${contentLines}\n${' '.repeat(indent)}}${tail}`
}

/**
 * Emit `<RouterProvider router={r}>...</RouterProvider>` as the
 * runtime-swift `RouterProvider(router: r) { ... }`. Wraps content
 * in the trailing-closure form.
 *
 * C5.2 extension — when the router-attr value names a `kind: 'router'`
 * decl that carries a `routes` array (parsed in C5.1 from
 * `createRouter({ routes: [...] })`), the content closure ALSO gets a
 * `.navigationDestination(for: String.self)` modifier emitting per-route
 * component dispatch:
 *
 *   RouterProvider(router: router) {
 *     RouterView()
 *       .navigationDestination(for: String.self) { path in
 *         if path == "/" { HomePage() }
 *         else if let params = PyreonRouter.matchPath(path, "/users/:id") {
 *           UserPage(params: params)
 *         }
 *       }
 *   }
 *
 * Literal-path routes emit a direct `==` comparison. Param-bearing
 * routes (`:id`) route through the runtime helper `PyreonRouter.matchPath`
 * which returns `[String: String]?` — captured params are passed to the
 * matched component as a `params:` arg.
 *
 * Falls back to the C3 bare-content shape (no navigationDestination)
 * when routes can't be resolved — back-compat with C4 scaffold OR
 * apps that pass a router from outside the component scope.
 */
function emitSwiftRouterProvider(
  e: Extract<ExprIR, { kind: 'jsx-element' }>,
  indent: number,
): string {
  const routerAttr = e.attrs.find(
    (a): a is Extract<AttrIR, { kind: 'attr' }> => a.kind === 'attr' && a.name === 'router',
  )
  if (!routerAttr) {
    return emitSwiftGeneric(e, indent)
  }
  const routerExpr = emitSwiftExpr(routerAttr.value, indent)
  const pad = ' '.repeat(indent + 2)

  // C5.2: look up the named router-decl's routes (if any). Falls back
  // to the C3 bare-content emit when the router-attr is a non-identifier
  // expression OR when the named decl has no routes (C4 scaffold form).
  let routesBlock = ''
  let routes: RoutePlan | undefined
  const routerName = routerAttr.value.kind === 'identifier' ? routerAttr.value.name : ''
  const backButton = swiftBackButton(routerName, routerExpr)
  if (routerAttr.value.kind === 'identifier') {
    routes = _routerRoutes.get(routerAttr.value.name)
    if (routes !== undefined && routes.routes.length > 0) {
      routesBlock = emitSwiftNavigationDestination(routes, indent + 4, backButton)
    }
  }

  // #4060 — a TAB-BAR router: the runtime `RouterProvider` adds no stack of
  // its own (one per tab instead), and the content emits AS WRITTEN — a
  // `<Tabs router>` inside lowers to `PyreonRouterTabs`, each `<RouterView />`
  // in a `<Tab>` to that tab's `PyreonTabStack`.
  const tabsCfg =
    routerAttr.value.kind === 'identifier' ? _routerTabs.get(routerAttr.value.name) : undefined
  if (tabsCfg !== undefined && routes !== undefined && routes.routes.length > 0) {
    const prevTabs = _activeRouterTabsSwift
    _activeRouterTabsSwift = {
      routerName: (routerAttr.value as Extract<ExprIR, { kind: 'identifier' }>).name,
      routerExpr,
      routes,
      tabs: tabsCfg,
      tab: null,
    }
    try {
      if (e.children.length === 0) return `RouterProvider(router: ${routerExpr}) { }`
      const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
      return `RouterProvider(router: ${routerExpr}) {\n${contentLines}\n${' '.repeat(indent)}}`
    } finally {
      _activeRouterTabsSwift = prevTabs
    }
  }

  // R1.1 — when routes are present, pick the HOME route (literal `/` if
  // present, else first non-pattern route, else first route as last
  // resort). The inner `<RouterView />` will emit as that component's
  // invocation instead of bare `RouterView()`, so NavigationStack's
  // initial body renders the home page at app launch. Without this, the
  // body is EmptyView() and iOS apps launch BLANK.
  const prevHomeRoute = _activeHomeRouteSwift
  if (routes !== undefined && routes.routes.length > 0) {
    // The home route may itself be a redirect (`{ path: '/', redirect: '/home' }`); launch renders its target.
    const homeAt = homePath(routes)
    let home = homeAt === undefined ? undefined : swiftStackRoot(routes, homeAt, indent + 2)
    if (home !== undefined) {
      if (_guardedRouters.has(routerName)) home = swiftJudgedRoot(routes, routerExpr, undefined, home, indent + 2)
      _activeHomeRouteSwift = `${home}${SWIFT_SCREEN_FRAME}`
    }
  }

  let result: string
  // With routes known and `<RouterView />` sharing the content with SIBLINGS (a
  // header, a nav bar, a `<Toaster />`), the RouterView alone becomes the
  // navigation stack and the siblings render AROUND it, as written. Inside the
  // stack's root, a sibling was covered the moment any screen was pushed — on
  // the web it persists across navigation. The router is provided to the
  // whole tree so a sibling (a header link) can still navigate. A lone
  // RouterView keeps the shape below unchanged.
  const meaningful = e.children.filter((c) => !(c.kind === 'text' && c.value.trim() === ''))
  const loneRouterView =
    meaningful.length === 1 &&
    meaningful[0]!.kind === 'expr' &&
    meaningful[0]!.expr.kind === 'jsx-element' &&
    meaningful[0]!.expr.tag === 'RouterView'
  if (routes !== undefined && routesBlock !== '' && !loneRouterView && subtreeHasRouterViewSwift(e.children)) {
    const home = _activeHomeRouteSwift ?? 'RouterView()'
    const table = routes
    const prevSlot = _activeRouterSlotSwift
    _activeRouterSlotSwift = (at) =>
      `RouterProvider(router: ${routerExpr}) {\n${' '.repeat(at + 2)}${home}${emitSwiftNavigationDestination(table, at + 4, backButton)}\n${' '.repeat(at)}}`
    try {
      const body =
        meaningful.length === 1
          ? emitSwiftChild(meaningful[0]!, indent)
          : `VStack(alignment: .leading, spacing: 0) {\n${meaningful.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')}\n${' '.repeat(indent)}}`
      result = `${body}\n${' '.repeat(indent)}.environment(\\.pyreonRouter, ${routerExpr})`
    } finally {
      _activeRouterSlotSwift = prevSlot
    }
  } else if (e.children.length === 0) {
    result = `RouterProvider(router: ${routerExpr}) { }`
  } else {
    const contentLines = e.children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
    // When routes are known, append the navigationDestination modifier
    // to the LAST content line (typically a `<RouterView />` emitting
    // the home component now per R1.1). SwiftUI's view-modifier chain
    // attaches to whichever view it follows.
    if (routesBlock !== '') {
      result = `RouterProvider(router: ${routerExpr}) {\n${contentLines}${routesBlock}\n${' '.repeat(indent)}}`
    } else {
      result = `RouterProvider(router: ${routerExpr}) {\n${contentLines}\n${' '.repeat(indent)}}`
    }
  }
  _activeHomeRouteSwift = prevHomeRoute

  return result
}

/**
 * Per-field coercion from matchPath's `[String: String]` dict to the
 * component's typed `params` field. Route params are path segments —
 * always strings on the wire; number/boolean fields coerce with safe
 * defaults (a malformed segment renders the zero value rather than
 * crashing the dispatch).
 */
function swiftParamFieldExpr(f: { name: string; type: TypeIR }): string {
  const read = `${ROUTE_PARAMS}[${swiftStr(f.name)}]`
  const { kind } = unwrapOptionalType(f.type)
  if (typeIsOptional(f.type)) return kind === 'number' ? `${read}.flatMap { Int($0) }` : kind === 'boolean' ? `${read}.map { $0 == "true" }` : read
  if (kind === 'number') return `Int(${read} ?? "") ?? 0`
  if (kind === 'boolean') return `(${read} ?? "") == "true"`

  return `${read} ?? ""`
}

/** The `params` a page or a layout takes from the path of `entry` (`routedParams`). */
function swiftRoutedParams(component: ExprIR, entry: FlatRouteEntry): RoutedParams {
  const name = component.kind === 'identifier' ? component.name : undefined

  return routedParams(component, entry, {
    info: name === undefined ? undefined : _componentParamsInfo.get(name),
    known: name !== undefined && (_componentNames.has(name) || _importedComponentNames.has(name)),
    none: '[:]',
    struct: (typeName, fields) => `${typeName}(${fields.map((f) => `${swiftArgLabel(f.name)}: ${f.value}`).join(', ')})`,
    field: swiftParamFieldExpr,
    missing: (type) => (typeIsOptional(type) ? 'nil' : type.kind === 'number' ? '0' : type.kind === 'boolean' ? 'false' : '""'),
    warn: (message) => void (_emitWarnings.includes(message) || _emitWarnings.push(message)),
  })
}

/** A routed component's call: a page (`User(params: …)`), or a layout around `content` (`Shell(params: …) { … }`). */
function swiftRouted(component: ExprIR, entry: FlatRouteEntry, content: string | undefined, indent: number): string {
  const { arg } = swiftRoutedParams(component, entry)
  const args = arg === undefined ? '' : `(params: ${arg})`

  return `${emitSwiftExpr(component, indent)}${content === undefined ? args || '()' : `${args} { ${content} }`}`
}

/**
 * Pins a routed screen to the top-leading corner of the space the navigation
 * stack gives it (#4482). A NavigationStack root or destination is laid out at
 * its intrinsic size and CENTRED, so a short screen floated in the middle of
 * the display with an empty band under the nav bar; a web route renders at the
 * top of the page and a Compose NavHost destination at TopStart. Applied to
 * every screen the router emits: the home route, a tab's root, and the
 * `navigationDestination` dispatch.
 *
 * `minWidth: 0` / `minHeight: 0` are load-bearing: without a minimum a flexible
 * frame is at least as large as its content, so a screen taller than the space
 * left (a long page, or any page while the keyboard is up) grew past it and was
 * centred by the stack, overflowing UNDER the nav bar. With them the frame is
 * the space offered and a tall screen overflows at the bottom, as it does on
 * Compose.
 */
const SWIFT_SCREEN_FRAME =
  '.frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)'

/**
 * The `.navigationDestination(for: String.self) { path in … }` modifier around
 * a dispatch chain, pinned as a screen (`SWIFT_SCREEN_FRAME`). The chain is an
 * if / else-if over the routes, so it is wrapped in one `Group` the frame can
 * apply to.
 */
function swiftNavigationDestinationBlock(branches: readonly string[], indent: number, modifiers: string): string {
  const modifierIndent = ' '.repeat(indent - 2)
  const body = branches.map((l) => `  ${l}`).join('\n')
  return (
    `\n${modifierIndent}.navigationDestination(for: String.self) { ${ROUTE_PATH} in\n` +
    `${' '.repeat(indent)}Group {\n${body}\n${' '.repeat(indent)}}${SWIFT_SCREEN_FRAME}${modifiers}\n` +
    `${modifierIndent}}`
  )
}

/** A guard that throws gives no answer, so it refuses, as on the web. */
const refusingThrow = (attempt: string): string => `(${attempt}) ?? false`

/** The condition a guard list compiles to, for the path expression it judges; undefined without guards. */
function swiftGuardCondition(guards: readonly RouteGuardIR[], path: string, indent: number): string | undefined {
  if (guards.length === 0) return undefined
  const conditions = guards.map((g) => {
    if (g.kind === 'fn') {
      const call = `${swiftIdent(g.name)}(${g.zeroArg === true ? '' : path})`

      return _swiftThrowingFns.has(g.name) ? refusingThrow(`try? ${call}`) : call
    }
    const throwing = exprCallsThrowing(g.expr, _swiftThrowingFns)
    const expr = guardedEmit(() => withSwiftThrowCtx(throwing ? 'do' : 'none', () => emitSwiftExpr(g.expr, indent)))

    return throwing ? refusingThrow(`try? ${expr}`) : expr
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
  const gap = _judged ? truthGapWarning(e, negated, nilTest, _activeInferCtx) : undefined
  if (gap !== undefined && !_emitWarnings.includes(gap)) _emitWarnings.push(gap)
}

/**
 * A route's page, with its loader keyed by `path`, inside its layouts: `Outer { Inner { Leaf() } }`. A layout that is
 * itself the page (its own index) shows its chrome with an empty child slot.
 */
function swiftPage(entry: FlatRouteEntry, path: string, indent: number): string {
  const isLayout = entry.component.kind === 'identifier' && _layoutComponentNames.has(entry.component.name)
  const leaf = swiftRouted(entry.component, entry, isLayout ? 'EmptyView()' : undefined, indent)

  return entry.layoutChain.reduceRight((inner, layout) => swiftRouted(layout, entry, inner, indent), swiftLoaderHost(entry, path, leaf, indent))
}

/**
 * The leaf route's loader wraps the LEAF, inside its layouts: a `PyreonRouteLoader` whose `.task` fires the loader once
 * on appear and stores the result via `router.setLoaderData(path, …)`. The key is the path on screen, NOT the route's
 * pattern, so it matches `useLoaderData()`'s `router.currentPath` read for literal and `:param` routes alike.
 */
function swiftLoaderHost(entry: FlatRouteEntry, path: string, leafCall: string, indent: number): string {
  return entry.loader === undefined
    ? leafCall
    : `PyreonRouteLoader(path: ${path}, load: { ${emitSwiftExpr(entry.loader, indent)} }) { ${leafCall} }`
}

/**
 * What a route whose guards refuse renders: the wildcard's page (the app's own 404), else a text naming the path.
 * `path` is the dispatch's `ROUTE_PATH`, or a string literal where a stack opens.
 */
function swiftDenied(plan: RoutePlan, path: string, indent: number): string {
  return deniedShowsFallback(plan)
    ? swiftPage(plan.fallback!, path, indent)
    : `Text(verbatim: "Pyreon Router: access denied to ${path === ROUTE_PATH ? `\\(${ROUTE_PATH})` : path.slice(1, -1)}")`
}

/** The page a stack opens on (the app's home, a tab's root), behind its guards. Undefined when nothing renders there. */
function swiftStackRoot(plan: RoutePlan, path: string, indent: number): string | undefined {
  const entry = rootEntry(plan, path)
  if (entry === undefined) return undefined
  const page = swiftPage(entry, swiftStr(entry.path), indent)
  const condition = swiftGuardCondition(entry.guards, swiftStr(entry.path), indent)

  return condition === undefined
    ? page
    : `Group { if ${condition} { ${page} } else { ${swiftDenied(plan, swiftStr(entry.path), indent)} } }`
}

/**
 * C5.2 — emit a `.navigationDestination(for: String.self) { path in ... }`
 * modifier body for the given routes: one branch per flattened entry
 * (`planRoutes`), each rendering `Outer { Inner { Leaf() } }` behind the guards
 * of the whole chain. The dispatch runs at navigation time, so the guards are
 * checked before the page renders.
 *
 * SwiftUI's closure returns `some View`, so the chain always ends in an `else`:
 * the wildcard's page, or a text naming the unmatched path. When NO branch was
 * emitted (only a wildcard, or redirects that lead nowhere) it stands bare.
 */
function emitSwiftNavigationDestination(plan: RoutePlan, indent: number, modifiers = ''): string {
  const pad = ' '.repeat(indent)
  const innerPad = ' '.repeat(indent + 2)
  const guarded = (entry: FlatRouteEntry, page: string, denied: string): string[] => {
    // Judged on the path every guard is given (`canonicalPath`); a redirect's page, as the route it leads to.
    const judged = entry.redirectTo === undefined ? `PyreonRouter.canonicalPath(${ROUTE_PATH})` : swiftStr(entry.redirectTo)
    const condition = swiftGuardCondition(entry.guards, judged, indent + 2)
    if (condition === undefined) return [`${innerPad}${page}`]
    return [`${innerPad}if ${condition} {`, `${innerPad}  ${page}`, `${innerPad}} else {`, `${innerPad}  ${denied}`, `${innerPad}}`]
  }
  const branches: string[] = []
  for (const entry of plan.entries) {
    const keyword = branches.length === 0 ? 'if' : 'else if'
    const match = `PyreonRouter.matchPath(${ROUTE_PATH}, ${swiftStr(entry.path)})`
    const page = swiftPage(entry, ROUTE_PATH, indent + 2)
    // Bound only when something reads it: an unused binding is a swiftc warning.
    const bindsParams = readsParams(entry, (component) => swiftRoutedParams(component, entry))
    branches.push(
      bindsParams ? `${pad}${keyword} let ${ROUTE_PARAMS} = ${match} {` : `${pad}${keyword} ${match} != nil {`,
      ...guarded(entry, page, swiftDenied(plan, ROUTE_PATH, indent + 4)),
      `${pad}}`,
    )
  }
  const { fallback } = plan
  const unmatched =
    fallback === undefined
      ? [`${innerPad}Text(verbatim: "Pyreon Router: no route for \\(${ROUTE_PATH})")`]
      : guarded(fallback, swiftPage(fallback, ROUTE_PATH, indent + 2), `Text(verbatim: "Pyreon Router: access denied to \\(${ROUTE_PATH})")`)
  if (branches.length === 0) branches.push(...unmatched.map((l) => l.slice(2)))
  else branches.push(`${pad}else {`, ...unmatched, `${pad}}`)

  return swiftNavigationDestinationBlock(branches, indent, modifiers)
}

/**
 * Emit `<RouterView />` as the runtime-swift `RouterView()`.
 *
 * R1.1 — when emitted INSIDE a `<RouterProvider router={r}>` whose
 * router-decl carries routes, the home route's component takes the
 * place of `RouterView()`. This makes NavigationStack's initial body
 * the home page; `.navigationDestination` still handles pushed paths.
 * Closes the iOS blank-startup bug.
 *
 * Outside a routes-bearing RouterProvider (foreign router, scaffold-
 * shape, or simply not inside one), the C1 scaffold shape persists.
 * The native runtime's `RouterView` is `EmptyView()` there — same as
 * pre-R1.1 — because there's no route table to dispatch from.
 */
function emitSwiftRouterView(
  _e: Extract<ExprIR, { kind: 'jsx-element' }>,
  _indent: number,
): string {
  // Phase 3 — inside a layout component's body, `<RouterView />` is the
  // child slot: it renders the `@ViewBuilder content` closure.
  if (_emittingLayoutComponentSwift) {
    return `content()`
  }
  // #4060 — inside a tab-bar router: a `<RouterView />` in a `<Tab>` is that
  // tab's own navigation stack, opening on the route at the tab's root.
  if (_activeRouterTabsSwift !== null) return emitSwiftTabStack(_activeRouterTabsSwift, _indent)
  // The routed slot of a RouterProvider whose RouterView has siblings: the
  // navigation stack itself, emitted here so the siblings stay outside it.
  if (_activeRouterSlotSwift !== null) {
    return _activeRouterSlotSwift(_indent)
  }
  if (_activeHomeRouteSwift !== null) {
    return _activeHomeRouteSwift
  }

  return `RouterView()`
}

/**
 * The navigation stack for the `<RouterProvider>` currently emitting, when its
 * RouterView has siblings; null otherwise. Saved and restored per provider.
 */
let _activeRouterSlotSwift: ((indent: number) => string) | null = null

/** Whether a `<RouterView />` appears anywhere in this JSX subtree. */
function subtreeHasRouterViewSwift(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(subtreeHasRouterViewSwift)
  const n = node as { kind?: unknown; tag?: unknown }
  if (n.kind === 'jsx-element' && n.tag === 'RouterView') return true

  return Object.values(node).some(subtreeHasRouterViewSwift)
}

/**
 * Expand a `<Comp {...src} />` spread into per-prop constructor args (Swift).
 * An object-literal source expands its own fields; an identifier/member source
 * expands the TARGET component's declared props, each sourced as `src.<prop>`
 * (a `props` source's member read rewrites to the bare prop on the target).
 * Props already set explicitly on the call are skipped. Unresolvable spread
 * (unknown target props, non-literal/non-binding source) → warn, no args.
 */
function expandSwiftSpread(
  spreadArg: ExprIR,
  targetTag: string,
  explicitNames: Set<string>,
  indent: number,
): { name: string; part: string }[] {
  const out: { name: string; part: string }[] = []
  if (
    spreadArg.kind === 'object' &&
    (spreadArg.spreads === undefined || spreadArg.spreads.length === 0)
  ) {
    for (const f of spreadArg.fields) {
      if (explicitNames.has(f.name)) continue
      out.push({
        name: f.name,
        part: `${swiftIdent(safeIdent(f.name))}: ${emitSwiftExpr(f.value, indent)}`,
      })
    }

    return out
  }
  if (spreadArg.kind === 'identifier' || spreadArg.kind === 'member') {
    const targetProps = _componentPropsMap.get(targetTag)
    if (targetProps !== undefined) {
      for (const p of targetProps) {
        if (explicitNames.has(p.name)) continue
        out.push({
          name: p.name,
          part: `${swiftIdent(safeIdent(p.name))}: ${emitSwiftExpr({ kind: 'member', object: spreadArg, property: p.name }, indent)}`,
        })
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
    `<${tag}> matched no shape the Swift emitter lowers, so it fell through to the ` +
    `generic component emit and is written as a \`${tag}(…)\` constructor call — not a ` +
    `Swift type, so the build fails with a raw toolchain error naming a symbol you never ` +
    `wrote. The usual cause is a REQUIRED prop that is missing, or written in a form the ` +
    `emitter does not recognise — for \`<Field>\` that is \`onChangeText\`, for \`<Toggle>\` ` +
    `\`onChange\`. Supply it, or drop to \`<NativeIOS>\` / \`<NativeAndroid>\` and hand-write ` +
    `this element.`
  if (!_emitWarnings.includes(note)) _emitWarnings.push(note)
}

function emitSwiftGeneric(e: Extract<ExprIR, { kind: 'jsx-element' }>, indent: number): string {
  if (isCanonicalPrimitive(e.tag) && !isAppComponentSwift(e)) {
    warnCanonicalPrimitiveFellThrough(e.tag)
  }
  if (isIntrinsicElementTag(e.tag) && !isAppComponentSwift(e)) {
    const note = intrinsicElementWarning(e.tag, intrinsicElementAdvice())
    if (!_emitWarnings.includes(note)) _emitWarnings.push(note)
  }
  const pad = ' '.repeat(indent + 2)
  const isUserComponent = isAppComponentSwift(e)
  // For user-defined components, include event handlers as constructor
  // args (Phase 2 — closes TodoMVC's `TodoRow(todo: t)` missing-args
  // typecheck blocker; `onToggle`/`onRemove` are now forwarded as
  // closure-valued props). For SwiftUI primitives, events stay
  // dropped — HStack / VStack don't accept onClick: parameters.
  // Explicit attr names take precedence over a spread's props (a spread
  // prop the call also sets explicitly is skipped — the React override rule).
  const explicitNames = new Set<string>()
  for (const a of e.attrs) {
    if (a.kind === 'attr') explicitNames.add(a.name)
    else if (a.kind === 'event') {
      explicitNames.add(`on${a.name[0]!.toUpperCase()}${a.name.slice(1)}`)
    }
  }
  // `forwarded` = the value is this component's own OPTIONAL render prop,
  // forwarded as-is — see the `if let` expansion at the end.
  const argEntries: { name: string; part: string; forwarded?: string }[] = []
  // Render props. A same-file component DECLARES which props are slots; one
  // from another file is judged by the value's own shape (see
  // `isSwiftSlotValue`) — generated data components live in their own module.
  const calleeSlots = _componentSlotsMap.get(e.tag)
  const slotFor = (
    name: string,
  ): { slot: SlotProp | undefined; isSlot: (v: ExprIR) => boolean } => {
    const slot = calleeSlots?.find((sl) => sl.name === name)
    return {
      slot,
      isSlot: (v) => (calleeSlots !== undefined ? slot !== undefined : isSwiftSlotValue(v)),
    }
  }
  for (const a of e.attrs) {
    if (a.kind === 'attr' && (isUserComponent || !isCanonicalPrimitive(e.tag))) {
      const { slot, isSlot } = slotFor(a.name)
      if (isSlot(a.value)) {
        const forwarded = swiftForwardedOptionalSlot(a.value)
        argEntries.push({
          name: a.name,
          part: `${swiftIdent(safeIdent(a.name))}: ${emitSwiftSlotArg(a.value, slot, `<${e.tag} ${a.name}={…}>`, indent)}`,
          ...(forwarded !== null ? { forwarded } : {}),
        })
        continue
      }
    }
    if (a.kind === 'attr') {
      // `safeIdent` converts kebab-case HTML attrs (`data-test`,
      // `aria-label`) to camelCase. Swift rejects `-` in argument
      // labels with `expected ',' separator`; was the #1 cause of
      // swiftc-parse failures on the real-corpus coverage gate
      // (19 of 30 invalid files, 2026-05-21 measurement).
      // Also `swiftIdent`-escape the attr label in case the kebab→camel
      // conversion lands on a reserved keyword (e.g. `for-class` →
      // `forClass` — both halves are reserved when used as identifiers).
      // An accessor passed uncalled to a `() => T` prop is a VALUE natively (`data`, a signal): pass it as a closure.
      const expected = isUserComponent ? _componentPropsMap.get(e.tag)?.find((p) => p.name === a.name)?.type : undefined
      const blockOnValue = blockOnValuePropWarning(e.tag, a.name, a.value, expected && unwrapOptionalType(expected))
      if (blockOnValue !== undefined && !_emitWarnings.includes(blockOnValue)) _emitWarnings.push(blockOnValue)
      // An enum-typed prop takes its case, an object literal for a record prop is the map (`<Badge mode="on" />` → `mode: .on`), as every other typed position does.
      // A String into an enum prop is looked up by its raw value (`swiftIntoEnum`).
      if (isUserComponent) refuseNilIntoUntyped(a.value, inferType(a.value, _activeInferCtx), expected, `the prop \`${a.name}\` of \`${e.tag}\``)
      const raw = swiftAtStringPosition(
        expected,
        a.value,
        swiftIntoEnum(expected, a.value, indent) ?? withExpectedType(enumAnnotation(expected) ?? mapAnnotation(expected), () => emitSwiftExpr(a.value, indent)),
      )
      // An always-absent value (\`Never?\`) into an optional prop takes the prop's type, as every typed position does.
      const value = expected !== undefined && expected.kind !== 'unknown' && nilOnlyKind(expected) === undefined ? swiftAbsentAs(a.value, raw) : raw
      argEntries.push({
        name: a.name,
        part: `${swiftArgLabel(safeIdent(a.name))}: ${isValueAccessorForFunction(a.value, expected, _activeInferCtx) ? `{ ${value} }` : value}`,
      })
    } else if (a.kind === 'event' && isUserComponent) {
      // User component prop named `on<Cap>` — the parser stripped the
      // `on` prefix and lowercased: `onToggle` → `event { name: 'toggle' }`.
      // Recover the camelCase prop name by re-adding the `on` prefix +
      // upper-casing the first letter.
      const { name: propName, type } = callbackProp(a.name, _componentPropsMap.get(e.tag) ?? [])
      argEntries.push({
        name: propName,
        part: `${swiftArgLabel(propName)}: ${emitSwiftCallbackArg(calledCallback(a.handler, type, swiftHandlerScope()), indent, readsResult(type))}`,
      })
    } else if (a.kind === 'spread' && isUserComponent) {
      argEntries.push(...expandSwiftSpread(a.argument, e.tag, explicitNames, indent))
    }
    // A spread on a non-user-component tag is warned once at the top of
    // emitSwiftJsx (the single entry for every jsx-element) — no warning
    // needed here.
  }
  // Swift's MEMBERWISE initializer requires arguments in property
  // DECLARATION order (`argument 'qty' must precede argument 'label'` is
  // a hard error). JSX attrs arrive in AUTHOR order, so re-sort against
  // the target component's declared props when known. Names not in the
  // props list keep author order at the end (stable sort). Non-user
  // components (SwiftUI primitives) keep author order — their inits are
  // hand-mapped, not memberwise.
  const targetPropsOrder = isUserComponent ? _componentPropsMap.get(e.tag) : undefined
  // Function-as-children — `<UserData>{(u) => <Text/>}</UserData>` — and a
  // same-file component's declared `children` slot. Passed as a LABELED
  // argument rather than a trailing closure, so it binds by name and the
  // memberwise-order sort below places it wherever `children` is declared.
  let children = e.children
  const { slot: childrenSlot } = slotFor('children')
  const lone = children.length === 1 && children[0]!.kind === 'expr' ? children[0]!.expr : undefined
  const loneIsCallback =
    lone !== undefined &&
    (isRenderArrow(lone) ||
      activeSlotRef(lone) !== undefined ||
      isViewHelperRefSwift(lone))
  if (loneIsCallback && (calleeSlots === undefined || childrenSlot !== undefined)) {
    const forwarded = swiftForwardedOptionalSlot(lone!)
    argEntries.push({
      name: 'children',
      part: `children: ${emitSwiftSlotArg(lone!, childrenSlot, `<${e.tag}>{…}</${e.tag}>`, indent)}`,
      ...(forwarded !== null ? { forwarded } : {}),
    })
    children = []
  } else if (childrenSlot !== undefined && childrenSlot.bare && children.length > 0) {
    const inner = children.map((c) => pad + emitSwiftChild(c, indent + 2)).join('\n')
    argEntries.push({ name: 'children', part: `children: {\n${inner}\n${' '.repeat(indent)}}` })
    children = []
  }
  if (targetPropsOrder !== undefined && targetPropsOrder.length > 0) {
    const orderOf = new Map(targetPropsOrder.map((p, i) => [p.name, i]))
    argEntries.sort(
      (x, y) =>
        (orderOf.get(x.name) ?? Number.MAX_SAFE_INTEGER) -
        (orderOf.get(y.name) ?? Number.MAX_SAFE_INTEGER),
    )
  }
  // `swiftIdent`-escape the tag name — covers user-defined components
  // whose name collides with a Swift keyword (e.g. `<class>...</class>`).
  const tag = swiftIdent(e.tag)
  const call = (entries: readonly { part: string }[], at: number): string => {
    const attrPairs = entries.map((x) => x.part).join(', ')
    if (children.length === 0) {
      return attrPairs ? `${tag}(${attrPairs})` : `${tag}()`
    }
    const contentLines = children
      .map((c) => ' '.repeat(at + 2) + emitSwiftChild(c, at + 2))
      .join('\n')
    if (attrPairs) {
      return `${tag}(${attrPairs}) {\n${contentLines}\n${' '.repeat(at)}}`
    }

    return `${tag} {\n${contentLines}\n${' '.repeat(at)}}`
  }
  // Forwarding this component's own OPTIONAL render prop: the receiver's
  // initializers take a slot as a closure or not at all (its omitted
  // generic is pinned to `EmptyView`), never an optional closure — so the
  // call is split on presence, the Swift spelling of JS passing `undefined`
  // through. `Group` keeps it one view for any modifier appended after it.
  const forwardedNames = [
    ...new Set(argEntries.flatMap((x) => (x.forwarded !== undefined ? [x.forwarded] : []))),
  ]
  if (forwardedNames.length === 0) return call(argEntries, indent)
  const split = (
    entries: readonly { part: string; forwarded?: string }[],
    names: readonly string[],
    at: number,
  ): string => {
    const [name, ...rest] = names
    if (name === undefined) return call(entries, at)
    const p = ' '.repeat(at + 2)
    const id = swiftIdent(name)
    const present = split(entries, rest, at + 2)
    const absent = split(
      entries.filter((x) => x.forwarded !== name),
      rest,
      at + 2,
    )

    return `if let ${id} {\n${p}${present}\n${' '.repeat(at)}} else {\n${p}${absent}\n${' '.repeat(at)}}`
  }

  return `Group {\n${' '.repeat(indent + 2)}${split(argEntries, forwardedNames, indent + 2)}\n${' '.repeat(indent)}}`
}

/**
 * The name of this component's OPTIONAL render prop when `value` forwards it
 * unchanged (`render={props.render}`) and it is still optional here — not
 * already unwrapped by an enclosing narrowing, and not emitted required by the
 * fallback. Null otherwise.
 */
function swiftForwardedOptionalSlot(value: ExprIR): string | null {
  const slot = activeSlotRef(unparenExpr(value))
  if (slot === undefined || !slot.optional) return null
  return swiftSlotCallMark(slot) === '?' ? slot.name : null
}

/**
 * Does this expression produce a VIEW (vs a plain value)? Drives the
 * Text-wrap decision in `emitSwiftChild`: a bare value expression
 * inside a ViewBuilder is a swiftc type error ("String does not
 * conform to View"), and the Kotlin mirror is WORSE — a bare String
 * expression statement in a Composable lambda compiles and silently
 * renders nothing. Ternary / logical recurse so `{cond ? <A/> : <B/>}`
 * and `{cond && <X/>}` keep their raw view emit.
 */
function swiftExprProducesView(e: ExprIR): boolean {
  // A fragment child (`<Stack><><A/><B/></></Stack>`) is views too: it was stringified into `Text(verbatim:)`.
  if (e.kind === 'jsx-element' || e.kind === 'jsx-fragment') return true
  // A render prop invoked, a view slot read, or a view helper called — all
  // views, though none is JSX at this position.
  if (swiftCallRendersView(e)) return true
  if (activeSlotRef(e)?.bare === true) return true
  if (e.kind === 'ternary') {
    return swiftExprProducesView(e.then) || swiftExprProducesView(e.otherwise)
  }
  if (e.kind === 'logical') return swiftExprProducesView(e.right)
  // See through parens so `{cond && (a ? <X/> : <Y/>)}` is recognised
  // as view-producing (and lowered to `if cond { … }`) rather than
  // stringified into a Text interpolation.
  if (e.kind === 'paren') return swiftExprProducesView(e.inner)

  return false
}

/** One branch of a view: `null` renders nothing, not the text of it. */
const emitSwiftBranch = (e: ExprIR, indent: number): string =>
  e.kind === 'literal' && e.value == null ? 'EmptyView()' : emitSwiftChild({ kind: 'expr', expr: e }, indent)

/**
 * Lower a VIEW-producing ternary `cond ? then : otherwise` to a SwiftUI
 * `if cond { then } else { otherwise }`. SwiftUI's `@ViewBuilder` accepts
 * if/else (buildEither) but REJECTS the `? :` operator between DIFFERENT
 * View types — `sizeClass == "regular" ? HStack {…} : VStack {…}` fails with
 * "result values in '? :' expression have mismatching types". Each branch
 * recurses through `emitSwiftChild`, which Text-wraps a non-view branch and
 * passes a view branch through, so both one-view-one-value and two-view
 * ternaries lower correctly. The Kotlin backend already emits
 * `if (cond) A else B`, so this aligns the two backends. Callers gate on
 * `swiftExprProducesView` — VALUE ternaries (`? "a" : "b"`) stay `? :`.
 */
function emitSwiftViewTernary(
  t: { cond: ExprIR; then: ExprIR; otherwise: ExprIR },
  indent: number,
): string {
  const nested = narrowingTernary({ kind: 'ternary', ...t }, _exprInferCtx, _activePropsParamName)
  if (nested?.kind === 'ternary') return emitSwiftViewTernary(nested, indent)
  const narrowed = emitSwiftNarrowedView(t.cond, t.then, t.otherwise, indent)
  if (narrowed !== null) return narrowed
  const cond = swiftCondition(t.cond, (x) => emitSwiftExpr(x, indent))
  const pad = ' '.repeat(indent + 2)
  const base = ' '.repeat(indent)
  const thenStr = emitSwiftBranch(t.then, indent + 2)
  const elseStr = emitSwiftBranch(t.otherwise, indent + 2)

  return `if ${cond} {\n${pad}${thenStr}\n${base}} else {\n${pad}${elseStr}\n${base}}`
}

/**
 * Emit a component's root return expression. A view-producing ternary at the
 * `var body: some View {` root (the natural adaptive shape
 * `return sizeClass() === 'regular' ? <Inline> : <Stack>`) needs the same
 * if/else lowering as a ternary CHILD (see `emitSwiftViewTernary`); anything
 * else emits via the normal expression path.
 */
function emitSwiftReturnExpr(expr: ExprIR, indent: number): string {
  // A component that returns `null` / `undefined` renders NOTHING — the SwiftUI
  // equivalent is `EmptyView()`, NOT the bare `nil` the literal path emits (a
  // `var body: some View { nil }` is uncompilable: `nil` has no contextual type
  // and isn't a View). Mirrors Compose's `Unit`/empty-composable for the same case.
  if (expr.kind === 'literal' && expr.value == null) {
    return 'EmptyView()'
  }
  const slotUse = emitSwiftSlotUse(expr, indent)
  if (slotUse !== null) return slotUse
  // `return () => { const t = …; return <X t/> }` — a block-bodied reactive
  // accessor. `body` re-runs on every state change, so the block IS the view;
  // `Group` keeps the root ONE view, so modifiers appended after it (`.task`,
  // `.onAppear`) attach to the whole thing rather than its last statement.
  const block = swiftAccessorViewBlock(expr)
  if (block !== null) {
    return `Group {\n${emitSwiftViewBlock(block, indent + 2).join('\n')}\n${' '.repeat(indent)}}`
  }
  if (
    expr.kind === 'ternary' &&
    (swiftExprProducesView(expr.then) || swiftExprProducesView(expr.otherwise))
  ) {
    return emitSwiftViewTernary(expr, indent)
  }

  return emitSwiftExpr(expr, indent)
}

/**
 * A use of one of this component's render props / view slots, in view
 * position: `{props.children}` → `children()` (the slot is a closure),
 * `props.render(item)` → `render(item)`. Null for anything else.
 */
function emitSwiftSlotUse(e: ExprIR, indent: number): string | null {
  const x = e.kind === 'paren' ? e.inner : e
  const bare = activeSlotRef(x)
  if (bare !== undefined)
    return bare.bare ? `${bare.written}${swiftSlotCallMark(bare)}()` : null
  if (x.kind !== 'call') return null
  const slot = activeSlotRef(x.callee)
  if (slot === undefined || slot.bare) return null

  return emitSwiftSlotInvocation(slot, x.args, indent)
}

/**
 * `?` for a call to an OPTIONAL slot (`render?(item)` — `Optional<View>` is
 * itself a View, so an absent slot renders nothing), empty when a narrowing
 * has rebound the name to its unwrapped value (`if let render { render(1) }`).
 */
function swiftSlotCallMark(slot: SlotUse): string {
  if (!slot.optional || _optionalSlotsAsRequired.has(slot.name)) return ''
  return slot.written === swiftIdent(slot.name) && _exprInferCtx.locals.has(slot.name) ? '' : '?'
}

/**
 * A search on a fractional array (`ys.indexOf(n)`, `includes`, `lastIndexOf`) takes a `Double`: `firstIndex(of:)` on
 * `[Double]` rejects an `Int` argument, so a non-literal integer argument is converted (`Double(n)`), as JS compares
 * one number type. An integer literal already takes the element type from context.
 */
/** A numeric array search compared by value (`numeric-search.ts`), or undefined. */
function swiftNumericSearch(
  e: Extract<ExprIR, { kind: 'call' }>,
  prop: string,
  objDot: string,
  obj: string,
  args: readonly string[],
): string | undefined {
  if (!isNumericSearchMethod(prop) || objDot !== '.' || e.args.length < 1 || e.args.length > 2) return undefined
  const needle = inferType(e.args[0]!, _activeInferCtx)
  const receiver = inferType((e.callee as { object: ExprIR }).object, _activeInferCtx)
  // `lastIndexOf(v, from)` has no Swift lowering of its own; the helper takes the position as JS does.
  const positionedLast = prop === 'lastIndexOf' && e.args.length === 2 && searchesNumbersByValue('kotlin', receiver, needle)
  if (!positionedLast && !searchesNumbersByValue('swift', receiver, needle)) return undefined
  const nv = normalizeNumericAlias(needle)
  const v = nv.kind === 'number' && nv.float === true ? args[0]! : `Double(${args[0]!})`

  // The start is a Double, as the web's number (the helper truncates it, NaN is 0).
  const from = args.slice(1).map((a, i) => (numericFloatness(e.args[i + 1]!) === 'double' ? a : `Double(${a})`))

  return `${NUMERIC_SEARCH_HELPERS[prop]}(${[obj, v, ...from].join(', ')})`
}

/** A conditional child's branch that is a view, or a call with no result (which runs and renders nothing). */
function swiftChildBranch(e: ExprIR): boolean {
  return swiftExprProducesView(e) || isVoidHelperCall(e, _helperDecls, (x) => inferType(x, _activeInferCtx)) || branchesIntoVoidHelperCall(e, _helperDecls, (x) => inferType(x, _activeInferCtx))
}

/** `{cond && <View/>}` as the `if cond { view }` of `<Show>`. */
function emitSwiftShown(e: Extract<ExprIR, { kind: 'logical' }>, indent: number): string {
  // Same optional-truthiness lowering as the ternary: `{t && <X/>}` where
  // `t` is OPTIONAL (e.g. a `.find` result) → `if t != nil { … }` (and `{!t
  // && <X/>}` → `if t == nil { … }`), not the bare `if t { … }` swiftc
  // rejects as a non-Bool condition.
  const split = shownApart(e, swiftTestScope(indent))
  if (split !== null) return emitSwiftChild({ kind: 'expr', expr: split }, indent)
  const narrowed = emitSwiftNarrowedView(e.left, e.right, undefined, indent)
  if (narrowed !== null) return narrowed
  const cond = swiftCondition(e.left, (x) => emitSwiftExpr(x, indent))
  const pad = ' '.repeat(indent + 2)
  const inner = emitSwiftChild({ kind: 'expr', expr: e.right }, indent + 2)

  return `if ${cond} {\n${pad}${inner}\n${' '.repeat(indent)}}`
}

function emitSwiftChild(c: ChildIR, indent: number): string {
  if (c.kind === 'text') return `Text(${swiftStr(c.value)})`
  // A parenthesized child is its inner expression (a nested conditional branch arrives as `(c ? a : b)`, #5253).
  if (c.expr.kind === 'paren') return emitSwiftChild({ kind: 'expr', expr: unparenExpr(c.expr) }, indent)
  const slotUse = emitSwiftSlotUse(c.expr, indent)
  if (slotUse !== null) return slotUse
  if (!swiftExprProducesView(c.expr) && !branchesIntoVoidHelperCall(c.expr, _helperDecls, (x) => inferType(x, _activeInferCtx))) {
    // The expression is about to be STRINGIFIED. If it builds JSX anywhere
    // inside, the author wrote a list and is getting a debug description —
    // `{items.map((i) => <Row/>)}` is the shape. `<For>` is what lowers.
    // See `exprContainsJsx` for why the shallow view-producing predicate
    // cannot see this.
    if (exprContainsJsx(c.expr)) {
      const w = jsxInStringifiedChildWarning('swift')
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
    }
    // A call to a helper that returns nothing (`function maybe(n) { if (n > 1) return null; return undefined }`,
    // #5152): the web renders nothing for `{undefined}`, so the call runs for its effects and adds no view.
    if (isVoidHelperCall(c.expr, _helperDecls, (x) => inferType(x, _activeInferCtx))) return `let _ = ${emitSwiftExpr(c.expr, indent)}`
    // A CALL to a JSX-returning helper. `exprContainsJsx` cannot see it (the
    // JSX is in the helper's body, not in this expression), which is why the
    // View was silently interpolated into the Text below.
    const jsxHelper = jsxHelperCallName(c.expr, _jsxFnNames)
    if (jsxHelper !== null) {
      const w = jsxHelperCallWarning(jsxHelper, 'swift')
      if (!_emitWarnings.includes(w)) _emitWarnings.push(w)
      return 'EmptyView()'
    }
    // Value expression child of a container (`<Button>{t.done ? 'done'
    // : 'todo'}</Button>`, `<Stack>{count}</Stack>`) — wrap in Text
    // string-interpolation, the same shape `<Text>{expr}</Text>` emits.
    // A template child already emits a Swift String literal, so use it as
    // the Text content directly (no redundant `Text("\("…")")` wrap).
    if (c.expr.kind === 'template') {
      return `Text(${emitSwiftExpr(c.expr, indent)})`
    }
    // `verbatim:` for the same reason as the <Text> child path above: an
    // interpolated literal selects SwiftUI's LocalizedStringKey overload,
    // which locale-FORMATS its arguments (a 2700 renders as "2 700"). This
    // site is the container-child shape (`<Stack>{count}</Stack>`), and it
    // always interpolates, so it always needs the verbatim form.
    return `Text(verbatim: "${swiftInterpSegment(c.expr, indent)}")`
  }
  // `{cond && <View/>}` — the dominant React/Solid conditional-render
  // idiom. A raw `cond && View` is `Bool && View`, a type error inside a
  // SwiftUI `@ViewBuilder`, so lower it to the SAME `if cond { view }`
  // form `<Show>` emits. The RHS recurses through `emitSwiftChild` so a
  // nested `a && b && <X/>` / `a && (c ? <X/> : <Y/>)` lowers correctly.
  // A call with no result on the right (`{on() && maybe(1)}`) runs only when the left holds, as on the web.
  if (c.expr.kind === 'logical' && c.expr.op === '&&' && swiftChildBranch(c.expr.right)) return emitSwiftShown(c.expr, indent)
  // `{cond ? <ViewA> : <ViewB>}` — a ternary between VIEW branches. SwiftUI's
  // ViewBuilder rejects `? :` between DIFFERENT view types (HStack vs VStack →
  // "result values in '? :' expression have mismatching types"), so lower to
  // `if cond { A } else { B }` (buildEither) — the same shape the `&&` case
  // above uses, and what the Kotlin backend already emits. VALUE ternaries
  // (`? "a" : "b"`) are not view-producing, so they fall through to
  // `emitSwiftExpr` and stay a `? :` expression.
  if (
    c.expr.kind === 'ternary' &&
    (swiftExprProducesView(c.expr.then) || swiftExprProducesView(c.expr.otherwise) || branchesIntoVoidHelperCall(c.expr, _helperDecls, (x) => inferType(x, _activeInferCtx)))
  ) {
    return emitSwiftViewTernary(c.expr, indent)
  }

  return emitSwiftExpr(c.expr, indent)
}

// Helpers --------------------------------------------------------------------

/**
 * `when={() => cond()}` — the canonical web reactive form passes an
 * ACCESSOR arrow. Native targets re-evaluate the surrounding body on
 * state change (SwiftUI body recompute / Compose recomposition), so a
 * CONDITION position takes the arrow's BODY — a bare closure in `if`
 * position is a swiftc type error ("'() -> Bool' is not convertible to
 * 'Bool'") and a kotlinc "lambda is not Boolean". Zero-param arrows
 * only — a parameterized arrow is not an accessor. Mirror in
 * emit-kotlin.ts.
 */
function unwrapAccessorArrow(e: ExprIR): ExprIR {
  return accessorBody(e, _emitWarnings)
}

/**
 * The NAMED sibling of `unwrapAccessorArrow`. `{() => shout()}` arrives as an
 * inline arrow and is unwrapped to its body; `{shout}` arrives as a bare
 * identifier naming a zero-arg function, and is the SAME accessor idiom by
 * reference. In text/child position both mean "the value", so the named form
 * becomes a call. See `_zeroArgFnNames` for why the bare form was broken.
 * Mirror in emit-kotlin.ts.
 */
function callBareAccessorFn(e: ExprIR): ExprIR {
  if (e.kind !== 'identifier' || !_zeroArgFnNames.has(e.name) || !isFunctionInScope(e.name, e)) return e
  return { kind: 'call', callee: e, args: [] }
}

/** `unwrapAccessorArrow` + `callBareAccessorFn` — the child/text-position pair. */
function resolveAccessorChild(e: ExprIR): ExprIR {
  return callBareAccessorFn(unwrapAccessorArrow(e))
}

/** Read a value that may be a bare signal reference or an arbitrary expr. */
function emitSwiftSignalRead(e: ExprIR): string {
  // Unwrap a zero-arg accessor arrow FIRST — a JSX value can arrive as
  // `() => sig()` (e.g. `<Image src={() => url()} />`), and this helper's JOB is
  // to READ the value. Without the unwrap it emits `emitSwiftExpr(() => url())`
  // → a native closure `{ url }` (→ `URL(string: { url })`, a type error /
  // garbage). Most call sites already pre-unwrap (`<Show when>`, `.disabled`);
  // unwrapping HERE makes the un-pre-unwrapped callers (Image src) correct too
  // and removes the "caller must remember to unwrap" footgun. Idempotent —
  // unwrapAccessorArrow returns a non-arrow unchanged.
  const expr = unwrapAccessorArrow(e)
  // In Pyreon JSX, a bare identifier in a prop position like `when={visible}`
  // refers to the signal accessor. In Swift, the @State variable is read by
  // name. So `visible` → `visible`. Keyword-escape via `swiftIdent` —
  // a user-defined signal named `class` should emit as `` `class` ``.
  if (expr.kind === 'identifier') return swiftIdent(expr.name)
  return emitSwiftExpr(expr, 0)
}

/** Extract a static text body if all children are JSXText / single text child. */
function extractStaticText(children: ChildIR[]): string | null {
  if (children.length === 0) return ''
  if (children.length === 1 && children[0]!.kind === 'text') return children[0]!.value
  return null
}

/** Walk an arrow body `(i) => i.id` → return the property name 'id'. */
function escapeSwiftInterp(s: string): string {
  // Escape backslashes + double-quotes. That already makes a literal `\(`
  // inert (`\\(`): a former THIRD step re-matched `\(` in the OUTPUT and added
  // a backslash — `\\\(` — which Swift reads as an escaped backslash followed
  // by a live interpolation, so JSX text `\(count)` rendered the signal.
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * Escape a COOKED string segment for a Swift interpolated string literal.
 * Builds on `escapeSwiftInterp` (\, ", `\(`) and additionally escapes real
 * control characters — a cooked template quasi can carry an actual newline /
 * CR / tab (e.g. a multiline `` `a\nb` ``) that a single-line Swift string
 * literal cannot hold raw. The added escapes run AFTER escapeSwiftInterp so
 * their backslashes aren't double-escaped.
 */
function escapeSwiftStringSegment(s: string): string {
  return escapeSwiftInterp(s).replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
}

/**
 * The current component's plugin scope (its ext declarations, plugin state,
 * deferred substitutions) — a fresh one per component and per file, see
 * `plugin-scope.ts`.
 */
let _pluginScope: PluginScope = createPluginScope()

function isLocalModuleReceiver(name: string): boolean {
  return (
    _activeInferCtx.locals.has(name) ||
    _activeInferCtx.props?.has(name) === true ||
    name === _activePropsParamName
  )
}

/** The current FILE's scope: `_pluginScope` while no component is being emitted, and what `fileState` reads from inside one. */
let _moduleScope: PluginScope = _pluginScope

let _swiftHostStateSeq = 0

/** The compile-time colour scope the enclosing provider opened (opaque: the plugin that owns the provider types it), while its children are emitted. */
let _colorScope: object | null = null

let _hostStateDecls: string[] = []

/**
 * Type resolution for `planObjectSpread`, against the Swift emitter's active
 * inference ctx. `fieldsOf` returns null (not an empty set) when the source's
 * shape cannot be resolved — an empty set would read as "adds every key".
 */
function swiftSpreadResolver(indent: number): SpreadResolver {
  const named = (e: ExprIR): string | null => {
    const t = inferType(e, _activeInferCtx)
    if (t.kind === 'typeRef') return t.name
    // An un-annotated object const has no nominal type yet; its FIELD SET is
    // the identity that matters for "do these sources share a shape?".
    const f = resolveSpreadFields(e, t, _structDefs, _componentObjectConsts, _activeInferCtx)

    return f === null ? null : `{${[...f].sort().join(',')}}`
  }

  return {
    fieldsOf(e) {
      return resolveSpreadFields(
        e,
        inferType(e, _activeInferCtx),
        _structDefs,
        _componentObjectConsts,
        _activeInferCtx,
      )
    },
    typeKeyOf: named,
    label: (e) => emitSwiftExpr(e, indent),
  }
}

/** The closure emit of an arrow (its parameter types already seeded by the caller). */
/** `result`: the type its `return`s are written for, when it is the type of the closure itself. */
function emitSwiftArrow(e: Extract<ExprIR, { kind: 'arrow' }>, indent: number, result?: TypeIR): string {
  return withSwiftArrowTypes(e, result, () => emitSwiftArrowBody(e, indent))
}

/** The value a closure without statements gives, written for the closure's result type. */
function swiftClosureResult(value: ExprIR, indent: number): string {
  return _returnsFromTypedFunction ? swiftTypedArgument(value, _currentReturnType, indent) : emitSwiftExpr(value, indent)
}

/** What `emit` writes of the closure `e`, with the types of its parameters and its result known. */
function withSwiftArrowTypes(e: Extract<ExprIR, { kind: 'arrow' }>, result: TypeIR | undefined, emit: () => string): string {
  // An ANNOTATED parameter's type is in scope for the body's inference, in both contexts (the narrowing guard reads the
  // expression one): `(v: Double | undefined) => v === undefined ? v : f(v)` narrows `v` only when the inference knows
  // it is optional — unseeded, the else branch passed a `Double?` where a `Double` is required.
  const seedCtxs = _exprInferCtx === _activeInferCtx ? [_activeInferCtx] : [_activeInferCtx, _exprInferCtx]
  const seeded = paramsOf(e, _namesGivenTypes)
  const restore = seedCtxs.flatMap((c) => seeded.map(([n]) => [c, n, c.locals.has(n), c.locals.get(n)] as const))
  for (const c of seedCtxs) for (const [n, t] of seeded) bindLocal(c, n, t)
  const outerNames = _namesGivenTypes
  _namesGivenTypes = NO_NAMES
  const outer = [_returnsFromTypedFunction, _currentReturnType] as const
  const returned = result ?? (e.returnAnnot?.kind === 'unknown' ? undefined : e.returnAnnot)
  _returnsFromTypedFunction = returned !== undefined
  if (returned !== undefined) _currentReturnType = returned
  try {
    return emit()
  } finally {
    _namesGivenTypes = outerNames
    ;[_returnsFromTypedFunction, _currentReturnType] = outer
    for (const [c, n, had, prev] of restore.reverse()) {
      if (had) c.locals.set(n, prev!)
      else c.locals.delete(n)
    }
  }
}

/** A closure that is called where it stands, written with the types it states. */
function emitSwiftCalledArrow(arrow: Extract<ExprIR, { kind: 'arrow' }>, result: TypeIR, args: readonly ExprIR[], indent: number): string {
  _typedClosureLet = true
  const closure = emitSwiftArrow(arrow, indent, result)
  const mark = _swiftThrowCtx !== 'none' && statementsThrowUncaught(arrow.stmts ?? [], _swiftThrowingFns) ? 'try ' : ''

  // A condition cannot start with the brace of a closure.
  return `${mark}(${closure})(${args.map((arg) => emitSwiftExpr(arg, indent)).join(', ')})`
}

/**
 * The result written out where it is a union of texts or a list of them: `[1, 2].map({ n in n > 1 ? .grid : .list })`
 * does not say whose cases they are where nothing takes the list. `given` are the values the closure gives.
 */
function swiftCaseClause(result: TypeIR | undefined, given: readonly (ExprIR | undefined)[]): string {
  const own = result === undefined ? undefined : unwrapOptionalType(result)
  const name = namedEnum(own?.kind === 'array' ? own.element : own, _enumTyping)
  if (name === undefined) return ''
  const isCase = (x: ExprIR): boolean => spellsEnumCase(x, name, _activeInferCtx)
  const hasCase = (x: ExprIR): boolean => {
    if (x.kind === 'array') return x.elements.some(isCase)
    if (x.kind === 'paren') return hasCase(x.inner)
    if (x.kind === 'ternary') return hasCase(x.then) || hasCase(x.otherwise)

    return x.kind === 'logical' && (hasCase(x.left) || hasCase(x.right))
  }

  return given.some((x) => x !== undefined && (isCase(x) || hasCase(x))) ? ` -> ${swiftType(result!)}` : ''
}

function emitSwiftArrowBody(e: Extract<ExprIR, { kind: 'arrow' }>, indent: number): string {
  return _pluginScope.withBindings(
    e.params.map((name) => ({ name })),
    () => {
      // Swift closure: `{ params in body }`. A BLOCK body carries `stmts` —
      // reading only `e.body` (the block-body SENTINEL `""`) silently DROPPED
      // the whole body on the PLAIN 1-param path (the indexed path fixed
      // this in #1954; the dedup idiom `filter(x => { …; seen.add(x); return
      // true })` exposed the plain-path sibling).
      // Typed form when EVERY param carries an annotation — Swift's
      // parenthesized closure params are all-or-nothing, and a standalone
      // `let f = { r in … }` cannot infer its param types at all.
      const standaloneClosure = _typedClosureLet
      _typedClosureLet = false
      const kept = selfCapture(e, _classMemberNames, ownerHere)
      const swiftClosureParams = (): string => {
        const types = e.paramTypes
        if (
          standaloneClosure &&
          e.params.length > 0 &&
          types !== undefined &&
          types.length === e.params.length &&
          types.every((t) => t !== undefined && t.kind !== 'unknown')
        ) {
          return `${kept}(${e.params.map((n, i) => `${swiftIdent(n)}: ${swiftType(types[i]!)}`).join(', ')})${returnClause()}`
        }

        return `${kept}${e.params.map(swiftIdent).join(', ')}${swiftCaseClause(e.returnAnnot, e.stmts !== undefined && e.stmts.length > 0 ? returnExprs(e.stmts) : [e.body])}`
      }
      // A standalone closure's declared return type (`const top = (): It | undefined => pool[0]`) is its type: inferred
      // from the body alone it was `It`, and a later `top() !== undefined` / `top()!` did not build.
      function returnClause(): string {
        const r = e.returnAnnot
        return standaloneClosure && r !== undefined && r.kind !== 'unknown' ? ` -> ${swiftType(r)}` : ''
      }
      const typedNoParams = (): string | undefined => (standaloneClosure && e.params.length === 0 && returnClause() !== '' ? `${kept}()${returnClause()} in ` : kept === '' ? undefined : `${kept}in `)
      if (e.stmts !== undefined && e.stmts.length > 0) {
        const inlined = inlineValueConstsInStmts(e.stmts)
        // Bind ANNOTATED closure params into both ctxs — the body's
        // type-gated lowerings otherwise see them as unknown (`pts.count`
        // in the charts reveal closure could not coerce against a Double).
        const paramBind: Array<
          [string, boolean, TypeIR | undefined, boolean, TypeIR | undefined]
        > = []
        if (e.paramTypes !== undefined) {
          e.params.forEach((pn, pi) => {
            const pt = e.paramTypes![pi]
            if (pt === undefined || pt.kind === 'unknown') return
            paramBind.push([
              pn,
              _exprInferCtx.locals.has(pn),
              _exprInferCtx.locals.get(pn),
              _activeInferCtx.locals.has(pn),
              _activeInferCtx.locals.get(pn),
            ])
            _exprInferCtx.locals.set(pn, pt)
            _activeInferCtx.locals.set(pn, pt)
          })
        }
        const lines = withBodyLocals(inlined, () => emitSwiftStmtLines(inlined, indent + 2).join('\n'))
        for (const [pn, hadE, prevE, hadA, prevA] of paramBind.reverse()) {
          if (hadE) _exprInferCtx.locals.set(pn, prevE!)
          else _exprInferCtx.locals.delete(pn)
          if (hadA) _activeInferCtx.locals.set(pn, prevA!)
          else _activeInferCtx.locals.delete(pn)
        }
        const params = e.params.length > 0 ? `${swiftClosureParams()} in` : (typedNoParams()?.trimEnd() ?? '')

        return `{ ${params}\n${lines}\n${' '.repeat(indent)}}`
      }
      if (e.params.length === 0) return `{ ${typedNoParams() ?? ''}${swiftClosureResult(e.body, indent)} }`

      const mixed = standaloneClosure ? undefined : swiftMixedText(e.body, indent, 'value')
      if (mixed !== undefined) return `{ ${swiftClosureParams()} -> ${swiftType(ANY)} in ${mixed} }`

      return `{ ${swiftClosureParams()} in ${swiftClosureResult(e.body, indent)} }`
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
 * binding was added and nobody added it to the list. So `emitSwift` calls this first, and
 * `emitter-state-reset.test.ts` fails when a top-level `let` (or a mutable top-level collection) is missing here,
 * and transforms unrelated fixtures in both orders against a fresh process.
 */
// oxlint-disable-next-line max-lines-per-function -- a flat list with one line for each variable of the emitter
function resetSwiftEmitState(): void {
  _judged = false
  _namesGivenTypes = NO_NAMES
  _hiddenNames = new Set()
  _enumNames = new Set()
  _enumCases = new Map()
  _enumTyping = undefined
  _componentNames = new Set()
  _jsxFnNames = new Set()
  _componentPropsMap = new Map()
  _componentSlotsMap = new Map()
  _importedComponentNames = new Set()
  _exportedNames = new Set()
  _activeSlots = new Map()
  _optionalSlotsAsRequired = new Set()
  _moduleViewHelpersSwift = new Map()
  _moduleFunctionTypes = new Map()
  _moduleClosureNames = new Set()
  _viewHelpersSwift = new Map()
  _activeComponentName = ''
  _componentScope = NO_COMPONENT_SCOPE
  _activeFunctionName = undefined
  _structFieldsToName = new Map()
  _structTypedKeyToName = new Map()
  _declaredStructs = []
  _synthExprStructs = []
  _synthExprStructKeys = new Map()
  _exprInferCtx = buildInferenceCtx([])
  _componentParamsInfo = new Map()
  _signalEnumTypes = new Map()
  _activeEnumType = undefined
  _expectedType = undefined
  _currentReturnType = undefined
  _returnsFromTypedFunction = false
  _signalNames = new Set()
  _serviceBindings = new Map()
  _moduleItems = []
  _asyncDeclsSwift = []
  _functionNames = new Set()
  _helperFnNames = new Set()
  _scopeModuleFunctions = new Set()
  _moduleScopes = undefined
  _componentScopes = undefined
  _activeMemberPropNames = new Set()
  _swiftModuleAliases = new Set()
  _helperReturns = new Map()
  _helperDecls = new Map()
  _moduleConsts = new Map()
  _moduleConstTypes = new Map()
  _helperParamTypes = new Map()
  _zeroArgFnNames = new Set()
  _zeroArgHelperNames = new Set()
  _fnParameters = new Map()
  _helperParameters = new Map()
  _usesRouter = false
  _usesColorScheme = false
  _usesSizeClass = false
  _routerRoutes = new Map()
  _routerTabs = new Map()
  _guardedRouters = new Set()
  _activeRouterTabsSwift = null
  _activeHomeRouteSwift = null
  _layoutComponentNames = new Set()
  _emittingLayoutComponentSwift = false
  _emitWarnings = []
  _fontMap = {}
  _constStringMap = new Map()
  _moduleConstExprs = new Map()
  _componentConstMap = new Map()
  _componentObjectConsts = new Map()
  _componentValueConstExprs = new Map()
  _componentConsts = new Map()
  _membersOfConsts = new Map()
  _activeInferCtx = emptyInferenceCtx()
  _effectEquatableStructs = new Set()
  _moduleStateNames = new Set()
  _moduleStateShadow = new Set()
  _moduleStateAll = []
  _structDefs = []
  _siblingSignalSeeds = new Map()
  _componentSynth = new Map()
  _propSeededSignals = new Set()
  _propSeedInits = new Map()
  _activeMemberReceiver = undefined
  _classMemberNames = new Set()
  _activePropsParamName = undefined
  _typedClosureLet = false
  _activeSynth = undefined
  _typeSynthesisSuppressed = false
  _needsSwiftKeepAliveWrapper = false
  _swiftThrowingFns.reset()
  _swiftThrowCtx = 'none'
  _needsSwiftThrown = false
  _needsSwiftSameReads = false
  _activeRouterSlotSwift = null
  _pluginScope = createPluginScope()
  _moduleScope = _pluginScope
  _swiftHostStateSeq = 0
  _colorScope = null
  _hostStateDecls = []
  _swiftLayout.reset()
  _elementNames.reset()
  _effectFile = NO_FILE
}

/** `propertyWriteClashWarning` for a plain `o.v = value` statement, once per build. */
function warnPropertyWriteClash(target: ExprIR, op: string, value: ExprIR, ctx: InferenceCtx): void {
  if (op !== '=' || (target.kind !== 'member' && target.kind !== 'index')) return
  const slot = inferType(target, ctx)
  widenLiteralForSlot(value, slot)
  const w = propertyWriteClashWarning(target, slot, inferType(value, ctx), value)
  if (w !== undefined && !_emitWarnings.includes(w)) _emitWarnings.push(w)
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

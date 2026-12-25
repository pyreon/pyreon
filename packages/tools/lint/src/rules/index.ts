import type { Rule } from '../types'
// Style (opt-in, the `readable` presets)
import { consistentSignalRead } from './style/consistent-signal-read'
import { maxJsxDepth } from './style/max-jsx-depth'
import { noNestedTernaryBranch } from './style/no-nested-ternary-branch'
import { paddingAroundMultilineBlocks } from './style/padding-around-multiline-blocks'
import { paddingBeforeReturn } from './style/padding-before-return'
import { paddingBetweenComponentSections } from './style/padding-between-component-sections'
import { paddingBetweenDeclarations } from './style/padding-between-declarations'
import { dialogA11y } from './accessibility/dialog-a11y'
import { overlayA11y } from './accessibility/overlay-a11y'
// Accessibility
import { toastA11y } from './accessibility/toast-a11y'
import { devGuardWarnings } from './architecture/dev-guard-warnings'
// Architecture
import { noCircularImport } from './architecture/no-circular-import'
import { noCrossLayerImport } from './architecture/no-cross-layer-import'
import { islandImportFromClient } from './architecture/island-import-from-client'
import { noDeepImport } from './architecture/no-deep-import'
import { noErrorWithoutPrefix } from './architecture/no-error-without-prefix'
import { noModuleSignalInServerPackage } from './architecture/no-module-signal-in-server-package'
import { noProcessDevGate } from './architecture/no-process-dev-gate'
import { noQuerySelectorCastInTest } from './architecture/no-query-selector-cast-in-test'
import { requireBrowserSmokeTest } from './architecture/require-browser-smoke-test'
import { vitestConfigUsesShared } from './architecture/vitest-config-uses-shared'
import { noUnguardedAsyncSignalWrite } from './reactivity/no-unguarded-async-signal-write'
import { noUnsanitizedInnerHtml } from './security/no-unsanitized-inner-html'
import { noScriptUrl } from './security/no-script-url'
import { noTargetBlankWithoutRel } from './security/no-target-blank-without-rel'
import { noSignalInFormInitialValues } from './form/no-signal-in-form-initial-values'
import { noSubmitWithoutValidation } from './form/no-submit-without-validation'
// Form
import { noIdWithRegisterSpread } from './form/no-id-with-register-spread'
import { noUnregisteredField } from './form/no-unregistered-field'
import { preferFieldArray } from './form/prefer-field-array'
// Frontend (opt-in best-practice)
import { anchorIsValid } from './frontend/anchor-is-valid'
import { colorContrast } from './frontend/color-contrast'
import { contentVisibilityNeedsIntrinsicSize } from './frontend/content-visibility-needs-intrinsic-size'
import { headingOrder } from './frontend/heading-order'
import { imgRequiresDimensions } from './frontend/img-requires-dimensions'
import { noAutofocus } from './frontend/no-autofocus'
import { noDiscardedOptimizeFields } from './frontend/no-discarded-optimize-fields'
import { noPositiveTabindex } from './frontend/no-positive-tabindex'
import { noRedundantRole } from './frontend/no-redundant-role'
import { preferZeroImage } from './frontend/prefer-zero-image'
import { primitiveMediaNeedsLabel } from './frontend/primitive-media-needs-label'
import { requireImgAlt } from './frontend/require-img-alt'
// I18n (opt-in best-practice)
import { i18nPreferTransForRichJsx } from './i18n/i18n-prefer-trans-for-rich-jsx'
// Query (opt-in best-practice)
import { noUnencodedPathInterpolation } from './http/no-unencoded-path-interpolation'
import { noUntimedRawFetch } from './http/no-untimed-raw-fetch'
import { queryFnMustForwardSignal } from './query/query-fn-must-forward-signal'
import { queryOptionsAsFunction } from './query/query-options-as-function'
// Router (opt-in best-practice)
import { preferTypedSearchParams } from './router/prefer-typed-search-params'
// Rx (opt-in best-practice)
import { rxPreferPipe } from './rx/rx-prefer-pipe'
// Storage (opt-in best-practice, dep-gated on @pyreon/storage)
import { noStorageWriteAsCall } from './storage/no-storage-write-as-call'
// Hooks
import { noRawAddEventListener } from './hooks/no-raw-addeventlistener'
import { noRawLocalStorage } from './hooks/no-raw-localstorage'
import { noRawSetInterval } from './hooks/no-raw-setinterval'
import { noUncalledHookAccessor } from './hooks/no-uncalled-hook-accessor'
import { noAndConditional } from './jsx/no-and-conditional'
import { noLineCommentInJsx } from './jsx/no-line-comment-in-jsx'
import { noChildrenAccess } from './jsx/no-children-access'
import { noClassName } from './jsx/no-classname'
import { noHtmlFor } from './jsx/no-htmlfor'
import { noIndexAsBy } from './jsx/no-index-as-by'
// JSX
import { noMapInJsx } from './jsx/no-map-in-jsx'
import { noMissingForBy } from './jsx/no-missing-for-by'
import { noOnChange } from './jsx/no-onchange'
import { noPropsDestructure } from './jsx/no-props-destructure'
import { noTernaryConditional } from './jsx/no-ternary-conditional'
import { useByNotKey } from './jsx/use-by-not-key'
import { noDomInSetup } from './lifecycle/no-dom-in-setup'
import { noEffectInMount } from './lifecycle/no-effect-in-mount'
import { initFnNeedsIdempotency } from './lifecycle/init-fn-needs-idempotency'
import { noImperativeEffectOnCreate } from './lifecycle/no-imperative-effect-on-create'
// Lifecycle
import { noMissingCleanup } from './lifecycle/no-missing-cleanup'
import { noMountInEffect } from './lifecycle/no-mount-in-effect'
import { noEagerImport } from './performance/no-eager-import'
import { noEffectInFor } from './performance/no-effect-in-for'
import { noHeavyImportOnlyInHandler } from './performance/no-heavy-import-only-in-handler'
// Performance
import { preferShowOverDisplay } from './performance/prefer-show-over-display'
import { promiseRaceNeedsCleartimeout } from './performance/promise-race-needs-cleartimeout'
// Reactivity
import { noAsyncEffect } from './reactivity/no-async-effect'
import { noBareSignalInJsx } from './reactivity/no-bare-signal-in-jsx'
import { noContextDestructure } from './reactivity/no-context-destructure'
import { noEffectAssignment } from './reactivity/no-effect-assignment'
import { plainModeFootgun } from './reactivity/plain-mode-footgun'
import { noStaleForItemField } from './reactivity/no-stale-for-item-field'
import { noGuardOnlySignalReadsInEffect } from './reactivity/no-guard-only-signal-reads-in-effect'
import { noIterateChildrenWithoutResolve } from './reactivity/no-iterate-children-without-resolve'
import { noNestedEffect } from './reactivity/no-nested-effect'
import { noPeekInTracked } from './reactivity/no-peek-in-tracked'
import { noSignalCallWrite } from './reactivity/no-signal-call-write'
import { noSignalInLoop } from './reactivity/no-signal-in-loop'
import { noSignalInProps } from './reactivity/no-signal-in-props'
import { noSignalLeak } from './reactivity/no-signal-leak'
import { noUnbatchedUpdates } from './reactivity/no-unbatched-updates'
import { preferComputed } from './reactivity/prefer-computed'
import { storageSignalVForwarding } from './reactivity/storage-signal-v-forwarding'
// Router
import { noHrefNavigation } from './router/no-href-navigation'
import { noImperativeNavigateInRender } from './router/no-imperative-navigate-in-render'
import { noMissingFallback } from './router/no-missing-fallback'
import { preferUseIsActive } from './router/prefer-use-is-active'
// SSG (M3.5)
import { invalidLoaderExport } from './ssg/invalid-loader-export'
import { missingGetStaticPaths } from './ssg/missing-get-static-paths'
import { revalidateNotPureLiteral } from './ssg/revalidate-not-pure-literal'
import { noMismatchRisk } from './ssr/no-mismatch-risk'
// SSR
import { noPrivateEnvInClient } from './ssr/no-private-env-in-client'
import { noWindowInSsr } from './ssr/no-window-in-ssr'
import { preferIsServer } from './ssr/prefer-isserver'
import { preferRequestContext } from './ssr/prefer-request-context'
import { noDuplicateStoreId } from './store/no-duplicate-store-id'
import { noMutateStoreState } from './store/no-mutate-store-state'
// Store
import { noStoreOutsideProvider } from './store/no-store-outside-provider'
import { noDynamicStyled } from './styling/no-dynamic-styled'
// Styling
import { noInlineStyleObject } from './styling/no-inline-style-object'
import { noSignalReadInAttrsCallback } from './styling/no-signal-read-in-attrs-callback'
import { noThemeOutsideProvider } from './styling/no-theme-outside-provider'
import { preferCx } from './styling/prefer-cx'
import { noRawCssString } from './styling/no-raw-css-string'
import { noThemePropsInStyle } from './styling/no-theme-props-in-style'
import { preferStyleModifier } from './styling/prefer-style-modifier'
import { noLocaleDependentFormat } from './isomorphic/no-locale-dependent-format'
import { noTimezoneDependentDate } from './isomorphic/no-timezone-dependent-date'
import { noUnstableRenderId } from './isomorphic/no-unstable-render-id'
import { noNodeBuiltinInComponent } from './isomorphic/no-node-builtin-in-component'
import { noSyncFsInRequestPath } from './backend/no-sync-fs-in-request-path'
import { noFloatingPromiseInHandler } from './backend/no-floating-promise-in-handler'
import { noCloseBeforeHandlerTeardown } from './web-perf/no-close-before-handler-teardown'
import { noEnvBranchInRender } from './isomorphic/no-env-branch-in-render'
import { requireStableIterationOrder } from './isomorphic/require-stable-iteration-order'
import { noUnvalidatedRequestBody } from './backend/no-unvalidated-request-body'
import { noAwaitInLoopOverIo } from './backend/no-await-in-loop-over-io'
import { requireRequestSignalForwarding } from './backend/require-request-signal-forwarding'
import { noModuleMutableInHandler } from './backend/no-module-mutable-in-handler'
import { noSecretInSharedModule } from './backend/no-secret-in-shared-module'
import { noLayoutThrash } from './web-perf/no-layout-thrash'
import { requireAbortOnUnmount } from './web-perf/require-abort-on-unmount'
import { requireImgLoadingHint } from './web-perf/require-img-loading-hint'
import { noBlockingThirdPartyScript } from './web-perf/no-blocking-third-party-script'
import { noWebOnlyImportInPortable } from './portable/no-web-only-import-in-portable'
import { preferCanonicalPrimitive } from './portable/prefer-canonical-primitive'
import { requireNativeCompatMarker } from './portable/require-native-compat-marker'
import { noCssInJsInPortable } from './portable/no-css-in-js-in-portable'
import { noCatchWithoutRethrowOrReport } from './js/no-catch-without-rethrow-or-report'
import { preferPassiveListener } from './web-perf/prefer-passive-listener'
import { noUnboundedRafLoop } from './web-perf/no-unbounded-raf-loop'
import { noOutOfSubsetConstruct } from './portable/no-out-of-subset-construct'
import { noPlatformBranchWithoutFallback } from './portable/no-platform-branch-without-fallback'
import { noRequireInEsm } from './js/no-require-in-esm'
import { requireErrorCause } from './js/require-error-cause'

export const allRules: Rule[] = [
  noLocaleDependentFormat,
  noTimezoneDependentDate,
  noUnstableRenderId,
  noNodeBuiltinInComponent,
  noSyncFsInRequestPath,
  noFloatingPromiseInHandler,
  noCloseBeforeHandlerTeardown,
  noEnvBranchInRender,
  requireStableIterationOrder,
  noUnvalidatedRequestBody,
  noAwaitInLoopOverIo,
  requireRequestSignalForwarding,
  noModuleMutableInHandler,
  noSecretInSharedModule,
  noLayoutThrash,
  requireAbortOnUnmount,
  requireImgLoadingHint,
  noBlockingThirdPartyScript,
  noWebOnlyImportInPortable,
  preferCanonicalPrimitive,
  requireNativeCompatMarker,
  noCssInJsInPortable,
  noCatchWithoutRethrowOrReport,
  preferPassiveListener,
  noUnboundedRafLoop,
  noOutOfSubsetConstruct,
  noPlatformBranchWithoutFallback,
  noRequireInEsm,
  requireErrorCause,
  // Reactivity (17)
  noAsyncEffect,
  noBareSignalInJsx,
  noContextDestructure,
  noSignalInLoop,
  noSignalInProps,
  noNestedEffect,
  noPeekInTracked,
  noUnbatchedUpdates,
  preferComputed,
  noEffectAssignment,
  noSignalLeak,
  noSignalCallWrite,
  storageSignalVForwarding,
  noIterateChildrenWithoutResolve,
  noGuardOnlySignalReadsInEffect,
  plainModeFootgun,
  noStaleForItemField,
  // JSX (11)
  noMapInJsx,
  useByNotKey,
  noClassName,
  noHtmlFor,
  noOnChange,
  noTernaryConditional,
  noAndConditional,
  noLineCommentInJsx,
  noIndexAsBy,
  noMissingForBy,
  noPropsDestructure,
  noChildrenAccess,
  // Lifecycle (6)
  noMissingCleanup,
  noMountInEffect,
  noEffectInMount,
  noDomInSetup,
  noImperativeEffectOnCreate,
  initFnNeedsIdempotency,
  // Performance (5)
  noEffectInFor,
  noEagerImport,
  noHeavyImportOnlyInHandler,
  preferShowOverDisplay,
  promiseRaceNeedsCleartimeout,
  // SSR (4)
  noWindowInSsr,
  noMismatchRisk,
  preferRequestContext,
  preferIsServer,
  noPrivateEnvInClient,
  // Architecture (9)
  noCircularImport,
  noDeepImport,
  islandImportFromClient,
  noCrossLayerImport,
  devGuardWarnings,
  noErrorWithoutPrefix,
  noModuleSignalInServerPackage,
  noProcessDevGate,
  noQuerySelectorCastInTest,
  requireBrowserSmokeTest,
  vitestConfigUsesShared,
  // Store (3)
  noStoreOutsideProvider,
  noMutateStoreState,
  noDuplicateStoreId,
  // Form (5)
  noUnregisteredField,
  noSubmitWithoutValidation,
  preferFieldArray,
  noSignalInFormInitialValues,
  noIdWithRegisterSpread,
  // Styling (8)
  noInlineStyleObject,
  noDynamicStyled,
  preferCx,
  noThemeOutsideProvider,
  noSignalReadInAttrsCallback,
  preferStyleModifier,
  noRawCssString,
  noThemePropsInStyle,
  // Hooks (4)
  noRawAddEventListener,
  noRawSetInterval,
  noRawLocalStorage,
  noUncalledHookAccessor,
  // Accessibility (3)
  toastA11y,
  dialogA11y,
  overlayA11y,
  // Router (4)
  noHrefNavigation,
  noImperativeNavigateInRender,
  noMissingFallback,
  preferUseIsActive,
  // Security (2)
  noTargetBlankWithoutRel,
  noScriptUrl,
  noUnsanitizedInnerHtml,
  noUnguardedAsyncSignalWrite,
  // SSG (3) — M3.5
  invalidLoaderExport,
  missingGetStaticPaths,
  revalidateNotPureLiteral,
  // Frontend (12) — opt-in best-practice a11y/CLS (off in standard
  // presets; enabled via the `best-practices` preset or per-rule config)
  requireImgAlt,
  imgRequiresDimensions,
  contentVisibilityNeedsIntrinsicSize,
  noPositiveTabindex,
  preferZeroImage,
  noDiscardedOptimizeFields,
  noAutofocus,
  noRedundantRole,
  anchorIsValid,
  headingOrder,
  colorContrast,
  primitiveMediaNeedsLabel,
  // Query (1) — opt-in, auto-gated on @pyreon/query dependency
  queryOptionsAsFunction,
  queryFnMustForwardSignal,
  noUnencodedPathInterpolation,
  noUntimedRawFetch,
  // Rx (1) — opt-in, auto-gated on @pyreon/rx dependency
  rxPreferPipe,
  // I18n (1) — opt-in, auto-gated on @pyreon/i18n dependency
  i18nPreferTransForRichJsx,
  // Router opt-in (1) — auto-gated on @pyreon/router dependency
  preferTypedSearchParams,
  // Storage (1) — opt-in, auto-gated on @pyreon/storage dependency
  noStorageWriteAsCall,
  // Style (7) — opt-in; the `readable` / `readable-strict` preset layers
  paddingBetweenDeclarations,
  paddingBeforeReturn,
  paddingBetweenComponentSections,
  paddingAroundMultilineBlocks,
  maxJsxDepth,
  noNestedTernaryBranch,
  consistentSignalRead,
]

// Re-export all rules individually
export {
  consistentSignalRead,
  maxJsxDepth,
  noNestedTernaryBranch,
  paddingAroundMultilineBlocks,
  paddingBeforeReturn,
  paddingBetweenComponentSections,
  paddingBetweenDeclarations,
  devGuardWarnings,
  dialogA11y,
  initFnNeedsIdempotency,
  noAndConditional,
  noLineCommentInJsx,
  // Reactivity
  noAsyncEffect,
  noBareSignalInJsx,
  noContextDestructure,
  noChildrenAccess,
  // Architecture
  islandImportFromClient,
  noCircularImport,
  noClassName,
  noCrossLayerImport,
  noDeepImport,
  noDomInSetup,
  noDuplicateStoreId,
  noDynamicStyled,
  noEagerImport,
  noEffectAssignment,
  plainModeFootgun,
  noEffectInFor,
  noEffectInMount,
  noErrorWithoutPrefix,
  noGuardOnlySignalReadsInEffect,
  noHrefNavigation,
  noHtmlFor,
  noHeavyImportOnlyInHandler,
  noImperativeEffectOnCreate,
  noImperativeNavigateInRender,
  noIndexAsBy,
  noIterateChildrenWithoutResolve,
  // Styling
  noInlineStyleObject,
  // Performance
  // JSX
  noMapInJsx,
  noMismatchRisk,
  // Lifecycle
  noMissingCleanup,
  noMissingFallback,
  noMissingForBy,
  noStaleForItemField,
  noModuleSignalInServerPackage,
  noMountInEffect,
  noMutateStoreState,
  noNestedEffect,
  noOnChange,
  noPeekInTracked,
  noProcessDevGate,
  noPropsDestructure,
  noQuerySelectorCastInTest,
  noSignalCallWrite,
  requireBrowserSmokeTest,
  vitestConfigUsesShared,
  // Hooks
  noRawAddEventListener,
  noRawLocalStorage,
  noRawSetInterval,
  noUncalledHookAccessor,
  noSignalInLoop,
  noSignalInProps,
  noSignalLeak,
  noSignalReadInAttrsCallback,
  // Store
  noStoreOutsideProvider,
  noSubmitWithoutValidation,
  noTernaryConditional,
  noThemeOutsideProvider,
  noUnbatchedUpdates,
  // Form
  noIdWithRegisterSpread,
  noUnregisteredField,
  // SSR
  noWindowInSsr,
  overlayA11y,
  preferComputed,
  preferCx,
  preferFieldArray,
  preferRequestContext,
  preferStyleModifier,
  noRawCssString,
  noThemePropsInStyle,
  preferShowOverDisplay,
  preferUseIsActive,
  promiseRaceNeedsCleartimeout,
  // SSG (M3.5)
  invalidLoaderExport,
  missingGetStaticPaths,
  revalidateNotPureLiteral,
  // Accessibility
  toastA11y,
  useByNotKey,
}

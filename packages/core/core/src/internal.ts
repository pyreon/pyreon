/**
 * `@pyreon/core/internal` — NOT public API.
 *
 * Helpers other `@pyreon/*` packages share with core (runtime-dom's mount,
 * hydration and error-boundary dispatch, the context-stack provider the SSR
 * renderer installs, the server's island ids, the ui-system prop forwarders,
 * the reactive-prop brand) and the
 * test-reset helpers core's own tests use. Nothing here carries a semver
 * promise: it can change in any release, in lockstep with the packages that
 * import it. Application code should not import from this entry. See
 * "What counts as public API" on the stability page.
 *
 * The `_` helpers that compiled code imports (`_rp`, `_pp`, `_fuse`, …) are the
 * compiler ABI and stay on the main `@pyreon/core` entry.
 */
export { _isFlowControl } from '@pyreon/reactivity/internal'
export { _resetAsyncWarning } from './async'
export { booleanAttr, PROPERTY_ONLY_PROPS, renamedAttr, SVG_CASED_ATTRS, SVG_LOWERED_ATTR_RE, WORD_ATTR_RE } from './attributes'
export { _childText, _isStructuralChild, _resetUnmarkedVNodeWarning } from './child-text'
export { _isJsx, _jsxPath, _jsxToJson, _withoutJsx } from './jsx-in-data'
export { _isNativeItem, _isVNode, _isVNodeLike, NATIVE_MARK, VNODE_MARK } from './vnode-mark'
export { _runHooked, _takeHooks, dispatchToErrorBoundary, propagateError, runWithHooks } from './component'
export {
  _readServerFallback,
  createErrorBoundary,
  ERROR_BOUNDARY_RENDER,
  type ErrorBoundaryOptions,
  type ErrorBoundaryRender,
  SERVER_FALLBACK_MARKER,
  SERVER_RENDER_ERROR_MESSAGE,
} from './error-boundary'
export {
  _devMarkOwnerAlias,
  getContextStackLength,
  removeContextFrame,
  setContextStackProvider,
} from './context'
export { _copyProp, _liveAttr, _mergePropsExcept, _mergePropsOmit, _pickProps, REACTIVE_PROP } from './props'
export { _createVNode } from './h'
export { _entered, _notCounted, _placeCount } from './place-count'
export { _setSuspenseHydrating } from './suspense'
export {
  isElementReplacingProp,
  isRefusedName,
  isSafeImageDataUri,
  lowerAttrName,
  safeAttrText,
  safeDomValue,
} from './url-guard'
export { _inStillIsland, _IslandIds, _nextIslandIdPrefix, _requestIdFrame, _resetIdCounter } from './unique-id'

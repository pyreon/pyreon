/**
 * `@pyreon/core/internal` — NOT public API.
 *
 * Helpers other `@pyreon/*` packages share with core (runtime-dom's mount,
 * hydration and error-boundary dispatch, the context-stack provider the SSR
 * renderer installs, the server's island ids, the open layers that share one Tab, the way a dynamic import leaves
 * the server request, the errors of a request that are in the log, the ui-system prop forwarders, the door for the components of a compat app, the reactive-prop brand) and the
 * test-reset helpers core's own tests use. Nothing here carries a semver
 * promise: it can change in any release, in lockstep with the packages that
 * import it. Application code should not import from this entry. See
 * "What counts as public API" on the stability page.
 *
 * The `_` helpers that compiled code imports (`_rp`, `_pp`, `_fuse`, …) are the
 * compiler ABI and stay on the main `@pyreon/core` entry.
 */
export { _isFlowControl } from '@pyreon/reactivity/internal'
export { _appComponent, _renderAppComponent } from './app-component'
export { _resetAsyncWarning } from './async'
export { WRITTEN_CHECKED } from './checked'
export { _hostVNode } from './compat-shared'
export { booleanAttr, PROPERTY_ONLY_PROPS, renamedAttr, SVG_CASED_ATTRS, SVG_LOWERED_ATTR_RE, WORD_ATTR_RE } from './attributes'
export { _childText, _isStructuralChild, _resetUnmarkedVNodeWarning } from './child-text'
export { _isJsx, _jsxPath, _jsxToJson, _withoutJsx } from './jsx-in-data'
export { _isNativeItem, _isVNode, _isVNodeLike, NATIVE_MARK, VNODE_MARK } from './vnode-mark'
export {
  _keepErrorsIn,
  _runHooked,
  _takeHooks,
  dispatchToErrorBoundary,
  ErrorBoundaryContext,
  type ErrorBoundaryHandler,
  nearestErrorBoundary,
  runWithHooks,
} from './component'
export {
  _readServerFallback,
  _takesUpdateErrors,
  createErrorBoundary,
  ERROR_BOUNDARY_RENDER,
  type ErrorBoundaryOptions,
  type ErrorBoundaryRender,
  SERVER_FALLBACK_MARKER,
  SERVER_RENDER_ERROR_MESSAGE,
} from './error-boundary'
export { getFocusable, type Layer, openLayer } from './focus-layers'
export { _peekCurrentHooks } from './lifecycle'
export {
  _devMarkOwnerAlias,
  getContextStackLength,
  removeContextFrame,
  setContextStackProvider,
} from './context'
export { _loadOutsideRequest } from './load-outside-request'
export { _countServerPart, _serverParts } from './server-parts'
export {
  type PortalHost,
  type PortalListener,
  PortalListenerContext,
  PortalSymbol,
  type PortalVNodeProps,
  type PortalWrapper,
  PortalWrapperContext,
} from './portal'
export { _copyProp, _liveAttr, _mergePropsExcept, _mergePropsOmit, _pickProps, REACTIVE_PROP } from './props'
export { _createVNode } from './h'
export {
  _hydratesAsServed,
  _hydratesNow,
  _osColorMode,
  _servedOr,
  _serverModeTag,
  _setServerMode,
} from './color-mode'
export { _entered, _notCounted, _placeCount } from './place-count'
export { _isShowingChildren, _showsChildren } from './shows-children'
export { _setSuspenseHydrating, _suspenseHydrating } from './suspense'
export {
  isElementReplacingProp,
  isRefusedName,
  isSafeImageDataUri,
  lowerAttrName,
  safeAttrText,
  safeDomValue,
} from './url-guard'
export {
  _islandAlone,
  _inStillIsland,
  _IslandIds,
  _nextIslandIdPrefix,
  _Page,
  _renderFrame,
  _requestIdFrame,
  _resetIdCounter,
  _runsInBrowser,
} from './unique-id'
export { _missingLocale } from './missing-locale'
export { _HeadContext, _HiddenPart, _RouteTitles, type _TitleEntry, type _TitleHead } from './page-head'
export { _logFailure, _noteReported } from './reported-errors'

/**
 * `@pyreon/reactivity/internal` — NOT public API.
 *
 * The low-level hooks the rest of the framework builds on (owner and cleanup
 * frames, subscriber suspension, read capture and replay, the reactive
 * devtools recorder) and the test-reset helpers. Nothing here carries a
 * semver promise: it changes in lockstep with `@pyreon/core`,
 * `@pyreon/runtime-dom` and the other packages that import it. Application
 * code should not import from this entry. See "What counts as public API" on
 * the stability page.
 *
 * `_bind` is compiler ABI (compiled code imports it) and stays on the main
 * `@pyreon/reactivity` entry.
 */
export type { KeepingEffect } from './effect'
export {
  _abortOwnerFrame,
  _captureRun,
  _closeOwnerFrame,
  _effectOwned,
  _enterCleanupFrame,
  _exitCleanupFrame,
  _noopDispose,
  _openOwnerFrame,
  _errorHandler,
  _releaseRun,
  _renderBind,
  type CleanupFrameToken,
  type RunCapture,
} from './effect'
export {
  __resetReactiveDevtoolsForTesting,
  _rdCloseBindingFrame,
  _rdDropBinding,
  _rdLabelBinding,
  _rdLabelDirect,
  _rdLabelSubscribers,
  _rdNodeId,
  _rdNoteTarget,
  _rdOpenBindingFrame,
  _rdPreview,
  _rdRegistrySize,
  _rdScopeNodes,
} from './reactive-devtools'
export { _rdTargetBindings, type TargetBinding } from './binding-targets'
export {
  _bound,
  _boundListener,
  _claimContextOwner,
  _currentScope,
  _devOwner,
  _hasRequestOwnerReader,
  _onRequestOwnerReader,
  _ownRequestSource,
  _requestOwner,
  _setRequestOwnerReader,
  _setStoppedScopeAddHook,
  _swapPendingOwner,
  _unbound,
  type CallbackBinder,
} from './scope'
// Server only: one value per request (see ./request-computeds).
export { _computedsPerRequest, _noteRequestRead, type RequestHost } from './request-computeds'
export { _isPlainRecord } from './mergeable'
// `batch(fn)` as an open/close pair (see `_openBatch` in ./batch).
export { _closeBatch, _openBatch } from './batch'
export {
  _hasSubscribers,
  _resumeSoleSubscriber,
  _resumeSubscriber,
  _suspendSoleSubscriber,
  _suspendSubscriber,
  type SoleSubscriberToken,
} from './signal'
export { _resetSentinel } from './singleton-sentinel'
export { _frameReads, _replayReads, _sampleReads, _t } from './tracking'
// The browser side of the server-to-browser state channel (store; query
// next). See ./transfer.
export { _consumeTransfer, TRANSFER_GLOBAL, type TransferEntry } from './transfer'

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
export type { KeepingEffect, PagePart } from './effect'
export { _isFlowControl, _markFlowControl } from './flow-control'
export {
  _abortOwnerFrame,
  _captureRun,
  _dropRun,
  _isAsked,
  _closeOwnerFrame,
  _effectOwned,
  _enterCleanupFrame,
  _errorHandler,
  _exitCleanupFrame,
  _hasOwner,
  _noopDispose,
  _leaveOwnerFrame,
  _newRun,
  _of,
  _openOwnerFrame,
  _ownEnd,
  _recordOwned,
  _releaseRun,
  _renderBind,
  _slotValue,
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
export { _isRefused, _location, _onPopstate, _writeHistory } from './history-write'
export {
  _captureOwners,
  _bound,
  _boundListener,
  _claimContextOwner,
  _currentScope,
  _devOwner,
  _disposeAll,
  _hasRequestOwnerReader,
  _lasting,
  _lastingWith,
  _onRequestOwnerReader,
  _ownerScope,
  _ownRequestSource,
  _requestOwner,
  _setRequestOwnerReader,
  _setStoppedScopeAddHook,
  _swapPendingOwner,
  _unbound,
  type CallbackBinder,
} from './scope'
export { _lastingOn } from './lasting-on'
// Server only: one value per request (see ./request-computeds).
export { _computedsPerRequest, _noteRequestRead, type RequestHost } from './request-computeds'
export { _isPlainRecord } from './mergeable'
export { _directRunner } from './direct'
export { _browserSignal } from './browser-signal'
// `batch(fn)` as an open/close pair (see `_openBatch` in ./batch).
export {
  _asksOnly,
  _b,
  _closeBatch,
  _contentOwner,
  _failBatch,
  _muteRunner,
  _openBatch,
  _ownContent,
  _placeOf,
  _readers,
  _reportLater,
  _restoreRunner,
  _tellAskers,
  _waits,
  type Answer,
  type LazyNotify,
  type LazyTarget,
  type Owner,
  type QueuedEffect,
} from './batch'
export {
  _hasSubscribers,
  _resumeSoleSubscriber,
  _resumeSubscriber,
  _suspendSoleSubscriber,
  _suspendSubscriber,
  type SoleSubscriberToken,
} from './signal'
// `_keepServerGlobal`, `_registerServerCopy`, `_setServerGlobal`: server only, no browser bundle has them.
export { _keepServerGlobal, _registerServerCopy, _resetSentinel, _setServerGlobal } from './singleton-sentinel'
export { _frameReads, _replayReads, _sampleReads, _t, runVerify as _runVerify } from './tracking'
// What the router and url-state share about the address. See ./address.
export {
  _address,
  _checkSearch,
  _MAX_PARAM,
  _readSearch,
  _requiredSearchKeys,
  _searchText,
  defineSearch,
  type AddressCode,
  type AddressEdit,
  type AddressHost,
  type AddressLookup,
  type DefinedSearch,
  type InferSearch,
  type SearchReader,
  type SearchSchema,
} from './address'
export { _isUnsafeKey } from './unsafe-key'
// How a package joins `resetScope()`. See ./reset-registry and ./reset-kit.
export { _resetBeforeStart, _resetUser } from './reset'
export {
  _claimUserData,
  _cookieMark,
  _dropUserNote,
  _localStorage,
  _noteName,
  _removeUserKey,
  _userStamp,
  type UserDataEntry,
} from './reset-disk'
export type { Flight, HeldInstance, HeldMutationCache, HeldQueryCache, HeldRouter, ResetKit } from './reset-kit'
export { _forUser, _held, _holds, _holdsInstance, _holdsUntil, _resetState, type Holder, type HolderKind, type OwnHolder, type WithUsers } from './reset-registry'
export { _followSignOuts, _isUsed, _loadAgain, _loadWhenBack, _NO_USERS } from './reset-tabs'
// The server-to-browser state channel (store, query). See ./transfer.
export {
  _consumeTransfer,
  _deliverTransfer,
  _provideTransfer,
  _transferProducers,
  TRANSFER_GLOBAL,
  TRANSFER_SSR,
  type TransferEntry,
  type TransferPage,
  type TransferPart,
  type TransferProducer,
} from './transfer'
export { _contentOf, _endRest, _rest, _wake } from './rest'

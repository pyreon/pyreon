import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from './singleton-sentinel'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/reactivity
// instances in the same heap. See singleton-sentinel.ts for full rationale.
// Name + version are derived from this package's OWN package.json (single
// source of truth) so the diagnostic can never report a stale version: the
// build inlines the literals, dev (bun → src) reads the live package.json.
// No hardcoded version to drift on release.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export { batch, nextTick } from './batch'
export { Cell, cell } from './cell'
// `_propConst` is compiler ABI, like `_bind` below.
export { _propConst, type Computed, type ComputedOptions, computed } from './computed'
export { createSelector } from './createSelector'
export { defineCrossModuleState } from './cross-module-state'
export { isClient, isServer } from './environment'
export {
  allowSecondCopyOfRegistered,
  registerSingleton,
  withSilent,
  withSilentSync,
} from './singleton-sentinel'
export { inspectSignal, onSignalUpdate, why } from './debug'
export type {
  FireSummary,
  ReactiveEdge,
  CauseLink,
  ReactiveFire,
  ReactiveGraph,
  ReactiveNode,
  OwnedReactiveNode,
  ReactiveNodeKind,
  ReactiveBindingKind,
  SourceLocation,
  UpdateCause,
} from './reactive-devtools'
export {
  activateReactiveDevtools,
  deactivateReactiveDevtools,
  formatUpdateCause,
  getFireSummaries,
  getReactiveFires,
  getReactiveGraph,
  getUpdateCause,
  isReactiveDevtoolsActive,
} from './reactive-devtools'
export type {
  GraphDescription,
  GraphInsight,
  GraphInsightKind,
  NodeDescription,
} from './reactive-describe'
export { describeReactiveGraph, formatGraphDescription } from './reactive-describe'
// `writeLpihCache` + `startLpihPolling` ship at the `@pyreon/reactivity/lpih`
// subpath. They depend on `node:fs/promises` (Node-only) and are dev-mode
// integration utilities — separating them keeps the core main-entry bundle
// smaller AND clarifies that LPIH writes are an opt-in side-channel, not a
// core reactivity primitive. See `./lpih.ts` and `docs/src/content/docs/lpih.md`.
export type { ReactiveTraceEntry } from './reactive-trace'
export type {
  AccessorReturn,
  ComputedValue,
  MaybeAccessor,
  SignalValue,
} from './type-helpers'
export { clearReactiveTrace, getReactiveTrace } from './reactive-trace'
// `_bind` is compiler ABI (emitted by `@pyreon/compiler`), so it stays here.
// Every `_` helper that the compiler does not emit is on `@pyreon/reactivity/internal`.
export {
  _bind,
  type CleanupFrameToken,
  type Effect,
  effect,
  onCleanup,
  type ReactiveSnapshotCapture,
  renderEffect,
  setErrorHandler,
  setSnapshotCapture,
} from './effect'
export { reconcile } from './reconcile'
export {
  type RegisterResetOptions,
  registerReset,
  type ResetFn,
  type ResetOptions,
  resetScope,
  resetSignal,
} from './reset'
export type { ResetScope } from './reset-kit'
export {
  type LinkedOptions,
  type LinkedPrevious,
  type LinkedSignal,
  linked,
} from './linked'
export { createResource, type Resource } from './resource'
export {
  EffectScope,
  effectScope,
  getContextOwner,
  getCurrentScope,
  onScopeDispose,
  runWithContextOwner,
  setContextOwner,
  setCurrentScope,
} from './scope'
export {
  type ReadonlySignal,
  type Signal,
  type SignalDebugInfo,
  type SignalOptions,
  type SoleSubscriberToken,
  signal,
} from './signal'
export { type WrapSignalOptions, wrapSignal } from './wrap-signal'
export { createStore, isStore, markRaw, shallowReactive, snapshot } from './store'
export type { RunCapture } from './effect'
export {
  runUntracked,
  runUntracked as untrack,
  type SubscriberHost,
} from './tracking'
export { type WatchOptions, watch } from './watch'

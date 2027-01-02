/**
 * `@pyreon/core/compat` — plumbing for the compat layers
 * (`@pyreon/{react,preact,vue,solid,svelte}-compat`). NOT public API: it moves
 * in lockstep with those packages and carries no semver promise. See "What
 * counts as public API" on the stability page.
 *
 * `nativeCompat()` — the marker a Pyreon-style component applies to itself so
 * compat layers leave it unwrapped — is user API and stays on `@pyreon/core`.
 */
export { _isAppChild, _runBody, _setAppComponent } from './app-component'
export { WRITTEN_CHECKED } from './checked'
export { isNativeCompat, NATIVE_COMPAT_MARKER } from './compat-marker'
export { createRerender, elementRef, inElementRef } from './compat-rerender'
export { _compatRuns, type CompatRun, _devCause, _devCountStart, _devEvent, _forInstance, _hooksOfRun, _instanceOwner, _instanceScope, _takeRunHooks } from './compat-run'
export { _endParts, _lendParts, _nextParts, type Part as LastingPart, type PartsHolder, _showParts } from './compat-parts'
export { _hostVNode, blanksOff, BOOLEAN_PROP_RE, type HostVNode, isBlank, shallowEqualProps } from './compat-shared'
export { _compatProps } from './props'

/**
 * `@pyreon/server/internal` — NOT public API.
 *
 * Test-reset helpers for the server-island registry and the response-hook
 * registry middleware use to see their final response. Nothing here carries a
 * semver promise. See "What counts as public API" on the stability page.
 */
export { _logSafe } from './log-safe'
export { _canCopyResponse, _copyResponse, _grantsSharedCache, _withRequestCookies } from './request-cookies'
export { _resetServerIslands } from './server-island'
export {
  applyResponseHooks,
  claimResponseHooks,
  onResponse,
  recordResponseError,
  withResponseHooks,
} from './response-hooks'
export type { ResponseHook, ResponseOutcome } from './response-hooks'
export { _localsCarryVisitorData, _newLocals, _registerFrameworkLocal } from './locals'
export type { CacheFront, MiddlewareFront } from './cache-front'
export {
  _applyMiddlewareHeaders,
  _cacheFront,
  _callOnError,
  _createMiddlewareFront,
  _headerNames,
  _noteFrontlessRender,
  _setCacheFront,
} from './cache-front'
// A client navigation's data answer carries the store fields its loaders wrote (zero's data endpoint, #5164).
export { navigationTransfer as _navigationTransfer, trackNavigationWrites as _trackNavigationWrites } from './transfer-script'

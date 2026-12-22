/**
 * `@pyreon/server/internal` — NOT public API.
 *
 * Test-reset helpers for the server-island registry and the response-hook
 * registry middleware use to see their final response. Nothing here carries a
 * semver promise. See "What counts as public API" on the stability page.
 */
export {
  _alsoForUrl,
  _bringsOwnPageGates,
  _canonicalPathname,
  _canonicalRequest,
  _canonicalUrl,
  _forEachUrl,
  _otherSpellings,
  _pagePattern,
  _runAllMiddleware,
  _runMiddleware,
  _shownUrl,
  _underBase,
} from './canonical-path'
export { _canonicalBase } from './canonical-pathname'
export { isPromiseLike as _isPromiseLike, oncePerRequest } from './once-per-request'
export { _logSafe } from './log-safe'
export { hasRouteGate } from './route-gate'
export { _canCopyResponse, _copyResponse, _grantsSharedCache, _withRequestCookies } from './request-cookies'
export { _isRefusedAnswer, _readMiddlewareAnswer, _resetMiddlewareAnswerLog } from './middleware-answer'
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

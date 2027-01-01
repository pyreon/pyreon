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
export { isPromiseLike as _isPromiseLike } from './once-per-request'
export { _logSafe } from './log-safe'
export { stylesheetLinks as _stylesheetLinks } from './client-styles'
export { _guardedInBuild } from './guarded-in-build'
export { hasRouteGate } from './route-gate'
export { stylerPlace as _stylerPlace } from './render-page'
export { _canCopyResponse, _copyResponse } from '@pyreon/runtime-server/internal'
export { _grantsSharedCache, _withRequestCookies } from './request-cookies'
export { _isRefusedAnswer, _logNoResponse, _readMiddlewareAnswer, _resetMiddlewareAnswerLog } from './middleware-answer'
export { _resetServerIslands } from './server-island'
export {
  applyResponseHooks,
  claimResponseHooks,
  onResponse,
  recordResponseError,
  withResponseHooks,
} from './response-hooks'
export type { ResponseHook, ResponseOutcome } from './response-hooks'
export { _localsCarryVisitorData, _newLocals } from './locals'
export type { CacheFront, MiddlewareFront } from './cache-front'
export {
  _applyMiddlewareHeaders,
  _callOnError,
  _createMiddlewareFront,
  _headerNames,
} from './cache-front'
export type { ServerParts } from './server-parts'
export { _serverParts, _unhandledPart, _withServerParts } from './server-parts'
export { _renderForStore } from './stored-query'
export { processTemplate as _processTemplate } from './html'
export { withTemplateSlots as _withTemplateSlots } from './template-slots'

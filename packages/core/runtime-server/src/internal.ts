/**
 * `@pyreon/runtime-server/internal` — NOT public API.
 *
 * Test-only knobs for the server renderer. Nothing here carries a semver
 * promise. See "What counts as public API" on the stability page.
 *
 * The `_ssr*` / `_esc*` helpers that compiled SSR code imports are the
 * compiler ABI and stay on the main `@pyreon/runtime-server` entry.
 */
export { _renderToTextStream } from './stream-chunk'
export { _setStreamFlushBytes } from './stream-flush'
export { _streamHeadStyles } from './stream-styles'
export { _renderPosition, type RenderSlot } from './render-position'
export {
  _awaitRender,
  _carryHeldBody,
  _currentRequest,
  _detachedRunner,
  _holdEventStream,
  _holdResponseBody,
  _isSharedCacheHeader,
  _loadOutsideRequest,
  _markPerVisitor,
  _openHandlerScope,
  _privateCacheControl,
  _privateHeaders,
  _privateResponse,
  _releaseResponseBody,
  _renderSignal,
  _requestPerVisitor,
  _requestFallbackStatus,
  _requestReportedError,
  _requestShowedFallback,
  _onRequestCaughtError,
  type AwaitedRender,
  type HandlerScope,
  PER_VISITOR_HEADER,
  _withHandlerScope,
} from './request-scope'

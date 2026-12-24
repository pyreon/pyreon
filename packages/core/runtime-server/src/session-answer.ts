/**
 * The answer to a request that used the visitor's session, or the mark of a
 * preview: for that visitor only, so no cache keeps it, whoever built it. A
 * page, an API route, a middleware that answers itself, a redirect, an error.
 */
import { _canCopyResponse, _copyResponse } from './copy-response'
import { _isSharedCacheHeader, _requestUsedSession } from './request-scope'

/**
 * `response` with `Cache-Control: private, no-store` and `Vary: Cookie` when
 * the active request used the session. Whoever is about to give an answer a
 * default `Cache-Control` calls it first: what an answer has at that point is
 * the app's own decision (`Cache-Control`, or a CDN header) and stays as it is.
 *
 * A session that is first used once the headers left comes too late.
 *
 * @internal
 */
export function _sessionAnswer(response: Response): Response {
  if (!_requestUsedSession() || !_canCopyResponse(response) || saysItself(response.headers)) return response
  const headers = new Headers(response.headers)
  headers.set('cache-control', 'private, no-store')
  const vary = headers.get('vary')
  if (vary === null || vary.trim() === '') headers.set('vary', 'Cookie')
  else if (!vary.split(',').some((token) => /^(?:cookie|\*)$/i.test(token.trim()))) headers.set('vary', `${vary}, Cookie`)

  return _copyResponse(response, headers)
}

/** Whether `headers` say how long, or by whom, the answer may be stored. */
function saysItself(headers: Headers): boolean {
  return headers.has('cache-control') || Array.from(headers.keys()).some(_isSharedCacheHeader)
}

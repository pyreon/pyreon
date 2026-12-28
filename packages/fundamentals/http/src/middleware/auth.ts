/**
 * Authorization middleware.
 *
 * `bearer` is the trivial case. `refresh` is the one that justifies the
 * onion shape: it must SEE the 401, refresh, and RE-ISSUE the original
 * request — three steps an interceptor pair structurally cannot express,
 * because a response interceptor has no way back into the chain.
 */

import { endWithReset, inFlight } from '../in-flight'
import { isSameOrigin } from '../origin'
import type { HttpMiddleware, HttpRequest } from '../types'
import { discardBody, isReplayable } from './body'

type TokenSource = () => string | null | undefined

/**
 * The token source `bearer` used for a request, keyed by the request's
 * `Headers` object (which every middleware mutates in place, so it survives
 * a `next({ ...request })` spread). `refresh` reads it to put the NEW token
 * on the re-issued request when `bearer` sits ABOVE it in the chain — a
 * re-issue only replays what is below the refresh middleware.
 *
 * A `WeakMap` keyed by a per-request object: the entry dies with the
 * request, so there is nothing to evict (leak class C does not apply).
 */
const tokenSources = new WeakMap<Headers, TokenSource>()

/**
 * True when the request targets the client's `baseUrl` origin.
 *
 * A path that is itself an absolute URL IGNORES `baseUrl` (that is the
 * documented routing rule), so `api.get(userSuppliedUrl)` can leave the
 * API's origin — and without this check it would take the user's bearer
 * token with it. With no `baseUrl` there is no boundary to enforce.
 */
function targetsBaseOrigin(request: HttpRequest): boolean {
  return !request.baseUrl || isSameOrigin(request.url, request.baseUrl)
}

export interface BearerOptions {
  /**
   * Attach the token even when the request leaves the `baseUrl` origin
   * (a path that is an absolute URL on another host).
   *
   * Default `false`: the token stays on the API it was issued for. Set
   * `true` only when every origin you call is yours.
   */
  crossOrigin?: boolean | undefined
}

/**
 * Attach `Authorization: Bearer <token>`.
 *
 * `token` is called per request, so a signal read inside it stays current:
 * `bearer(() => session().token)`. Return a nullish value to send no header
 * (an anonymous request), rather than an empty `Bearer `.
 *
 * Goes after every middleware that changes `request.url`: the URL is compared
 * with `baseUrl` here, and a later rewrite takes the token along.
 *
 * If you call the client from inside a TRACKED scope, wrap the body in
 * `untrack` — a request is imperative and must not subscribe the
 * surrounding effect to your token signal.
 */
export function bearer(token: TokenSource, options: BearerOptions = {}): HttpMiddleware {
  const crossOrigin = options.crossOrigin ?? false
  return async function bearerMiddleware(request, next) {
    if (!crossOrigin && !targetsBaseOrigin(request)) return next()
    tokenSources.set(request.headers, token)
    const value = token()
    if (value) request.headers.set('authorization', `Bearer ${value}`)
    return next()
  }
}

export interface RefreshOptions {
  /**
   * Performs the refresh. Resolve `false` to give up (e.g. logged out).
   *
   * `signal` aborts when the user signs out (`resetScope('user')`). Pass it to
   * the request, so a token that arrives after that is not stored for the
   * next user. A refresh that ends after a sign-out sends nothing again.
   */
  refresh: (signal: AbortSignal) => Promise<boolean | void>
  /** Statuses that trigger a refresh. Default `[401]`. */
  statuses?: readonly number[] | undefined
  /** Maximum consecutive refresh attempts per request. Default 1. */
  limit?: number | undefined
}

/**
 * Refresh-and-retry on 401.
 *
 * Concurrent 401s SHARE one refresh call — the classic bug here is a
 * stampede where ten parallel requests each trigger their own refresh and
 * nine of them invalidate the token the tenth just stored. The in-flight
 * promise is cleared in `finally` so a failed refresh does not wedge every
 * later request against a permanently-rejected promise.
 *
 * Only requests of one user share it: those of one page until `resetScope()`,
 * or of one request on a server.
 */
export function refresh(options: RefreshOptions): HttpMiddleware {
  const statuses = options.statuses ?? [401]
  const limit = options.limit ?? 1
  // Keyed by the set that a reset replaces; a weak key, and cleared when it settles.
  const running = new WeakMap<ReturnType<typeof inFlight>, Promise<boolean | void>>()

  const runRefresh = (): Promise<boolean | void> => {
    const user = inFlight()
    const shared = running.get(user)
    if (shared) return shared
    const flight = new AbortController()
    const settled = endWithReset((reason) => flight.abort(reason))
    const started = (async () => {
      try {
        return await options.refresh(flight.signal)
      } finally {
        settled()
        running.delete(user)
      }
    })()
    running.set(user, started)
    return started
  }

  return async function refreshMiddleware(request, next) {
    let attempts = 0
    let response = await next()
    // A one-shot (stream) body was consumed by the first send; re-issuing
    // would turn the 401 into an unrelated "body already used" TypeError.
    if (!isReplayable(request)) return response

    while (statuses.includes(response.status) && attempts < limit) {
      attempts += 1
      const ok = await runRefresh()
      if (ok === false) return response
      if (request.signal?.aborted) return response
      // `bearer` ABOVE this middleware ran once, with the OLD token, and a
      // re-issue only replays what is below us — so re-read its source.
      // (Below us it re-runs on its own and this is a harmless repeat.)
      const source = tokenSources.get(request.headers)
      if (source) {
        const value = source()
        if (value) request.headers.set('authorization', `Bearer ${value}`)
        else request.headers.delete('authorization')
      }
      // The 401 is being replaced — release its connection.
      await discardBody(response)
      response = await next()
    }

    return response
  }
}

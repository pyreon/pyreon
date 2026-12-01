/**
 * In-flight request de-duplication — OPT-IN.
 *
 * `@pyreon/query` already dedupes by query key, so this is for the
 * non-query callers (a loader and a component asking for the same resource
 * in the same tick, an autocomplete firing per keystroke).
 *
 * ## Two traps this closes
 *
 * 1. **A `Response` body is single-use.** Handing the same `Response` to
 *    two callers means the second `.json()` throws "body already read".
 *    Every consumer therefore receives `raw.clone()`.
 * 2. **Leak class C** — a module-level `Map` keyed by URL with no eviction
 *    grows without bound. The entry is deleted in a `finally`, so it is
 *    released on BOTH the success and failure paths, and the map is
 *    per-middleware-instance rather than module-level so disposing the
 *    client releases it.
 *
 * 3. **Headers and credentials are identity.** Content negotiation and tenant
 *    headers can change a response just as authorization/cookie can. The
 *    default key includes all normalized headers and the fetch credentials
 *    mode. If downstream middleware changes that identity, joiners issue their
 *    own requests. Keys stay private to this temporary map, never in logs.
 * 4. **One caller's abort is not everyone's abort.** The shared request runs
 *    on its OWN controller. Each caller races its own signal (rejecting only
 *    itself), and the shared request is cancelled only once every caller has
 *    left, with an `AbortError` as its reason.
 */

import { AbortError, abortErrorFor } from '../errors'
import type { HttpMiddleware, HttpRequest, HttpResponse } from '../types'

export interface DedupeOptions {
  /** Methods eligible for sharing. Default `['GET', 'HEAD']`. */
  methods?: readonly string[] | undefined
  /**
   * Custom key. Default: method, URL, normalized headers and credentials mode.
   * Requests carrying a body bypass default sharing: even a replayable body
   * can change the response. A custom key takes over ALL identity decisions,
   * including headers, credentials and body — equal keys share a response.
   */
  key?: ((request: HttpRequest) => string) | undefined
}

function cloneFor(response: HttpResponse, request: HttpRequest): HttpResponse {
  return { ...response, raw: response.raw.clone(), request }
}

/** Private identity only: never expose headers (which may contain secrets). */
function requestIdentity(request: HttpRequest): string {
  // WHATWG Headers iterates normalized names in sorted order, independent of
  // input casing/insertion order. JSON keeps field boundaries unambiguous.
  return JSON.stringify([
    request.method,
    request.url,
    request.credentials ?? 'same-origin',
    [...request.headers],
  ])
}

interface Shared {
  promise: Promise<HttpResponse>
  controller: AbortController
  /** Callers still waiting on the shared response (not aborted). */
  waiting: number
  /** Snapshot before downstream middleware can mutate the request. */
  identityAtEntry: string
}

/**
 * Wait for the shared response, but let THIS caller leave on its own signal.
 * The shared request is aborted when the last waiting caller leaves.
 */
function awaitShared(
  shared: Shared,
  request: HttpRequest,
  onEmpty: () => void,
): Promise<HttpResponse> {
  shared.waiting++
  const signal = request.signal
  if (!signal) {
    return shared.promise.finally(() => {
      shared.waiting--
    })
  }
  return new Promise<HttpResponse>((resolve, reject) => {
    let done = false
    const leave = (): void => {
      // Every call site (`onAbort` below, and both `shared.promise.then`
      // handlers further down) already checks `done` itself BEFORE
      // calling `leave()` — so by construction this can never see
      // `done === true` through the current call graph. Kept as a
      // structural idempotency guard (same discipline as
      // `addSubscriber` elsewhere in the framework) rather than an
      // assertion of a reachable path.
      /* v8 ignore next */
      if (done) return
      done = true
      shared.waiting--
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = (): void => {
      // `{ once: true }` means the event system invokes this listener at
      // most once, and the OTHER call site (the pre-aborted branch just
      // below) returns immediately after calling it — the two are
      // mutually exclusive, so `onAbort` itself is never re-entered.
      /* v8 ignore next */
      if (done) return
      leave()
      if (shared.waiting === 0) {
        onEmpty()
        // Nobody is waiting any more: the shared request is CANCELLED (not
        // timed out, whatever made the last caller leave), and says so.
        shared.controller.abort(new AbortError(request))
      }
      // This caller leaves with its own outcome: its request's TimeoutError
      // when its timeout fired, an AbortError when it was cancelled.
      reject(abortErrorFor(signal, request))
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    shared.promise.then(
      (response) => {
        if (done) return
        leave()
        resolve(response)
      },
      (error: unknown) => {
        if (done) return
        leave()
        reject(error)
      },
    )
  })
}

/** Build the de-duplication middleware. */
export function dedupe(options: DedupeOptions = {}): HttpMiddleware {
  const methods = options.methods ?? ['GET', 'HEAD']
  const customKey = options.key
  const keyOf = customKey ?? requestIdentity
  const inFlight = new Map<string, Shared>()
  let warnedOrder = false

  return async function dedupeMiddleware(request, next) {
    if (!methods.includes(request.method) || (customKey === undefined && request.body != null)) {
      return next()
    }

    const key = keyOf(request)
    let shared = inFlight.get(key)
    const joined = shared !== undefined

    if (!shared) {
      const controller = new AbortController()
      const entry: Shared = {
        controller,
        waiting: 0,
        identityAtEntry: requestIdentity(request),
        // The shared request runs on its OWN signal, so the leader aborting
        // does not cancel the joiners — see `awaitShared`.
        promise: next({ ...request, signal: controller.signal }),
      }
      shared = entry
      inFlight.set(key, entry)
      const release = (): void => {
        if (inFlight.get(key) === entry) inFlight.delete(key)
      }
      // Released on BOTH paths (leak class C).
      entry.promise.then(release, release)
    }

    const entry = shared
    const response = await awaitShared(entry, request, () => {
      if (inFlight.get(key) === entry) inFlight.delete(key)
    })

    if (
      joined &&
      customKey === undefined &&
      (requestIdentity(response.request) !== entry.identityAtEntry || response.request.body != null)
    ) {
      // Downstream middleware changed the effective request after keying.
      // Its result cannot safely satisfy the joiner's original identity.
      if (process.env.NODE_ENV !== 'production' && !warnedOrder) {
        warnedOrder = true
        console.warn(
          '[Pyreon] http: middleware after dedupe() changed request identity. ' +
            'Place dedupe() AFTER middleware that sets headers, credentials, URL or body ' +
            '(including bearer / forwardHeaders); this request will not be shared.',
        )
      }
      return next()
    }

    // Clone for EVERY caller — the shared response's body is single-use and
    // a joiner may still arrive while it is in flight.
    return cloneFor(response, request)
  }
}

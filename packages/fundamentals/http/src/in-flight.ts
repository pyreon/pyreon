/**
 * What is on its way right now, so that `resetScope()` (`@pyreon/reactivity`)
 * can end it when the user signs out: an answer for that user must not arrive
 * on the next user's page.
 *
 * This package depends on nothing, so the two meet at a key: one set per page,
 * and one per request on a server. `resetScope()` takes the set away and aborts
 * what was in it; the next request starts a new one. An entry is removed when
 * its request settles, so the set is as big as the traffic.
 */

/** Something a reset can end. */
interface InFlight {
  abort(reason: unknown): void
}

const KEY = Symbol.for('pyreon/in-flight')

/** The set of this page, or of the server request that runs now. A reset replaces it, so it also tells two users apart. */
export function inFlight(): Set<InFlight> {
  const g = globalThis as {
    [KEY]?: Set<InFlight>
    __PYREON_REQUEST_REGISTRY__?: unknown
  }
  const resolve = g.__PYREON_REQUEST_REGISTRY__
  const request =
    typeof resolve === 'function'
      ? (resolve as (name: string) => Map<symbol, Set<InFlight>> | undefined)('reset')
      : undefined
  if (request === undefined) return (g[KEY] ??= new Set())
  let own = request.get(KEY)
  if (own === undefined) request.set(KEY, (own = new Set()))

  return own
}

/**
 * Let a reset end something. Call what it returns when that has settled on its own.
 *
 * Does nothing in a build that knows of no users (zero's `users`). The set
 * itself stays there: on a server it also keeps two requests apart (`refresh()`).
 */
export function endWithReset(abort: InFlight['abort']): () => void {
  if ((globalThis as { __PYREON_USERS__?: boolean }).__PYREON_USERS__ === false) return () => {}
  const flights = inFlight()
  const flight = { abort }
  flights.add(flight)

  return () => {
    flights.delete(flight)
  }
}

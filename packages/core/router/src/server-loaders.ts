import { _lifeOf } from './life'
import { loaderContext, withRequest } from './loader-context'
import { mayStorePrefetched, setLoaderData, warnJsxLoaderData } from './loader-data-store'
import { markLoaderError } from './loader-error'
import { isNotFoundError } from './not-found'
import { getRedirectInfo } from './redirect'
import type { RouteRecord, Router, RouterInstance } from './types'
import { _pendingSearches } from './types'

// Server-side loader passes. They are free functions, not router methods, so a
// client bundle that never calls them carries none of their code (a method on
// the router object is retained whether or not anything calls it).

/**
 * Resolve `path` for a server render: run the initial navigation's guards,
 * load the matched lazy route components into the router's cache
 * (`router.preloadComponents`), then run the matched routes' loaders
 * (`serverLoader` when the record has one, else `loader`) with `request`.
 * After it resolves, a `RouterView` rendered against this router for `path`
 * produces final HTML synchronously: no loading fallbacks, no
 * `useLoaderData()` returning `undefined`.
 *
 * - A loader's `redirect()` rejects with that redirect (hosts turn it into an
 *   HTTP 30x); a guard redirect on the initial route does the same.
 * - A loader's `notFound()` does not reject: the router enters the not-found
 *   state for `path`, so the render produces the not-found chain (status 404).
 * - A route the initial guards cancel runs no loaders.
 *
 * Create the router with the same URL (`createRouter({ routes, url: path })`):
 * its guards are the ones that approve `path`. A `path` that is not the URL the
 * router is at throws, and nothing of it runs or loads.
 */
export async function preloadRoute(router: Router, path: string, request?: Request): Promise<void> {
  const r = router as unknown as RouterInstance
  assertOwnUrl(r, path, 'preloadRoute', 'To warm another route, load its code only: router.preloadComponents(path).')
  // A route the guards did not approve runs no loader. A guard's `notFound()`
  // rejects here with it (hosts answer a bare 404), like any guard throw,
  // unless the router's `guardNotFound` option renders the not-found page
  // above it (#5114): `path` is then that page, and its loaders run. In a
  // browser a guard may also have navigated on, which ran its own loaders.
  const alive = _lifeOf(r)
  if (!(await r.preloadComponents(path)) || !alive() || !r._loadersApproved(path)) return
  await runChainLoaders(r, path, request)
}

/** A router runs the guards of the URL it is at, so only that URL's loaders may run. */
function assertOwnUrl(r: RouterInstance, path: string, fn: string, instead = ''): void {
  if (r._isOwnUrl(path)) return
  throw new Error(
    `[Pyreon Router] ${fn}(router, "${path}") was given a router created at a different URL, so that path's guards would not run before its loaders. Create the router at the path whose data it serves: createRouter({ routes, url: path }). ${instead}`.trimEnd(),
  )
}

/** Run the loaders of the page at `path` for a server render (see {@link preloadRoute}). */
async function runChainLoaders(r: RouterInstance, path: string, request: Request | undefined): Promise<void> {
  const resolved = r._resolve(path)
  const alive = _lifeOf(r)
  // A LOCAL AbortController: this pass must not clobber
  // `router._abortController`, which belongs to the active navigation.
  const ac = new AbortController()
  let notFoundThrown = false
  await Promise.all(
    resolved.matched
      // `serverLoader` runs here exactly like `loader`: this pass only executes
      // on the server (SSR handler, SSG build, OG images), where the function
      // import exists.
      .filter((rec) => rec.loader || typeof rec.serverLoader === 'function')
      .map(async (rec) => {
        // `Promise.resolve().then(...)` turns a SYNCHRONOUS throw (`redirect()`
        // or `notFound()` from a sync loader, a plain `throw`) into a rejection
        // the surrounding Promise.all surfaces, instead of an uncaught throw in
        // the dev SSR pipeline.
        const run = rec.serverLoader ?? rec.loader
        let data: unknown
        try {
          data = await Promise.resolve().then(() =>
            run!(withRequest(loaderContext(rec, resolved, ac.signal), request)),
          )
        } catch (err) {
          // `notFound()` is not a render failure: the page renders the
          // not-found chain. Anything else, `redirect()` included, rejects. In
          // development the error is tagged with the route whose loader threw,
          // so a dev host (zero's error overlay) can say "loader" rather than
          // "render" and name the route.
          if (!isNotFoundError(err)) {
            if (process.env.NODE_ENV !== 'production') markLoaderError(err, rec.path)
            throw err
          }
          // It has answered, with nothing: a layout of its own shows around the not-found page.
          notFoundThrown = true
        }
        if (alive() && mayStorePrefetched(r, rec, resolved)) setLoaderData(r, rec, resolved, data)
      }),
  )
  // The not-found chain needs no extra component loading: its layouts are a
  // prefix of this chain (loaded above) and its leaf is the eager
  // `notFoundComponent`.
  // In a browser the visitor may have moved on while the loaders ran: the
  // not-found state belongs to the page on screen (#5261).
  if (!alive() || !r._loadersApproved(path)) return
  if (notFoundThrown) {
    r._loaderNotFound.set(resolved.path)
  } else if (r._loaderNotFound.peek() === resolved.path && !resolved.isNotFound) {
    r._loaderNotFound.set(null)
  }
}

/** Options of {@link runServerLoaders}. */
export interface RunServerLoadersOptions {
  /**
   * The path the client navigates FROM (the data endpoint's `from`
   * parameter). When it resolves to a route, the guards see it as `from`;
   * otherwise they see the START route. It is client-supplied: a caller can
   * send any route, so it may only shape navigation UX (a wizard step guard),
   * never an access decision. It never changes which loaders run.
   */
  from?: string | undefined
}

/** Routes whose data-request denial was already reported in development (one warning per route). */
const _warnedDataDenial = new WeakSet<RouteRecord>()

/** What {@link runServerLoaders} answers for the single-fetch data endpoint. */
export type ServerLoadersResult =
  /**
   * `at`: a guard or route middleware threw `notFound()` and the router's
   * `guardNotFound` option renders the not-found page above it (#5114). The
   * data is that page's chain's (looked up for `at`), and the endpoint
   * answers it with status 404 so that only a browser that resolved the same
   * page uses it.
   */
  | { kind: 'data'; data: Record<number, unknown>; at?: string | undefined }
  | { kind: 'redirect'; to: string; status: number }
  | { kind: 'notFound' }
  /**
   * The target's guards or route middleware did not approve it; no loader
   * ran. `status` 403: a guard cancelled (`false`). `status` 404: a guard or
   * route middleware threw `notFound()` and the router has no not-found page
   * for it (the endpoint answers a bare 404).
   */
  | { kind: 'denied'; status: 403 | 404 }
  /**
   * A guard or route middleware THREW (not `notFound()`, not `redirect()`);
   * no loader ran. Distinct from a loader failure, which rejects.
   */
  | { kind: 'guardError'; error: unknown }
  /**
   * The route's preparation failed before any guard ran: a lazy
   * `search` chunk did not load (#5085). No guard and no loader ran.
   */
  | { kind: 'prepareError'; error: unknown }

/**
 * The single-fetch data endpoint's worker: run ONLY the matched chain's
 * `serverLoader` records for `path` (never isomorphic `loader`s, which run in
 * the browser; running them here would fire their side effects twice). The
 * result is keyed by matched-chain INDEX, not `record.path`: a layout and its
 * index page share a path. The client resolves the same path to the same
 * chain, so the indices map back exactly.
 *
 * The target's initial navigation (its preparation — the route's lazy
 * `search` — then route `redirect`, the global guards, and the middleware and
 * `beforeEnter` of each record) runs FIRST, exactly as for a server render: create the
 * router with `url: path`. A preparation that fails (the schema's chunk
 * did not load) answers `{ kind: 'prepareError', error }`. A cancel answers
 * `{ kind: 'denied', status: 403 }`, a guard redirect answers the redirect, a
 * guard's `notFound()` answers `{ kind: 'denied', status: 404 }`, and a
 * guard or middleware that throws anything else answers
 * `{ kind: 'guardError', error }`; in all five no server loader runs. With
 * the router's `guardNotFound` option a guard's `notFound()` that has a
 * not-found page above the denier (#5114) answers that page's data instead,
 * with `at` (its guards approved it). The endpoint is
 * reachable directly, so a route's data must be gated by the same guards as
 * its page.
 *
 * The router must be created at `path`: a router created at another URL
 * throws (its initial navigation is not `path`'s, so `path`'s guards would
 * not run). `options.from` is the route the client navigates from (see
 * {@link RunServerLoadersOptions}). A guard's `notFound()` answers
 * `{ kind: 'denied', status: 404 }` and a guard that throws anything else
 * `{ kind: 'guardError', error }`; a server loader's `notFound()` answers
 * `{ kind: 'notFound' }` and a server loader that throws rejects.
 *
 * Returns the data, a redirect descriptor when a guard redirected or a server
 * loader threw `redirect()`, `{ kind: 'notFound' }` when one threw
 * `notFound()`, `{ kind: 'denied', status }`, `{ kind: 'guardError' }` or
 * `{ kind: 'prepareError' }`. Server-only: `serverLoader` functions
 * exist only in the SSR module graph.
 */
export async function runServerLoaders(
  router: Router,
  path: string,
  request?: Request,
  options: RunServerLoadersOptions = {},
): Promise<ServerLoadersResult> {
  const r = router as unknown as RouterInstance
  assertOwnUrl(r, path, 'runServerLoaders')
  // The guards' step, called synchronously after `createRouter` so `from`
  // reaches the guards. The initial pipeline first PREPARES the route (loads
  // its lazy `search`), then runs middleware and guards, so the guards see the
  // checked search. Its outcome is decided HERE, where it was caught: a throw
  // from the preparation, a guard or route middleware is never confused with a
  // loader's.
  let approved: boolean
  try {
    approved = (await r._approveInitial(path, options.from)) && r._loadersApproved(path)
  } catch (err) {
    const info = getRedirectInfo(err)
    if (info) return { kind: 'redirect', to: info.url, status: info.status }
    if (isNotFoundError(err)) return { kind: 'denied', status: 404 }
    // The preparation runs before any guard; when it failed, the route's lazy
    // `search` is still unloaded (a failed load is dropped).
    if (_pendingSearches(r._resolve(path).matched).length > 0) return { kind: 'prepareError', error: err }

    return { kind: 'guardError', error: err }
  }
  // Resolved after the preparation: the checked search.
  const resolved = r._resolve(path)
  const ac = new AbortController()
  const data: Record<number, unknown> = {}
  let notFoundThrown = false
  if (!approved) {
    if (process.env.NODE_ENV !== 'production') await warnDataDenial(r, resolved.matched.at(-1), path)

    return { kind: 'denied', status: 403 }
  }
  try {
    await Promise.all(
      resolved.matched.map(async (rec, i) => {
        if (typeof rec.serverLoader !== 'function') return
        // Same sync-throw-to-rejection wrap as preloadRoute.
        try {
          data[i] = await Promise.resolve().then(() =>
            rec.serverLoader!(withRequest(loaderContext(rec, resolved, ac.signal), request)),
          )
          if (process.env.NODE_ENV !== 'production') warnJsxLoaderData(rec.path, data[i])
        } catch (err) {
          if (!isNotFoundError(err)) throw err
          notFoundThrown = true
        }
      }),
    )
  } catch (err) {
    const info = getRedirectInfo(err)
    if (info) return { kind: 'redirect', to: info.url, status: info.status }
    throw err
  }
  if (notFoundThrown) return { kind: 'notFound' }

  return r._guardNotFound ? { kind: 'data', data, at: r._guardNotFound.at } : { kind: 'data', data }
}

/**
 * Dev: a guard cancelled a data request. The usual cause is a guard
 * that denies on the server (`!isServer && …`), which makes the route's
 * server loader unreachable by client navigation. Once per route.
 */
async function warnDataDenial(r: RouterInstance, leaf: RouteRecord | undefined, path: string): Promise<void> {
  if (leaf === undefined || _warnedDataDenial.has(leaf)) return
  _warnedDataDenial.add(leaf)
  const outcome = await r._startInitialNavigation()
  const by = outcome.kind === 'cancel' && outcome.by ? outcome.by : 'A navigation guard'
  if (process.env.NODE_ENV !== 'production') {
    // A constant format string: `path` comes from the request (a `%c`, `%o`
    // or a newline in it must not shape the log line).
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon Router] %s cancelled "%s" on a data request (/_pyreon/data): the server answered 403 and the route\'s server loader did not run. A guard runs on the server for data requests too, so a guard that cannot decide there must PASS on the server (`isServer || …`) and leave the access check to the server loader or route middleware, which receive the request. See https://pyreon.dev/docs/router#the-initial-navigation',
      by,
      // C0, DEL, C1 and the Unicode line/paragraph separators. The router has
      // its own copy of @pyreon/server's `_logSafe`: it cannot depend on it.
      // oxlint-disable-next-line no-control-regex -- control characters are what the strip removes
      path.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '?'),
    )
  }
}

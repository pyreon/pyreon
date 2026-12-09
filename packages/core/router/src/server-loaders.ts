import { setLoaderData } from './loader-data-store'
import { markLoaderError } from './loader-error'
import { isNotFoundError } from './not-found'
import { getRedirectInfo } from './redirect'
import type { ResolvedRoute, RouteRecord, Router, RouterInstance } from './types'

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
 * The router's `currentRoute` is not changed: create the router with the same
 * `url` (`createRouter({ routes, url: path })`).
 */
export async function preloadRoute(router: Router, path: string, request?: Request): Promise<void> {
  const r = router as unknown as RouterInstance
  if (!(await r.preloadComponents(path))) {
    // A guard's `notFound()`: the URL renders what an unmatched URL renders,
    // so the loaders of THAT chain (the app's top-level layouts) run, as they
    // do for an unmatched URL. A cancelled route runs none.
    const current = r.currentRoute()
    if (r._unmatchedPath.peek() === current.path) await runChainLoaders(r, current, request)
    return
  }
  await runChainLoaders(r, r._resolve(path), request)
}

/** Run `resolved.matched`'s loaders for a server render (see {@link preloadRoute}). */
async function runChainLoaders(r: RouterInstance, resolved: ResolvedRoute, request: Request | undefined): Promise<void> {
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
            run!({
              params: resolved.params,
              query: resolved.query,
              signal: ac.signal,
              ...(request ? { request } : {}),
            }),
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
          notFoundThrown = true
          return
        }
        setLoaderData(r, rec, resolved, data)
      }),
  )
  // The not-found chain needs no extra component loading: its layouts are a
  // prefix of this chain (loaded above) and its leaf is the eager
  // `notFoundComponent`.
  if (notFoundThrown) {
    r._loaderNotFound.set(resolved.path)
  } else if (r._loaderNotFound.peek() === resolved.path) {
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

/**
 * Registry key marking an error a GUARD or route middleware threw (not a
 * loader), so a data endpoint can name the failed step. Read it with
 * `(err as Record<symbol, unknown>)[Symbol.for('pyreon.router.guardFailure')] === true`.
 */
const GUARD_FAILURE: unique symbol = Symbol.for('pyreon.router.guardFailure') as never

/** `_approveInitial`, with a rejection that is not a redirect marked as a guard failure. */
async function approveOrMark(r: RouterInstance, path: string, from: string | undefined): Promise<boolean> {
  try {
    return await r._approveInitial(path, from)
  } catch (err) {
    if (typeof err === 'object' && err !== null && getRedirectInfo(err) === null && Object.isExtensible(err)) {
      Object.defineProperty(err, GUARD_FAILURE, { value: true, configurable: true })
    }
    throw err
  }
}

/** Routes whose data-request denial was already reported in development (one warning per route). */
const _warnedDataDenial = new WeakSet<RouteRecord>()

/** What {@link runServerLoaders} answers for the single-fetch data endpoint. */
export type ServerLoadersResult =
  | { kind: 'data'; data: Record<number, unknown> }
  | { kind: 'redirect'; to: string; status: number }
  | { kind: 'notFound' }
  /** The target's guards or route middleware cancelled the navigation: no loader ran. */
  | { kind: 'denied' }
  /**
   * A guard or route middleware threw `notFound()`: the client answers the
   * URL as an unmatched one (its own navigation to the app's top-level
   * not-found, with that chain's loaders). No loader of the target ran.
   */
  | { kind: 'unmatched' }

/**
 * The single-fetch data endpoint's worker: run ONLY the matched chain's
 * `serverLoader` records for `path` (never isomorphic `loader`s, which run in
 * the browser; running them here would fire their side effects twice). The
 * result is keyed by matched-chain INDEX, not `record.path`: a layout and its
 * index page share a path. The client resolves the same path to the same
 * chain, so the indices map back exactly.
 *
 * The target's initial navigation (route `redirect`, route middleware,
 * `beforeEnter`, global guards) runs FIRST, exactly as for a server render:
 * create the router with `url: path`. A cancel answers `{ kind: 'denied' }`, a
 * guard redirect answers the redirect, and a throwing guard or middleware
 * rejects with its error; in all three no server loader runs. The endpoint is
 * reachable directly, so a route's data must be gated by the same guards as
 * its page.
 *
 * The router must be created at `path`: a router created at another URL
 * throws (its initial navigation is not `path`'s, so `path`'s guards would
 * not run). `options.from` is the route the client navigates from (see
 * {@link RunServerLoadersOptions}). A guard's `notFound()` answers
 * `{ kind: 'unmatched' }` (the URL is treated as one no route matches); a
 * server loader's answers `{ kind: 'notFound' }`.
 *
 * Returns the data, a redirect descriptor when a guard redirected or a server
 * loader threw `redirect()`, `{ kind: 'notFound' }` when one threw
 * `notFound()`, or `{ kind: 'denied' }`. Server-only: `serverLoader` functions
 * exist only in the SSR module graph.
 */
export async function runServerLoaders(
  router: Router,
  path: string,
  request?: Request,
  options: RunServerLoadersOptions = {},
): Promise<ServerLoadersResult> {
  const r = router as unknown as RouterInstance
  if (!r._isInitialPath(path)) {
    throw new Error(
      `[Pyreon Router] runServerLoaders(router, "${path}") was given a router created at a different URL, so that path's guards would not run before its server loaders. Create the router at the path whose data it serves: createRouter({ routes, url: path }).`,
    )
  }
  const resolved = r._resolve(path)
  const ac = new AbortController()
  const loaderCtx = {
    params: resolved.params,
    query: resolved.query,
    signal: ac.signal,
    ...(request ? { request } : {}),
  }
  const data: Record<number, unknown> = {}
  let notFoundThrown = false
  try {
    if (!(await approveOrMark(r, path, options.from))) {
      // A guard's `notFound()`: the URL is answered as unmatched.
      if (r._unmatchedPath.peek() === resolved.path) return { kind: 'unmatched' }
      if (process.env.NODE_ENV !== 'production') await warnDataDenial(r, resolved.matched.at(-1), path)

      return { kind: 'denied' }
    }
    await Promise.all(
      resolved.matched.map(async (rec, i) => {
        if (typeof rec.serverLoader !== 'function') return
        // Same sync-throw-to-rejection wrap as preloadRoute.
        try {
          data[i] = await Promise.resolve().then(() => rec.serverLoader!(loaderCtx))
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

  return { kind: 'data', data }
}

/**
 * Dev: a guard returned `false` on a data request. The usual cause is a guard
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
      '[Pyreon Router] %s returned false for "%s" on a data request (/_pyreon/data): the server answered 403 and the route\'s server loader did not run. A guard runs on the server for data requests too, so a guard that cannot decide there must PASS on the server (`isServer || …`) and leave the access check to the server loader or route middleware, which receive the request. See https://pyreon.dev/docs/router#the-initial-navigation',
      by,
      // C0, DEL, C1 and the Unicode line/paragraph separators. The router has
      // its own copy of @pyreon/server's `_logSafe`: it cannot depend on it.
      // oxlint-disable-next-line no-control-regex -- control characters are what the strip removes
      path.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '?'),
    )
  }
}

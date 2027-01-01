/**
 * The browser side of a guard's `notFound()` page (#5114), loaded on the
 * first denial that happens in the browser. Hydrating a page the server
 * already rendered needs none of it (the loader-data blob names the page), so
 * a browser bundle carries only this wrapper until a guard denies there.
 */
import { isNotFoundError } from './not-found'
import { loadWithRetry } from './stale-chunk'
import type { GuardNotFoundPages } from './types'

/** What `load` resolves to: the `@pyreon/router/guard-not-found` module. */
export interface GuardNotFoundModule {
  guardNotFoundPages: () => GuardNotFoundPages
}

/**
 * The router's `guardNotFound` option for a browser router, with the page
 * selection loaded on first use: pass
 * `() => import('@pyreon/router/guard-not-found')`. The chunk loads with the
 * retries of a route chunk; one that still cannot load fails the navigation
 * as a route chunk does: a stale deploy loads the target as a document, any
 * other failure is reported (`onError`) and the navigation is cancelled. The
 * next denial tries the load again. A newer navigation that starts while the
 * chunk loads wins (the router checks it when the page comes back). On the
 * first load the refusal does not wait for the chunk: the page the server sent
 * leaves the screen at once, and without the chunk nothing replaces it (the
 * failure is reported). A throw that can have no page (anything but
 * `notFound()`, or a `beforeLeave`) is the answer at once, and nothing loads.
 *
 * @example
 * const router = createRouter({
 *   routes,
 *   guardNotFound: lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found')),
 * })
 */
export function lazyGuardNotFoundPages(load: () => Promise<GuardNotFoundModule>): GuardNotFoundPages {
  let pages: Promise<GuardNotFoundPages> | undefined

  return async (host, to, from, refusal) => {
    if (refusal.pos === undefined || (refusal.action === 'threw' && !isNotFoundError(refusal.error))) return refusal
    pages ??= loadWithRetry(load).then((m) => m.guardNotFoundPages())
    let run: GuardNotFoundPages
    try {
      run = await pages
    } catch (err) {
      pages = undefined
      return { action: 'threw', error: err }
    }

    return run(host, to, from, refusal)
  }
}

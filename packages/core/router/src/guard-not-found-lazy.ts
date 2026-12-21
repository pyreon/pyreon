/**
 * The browser side of a guard's `notFound()` page (#5114), loaded on the
 * first denial that happens in the browser. Hydrating a page the server
 * already rendered needs none of it (the loader-data blob names the page), so
 * a browser bundle carries only this wrapper until a guard denies there.
 */
import type { GuardNotFoundPages } from './types'

/** What `load` resolves to: the `@pyreon/router/guard-not-found` module. */
export interface GuardNotFoundModule {
  guardNotFoundPages: () => GuardNotFoundPages
}

/**
 * The router's `guardNotFound` option for a browser router, with the page
 * selection loaded on first use: pass
 * `() => import('@pyreon/router/guard-not-found')`. A chunk that cannot load
 * (a stale deploy, offline) answers the denial as a router without the
 * option does: the navigation is cancelled, with a warning in development,
 * and the next denial tries again. A newer navigation that starts while the
 * chunk loads wins (the router checks it when the page comes back).
 *
 * @example
 * const router = createRouter({
 *   routes,
 *   guardNotFound: lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found')),
 * })
 */
export function lazyGuardNotFoundPages(load: () => Promise<GuardNotFoundModule>): GuardNotFoundPages {
  let pages: Promise<GuardNotFoundPages | undefined> | undefined

  return async (host, to, from, error, pos) => {
    pages ??= load().then(
      (m) => m.guardNotFoundPages(),
      (err: unknown) => {
        pages = undefined
        if (process.env.NODE_ENV !== 'production') {
          console.warn(`[Pyreon] The not-found page for "${to.path}" could not load, so the navigation was cancelled. Reload the page to get the current deploy.`, err)
        }

        return undefined
      },
    )
    const run = await pages

    return run === undefined ? { action: 'threw', error } : run(host, to, from, error, pos)
  }
}

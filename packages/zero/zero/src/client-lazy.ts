/**
 * `startClientLazy` — the client entry for an app with islands-only routes
 * (#4371). Same dispatch as `startClient`, with the app behind a dynamic
 * import: an islands-only page downloads the entry and its islands, never
 * the router, the routes module or the route's code.
 *
 * Its own subpath (`@pyreon/zero/client-lazy`), never re-exported from
 * `@pyreon/zero/client`: an entry that imported it from there would pull
 * `startClient`'s static imports (the router, the app) into the entry chunk,
 * and keeping them out is the whole point.
 */
import type { ComponentFn } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { StartClientOptions } from './client'
import { type IslandsOnlyOptions, isIslandsOnlyPage, startIslandsOnlyPage } from './client-marker'
import { leaveOnSignOut } from './leave-on-sign-out'

export type { IslandRootLoader, IslandsOnlyOptions, IslandsRegistry } from './client-marker'

declare const __ZERO_APP_PAGES__: boolean | undefined
/** `false` in an app that signs nobody out (client-flags-plugin.ts). */
declare const __ZERO_USERS__: boolean | undefined

export interface StartClientLazyOptions extends IslandsOnlyOptions {
  /**
   * Loads the route definitions, called only on a page that starts the app:
   * `routes: () => import('virtual:zero/routes')`.
   */
  routes: () => Promise<{ routes: RouteRecord[] }>
  /** Root layout component. */
  layout?: ComponentFn
  /** Trailing-slash policy for the client router (see `startClient`). */
  trailingSlash?: StartClientOptions['trailingSlash']
  /** Navigation error hook (see `startClient`). Default: every failure logged with `console.error`, in every environment. */
  onError?: StartClientOptions['onError']
}

/**
 * Start the client. On an islands-only page (the server marked it), hydrate
 * its islands and nothing else; on any other page, load the routes and the
 * app, then hydrate or mount exactly as `startClient` does.
 *
 * Returns a cleanup. On an app page the app starts once its code has loaded;
 * a cleanup called before that cancels the start.
 *
 * @example
 * // src/entry-client.ts
 * import { startClientLazy } from '@pyreon/zero/client-lazy'
 * import * as islands from 'virtual:pyreon/islands-registry'
 *
 * startClientLazy({ routes: () => import('virtual:zero/routes'), islands })
 */
export function startClientLazy(options: StartClientLazyOptions): () => void {
  // Not `isServer` from `@pyreon/core`: importing it put the reactivity
  // environment module in the entry's static graph, and with it a static
  // import of the islands runtime chunk on every page (client-marker.ts
  // avoids it for the same reason).
  // pyreon-lint-disable-next-line pyreon/prefer-isserver -- importing isServer costs every page the runtime chunk (see above)
  if (typeof document === 'undefined') {
    throw new Error('[Pyreon] startClientLazy() can only be called in the browser.')
  }
  // `__ZERO_APP_PAGES__` is `false` when every page is islands-only
  // (client-flags-plugin.ts): the app path below then compiles out, and the
  // router with it. Undefined outside a zero build: keep the app path.
  // The constant check first, on its own: folded to `if (true) return`, the
  // minifier drops everything below it.
  if (typeof __ZERO_APP_PAGES__ !== 'undefined' && !__ZERO_APP_PAGES__) return startIslandsOnlyPage(options)
  if (isIslandsOnlyPage()) return startIslandsOnlyPage(options)

  let disposed = false
  let stop: (() => void) | null = null
  const loaded = Promise.all([import('./client'), options.routes()])
  loaded.then(
    ([client, mod]) => {
      if (disposed) return
      stop = client.startClient({
        routes: mod.routes,
        ...(options.layout ? { layout: options.layout } : {}),
        ...(options.islands ? { islands: options.islands } : {}),
        ...(options.islandRoot ? { islandRoot: options.islandRoot } : {}),
        ...(options.trailingSlash ? { trailingSlash: options.trailingSlash } : {}),
        ...(options.onError ? { onError: options.onError } : {}),
      })
    },
    (err: unknown) => {
      // oxlint-disable-next-line no-console
      console.error('[Pyreon] Could not load the app for this page:', err)
    },
  )
  // The app follows a sign-out in another tab, and the server's HTML shows the user also without it. Both names are
  // read, because an app can prevent the error (`vite:preloadError`), and then a module that did not load is `undefined`.
  if (typeof __ZERO_USERS__ === 'undefined' || __ZERO_USERS__) {
    loaded.then(([client, mod]) => [client.startClient, mod.routes]).catch(leaveOnSignOut)
  }

  return () => {
    disposed = true
    stop?.()
  }
}

/**
 * The part of the islands-only dispatch (#4371) that runs before anything is
 * loaded: is this page islands-only, and can its islands hydrate. Imported
 * statically by both client entries, so it imports nothing (`signed-out-mark`
 * and `leave-on-sign-out` import nothing either). Not even
 * `isServer`: with it, the bundler moved @pyreon/core's environment module
 * into a chunk of its own that every page then requested (measured on the
 * `fixture-islands-only` build, caught by `e2e/zero-islands-only.spec.ts`).
 */
import type { ComponentFn } from '@pyreon/core'
import type { AutoIslandRegistry } from '@pyreon/server/client'
import { leaveOnSignOut } from './leave-on-sign-out'
import { isSignedOut } from './signed-out-mark'

/**
 * The module `@pyreon/vite-plugin` generates as `virtual:pyreon/islands-registry`:
 * `@pyreon/server`'s `AutoIslandRegistry`, which `hydrateIslandsAuto` reads.
 * A type-only import, so this module still imports nothing at runtime.
 */
export type IslandsRegistry = AutoIslandRegistry

/**
 * Loads the component that wraps every standalone island: the providers an
 * island needs when no app is around it (a theme, a UI system's root scope).
 * It must render only its children.
 */
export type IslandRootLoader = () => Promise<{ default: ComponentFn } | ComponentFn>

/** Options both client entries take for islands-only pages. */
export interface IslandsOnlyOptions {
  /**
   * The islands registry, for pages that declare `export const hydrate =
   * 'islands'`: `import * as islands from 'virtual:pyreon/islands-registry'`.
   * Without it an islands-only page hydrates nothing (and says so).
   */
  islands?: IslandsRegistry | undefined
  /**
   * Wraps every island on an islands-only page, loaded with the first island
   * that hydrates: `islandRoot: () => import('./IslandRoot')`. Render only
   * the children, inside your providers, so the island still adopts its
   * server HTML.
   */
  islandRoot?: IslandRootLoader | undefined
}

/**
 * Mirrors `ISLANDS_ONLY_MARKER` in `@pyreon/server` (render-page.ts), which
 * the server writes into the page. Not imported from there: `@pyreon/server`'s
 * main entry is server-only. `client-marker.test.ts` keeps the two in step.
 */
export const ISLANDS_ONLY_SELECTOR = 'meta[name="pyreon-hydrate"][content="islands"]'

/**
 * The dev server's custom HMR event for "a module the server rendered with
 * changed" (`ISLANDS_ONLY_SSR_UPDATE_EVENT` in vite-plugin.ts).
 */
export const SSR_UPDATE_EVENT = 'pyreon:ssr-update'

/** The part of Vite's `import.meta.hot` this module uses. */
interface HotContext {
  on(event: string, cb: (data: unknown) => void): void
}

/**
 * Dev only: an islands-only page is server HTML, and the browser never loads
 * the route's code, so there is nothing to hot-swap when the route, its layout
 * or a component it renders changes. Reload to get the new server HTML.
 * `import.meta.hot` is undefined in a production build, so this compiles out.
 */
function watchServerModules(): void {
  // Through `unknown`: this source is typechecked under whatever `ImportMeta`
  // the consuming program declares (Vite's, Bun's, or none), and Bun's `hot`
  // does not overlap this shape. The cast erases to `import.meta.hot`, which is
  // the exact text Vite replaces.
  const hot = (import.meta as unknown as { hot?: HotContext }).hot
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- an HMR callback: only the dev server's browser client ever calls it
  if (hot) hot.on(SSR_UPDATE_EVENT, () => location.reload())
}

declare const __ZERO_SERVER_ISLANDS__: boolean | undefined
/** `false` in an app without `@pyreon/zero/session` (client-flags-plugin.ts). */
declare const __ZERO_SESSION__: boolean | undefined
/** `false` in an app that signs nobody out (client-flags-plugin.ts). */
declare const __ZERO_USERS__: boolean | undefined

/** True when the server marked this page islands-only. */
export function isIslandsOnlyPage(): boolean {
  // pyreon-lint-disable-next-line pyreon/prefer-isserver -- importing isServer costs every page a request (see the module comment)
  if (typeof document === 'undefined') return false
  return document.querySelector(ISLANDS_ONLY_SELECTOR) !== null
}

/**
 * Start an islands-only page: hydrate its islands, start nothing else. A page
 * with no islands loads nothing at all, unless the app has users. Returns the cleanup.
 */
export function startIslandsOnlyPage(options: IslandsOnlyOptions): () => void {
  // This page's HTML shows the user too, and a sign-out in another tab ends it.
  if (typeof __ZERO_USERS__ === 'undefined' || __ZERO_USERS__) {
    import('./follow-sign-outs')
      .then((m) => m.followSignOuts())
      .catch((err: unknown) => {
        loadFailed(err)
        leaveOnSignOut()
      })
  }
  // The answer that led here ended the session: what that user left in the
  // browser goes before an island can read it. Loaded on such a page only, and
  // no island starts without it.
  if ((typeof __ZERO_SESSION__ === 'undefined' || __ZERO_SESSION__) && isSignedOut()) {
    let stop: (() => void) | undefined
    let disposed = false
    import('./signed-out').then((m) => {
      if (!disposed) stop = m.startSignedOut(() => startIslandsPage(options))
    }, loadFailed)

    return () => {
      disposed = true
      stop?.()
    }
  }

  return startIslandsPage(options)
}

function startIslandsPage(options: IslandsOnlyOptions): () => void {
  // pyreon-lint-disable-next-line pyreon/prefer-isserver -- importing isServer costs every page a request (see the module comment)
  if (typeof document === 'undefined') return () => {}
  watchServerModules()
  const islands = options.islands
  // An island this client can hydrate. Without a registry none can (a wiring
  // mistake every islands-only page shows in dev; its text stays out of the
  // production entry, which every page downloads).
  let hydrates = document.querySelector('pyreon-island') !== null
  if (hydrates && !islands) {
    hydrates = false
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.error(
        "[Pyreon] This page is islands-only (`export const hydrate = 'islands'`), but the client was started " +
          'without an islands registry, so none of its islands hydrate. Pass it in the client entry:\n' +
          "  import * as islands from 'virtual:pyreon/islands-registry'\n" +
          "  startClientLazy({ routes: () => import('virtual:zero/routes'), islands })",
      )
    }
  }
  // A server island outside every client island: no router or app runs on
  // this page to mount it, so the small activator does (it stayed on its
  // fallback forever before). Loaded from here, next to the islands runtime
  // and not from inside it, so the runtime chunk has no dynamic import of
  // its own and never imports the entry (Vite's preload helper lives there).
  // `__ZERO_SERVER_ISLANDS__` is `false` when the app's source never mentions
  // `serverIsland`, which compiles all of this out.
  // The constant check inline, not behind a helper: the minifier folds an
  // inline `false` and drops the import, but kept the call to a helper.
  if (
    (typeof __ZERO_SERVER_ISLANDS__ === 'undefined' || __ZERO_SERVER_ISLANDS__) &&
    document.querySelector('pyreon-server-island') !== null
  ) {
    import('./client-server-islands').then((m) => m.startServerIslands(), loadFailed)
  }
  if (!hydrates) return () => {}
  let disposed = false
  let stop: (() => void) | null = null
  import('./client-islands').then((m) => {
    if (!disposed) stop = m.startIslands(islands, options.islandRoot)
  }, loadFailed)

  return () => {
    disposed = true
    stop?.()
  }
}

/**
 * A runtime chunk did not load (a deploy replaced it, the network failed).
 * Vite's `vite:preloadError` event fires too; the long text is dev-only, as
 * every page downloads this module.
 */
export function loadFailed(err: unknown): void {
  // oxlint-disable-next-line no-console
  console.error(
    process.env.NODE_ENV !== 'production' ? '[Pyreon] Could not load the islands runtime for this page:' : '[Pyreon]',
    err,
  )
}

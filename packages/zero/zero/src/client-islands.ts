/**
 * The browser half of an islands-only page (#4371): the page is static HTML
 * plus its `<pyreon-island>` elements, so the client hydrates those and
 * starts nothing else (no router, no app tree, no route code).
 *
 * Loaded with a dynamic import by `startClient` / `startClientLazy`, only on
 * a marked page that has at least one island, so a page that starts the app
 * (or has no islands) never downloads it. Imports nothing from the app side.
 */
import type { ComponentFn } from '@pyreon/core'
import { hydrateIslandsAuto, setServerIslandBase } from '@pyreon/server/client'
import type { IslandRootLoader, IslandsRegistry } from './client-marker'
import type { I18nRoutingConfig } from './i18n-routing'
import { localeIslandRoot } from './island-locale'
import { isObjectLiteral } from './object-literal'

/** zero's route base, a build-time constant (see vite-plugin.ts). */
declare const __ZERO_BASE__: string
/** `false` when the app's source declares no server island (client-flags-plugin.ts). */
declare const __ZERO_SERVER_ISLANDS__: boolean | undefined
/** The `zero({ i18n })` config, `false` without one (see vite-plugin.ts). */
declare const __ZERO_I18N__: I18nRoutingConfig | false | undefined

/**
 * Hydrate the islands on an islands-only page. Returns a cleanup that ends
 * every island it scheduled (see `hydrateIslands`).
 */
export function startIslands(
  islands: IslandsRegistry | undefined,
  islandRoot: IslandRootLoader | undefined,
): () => void {
  // Shared @pyreon/store state the server rendered with: seeded before any
  // island mounts, exactly as the app path does (decoupled bridge set by
  // @pyreon/store on import; undefined when the app uses no stores). `typeof`
  // and an object literal, not truthiness: without @pyreon/store, markup with
  // that `id` makes the bridge an element (named access on Window), and the
  // same goes for the state.
  const hydrateStores = (globalThis as { __PYREON_HYDRATE_STORES__?: unknown }).__PYREON_HYDRATE_STORES__
  const storeState = (globalThis as Record<string, unknown>).__PYREON_STORE_STATE__
  if (typeof hydrateStores === 'function' && isObjectLiteral(storeState)) hydrateStores(storeState)

  // The base for server islands an island renders (no router runs here to
  // give it; `client-server-islands.ts` says why it is code, not the DOM).
  // The top-level ones are activated by `client-marker.ts`. Compiled out when
  // the app's source declares no server island (`__ZERO_SERVER_ISLANDS__`).
  if (typeof __ZERO_SERVER_ISLANDS__ === 'undefined' || __ZERO_SERVER_ISLANDS__) {
    setServerIslandBase(typeof __ZERO_BASE__ !== 'undefined' ? __ZERO_BASE__ : '/')
  }
  if (!islands) return () => {}

  // The routed locale around every island; compiled out without `zero({ i18n })`.
  // The check inline, so the minifier folds it (see client-marker.ts).
  const root =
    typeof __ZERO_I18N__ !== 'undefined' && __ZERO_I18N__ ? localeIslandRoot(__ZERO_I18N__, islandRoot) : islandRoot

  return hydrateIslandsAuto(
    islands,
    root ? { root: root as () => Promise<{ default: ComponentFn } | ComponentFn> } : undefined,
  )
}

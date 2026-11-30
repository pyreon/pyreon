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

/** zero's route base, a build-time constant (see vite-plugin.ts). */
declare const __ZERO_BASE__: string
/** `false` when the app's source declares no server island (client-flags-plugin.ts). */
declare const __ZERO_SERVER_ISLANDS__: boolean | undefined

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
  // @pyreon/store on import; undefined when the app uses no stores).
  const hydrateStores = (
    globalThis as {
      __PYREON_HYDRATE_STORES__?: (d: Record<string, Record<string, unknown>>) => void
    }
  ).__PYREON_HYDRATE_STORES__
  const storeState = (globalThis as Record<string, unknown>).__PYREON_STORE_STATE__
  if (hydrateStores && storeState && typeof storeState === 'object') {
    hydrateStores(storeState as Record<string, Record<string, unknown>>)
  }

  // The base for server islands an island renders (no router runs here to
  // give it; `client-server-islands.ts` says why it is code, not the DOM).
  // The top-level ones are activated by `client-marker.ts`. Compiled out when
  // the app's source declares no server island (`__ZERO_SERVER_ISLANDS__`).
  if (typeof __ZERO_SERVER_ISLANDS__ === 'undefined' || __ZERO_SERVER_ISLANDS__) {
    setServerIslandBase(typeof __ZERO_BASE__ !== 'undefined' ? __ZERO_BASE__ : '/')
  }
  if (!islands) return () => {}

  return hydrateIslandsAuto(
    islands,
    islandRoot
      ? { root: islandRoot as () => Promise<{ default: ComponentFn } | ComponentFn> }
      : undefined,
  )
}


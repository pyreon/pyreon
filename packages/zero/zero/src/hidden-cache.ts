/**
 * Sees a second page cache that a function hides: `createISRHandler((req) =>
 * server(req))`. The outer cache cannot know what the function calls, and its
 * purges do not reach a cache behind it. So its render notes which page it is
 * for, and every page cache asked for the same page while that render runs
 * reports itself. Another page (a loader that fetches one) is nobody's second
 * cache.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { registry } from './page-cache-control'

interface UnknownRender {
  pathname: string
  onPageCache: () => void
}

/** Shared by every copy of zero in the process: the inner server may be a built one. */
const renders = (): AsyncLocalStorage<UnknownRender> =>
  registry('pyreon.zero.unknownRender', () => new AsyncLocalStorage<UnknownRender>())

/** Run `render`, a function this cache knows nothing about. `onPageCache`: a page cache behind it was asked for the same page. */
export const watchForPageCache = <T>(url: string, onPageCache: () => void, render: () => T): T =>
  renders().run({ pathname: new URL(url).pathname, onPageCache }, render)

/** A page cache was asked for `pathname`. */
export function reportPageCache(pathname: string): void {
  const outer = renders().getStore()
  if (outer?.pathname === pathname) outer.onPageCache()
}

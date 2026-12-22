/**
 * Build-time check: pages that are prerendered although route middleware is
 * declared for them, on the page or on a `_layout` above it.
 *
 * Middleware runs per request, in front of the renderer. A prerendered page is
 * a file, which the emitted server, a static host or a CDN serves as it is, so
 * the middleware never sees the request. `mode: 'auto'` does not infer 'ssg'
 * for such a page (`inferRouteMode`), but a declared mode always wins, and the
 * page may well need no per-request work. So this is a warning, not an error.
 */
import { existsSync } from 'node:fs'
import {
  createFileRouteModeResolver,
  createLayoutChain,
  scanRouteFilesWithExports,
} from './fs-router'
import type { RouteRules } from './route-modes'
import type { FileRoute, RenderMode } from './types'

/** One prerendered page whose route middleware does not run. */
export interface StaticMiddlewareEntry {
  /** URL pattern of the page. */
  pattern: string
  /** The page's file, relative to the routes dir. */
  filePath: string
  /** The files whose `middleware` covers the page: itself, then its layouts, nearest first. */
  middlewareFiles: string[]
}

/** Pages whose effective file-level mode is 'ssg' and that middleware covers. */
export function detectStaticMiddleware(
  routes: readonly FileRoute[],
  appMode: RenderMode | 'auto',
  rules?: RouteRules,
): StaticMiddlewareEntry[] {
  const resolve = createFileRouteModeResolver(routes, appMode, rules)
  const layoutsAbove = createLayoutChain(routes)
  const found: StaticMiddlewareEntry[] = []
  for (const r of routes) {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) continue
    const middlewareFiles = [r, ...layoutsAbove(r)]
      .filter((route) => route.exports?.hasMiddleware)
      .map((route) => route.filePath)
    if (middlewareFiles.length === 0 || resolve(r).mode !== 'ssg') continue
    found.push({ pattern: r.urlPath, filePath: r.filePath, middlewareFiles })
  }

  return found
}

/** The build warning for {@link detectStaticMiddleware}'s pages. */
export function formatStaticMiddlewareWarning(
  entries: readonly StaticMiddlewareEntry[],
  appMode: RenderMode | 'auto',
): string {
  const pages = entries.map(
    (e) => `    • ${e.pattern} (${e.filePath}), middleware in ${e.middlewareFiles.join(', ')}`,
  )
  // 'ssr' / 'isr' on a route is a build error in a static app: it has no server.
  const modes =
    appMode === 'ssg'
      ? "    • zero({ mode: 'ssr' })  (a mode: 'ssg' app has no server to run middleware)"
      : "    • export const renderMode = 'ssr'  (render per request, behind the middleware)\n"
        + "    • export const renderMode = 'isr'  (cached render, the middleware runs in front of the cache)"

  return [
    '[Pyreon] SSG: route middleware does not run for the prerendered pages below. It runs per request, and a prerendered page is served as a file.',
    ...pages,
    '  Fix one of:',
    modes,
    '    • move the page out of that layout, or drop the export, if the page needs no middleware',
  ].join('\n')
}

/** Scan the routes directory and print the warning when it applies. */
export async function warnStaticMiddleware(
  routesDir: string,
  appMode: RenderMode | 'auto',
  rules?: RouteRules,
): Promise<void> {
  // An app without file routes has no route middleware.
  if (!existsSync(routesDir)) return
  const routes = await scanRouteFilesWithExports(routesDir, appMode === 'auto' ? 'ssg' : appMode)
  const entries = detectStaticMiddleware(routes, appMode, rules)
  // oxlint-disable-next-line no-console
  if (entries.length > 0) console.warn(formatStaticMiddlewareWarning(entries, appMode))
}

import type { ResolvedRoute, RouteRecord } from '@pyreon/router'
import { resolveRoute } from '@pyreon/router'
import { hasRouteGate } from '@pyreon/server/internal'
import { stripBase } from './base-path'
import { DEFAULT_REVALIDATE } from './isr-config'
import type { OnDemandLookup } from './on-demand-lookup'
import { resolveRenderModeForPath } from './route-modes'
import type { ZeroConfig } from './types'

/**
 * What the route of a URL says about `revalidate`. The page cache, the
 * `revalidateHandler` and the build all ask here, so a page cannot be
 * revalidatable for one of them and not for another.
 */

/** Seconds a stored page is fresh. `0`: never stored. `false`: fresh until somebody purges it. */
export type PageWindow = number | false

/** What a route file's `export const revalidate = …` says (`meta.revalidate`, inlined by the route generator). */
const ownWindow = (record: RouteRecord): PageWindow | undefined => {
  const value = (record as { meta?: { revalidate?: unknown } }).meta?.revalidate

  return value === false || (typeof value === 'number' && Number.isFinite(value) && value >= 0) ? value : undefined
}

/** The value of the page, or of the nearest layout that exports one. */
const chainWindow = (matched: readonly RouteRecord[]): PageWindow | undefined =>
  matched.map(ownWindow).findLast((own) => own !== undefined)

const hasOwnAnswer = (records: readonly RouteRecord[]): boolean =>
  records.some((record) => hasRouteGate(record) || ownWindow(record) !== undefined || hasOwnAnswer((record.children ?? []) as RouteRecord[]))

/**
 * How long the page of a URL is fresh, in every part of zero that asks: never
 * stored behind a route guard, whatever a store still holds for it; else the
 * `revalidate` of the page, or of the nearest layout that exports one; else the
 * app's `isr.revalidate`. Resolved without the base, like the render mode.
 */
export function pageWindow(routes: RouteRecord[], config: ZeroConfig): (url: URL) => PageWindow {
  const appWindow = config.isr?.revalidate ?? DEFAULT_REVALIDATE
  // No route to resolve per request in an app whose routes say nothing.
  if (!hasOwnAnswer(routes)) return () => appWindow

  return (url) => {
    const matched = resolveRoute(stripBase(url.pathname, config), routes)?.matched ?? []
    if (matched.some(hasRouteGate)) return 0

    return chainWindow(matched) ?? appWindow
  }
}

/**
 * The route pattern of `path` when its `revalidate` is a time. A file has no
 * time: the build names these pages when it wrote them as files. `false` is
 * right for a file, it says "until somebody revalidates".
 */
export function timedRevalidateRoute(routes: RouteRecord[], path: string): string | undefined {
  const matched = resolveRoute(path, routes)?.matched ?? []

  return typeof chainWindow(matched) === 'number' ? matched.at(-1)?.path : undefined
}

/** What the build says about pages that are files and export a time. `pages` is the list to print. */
export function timedRevalidateWarning(pages: string, hasServer: boolean): string {
  return [
    `[Pyreon] These pages export a \`revalidate\` time, but the build wrote them as files, so the time has no effect: ${pages}.`,
    'A file changes only with a new deployment. Fix one of:',
    hasServer
      ? "  • export const renderMode = 'isr'  (the server renders the page again after that time)"
      : "  • zero({ mode: 'isr' })  (a server renders the page again after that time)",
    hasServer
      ? '  • export const revalidate = false, and start a new deployment in `onRevalidate` of `revalidateHandler`'
      : '  • export const revalidate = false, and start a new deployment when the content changes',
  ].join('\n')
}

/**
 * `path` as the URL of a page request on this site, or `undefined`. Only a
 * plain path is accepted: one leading `/`, no host, query, fragment, dot
 * segment, encoded slash or control character. What is left goes through the
 * same URL parser as a request, so its `pathname` is the one the cache uses.
 */
export function sitePathUrl(path: string): URL | undefined {
  if (!/^\/(?!\/)/.test(path)) return undefined
  if (/[?#\\\p{Cc}]|%(?:2f|5c|[01][0-9a-f]|7f)/iu.test(path)) return undefined
  if (/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) return undefined

  return new URL(path, 'http://site.invalid')
}

/** A record that answers for paths nobody listed: its own `revalidate` counts, a layout's does not. */
const needsOwnRevalidate = (leaf: RouteRecord): boolean => leaf.path.includes('*') || leaf.redirect !== undefined

function refusal(resolved: ResolvedRoute | undefined, base: boolean, endpoint: boolean): string | undefined {
  if (!base) return 'it is outside the base path of the app'
  if (endpoint) return 'it is an endpoint, not a page'
  const leaf = resolved?.matched.at(-1)
  if (!resolved || !leaf || resolved.isNotFound) return 'no page has this path'
  const value = needsOwnRevalidate(leaf) ? ownWindow(leaf) : chainWindow(resolved.matched)
  if (value === undefined) return `the route ${leaf.path} exports no \`revalidate\``
  if (value === 0) return `the route ${leaf.path} exports \`revalidate = 0\`, so no cache keeps it`

  return undefined
}

/**
 * Which paths `revalidateHandler` accepts: a page whose route exports
 * `revalidate`, and not `0`. Every id of a dynamic route passes, because only
 * the running app knows which ids exist.
 */
export function onDemandLookup(
  routes: RouteRecord[],
  config: ZeroConfig,
  isEndpoint: (pathname: string) => boolean,
): OnDemandLookup {
  return (path) => {
    const url = sitePathUrl(path)
    if (!url) return { refused: 'it is not a plain path of this site' }
    const routePath = stripBase(url.pathname, config)
    const inBase = routePath !== url.pathname || !config.base || config.base === '/'
    const why = refusal(resolveRoute(routePath, routes), inBase, isEndpoint(url.pathname))
    if (why !== undefined) return { refused: why }

    return {
      pathname: url.pathname,
      prerendered: resolveRenderModeForPath(routes, routePath, config.mode ?? 'ssr', config.routeRules) === 'ssg',
    }
  }
}

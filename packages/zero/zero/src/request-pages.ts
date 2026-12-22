/**
 * Which PAGE a request acts for. A page's data, OG image, server-island
 * fragments and actions are answered by endpoints at other URLs, but they run
 * the page's loaders, components and action bodies: whatever may refuse the
 * page must see such a request as one for the page (`pipeline.ts`, the gate
 * phase). Server only.
 */
import type { RouteRecord } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _canonicalUrl, _pagePattern } from '@pyreon/server/internal'
import { refererPage } from './action-gate'
import { _actionDeclaringRoute } from './actions-core'
import type { ZeroConfig } from './types'

/** What the request pipeline mounts in front of the page render. */
export type EndpointKind = 'api' | 'fragment' | 'data' | 'og' | 'action' | 'page-action'

/** An endpoint, and the pages a request to it acts for. */
export interface PipelineEndpoint {
  kind: EndpointKind
  /**
   * `null` when `ctx` is not a request for this endpoint. Else the page URLs
   * (base included, canonical) the request acts for besides the URL it was
   * sent to: the gates run for each. Empty when there is none (an API route,
   * an invalid target). `pathname` is the request's, base removed.
   */
  pages: (ctx: MiddlewareContext, pathname: string) => readonly URL[] | null
  handle: Middleware
}

/** The page at `path` (base included, a plain pathname) on `origin`, in its canonical form. */
export function pageUrl(path: string, origin: string): URL {
  const url = new URL(origin)
  url.pathname = path

  return _canonicalUrl(url)
}

/** `path` (a router path, no base) under `locale`'s prefix. */
const joinLocale = (locale: string, path: string): string => (path === '/' ? `/${locale}` : `/${locale}${path}`)

/** Whether `path` (base removed) is the page `pattern`, in any locale. */
function isPageOf(path: string, pattern: string, routes: RouteRecord[], config: ZeroConfig): boolean {
  const own = _pagePattern(path, routes)
  if (own === null) return false

  return own === pattern || (config.i18n?.locales ?? []).some((locale) => own === joinLocale(locale, pattern))
}

/**
 * A path the router serves the page `pattern` at: the pattern itself, its
 * parameter names standing for values and its optional segments left out;
 * under the default locale's prefix when only prefixed pages exist (i18n
 * `strategy: 'prefix'`). The bare pattern path when the router knows no such
 * page.
 */
export function pathOfPattern(pattern: string, routes: RouteRecord[], config: ZeroConfig): string {
  const path = `/${pattern.split('/').filter((s) => s !== '' && !s.endsWith('?')).join('/')}`
  const locale = config.i18n?.defaultLocale
  const candidates = locale === undefined ? [path] : [path, joinLocale(locale, path)]

  return candidates.find((candidate) => isPageOf(candidate, pattern, routes, config)) ?? path
}

export interface ActionPages {
  routes: RouteRecord[]
  config: ZeroConfig
  /** The app's base without its trailing slash (`''` for none). */
  base: string
}

/**
 * The page that declares action `id`, as a URL: the page the visitor is on
 * (the same-origin `Referer`) when it is that page, so its real params show;
 * else the page's pattern as a path ({@link pathOfPattern}). `null` for an
 * action no page declares.
 */
export function actionPage(ctx: MiddlewareContext, id: string, { routes, config, base }: ActionPages): URL | null {
  const declaring = _actionDeclaringRoute(id)
  if (declaring === null) return null
  const from = refererPage(ctx, base)
  if (from !== null && isPageOf(from.pathname.slice(base.length) || '/', declaring, routes, config)) return _canonicalUrl(from)

  return pageUrl(base + pathOfPattern(declaring, routes, config), ctx.url.origin)
}

/** Of a form post to the page at `pathname` (`POST <page>?_action=<id>`): the page that declares the action, when it is another one. */
export function otherActionPage(ctx: MiddlewareContext, pathname: string, id: string, app: ActionPages): readonly URL[] {
  const declaring = _actionDeclaringRoute(id)
  if (declaring === null || isPageOf(pathname, declaring, app.routes, app.config)) return []

  return [actionPage(ctx, id, app) as URL]
}

/**
 * Which PAGE a request acts for. A page's data, OG image, server-island
 * fragments and actions are answered by endpoints at other URLs, but they run
 * the page's loaders, components and action bodies: whatever may refuse the
 * page must see such a request as one for the page (`pipeline.ts`, the gate
 * phase). Server only.
 */
import type { RouteRecord } from '@pyreon/router'
import { resolveRoute } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _canonicalUrl, _joinPattern, _pagePattern } from '@pyreon/server/internal'
import { callerPage, refererPage } from './action-gate'
import { _actionDeclaringRoute } from './actions-core'
import { ROUTE_GATE_TAG } from './route-gate'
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
 * A path the router serves the page `pattern` at. Its parameters have the
 * values `params` has for their names (the page the caller is on, `/en/…`);
 * any other one's name stands for its value, and an optional one is left out.
 * Under the default locale's prefix when only prefixed pages exist (i18n
 * `strategy: 'prefix'`). The bare pattern path when the router serves the page
 * at none of these.
 */
function pathOfPattern(pattern: string, params: Record<string, string>, { routes, config }: ActionPages): string {
  const pathWith = (values: Record<string, string>): string => {
    const segments = pattern.split('/').flatMap((segment) => {
      const name = /^:([^*?]+)/.exec(segment)?.[1]
      const value = name !== undefined && Object.hasOwn(values, name) ? (values[name] as string).split('/') : ['']
      // `.` and `..` would be resolved in a URL: that is another path.
      if (!value.some((part) => /^\.{0,2}$/.test(part))) {
        return segment.endsWith('*') ? value.map(encodeURIComponent) : [encodeURIComponent(value.join('/'))]
      }

      return segment.endsWith('?') ? [] : [segment]
    })

    return `/${segments.filter((segment) => segment !== '').join('/')}`
  }
  const bare = pathWith({})
  const locale = config.i18n?.defaultLocale
  const candidates = [pathWith(params), bare].flatMap((path) => (locale === undefined ? [path] : [path, joinLocale(locale, path)]))

  return candidates.find((candidate) => isPageOf(candidate, pattern, routes, config)) ?? bare
}

export interface ActionPages {
  routes: RouteRecord[]
  config: ZeroConfig
  /** The app's base without its trailing slash (`''` for none). */
  base: string
}

/**
 * The page that declares action `id`, as a URL: the page the caller is on
 * ({@link callerPage}, else the `Referer`) when it is that page, so its real
 * params show; else the page's pattern as a path ({@link pathOfPattern}).
 * `null` for an action no page declares.
 *
 * What the caller says is never trusted to choose a page: the gates always see
 * the page that declares the action, and that page's own middleware runs
 * whatever its URL (`createRouteMiddlewareDispatcher`).
 */
export function actionPage(ctx: MiddlewareContext, id: string, app: ActionPages): URL | null {
  const declaring = _actionDeclaringRoute(id)
  if (declaring === null) return null
  const { routes, config, base } = app
  const own = (page: URL): string => page.pathname.slice(base.length) || '/'
  const from = [callerPage(ctx, base), refererPage(ctx, base)].filter((page) => page !== null)
  const page = from.find((candidate) => isPageOf(own(candidate), declaring, routes, config))
  if (page !== undefined) return page
  const params = from[0] === undefined ? {} : resolveRoute(own(from[0]), routes).params

  return pageUrl(base + pathOfPattern(declaring, params, app), ctx.url.origin)
}

/** Of a form post to the page at `pathname` (`POST <page>?_action=<id>`): the page that declares the action, when it is another one. */
export function otherActionPage(ctx: MiddlewareContext, pathname: string, id: string, app: ActionPages): readonly URL[] {
  const declaring = _actionDeclaringRoute(id)
  if (declaring === null || isPageOf(pathname, declaring, app.routes, app.config)) return []

  return [actionPage(ctx, id, app) as URL]
}

const GATE_TAG = Symbol.for(ROUTE_GATE_TAG)

/** The route file id on `record` (see `ROUTE_GATE_TAG`). */
export function gateIdOf(record: RouteRecord): string | undefined {
  const id = (record as unknown as Record<symbol, unknown>)[GATE_TAG]

  return typeof id === 'string' ? id : undefined
}

/**
 * For every page pattern (`/it/users/:id`), the ids of the route files that
 * serve it: the page's and its layouts'. Read off the records themselves, so
 * a page has its own files here even where the router serves another page at a
 * path that looks like its pattern.
 */
export function gateIdsByPattern(
  routes: readonly RouteRecord[],
  above: { pattern: string; ids: readonly string[] } = { pattern: '/', ids: [] },
  found = new Map<string, Set<string>>(),
): Map<string, Set<string>> {
  for (const record of routes) {
    const pattern = _joinPattern(above.pattern, record.path)
    const id = gateIdOf(record)
    const ids = id === undefined ? above.ids : [...above.ids, id]
    found.set(pattern, new Set([...(found.get(pattern) ?? []), ...ids]))
    if (record.children) gateIdsByPattern(record.children, { pattern, ids }, found)
  }

  return found
}

/** The ids of the files that serve the page `pattern`: as written, else under the default locale's prefix. */
export function gateIdsOfPage(pattern: string, byPattern: ReadonlyMap<string, Set<string>>, config: ZeroConfig): ReadonlySet<string> {
  const locale = config.i18n?.defaultLocale

  return byPattern.get(pattern) ?? byPattern.get(joinLocale(locale ?? '', pattern)) ?? new Set()
}

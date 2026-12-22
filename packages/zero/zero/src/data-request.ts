/**
 * Telling an endpoint request that stands for a PAGE apart from a page load
 * (#5084).
 *
 * A client navigation's data request (`GET|HEAD <base>/_pyreon/data?path=…`),
 * a server action, a route's OG image and a server-island fragment all act for
 * a page: they run its loaders, its action, its component. The gate phase
 * shows app and route middleware that PAGE's URL in `ctx.url` / `ctx.path`
 * (for an action, an image and a fragment: after the URL the request was sent
 * to), so page-relative logic (`requireUser`'s `next=`, a path-scoped auth
 * rule, a locale redirect) behaves as on a full page load. Middleware that
 * targets ENDPOINTS by path (`rateLimitMiddleware({ include:
 * ['/_zero/actions/*'] })`, a logger, an endpoint such as `/robots.txt`)
 * must always see the endpoint: it asks here.
 *
 * Server only. The marks live in a `WeakMap` keyed by the request's context,
 * so they end with the request.
 */
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import type { EndpointKind } from './request-pages'

/** What {@link dataRequestOf} reports for a data request. */
export interface DataRequestInfo {
  /** The URL the request was sent to (`<base>/_pyreon/data?path=…`). */
  endpointUrl: URL
  /** The page it loads data for (what `ctx.url` shows while the gates run). */
  page: URL
}

/** The part of a middleware context these read (any `MiddlewareContext` fits). */
export interface RequestContextLike {
  url: URL
}

/** What the gates see of a request that acts for a page: the URL it was sent to, the page, and the endpoint that answers. */
export interface PageRequestMark extends DataRequestInfo {
  kind: EndpointKind | null
  /** Whether the gates also run with another `endpointUrl` (the endpoint reached outside `base`). */
  varies: boolean
}

const marks = new WeakMap<RequestContextLike, PageRequestMark>()

function markOf(ctx: RequestContextLike): PageRequestMark | undefined {
  const mark = marks.get(ctx)
  // Counts as reading the URL: `_forEachUrl` (`@pyreon/server`) then runs the
  // reader again for the other one.
  if (mark?.varies === true) void ctx.url

  return mark
}

/** @internal {@link requestUrl} for the framework: `undefined` when `ctx.url` is the URL sent. */
export function _endpointUrlOf(ctx: RequestContextLike): URL | undefined {
  return marks.get(ctx)?.endpointUrl
}

/** @internal The pipeline marks a request that acts for a page while its gates run (`null` clears the mark). */
export function _markPageRequest(ctx: RequestContextLike, mark: PageRequestMark | null): void {
  if (mark === null) marks.delete(ctx)
  else marks.set(ctx, mark)
}

/**
 * `null` for any request that is not a client navigation's data request;
 * otherwise the endpoint URL it was sent to and the page it loads data for.
 *
 * @example
 * ```ts
 * const countPageViews: Middleware = (ctx) => {
 *   if (dataRequestOf(ctx)) return // a client navigation's data fetch, not a page view
 *   views.inc(ctx.url.pathname)
 * }
 * ```
 */
export function dataRequestOf(ctx: RequestContextLike): DataRequestInfo | null {
  const mark = markOf(ctx)

  return mark?.kind === 'data' ? { endpointUrl: mark.endpointUrl, page: mark.page } : null
}

/**
 * The URL the request was actually sent to: the endpoint's for a request that
 * acts for a page (a data request, a server action, an OG image, a
 * server-island fragment), whose `ctx.url` shows that page while the gates
 * run; else `ctx.url`. Match endpoint paths against this.
 */
export function requestUrl(ctx: RequestContextLike): URL {
  return markOf(ctx)?.endpointUrl ?? ctx.url
}

/** `pathname`, and without its trailing slash: the router serves the same page for both. */
function slashForms(pathname: string): string[] {
  return pathname.length > 1 && pathname.endsWith('/') ? [pathname, pathname.slice(0, -1)] : [pathname]
}

/**
 * The pathnames a path rule should be matched against: the page's and, for a
 * request that acts for a page, the endpoint's too. Such a request is one for
 * both, so `include: ['/admin/*']` limits `/admin`'s data and actions and
 * `include: ['/_pyreon/*']` limits every data request. A path with a trailing
 * slash is also given without it (`/login/` is `/login`).
 */
export function requestPathnames(ctx: RequestContextLike): string[] {
  const mark = marks.get(ctx)

  return [...slashForms(ctx.url.pathname), ...(mark ? slashForms(mark.endpointUrl.pathname) : [])]
}

/**
 * The pathnames a rule that EXEMPTS a request should be matched against: both
 * for a data request, only the endpoint's for any other, so an action on an
 * exempt page is not exempt itself. A form post has no endpoint path: it is
 * sent to a page, which exempts itself and not the page whose action it runs.
 */
export function exemptPathnames(ctx: RequestContextLike): string[] {
  const mark = markOf(ctx)
  if (mark?.kind === 'data') return requestPathnames(ctx)

  return slashForms((mark === undefined || mark.kind === 'page-action' ? ctx.url : mark.endpointUrl).pathname)
}

/** Read by `@pyreon/server`'s middleware runner (`canonical-path.ts`). */
const ONCE_PER_REQUEST = Symbol.for('pyreon.server.oncePerRequest')

/**
 * @internal `mw` run once per request. A request's middleware can run for more
 * than one URL; one whose work does not depend on the page (a session, a
 * response hook) must not start over.
 */
export function _oncePerRequest(mw: Middleware): Middleware {
  const seen = new WeakSet<MiddlewareContext>()
  const once: Middleware = (ctx) => {
    if (seen.has(ctx)) return undefined
    seen.add(ctx)

    return mw(ctx)
  }

  return Object.assign(once, { [ONCE_PER_REQUEST]: true })
}

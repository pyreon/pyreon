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
import type { RouteRecord } from '@pyreon/router'
import type { I18nRoutingConfig } from './i18n-routing'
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

/** The app that a request came to. */
export interface RequestedApp {
  routes: readonly RouteRecord[]
  /** `zero({ i18n })` */
  i18n?: I18nRoutingConfig | undefined
}

/** What the gates are told of the request, besides the URL `ctx` shows. */
export interface PageRequestMark {
  /** The endpoint that answers, `null` for the page render. */
  kind: EndpointKind | null
  /** The page `ctx.url` shows, of a request that acts for one. */
  page: URL
  /** The URL the request was sent to; `null` when `ctx.url` is it. */
  endpointUrl: URL | null
  /** Whether the gates are shown the URL sent in two forms: {@link requestUrl} is not the same for each run. */
  varies: boolean
  /** The app's `base` without its trailing slash, `''` for the root. */
  base: string
  /** Whether the request came without the `base` (a proxy removed it). */
  missingBase: boolean
  app: RequestedApp
}

const marks = new WeakMap<RequestContextLike, PageRequestMark>()

function markOf(ctx: RequestContextLike): PageRequestMark | undefined {
  const mark = marks.get(ctx)
  // Counts as reading the URL: `_forEachUrl` (`@pyreon/server`) then runs the
  // reader again for the other one.
  if (mark?.varies === true) void ctx.url

  return mark
}

/** @internal {@link requestUrl} for the framework: `null` when `ctx.url` is the URL sent. */
export function _endpointUrlOf(ctx: RequestContextLike): URL | null {
  return marks.get(ctx)?.endpointUrl ?? null
}

/**
 * @internal The app's `base` (`/app`, `''` for the root), for a middleware that
 * answers with a path of the app. The gate phase knows it; outside of it there
 * is none to know, and the path stays as it is.
 */
export function _baseOf(ctx: RequestContextLike): string {
  return marks.get(ctx)?.base ?? ''
}

/** @internal The app whose middleware runs, `undefined` outside of zero's pipeline. */
export function _requestedAppOf(ctx: RequestContextLike): RequestedApp | undefined {
  return marks.get(ctx)?.app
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

  return mark?.kind === 'data' && mark.endpointUrl !== null ? { endpointUrl: mark.endpointUrl, page: mark.page } : null
}

/**
 * The URL the request was sent to, in canonical form: the endpoint's for a
 * request that acts for a page (a data request, a server action, an OG image,
 * a server-island fragment), whose `ctx.url` shows that page while the gates
 * run; else `ctx.url`. Match endpoint paths against this. A page whose
 * middleware runs for two forms of its URL (outside `base`, a param with an
 * escape) has each of them here in turn; `ctx.req.url` is the URL as sent.
 */
export function requestUrl(ctx: RequestContextLike): URL {
  return markOf(ctx)?.endpointUrl ?? ctx.url
}

/**
 * The forms of `pathname` a path rule may be written for: also without its
 * trailing slash (the router serves the same page for both), and, for a
 * request sent without the app's `base` (`missingBase`), with it and without.
 */
function ruleForms(pathname: string, mark: PageRequestMark | undefined): string[] {
  const forms = [pathname]
  if (mark?.missingBase === true) {
    const { base } = mark
    const own = pathname === base || pathname.startsWith(`${base}/`)
    forms.push(own ? pathname.slice(base.length) || '/' : base + pathname)
  }

  return forms.flatMap((form) => (form.length > 1 && form.endsWith('/') ? [form, form.slice(0, -1)] : [form]))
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
  const endpointUrl = mark?.endpointUrl ?? null

  return [ctx.url, ...(endpointUrl === null ? [] : [endpointUrl])].flatMap((url) => ruleForms(url.pathname, mark))
}

/**
 * The pathnames a rule that EXEMPTS a request should be matched against: both
 * for a data request, only the endpoint's for any other, so an action on an
 * exempt page is not exempt itself. A form post has no endpoint path: it is
 * sent to a page, which exempts itself and not the page whose action it runs.
 */
export function exemptPathnames(ctx: RequestContextLike): string[] {
  const mark = markOf(ctx)
  if (mark === undefined || mark.kind === 'data') return requestPathnames(ctx)
  const own = mark.kind === 'page-action' ? null : mark.endpointUrl

  return ruleForms((own ?? ctx.url).pathname, mark)
}

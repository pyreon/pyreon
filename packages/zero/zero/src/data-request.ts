/**
 * Telling a client navigation's DATA request apart from a page load (#5084).
 *
 * On `GET|HEAD <base>/_pyreon/data?path=<page>`, the gate phase shows app and
 * route middleware the PAGE's URL in `ctx.url` / `ctx.path`, so page-relative
 * logic (`requireUser`'s `next=`, a path-scoped auth rule, a locale redirect)
 * behaves as on a full page load. Middleware that targets ENDPOINTS by path
 * (`rateLimitMiddleware({ include: ['/_pyreon/*'] })`, a logger, an endpoint
 * such as `/robots.txt`) must still see the endpoint: it asks here.
 *
 * Server only. The marks live in a `WeakMap` keyed by the request's context,
 * so they end with the request.
 */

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

const marks = new WeakMap<RequestContextLike, DataRequestInfo>()

/** @internal The pipeline marks a data request before its gates run. */
export function _markDataRequest(ctx: RequestContextLike, info: DataRequestInfo): void {
  marks.set(ctx, info)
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
  return marks.get(ctx) ?? null
}

/**
 * The URL the request was actually sent to: the endpoint URL for a data
 * request (whose `ctx.url` shows its page while the gates run), else
 * `ctx.url`. Match endpoint paths against this.
 */
export function requestUrl(ctx: RequestContextLike): URL {
  return marks.get(ctx)?.endpointUrl ?? ctx.url
}

/**
 * The pathnames a path rule should be matched against: the page's and, for
 * a data request, the endpoint's too. A data request is a request for both,
 * so `include: ['/admin/*']` limits `/admin`'s data and
 * `include: ['/_pyreon/*']` limits every data request.
 */
export function requestPathnames(ctx: RequestContextLike): string[] {
  const info = marks.get(ctx)

  return info ? [ctx.url.pathname, info.endpointUrl.pathname] : [ctx.url.pathname]
}

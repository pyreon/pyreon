import type { AnyLoaderContext, ResolvedRoute, RouteRecord } from './types'

/** What a loader and a `loaderKey` are given of a route. */
export type LoaderSource = Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'>

/**
 * What `record`'s functions get of the page they run for, the one place that
 * says it: its path, its params, and the checked `search` when the record
 * declares one, else the `query`.
 */
export const addressOf = (record: RouteRecord, route: LoaderSource): Pick<AnyLoaderContext, 'path' | 'params' | 'query' | 'search'> =>
  record.search
    ? record.search._defineSearch.address(record, route)
    : ({ path: route.path, params: route.params, query: route.query } as AnyLoaderContext)

/** `record`'s loader context without a request: every client-side run (navigation, link prefetch). */
export function loaderContext(record: RouteRecord, route: LoaderSource, signal: AbortSignal): AnyLoaderContext {
  // `assign` onto it, never a spread of it: the development `query` accessor stays where it is.
  return Object.assign(addressOf(record, route), { signal })
}

/**
 * `ctx` with the server request a loader receives (#5132): the ONE place the
 * framework hands a loader its `request` (`preloadRoute`,
 * `runServerLoaders`, `prefetchLoaderData` with a request). Kept apart from
 * {@link loaderContext} so client navigations and link prefetch never call it.
 *
 * The server renderer (`@pyreon/runtime-server`) installs the request through
 * `globalThis.__PYREON_LOADER_REQUEST__`: there `request` is an accessor, and
 * reading it marks the page per-visitor, exactly like `currentRequest()`, for
 * the request the data belongs to and the one reading it. The router cannot
 * import the renderer, and a browser bundle carries only this hand-off. With
 * no renderer loaded nothing can be marked, and `request` is a plain
 * property.
 *
 * Framework code must never read `ctx.request` on a loader's behalf, nor copy
 * the context with a spread or `Object.assign` (both read every getter): copy
 * its property descriptors instead, as `queryReadKeys()` does.
 */
export function withRequest(ctx: AnyLoaderContext, request: Request | undefined): AnyLoaderContext {
  if (!request) return ctx
  const attach = (globalThis as { __PYREON_LOADER_REQUEST__?: unknown }).__PYREON_LOADER_REQUEST__
  if (typeof attach === 'function') (attach as (ctx: AnyLoaderContext, request: Request) => void)(ctx, request)
  else ctx.request = request

  return ctx
}

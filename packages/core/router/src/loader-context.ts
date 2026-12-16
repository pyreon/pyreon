import type { LoaderContext, ResolvedRoute } from './types'

/** A route loader's context without a request: every client-side run (navigation, link prefetch). */
export function loaderContext(route: Pick<ResolvedRoute, 'params' | 'query'>, signal: AbortSignal): LoaderContext {
  return { params: route.params, query: route.query, signal }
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
export function withRequest(ctx: LoaderContext, request: Request | undefined): LoaderContext {
  if (!request) return ctx
  const attach = (globalThis as { __PYREON_LOADER_REQUEST__?: unknown }).__PYREON_LOADER_REQUEST__
  if (typeof attach === 'function') (attach as (ctx: LoaderContext, request: Request) => void)(ctx, request)
  else ctx.request = request

  return ctx
}

import type { LoaderContext, ResolvedRoute } from './types'

/** The marking point a server renderer publishes (`currentRequest()` in `@pyreon/server`). */
type CurrentRequestReader = () => Request | undefined

/**
 * The ONE unmarked look at a loader's request, for `@pyreon/zero`'s
 * `isPreview(ctx)` only (#5132): a non-enumerable property under this
 * registry symbol holds a function that answers whether the request is in a
 * `WeakSet` the CALLER owns. It answers membership, never the request: the
 * set is checked with the intrinsic `WeakSet.prototype.has` (captured when
 * the context is built), so a fake set cannot capture the argument. Preview may look without
 * marking because ISR skips its cache for every request that carries the
 * preview cookie: a preview answer can never reach a stored page. Internal:
 * not an API for reading the request unmarked.
 */
const REQUEST_IN_KEY = 'pyreon.loaderRequestIn'

/** A route loader's context without a request: every client-side run (navigation, link prefetch). */
export function loaderContext(route: Pick<ResolvedRoute, 'params' | 'query'>, signal: AbortSignal): LoaderContext {
  return { params: route.params, query: route.query, signal }
}

/**
 * `ctx` with the server request a loader receives (#5132): the ONE place the
 * framework hands a loader its `request` (`preloadRoute`,
 * `runServerLoaders`, `prefetchLoaderData` with a request). Kept apart from
 * {@link loaderContext} so a client bundle (link prefetch, navigations) does
 * not carry it.
 *
 * `request` is an ACCESSOR: reading it counts as reading `currentRequest()`.
 * During a page render that marks the request per-visitor, so ISR neither
 * stores nor serves the page and its response grants no shared-cache
 * permission: whatever the loader reads from the request (a cookie,
 * `Authorization`, any header, even its URL) can vary by visitor. A loader
 * that never reads it leaves the page cacheable. The mark goes through
 * `globalThis.__PYREON_CURRENT_REQUEST__`, which the server renderer
 * publishes (the router cannot import it); it marks only inside a render
 * frame that serves a request, exactly like `currentRequest()`, and with no
 * renderer loaded nothing is marked.
 *
 * Framework code must never read `ctx.request` on a loader's behalf, nor copy
 * the context with a spread or `Object.assign` (both read every getter): copy
 * its property descriptors instead, as `queryReadKeys()` does.
 */
export function withRequest(ctx: LoaderContext, request: Request | undefined): LoaderContext {
  if (!request) return ctx
  const weakHas = WeakSet.prototype.has
  Object.defineProperty(ctx, Symbol.for(REQUEST_IN_KEY), {
    configurable: true,
    value: (set: WeakSet<Request>): boolean => weakHas.call(set, request),
  })

  return Object.defineProperty(ctx, 'request', {
    configurable: true,
    enumerable: true,
    get: () => {
      const read = (globalThis as { __PYREON_CURRENT_REQUEST__?: unknown }).__PYREON_CURRENT_REQUEST__
      if (typeof read === 'function') (read as CurrentRequestReader)()

      return request
    },
  })
}

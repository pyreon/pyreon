/**
 * Who decides a page's `Cache-Control` (#5083): the route's RENDER MODE.
 *
 * A page that the ISR cache serves is the same for every visitor for the
 * revalidation window, so shared caches (a CDN, a reverse proxy) may keep it
 * for that long too: {@link isrCacheControl}, set by the ISR handler on every
 * HIT, STALE and stored MISS. Every other server-rendered page (an `ssr`
 * route, an ISR render that was not cacheable, the SPA shell, a 404) is
 * rendered per request and may carry per-visitor data, so no shared cache
 * may store it: {@link SERVER_RENDERED_CACHE_CONTROL}, set on the final
 * response by a hook {@link withPageCacheControl} registers.
 *
 * A `Cache-Control` the app set (middleware, a loader's headers) always wins.
 * A per-visitor request (`ctx.locals` carrying visitor data) leaves through the
 * handler scope's exit, which removes every shared-cache permission
 * (`_privateResponse`), whatever was set here.
 *
 * Before this, nothing in the render mode set the header, and the scaffold's
 * `cacheMiddleware` stamped `no-cache` on every page, which the ISR cache
 * reads as "do not store": an app scaffolded with `--mode isr` never served a
 * page from its cache.
 */

import { onResponse } from './response-hooks'

/** `Cache-Control` of a page served by the ISR cache whose revalidation window is `revalidate` seconds. */
export function isrCacheControl(revalidate: number): string {
  // A config without a number (a hand-merged `isr` block) gets the documented default window.
  const ttl = Number.isFinite(revalidate) ? Math.max(0, Math.floor(revalidate)) : 60

  return `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${ttl}`
}

/** `Cache-Control` of every other server-rendered page: browsers revalidate, shared caches never store. */
export const SERVER_RENDERED_CACHE_CONTROL = 'private, no-cache'

type RequestHandler = (req: Request) => Promise<Response>

/** What the ISR cache answers with when it served or stored the page. */
const CACHE_SERVED = new Set(['HIT', 'MISS', 'STALE'])

/**
 * `handler` registering, for every page request (GET/HEAD, not an endpoint),
 * a response hook that sets {@link SERVER_RENDERED_CACHE_CONTROL} on the
 * FINAL HTML response when it has no `Cache-Control` and no cache served it.
 *
 * A response hook, not a header set here: hooks run on the response the
 * client gets, at the outermost entry. So a cache wrapped AROUND this server
 * (`createISRHandler(createServer(...))`) stores the render unlabelled and
 * decides for itself (a `private` stamp here would make it refuse every
 * page), and a background revalidation, whose hooks never run, stores it
 * unlabelled too.
 */
export function withPageCacheControl(handler: RequestHandler, isEndpoint: (pathname: string) => boolean): RequestHandler {
  return (req) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && !isEndpoint(new URL(req.url).pathname)) {
      onResponse({ req }, labelServerRendered)
    }

    return handler(req)
  }
}

function labelServerRendered(res: Response): Response {
  if (res.headers.has('cache-control')) return res
  if (CACHE_SERVED.has(res.headers.get('x-isr-cache') ?? '')) return res
  const type = res.headers.get('content-type')
  if (type === null || !type.trimStart().toLowerCase().startsWith('text/html')) return res
  try {
    res.headers.set('cache-control', SERVER_RENDERED_CACHE_CONTROL)

    return res
  } catch {
    // Immutable headers (a `Response.redirect`, a proxied `fetch`): copy.
    const headers = new Headers(res.headers)
    headers.set('cache-control', SERVER_RENDERED_CACHE_CONTROL)

    return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
  }
}

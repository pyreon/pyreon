/**
 * Per-route Open Graph images from JSX.
 *
 * A page route opts in by exporting `og` — a component that renders the
 * social card as **SVG JSX** from the route's params + loader data:
 *
 * ```tsx
 * // src/routes/posts/[slug].tsx
 * import type { OgImage } from '@pyreon/zero/server'
 *
 * export const loader = async ({ params }) => getPost(params.slug)
 *
 * export const og: OgImage<{ title: string }> = ({ data }) => (
 *   <svg width="1200" height="630" viewBox="0 0 1200 630">
 *     <rect width="1200" height="630" fill="#0b1020" />
 *     <text x="80" y="330" font-size="72" fill="#fff">{data?.title}</text>
 *   </svg>
 * )
 * ```
 *
 * - **SSG** paths: rendered at BUILD time to a content-hashed PNG under
 *   `assets/og/`, and `<meta property="og:image">` (+ width/height) is
 *   injected into that page's `<head>`.
 * - **SSR / ISR** routes: served at request time from
 *   `/_zero/og/<path>.png` and the matching meta tag is injected into the
 *   rendered page. The endpoint answers with `s-maxage` +
 *   `stale-while-revalidate` (3600s) so a CDN caches and revalidates it —
 *   ISR at the edge.
 *
 * The rasterizer is **sharp** (the same optional peer the image, favicon
 * and template-OG plugins use). SVG only: sharp renders SVG through librsvg,
 * which does not lay out HTML — so `<foreignObject>` / HTML elements are
 * not supported. Text wrapping is manual (`<tspan>`), as in any SVG.
 *
 * The `og` export is referenced ONLY from the server module graph (the
 * SSG sub-build and the SSR bundle) — the client bundle never imports it.
 */
import type { VNodeChild } from '@pyreon/core'
import { cardMarkup } from './card-markup'
import { loadOutsideRequest } from './load-outside-request'
import { NoTurn, type Patience } from './draw-svg'
import { gateOrCredentialsDecided, ROUTE_MIDDLEWARE_RAN } from './shared-cache-gate'
import { h } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, getRedirectInfo, isNotFoundError, preloadRoute, resolveRoute } from '@pyreon/router'
import { _searchProblem } from '@pyreon/router/internal'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { hasRouteGate } from '@pyreon/server/internal'
import { _registerFrameworkLocal } from '@pyreon/server/internal-shared'
import type { Middleware } from '@pyreon/server'
import {
  absoluteOgUrl,
  injectOgMeta,
  OG_DEFAULT_HEIGHT,
  OG_DEFAULT_WIDTH,
  ogEndpointPath,
  ogMetaTags,
  pagePathFromOgEndpoint,
  rasterizeOgSvg,
  type RouteOgConfig,
} from './og-route-shared'

export {
  absoluteOgUrl,
  injectOgMeta,
  OG_DEFAULT_HEIGHT,
  OG_DEFAULT_WIDTH,
  ogEndpointPath,
  ogMetaTags,
  pagePathFromOgEndpoint,
  rasterizeOgSvg,
} from './og-route-shared'
export type { RouteOgConfig } from './og-route-shared'

/** Props handed to a route's `og` component. */
export interface OgContext<TData = unknown, TParams extends Record<string, string> = Record<string, string>> {
  /** The concrete URL path being rendered (`/posts/hello`). */
  path: string
  /** Route params resolved for `path`. */
  params: TParams
  /** The leaf route's loader data (`undefined` when it has no loader). */
  data: TData | undefined
}

/**
 * Type for a route file's `og` export — a component returning SVG JSX.
 *
 * @example
 * ```tsx
 * export const og: OgImage<{ title: string }> = ({ data }) => (
 *   <svg width="1200" height="630"><text x="60" y="320">{data?.title}</text></svg>
 * )
 * ```
 */
export type OgImage<TData = unknown, TParams extends Record<string, string> = Record<string, string>> = (
  ctx: OgContext<TData, TParams>,
) => VNodeChild

export { ROUTE_MIDDLEWARE_RAN } from './shared-cache-gate'
// A routing flag, no visitor data: never makes a page per-visitor (#5012).
_registerFrameworkLocal(ROUTE_MIDDLEWARE_RAN)

/** Route-record field the generated route module sets (server graph only). */
interface OgRecord {
  og?: () => Promise<OgImage | undefined>
}

/**
 * Render the `og` component of the leaf route matching `path` to an SVG
 * string. Returns `null` when the path matches no route or the leaf route
 * declares no `og` export. Runs the route chain's loaders (with `request`
 * when given) so `data` is the same value the page itself renders with.
 *
 * @example
 * ```ts
 * const svg = await renderRouteOgSvg(routes, '/posts/hello')
 * ```
 */
export async function renderRouteOgSvg(
  routes: RouteRecord[],
  path: string,
  request?: Request,
): Promise<string | null> {
  if (!routeHasOg(routes, path)) return null
  return runWithRequestContext(async () => {
    const router = createRouter({ routes, mode: 'history', url: path }) as ReturnType<typeof createRouter> & {
      // `RouterInstance._loaderData` (router types.ts) — the internal type is
      // not exported from @pyreon/router's entry; the SSG entry reads the
      // same field.
      _loaderData: Map<RouteRecord, unknown>
      _initialGate: () => boolean
    }
    try {
      await preloadRoute(router, path, request)
    } catch (err) {
      // A redirect (from a guard or a loader): an image endpoint does not
      // redirect; there is no card for this path.
      if (getRedirectInfo(err)) return null
      // A guard's `notFound()`: no card (404 `no-store`), like the page.
      if (isNotFoundError(err)) return null
      throw err
    }
    // No card (the endpoint answers 404 `no-store`) when the route's guards
    // did not approve it (the page renders nothing), the path is in the
    // not-found state (a guard's or a loader's `notFound()`), or the route's
    // `search` refuses to be without a parameter.
    if (router._initialGate() || router.currentRoute().isNotFound === true || _searchProblem(path, routes) !== undefined) return null

    return renderOgSvgFromLoaded(routes, path, router._loaderData)
  })
}

/**
 * Like {@link renderRouteOgSvg}, but reuses loader data an existing render
 * already produced (the SSG entry passes its router's `_loaderData`, so a
 * route's loaders run ONCE per built path, not twice).
 * @internal
 */
export async function renderOgSvgFromLoaded(
  routes: RouteRecord[],
  path: string,
  loaderData: ReadonlyMap<RouteRecord, unknown>,
): Promise<string | null> {
  const resolved = resolveRoute(path, routes)
  const leaf = resolved.matched[resolved.matched.length - 1] as (RouteRecord & OgRecord) | undefined
  if (!leaf || resolved.isNotFound || typeof leaf.og !== 'function') return null
  const og = await loadOutsideRequest(() => leaf.og!())
  if (typeof og !== 'function') {
    throw new Error(
      `[Pyreon] The \`og\` export for "${path}" must be a component function returning <svg> JSX ` +
        `(got ${og === null ? 'null' : typeof og}).`,
    )
  }
  const markup = await renderToString(h(_appComponent(og), { path, params: resolved.params, data: loaderData.get(leaf) }))

  return normalizeSvg(markup, path)
}

function normalizeSvg(markup: string, path: string): string {
  const svg = cardMarkup(markup).trim()
  if (!/^<svg[\s>]/i.test(svg)) {
    throw new Error(
      `[Pyreon] The \`og\` export for "${path}" must render an <svg> root element ` +
        `(got "${svg.slice(0, 40)}…"). OG images are rasterized from SVG — wrap the card in ` +
        `<svg width="1200" height="630">…</svg>. HTML elements are not supported.`,
    )
  }
  // sharp/librsvg needs the SVG namespace; JSX authors routinely omit it.
  return /\sxmlns=/.test(svg.slice(0, svg.indexOf('>')))
    ? svg
    : svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
}

/** Whether the leaf route for `path` declares an `og` export. */
export function routeHasOg(routes: RouteRecord[], path: string): boolean {
  const resolved = resolveRoute(path, routes)
  const leaf = resolved.matched[resolved.matched.length - 1] as (RouteRecord & OgRecord) | undefined
  return !resolved.isNotFound && typeof leaf?.og === 'function'
}

/** A request does not wait longer for the cards of others: it is told to come back. */
const PATIENCE: Patience = { most: 100, wait: 10_000 }

/**
 * Runtime OG endpoint (`GET /_zero/og/<path>.png`) for SSR/ISR routes.
 * Auto-mounted by `createServer`. Responds with `s-maxage` +
 * `stale-while-revalidate` so a CDN caches and revalidates the image.
 */
export function createOgImageMiddleware(
  routes: RouteRecord[],
  config: RouteOgConfig & { revalidate?: number } = {},
): Middleware {
  const width = config.width ?? OG_DEFAULT_WIDTH
  const height = config.height ?? OG_DEFAULT_HEIGHT
  const ttl = config.revalidate ?? 3600

  return async (ctx) => {
    const pagePath = pagePathFromOgEndpoint(ctx.url.pathname)
    if (pagePath === null) return
    if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    const svg = await renderRouteOgSvg(routes, pagePath, ctx.req)
    if (svg === null) return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
    let png: Uint8Array
    try {
      png = await rasterizeOgSvg(svg, width, height, PATIENCE)
    } catch (error) {
      if (!(error instanceof NoTurn)) throw error

      return new Response('Service Unavailable', { status: 503, headers: { 'Retry-After': '5', 'Cache-Control': 'no-store' } })
    }
    // A shared cache sits AFTER the origin's gates: a `public` image rendered
    // for a request the page's middleware admitted (or from a loader that read
    // the caller's credentials) would be replayed by the CDN to everyone.
    // The page's own guard is such a gate.
    const personal =
      gateOrCredentialsDecided(ctx.req, ctx.locals) || resolveRoute(pagePath, routes).matched.some(hasRouteGate)

    return new Response(ctx.req.method === 'HEAD' ? null : new Uint8Array(png), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Content-Length': String(png.byteLength),
        'Cache-Control': personal
          ? 'private, no-store'
          : `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${ttl}`,
      },
    })
  }
}

/** Whether any route in the tree declares an `og` export. */
function anyRouteHasOg(routes: readonly RouteRecord[]): boolean {
  for (const r of routes) {
    if (typeof (r as RouteRecord & OgRecord).og === 'function') return true
    if (r.children && anyRouteHasOg(r.children)) return true
  }

  return false
}

/**
 * Wrap an SSR page handler so HTML responses for routes declaring `og`
 * carry `<meta property="og:image">` pointing at the runtime endpoint.
 * The URL is absolute: from `routeOg.siteUrl` when set, else from the
 * request's own origin. Streams pass through: bytes are held only until the
 * first `</head>`, then forwarded unbuffered.
 *
 * A host-derived URL is per-request data, so this wrapper must sit OUTSIDE
 * any shared response cache (`createServer` applies it to the final handler,
 * after ISR): a page stored with one request's `Host` in its `og:image` was
 * served to every later visitor. Returns `handler` itself when no route
 * declares `og`.
 * @internal
 */
export function withRouteOgMeta(
  handler: (req: Request) => Promise<Response>,
  routes: RouteRecord[],
  config: RouteOgConfig = {},
): (req: Request) => Promise<Response> {
  const width = config.width ?? OG_DEFAULT_WIDTH
  const height = config.height ?? OG_DEFAULT_HEIGHT
  if (!anyRouteHasOg(routes)) return handler
  const siteUrl = config.siteUrl

  return async (req) => {
    const res = await handler(req)
    if (!res.body || !(res.headers.get('content-type') ?? '').includes('text/html')) return res
    const url = new URL(req.url)
    if (!routeHasOg(routes, url.pathname)) return res
    const endpoint = ogEndpointPath(url.pathname)
    const href = siteUrl ? absoluteOgUrl(endpoint, siteUrl) : new URL(endpoint, url.origin).href
    const tags = ogMetaTags(href, width, height)
    const headers = new Headers(res.headers)
    headers.delete('content-length')

    return new Response(res.body.pipeThrough(headInjector(tags)), {
      status: res.status,
      statusText: res.statusText,
      headers,
    })
  }
}

function headInjector(tags: string): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let pending = ''
  let done = false

  return new TransformStream({
    transform(chunk, controller) {
      if (done) {
        controller.enqueue(chunk)
        return
      }
      pending += decoder.decode(chunk, { stream: true })
      if (/<\/head>/i.test(pending)) {
        done = true
        controller.enqueue(encoder.encode(injectOgMeta(pending, tags)))
        pending = ''
      }
    },
    flush(controller) {
      if (!done) controller.enqueue(encoder.encode(pending + decoder.decode()))
    },
  })
}

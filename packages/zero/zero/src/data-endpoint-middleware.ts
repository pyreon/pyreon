/**
 * Server-loader data endpoint (Phase 5) — auto-mounted by `createServer`
 * as `GET /_pyreon/data?path=<route-path>`.
 *
 * The single-fetch contract: on a client-side navigation to a route chain
 * containing `hasServerLoader` records, the router makes ONE request here;
 * this endpoint builds a per-request router at the path, runs ONLY the
 * chain's serverLoaders (isomorphic loaders run client-side — running
 * them here would double-fire their side effects) SERVER-SIDE with the real
 * request (cookies / auth headers flow — `LoaderContext.request` is set),
 * and returns the whole chain's data keyed by record path:
 *
 *   { "data": { "0": {...}, "1": {...} } }   // keyed by matched-chain index
 *
 * A server loader throwing `redirect()` returns `{ "redirect": { to,
 * status } }` (HTTP 200 — the CLIENT router performs the navigation;
 * a real 30x would make `fetch` follow it transparently and return the
 * target's HTML to a JSON consumer).
 *
 * Loader THROWS surface as HTTP 500 with a JSON error envelope — the
 * client treats it like a failed loader (route error boundary), same as
 * the SSR render path would.
 *
 * Middleware in front of the endpoint (app-wide, or the target page's route
 * middleware) can answer a data request before it runs; the pipeline hands
 * that answer to {@link dataRequestAnswer}, which turns it into the same
 * envelope (#5084).
 */
import type { RouteRecord, ServerLoadersResult } from '@pyreon/router'
import { createRouter, runServerLoaders, stringifyLoaderData } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { provideRequestLocals } from '@pyreon/server'
import { runWithRequestContext } from '@pyreon/runtime-server'

const DATA_PREFIX = '/_pyreon/data'

/**
 * The page path a data-endpoint request targets, in the ONE form both the
 * route-middleware gate (`routingPathname`) and the endpoint itself consume —
 * or `null` when the `path` parameter is not a page path a client router
 * produces.
 *
 * The gate used to re-parse the target with `new URL(target, base)`, while the
 * endpoint handed the raw string to the router. The two read different pages:
 * WHATWG parsing turns `//admin/report` into host `admin` + path `/report` and
 * `\` into `/`, and resolves `.`/`..` segments, whereas the router drops empty
 * segments and compares the rest verbatim. So `?path=//admin/report` skipped
 * `/admin/report`'s middleware and was then served `/admin/report`'s
 * serverLoader data.
 *
 * Canonical form: the pathname with runs of `/` collapsed (the router ignores
 * empty segments, so this never changes which route matches), then the query;
 * the fragment is dropped. Refused: a target that does not start with `/`, and
 * any `\`, control character, or `.`/`..` segment — a browser location never
 * contains them, so they are only ever a parser-differential probe.
 */
export function dataEndpointTarget(url: URL): string | null {
  const raw = url.searchParams.get('path')
  if (!raw || raw.charCodeAt(0) !== 47) return null
  const hashAt = raw.indexOf('#')
  const beforeHash = hashAt === -1 ? raw : raw.slice(0, hashAt)
  const queryAt = beforeHash.indexOf('?')
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  const query = queryAt === -1 ? '' : beforeHash.slice(queryAt)
  for (let i = 0; i < pathname.length; i++) {
    const c = pathname.charCodeAt(i)
    // `\` (92), C0 controls and DEL — WHATWG parsing rewrites or strips them.
    if (c === 92 || c < 32 || c === 127) return null
  }
  const segments = pathname.split('/').filter((s) => s.length > 0)
  if (segments.some((s) => s === '.' || s === '..')) return null
  // A trailing slash is kept (it is part of what the client asked for).
  const canonical =
    segments.length === 0 ? '/' : `/${segments.join('/')}${pathname.endsWith('/') ? '/' : ''}`

  return canonical + query
}

/** The pathname part of {@link dataEndpointTarget} (what route middleware matches). */
export function dataEndpointTargetPathname(url: URL): string | null {
  const target = dataEndpointTarget(url)
  if (target === null) return null
  const q = target.indexOf('?')

  return q === -1 ? target : target.slice(0, q)
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * Response headers that describe the gate's own answer (its body, its
 * caching), not the visitor: the envelope replaces them. Everything else —
 * `Set-Cookie` above all, `Vary`, `WWW-Authenticate` — is kept.
 */
const ENVELOPE_REPLACED_HEADERS = [
  'location',
  'content-type',
  'content-length',
  'content-encoding',
  'content-range',
  'transfer-encoding',
  'cache-control',
  'expires',
  'etag',
  'last-modified',
  'age',
  'accept-ranges',
]

/**
 * A middleware's answer to a data request, as the envelope the client router
 * understands (#5084). The router `fetch`es the data endpoint, so a raw 3xx is
 * followed to the target's HTML (`res.json()` then throws), and a 401 used to
 * surface as "data endpoint returned HTTP 401" in the route error boundary
 * while a full page load showed the gate's own answer.
 *
 * - A redirect (301/302/303/307/308 with a `Location`) →
 *   `{ redirect: { to, status } }`, what a server loader's `redirect()`
 *   already produces. `to` is the `Location` resolved against the PAGE url
 *   (the URL the gate saw): a router path when it stays on this origin under
 *   `base`; an absolute URL otherwise, which the client loads as a document
 *   (a cross-origin sign-in page, a same-origin path outside the app). A
 *   target that names the data endpoint itself (a middleware that built it
 *   from `ctx.req.url`), or a query parameter holding one (`next=`), is
 *   rewritten to the page it serves: the internal URL never reaches the
 *   address bar. A non-http(s) target is not followed.
 * - Anything else (401, 403, 404, 429, a maintenance page) →
 *   `{ document: true }`: the client loads the page as a document and the
 *   visitor sees the same answer a full page load gets. The router never
 *   document-loads the URL already on screen (a cold start or a revalidate
 *   would reload forever); it shows the reason in the route error boundary. An error status (4xx/5xx) is
 *   KEPT, so logs, metrics and "the data endpoint refuses this visitor" stay
 *   true at the HTTP layer; the client reads the envelope before the status.
 *
 * A redirect envelope (and any non-error answer) is HTTP 200. Always
 * `Cache-Control: private, no-store` (it is this visitor's answer; the
 * gate's own caching headers describe a different body), the gate's other
 * headers kept (`Set-Cookie` survives), no body for HEAD.
 */
export function dataRequestAnswer(res: Response, page: URL, base: string, head: boolean): Response {
  const location = res.headers.get('location')
  const to = REDIRECT_STATUSES.has(res.status) && location !== null ? redirectTarget(location, page, base) : null
  const body = to === null ? '{"document":true}' : JSON.stringify({ redirect: { to, status: res.status } })
  const headers = new Headers(res.headers)
  for (const name of ENVELOPE_REPLACED_HEADERS) headers.delete(name)
  headers.set('Content-Type', 'application/json')
  headers.set('Cache-Control', 'private, no-store')
  // The gate's body is replaced; release it.
  void res.body?.cancel().catch(() => {})

  const status = to === null && res.status >= 400 && res.status <= 599 ? res.status : 200

  return new Response(head ? null : body, { status, headers })
}

const isHttp = (url: URL): boolean => url.protocol === 'http:' || url.protocol === 'https:'

/** The router-facing target of a gate's `Location`, or `null` to load the page as a document instead. */
function redirectTarget(location: string, page: URL, base: string): string | null {
  let url: URL
  try {
    url = new URL(location, page)
  } catch {
    return null
  }
  if (!isHttp(url)) return null
  // The endpoint URL itself (a middleware that rebuilt `ctx.req.url`: a
  // scheme or canonical-host redirect) → the page it serves, on that origin.
  const own = dataUrlPage(url, base)
  if (own === undefined) return null
  if (own !== null) url = own
  // `next=<the data URL>` (a middleware that read `ctx.req.url`) → the page.
  // Only that pair is rewritten; the rest of the query keeps its encoding.
  url.search = rewriteDataUrlParams(url.search, page, base)
  if (url.origin !== page.origin) return url.href
  const inBase = base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`)
  if (!inBase) return url.href
  const path = base === '' ? url.pathname : url.pathname.slice(base.length) || '/'

  return path + url.search + url.hash
}

/** `search` with each parameter whose value is a data-endpoint URL replaced by its page; other pairs untouched. */
function rewriteDataUrlParams(search: string, page: URL, base: string): string {
  if (search.length <= 1) return search
  const pairs = search.slice(1).split('&')
  let changed = false
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i] as string
    const eq = pair.indexOf('=')
    if (eq === -1) continue
    let value: string
    let ref: URL
    try {
      value = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '))
      ref = new URL(value, page)
    } catch {
      continue
    }
    if (!isHttp(ref)) continue
    const served = dataUrlPage(ref, base)
    if (served === null) continue
    const replacement = served === undefined ? page : served
    const text = /^https?:/i.test(value) ? replacement.href : replacement.pathname + replacement.search
    pairs[i] = `${pair.slice(0, eq)}=${encodeURIComponent(text)}`
    changed = true
  }

  return changed ? `?${pairs.join('&')}` : search
}

/**
 * `null` when `url` is not a data-endpoint URL, the page it serves (on the
 * same origin) when it is, `undefined` when it is one with no valid page.
 */
function dataUrlPage(url: URL, base: string): URL | null | undefined {
  const pathname = base !== '' && url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length) : url.pathname
  if (pathname !== DATA_PREFIX) return null
  const target = dataEndpointTarget(url)

  return target === null ? undefined : new URL(base + target, url.origin)
}

export function createDataEndpointMiddleware(routes: RouteRecord[]): Middleware {
  return async (ctx) => {
    if (ctx.url.pathname !== DATA_PREFIX) return
    if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    // HEAD: the GET answer's status and headers, no body.
    if (ctx.req.method === 'HEAD') {
      const res = await answerDataRequest(routes, ctx)
      void res.body?.cancel().catch(() => {})
      return new Response(null, { status: res.status, headers: res.headers })
    }

    return answerDataRequest(routes, ctx)
  }
}

async function answerDataRequest(routes: RouteRecord[], ctx: MiddlewareContext): Promise<Response> {
  // The SAME normalised target the route-middleware gate matched
  // (`routingPathname` → `dataEndpointTargetPathname`), so the page whose
  // middleware ran is the page whose loaders run.
  const path = dataEndpointTarget(ctx.url)
  if (path === null) {
    return new Response(JSON.stringify({ error: 'missing or invalid path' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  return runWithRequestContext(async () => {
    // Created inside the render frame, never the handler's (#5012).
    const router = createRouter({ routes, mode: 'history', url: path })
    provideRequestLocals(ctx.locals)
    let result: ServerLoadersResult
    try {
      // Runs ONLY serverLoaders (not isomorphic loaders — those run
      // client-side; running them here would double-fire side effects),
      // keyed by matched-chain index (path-keying collided layout+index —
      // review findings C + F).
      result = await runServerLoaders(router, path, ctx.req)
    } catch {
      return new Response(JSON.stringify({ error: 'loader failed' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (result.kind === 'redirect') {
      return new Response(
        JSON.stringify({ redirect: { to: result.to, status: result.status } }),
        { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } },
      )
    }
    // A server loader threw `notFound()` — the client router renders the
    // not-found page for this navigation (a payload, like a redirect).
    if (result.kind === 'notFound') {
      return new Response('{"notFound":true}', {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    }
    // `stringifyLoaderData` is the SAFE serializer (cycle detection with a
    // named path, function/symbol drops, `</script>` escaping). The keys
    // are matched-chain indices (numbers stringify cleanly).
    const body = `{"data":${stringifyLoaderData(result.data)}}`

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        // Per-request data — never cacheable by default.
        'Cache-Control': 'no-store',
      },
    })
  })
}

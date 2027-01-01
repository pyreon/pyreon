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
 * A chain with route middleware and no server loader makes the same request
 * with `&gate=1` (`hasServerMiddleware`): what the middleware lets through is
 * answered with `{ "data": {} }`, and no guard runs here.
 *
 * A server loader throwing `redirect()` returns `{ "redirect": { to,
 * status } }` (HTTP 200 — the CLIENT router performs the navigation;
 * a real 30x would make `fetch` follow it transparently and return the
 * target's HTML to a JSON consumer).
 *
 * The target route's guards (`beforeEnter`, global guards) and route
 * middleware run BEFORE any server loader, as they do for the page itself
 * (`runServerLoaders`), after the route's lazy `search` resolved: the
 * endpoint is reachable directly, so data the page would not render is never
 * answered here. A guard that cancels answers HTTP 403
 * `{ "error": "navigation denied" }`; a guard that throws `notFound()`
 * answers 404 `{ "error": "not found" }` (the client router cancels the
 * navigation on either, as for a client guard returning false); a guard
 * redirect answers the redirect envelope. A guard's `notFound()` with a
 * not-found page above the denier (#5114) answers 404 with that page's data
 * and `at`, the path the page is looked up for: a browser whose own guards
 * chose the same page renders it with that data, any other cancels.
 *
 * Loader, guard or preparation THROWS (a lazy `search` chunk that
 * failed to load is the preparation) surface as HTTP 500 with a JSON error
 * envelope and no data; on the client the navigation fails (`push()` rejects
 * naming the status) and the target never commits. The error is logged and
 * reported to `onError`. Every answer carries `Cache-Control: no-store`.
 *
 * Middleware in front of the endpoint (app-wide, or the target page's route
 * middleware) can answer a data request before it runs; the pipeline hands
 * that answer to {@link dataRequestAnswer}, which turns it into an envelope
 * (#5084): a redirect becomes `{ redirect }`, any other answer (a 401/403
 * page) `{ document: true }`.
 */
import type { RouteRecord, ServerLoadersResult } from '@pyreon/router'
import { _logFailure } from '@pyreon/core/internal'
import { createRouter, runServerLoaders, stringifyLoaderData } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { _redirectForRouter } from '@pyreon/router/internal'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { provideRequestLocals } from '@pyreon/server'
import { _canonicalPathname, _logSafe, _withRequestCookies } from '@pyreon/server/internal'
import { _isSharedCacheHeader } from '@pyreon/runtime-server/internal'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { _linkVisitorRequest } from './visitor-request'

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
 * Canonical form: the pathname as every page request has it (the one
 * normaliser, `_canonicalPathname`: runs of `/` collapsed, encoded unreserved
 * characters decoded; neither changes which page matches), then the query;
 * the fragment is dropped, and the result parsed once as a URL (what the
 * router, the guards and the server loader all read). Refused: a target that
 * does not start with `/`; a control character or a trailing space anywhere
 * (URL parsing drops them, so the guard and the loader would read different
 * queries); a `\` or a `.`/`..` segment (also as `%2e`) in the pathname — a
 * browser location never contains them, so they are only ever a
 * parser-differential probe.
 */
export function dataEndpointTarget(url: URL): string | null {
  return canonicalPagePath(url.searchParams.get('path'))
}

/**
 * The route the client navigates FROM (`from`, sent by the client router), in
 * the same canonical form as the target, or `undefined` when absent or not a
 * page path a client router produces (the guards then see the START route).
 * Client-supplied and advisory: it shapes navigation-UX guards only and never
 * changes which loaders run.
 */
export function dataEndpointFrom(url: URL): string | undefined {
  const raw = url.searchParams.get('from')
  // Stricter than the target: a client router never sends an empty segment,
  // so `//x` is refused rather than collapsed.
  if (raw === null || /^[^?#]*\/\//.test(raw)) return undefined
  return canonicalPagePath(raw) ?? undefined
}

// oxlint-disable-next-line no-control-regex -- refusing control characters is the point
const UNPARSEABLE = /[\u0000-\u001f\u007f]/
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i

function canonicalPagePath(raw: string | null): string | null {
  if (!raw || raw.charCodeAt(0) !== 47) return null
  const hashAt = raw.indexOf('#')
  const beforeHash = hashAt === -1 ? raw : raw.slice(0, hashAt)
  // URL parsing drops C0 controls (TAB, LF, CR) and DEL, and a trailing
  // space: the router would read one query and the loader another (#5143).
  // A browser percent-encodes them, so a raw one is only ever a probe.
  if (UNPARSEABLE.test(beforeHash) || beforeHash.endsWith(' ')) return null
  const queryAt = beforeHash.indexOf('?')
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  // `\` (WHATWG parsing turns it into `/`).
  if (pathname.includes('\\')) return null
  // `.`/`..` segments, also percent-encoded (`%2e` resolves like `.`).
  if (pathname.split('/').some((s) => DOT_SEGMENT.test(s))) return null
  // The form a page request has when middleware and the router read it
  // (`canonical-path.ts`); a trailing slash is kept.
  const canonical = _canonicalPathname(pathname)
  // Parsed ONCE, as the page URL every reader gets: the gate's `ctx.url`,
  // the router (guards, `useRoute`, the loader context) and the server
  // loader's `request` all read this pathname and query.
  const url = new URL(canonical + (queryAt === -1 ? '' : beforeHash.slice(queryAt)), 'http://page.invalid')

  return url.pathname + url.search
}

/** The pathname part of {@link dataEndpointTarget} (what route middleware matches). */
export function dataEndpointTargetPathname(url: URL): string | null {
  const target = dataEndpointTarget(url)
  if (target === null) return null
  const q = target.indexOf('?')

  return q === -1 ? target : target.slice(0, q)
}

export const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * Response headers that describe the gate's own answer (its body, its
 * caching), not the visitor: the envelope replaces them. Everything else —
 * `Set-Cookie` above all, `Vary`, `WWW-Authenticate` — is kept.
 */
export const ENVELOPE_REPLACED_HEADERS = [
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
  const to =
    REDIRECT_STATUSES.has(res.status) && location !== null
      ? gateRedirectTarget(location, page, base, (url) => dataUrlPage(url, base))
      : null
  const body = to === null ? '{"document":true}' : JSON.stringify({ redirect: { to, status: res.status } })
  const headers = envelopeHeaders(new Headers(res.headers))
  // The gate's body is replaced; release it.
  void res.body?.cancel().catch(() => {})

  const status = to === null && res.status >= 400 && res.status <= 599 ? res.status : 200

  return new Response(head ? null : body, { status, headers })
}

const isHttp = (url: URL): boolean => url.protocol === 'http:' || url.protocol === 'https:'

/**
 * Which internal endpoint URL a gate's redirect may name, and the page it
 * stands for: `null` when `url` is not one, the page (on `url`'s origin) when
 * it is, `undefined` when it is one with no valid page.
 */
export type InternalUrlPage = (url: URL) => URL | null | undefined

/**
 * The router-facing target of a gate's `Location`, or `null` when it cannot
 * be followed (not http(s), or an internal endpoint with no page). Shared by
 * the data endpoint (#5084) and action requests: `Location` is resolved
 * against the PAGE; a target that IS an internal endpoint URL, and a query
 * parameter holding one (`next=`), become the page they stand for, so the
 * internal URL never reaches the address bar; a target on this origin under
 * `base` becomes a router path, anything else stays absolute.
 *
 * @internal
 */
export function gateRedirectTarget(location: string, page: URL, base: string, internalPage: InternalUrlPage): string | null {
  let url: URL
  try {
    url = new URL(location, page)
  } catch {
    return null
  }
  if (!isHttp(url)) return null
  // The endpoint URL itself (a middleware that rebuilt `ctx.req.url`: a
  // scheme or canonical-host redirect) → the page it serves, on that origin.
  const own = internalPage(url)
  if (own === undefined) return null
  if (own !== null) url = own
  // `next=<the endpoint URL>` (a middleware that read `ctx.req.url`) → the
  // page. Only that pair is rewritten; the rest of the query keeps its encoding.
  url.search = rewriteInternalUrlParams(url.search, page, internalPage)
  if (url.origin !== page.origin) return url.href
  const inBase = base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`)
  if (!inBase) return url.href
  const path = base === '' ? url.pathname : url.pathname.slice(base.length) || '/'

  return path + url.search + url.hash
}

/** `search` with each parameter whose value is an internal endpoint URL replaced by its page; other pairs untouched. */
function rewriteInternalUrlParams(search: string, page: URL, internalPage: InternalUrlPage): string {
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
      // A word (`next=account`) is the app's own value, not the path `/account`.
      if (!/^(?:[/?]|https?:)/i.test(value)) continue
      ref = new URL(value, page)
    } catch {
      continue
    }
    if (!isHttp(ref)) continue
    const served = internalPage(ref)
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

/**
 * The request a server loader sees on a data request: the PAGE's URL (the
 * app's base, then the target as the client wrote it, repeated keys and all)
 * with the visitor's method, headers (cookies, auth) and abort signal. A
 * full page load of the same URL gives the loader that request, so the data
 * a client navigation shows is the data SSR renders (#5095). Middleware
 * still tells the two apart (`dataRequestOf(ctx)`). It is linked to the
 * visitor's request and carries what the runtime attached to it (the socket
 * address, Cloudflare's `cf`): `_linkVisitorRequest`. The headers a browser
 * sets for a `fetch` stay the fetch's own: `Accept`, `Sec-Fetch-*` and
 * `Referer` differ from a page load's.
 */
function pageRequest(req: Request, path: string): Request {
  const endpoint = new URL(req.url)
  const base = endpoint.pathname.endsWith(DATA_PREFIX) ? endpoint.pathname.slice(0, -DATA_PREFIX.length) : ''
  const page = new Request(new URL(base + path, endpoint.origin), { method: req.method, headers: req.headers, signal: req.signal })
  // The same visitor: state the middleware keyed by `req` (the session, the
  // verified preview mark) is found from `page` too (#5173).
  _linkVisitorRequest(page, req)

  return page
}

/** An answer of this endpoint: JSON, never cacheable (per-request data). */
const json = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } })

export function createDataEndpointMiddleware(routes: RouteRecord[], base = ''): Middleware {
  return async (ctx) => {
    if (ctx.url.pathname !== DATA_PREFIX) return
    if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } })
    }
    const res = frameworkAnswer(await answerDataRequest(routes, ctx, base), ctx.headers)
    // HEAD: the GET answer's status and headers, no body.
    if (ctx.req.method === 'HEAD') {
      void res.body?.cancel().catch(() => {})
      return new Response(null, { status: res.status, headers: res.headers })
    }

    return res
  }
}

/**
 * A JSON answer zero builds for a framework caller (the data endpoint's
 * answer and gate envelope, an action answer and its gate envelope), with
 * the headers the request's middleware set (`ctx.headers`), as a full page
 * load sends them: a session the middleware rotated or a loader or action
 * wrote (`Set-Cookie`) reaches the visitor (#5173, #5176), and so do CORS,
 * `Server-Timing` and the app's own headers. The answer's own headers win;
 * what describes a body or its caching is dropped ({@link envelopeHeaders});
 * each cookie goes out once, the answer's own winning over the middleware's
 * for the same name, domain and path.
 *
 * @internal
 */
export function frameworkAnswer(res: Response, headers: Headers): Response {
  const out = new Headers()
  headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') out.set(name, value)
  })
  res.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie') out.set(name, value)
  })
  for (const cookie of res.headers.getSetCookie()) out.append('set-cookie', cookie)
  const answer = new Response(res.body, { status: res.status, statusText: res.statusText, headers: envelopeHeaders(out) })

  return _withRequestCookies(answer, headers)
}

/**
 * Drops from `headers` what must never reach a framework caller's JSON
 * answer (a data request's, an action request's): what describes another
 * body or its caching ({@link ENVELOPE_REPLACED_HEADERS}) and every header
 * that grants a shared cache permission over `Cache-Control`
 * (`CDN-Cache-Control`, `Surrogate-Control`, …), which Cloudflare and Fastly
 * obey over `Cache-Control`. `Set-Cookie`, `Vary`, `WWW-Authenticate` and
 * the rest stay. The one list both envelopes use.
 *
 * @internal
 */
export function dropEnvelopeHeaders(headers: Headers): Headers {
  for (const name of ENVELOPE_REPLACED_HEADERS) headers.delete(name)
  const shared: string[] = []
  headers.forEach((_value, name) => {
    if (_isSharedCacheHeader(name.toLowerCase())) shared.push(name)
  })
  for (const name of shared) headers.delete(name)

  return headers
}

/**
 * The headers of every answer of this endpoint (a gate's envelope, a loader
 * answer): a JSON body for THIS visitor, never stored by any cache
 * ({@link dropEnvelopeHeaders}, then `Cache-Control: private, no-store`): the
 * answer can hold session data.
 */
function envelopeHeaders(headers: Headers): Headers {
  dropEnvelopeHeaders(headers)
  headers.set('Content-Type', 'application/json')
  headers.set('Cache-Control', 'private, no-store')

  return headers
}

async function answerDataRequest(routes: RouteRecord[], ctx: MiddlewareContext, base: string): Promise<Response> {
  // The SAME normalised target the route-middleware gate matched
  // (`routingPathname` → `dataEndpointTargetPathname`), so the page whose
  // middleware ran is the page whose loaders run.
  const path = dataEndpointTarget(ctx.url)
  if (path === null) return json('{"error":"missing or invalid path"}', 400)

  // The request passed the page's middleware, and that is all this one asks for
  // (a chain without a server loader). Its guards run in the browser: one that
  // needs the browser could not decide here.
  if (ctx.url.searchParams.get('gate') === '1') return json('{"data":{}}')

  // The PAGE request, as on a full page load of it: the server loader's
  // `request` and `currentRequest()` in anything it calls (#5143).
  const request = pageRequest(ctx.req, path)

  return runWithRequestContext(async () => {
    // Created inside the render frame, never the handler's (#5012).
    // `guardNotFound`: as the page render, a guard's `notFound()` answers the
    // data of the not-found page above it (#5114), in one run of the steps.
    const router = createRouter({
      routes,
      mode: 'history',
      url: path,
      guardNotFound: guardNotFoundPages(),
    })
    provideRequestLocals(ctx.locals)
    /**
     * A failure: logged (constant format string; the path is request text),
     * reported, and answered with WHICH step failed (`failed`), so a client
     * revalidate tells a loader failure (the guards approved: it keeps the
     * data on screen) from a refusal (#5143).
     */
    const failed = (err: unknown, step: string, kind: 'loader' | 'preparation' | 'guard'): Response => {
      _logFailure('[Pyreon] Data endpoint failed for %s (%s):', _logSafe(path), step, err)
      ctx.reportError?.(err, 'render')
      return json(JSON.stringify({ error: `${step} failed`, failed: kind }), 500)
    }
    let result: ServerLoadersResult
    try {
      // Runs ONLY serverLoaders (not isomorphic loaders — those run
      // client-side; running them here would double-fire side effects),
      // keyed by matched-chain index (path-keying collided layout+index —
      // review findings C + F). Called synchronously after `createRouter`,
      // so the guards see `from`.
      result = await runServerLoaders(router, path, request, { from: dataEndpointFrom(ctx.url) })
    } catch (err) {
      // runServerLoaders reports a guard's or the preparation's failure as a
      // result, so what reaches here failed after the guards: a server loader.
      return failed(err, 'loader', 'loader')
    }
    // The route's lazy `search` did not load: nothing ran.
    if (result.kind === 'prepareError') return failed(result.error, 'route preparation', 'preparation')
    // The target's guards or route middleware threw.
    if (result.kind === 'guardError') return failed(result.error, 'guard or middleware', 'guard')
    // The guards did not approve it: no loader ran. A guard's `notFound()`
    // is a bare 404, never a not-found page; the client router cancels the
    // navigation on 403 and 404.
    if (result.kind === 'denied') {
      return result.status === 404 ? json('{"error":"not found"}', 404) : json('{"error":"navigation denied"}', 403)
    }
    if (result.kind === 'redirect') {
      return json(JSON.stringify({ redirect: { to: _redirectForRouter(result.to, base), status: result.status } }))
    }
    // A server loader threw `notFound()` — the client router renders the
    // not-found page for this navigation (a payload, like a redirect).
    if (result.kind === 'notFound') return json('{"notFound":true}')

    // `stringifyLoaderData` is the SAFE serializer (cycle detection with a
    // named path, function/symbol drops, `</script>` escaping). The keys
    // are matched-chain indices (numbers stringify cleanly).
    const data = `"data":${stringifyLoaderData(result.data)}`
    // A guard's not-found page (#5114): 404, so a client that did not choose
    // the same page (or predates it) cancels, as for the bare 404.
    if (result.at !== undefined) return json(`{"error":"not found","at":${JSON.stringify(result.at)},${data}}`, 404)

    return json(`{${data}}`)
  }, { request })
}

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
 * The target route's guards (`beforeEnter`, global guards) and route
 * middleware run BEFORE any server loader, as they do for the page itself
 * (`runServerLoaders`): the endpoint is reachable directly, so data the page
 * would not render is never answered here. A guard that cancels answers HTTP
 * 403 `{ "error": "navigation denied" }`; a guard that throws `notFound()`
 * answers 404 `{ "error": "not found" }` (the client router cancels the
 * navigation on either, as for a client guard returning false); a guard
 * redirect answers the redirect envelope.
 *
 * Loader or guard THROWS surface as HTTP 500 with a JSON error envelope and no
 * data; on the client it goes to the router's `onError` like a failing local
 * loader, and without one the navigation rejects naming the status. The error is logged and reported to
 * `onError`. Every answer carries `Cache-Control: no-store`.
 */
import type { RouteRecord, ServerLoadersResult } from '@pyreon/router'
import { createRouter, runServerLoaders, stringifyLoaderData } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { provideRequestLocals } from '@pyreon/server'
import { _logSafe } from '@pyreon/server/internal'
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

function canonicalPagePath(raw: string | null): string | null {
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


export function createDataEndpointMiddleware(routes: RouteRecord[]): Middleware {
  return async (ctx) => {
    if (ctx.url.pathname !== DATA_PREFIX) return
    if (ctx.req.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } })
    }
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
      /** An answer of this endpoint: JSON, never cacheable (per-request data). */
      const json = (body: string, status = 200): Response =>
        new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
      /** A failure: logged (constant format string; the path is request text) and reported. */
      const failed = (err: unknown, step: string): Response => {
        // oxlint-disable-next-line no-console
        console.error('[Pyreon] Data endpoint failed for %s (%s):', _logSafe(path), step, err)
        ctx.reportError?.(err, 'render')
        return json(JSON.stringify({ error: `${step} failed` }), 500)
      }
      let result: ServerLoadersResult
      try {
        // Runs ONLY serverLoaders (not isomorphic loaders — those run
        // client-side; running them here would double-fire side effects),
        // keyed by matched-chain index (path-keying collided layout+index —
        // review findings C + F).
        result = await runServerLoaders(router, path, ctx.req, { from: dataEndpointFrom(ctx.url) })
      } catch (err) {
        // runServerLoaders reports a guard's failure as a result, so what
        // reaches here failed after the guards: a server loader.
        return failed(err, 'loader')
      }
      // The target's guards or route middleware threw.
      if (result.kind === 'guardError') return failed(result.error, 'guard or middleware')
      // The guards did not approve it: no loader ran. A guard's `notFound()`
      // is a bare 404, never a not-found page; the client router cancels the
      // navigation on 403 and 404.
      if (result.kind === 'denied') {
        return result.status === 404
          ? json('{"error":"not found"}', 404)
          : json('{"error":"navigation denied"}', 403)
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
}

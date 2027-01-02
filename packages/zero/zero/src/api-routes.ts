import { apiFilePathToPattern, isApiRoute } from '@pyreon/compiler/fs-route-convention'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _canonicalPathname, _readMiddlewareAnswer } from '@pyreon/server/internal'
import { compareApiRoutePatterns } from './api-route-order'
import { jsStringLiteral } from './codegen-literal'
import { _withOnDemandLookup, type OnDemandLookup } from './on-demand-lookup'

// ─── Types ───────────────────────────────────────────────────────────────────

/** HTTP methods supported by API routes. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'

/** Context passed to API route handlers. */
export interface ApiContext {
  /** The incoming request. */
  request: Request
  /** Parsed URL. */
  url: URL
  /** URL path. */
  path: string
  /** Dynamic route parameters (e.g., { id: "123" }). */
  params: Record<string, string>
  /** Request headers. */
  headers: Headers
}

/** An API route handler function. */
export type ApiHandler = (ctx: ApiContext) => Response | Promise<Response>

/** An API route module — exports named HTTP method handlers. */
export interface ApiRouteModule {
  GET?: ApiHandler
  POST?: ApiHandler
  PUT?: ApiHandler
  PATCH?: ApiHandler
  DELETE?: ApiHandler
  HEAD?: ApiHandler
  OPTIONS?: ApiHandler
}

/** A registered API route entry. */
export interface ApiRouteEntry {
  /** URL pattern (e.g., "/api/posts/:id"). */
  pattern: string
  /** The route module with method handlers. */
  module: ApiRouteModule
}

// ─── Pattern matching ────────────────────────────────────────────────────────

/**
 * A name of a pattern as the canonical path of a request writes it: `café` is
 * `caf%C3%A9`, `a b` is `a%20b`, and `@acme` stays `@acme`.
 */
function nameInPath(name: string): string {
  const path = `/${name.normalize('NFC').replace(/[?#\\]/g, encodeURIComponent)}`

  return _canonicalPathname(new URL(path, 'http://localhost').pathname).slice(1)
}

/**
 * Match a URL path against an API route pattern.
 * Returns extracted params or null if no match.
 *
 * An API route has ONE address, the text that middleware reads in `ctx.url.pathname`.
 * A page has more, and middleware runs for each (`_otherSpellings`).
 */
export function matchApiRoute(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)
  const params: Record<string, string> = {}

  // A param NAME comes from the route pattern (file-based route like
  // `[__proto__].ts`) — developer-controlled, so this is defense-in-depth
  // rather than an attacker vector, but assigning `params['__proto__'] =
  // …` still mutates the result object's prototype instead of setting a
  // param. Skip the dangerous names (consistent with reconcile / i18n
  // deepMerge guards) so a stray route name can't pollute.
  const isUnsafeParam = (name: string): boolean =>
    name === '__proto__' || name === 'constructor' || name === 'prototype'

  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i]
    if (!pp) continue

    // Catch-all: :param*
    if (pp.endsWith('*')) {
      const paramName = pp.slice(1, -1)
      if (!isUnsafeParam(paramName)) params[paramName] = pathParts.slice(i).join('/')
      return params
    }

    // No more path segments
    if (i >= pathParts.length) return null

    // Dynamic segment: :param
    if (pp.startsWith(':')) {
      const paramName = pp.slice(1)
      if (!isUnsafeParam(paramName)) params[paramName] = pathParts[i]!
      continue
    }

    // Static segment
    const part = pathParts[i]!
    if (pp !== part && !(part.includes('%') && nameInPath(pp) === part)) return null
  }

  return patternParts.length === pathParts.length ? params : null
}

// ─── Middleware ───────────────────────────────────────────────────────────────

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

/**
 * Create a middleware that dispatches API route requests.
 * API routes are matched by URL pattern and HTTP method.
 *
 * `onDemand` is internal: the page lookup that `revalidateHandler` asks.
 */
export function createApiMiddleware(routes: ApiRouteEntry[], onDemand?: OnDemandLookup): Middleware {
  return async (ctx: MiddlewareContext) => {
    for (const route of routes) {
      // PATHNAME, not `ctx.path`: that carries the query string, so
      // `/api/posts?page=2` matched nothing and `/api/users/5?x=1` handed
      // the handler `id = "5?x=1"`.
      const params = matchApiRoute(route.pattern, ctx.url.pathname)
      if (!params) continue

      const method = ctx.req.method.toUpperCase() as HttpMethod
      // HEAD is GET without a body (RFC 9110 §9.3.2): serve it from the GET
      // handler rather than 405 a route that plainly answers GET.
      const handler =
        route.module[method] ??
        (method === 'HEAD' ? route.module.GET : undefined)

      if (!handler) {
        // Route matched but method not supported
        const allowed = HTTP_METHODS.filter((m) => route.module[m]).join(', ')
        return new Response(null, {
          status: 405,
          headers: {
            Allow: allowed,
            'Content-Type': 'application/json',
          },
        })
      }

      const apiContext: ApiContext = {
        request: ctx.req,
        url: ctx.url,
        path: ctx.path,
        params,
        headers: ctx.req.headers,
      }
      const answer = await handler(_withOnDemandLookup(apiContext, onDemand))

      return _readMiddlewareAnswer(answer, handler, () => `The ${method} handler of API route "${route.pattern}"`)
    }
  }
}

// ─── Virtual module generation ───────────────────────────────────────────────

// `isApiRoute` (a `.ts`/`.js` file inside the TOP-LEVEL `api/` directory —
// nested `posts/api/x.ts` is a PAGE route) and `apiFilePathToPattern` are the
// fs-route CONVENTION — single-sourced from
// `@pyreon/compiler/fs-route-convention` (a pure, dependency-free subpath; it
// does NOT pull the compiler barrel / TypeScript API) so this router and the
// project scanner (`@pyreon/compiler` `generateContext`) can never drift.
// The bodies over there are byte-behavior-identical ports of the functions
// that lived here; this file's tests keep running against the re-exports and
// `fs-route-convention-parity.test.ts` asserts IDENTITY. Do NOT reintroduce
// local copies.
export { apiFilePathToPattern, isApiRoute }

/**
 * Generate a virtual module that exports API route entries.
 * Each entry maps a URL pattern to a module with HTTP method handlers.
 */
export function generateApiRouteModule(files: string[], routesDir: string): string {
  // Windows: normalize at the boundary (see fs-router `toPosixPath`).
  routesDir = routesDir.replace(/\\/g, '/')
  const apiFiles = files.map((f) => f.replace(/\\/g, '/')).filter(isApiRoute)

  if (apiFiles.length === 0) {
    return 'export const apiRoutes = []\n'
  }

  const imports: string[] = []
  const entries: string[] = []

  // The dispatcher takes the FIRST matching entry, so emit order IS
  // precedence. Directory-read order put `api/[...path].ts` ahead of every
  // sibling and let `api/posts/[id].ts` capture `/api/posts/new`.
  const ordered = apiFiles
    .map((file) => ({ file, pattern: apiFilePathToPattern(file) }))
    .sort((a, b) => compareApiRoutePatterns(a.pattern, b.pattern))

  for (let i = 0; i < ordered.length; i++) {
    const name = `_api${i}`
    const { file, pattern } = ordered[i]!
    const fullPath = `${routesDir}/${file}`

    imports.push(`import * as ${name} from ${jsStringLiteral(fullPath)}`)
    entries.push(`  { pattern: ${JSON.stringify(pattern)}, module: ${name} }`)
  }

  return [...imports, '', 'export const apiRoutes = [', entries.join(',\n'), ']'].join('\n')
}


/**
 * The request pipeline in front of a zero page render — shared by the
 * production `createServer` AND the `vite dev` middleware, so a request sees
 * the same middleware in both. Before this module, dev dispatched only fs API
 * routes: server actions (`/_zero/actions/*`), the single-fetch data endpoint
 * (`/_pyreon/data`), server-island fragments, route middleware and the
 * entry's own `middleware` (security headers, auth) existed ONLY in
 * production.
 *
 * Kept free of the SSR handler / ISR / Vite so the dev server can load it
 * through its SSR module graph (`@pyreon/zero/pipeline`) without the rest of
 * the server package — and so the action / island registries it reads are
 * the same instances the user's route modules register into.
 */
import { _holdEventStream, _openHandlerScope, type HandlerScope } from '@pyreon/runtime-server/internal'
import type { RouteRecord } from '@pyreon/router'
import { resolveRoute } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _withRequestCookies } from '@pyreon/server/internal'
import type { CreateActionMiddlewareOptions } from './actions-core'
import { _actionDeclaringRoute, _isKnownAction, createActionMiddleware, resolveActionOptions } from './actions-core'
import { ACTION_QUERY_PARAM } from './form'
import { _markDataRequest } from './data-request'
import { ROUTE_GATE_TAG } from './route-gate'
import { actionGateAnswer, actionGateRequest } from './action-gate'
import { ACTION_ANSWER_HEADER } from './action-wire'
import { createFormActionMiddleware } from './form-actions-server'
import type { ApiRouteEntry } from './api-routes'
import { createApiMiddleware, matchApiRoute } from './api-routes'
import {
  createDataEndpointMiddleware,
  dataEndpointTarget,
  dataEndpointTargetPathname,
  dataRequestAnswer,
  frameworkAnswer,
} from './data-endpoint-middleware'
import { createLocaleMiddleware } from './locale-negotiation'
import { createOgImageMiddleware } from './og-route'
import { _markRouteMiddlewareRan } from './shared-cache-gate'
import { pagePathFromOgEndpoint } from './og-route-shared'
import { createServerIslandMiddleware, FRAGMENT_PREFIX, fragmentPage } from './server-islands-middleware'
import type { ServerIslandSignatureOptions } from './server-island-token'
import {
  createIslandMintMiddleware,
  createIslandSigner,
  hasSharedIslandSecret,
} from './server-island-token'
import type { RouteMiddlewareEntry, ZeroConfig } from './types'

export const DATA_ENDPOINT = '/_pyreon/data'

export interface RequestPipelineOptions {
  routes: RouteRecord[]
  config: ZeroConfig
  /** The server entry's own middleware (`createServer({ middleware })`). */
  middleware?: Middleware[]
  routeMiddleware?: RouteMiddlewareEntry[]
  apiRoutes?: ApiRouteEntry[]
  actions?: CreateActionMiddlewareOptions | false
  /**
   * Renders a page for a no-JS action post's re-render (a synthetic GET).
   * It must NOT run this pipeline again — the app and route middleware
   * already ran for the POST — and must restore the POST's middleware
   * results via `readCarriedActionState(req)` (production:
   * `createActionRerenderMiddleware`; dev: the dev page renderer). Without
   * it, page form posts still run their action but answer 303 back to the
   * page (PRG) instead of re-rendering with the result.
   */
  renderActionPage?: (req: Request) => Promise<Response>
  /**
   * Server-island fragment signing (secret, signature lifetime). Defaults to
   * the `PYREON_ISLAND_SECRET` environment variable, then a per-process
   * random secret.
   */
  serverIslands?: ServerIslandSignatureOptions
}

export interface RequestPipeline {
  /** Ordered middleware; the first to return a Response answers the request. */
  middleware: Middleware[]
  /** True for framework / API endpoints — never cached or relabeled as pages. */
  isEndpoint: (pathname: string) => boolean
}

/**
 * Build the ordered middleware chain in front of the page render.
 *
 * Order is a security property. App-wide middleware (auth gates, rate
 * limits, CORS, security headers) and each route's own middleware run BEFORE
 * every framework endpoint. They used to run last, so API routes, server
 * actions, the data endpoint and island fragments all answered without any
 * of it — the documented `rateLimitMiddleware({ include: ['/api/*'] })` never
 * applied to /api, and route auth never protected loader data.
 */
export function createRequestPipeline(options: RequestPipelineOptions): RequestPipeline {
  const { config } = options
  // Every request gets a mint for the page it may render, so server-island
  // markers are signed; the fragment endpoint verifies with the same signer.
  const islandSigner = createIslandSigner(options.serverIslands)
  // The GATE phase: everything that can refuse or redirect a request before
  // an endpoint or the render answers it. One composed middleware, so a data
  // request's answer from ANY of them is translated in one place.
  const gates: Middleware[] = [
    createIslandMintMiddleware(islandSigner, hasSharedIslandSecret(options.serverIslands)),
    ...(config.middleware ?? []),
    ...(options.middleware ?? []),
  ]
  // Locale negotiation for the site root (`zero({ i18n })`), after the
  // app-wide middleware (rate limits, IP gates still apply to it) and before
  // any route middleware or endpoint. Dev and production both run it here:
  // it used to be a dev-only Vite middleware (#5086). It reads the REQUEST
  // url (`ctx.req.url`), so on a data request it sees the endpoint, never the
  // page the gate phase presents as `ctx.url`: a client navigation to `/` is
  // not negotiated.
  const locale = createLocaleMiddleware(
    config.i18n,
    config.base && config.base !== '/' ? trimTrailingSlashes(config.base) : '',
  )
  if (locale) gates.push(locale)
  if (options.routeMiddleware?.length) {
    gates.push(createRouteMiddlewareDispatcher(options.routeMiddleware, config, options.routes))
  }
  const middleware: Middleware[] = [createGatePhase(gates, config)]
  // Framework endpoints and API routes match base-less paths. Under `base`,
  // present them a base-stripped URL while leaving the Request untouched.
  if (config.base && config.base !== '/') {
    middleware.push((ctx) => {
      const stripped = stripBase(ctx.url.pathname, config)
      if (stripped !== ctx.url.pathname) {
        const next = new URL(ctx.url.href)
        next.pathname = stripped
        ctx.url = next
      }
    })
  }
  if (options.apiRoutes?.length) {
    middleware.push(createApiMiddleware(options.apiRoutes))
  }
  // Server-island fragments, the single-fetch data endpoint and server
  // actions are mounted UNCONDITIONALLY: their registries fill at route-
  // module evaluation, which is LAZY in zero — gating on registry size at
  // construction would miss everything declared in a route file. Unused,
  // each costs one path-prefix check.
  middleware.push(createServerIslandMiddleware(options.routes, islandSigner))
  middleware.push(createDataEndpointMiddleware(options.routes))
  // Route OG images for SSR/ISR routes (`GET /_zero/og/<path>.png`). `og`
  // exports live in the same lazily-loaded route modules, so it is mounted
  // unconditionally too.
  middleware.push(createOgImageMiddleware(options.routes, config.routeOg))
  if (options.actions !== false) {
    const resolvedActions = resolveActionOptions(
      typeof options.actions === 'object' ? options.actions : undefined,
    )
    middleware.push(actionAnswers(createActionMiddleware(resolvedActions)))
    // Page form posts (`<Form>` without JS, a route's `action` export):
    // the SAME origin check + body limit, after every middleware above.
    middleware.push(
      actionAnswers(createFormActionMiddleware({
        routes: options.routes,
        ...(options.renderActionPage ? { render: options.renderActionPage } : {}),
        options: resolvedActions,
        base: config.base && config.base !== '/' ? trimTrailingSlashes(config.base) : '',
      })),
    )
  }

  const apiPatterns = (options.apiRoutes ?? []).map((r) => r.pattern)
  const isEndpoint = (rawPathname: string): boolean => {
    const pathname = stripBase(rawPathname, config)
    return (
      pathname.startsWith('/_pyreon/') ||
      pathname.startsWith('/_zero/') ||
      apiPatterns.some((p) => matchApiRoute(p, pathname) !== null)
    )
  }

  return { middleware, isEndpoint }
}

/**
 * `res` with the request's middleware headers when it is an action answer
 * (marked {@link ACTION_ANSWER_HEADER}) zero built for a framework caller
 * (the direct call, `useSubmission`, the enhanced `<Form>`): the session an
 * action wrote, CORS and the app's own headers reach the caller (#5176).
 * Anything else (a gate's 307/308 that repeats the action, a form's 303, an
 * answer the app built) gets only the request's cookies, from the server.
 */
function withAnswerHeaders(res: Response, ctx: MiddlewareContext): Response {
  return res.headers.get(ACTION_ANSWER_HEADER) === '1' ? frameworkAnswer(res, ctx.headers) : res
}

/** `mw` with {@link withAnswerHeaders} on its answer. */
function actionAnswers(mw: Middleware): Middleware {
  return async (ctx) => {
    const res = await mw(ctx)

    return res instanceof Response ? withAnswerHeaders(res, ctx) : res
  }
}

/**
 * Run `gates` in order; the first Response answers.
 *
 * A client navigation's data request (`GET|HEAD <base>/_pyreon/data?path=<page>`)
 * is a request for that PAGE, and its gates must treat it as one (#5084):
 *
 * - While they run, `ctx.url` and `ctx.path` are the page's URL (base, then the
 *   endpoint's canonical target), exactly what a full page load of that page
 *   shows them. Everything a middleware derives from it — `requireUser`'s
 *   `next=`, a locale or trailing-slash redirect, a path-scoped rule
 *   (`if (pathname.startsWith('/admin'))`) — is computed against the page,
 *   never against the internal endpoint URL. `ctx.req.url` stays the
 *   endpoint's URL, so a middleware can still tell the two apart. The real
 *   URL is restored before the endpoint runs. `dataRequestOf(ctx)` /
 *   `requestUrl(ctx)` (`data-request.ts`) tell a middleware that targets
 *   endpoints by path that this is one.
 * - Whatever a gate answers is not loader data, and the router `fetch`es this
 *   request (a raw 302 is followed to an HTML page). So the answer becomes the
 *   JSON envelope the client router understands (`dataRequestAnswer`): a
 *   redirect → `{ redirect }`, anything else (401, 403, 429, a maintenance
 *   page) → `{ document: true }`, which loads the page as a document so the
 *   visitor sees what a full page load shows.
 *
 * A framework caller's ACTION request (the direct call, `useSubmission`,
 * `<Form>`: `X-Zero-Action: 1`) is `fetch`ed too, so its gate answer is
 * translated the same way (`actionGateAnswer`): a redirect → a document-load
 * redirect envelope whose `next=` names the PAGE the visitor was on, any
 * other answer → an error envelope keeping its status. That is what lets a
 * cross-origin sign-in (Auth0, Okta) work at all: `fetch` cannot follow it.
 *
 * Every other request runs the gates unchanged: a full page load still gets
 * the gate's own 302 / 401.
 */
function createGatePhase(gates: readonly Middleware[], config: ZeroConfig): Middleware {
  const base = config.base && config.base !== '/' ? trimTrailingSlashes(config.base) : ''
  const runGates = async (ctx: MiddlewareContext): Promise<Response | undefined> => {
    for (const gate of gates) {
      const result = await gate(ctx)
      if (result instanceof Response) return result
    }

    return undefined
  }

  return async (ctx) => {
    const page = dataRequestPage(ctx, config, base)
    if (page === null) {
      const action = actionGateRequest(ctx, base, requestedActionId(ctx, config))
      if (action === null) return runGates(ctx)
      const requestUrl = ctx.url
      const answer = await runGates(ctx)

      return answer === undefined ? undefined : withAnswerHeaders(actionGateAnswer(answer, action, requestUrl, base), ctx)
    }
    const { url, path } = ctx
    _markDataRequest(ctx, { endpointUrl: url, page })
    ctx.url = page
    ctx.path = page.pathname + page.search
    let answer: Response | undefined
    try {
      answer = await runGates(ctx)
    } finally {
      ctx.url = url
      ctx.path = path
    }

    return answer === undefined ? undefined : frameworkAnswer(dataRequestAnswer(answer, page, base, ctx.req.method === 'HEAD'), ctx.headers)
  }
}

/**
 * The page URL a data request serves, or `null` when `ctx` is not a data
 * request with a valid target (an invalid one runs its gates as itself and
 * the endpoint answers 400).
 */
function dataRequestPage(ctx: MiddlewareContext, config: ZeroConfig, base: string): URL | null {
  if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') return null
  if (stripBase(ctx.url.pathname, config) !== DATA_ENDPOINT) return null
  const target = dataEndpointTarget(ctx.url)
  // The canonical target starts with ONE `/` (runs collapsed, `\` refused), so
  // it can only resolve under this origin.
  return target === null ? null : new URL(base + target, ctx.url.origin)
}

/**
 * What a request that no middleware answered gets when it is NOT a GET/HEAD:
 * the page renderer only renders HTML for GET/HEAD, so OPTIONS → 204 and any
 * other method → 405, both with `Allow`. Mirrors `@pyreon/server`'s handler
 * (PR-S6) byte for byte; zero's dev server uses it so a stray `POST /page`
 * gets the same answer in dev as in production. `undefined` for GET/HEAD.
 */
export function pageMethodResponse(method: string): Response | undefined {
  if (method === 'GET' || method === 'HEAD') return undefined
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'GET, HEAD, OPTIONS' },
    })
  }

  return new Response(null, {
    status: 405,
    headers: { Allow: 'GET, HEAD, OPTIONS' },
  })
}

/**
 * Run the chain: the first middleware returning a Response wins. A throwing
 * middleware is re-thrown to the caller (production answers 500; dev shows
 * the overlay).
 */
export async function runRequestPipeline(
  pipeline: RequestPipeline,
  ctx: MiddlewareContext,
  keepScope?: (scope: HandlerScope) => void,
): Promise<Response | undefined> {
  // In the request's HANDLER scope, as `createServer` runs it (#5012): what
  // middleware, API routes and actions use is per request. Loaded through
  // Vite's SSR graph, so it is the app's own runtime-server. An answer
  // leaves through the scope's exit. A request that falls through goes to
  // `keepScope` when given (`zero dev` renders its page inside it and then
  // finishes or releases it, as production renders inside the one scope
  // `createServer` opened, #5135); else it is released here.
  const scope = _openHandlerScope(ctx.req)
  let answered: Response | undefined
  try {
    answered = await scope.run(async () => {
      for (const mw of pipeline.middleware) {
        const result = await mw(ctx)
        // The cookies earlier middleware set go out with it, as in production (#5176).
        if (result instanceof Response) return _withRequestCookies(_holdEventStream(result, ctx.req), ctx.headers)
      }

      return undefined
    })
  } catch (err) {
    scope.release()
    throw err
  }
  if (answered === undefined) {
    if (keepScope === undefined) scope.release()
    else keepScope(scope)
    return undefined
  }

  return scope.run(() => scope.finish(answered))
}

/**
 * `base` without its trailing slashes. A loop, not `/\/+$/`: that regex backtracks
 * quadratically on a long run of `/`, and a linear strip costs nothing.
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--
  return value.slice(0, end)
}

/** `pathname` with `config.base` removed when it is under it (else unchanged). */
export function stripBase(pathname: string, config: ZeroConfig): string {
  const base = config.base && config.base !== '/' ? trimTrailingSlashes(config.base) : ''
  if (!base) return pathname
  if (pathname === base) return '/'

  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname
}

/**
 * The path a request's route middleware must be matched against.
 *
 * - The PATHNAME, never `ctx.path`: that carries the query string, and a
 *   segment-exact match on it let `/admin?x=1` skip `/admin`'s middleware.
 * - For the single-fetch data endpoint, the TARGET page's path: the endpoint
 *   runs that page's serverLoaders, so it must be gated by that page's
 *   middleware — otherwise `/_pyreon/data?path=/admin` handed out data the
 *   `/admin` middleware refuses, on every client-side navigation. The target
 *   is read through `dataEndpointTarget`, the endpoint's own normaliser, so
 *   the gated page and the served page cannot differ.
 * - For the OG image endpoint (`/_zero/og/<page>.png`), `<page>`: it runs that
 *   page's loaders with the caller's request.
 * - For a server-island fragment, its signed `page` parameter (the page whose
 *   render signed the marker), so the declaring page's middleware gates it.
 * - With `base` and i18n prefixes removed, because route patterns carry
 *   neither (`/app/de/admin` is the `/admin` route).
 */
export function routingPathname(url: URL, config: ZeroConfig): string {
  return stripLocale(routeTargetPath(url, config), config)
}

/**
 * The page path a request renders or reads, as the ROUTER sees it: `base`
 * removed, the i18n locale prefix kept (locale-expanded route records carry
 * it). Endpoints that serve a page's output map to that page (data, fragment,
 * OG); anything else is its own pathname.
 */
export function routeTargetPath(url: URL, config: ZeroConfig): string {
  // Strip base before recognizing the data endpoint, otherwise a request to
  // `<base>/_pyreon/data` skips the target page's route middleware.
  let pathname = stripBase(url.pathname, config)
  if (pathname === DATA_ENDPOINT) {
    // The endpoint's OWN normalisation — never a re-parse (`new URL(target)`
    // read `//admin` as host `admin`, path `/`, while the router served
    // `/admin`). An invalid target is refused by the endpoint with a 400.
    const target = dataEndpointTargetPathname(url)
    if (target !== null) pathname = stripBase(target, config)
  } else if (pathname.startsWith(FRAGMENT_PREFIX)) {
    // A server-island fragment is gated as the page that rendered (and
    // signed) its marker. The endpoint verifies the signature over this SAME
    // `page` value, so a caller cannot pick an ungated page: the gate would
    // pass, and the signature would not verify (403).
    const page = fragmentPage(url)
    if (page !== null) pathname = stripBase(page, config)
  } else {
    // The OG endpoint runs the page's loaders with the caller's request and
    // renders its data into an image, so it is gated as that page.
    const ogPage = pagePathFromOgEndpoint(pathname)
    if (ogPage !== null) pathname = ogPage
  }

  return pathname
}

function stripLocale(pathname: string, config: ZeroConfig): string {
  const locales = config.i18n?.locales
  if (locales?.length) {
    const first = pathname.split('/')[1] ?? ''
    const hit = locales.find((l) => l.toLowerCase() === first.toLowerCase())
    if (hit) pathname = pathname.slice(first.length + 1) || '/'
  }

  return pathname
}

const ACTION_ENDPOINT_PREFIX = '/_zero/actions/'

/**
 * The server-action id a request asks to run, or `null`: the JSON endpoint
 * (`/_zero/actions/<id>`, any method — the endpoint itself answers 405) and a
 * form post to a page (`POST <page>?_action=<id>`).
 */
function requestedActionId(ctx: MiddlewareContext, config: ZeroConfig): string | null {
  const pathname = stripBase(ctx.url.pathname, config)
  if (pathname.startsWith(ACTION_ENDPOINT_PREFIX)) return pathname.slice(ACTION_ENDPOINT_PREFIX.length)
  if (ctx.req.method !== 'POST') return null

  return ctx.url.searchParams.get(ACTION_QUERY_PARAM)
}

/**
 * The per-route middleware gate. Runs, as the requester and before any
 * endpoint or render:
 *
 * 1. every entry whose page pattern matches the request's routing path
 *    (`routingPathname`: the page itself, or the page a data / OG / fragment
 *    endpoint serves);
 * 2. every layout entry tagged on a record of the chain the ROUTER resolves
 *    for that path — so a URL that matches no page but renders a guarded
 *    layout's not-found chain (`/admin/<unknown>` with `admin/_404.tsx`) runs
 *    that layout's middleware before its loaders do;
 * 3. for a server action, the gate of the page that DECLARES it (1 and 2 for
 *    that page's pattern), whatever URL it was posted to. A known action no
 *    page declares has no determinable gate: 403, never run ungated. An
 *    unknown id falls through to the endpoint's own not-found answer.
 *
 * Each entry runs at most once per request. The first Response wins.
 */
export function createRouteMiddlewareDispatcher(
  entries: RouteMiddlewareEntry[],
  config: ZeroConfig,
  routes?: RouteRecord[],
): Middleware {
  const tagged = entries.some((e) => e.gate !== undefined)
  const gateTag = Symbol.for(ROUTE_GATE_TAG)

  return async (ctx: MiddlewareContext) => {
    const ran = new Set<RouteMiddlewareEntry>()
    const run = async (entry: RouteMiddlewareEntry): Promise<Response | undefined> => {
      if (ran.has(entry)) return undefined
      ran.add(entry)
      // Endpoints that answer with a shared-cacheable response (the OG
      // image) must not let a CDN replay what this request was allowed to
      // see: they read this flag and answer `private` instead.
      _markRouteMiddlewareRan(ctx)
      const mw = Array.isArray(entry.middleware) ? entry.middleware : [entry.middleware]
      for (const fn of mw) {
        const result = await fn(ctx)
        if (result) return result
      }

      return undefined
    }
    // Gate as page `target` (router path, locale kept) / `pathname` (locale stripped).
    const gate = async (target: string, pathname: string): Promise<Response | undefined> => {
      for (const entry of entries) {
        const hit = entry.patterns
          ? entry.patterns.some((p) => matchPattern(p, pathname))
          : matchPattern(entry.pattern, pathname)
        if (hit) {
          const res = await run(entry)
          if (res) return res
        }
      }
      if (!tagged || !routes) return undefined
      // The records whose loaders will run, as the router resolves them.
      const chain = resolveRoute(target, routes).matched
      for (const record of chain) {
        const id = (record as unknown as Record<symbol, unknown>)[gateTag]
        if (typeof id !== 'string') continue
        for (const entry of entries) {
          if (entry.gate !== id) continue
          const res = await run(entry)
          if (res) return res
        }
      }

      return undefined
    }

    const target = routeTargetPath(ctx.url, config)
    const own = await gate(target, stripLocale(target, config))
    if (own) return own

    const actionId = requestedActionId(ctx, config)
    if (actionId !== null && actionId !== '' && _isKnownAction(actionId)) {
      const declaring = _actionDeclaringRoute(actionId)
      if (declaring === null) {
        if (process.env.NODE_ENV !== 'production') {
          console.error(
            `[Pyreon] Server action ${actionId} refused (403): it is not declared in a page module, so the ` +
              'route middleware that guards it cannot be determined. Define it in the page (or the page\'s ' +
              '`.server.ts` sibling) whose middleware should gate it.',
          )
        }

        return stripBase(ctx.url.pathname, config).startsWith(ACTION_ENDPOINT_PREFIX)
          ? Response.json({ error: 'Forbidden' }, { status: 403 })
          : new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      }

      return gate(declaring, declaring)
    }

    return undefined
  }
}

/**
 * URL pattern matcher supporting :param and :param* segments.
 *
 * Rules:
 * - Static segments must match exactly
 * - `:param` matches a single path segment
 * - `:param*` matches all remaining segments (must be last, and path must
 *   have matched all preceding segments)
 * - Path length must match pattern length (unless catch-all)
 */
export function matchPattern(pattern: string, path: string): boolean {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)

  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i]!

    // Catch-all: matches remaining segments, but only if we've matched
    // all preceding segments up to this point
    if (pp.endsWith('*')) {
      // All segments before the catch-all must have matched (we got here)
      // and there must be at least one remaining path segment
      return i <= pathParts.length
    }

    // No more path segments to match against
    if (i >= pathParts.length) return false

    // Dynamic segment matches any single segment
    if (pp.startsWith(':')) continue

    // Static segment must match exactly
    if (pp !== pathParts[i]) return false
  }

  // All pattern parts consumed — path must also be fully consumed
  return patternParts.length === pathParts.length
}

export { readCarriedActionState } from './form-actions-server'
export type { DataRequestInfo } from './data-request'
export { dataRequestOf, requestUrl } from './data-request'

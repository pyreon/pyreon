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
import { _contextOfRequest, _holdEventStream, _noteAppMiddleware, _openHandlerScope, type HandlerScope } from '@pyreon/runtime-server/internal'
import type { RouteRecord } from '@pyreon/router'
import { resolveRoute } from '@pyreon/router'
import { _readPath } from '@pyreon/router/internal'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import {
  _alsoForUrl,
  _canonicalPathname,
  _canonicalRequest,
  _forEachUrl,
  _otherSpellings,
  _pagePattern,
  _runAllMiddleware,
  _shownUrl,
  _underBase,
  _withRequestCookies,
} from '@pyreon/server/internal'
import type { CreateActionMiddlewareOptions } from './actions-core'
import { _actionDeclaringRoute, _createActionEndpoint, _isKnownAction, resolveActionOptions } from './actions-core'
import { ACTION_QUERY_PARAM } from './form'
import type { PageRequestMark } from './data-request'
import { _endpointUrlOf, _markPageRequest } from './data-request'
import type { ActionGateRequest } from './action-gate'
import { actionGateAnswer, actionGateRequest, formGateRedirect } from './action-gate'
import { ACTION_ANSWER_HEADER } from './action-wire'
import { createFormActionMiddleware } from './form-actions-server'
import type { ApiRouteEntry } from './api-routes'
import { _createCompressionMiddleware } from './compression-middleware'
import { createApiMiddleware, matchApiRoute } from './api-routes'
import { normalizedBase, stripBase, trimTrailingSlashes } from './base-path'
import {
  createDataEndpointMiddleware,
  dataEndpointTarget,
  dataEndpointTargetPathname,
  dataRequestAnswer,
  frameworkAnswer,
  REDIRECT_STATUSES,
} from './data-endpoint-middleware'
import { createLocaleMiddleware } from './locale-negotiation'
import { createOgImageMiddleware } from './og-route'
import { _createSecurityMiddleware, resolveSecurity } from './security-headers'
import { _markRouteMiddlewareRan } from './shared-cache-gate'
import { pagePathFromOgEndpoint } from './og-route-shared'
import type { ActionPages, EndpointKind, PipelineEndpoint } from './request-pages'
import { actionPage, gateIdOf, gateIdsOn, otherActionPage, pageUrl } from './request-pages'
import { createServerIslandMiddleware, FRAGMENT_PREFIX, fragmentPage } from './server-islands-middleware'
import type { IslandSigner, ServerIslandSignatureOptions } from './server-island-token'
import {
  createIslandMintMiddleware,
  createIslandSigner,
  hasSharedIslandSecret,
} from './server-island-token'
import { onDemandLookup } from './route-revalidate'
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
  /**
   * Dev only: a Vite `server.proxy` context owns this request's URL. The
   * proxy forwards the path as it was sent, so the request is never
   * redirected to its canonical path.
   */
  proxied?: boolean
}

export interface RequestPipeline {
  /** Ordered middleware; the first to return a Response answers the request. */
  middleware: Middleware[]
  /** True for framework / API endpoints — never cached or relabeled as pages. */
  isEndpoint: (pathname: string) => boolean
  /** @internal The endpoints mounted, in order: each is the tail of `middleware` and has a gate row. */
  endpoints?: readonly EndpointKind[]
}

/**
 * Build the ordered middleware chain in front of the page render.
 *
 * Order is a security property. The request's path is made canonical first,
 * so everything after it reads the path the router routes. App-wide
 * middleware (auth gates, rate limits, CORS, security headers) and each
 * route's own middleware then run BEFORE every framework endpoint. They used
 * to run last, so API routes, server actions, the data endpoint and island
 * fragments all answered without any of it — the documented
 * `rateLimitMiddleware({ include: ['/api/*'] })` never applied to /api, and
 * route auth never protected loader data.
 *
 * An endpoint is mounted ONLY through {@link pipelineEndpoints}, which makes
 * it say which page it acts for: that is what the gates see.
 */
export function createRequestPipeline(options: RequestPipelineOptions): RequestPipeline {
  const { config } = options
  const base = normalizedBase(config)
  // Every request gets a mint for the page it may render, so server-island
  // markers are signed; the fragment endpoint verifies with the same signer.
  const islandSigner = createIslandSigner(options.serverIslands)
  const pageGates: Middleware[] = []
  // Locale negotiation for the site root (`zero({ i18n })`), after the
  // app-wide middleware (rate limits, IP gates still apply to it) and before
  // any route middleware or endpoint. Dev and production both run it here:
  // it used to be a dev-only Vite middleware (#5086). It reads the REQUEST
  // url (`ctx.req.url`), so on a data request it sees the endpoint, never the
  // page the gate phase presents as `ctx.url`: a client navigation to `/` is
  // not negotiated.
  const locale = createLocaleMiddleware(config.i18n, base)
  if (locale) pageGates.push(locale)
  const routeMiddleware = options.routeMiddleware ?? []
  // An entry of a page's `action` export guards nothing (`routeAction` below).
  if (routeMiddleware.some((entry) => entry.action !== true)) {
    pageGates.push(createRouteMiddlewareDispatcher(routeMiddleware, config, options.routes))
  }
  const apiPatterns = (options.apiRoutes ?? []).map((r) => r.pattern)
  const isEndpoint = (rawPathname: string): boolean => {
    const pathname = stripBase(_canonicalPathname(rawPathname), config)
    return (
      pathname.startsWith('/_pyreon/') ||
      pathname.startsWith('/_zero/') ||
      apiPatterns.some((p) => matchApiRoute(p, pathname) !== null)
    )
  }
  const endpoints = pipelineEndpoints(options, islandSigner, isEndpoint)
  const middleware: Middleware[] = [
    ...createAnswerSteps(config),
    _canonicalRequest((pathname) => options.proxied === true || isEndpoint(pathname)),
    // The GATE phase: everything that can refuse or redirect a request before
    // an endpoint or the render answers it.
    createGatePhase({
      mint: createIslandMintMiddleware(islandSigner, hasSharedIslandSecret(options.serverIslands)),
      appGates: [...(config.middleware ?? []), ...(options.middleware ?? [])],
      pageGates,
      routeAction: createRouteActionStep(routeMiddleware, config, options.routes),
      endpoints,
      routes: options.routes,
      config,
    }),
  ]
  // Framework endpoints and API routes match base-less paths. Under `base`,
  // present them a base-stripped URL while leaving the Request untouched.
  if (base !== '') {
    middleware.push((ctx) => {
      const stripped = stripBase(ctx.url.pathname, config)
      if (stripped !== ctx.url.pathname) {
        const next = new URL(ctx.url.href)
        next.pathname = stripped
        ctx.url = next
      }
    })
  }
  middleware.push(...endpoints.map((endpoint) => endpoint.handle))

  return { middleware, isEndpoint, endpoints: endpoints.map((endpoint) => endpoint.kind) }
}

/**
 * Every endpoint in front of the page render, in order, each with the page a
 * request to it acts for. The gate phase runs the app's and the route's
 * middleware for THAT page before `handle` runs.
 */
function pipelineEndpoints(
  options: RequestPipelineOptions,
  islandSigner: IslandSigner,
  isEndpoint: RequestPipeline['isEndpoint'],
): PipelineEndpoint[] {
  const { config, routes } = options
  const base = normalizedBase(config)
  const app: ActionPages = { routes, config, base }
  const endpoints: PipelineEndpoint[] = []
  if (options.apiRoutes?.length) {
    const patterns = options.apiRoutes.map((r) => r.pattern)
    endpoints.push({
      kind: 'api',
      pages: (_ctx, pathname) => (patterns.some((p) => matchApiRoute(p, pathname) !== null) ? [] : null),
      handle: createApiMiddleware(options.apiRoutes, onDemandLookup(routes, config, isEndpoint)),
    })
  }
  // Server-island fragments, the single-fetch data endpoint and server
  // actions are mounted UNCONDITIONALLY: their registries fill at route-
  // module evaluation, which is LAZY in zero — gating on registry size at
  // construction would miss everything declared in a route file. Unused,
  // each costs one path-prefix check.
  endpoints.push(
    {
      kind: 'fragment',
      // The page whose render signed the marker. The endpoint verifies the
      // signature over this same `page` value, so a caller cannot pick one.
      pages: ({ url }, pathname) => {
        if (!pathname.startsWith(FRAGMENT_PREFIX)) return null
        const page = fragmentPage(url)

        return page === null ? [] : [pageUrl(page, url.origin)]
      },
      handle: createServerIslandMiddleware(routes, islandSigner),
    },
    {
      kind: 'data',
      // The canonical target starts with ONE `/` (runs collapsed, `\`
      // refused), so it can only resolve under this origin. An invalid one is
      // refused by the endpoint with a 400, any other method with a 405.
      pages: ({ url, req }, pathname) => {
        if (pathname !== DATA_ENDPOINT) return null
        const target = req.method === 'GET' || req.method === 'HEAD' ? dataEndpointTarget(url) : null

        return target === null ? [] : [new URL(base + target, url.origin)]
      },
      handle: createDataEndpointMiddleware(routes, base),
    },
    {
      // Route OG images for SSR/ISR routes (`GET /_zero/og/<path>.png`). `og`
      // exports live in the same lazily-loaded route modules, so it is
      // mounted unconditionally too.
      kind: 'og',
      pages: ({ url }, pathname) => {
        const page = pagePathFromOgEndpoint(pathname)

        return page === null ? null : [pageUrl(base + page, url.origin)]
      },
      handle: createOgImageMiddleware(routes, config.routeOg),
    },
  )
  if (options.actions !== false) {
    const resolvedActions = resolveActionOptions(
      typeof options.actions === 'object' ? options.actions : undefined,
    )
    endpoints.push(
      {
        kind: 'action',
        // The page that declares the action. An action no page declares has
        // none: the route-middleware gate refuses it, and app-wide middleware
        // sees the endpoint.
        pages: (ctx, pathname) => {
          if (!pathname.startsWith(ACTION_ENDPOINT_PREFIX)) return null
          const page = actionPage(ctx, pathname.slice(ACTION_ENDPOINT_PREFIX.length), app)

          return page === null ? [] : [page]
        },
        handle: actionAnswers(_createActionEndpoint(resolvedActions, base)),
      },
      {
        // Page form posts (`<Form>` without JS, a route's `action` export):
        // the SAME origin check + body limit, after every middleware above.
        kind: 'page-action',
        pages: (ctx, pathname) => {
          const id = requestedActionId(ctx.url, ctx, config)

          return id === null || id === '' ? null : otherActionPage(ctx, pathname, id, app)
        },
        handle: actionAnswers(createFormActionMiddleware({
          routes,
          ...(options.renderActionPage ? { render: options.renderActionPage } : {}),
          options: resolvedActions,
          base,
        })),
      },
    )
  }

  return endpoints
}

/**
 * What zero does to every answer whoever builds it: `zero({ security })` and
 * `zero({ compression })`, both on unless `false`. First in the chain, so an
 * answer (or a failure) of any later middleware is covered. Each registers a
 * response hook and never answers; compression's runs after the security
 * headers are on.
 */
function createAnswerSteps(config: ZeroConfig): Middleware[] {
  const plan = resolveSecurity(config)

  return [
    ...(plan === null ? [] : [_createSecurityMiddleware(plan)]),
    ...(config.compression === false ? [] : [_createCompressionMiddleware(config.compression ?? {})]),
  ]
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

interface GatePhase {
  /** Signs server-island markers for the page; runs once per request, first. */
  mint: Middleware
  /** App-wide middleware (`config.middleware`, `createServer({ middleware })`). */
  appGates: readonly Middleware[]
  /** The locale step and the route-middleware dispatcher. */
  pageGates: readonly Middleware[]
  /** Points a form post at the `action` of the page it was posted to, once the gates admitted it. */
  routeAction: Middleware
  endpoints: readonly PipelineEndpoint[]
  routes: RouteRecord[]
  config: ZeroConfig
}

/** One URL the gates are shown. `page`: the page the request acts for, when it is that page's URL. */
interface Showing {
  url: URL
  page: URL | null
  /** What `requestUrl(ctx)` / `dataRequestOf(ctx)` report meanwhile. */
  mark: PageRequestMark
}

/**
 * The gates in front of the page render and of every endpoint.
 *
 * A request that acts for a page ({@link PipelineEndpoint.pages}: a client
 * navigation's data, an OG image, a server-island fragment, an action) is a
 * request for that PAGE, and its gates must treat it as one (#5084):
 *
 * - They run with `ctx.url` and `ctx.path` as the page's URL (base, then the
 *   canonical path), exactly what a full page load of that page shows them.
 *   Everything a middleware derives from it — `requireUser`'s `next=`, a
 *   locale or trailing-slash redirect, a path-scoped rule
 *   (`if (pathname.startsWith('/admin'))`) — is computed against the page,
 *   never against the internal endpoint URL. `ctx.req.url` stays the
 *   endpoint's URL, so a middleware can still tell the two apart. The real
 *   URL is restored before the endpoint runs. `requestUrl(ctx)` /
 *   `dataRequestOf(ctx)` (`data-request.ts`) tell a middleware that targets
 *   endpoints by path which one this is.
 * - An action, an OG image and a fragment run them for the URL they were sent
 *   to FIRST, so a rule on the endpoint (`/_zero/actions/*`) holds as well as
 *   one on the page. A data request shows only its page (#5084).
 * - A form posted to one page with an action another page declares acts for
 *   both: the declaring one, then the page posted to, which is rendered again
 *   with the result.
 * - The gates also run for a URL's other spellings, when it has any
 *   (`_otherSpellings`: outside `base`, a param with an escape the router
 *   decodes).
 * - Only the first middleware that reads `ctx.url` / `ctx.path`, and those
 *   after it, run for more than one URL, each time with the `ctx.locals` the
 *   ones before it left (`_forEachUrl`). The last URL's locals stay, with
 *   what only the run for the URL sent wrote (for an endpoint, an island).
 * - What a gate answers is translated for the caller that `fetch`es the
 *   endpoint ({@link endpointGateAnswer}).
 *
 * Every other request runs the gates unchanged: a full page load still gets
 * the gate's own 302 / 401.
 */
function createGatePhase({ mint, appGates, pageGates, routeAction, endpoints, routes, config }: GatePhase): Middleware {
  const base = normalizedBase(config)
  const app = { routes, i18n: config.i18n }

  /** Every gate, for the URL `ctx` shows. */
  const runGates = async (ctx: MiddlewareContext): Promise<Response | undefined> => {
    const answer = await _runAllMiddleware(ctx, appGates)
    if (answer !== undefined) return answer
    for (const gate of pageGates) {
      const result = await gate(ctx)
      if (result instanceof Response) return result
    }

    return undefined
  }

  return async (ctx) => {
    const sent = ctx.url
    const pathname = stripBase(sent.pathname, config)
    let kind: EndpointKind | null = null
    let pages: readonly URL[] = []
    for (const endpoint of endpoints) {
      const found = endpoint.pages(ctx, pathname)
      if (found === null) continue
      kind = endpoint.kind
      pages = found
      break
    }
    const data = kind === 'data' && pages.length > 0
    // Read before the gates run: it names the page the visitor is on.
    const action = actionGateRequest(ctx, base, requestedActionId(sent, ctx, config))
    // An endpoint's own path has no params the router reads. A data request
    // shows only its page: its own URL is `requestUrl(ctx)`.
    const sentAs = data ? [] : [sent, ..._otherSpellings(sent, kind === null || kind === 'page-action' ? routes : [], base)]
    const varies = sentAs.length > 1
    const about = { kind, varies, base, app, missingBase: _underBase(sent, base) !== sent }
    const own = sentAs.map((url): Showing => {
      // With one form, the URL sent is the same for every page shown.
      return { url, page: null, mark: { ...about, page: url, endpointUrl: varies || pages.length === 0 ? null : sent } }
    })
    const acting = pages.flatMap((page) =>
      [page, ..._otherSpellings(page, routes, base)].map(
        (url): Showing => ({ url, page: url, mark: { ...about, page, endpointUrl: sent } }),
      ),
    )
    const showings = kind === 'page-action' ? [...acting, ...own] : [...own, ...acting]

    await mint(ctx)
    if (appGates.length > 0) _noteAppMiddleware()
    try {
      const refused = await _forEachUrl(ctx, showings.map(({ url }) => url), async (_url, index) => {
        const { url, page, mark } = showings[index] as Showing
        _markPageRequest(ctx, mark)
        let shown = page
        let answer = await runGates(ctx)
        const again = answer === undefined || page === null || data ? null : slashRedirect(answer, page)
        if (again !== null) {
          // A redirect that only adds or removes the trailing slash: the
          // page's other URL is the one to ask about.
          void answer?.body?.cancel().catch(() => {})
          shown = again
          answer = await _alsoForUrl(ctx, again, () => runGates(ctx))
        }

        return answer === undefined
          ? undefined
          : endpointGateAnswer(answer, { kind, sent, shown: shown ?? url, isPage: page !== null, action, base, ctx })
      })
      if (refused !== undefined) return refused
    } finally {
      _markPageRequest(ctx, data ? (showings[0] as Showing).mark : null)
    }

    return kind === null ? routeAction(ctx) : undefined
  }
}

/** The target of a redirect, resolved against `from`; `null` when `answer` is none. */
function redirectTarget(answer: Response, from: URL): URL | null {
  const location = answer.headers.get('location')
  if (!REDIRECT_STATUSES.has(answer.status) || location === null) return null
  try {
    return new URL(location, from)
  } catch {
    return null
  }
}

/** Whether `a` and `b` are one page, wherever it is served from: path (but for a trailing slash) and query. */
function samePage(a: URL, b: URL): boolean {
  return trimTrailingSlashes(a.pathname) === trimTrailingSlashes(b.pathname) && a.search === b.search
}

/** The target of a gate's redirect from `page` to itself with or without its trailing slash, else `null`. */
function slashRedirect(answer: Response, page: URL): URL | null {
  const target = redirectTarget(answer, page)

  return target !== null && target.origin === page.origin && target.pathname !== page.pathname && samePage(target, page)
    ? target
    : null
}

interface GateAnswerContext {
  kind: EndpointKind | null
  /** The URL the request was sent to. */
  sent: URL
  /** The URL the gates saw when they answered. */
  shown: URL
  /** Whether that is the page the request acts for, not the URL sent. */
  isPage: boolean
  /** Set when a framework caller sent an action. */
  action: ActionGateRequest | null
  base: string
  ctx: MiddlewareContext
}

/**
 * A gate's answer, as the caller of the endpoint can use it:
 *
 * - A data request's caller is the router, which `fetch`es it (a raw 302 is
 *   followed to an HTML page). The answer becomes the JSON envelope it
 *   understands (`dataRequestAnswer`): a redirect → `{ redirect }`, anything
 *   else (401, 403, 429, a maintenance page) → `{ document: true }`, which
 *   loads the page as a document so the visitor sees what a full page load
 *   shows.
 * - A framework caller's ACTION request (the direct call, `useSubmission`,
 *   `<Form>`: `X-Zero-Action: 1`) is `fetch`ed too, so its gate answer is
 *   translated the same way (`actionGateAnswer`): a redirect → a document-load
 *   redirect envelope whose `next=` names the PAGE the visitor was on, any
 *   other answer → an error envelope keeping its status. That is what lets a
 *   cross-origin sign-in (Auth0, Okta) work at all: `fetch` cannot follow it.
 * - A redirect of the page to itself on another origin (https, the canonical
 *   host) sends the request itself there: its own URL on that origin.
 * - A fragment has no page to show, and its `fetch` would put the target of
 *   any other redirect into the page: 403, so the island keeps its fallback.
 * - A plain form post with another page's action: the `next=` of a redirect
 *   names the page posted to (`formGateRedirect`).
 * - Every other caller gets the answer as it is.
 */
function endpointGateAnswer(
  answer: Response,
  { kind, sent, shown, isPage, action, base, ctx }: GateAnswerContext,
): Response {
  if (kind === 'data' && isPage) {
    return frameworkAnswer(dataRequestAnswer(answer, shown, base, ctx.req.method === 'HEAD'), ctx.headers)
  }
  let res = answer
  const target = redirectTarget(answer, shown)
  if (isPage && target !== null && target.origin !== shown.origin && samePage(target, shown)) {
    const headers = new Headers(answer.headers)
    headers.set('Location', target.origin + sent.pathname + sent.search)
    res = new Response(null, { status: answer.status, headers })
  } else if (kind === 'fragment' && target !== null && !samePage(target, shown)) {
    res = new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  } else if (kind === 'page-action' && isPage && action === null) {
    res = formGateRedirect(answer, sent, base, shown)
  }

  return action === null ? res : withAnswerHeaders(actionGateAnswer(res, action, sent, base, shown), ctx)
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
      _contextOfRequest(ctx)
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

export function stripLocale(pathname: string, config: ZeroConfig): string {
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
 * The server-action id a request sent to `url` asks to run, or `null`: the JSON endpoint
 * (`/_zero/actions/<id>`, any method — the endpoint itself answers 405) and a
 * form post to a page (`POST <page>?_action=<id>`).
 */
function requestedActionId(url: URL, ctx: MiddlewareContext, config: ZeroConfig): string | null {
  const pathname = stripBase(url.pathname, config)
  if (pathname.startsWith(ACTION_ENDPOINT_PREFIX)) return pathname.slice(ACTION_ENDPOINT_PREFIX.length)
  if (ctx.req.method !== 'POST') return null

  return url.searchParams.get(ACTION_QUERY_PARAM)
}

/** Decides which generated (or hand-written) entries belong to a page. */
function routeEntries(entries: readonly RouteMiddlewareEntry[], config: ZeroConfig, routes: RouteRecord[]) {
  const known = new Set(gateIdsOn(routes))
  const isKnown = (entry: RouteMiddlewareEntry): boolean => entry.gate !== undefined && known.has(entry.gate)
  const patternsOf = (entry: RouteMiddlewareEntry): string[] => entry.patterns ?? [entry.pattern]
  const idsServing = (path: string) => new Set(resolveRoute(path, routes).matched.map(gateIdOf))

  return {
    /** The entries of the files the router serves `path` (its locale prefix kept) with, and of those whose pattern matches it. */
    guarding(path: string): RouteMiddlewareEntry[] {
      const ids = idsServing(path)
      const own = stripLocale(path, config)
      const served = own === path ? null : _pagePattern(path, routes)
      const hits = (entry: RouteMiddlewareEntry): boolean =>
        (isKnown(entry) && ids.has(entry.gate)) ||
        patternsOf(entry).some(
          (pattern) =>
            matchPattern(pattern, own) ||
            // No record says whose it is, and `/it/admin` can be a page of its
            // own where `it` is also a locale. A pattern that starts with a
            // param (`/:slug`) is not about the locale.
            (!isKnown(entry) && (pattern === served || (!pattern.startsWith('/:') && matchPattern(pattern, path)))),
        )

      return entries.filter(hits)
    },
    /**
     * The entries of the page whose route pattern is `pattern`: they carry
     * that pattern as it is (the page's own, and each layout's above it), so
     * no path is made from it, which the router may take to another page.
     */
    ofPage(pattern: string): RouteMiddlewareEntry[] {
      return entries.filter((entry) => patternsOf(entry).some((p) => p === pattern || matchPattern(p, pattern)))
    },
    /** The entries of the file the router serves `path` with, and no other: by pattern only when no record tells. */
    serving(path: string): RouteMiddlewareEntry[] {
      const ids = idsServing(path)

      return entries.filter((entry) =>
        isKnown(entry) ? ids.has(entry.gate) : patternsOf(entry).some((p) => matchPattern(p, stripLocale(path, config))),
      )
    },
  }
}

/**
 * The per-route middleware gate. Runs, as the requester and before any
 * endpoint or render:
 *
 * 1. every entry tagged on a record of the chain the ROUTER resolves for the
 *    page (`ctx.url`: the page itself, or the page the gate phase shows for a
 *    data / OG / fragment / action request). So a file's middleware runs
 *    whenever its page is served: when a page's first segment is also a locale
 *    (`/it/admin`), and for a URL that matches no page but renders a guarded
 *    layout's not-found chain (`/admin/<unknown>` with `admin/_404.tsx`);
 * 2. every entry whose pattern matches the page's path, too: the middleware of
 *    `admin/[...rest].tsx` also guards `admin/users.tsx`, which has none;
 * 3. for a server action, the entries of the page that DECLARES it, by that
 *    page's own pattern, whatever URL it was posted to. A known action no page
 *    declares has no determinable gate: 403, never run ungated. An unknown id
 *    falls through to the endpoint's own not-found answer. An app without route
 *    middleware has no gate to miss and does not install this one.
 *
 * Each entry runs at most once for a URL the gate phase shows. The first
 * Response wins.
 */
export function createRouteMiddlewareDispatcher(
  entries: RouteMiddlewareEntry[],
  config: ZeroConfig,
  routes: RouteRecord[] = [],
): Middleware {
  const guards = routeEntries(entries.filter((entry) => entry.action !== true), config, routes)

  return async (ctx: MiddlewareContext) => {
    const ran = new Set<RouteMiddlewareEntry>()
    const gate = async (own: readonly RouteMiddlewareEntry[]): Promise<Response | undefined> => {
      for (const entry of own) {
        if (ran.has(entry)) continue
        ran.add(entry)
        // Endpoints that answer with a shared-cacheable response (the OG
        // image) must not let a CDN replay what this request was allowed to
        // see: they read this flag and answer `private` instead.
        _markRouteMiddlewareRan(ctx)
        _noteAppMiddleware()
        const mw = Array.isArray(entry.middleware) ? entry.middleware : [entry.middleware]
        const answer = await _runAllMiddleware(ctx, mw, `of route "${entry.pattern}"`)
        if (answer !== undefined) return answer
      }

      return undefined
    }

    const shown = _shownUrl(ctx)
    const answer = await gate(guards.guarding(routeTargetPath(shown, config)))
    if (answer !== undefined) return answer

    const sent = _endpointUrlOf(ctx) ?? shown
    const actionId = requestedActionId(sent, ctx, config)
    if (actionId === null || actionId === '' || !_isKnownAction(actionId)) return undefined
    const declaring = _actionDeclaringRoute(actionId)
    if (declaring !== null) return gate(guards.ofPage(declaring))
    if (process.env.NODE_ENV !== 'production') {
      console.error(
        `[Pyreon] Server action ${actionId} refused (403): it is not declared in a page module, so the ` +
          'route middleware that guards it cannot be determined. Define it in the page (or the page\'s ' +
          '`.server.ts` sibling) whose middleware should gate it.',
      )
    }

    return stripBase(sent.pathname, config).startsWith(ACTION_ENDPOINT_PREFIX)
      ? Response.json({ error: 'Forbidden' }, { status: 403 })
      : new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
}

/**
 * For a form posted to a page: the generated entry that names the `action`
 * export of the file the router serves the posted path with. Not a gate, and
 * not decided by pattern: it runs once, after the gates, for the URL as sent
 * (`/docs/a%2Fb` is the page `docs/[...slug].tsx`, never `docs/a/b.tsx`).
 */
function createRouteActionStep(entries: readonly RouteMiddlewareEntry[], config: ZeroConfig, routes: RouteRecord[]): Middleware {
  const actions = routeEntries(entries.filter((entry) => entry.action === true), config, routes)

  return async (ctx) => {
    if (ctx.req.method !== 'POST') return
    for (const { middleware } of actions.serving(stripBase(ctx.url.pathname, config))) {
      for (const mw of Array.isArray(middleware) ? middleware : [middleware]) await mw(ctx)
    }
  }
}

/**
 * URL pattern matcher supporting :param and :param* segments.
 *
 * Rules:
 * - Static segments are compared as the router reads them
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

    // A name: compared as the router reads it
    const part = pathParts[i]!
    if (pp !== part && _readPath(pp, true) !== _readPath(part)) return false
  }

  // All pattern parts consumed — path must also be fully consumed
  return patternParts.length === pathParts.length
}

export { readCarriedActionState } from './form-actions-server'
export type { DataRequestInfo } from './data-request'
export { dataRequestOf, requestUrl } from './data-request'

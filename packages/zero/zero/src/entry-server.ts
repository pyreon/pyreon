import { readFileSync } from 'node:fs'
import type { ComponentFn } from '@pyreon/core'
import { resolveRoute, type RouteRecord } from '@pyreon/router'
import type { ClientStartPreload, ClientStyles, Middleware, ServerErrorHandler } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import type { CreateActionMiddlewareOptions } from './actions-core'
import { createActionRerenderMiddleware } from './form-actions-server'
import type { ApiRouteEntry } from './api-routes'
import { createApp } from './app'
import { checkCacheOptions, checkMiddleware, type ConfigCode } from './config-code'
import { normalizedBase, stripBase } from './base-path'
import { _createISRHandler, _purgesOf, type PagePurges } from './isr'
import type { PipelineGate } from './isr-gate'
import { createPipelineGate } from './isr-gate'
import { createRequestPipeline } from './pipeline'
import { collectRouteModes, resolveRenderModeForPath } from './route-modes'
import { withRouteOgMeta } from './og-route'
import { pageWindow } from './route-revalidate'
import { ruleProblems } from './rule-conflicts'
import type { PipelineParts, ZeroServerParts } from './server-parts'
import { withPageCacheControl } from './page-cache-control'
import { warnSharedCacheWithAppMiddleware } from './shared-cache-gate'

import type { ServerIslandSignatureOptions } from './server-island-token'
import { render404Page } from './not-found'
import { withResponseHooks } from './response-hooks'
import { mergeServerConfig } from './server-config'
import { _withHandlerScope } from '@pyreon/runtime-server/internal'
import { _canonicalBase, _processTemplate, _unhandledPart, _withServerParts } from '@pyreon/server/internal'
import type { RenderMode, RouteMiddlewareEntry, ZeroConfig } from './types'

// PR-S5: drift gate. Every value in `RenderMode` must have an
// explicit case in `wireRenderMode()` below. Adding `'edge'` to
// `RenderMode` without a case here will fail typecheck on the
// `_unreachable` assertion — catches the typed-but-unimplemented bug
// class (D) at compile time. The test
// `entry-server.test.ts:exhaustive RenderMode handling` is the runtime
// regression lock for the same gate.
type _AssertExhaustive<T extends never> = T

export { matchPattern, routingPathname } from './pipeline'
export { mergeServerConfig } from './server-config'

// ─── Server entry factory ───────────────────────────────────────────────────

export interface CreateServerOptions {
  /** Route definitions. */
  routes: RouteRecord[]
  /** Zero config. */
  config?: ZeroConfig
  /** Additional middleware. */
  middleware?: Middleware[]
  /** Per-route middleware from virtual:zero/route-middleware. */
  routeMiddleware?: RouteMiddlewareEntry[]
  /** API route entries from virtual:zero/api-routes. */
  apiRoutes?: ApiRouteEntry[]
  /**
   * HTML template override (must contain the `<!--pyreon-app-->` /
   * `<!--pyreon-head-->` / `<!--pyreon-scripts-->` placeholders).
   *
   * When omitted AND `clientEntry` is also omitted, `createServer`
   * auto-loads the built `dist/server/template.html` staged by the SSR
   * plugin (which carries the hashed client `<script>`) and sets
   * `clientEntry: false`. If you pass a BUILT template here that already
   * references the hashed entry, pair it with `clientEntry: false` so the
   * handler doesn't inject a second (dev) client script.
   */
  template?: string
  /**
   * Client entry path (default `/src/entry-client.ts`). Pass `false` to
   * suppress the client-entry `<script>` entirely — use this when `template`
   * already carries the production hashed module script.
   */
  clientEntry?: string | false
  /** Component to render when no route matches (from _404.tsx). */
  notFoundComponent?: ComponentFn
  /**
   * Options forwarded to the auto-wired `createActionMiddleware`.
   *
   * PR-S2: `createServer` auto-wires server actions whenever any
   * `defineAction()` call has registered (detected via the module-level
   * registry). Use `actions: { corsOrigins: [...] }` to opt in to
   * cross-origin POSTs to `/_zero/actions/*`; without it, cross-origin
   * POSTs are rejected with HTTP 403 (CSRF baseline).
   *
   * Pass `actions: false` to disable the auto-wire entirely (e.g. when
   * mounting the middleware manually elsewhere in the chain).
   */
  actions?: CreateActionMiddlewareOptions | false
  /**
   * Called with every unexpected server error: a throwing middleware or API
   * route (`phase: 'middleware'`), a failed SSR render (`'render'` /
   * `'stream'`), a server action handler that threw (`'action'`), and
   * anything a middleware reports with `ctx.reportError`. Wire Sentry,
   * OpenTelemetry or a log shipper here. Runs after the `[Pyreon] …`
   * console line, never changes the response, and a throwing hook is
   * caught. A function, so it lives here in the server entry, not in the
   * serialized `zero({})` config.
   *
   * @example
   * export default createServer({
   *   routes, config,
   *   onError: (error, { phase, request }) => Sentry.captureException(error, { tags: { phase }, extra: { url: request?.url } }),
   * })
   */
  onError?: ServerErrorHandler
  /**
   * Server-island fragment signing. Every marker the server renders is signed
   * (name + page + props + expiry); the fragment endpoint refuses anything
   * else and runs the declaring page's route middleware. `secret` defaults to
   * the `PYREON_ISLAND_SECRET` environment variable, then to a random
   * per-process secret — set one when more than one instance serves the app,
   * or when prerendered pages contain server islands. `maxAge` (seconds,
   * default one day) bounds SSR / ISR signatures.
   */
  serverIslands?: ServerIslandSignatureOptions
}

/**
 * The serializable part of the app's `zero({...})` config, injected by
 * zero's Vite plugin into the server build (see `serverConfigDefine`). Without
 * it the generated server entry — which cannot import `vite.config.ts` —
 * rendered with NO config: `mode: 'isr'`, `base`, `ssr.mode` and
 * `routeRules` were build-time only, and the runtime silently served plain
 * SSR at the wrong paths. Undefined outside a zero build (tests, custom
 * embeddings), where `options.config` alone applies.
 */
declare const __ZERO_SERVER_CONFIG__: ZeroConfig | undefined

/**
 * What each kind of page's client loads first beyond the entry (#4371), read
 * from the client manifest at build time by the SSR post-step (`ssr-plugin.ts`,
 * `computeClientStartPreload`): with `startClientLazy`, the app chunks on an
 * app page and the islands runtime on an islands-only page. The handler emits
 * them as modulepreloads per page, so a server-rendered page preloads what the
 * same page prerendered by SSG does. Undefined when the entry is not lazy and
 * outside a zero build.
 */
declare const __ZERO_CLIENT_PRELOAD__: ClientStartPreload | undefined

/**
 * The stylesheets that the pages of this app bring, read from the client build
 * (`page-styles.ts`): the handler links those of the page that it renders.
 * Undefined when the client entry links them all, and outside a zero build.
 */
declare const __ZERO_CLIENT_STYLES__: ClientStyles | undefined

/**
 * The functions of the app's `zero({...})`, by name, when it holds any (see
 * `config-code.ts`). Undefined otherwise and outside a zero build.
 */
declare const __ZERO_CONFIG_CODE__: ConfigCode | undefined

/**
 * Read the production SSR template — the built client `index.html` (with its
 * hashed entry script), so SSR responses hydrate. Returns `undefined` when
 * absent (dev / tests / a build that didn't stage one) so the handler falls
 * back to its defaults.
 *
 * Two delivery paths, runtime-agnostic by design:
 *
 * 1. **Worker runtimes (Cloudflare workerd)** have no filesystem and can't
 *    `readFileSync` a sibling asset, so the adapter inlines the template into
 *    `globalThis.__PYREON_SSR_TEMPLATE__` in the generated `_worker.js` BEFORE
 *    dynamic-importing this module. Checked first.
 * 2. **Node-based runtimes** (node / bun / vercel / netlify functions all run
 *    on Node) read the `template.html` sibling that `ssr-plugin.ts` staged
 *    next to the server bundle. `import.meta.url` resolves to the emitted
 *    `entry-server.js` location at runtime, so `./template.html` lands beside
 *    it regardless of which adapter staged it.
 *
 * Without path 1, Cloudflare SSR server-rendered but shipped the dev
 * `entry-client.ts` (the fs read threw → caught → undefined → dev fallback) →
 * no hydration in production.
 */
function readBuiltTemplate(): string | undefined {
  const injected = (globalThis as { __PYREON_SSR_TEMPLATE__?: unknown }).__PYREON_SSR_TEMPLATE__
  if (typeof injected === 'string' && injected.length > 0) return injected
  try {
    return readFileSync(new URL('./template.html', import.meta.url), 'utf-8')
  } catch {
    return undefined
  }
}

/**
 * The template, the client entry and the files of the built client that every
 * page handler of {@link createServer} uses.
 */
function resolveServerTemplate(options: CreateServerOptions): {
  resolvedTemplate: string | undefined
  resolvedClientEntry: string | false | undefined
  clientFiles: { clientPreload?: ClientStartPreload; clientStyles?: ClientStyles }
} {
  // Production SSR template resolution (zero-config path): ONLY when the
  // caller customized neither `template` nor `clientEntry` do we auto-load the
  // built `dist/server/template.html` sibling — the SSR build copies the built
  // client index.html there (see ssr-plugin.ts) and every deploy adapter
  // copies the whole server dir, so it travels with entry-server.js to
  // node/bun/vercel/netlify/cloudflare alike. That template carries the hashed
  // client `<script>` + CSS `<link>` + injection placeholders, so we use it
  // AND suppress the handler's client-entry injection below (the template
  // already references the hashed entry). If the caller set EITHER option we
  // leave both untouched — auto-loading alongside an explicit `clientEntry`
  // would inject two module scripts. A missing template in the zero path is a
  // build error the SSR plugin reports at build time (+ verify-modes and the
  // ssr-node/isr-node e2e gate it); custom builds pass their own `template`
  // (with `clientEntry: false` — see the option JSDoc). In dev / tests the
  // sibling doesn't exist → undefined → the handler's defaults apply.
  const autoTemplate =
    !options.template && options.clientEntry === undefined ? readBuiltTemplate() : undefined

  // Prefer an explicit template; else the auto-resolved built one. `||` (not
  // `??`) so an empty-string template falls back too — consistent with the
  // truthy `!options.template` check above.
  const resolvedTemplate = options.template || autoTemplate
  // The auto-loaded built template already carries the hashed client
  // <script>, so suppress the handler's injection. An explicit `clientEntry`
  // (including `false`) always wins.
  let resolvedClientEntry = options.clientEntry
  if (resolvedClientEntry === undefined && autoTemplate) {
    resolvedClientEntry = false
  }
  // Its files only make sense for the BUILT client (its template carries the
  // hashed entry, so `clientEntry` is false); a dev entry has none.
  const built = resolvedClientEntry === false
  const clientPreload = built && typeof __ZERO_CLIENT_PRELOAD__ !== 'undefined' ? __ZERO_CLIENT_PRELOAD__ : undefined
  const clientStyles = built && typeof __ZERO_CLIENT_STYLES__ !== 'undefined' ? __ZERO_CLIENT_STYLES__ : undefined

  return {
    resolvedTemplate,
    resolvedClientEntry,
    clientFiles: { ...(clientPreload ? { clientPreload } : {}), ...(clientStyles ? { clientStyles } : {}) },
  }
}

/** What {@link createServer} returns: a request handler with the purges of the pages it keeps. */
export interface ZeroServer extends PagePurges {
  (req: Request): Promise<Response>
}

/** The purges of a server that keeps no page. */
const NO_PAGES: PagePurges = {
  revalidateNow: async () => ({ dropped: false }),
  revalidateTag: async () => ({ dropped: 0 }),
  revalidateAll: async () => {},
}

/** Does this record, its not-found page or a descendant have a title? */
function declaresTitle({ meta, notFoundMeta, children }: RouteRecord): boolean {
  return !!(meta?.title || notFoundMeta?.title || children?.some(declaresTitle))
}

/**
 * A production build leaves the titles of routes out when no file in
 * src/routes has one. Say so when a route that the scan did not see has one.
 */
function warnTitlesCompiledOut(routes: RouteRecord[]): void {
  if ((globalThis as { __PYREON_ROUTER_TITLES__?: boolean }).__PYREON_ROUTER_TITLES__ !== false || !routes.some(declaresTitle)) return
  console.warn(
    '[Pyreon] A route declares a title, but this build compiled route titles out: ' +
      "zero's scan of src/routes found none, and a route defined elsewhere is not visible to it. " +
      "Add `define: { 'globalThis.__PYREON_ROUTER_TITLES__': 'true' }` to your Vite config.",
  )
}

/**
 * Create the SSR request handler for production. It has ONE page cache, for
 * `mode: 'isr'` and for every page with `renderMode = 'isr'`, set with
 * `config.isr`; `revalidateNow`, `revalidateTag` and `revalidateAll` purge it.
 * To put a function of your own around the server, use `wrapServer` from
 * `@pyreon/server`.
 *
 * @example
 * import { routes } from "virtual:zero/routes"
 * import { routeMiddleware } from "virtual:zero/route-middleware"
 * import { createServer } from "@pyreon/zero/server"
 *
 * export default createServer({ routes, routeMiddleware, apiRoutes })
 */
// The return type is annotated with an exported type: an inferred one made
// `export default createServer(...)` in a declaration-emitting app fail with
// TS2883 ("cannot be named without a reference to …").
export function createServer(options: CreateServerOptions): ZeroServer {
  if (typeof __ZERO_CONFIG_CODE__ !== 'undefined') checkMiddleware(__ZERO_CONFIG_CODE__, options)
  const built = typeof __ZERO_SERVER_CONFIG__ !== 'undefined' ? __ZERO_SERVER_CONFIG__ : undefined
  const merged = mergeServerConfig(built, options.config)
  // The build has checked its own rules. Those of the server entry are seen here first, unless they are the same.
  const [problem] = JSON.stringify(merged.routeRules) === JSON.stringify(built?.routeRules) ? [] : ruleProblems(merged.routeRules)
  if (problem !== undefined) throw new Error(`[Pyreon] ${problem}`)
  // Every request path is compared with `base` as text, in canonical form.
  const config = merged.base === undefined ? merged : { ...merged, base: _canonicalBase(merged.base) }

  let renderForAction: ((req: Request) => Promise<Response>) | null = null
  // Order is a security property — see `createRequestPipeline`. Dev runs
  // the SAME function (zero's dev middleware), so the two cannot drift.
  const { middleware: allMiddleware, isEndpoint } = createRequestPipeline({
    routes: options.routes,
    config,
    ...(options.middleware ? { middleware: options.middleware } : {}),
    ...(options.routeMiddleware ? { routeMiddleware: options.routeMiddleware } : {}),
    ...(options.apiRoutes ? { apiRoutes: options.apiRoutes } : {}),
    ...(options.actions !== undefined ? { actions: options.actions } : {}),
    ...(options.serverIslands ? { serverIslands: options.serverIslands } : {}),
    // No-JS form posts re-render their page through a handler that does
    // NOT run this pipeline again (assigned below).
    renderActionPage: (req) => renderForAction!(req),
  })
  // The page handlers' only middleware: it runs `allMiddleware`, except for a
  // request whose middleware already ran in front of the ISR cache (see
  // `isr-gate.ts`) — a cache must never sit in front of the gates.
  // The legacy `notFoundComponent` (no `_404` route) answers LAST in the chain:
  // after middleware, API routes and endpoints, only for a page request that
  // matches no route (#5067 review).
  const appMiddleware = [...(config.middleware ?? []), ...(options.middleware ?? [])]
  warnSharedCacheWithAppMiddleware(config.isr?.sharedCache !== undefined, appMiddleware)
  const notFound = legacyNotFoundMiddleware(options)
  const gate = createPipelineGate(notFound ? [...allMiddleware, notFound] : allMiddleware, options.onError, {
    routes: options.routes,
    base: normalizedBase(config),
  })

  const { App } = createApp({
    routes: options.routes,
    routerMode: 'history',
    // Forward zero's `base` to createRouter so Links render
    // correctly prefixed hrefs during SSR — must match the value
    // the client-side `startClient` reads from `__ZERO_BASE__` so
    // hydration doesn't mismatch.
    ...(config.base && config.base !== '/' ? { base: config.base } : {}),
  })
  warnTitlesCompiledOut(options.routes)

  const { resolvedTemplate, resolvedClientEntry, clientFiles } = resolveServerTemplate(options)

  // `og:image` injection is NOT applied here: it is per-request (absolute,
  // from the request origin unless `routeOg.siteUrl` is set) and this
  // handler's responses are what the ISR cache stores. It wraps the final
  // handler below, outside the cache.
  const baseHandler = createHandler({
    App,
    routes: options.routes,
    middleware: [gate.pageMiddleware],
    // `ssr.mode` decides. A zero build always sets it (resolveConfig
    // defaults it to 'string'; `ssr: { mode: 'stream' }` opts into the
    // streamed shell + out-of-order Suspense). The `mode: 'ssr'` fallback
    // to streaming below only applies to hand-built configs that set no
    // `ssr` at all. ISR apps stay buffered — the SWR cache stores complete
    // Response bodies; caching a stream would either drain it (defeating
    // streaming) or store nothing (defeating caching). PPR-shaped shell
    // caching is the eventual resolution (analysis doc P1-B).
    mode: config.ssr?.mode ?? (config.mode === 'ssr' ? 'stream' : 'string'),
    ...(resolvedTemplate ? { template: resolvedTemplate } : {}),
    ...(resolvedClientEntry !== undefined ? { clientEntry: resolvedClientEntry } : {}),
    ...(config.base && config.base !== '/' ? { base: config.base } : {}),
    ...(options.onError ? { onError: options.onError } : {}),
    ...clientFiles,
  })

  // A no-JS action post re-renders its page through a handler whose ONLY
  // middleware restores the POST's own middleware results (locals,
  // response headers) — the app and route middleware already ran for this
  // request and must not run again (rate limiters would count it twice).
  // Never an ISR-cached handler: a result page is per submission.
  let actionRenderHandler: ((req: Request) => Promise<Response>) | null = null
  renderForAction = (req) =>
    (actionRenderHandler ??= withRouteOgMeta(
      createHandler({
        App,
        routes: options.routes,
        middleware: [createActionRerenderMiddleware()],
        mode: config.ssr?.mode ?? (config.mode === 'ssr' ? 'stream' : 'string'),
        ...(resolvedTemplate ? { template: resolvedTemplate } : {}),
        ...(resolvedClientEntry !== undefined ? { clientEntry: resolvedClientEntry } : {}),
        ...(config.base && config.base !== '/' ? { base: config.base } : {}),
        ...(options.onError ? { onError: options.onError } : {}),
        ...clientFiles,
      }),
      options.routes,
      config.routeOg,
    ))(req)

  // PR-S5: wire the render mode. `mode: 'isr'` was a typed-but-not-
  // wired surface from inception — apps that set it got SSR behavior
  // silently, with `config.isr` ignored and no signal pointing at the
  // cause (Pattern D from the audit). The wireRenderMode helper makes
  // the dispatch explicit + drift-tested.
  // The page's Cache-Control is decided once, on the final response (#5083):
  // private by default, shared only with `isr.sharedCache`
  // (`page-cache-control.ts`). Outside og:image injection, inside the
  // handler scope's per-visitor exit.
  const pages = wirePerRouteModes(
    config.mode ?? 'ssr',
    baseHandler,
    config,
    options.routes,
    resolvedTemplate,
    // Phase 4 — per-route ISR needs a BUFFERED handler: the SWR cache
    // stores complete bodies, and `mode: 'ssr'` now defaults to
    // streaming. Built lazily — only when a route actually declares
    // 'isr' inside a streaming app.
    () =>
      createHandler({
        App,
        routes: options.routes,
        middleware: [gate.pageMiddleware],
        mode: 'string',
        ...(resolvedTemplate ? { template: resolvedTemplate } : {}),
        ...(resolvedClientEntry !== undefined ? { clientEntry: resolvedClientEntry } : {}),
        ...(config.base && config.base !== '/' ? { base: config.base } : {}),
        ...(options.onError ? { onError: options.onError } : {}),
        ...clientFiles,
      }),
    isEndpoint,
    gate,
    clientFiles.clientPreload,
  )
  const handler = withPageCacheControl(withRouteOgMeta(pages, options.routes, config.routeOg), isEndpoint)

  // M1.2 — Runtime SSR 404 routes through the router (PR L5).
  // When a URL doesn't match any leaf, @pyreon/router's resolveRoute
  // walks up to the closest parent `notFoundComponent` and builds a
  // synthetic chain `[...ancestorLayouts, syntheticLeaf]`. The handler
  // renders that chain, producing 404 HTML INSIDE the layout's chrome,
  // and reads `resolved.isNotFound` to set HTTP status 404. This
  // replaces the pre-M1 URL-pattern wrapper that bypassed the router
  // for unmatched URLs and rendered the not-found component standalone
  // (no layout wrapping).
  //
  // `options.notFoundComponent` is a legacy fallback for apps that
  // don't carry `_404.tsx` in their routes tree. When set AND the
  // routes tree has no reachable `notFoundComponent`, we render the
  // standalone shape as the LAST middleware (`legacyNotFoundMiddleware`,
  // wired into the gate above). The canonical pattern is `_404.tsx` inside a
  // `_layout.tsx` directory — that goes through PR L5's router-driven path
  // and gets layout chrome for free.
  // `withResponseHooks` (from `@pyreon/server`) claims the request at this,
  // the OUTERMOST layer, so the response hooks middleware registered (a
  // logger, compression) run on the FINAL response: outside the ISR cache
  // (which stores identity bodies) and after `og:image` injection (which
  // rewrites the HTML). The `createHandler`s composed inside see the request
  // claimed and leave the hooks alone.
  // The request's HANDLER scope is opened outside everything (#5012): the ISR
  // gate's middleware, API routes, actions and the response hooks run in it,
  // and every response leaves through its exit (the per-visitor header rule).
  // The page render opens its own scope; the inner `createHandler`s join this
  // one for the same Request.
  const purges = pages.purges ?? NO_PAGES
  const parts: ZeroServerParts = { pipeline: pipelineParts(options), purges, ..._unhandledPart(options.onError) }

  return _withServerParts(Object.assign(_withHandlerScope(withResponseHooks(handler)), purges), parts)
}

/**
 * The legacy `notFoundComponent` fallback (no `_404` route in the tree) as the
 * LAST middleware of the chain: a GET/HEAD page request that matches no route
 * gets the standalone 404 page, with the headers middleware set for it. Every
 * earlier middleware, API route and framework endpoint has answered first.
 * `undefined` when there is no legacy component or the tree has its own 404.
 */
function legacyNotFoundMiddleware(options: CreateServerOptions): Middleware | undefined {
  const NotFound = options.notFoundComponent
  if (!NotFound || routeTreeHasNotFound(options.routes)) return undefined

  return async (ctx) => {
    if (ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD') return undefined
    if (resolveRoute(ctx.url.pathname, options.routes).matched.length > 0) return undefined
    const headers = new Headers(ctx.headers)
    headers.set('Content-Type', 'text/html; charset=utf-8')

    return new Response(await render404Page(NotFound, options.template), { status: 404, headers })
  }
}

/** The options that zero's dev server runs too. */
function pipelineParts({ config, middleware = [], actions, serverIslands }: CreateServerOptions): PipelineParts {
  const { security, compression } = config ?? {}
  const all = [...(config?.middleware ?? []), ...middleware]

  return {
    config: {
      ...(security !== undefined ? { security } : {}),
      ...(compression !== undefined ? { compression } : {}),
    },
    ...(all.length > 0 ? { middleware: all } : {}),
    ...(actions !== undefined ? { actions } : {}),
    ...(serverIslands ? { serverIslands } : {}),
  }
}

// ─── Render-mode dispatcher (PR-S5) ─────────────────────────────────────────

type RequestHandler = (req: Request) => Promise<Response>

/** A handler for every page of the app, with the purges of its cache when it has one. */
type PagesHandler = RequestHandler & { purges?: PagePurges }

/** `handler`, which asks `cache` for some of the pages. */
const withPurgesOf = (cache: PagesHandler | null, handler: RequestHandler): PagesHandler =>
  cache?.purges ? Object.assign(handler, { purges: cache.purges }) : handler

/**
 * Wrap the base SSR handler with the runtime layer for the configured
 * `RenderMode`. Exhaustive switch — adding a new RenderMode value
 * without a case fails typecheck on `_AssertExhaustive<mode>`.
 *
 * Modes:
 * - `'ssr'` — pass-through (base handler renders per request).
 * - `'isr'` — the page cache in front (stale-while-revalidate LRU
 *   cache, default `revalidate: 60` seconds, override via `config.isr`).
 * - `'ssg'` — pass-through at runtime; dist HTML served by the host. The
 *   handler is only invoked when an SSG'd app falls back to dynamic
 *   SSR for a path the build didn't enumerate (mixed-mode escape hatch).
 * - `'spa'` — pass-through. SPA mode renders an empty shell on the
 *   server; the SSR handler is what produces that shell.
 *
 * @internal exported for entry-server.test.ts drift gate
 */
/**
 * Phase 2 — per-route render-mode dispatch. When any route DECLARES a
 * `renderMode` diverging from the app default, requests dispatch per
 * matched route:
 *
 *   - `'spa'`  → the CSR shell (built template, placeholders blanked) with
 *                no server render — the opt-this-route-out-of-SSR hatch.
 *                Falls back to SSR when no built template is available
 *                (custom template/clientEntry setups, dev).
 *   - `'isr'`  → the shared SWR cache handler (created lazily once).
 *   - `'ssr'`  → the base handler directly — under an `'isr'` APP mode this
 *                is the per-route cache BYPASS.
 *   - `'ssg'`  → base handler too: prerendered files are served upstream by
 *                the static layer (emitted node/bun servers + CDN adapters);
 *                reaching the handler means the file is missing — SSR is the
 *                graceful fallback, never a 404.
 *
 * When NO route declares a divergent mode, returns the plain app-level
 * `wireRenderMode` handler — the zero-change path for every existing app.
 * Resolution shares `resolveRenderModeForPath` with the build (leaf-first,
 * layout cascade, app default) so build and runtime can never disagree.
 */
export function wirePerRouteModes(
  appMode: RenderMode,
  baseHandler: RequestHandler,
  config: ZeroConfig,
  routes: RouteRecord[],
  builtTemplate: string | undefined,
  makeBufferedHandler?: () => RequestHandler,
  isEndpoint?: (pathname: string) => boolean,
  gate?: PipelineGate,
  clientPreload?: ClientStartPreload,
): PagesHandler {
  const entries = collectRouteModes(routes, appMode, config.routeRules)
  const divergent = entries.some((e) => e.declared && e.mode !== appMode)
  if (!divergent) return wireRenderMode(appMode, baseHandler, config, isEndpoint, { ...(gate ? { gate } : {}), routes })

  const needsIsr = appMode === 'isr' || entries.some((e) => e.declared && e.mode === 'isr')
  // The cached handler must produce BUFFERED responses (the SWR cache
  // stores complete bodies). Under app mode 'isr' the base handler is
  // already string-mode; under a streaming 'ssr' app, use the buffered
  // factory the caller supplies. No factory (tests, custom embeddings) →
  // fall back to the base handler (correct for string-mode bases).
  const isrBase = appMode === 'isr' ? baseHandler : (makeBufferedHandler?.() ?? baseHandler)
  // The middleware chain runs in FRONT of the cache (a HIT must pass the same
  // gates as a render); without a gate (tests, custom embeddings) the cache
  // wraps a handler that runs its own middleware, as before.
  const isrHandler = needsIsr ? serverCache(isrBase, config, routes, gate) : null
  // CSR shell for 'spa' routes: the built template with the injection
  // placeholders blanked. `startClient` sees no SSR content and takes the
  // mount + run-loaders cold-start path (the documented SPA contract).
  // The shell starts the app, so it preloads the app set (#4371), as an
  // app page the server renders does.
  const shellPreloads = (clientPreload?.app ?? [])
    .map((href) => `<link rel="modulepreload" href="${href.replace(/"/g, '&quot;')}" crossorigin>`)
    .join('\n')
  const spaShell = builtTemplate
    ? _processTemplate(builtTemplate, { head: shellPreloads, app: '', scripts: '' })
    : undefined

  const spaShellResponse = (): Response =>
    new Response(spaShell, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
  // The CSR shell is a response too: the app and route middleware (redirects,
  // security headers) run before it is served.
  const serveSpaShell: RequestHandler = gate
    ? gate.wrap(async () => spaShellResponse())
    : async () => spaShellResponse()

  return withPurgesOf(isrHandler, async (req: Request) => {
    const url = new URL(req.url)
    if (isEndpoint?.(url.pathname)) return baseHandler(req)
    // Route patterns carry no base, so resolve on the base-stripped path —
    // matching the un-stripped one resolved nothing under a `base`, and
    // every declared per-route mode silently fell back to the app mode.
    const mode = resolveRenderModeForPath(routes, stripBase(url.pathname, config), appMode, config.routeRules)
    if (mode === 'spa' && spaShell !== undefined && req.method === 'GET') return serveSpaShell(req)
    if (mode === 'isr' && isrHandler) return isrHandler(req)

    return baseHandler(req)
  })
}

export function wireRenderMode(
  mode: RenderMode,
  baseHandler: RequestHandler,
  config: ZeroConfig,
  isEndpoint?: (pathname: string) => boolean,
  wiring: { gate?: PipelineGate; routes?: RouteRecord[] } = {},
): PagesHandler {
  const { gate, routes } = wiring
  switch (mode) {
    case 'isr': {
      const isr = serverCache(baseHandler, config, routes, gate)
      if (!isEndpoint) return isr

      return withPurgesOf(isr, (req) => (isEndpoint(new URL(req.url).pathname) ? baseHandler(req) : isr(req)))
    }
    case 'ssr':
    case 'ssg':
    case 'spa':
      return baseHandler
    default: {
      // Exhaustiveness check: if a new RenderMode value is added to
      // types.ts without a case here, this assertion fails typecheck
      // (Type 'X' is not assignable to type 'never').
      const _unreachable: _AssertExhaustive<typeof mode> = mode
      void _unreachable
      return baseHandler
    }
  }
}

/**
 * The page cache of `createServer`, for `mode: 'isr'` and per-route ISR: the
 * middleware chain runs in FRONT of it when a gate is supplied (`isr-gate.ts`).
 */
function serverCache(
  render: RequestHandler,
  config: ZeroConfig,
  routes: RouteRecord[] | undefined,
  gate: PipelineGate | undefined,
): PagesHandler {
  if (typeof __ZERO_CONFIG_CODE__ !== 'undefined') checkCacheOptions(__ZERO_CONFIG_CODE__, config.isr, 'createServer')
  const cache = _createISRHandler(render, config.isr ?? {}, gate, routes && pageWindow(routes, config))

  return Object.assign(gate ? gate.wrap(cache) : cache, { purges: _purgesOf(cache) })
}

/** Walk the route tree looking for any record with a `notFoundComponent`. */
function routeTreeHasNotFound(routes: RouteRecord[]): boolean {
  for (const r of routes) {
    if (typeof (r as { notFoundComponent?: unknown }).notFoundComponent === 'function') {
      return true
    }
    if (r.children && routeTreeHasNotFound(r.children as RouteRecord[])) {
      return true
    }
  }

  return false
}

/**
 * SSR request handler.
 *
 * Creates a Web-standard `(Request) => Promise<Response>` handler that:
 *   1. Runs middleware (auth, redirects, headers, etc.)
 *   2. Creates a per-request router with the matched URL
 *   3. Prefetches loader data for matched routes
 *   4. Renders the app to HTML with head tag collection
 *   5. Injects everything into an HTML template
 *   6. Returns a Response
 *
 * Compatible with Bun.serve, Deno.serve, Cloudflare Workers,
 * Express (via adapter), and any Web-standard server.
 *
 * @example
 * import { createHandler } from "@pyreon/server"
 *
 * const handler = createHandler({
 *   App,
 *   routes,
 *   template: await Bun.file("index.html").text(),
 * })
 *
 * Bun.serve({ fetch: handler })
 */

import type { ComponentFn } from '@pyreon/core'
import { h, provide } from '@pyreon/core'
import { _appComponent, _Page } from '@pyreon/core/internal'
import { HeadContext } from '@pyreon/head/context'
import {
  createRouter,
  getRedirectInfo,
  isNotFoundError,
  preloadRoute,
  safeRedirectLocation,
  type RouteRecord,
  RouterProvider,
  serializeLoaderData,
} from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { _noteViews } from '@pyreon/router/internal'
import { createStreamHead } from '@pyreon/head/ssr'
import { type RenderToStreamOptions, renderToStream, runWithRequestContext } from '@pyreon/runtime-server'
import {
  _holdResponseBody,
  _noteReported,
  _onRequestCaughtError,
  _renderPosition,
  _renderSignal,
  _renderToTextStream,
  _requestReportedError,
  _streamHeadStyles,
  _withHandlerScope,
} from '@pyreon/runtime-server/internal'
import {
  type ClientStartPreload,
  hasIslandToHydrate,
  ISLANDS_ONLY_MARKER,
  isIslandsOnlyMeta,
  renderModulePreloads,
  renderPage,
} from './render-page'
import {
  buildClientEntryTag,
  buildScriptsFast,
  type CompiledTemplate,
  compileTemplate,
  DEFAULT_TEMPLATE,
  processCompiledTemplate,
  shellDocumentAttrs,
} from './html'
import type { Middleware, MiddlewareContext, ServerErrorHandler } from './middleware'
import { _callOnError as callOnError, _createMiddlewareFront } from './cache-front'
import { _pageMiddleware } from './canonical-path'
import { _canonicalBase } from './canonical-pathname'
import { type ClientStyles, stylesheetLinks, streamedLinks } from './client-styles'
import { provideRequestLocals } from './locals'
import { type NavigationAnswer, navigationAnswer, pageHeaders, pageRenderedWhole, pageStatus } from './page-status'
import { markGatedPage } from './route-gate'
import { createTransferWriter, routeChainApproved } from './transfer-script'
import { _withRequestCookies } from './request-cookies'
import { recordResponseError, withResponseHooks } from './response-hooks'
import { _unhandledPart, _withServerParts } from './server-parts'
import { storedQueryOf, storedQueryTag, withQuery } from './stored-query'
import { _logSafe } from './log-safe'


export interface HandlerOptions {
  /** Root application component */
  App: ComponentFn
  /** Route definitions */
  routes: RouteRecord[]
  /**
   * HTML template with placeholders:
   *   <!--pyreon-head-->     — head tags (title, meta, link, etc.)
   *   <!--pyreon-app-->      — rendered app HTML
   *   <!--pyreon-scripts-->  — client entry + loader data
   * One that is missing gets its place: before </head>, inside the element
   * with id="app", before </body>. No place for the page or the head throws.
   *
   * Defaults to a minimal HTML5 template.
   */
  template?: string
  /**
   * Path to the client entry module (default: "/src/entry-client.ts").
   *
   * Pass `false` to suppress the client-entry `<script>` injection entirely —
   * use this when `template` is a BUILT index.html that already carries the
   * production hashed `<script type="module" src="/assets/…">` tag (the
   * production SSR path). Loader-data injection still happens.
   */
  clientEntry?: string | false
  /** Middleware chain — runs before rendering */
  middleware?: Middleware[]
  /**
   * Rendering mode:
   *   "string" (default) — full renderToString, complete HTML in one response
   *   "stream" — progressive streaming via renderToStream (Suspense out-of-order)
   */
  mode?: 'string' | 'stream'
  /**
   * Collect CSS styles after rendering. Called after renderToString/renderWithHead.
   * Return a `<style>` tag string to inject into `<head>`.
   *
   * Usually OMIT it: with `@pyreon/styler` loaded, the render pipeline falls
   * back to the collector styler registers (`__PYREON_STYLER_COLLECT__`), and
   * each request already gets its own styler scope (`runWithRequestContext`),
   * so its `<style>` carries exactly the rules its render used plus the
   * module-level keyframes and global styles. Pass one only to use a different
   * CSS-in-JS engine or to post-process the tag.
   *
   * Receives the per-request CSP nonce (or `undefined` at SSG/no-CSP) — forward
   * it to `sheet.getStyleTag(nonce)` so a strict `style-src 'nonce-…'` policy
   * admits the emitted `<style>`.
   *
   * Never call `sheet.reset()` here: it also drops the keyframes and static
   * global styles that are inserted once at module evaluation, so every later
   * response ships without them.
   *
   * @example
   * import { sheet } from '@pyreon/styler'
   * createHandler({
   *   collectStyles: (nonce) => sheet.getStyleTag(nonce),
   * })
   */
  collectStyles?: (nonce?: string) => string
  /**
   * Per-boundary Suspense timeout in milliseconds, forwarded to
   * `renderToStream` for `mode: 'stream'` deploys. Defaults to 30_000
   * (30s). Set lower (5_000–10_000) for tight-SLA user-facing apps
   * where the fallback is preferable to a delayed render; set to
   * `Infinity` to disable the timeout entirely for renders that
   * legitimately need long async work (exports / reports / scheduled
   * jobs). Ignored in `mode: 'string'` (no Suspense streaming).
   *
   * Values ≤0 or `NaN` fall back to the default.
   */
  suspenseTimeoutMs?: number
  /**
   * The app's base path (`zero({ base: '/app/' })`, Vite `base`). Requests
   * under it are routed with the prefix removed, and the router renders
   * prefixed `<Link>` hrefs. Without it a subpath deploy answered
   * `/app/about` with 404 while serving `/about` — the router received the
   * prefixed path and no route pattern carries a base.
   *
   * @example
   * createHandler({ App, routes, base: '/app/' })
   */
  base?: string
  /**
   * Called with every unexpected server error this handler catches — a
   * throwing middleware or API route (`'middleware'`), a failed SSR render
   * (`'render'`), a failed streamed render (`'stream'`) — and with any error a
   * middleware reports through `ctx.reportError` (zero's server actions report
   * `'action'`). The hook to wire Sentry, OpenTelemetry or a log shipper.
   *
   * Runs IN ADDITION to the `[Pyreon] …` console line, after it. Redirects
   * are not errors and never reach it. The client still gets the generic 500
   * body. A throwing or rejecting hook is caught and logged; it never changes
   * the response.
   *
   * When several parts of a page fail, the hook can hear more than one error,
   * each of them once. It can also hear an error that a component caught
   * itself, if the promise was passed to that component as a child.
   *
   * @example
   * createHandler({
   *   App, routes,
   *   onError: (error, { phase, request }) => Sentry.captureException(error, { tags: { phase }, extra: { url: request?.url } }),
   * })
   */
  onError?: ServerErrorHandler
  /**
   * `<link rel="modulepreload">` hrefs (base-prefixed) for what the client
   * entry loads with a dynamic import, emitted per page kind: `app` on a page
   * that starts the app, `islands` on an islands-only page
   * (`meta.hydrate: 'islands'`) that has an island to hydrate. Without them
   * the browser discovers those chunks only once the entry has run: one
   * extra round trip. `@pyreon/zero` fills this from the client build
   * manifest for its lazy entry (`startClientLazy`), the same set its SSG
   * pages preload.
   *
   * @example
   * createHandler({ App, routes, clientPreload: { app: ['/assets/app-x1.js'] } })
   */
  clientPreload?: ClientStartPreload
  /**
   * The stylesheets of the built client that `template` does not link, by
   * route and by island. Every page then links those of its own layouts, its
   * page and the islands that it shows, at the end of its `<head>`, so it is
   * styled from the first paint and without JavaScript. `@pyreon/zero` fills this from the client build manifest.
   *
   * @example
   * createHandler({ App, routes, clientStyles: { routes: { '/app/src/routes/about.tsx': ['/assets/about-x1.css'] } } })
   */
  clientStyles?: ClientStyles | undefined
}

/** `HandlerOptions.clientPreload`, rendered to link tags once per handler. */
interface PagePreloads {
  app: string
  islands: string
}

/**
 * The preloads one rendered page uses: the app set on an app page; the islands
 * set on an islands-only page that has an island to hydrate, else none.
 */
function pagePreloads(preload: PagePreloads, islandsOnly: boolean, appHtml: string): string {
  if (!islandsOnly) return preload.app

  return hasIslandToHydrate(appHtml) ? preload.islands : ''
}

/** `base` as `/app` (canonical, leading slash, no trailing slashes), or `''` for root. */
function normalizeHandlerBase(base: string | undefined): string {
  if (!base || base === '/') return ''
  let b = base.startsWith('/') ? base : `/${base}`
  while (b.length > 1 && b.endsWith('/')) b = b.slice(0, -1)

  return b === '/' ? '' : _canonicalBase(b)
}

/** `path` (pathname + search) with `base` removed when it is under it. */
function stripHandlerBase(path: string, base: string): string {
  if (!base) return path
  const q = path.search(/[?#]/)
  const pathname = q === -1 ? path : path.slice(0, q)
  const rest = q === -1 ? '' : path.slice(q)
  if (pathname === base) return `/${rest}`
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length) + rest

  return path
}

/**
 * Global-registry symbol a runtime adapter sets on the `Request` it hands the
 * handler, carrying the client's socket address. Read it with
 * {@link remoteAddress}. A `Symbol.for` key rather than an import so an
 * adapter's generated runner can set it without bundling this package.
 */
export const REMOTE_ADDRESS: unique symbol = Symbol.for('pyreon.remoteAddress') as never

/**
 * The client's socket address a runtime adapter published on `request` (the
 * node and bun adapters, `zero dev`), or `undefined`. Nothing in the request
 * can forge it. Rate limiting and logging key on it.
 *
 * It is NOT in `ctx.locals` (it was before #5012): every key there reaches the
 * page and makes it per-visitor, and an address on every request would have
 * made every page uncacheable.
 */
export function remoteAddress(request: Request): string | undefined {
  const value = (request as unknown as Record<symbol, unknown>)[REMOTE_ADDRESS]

  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/**
 * Keep the request's handler scope (its stores, query cache, effects) alive
 * until `response`'s body has been sent, failed or been cancelled, and return
 * the response to send. For a streamed body an API route or middleware returns
 * (NDJSON, chunked text, a download built from request state): without it the
 * scope ends when the handler returns, and an effect the body creates later is
 * disposed at once (dev warns). A `text/event-stream` answer is held
 * automatically. Outside a server request, or for a HEAD request or a
 * bodiless response, `response` is returned as is.
 *
 * @example
 * export const GET: ApiHandler = () =>
 *   holdUntilBodyEnds(new Response(ndjsonStream(), { headers: { 'content-type': 'application/x-ndjson' } }))
 */
export function holdUntilBodyEnds(response: Response, request?: Request): Response {
  return _holdResponseBody(response, request ?? {})
}

/**
 * Server errors are logged in EVERY environment. This is an operator signal,
 * not a developer warning — gating it on NODE_ENV left production incidents
 * (and attacker-triggered failures) with no log line at all. The client still
 * only ever sees a generic body.
 */
function logServerError(what: string, path: string, err: unknown): void {
  _noteReported(err)
  // A constant format string: `path` comes from the request, so a `%o` or a
  // newline in it must not shape the log line.
  // oxlint-disable-next-line no-console
  console.error('[Pyreon] %s%s:', what, path ? ` for ${_logSafe(path)}` : '', err)
}

/**
 * The answer to a page whose render failed: before any of the page went out (a
 * loader, a guard or route middleware that threw on the initial navigation,
 * the render itself). A generic body, never the route's content, and never
 * stored by a shared cache: the failure may be one visitor's (an auth service
 * timing out) and must not be served to the next.
 */
function renderFailedResponse(): Response {
  return new Response('Internal Server Error', {
    status: 500,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })
}

/**
 * The answer to a page whose guard or route middleware threw `notFound()` on
 * the initial navigation (a loader's `notFound()` renders the not-found page
 * instead and never reaches here). Bare, like the 500: nothing of the app
 * renders (no layout, no route component, no loader, no head, no loader
 * blob), and never stored by a shared cache. Not an error: not logged, not
 * reported to `onError`. Only for an app with no not-found page for the
 * denier: otherwise the router resolves the not-found page above it (#5114).
 */
function guardNotFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store' },
  })
}

export function createHandler(options: HandlerOptions): (req: Request) => Promise<Response> {
  const {
    App,
    routes,
    template = DEFAULT_TEMPLATE,
    clientEntry = '/src/entry-client.ts',
    middleware = [],
    mode = 'string',
    collectStyles,
    suspenseTimeoutMs,
    onError,
    clientPreload,
    clientStyles,
  } = options
  const base = normalizeHandlerBase(options.base)

  // Pre-compile once at handler creation — avoids 3x string scan per request
  const compiled = compileTemplate(template)
  // `clientEntry: false` → no client-entry <script> (the template already
  // carries the production hashed module script). buildScriptsFast('', …)
  // then injects only the loader-data inline script.
  const clientEntryTag = clientEntry === false ? '' : buildClientEntryTag(clientEntry)
  // `clientPreload`, rendered once: the app set, and the islands set (used
  // only on an islands-only page that has an island to hydrate).
  const preload: PagePreloads = {
    app: renderModulePreloads(clientPreload?.app),
    islands: renderModulePreloads(clientPreload?.islands),
  }

  // Middleware runs once per request: here, or in front of a cache wrapped
  // around this handler (`front`), which carries what it produced. The first
  // one gives the request its canonical path (`canonical-path.ts`): what the
  // app's middleware sees in `ctx.url` / `ctx.path` is what the router routes.
  const front = _createMiddlewareFront(_pageMiddleware(middleware, routes, base), onError)

  // The handler runs the response hooks middleware registered
  // (`response-hooks.ts`: a logger, compression) on every response it answers,
  // unless an outer entry (zero's `createServer`) claimed the request first.
  // ── Middleware pipeline ──────────────────────────────────────────────────
  // Every answer of the handler (a loader's redirect, a failed render, a
  // guard's notFound(), the 405) carries the cookies the request's middleware
  // and loaders set (#5176); a rendered page has them already.
  const handle = withResponseHooks(async function handler(req: Request): Promise<Response> {
    const ctx = await front.enter(req)
    if (ctx instanceof Response) return ctx

    return _withRequestCookies(await respond(req, ctx), ctx.headers)
  })

  async function respond(req: Request, ctx: MiddlewareContext): Promise<Response> {
    // A page for a cache is rendered at the query of its key, not the address's.
    const storedQuery = storedQueryOf(req)
    const path = storedQuery === undefined ? ctx.path : withQuery(ctx.path, storedQuery)
    // An error the render contained (an `<ErrorBoundary>` caught it, or the
    // stream left the failing component out) reaches `onError` too, once,
    // with the error thrown (#5185). The renderer never reports flow control
    // (`notFound()` / `redirect()`) here.
    if (onError) _onRequestCaughtError((err) => callOnError(onError, err, { request: req, phase: 'render' }))

    // ── PR-S6: HTTP method gating ───────────────────────────────────────────
    // Middleware (API routes, server actions, user middleware) gets first
    // crack at any method — middleware that handles its own POST / PUT /
    // DELETE / OPTIONS preflight short-circuits above. Anything that
    // FALLS THROUGH to this point is bound for the SSR render pipeline,
    // which only renders HTML for GET / HEAD. The gate here rejects
    // other methods with HTTP 405 + `Allow` (so misconfigured POST /
    // PUT clients get a useful response — instead of pre-PR-S6 where
    // loaders fired on POST and produced confusing 500s on side-effect
    // expectations), AND handles bare OPTIONS with 204 + `Allow` so
    // generic OPTIONS probes don't fall through to render.
    //
    // HEAD is allowed through — the renderer runs normally and the
    // response is body-stripped at the bottom. Loaders still fire so
    // preflight cache-warming works. Standard HTTP semantic.
    const method = req.method
    if (method !== 'GET' && method !== 'HEAD') {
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

    // ── Per-request router ────────────────────────────────────────────────────
    // Route on the base-stripped path; the router keeps `base` for hrefs.
    const appPath = stripHandlerBase(path, base)
    // Created inside the render's own frame (never the handler's), so its
    // computeds are owned by the render: a streamed page outlives the handler.
    // The router strips `base` from `url` itself: hand it the base-ful path,
    // never `appPath` (stripping twice turned `/app/app/admin` into `/admin`,
    // so the router rendered a route whose guards `preloadRoute` never ran).
    // `guardNotFound`: a guard's `notFound()` renders the app's not-found page
    // above the record that denied (#5114). The denied navigation is one run,
    // and the page renders and sends the request's state only if nothing ran
    // before the denial but the steps of the page's own layouts (else the
    // bare 404).
    const newRouter = () =>
      createRouter({
        routes,
        mode: 'history',
        url: base ? base + appPath : appPath,
        guardNotFound: guardNotFoundPages(),
        ...(base ? { base } : {}),
      })

    if (mode === 'stream') {
      // Streaming keeps its own pipeline — renderToStream's shell flush +
      // per-boundary emission is structurally different from the string
      // renderer that `renderPage` centralizes. Preload + redirect handling
      // here mirror renderPage's semantics.
      return runWithRequestContext(async () => {
        const router = newRouter()
        if (clientStyles) _noteViews(router)
        try {
          provideRequestLocals(ctx.locals)
          // Resolve lazy COMPONENTS into the cache AND run loaders before the
          // render (see renderPage's docstring for the empty-page failure mode
          // `prefetchLoaderData` alone caused). Forward the request so loaders
          // can read cookies and `throw redirect()` BEFORE the layout renders.
          try {
            markGatedPage(router)
            await preloadRoute(router, appPath, req)
          } catch (err) {
            // Caught in the PRELOAD step, as in `renderPage`: a guard's or
            // route middleware's `notFound()` the app has no not-found page
            // for (#5114) is a bare 404.
            if (isNotFoundError(err)) return guardNotFoundResponse()
            throw err
          }

          const app = h(RouterProvider, { router }, h(_appComponent(App), null))
          // Pass through the render's signal so an upstream abort (client disconnect,
          // request timeout, parent AbortController) propagates into the
          // streaming render: pending Suspense boundaries are cancelled and
          // their post-resolve enqueues are skipped instead of buffering work
          // for a consumer that already hung up. Closes the AbortSignal wire
          // end-to-end (renderToStream gained `{ signal }` in #745).
          const { meta } = router.currentRoute() as { meta?: Readonly<Record<string, unknown>> }

          return renderStreamResponse(
            app,
            router,
            compiled,
            clientEntryTag,
            ctx.headers,
            _renderSignal(req),
            suspenseTimeoutMs,
            // Known before the first byte goes out.
            navigationAnswer(router),
            method === 'HEAD',
            typeof ctx.locals.cspNonce === 'string' ? ctx.locals.cspNonce : undefined,
            onError
              ? (err: unknown) => {
                  if (!_requestReportedError(err)) callOnError(onError, err, { request: req, phase: 'stream' })
                }
              : undefined,
            isIslandsOnlyMeta(meta),
            storedQuery === undefined ? preload : { ...preload, app: [storedQueryTag(storedQuery), preload.app].filter(Boolean).join('\n') },
            base,
            clientStyles,
          )
        } catch (err) {
          const info = getRedirectInfo(err)
          if (info) {
            return new Response(null, {
              status: info.status,
              headers: { Location: safeRedirectLocation(info.url, base) },
            })
          }
          logServerError('SSR render failed', path, err)
          recordResponseError(req, err)
          reportRenderFailure(onError, err, req)

          return renderFailedResponse()
        }
      })
    }

    // ── String mode (default) — the shared renderPage pipeline ──────────────
    // preload → redirect catch → render → styler collect → loader script →
    // status all live in `renderPage` (render-page.ts), shared byte-for-byte
    // with zero's SSG prerender entry and dev SSR middleware. This handler
    // only composes the parts into its pre-compiled template.
    try {
      const result = await renderPage(App, newRouter as never, appPath, {
        request: req,
        ...(collectStyles ? { collectStyles } : {}),
        clientStyles,
        locals: ctx.locals,
        stored: storedQuery !== undefined,
      })

      if (result.kind === 'guardNotFound') return guardNotFoundResponse()
      if (result.kind === 'redirect') {
        return new Response(null, {
          status: result.status,
          headers: { Location: safeRedirectLocation(result.to, base) },
        })
      }
      // `bailOnUnmatched` not set → 'unmatched' is unreachable; the type
      // narrows through the explicit check for safety.
      if (result.kind === 'unmatched') {
        return new Response('Not Found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        })
      }

      // Compose: loaderScript + client entry tag joined exactly as
      // `buildScriptsFast` did (byte-identical output for both branches).
      const scripts = result.loaderScript
        ? `${result.loaderScript}\n  ${clientEntryTag}`
        : clientEntryTag
      // What this page's client loads first beyond the entry (see
      // `clientPreload`): the app on an app page, the islands runtime on an
      // islands-only page with an island. Ahead of the head, as SSG does.
      const preloads = pagePreloads(preload, result.hydrate === 'islands', result.appHtml)
      const fullHtml = processCompiledTemplate(compiled, {
        head: preloads ? `${preloads}\n${result.head}` : result.head,
        app: result.appHtml,
        scripts,
        htmlAttrs: result.htmlAttrs,
        bodyAttrs: result.bodyAttrs,
        styles: stylesheetLinks(result.stylesheets, clientStyles?.nonce),
      })

      // PR-S6: HEAD requests must return the same headers + status as the
      // corresponding GET but with NO body. The renderer ran (loaders fire,
      // head/scripts compute, status decided); the body is stripped here.
      const headers = pageHeaders(ctx.headers, result.denied)
      if (method === 'HEAD') {
        return new Response(null, { status: result.status, headers })
      }

      return new Response(fullHtml, { status: result.status, headers })
    } catch (err) {
      logServerError('SSR render failed', path, err)
      recordResponseError(req, err)
      reportRenderFailure(onError, err, req)

      return renderFailedResponse()
    }
  }

  // The request's HANDLER scope (#5012), outermost: middleware, API routes and
  // response hooks run in it, so request-scoped state they use (stores, a
  // module-level QueryClient, provide(), effects) is per request. The page
  // render opens its own scope and never sees this one. Every response leaves
  // through `finish`: a per-visitor request's response grants no shared-cache
  // permission in any header. A nested `createHandler` for the same Request
  // (zero's, behind its ISR gate) joins the outer scope.
  return _withServerParts(_withHandlerScope(handle), { front: { ...front, pages: { routes, base } }, ..._unhandledPart(onError) })
}

/**
 * Read the stream's first chunk BEFORE the response is built, as it goes out
 * first anyway: what it decided reaches the status line and the headers. An
 * `<ErrorBoundary>` that rendered its fallback by then makes the response
 * `no-store` (#5185, applied where the handler scope finishes it), and a
 * route's error page or a `NotFoundBoundary` fallback decides the status (500 /
 * 404, as in string mode). A boundary holds its children only until that
 * first chunk (the shell's first real wait), so a later failure cannot change
 * either. A failure reading it is the body's own: the body awaits `first`.
 */
async function readFirstChunk(
  reader: ReadableStreamDefaultReader<string>,
  routerStatus: number,
): Promise<{ first: ReturnType<ReadableStreamDefaultReader<string>['read']>; answerStatus: number }> {
  const first = reader.read()
  await Promise.allSettled([first])

  return { first, answerStatus: pageStatus(routerStatus) }
}

/** A component's `redirect()` the stream contained (`url`, `status`). */
type StreamRedirect = NonNullable<ReturnType<typeof getRedirectInfo>>

/**
 * `renderToStream`'s options for a streamed page. The abort signal and the
 * Suspense timeout are forwarded only when defined, so unconfigured deploys
 * land on renderToStream's defaults byte-identically: the signal lets it skip
 * post-resolve Suspense enqueues once the consumer disconnects, the timeout is
 * the ops-controlled per-boundary limit.
 */
function streamRenderOptions(
  hooks: Required<Pick<RenderToStreamOptions, 'shellPrefix' | 'interleave' | 'beforePart' | 'onFlowControl'>>,
  signal: AbortSignal | undefined,
  suspenseTimeoutMs: number | undefined,
  nonce: string | undefined,
): RenderToStreamOptions {
  const options: RenderToStreamOptions = { ...hooks }
  if (signal !== undefined) options.signal = signal
  if (suspenseTimeoutMs !== undefined) options.suspenseTimeoutMs = suspenseTimeoutMs
  if (nonce) options.nonce = nonce

  return options
}

/**
 * The first component `redirect()` a stream contained (#5209): `take` is the
 * stream's `onFlowControl`, and `arrived` settles (with `null`) the moment a
 * redirect is taken, so the response's read loop leaves without waiting for
 * the next chunk.
 */
interface StreamRedirectWatch {
  redirect: StreamRedirect | null
  take: (thrown: unknown) => void
  arrived: Promise<null>
}

function watchStreamRedirect(): StreamRedirectWatch {
  const arrived = Promise.withResolvers<null>()
  const watch: StreamRedirectWatch = {
    redirect: null,
    take: (thrown: unknown): void => {
      if (watch.redirect !== null) return
      watch.redirect = getRedirectInfo(thrown)
      if (watch.redirect !== null) arrived.resolve(null)
    },
    arrived: arrived.promise,
  }

  return watch
}

/** A component's `redirect()` before the headers went out: its 3xx, and the render stops. */
async function redirectBeforeHeaders(
  reader: ReadableStreamDefaultReader<string>,
  to: StreamRedirect,
  base: string,
): Promise<Response> {
  await reader.cancel()

  return new Response(null, { status: to.status, headers: { Location: safeRedirectLocation(to.url, base) } })
}

/**
 * A component's `redirect()` after the headers went out: the markup that
 * leaves the page in the browser (`clientRedirectMarkup`), and in development
 * a warning naming the fix.
 */
function clientRedirectTail(to: StreamRedirect, nonce: string, base: string): string {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[Pyreon] A component threw redirect("${_logSafe(to.url)}") after the streamed response started, so it was answered with a client-side redirect instead of a ${to.status}. Throw it from the route's loader or a guard to answer an HTTP redirect.`,
    )
  }

  return clientRedirectMarkup(safeRedirectLocation(to.url, base), nonce)
}

/**
 * A redirect in a document that is already streaming (#5209): a script that
 * replaces the page with `to` (no history entry, as a 3xx), and a meta refresh
 * for a browser without scripts. `to` has passed `safeRedirectLocation`.
 */
export function clientRedirectMarkup(to: string, nonce: string): string {
  const attr = to.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const literal = JSON.stringify(to).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const nonceAttr = nonce ? ` nonce="${nonce}"` : ''

  return `<meta http-equiv="refresh" content="0;url=${attr}"><script${nonceAttr}>location.replace(${literal})</script>`
}

/**
 * Report a render that failed to `onError`, unless a boundary already reported
 * the error (its fallback rethrew it and nothing outside caught it).
 */
function reportRenderFailure(onError: ServerErrorHandler | undefined, err: unknown, req: Request): void {
  if (!_requestReportedError(err)) callOnError(onError, err, { request: req, phase: 'render' })
}

/**
 * The streamed document's shell and head (#5011): a head collector provided at
 * request scope, and `renderShell` for `renderToStream`'s `shellPrefix`. The
 * head slot holds the preloads, the styles the render used so far and the page's
 * head tags, as in string mode (a page with none of them keeps the exact bytes it
 * had before). The `htmlAttrs` / `bodyAttrs` known at the shell are written into
 * its `<html>` / `<body>` tags, and the links of the page's stylesheets at the end
 * of its head (`shellDocumentAttrs`). `interleave` delivers later changes.
 */
function streamShellHead(
  compiled: CompiledTemplate,
  page: { preload: string; styles: () => string },
  nonce: string | undefined,
  nonceAttr: string,
  reportStreamError: ((err: unknown) => void) | undefined,
): { renderShell: () => string; interleave: () => string } {
  const head = createStreamHead({
    nonce,
    // Shared keys resolve in tree order, as in string mode, not in the order
    // late boundaries happen to resolve.
    position: _renderPosition,
    onError: (err) => {
      logServerError('useHead() could not be serialized for the streamed head; it was left out', '', err)
      reportStreamError?.(err)
    },
  })
  provide(HeadContext, head.context)
  const renderShell = (): string => {
    // An error page that rendered by now has its own stylesheets.
    const own = { styles: page.styles() }
    let { p0, p1 } = shellDocumentAttrs(compiled, own)
    const tags = head.shell((htmlAttrs, bodyAttrs) => {
      const shell = shellDocumentAttrs(compiled, { ...own, htmlAttrs, bodyAttrs })
      p0 = shell.p0
      p1 = shell.p1

      return shell
    })

    // In the order of a string page, whose app stylesheet comes behind the slot
    // or in front of it: the styles have to win or lose against it the same way.
    return p0 + [page.preload, _streamHeadStyles(nonceAttr), tags].filter(Boolean).join('\n') + p1
  }

  return { renderShell, interleave: head.update }
}

/**
 * Streaming mode: the document goes out as soon as the app SHELL has rendered
 * (everything outside pending Suspense boundaries, including awaited async
 * components), then each Suspense boundary streams as it resolves, out of
 * order, via inline <template> + swap scripts.
 *
 * `useHead()` (#5011): every `useHead()` registers with a head collector
 * provided at REQUEST scope (the caller is inside the handler's
 * `runWithRequestContext`), so every component, a late Suspense boundary
 * included, sees it. The document head goes out at the render's FIRST flush
 * point (its first real wait, its first 4 KB, or the end of the shell; see
 * `renderToStream`'s `shellPrefix`), carrying every `useHead()` registered by
 * then, where crawlers and link previews read it. Anything registered later is
 * delivered as a delta by an inline script (`interleave`) after the shell, after
 * each Suspense swap and at the end; a crawler that does not run scripts sees
 * the first chunk's head. `htmlAttrs` / `bodyAttrs` registered by the first
 * flush point are written into the shell's `<html>` / `<body>` tags, as in
 * string mode; later changes go out through that script.
 */
async function renderStreamResponse(
  app: ReturnType<typeof h>,
  router: ReturnType<typeof createRouter>,
  compiled: CompiledTemplate,
  clientEntryTag: string,
  extraHeaders: Headers,
  signal?: AbortSignal,
  suspenseTimeoutMs?: number,
  // What the navigation came to, read before streaming starts.
  answer: NavigationAnswer = { status: 200, denied: false },
  // PR-S6: HEAD requests must NOT have a body. The render still runs
  // (loaders fire, head/scripts compute) but the stream isn't connected
  // to the response. Returning `new Response(null, …)` short-circuits
  // body production entirely — saves the body-buffering cost and matches
  // the standard HTTP semantic.
  isHead: boolean = false,
  // Per-request CSP nonce (`ctx.locals.cspNonce`), for every inline tag.
  nonce?: string,
  // The handler's `onError`, bound to this request.
  reportStreamError?: (err: unknown) => void,
  // An islands-only page (`meta.hydrate: 'islands'`, see render-page.ts):
  // marked, and no loader-data blob. The streaming shell has no head slot, so
  // the marker goes with the scripts; the client reads it once the document
  // is parsed (module scripts are deferred).
  islandsOnly: boolean = false,
  // `HandlerOptions.clientPreload`. An app page's set is known before the
  // shell flushes, so it goes in the head slot. An islands-only page's set
  // depends on whether the page has an island to hydrate, known only once
  // the body has streamed, so it goes before the scripts in the tail: still
  // parsed before the deferred entry runs, so the fetch starts early.
  preload: PagePreloads = { app: '', islands: '' },
  // The app's base path, for the target of a component's `redirect()`.
  base: string = '',
  clientStyles?: ClientStyles,
): Promise<Response> {
  const loaderData = islandsOnly ? null : serializeLoaderData(router as never)
  const scripts = islandsOnly
    ? `${ISLANDS_ONLY_MARKER}\n  ${buildScriptsFast(clientEntryTag, null, nonce)}`
    : buildScriptsFast(clientEntryTag, loaderData, nonce)
  // An islands-only page uses its set only if it has an island to hydrate.
  const islandPreloads = islandsOnly ? preload.islands : ''
  let sawIsland = false

  // Use pre-split parts: [before-head, between-head-app, between-app-scripts, after-scripts]
  const [, , p2, p3] = compiled.parts
  const shellTail = (): string => p2 + (sawIsland ? `${islandPreloads}\n  ` : '') + scripts + p3
  const safeNonce = nonce ? nonce.replace(/["'<>\s]/g, '') : ''
  const nonceAttr = safeNonce ? ` nonce="${safeNonce}"` : ''
  const links = streamedLinks(clientStyles, router, islandsOnly, nonceAttr)
  const head = streamShellHead(compiled, { preload: islandsOnly ? '' : preload.app, styles: links.inHead }, nonce, nonceAttr, reportStreamError)
  // Server-to-browser state (store, query) goes out wherever the stream can
  // write a script: after the shell, after each Suspense swap (a store first
  // written inside a late boundary arrives with that boundary's markup), and at
  // the end — each time only what changed, and always inside the render's
  // request context, before the request ends. Only the last write can know that
  // the page rendered whole. The client entry runs after the whole document is
  // parsed, so every write is queued before hydration reads it.
  // A chain the guards refused rendered nothing of the page: nothing is sent.
  const writeTransfer = routeChainApproved(router) ? createTransferWriter(nonceAttr) : null
  const interleave = (last: boolean): string =>
    head.interleave() +
    (writeTransfer ? writeTransfer({ complete: last && pageRenderedWhole(answer.status), loaderData }) : '')
  // The first app chunk always starts with the shell (`shellPrefix`), so once
  // a chunk went out the client has it.
  let shellSent = false

  // A component's `redirect()` (#5209): the first one the stream contained.
  // Before the headers go out it is answered with its 3xx, as in string mode;
  // after that with a client-side redirect (`clientRedirectTail`).
  const thrown = watchStreamRedirect()
  const options = streamRenderOptions({ shellPrefix: head.renderShell, interleave, beforePart: links.late, onFlowControl: thrown.take }, signal, suspenseTimeoutMs, nonce)
  // Strings: the shell, the scripts and a redirect are written around them, and
  // `push` below encodes the whole document once.
  const reader = _renderToTextStream(renderToStream, h(_Page, { islandsOnly, shown: links.shown }, app), options).getReader()
  const { first, answerStatus } = await readFirstChunk(reader, answer.status)
  // The response has not started: the redirect is the answer.
  if (thrown.redirect !== null) return redirectBeforeHeaders(reader, thrown.redirect, base)
  // Set when the CONSUMER cancels the response body (the client disconnected).
  // From then on nothing is written to it, so a disconnect is never logged or
  // reported as a render failure (an enqueue into the cancelled body threw).
  let cancelled = false

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      const push = (s: string) => controller.enqueue(encoder.encode(s))

      // The stream writes the shell (with the head) as its first chunk; a
      // render whose shell never went out (aborted before it completed) still
      // gets a document.
      const ensureShell = (): void => {
        if (shellSent) return
        shellSent = true
        push(head.renderShell())
      }

      // After the headers, a component's `redirect()` leaves the page in the
      // browser: the redirect markup goes out, the render stops and the
      // document closes without the client entry (nothing hydrates).
      const leave = async (to: StreamRedirect): Promise<void> => {
        ensureShell()
        push(clientRedirectTail(to, safeNonce, base) + p2 + p3)
        await reader.cancel()
      }

      try {
        // Stream app content
        let done = false
        let next: typeof first | undefined = first
        while (!done) {
          // A redirect wakes the loop at once: it never waits for the next
          // chunk (a slow or never-settling Suspense sibling).
          const result = await Promise.race([next ?? reader.read(), thrown.arrived])
          next = undefined
          if (cancelled) return
          // What rendered after the redirect stays out of the document.
          if (thrown.redirect !== null) return await leave(thrown.redirect)
          if (result === null) continue
          done = result.done
          if (result.value) {
            if (islandPreloads && !sawIsland) sawIsland = hasIslandToHydrate(result.value)
            push(result.value)
            shellSent = true
          }
        }

        if (thrown.redirect !== null) return await leave(thrown.redirect)
        ensureShell()
        push(shellTail())
      } catch (err) {
        // Defensive: catastrophic stream-level failure (rare; the SSR pipeline
        // emits its own error markup for component-level errors). Status code
        // is already 200 by the time we get here so we can only emit an
        // inline error script and close the body. Branch is intentionally
        // hard to exercise from tests without mocking `reader.read()`.
        /* v8 ignore start */
        logServerError('Stream render failed', '', err)
        reportStreamError?.(err)
        ensureShell()
        push(`<script>console.error("[pyreon/server] Stream render failed")</script>`)
        push(shellTail())
        /* v8 ignore stop */
      } finally {
        if (!cancelled) controller.close()
      }
    },
    cancel(reason) {
      // Forward the disconnect to the render: without this the inner stream
      // kept rendering until every Suspense boundary settled or timed out
      // (never, with `suspenseTimeoutMs: Infinity`), holding the request's work
      // and memory for a reader that was gone.
      cancelled = true
      return reader.cancel(reason)
    },
  })

  // PR-S6: HEAD short-circuits body production — the stream wasn't
  // attached, the response carries headers + status only.
  const headers = pageHeaders(extraHeaders, answer.denied)
  if (isHead) {
    return new Response(null, {
      status: answerStatus,
      headers,
    })
  }

  return new Response(stream, {
    status: answerStatus,
    headers,
  })
}

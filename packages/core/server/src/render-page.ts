/**
 * `renderPage` — the ONE string-mode page-render pipeline shared by every
 * SSR-shaped consumer:
 *
 *   1. `createHandler` (production runtime SSR, `mode: 'string'`)
 *   2. `@pyreon/zero`'s SSG prerender entry (build-time, per path)
 *   3. `@pyreon/zero`'s dev-server SSR middleware (`renderSsr`)
 *
 * Before this module, each consumer carried its own copy of the same
 * sequence (preload → redirect catch → render → styler collect → loader
 * serialization → status) and the copies DRIFTED — the styler `<style>` tag
 * was present in handler SSR but missing from SSG output for months, the
 * noindex injection had to be added at two call sites, and the loader-data
 * serializer was unified only after a third drift (M2.2). Centralizing the
 * sequence makes that bug class structurally impossible: a per-page concern
 * added here reaches all three consumers at once.
 *
 * What is deliberately NOT here:
 *   - **Template composition.** The three consumers compose differently on
 *     purpose: the handler pre-compiles its template once per process
 *     (`compileTemplate`), SSG uses `injectIntoTemplate` (placeholder
 *     fallbacks + `<div id="app">` handling for user templates), and dev
 *     injects into the Vite-transformed `index.html`. Each keeps its own
 *     composition; this module returns PARTS.
 *   - **Streaming.** `renderToStream` is a structurally different pipeline
 *     (shell flush + per-boundary emission); the handler's stream branch
 *     keeps its own flow.
 *
 * Module-graph note: every consumer must load this module through ITS OWN
 * module graph — the handler via a normal import, the SSG synthetic entry
 * via the SSR sub-build's bundling, and the dev middleware via
 * `ssrLoadModule("@pyreon/server")` — so the `@pyreon/core` / `@pyreon/router`
 * instances this module imports are the SAME instances the user's route
 * components see (context identity; the documented dual-instance hazard).
 */

import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _appComponent, _Page, _serverModeTag } from '@pyreon/core/internal'
import { renderWithHead } from '@pyreon/head/ssr'
import type { Router } from '@pyreon/router'
import {
  getRedirectInfo,
  isNotFoundError,
  preloadRoute,
  safeRedirectLocation,
  RouterProvider,
  serializeLoaderData,
  stringifyLoaderDataForScript,
} from '@pyreon/router'
import { _noteViews } from '@pyreon/router/internal'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { _requestCaughtError, _requestShowedFallback } from '@pyreon/runtime-server/internal'
import { type ClientStyles, pageStylesheets } from './client-styles'
import { provideRequestLocals } from './locals'
import { navigationAnswer, pageRenderedWhole, pageStatus } from './page-status'
import { markGatedPage } from './route-gate'
import { queryOf, storedQueryTag } from './stored-query'
import { createTransferWriter, routeChainApproved } from './transfer-script'

/**
 * The router `renderPage` renders against: `createRouter(...)`'s instance or
 * zero's `createApp(...).router`. `preloadRoute` (loaders) needs the full
 * router, so this is the public `Router` type.
 */
export type RenderablePageRouter = Router

/**
 * How the browser takes over a page: `'app'` (the default) hydrates the whole
 * tree under the router; `'islands'` keeps the page as static HTML and
 * hydrates only its `<pyreon-island>` elements, without starting the app.
 * Declared on a route record as `meta: { hydrate }` (zero's
 * `export const hydrate`), cascading from layouts like any meta key.
 */
export type PageHydration = 'app' | 'islands'

/**
 * The marker an islands-only page carries in its head. The client entry reads
 * it before loading anything (`@pyreon/zero/client`), so it must stay a plain
 * element any script can query: `meta[name="pyreon-hydrate"][content="islands"]`.
 */
export const ISLANDS_ONLY_MARKER = '<meta name="pyreon-hydrate" content="islands">'

/**
 * Where `@pyreon/styler` puts the rules it writes in the browser, on a page that
 * links stylesheets and brings no rules of its own: in front of those links, as
 * on a page with rules. Not an empty `<style>`: `style-src 'self'` refuses that
 * one as well, and reports it on every visit. The styler looks for this element
 * (`PLACE` in its `sheet.ts`) and gives its nonce to the elements that it adds.
 * The nonce may be for scripts only, so the place is no style with a nonce either.
 */
export const stylerPlace = (nonceAttr = ''): string => `<meta name="pyreon-styler" content="rules"${nonceAttr}>`

/** True when a matched chain's merged meta declares an islands-only page. */
export function isIslandsOnlyMeta(meta: Readonly<Record<string, unknown>> | undefined): boolean {
  return meta?.hydrate === 'islands'
}

/**
 * Module preloads for what the client entry loads with a dynamic import, per
 * page kind: `app` on a page that starts the app (with `startClientLazy`, the
 * routes module and the app client), `islands` on an islands-only page that
 * has an island to hydrate (the islands runtime). Base-prefixed hrefs.
 * `@pyreon/zero` computes both from the client build manifest.
 */
export interface ClientStartPreload {
  app?: readonly string[] | undefined
  islands?: readonly string[] | undefined
}

/**
 * True when rendered markup holds an island the client will hydrate
 * (`hydrate: 'never'` islands load nothing). An islands-only page without one
 * loads nothing beyond the entry, so it preloads nothing. zero's SSG applies
 * the same rule (`ssg-plugin.ts`, `pageStartKeys`).
 */
export function hasIslandToHydrate(html: string): boolean {
  return /<pyreon-island\b(?![^>]*\bdata-hydrate="never")/.test(html)
}

/** `<link rel="modulepreload" … crossorigin>` tags, one per line (build-manifest paths, as zero's SSG writes them). */
export function renderModulePreloads(hrefs: readonly string[] = []): string {
  return hrefs.map((href) => `<link rel="modulepreload" href="${href}" crossorigin>`).join('\n')
}

export interface RenderPageOptions {
  /**
   * The incoming request (runtime SSR). Forwarded to `preloadRoute` so
   * loaders can read cookies / auth headers and `throw redirect()` BEFORE
   * the layout renders, and served by the render's request context, so
   * `currentRequest()` and `useCookie` read it. Omit for build-time (SSG)
   * renders.
   */
  request?: Request
  /**
   * Skip running route loaders during preload (lazy components still
   * resolve). Used by the SSG 404 build — layout loaders that touch auth
   * resources must not fire without a real request context.
   */
  skipLoaders?: boolean
  /**
   * Collect CSS-in-JS styles after the render (e.g. `@pyreon/styler`'s
   * `sheet.getStyleTag()`). A returned tag is prepended to the head —
   * UNLESS it is empty (`...></style>` with no rules), which is skipped so
   * styler-less pages don't carry a useless empty `<style>` element.
   *
   * Receives the per-request CSP nonce (from `useRequestLocals().cspNonce`, or
   * `undefined` at SSG/no-CSP). Forward it to `sheet.getStyleTag(nonce)` so the
   * emitted `<style>` is admitted by a strict `style-src 'nonce-…'` policy.
   */
  collectStyles?: ((nonce?: string) => string) | undefined
  /** The stylesheets of the built client: the result then names the ones of this page (`stylesheets`). */
  clientStyles?: ClientStyles | undefined
  /**
   * Middleware locals to bridge into the component tree (runtime SSR —
   * CSP nonce, auth user, etc.). Provided inside the request context so
   * `useRequestLocals()` resolves during the render.
   */
  locals?: Record<string, unknown>
  /**
   * Return `{ kind: 'unmatched' }` instead of rendering when the router
   * matched nothing for `path`. The dev middleware uses this to fall
   * through to its static-404 handling; the production handler and SSG
   * render regardless (their not-found story is the router's synthetic
   * `notFoundComponent` chain, which DOES match).
   */
  bailOnUnmatched?: boolean
  /**
   * The page is stored and answered for every address of its path (a
   * prerender, a page cache): it states the query of `path` in its head, so
   * the browser hydrates it at that query and then goes to the address bar's.
   */
  stored?: boolean
  /**
   * Called once the preload (lazy route components and loaders) has settled,
   * just before the render. Zero's dev SSR uses it to tell a loader failure
   * from a render failure.
   */
  onPreloaded?: () => void
}

export type RenderPageResult =
  /** A loader threw `redirect()` during preload — emit an HTTP redirect. */
  | { kind: 'redirect'; from: string; to: string; status: number }
  /** Nothing matched and `bailOnUnmatched` was set — caller falls through. */
  | { kind: 'unmatched' }
  /**
   * A guard or route middleware threw `notFound()` during preload (the
   * initial navigation) and the app has no not-found page for it (with one,
   * the not-found page above the denier renders, status 404: #5114).
   * Nothing rendered; callers answer a bare 404
   * (`createHandler`), record the path as not prerendered (SSG). A loader's
   * `notFound()` never produces this (it renders the not-found page), and a
   * `notFound()` thrown while RENDERING is an ordinary render failure.
   */
  | { kind: 'guardNotFound' }
  /** Rendered parts for the caller to compose into its template. */
  | {
      kind: 'html'
      /** Rendered app markup (the `<!--pyreon-app-->` slot). */
      appHtml: string
      /** Head tags, with the styler tag already prepended when non-empty. */
      head: string
      /**
       * `useHead({ htmlAttrs })` merged across the page (`{}` when none). Not
       * part of `head`: the caller writes it into its template's `<html>` tag
       * with `applyDocumentAttrs` from `@pyreon/head/ssr`.
       */
      htmlAttrs: Record<string, string>
      /** `useHead({ bodyAttrs })`, for the template's `<body>` tag. */
      bodyAttrs: Record<string, string>
      /**
       * `<script>window.__PYREON_LOADER_DATA__=…</script>` and the transfer
       * script (store state), each only when there is something to send.
       */
      loaderScript: string
      /**
       * 403 when a guard or route middleware refused the page (`false`): the
       * router view is empty. 404 when no route has the address, with or
       * without a not-found page to show for it, when a loader threw
       * `notFound()`, or when a `NotFoundBoundary` caught a component's; 500
       * when a route's `errorComponent` stands in for the page because it
       * threw; else 200 (`page-status.ts`).
       */
      status: number
      /**
       * A guard or route middleware decided this answer: it refused the page
       * (403), or threw `notFound()` and the not-found page above it rendered
       * (404). It is for this visitor and this moment: send it `no-store`.
       */
      denied: boolean
      /**
       * An `<ErrorBoundary>` rendered its fallback in place of a child that
       * threw (#5185). The page is complete and answers its status, but it
       * is not the page: the SSG entry does not prerender it, and ISR (which
       * reads the request's mark) does not store it.
       */
      showedFallback: boolean
      /**
       * The first error a boundary caught while the page rendered, or `null`.
       * With `showedFallback` it says why the page shows a fallback: `null`
       * means that the app answered `notFound()`.
       */
      caughtError: { error: unknown } | null
      /**
       * Source-module ids (`component._hmrId`) of the matched chain's lazy
       * components — the SSG plugin maps these onto the client manifest for
       * per-route `<link rel=modulepreload>`. Empty for non-lazy chains, and
       * for an islands-only page (the browser never loads the route's code).
       */
      routeModules: string[]
      /**
       * The addresses of the page's own stylesheets, in their order: those in
       * `clientStyles` of the layouts and the page that rendered. An error page
       * or a not-found page has its own and not those of the page it stands in
       * for. Link them behind the client entry's (`TemplateData.styles`).
       */
      stylesheets: string[]
      /**
       * `'islands'` when the matched chain declares `meta.hydrate: 'islands'`:
       * the head carries {@link ISLANDS_ONLY_MARKER}, and neither the loader
       * data nor `routeModules` are emitted. `'app'` otherwise.
       */
      hydrate: PageHydration
    }

/**
 * Render one page to composable parts. See the module docstring for what
 * belongs here vs in the callers.
 *
 * Runs the WHOLE sequence — including `preloadRoute` — inside
 * `runWithRequestContext`, matching the production handler's semantic
 * (loaders observe per-request context/store isolation). A preload
 * rejection that is not a `redirect()` rethrows to the caller's error
 * handling (handler → 500, SSG → `errors[]`, dev → Vite error overlay).
 *
 * `router` may be a function that creates it: it is then created inside the
 * render's own request frame, so its computeds belong to the render (a server
 * entry's handler frame ends before a page it renders may).
 */
export async function renderPage(
  App: ComponentFn,
  routerOrFactory: RenderablePageRouter | (() => RenderablePageRouter),
  path: string,
  options: RenderPageOptions = {},
): Promise<RenderPageResult> {
  // `request` is the request the render serves: `currentRequest()` (so
  // `useCookie`) reads it. Inside a server entry's handler frame the render
  // already inherits it; passing it covers a custom host too.
  return runWithRequestContext(async () => {
    const router = typeof routerOrFactory === 'function' ? routerOrFactory() : routerOrFactory
    if (options.locals) provideRequestLocals(options.locals)
    if (options.clientStyles) _noteViews(router)

    try {
      markGatedPage(router)
      if (options.skipLoaders === true) await router.preloadComponents(path)
      else await preloadRoute(router, path, options.request)
      options.onPreloaded?.()
    } catch (err) {
      const info = getRedirectInfo(err)
      if (info) {
        return { kind: 'redirect' as const, from: path, to: safeRedirectLocation(info.url), status: info.status }
      }
      // Caught in the PRELOAD step: only the initial navigation's guards and
      // route middleware reject with `notFound()` here (a loader's is caught
      // by `preloadRoute` and renders the not-found page).
      if (isNotFoundError(err)) return { kind: 'guardNotFound' as const }
      throw err
    }

    const resolved = router.currentRoute()
    // "Unmatched" is about the URL, not the guards: the route at the path,
    // ungated (a guard-denied page hides its chain from `currentRoute()` and
    // must render like production, not as the dev 404).
    const atPath = (router as unknown as { _routeAtPath?: () => typeof resolved })._routeAtPath?.() ?? resolved
    if (
      options.bailOnUnmatched === true
      && (!atPath?.matched || atPath.matched.length === 0)
    ) {
      return { kind: 'unmatched' as const }
    }
    const { status, denied } = navigationAnswer(router)

    const app = h(
      RouterProvider as unknown as ComponentFn,
      { router } as never,
      h(_appComponent(App), null),
    )
    // Per-request CSP nonce (set by e.g. zero's `cspMiddleware` onto
    // `useRequestLocals().cspNonce`). Read ONCE here — the single string-mode
    // choke point, already inside the request context — and thread it to every
    // inline tag this pipeline emits so a strict `script-src`/`style-src
    // 'nonce-…'` policy admits them. Empty at SSG build / no-CSP → no attribute
    // (byte-identical to before). Sanitized to a bare token so it can never
    // break out of the attribute.
    const rawNonce = options.locals?.cspNonce
    const cspNonce
      = typeof rawNonce === 'string' && rawNonce ? rawNonce.replace(/["'<>\s]/g, '') : undefined
    const nonceAttr = cspNonce ? ` nonce="${cspNonce}"` : ''

    // An islands-only page is static HTML plus its islands: the browser never
    // starts the app on it. What only a hydrating app reads is left out below.
    const islandsOnly = isIslandsOnlyMeta(resolved?.meta)

    const shown = new Set<string>()
    let rendered: Awaited<ReturnType<typeof renderWithHead>>
    try {
      rendered = await renderWithHead(h(_Page, { islandsOnly, shown }, app), { nonce: cspNonce })
    } catch (err) {
      // A `redirect()` thrown by a component while it renders (no
      // `<ErrorBoundary>` takes one) is answered like a loader's.
      const info = getRedirectInfo(err)
      if (info) {
        return { kind: 'redirect' as const, from: path, to: safeRedirectLocation(info.url), status: info.status }
      }
      throw err
    }
    const { html: appHtml, head: renderedHead, htmlAttrs, bodyAttrs } = rendered
    // Mark an islands-only page: the client entry reads the marker before
    // loading anything.
    const marker = islandsOnly ? ISLANDS_ONLY_MARKER : options.stored ? storedQueryTag(queryOf(path)) : ''
    const facts = [marker, _serverModeTag()].filter(Boolean).join('\n')
    const head = facts ? `${facts}\n${renderedHead}` : renderedHead

    // Styler (or any CSS-in-JS) tag goes BEFORE @pyreon/head's tags so the
    // cascade orders correctly against user-added <style>/<link> tags. An
    // empty tag (`...></style>`) is skipped: it has nothing to show. The nonce
    // is forwarded so the styler's `<style>` carries it too.
    // An explicit `collectStyles` always wins (SSG passes one; a consumer may
    // want reset semantics or a different engine). Otherwise fall back to the
    // CSS-in-JS collector registered on `globalThis` — @pyreon/styler's
    // singleton sets `__PYREON_STYLER_COLLECT__` on SSR module init, the same
    // dependency-free seam the streaming pipeline reads
    // `__PYREON_STYLER_FLUSH__` through. Without this default, every caller
    // that forgot to wire `collectStyles` shipped class names with no CSS
    // (zero's dev SSR middleware and its production `createServer` both did),
    // and the failure was silent: the page hydrates to the correct DOM, so
    // only first paint is wrong. No styler loaded → no global → `''`, exactly
    // as before.
    const collectStyles =
      options.collectStyles
      ?? (globalThis as { __PYREON_STYLER_COLLECT__?: (nonce?: string) => string })
        .__PYREON_STYLER_COLLECT__
    const styleTag = collectStyles ? collectStyles(cspNonce) : ''
    const stylesheets = pageStylesheets(options.clientStyles, router, { islandsOnly, islands: shown })
    const styles = styleTag.indexOf('></style>') === -1 ? styleTag : ''
    // The rules that the browser adds later go in front of the page's stylesheets, as on a page that has rules already.
    const marked = styleTag && stylesheets.length > 0 && styles.indexOf('<style data-pyreon-styler') === -1
    const place = marked ? stylerPlace(nonceAttr) : ''
    const finalHead = styles || place ? `${styles}${place}\n${head}` : head

    // The loaders still ran: their output is in `appHtml`. Only the blob a
    // hydration would read is left out of an islands-only page.
    const loaderData = islandsOnly ? null : serializeLoaderData(router as never)
    let loaderScript
      = loaderData && Object.keys(loaderData).length > 0
        ? `<script${nonceAttr}>window.__PYREON_LOADER_DATA__=${stringifyLoaderDataForScript(loaderData)}</script>`
        : ''

    // Server-to-browser state (`@pyreon/store`, `@pyreon/query`): what the
    // transfer producers hold for this request once the render is done, inside
    // the request's context so it can only be this request's, and only for a
    // chain the guards approved (as loader data). Nothing registered (an app
    // without those packages) → `''`. Appended to loaderScript so every
    // consumer (handler / SSG / dev) writes it with no caller change.
    if (routeChainApproved(router)) {
      loaderScript += createTransferWriter(nonceAttr)({
        complete: pageRenderedWhole(status),
        loaderData,
      })
    }

    // Store state stays on an islands-only page (above): islands that share
    // a store read it. The route's modules do not: nothing loads them.
    const routeModules = islandsOnly
      ? []
      : (resolved?.matched ?? [])
          .map((r) => (r.component as { _hmrId?: unknown } | undefined)?._hmrId)
          .filter((id): id is string => typeof id === 'string')

    return {
      kind: 'html' as const,
      appHtml,
      head: finalHead,
      htmlAttrs,
      bodyAttrs,
      loaderScript,
      status: pageStatus(status),
      denied,
      showedFallback: _requestShowedFallback(),
      caughtError: _requestCaughtError() ?? null,
      routeModules,
      stylesheets,
      hydrate: islandsOnly ? ('islands' as const) : ('app' as const),
    }
  }, { request: options.request })
}

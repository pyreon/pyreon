/**
 * SSG (Static Site Generation) build hook for `@pyreon/zero`.
 *
 * Activates when `mode: "ssg"` is set in zero's config. After Vite's client
 * build finishes, this plugin:
 *
 *   1. Triggers a programmatic SSR build via Vite's `build()` API, producing
 *      a server bundle in `dist/.zero-ssg-server/` from a synthetic entry
 *      that imports `virtual:zero/routes` and `createServer`.
 *   2. Loads the built handler with dynamic `import()`.
 *   3. Resolves the path list from `config.ssg.paths` (string[], async fn,
 *      or auto-detected from the static-only routes in the route tree).
 *   4. Calls `prerender()` from `@pyreon/server` to render each path.
 *   5. Cleans up the temporary SSR build directory.
 *
 * Before this PR, `mode: "ssg"` and `ssg.paths` were typed in
 * `types.ts` but had no runtime implementation — the plugin file had zero
 * Rollup build hooks. Apps configured for SSG silently shipped a bare SPA
 * shell with no per-route HTML files, which broke direct-URL deploys to
 * static hosts (no `dist/<path>/index.html`, every URL falls back to the
 * SPA index).
 */

import { parseRevalidateLiteral } from './revalidate-literal'
import { term } from '@pyreon/ansi'
import { existsSync } from 'node:fs'
import { recordSsgOutcome } from './ssg-outcome'
import { mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered, withSilent } from '@pyreon/reactivity'
import type { BuildOptions, Plugin, PluginOption, UserConfig } from 'vite'
import { resolveAdapter } from './adapters'
import { HYBRID_BUILD_OUTPUTS, SSG_RENDERER_SUBDIR, SSR_SERVER_SUBDIR, EDGE_SERVER_SUBDIR } from './adapters/contract'
import {
  SSG_BUILD_FLAG,
  SSR_BUILD_FLAG,
  innerBuildActiveInProcess,
} from './build-flags'
import { adoptRouteBase } from './adopt-route-base'
import { resolveConfig } from './config'
import { isApiRoute } from './api-routes'
import { collectFileRouteModes, parseFileRoutes, scanRouteFiles, scanRouteFilesWithExports, type FileRouteModeEntry } from './fs-router'
import { expandRoutesForLocales, type I18nRoutingConfig } from './i18n-routing'
import { assertModesSupported, formatRouteModeTable, type RouteModeEntry, type RouteRules } from './route-modes'
import {
  extractStylerStyleTag,
  hashCss,
  injectSpeculationRules,
  injectViewTransitions,
} from './ssg-enhance'
import {
  _peekMkdirCacheSize,
  _registerSsgEntryRenderer,
  _resetMkdirCache,
  buildSsrBundle,
  injectIntoTemplate,
  materializeEntry,
  syntheticEntryPath,
  mkdirOnce,
  writeFileAtomic,
} from './ssr-build-shared'
import {
  type ViteManifest,
  computeClientStartKeys,
  computeEntryHrefs,
  computeKeysPreloadHrefs,
  computeRoutePreloadHrefs,
  parseExistingModulePreloads,
  renderModulePreloadLinks,
} from './ssg-modulepreload'
import { ensureNoindexMeta } from './not-found'
import { createSsgWorkerPool, type SsgWorkerPool } from './ssg-worker-pool'
import {
  absoluteOgUrl,
  injectOgMeta,
  OG_DEFAULT_HEIGHT,
  OG_DEFAULT_WIDTH,
  ogMetaTags,
  rasterizeOgSvg,
} from './og-route-shared'
import { createHash } from 'node:crypto'
import { writeServiceWorker } from './pwa'
import type { RenderMode, ZeroConfig } from './types'
import { matchWildcards } from './wildcards'

// M2.3 — Server-side perf-harness counter sink (same shape as
// runtime-server). Every emission is gated on the BARE INLINE
// `process.env.NODE_ENV !== 'production'` at the call site (never a local
// `__DEV__` alias — the documented anti-pattern), so bundlers with a
// NODE_ENV define fold the counters out entirely.
//
// Consumers run the build under a process that has installed a sink via
// `@pyreon/perf-harness`'s `install()` / `enable()` API. Without a sink
// installed, the optional chaining short-circuits and emission is free.
// Useful for: CI plugins tracking SSG perf over time, dev profiling, or
// the future `vite build --profile` flag.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// The recursion-gate env flags (`SSG_BUILD_FLAG` for our own prerender
// sub-build, `SSR_BUILD_FLAG` for the ssr-plugin's) live in the shared
// `./build-flags` module — one source of truth for both plugins +
// `buildSsrBundle`, replacing the historical keep-in-sync-by-comment
// literals.

// Synthetic SSR entry source. Imports the user's route tree via the virtual
// module that zero's main plugin already registers, then exports a default
// `(path: string) => Promise<string>` renderer that returns the full HTML
// for a single path.
//
// The entry is materialized to disk (not registered as a virtual module)
// because Rolldown's `rollupOptions.input` phase doesn't reliably resolve
// `\0`-prefixed virtual ids when used as build entries — a virtual id
// returned from `resolveId` works fine for downstream imports but fails
// the entry-resolution stage with `Cannot resolve entry module`.
//
// We do NOT use zero's `createServer` because it wraps the user's App with
// a router whose URL is baked in at App-creation time. SSG needs a fresh
// router per path, so we mirror the dev SSR pipeline (`renderSsr` in
// vite-plugin.ts): per request → new createApp({ url: path }) → preload
// loaders → renderWithHead → serialize loader data → done.
// SSG entry template — see notes above for the design rationale.
//
// **Styler CSS flush.** `@pyreon/styler` accumulates server-rendered CSS
// rules into its singleton `sheet.ssrBuffer` as components render, then
// emits them via `sheet.getStyleTag()`. Before this was wired into the SSG
// path, prerendered HTML carried styler-generated class names (`pyr-1abc23`)
// on every element but had ZERO `<style>` tags in the head — meaning every
// SSG page rendered un-styled until the client JS ran and re-emitted the
// CSS. The fix lazy-imports `@pyreon/styler` so projects that don't use it
// pay nothing, and injects the resulting `<style>` tag into the head ahead
// of @pyreon/head's tags. Per-page isolation comes from `renderPage`'s
// `runWithRequestContext`, which is a styler request scope (see below).
//
// `@pyreon/server`'s `createHandler` exposes the same hook via a
// `collectStyles` option (handler.ts:84-91); the SSG path used to bypass
// that entirely because it builds its own renderer rather than going
// through createHandler.
// PR K (i18n follow-up): the SSG entry needs the configured locales list
// baked in at build time so the per-locale 404 walker can detect which
// RouteRecord serves which locale. Locale info isn't on the runtime
// route records (they're path patterns, not metadata), so the walker
// has to compare paths against the known locale list. Wrapping the
// source template in a function lets the outer plugin pass
// `config.i18n?.locales ?? []` per build.
/** An island the client will hydrate (`hydrate: 'never'` ones load nothing). */
const ISLAND_TO_HYDRATE = /<pyreon-island\b(?![^>]*\bdata-hydrate="never")/

/**
 * #4371 — the client-start chunks one page preloads: the app (lazy entry) on
 * an app page; the islands runtime on an islands-only page, only when it has
 * an island to hydrate (a page without one loads nothing beyond the entry).
 */
function pageStartKeys(
  hydrate: 'app' | 'islands' | undefined,
  appHtml: string,
  keys: { app: string[]; islands: string[] },
): string[] {
  if (hydrate !== 'islands') return keys.app

  return ISLAND_TO_HYDRATE.test(appHtml) ? keys.islands : []
}

const renderSsgEntrySource = (
  locales: readonly string[] = [],
  appMode: string = 'ssg',
  routeRules?: Record<string, { renderMode?: string }>,
): string => {
  const i18nLocalesLiteral = JSON.stringify(locales)
  const appModeLiteral = JSON.stringify(appMode)
  const routeRulesLiteral = routeRules ? JSON.stringify(routeRules) : 'undefined'

  return `
import { routes } from "virtual:zero/routes"
// h / renderWithHead / runWithRequestContext serve ONLY the legacy
// standalone-404 fallback below (router-less, pre-L5 tree shapes).
// Every routed render goes through the shared renderPage pipeline.
import { h } from "@pyreon/core"
import { renderWithHead } from "@pyreon/head/ssr"
import { renderPage } from "@pyreon/server"
import { runWithRequestContext } from "@pyreon/runtime-server"
import { collectRouteModes, createApp, prerenderServerIslandLocals, resolveRenderModeForPath } from "@pyreon/zero/server"
import { renderOgSvgFromLoaded } from "@pyreon/zero/internal-server"

// Phase 2 — route-level render modes. The plugin filters/validates the
// resolved path list through THESE exports so build-time mode decisions
// use the SAME resolution (route-record meta.renderMode, leaf-first with
// layout cascade, app-mode default) as the runtime dispatch in
// entry-server.ts — one implementation, no drift.
const __appMode = ${appModeLiteral}
const __routeRules = ${routeRulesLiteral}
export const __routeModeEntries = collectRouteModes(routes, __appMode, __routeRules)
export function __resolveRenderMode(path) {
  return resolveRenderModeForPath(routes, path, __appMode, __routeRules)
}

// Lazy-imported styler integration. Projects that don't depend on
// @pyreon/styler skip this entirely (the import fails silently, the
// helper stays a no-op). Hot path: an awaited dynamic import resolved
// once at entry-module evaluation, then sync calls per request.
//
// **Per-page CSS.** Every page renders inside runWithRequestContext, which
// is also a styler SSR scope, so getStyleTag() returns exactly the rules
// THAT page's render used, plus the ambient rules (module-level keyframes
// and static createGlobalStyle) every page carries. A page's CSS is
// therefore independent of which pages were prerendered before it. (This
// comment used to claim styled() inserts at module-eval and render never
// pushes — true of the static path, which is why render now calls
// sheet.markUsed; without a scope the unreset singleton buffer made every
// page carry every earlier page's rules, in an order that depended on the
// prerender order.)
// NOTE: this is TEMPLATE TEXT emitted verbatim into the generated
// __pyreon-zero-ssg-entry.js — it must be plain JS (no TS type annotations,
// or the generated .js fails to parse). The nonce param is forwarded for CSP
// (renderPage calls collectStyles(nonce); SSG has no per-request nonce, so it
// arrives undefined → getStyleTag(undefined) → no nonce, which is correct).
let __pyreonGetStylerTag = () => ""
try {
  const stylerMod = await import("@pyreon/styler")
  if (stylerMod && stylerMod.sheet && typeof stylerMod.sheet.getStyleTag === "function") {
    __pyreonGetStylerTag = (nonce) => stylerMod.sheet.getStyleTag(nonce)
  }
} catch {
  // No @pyreon/styler in the project — leave the no-op stub in place.
}

// PR E — \`__ZERO_BASE__\` is the Vite-defined build-time constant
// carrying the value of \`zero({ base })\`. Read it once at module
// eval and forward to createRouter via createApp so SSG-rendered
// pages have correctly-prefixed RouterLink hrefs that match the
// asset URLs Vite already prefixed in the built HTML template.
const __ssgBase = typeof __ZERO_BASE__ !== "undefined" && __ZERO_BASE__ !== "/"
  ? __ZERO_BASE__
  : undefined

export default async function renderPath(path, options) {
  const { App, router } = createApp({
    routes,
    routerMode: "history",
    // The router strips its base from \`url\`: hand it the base-ful path (as the
    // server handler does), so a route whose path starts with the base
    // (\`/docs/x\` under \`/docs\`) is the one whose guards run and that renders.
    url: (__ssgBase ?? "").replace(/\\/$/, "") + path,
    ...(__ssgBase ? { base: __ssgBase } : {}),
  })

  // Phase 1 (render-pipeline unification): the per-page sequence — preload →
  // redirect catch → render → styler collect → loader script → status →
  // routeModules — is the SHARED \`renderPage\` from @pyreon/server, the same
  // function the production runtime handler and zero's dev SSR middleware
  // run. This entry only supplies the app/router (createApp, with the PR E
  // base) and the styler collector, then maps the result for the outer
  // plugin. Pre-unification this body was a hand-copied variant that
  // DRIFTED from the handler (styler tag, noindex, serializer — see
  // render-page.ts's docstring for the receipts).
  //
  // PR C semantics preserved: \`isNotFound\` → \`skipLoaders\` so parent-layout
  // loaders that touch auth resources don't fire during the static 404
  // build. PR B semantics preserved: a loader-thrown \`redirect()\` comes
  // back as \`{ kind: 'redirect' }\` for the redirect manifest.
  const result = await renderPage(App, router, path, {
    skipLoaders: options?.isNotFound === true,
    collectStyles: __pyreonGetStylerTag,
    // Server-island markers on a prerendered page are signed (no expiry)
    // with the shared PYREON_ISLAND_SECRET — see prerenderServerIslandLocals.
    locals: prerenderServerIslandLocals(path, __ssgBase),
  })
  if (result.kind === "redirect") {
    return { kind: "redirect", from: path, to: result.to, status: result.status }
  }
  // A guard or route middleware threw \`notFound()\`: the path is not
  // prerendered (no page is written); the build records it.
  if (result.kind === "guardNotFound") {
    throw new Error("[Pyreon] " + path + " was not prerendered: a guard or route middleware threw notFound(). Throw notFound() from the route's loader to prerender a not-found page.")
  }
  // An \`<ErrorBoundary>\` rendered its fallback because a child threw
  // (#5185): the page answers 200 at runtime, but a prerendered file would
  // ship the fallback as the page until the next build. The path fails, as
  // the throw failed it before boundaries worked on the server.
  // A \`NotFoundBoundary\` that caught a component's \`notFound()\` (the page
  // answers 404 at runtime) is not prerendered either, like a guard's.
  if (result.showedFallback) {
    throw new Error(result.status === 404
      ? "[Pyreon] " + path + " was not prerendered: a component threw notFound() and a NotFoundBoundary rendered its fallback (the page answers 404). Throw notFound() from the route's loader to prerender a not-found page."
      : "[Pyreon] " + path + " was not prerendered: an <ErrorBoundary> rendered its fallback because a child threw while the page rendered (the error was logged above). Fix the error, or handle the failure in the route's loader.")
  }
  // Route OG images: render the leaf route's \`og\` export to SVG with the
  // loader data THIS render already produced (loaders run once per path).
  // Rasterization happens in the outer plugin (Node + sharp).
  // A page whose guards did not approve it gets no card either.
  const ogSvg = options?.isNotFound === true
    || router._initialGate?.() === true
    || router.currentRoute().isNotFound === true
    ? null
    : await renderOgSvgFromLoaded(routes, path, router._loaderData)
  return {
    kind: "html",
    appHtml: result.appHtml,
    head: result.head,
    htmlAttrs: result.htmlAttrs,
    bodyAttrs: result.bodyAttrs,
    loaderScript: result.loaderScript,
    routeModules: result.routeModules,
    hydrate: result.hydrate,
    ogSvg,
  }
}

// ─── getStaticPaths enumeration (PR A) ──────────────────────────────────────
//
// Walks the generated routes tree and collects every dynamic route's
// \`getStaticPaths\` function alongside its URL pattern. The SSG plugin
// calls this once before rendering and uses the returned map to expand
// dynamic routes (\`/posts/:id\` × \`[{id:'a'},{id:'b'}]\` → \`/posts/a\`,
// \`/posts/b\`). Routes without \`getStaticPaths\` are absent from the map.
//
// Why we collect ALL routes here instead of resolving on-demand: the
// SSG plugin's \`resolvePaths\` runs in the OUTER Vite plugin context (no
// access to the bundled routes module). The SSR sub-build is the only
// place where the user's compiled route exports are reachable, so we
// expose a sync collector that lets the plugin call user functions
// indirectly via the entry's exports.
function collectStaticPathsRegistry(rs, out) {
  for (const r of rs) {
    if (typeof r.getStaticPaths === "function" && typeof r.path === "string") {
      out.set(r.path, r.getStaticPaths)
    }
    if (Array.isArray(r.children)) collectStaticPathsRegistry(r.children, out)
  }
  return out
}

/** Map of \`urlPath → getStaticPaths function\` for every dynamic route. */
export const __getStaticPathsRegistry = collectStaticPathsRegistry(routes, new Map())

// ─── 404 emission (PR C) ────────────────────────────────────────────────────
//
// Locales the build was configured for (PR H: \`zero({ i18n: { locales } })\`).
// Injected as a JSON-literal by the outer plugin so the walker can detect
// which RouteRecord serves which locale by matching its \`path\` against
// the \`/\${locale}\` / \`/\${locale}/*\` prefix. Empty array = no i18n,
// single-default-locale shape, walker collects exactly one entry keyed
// by \`null\` and the closeBundle writes a single \`dist/404.html\`.
const __i18nLocales = ${i18nLocalesLiteral}

// Walk the route tree and return ALL \`notFoundComponent\` references,
// keyed by which locale subtree they were found in (or \`null\` for the
// default / no-i18n case). fs-router attaches \`_404.tsx\` to its parent
// layout's RouteRecord (or to each page record when no wrapping layout
// exists — which is the per-locale subtree shape under PR H's root-
// layout-skip). The walker collects the FIRST match per locale via
// depth-first traversal: the per-locale subtree's \`notFoundComponent\`
// wins over the root's for that locale.
//
// Locale detection: a RouteRecord serves locale \`X\` if its \`path\`
// matches \`/X\` or starts with \`/X/\`. The default-locale entry
// (under \`prefix-except-default\` strategy) is keyed by \`null\` since
// its path doesn't carry a locale prefix.
function findNotFoundComponentsByLocale(rs, currentLocale) {
  const result = new Map()
  function walk(records, ambient) {
    for (const r of records) {
      const path = typeof r.path === "string" ? r.path : ""
      let locale = ambient
      for (const l of __i18nLocales) {
        if (path === \`/\${l}\` || path.startsWith(\`/\${l}/\`)) {
          locale = l
          break
        }
      }
      if (typeof r.notFoundComponent === "function") {
        if (!result.has(locale)) result.set(locale, r.notFoundComponent)
      }
      if (Array.isArray(r.children)) walk(r.children, locale)
    }
  }
  walk(rs, currentLocale)
  return result
}
export const __notFoundComponentsByLocale = findNotFoundComponentsByLocale(routes, null)

// Back-compat: legacy single-export, picks up whatever the walker
// classified as \`null\`-locale (default-locale or non-i18n root 404).
// External callers (none currently in main, but downstream consumers
// that imported this export pre-PR) keep working.
export const __notFoundComponent = __notFoundComponentsByLocale.get(null) ?? null

// Render the not-found component THROUGH the router (PR L5). We navigate
// to a synthetic non-matching probe URL per locale — \`resolveRoute\`
// (post-L5) walks the route tree finding the deepest parent
// \`notFoundComponent\` and builds a matched chain
// \`[...ancestorLayouts, syntheticLeaf]\`. The leaf carries the
// not-found component; rendering through the normal pipeline produces
// HTML WITH layout chrome — same headers, footers, navigation as
// regular pages. The locale prefix in the probe URL ensures the right
// per-locale layout subtree matches (under PR H's prefix strategy).
//
// Pre-L5 behavior (\`h(component, null)\` standalone) is preserved as a
// fallback when the route tree has \`notFoundComponent\` at the root
// but no \`isNotFound\` chain forms (older route shapes). The outer
// plugin checks \`__notFoundComponentsByLocale\` first to gate emission
// — if no notFoundComponent exists anywhere, \`__renderNotFound\` is
// never called.
export async function __renderNotFound(locale) {
  // Probe URL chosen to be highly improbable as a real route. The
  // suffix is deliberately literal (no \`Math.random\`) so build
  // outputs are deterministic across runs.
  const probePath = locale == null
    ? "/__pyreon_not_found_probe__"
    : \`/\${locale}/__pyreon_not_found_probe__\`

  // Try the router-driven path first. If the route tree has a parent
  // \`notFoundComponent\` reachable from the probe URL, resolveRoute's
  // fallback builds the chain through the layout and the normal render
  // pipeline produces 404 HTML wrapped in layout chrome.
  //
  // PR C — pass \`isNotFound: true\` so renderPath skips parent-layout
  // loaders. Layout loaders that hit auth resources / external APIs
  // shouldn't fire when generating a static 404 page (the build has
  // no real request context). Lazy components still resolve; only
  // \`r.loader()\` invocations are skipped.
  const result = await renderPath(probePath, { isNotFound: true })
  if (result && result.kind === "html") {
    return {
      appHtml: result.appHtml,
      head: result.head,
      htmlAttrs: result.htmlAttrs,
      bodyAttrs: result.bodyAttrs,
      loaderScript: result.loaderScript,
    }
  }

  // Fallback for tree shapes where the resolver returns empty matched
  // (no notFoundComponent walkable from this probe path). Render the
  // component standalone — same shape pre-L5.
  const component = locale == null
    ? (__notFoundComponentsByLocale.get(null) ?? __notFoundComponent)
    : __notFoundComponentsByLocale.get(locale)
  if (typeof component !== "function") return null

  return runWithRequestContext(async () => {
    const vnode = h(component, null)
    const { html: appHtml, head, htmlAttrs, bodyAttrs } = await renderWithHead(vnode)

    const styleTag = __pyreonGetStylerTag()
    const isEmpty = !styleTag || styleTag.indexOf("></style>") !== -1
    const finalHead = isEmpty ? head : styleTag + "\\n" + head

    return { appHtml, head: finalHead, htmlAttrs, bodyAttrs, loaderScript: "" }
  })
}
`.trimStart()
}

// Register the SSG-specific renderer with the shared dispatcher.
// See `ssr-build-shared.ts:_registerSsgEntryRenderer` for the
// dependency-inversion rationale (keeps the SSG locale walker
// co-located with its closeBundle wiring while letting the shared
// dispatcher pick the right renderer for `kind: 'ssg'`).
_registerSsgEntryRenderer(renderSsgEntrySource)

// Marker env var used to skip the SSG hook on the recursive SSR
// sub-build — the SSR pass loads the same vite config + same plugin
// chain. Per-mode flag namespaces (SSG vs SSR) eliminate the
// cross-mode flag-leak failure class.
const SSR_ENTRY_FILENAME = '__pyreon-zero-ssg-entry.js'

/** Per-route enumerator. URL pattern (`/posts/:id`) → params list. */
export type GetStaticPathsRegistry = Map<
  string,
  () => Promise<Array<{ params: Record<string, string> }>> | Array<{ params: Record<string, string> }>
>

/**
 * Substitute concrete values for `:param` / `:param*` segments in a URL
 * pattern. Mirrors the inverse of `filePathToUrlPath`.
 *
 *   /posts/:id            × { id: 'a' }            → /posts/a
 *   /posts/:id/:slug      × { id: 'a', slug: 'b' } → /posts/a/b
 *   /blog/:rest*          × { rest: 'a/b' }         → /blog/a/b   (catch-all preserves slashes)
 *
 * Missing params or empty values throw — the SSG plugin treats this as a
 * `getStaticPaths` error and records it in the per-path errors array.
 */
export function expandUrlPattern(pattern: string, params: Record<string, string>): string {
  return pattern
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg
      const isCatchAll = seg.endsWith('*')
      const name = isCatchAll ? seg.slice(1, -1) : seg.slice(1)
      const value = params[name]
      if (value === undefined || value === '') {
        throw new Error(
          `[Pyreon] [zero:ssg] getStaticPaths for "${pattern}" returned params without "${name}"`,
        )
      }
      // Path-escape guard. The value is substituted verbatim into the
      // URL that becomes a `dist/<path>/index.html` write target. A
      // single (non-catch-all) `:slug` is ONE segment — a value
      // containing `/` or being `.`/`..` (e.g. an unsanitized CMS slug
      // `../../secret`) would escape the intended structure and write
      // outside it. Catch-all `:slug*` legitimately spans segments
      // (`a/b/c`), so it's exempt from the `/` check but still rejects
      // `.`/`..` traversal segments.
      const segs = isCatchAll ? value.split('/') : [value]
      if (
        (!isCatchAll && value.includes('/')) ||
        segs.some((s) => s === '.' || s === '..')
      ) {
        throw new Error(
          `[Pyreon] [zero:ssg] getStaticPaths for "${pattern}" produced an unsafe "${name}" value ` +
            `(${JSON.stringify(value)}): a ${isCatchAll ? 'catch-all' : 'dynamic'} segment ` +
            `must not contain path-traversal ("." / "..")${isCatchAll ? '' : ' or "/"'}.`,
        )
      }

      return value
    })
    .join('/')
}

/**
 * Auto-detect static paths from the route tree AND expand dynamic routes
 * via each route's `getStaticPaths` export (when present). A "static" path
 * is one with NO dynamic segments (`[id]`, `[...rest]`); a "dynamic" path
 * with `getStaticPaths` is expanded via the registry; remaining dynamic
 * routes are silently skipped (the user must hand-list them in
 * `ssg.paths`).
 */
/**
 * Loud, mode-aware warning for a dynamic route that SSG cannot enumerate.
 * Deduped per source file (i18n fan-out produces one FileRoute per locale).
 */
async function warnUnenumeratedDynamicRoute(
  filePath: string,
  pattern: string,
  warned: Set<string>,
  modes: () => Promise<Map<string, FileRouteModeEntry>>,
): Promise<void> {
  if (warned.has(filePath)) return
  warned.add(filePath)
  if (isApiRoute(filePath)) return // runtime-only by definition
  // Only a route that RESOLVES to 'ssg' is a missing page. A non-static
  // mode — declared on the page or a layout, set by a routeRules glob,
  // inferred under mode: 'auto', or simply the app mode of a hybrid build —
  // is served by the CSR shell or the server, so the skip is intentional.
  // Same resolver as the mode table (collectFileRouteModes). A computed
  // renderMode is unknowable here: better loud than silent.
  const entry = (await modes()).get(filePath)
  if (entry && entry.source !== 'computed' && entry.mode !== 'ssg') return
  console.warn(
    `[Pyreon] SSG: dynamic route "${filePath}" (${pattern}) has no \`getStaticPaths\` — no page will be emitted for it.\n`
      + `  Fix one of:\n`
      + `    • export const getStaticPaths = () => [{ params: { … } }]  (enumerate the pages)\n`
      + `    • zero({ ssg: { paths: [...] } })                          (hand-list concrete URLs)\n`
      + `    • export const renderMode = 'spa'                          (client-rendered shell is intended)`,
  )
}

async function autoDetectStaticPaths(
  routesDir: string,
  registry?: GetStaticPathsRegistry,
  errors: { path: string; error: unknown }[] = [],
  i18n?: I18nRoutingConfig,
  rules?: RouteRules,
  appMode: RenderMode | 'auto' = 'ssg',
): Promise<string[]> {
  // Routes dir missing → fall back to "/" anyway. A project that doesn't
  // expose routes via fs-routing (custom routes module, single-page app
  // shell, etc.) still needs at least an index.html so static hosts have
  // a default response. The user can always set explicit `ssg.paths` to
  // override this floor.
  if (!existsSync(routesDir)) return ['/']
  const files = await scanRouteFiles(routesDir)
  // PR H — fan routes into per-locale variants when `i18n` is configured.
  // Each duplicated FileRoute carries the same `getStaticPaths` enumerator
  // (via `exports`) so dynamic + i18n cardinality compounds naturally:
  // `/blog/[slug]` × `[en, de]` × 3 slugs → 6 paths under
  // `prefix-except-default`.
  const baseRoutes = parseFileRoutes(files)
  const fileRoutes = i18n ? expandRoutesForLocales(baseRoutes, i18n) : baseRoutes

  const out: string[] = []
  // Which route FILE produced each path. The dedup below exists for benign
  // repeats from ONE route (a getStaticPaths returning a slug twice); two
  // DIFFERENT files producing one URL is the collision `assertNoPathCollisions`
  // guards — and deduping first had made that guard dead for every
  // auto-detected path, so a static `posts/new.tsx` silently won over a
  // `posts/[id].tsx` enumerating `new`.
  const producers = new Map<string, Set<string>>()
  const produce = (path: string, file: string): void => {
    out.push(path)
    let byFile = producers.get(path)
    if (!byFile) producers.set(path, (byFile = new Set()))
    byFile.add(file)
  }
  const warnedDynamicFiles = new Set<string>()
  // Per-file resolved modes, scanned once and only if a dynamic route needs it.
  let modesByFile: Promise<Map<string, FileRouteModeEntry>> | undefined
  const modes = (): Promise<Map<string, FileRouteModeEntry>> =>
    (modesByFile ??= collectFileRouteModes(routesDir, appMode, rules).then(
      (entries) => new Map(entries.map((e) => [e.filePath, e])),
    ))
  for (const r of fileRoutes) {
    if (r.isLayout || r.isError || r.isLoading || r.isNotFound) continue
    const path = r.urlPath
    if (!path) continue

    // Static path — emit as-is.
    if (!/[:*]/.test(path)) {
      produce(path, r.filePath)
      continue
    }

    // Dynamic path — expand via getStaticPaths if available.
    const enumerator = registry?.get(path)
    if (!enumerator) {
      // A dynamic route with no getStaticPaths cannot be enumerated — NO
      // page will exist for it in dist. Historically this skip was SILENT
      // (the sharpest DX failure in the mode system: the user thinks the
      // route is prerendered; production 404s). Warn loudly with the fix,
      // unless the route file explicitly declares a non-static renderMode
      // ('spa' gets the CSR shell; 'ssr'/'isr' are served by the hybrid
      // server) or is an API route (runtime-only by definition).
      await warnUnenumeratedDynamicRoute(r.filePath, path, warnedDynamicFiles, modes)
      continue
    }

    try {
      const result = await enumerator()
      if (!Array.isArray(result)) {
        throw new Error(
          `[Pyreon] getStaticPaths for "${path}" must return an array, got ${typeof result}`,
        )
      }
      for (const entry of result) {
        if (!entry || typeof entry !== 'object' || !entry.params) {
          throw new Error(
            `[Pyreon] getStaticPaths for "${path}" returned an entry without "params"`,
          )
        }
        produce(expandUrlPattern(path, entry.params), r.filePath)
      }
    } catch (error) {
      errors.push({ path, error })
    }
  }

  // Dedup (order-preserving). The same concrete path can be produced
  // more than once — a `getStaticPaths` returning a duplicate slug, or
  // i18n route fan-out colliding — which otherwise renders the same
  // `dist/<path>/index.html` twice (wasted work + last-write race) and
  // feeds a duplicate `<url>` into the SSG→sitemap merge.
  const collisions = [...producers].filter(([, byFile]) => byFile.size > 1).map(([p]) => p)
  if (collisions.length > 0) throw new Error(formatPathCollisionError(collisions.sort()))
  const deduped = [...new Set(out)]

  // Always include "/" as a fallback if no static routes were found —
  // a project with only dynamic routes still needs an index.html for the
  // host to know where to send unmatched URLs.
  return deduped.length > 0 ? deduped : ['/']
}

async function resolvePaths(
  config: ZeroConfig,
  routesDir: string,
  registry?: GetStaticPathsRegistry,
  errors: { path: string; error: unknown }[] = [],
): Promise<string[]> {
  const explicit = config.ssg?.paths
  // Explicit paths REPLACE auto-detection (documented on ZeroConfig.ssg.paths)
  // — but replacing route-level getStaticPaths exports SILENTLY is a trap
  // (the route file says "enumerate me", the config quietly wins). Surface
  // the double declaration once so the precedence is never a surprise.
  if (explicit !== undefined && registry !== undefined && registry.size > 0) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] SSG: zero({ ssg: { paths } }) is set, so auto-detection is skipped — the ${registry.size} route-level getStaticPaths export(s) (${[...registry.keys()].join(', ')}) are IGNORED. Remove ssg.paths to let the route files enumerate themselves, or fold their URLs into ssg.paths.`,
    )
  }
  if (typeof explicit === 'function') {
    const result = await explicit()
    return Array.isArray(result) ? result : []
  }
  if (Array.isArray(explicit)) return explicit

  return autoDetectStaticPaths(routesDir, registry, errors, config.i18n, config.routeRules, fileModeFor(config))
}

// `writeFileAtomic`, `mkdirOnce`, `_resetMkdirCache` are imported from
// `./ssr-build-shared` (see top-level imports). See that module's JSDoc
// for the atomic-rename / per-build-cache contract — both shared across
// the SSG + SSR/ISR plugins so the cleanup recipe can never diverge.

/**
 * The app mode the file-level resolver needs: `'auto'` when inference is on
 * (the internal config only carries the resolved pipeline mode), so inferred
 * routes resolve exactly as the routes module stamps them.
 */
function fileModeFor(config: ZeroConfig): RenderMode | 'auto' {
  return config._autoMode ? 'auto' : (config.mode ?? 'ssr')
}

/**
 * Phase 2 — cheap hybrid pre-check: does any page RESOLVE to 'ssg' or 'spa'?
 * Uses the same file-level resolver as the mode table (`collectFileRouteModes`:
 * page > layout > routeRules > mode: 'auto' inference > app mode), so a route
 * the table prints as `○ ssg` always gets the prerender pass. It used to scan
 * only for a literal `renderMode` export, so inferred and routeRules-declared
 * static routes were silently served by SSR instead. The AUTHORITATIVE
 * per-path decision is still the SSG entry's `__resolveRenderMode`; this only
 * decides whether the pass is worth its SSR sub-build. A computed renderMode
 * is unknowable here, so it runs the pass.
 */
async function hybridHasStaticRoutes(routesDir: string, config: ZeroConfig): Promise<boolean> {
  if (!existsSync(routesDir)) return false
  const entries = await collectFileRouteModes(routesDir, fileModeFor(config), config.routeRules)
  return entries.some((e) => e.source === 'computed' || e.mode === 'ssg' || e.mode === 'spa')
}

/**
 * Build the per-locale breakdown summary string for the closeBundle log.
 *
 * M2.5 — Computes per-locale path counts from `writtenPaths` by checking
 * each path's leading segment against the configured locale list. Paths
 * with no locale prefix go to the default locale (under
 * `prefix-except-default`) or are skipped (under `prefix`, where every
 * locale carries an explicit prefix — unprefixed paths are unexpected).
 *
 * Returns `` ` [en: 100, de: 100, cs: 100]` `` (with leading space) for
 * pretty concatenation into the summary line, or empty string when i18n
 * is unconfigured / writtenPaths is empty.
 *
 * @internal Exposed via `_internal.buildLocaleSummary` for unit tests.
 */
function buildLocaleSummary(
  writtenPaths: readonly string[],
  i18n: I18nRoutingConfig,
): string {
  if (writtenPaths.length === 0 || i18n.locales.length === 0) return ''
  const counts = new Map<string, number>()
  for (const locale of i18n.locales) counts.set(locale, 0)
  const defaultLocale = i18n.defaultLocale ?? i18n.locales[0] ?? ''
  const strategy = i18n.strategy ?? 'prefix-except-default'
  for (const p of writtenPaths) {
    // Split on '/' — `/de/about` → ['', 'de', 'about']; `/about` → ['', 'about']
    const firstSeg = p.split('/')[1]
    if (firstSeg && counts.has(firstSeg)) {
      counts.set(firstSeg, (counts.get(firstSeg) ?? 0) + 1)
    } else if (strategy === 'prefix-except-default' && defaultLocale) {
      // Unprefixed path under prefix-except-default belongs to the default locale.
      counts.set(defaultLocale, (counts.get(defaultLocale) ?? 0) + 1)
    }
    // Under `prefix` strategy: unprefixed paths are unexpected (every
    // locale should carry an explicit prefix). Silently skip — the
    // path-collision detector (M1.4) would have caught structurally
    // invalid duplicates anyway.
  }
  const parts: string[] = []
  for (const locale of i18n.locales) parts.push(`${locale}: ${counts.get(locale) ?? 0}`)

  return ` [${parts.join(', ')}]`
}

/**
 * Detect duplicate URLs in the resolved-paths list. Returns the duplicates
 * (sorted, unique). Empty array = no collisions.
 *
 * The render loop's `writtenPaths.push(p)` would silently last-wins on
 * duplicates — two routes producing the same URL would have one's HTML
 * overwrite the other's with no error. Catching the collision before
 * render makes the conflict visible at the source-of-truth (the routes
 * tree), not at the symptom (mysterious HTML drift between rebuilds).
 *
 * @internal Exposed via `_internal.detectPathCollisions` for unit tests.
 */
function detectPathCollisions(paths: readonly string[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const p of paths) {
    if (seen.has(p)) duplicates.add(p)
    seen.add(p)
  }

  return [...duplicates].sort()
}

/**
 * A `_redirects` file combining the app's own (from `public/`, already in
 * dist) with the ones loaders produced at build time. The user's rules come
 * first: static hosts apply the first matching rule.
 */
function mergeRedirectsFile(existing: string, generated: string): string {
  return existing.trim() ? `${existing.trimEnd()}\n${generated}` : generated
}

/** Format a path-collision error message with actionable guidance. */
/**
 * Wiring helper: run the collision detector + throw with the formatted error
 * when any collisions are found. The closeBundle handler calls this between
 * `resolvePaths` and the render loop. Factored out so unit tests can exercise
 * the full "detect → throw" path without spinning up a Vite SSR sub-build.
 *
 * @internal Exposed via `_internal.assertNoPathCollisions` for unit tests.
 */
function assertNoPathCollisions(paths: readonly string[]): void {
  const collisions = detectPathCollisions(paths)
  if (collisions.length > 0) {
    throw new Error(formatPathCollisionError(collisions))
  }
}

/** A prerendered route whose output would land under a reserved top-level name. */
export interface ReservedOutputCollision {
  path: string
  /** The file the route would write, relative to the output dir */
  target: string
  /** The reserved name it lands under */
  name: string
}

/**
 * Prerendered routes whose output would land under a top-level name the build
 * or the adapter writes into the output dir (#4259). Format-aware: under
 * `ssg.format: 'file'` the route `/server` writes `server.html`, which no
 * output owns, so it is not a collision. Compared case-insensitively, because
 * a case-insensitive file system (macOS, Windows) merges `Server/` and
 * `server/`.
 *
 * @internal Exposed via `_internal.findReservedOutputCollisions` for unit tests.
 */
export function findReservedOutputCollisions(
  distDir: string,
  paths: readonly string[],
  format: SsgFormat,
  reserved: readonly string[],
): ReservedOutputCollision[] {
  const names = new Map(reserved.map((n) => [n.toLowerCase(), n]))
  const out: ReservedOutputCollision[] = []
  for (const path of paths) {
    for (const file of selectSsgTargets(distDir, path, format)) {
      const target = relative(distDir, file).split(sep).join('/')
      const name = names.get((target.split('/')[0] as string).toLowerCase())
      if (name !== undefined) out.push({ path, target, name })
    }
  }

  return out
}

/** What each name zero reserves itself holds, for the error message. */
const BUILD_OUTPUT_OWNERS: Record<string, string> = {
  [SSR_SERVER_SUBDIR]: 'the SSR server bundle',
  [EDGE_SERVER_SUBDIR]: 'the edge server bundle',
  [SSG_RENDERER_SUBDIR]: 'the prerender renderer',
  '.vite': "Vite's build manifest",
}

/**
 * Fail the build when a prerendered route would be written under a reserved
 * output name. Before this, the build listed the route in
 * `_pyreon-ssg-paths.json` and printed `○ ssg`, then the SSR sub-build or the
 * adapter's staging overwrote or dropped its HTML and the route silently
 * server-rendered.
 *
 * @internal Exposed via `_internal.assertNoReservedOutputCollisions` for unit tests.
 */
function assertNoReservedOutputCollisions(
  distDir: string,
  paths: readonly string[],
  format: SsgFormat,
  hybrid: boolean,
  adapter: { name: string; reservedOutputs?: readonly string[] | undefined },
): void {
  const own = hybrid ? HYBRID_BUILD_OUTPUTS : [SSG_RENDERER_SUBDIR, '.vite']
  const adapterNames = hybrid ? (adapter.reservedOutputs ?? []) : []
  const collisions = findReservedOutputCollisions(distDir, paths, format, [...own, ...adapterNames])
  if (collisions.length === 0) return
  const outDirName = distDir.split(sep).pop() ?? 'dist'
  const lines = collisions.map((c) => {
    const owner = BUILD_OUTPUT_OWNERS[c.name] ?? `the ${adapter.name} adapter's deploy output`
    return `  - '${c.path}' → ${outDirName}/${c.target} is under "${c.name}" (${owner})`
  })
  throw new Error(
    `[Pyreon] ${collisions.length} prerendered route(s) would be written where the build puts its own output:\n${lines.join('\n')}\n` +
      `Each page's HTML would be overwritten or dropped while the route stayed listed as prerendered, so it would silently server-render. ` +
      `Rename the route (for example '/${collisions[0]!.name.replace(/^\./, '')}-page'), or give it renderMode 'ssr' so the server renders it.`,
  )
}

function formatPathCollisionError(duplicates: readonly string[]): string {
  const list = duplicates.map((p) => `  - ${p}`).join('\n')
  return `[Pyreon] SSG path collision — ${duplicates.length} URL(s) resolved by multiple routes:\n${list}\nThis happens when a static route + getStaticPaths return overlap, or two getStaticPaths enumerators produce the same URL. Inspect your routes tree and ensure each URL is produced by exactly one route.`
}

function resolveOutputPath(distDir: string, path: string): string {
  if (path === '/') return join(distDir, 'index.html')
  if (path.endsWith('.html')) return join(distDir, path)
  return join(distDir, path, 'index.html')
}

/**
 * The file-form output target for a NORMAL route — `/resume` →
 * `dist/resume.html`, `/blog/post` → `dist/blog/post.html`. Callers
 * (`selectSsgTargets`) exclude `/` (no `dist/.html`) and already-`.html`
 * paths (those ARE the file form already), so this only ever sees a
 * leading-slash route with ≥1 segment.
 */
function resolveFileOutputPath(distDir: string, path: string): string {
  return join(distDir, `${path.replace(/^\/+/, '')}.html`)
}

export type SsgFormat = 'file' | 'directory' | 'both'

/**
 * Resolve the on-disk file target(s) a route writes under `ssg.format`.
 * Pure — exposed via `_internal.selectSsgTargets` for unit tests.
 *
 * - The root route (`/`) and any path that already ends in `.html` have
 *   exactly ONE canonical target regardless of format: there is no
 *   `dist/.html`, and a `.html` path IS the file form. (`'file'` on root
 *   therefore still writes `dist/index.html`, never a sibling.)
 * - A normal route resolves to the directory form (`dist/<route>/index.html`),
 *   the file form (`dist/<route>.html`), or both — per `format`.
 *
 * @internal
 */
export function selectSsgTargets(
  distDir: string,
  path: string,
  format: SsgFormat,
): string[] {
  if (path === '/' || path.endsWith('.html')) {
    return [resolveOutputPath(distDir, path)]
  }
  const dir = resolveOutputPath(distDir, path)
  const file = resolveFileOutputPath(distDir, path)
  switch (format) {
    case 'file':
      return [file]
    case 'both':
      return [dir, file]
    default:
      return [dir]
  }
}

/**
 * Write a route's HTML to every on-disk form selected by `ssg.format`,
 * byte-identical across forms. Each target is path-traversal-guarded
 * (same `isInsideDist` check as the single-write path) and its parent dir
 * `mkdir`'d. Returns `false` (and records the escape in `errors`) if ANY
 * selected target would escape `distDir` — nothing is written in that case,
 * matching the pre-format single-write early-return.
 */
async function writeRouteOutputs(
  distDir: string,
  path: string,
  html: string,
  format: SsgFormat,
  errors: { path: string; error: unknown }[],
  base = '/',
): Promise<boolean> {
  const targets = selectSsgTargets(distDir, path, format)
  for (const target of targets) {
    if (!isInsideDist(distDir, target)) {
      errors.push({ path, error: new Error(`[Pyreon] Path traversal detected: "${path}"`) })
      return false
    }
  }
  // `format: 'both'` intentionally emits the SAME page at two URLs
  // (`/resume` and `/resume.html`) — a duplicate-content pair search
  // engines penalize unless one declares the other canonical. Inject a
  // root-relative canonical to the clean (directory) URL into BOTH copies
  // (a self-canonical on the directory form is standard and harmless) —
  // unless the page already carries one (seoPlugin / useHead wins).
  // Meta-refresh redirect stubs are exempt — canonicalizing a redirect to
  // its own source URL would assert the opposite of what the page does.
  const body
    = targets.length > 1
      && !/rel=["']canonical["']/.test(html)
      && !/http-equiv=["']refresh["']/i.test(html)
      ? injectCanonical(html, joinBaseAndPath(base, path))
      : html
  for (const target of targets) {
    await mkdirOnce(dirname(target))
    await writeFile(target, body, 'utf-8')
  }

  return true
}

/** `/base` + `/path` → `/base/path` (no double slash, root-safe). Pure. */
export function joinBaseAndPath(base: string, path: string): string {
  const b = base.endsWith('/') ? base.slice(0, -1) : base
  return `${b}${path}` || '/'
}

/**
 * Insert `<link rel="canonical">` before `</head>` (case-insensitive,
 * first occurrence). No `</head>` → returned unchanged (a headless HTML
 * fragment is not worth corrupting). Href is attribute-escaped. Pure.
 */
export function injectCanonical(html: string, href: string): string {
  const idx = html.search(/<\/head\s*>/i)
  if (idx === -1) return html
  const escaped = href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

  return `${html.slice(0, idx)}<link rel="canonical" href="${escaped}">${html.slice(idx)}`
}

/**
 * Path-containment check that is SEPARATOR-TERMINATED. A bare
 * `resolve(filePath).startsWith(resolve(distDir))` is a string-prefix
 * test, not a path test: with distDir `/app/dist`, a traversed filePath
 * resolving to the SIBLING `/app/dist-evil/x` passes
 * `'/app/dist-evil/x'.startsWith('/app/dist')` → true and the build
 * writes outside the intended output root. `path` derives from caller
 * route params (CMS slugs via `getStaticPaths`), so this is reachable.
 */
function isInsideDist(distDir: string, filePath: string): boolean {
  const root = resolve(distDir)
  const target = resolve(filePath)
  return target === root || target.startsWith(root + sep)
}

// ─── Redirect emission (PR B) ──────────────────────────────────────────────
//
// The shape returned by the SSG entry's renderPath when a loader throws
// `redirect()`. The `kind` discriminator lets the closeBundle loop branch
// to the right writer (HTML file vs. redirect-manifest entry).
export interface RedirectEntry {
  from: string
  to: string
  status: number
}

/**
 * `_redirects` and `_headers` are LINE-ORIENTED config formats: one rule per
 * line, and the host parses whatever it finds. So a line terminator inside a
 * value is not cosmetic, it is a new rule.
 *
 * `to` comes from the argument to a `redirect()` thrown by a route loader at
 * build time, and the idiomatic CMS shape is
 * `if (post.redirectTo) throw redirect(post.redirectTo, 301)`. A value of
 * `/b\n/* https://evil.com/:splat 302\n#` produced:
 *
 *   /a /b
 *   /* https://evil.com/:splat 302
 *   # 301
 *
 * — a complete, valid Netlify / Cloudflare Pages rule, with the orphaned
 * status neutralised by the trailing `#`: every path on the two hosts that
 * read the file now redirects to the attacker.
 *
 * Stripped rather than escaped: these formats have no escape syntax, and a URL
 * path containing a raw line terminator is already malformed.
 */
const oneLine = (v: string): string => v.replace(/[\r\n\u2028\u2029]/g, '')

/**
 * A loader `redirect()` target lands verbatim in `_redirects`,
 * `_redirects.json` and (with `redirectsAsHtml: 'meta-refresh'`) an HTML
 * `<meta http-equiv="refresh">` + `<a href>`. A `javascript:` / `data:` /
 * `vbscript:` target there is script execution on the site's origin. Only a
 * relative path or an `http(s):` URL is a redirect; anything else fails the
 * path loudly (recorded in the build's errors, honoring `ssg.onPathError`).
 *
 * The scheme is read the way a browser reads it: leading C0/space stripped
 * and tab/newline removed first, so `  java\tscript:` is still caught.
 * @internal
 */
export function assertSafeRedirectTarget(to: string, from: string): void {
  // oxlint-disable-next-line no-control-regex
  const normalized = to.replace(/^[\u0000-\u0020]+/, '').replace(/[\t\n\r]/g, '')
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(normalized)?.[1]?.toLowerCase()
  if (scheme === undefined || scheme === 'http' || scheme === 'https') return
  throw new Error(
    `[Pyreon] SSG: route "${from}" threw redirect(${JSON.stringify(to)}) — only relative paths and http(s) URLs are allowed as redirect targets (a "${scheme}:" URL would run in _redirects / meta-refresh output). Validate the value before calling redirect().`,
  )
}

/**
 * Render Netlify / Cloudflare Pages `_redirects` file content. One line
 * per redirect, format: `<from> <to> <status>`. Both platforms parse this
 * format identically; Vercel ignores it (use the JSON below). Lines with
 * leading `#` are comments — included so the file is self-documenting in
 * a deploy log.
 */
export function renderNetlifyRedirects(entries: RedirectEntry[]): string {
  if (entries.length === 0) return ''
  const lines = ['# Auto-generated by @pyreon/zero SSG. Do not edit.']
  for (const e of entries) {
    lines.push(`${oneLine(e.from)} ${oneLine(e.to)} ${e.status}`)
  }

  return `${lines.join('\n')}\n`
}

/**
 * Render the `_headers` section for `ssg.earlyHints`: one block per path, each
 * listing its `Link: <chunk>; rel=modulepreload` entries.
 *
 * Same line-oriented hazard as `_redirects` (see `oneLine`): a terminator in
 * the path would start a new `_headers` block, which can set or remove
 * per-path response headers (CSP, CORS, framing).
 */
export function renderEarlyHintHeaders(hrefsByPath: ReadonlyMap<string, readonly string[]>): string {
  const blocks: string[] = []
  for (const [p, hrefs] of hrefsByPath) {
    const lines = hrefs.map((h) => `  Link: <${h}>; rel=modulepreload`)
    blocks.push(`${oneLine(p)}\n${lines.join('\n')}`)
  }

  return `# pyreon: early hints (modulepreload)\n${blocks.join('\n')}\n`
}

/**
 * Render Vercel `_redirects.json` content. Vercel reads this from the
 * `vercel.json` `redirects` array shape — but the bare `_redirects.json`
 * file ships alongside as documentation / fallback for adapters that
 * read either format. The 308/301/302/307 status maps to Vercel's
 * `permanent: true|false` boolean (308/301 → permanent; 302/307 →
 * temporary).
 */
function renderVercelRedirectsJson(entries: RedirectEntry[]): string {
  return `${JSON.stringify(
    {
      redirects: entries.map((e) => ({
        source: e.from,
        destination: e.to,
        permanent: e.status === 301 || e.status === 308,
        statusCode: e.status,
      })),
    },
    null,
    2,
  )}\n`
}

/**
 * Render a meta-refresh HTML stub for static hosts that don't read
 * `_redirects` (plain S3, GitHub Pages, simple file servers). The
 * `<meta http-equiv="refresh" content="0; url=…">` triggers a
 * client-side refresh; the canonical link is for SEO so search
 * engines de-dupe the source path against the target. Status code
 * has no HTML equivalent — a meta-refresh is always "client-side."
 */
function renderMetaRefreshHtml(target: string): string {
  // Escape the target for HTML attribute context. Targets are typically
  // absolute paths (`/login`) or absolute URLs — HTML special chars are
  // rare but possible (`?q=a&b=c`). Always escape `&`, `<`, `>`, `"`,
  // `'` to be safe.
  const escaped = target
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${escaped}">
  <link rel="canonical" href="${escaped}">
  <title>Redirecting to ${escaped}</title>
</head>
<body>
  <p>Redirecting to <a href="${escaped}">${escaped}</a>...</p>
</body>
</html>
`
}

/**
 * Serialize the captured render-loop errors as a stable JSON artifact.
 * Each entry has `{ path, message, name, stack }`. Errors that aren't
 * `Error` instances (e.g. a loader that threw a string) are coerced via
 * `String()` for `message`; `name` falls back to `'Error'`; `stack` is
 * `undefined` (omitted from JSON output).
 *
 * Wrapped in `{ errors: [...] }` rather than emitted as a bare array so
 * future fields (timing, build metadata) can be added without breaking
 * existing CI consumers. Pretty-printed with 2-space indent — the file
 * is meant to be read both by tooling AND humans diagnosing a failed
 * build, so byte-density is not the priority.
 */
/**
 * Drain `items` through `concurrency` parallel workers, calling
 * `processItem(item)` on each and `onSettled(item, idx)` once each
 * settles (regardless of resolve/reject). The work-stealing pattern
 * (each worker pulls from a shared `nextIdx++` cursor) keeps load
 * balanced even when individual `processItem` calls vary widely in
 * duration — a fast item doesn't make its worker idle until the slowest
 * peer finishes.
 *
 * Settle ordering: `onSettled` fires in the order items finish, NOT in
 * input order. `idx` is the index into `items` (same identity across
 * `processItem` and `onSettled`), useful for "completed N of M"
 * progress reporting.
 *
 * Concurrency clamping: ≤ 0 inputs ARE clamped to 1 — the worker pool
 * is meaningless without at least one worker, but a value of `0` from
 * a misconfiguration shouldn't silently hang. The actual worker count
 * is `min(concurrency, items.length)` so a 2-item list with concurrency
 * 10 only spawns 2 workers (no idle workers spawned).
 *
 * Errors from `processItem` are NOT caught here — callers must handle
 * exceptions inside `processItem` (the SSG path does so via try/catch
 * in `renderOne`). Errors from `onSettled` likewise propagate; in the
 * SSG path the caller wraps it to record into `errors[]`. We don't
 * silently swallow because that would hide real bugs.
 *
 * Atomic operations under Node's single-threaded JS: `nextIdx++` is
 * atomic — workers never observe a partial increment, so two workers
 * never claim the same index. The pool relies on this invariant; do
 * NOT port to a multi-threaded runtime without revisiting.
 */
async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  processItem: (item: T, idx: number) => Promise<void>,
  onSettled?: (item: T, idx: number) => Promise<void> | void,
): Promise<void> {
  const cap = Math.max(1, concurrency)
  const workerCount = Math.min(cap, items.length)
  if (workerCount === 0) return

  let nextIdx = 0

  const worker = async (): Promise<void> => {
    while (true) {
      const idx = nextIdx++
      if (idx >= items.length) return
      const item = items[idx]!
      await processItem(item, idx)
      if (onSettled) await onSettled(item, idx)
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
}

/**
 * A route's `revalidate` literal as the manifest records it: a positive
 * number or `false` (cached until explicitly revalidated). `0` means never
 * cached (rendered every request), so there is nothing to revalidate: `null`,
 * as for a non-literal expression.
 */
function manifestRevalidate(literal: string | undefined): number | false | null {
  if (literal === undefined) return null
  const value = parseRevalidateLiteral(literal)

  return value === 0 ? null : value
}

/**
 * PR I — build the revalidate manifest from scanned FileRoutes + the
 * list of paths that successfully rendered.
 *
 * For each FileRoute with a `revalidateLiteral` (captured at scan time
 * via `detectRouteExports`), parse the literal as JSON (numbers and
 * `false` are valid JSON tokens) and match the route's urlPath pattern
 * against `writtenPaths`. Each matching concrete path goes into the
 * manifest under the route's revalidate value.
 *
 * Returns `{}` when no routes have a revalidate literal — the caller
 * checks `Object.keys(...).length > 0` before writing the manifest.
 *
 * A static route owns its exact path, whatever else matches it. Dynamic
 * routes (`/posts/:id`) match one non-empty segment per param, catch-alls
 * (`/blog/:slug*`) everything below `/blog/`. Layout / error / loading
 * / not-found routes are skipped — they don't appear in writtenPaths
 * anyway, but the explicit guard keeps the helper stand-alone-testable.
 *
 * Exposed via `_internal.buildRevalidateManifest` so it can be unit-
 * tested without a full SSG round-trip.
 */
export function buildRevalidateManifest(
  fileRoutes: ReadonlyArray<{
    urlPath: string
    isLayout: boolean
    isError: boolean
    isLoading: boolean
    isNotFound: boolean
    exports?: { revalidateLiteral?: string }
  }>,
  writtenPaths: readonly string[],
): Record<string, number | false> {
  const manifest: Record<string, number | false> = {}

  // PR-S11: per-path most-specific-route resolution. Pre-fix the loop
  // was routes-outer × paths-inner, with `manifest[concretePath] = value`
  // overwriting on every match. If a concrete path like `/blog/special`
  // matched BOTH a static route (`/blog/special`) AND a catch-all
  // (`/blog/:slug*`), whichever route was iterated LAST won — silently
  // wrong because the static route is structurally more specific and
  // should claim the path.
  //
  // The fix inverts the loop: iterate writtenPaths outer. A static route
  // for exactly that path claims it (counting segments cannot decide it for
  // `/`, which has none). Otherwise find ALL matching dynamic routes, sort by
  // specificity (more-static-segments wins, then more-total-segments wins),
  // take the top one. Only the most-specific route's revalidateLiteral lands
  // in the manifest.
  // Routes with no revalidate literal still WIN if they're the most
  // specific — that's the correct semantic: a static `/blog/special`
  // with NO revalidate export should keep `/blog/special` OUT of the
  // revalidate manifest entirely (the catch-all's revalidate doesn't
  // claim a path the catch-all doesn't actually own at runtime).

  // Pre-compile each dynamic route's matcher + specificity once.
  interface Candidate {
    matcher: (concrete: string) => boolean
    revalidate: number | false | null
    specificity: number
    totalSegments: number
  }
  const candidates: Candidate[] = []
  const staticRoutes = new Map<string, number | false | null>()
  for (const route of fileRoutes) {
    if (route.isLayout || route.isError || route.isLoading || route.isNotFound) continue
    const revalidate = manifestRevalidate(route.exports?.revalidateLiteral)
    const segs = pathSegmentsOf(route.urlPath)
    const staticSegs = segs.filter((s) => !isParamSegment(s)).length
    if (staticSegs === segs.length) {
      if (!staticRoutes.has(route.urlPath)) staticRoutes.set(route.urlPath, revalidate)
      continue
    }
    candidates.push({
      matcher: compileUrlPatternMatcher(route.urlPath),
      revalidate,
      specificity: staticSegs,
      totalSegments: segs.length,
    })
  }

  for (const concretePath of writtenPaths) {
    const own = staticRoutes.get(concretePath)
    if (own !== undefined) {
      if (own !== null) manifest[concretePath] = own
      continue
    }
    let best: Candidate | null = null
    for (const c of candidates) {
      if (!c.matcher(concretePath)) continue
      if (
        !best ||
        c.specificity > best.specificity ||
        (c.specificity === best.specificity && c.totalSegments > best.totalSegments)
      ) {
        best = c
      }
    }
    // Only emit when the most-specific route HAS a revalidate literal.
    // If the deepest match has none, the catch-all's value doesn't
    // claim a path it doesn't structurally own.
    if (best && best.revalidate !== null) {
      manifest[concretePath] = best.revalidate
    }
  }

  return manifest
}

/** Split a urlPath into segments (filter blanks). */
function pathSegmentsOf(urlPath: string): string[] {
  return urlPath.split('/').filter((s) => s.length > 0)
}

/** In a compiled pattern: any number of further segments. No segment holds a slash. */
const MORE_SEGMENTS = '/'

const isParamSegment = (segment: string): boolean => segment.startsWith(':')

/**
 * Compile a dynamic route's urlPath pattern (`/posts/:id`, `/blog/:slug*`)
 * into a predicate that returns `true` for any concrete path that matches.
 *
 * Internal helper to `buildRevalidateManifest`. `:param` is one segment that
 * is not empty (so `/:slug` is not `/`), and `:param*` the rest of the path
 * after its slash. Doesn't need to handle every router edge case — the
 * writtenPaths it matches against are already concrete (no params, no
 * wildcards).
 */
function compileUrlPatternMatcher(urlPath: string): (concrete: string) => boolean {
  const pattern = urlPath
    .split('/')
    .flatMap((segment) => (isParamSegment(segment) && segment.endsWith('*') ? [segment, MORE_SEGMENTS] : [segment]))
  const accepts = (wanted: string, segment: string): boolean =>
    isParamSegment(wanted) ? segment !== '' || wanted.endsWith('*') : wanted === segment

  return (concrete) => matchWildcards(pattern, concrete.split('/'), MORE_SEGMENTS, accepts)
}

function renderErrorArtifact(entries: { path: string; error: unknown }[]): string {
  const errors = entries.map(({ path, error }) => ({
    path,
    message: error instanceof Error ? error.message : String(error),
    name: error instanceof Error ? error.name : 'Error',
    stack: error instanceof Error ? error.stack : undefined,
  }))

  return `${JSON.stringify({ errors }, null, 2)}\n`
}

// `injectIntoTemplate` is imported from `./ssr-build-shared` — single
// source of truth for the placeholder-or-fallback HTML injection rules,
// shared with the SSR/ISR plugin so the same head/body/scripts pipeline
// applies uniformly across modes.

/**
 * Plugin that performs SSG when `mode: "ssg"` is configured. Wires into
 * Vite's `closeBundle` hook so it runs once after the main client build
 * completes. The recursive SSR sub-build is gated by an env flag.
 */
export function ssgPlugin(userConfig: ZeroConfig = {}): Plugin {
  const config = resolveConfig(userConfig)
  let root = ''
  // Vite's resolved cacheDir — where the synthetic entry is written.
  let cacheDir = ''
  let distDir = ''
  // Captured from the OUTER build's resolved config so the inner SSR
  // sub-build (which runs `configFile: false`) emits assets identically —
  // otherwise small images inline as `data:` URIs in SSG HTML while the
  // client build emits hashed files. See `buildInnerBuildOptions`.
  let assetsInlineLimit: BuildOptions['assetsInlineLimit']
  let assetsDir: string | undefined
  let cssTarget: BuildOptions['cssTarget']
  let cssMinify: BuildOptions['cssMinify']
  let userCss: UserConfig['css']
  // The ASSET base: Vite's resolved base verbatim (a path, `./` or a CDN
  // URL). Asset URLs zero writes read it, and the inner SSR sub-build gets it
  // so it emits assets exactly as the outer build did. Route URLs read
  // `config.base`, the ROUTE base (see `routeBaseOf` in config.ts).
  let assetBase = '/'
  // Replaced in configResolved with Vite's logger (honours `logLevel`).
  // oxlint-disable-next-line no-console
  let logInfo: (msg: string) => void = (msg) => console.log(msg)
  // The OUTER build's resolved plugin chain, whose USER entries are
  // forwarded into the inner SSR sub-build so non-zero plugins (e.g.
  // @pyreon/zero-content's content() plugin which transforms .md →
  // .tsx) work inside the SSG path-enumeration + per-page render
  // passes. Without this, route files that import from a user plugin's
  // virtual module OR import a file type a user plugin handles crash
  // the inner build with unresolved-import / parse errors. See
  // `buildSsrBundle`'s `outerPlugins` option for the filtering rules.
  let resolvedPlugins: readonly Plugin[] = []
  // The raw `plugins` option, read in `config()`: which of the resolved
  // entries the USER supplied (see `pickUserPlugins`).
  let declaredPlugins: PluginOption | undefined
  // Track whether this plugin instance is running inside the inner SSR
  // sub-build (where it must be a no-op) vs. the outer client build.
  const isInnerBuild = process.env[SSG_BUILD_FLAG] === '1'
  // True when Vite is running a SERVER-target build (`build.ssr` set).
  // A server build has no client assets / index.html template, so the
  // prerender post-step must not fire there — covers a user-invoked
  // `vite build --ssr <entry>` against a config carrying the zero
  // plugin. Genuine inner sub-builds also set `build.ssr`, but those
  // are already gated by the env flags above/below — this is the same
  // belt-and-braces layering as ssr-plugin.ts.
  let isSsrTargetBuild = false
  // Whether the USER explicitly enabled Vite's build manifest. When they did,
  // closeBundle must NOT delete it post-build (it's theirs); when only the
  // modulepreload feature enabled it, closeBundle cleans it up (internal).
  let userEnabledManifest = false
  // True when `config()` turned the manifest on for modulepreload and the
  // user did not ask for it: then it is an internal artifact this plugin
  // must remove on EVERY closeBundle path (a hybrid SSR/ISR build with no
  // static route returned early and left it in `dist/`, from where the
  // node/bun/deno runners served `/.vite/manifest.json`).
  let manifestIsInternal = false
  const dropInternalManifest = async (): Promise<void> => {
    if (!manifestIsInternal || distDir === '') return
    await rm(join(distDir, '.vite', 'manifest.json'), { force: true }).catch(() => {})
    // Remove the then-empty `.vite/` too; a non-empty one (another tool's
    // files) is left alone — rmdir refuses it.
    await rmdir(join(distDir, '.vite')).catch(() => {})
  }

  /**
   * One-line notice when an inner-build env flag is set but NO zero
   * sub-build is actually running in this process — i.e. the flag
   * LEAKED in from a parent process / CI shell. A leaked flag silently
   * disables the entire prerender of a top-level `mode: 'ssg'` build
   * (no per-route HTML, no adapter config) with zero output, so name
   * it. Genuine inner sub-builds (launched by `buildSsrBundle`, which
   * marks itself in-process) stay silent. See build-flags.ts.
   */
  function warnIfLeakedInnerFlag(flag: string): void {
    if (config.mode === 'ssg' && !innerBuildActiveInProcess()) {
      // oxlint-disable-next-line no-console
      console.warn(
        `[zero:ssg] Skipping the SSG prerender: the inner-build env flag ${flag} is set but no zero sub-build is running in this process — the flag leaked in from the environment. Unset it to restore prerendering.`,
      )
    }
  }

  return {
    name: 'pyreon-zero-ssg',
    apply: 'build',
    enforce: 'post',

    config(userViteConfig, env) {
      declaredPlugins = userViteConfig.plugins
      userCss = userViteConfig.css
      // Enable Vite's build manifest on the OUTER client build so closeBundle
      // can map each route → its chunk graph for per-route modulepreload.
      // Skip the inner SSR sub-build (no-op there) and any SSR build. The
      // manifest is read + deleted post-SSG — it's an internal build artifact,
      // never shipped to the host. Opt out via `zero({ ssg: { modulePreload: false } })`.
      if (isInnerBuild || env.isSsrBuild) return null
      if (config.ssg?.modulePreload === false) return null
      // If the user already enabled the manifest themselves, it's theirs —
      // don't delete it post-build.
      const m = userViteConfig.build?.manifest
      userEnabledManifest = m === true || typeof m === 'string'
      manifestIsInternal = !userEnabledManifest

      return { build: { manifest: true } }
    },

    configResolved(resolved) {
      root = resolved.root
      cacheDir = resolved.cacheDir
      distDir = resolve(root, resolved.build.outDir)
      isSsrTargetBuild = Boolean(resolved.build.ssr)
      assetsInlineLimit = resolved.build.assetsInlineLimit
      assetsDir = resolved.build.assetsDir
      cssTarget = resolved.build.cssTarget
      cssMinify = resolved.build.cssMinify
      // From here on `config.base` is the ROUTE base (see adoptRouteBase).
      adoptRouteBase(config, userConfig.base, resolved.base)
      assetBase = resolved.base
      // Informational build output goes through Vite's logger so it honours
      // `logLevel` — a caller running `vite build --logLevel warn`, or a tool
      // driving zero programmatically, must not get the progress narration.
      logInfo = (msg) => resolved.logger.info(msg)
      // Capture the resolved plugin chain — `buildSsrBundle` keeps the
      // USER entries of it (`declaredPlugins`), drops the zero + pyreon
      // plugins (which the inner build adds back itself) and forwards the rest.
      resolvedPlugins = resolved.plugins as readonly Plugin[]
    },

    async closeBundle() {
      if (isInnerBuild) {
        warnIfLeakedInnerFlag(SSG_BUILD_FLAG)
        return
      }
      // Phase 2 — ALSO no-op inside the ssrPlugin's inner server build (its
      // reconstructed plugin chain includes this plugin again; the hybrid
      // pass must only run on the OUTER client build).
      if (process.env[SSR_BUILD_FLAG] === '1') {
        warnIfLeakedInnerFlag(SSR_BUILD_FLAG)
        return
      }
      // SERVER-target build (`build.ssr` set) — not the client build;
      // there is no client index.html template to prerender against.
      // Covers a user-invoked `vite build --ssr <entry>`; genuine inner
      // sub-builds were already caught by the flag gates above.
      if (isSsrTargetBuild) return
      // Phase 2 — route-level render modes. The plugin runs in TWO shapes:
      //   - app mode 'ssg': the full SSG pass (existing behavior), now with
      //     per-route validation ('ssr'/'isr' routes are a build error in a
      //     static deploy) and 'spa'-declared routes emitting the CSR shell
      //     instead of prerendered HTML.
      //   - app mode 'ssr'/'isr' (HYBRID): prerender ONLY the routes that
      //     declare renderMode 'ssg' (leaf-first, layout cascade — resolved
      //     by the SSG entry's __resolveRenderMode so build + runtime share
      //     ONE implementation). Skips the 404/adapter steps the ssrPlugin
      //     already owns. Pays the SSR sub-build only when the cheap file
      //     scan finds a declared static mode.
      const appMode = config.mode ?? 'ssr'
      const hybrid = appMode === 'ssr' || appMode === 'isr'
      if (appMode !== 'ssg' && !hybrid) {
        await dropInternalManifest()
        return
      }
      if (hybrid && !(await hybridHasStaticRoutes(join(root, 'src', 'routes'), config))) {
        await dropInternalManifest()
        return
      }

      // Per-build mkdir dedup — `dist/` may have been wiped between builds
      // (vite build --watch + manual clean, CI pipelines, etc.), so cache
      // entries from a prior build are unsafe to reuse.
      //
      // PR-S13: also reset in `finally` (see end of this function). The
      // start-of-build reset gives a fresh state for THIS build; the
      // finally reset gives clean state for the NEXT build even if THIS
      // one crashes mid-render. Defense-in-depth — without the finally,
      // a thrown exception mid-render-loop leaves the cache populated;
      // subsequent vite-build-watch cycles that fall through some
      // pre-`closeBundle` short-circuit (e.g. a build error abort) would
      // reuse stale entries. Pattern A from the audit campaign: module-
      // global state with eviction-on-success-only.
      _resetMkdirCache()

      try {
      const ssrOutDir = join(distDir, SSG_RENDERER_SUBDIR)
      const indexHtmlPath = join(distDir, 'index.html')

      if (!existsSync(indexHtmlPath)) {
        // Client build hasn't produced index.html — nothing we can wrap.
        // Most likely: user is running `vite build --ssr` directly, in
        // which case this plugin shouldn't be active anyway.
        // oxlint-disable-next-line no-console
        console.warn(
          `[zero:ssg] Skipping SSG — ${indexHtmlPath} not found. Did the client build complete?`,
        )

        return
      }

      // Materialize the SSR entry to disk inside the routes directory so
      // its imports resolve relative to the user's source tree. Doing this
      // INSIDE node_modules-equivalent paths breaks Vite's plugin-resolution
      // semantics; placing it next to the user's routes lets zero's main
      // plugin pick it up identically to user code. Cleaned up after the
      // build.
      // In Vite's cache dir, under a per-build name — never the app root,
      // which may be read-only or another build's (see `syntheticEntryPath`).
      const entryPath = syntheticEntryPath(cacheDir, SSR_ENTRY_FILENAME)
      // PR K: bake the configured locales into the SSG entry source so the
      // per-locale 404 walker can detect which RouteRecord serves which
      // locale at module-eval time inside the SSR sub-build.
      const i18nLocales = config.i18n?.locales ?? []
      await materializeEntry(entryPath, renderSsgEntrySource(i18nLocales, config.mode ?? 'ssg', config.routeRules))

      // Inner SSR sub-build via the shared helper. Owns the env-flag
      // set/clear recipe — see `ssr-build-shared.ts:buildSsrBundle`.
      // We add the entry-file cleanup in our own finally because the
      // helper deliberately doesn't own that side effect (callers may
      // want to keep the entry around for debugging).
      try {
        await buildSsrBundle({
          root,
          entryPath,
          outDir: ssrOutDir,
          outputFilename: 'entry-server.mjs',
          envFlag: SSG_BUILD_FLAG,
          userConfig,
          assetsInlineLimit,
          assetsDir,
          cssTarget,
          cssMinify,
          css: userCss,
          outerPlugins: { resolved: resolvedPlugins, declared: declaredPlugins, environment: this.environment },
          base: assetBase,
        })
      } finally {
        // Remove the synthetic entry file so it never lands in user's
        // working tree.
        try {
          await rm(entryPath, { force: true })
        } catch {
          // best-effort cleanup
        }
      }

      // Load the built renderer. Use a file:// URL to avoid Node import
      // cache collisions across multiple builds within the same process.
      const handlerPath = join(ssrOutDir, 'entry-server.mjs')
      if (!existsSync(handlerPath)) {
        // oxlint-disable-next-line no-console
        console.warn(`[zero:ssg] SSR build did not produce ${handlerPath} — skipping prerender`)
        return
      }
      // The path is computed at runtime from a freshly-built SSR artifact
      // — Vite's `dynamic-import-vars` plugin can't statically analyze the
      // import. Without the `@vite-ignore` hint, Vite emits a console
      // warning on every consumer's dev server boot ("The above dynamic
      // import cannot be analyzed by Vite"), which looks alarming but is
      // expected here. Suppress per Vite's own recommendation.
      //
      // SSG is a legitimate dual-load scenario — the nested SSR build
      // emits its own bundled copy of `@pyreon/*` packages at
      // `dist/client/.zero-ssg-server/entry-server.mjs`, which the outer
      // process imports here alongside its own workspace copy. Same code,
      // two paths → the singleton sentinel from `@pyreon/reactivity`
      // would throw and abort the build. `withSilent` from
      // `@pyreon/reactivity` scopes the opt-out via a refcount on the
      // sentinel state — race-safe under concurrency (the prior
      // env-var dance leaked `silent` permanently when N opt-out scopes
      // overlapped — see `withSilent` JSDoc for the full rationale).
      type HandlerMod = {
        // PR B — return shape is a discriminated union: regular paths
        // produce HTML, redirect-throwing loaders produce a redirect
        // descriptor for the manifest writer.
        default: (
          path: string,
        ) => Promise<
          | {
              kind: 'html'
              appHtml: string
              head: string
              /** `useHead({ htmlAttrs / bodyAttrs })`, for the template's own tags (#5002). */
              htmlAttrs?: Record<string, string>
              bodyAttrs?: Record<string, string>
              loaderScript: string
              routeModules?: string[]
              /** `'islands'` for an islands-only page (#4371). Absent from older entries. */
              hydrate?: 'app' | 'islands'
              /** Route OG image SVG (leaf route declares `export const og`). */
              ogSvg?: string | null
            }
          | { kind: 'redirect'; from: string; to: string; status: number }
        >
        // PR A — getStaticPaths registry collected from the routes tree.
        __getStaticPathsRegistry?: GetStaticPathsRegistry
        // PR C — 404 emission. The synthetic SSG entry walks the routes
        // tree at module-eval time and exports the first
        // `notFoundComponent` it finds (root-level `_404.tsx` in the
        // common case), plus an async `__renderNotFound()` that pushes
        // it through the same renderWithHead pipeline as regular paths.
        // The outer plugin reads both: presence gates the emission,
        // the renderer produces the same `{ appHtml, head, loaderScript }`
        // shape so `injectIntoTemplate` can reuse the same injection
        // rules. The `?` keeps zero forward-compatible — an entry built
        // before PR C just doesn't expose these and emit404 silently
        // no-ops.
        __notFoundComponent?: unknown
        __notFoundComponentsByLocale?: Map<string | null, unknown>
        __renderNotFound?: (
          locale?: string | null,
        ) => Promise<{
          appHtml: string
          head: string
          htmlAttrs?: Record<string, string>
          bodyAttrs?: Record<string, string>
          loaderScript: string
        } | null>
        // Phase 2 — route-level render modes. Both resolved from the REAL
        // route-record tree inside the entry (meta.renderMode, leaf-first
        // with layout cascade, app-mode default) so the build's decisions
        // can never drift from the runtime dispatch. `?` keeps forward
        // compat with entries built before Phase 2.
        __resolveRenderMode?: (path: string) => 'ssr' | 'ssg' | 'spa' | 'isr'
        __routeModeEntries?: import('./route-modes').RouteModeEntry[]
      }
      // The URL carries the bundle's content hash: the ESM loader caches by
      // URL, so a second build in the same process (programmatic builds, a
      // test suite, `vite build --watch`) would otherwise get the FIRST
      // build's module back and prerender with stale routes and modes.
      // Keyed on content (not a timestamp) so identical rebuilds reuse one
      // module instead of retaining a new copy per build.
      const handlerHash = createHash('sha256')
        .update(await readFile(handlerPath))
        .digest('hex')
        .slice(0, 16)
      // Everything this process registered BEFORE importing the bundle (what
      // `vite.config.ts` and a `content.config.ts` loaded, zero itself) may
      // register ONE more location: the bundle's own copy. The bundle's LAZY
      // chunks (a route's `import()`, a markdown page's components) evaluate
      // later, while `getStaticPaths` runs and pages render, outside the
      // entry import's silent window: without the allowance, a package the
      // build process had loaded tripped the sentinel the first time a page
      // reached a chunk carrying its bundled copy (#5003, every page with a
      // callout when `content.config.ts` imports `@pyreon/zero-content`).
      // Detection stays ARMED for those renders: a third copy of an allowed
      // package, or a second copy of anything else (a lazy chunk carrying its
      // own `@pyreon/core`), still fails the page. `rebind`: a process that
      // builds again (programmatic builds, `--watch`) imports a NEW bundle,
      // and the previous build's copy is no longer the one in use. Worker
      // renders (`ssg.workers`) start in a fresh realm and need no allowance.
      allowSecondCopyOfRegistered({ rebind: true })
      const handlerMod = (await withSilent(
        () => import(/* @vite-ignore */ `${pathToFileURL(handlerPath).href}?v=${handlerHash}`),
      )) as HandlerMod
      // `ssg.workers` — render on worker threads over the same built entry
      // (see `ssg-worker-pool.ts`). Started right before the render loop and
      // closed in its `finally`, so nothing in between can leak live threads.
      const workerCount = Math.floor(config.ssg?.workers ?? 1)
      let pool = null as SsgWorkerPool | null
      const renderPath = (path: string): ReturnType<typeof handlerMod.default> =>
        pool ? (pool.render(path) as ReturnType<typeof handlerMod.default>) : handlerMod.default(path)
      const registry = handlerMod.__getStaticPathsRegistry

      // Read the user's built index.html template. Vite has just produced it
      // with hashed asset URLs (`/assets/index-XYZ.js`), preload links, etc.
      // We inject the rendered head/body/loader-data into placeholder
      // comments — same convention as zero's dev SSR. If the template lacks
      // the placeholders, we fall back to inserting before `</head>` and
      // `</body>` respectively so a bare `index.html` still works.
      const template = await readFile(indexHtmlPath, 'utf-8')

      // Per-route modulepreload: read the client build manifest (enabled via
      // the `config()` hook) so each route's STATIC chunk closure can be
      // pre-declared in its <head>. Graceful at every step — a missing or
      // malformed manifest just disables the feature for this build.
      // `modulepreload` is a non-load-bearing hint, never a correctness dep.
      const modulePreloadEnabled = config.ssg?.modulePreload !== false
      let preloadManifest: ViteManifest | null = null
      let entryPreloadedHrefs: Set<string> = new Set()
      let clientStartKeys: { app: string[]; islands: string[] } = { app: [], islands: [] }
      if (modulePreloadEnabled) {
        try {
          const manifestRaw = await readFile(join(distDir, '.vite', 'manifest.json'), 'utf-8')
          preloadManifest = JSON.parse(manifestRaw) as ViteManifest
          // The entry's static graph + Vite's own modulepreloads are already
          // in the template — subtract them so each route emits only its delta.
          entryPreloadedHrefs = new Set([
            ...computeEntryHrefs(preloadManifest, assetBase),
            ...parseExistingModulePreloads(template),
          ])
          clientStartKeys = computeClientStartKeys(preloadManifest)
        } catch {
          preloadManifest = null
        }
      }

      // Errors from getStaticPaths run AND per-page render are collected
      // into the same array so the post-render summary catches both. The
      // SSG plugin completes either way — a single bad route shouldn't
      // abort the whole site build.
      const errors: { path: string; error: unknown }[] = []

      // Resolve paths and render.
      const routesDir = join(root, 'src', 'routes')
      const paths = await resolvePaths(config, routesDir, registry, errors)

      if (paths.length === 0) {
        // oxlint-disable-next-line no-console
        console.warn('[zero:ssg] No static paths to prerender — set ssg.paths in zero config')
        await rm(ssrOutDir, { recursive: true, force: true })
        return
      }

      // M1.4 — Detect duplicate paths BEFORE the render loop. Two routes
      // producing the same URL (a static `/posts/foo.tsx` + a dynamic
      // `[id].tsx` with `getStaticPaths: [{id:'foo'}]`) would silently
      // last-wins under `writtenPaths.push(p)`. Surface as an actionable
      // error with the duplicate URL listed so users can fix the source
      // route conflict instead of wondering why HTML mysteriously changes
      // between rebuilds. Bisect-verified via `assertNoPathCollisions` unit
      // tests: removing the call → fixture with dupes proceeds to render
      // and silently overwrites; restoring → throws with the formatted
      // error listing every duplicate URL.
      assertNoPathCollisions(paths)

      // Phase 2 — per-route mode partition, via the ENTRY's resolver (the
      // same record-tree resolution the runtime dispatch uses).
      const resolveMode = handlerMod.__resolveRenderMode
      let renderablePaths = paths
      let spaShellPaths: string[] = []
      if (appMode === 'ssg') {
        // 'ssr'/'isr' routes in a static deploy are unimplementable —
        // fail the build LOUDLY (assertModesSupported names each route +
        // the fix) instead of shipping 404s the user finds in production.
        if (handlerMod.__routeModeEntries) {
          assertModesSupported(handlerMod.__routeModeEntries, 'ssg')
        }
        if (resolveMode) {
          spaShellPaths = paths.filter((p) => resolveMode(p) === 'spa')
          const spaSet = new Set(spaShellPaths)
          renderablePaths = paths.filter((p) => !spaSet.has(p))
        }
      } else if (resolveMode) {
        // HYBRID: only 'ssg'-declared routes prerender; everything else is
        // the server's job at request time.
        renderablePaths = paths.filter((p) => resolveMode(p) === 'ssg')
        if (renderablePaths.length === 0) {
          await rm(ssrOutDir, { recursive: true, force: true })
          return
        }
      }

      // #4259 — a prerendered page under a name the build or adapter owns
      // (`/server`, `/client`, …) would be lost after this pass. Fail now,
      // naming the route, instead of listing a page that will not exist.
      try {
        assertNoReservedOutputCollisions(
          distDir,
          [...renderablePaths, ...spaShellPaths],
          config.ssg?.format ?? 'directory',
          hybrid,
          resolveAdapter(config),
        )
      } catch (collision) {
        await rm(ssrOutDir, { recursive: true, force: true })
        throw collision
      }

      let pages = 0
      // PR B — collect redirects from loader-throws so the post-render
      // step can write `_redirects` / `_redirects.json` / meta-refresh
      // HTML files. Loader redirects DON'T produce a per-path index.html
      // — the redirect IS the response.
      const redirects: RedirectEntry[] = []
      // PR F — track every path that produced a `dist/<path>/index.html` so
      // the post-loop step can emit `dist/_pyreon-ssg-paths.json` for
      // `seoPlugin({ sitemap: { useSsgPaths: true } })` to read at its
      // own `closeBundle`. We track the resolved URL paths (post-
      // getStaticPaths expansion + per-locale duplication when PR H
      // ships) — exactly what the sitemap.xml needs. Paths that errored
      // OR redirected are intentionally absent: errored pages have no
      // HTML to link to, and redirect sources go to `_redirects`, not
      // sitemap.xml (linking to a redirect source confuses crawlers).
      const writtenPaths: string[] = []
      // `ssg.speculationRules`: the URLs (route base included) of the pages
      // this build prerenders. Speculation targets only these static files,
      // never a server-rendered route (see `injectSpeculationRules`).
      const routeBase = (config.base ?? '/').replace(/\/$/, '')
      let prerenderedUrls: Set<string> | undefined
      // ssg.format — which on-disk form(s) each route writes. Default
      // 'directory' (back-compat: `dist/<route>/index.html` only).
      const ssgFormat: SsgFormat = config.ssg?.format ?? 'directory'
      const start = Date.now()

      // PR D — render a single path. Extracted from the inline loop body
      // so the worker-pool below can call it concurrently. All side
      // effects (redirects.push, errors.push, writtenPaths.push, pages++)
      // are append-only mutations on shared arrays/counter — safe under
      // the concurrent worker pattern because Node is single-threaded
      // (each worker yields at every `await`, never in mid-statement).
      //
      // Returns the path on settle so the worker can fire onProgress with
      // it. Throws are NOT propagated — they're caught here and recorded
      // in `errors[]`, so a single failed path can't take down the worker.
      // Phase 6 — cssMode 'asset': a content-addressed writer for the styler
      // CSS. Each page's CSS is exactly the rules ITS render used (plus the
      // ambient keyframes / globals — see the styler-scope note above), so
      // pages differ; one file is written per DISTINCT rule set and every
      // page with that set links it. (This used to write ONE file from
      // whichever page rendered first and link every page to it, so a page
      // whose rules the first page did not use shipped with missing CSS.)
      const cssAsset =
        config.ssg?.cssMode === 'asset'
          ? (() => {
              const written = new Map<string, Promise<string>>()
              return {
                write: (css: string): Promise<string> => {
                  const h = hashCss(css)
                  let p = written.get(h)
                  if (!p) {
                    p = (async () => {
                    const name = `pyreon-ssg.${h}.css`
                    const dir = assetsDir ?? 'assets'
                    const assetFile = join(distDir, dir, name)
                    await mkdirOnce(dirname(assetFile))
                    await writeFileAtomic(assetFile, css)
                    const baseUrl = assetBase.replace(/\/$/, '')

                    return `${baseUrl}/${dir}/${name}`
                    })()
                    written.set(h, p)
                  }

                  return p
                },
              }
            })()
          : null

      // Phase 6 — per-path modulepreload hrefs for `Link:` headers
      // (`ssg.earlyHints`). Append-only under the concurrent worker pool
      // (single-threaded mutations — same safety rationale as errors[]).
      const earlyHintHrefs = new Map<string, string[]>()

      const ogWidth = config.routeOg?.width ?? OG_DEFAULT_WIDTH
      const ogHeight = config.routeOg?.height ?? OG_DEFAULT_HEIGHT
      const writeRouteOgImage = async (p: string, svg: string): Promise<string> => {
        const png = await rasterizeOgSvg(svg, ogWidth, ogHeight)
        const hash = createHash('sha256').update(png).digest('hex').slice(0, 10)
        const slug = p.replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'index'
        const dir = assetsDir ?? 'assets'
        const rel = `${dir}/og/${slug}.${hash}.png`
        const file = join(distDir, rel)
        await mkdirOnce(dirname(file))
        await writeFileAtomic(file, png)
        const baseUrl = assetBase.replace(/\/$/, '')

        return ogMetaTags(absoluteOgUrl(`${baseUrl}/${rel}`, config.routeOg?.siteUrl), ogWidth, ogHeight)
      }

      const renderOne = async (p: string): Promise<void> => {
        // M2.3 — emit `ssg.pathRender` per attempted render. Pair with
        // `ssg.pathWrite` / `ssg.pathRedirect` / `ssg.pathError` to see
        // per-path settle distribution.
        if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('ssg.pathRender')
        // Hold the timer id outside try/Promise.race so the finally
        // block can `clearTimeout` it on the success path. Pre-fix the
        // rejection setTimeout was left pending until 30s every time
        // `renderPath(p)` won the race (i.e. every successful render).
        // Concurrent worker pool × N paths under default `concurrency: 4`
        // → up to N pending timer closures across the whole build,
        // each pinning a rejection callback.
        let timeoutId: ReturnType<typeof setTimeout> | undefined
        try {
          const result = await Promise.race([
            renderPath(p),
            new Promise<never>((_, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error(`[Pyreon] Prerender timeout for "${p}" (30s)`)),
                30_000,
              )
            }),
          ])

          if (result.kind === 'redirect') {
            // M2.3 — track redirect outcomes separately from successful renders.
            if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('ssg.pathRedirect')
            // PR B — loader threw `redirect()`. Record for the manifest;
            // optionally emit a meta-refresh HTML stub at the source path.
            assertSafeRedirectTarget(result.to, result.from)
            redirects.push({ from: result.from, to: result.to, status: result.status })

            if (config.ssg?.redirectsAsHtml === 'meta-refresh') {
              // Emit the meta-refresh stub in the same form(s) as a real
              // route, so a redirect source is reachable slash-less too
              // under `'file'`/`'both'`.
              await writeRouteOutputs(
                distDir,
                p,
                renderMetaRefreshHtml(result.to),
                ssgFormat,
                errors,
              )
            }

            return
          }

          // Inject per-route <link rel=modulepreload> into this page's <head>
          // (the route component chunk + its STATIC closure, minus the entry
          // graph). Islands-safe: only manifest `imports` are followed, never
          // `dynamicImports`. No-op if the manifest is unavailable or the route
          // has no resolvable modules.
          if (preloadManifest) {
            const routeHrefs = result.routeModules && result.routeModules.length > 0
              ? computeRoutePreloadHrefs({
                  manifest: preloadManifest,
                  routeModules: result.routeModules,
                  root,
                  base: assetBase,
                  alreadyPreloaded: entryPreloadedHrefs,
                  relativeFn: relative,
                })
              : []
            // #4371 — what this page's client starts from, beyond the entry:
            // the app (lazy entry) on an app page, the islands runtime on an
            // islands-only page that has an island to hydrate. An islands-only
            // page has no `routeModules` (renderPage leaves them out).
            const startKeys = pageStartKeys(result.hydrate, result.appHtml, clientStartKeys)
            const startHrefs = computeKeysPreloadHrefs(preloadManifest, startKeys, assetBase, entryPreloadedHrefs)
            const hrefs = startHrefs.length === 0
              ? routeHrefs
              : [...new Set([...routeHrefs, ...startHrefs])].sort()
            if (hrefs.length > 0) {
              result.head = `${renderModulePreloadLinks(hrefs)}\n${result.head}`
              // Phase 6 — collect for the per-path `Link:` headers block
              // (`ssg.earlyHints`) written after the render loop.
              if (config.ssg?.earlyHints === true) earlyHintHrefs.set(p, hrefs)
            }
          }

          // Phase 6 — cssMode 'asset': pull the styler tag out of the head,
          // write the rule set ONCE as a content-hashed shared file, link it.
          if (cssAsset) {
            const extracted = extractStylerStyleTag(result.head)
            if (extracted) {
              const href = await cssAsset.write(extracted.css)
              result.head = `<link rel="stylesheet" href="${href}">\n${extracted.head}`
            }
          }

          let html = injectIntoTemplate(template, result)
          // Route OG image: rasterize the SVG the entry rendered from the
          // route's `og` export, write it as a content-hashed PNG, and point
          // this page's og:image at it.
          if (result.ogSvg) {
            html = injectOgMeta(html, await writeRouteOgImage(p, result.ogSvg))
          }
          // Phase 6 — opt-in page enhancements (pure injections; see
          // ssg-enhance.ts).
          const specMode = config.ssg?.speculationRules
          if (specMode === 'prefetch' || specMode === 'prerender') {
            // `renderablePaths`, not `paths`: in a hybrid build `paths` also
            // holds the server-rendered routes, which must never be listed.
            // SPA shells are static files too (static deploys only).
            prerenderedUrls ??= new Set(
              [...renderablePaths, ...spaShellPaths].map((path) => `${routeBase}${path}`),
            )
            html = injectSpeculationRules(html, specMode, prerenderedUrls)
          }
          if (config.ssg?.viewTransitions === true) {
            html = injectViewTransitions(html)
          }

          // Write the directory and/or file form per `ssg.format`. The
          // helper path-traversal-guards every target (same `isInsideDist`
          // check as before) and records + bails on any escape.
          if (!(await writeRouteOutputs(distDir, p, html, ssgFormat, errors, config.base))) {
            return
          }
          pages++
          writtenPaths.push(p)
          // M2.3 — track successful HTML emits. `ssg.pathRender - ssg.pathWrite
          // - ssg.pathRedirect - ssg.pathError` should sum to roughly zero;
          // non-zero residual = paths swallowed silently somewhere.
          if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('ssg.pathWrite')
        } catch (error) {
          // M2.3 — track render-error outcomes.
          if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('ssg.pathError')
          errors.push({ path: p, error })
          // PR G — onPathError fallback hook. The user-supplied callback
          // can return HTML to write at the path's URL, OR null to skip.
          // The error is ALREADY recorded in `errors[]` before this call
          // so the post-build summary catches it regardless of what the
          // callback does. The callback's own throws are caught + recorded
          // as a separate entry — a buggy callback shouldn't take down
          // the whole build, AND we surface the bug instead of swallowing.
          if (config.ssg?.onPathError) {
            try {
              const fallbackHtml = await config.ssg.onPathError(p, error)
              if (typeof fallbackHtml === 'string') {
                if (await writeRouteOutputs(distDir, p, fallbackHtml, ssgFormat, errors, config.base)) {
                  pages++
                }
              }
            } catch (callbackError) {
              errors.push({ path: `${p} (onPathError)`, error: callbackError })
            }
          }
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId)
        }
      }

      // PR D — worker-pool concurrency. Default 4 workers in flight; the
      // user can opt into more via `ssg.concurrency` (CI multi-core) or
      // back to 1 for fully sequential (the pre-PR-D shape). Per-path
      // logic lives in `renderOne()`; the pool primitive lives in
      // `runWithConcurrency()` (testable in isolation).
      //
      // Progress ordering: `onProgress` fires in path-SETTLE order, NOT
      // input order. Across workers, callbacks may run in parallel —
      // the runtime doesn't serialize them. If you need strict serial
      // output (e.g. a progress bar painting one line at a time), wrap
      // the callback to push to a single-consumer queue.
      const concurrency = Math.max(1, config.ssg?.concurrency ?? 4)
      let completed = 0

      if (workerCount > 1) pool = createSsgWorkerPool(pathToFileURL(handlerPath).href, workerCount)
      try {
        await runWithConcurrency(renderablePaths, concurrency, renderOne, async (p) => {
          completed++
          if (config.ssg?.onProgress) {
            try {
              await config.ssg.onProgress({
                completed,
                total: renderablePaths.length,
                currentPath: p,
                elapsed: Date.now() - start,
              })
            } catch (callbackError) {
              errors.push({ path: `${p} (onProgress)`, error: callbackError })
            }
          }
        })
      } finally {
        // Workers are threads: terminate them, or the build process never exits.
        await pool?.close()
      }

      // Phase 6 — `ssg.earlyHints`: per-path `Link: <chunk>; rel=modulepreload`
      // entries appended to `_headers`. CF Pages / Netlify convert Link
      // headers into HTTP 103 Early Hints, so browsers start fetching the
      // route's chunk closure before the HTML body lands. Respects an
      // existing user `_headers` (append, never clobber) — same contract
      // as the adapters' writeAssetCacheHeaders.
      if (config.ssg?.earlyHints === true && earlyHintHrefs.size > 0) {
        const headersPath = join(distDir, '_headers')
        let existing = ''
        try {
          existing = await readFile(headersPath, 'utf-8')
        } catch {
          // no existing _headers — start fresh
        }
        const section = renderEarlyHintHeaders(earlyHintHrefs)
        await writeFileAtomic(headersPath, existing ? `${existing}\n${section}` : section)
      }

      // Phase 2 — 'spa'-declared routes in a static deploy get the CSR
      // SHELL: the built template with the injection placeholders blanked.
      // The client boots via the template's hashed entry, `startClient`
      // sees no SSR content → takes the mount + run-loaders cold-start
      // path (the documented SPA contract). Shell paths count as written
      // pages (they're real URLs — sitemap + the prerendered-paths
      // manifest should include them so static hosts serve them directly).
      for (const p of spaShellPaths) {
        try {
          const shellHtml = injectIntoTemplate(template, {
            appHtml: '',
            head: '',
            loaderScript: '',
          })
          const filePath = resolveOutputPath(distDir, p)
          if (!isInsideDist(distDir, filePath)) {
            errors.push({ path: p, error: new Error(`[Pyreon] Path traversal detected: "${p}"`) })
            continue
          }
          await mkdirOnce(dirname(filePath))
          await writeFileAtomic(filePath, shellHtml)
          pages++
          writtenPaths.push(p)
        } catch (error) {
          errors.push({ path: p, error })
        }
      }

      // Clean up the Vite build manifest — it's an internal artifact this
      // plugin enabled (via `config()`) only to drive per-route modulepreload;
      // it should not ship to the host. Skip when the USER enabled it.
      await dropInternalManifest()

      // PR F — Sitemap path manifest.
      //
      // Write the resolved URL paths to `dist/_pyreon-ssg-paths.json` so
      // `seoPlugin({ sitemap: { useSsgPaths: true } })` can read them at
      // its own `closeBundle` and emit a sitemap that includes dynamic-
      // route enumerations (PR A's `getStaticPaths`) AND per-locale
      // variants (PR H, when shipped). Without this manifest, `seoPlugin`
      // walks the file-system route tree directly and silently skips
      // dynamic routes (`[id]`) because their concrete values aren't
      // knowable at file-scan time.
      //
      // The 404 path is omitted intentionally — error pages don't belong
      // in sitemap.xml. Redirected sources are ALSO omitted (they're
      // already absent from `writtenPaths` because the loop hits the
      // redirect branch + `continue` before the push).
      //
      // Always emit when SSG ran. Filename starts with `_` so static
      // hosts that publish the dist root don't ALSO publish this internal
      // manifest as a public asset — convention matches `_redirects` /
      // `_redirects.json`. The seoPlugin reads + cleans it up after use.
      if (writtenPaths.length > 0) {
        // PR K (i18n follow-up): also embed the i18n config in the manifest
        // when present so `seoPlugin({ sitemap: { useSsgPaths: true } })`
        // can emit hreflang cross-references without duplicating the i18n
        // declaration. Zero-config win — users opt into i18n routing via
        // `zero({ i18n: { ... } })` once and both the route duplication
        // (PR H) AND the sitemap hreflang automatically pick it up.
        // M2.1 — atomic write so the seoPlugin (or any consumer) never reads
        // a half-written manifest if the build is interrupted mid-flush.
        await writeFileAtomic(
          join(distDir, '_pyreon-ssg-paths.json'),
          `${JSON.stringify(
            {
              paths: writtenPaths,
              ...(config.i18n ? { i18n: config.i18n } : {}),
            },
            null,
            2,
          )}\n`,
        )
      }

      // PR I — Build-time ISR revalidate manifest.
      //
      // Walk the route files for `export const revalidate = <n|false>`
      // declarations (captured as a literal at scan time), match each
      // declaration's url-pattern against the rendered written paths,
      // and emit `dist/_pyreon-revalidate.json` mapping concrete path
      // → revalidate value. Adapters (vercel/cloudflare/netlify) read
      // this manifest at deploy time to wire platform-specific ISR
      // (Vercel `output/config.json`, Cloudflare cache rules, Netlify
      // redirect headers).
      //
      // Path matching: static routes (`/about`) match writtenPaths[i]
      // exactly. Dynamic routes (`/posts/:id`) and catch-all
      // (`/blog/:slug*`) compile to a regex and match every concrete
      // child. Same revalidate value applies to all enumerated children
      // — `posts/[id].tsx` with `export const revalidate = 60` gives
      // `/posts/1`, `/posts/2`, `/posts/3` ALL `60` in the manifest.
      //
      // Filename starts with `_` so the static-host publish step
      // doesn't expose it as a public asset (matches `_redirects` /
      // `_redirects.json` / `_pyreon-ssg-paths.json` convention).
      // ONLY emit when at least one route has a revalidate literal —
      // empty manifests aren't useful, and absence is a meaningful
      // signal to adapters ("no per-route ISR config, fall through to
      // platform defaults").
      // M2.5 — track the count for the build summary breakdown.
      let revalidateCount = 0
      if (existsSync(routesDir)) {
        try {
          const fileRoutesWithExports = await scanRouteFilesWithExports(routesDir, config.mode)
          const revalidateManifest = buildRevalidateManifest(
            fileRoutesWithExports,
            writtenPaths,
          )
          revalidateCount = Object.keys(revalidateManifest).length
          if (revalidateCount > 0) {
            // M2.1 — atomic write. Adapters polling for the manifest at
            // deploy time should see the full document or nothing.
            await writeFileAtomic(
              join(distDir, '_pyreon-revalidate.json'),
              `${JSON.stringify({ revalidate: revalidateManifest }, null, 2)}\n`,
            )
          }
        } catch (err) {
          // Manifest emission is opt-in via the `revalidate` export.
          // A scan failure shouldn't abort the build — just record it
          // alongside the other SSG errors so CI surfaces it.
          errors.push({ path: '(revalidate-manifest)', error: err })
        }
      }

      // PR C — Auto-emit dist/404.html from _404.tsx convention.
      // PR K (i18n follow-up) — also emit dist/{locale}/404.html for every
      // locale subtree that has its own _404 (i.e. every non-default locale
      // under `prefix-except-default`, every locale under `prefix`).
      //
      // fs-router scans `_404.tsx` / `_not-found.tsx` and attaches it as
      // `notFoundComponent` on its parent layout RouteRecord (or directly
      // on the page record when no wrapping layout exists — which is the
      // per-locale subtree shape after PR H's root-layout-skip). The
      // synthetic SSG entry walks the routes tree at module-eval time,
      // collects per-locale 404 components into a Map keyed by locale
      // (or `null` for the default / no-i18n case), and exposes an
      // async `__renderNotFound(locale)` that renders the matching one.
      //
      // We iterate that map here and write each to the right path:
      //   - `null` locale → `dist/404.html` (static-host convention —
      //     Netlify / Cloudflare Pages / GitHub Pages / S3+CloudFront
      //     serve this for unmatched URLs by default)
      //   - non-null locale `de` → `dist/de/404.html` (mirrors how those
      //     same hosts serve per-prefix 404s when configured with the
      //     `errors_404` field per directory in `netlify.toml` / etc.)
      //
      // Per-locale 404 lets search engines + users see a 404 page in the
      // right language with the right navigation chrome, not the
      // default-locale page bolted onto a German URL.
      //
      // Gated by `config.ssg.emit404 !== false` (default true). Skipped
      // silently when no `_404.tsx` exists anywhere — the Map is empty
      // and the loop body never runs.
      let emitted404Count = 0
      // Phase 2 — hybrid builds skip 404 emission: the SERVER owns 404s at
      // request time (router-driven notFoundComponent chain, HTTP 404).
      if (appMode === 'ssg' && config.ssg?.emit404 !== false && handlerMod.__renderNotFound) {
        // Back-compat: old SSG entries (pre-PR-K) expose only the singular
        // `__notFoundComponent`; new entries expose the Map. Build a synthetic
        // single-entry iterator from the singular when the Map isn't there
        // so users with a stale SSR_ENTRY cache or downstream consumers that
        // never rebuilt their lib/ keep emitting one 404.html.
        const localeEntries: (string | null)[]
          = handlerMod.__notFoundComponentsByLocale instanceof Map
            ? [...handlerMod.__notFoundComponentsByLocale.keys()]
            : handlerMod.__notFoundComponent
              ? [null]
              : []

        for (const locale of localeEntries) {
          // Hold the timer id outside try/Promise.race so the finally
          // block can `clearTimeout` it on the success path. Same shape
          // as the per-path render timeout above — every successful
          // 404 render leaked a 30s pending timer pre-fix.
          let timeoutId: ReturnType<typeof setTimeout> | undefined
          try {
            const result = await Promise.race([
              handlerMod.__renderNotFound(locale),
              new Promise<never>((_, reject) => {
                timeoutId = setTimeout(
                  () =>
                    reject(
                      new Error(
                        `[Pyreon] Prerender timeout for ${locale == null ? '404' : `${locale}/404`} (30s)`,
                      ),
                    ),
                  30_000,
                )
              }),
            ])
            if (result) {
              // Inject `<meta name="robots" content="noindex, nofollow">`
              // BEFORE writing — the framework knows it's emitting a 404,
              // and `<Meta>`'s default of `'index, follow'` is wrong here.
              // User override wins: if the rendered head already carries
              // a `<meta name="robots">` (case-insensitive), the helper
              // passes the HTML through unchanged. Same helper that
              // render404Page uses, so the contract is identical across
              // build-time SSG emit and runtime dev/SSR emit paths.
              const rendered = ensureNoindexMeta(injectIntoTemplate(template, result))
              // The host reuses this HTML at arbitrary missing URLs. Tell the
              // client it is a fallback, rather than SSR for the requested route.
              const fallbackMeta = '<meta name="pyreon-ssg-fallback" content="404">'
              const html = /<\/head>/i.test(rendered)
                ? rendered.replace(/<\/head>/i, `${fallbackMeta}</head>`)
                : fallbackMeta + rendered
              const filePath
                = locale == null
                  ? join(distDir, '404.html')
                  : join(distDir, locale, '404.html')
              // Ensure the locale subdirectory exists before writeFile —
              // dist/de/ may not have been created yet if no static pages
              // landed under that locale, but most apps will have at
              // least the locale-root index.html so this is usually a no-op.
              if (locale != null) {
                await mkdir(join(distDir, locale), { recursive: true })
              }
              await writeFile(filePath, html, 'utf-8')
              emitted404Count++
              // M2.3 — track per-locale 404 emits.
              if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('ssg.404Emit')
            }
          } catch (error) {
            errors.push({
              path: locale == null ? '404.html' : `${locale}/404.html`,
              error,
            })
          } finally {
            if (timeoutId !== undefined) clearTimeout(timeoutId)
          }
        }
      }

      // SPA-fallback shell for DYNAMIC 'spa' routes.
      //
      // A dynamic 'spa'-declared route (`item/[id]` with client-side data)
      // can't be enumerated to a concrete path, so — unlike a STATIC 'spa'
      // route, which got its own per-path shell above — it produces NO `dist/`
      // file. Without a catch-all, a direct load of `/item/123` 404s on a
      // static host. Emit `dist/404.html` = the blank CSR shell: every major
      // static host (GitHub Pages, S3, Netlify, Cloudflare, Firebase) serves
      // 404.html for an unmatched path, so the shell boots, the client router
      // matches `/item/123`, and the route renders. (Platform adapters ALSO
      // emit `_redirects` `/* → 200` for a 200 status; this covers the generic
      // static hosts that don't get one.)
      //
      // Skipped when a `_404.tsx` already wrote `dist/404.html` (that page is
      // itself a hydrating app shell serving the same fallback purpose, plus a
      // styled 404 for genuinely-missing paths — never clobber it), and gated
      // by the same `emit404` opt-out.
      if (
        appMode === 'ssg'
        && config.ssg?.emit404 !== false
        && !existsSync(join(distDir, '404.html'))
        && needsSpaFallbackShell(handlerMod.__routeModeEntries as RouteModeEntry[] | undefined)
      ) {
        try {
          const shellHtml = injectIntoTemplate(template, {
            appHtml: '',
            head: '',
            loaderScript: '',
          })
          await writeFileAtomic(join(distDir, '404.html'), shellHtml)
          if (process.env.NODE_ENV !== 'production') {
            _countSink.__pyreon_count__?.('ssg.spaFallback404')
          }
        } catch (error) {
          errors.push({ path: '404.html', error })
        }
      }

      // PR B — emit redirect manifests when loaders threw `redirect()`.
      // Both Netlify (`_redirects`) and Vercel (`_redirects.json`)
      // formats ship together so the user doesn't have to pick at SSG
      // time. The file is empty / absent when no redirects fired.
      if (redirects.length > 0 && config.ssg?.emitRedirects !== false) {
        // M2.1 — atomic so an interrupted build doesn't leave a half-
        // written `_redirects` file that adapters / static hosts misparse.
        // A `_redirects` the app ships in `public/` is already in dist (Vite
        // copied it). Overwriting it silently dropped every hand-written
        // rule the moment one loader threw `redirect()`. Keep the user's
        // rules FIRST — hosts apply the first match.
        const redirectsPath = join(distDir, '_redirects')
        const existing = await readFile(redirectsPath, 'utf-8').catch(() => '')
        const generated = renderNetlifyRedirects(redirects)
        await writeFileAtomic(redirectsPath, mergeRedirectsFile(existing, generated))
        await writeFileAtomic(
          join(distDir, '_redirects.json'),
          renderVercelRedirectsJson(redirects),
        )
      }

      // PR G — emit `dist/_pyreon-ssg-errors.json` summarising every error
      // captured during the render loop (path traversal, render exception,
      // getStaticPaths throw, onPathError throw, 404 render fail). The file
      // is ONLY written when `errors.length > 0` — successful builds don't
      // leak an empty manifest. Reading it lets CI gate on render failures
      // without parsing console output.
      //
      // Default: 'json' (write the artifact). Set `errorArtifact: 'none'`
      // to opt out — errors stay console-only, matching pre-PR-G behaviour.
      if (errors.length > 0 && config.ssg?.errorArtifact !== 'none') {
        // M2.1 — atomic so CI that reads this manifest (`jq '.errors | length'`)
        // never sees a partial-JSON parse error from an interrupted build.
        await writeFileAtomic(
          join(distDir, '_pyreon-ssg-errors.json'),
          renderErrorArtifact(errors),
        )
      }

      // PR J — adapter.build() invocation for SSG mode. Each platform
      // adapter (vercel/cloudflare/netlify) writes its routing config
      // for the prerendered dist; static / node / bun adapters no-op
      // for SSG (they're SSR runners or trivial).
      //
      // Pre-PR-J: Adapter.build() was implemented per-platform but
      // never invoked from any build pipeline — the methods existed
      // but no production code path called them. SSG is the natural
      // first hook because the dist/ shape is final at this point
      // (all paths rendered, redirects + sitemap manifests written).
      // Adapter throws are caught here so a buggy adapter can't take
      // down the rest of the build (sitemap, error artifact, summary
      // log all already ran). The error lands in the error log + the
      // _pyreon-ssg-errors.json if errorArtifact was set, but we
      // emit it AFTER the artifact write so the path-render errors
      // already in the file aren't displaced.
      // Cleanup the SSR build artifacts — they're an implementation detail
      // and shouldn't ship to the static host. Done BEFORE adapter.build so an
      // adapter that STAGES the prerendered dist (the vercel adapter copies it
      // into `.vercel/output/static/`) copies only publishable output — never
      // the internal `.zero-ssg-server` bundle. Other adapters ignore this dir.
      await rm(ssrOutDir, { recursive: true, force: true })

      // PWA — the output is final (every page prerendered, internal SSR
      // bundle removed), so the precache list is exactly what ships. Written
      // BEFORE adapter.build so staging adapters copy the worker along.
      if (config.pwa && config.mode === 'ssg') {
        await writeServiceWorker(distDir, config.pwa, {
          base: config.base,
          assetsDir: assetsDir ?? 'assets',
          includeHtml: true,
        })
      }

      const adapter = resolveAdapter(config)
      let adapterFailed = false
      let adapterFailure: unknown
      try {
        await adapter.build({
          kind: 'ssg',
          outDir: distDir,
          // Vite's resolved project root (parent of distDir). The vercel
          // adapter stages its `.vercel/output` tree here (see ssr-plugin).
          projectRoot: root,
          config,
          assetsDir,
        })
      } catch (adapterError) {
        adapterFailed = true
        adapterFailure = adapterError
        errors.push({ path: `(adapter:${adapter.name})`, error: adapterError })
      }

      const elapsed = Date.now() - start
      const redirectsSummary = redirects.length > 0 ? ` + ${redirects.length} redirect(s)` : ''
      const concurrencySummary =
        (concurrency > 1 ? ` (concurrency: ${concurrency})` : '') + (workerCount > 1 ? ` (workers: ${workerCount})` : '')
      const adapterSummary = adapter.name !== 'node' ? ` [adapter: ${adapter.name}]` : ''
      // M2.5 — revalidate-manifest entry count surfaces in the summary so
      // users see at a glance whether per-route ISR config landed in
      // `_pyreon-revalidate.json` (vs silently empty because no route
      // exported a `revalidate` literal).
      const revalidateSummary =
        revalidateCount > 0 ? ` + ${revalidateCount} revalidate path(s)` : ''
      // M2.5 — per-locale breakdown when i18n config is active. The
      // breakdown is computed from `writtenPaths` — each path either has a
      // locale prefix (`/de/...`) or belongs to the default locale (under
      // `prefix-except-default`) / is locale-less (no i18n). Surfaces
      // shape mismatches: `[en: 100, de: 90, cs: 100]` flags that de had
      // 10 paths skipped relative to the others.
      const localeSummary = config.i18n ? buildLocaleSummary(writtenPaths, config.i18n) : ''
      logInfo(
        `[zero:ssg] Prerendered ${pages} page(s)${
          emitted404Count > 0
            ? emitted404Count === 1
              ? ' + 404.html'
              : ` + ${emitted404Count} 404 pages`
            : ''
        }${redirectsSummary}${revalidateSummary} in ${elapsed}ms${concurrencySummary}${adapterSummary}${localeSummary}` +
          (errors.length > 0 ? ` (${errors.length} error(s))` : ''),
      )
      for (const { path: errPath, error } of errors) {
        // oxlint-disable-next-line no-console
        console.error(`[zero:ssg] Failed to prerender "${errPath}":`, error)
      }
      // Hand the REAL numbers to the build summary. It cannot derive them from
      // disk: a failed path leaves its untouched client shell behind, so
      // counting `.html` files reports that shell as a rendered page.
      recordSsgOutcome({
        rendered: pages,
        failed: errors.length,
        ...(errors.length > 0 && config.ssg?.errorArtifact !== 'none'
          ? { errorArtifact: 'see dist/_pyreon-ssg-errors.json' }
          : {}),
      })

      // EXPLICITLY-configured adapter (`zero({ adapter })`) whose build
      // failed → fail the build. The user asked for that platform's
      // deploy config (routing manifests, function wrappers); a green
      // build without it is the catalogued "silent-filter" shape. Thrown
      // AFTER the summary + per-error diagnostics print (and after the
      // error artifact landed) so the failure is fully diagnosable.
      // AUTO-selected adapters (config.adapter unset) stay non-fatal —
      // the prerendered dist itself is complete and servable. Render
      // errors keep their established semantics (error artifact +
      // console; CI gates on `_pyreon-ssg-errors.json`).
      if (adapterFailed && userConfig.adapter !== undefined) {
        throw adapterFailure
      }

      // Per-route mode table (Tier-1 DX): which route ships in which mode,
      // at a glance, on every build. Informational — never fails the build.
      // Only under app-mode 'ssg' — hybrid ssr/isr builds ALSO run this
      // plugin (for the static-first routes) and the ssr-plugin already
      // prints the table there; printing from both would duplicate it.
      if (config.mode === 'ssg') {
        try {
          const tableMode = config._autoMode ? ('auto' as const) : config.mode
          const modeEntries = await collectFileRouteModes(routesDir, tableMode, config.routeRules)
          for (const line of formatRouteModeTable(modeEntries, tableMode, undefined, term.level)) logInfo(line)
        } catch {
          /* table is informational only */
        }
      }
      } finally {
        // Every exit (an early `return`, a throw) removes the internal
        // manifest; the normal path already did, before the adapter staged
        // the client dir.
        await dropInternalManifest()
        // PR-S13: ensure the per-build mkdir cache is cleared even if the
        // render loop above throws. The cache holds resolved-mkdir
        // Promises keyed by absolute path; entries point at directories
        // that `dist/`-wipe between builds (vite build --watch, CI
        // pipelines) would invalidate. Pre-PR-S13 the start-of-build
        // reset handled the common case, but a crash here left the cache
        // populated for any subsequent in-process consumer. The finally
        // reset is defense-in-depth — symmetric with the start-of-build
        // reset above and structurally analogous to PR I's
        // `try { ... } finally { delete process.env[SSG_BUILD_FLAG] }`
        // pattern (lines 1037 / 1067).
        _resetMkdirCache()
      }
    },
  } satisfies Plugin
}

// ─── Test exports ─────────────────────────────────────────────────────────────
//
// Internal helpers exposed for unit tests. Not part of the public API.

/**
 * Does this SSG app have a DYNAMIC `'spa'`-declared route — one whose URL
 * pattern carries a param (`/item/:id`) and so can't be enumerated to a
 * concrete `dist/<path>/index.html`? Such a route needs a catch-all SPA shell
 * (`dist/404.html`) to serve on a direct URL. A STATIC `'spa'` route
 * (`/dashboard`) already gets its own per-path shell and is NOT counted here.
 *
 * Pure — exposed via `_internal.needsSpaFallbackShell` for unit tests.
 */
export function needsSpaFallbackShell(
  entries: readonly RouteModeEntry[] | undefined,
): boolean {
  if (!Array.isArray(entries)) return false
  return entries.some((e) => e.mode === 'spa' && e.pattern.includes(':'))
}

export const _internal = {
  findReservedOutputCollisions,
  assertNoReservedOutputCollisions,
  resolvePaths,
  needsSpaFallbackShell,
  autoDetectStaticPaths,
  mergeRedirectsFile,
  writeRouteOutputs,
  injectCanonical,
  joinBaseAndPath,
  resolveOutputPath,
  selectSsgTargets,
  isInsideDist,
  expandUrlPattern,
  injectIntoTemplate,
  renderNetlifyRedirects,
  renderVercelRedirectsJson,
  renderMetaRefreshHtml,
  renderErrorArtifact,
  runWithConcurrency,
  buildRevalidateManifest,
  // Keep the historical `renderSsrEntrySource` export name (the test
  // suite calls `_internal.renderSsrEntrySource()`); under the hood it
  // dispatches the SSG kind through the shared dispatcher (preserving
  // the original behaviour byte-for-byte). The SSG-specific renderer
  // is also exposed for tests that want to assert the locale-baking
  // contract directly.
  renderSsrEntrySource: renderSsgEntrySource,
  renderSsgEntrySource,
  SSR_ENTRY_FILENAME,
  detectPathCollisions,
  formatPathCollisionError,
  assertNoPathCollisions,
  writeFileAtomic,
  buildLocaleSummary,
  // PR-S13: expose mkdirOnce + _resetMkdirCache so the cache-reset
  // contract is unit-testable. The closeBundle finally-block wiring is
  // integration-level (requires a full SSG round-trip to exercise the
  // crash path) — these exports cover the cache primitives' contract.
  mkdirOnce,
  _resetMkdirCache,
  _peekMkdirCacheSize,
}

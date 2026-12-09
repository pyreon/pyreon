/**
 * @pyreon/zero/server — server-only exports.
 *
 * Import from this subpath for SSR, middleware, adapters, and build tools.
 * These modules use node:fs, node:path, etc. and must NOT be imported
 * in client-side code.
 *
 * @example
 * ```ts
 * import { createServer, createApp } from "@pyreon/zero/server"
 * ```
 */

// ─── Server entry ───────────────────────────────────────────────────────────

export type { CreateAppOptions } from "./app";
export { createApp } from "./app";
export type { CreateServerOptions } from "./entry-server";
export { createServer } from "./entry-server";
export type { ServerIslandSignatureOptions } from "./server-island-token";
export { prerenderServerIslandLocals } from "./server-island-token";

// ─── Config ─────────────────────────────────────────────────────────────────

export { defineConfig, resolveConfig } from "./config";

// ─── File-system routing ────────────────────────────────────────────────────

export type { GenerateRouteModuleOptions, GetStaticPaths } from './fs-router'
export type { FileRouteModeEntry } from './fs-router'
export {
	collectFileRouteModes,
	filePathToUrlPath,
	generateMiddlewareModule,
	generateRouteModule,
	parseFileRoutes,
	scanRouteFiles,
} from './fs-router'

// ─── ISR ────────────────────────────────────────────────────────────────────

export type { RouteModeEntry } from "./route-modes";
export {
	assertModesSupported,
	collectRouteModes,
	formatRouteModeTable,
	resolveRenderModeForPath,
} from "./route-modes";
export type { ISRCacheEntry, ISRStore } from "./isr";
export { createISRHandler, createMemoryStore } from "./isr";
export { createFsStore } from "./isr-fs-store";

// ─── Vercel revalidate handler (M3.1) ───────────────────────────────────────

export type { VercelRevalidateHandlerOptions } from "./vercel-revalidate-handler";
export { vercelRevalidateHandler } from "./vercel-revalidate-handler";

// ─── Adapters ───────────────────────────────────────────────────────────────

export {
	BUN_ADAPTER_OUTPUT,
	CLOUDFLARE_ADAPTER_OUTPUT,
	DENO_ADAPTER_OUTPUT,
	NETLIFY_ADAPTER_OUTPUT,
	NODE_ADAPTER_OUTPUT,
	VERCEL_ADAPTER_OUTPUT,
	bunAdapter,
	cloudflareAdapter,
	denoAdapter,
	netlifyAdapter,
	nodeAdapter,
	resolveAdapter,
	staticAdapter,
	vercelAdapter,
} from "./adapters";
export type {
	BunAdapterOptions,
	DeployTargets,
	NetlifyAdapterOptions,
	NodeAdapterOptions,
	RouteRuntime,
	ScheduledRoute,
	VercelAdapterOptions,
} from "./adapters";

// ─── 404 ────────────────────────────────────────────────────────────────────

export { render404Page } from "./not-found";

// ─── Middleware ──────────────────────────────────────────────────────────────

export { compose, getContext } from "./middleware";

// ─── Vite plugins ───────────────────────────────────────────────────────────

export { zeroPlugin as default, getZeroPluginConfig } from "./vite-plugin";
export type { FaviconPluginConfig, FaviconLocaleConfig } from "./favicon";
export { faviconPlugin, faviconLinks } from "./favicon";
export type { IconsPluginConfig, IconSetConfig, NamedSetInput } from "./icons-plugin";
export {
  iconsPlugin,
  iconNameFromFile,
  scanIconDir,
  generateIconSetSource,
  generateNamedIconSetsSource,
  componentNameFromSetKey,
} from "./icons-plugin";
export type { SeoPluginConfig, SitemapConfig, RobotsConfig, RssConfig, RssItem } from "./seo";
export { seoPlugin, generateSitemap, generateRobots, generateRssFeed, jsonLd, seoMiddleware } from "./seo";
export type { OgImagePluginConfig, OgImageTemplate, OgImageLayer } from "./og-image";
export { ogImagePlugin, ogImagePath } from "./og-image";
// Route-level OG images from JSX (`export const og` in a route file).
export type { OgContext, OgImage, RouteOgConfig } from "./og-route";
export type { PwaConfig, PwaManifest, PwaManifestIcon } from "./pwa";
export {
	createOgImageMiddleware,
	ogEndpointPath,
	renderRouteOgSvg,
	rasterizeOgSvg,
} from "./og-route";
export type { PerfAdvisorConfig } from "./perf-advisor-plugin";
export { perfAdvisorPlugin } from "./perf-advisor-plugin";
export type {
	AdvisorCheckId,
	AdvisorFinding,
	AdvisorSeverity,
	RouteAdvisorInput,
	RouteAdvisorResult,
} from "./perf-advisor/checks";
export type { AiPluginConfig, InferJsonLdOptions } from "./ai";
export { aiPlugin, inferJsonLd, generateLlmsTxt, generateLlmsFullTxt } from "./ai";

// ─── I18n server-only ───────────────────────────────────────────────────────

export {
	createLocaleContext,
	detectLocaleFromHeader,
} from "./i18n-routing";
// Server-only Vite plugin — kept OUT of `i18n-routing.ts` (which is client-safe,
// re-exported from the main entry) because it holds the dynamic `node:async_hooks`
// ALS import. Importing it from a client-reachable module made Vite emit the
// `i18n-routing-als` chunk + "node:async_hooks externalized" warning in consumer
// client builds. See `i18n-routing-plugin.ts`.
export { i18nRouting } from "./i18n-routing-plugin";

// `https()` — TLS for the dev server. Server-only for the same reason as the
// plugin above: it reaches for `node:crypto`, `node:child_process` and
// `node:os`, none of which belong anywhere a client bundle can see.
export type { Certificate, CertTier, HttpsOptions, LanAddress } from "./https";
export {
  createSelfSignedCert,
  hostsFileHint,
  https,
  lanAddresses,
  needsHostsFileEntry,
} from "./https";

// ─── Sessions (signed cookies) ──────────────────────────────────────────────

export type { RequireUserOptions, Session, SessionOptions } from './session'
export { getSession, requireUser, sessionMiddleware, useSession } from './session'
// A client navigation's data request: middleware sees its PAGE in `ctx.url`;
// these tell it apart and give the URL it was sent to (#5084).
export type { DataRequestInfo } from './data-request'
export { dataRequestOf, requestUrl } from './data-request'

// ─── Preview / draft mode ───────────────────────────────────────────────────

export type { PreviewHandlerOptions, PreviewOptions } from './preview'
export { PREVIEW_COOKIE, createPreviewHandler, isPreview, previewMiddleware } from './preview'

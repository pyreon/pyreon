// ─── @pyreon/zero/internal-server ───────────────────────────────────────────
//
// INTERNAL ENTRY — NOT PUBLIC API. Nothing exported here carries a semver
// promise: any name can change or disappear in any release. Application code
// must not import it. See "What counts as public API" on the stability page
// (docs/src/content/docs/stability-and-direction.md).
//
// Server-only: the build plugins and request middleware behind these names
// run in Node (most of their modules import `node:*`), so they are kept off
// the client-safe `@pyreon/zero/internal`, which plugin-generated browser
// code imports.
//
// What lives here:
//   - plugin-generated-code helpers, for the SSG entry `ssg-plugin.ts`
//     generates: `renderOgSvgFromLoaded` (route OG images),
//     `timedRevalidateRoute` (files that export a `revalidate` time), and what
//     the entry needs of the packages behind zero, which an app need not list
//   - `appSettings`: what of the app's Vite config counts in a second Vite
//   - cross-module internals: `ROUTE_MIDDLEWARE_RAN` (request-locals flag),
//     `pageAddress` (the stored page of an address: its key and its query)
//   - build/middleware helpers exported for their unit tests: AI manifests,
//     API-route ordering, cache globs, compression filter, favicon ICO
//     packing, font and image processing, OG image rendering, sitemap
//     internals

export { h } from '@pyreon/core'
export { _appComponent, _serverModeTag } from '@pyreon/core/internal'
export { renderWithHead } from '@pyreon/head/ssr'
export { _searchProblem } from '@pyreon/router/internal'
export { runWithRequestContext } from '@pyreon/runtime-server'
export { renderPage } from '@pyreon/server'
export { _guardedInBuild } from '@pyreon/server/internal'
export { generateAiPluginManifest, generateOpenApiSpec } from './ai-manifests'
export type { AppSettings } from './app-settings'
export { appSettings } from './app-settings'
export { compareApiRoutePatterns } from './api-route-order'
export { matchGlob } from './wildcards'
export { isCompressible } from './compression-filter'
export { _setZlibLoaderForTests, compressStream, negotiateEncoding } from './compression-engine'
export { applyResponseHooks } from './response-hooks'
export { createIcoFromPngs } from './favicon-ico'
export { _setFontFetchBackoffForTests } from './font-fetch-state'
export {
  buildFontFace,
  emitFontDescriptorModule,
  fontFormat,
  fontMimeType,
  inferFontMeta,
  parseFontQueryOverrides,
} from './font-import-helpers'
export {
  generatePlaceholder,
  parseJpegDimensions,
  parseWebPDimensions,
  processImage,
  resolvePlaceholder,
  resolveQuality,
} from './image-processing'
export { buildTextOverlaySvg, renderOgImage } from './og-image-render'
export { renderOgSvgFromLoaded, ROUTE_MIDDLEWARE_RAN } from './og-route'
export type { PageAddress } from './page-address'
export { pageAddress } from './page-address'
export { timedRevalidateRoute } from './route-revalidate'
export type { Cluster } from './seo-internals'
export {
  clusterPathsByLocale,
  formatLoc,
  isExcluded,
  resolveHreflangI18n,
  stripLocalePrefix,
} from './seo-internals'

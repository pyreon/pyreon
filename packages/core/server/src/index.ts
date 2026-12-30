/**
 * @pyreon/server — SSR, SSG, and island architecture for Pyreon.
 *
 * Server-side:
 *   import { createHandler, prerender } from "@pyreon/server"
 *
 * What the browser loads too (tree-shakeable, separate entry):
 *   import { island, startClient, hydrateIslands } from "@pyreon/server/client"
 *
 * ## Quick start — SSR
 *
 * ```ts
 * // server.ts
 * import { createHandler } from "@pyreon/server"
 * import { App } from "./App"
 * import { routes } from "./routes"
 *
 * const handler = createHandler({
 *   App,
 *   routes,
 *   template: await Bun.file("index.html").text(),
 * })
 *
 * Bun.serve({ fetch: handler, port: 3000 })
 * ```
 *
 * ## Quick start — SSG
 *
 * ```ts
 * // build.ts
 * import { createHandler, prerender } from "@pyreon/server"
 *
 * const handler = createHandler({ App, routes })
 * const result = await prerender({
 *   handler,
 *   paths: ["/", "/about", "/blog"],
 *   outDir: "dist",
 * })
 * console.log(`Generated ${result.pages} pages in ${result.elapsed}ms`)
 * ```
 *
 * ## Quick start — Islands
 *
 * ```tsx
 * // In the page
 * import { island } from "@pyreon/server/client"
 * const Counter = island(() => import("./Counter"), { name: "Counter" })
 *
 * // Client (entry-client.ts)
 * import { hydrateIslands } from "@pyreon/server/client"
 * hydrateIslands({ Counter: () => import("./Counter") })
 * ```
 */

import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/server
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export type { HandlerOptions } from './handler'
// SSR handler
export type { ClientStyles } from './client-styles'
export { createHandler, holdUntilBodyEnds, REMOTE_ADDRESS, remoteAddress } from './handler'
// The incoming request of the active server request (request-scoped, #5068)
export { currentRequest } from './current-request'
export type { CompiledTemplate, TemplateData } from './html'
// HTML template
export {
  buildScripts,
  compileTemplate,
  DEFAULT_TEMPLATE,
  processCompiledTemplate,
  processTemplate,
} from './html'
export type { HydrationStrategy, IslandMeta, IslandOptions } from './island'
// Islands
export { island } from './island'

// Middleware
export type {
  IslandLocals,
  Middleware,
  MiddlewareContext,
  RequestLocals,
  ServerErrorHandler,
  ServerErrorInfo,
  ServerErrorPhase,
} from './middleware'
export { useIslandLocals, useRequestLocals } from './middleware'
export { oncePerRequest } from './once-per-request'
export { wrapServer } from './server-parts'
export { provideRequestLocals } from './locals'
// Shared string-mode page renderer (handler + zero SSG + zero dev SSR)
export type {
  ClientStartPreload,
  PageHydration,
  RenderablePageRouter,
  RenderPageOptions,
  RenderPageResult,
} from './render-page'
export { ISLANDS_ONLY_MARKER, isIslandsOnlyMeta, renderPage } from './render-page'
// Server islands (Phase 4) — marker component + client activation are on
// the client-safe `/client` subentry; the fragment RENDERER is server-only.
export type { FragmentResult } from './server-island-render'
export { renderServerIslandFragment } from './server-island-render'
export { isIslandName, isRoutePath } from './paths'
export type { RegisteredServerIsland, ServerIslandMint, ServerIslandOptions } from './server-island'
export {
  getRegisteredServerIslands,
  SERVER_ISLAND_MINT,
  serverIsland,
} from './server-island'
export type { PrerenderOptions, PrerenderResult } from './ssg'
// SSG
export { prerender } from './ssg'

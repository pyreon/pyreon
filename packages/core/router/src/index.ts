/**
 * @pyreon/router — type-safe client-side router for Pyreon.
 *
 * Features:
 *   - TypeScript param inference from path strings
 *   - Nested routes with recursive matching
 *   - Per-route and global navigation guards
 *   - Redirects (static and dynamic)
 *   - Route metadata (title, requiresAuth, scrollBehavior, …)
 *   - Named routes + typed navigation
 *   - Lazy loading with optional loading component
 *   - Scroll restoration
 *   - Hash and history mode
 *
 * @example
 * const router = createRouter({
 *   routes: [
 *     { path: "/",            component: Home },
 *     { path: "/about",       component: About },
 *     { path: "/user/:id",    component: UserPage, name: "user",
 *       meta: { title: "User Profile" } },
 *     {
 *       path: "/admin",
 *       component: AdminLayout,
 *       meta: { requiresAuth: true },
 *       children: [
 *         { path: "users",    component: AdminUsers },
 *         { path: "settings", component: AdminSettings },
 *       ],
 *     },
 *     { path: "/settings", redirect: "/admin/settings" },
 *     { path: "(.*)",         component: NotFound },
 *   ],
 * })
 *
 * // Typed params:
 * const route = useRoute<"/user/:id">()
 * route().params.id  // string
 *
 * // Named navigation:
 * router.push({ name: "user", params: { id: "42" } })
 */

import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/router
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export type { RouterProviderProps, RouterViewProps } from './components'
// Components
export { provideRouter, RouterProvider, RouterView } from './components'
// The one link
export type { LinkProps, UseLinkReturn } from './link'
export { Link, useLink } from './link'
// Typed routes + external-link classification
export type {
  CheckHref,
  ExternalHref,
  InterpolateRoute,
  LinkConfig,
  LinkKind,
  RegisteredRoutes,
  RouteHref,
  RouteParams,
  RoutePath,
} from './typed-routes'
export { classifyHref, toRouterPath } from './typed-routes'
export type { NotFoundBoundaryProps } from './not-found'
export { isNotFoundError, NotFoundBoundary, notFound } from './not-found'
export type { RedirectClass, RedirectStatus } from './redirect'
export {
  classifyRedirectTarget,
  getRedirectInfo,
  isRedirectError,
  redirect,
  safeRedirectLocation,
} from './redirect'
export {
  hydrateLoaderData,
  prefetchLoaderData,
  serializeLoaderData,
  stringifyLoaderData,
  stringifyLoaderDataForScript,
  useLoaderData,
} from './loader'
// Server-side loader passes (free functions: client bundles that never call them drop them)
export type { RunServerLoadersOptions, ServerLoadersResult } from './server-loaders'
export { preloadRoute, runServerLoaders } from './server-loaders'
// Match utilities (useful for SSR route pre-fetching)
export {
  buildPath,
  findRouteByName,
  parseQuery,
  parseQueryMulti,
  resolveRoute,
  stringifyQuery,
} from './match'
// Router factory + hooks
export {
  createRouter,
  getActiveRouter,
  setActiveRouter,
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  RouterContext,
  useBlocker,
  useIsActive,
  useNavigate,
  useParams,
  useRoute,
  useRouter,
  useMiddlewareData,
  useSearch,
  useTransition,
} from './router'
// Types
// Data loaders
export type {
  AfterEachHook,
  Blocker,
  BlockerFn,
  BlockerOptions,
  ExtractParams,
  LazyComponent,
  LoaderContext,
  LoaderData,
  NavigationGuard,
  NavigationGuardResult,
  NavigateOptions,
  NavigationResult,
  ResolvedRoute,
  RouteComponent,
  RouteLoaderFn,
  RouteMeta,
  RouteMiddleware,
  RouteMiddlewareContext,
  RouteRecord,
  Router,
  RouterOptions,
  ScrollBehaviorFn,
} from './types'
// Lazy helper
export { lazy } from './types'
export { defineSearch, lazySearch } from './search'
export { serverData } from './server-data'
// A guard's notFound() page (#5114), a value so only apps that pass it bundle it
export { lazyGuardNotFoundPages } from './guard-not-found-lazy'
export type { GuardNotFoundModule } from './guard-not-found-lazy'
export type { LoaderKeys } from './query-read-keys'
export { queryReadKeys } from './query-read-keys'
export type { ServerData } from './server-data'
export type { GuardNotFoundPages, InferSearch, RouteSearch, SearchReader } from './types'
// Per-tab back stacks (a function, so the tab engine is bundled only when used)
export type { UseIsActiveOptions } from './router'
export type { RouterTabs } from './tabs'
export { routerTabs } from './tabs'

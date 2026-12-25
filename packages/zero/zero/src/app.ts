import type { ComponentFn, Props, VNodeChild, VNodeChildAtom } from '@pyreon/core'
import { Fragment, h, nativeCompat, UserScope } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import { HeadProvider } from '@pyreon/head'
import type { LinkConfig, RouteRecord, RouterOptions } from '@pyreon/router'
import { createRouter, queryReadKeys, RouterView } from '@pyreon/router'
import { registeredLocaleRoot } from './i18n-routing-state'

// ─── App assembly ────────────────────────────────────────────────────────────

export interface CreateAppOptions {
  /** Route definitions (from file-based routing or manual). */
  routes: RouteRecord[]

  /** Router mode. Default: "history" for SSR, "hash" for SPA. */
  routerMode?: 'hash' | 'history'

  /** Initial URL for SSR. */
  url?: string

  /** Root layout component wrapping all routes. */
  layout?: ComponentFn

  /** Global error component. */
  errorComponent?: ComponentFn

  /**
   * Base URL prefix for the deployed app (e.g. `/blog/`). Forwarded to
   * `createRouter({ base })` so Links render correctly prefixed
   * hrefs (`<a href="/blog/about">` instead of `<a href="/about">`) and
   * the router strips the prefix from incoming URLs before matching.
   *
   * Default: `'/'`. Pre-fix this was disconnected from `zero({ base })`
   * — Links rendered un-prefixed hrefs even when Vite's asset URL
   * rewriting was correctly using the prefix, causing client-side
   * navigation to break against subpath deploys.
   */
  base?: string

  /**
   * `<Link>` external-link behaviour — `sameOriginAbsolute` (`'internal'` |
   * `'external'`), `externalNewTab`, `externalRel`. Forwarded to
   * `createRouter({ links })`; read by `<Link>` / `useLink`.
   */
  links?: LinkConfig

  /**
   * Trailing-slash policy, forwarded to `createRouter({ trailingSlash })`.
   * Default `'strip'`. An app whose pages are SSG directories
   * (`<route>/index.html`, zero's default `ssg.format`) and that is served by
   * a plain static host can pass `'add'`, so the URL the router writes is the
   * URL the host serves without a redirect.
   */
  trailingSlash?: 'strip' | 'add' | 'ignore' | undefined

  /**
   * Navigation error hook, forwarded to `createRouter({ onError })`: a loader
   * that throws, a route whose code did not load, a Back/Forward step that
   * threw. Default: {@link reportNavigationError}, which logs every one of
   * them with `console.error`, in development and production alike. Pass
   * your own to send them to an error tracker; return `false` to cancel the
   * navigation of a throwing loader.
   */
  onError?: RouterOptions['onError'] | undefined

  /**
   * Forwarded to `createRouter({ guardNotFound })`, so a guard's `notFound()`
   * renders the app's not-found page above the record that denied (#5114).
   * A value, so the page selection is bundled only where it is passed:
   * zero's browser client passes `lazyGuardNotFoundPages(...)` (loaded on the
   * first denial in the browser), its dev server `guardNotFoundPages()`;
   * SSG passes nothing (a guard-denied path is not prerendered).
   */
  guardNotFound?: RouterOptions['guardNotFound'] | undefined
}

/**
 * zero's default navigation error hook: every failure kind the router
 * reports through `onError` (a throwing loader, route code that did not
 * load, a throwing Back/Forward step) is logged, in every environment.
 * Without it a production app heard nothing, and a throwing loader was
 * silent in development too. A constant format string, the path and the
 * error as arguments.
 */
export function reportNavigationError(err: unknown, route: { path: string }): undefined {
  // oxlint-disable-next-line no-console
  console.error('[Pyreon] Navigation to "%s" failed:', route.path, err)

  return undefined
}

/** Does this record (or a descendant) have a client `loader` (one the router's cache keys)? */
function hasClientLoader(r: RouteRecord): boolean {
  return !!r.loader || (!!r.children && r.children.some(hasClientLoader))
}

/** Does this record (or a descendant) need the router's loader engine? */
function declaresLoader(r: RouteRecord): boolean {
  return (
    !!r.loader ||
    !!r.serverLoader ||
    !!r.hasServerLoader ||
    !!r.hasServerMiddleware ||
    (!!r.children && r.children.some(declaresLoader))
  )
}

/**
 * Create a full Zero app — assembles router, head provider, and root layout.
 *
 * Used internally by entry-server and entry-client.
 */
declare const __ZERO_SERVER_ISLANDS__: boolean | undefined

/** `false` in an app that signs nobody out (client-flags-plugin.ts). */
declare const __ZERO_USERS__: boolean | undefined

/**
 * The app's own shell shows the user (a name, a menu), so it leaves the page
 * with the pages when `resetScope('user')` runs; `<RouterView>` takes the pages
 * off by itself. Without users nothing ever leaves: the accessor is there
 * because a server build may not know, and both have the same markup.
 */
function inUserScope(shell: VNodeChildAtom): VNodeChild {
  return typeof __ZERO_USERS__ === 'undefined' || __ZERO_USERS__ ? h(UserScope, null, shell) : h(Fragment, null, () => shell)
}

/**
 * A build that compiled server-island support out of the islands-only client
 * (`__ZERO_SERVER_ISLANDS__` false) tells `@pyreon/server` so: a marker the
 * server then renders would never load its fragment, and `serverIsland()`
 * throws instead (SSG prerender, SSR, ISR). A `globalThis` symbol, not module
 * state: an SSR bundle can hold two copies of the server-island module.
 */
if (typeof __ZERO_SERVER_ISLANDS__ !== 'undefined' && !__ZERO_SERVER_ISLANDS__) {
  ;(globalThis as Record<symbol, unknown>)[Symbol.for('pyreon.serverIslands.compiledOut')] = true
}

export function createApp(options: CreateAppOptions) {
  // zero's production build defines `globalThis.__PYREON_ROUTER_LOADERS__`
  // from its scan of src/routes, and `false` compiles the router's loader
  // engine out. A route defined OUTSIDE that scan (passed to startClient by
  // hand) is invisible to it, so check the real table and fail at startup
  // rather than render pages whose loader data is silently missing. With the
  // define set, this folds away entirely in builds that kept loaders.
  if (
    (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false &&
    options.routes.some(declaresLoader)
  ) {
    throw new Error(
      '[Pyreon] A route declares a loader, but this build compiled route loaders out: ' +
        "zero's scan of src/routes found none, and a route defined elsewhere is not visible to it. " +
        "Add `define: { 'globalThis.__PYREON_ROUTER_LOADERS__': 'true' }` to your Vite config.",
    )
  }
  const router = createRouter({
    routes: options.routes,
    mode: options.routerMode ?? 'history',
    ...(options.url ? { url: options.url } : {}),
    ...(options.base && options.base !== '/' ? { base: options.base } : {}),
    ...(options.links ? { links: options.links } : {}),
    ...(options.trailingSlash ? { trailingSlash: options.trailingSlash } : {}),
    onError: options.onError ?? reportNavigationError,
    ...(options.guardNotFound ? { guardNotFound: options.guardNotFound } : {}),
    // Loader results keyed on the query parameters each loader reads (#5089).
    // With loaders compiled out (`__PYREON_ROUTER_LOADERS__` false) this
    // folds away and the tracking is not bundled.
    ...((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false &&
    options.routes.some(hasClientLoader)
      ? { loaderKeys: queryReadKeys() }
      : {}),
    scrollBehavior: 'top',
  })

  // Detect the "double layout" footgun. fs-router emits `_layout.tsx` as a
  // parent route record (the canonical Pyreon way to register a layout via
  // file-system routing). If the user ALSO passes `options.layout` referring
  // to the same component, the layout mounts twice — once via App's wrapper
  // and once via the matched route chain. Result on hydration mismatch:
  // 3× `nav.sidebar` + 3× `main.content`.
  //
  // Defense: when `options.layout` references the same component as ANY
  // top-level route's `component`, drop the explicit option (the route-chain
  // path is canonical) and warn in dev. Anyone who genuinely wants two
  // layout wrappers can compose them inside a single component themselves.
  const hasLayoutInRoutes =
    options.layout !== undefined &&
    options.routes.some((r) => r.component === options.layout)
  if (hasLayoutInRoutes && process.env.NODE_ENV !== 'production') {
    // oxlint-disable-next-line no-console
    console.warn(
      '[Pyreon] `createApp({ layout })` was passed a component that is ALSO a parent route in the matched chain (likely an fs-router `_layout.tsx`). The explicit `layout` option is being ignored to prevent double-mount. Remove the `layout` argument from `createApp`/`startClient` — the fs-router-emitted route handles it.',
    )
  }
  // A `_layout.tsx` is part of the route chain.
  const layout = hasLayoutInRoutes ? undefined : options.layout

  // App is router-AGNOSTIC. The RouterProvider lives at the CALL SITE
  // (createHandler in production SSR, renderSsr in dev, renderPath in SSG)
  // because the router is per-request. Wrapping it inside App would close
  // over the build-time `router` (created above at module-init in
  // `entry-server.ts:createServer`'s one-shot `createApp` call); the
  // outer per-request RouterProvider from `createHandler` would then
  // be SHADOWED by App's inner one, and `useContext(RouterContext)`
  // inside `RouterView` / `useLoaderData()` would always read the
  // build-time router. Symptoms in production:
  //   - SSR HTML ships with empty loader sections (loaders write to
  //     the per-request router; readers see the build-time router)
  //   - Concurrent requests cross-contaminate via the shared build-time
  //     `_loaderData` Map (Map persists across the closure's lifetime)
  // Dev `renderSsr` (vite-plugin.ts) and SSG `renderPath` (ssg-plugin.ts)
  // mask the bug by calling `createApp` PER REQUEST — the build-time
  // router is fresh each time. Production `createServer` calls
  // `createApp` ONCE at module init, so the bug is production-only.
  // Fix: drop the inner RouterProvider; every caller supplies its own.
  // With `zero({ i18n })` the routes module registered the app-root provider
  // of the routed locale (it writes `<html lang dir>`); inside the head
  // provider, around the layout, so everything the app renders reads it.
  // `nativeCompat`: a component of ours, also in a compat app. The layout is the app's.
  const App = nativeCompat(function App() {
    const page = h(RouterView as ComponentFn<Props>, null)
    const shell = layout ? inUserScope(h(_appComponent(layout), null, page)) : h(DefaultLayout, null, page)
    const LocaleRoot = registeredLocaleRoot()

    // door: the locale provider of zero
    return h(HeadProvider, null, LocaleRoot ? h(LocaleRoot, null, shell) : shell)
  })

  return { App, router }
}

function DefaultLayout(props: Props) {
  return h(Fragment, null, ...(Array.isArray(props.children) ? props.children : [props.children]))
}

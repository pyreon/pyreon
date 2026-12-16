import type { ComponentFn } from '@pyreon/core'
import { h, isServer } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { hydrateLoaderData, RouterProvider } from '@pyreon/router'
import { _bridgeTransfer } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { type CreateAppOptions, createApp } from './app'
import { type IslandsOnlyOptions, isIslandsOnlyPage, startIslandsOnlyPage } from './client-marker'
import { islandsOnlyNavigation } from './islands-navigation'
import { isObjectLiteral } from './object-literal'

export type { IslandRootLoader, IslandsOnlyOptions, IslandsRegistry } from './client-marker'

// PWA client surface (also exported from the barrel) — client-safe, no Node imports.
export type {
  InstallPrompt,
  RegisterServiceWorkerOptions,
  ServiceWorkerUpdate,
} from './pwa-client'
export {
  registerServiceWorker,
  unregisterServiceWorkers,
  useInstallPrompt,
  useServiceWorkerUpdate,
} from './pwa-client'

// Vite-injected build-time constant. Defined in `vite-plugin.ts`'s
// `config()` hook from `zero({ base })`. Falls back to `'/'` for
// non-Vite builds (test environments, etc.) so the read is always
// safe. The fallback is documented intent — there's no Pyreon
// deployment outside Vite that consumes this.
declare const __ZERO_BASE__: string
// Build-time flag from `client-flags-plugin.ts`: `false` in an app that is SPA
// everywhere, which lets the bundler drop `hydrateRoot` and the hydration
// machinery behind it. Checked inline, never through a local alias — several
// bundlers do not fold a define through one.
declare const __ZERO_HYDRATE__: boolean | undefined
// Build-time flag from `client-flags-plugin.ts`: `false` when no route file
// exports `hydrate` (#4371), which compiles the islands-only page support out
// of an app that cannot have such a page. Checked inline, like the one above.
declare const __ZERO_ISLANDS_ONLY__: boolean | undefined

// ─── Client entry factory ───────────────────────────────────────────────────

export interface StartClientOptions extends IslandsOnlyOptions {
  /** Route definitions. */
  routes: RouteRecord[]
  /** Root layout component. */
  layout?: ComponentFn
  /** Trailing-slash policy for the client router (see `CreateAppOptions.trailingSlash`). */
  trailingSlash?: 'strip' | 'add' | 'ignore'
  /** Navigation error hook (see `CreateAppOptions.onError`). Default: every failure logged with `console.error`, in every environment. */
  onError?: CreateAppOptions['onError']
}

/**
 * An islands-only page (`export const hydrate = 'islands'`) is static HTML
 * plus its islands: hydrate those, start nothing else. The `__ZERO_ISLANDS_ONLY__`
 * check stays inline here (a define does not fold through an alias), so an
 * app whose routes never export `hydrate` compiles this to `return null`.
 */
function startIfIslandsOnly(options: StartClientOptions): (() => void) | null {
  if ((typeof __ZERO_ISLANDS_ONLY__ === 'undefined' || __ZERO_ISLANDS_ONLY__) && isIslandsOnlyPage()) {
    return startIslandsOnlyPage(options)
  }

  return null
}

/**
 * A client-side navigation to an islands-only route becomes a full page
 * load: that page is its server HTML plus islands, never a route this router
 * renders (its loader output is in the HTML, not shipped as data). Compiled
 * out like {@link startIfIslandsOnly}.
 */
function guardIslandsOnlyRoutes(router: { beforeEach: (g: ReturnType<typeof islandsOnlyNavigation>) => unknown }, base: string): void {
  if (typeof __ZERO_ISLANDS_ONLY__ === 'undefined' || __ZERO_ISLANDS_ONLY__) {
    router.beforeEach(islandsOnlyNavigation(base))
  }
}

/**
 * Start the client-side app — hydrates SSR content or mounts fresh for SPA.
 *
 * ## Loader data flow
 *
 * Direct navigation to a route with a `loader` function needs data to be
 * available on the VERY FIRST render. This is handled in two modes:
 *
 * - **SSR mode (zero's default)**: the server pre-runs loaders, renders the
 *   HTML with loader data already applied, and embeds a JSON blob in the
 *   HTML as `window.__PYREON_LOADER_DATA__`. On the client we read that
 *   blob and call `hydrateLoaderData(router, data)` BEFORE hydrating — so
 *   the hydration pass sees the same data the SSR render produced
 *   (avoids hydration mismatches and the flash of "not found" fallback).
 *
 * - **SPA cold start (no SSR content)**: no `__PYREON_LOADER_DATA__` was
 *   embedded, so we call `router.replace(currentPath)` after mount to
 *   trigger the loader pipeline for the initial route. The first render
 *   shows whatever the component displays while its `useLoaderData()`
 *   accessor reads `undefined` (typically a loading state or fallback); once
 *   loaders resolve, the accessor's readers update with the data. This matches
 *   standard SPA loading behavior.
 *
 * Without this wiring, direct URL navigation to a loader-backed route
 * (e.g. `/posts/3`) showed the "Post not found" fallback indefinitely
 * because the loader data stayed `undefined` forever. The router
 * only ran loaders on in-app navigation (push/replace), not on initial
 * mount.
 *
 * @example
 * import { routes } from "virtual:zero/routes"
 * import { startClient } from "@pyreon/zero/client"
 *
 * startClient({ routes })
 */
export function startClient(options: StartClientOptions) {
  // `startClient` is the browser entry point — only ever called from a
  // user's `client.ts` mounted in the browser. Explicit guard documents
  // that contract and gives a clearer error than `document is not defined`.
  if (isServer) {
    throw new Error('[Pyreon] startClient() can only be called in the browser.')
  }
  // An islands-only page (`export const hydrate = 'islands'`) is static HTML
  // plus its islands: hydrate those, start nothing else. The app code is still
  // downloaded here (`routes` is a static import of the entry); `startClientLazy`
  // is the entry that keeps it off such a page.
  const islandsOnly = startIfIslandsOnly(options)
  if (islandsOnly) return islandsOnly
  const container = document.getElementById('app')
  if (!container) throw new Error('[Pyreon] Missing #app container element')
  // A static host serves the same 404.html at every missing URL. Its SSR tree
  // belongs to _404, while the client may match a catch-all or a dynamic route.
  // Render that requested route afresh; adopting a different route's markup
  // can leave unclaimed server nodes beside the resolved client content.
  const isStaticFallback = document.querySelector('meta[name="pyreon-ssg-fallback"][content="404"]') !== null

  // Read the Vite-injected base so `createRouter({ base })` matches the
  // value Vite used to rewrite asset URLs. `typeof` guard covers the
  // edge case where the constant isn't defined (non-Vite test contexts);
  // missing the constant in a real Vite build is impossible because the
  // plugin's `config()` hook always declares it via `define`.
  const base =
    typeof __ZERO_BASE__ !== 'undefined' && __ZERO_BASE__ !== '/' ? __ZERO_BASE__ : undefined

  const { App, router } = createApp({
    routes: options.routes,
    routerMode: 'history',
    ...(options.layout ? { layout: options.layout } : {}),
    ...(base ? { base } : {}),
    trailingSlash: options.trailingSlash,
    ...(options.onError ? { onError: options.onError } : {}),
  })

  // A client-side navigation to an islands-only route becomes a full page
  // load: that page is its server HTML plus islands, never a route this
  // router renders (its loader output is in the HTML, not shipped as data).
  guardIslandsOnlyRoutes(router, base ?? '')

  // ── Loader data hydration (SSR path) ───────────────────────────────────────
  // If the server embedded loader data, hydrate it BEFORE mounting so the
  // initial render sees the same data the SSR pass produced. This avoids
  // hydration mismatches and eliminates the flash-of-fallback.
  // Only an object literal is server data: on a page whose inline script was not
  // written, markup with `id="__PYREON_LOADER_DATA__"` makes the global an
  // element (named access on Window). Taking that for server data skipped the
  // initial loaders, and the page rendered without its data.
  const ssrLoaderData = (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
  const hasSSRLoaderData = !isStaticFallback && isObjectLiteral(ssrLoaderData)
  if (hasSSRLoaderData) {
    // `router` is the public Router<> type; hydrateLoaderData uses the
    // internal RouterInstance shape. The cast is safe because they're
    // the same object at runtime — just narrower/wider type views.
    hydrateLoaderData(router as never, ssrLoaderData)
  }

  // ── Store-state hydration (SSR path) ───────────────────────────────────────
  // Seed @pyreon/store stores from the server snapshot BEFORE mounting so the
  // initial render (and any island sharing a store) reads server values, not
  // defaults. Decoupled bridge — `__PYREON_HYDRATE_STORES__` is set by
  // @pyreon/store on import; undefined when the app uses no stores. This is
  // what makes cross-island shared state hydrate ONCE. `typeof` and a plain
  // record, not truthiness: without @pyreon/store, markup with that `id` makes
  // the bridge an element, and the same goes for the state.
  const hydrateStores = (globalThis as { __PYREON_HYDRATE_STORES__?: unknown }).__PYREON_HYDRATE_STORES__
  if (typeof hydrateStores === 'function') {
    const ssrStoreState = (window as unknown as Record<string, unknown>).__PYREON_STORE_STATE__
    if (isObjectLiteral(ssrStoreState)) hydrateStores(ssrStoreState)
  }
  // The page's transfer scripts: queued now, and each one a stream writes
  // later, go to the store bridge once @pyreon/store has loaded. Compiled out
  // of an app that is SPA everywhere (`__ZERO_HYDRATE__` false): no server
  // renders its pages, so no script carries state.
  if (typeof __ZERO_HYDRATE__ === 'undefined' || __ZERO_HYDRATE__) _bridgeTransfer('store', '__PYREON_HYDRATE_STORES__')

  // PR-S1: App is router-AGNOSTIC; supply the RouterProvider at this call
  // site (mirrors server createHandler / dev renderSsr / SSG renderPath).
  // See app.ts:createApp for the full rationale.
  const vnode = h(RouterProvider, { router }, h(App, null))

  // ── Mount vs hydrate ───────────────────────────────────────────────────────
  // Ignore comment nodes (Vite injects <!--app-html-->) — only real DOM
  // elements or text nodes count as SSR content worth hydrating.
  const hasSSRContent = !isStaticFallback && Array.from(container.childNodes).some(
    (n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent!.trim().length > 0),
  )

  // The base-stripped pathname + search the router considers current. Shared by
  // the route pre-resolution below AND the SPA cold-start loader run.
  //
  // PATH + query string + hash — `router.currentRoute().path` is JUST the
  // pathname (search/hash stripped by `resolveRoute`). Passing only the
  // pathname makes `router.replace` write the bare URL via
  // `history.replaceState`, silently dropping query params present on the
  // initial-load URL. Any `useUrlState` / `useTypedSearchParams` consumer
  // reading `window.location.search` later sees an empty string and falls back
  // to defaults — direct-link sharing of `/search?q=react` was structurally
  // broken on cold-start (W13 from #942 follow-up audit).
  //
  // We use the router's internal `_currentPath` signal because it already holds
  // the BASE-STRIPPED pathname + search assembled by `getInitialLocation()`.
  // Reading `window.location.pathname` directly would include the base prefix
  // (e.g. `/blog/` for a subpath deploy), which `router.replace` then
  // re-prepends inside `syncBrowserUrl` — producing a double-prefix URL like
  // `/blog//blog/about`. Using `_currentPath` keeps base handling centralised
  // in the router.
  const internalCurrentPath = (router as unknown as { _currentPath?: () => string })._currentPath
  const currentPath =
    typeof internalCurrentPath === 'function' ? internalCurrentPath() : router.currentRoute().path

  // ── Loader run (SPA cold-start path) ───────────────────────────────────────
  // If we had no SSR loader data AND no SSR content, this is a true SPA cold
  // start. Trigger the router's loader pipeline for the current route via
  // `replace()` with the same path — doesn't change the URL, just kicks off the
  // loader batch. Guards, middleware, and redirects run too, which matches what
  // any other route navigation would do.
  //
  // If we DID have SSR content but NO loader data — that's an unusual case (SSR
  // disabled for this route but loader defined). Run loaders anyway so the
  // client catches up.
  //
  // Runs immediately AFTER the mount/hydrate, exactly as before — it is invoked
  // from `hydrateOrMount` so that ordering survives the pre-resolution await.
  //
  // The router treats this replay as the FIRST navigation of the document: on
  // an SPA cold start it supersedes the router's own initial pipeline, and a
  // failure before anything is on screen gets the initial navigation's
  // handling (error state, one report, a stale chunk reloads once). After the
  // initial navigation already failed (the hydration path ran it through
  // `preloadComponents`), the router cancels the replay without a second
  // attempt.
  const runInitialLoadersIfNeeded = (): void => {
    if (hasSSRLoaderData) return
    router.replace(currentPath).catch((err: unknown) => {
      // Loader failures are already reported via the route's error handling
      // pipeline. We swallow the promise rejection here to prevent unhandled
      // rejection warnings — the route's `errorComponent` (if any) already
      // handled the display.
      // @ts-ignore — `import.meta.env.DEV` is provided by Vite/Rolldown at build time
      if (import.meta.env?.DEV === true) {
        // oxlint-disable-next-line no-console
        console.warn('[Pyreon] Initial loader run failed for route:', currentPath, err)
      }
    })
  }

  let disposed = false
  let innerCleanup: (() => void) | null = null

  const hydrateOrMount = (): void => {
    // `startClient`'s returned cleanup may be called before pre-resolution
    // settles; do not mount into a container the caller has abandoned.
    if (disposed) return
    if (isStaticFallback) container.replaceChildren()
    if (hasSSRContent && typeof __ZERO_HYDRATE__ !== 'undefined' && !__ZERO_HYDRATE__) {
      // Built SPA-everywhere, yet the page carries markup (a stale shell, a
      // proxy's error page): mounting beside it would duplicate the app.
      container.replaceChildren()
    }
    innerCleanup =
      hasSSRContent && (typeof __ZERO_HYDRATE__ === 'undefined' || __ZERO_HYDRATE__)
        ? hydrateRoot(container, vnode)
        : mount(vnode, container)
    runInitialLoadersIfNeeded()

    // ── Hydration barrier ────────────────────────────────────────────────────
    // Announce that the client has taken ownership of `container`, so a caller
    // can wait for INTERACTIVITY rather than for pixels.
    //
    // This lives INSIDE `hydrateOrMount`, not at the old call site, and that
    // placement is the whole point of it here. Before the pre-resolution above,
    // hydration ran synchronously and the lazy route's first render DELETED the
    // server range — the page blanked and refilled when the chunk landed.
    // Nothing clickable existed in between, so anything a caller could reach was
    // necessarily already hydrated. That was an accidental barrier, and this
    // change removes it by keeping the server DOM.
    //
    // So between `startClient()` returning and this line, the page is now
    // fully rendered, visible, and DEAD: a click lands on a control with no
    // handler and is swallowed. Measured at ~48ms locally, unbounded on a cold
    // transform or slow network. Set AFTER mount/hydrate returns, so presence
    // means handlers are attached rather than that markup arrived.
    if (container instanceof HTMLElement) container.dataset.pyreonHydrated = ''
  }

  if (hasSSRContent) {
    // ── Route pre-resolution (hydration path only) ───────────────────────────
    // fs-router emits every route as `lazy()`, so at this point NONE of the
    // matched components are in the router's cache. `RouterView` renders its
    // route through a REACTIVE CHILD, so that child's first render would be the
    // lazy fallback — `null` for a route without a `loadingComponent`. Hydration
    // compares that against the server's fully-rendered subtree, finds nothing
    // to adopt, and rebuilds the whole page. Measured on the docs production
    // build before this: 10 of 11,514 `<body>` nodes retained (0.1%).
    //
    // Resolving the matched chain FIRST makes the initial render the REAL
    // component, so hydration adopts the server's nodes — which is the entire
    // point of hydrating: node identity (focus, typed input, scroll position,
    // listeners attached by non-Pyreon code) survives, and the client skips DOM
    // construction the server already paid for.
    //
    // Components only (`preloadComponents` never runs loaders): loader data
    // was already seeded from `__PYREON_LOADER_DATA__` above.
    //
    // Cost: the route chunks are emitted with `<link rel="modulepreload">` by
    // the SSG/SSR build, so this normally resolves from cache. While it does,
    // the server's DOM stays visible and untouched — strictly better than the
    // previous behaviour, which blanked the route immediately on hydrate and
    // refilled it only once the chunk landed.
    //
    // A rejection must NOT leave the app dead: fall through and hydrate anyway,
    // which reproduces exactly the pre-change behaviour for that route.
    //
    // An ABSENT `preloadComponents` is the stronger version of that same case and was
    // unhandled: calling it would throw synchronously out of `startClient`, so
    // the app never mounts at all — strictly worse than the rejection this
    // block already defends against. Guarded the way `_currentPath` is guarded
    // a few lines above, for the same reason: the router is reached through a
    // structural type here, so its shape is an assumption rather than a
    // guarantee.
    const preloadComponents = (router as unknown as { preloadComponents?: typeof router.preloadComponents })
      .preloadComponents
    if (typeof preloadComponents !== 'function') {
      hydrateOrMount()
    } else {
      preloadComponents
        .call(router, currentPath)
        .then(hydrateOrMount, (err) => {
          // @ts-ignore — `import.meta.env.DEV` is provided by Vite/Rolldown at build time
          if (import.meta.env?.DEV === true) {
            // oxlint-disable-next-line no-console
            console.warn(
              '[Pyreon] Route pre-resolution failed; hydrating anyway:',
              currentPath,
              err,
            )
          }
          hydrateOrMount()
        })
    }
  } else {
    hydrateOrMount()
  }

  const cleanup = (): void => {
    disposed = true
    innerCleanup?.()
  }

  return cleanup
}

import type { ClassValue, ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { isStaleChunk, loadWithRetry } from './stale-chunk'
import {
  createRef,
  cx,
  h,
  mergeProps,
  nativeCompat,
  onMount,
  onUnmount,
  provide,
  splitProps,
  useContext,
} from '@pyreon/core'
import { lazy as lazyComponent } from '@pyreon/core'
import { createErrorBoundary } from '@pyreon/core/internal'
import { computed, isClient, signal } from '@pyreon/reactivity'
import { announceRouteChange } from './announcer'
import { createLoaderDataCell, LoaderDataContext, type LoaderDataCell, prefetchChain } from './loader'
import { _setDefaultChromeLayout, sameParams } from './match'
import { getActiveRouter, isLazy, RouterContext, RouterTabContext, setActiveRouter } from './router'
import type {
  LazyComponent,
  NavigateOptions,
  ResolvedRoute,
  RouteComponent,
  RouteRecord,
  Router,
  RouterInstance,
} from './types'
import { type CheckHref, classifyHref, toRouterPath } from './typed-routes'

// Track prefetched paths per router to avoid duplicate fetches
const _prefetched = new WeakMap<RouterInstance, Set<string>>()

// ─── RouterProvider ───────────────────────────────────────────────────────────

export interface RouterProviderProps extends Props {
  router: Router
  children?: VNodeChild
}

const RouterProvider: ComponentFn<RouterProviderProps> = (props) => {
  const router = props.router as RouterInstance
  // Push router into the context stack — isolated per request in SSR via ALS,
  // isolated per component tree in CSR.
  provide(RouterContext, router)
  onUnmount(() => {
    // Clean up event listeners, caches, abort in-flight navigations.
    // Safe to call multiple times (destroy is idempotent).
    router.destroy()
    setActiveRouter(null)
  })
  // Also set the module fallback so programmatic useRouter() outside a component
  // tree (e.g. navigation guards in event handlers) still works in CSR.
  setActiveRouter(router)

  return props.children ?? null
}

// ─── RouterView ───────────────────────────────────────────────────────────────

export interface RouterViewProps extends Props {
  /** Explicitly pass a router (optional — uses the active router by default) */
  router?: Router
  /**
   * Announce route changes to screen readers via a visually-hidden
   * `aria-live` region (the new page's `document.title`, falling back to the
   * pathname). Default `true`. Only the ROOT `<RouterView>` announces — nested
   * (layout) views ignore this. Set `false` to opt out (e.g. if you run your
   * own route announcer).
   */
  announceRouteChanges?: boolean
}

/**
 * Renders the matched route component at this nesting level.
 *
 * Nested layouts work by placing a second `<RouterView />` inside the layout
 * component — it automatically renders the next level of the matched route.
 *
 * How depth tracking works:
 * Pyreon components run once in depth-first tree order. Each `RouterView`
 * captures `router._viewDepth` at setup time and immediately increments it,
 * so sibling and child views get the correct index. `onUnmount` decrements
 * the counter so dynamic route swaps work correctly.
 *
 * @example
 * // Route config:
 * { path: "/admin", component: AdminLayout, children: [
 *   { path: "users", component: AdminUsers },
 * ]}
 *
 * // AdminLayout renders a nested RouterView:
 * function AdminLayout() {
 *   return <div><Sidebar /><RouterView /></div>
 * }
 */
interface DepthEntry {
  rec: RouteRecord | null
  comp: ComponentFn | null
  /**
   * True when lazy resolution exhausted retries and the chunk is in
   * `_erroredChunks`. Tracked structurally so the entry re-emits when
   * the error state flips on — otherwise `equals` would block the
   * { rec, comp: null } → { rec, comp: null, errored: true } transition
   * (`comp` and `rec` are unchanged) and the error component would
   * never render.
   */
  errored: boolean
  /**
   * The ResolvedRoute this entry was emitted for. `equals` compares its
   * PARAMS at the leaf, so `/user/42 → /user/99` re-renders the User
   * component with new params, while a query- or hash-only navigation
   * (same records, same params) keeps the page mounted and only updates
   * the live `query` prop (#4814). Navigate-flow noise (`_loadingSignal`
   * ticks, lazy resolution writes) never re-emits.
   */
  route: ResolvedRoute
  /**
   * This depth's record's OWN loader data (only when the record carries a
   * loader; `undefined` otherwise). Compared in `equals` for non-leaf depths
   * so a parameterised parent LAYOUT with its own loader re-emits — and thus
   * re-mounts, re-reading `useLoaderData()` in its body — when its data
   * changes across a child navigation (`/users/42/… → /users/99/…`). A
   * loader-LESS layout (the common chrome/sidebar case) keeps `loaderData`
   * `undefined` on both sides → still mounts once (preserves the layout-
   * persistence win). Read inside the computed so it tracks the `currentRoute`
   * / `_loadingSignal` deps already subscribed above.
   */
  loaderData: unknown
  /**
   * This depth's loader cache key (`loaderKey`, else path + params);
   * `undefined` for a loader-less record. A different key is a different
   * resource, so the depth remounts. Data that changes under the SAME key is
   * delivered in place (#4814).
   */
  loaderKey: string | undefined
}

/**
 * What is on screen at one depth. `equals` consults it: a route error boundary
 * showing its fallback must be remounted to recover, and an error page that
 * stood in for missing loader data cannot turn into the page in place.
 */
interface ViewState {
  cell: LoaderDataCell
  /** The route's error boundary is showing its `errorComponent`. */
  boundaryErrored: boolean
  /** The route rendered its `errorComponent` while the loader data was missing. */
  needsRemountForData: boolean
}

function createViewState(
  router: RouterInstance,
  routeOf: () => ResolvedRoute,
  rec: RouteRecord,
  depth: number,
  rendered: ResolvedRoute,
): ViewState {
  // Gated like `liveRouteProps`: while another record holds this depth, or (at
  // the leaf) another page's params, this subtree is on its way out and keeps
  // the data it was showing — it never sees the next page's data.
  const isLeaf = depth >= rendered.matched.length - 1
  let last = router._loaderData.get(rec)
  const cell = createLoaderDataCell(() => {
    // Wakes on the navigation that writes the data (the route changes) and on
    // a revalidation / SWR refresh (`_loadingSignal` ticks).
    router._loadingSignal()
    const r = routeOf()
    if (r.matched[depth] === rec && (!isLeaf || sameParams(r.params, rendered.params))) {
      // The stored value must have been loaded for the route on screen: a
      // navigation writes the next page's data BEFORE the route switches (a
      // View Transition defers the switch), and a tick in that window must
      // not hand it to this page.
      const loadedFor = router._loaderDataKeys.get(rec)
      if (loadedFor === undefined || loadedFor === router._loaderKeyOf(rec, r)) {
        last = router._loaderData.get(rec)
      }
    }

    return last
  })

  return { cell, boundaryErrored: false, needsRemountForData: false }
}

/**
 * The remount rule (#4814): a depth keeps its subtree while its record,
 * component, chunk-error state, (at the leaf) params and loader key are
 * unchanged. Only the query or the hash moving never remounts, and loader data
 * that changes under the same key arrives in place (`useLoaderData()` is an
 * accessor). Two exceptions remount: a route error boundary showing its
 * fallback (so it recovers), and an error page that stood in for missing data.
 */
function sameDepth(a: DepthEntry, b: DepthEntry, depth: number, shown: ViewState | null): boolean {
  if (a.rec !== b.rec || a.comp !== b.comp || a.errored !== b.errored) return false
  if (shown?.boundaryErrored && a.route !== b.route) return false
  // A parent layout persists across child navigations and reads the leaf's
  // params reactively (`useParams()`); the LEAF is the page, keyed on params.
  const isLeaf = depth >= b.route.matched.length - 1
  if (isLeaf && !sameParams(a.route.params, b.route.params)) return false
  if (a.loaderKey !== b.loaderKey) return false
  // The error page that stood in for missing data cannot become the page in
  // place: remount once the data the shown subtree lacked has arrived.
  return !(shown?.needsRemountForData && b.loaderData !== undefined)
}

const RouterView: ComponentFn<RouterViewProps> = (props) => {
  const router = ((props.router as RouterInstance | undefined) ??
    useContext(RouterContext)) as RouterInstance | null
  if (!router) return null

  // Inside a tab of a tab-bar router (`createRouter({ tabs: routerTabs([...]) })`), this view
  // shows ITS tab's top entry — not the URL's — so a hidden tab keeps its own
  // page mounted. Depth comes from the tab scope (each tab starts at 0) rather
  // than the shared counter, which numbers sibling views in mount order and so
  // cannot describe N parallel stacks.
  const tabScope = useContext(RouterTabContext)
  const tab = tabScope !== null && router.activeTab() !== undefined ? tabScope.tab : null
  let depth: number
  if (tab !== null) {
    depth = tabScope!.depth
    provide(RouterTabContext, { tab, depth: depth + 1 })
  } else {
    // Claim this view's depth at setup time (depth-first component init order)
    depth = router._viewDepth
    router._viewDepth++

    onUnmount(() => {
      router._viewDepth--
    })
  }
  const routeOf = (): ResolvedRoute =>
    tab !== null ? router._tabRoute(tab) : router.currentRoute()

  // Arm the initial navigation's guard pipeline BEFORE the first render reads
  // the route, so a guarded deep link renders nothing until its guards approve
  // it (idempotent — a host that already awaited `preload`/`isReady` finds it
  // settled and the first render is unchanged).
  void router._startInitialNavigation?.()

  // Root-only, client-only route announcer (a11y — WAI-ARIA / Next.js-style):
  // tell screen-reader users the page changed on each navigation. Registered
  // in `onMount`, so the INITIAL page load is NOT announced (the SR already
  // reads the freshly-loaded page) — only genuine path changes from here on
  // fire. `afterEach` returns its own unsubscribe, which `onMount` treats as
  // the cleanup. Opt out via `<RouterView announceRouteChanges={false}>`.
  if (depth === 0 && isClient && props.announceRouteChanges !== false) {
    onMount(() => {
      let prevPath = router.currentRoute().path
      return router.afterEach((to) => {
        // Each tab has its own root view; only the active tab's announces.
        if (tab !== null && router.activeTab() !== tab) return
        if (to.path === prevPath) return // same-path (query/hash) — not a page change
        prevPath = to.path
        announceRouteChange(to.path)
      })
    })
  }

  // ── Structure / data decoupling ───────────────────────────────────────────
  //
  // `mountReactive` rebuilds the whole subtree on every accessor re-emission, so
  // reading `_loadingSignal` + the full `currentRoute` snapshot here made ANY
  // unrelated route signal (loader writes, lazy resolution, nav counters, params
  // that don't change the matched record) tear down the layout, then the page,
  // then everything below — ~9 cascading layout remounts for one cold-start
  // `router.replace()`, confirmed by instance counters.
  //
  // So STRUCTURE (which RouteRecord + component mounts at this depth) is
  // decoupled from DATA (params / query / loader data). Structure re-emits only
  // on reference change; data reaches the component through reactive props + the
  // `LoaderDataProvider` context, which subscribe per-component — a param change
  // re-renders just the page leaf, not the layout chain.
  //
  // Structure MUST be a SINGLE computed, not two layered ones: the child
  // accessor would subscribe to both, and their notify order is unspecified, so
  // it could read the new record paired with the OLD component (observed:
  // rec=/button with comp=HomePage, leaving the previous page rendered).
  // One computed forces atomic emission of the pair.

  // What is on screen at this depth, written by `child()` each time it renders
  // a subtree and read by `equals` to decide whether a change needs a remount.
  let shown: ViewState | null = null
  // The data cell is a computed subscribed to the route: release it with the view.
  onUnmount(() => {
    shown?.cell.read.dispose()
  })

  const depthEntry = computed<DepthEntry>(
    () => {
      const route = routeOf()
      // Initial navigation pending or not approved: render nothing.
      const rec = router._initialGate?.() ? null : (route.matched[depth] ?? null)
      if (!rec) {
        return { rec: null, comp: null, errored: false, route, loaderData: undefined, loaderKey: undefined }
      }
      // A revalidation / SWR refresh writes loader data outside a navigation
      // and ticks `_loadingSignal` (+1 then -1, balanced) to wake readers.
      router._loadingSignal()
      // The component cache changed (a lazy chunk resolved or failed for
      // good, an HMR swap): re-emit with `comp` set. Never the loading
      // counter, which counts navigations in flight (#5109).
      router._viewTick()
      // This depth's OWN loader data (undefined for a loader-less layout).
      // `_loaderData` is written by `runBlockingLoaders` BEFORE `commitNavigation`
      // flips `currentRoute`, and bumps `_loadingSignal` on async settle — both
      // subscribed above — so this read reflects the latest data and `equals`
      // re-emits a loader-bearing parent layout when its data changes.
      const hasLoader = Boolean(rec.loader || rec.serverLoader || rec.hasServerLoader)
      const loaderData = hasLoader ? router._loaderData.get(rec) : undefined
      // The MOUNT key, not the cache key: the search is not part of it, so a
      // query-only navigation keeps the page and its data arrives in place.
      const loaderKey = hasLoader ? router._loaderMountKeyOf(rec, route) : undefined
      const base = { rec, route, loaderData, loaderKey }
      if (router._erroredChunks.has(rec)) return { ...base, comp: null, errored: true }
      const cached = router._componentCache.get(rec)
      if (cached) return { ...base, comp: cached, errored: false }
      const raw = rec.component
      if (!isLazy(raw)) {
        cacheSet(router, rec, raw)
        return { ...base, comp: raw, errored: false }
      }
      // Lazy and not yet cached — `child()` below renders the lazy
      // fallback and triggers the load; once the load completes,
      // `_viewTick` ticks and this computed re-emits with `comp` set.
      return { ...base, comp: null, errored: false }
    },
    {
      // Re-emit (→ re-mount the subtree at this depth) only by the rule in
      // `sameDepth`: record / resolved component / chunk-error state, the
      // leaf's params, and this depth's loader key. The `route` object is
      // fresh on EVERY navigation, so comparing it would re-mount the whole
      // matched chain — parent layouts included — on every page change, and
      // the leaf on every query edit (#4814). A parent layout persists across
      // child navigations and reads params via `useParams()` / `useRoute()`.
      // A parameterised layout with its OWN loader (`/users/:id`) re-mounts
      // when its loader key changes (`/users/42/… → /users/99/…`); data that
      // changes under the same key reaches every depth in place, because
      // `useLoaderData()` is an accessor over this depth's data cell.
      equals: (a, b) => sameDepth(a, b, depth, shown),
    },
  )

  const child = (): VNodeChild => {
    const { rec, comp, route } = depthEntry()
    shown?.cell.read.dispose()
    shown = null
    if (!rec) {
      // The initial navigation failed: a VISIBLE error state, never a blank
      // route and never the route's content (its guards did not approve it).
      const failed = depth === 0 ? router._initialError?.() : null
      // `route` hides the chain while the gate is set (#5108); the failure
      // view is the route's own error component, so resolve the path itself.
      return failed ? renderInitialFailure(router._resolve(router._currentPath.peek()), failed.error) : null
    }

    if (comp) {
      const state = createViewState(router, routeOf, rec, depth, route)
      shown = state
      return renderWithLoader(router, rec, comp, liveRouteProps(routeOf, rec, depth, route), state)
    }

    // Component not yet cached — kick off the lazy load. `renderLazyRoute`
    // fills `_componentCache` and ticks `_viewTick` on completion, which
    // re-emits `depthEntry` and re-runs this accessor with `comp` set.
    return renderLazyRoute(router, rec, rec.component as LazyComponent)
  }

  // The double cast IS load-bearing here: `child` is `VNodeChild | null` and
  // no `h()` overload accepts that union in rest position, so removing it is a
  // TS2769. The `as-unknown-as-vnodechild` detector's premise ("JSX.Element is
  // already assignable") holds for a JSX.Element, not for this nullable union.
  // pyreon-lint-ignore pyreon-patterns/as-unknown-as-vnodechild
  return h('div', { 'data-pyreon-router-view': true }, child as unknown as VNodeChild)
}

// ─── RouterLink ───────────────────────────────────────────────────────────────

export interface RouterLinkProps<T extends string = string> extends Props {
  /**
   * The destination. Typo-checked against the app's registered routes when
   * typed routes are enabled (else any `string`); external URLs (`https://…`,
   * `mailto:`, `#hash`, …) and dynamic `string` variables are always accepted.
   * See `CheckHref` / `RegisteredRoutes`.
   */
  to: CheckHref<T>
  /** If true, uses router.replace() instead of router.push() */
  replace?: boolean
  /**
   * Run the router's scroll handling after this navigation (default: `true`,
   * except for an in-place replace — see `NavigateOptions.scroll`).
   */
  scroll?: boolean
  /** Commit this navigation inside a View Transition (see `NavigateOptions.viewTransition`). */
  viewTransition?: boolean
  /** CSS class applied when this link is active (default: "router-link-active") */
  activeClass?: string
  /** CSS class for exact-match active state (default: "router-link-exact-active") */
  exactActiveClass?: string
  /** If true, only applies activeClass on exact match */
  exact?: boolean
  /**
   * Prefetch strategy for loader data:
   *   - "intent" (default) — prefetch on hover AND focus (covers mouse + keyboard)
   *   - "hover" — prefetch on hover only
   *   - "viewport" — prefetch when the link scrolls into the viewport
   *   - "none" — no prefetching
   */
  prefetch?: 'intent' | 'hover' | 'viewport' | 'none'
  /**
   * Override the auto internal/external classification of `to`:
   *   - `true`  — force external (full browser navigation, new-tab eligible).
   *   - `false` — force internal (client-side routing), e.g. for a same-origin
   *     absolute URL you want handled by the router.
   *   - omitted — auto-detect (URLs with a scheme / protocol-relative /
   *     cross-origin → external; registered/relative paths → internal).
   */
  external?: boolean
  /** Override the anchor `target` (auto: `_blank` for external new-tab links). */
  target?: string
  /** Override the anchor `rel` (auto: `noopener noreferrer` for `_blank`). */
  rel?: string
  children?: VNodeChild | null
}

// Dev-only once-per-`to` dedupe for the no-provider warning below. A missing
// provider typically breaks EVERY link on the page — one warning per distinct
// destination is signal, N-per-row-list is noise.
const _warnedNoRouterLinks = new Set<string>()

/**
 * Runtime implementation. Typed against the WIDENED props (`RouterLinkProps` =
 * `RouterLinkProps<string>`, so `to` is `string`); the exported `RouterLink`
 * carries the generic `<const T>` signature for compile-time `to` validation.
 */
/** The link's `scroll` / `viewTransition` props as `NavigateOptions` (only those it sets). */
function linkNavigateOptions(props: RouterLinkProps): NavigateOptions {
  const options: NavigateOptions = {}
  if (props.scroll !== undefined) options.scroll = props.scroll
  if (props.viewTransition !== undefined) options.viewTransition = props.viewTransition

  return options
}

const RouterLinkImpl: ComponentFn<RouterLinkProps> = (props) => {
  // Resolve the router the SAME way every router hook does (router.ts:
  // `useContext(RouterContext) ?? _activeRouter`) — context first (per-request
  // in SSR, per-tree in CSR), falling back to the module-level active router.
  // Pre-fix this read the context BARE, so a link outside a <RouterProvider>
  // subtree ignored a router that `setActiveRouter()` had made visible to
  // every hook, and rendered a hash-fallback href.
  const router = getActiveRouter()
  const prefetchMode = props.prefetch ?? 'intent'
  const inst = router as RouterInstance | null

  // Dev-only (client-only) warning: with NO router resolvable the link
  // degrades to a plain anchor (full page load on click) — almost always a
  // missing provider, so make it visible. Client-only on purpose: SSR/SSG
  // resolves context via the request stack and prerender pipelines
  // legitimately render link-bearing trees the CSR provider re-establishes.
  if (process.env.NODE_ENV !== 'production' && isClient && !router) {
    const to = String(props.to)
    if (!_warnedNoRouterLinks.has(to)) {
      _warnedNoRouterLinks.add(to)
      console.warn(
        `[Pyreon] <RouterLink to="${to}"> rendered without a RouterProvider — falling back to a plain anchor (full page load on click). Wrap the tree in <RouterProvider router={…}>.`,
      )
    }
  }

  // Resolve the effective navigation kind, honouring the per-link `external`
  // override (true → external, false → internal) over the auto-classification.
  // Recomputed on read so it tracks a reactive `to`. `internal` uses the client
  // router; every other kind (external / hash / protocol) is left to the browser.
  const isInternal = (): boolean => {
    if (props.external === true) return false
    if (props.external === false) return true
    return classifyHref(props.to, inst?._linkConfig) === 'internal'
  }
  const isExternalNewTabEligible = (): boolean => {
    if (props.external === false) return false
    if (props.external === true) return true
    return classifyHref(props.to, inst?._linkConfig) === 'external'
  }

  const handleClick = (e: MouseEvent) => {
    // Modifier / non-primary clicks (ctrl/meta/shift/middle) always fall through
    // to the browser's native open-in-new-tab behaviour.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (!isInternal()) return // external / hash / mailto → let the browser navigate
    // No router resolvable — bail BEFORE preventDefault so the link degrades
    // to a NATIVE anchor (full-load navigation to the plain-path href below).
    // Pre-fix preventDefault ran first, swallowing the click → dead link.
    if (!router) return
    e.preventDefault()
    const path = toRouterPath(props.to)
    const nav = props.replace ? router.replace(path, linkNavigateOptions(props)) : router.push(path, linkNavigateOptions(props))
    // A navigation that fails (its data request answered 5xx, the network is
    // down) rejects: report it, never leave an unhandled rejection (#5130).
    nav.catch((err: unknown) => inst!._reportFailure(err, path))
  }

  const triggerPrefetch = () => {
    if (!router || !isInternal()) return // never prefetch external destinations
    prefetchRoute(router as RouterInstance, toRouterPath(props.to))
  }

  const handleMouseEnter = () => {
    if (prefetchMode === 'hover' || prefetchMode === 'intent') triggerPrefetch()
  }

  const handleFocus = () => {
    if (prefetchMode === 'intent') triggerPrefetch()
  }

  // `href` MUST be an accessor, not a string captured at setup. `props.to`
  // is a getter when the parent passes a reactive expression (the JSX
  // compiler wraps `<RouterLink to={someExpr}>` as `_rp(() => someExpr)`).
  // Capturing into a string at setup time freezes the URL — passing the
  // accessor lets `applyProp` wrap it in `renderEffect` so href tracks the
  // underlying signal. External/hash/protocol hrefs are emitted verbatim; only
  // internal paths get the mode-specific base/hash prefix.
  const href = (): string => {
    if (!isInternal()) return props.to
    const path = toRouterPath(props.to)
    // No router — emit the PLAIN path (native-anchor semantics, pairing with
    // the no-preventDefault click bail above). Pre-fix this fell back to
    // `#${path}`, which is wrong for history-mode apps (the dominant mode)
    // and a dead destination without a router to interpret the hash.
    if (!inst) return path
    // Memory mode has no real URL: the href is the plain route path (`_base`
    // is '' there), which keeps the anchor accessible; the click navigates the
    // memory router, and "open in new tab" opens that path on the host origin.
    return inst.mode === 'hash' ? `#${path}` : `${inst._base}${path}`
  }

  // Auto target/rel for external links (overridable per-link). `_blank` gets a
  // secure `rel` by default (noopener stops window.opener hijacking).
  const linkTarget = (): string | undefined => {
    if (props.target !== undefined) return props.target
    if (isExternalNewTabEligible() && (inst?._linkConfig?.externalNewTab ?? true)) return '_blank'
    return undefined
  }
  const linkRel = (): string | undefined => {
    if (props.rel !== undefined) return props.rel
    if (linkTarget() === '_blank') return inst?._linkConfig?.externalRel ?? 'noopener noreferrer'
    return undefined
  }

  const isExactMatch = (): boolean => {
    if (!router) return false
    if (!isInternal()) return false
    const target = toRouterPath(props.to)
    if (typeof target !== 'string') return false

    return router.currentRoute().path === target
  }

  const activeClass = (): string => {
    if (!router || !isInternal()) return ''
    const current = router.currentRoute().path
    const target = toRouterPath(props.to)
    if (typeof target !== 'string') return ''
    const isExact = current === target
    const isActive = isExact || (!props.exact && isSegmentPrefix(current, target))

    const classes: string[] = []
    if (isActive) classes.push(props.activeClass ?? 'router-link-active')
    if (isExact) classes.push(props.exactActiveClass ?? 'router-link-exact-active')

    return classes.join(' ').trim()
  }

  const ariaCurrent = (): string | undefined => isExactMatch() ? 'page' : undefined

  // Viewport prefetching — observe link visibility with IntersectionObserver.
  //
  // Two refinements over the naive "fire prefetch the instant the link
  // intersects" shape:
  //
  //   1. `rootMargin: '200px'` — start the prefetch BEFORE the link is
  //      fully on screen. By the time the user scrolls to it and clicks,
  //      the loader data is typically already resolved. Matches the
  //      margin instant.page / Astro use; 0px (the previous default)
  //      only started the fetch once the link was already visible,
  //      leaving a window where a fast scroll-then-click still waited.
  //   2. Schedule the prefetch via `requestIdleCallback` so it never
  //      contends with active scrolling / paint. Prefetch is best-effort
  //      background work — running it in an idle slice keeps the main
  //      thread free for the scroll the user is actively performing.
  //      Falls back to a 1ms `setTimeout` where rIC is unavailable
  //      (Safari < 16.4, jsdom) so the behaviour degrades, not breaks.
  const ref = createRef<Element>()
  if (prefetchMode === 'viewport' && router && typeof IntersectionObserver !== 'undefined') {
    const ric = (
      globalThis as { requestIdleCallback?: (cb: () => void) => number }
    ).requestIdleCallback
    const scheduleIdle = (fn: () => void): void => {
      if (typeof ric === 'function') ric(fn)
      else setTimeout(fn, 1)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            // Disconnect synchronously so a re-intersection (scroll
            // jitter) before the idle callback runs can't double-schedule.
            observer.disconnect()
            if (isInternal()) scheduleIdle(() => prefetchRoute(router as RouterInstance, toRouterPath(props.to)))
            break
          }
        }
      },
      { rootMargin: '200px' },
    )
    // Observe from onMount, where the ref is set, and stop in its cleanup. A
    // microtask scheduled at setup could run after an unmount in the same
    // tick, when the ref is null: `observe(null)` is an uncaught TypeError.
    onMount(() => {
      const el = ref.current
      if (el) observer.observe(el)
      return () => observer.disconnect()
    })
  }

  // Forward all non-RouterLink props (style, id, data-*, etc.) to the <a>.
  // `class` is pulled out separately so it can be MERGED with the internal
  // active-class accessor — overriding the user's class silently dropped any
  // conditional class the consumer wanted (e.g. `class={() => cond ? 'on' : ''}`).
  // splitProps, not a destructure: a destructure (`const { class, ...rest } =
  // props`) READS every getter-backed prop once at setup, so a signal-driven
  // `aria-label` / `title` / `class` on a RouterLink froze at its first value.
  // splitProps copies DESCRIPTORS, and mergeProps below keeps them, so each
  // forwarded attribute stays a live binding on the <a>. Every own key is read
  // lazily through `own.*` for the same reason.
  const [own, rest] = splitProps(
    props as RouterLinkProps & {
      class?: ClassValue | (() => ClassValue)
      onClick?: (e: MouseEvent) => void
      onMouseEnter?: (e: MouseEvent) => void
      onFocus?: (e: FocusEvent) => void
    },
    [
      'to',
      'replace',
      'scroll',
      'viewTransition',
      'activeClass',
      'exactActiveClass',
      'exact',
      'prefetch',
      'external',
      'target',
      'rel',
      'class',
      'children',
      'onClick',
      'onMouseEnter',
      'onFocus',
    ],
  )

  const composedClick = (e: MouseEvent): void => {
    own.onClick?.(e)
    handleClick(e)
  }
  const composedMouseEnter = (e: MouseEvent): void => {
    own.onMouseEnter?.(e)
    handleMouseEnter()
  }
  const composedFocus = (e: FocusEvent): void => {
    own.onFocus?.(e)
    handleFocus()
  }

  const mergedClass = (): string => {
    const userClass = own.class
    const userResolved =
      typeof userClass === 'function' ? (userClass as () => ClassValue)() : userClass

    return cx([userResolved, activeClass()] as ClassValue)
  }

  return h(
    'a',
    mergeProps(rest as Record<string, unknown>, {
      ref,
      href,
      target: linkTarget,
      rel: linkRel,
      class: mergedClass,
      'aria-current': ariaCurrent,
      onClick: composedClick,
      onMouseEnter: composedMouseEnter,
      onFocus: composedFocus,
    }),
    own.children ?? props.to,
  )
}

/**
 * `<RouterLink>` — client-side navigation for internal routes, with automatic
 * external-link handling. Generic over the `to` literal so it validates against
 * the app's registered routes (typo → TS error + "did you mean …"), while still
 * accepting dynamic `string`s and external URLs. The runtime is
 * {@link RouterLinkImpl}; this const only refines the call signature.
 */
export const RouterLink = /* @__PURE__ */ nativeCompat(RouterLinkImpl) as {
  <const T extends string>(props: RouterLinkProps<T>): VNodeChild
}

/** Prefetch loader data for a route (only once per router + path). */
const MAX_PREFETCH_CACHE = 50

function prefetchRoute(router: RouterInstance, path: string): void {
  // Prefetch only warms loader data. With loaders compiled out (see the
  // flag note above createRouter) there is nothing to warm, and this return
  // lets the bundler drop the prefetch cache and prefetchLoaderData too.
  if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return
  let set = _prefetched.get(router)
  if (!set) {
    set = new Set()
    _prefetched.set(router, set)
  }
  if (set.has(path)) return
  // Evict oldest entries when cache is full to prevent unbounded growth
  if (set.size >= MAX_PREFETCH_CACHE) {
    const first = set.values().next().value as string
    set.delete(first)
  }
  set.add(path)
  prefetchChain(router, path).catch(() => {
    // Silently ignore — prefetch is best-effort
    set?.delete(path)
  })
}

function renderLazyRoute(
  router: RouterInstance,
  record: RouteRecord,
  raw: LazyComponent,
): VNodeChild {
  if (router._erroredChunks.has(record)) {
    return raw.errorComponent ? h(raw.errorComponent, {}) : null
  }

  // The router's ONE retry policy (`loadWithRetry`) for the component; the
  // route's lazy `validateSearch` loads with it (and retries the same way), so
  // the component never renders with the raw search (#5085). Only this
  // record's own validator, with no tracked read of the route (a route change
  // while the chunk loads must not restart the load).
  Promise.all([loadWithRetry(() => raw.loader()), router._resolveValidators([record])])
    .then(([mod]) => {
      const resolved = typeof mod === 'function' ? mod : mod.default
      cacheSet(router, record, resolved)
      router._viewTick.update((n) => n + 1)
    })
    .catch((err: unknown) => {
      // A stale chunk after a deploy: reload ONCE per tab and URL (the
      // router's belt), never in a loop; otherwise the route's error state.
      if (isClient && isStaleChunk(err) && router._reloadForStaleChunk(router.currentRoute().path)) return
      router._erroredChunks.add(record)
      router._viewTick.update((n) => n + 1)
    })

  return raw.loadingComponent ? h(raw.loadingComponent, {}) : null
}

/**
 * What RouterView shows when the initial navigation failed (the gate stays
 * shut): the nearest `errorComponent` of the route's chain (with `error` and a
 * `reset` that reloads), else a minimal alert.
 */
function renderInitialFailure(route: ResolvedRoute, error: unknown): VNodeChild {
  for (let i = route.matched.length - 1; i >= 0; i--) {
    const ErrorComponent = route.matched[i]?.errorComponent
    if (ErrorComponent) {
      // The same props as every other error path: the route props plus
      // `error` and `reset` (here a reload: the route's code did not load).
      const routeProps: RouteProps = { params: route.params, query: route.query, meta: route.meta }
      return h(
        errorPage(ErrorComponent),
        withError(routeProps, error as Error, () => {
          if (isClient) window.location.reload()
        }),
      )
    }
  }

  return h('p', { role: 'alert', 'data-pyreon-router-error': '' }, 'This page could not be loaded. Reload the page to try again.')
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Wraps the route component with a LoaderDataProvider so `useLoaderData()` works
 * inside the component. If the record has no loader, renders the component directly.
 */
type RouteProps = Pick<ResolvedRoute, 'params' | 'query' | 'meta'>

/**
 * The `params` / `query` / `meta` props a route component receives, as GETTERS
 * over the live route. A query- or hash-only navigation keeps the component
 * mounted (#4814), so a snapshot would go stale: `props.query` must read the
 * current route, like any reactive prop. While the route at this depth is a
 * different record (the view is about to swap this component out), the props
 * keep the route the component was rendered for.
 */
function liveRouteProps(
  routeOf: () => ResolvedRoute,
  rec: RouteRecord,
  depth: number,
  rendered: ResolvedRoute,
): RouteProps {
  // At the LEAF a param change remounts the page, so the instance on screen
  // must not see the next page's params before it is replaced (it would, say,
  // refetch user 2 on its way out). A parent layout persists across child
  // navigations and follows the params live.
  const isLeaf = depth >= rendered.matched.length - 1
  const live = (): ResolvedRoute => {
    const r = routeOf()
    if (r.matched[depth] !== rec) return rendered

    return isLeaf && !sameParams(r.params, rendered.params) ? rendered : r
  }

  return {
    get params() {
      return live().params
    },
    get query() {
      return live().query
    },
    get meta() {
      return live().meta
    },
  }
}

function renderWithLoader(
  router: RouterInstance,
  record: RouteRecord,
  Comp: ComponentFn,
  routeProps: RouteProps,
  state: ViewState,
): VNodeChild {

  // Phase 5 — server-loader records carry data too (`serverLoader` is the
  // fn on the server graph; `hasServerLoader` is the client marker). Pre-
  // fix BOTH gates below checked only `record.loader`, so a server-loader
  // route rendered WITHOUT the LoaderDataProvider — useLoaderData() read
  // the context default (undefined) even though preload had populated
  // router._loaderData and the hydration blob carried the value. ONE
  // predicate for both branches so they can't drift again (the
  // errorComponent branch is the one EVERY zero route takes — fs-router
  // attaches a default errorComponent — and it was missed first).
  // With loaders compiled out this folds to false, which drops the whole
  // loader render path (renderLoaderContent, PendingLoader, the provider).
  const carriesLoaderData =
    (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false &&
    (Boolean(record.loader) || Boolean(record.serverLoader) || record.hasServerLoader === true)

  // If route has an error component, wrap rendering in error boundary
  if (record.errorComponent) {
    return h(RouteErrorBoundary, {
      fallback: (error: unknown, reset: () => void) => {
        // The page stays mounted across a query-only navigation, so the
        // boundary must be told to recover: RouterView remounts it on the
        // next navigation (`sameDepth`). A `reset()` from the error page
        // recovers it in place instead.
        state.boundaryErrored = true
        const recover = (): void => {
          state.boundaryErrored = false
          reset()
        }

        return h(errorPage(record.errorComponent!), withError(routeProps, error as Error, recover))
      },
      children: carriesLoaderData
        ? renderLoaderContent(router, record, Comp, routeProps, state)
        : h(Comp, routeProps),
    })
  }

  if (!carriesLoaderData) {
    return h(Comp, routeProps)
  }

  return renderLoaderContent(router, record, Comp, routeProps, state)
}

/**
 * A route's `errorComponent` boundary: an `<ErrorBoundary>` whose fallback is
 * the route's error page, so a server answer showing it is a 500 (string mode,
 * and stream mode while the headers are unsent), as when nothing caught it.
 */
const RouteErrorBoundary = /* @__PURE__ */ createErrorBoundary({ status: 500 })

// One component per lazy error page (keyed weakly by the route's descriptor).
const errorPages = new WeakMap<LazyComponent, ComponentFn>()

/**
 * A route's error page as a component. A `lazy()` one (fs-router emits one for
 * a page's own `error` export) becomes a lazy COMPONENT, created when the error
 * page is first needed so its chunk loads then: it renders once loaded in the
 * browser, and a server render waits for it. Rendering the descriptor itself
 * produced an element whose tag was an object, so the error page failed to
 * render on the server and in the browser.
 */
function errorPage(page: RouteComponent): ComponentFn {
  if (!isLazy(page)) return page
  let comp = errorPages.get(page)
  if (comp === undefined) {
    comp = lazyComponent(async () => {
      const mod = await page.loader()
      return { default: typeof mod === 'function' ? mod : mod.default }
    }) as ComponentFn
    errorPages.set(page, comp)
  }

  return comp
}

/** The error page's props: the LIVE route props (descriptors, not a spread snapshot), `error` and `reset`. */
function withError(
  routeProps: RouteProps,
  error: Error,
  reset: () => void,
): RouteProps & { error: Error; reset: () => void } {
  return Object.defineProperties({ error, reset }, Object.getOwnPropertyDescriptors(routeProps)) as RouteProps & {
    error: Error
    reset: () => void
  }
}

function renderLoaderContent(
  router: RouterInstance,
  record: RouteRecord,
  Comp: ComponentFn,
  routeProps: RouteProps,
  state: ViewState,
): VNodeChild {
  const data = router._loaderData.get(record)

  if (data !== undefined) {
    return h(LoaderDataProvider, { cell: state.cell, children: h(Comp, routeProps) })
  }

  // Data not yet available — show pending component if configured
  if (record.pendingComponent) {
    return h(PendingLoader as unknown as ComponentFn, {
      router,
      record,
      Comp,
      routeProps,
      cell: state.cell,
    })
  }

  // No data and no pending component: the error page stands in, and cannot
  // turn into the page in place when the data arrives.
  if (record.errorComponent) {
    state.needsRemountForData = true
    return h(errorPage(record.errorComponent), routeProps)
  }

  return h(LoaderDataProvider, { cell: state.cell, children: h(Comp, routeProps) })
}

/**
 * Signal-based pending component with timing control.
 *
 * State machine: hidden → pending → ready
 * - hidden: initial state, nothing shown (lasts pendingMs)
 * - pending: pendingComponent shown (lasts at least pendingMinMs)
 * - ready: real component shown (loader data arrived + minTime elapsed)
 */
function PendingLoader(props: {
  router: RouterInstance
  record: RouteRecord
  Comp: ComponentFn
  routeProps: RouteProps
  cell: LoaderDataCell
}): VNodeChild {
  const { router, record, Comp, routeProps, cell } = props
  const pendingMs = record.pendingMs ?? 0
  const pendingMinMs = record.pendingMinMs ?? 200

  type Phase = 'hidden' | 'pending' | 'ready'
  const phase = signal<Phase>(pendingMs === 0 ? 'pending' : 'hidden')

  let pendingTimer: ReturnType<typeof setTimeout> | null = null
  let minTimer: ReturnType<typeof setTimeout> | null = null
  let minTimeElapsed = pendingMs === 0 ? false : true // if no delay, minTime matters
  let dataReady = false

  if (pendingMs === 0) {
    // Show pending immediately, start minTime countdown
    minTimeElapsed = false
    minTimer = setTimeout(() => {
      minTimeElapsed = true
      minTimer = null
      if (dataReady) phase.set('ready')
    }, pendingMinMs)
  } else {
    // Delay before showing pending
    pendingTimer = setTimeout(() => {
      pendingTimer = null
      if (dataReady) {
        // Data arrived during delay — skip pending entirely
        phase.set('ready')
      } else {
        phase.set('pending')
        minTimeElapsed = false
        minTimer = setTimeout(() => {
          minTimeElapsed = true
          minTimer = null
          if (dataReady) phase.set('ready')
        }, pendingMinMs)
      }
    }, pendingMs)
  }

  // Watch for loader data arrival
  const checkData = () => {
    const data = router._loaderData.get(record)
    if (data !== undefined) {
      dataReady = true
      if (phase.peek() === 'hidden') {
        // Data arrived before pendingMs — skip pending, go straight to ready
        if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null }
        phase.set('ready')
      } else if (minTimeElapsed) {
        phase.set('ready')
      }
      // else: pending is showing but minTime hasn't elapsed — wait for minTimer
    }
  }

  // Poll via loadingSignal reactivity — re-checks when navigation completes
  // This runs inside the reactive accessor below

  onUnmount(() => {
    if (pendingTimer) clearTimeout(pendingTimer)
    if (minTimer) clearTimeout(minTimer)
  })

  return (() => {
    // Track router's loading signal to re-run when loader completes
    router._loadingSignal()
    checkData()

    const p = phase()
    if (p === 'hidden') return null
    if (p === 'pending') return h(record.pendingComponent!, routeProps)
    // ready
    return h(LoaderDataProvider, { cell, children: h(Comp, routeProps) })
  })
}

/**
 * Thin provider component that pushes LoaderDataContext before children mount.
 * Uses Pyreon's context stack so useLoaderData() reads it during child setup.
 */
function LoaderDataProvider(props: { cell: LoaderDataCell; children: VNodeChild }): VNodeChild {
  provide(LoaderDataContext, props.cell)
  return props.children
}

/**
 * Persist a resolved component into the per-router cache. SizedMap.set
 * handles cap-enforced FIFO eviction internally — the cap is fixed at
 * `maxCacheSize` when the SizedMap was constructed in router.ts.
 */
function cacheSet(router: RouterInstance, record: RouteRecord, comp: ComponentFn): void {
  router._componentCache.set(record, comp)
}

/**
 * Segment-aware prefix check for active link matching.
 * `/admin` is a prefix of `/admin/users` but NOT of `/admin-panel`.
 */
function isSegmentPrefix(current: string, target: string): boolean {
  if (target === '/') return false
  const cs = current.split('/').filter(Boolean)
  const ts = target.split('/').filter(Boolean)
  if (ts.length > cs.length) return false

  return ts.every((seg, i) => seg === cs[i])
}

// Mark router framework components as native — compat-mode jsx() runtimes
// (react/preact/vue/solid-compat) skip wrapCompatComponent for these so their
// provide() / useContext() / onUnmount() / effect() / IntersectionObserver
// setup runs inside Pyreon's lifecycle frame instead of the compat wrapper's
// runUntracked accessor.
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _RouterProvider = /* @__PURE__ */ nativeCompat(RouterProvider)
export { _RouterProvider as RouterProvider }
// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _RouterView = /* @__PURE__ */ nativeCompat(RouterView)
export { _RouterView as RouterView }

// ─── DefaultChromeLayout ─────────────────────────────────────────────────────
//
// Synthetic layout used by the layout-less-app 404 fallback. When the user
// has a page-level `notFoundComponent` (`_404.tsx` at the route root without
// a wrapping `_layout.tsx`), `findNotFoundFallback` in match.ts synthesizes
// a chain `[DefaultChromeLayout, syntheticLeaf]` and the render pipeline
// produces 404 HTML wrapped in `<main data-pyreon-default-chrome>` instead
// of the bare component output.
//
// The wrapper is intentionally minimal:
//   - `<main>` provides a semantic landmark for accessibility and SEO.
//   - The `data-pyreon-default-chrome` attribute lets users target the
//     wrapper from CSS if they want to customize spacing / centering.
//   - No prescribed visual styling — the framework can't know the user's
//     design system, so we ship semantics only.
//
// Registered via the setter pattern (`_setDefaultChromeLayout`) instead of
// directly imported into match.ts to avoid a circular dependency: components.tsx
// depends transitively on match.ts (via router.ts), so match.ts can't import
// components.tsx without a cycle. The setter call runs at module load —
// every Pyreon app imports something from `./components.tsx` (RouterProvider,
// RouterView, RouterLink), which triggers the setter before any resolveRoute
// call can fire.
const DefaultChromeLayout: ComponentFn = () =>
  h('main', { 'data-pyreon-default-chrome': '' }, h(RouterView, null))

// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
const _DefaultChromeLayout = /* @__PURE__ */ nativeCompat(DefaultChromeLayout)
export { _DefaultChromeLayout as DefaultChromeLayout }
// Register the PURE-call RESULT, not the bare `DefaultChromeLayout`. Under the
// `/* @__PURE__ */` sweep, a bundle that never imports the `DefaultChromeLayout`
// export can drop the `nativeCompat(...)` call — so registering the bare fn
// would retain the body (the setter is a live side effect) but WITHOUT the
// marker ever applied, silently registering an UNMARKED layout. Registering
// `_DefaultChromeLayout` keeps the PURE call live (the body is retained either
// way via this setter), so the marker is applied. Same object at runtime
// (nativeCompat mutates + returns its arg), so this is a pure correctness fix
// at zero bundle cost.
_setDefaultChromeLayout(_DefaultChromeLayout)

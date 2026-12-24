import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import { isStaleChunk, loadWithRetry } from './stale-chunk'
import {
  h,
  nativeCompat,
  onMount,
  onUnmount,
  provide,
  useContext,
} from '@pyreon/core'
import { _appComponent, _readServerFallback, _showsChildren, createErrorBoundary } from '@pyreon/core/internal'
import { computed, isClient, signal } from '@pyreon/reactivity'
import { announceRouteChange } from './announcer'
import { createLoaderDataCell, LoaderDataContext, type LoaderDataCell } from './loader'
import { _setDefaultChromeLayout, sameParams } from './match'
import { isLazy, RouterContext, RouterTabContext, setActiveRouter } from './router'
import type { LazyComponent, ResolvedRoute, RouteRecord, Router, RouterInstance } from './types'

// ─── RouterProvider ───────────────────────────────────────────────────────────

export interface RouterProviderProps extends Props {
  /** The router of the app. Read once, when the provider is mounted. */
  router: Router
  children?: VNodeChild
}

/**
 * Make `router` the router of everything below the calling component, and dispose it when the component unmounts: the
 * function form of `<RouterProvider>`.
 *
 * @example
 * function App() {
 *   provideRouter(router)
 *
 *   return <RouterView />
 * }
 */
export function provideRouter(router: Router): void {
  const instance = router as RouterInstance
  if (process.env.NODE_ENV !== 'production' && instance._destroyed) {
    console.warn(
      '[Pyreon] <RouterProvider> was given a router that was destroyed when an earlier provider left the page: it does not hear ' +
        'the back and forward buttons any more. Make the router where its provider is mounted, or keep the provider on the page ' +
        '(a <UserScope> goes inside it, not around it).',
    )
  }
  // Push router into the context stack — isolated per request in SSR via ALS,
  // isolated per component tree in CSR.
  provide(RouterContext, instance)
  instance._providers++
  onUnmount(() => {
    // Event listeners and caches go with the last provider: until then another
    // one still shows the page.
    if (--instance._providers === 0) instance.destroy()
  })
  // Also set the module fallback so programmatic useRouter() outside a component
  // tree (e.g. navigation guards in event handlers) still works in CSR.
  setActiveRouter(instance)
}

const RouterProvider: ComponentFn<RouterProviderProps> = (props) => {
  provideRouter(props.router)

  return props.children ?? null
}

// ─── RouterView ───────────────────────────────────────────────────────────────

export interface RouterViewProps extends Props {
  /**
   * Explicitly pass a router (optional — uses the active router by default).
   * Read once, when the view is mounted.
   */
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
  if (depth === 0 && isClient) {
    onMount(() => {
      let prevPath = router.currentRoute().path
      return router.afterEach((to) => {
        // Each tab has its own root view; only the active tab's announces.
        if (tab !== null && router.activeTab() !== tab) return
        if (to.path === prevPath) return // same-path (query/hash) — not a page change
        prevPath = to.path
        if (props.announceRouteChanges !== false) announceRouteChange(to.path)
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
      return failed ? renderInitialFailure(router._resolve(failed.path ?? router._currentPath.peek()), failed.error) : null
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

function renderLazyRoute(
  router: RouterInstance,
  record: RouteRecord,
  raw: LazyComponent,
): VNodeChild {
  if (router._erroredChunks.has(record)) {
    return raw.errorComponent ? given(raw.errorComponent, {}) : null
  }

  // The router's ONE retry policy (`loadWithRetry`) for the component; the
  // route's lazy `search` loads with it (and retries the same way), so
  // the component never renders before its search is read (#5085). Only this
  // record's own schema, with no tracked read of the route (a route change
  // while the chunk loads must not restart the load).
  Promise.all([loadWithRetry(() => raw.loader()), router._loadSearches([record])])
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

  return raw.loadingComponent ? given(raw.loadingComponent, {}) : null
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
      return given(
        ErrorComponent as ComponentFn,
        withError(routeProps, error as Error, () => {
          if (isClient) window.location.reload()
        }),
      )
    }
  }

  return h('p', { role: 'alert', 'data-pyreon-router-error': '' }, 'This page could not be loaded. Reload the page to try again.')
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** A component of the app: a page, a layout, a route's error or pending component. */
function given<P extends Props>(component: ComponentFn<P>, props: P): VNode {
  return h(_appComponent(component), props)
}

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

        return given(record.errorComponent!, withError(routeProps, error as Error, recover))
      },
      children: carriesLoaderData
        ? renderLoaderContent(router, record, Comp, routeProps, state)
        : given(Comp, routeProps),
    })
  }

  if (!carriesLoaderData) {
    return given(Comp, routeProps)
  }

  return renderLoaderContent(router, record, Comp, routeProps, state)
}

/**
 * A route's `errorComponent` boundary: an `<ErrorBoundary>` whose fallback is
 * the route's error page, so a server answer showing it is a 500 (string mode,
 * and stream mode while the headers are unsent), as when nothing caught it.
 */
const RouteErrorBoundary = /* @__PURE__ */ createErrorBoundary({ status: 500, read: _readServerFallback })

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
    return h(LoaderDataProvider, { cell: state.cell, children: given(Comp, routeProps) })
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
    return given(record.errorComponent, routeProps)
  }

  return h(LoaderDataProvider, { cell: state.cell, children: given(Comp, routeProps) })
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
    if (p === 'pending') return given(record.pendingComponent!, routeProps)
    // ready
    return h(LoaderDataProvider, { cell, children: given(Comp, routeProps) })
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
const _RouterProvider = /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(RouterProvider))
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
// RouterView, Link), which triggers the setter before any resolveRoute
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

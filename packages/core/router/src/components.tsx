import type { ComponentFn, Props, VNode, VNodeChild } from '@pyreon/core'
import {
  h,
  nativeCompat,
  onMount,
  onUnmount,
  provide,
  useContext,
} from '@pyreon/core'
import { _appComponent, _readServerFallback, _showsChildren, createErrorBoundary } from '@pyreon/core/internal'
import { computed, isClient, signal, untrack } from '@pyreon/reactivity'
import { announceRouteChange } from './announcer'
import { createLoaderDataCell, LoaderDataContext, type LoaderDataCell } from './loader'
import { hasLoader } from './loader-data-store'
import { _setDefaultChromeLayout, sameParams, staysMounted } from './match'
import { isLazy, RouterContext, setActiveRouter } from './router'
import { ViewScopeContext, viewScopeOf } from './tab-context'
import { offerTitles, sayTitle } from './titles'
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
  if ((globalThis as { __PYREON_ROUTER_TITLES__?: boolean }).__PYREON_ROUTER_TITLES__ !== false) offerTitles(instance)
  instance._providers++
  // For an app that reads the route without a view, when a navigation was refused before this. Else it has been asked for.
  queueMicrotask(() => void instance._startInitialNavigation?.().catch(() => {}))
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
 * Each `RouterView` provides its depth to what it renders, so a view inside
 * shows the next record of the matched chain, whenever it mounts.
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
   * What the route shows for what its OWN loader came to (`viewOf`). `equals`
   * compares it with what is on screen: the page and its error page cannot
   * become one another in place, but data that changes arrives in place.
   */
  view: LoaderView
  /**
   * This depth's loader cache key (`loaderKey`, else path + params);
   * `undefined` for a loader-less record. A different key is a different
   * resource, so the depth remounts. Data that changes under the SAME key is
   * delivered in place (#4814).
   */
  loaderKey: string | undefined
}

type LoaderView = 'page' | 'error' | undefined

/**
 * What a route shows for what its loader came to (#5408): its page, or its
 * `errorComponent` when the loader failed. `undefined`: it has not answered
 * for `route`, so what is on screen stays.
 */
function viewOf(router: RouterInstance, rec: RouteRecord, route: ResolvedRoute): LoaderView {
  const key = router._loaderDataKeys.get(rec)
  if (key === undefined || key !== router._loaderKeyOf(rec, route)) return undefined

  return router._loaderData.has(rec) || !rec.errorComponent ? 'page' : 'error'
}

/**
 * What is on screen at one depth. `equals` consults it: a route error boundary
 * showing its fallback must be remounted to recover, and so must a view that
 * its loader's answer is not for.
 */
interface ViewState {
  cell: LoaderDataCell
  /** The route's error boundary is showing its `errorComponent`. */
  boundaryErrored: boolean
  /** `undefined` while the loader has not answered: the `pendingComponent` gives way by itself. */
  view: LoaderView
  /** `viewOf` for the route on screen now. */
  answer: () => LoaderView
  /** It is the page, and not a layout around it. */
  isLeaf: boolean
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
    // The stored value must have been loaded for the route on screen (`viewOf`):
    // the store can hold another address's (`staleWhileRevalidate`), and a tick
    // must not hand it to this page.
    if (r.matched[depth] === rec && (!isLeaf || sameParams(r.params, rendered.params)) && viewOf(router, rec, r)) {
      last = router._loaderData.get(rec)
    }

    return last
  })

  return { cell, boundaryErrored: false, view: undefined, answer: () => viewOf(router, rec, routeOf()), isLeaf }
}

/**
 * The remount rule (#4814): a depth keeps its subtree while its record,
 * component, chunk-error state, (at the leaf) params and loader key are
 * unchanged. Only the query or the hash moving never remounts, and loader data
 * that changes under the same key arrives in place (`useLoaderData()` is an
 * accessor). Two exceptions remount: a route error boundary showing its
 * fallback (so it recovers), and a loader's answer that needs another view.
 */
function sameDepth(a: DepthEntry, b: DepthEntry, depth: number, shown: ViewState | null): boolean {
  if (a.rec !== b.rec || a.comp !== b.comp || a.errored !== b.errored) return false
  if (shown?.boundaryErrored && a.route !== b.route) return false
  // A parent layout persists across child navigations and reads the leaf's
  // params reactively (`useParams()`); the LEAF is the page, keyed on params.
  // `leftRecords` asks the same: who loses what was typed is asked first.
  if (a.loaderKey !== b.loaderKey || !staysMounted(a.route, b.route, depth)) return false

  if (b.view && shown?.view && shown.view !== b.view) return false
  // The entry stays, and the next route is compared with this one, as in `leftRecords`.
  a.route = b.route

  return true
}

const RouterView: ComponentFn<RouterViewProps> = (props) => {
  const router = ((props.router as RouterInstance | undefined) ??
    useContext(RouterContext)) as RouterInstance | null
  if (!router) return null

  // The double cast IS load-bearing here: `showRoute` gives `VNodeChild | null` and
  // no `h()` overload accepts that union in rest position, so removing it is a
  // TS2769. The `as-unknown-as-vnodechild` detector's premise ("JSX.Element is
  // already assignable") holds for a JSX.Element, not for this nullable union.
  // pyreon-lint-ignore pyreon-patterns/as-unknown-as-vnodechild
  return h('div', { 'data-pyreon-router-view': true }, showRoute(router, props) as unknown as VNodeChild)
}

/** What a view shows: the route of the next depth. Called in the setup of a component. */
function showRoute(router: RouterInstance, props: RouterViewProps): () => VNodeChild {
  // A route without a component: its child stands in its place.
  const group = nativeCompat(() => showRoute(router, props))
  // Inside a tab of a tab-bar router (`createRouter({ tabs: routerTabs([...]) })`), this view
  // shows ITS tab's top entry — not the URL's — so a hidden tab keeps its own
  // page mounted. Every view gets its depth from the views around it.
  const { tab, depth } = viewScopeOf(router)
  // For the views and hooks inside: this one shows the record at `depth`.
  provide(ViewScopeContext, { router, tab, depth: depth + 1 })
  router._shows ??= ''
  const routeOf = (): ResolvedRoute =>
    tab !== null ? router._tabRoute(tab) : router.currentRoute()

  // Arm the initial navigation's guard pipeline BEFORE the first render reads
  // the route, so a guarded deep link renders nothing until its guards approve
  // it (idempotent — a host that already awaited `preload`/`isReady` finds it
  // settled and the first render is unchanged). In a browser it also loads the
  // data that the first page came without.
  void router._loadFirst?.()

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
        if (to.path === prevPath && !router._isAfterError) return // same-path (query/hash) — not a page change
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
        return { rec: null, comp: null, errored: false, route, view: undefined, loaderKey: undefined }
      }
      // A revalidation / SWR refresh writes loader data outside a navigation
      // and ticks `_loadingSignal` (+1 then -1, balanced) to wake readers.
      router._loadingSignal()
      // The component cache changed (a lazy chunk resolved or failed for
      // good, an HMR swap): re-emit with `comp` set. Never the loading
      // counter, which counts navigations in flight (#5109).
      router._viewTick()
      const loads = (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false && hasLoader(rec)
      const view = loads ? viewOf(router, rec, route) : undefined
      // The MOUNT key, not the cache key: the search is not part of it, so a
      // query-only navigation keeps the page and its data arrives in place.
      const loaderKey = router._loaderMountKeyOf(rec, route)
      const base = { rec, route, view, loaderKey }
      if (router._erroredChunks.has(rec)) return { ...base, comp: null, errored: true }
      const cached = router._componentCache.get(rec)
      if (cached) return { ...base, comp: cached, errored: false }
      const raw = rec.component
      if (!isLazy(raw)) {
        if (raw) cacheSet(router, rec, raw)
        return { ...base, comp: raw ?? group, errored: false }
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

  // Before what the component of the route says.
  const title = (globalThis as { __PYREON_ROUTER_TITLES__?: boolean }).__PYREON_ROUTER_TITLES__ !== false ? sayTitle(router, () => depthEntry().rec) : undefined

  const child = (): VNodeChild => {
    const { rec, comp, route } = depthEntry()
    title?.say?.(rec)
    shown?.cell.read.dispose()
    shown = null
    if (!rec) {
      // The initial navigation failed: a VISIBLE error state, never a blank
      // route and never the route's content (its guards did not approve it).
      const failed = depth === 0 ? router._initialError?.() : null
      // `route` hides the chain while the gate is set (#5108); the failure
      // view is the route's own error component, so resolve the path itself.
      if (!failed) return null
      const at = router._resolve(failed.path ?? router._currentPath.peek())

      return renderFailure(at, at.matched, failed.error, () => {
        if (isClient) window.location.reload()
      })
    }

    if (comp) {
      const state = createViewState(router, routeOf, rec, depth, route)
      shown = state
      router._views?.set(rec, state)

      return renderWithLoader(router, rec, comp, liveRouteProps(routeOf, rec, depth, route), state)
    }

    // No navigation has loaded the code (`lazy.ts`). The load fills
    // `_componentCache` and ticks `_viewTick`, which re-emits `depthEntry` and
    // re-runs this accessor with `comp` set.
    return renderLazyRoute(router, rec, rec.component as LazyComponent, route)
  }

  return child
}

/** A lazy route whose code is not there: what it shows while it loads, or why it did not. */
function renderLazyRoute(router: RouterInstance, record: RouteRecord, raw: LazyComponent, route: ResolvedRoute): VNodeChild {
  if (router._erroredChunks.has(record)) {
    const chain = route.matched.slice(0, route.matched.indexOf(record) + 1)
    router._shows = record

    return renderFailure(route, [...chain, raw], router._erroredChunks.get(record), () => raw._show(router, record, route))
  }
  raw._show(router, record, route)

  return raw.loadingComponent ? given(raw.loadingComponent, {}) : null
}

/**
 * What RouterView shows when the code of a page did not load, or when the first
 * navigation failed (the gate stays shut): the nearest `errorComponent` of
 * `chain`, with the same props as every other error path, else a minimal alert.
 */
function renderFailure(
  { params, query, meta }: ResolvedRoute,
  chain: readonly { readonly errorComponent?: ComponentFn | undefined }[],
  error: unknown,
  reset: () => void,
): VNodeChild {
  const ErrorComponent = chain.findLast((r) => r.errorComponent)?.errorComponent
  if (ErrorComponent) return given(ErrorComponent as ComponentFn, withError({ params, query, meta }, error as Error, reset))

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

/** A page is there with its last part, or a layout in the place of its error. */
function showsPage(router: RouterInstance, record: RouteRecord, state: ViewState): void {
  if (state.isLeaf || router._shows === record) router._show('page')
}

function renderWithLoader(
  router: RouterInstance,
  record: RouteRecord,
  Comp: ComponentFn,
  routeProps: RouteProps,
  state: ViewState,
): VNodeChild {
  // With loaders compiled out this is `false`, which drops the loader render path from both branches below.
  const loads = (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false && hasLoader(record)
  const content = (): VNodeChild => {
    if (loads) return renderLoaderContent(router, record, Comp, routeProps, state)
    showsPage(router, record, state)

    return given(Comp, routeProps)
  }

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
      children: content(),
    })
  }

  return content()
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

/** A route with a loader: its page or its error page, and until the loader has answered its `pendingComponent`. */
function renderLoaderContent(
  router: RouterInstance,
  record: RouteRecord,
  Comp: ComponentFn,
  routeProps: RouteProps,
  state: ViewState,
): VNodeChild {
  const show = (view: LoaderView): VNodeChild => {
    state.view = view
    if (view === 'error') router._show(record)
    else showsPage(router, record, state)

    return view === 'error'
      ? given(record.errorComponent!, routeProps)
      : h(LoaderDataProvider, { cell: state.cell, children: given(Comp, routeProps) })
  }
  const view = untrack(state.answer)
  // Not answered, and the page shows all the same: with the data of another
  // address while it loads again (`staleWhileRevalidate`), and on a server that
  // ran no loaders, where it is all there is to send.
  if (view || router._loaderData.has(record) || !(isClient || record.pendingComponent)) return show(view ?? 'page')

  /**
   * The first page until its loader has answered: the `pendingComponent`, after
   * `pendingMs` and then for at least `pendingMinMs`; nothing when there is none.
   */
  const PendingLoader: ComponentFn = () => {
    const { pendingComponent, pendingMs = 0, pendingMinMs = 200 } = record
    const isShown = signal(false)
    const isHeld = signal(true)
    let timer: ReturnType<typeof setTimeout> | undefined

    const appear = (): void => {
      isShown.set(true)
      timer = setTimeout(() => isHeld.set(false), pendingMinMs)
    }
    if (pendingComponent) {
      if (pendingMs === 0) appear()
      else timer = setTimeout(appear, pendingMs)
    }
    onUnmount(() => clearTimeout(timer))

    // One value, so that what it shows is built once, however often the router wakes this.
    let last: LoaderView
    const now = computed(() => {
      router._loadingSignal()
      const isPending = isShown()
      if (!isPending || !isHeld()) last ??= state.answer()
      // Also after a navigation that came to nothing: it went first.
      if (!last) void router._loadFirst()

      return last ?? isPending
    })

    return () => {
      const shown = now()

      return shown === true ? given(pendingComponent!, routeProps) : shown && show(shown)
    }
  }

  return h(PendingLoader, null)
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
// a wrapping `_layout.tsx`), `notFoundPage` in match.ts synthesizes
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

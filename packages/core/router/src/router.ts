import { createContext, onUnmount, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { batch, computed, isClient, signal, untrack } from '@pyreon/reactivity'
import { SizedMap } from '@pyreon/sized-map'
import {
  buildNameIndex,
  buildPath,
  resolveLoaderNotFound,
  resolveRoute,
  isInPlaceReplace,
  stringifyQuery,
} from './match'
import { loaderContext } from './loader-context'
import { setLoaderData } from './loader-data-store'
import { isStaleChunk, loadWithRetry } from './stale-chunk'
import { encodeQueryKeys } from './query-keys'
import type { LoaderKeying } from './query-read-keys'
import type { ServerDataHost } from './server-data'
import { isNotFoundError } from './not-found'
import { classifyRedirectTarget, getRedirectInfo, redirect as throwRedirect } from './redirect'
import { ScrollManager } from './scroll'
import { RouterTabContext } from './tab-context'
import type { TabController, TabPlan } from './tabs'
import { classifyHref } from './typed-routes'
import {
  type AfterEachHook,
  type Blocker,
  type BlockerFn,
  type BlockerOptions,
  type ComponentFn,
  type InitialNavigationOutcome,
  isLazy,
  _lazySearchState,
  _pendingSearchValidators,
  type SearchValidator,
  type LoaderContext,
  type NavigationGuard,
  type NavigationGuardResult,
  type NavigateOptions,
  type NavigationResult,
  type ResolvedRoute,
  type RouteMiddlewareContext,
  type RouteMeta,
  type RouteRecord,
  type Router,
  type RouterInstance,
  type RouterOptions,
} from './types'

type LoadOutside = <T>(load: () => Promise<T>) => Promise<T>

/**
 * A search-param setter edits the current page: no scroll reset, no view
 * transition (#4814). Explicit, so it holds even when the setter's navigation
 * is not detected as in place (e.g. a hash that differs).
 */
const QUERY_EDIT: NavigateOptions = { scroll: false, viewTransition: false }
/** The `meta` of a route nothing approved yet (see `currentRoute`). */
const NO_META: Readonly<RouteMeta> = Object.freeze({})

/** A run of client navigations that start one another (see `_chain` in `createRouter`, #5146). */
interface NavChain {
  /**
   * How many step calls deep the latest navigation was started: a `push()`
   * from a step of a navigation at depth N starts one at N + 1; any other
   * start is at 0.
   */
  depth: number
  /** Development only: navigations started in the chain with none committing. */
  starts?: number
  /** Development only: the router's commit count when the chain began. */
  commits?: number
  /** Development only: the targets in start order (the last 30). */
  cycle?: string[]
  /** Development only: the steps that started a navigation of the chain, as `name (path)`. */
  ran?: Set<string>
  /** Development only: the steps being called right now, innermost last (see `callStep`). */
  calling?: Array<string | false>
}

/**
 * Development only: record a navigation to `path` starting in `chain`, and
 * warn once when 500 have started with none committing. `step` is the step
 * whose `push()` started it: only a step that navigates is part of a loop, so
 * it alone is named, not every step of every navigation that joined.
 */
function trackStart(chain: NavChain, path: string, step: string | false | undefined): void {
  if (step) (chain.ran ??= new Set()).add(step)
  // The recent targets only: enough to name a cycle, bounded for a long chain.
  if ((chain.cycle ??= []).push(path) > 30) chain.cycle.shift()
  chain.starts = (chain.starts ?? 0) + 1
  if (process.env.NODE_ENV !== 'production' && chain.starts === 500) {
    console.warn(
      `[Pyreon] 500 navigations started without one committing (last: ${chain.cycle.slice(-5).join(' → ')}). If a guard, middleware or loader keeps navigating, return a redirect from it or stop the cycle. If a slider or text input is bound to the URL, debounce it or use @pyreon/url-state. See https://pyreon.dev/docs/router#redirect-loops`,
    )
  }
}

/** Development only: a step as a loop report names it, `name (path)`. */
function stepName(fn: { name: string }, kind: string, path: string): string {
  return `${fn.name || kind} (${path})`
}

type StepAnswer = { action: 'continue' } | { action: 'cancel' } | { action: 'redirect'; target: string }

/**
 * What a guard or route middleware may answer: `true` and nothing continue,
 * `false` cancels, a string redirects. Null for any other value (`null` from
 * `() => session()`, an object, the number `dataLayer.push()` returns).
 */
function readAnswer(value: unknown): StepAnswer | null {
  if (value === undefined || value === true) return { action: 'continue' }
  if (value === false) return { action: 'cancel' }

  return typeof value === 'string' ? { action: 'redirect', target: value } : null
}

/** Development: the unknown answers already warned about, by route record. Weak: a server builds its routes and routers anew. */
const _warnedAnswers = new WeakMap<object, Set<string>>()
const NO_RECORD = {}

/** Development: the TYPE of an unknown answer. Never its text or its keys: they can be a visitor's data. */
function describeAnswer(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value !== 'object') return `a ${typeof value}`

  return 'redirect' in value ? 'an object with redirect' : 'an object'
}

/**
 * Development: warn about an unknown answer, once per guard and route, and
 * return the message. The route is named by its pattern (`/user/:id`), never
 * by the path: that is what the visitor asked for.
 */
function warnAnswer(value: unknown, fn: { name: string }, kind: string, route: ResolvedRoute, result: string): string {
  const pattern = route.matched.reduce((at, r) => (r.path.startsWith('/') ? r.path : `${at}/${r.path}`.replace(/\/+/g, '/')), '')
  const message = `[Pyreon Router] ${stepName(fn, kind, pattern || 'no route')} returned ${describeAnswer(value)}, ${result} See https://pyreon.dev/docs/router#what-a-guard-returns`
  const record = route.matched.at(-1) ?? NO_RECORD
  let warned = _warnedAnswers.get(record)
  if (warned === undefined) _warnedAnswers.set(record, (warned = new Set()))
  // The source tells two unnamed guards apart, and is the same for a guard created again on every mount or request.
  const key = `${kind} ${fn.name} ${String(fn)}`
  if (process.env.NODE_ENV !== 'production' && !warned.has(key)) {
    warned.add(key)
    // oxlint-disable-next-line no-console
    console.warn(message)
  }

  return message
}

/**
 * What a leave guard returned, with an unknown answer read as no objection:
 * leaving a page is no access decision, and a guard that only reports the
 * visit (`() => dataLayer.push(e)`) must not lock the visitor in.
 */
function leaveAnswer(value: unknown, fn: { name: string }, kind: string, from: ResolvedRoute): NavigationGuardResult {
  if (readAnswer(value) !== null) return value as NavigationGuardResult
  if (process.env.NODE_ENV !== 'production') {
    warnAnswer(value, fn, kind, from, 'which is not an answer, so the navigation continued. Return false to stay on the page, a path to redirect, or nothing.')
  }

  return undefined
}

/** Development: `wrapper` appears under the name of the guard it wraps, or of the hook that wrapped it. */
function nameAfter(wrapper: NavigationGuard, guard: NavigationGuard, hook: string): void {
  Object.defineProperty(wrapper, 'name', { value: guard.name || hook })
}

/** A router path without its fragment: what a data request and a document load send. */
function hrefOf(path: string): string {
  const hashAt = path.indexOf('#')

  return hashAt === -1 ? path : path.slice(0, hashAt)
}

/** What failed (see `reportNavigationFailure`); `unawaited`: a navigation nobody awaited, or a revalidate. */
type FailureKind = 'preparation' | 'traversal' | 'guard' | 'unawaited'

/** The dev console message for each failure (dev builds only). */
const FAILURE_MESSAGES: Record<FailureKind, string> = {
  preparation:
    '[Pyreon Router] Navigation to "%s" failed before its guards ran (the route\'s code did not load), so nothing of it is shown. Reload the page; after a deploy the old chunks are gone.',
  guard:
    '[Pyreon Router] A navigation guard or route middleware threw on the navigation to "%s", so the navigation was cancelled. Handle the error in the guard, or pass `onError` to createRouter to report it.',
  traversal:
    '[Pyreon Router] Back/Forward navigation to "%s" threw. Handle the error in the step that threw (a guard, middleware or loader) or pass `onError` to createRouter.',
  unawaited: '[Pyreon Router] The navigation to "%s" failed. Pass `onError` to createRouter to report it.',
}

/** What a loader key is computed from (a resolved route). */
type LoaderKeySource = Pick<ResolvedRoute, 'params' | 'query'>

/**
 * The router's ONE way to leave the SPA for a document load: `replace` keeps
 * the history entry, and a target that differs from the page on screen only
 * by its hash is a real reload of the target, fragment kept (assigning it
 * would be a fragment navigation, not a load).
 */
function loadDocument(href: string, replace: boolean): void {
  const w = isClient ? window : undefined
  if (w === undefined) return
  const loc = w.location
  if (href.split('#')[0] === loc.href.split('#')[0]) {
    // A target that names its OWN fragment puts it on the current entry
    // first. One without (a Back/Forward target is path + search) keeps the
    // fragment the browser already shows.
    if (href.includes('#') && href !== loc.href) w.history.replaceState(w.history.state, '', href)
    loc.reload()
  } else if (replace) loc.replace(href)
  else loc.assign(href)
}

/**
 * Reload the page once for `path` (a stale chunk after a deploy, or a
 * revalidate the server refused, `server-data.ts`); `false` when this tab
 * already did within a minute (reloading again would come back to the same
 * answer: show the error instead of reloading forever).
 */
export function reloadOnce(path: string): boolean {
  const w = isClient ? window : undefined
  if (w === undefined) return false
  try {
    const key = 'pyreon:router:stale-reload'
    const prev = JSON.parse(w.sessionStorage.getItem(key) ?? 'null') as { path?: string; at?: number } | null
    if (prev?.path === path && typeof prev.at === 'number' && Date.now() - prev.at < 60_000) return false
    w.sessionStorage.setItem(key, JSON.stringify({ path, at: Date.now() }))
  } catch {
    return false
  }
  w.location.reload()

  return true
}

/**
 * What a commit does besides moving the route. An explicit option wins;
 * otherwise an in-place replace (same page, only the query moved) neither
 * scrolls nor animates, and every other navigation scrolls. Whether it
 * animates is then up to the route's `meta.viewTransition` and the router's
 * `viewTransition` option (opt-in) — `undefined` here means "not decided by
 * this navigation". One exception, even when the router opts in: NO
 * navigation whose path stays put animates (a query- or hash-only push too).
 * It is state bookkeeping (`@pyreon/url-state`, a filter, a component
 * workbench syncing its controls, often per keystroke), and a View Transition
 * snapshots and cross-fades the whole document for it; in a same-origin
 * iframe that crashed the Chromium renderer outright (Atlas embedded in
 * pyreon.dev, `Target crashed` on the A11y tab).
 */
function navigationEffects(
  replace: boolean,
  fromBrowser: boolean,
  to: ResolvedRoute,
  from: ResolvedRoute,
  options: NavigateOptions | undefined,
): { scroll: boolean; viewTransition: boolean | undefined } {
  const inPlace = isInPlaceReplace(replace, fromBrowser, to, from)
  return {
    scroll: options?.scroll ?? !inPlace,
    viewTransition: options?.viewTransition ?? (inPlace || to.path === from.path ? false : undefined),
  }
}

/**
 * Whether a navigation asks for a View Transition (they are opt-in). An
 * explicit `false` — the navigation's own option, or the route's meta — always
 * wins; an explicit `true` on the navigation opts that one navigation in;
 * otherwise the route's meta, then the router's `viewTransition` option.
 */
function wantsViewTransition(
  navigation: boolean | undefined,
  meta: boolean | undefined,
  routerDefault: boolean,
): boolean {
  if (navigation === false || meta === false) return false
  return navigation === true || (meta ?? routerDefault)
}

/** The trailing, rarely-set arguments of one `navigate()` call. */
interface NavigateCall {
  fromBrowser?: boolean
  tabPlan?: TabPlan
  options?: NavigateOptions
  /**
   * Part of a freshly loaded document's cold-start chain (its first
   * navigation, the redirects that follow it): the only navigations whose
   * document-load fallback consults the reload belt (`server-data.ts`).
   */
  coldStart?: boolean
}

// Dev-mode gate: see `pyreon/no-process-dev-gate` lint rule for why this
// uses `import.meta.env.DEV` instead of `typeof process !== 'undefined'`.
// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Router context ───────────────────────────────────────────────────────────
// Context-based access: isolated per request in SSR (ALS-backed via
// @pyreon/runtime-server), isolated per component tree in CSR.
// Falls back to the module-level singleton for code running outside a component
// tree (e.g. programmatic navigation from event handlers).

export const RouterContext = createContext<RouterInstance | null>(null)

export { RouterTabContext }

/** The tab a hook call sits inside, when its router has tabs. */
function tabScopeOf(router: Router): string | null {
  const scope = useContext(RouterTabContext)
  if (scope === null || router.activeTab() === undefined) return null
  return scope.tab
}

// Module-level fallback — a CLIENT-only convenience (one process, one user). It is
// never written on a server and never read there (see `resolveRouter`).
// RouterProvider also sets this so legacy useRouter() calls outside the tree work.
let _activeRouter: RouterInstance | null = null

// The router that OWNS browser-history writes for cancelled traversals. Set when
// a client router attaches its popstate/hashchange listener (newest wins),
// cleared by `destroy()`. Only the owner restores URL/position on a cancelled
// browser navigation — a stale instance that missed its `destroy()` (HMR remount,
// a second router) must never write the shared URL back, or the two fight over
// the history stack.
let _navOwner: object | null = null

/**
 * The router a hook resolves: the nearest `<RouterProvider>`, else — ON THE
 * CLIENT ONLY — the module fallback. On a server one process serves every
 * request, so the module slot holds whichever request set it last: a render
 * with no provider above it (a server-island fragment) read another user's
 * path and query through it. There the hooks resolve through context alone
 * and throw the usual "no router" error otherwise.
 */
function resolveRouter(): RouterInstance | null {
  return useContext(RouterContext) ?? (isClient ? _activeRouter : null)
}

export function getActiveRouter(): RouterInstance | null {
  return resolveRouter()
}

export function setActiveRouter(router: RouterInstance | null): void {
  if (router) router._viewDepth = 0
  // A server never reads the slot, so it never holds a request's router either.
  _activeRouter = isClient ? router : null
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

export function useRouter(): Router {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )

  return router
}

export function useRoute<TPath extends string = string>(): () => ResolvedRoute<
  import('./types').ExtractParams<TPath> & Record<string, string>,
  Record<string, string>
> {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  // Inside a tab of a tab-bar router, a page reads ITS tab's route — not the
  // active tab's — so a hidden tab's params do not change under it.
  const tab = tabScopeOf(router)
  if (tab !== null) {
    const inst = router as RouterInstance
    return (() => inst._tabRoute(tab)) as never
  }

  return router.currentRoute as never
}

/**
 * Programmatic navigation hook. Returns a callable that pushes the
 * given path onto the active router's stack — mirrors the canonical
 * `useNavigate()` shape exposed by `@pyreon/native-router-swift` and
 * `@pyreon/native-router-kotlin`, so the SAME `.tsx` source can call
 * `useNavigate()` on all three targets.
 *
 * @example
 * const navigate = useNavigate()
 * navigate('/dashboard')
 */
export function useNavigate(): (path: string) => void {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )

  return (path: string) => router.push(path)
}

/**
 * Read path parameters for the current route. Returns a snapshot map
 * of `{ paramName: value }` extracted from the matched route pattern.
 * Mirrors the canonical `useParams()` shape on native runtimes for
 * cross-target source parity.
 *
 * The generic `T` lets callers type the params shape they expect (e.g.
 * `useParams<{ id: string }>()`); at runtime it's still a string map.
 *
 * @example
 * const params = useParams<{ id: string }>()
 * console.log(params.id)
 */
export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  const tab = tabScopeOf(router)
  if (tab !== null) return (router as RouterInstance)._tabRoute(tab).params as T

  return router.currentRoute().params as T
}

/** Adds `entry` to `list`. The returned function removes this registration, however often it is called. */
function register<T>(list: T[], entry: T): () => void {
  list.push(entry)
  let registered = true

  return () => {
    const at = registered ? list.indexOf(entry) : -1
    registered = false
    if (at >= 0) list.splice(at, 1)
  }
}

/** The entries `list` has now, except those removed before their turn. One that is added meanwhile is not in it. */
function* stillIn<T>(list: readonly T[]): Generator<T, void> {
  for (const entry of [...list]) if (list.includes(entry)) yield entry
}

/**
 * The walk over guards and blockers, which can wait between two of them, in
 * rounds. No entry is asked twice.
 *
 * - Round 1 asks everyone registered at the start, except an entry that is
 *   removed before its turn.
 * - A further round asks everyone registered when it begins, also one that is
 *   removed meanwhile: a component that registers its guards again whenever one
 *   of them runs would otherwise replace the later ones before every turn.
 * - The walk ends when nobody is left to ask, or, from round 2 on, when no more
 *   are left than were asked in this round and are gone: those stand in for
 *   entries that have answered (a guard that installs its own successor).
 *
 * Entries that keep adding more are an error after ten rounds, which refuses
 * the navigation.
 */
function* eachOnce<T>(entries: Iterable<T>): Generator<T, void> {
  const asked = new Set<T>()
  const toAsk = (): T[] => [...new Set(entries)].filter((entry) => !asked.has(entry))
  const isGone = (entry: T): boolean => ![...entries].includes(entry)
  for (let round = 1; round <= 10; round++) {
    const turn = toAsk()
    for (const entry of turn) {
      if (round === 1 && isGone(entry)) continue
      asked.add(entry)
      yield entry
    }
    const open = toAsk().length
    if (open === 0 || (round > 1 && open <= turn.filter(isGone).length)) return
  }
  throw new Error(
    '[Pyreon] The navigation was cancelled: its guards or blockers keep adding more of them. Register each one once, not inside another one.',
  )
}

/**
 * In-component guard: called before the component's route is left.
 * Return `false` to cancel, a string to redirect, or `undefined`/`true` to proceed.
 * Any other value proceeds too, with a warning in development.
 * Automatically removed on component unmount.
 *
 * @example
 * onBeforeRouteLeave((to, from) => {
 *   if (hasUnsavedChanges()) return false
 * })
 */
export function onBeforeRouteLeave(guard: NavigationGuard): () => void {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  // Register as a global guard that only fires when leaving the current route
  const currentMatched = router.currentRoute().matched
  const wrappedGuard: NavigationGuard = async (to, from) => {
    // Only fire if we're actually leaving one of the matched routes
    const isLeaving = from.matched.some((r) => currentMatched.includes(r))
    if (!isLeaving) return undefined
    return leaveAnswer(await guard(to, from), guard, 'onBeforeRouteLeave', from)
  }
  if (process.env.NODE_ENV !== 'production') nameAfter(wrappedGuard, guard, 'onBeforeRouteLeave')
  const remove = router.beforeEach(wrappedGuard)
  onUnmount(() => remove())

  return remove
}

/**
 * In-component guard: called when the route changes but the component is reused
 * (e.g. `/user/1` → `/user/2`). Useful for reacting to param changes.
 * Automatically removed on component unmount.
 *
 * @example
 * onBeforeRouteUpdate((to, from) => {
 *   if (!isValidId(to.params.id)) return false
 * })
 */
export function onBeforeRouteUpdate(guard: NavigationGuard): () => void {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  const currentMatched = router.currentRoute().matched
  const wrappedGuard: NavigationGuard = (to, from) => {
    // Only fire when the same component is reused (matched routes overlap)
    const isReused = to.matched.some((r) => currentMatched.includes(r))
    if (!isReused) return undefined
    return guard(to, from)
  }
  if (process.env.NODE_ENV !== 'production') nameAfter(wrappedGuard, guard, 'onBeforeRouteUpdate')
  const remove = router.beforeEach(wrappedGuard)
  onUnmount(() => remove())

  return remove
}

/**
 * Register a navigation blocker. The `fn` callback is called before each
 * navigation — return `true` (or resolve to `true`) to block it. Browser
 * Back/Forward traversals run the same pipeline, so blockers cover the
 * back button too: a blocked traversal restores the URL + history position.
 *
 * Automatically removed on component unmount if called during component setup.
 * Also installs a `beforeunload` handler so the browser shows a confirmation
 * dialog when the user tries to close the tab while a blocker is active.
 *
 * @example
 * const blocker = useBlocker((to, from) => {
 *   return hasUnsavedChanges() && !confirm("Discard changes?")
 * })
 * // later: blocker.remove()
 */
// Shared beforeunload handler — single listener for all active blockers.
// Attached when the first blocker registers, detached when the last one is
// removed. Avoids listener accumulation from multiple useBlocker() calls.
//
// The handler ASKS each blocker (see `BlockerOptions.beforeUnload`) and prompts
// only when one says to block: an unconditional `preventDefault()` showed
// "Leave site?" on every tab close while ANY blocker was mounted, even one
// that never blocks (#4358).
//
// Module-level registry, so its cleanup contract: an entry leaves on
// `remove()` (idempotent: a Set delete, so a double remove cannot evict
// another blocker's entry), on the owning component's unmount, and on the
// router's `destroy()`. Locked by `blocker-beforeunload-refcount.test.ts`.
type UnloadBlocker = {
  fn: BlockerFn
  router: RouterInstance
  beforeUnload: BlockerOptions['beforeUnload']
}

const _unloadBlockers = new Set<UnloadBlocker>()

function blocksUnload(entry: UnloadBlocker): boolean {
  const opt = entry.beforeUnload
  if (typeof opt === 'boolean') return opt
  try {
    if (typeof opt === 'function') return opt() === true
    const current = entry.router.currentRoute()
    const verdict: unknown = entry.fn(current, current)
    if (verdict !== null && typeof verdict === 'object' && 'then' in verdict) {
      // Cannot be awaited during unload: count it as blocking, and keep its
      // eventual rejection from surfacing as unhandled.
      ;(verdict as Promise<unknown>).then(undefined, () => undefined)
      return true
    }

    return verdict === true
  } catch {
    // A throwing blocker keeps the old, safe behaviour: ask the user.
    return true
  }
}

const _beforeUnloadHandler = (e: BeforeUnloadEvent) => {
  for (const entry of [..._unloadBlockers]) {
    if (_unloadBlockers.has(entry) && blocksUnload(entry)) {
      e.preventDefault()
      // Legacy browsers show the prompt only when returnValue is set.
      e.returnValue = ''
      return
    }
  }
}

function addUnloadBlocker(entry: UnloadBlocker): void {
  if (!isClient) return
  if (_unloadBlockers.size === 0) {
    window.addEventListener('beforeunload', _beforeUnloadHandler)
  }
  _unloadBlockers.add(entry)
}

function removeUnloadBlocker(entry: UnloadBlocker): void {
  if (!isClient) return
  if (!_unloadBlockers.delete(entry)) return
  if (_unloadBlockers.size === 0) {
    window.removeEventListener('beforeunload', _beforeUnloadHandler)
  }
}

function removeRouterUnloadBlockers(router: RouterInstance): void {
  for (const entry of _unloadBlockers) {
    if (entry.router === router) removeUnloadBlocker(entry)
  }
}

export function useBlocker(fn: BlockerFn, options?: BlockerOptions): Blocker {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  router._blockers.add(fn)
  const entry: UnloadBlocker = { fn, router, beforeUnload: options?.beforeUnload }
  addUnloadBlocker(entry)

  const remove = () => {
    router._blockers.delete(fn)
    removeUnloadBlocker(entry)
  }

  // Auto-remove when the component that called useBlocker unmounts
  onUnmount(() => remove())

  return { remove }
}

/**
 * Reactive read/write access to the current route's query parameters.
 *
 * Returns `[get, set]` where `get` is a reactive signal producing the merged
 * query object and `set` navigates to the current path with updated params.
 *
 * @example
 * const [params, setParams] = useSearchParams({ page: "1", sort: "name" })
 * params().page  // "1" if not in URL
 * setParams({ page: "2" })  // navigates to ?page=2&sort=name
 */
/**
 * Check if a path is active (matches the current route).
 * Returns a reactive boolean signal.
 *
 * - Exact mode: `/admin` matches only `/admin`
 * - Partial mode (default): `/admin` matches `/admin`, `/admin/users`, `/admin/settings`
 *   Uses segment-aware prefix matching — `/admin` does NOT match `/admin-panel`
 *
 * @example
 * ```tsx
 * const isAdmin = useIsActive("/admin")           // partial — matches /admin/*
 * const isExact = useIsActive("/admin", true)     // exact — only /admin
 *
 * <div class={isAdmin() ? "active" : ""}>Admin</div>
 * <Show when={isAdmin()}><Badge>Active</Badge></Show>
 * ```
 */
export function useIsActive(path: string, exact = false): () => boolean {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )

  return () => {
    const current = router.currentRoute().path
    if (exact) {
      return matchSegments(current, path, true)
    }
    if (path === '/') return current === '/'
    // Segment-aware prefix: /admin matches /admin/users but NOT /admin-panel
    return matchSegments(current, path, false)
  }
}

/** Match current path segments against a pattern that may contain `:param` segments. */
function matchSegments(current: string, pattern: string, exact: boolean): boolean {
  const cs = current.split('/').filter(Boolean)
  const ps = pattern.split('/').filter(Boolean)
  if (exact) {
    if (cs.length !== ps.length) return false
    return ps.every((seg, i) => seg.startsWith(':') || seg === cs[i])
  }
  if (ps.length > cs.length) return false

  return ps.every((seg, i) => seg.startsWith(':') || seg === cs[i])
}

/** Schema entry for typed search params. */
export type SearchParamSchema = {
  [key: string]: 'string' | 'number' | 'boolean'
}

/**
 * Infer the typed result from a search param schema. A `'number'` param is
 * `undefined` when it is absent from the URL or not a number, so a missing
 * `?page` is not mistaken for `?page=0`.
 */
type InferSearchParams<T extends SearchParamSchema> = {
  [K in keyof T]: T[K] extends 'number'
    ? number | undefined
    : T[K] extends 'boolean'
      ? boolean
      : string
}

/**
 * The URL for the current route with `query` as its search string, keeping
 * the hash. The two setters below change only the params they are given.
 */
function currentUrlWithQuery(router: RouterInstance, query: Record<string, string>): string {
  const route = router.currentRoute()
  return route.path + stringifyQuery(query) + (route.hash ? `#${route.hash}` : '')
}

/**
 * Read and write URL search params reactively.
 *
 * @example Basic (untyped)
 * ```ts
 * const [params, setParams] = useSearchParams({ page: "1" })
 * params().page // "1"
 * setParams({ page: "2" }) // updates URL
 * ```
 *
 * Values are strings. For coerced numbers and booleans use
 * `useTypedSearchParams`.
 */
export function useSearchParams<T extends Record<string, string>>(
  defaults?: T,
): [get: () => T, set: (updates: Partial<T>) => Promise<NavigationResult>] {
  const router = _getRouter()
  const get = (): T => {
    const query = router.currentRoute().query
    if (!defaults) return query as T
    return { ...defaults, ...query } as T
  }
  const set = (updates: Partial<T>): Promise<NavigationResult> => {
    const merged = { ...get(), ...updates }
    return router.replace(currentUrlWithQuery(router, merged as Record<string, string>), QUERY_EDIT)
  }

  return [get, set]
}

/**
 * Typed search params with auto-coercion.
 *
 * Schema values define the type: `'string'`, `'number'`, or `'boolean'`.
 * Query string values are automatically coerced to the declared type.
 *
 * @example
 * ```ts
 * const [params, setParams] = useTypedSearchParams({
 *   page: 'number',
 *   sort: 'string',
 *   desc: 'boolean',
 * })
 * params().page  // number (coerced from "3" → 3); undefined when absent
 * params().desc  // boolean (coerced from "true" → true)
 * setParams({ page: 2 }) // ?page=2, every other param (and the hash) kept
 * setParams({ page: undefined }) // removes ?page
 * ```
 *
 * An absent or non-numeric `'number'` param reads `undefined` (default it with
 * `params().page ?? 1`); an absent `'string'` reads `''` and an absent
 * `'boolean'` reads `false`.
 */
export function useTypedSearchParams<T extends SearchParamSchema>(
  schema: T,
): [
  get: () => InferSearchParams<T>,
  set: (updates: Partial<InferSearchParams<T>>) => Promise<NavigationResult>,
] {
  const router = _getRouter()
  const get = (): InferSearchParams<T> => {
    const query = router.currentRoute().query
    const result: Record<string, unknown> = {}
    for (const [key, type] of Object.entries(schema)) {
      const raw = query[key]
      if (type === 'number') {
        // Absent, empty or not a number → undefined. It used to read 0, which
        // a caller cannot tell from an explicit `?page=0`.
        const n = raw === undefined || raw.trim() === '' ? Number.NaN : Number(raw)
        result[key] = Number.isNaN(n) ? undefined : n
      } else if (type === 'boolean') result[key] = raw === 'true' || raw === '1'
      else result[key] = raw ?? ''
    }

    return result as InferSearchParams<T>
  }
  const set = (updates: Partial<InferSearchParams<T>>): Promise<NavigationResult> => {
    // Start from the URL's OWN query, not from the schema's view of it: keys
    // outside the schema (`utm_*`, another component's params) are kept, and
    // schema keys the caller did not touch keep their exact text. It used to
    // rebuild the query from the schema alone, dropping every other param and
    // writing defaults (`q=`, `flag=false`) for absent ones. An `undefined`
    // update removes the key.
    const merged: Record<string, string> = { ...router.currentRoute().query }
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined) delete merged[k]
      else merged[k] = String(v)
    }

    return router.replace(currentUrlWithQuery(router, merged), QUERY_EDIT)
  }

  return [get, set]
}

/**
 * Read the validated search params from the current route's `validateSearch`.
 * Returns a reactive accessor that re-evaluates when the route changes.
 *
 * The generic `T` should match the return type of your `validateSearch` function.
 *
 * @example
 * ```tsx
 * // Route config:
 * { path: '/search', validateSearch: (raw) => ({
 *   page: Number(raw.page) || 1,
 *   q: raw.q ?? '',
 * }), component: SearchPage }
 *
 * // In SearchPage:
 * const search = useValidatedSearch<{ page: number; q: string }>()
 * // search().page — typed as number
 * // search().q — typed as string
 * ```
 */
export function useValidatedSearch<
  T extends Record<string, unknown> = Record<string, unknown>,
>(): () => T {
  const router = _getRouter()
  // Structural sharing: cache the previous result and return it if
  // shallow-equal to the new one. Prevents downstream re-renders when
  // unrelated query params change but the validated subset didn't.
  let prev: T | null = null
  return () => {
    const next = router.currentRoute().search as T
    if (prev && shallowEqual(prev, next)) return prev
    prev = next

    return next
  }
}

/** Shallow equality check for plain objects — keys + strict value comparison. */
function shallowEqual<T extends Record<string, unknown>>(a: T, b: T): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (a[key] !== b[key]) return false
  }

  return true
}

function _getRouter(): RouterInstance {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )

  return router
}

/**
 * Returns true while a navigation is in progress (guards + loaders running).
 * Use this to show loading indicators during route transitions.
 *
 * @example
 * ```tsx
 * const isNavigating = useTransition()
 * <Show when={isNavigating}>
 *   <LoadingBar />
 * </Show>
 * ```
 */
export function useTransition(): () => boolean {
  const router = _getRouter()
  return () => router._loadingSignal() > 0
}

/**
 * Read data accumulated by route middleware.
 *
 * @example
 * ```ts
 * // In middleware:
 * const authMiddleware: RouteMiddleware = async (ctx) => {
 *   ctx.data.user = await getUser(ctx.to)
 *   if (!ctx.data.user) return '/login'
 * }
 *
 * // In component:
 * const data = useMiddlewareData()
 * const user = () => data().user as User
 * ```
 */
export function useMiddlewareData(): () => Record<string, unknown> {
  const router = _getRouter()
  return () => {
    // Subscribe to route changes; the data itself lives on the router —
    // `currentRoute()` re-resolves a FRESH object per path, so middleware
    // data attached to the in-flight `to` never reaches it (the pre-fix
    // shape read `currentRoute()._middlewareData`, which was ALWAYS
    // undefined — useMiddlewareData returned `{}` from package inception).
    router.currentRoute()
    return router._committedMiddlewareData
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

// Compile-time feature flag `globalThis.__PYREON_ROUTER_LOADERS__`: defining
// it `false` compiles the loader engine (cache, in-flight dedup, SWR, the
// server-loader single-fetch) OUT of the bundle, and components.tsx drops the loader
// render path (PendingLoader, the data provider, link prefetch) — ~0.9–1 KB gz. Unset means ON,
// so an app that never defines it behaves exactly as before. @pyreon/zero
// defines it in production builds from its route scan (true or false — either
// value folds the guards away).
//
// The check is written out at each use site instead of being read into a
// local: esbuild and Bun do not fold a define through a local alias, so an
// aliased flag would silently keep the engine in their bundles.

export function createRouter<TNames extends string = string>(
  options: RouterOptions | RouteRecord[],
): Router<TNames> {
  const opts: RouterOptions = Array.isArray(options) ? { routes: options } : options
  const {
    routes,
    mode = 'hash',
    scrollBehavior,
    onError,
    maxCacheSize = 100,
    trailingSlash = 'strip',
    viewTransition = false,
  } = opts

  // Base path only applies to history mode — hash-based routing already namespaces via #
  const base = mode === 'history' ? normalizeBase(opts.base ?? '') : ''
  // `mode: 'memory'` keeps the location in `memEntries` below. Every
  // `window.history` / `location` / listener site in this factory is gated on
  // `!memory`, so a memory router never touches the page it is embedded in —
  // and never becomes `_navOwner`, since it attaches no traversal listener.
  const memory = mode === 'memory'
  // Whether this router owns the PAGE: its title and its View Transitions.
  const ownsPage = isClient && !memory
  // Whether a push / replace scrolls without an explicit `scrollBehavior`. A
  // memory router's window is usually its host page's, so it does not.
  const scrollOnPush = scrollBehavior !== undefined || !memory
  // Phase 5 — server-loader data endpoint (single-fetch). Base-prefixed so
  // sub-path deploys hit the right origin path.
  const dataEndpoint = opts.dataEndpoint ?? `${base}/_pyreon/data`

  // Pre-built O(1) name → record index. Computed once at startup.
  const nameIndex = buildNameIndex(routes)

  // Seeded from the `beforeEach` / `afterEach` options, so a guard can be declared with the routes — the form the native
  // targets lower (they have no imperative registration). `router.beforeEach()` appends after these.
  const guards: NavigationGuard[] = [...(opts.beforeEach ?? [])]
  const afterHooks: AfterEachHook[] = [...(opts.afterEach ?? [])]
  const scrollManager = new ScrollManager(scrollBehavior)

  // Navigation generation counter — cancels in-flight navigations when a newer
  // one starts. Prevents out-of-order completion from stale async guards.
  let _navGen = 0

  // ── History position tracking ─────────────────────────────────────────────
  //
  // Every router-written history entry is stamped with a monotonically increasing
  // index (`history.state.__pyreonIdx`) so the popstate handler can compute the
  // traversal DELTA. When a guard / blocker / middleware cancels a
  // browser-initiated navigation, the router restores the user's position with
  // `history.go(-delta)`, keeping the stack intact. Entries created OUTSIDE the
  // router carry no index, so cancellation degrades to a `replaceState` URL
  // restore (URL + app state stay consistent; only stack position is
  // approximated). The restoring `go()` fires its own popstate, which
  // `_suppressBrowserNav` swallows so the pipeline doesn't run twice.
  let _histIdx = 0
  let _suppressBrowserNav = 0
  let _suppressTimer: ReturnType<typeof setTimeout> | undefined
  /**
   * Expect the popstate of our own restore `go()`. A `go()` that moves
   * nowhere (past an end of the history, or a stack changed outside the
   * router) fires none, and a counter waiting for it would swallow the
   * user's NEXT real Back: the expectation lapses after a second. A restore
   * popstate arriving later is harmless — it lands on the route on screen,
   * which `traverse` ignores as an echo.
   */
  const expectRestorePop = (): void => {
    _suppressBrowserNav++
    if (_suppressTimer !== undefined) clearTimeout(_suppressTimer)
    _suppressTimer = setTimeout(() => {
      _suppressBrowserNav = 0
      _suppressTimer = undefined
    }, 1000)
  }

  const readHistoryIdx = (): number | null => {
    if (!isClient) return null
    const st = window.history.state as { __pyreonIdx?: unknown } | null
    return typeof st?.__pyreonIdx === 'number' ? st.__pyreonIdx : null
  }

  // ── Memory history (`mode: 'memory'`) ─────────────────────────────────────
  //
  // The memory twin of the browser's history stack: one entry per position,
  // holding its path and (tab-bar routers) the tab + tab stack it showed — what
  // a browser entry carries in its `__pyreonTab` stamp. `memIdx` is the
  // CURRENT entry (moved by a traversal before its pipeline runs, as the browser
  // moves before popstate); `memShown` is the entry of the route on screen,
  // where a cancelled traversal returns. Per-router state, emptied by
  // `destroy()`; nothing module-level.
  const memEntries: { path: string; tab: TabPlan | null }[] = []
  let memIdx = 0
  let memShown = 0
  if (memory) {
    // No entries → the `url` option (the server's initial location) or '/'.
    const list = opts.initialEntries?.length ? opts.initialEntries : [opts.url ?? '/']
    for (const p of list) memEntries.push({ path: normalizeTrailingSlash(p, trailingSlash), tab: null })
    const want = opts.initialIndex ?? list.length - 1
    memIdx = memShown = Math.min(Math.max(Math.trunc(want) || 0, 0), list.length - 1)
    if (process.env.NODE_ENV !== 'production' && memIdx !== want) {
      console.warn(
        `[Pyreon Router] initialIndex ${want} is outside initialEntries (0–${list.length - 1}) — starting at entry ${memIdx}. Pass an index into the initialEntries array.`,
      )
    }
  }

  // ── Initial location ──────────────────────────────────────────────────────

  const getInitialLocation = (): string => {
    if (memory) return memEntries[memIdx]!.path
    // SSR: use explicitly provided url (strip base if present)
    if (opts.url) return stripBase(opts.url, base)
    if (!isClient) return '/'
    if (mode === 'history') {
      return stripBase(window.location.pathname, base) + window.location.search
    }
    const hash = window.location.hash

    return hash.startsWith('#') ? hash.slice(1) || '/' : '/'
  }

  const getCurrentLocation = (): string => {
    if (!isClient) return currentPath()
    if (mode === 'history') {
      return stripBase(window.location.pathname, base) + window.location.search
    }
    const hash = window.location.hash

    return hash.startsWith('#') ? hash.slice(1) || '/' : '/'
  }

  // ── Signals ───────────────────────────────────────────────────────────────

  const currentPath = signal(normalizeTrailingSlash(getInitialLocation(), trailingSlash))
  /** Bumped when a lazy `validateSearch` resolves: `currentRoute` re-validates its search. */
  const validatorsVersion = signal(0)
  /** This router started a stale-chunk reload of the document (per instance, never module state). */
  let staleReloadStarted = false
  /** Why the initial navigation failed (RouterView renders a visible error state). */
  const initialError = signal<{ error: unknown } | null>(null)
  /**
   * Set while nothing the initial navigation's pipeline approved is on screen
   * (it is pending, or it refused): RouterView renders nothing and
   * `currentRoute()` exposes only the URL. See "Initial navigation" below.
   */
  const initialGate = signal(false)

  /** Is `path` the URL `at` (a normalised one): path and query, the hash aside? */
  function isUrl(path: string, at: string): boolean {
    const url = (p: string): string => p.split('#', 1)[0]!

    return url(normalizeTrailingSlash(path, trailingSlash)) === url(at)
  }
  /** Is `path` the URL the router is AT? */
  const isOwnUrl = (path: string): boolean => isUrl(path, currentPath.peek())

  /**
   * THE rule for running a loader outside a navigation (a navigation has just
   * run its guards): the guards approved exactly this URL. That is the URL the
   * router is at (it was created there or navigated there, and the query
   * counts: a guard may read it), once the initial gate is open. Everything
   * else that starts a loader asks this, at the moment it starts it; a route
   * may opt in to more with `prefetchLoader`.
   */
  function loadersApproved(path: string): boolean {
    return isOwnUrl(path) && !initialGate.peek()
  }
  /** `reloadOnce` for this router: remembers that it started a reload. */
  const reloadForStaleChunk = (path: string): boolean => {
    const started = reloadOnce(path)
    if (started) staleReloadStarted = true
    return started
  }

  /**
   * Load the matched chain's lazy `validateSearch` resolvers (#5085); `null`
   * when there is none to load (the synchronous common case). A chunk that
   * fails rejects the promise (the lazy validator drops the failed load, so a
   * later attempt retries). The route on screen re-validates only
   * when one of ITS validators resolved (a prefetch of another route does not
   * re-run `currentRoute()` readers).
   */
  function resolveValidators(matched: readonly RouteRecord[]): Promise<void> | null {
    const pending = _pendingSearchValidators(matched)
    if (pending.length === 0) return null

    // The same retry policy as RouterView's lazy component load.
    return Promise.all(pending.map(({ state }) => loadWithRetry(() => state.load()))).then(() => {
      const shown = untrack(() => routeAtPath()).matched
      if (pending.some(({ record }) => shown.includes(record))) validatorsVersion.update((n) => n + 1)
    })
  }

  /**
   * The ONE preparation every pipeline runs on its target before middleware,
   * guards or loaders (`navigate` and the initial navigation): load its lazy
   * validators and re-validate `to.search`. `null` when there is nothing to
   * load; otherwise `false` when a validator's chunk failed.
   */
  function prepareRoute(to: ResolvedRoute, path: string): Promise<true | { error: unknown }> | null {
    const validators = resolveValidators(to.matched)
    if (validators === null) return null

    return validators.then(
      () => {
        to.search = resolveRoute(path, routes).search
        return true as const
      },
      (error: unknown) => ({ error }),
    )
  }

  /**
   * A preparation step failed (a validator chunk did not load): the
   * navigation fails and NOTHING commits — the route on screen stays. A stale
   * chunk after a deploy (outside a cold start) loads the target as a
   * document instead, so the server serves the new build and gates it; the
   * lazy validator dropped its failed load, so the next attempt runs the whole
   * pipeline again.
   */
  function preparationFailed(
    error: unknown,
    path: string,
    coldStart: boolean,
    replace: boolean,
    depth: number,
  ): NavigationResult | Promise<NavigationResult> {
    if (isClient && mode === 'history' && !coldStart && isStaleChunk(error)) {
      const url = new URL(`${window.location.origin}${base}${path}`)
      // The router's one way out of the SPA (`applyRedirect` → `loadDocument`):
      // `replace` honoured, a real reload when the URL is already on screen
      // (Back/Forward moved it), and the navigation counts as committed so a
      // traversal does not undo the URL the load is going to.
      if (url.origin === window.location.origin) return applyRedirect(url.href, replace, depth + 1)
    }

    return navigationFailed(error, path, coldStart, 'preparation')
  }

  /**
   * A navigation failed and is cancelled: reported once. Nothing approved is
   * on screen yet (the initial gate is shut, nothing committed): this
   * navigation IS the first one (zero's cold-start replay of the URL on
   * screen supersedes the router's own initial pipeline), so the error state
   * shows too.
   */
  function navigationFailed(error: unknown, path: string, coldStart: boolean, kind: FailureKind): 'cancelled' {
    if (isClient && _commitCount === 0 && initialGate.peek()) firstNavigationFailed(error, path, coldStart, kind)
    else reportNavigationFailure(error, path, kind)

    return 'cancelled'
  }

  /**
   * A guard or route middleware threw on a navigation (#5103). On the client
   * a stale chunk (zero emits a lazy page's `guard` as a thunk over the
   * page's dynamic import) leaves through the same document load as a stale
   * `validateSearch` chunk; any other throw is reported (`onError`, the dev
   * console; on the first navigation with the error state) and the
   * navigation is cancelled. A guard's `notFound()` / `redirect()` throw is
   * control flow, not a failure: it cancels quietly. On the server a guard's
   * throw cancels and a middleware's rejects, as before (the initial
   * navigation fails closed, see `initialThrow`).
   */
  function stepThrew(
    error: unknown,
    path: string,
    coldStart: boolean,
    replace: boolean,
    depth: number,
  ): NavigationResult | Promise<NavigationResult> {
    if (isClient && isStaleChunk(error)) return preparationFailed(error, path, coldStart, replace, depth)
    if (isClient && !isNotFoundError(error) && getRedirectInfo(error) === null) {
      return navigationFailed(error, path, coldStart, 'guard')
    }
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(`[Pyreon Router] Navigation guard threw an error — navigation cancelled:`, error)
    }

    return 'cancelled'
  }

  /**
   * A navigation failed before anything committed, whichever pipeline ran it
   * (the router's initial pipeline, or a navigation that superseded it, such
   * as zero's cold-start replay). A stale chunk on the cold-start chain (the
   * URL on screen, or the final target of its redirects) reloads the
   * document once per path per minute; otherwise the app hears of it
   * (`onError`, the dev console) and RouterView renders the error state for
   * the LATEST such failure. Only the cold-start replay of an already failed
   * initial navigation is deduped (cancelled in `navigate`).
   */
  function firstNavigationFailed(error: unknown, path: string, coldStart: boolean, kind: FailureKind): void {
    if (staleReloadStarted) return
    if (coldStart && isStaleChunk(error) && reloadForStaleChunk(path)) return
    reportNavigationFailure(error, path, kind)
    initialError.set({ error })
  }

  /**
   * The ONE reporter of a failed navigation: one the router gives up on (its
   * code did not load, a guard threw, a Back/Forward step threw), a failed
   * `revalidate()`, and one the framework starts and nobody awaits
   * (`_reportFailure`: a RouterLink or zero Link click, a locale switch, a
   * Form redirect). `onError` hears of it, else the console (in production
   * too: an error nobody reports is a click that silently did nothing,
   * #5130).
   */
  function reportNavigationFailure(error: unknown, path: string, kind: FailureKind = 'unawaited'): void {
    if (process.env.NODE_ENV !== 'production') {
      // Constant format strings only: the path and error are arguments, never
      // part of the format (a path containing `%s` would otherwise reformat).
      // oxlint-disable-next-line no-console
      if (kind !== 'unawaited' || !onError) console.error(FAILURE_MESSAGES[kind], path, error)
    } else if (!onError) {
      // oxlint-disable-next-line no-console
      console.error(error)
    }
    if (onError) onError(error, resolveRoute(path, routes))
  }

  // Loader-not-found state: the pathname whose loaders threw `notFound()`
  // ("matched route, missing resource"). While it equals the current path the
  // route resolves to the not-found fallback chain, so SSR (status 404), the
  // hydrating client (seeded from the loader-data blob) and client navigation
  // all render the SAME chain. Written only by commitNavigation, preloadRoute,
  // prefetch, revalidate and hydrateLoaderData; the next commit overwrites it.
  const loaderNotFound = signal<string | null>(null)
  /** The route at the current path, approved or not (the router's own reads). */
  const routeAtPath = computed<ResolvedRoute>(() => {
    // A lazy `validateSearch` resolving re-validates the route on screen.
    validatorsVersion()
    const r = resolveRoute(currentPath(), routes)
    const nf = loaderNotFound()

    return nf !== null && nf === r.path ? resolveLoaderNotFound(r, routes) : r
  })
  /**
   * The route the app sees. While the initial gate is set nothing is approved,
   * so a refused (or not yet approved) chain is never exposed: the URL's path,
   * params and query, but no `matched` records and no `meta` (a document
   * title or breadcrumb outside RouterView must not show a denied route's).
   * The gate and the path change in one batch at commit (#5108).
   */
  const currentRoute = computed<ResolvedRoute>(() => {
    const r = routeAtPath()

    return initialGate() ? { ...r, matched: [], meta: NO_META } : r
  })

  // ── Tabs: one back stack per tab ──────────────────────────────────────────
  //
  // `createRouter({ tabs: routerTabs([...]) })` gives each tab its own stack
  // of entries (root first). The engine lives in `tabs.ts`, reached only
  // through the value the app passes, so an app without tabs does not carry
  // it. `currentPath` stays the ACTIVE tab's top entry — the URL — so every
  // existing reader keeps working, and the stacks change only inside
  // `commitNavigation`, so a cancelled or superseded navigation never touches
  // them. Each history entry carries `{ __pyreonTab, __pyreonTabStack }`,
  // which is what lets Back/Forward restore a tab AND its stack.
  if (Array.isArray(opts.tabs)) {
    throw new Error(
      '[Pyreon Router] createRouter({ tabs }) takes routerTabs([...]) from @pyreon/router, not an array (`pyreon upgrade` rewrites it).',
    )
  }
  const tabCtl: TabController | null =
    opts.tabs !== undefined && opts.tabs.tabs.length > 0
      ? opts.tabs._attach({
          routes,
          normalize: (p) => normalizeTrailingSlash(p, trailingSlash),
          initialPath: currentPath.peek(),
          // A reload restores the stack stamped on the current history entry;
          // a memory router owns no browser history, so it starts fresh.
          historyState: isClient && !memory ? window.history.state : null,
        })
      : null

  /** The active tab and a copy of its stack — what a history entry records. */
  const tabPlanNow = (): TabPlan | null => tabCtl?.current() ?? null

  // The memory router's starting entry records its tab, as the browser modes
  // stamp the initial history entry below.
  if (memory) memEntries[memIdx]!.tab = tabPlanNow()

  // ── Browser-initiated navigation (Back/Forward, hash anchors) ────────────
  //
  // Routes history traversals through the SAME `navigate()` pipeline as
  // `router.push()`. As a bare `currentPath.set(...)` this silently bypassed
  // loaders (leaving `useLoaderData()` undefined, since `commitNavigation` prunes
  // data for routes navigated away from), guards, blockers, middleware,
  // `afterEach` (so the a11y route announcer never fired on Back), scroll
  // save/restore, and `meta.title`.
  //
  // Semantics: the browser has ALREADY moved the URL, so the commit uses replace
  // semantics; a CANCELLED traversal restores position via `history.go(-delta)`
  // when the popped entry carries a `__pyreonIdx` stamp, else `replaceState`s the
  // URL back; a SUPERSEDED traversal is left alone (the newer navigation owns the
  // URL); a same-path event early-returns without running the pipeline.
  // The target of a browser-initiated navigation that is still IN FLIGHT.
  // The echo guard below must compare an incoming traversal against where the
  // app WILL be -- not `currentPath`, which the in-flight navigate has not
  // updated yet. Without it, a rapid second Back landing on the ORIGINAL path
  // read as an echo and was DROPPED: the browser moved, the router kept the
  // first traversal's state, and every query/search reader went stale.
  // (#2885 fixed the URL-clobber half of this same race; this is the other
  // half -- the router's own state must follow the browser to the final entry.)
  let _pendingBrowserTarget: string | null = null
  let _pendingBrowserTab: string | undefined

  const handleBrowserNav = (): void => {
    // Client-only: wired solely to the popstate/hashchange listeners, which
    // are null on the server. The explicit `isClient` early-return documents
    // the SSR-safety contract for the `window.history.go` call below (the
    // no-window-in-ssr lint rule can't trace the listener wiring).
    if (!isClient) return
    const poppedIdx = readHistoryIdx()
    if (_suppressBrowserNav > 0) {
      // Our own restore `go()` — sync the index bookkeeping, skip the pipeline.
      _suppressBrowserNav--
      if (_suppressBrowserNav === 0 && _suppressTimer !== undefined) {
        clearTimeout(_suppressTimer)
        _suppressTimer = undefined
      }
      if (poppedIdx !== null) _histIdx = poppedIdx

      return
    }
    const target = normalizeTrailingSlash(getCurrentLocation(), trailingSlash)
    const prevIdx = _histIdx
    if (poppedIdx !== null) _histIdx = poppedIdx
    traverse(target, tabCtl?.parseStamp(window.history.state) ?? null, () => {
      // Guard / blocker / middleware refused the traversal — the app state
      // never changed, so put the BROWSER back where the app is. Only the
      // OWNING router writes the shared URL back (a stale instance that
      // missed its destroy() must not fight the live one over the stack).
      _histIdx = prevIdx
      if (_navOwner !== router) return
      if (poppedIdx !== null && poppedIdx !== prevIdx) {
        expectRestorePop()
        window.history.go(prevIdx - poppedIdx)
      } else {
        syncBrowserUrl(currentPath.peek(), true)
      }
    })
  }

  /**
   * Run a traversal (browser Back/Forward, or `mode: 'memory'`'s back / go)
   * to an entry the history has ALREADY moved to: replace semantics, the
   * entry's tab plan, and `onCancelled` to move the history back when the
   * pipeline refuses it. Returns `false` without running the pipeline when the
   * entry is the place the app already is (or is going to).
   */
  function traverse(target: string, poppedTab: TabPlan | null, onCancelled: () => void): boolean {
    // With tabs, two entries can share a path (a detail page pushed in two
    // tabs), so an entry is the SAME place only when its tab matches too.
    const expectedTab = _pendingBrowserTarget !== null ? _pendingBrowserTab : tabCtl?.active.peek()
    const sameTab = poppedTab === null || poppedTab.tab === expectedTab
    // Fragment-only change (history mode), an echo, or a duplicate event for
    // the traversal already in flight — native behavior wins.
    if (sameTab && target === (_pendingBrowserTarget ?? currentPath.peek())) return false
    _pendingBrowserTarget = target
    _pendingBrowserTab = poppedTab?.tab ?? tabCtl?.active.peek()
    const traversal = navigate(target, true, 0, { fromBrowser: true, ...(poppedTab ? { tabPlan: poppedTab } : {}) })
    // The navigation's generation (taken synchronously by `navigate`): a throw
    // restores the browser only while no newer navigation owns it, the same
    // rule that separates 'cancelled' from 'superseded'.
    const gen = _navGen
    void traversal
      .finally(() => {
        // Identity-guarded: a NEWER browser traversal may own the field now.
        if (_pendingBrowserTarget === target) _pendingBrowserTarget = null
      })
      .then(
        (status) => {
          if (status === 'cancelled') onCancelled()
        },
        // A traversal's navigation that THROWS (a page answer it could not
        // load, a throwing step): reported, never an unhandled rejection.
        (err: unknown) => {
          // Nothing of the target committed: put the browser back where the
          // app is, exactly as a refused traversal does.
          if (gen === _navGen && currentPath.peek() !== target) onCancelled()
          reportNavigationFailure(err, target, 'traversal')
        },
      )

    return true
  }

  /** `mode: 'memory'` back / forward / go: move `memIdx`, then run the traversal. */
  function memoryGo(delta: number): void {
    const at = memIdx + delta
    const entry = memEntries[at]
    // Past either end (or `go(0)`, which reloads in a browser): nothing to do.
    if (delta === 0 || entry === undefined) return
    memIdx = at
    const ran = traverse(entry.path, entry.tab, () => {
      memIdx = memShown
    })
    // Same place, nothing in flight: the route on screen is this entry's.
    if (!ran && _pendingBrowserTarget === null) memShown = at
  }

  // Browser event listeners — stored so destroy() can remove them.
  // Ternary-bound on `isClient` (the canonical `@pyreon/reactivity` SSR-guard
  // primitive — a recognized guard name) so the lint rule can trace these to an
  // SSR-safe shape without needing `if (isClient && handler)` contortions at
  // every use site.
  const _popstateHandler: (() => void) | null =
    isClient && mode === 'history' ? handleBrowserNav : null
  const _hashchangeHandler: (() => void) | null =
    isClient && mode === 'hash' ? handleBrowserNav : null

  if (_popstateHandler) window.addEventListener('popstate', _popstateHandler)
  if (_hashchangeHandler) window.addEventListener('hashchange', _hashchangeHandler)

  // Stamp the INITIAL history entry with index 0 (merging any pre-existing
  // state) so a later Back to it carries a readable index. Entries stamped
  // by other code keep their fields — we only add `__pyreonIdx`.
  if (isClient && !memory) {
    const existing = readHistoryIdx()
    if (existing !== null) _histIdx = existing
    // Tab mode always (re)stamps: the initial plan may have built the stack
    // from the URL, and a later Back to this entry must restore exactly it.
    if (existing === null || tabCtl !== null) {
      const prev = window.history.state as Record<string, unknown> | null
      const base0 = prev && typeof prev === 'object' ? prev : {}
      window.history.replaceState(
        { ...base0, __pyreonIdx: existing ?? 0, ...tabCtl?.stamp() },
        '',
        window.location.href,
      )
    }
  }

  // When the user configures scroll behavior, the ROUTER owns scroll on
  // history traversals — switch off the browser's native restoration so the
  // two don't fight (native restores, then ScrollManager scrolls again).
  // Without an explicit `scrollBehavior`, browser-initiated navigations skip
  // ScrollManager entirely (see `commitNavigation`) and native restoration
  // keeps working exactly as before. `destroy()` restores the prior value.
  const _prevScrollRestoration: History['scrollRestoration'] | null =
    isClient && !memory && scrollBehavior !== undefined && 'scrollRestoration' in window.history
      ? window.history.scrollRestoration
      : null
  if (isClient && _prevScrollRestoration !== null) window.history.scrollRestoration = 'manual'

  // Dev-only full-reload-link warning: a plain internal `<a href>` in a router app
  // triggers a full page reload the author almost never wants. Warn at the
  // document bubble phase — `<RouterLink>` calls `preventDefault()` on the
  // internal clicks it handles, so `e.defaultPrevented` uniquely discriminates
  // framework-handled anchors from plain ones. Opt out via `target` / `download` /
  // `data-allow-reload` (on the anchor or an ancestor region). Applies in BOTH modes (a path-style href full-reloads a
  // hash-mode app too; valid `#/x` hrefs classify as 'hash' and are skipped).
  // Registered ONCE per router and removed by identity in `destroy()` (leak D).
  // Not for a memory router: the page's anchors are its host's business.
  const _devAnchorWarn: ((e: MouseEvent) => void) | null =
    process.env.NODE_ENV !== 'production' && isClient && !memory
      ? (e: MouseEvent) => {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          // `closest?.` — e.target can be a non-Element (a Text node from a
          // programmatic dispatch; real browser clicks target Elements).
          const a = (e.target as Element | null)?.closest?.('a[href]')
          if (
            !a ||
            a.hasAttribute('download') ||
            a.hasAttribute('target') ||
            // On the anchor or any ancestor: a host marks a REGION whose links
            // are not this router's (embedded content, a component preview).
            a.closest('[data-allow-reload]') !== null
          ) {
            return
          }
          // getAttribute, NOT `.href` — an SVG `<a>`'s `.href` is an
          // SVGAnimatedString, and HTMLAnchorElement.href is absolutized.
          const hrefAttr = a.getAttribute('href')
          // Empty href (`<a href="">`) is a deliberate same-page pattern — skip.
          if (!hrefAttr || classifyHref(hrefAttr, opts.links) !== 'internal') return
          console.warn(
            `[Pyreon] internal <a href="${hrefAttr}"> triggers a full page reload — use <RouterLink to="${hrefAttr}"> for client-side navigation. (Deliberate full-load link? add target/download, or data-allow-reload.)`,
          )
        }
      : null
  if (_devAnchorWarn) document.addEventListener('click', _devAnchorWarn)

  // FIFO-bounded — eviction handled by SizedMap.set on overflow. Cap mirrors
  // _loaderCache (via `maxCacheSize`); both caches grow under the same shape
  // of pathological input (unbounded distinct route records / loader keys).
  const componentCache = new SizedMap<RouteRecord, ComponentFn>({ maxEntries: maxCacheSize })
  /**
   * Navigations in flight: `loading()` / `useTransition()`. A COUNTER, and
   * nothing else: every increment has exactly one decrement (`navigate`'s
   * `finally`, the initial navigation's settle handlers).
   */
  const loadingSignal = signal(0)
  /**
   * The component cache changed (a lazy route component resolved or failed
   * for good, an HMR swap): RouterView's `depthEntry` re-emits. Separate from
   * `loadingSignal` because a re-render trigger bumped without a matching
   * decrement left `loading()` true for the page's life (#5109, and HMR
   * before it).
   */
  const viewTick = signal(0)

  // ── Navigation ────────────────────────────────────────────────────────────

  type GuardOutcome =
    | { action: 'continue' }
    | { action: 'cancel' }
    | { action: 'redirect'; target: string }
    // A guard or route middleware threw on a navigation (#5103).
    | { action: 'threw'; error: unknown }

  /**
   * What the value a guard or route middleware returned means, on every
   * pipeline (a navigation, the initial navigation, a data request). A value
   * that is not an answer cancels: a guard opens a route only by saying so.
   * It is reported like a guard that threw, in production too, or the page
   * would stay away without a trace. A leave guard is the exception (see
   * `leaveAnswer`).
   */
  function judge(value: unknown, fn: { name: string }, to: ResolvedRoute, kind = 'guard'): StepAnswer {
    const answer = readAnswer(value)
    if (answer !== null) return answer
    let message = '[Pyreon Router] a guard or middleware returned an unknown value: https://pyreon.dev/docs/router#what-a-guard-returns'
    if (process.env.NODE_ENV !== 'production') {
      message = warnAnswer(value, fn, kind, to, 'so the navigation was cancelled. Return true (or nothing) to continue, false to cancel, or a path to redirect. For a session check: `(await session()) ? true : "/login"`.')
    } else if (!onError) {
      // oxlint-disable-next-line no-console
      console.error(message)
    }
    if (onError) onError(new Error(message), to)

    return { action: 'cancel' }
  }

  async function evaluateGuard(
    guard: NavigationGuard,
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
    leaving = false,
  ): Promise<GuardOutcome> {
    let result: NavigationGuardResult
    try {
      result = await callStep(() => guard(to, from), process.env.NODE_ENV !== 'production' && stepName(guard, 'guard', to.path))
    } catch (err) {
      if (gen !== _navGen) return { action: 'cancel' }
      // The navigation decides what a throw means (`stepThrew`).
      throw err
    }
    if (gen !== _navGen) return { action: 'cancel' }

    return judge(leaving ? leaveAnswer(result, guard, 'beforeLeave', from) : result, guard, to)
  }

  async function runRouteGuards(
    records: RouteRecord[],
    guardKey: 'beforeLeave' | 'beforeEnter',
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<GuardOutcome> {
    for (const record of records) {
      const raw = record[guardKey]
      if (!raw) continue
      const routeGuards = Array.isArray(raw) ? [...raw] : [raw]
      for (const guard of routeGuards) {
        const outcome = await evaluateGuard(guard, to, from, gen, guardKey === 'beforeLeave')
        if (outcome.action !== 'continue') return outcome
      }
    }

    return { action: 'continue' }
  }

  async function runGlobalGuards(
    globalGuards: NavigationGuard[],
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<GuardOutcome> {
    for (const guard of eachOnce(globalGuards)) {
      const outcome = await evaluateGuard(guard, to, from, gen)
      if (outcome.action !== 'continue') return outcome
    }

    return { action: 'continue' }
  }

  function processLoaderResult(
    result: PromiseSettledResult<unknown>,
    record: RouteRecord,
    ac: AbortController,
    to: ResolvedRoute,
  ): GuardOutcome {
    if (result.status === 'fulfilled') {
      setLoaderData(router, record, to, result.value)
      return { action: 'continue' }
    }
    if (ac.signal.aborted) return { action: 'continue' }
    // A lazy loader whose chunk is stale after a deploy (zero's loader thunk
    // over the page's dynamic import): the navigation leaves through the same
    // document load as a stale guard or `validateSearch` chunk.
    if (isClient && isStaleChunk(result.reason)) return { action: 'threw', error: result.reason }
    // `redirect()` from a loader: propagate as a router-level redirect so the
    // navigate flow re-runs against the target path BEFORE the matched route's
    // layout / page mounts. Bypasses the user-supplied `_onError` hook — a
    // redirect is intentional flow control, not an error.
    const info = getRedirectInfo(result.reason)
    if (info) return { action: 'redirect', target: info.url }
    // `notFound()` from a loader is flow control too: the navigation commits
    // into the not-found state (the fallback chain renders), not an error.
    if (isNotFoundError(result.reason)) {
      setLoaderData(router, record, to, undefined)
      to._loaderNotFound = true
      return { action: 'continue' }
    }
    if (router._onError) {
      const cancel = router._onError(result.reason, to)
      if (cancel === false) return { action: 'cancel' }
    }
    setLoaderData(router, record, to, undefined)

    return { action: 'continue' }
  }

  function syncBrowserUrl(path: string, replace: boolean): void {
    if (memory) {
      // A push drops the forward entries, as a browser does.
      if (!replace) memEntries.length = ++memIdx
      memEntries[memIdx] = { path, tab: tabPlanNow() }
      return
    }
    if (!isClient) return
    const url = mode === 'history' ? `${base}${path}` : `#${path}`
    if (replace) {
      // Merge any pre-existing state (third-party code may stash data on the
      // entry) — we only own the `__pyreonIdx` field.
      const prev = window.history.state as Record<string, unknown> | null
      const merged =
        prev && typeof prev === 'object'
          ? { ...prev, __pyreonIdx: _histIdx, ...tabCtl?.stamp() }
          : { __pyreonIdx: _histIdx, ...tabCtl?.stamp() }
      window.history.replaceState(merged, '', url)
    } else {
      _histIdx++
      window.history.pushState({ __pyreonIdx: _histIdx, ...tabCtl?.stamp() }, '', url)
    }
  }

  function resolveRedirect(to: ResolvedRoute): string | null {
    const leaf = to.matched[to.matched.length - 1]
    if (!leaf?.redirect) return null
    return sanitizePath(typeof leaf.redirect === 'function' ? leaf.redirect(to) : leaf.redirect)
  }

  async function runAllGuards(
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<GuardOutcome> {
    const leaveOutcome = await runRouteGuards(from.matched, 'beforeLeave', to, from, gen)
    if (leaveOutcome.action !== 'continue') return leaveOutcome

    const enterOutcome = await runRouteGuards(to.matched, 'beforeEnter', to, from, gen)
    if (enterOutcome.action !== 'continue') return enterOutcome

    return runGlobalGuards(guards, to, from, gen)
  }

  const recordKey = (record: RouteRecord, route: LoaderKeySource): string =>
    `${record.path}:${JSON.stringify(route.params)}`
  const withSearch = (key: string, search: string): string => (search === '' ? key : `${key}?${search}`)

  const loaderIds = new WeakMap<object, number>()
  let loaderCount = 0
  /**
   * `key` as the cache and the in-flight map store it: scoped to the record's
   * loader FUNCTION. Two loaders can have one key (a layout and its index page
   * share a path; two routes can use one `loaderKey`), and each must get its
   * own data. Routes that share a loader share its entries.
   */
  function storeKeyOf(record: RouteRecord, key: string): string {
    const loader = record.loader!
    let id = loaderIds.get(loader)
    if (id === undefined) loaderIds.set(loader, (id = ++loaderCount))

    return `${id}:${key}`
  }

  /**
   * The loader CACHE key of `record` for `route`: its `loaderKey`, else the
   * router's loader keying — `queryReadKeys()` keys on the query parameters
   * the loader READ (#5089); without it, the whole query (path + params +
   * every parameter): sound, and a loader re-runs on any query change.
   * `null` misses (the read set is not known before the first run).
   */
  function cacheKeyOf(record: RouteRecord, route: LoaderKeySource): string | null {
    const key = record.loaderKey
      ? record.loaderKey({ params: route.params, query: route.query })
      : keying.keyOf(record, route)

    return key === null ? null : storeKeyOf(record, key)
  }

  /**
   * The exact data identity of `record` for `route`: path + params + the whole
   * sorted query. In-flight dedup uses it (two requests for the same URL share
   * one run), and RouterView shows stored data only while it was loaded for
   * the route on screen (`_loaderKeyOf`).
   */
  function exactKeyOf(record: RouteRecord, route: LoaderKeySource): string {
    return withSearch(recordKey(record, route), encodeQueryKeys(Object.keys(route.query), route.query))
  }

  /**
   * How loader results are keyed when a route has no `loaderKey`:
   * `createRouter({ loaderKeys: queryReadKeys() })` keys on the parameters
   * each loader read; without it, on the whole query.
   */
  const keying: LoaderKeying = opts.loaderKeys?._create({
    base: recordKey,
    drop: (record, key) => router._loaderCache.delete(storeKeyOf(record, key)),
  }) ?? {
    keyOf: exactKeyOf,
    run: async (record, ctx, route) => ({ data: await record.loader!(ctx), key: exactKeyOf(record, route) }),
  }

  /** The in-flight dedup key: the explicit `loaderKey`, else the exact data identity. */
  function flightKeyOf(record: RouteRecord, route: LoaderKeySource): string {
    return storeKeyOf(
      record,
      record.loaderKey ? record.loaderKey({ params: route.params, query: route.query }) : exactKeyOf(record, route),
    )
  }

  /** A loader run, keyed by `loaderKey`, else by the router's loader keying. */
  async function runLoaderTracked(
    record: RouteRecord,
    loaderCtx: LoaderContext,
    route: LoaderKeySource,
  ): Promise<{ data: unknown; key: string }> {
    const { data, key } = record.loaderKey
      ? { data: await record.loader!(loaderCtx), key: record.loaderKey({ params: route.params, query: route.query }) }
      : await keying.run(record, loaderCtx, route)

    return { data, key: storeKeyOf(record, key) }
  }

  /**
   * The key that decides whether `RouterView` keeps a page mounted (#4814): its
   * `loaderKey`, else path + params. Deliberately WITHOUT the search: a
   * query-only navigation (a search box, a filter) keeps the page and its
   * focus, and the new data arrives in place through `useLoaderData()`.
   */
  function getMountKey(record: RouteRecord, route: Pick<ResolvedRoute, 'params' | 'query'>): string {
    if (record.loaderKey) return record.loaderKey({ params: route.params, query: route.query })

    return `${record.path}:${JSON.stringify(route.params)}`
  }

  /** Check if a cached entry is still fresh (not expired by gcTime). */
  function isCacheFresh(entry: { timestamp: number }, record: RouteRecord): boolean {
    const gcTime = record.gcTime ?? 300_000 // 5 min default
    if (gcTime === 0) return false // caching disabled
    return Date.now() - entry.timestamp < gcTime
  }

  /**
   * Persist a loader result into `_loaderCache`. SizedMap.set handles the
   * FIFO eviction internally — the cap is fixed at `maxCacheSize` when
   * the cache was constructed below. The `gcTime` TTL handles staleness;
   * this just keeps the cache size bounded under unbounded distinct keys
   * (`/posts/:id` with hundreds of unique IDs over a long SPA session).
   */
  function loaderCacheSet(key: string, data: unknown): void {
    router._loaderCache.set(key, { data, timestamp: Date.now() })
  }

  /**
   * Execute a loader with cache + dedup:
   * 1. Cache hit + fresh → return cached data (skip loader entirely)
   * 2. In-flight for same key → dedup (return existing promise)
   * 3. Otherwise → run loader, cache result, clean up in-flight
   */
  function executeLoader(record: RouteRecord, loaderCtx: LoaderContext, route: LoaderKeySource): Promise<unknown> {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return Promise.resolve(undefined)
    if (!record.loader) return Promise.resolve(undefined)

    const key = cacheKeyOf(record, route)
    const flightKey = flightKeyOf(record, route)

    // 1. Cache hit — skip for SWR routes (they always revalidate via the SWR path)
    if (key !== null && !record.staleWhileRevalidate) {
      const cached = router._loaderCache.get(key)
      if (cached && isCacheFresh(cached, record)) {
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('router.loaderCache.hit')

        return Promise.resolve(cached.data)
      }
    }

    // 2. Dedup in-flight — but only if the in-flight signal is still live.
    // Otherwise: nav-1 starts a loader; the user navigates to the same path;
    // nav-2's `push` aborts nav-1's controller, but the Map still holds nav-1's
    // promise (its `.catch` hasn't run), so deduping hands nav-2 an
    // already-aborted promise despite its own fresh signal.
    const inflight = router._loaderInflight.get(flightKey)
    if (inflight && !inflight.signal.aborted) return inflight.promise

    // 3. Execute. Wrap with `Promise.resolve().then(...)` so a SYNCHRONOUS
    // throw from the loader (`redirect('/login')` / `notFound()` / a plain
    // `throw new Error(...)`) becomes a rejected promise the `.catch` can
    // handle — instead of escaping past the promise chain and surfacing as
    // an unhandled exception in `runBlockingLoaders`'s `Promise.allSettled`.
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('router.loaderRun')
    const promise = Promise.resolve()
      .then(() => runLoaderTracked(record, loaderCtx, route))
      .then(({ data, key: storeKey }) => {
        loaderCacheSet(storeKey, data)
        // Only delete if WE'RE still the registered in-flight (a later nav
        // may have replaced the entry with a fresh promise).
        if (router._loaderInflight.get(flightKey)?.promise === promise) {
          router._loaderInflight.delete(flightKey)
        }

        return data
      })
      .catch((err) => {
        if (router._loaderInflight.get(flightKey)?.promise === promise) {
          router._loaderInflight.delete(flightKey)
        }
        throw err
      })

    router._loaderInflight.set(flightKey, { promise, signal: loaderCtx.signal })

    return promise
  }

  async function runBlockingLoaders(
    records: RouteRecord[],
    to: ResolvedRoute,
    gen: number,
    ac: AbortController,
  ): Promise<GuardOutcome> {
    const loaderCtx = loaderContext(to, ac.signal)
    const results = await Promise.allSettled(
      records.map((r) => callStep(() => executeLoader(r, loaderCtx, to), process.env.NODE_ENV !== 'production' && `loader (${r.path})`)),
    )
    if (gen !== _navGen) return { action: 'cancel' }
    for (let i = 0; i < records.length; i++) {
      const result = results[i]
      const record = records[i]
      if (!result || !record) continue
      const outcome = processLoaderResult(result, record, ac, to)
      // Short-circuit on first redirect or cancel — later loaders' results
      // are irrelevant once we know the navigation isn't committing here.
      if (outcome.action !== 'continue') return outcome
    }

    return { action: 'continue' }
  }

  /** Fire-and-forget background revalidation for stale-while-revalidate routes. */
  function revalidateSwrLoaders(records: RouteRecord[], to: ResolvedRoute, ac: AbortController) {
    const loaderCtx = loaderContext(to, ac.signal)
    for (const r of records) {
      if (!r.loader) continue
      // Bypass cache for revalidation — always fetch fresh
      runLoaderTracked(r, loaderCtx, to)
        .then(({ data, key }) => {
          if (!ac.signal.aborted) {
            setLoaderData(router, r, to, data)
            // Update cache with fresh data
            loaderCacheSet(key, data)
            // Bump loadingSignal to trigger reactive re-render with fresh data
            loadingSignal.update((n) => n + 1)
            loadingSignal.update((n) => n - 1)
          }
        })
        .catch((err: unknown) => {
          // Background revalidation failed — the stale data remains valid and on
          // screen, so this MUST NOT cancel or redirect the already-settled
          // navigation. But an empty catch is the silent-failure anti-pattern: a
          // persistently-failing revalidation loader (auth expiry, API outage)
          // would produce ZERO signal while the developer stares at permanently
          // stale data. Surface it like any other loader error (dev warn +
          // `onError`) WITHOUT acting on the return value.
          if (process.env.NODE_ENV !== 'production') {
            // oxlint-disable-next-line no-console
            console.warn(
              `[Pyreon Router] SWR background revalidation failed for "${r.path}" — serving stale data:`,
              err,
            )
          }
          router._onError?.(err, to)
        })
    }
  }

  async function runLoaders(
    to: ResolvedRoute,
    gen: number,
    ac: AbortController,
    navFrom: ResolvedRoute | undefined,
    revalidate: boolean,
  ): Promise<GuardOutcome> {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return { action: 'continue' }
    // Phase 5 — server loaders. On the SERVER the function import exists
    // (`serverLoader` is a fn) and runs like a normal loader. On the
    // CLIENT only the `hasServerLoader` marker exists — those records'
    // data comes from the data endpoint in ONE request for the whole
    // chain (single-fetch). `staleWhileRevalidate` does not apply to
    // server-loader records (documented).
    const remote: RouteRecord[] = []
    const loadableRecords: RouteRecord[] = []
    for (const r of to.matched) {
      if (typeof r.serverLoader === 'function') loadableRecords.push(r)
      else if (r.hasServerLoader) remote.push(r)
      else if (r.loader) loadableRecords.push(r)
    }
    if (loadableRecords.length === 0 && remote.length === 0) {
      return { action: 'continue' }
    }

    const blocking: RouteRecord[] = []
    const swr: RouteRecord[] = []
    for (const r of loadableRecords) {
      if (r.staleWhileRevalidate && router._loaderData.has(r)) {
        swr.push(r)
      } else {
        blocking.push(r)
      }
    }

    if (remote.length > 0) {
      const client = opts.serverData ?? remote.find((r) => r.serverData !== undefined)?.serverData
      if (client === undefined) {
        throw new Error(
          process.env.NODE_ENV !== 'production'
            ? `[Pyreon Router] Route "${remote[0]!.path}" has a server loader (hasServerLoader), but this router has no ` +
                'server-data client to fetch it. Pass createRouter({ serverData: serverData() }) (from @pyreon/router); ' +
                "zero's generated routes do this for you."
            : '[Pyreon Router] serverData() missing',
        )
      }
      const outcome = await client._fetch(hostForServerData(), {
        records: remote,
        to,
        gen,
        ac,
        href: hrefOfRoute(to),
        from: dataRequestFromPath(to, navFrom),
        revalidate,
      })
      if (outcome.action !== 'continue') return outcome
    }

    return !revalidate || loadersApproved(currentPath.peek()) ? runLocalLoaders(blocking, swr, to, gen, ac) : { action: 'continue' }
  }

  /**
   * The chain's local loaders. Not for a `revalidate()` of a URL the guards
   * have not approved: it runs no guard, so only the server may be asked (it
   * runs its own, and its data lifts a refusal it caused).
   */
  async function runLocalLoaders(
    blocking: RouteRecord[],
    swr: RouteRecord[],
    to: ResolvedRoute,
    gen: number,
    ac: AbortController,
  ): Promise<GuardOutcome> {
    if (blocking.length > 0) {
      const outcome = await runBlockingLoaders(blocking, to, gen, ac)
      if (outcome.action !== 'continue') return outcome
    }
    if (swr.length > 0) revalidateSwrLoaders(swr, to, ac)

    return { action: 'continue' }
  }

  /** The `from` a later data request for `to` sends (see `dataRequestFrom`); a commit of the location on screen keeps it. */
  function rememberCommittedFrom(to: ResolvedRoute, from: ResolvedRoute): void {
    if (withQuery(from) === withQuery(to)) return
    // Its URL as written: the location on screen until this commit moves it.
    from._href = hrefOf(currentPath.peek())
    committedFrom = from.matched.length > 0 ? from : null
  }

  /** Path + query of a resolved route (`route.path` is the pathname only). */
  function withQuery(r: ResolvedRoute): string {
    const qs = Object.entries(r.query)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&')

    return `${r.path}${qs ? `?${qs}` : ''}`
  }

  /**
   * The ONE place a data request's `from` is decided: the route the server's
   * guards see as `from`. A navigation to another location sends the route
   * it leaves. Anything that loads the route already on screen (a
   * `revalidate()`, a `<Form revalidate>`, a replace of the current URL, the
   * SPA cold start) sends the `from` of the navigation that COMMITTED the
   * current route, or nothing (START) when none did. After a guard redirect
   * A → B, B's `from` is the route on screen when the navigation to A
   * started (A never showed).
   */
  function dataRequestFrom(to: ResolvedRoute, navFrom: ResolvedRoute | undefined): ResolvedRoute | null {
    if (navFrom !== undefined && navFrom.matched.length > 0 && withQuery(navFrom) !== withQuery(to)) return navFrom

    return committedFrom
  }

  /** {@link dataRequestFrom} as the path + query the data request sends (as written), or `null` (START). */
  function dataRequestFromPath(to: ResolvedRoute, navFrom: ResolvedRoute | undefined): string | null {
    const route = dataRequestFrom(to, navFrom)

    return route === null ? null : hrefOfRoute(route)
  }

  /**
   * A route's path + query as written: a navigation's target and a committed
   * `from` carry it (`_href`); any other route a data request names is the
   * one on screen (a revalidate's, a navigation's `from` while its
   * generation is current), whose URL is the committed path.
   */
  function hrefOfRoute(r: ResolvedRoute): string {
    return r._href ?? hrefOf(currentPath.peek())
  }

  /**
   * What the server-data client (`serverData()`, a separate module) needs of
   * this router; built on first use, so a router without server loaders never
   * does.
   */
  let serverDataHost: ServerDataHost | undefined
  const hostForServerData = (): ServerDataHost =>
    (serverDataHost ??= {
      router,
      endpoint: dataEndpoint,
      base,
      mode,
      routes,
      normalize: (p) => normalizeTrailingSlash(p, trailingSlash),
      stripBase: (p) => stripBase(p, base),
      shownPath: () => currentPath.peek(),
      isCurrent: (g) => g === _navGen,
    })

  async function commitNavigation(
    path: string,
    replace: boolean,
    to: ResolvedRoute,
    from: ResolvedRoute,
    fromBrowser = false,
    tabPlan: TabPlan | null = null,
    navOptions?: NavigateOptions,
  ): Promise<void> {
    scrollManager.save(from.path)
    // Scroll and view transition: an in-place replace (same page, only the
    // query moved — a search box, a filter) does neither by default (#4814);
    // `options` decides explicitly. See `navigationEffects`.
    const effects = navigationEffects(replace, fromBrowser, to, from, navOptions)

    const doCommit = () => {
      // Any committed navigation supersedes the initial one: the route on
      // screen is now one the pipeline approved.
      _commitCount++
      // The `from` a later data request for this route sends (see
      // `dataRequestFrom`). A commit of the location already on screen keeps
      // the one that brought it there.
      rememberCommittedFrom(to, from)
      // Publish the middleware chain's accumulated data BEFORE flipping the
      // path so any reactive reader waking up on the route change sees the
      // new navigation's data (empty when the chain had no middleware —
      // middleware data is per-navigation). See useMiddlewareData.
      router._committedMiddlewareData = to._middlewareData ?? {}
      // A loader of THIS navigation threw `notFound()` → the not-found state
      // for its path; otherwise clear any previous one. Written in the same
      // batch as the path so no reader sees the new path with a stale state.
      const nf = to._loaderNotFound === true ? to.path : null
      // ONE step: the initial gate opening, the initial failure's error state
      // clearing, the tab stacks, the not-found state and the path. A reader
      // that saw the gate open with the path still on a refused route would
      // render that route's components (#5108); one that saw a stack whose top
      // disagrees with the path would show the wrong tab page.
      batch(() => {
        initialGate.set(false)
        initialError.set(null)
        if (tabPlan !== null) tabCtl!.commit(tabPlan, path)
        loaderNotFound.set(nf)
        currentPath.set(path)
      })
      // A BROWSER-initiated traversal (popstate/hashchange) has already moved
      // the URL — the browser owns it, and this commit is only catching the app
      // up. Writing it back is redundant in the happy path and actively WRONG
      // when a newer traversal has since moved the history: the write lands on
      // whatever entry is current NOW, stamping this navigation's URL onto it.
      //
      // That is how a rapid double-Back lost an entry. Back #1 starts an async
      // navigate; Back #2 fires while it is still in flight and is dropped by
      // the same-path guard (it compares against a `currentPath` that #1 has
      // not yet updated); #1 then commits and replaceState's ITS url over the
      // entry the browser had already moved to. Net effect: the second Back
      // silently undone.
      //
      // Cancellation is the only case where the router legitimately writes a
      // browser-initiated URL, and `handleBrowserNav` owns that path.
      if (!fromBrowser) syncBrowserUrl(path, replace)
      memShown = memIdx

      // The page's title belongs to the page, not to a memory router in it.
      if (ownsPage && to.meta.title) {
        document.title = to.meta.title
      }

      // Drop loader data for routes no longer matched — EXCEPT
      // `staleWhileRevalidate` ones, whose whole contract is "on return, serve the
      // previously-loaded data stale while revalidating", which requires the data
      // to SURVIVE navigating away. Pruning it meant `runLoaders`'
      // `_loaderData.has(r)` gate was always false on return, so
      // `revalidateSwrLoaders` never ran and SWR was a no-op for the realistic
      // nav-away/back case. Retained SWR data is bounded by the number of
      // developer-declared SWR route RECORDS; per-param growth
      // With tabs, a HIDDEN tab still renders its own page, whose view re-reads
      // its loader data — pruning it would remount that page with `undefined`.
      const keep = new Set<RouteRecord>(to.matched)
      if (tabPlan !== null) tabCtl!.keepHidden(tabPlan.tab, keep)
      for (const record of router._loaderData.keys()) {
        if (!keep.has(record) && !record.staleWhileRevalidate) {
          router._loaderData.delete(record)
          router._loaderDataKeys.delete(record)
        }
      }
    }

    // View Transitions are OPT-IN: the router's `viewTransition` option, which
    // the matched route's `meta.viewTransition` overrides either way. Opt-in
    // because a transition costs every navigation: the swap waits a frame for
    // the browser to capture the old page, and the page is not hit-testable
    // while the cross-fade runs (see `RouterOptions.viewTransition`).
    // We ALSO skip the animation when the user has asked for reduced motion
    // (WCAG 2.3.3 "Animation from Interactions") — the DOM still swaps
    // synchronously via the non-VT `else` path below; only the fade/slide is
    // suppressed. This is read per-navigation (not cached) so a user toggling
    // the OS preference mid-session is respected on the next route change —
    // and only for a navigation that wants a transition, so the default path
    // makes no `matchMedia` call.
    // The early-return `typeof` guard makes the whole helper SSR-safe and is
    // the form `@pyreon/lint`'s `no-window-in-ssr` recognises (an inline
    // `typeof matchMedia === 'function' && matchMedia(...)` is NOT — the rule
    // wants an early-return guard at the function entry).
    const prefersReducedMotion = (): boolean => {
      if (!isClient || typeof matchMedia === 'undefined') return false
      return matchMedia('(prefers-reduced-motion: reduce)').matches
    }
    // Not in memory mode: a view transition snapshots the WHOLE document and
    // skips any other transition in flight — the page router's included.
    // An in-place edit keeps the page, so there is nothing to animate: a
    // cross-fade per keystroke of a search box is a flicker. An explicit
    // `false` (the navigation's option, or the route's meta) always wins; an
    // explicit `true` on the navigation opts that one navigation in.
    const useVT =
      ownsPage &&
      wantsViewTransition(effects.viewTransition, to.meta.viewTransition, viewTransition) &&
      typeof (document as any).startViewTransition === 'function' &&
      !prefersReducedMotion()

    if (useVT) {
      // `startViewTransition(cb)` runs `cb` inside an async transition. Its
      // `.updateCallbackDone` promise resolves as soon as the callback
      // finishes — DOM has swapped, state is live, but the fade/slide
      // animation is still running. That's what `await router.push()`
      // should wait for: callers need the new route live before they act
      // (e.g. focus an element, inspect `location`, query a new DOM node);
      // they don't want to block on the full animation (`.finished`),
      // which would add 200-300ms to every programmatic navigation.
      //
      // Before this await, `commitNavigation` was sync: the transition
      // callback ran in a later microtask, so `await router.push()`
      // resolved BEFORE the DOM swap. Browser smoke tests had to opt out
      // of View Transitions per-route via `meta: { viewTransition: false }`
      // to stay deterministic — a flag whose only purpose was to paper
      // over this bug.
      type ViewTransitionLike = {
        updateCallbackDone?: Promise<void>
        ready?: Promise<void>
        finished?: Promise<void>
      }
      const vt = (
        document as { startViewTransition?: (cb: () => void) => ViewTransitionLike | undefined }
      ).startViewTransition!(() => {
        doCommit()
      })
      // `startViewTransition` may return `undefined` in test doubles
      // that shim it with a bare `(cb) => cb()`. Guard accordingly.
      if (vt) {
        // The ViewTransition object exposes THREE promises —
        // `updateCallbackDone`, `ready`, `finished`. When a newer
        // `startViewTransition()` starts while this one is in flight,
        // `ready` and `finished` reject with `AbortError: Transition
        // was skipped`. We only need to wait on `updateCallbackDone`
        // (the DOM-commit signal), but the other two MUST still be
        // handled or the rejection surfaces as an unhandled promise
        // rejection that breaks test runners and CI dashboards.
        vt.ready?.catch(() => {})
        vt.finished?.catch(() => {})
        if (vt.updateCallbackDone) {
          try {
            await vt.updateCallbackDone
          } catch {
            // `updateCallbackDone` rejects if the callback itself throws.
            // The DOM may be in a partial-commit state; the newer
            // navigation (if any) will re-commit. Swallow so the
            // navigation chain never hangs on a transition error.
          }
        }
      }
    } else {
      doCommit()
    }

    for (const hook of stillIn(afterHooks)) {
      try {
        callStep(() => hook(to, from), process.env.NODE_ENV !== 'production' && stepName(hook, 'afterEach', to.path))
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(`[Pyreon Router] afterEach hook threw an error:`, err)
        }
      }
    }

    // Scroll ownership split (matches Vue Router semantics):
    //   - programmatic navigations (push/replace) always run ScrollManager
    //     (default 'top' — a new page starts at the top);
    //   - BROWSER-initiated traversals (Back/Forward) run ScrollManager only
    //     when the user configured an explicit `scrollBehavior` — otherwise
    //     the browser's NATIVE scroll restoration owns Back/Forward scroll
    //     (`history.scrollRestoration` stays 'auto'), exactly the pre-pipeline
    //     behavior. With an explicit behavior, native restoration is switched
    //     to 'manual' at router creation so the two never fight.
    // A memory router scrolls only when `scrollBehavior` is set (`scrollOnPush`).
    if (isClient && effects.scroll && (fromBrowser ? scrollBehavior !== undefined : scrollOnPush)) {
      queueMicrotask(() => scrollManager.restore(to, from))
    }
  }

  async function checkBlockers(
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<'continue' | 'cancel'> {
    for (const blocker of eachOnce(router._blockers)) {
      const blocked = await blocker(to, from)
      if (gen !== _navGen || blocked) return 'cancel'
    }

    return 'continue'
  }

  /** Run per-route middleware chain. Middleware from all matched routes execute in order. */
  async function runMiddleware(
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<StepAnswer> {
    const ctx: RouteMiddlewareContext = { to, from, data: {} }

    for (const record of to.matched) {
      if (!record.middleware) continue
      const mws = Array.isArray(record.middleware) ? [...record.middleware] : [record.middleware]
      for (const mw of mws) {
        if (gen !== _navGen) return { action: 'cancel' }
        const result = await callStep(() => mw(ctx), process.env.NODE_ENV !== 'production' && stepName(mw, 'middleware', to.path))
        if (gen !== _navGen) return { action: 'cancel' }
        const answer = judge(result, mw, to, 'middleware')
        if (answer.action !== 'continue') return answer
      }
    }

    // Store middleware data on the resolved route for component access
    to._middlewareData = ctx.data

    return { action: 'continue' }
  }

  // Navigation outcome — the PUBLIC `NavigationResult` (types.ts). Also
  // consumed by `handleBrowserNav` to decide whether a browser-initiated
  // traversal needs its URL restored ('cancelled' → restore; 'superseded'
  // → the newer navigation owns the URL — restoring would fight it).
  // Apply a redirect target from a loader / guard / middleware. An explicit
  // cross-origin `http(s)://` URL becomes a REAL browser navigation — the router
  // can't own a cross-origin path, and before this it was silently rewritten to
  // `/`, breaking the documented `redirect('https://…')`. Everything else stays
  // an in-router navigation (a blocked scheme / protocol-relative target
  // classifies to `/`). Same classification as the SSR `Location:` path.
  async function applyRedirect(
    target: string,
    replace: boolean,
    depth: number,
    coldStart = false,
  ): Promise<NavigationResult> {
    const c = classifyRedirectTarget(target)
    if (c.kind === 'external') {
      // A memory router must not navigate the page it is embedded in.
      if (memory) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon Router] mode: 'memory' does not follow the external redirect to "${c.url}" — it would navigate the whole page. Navigation cancelled; call window.location.assign() yourself if leaving the page is intended.`,
          )
        }

        return 'cancelled'
      }
      // `isClient` rather than a hand-rolled `typeof window` check: it is the
      // canonical env primitive (already imported above) and discriminates on
      // `document`, which does not misreport a DOM-less environment that
      // polyfills `window`.
      if (isClient) loadDocument(c.url, replace)
      return 'committed'
    }

    return navigate(c.url, replace, depth, coldStart ? { coldStart } : {})
  }

  /** A `push`/`replace` target (path or named location) as a sanitized path. */
  function locationToPath(
    location: string | { name: string; params?: Record<string, string>; query?: Record<string, string> },
  ): string {
    if (typeof location === 'string') return sanitizePath(resolveRelativePath(location, currentPath()))
    return resolveNamedPath(location.name, location.params ?? {}, location.query ?? {}, nameIndex)
  }

  /**
   * SERVER ONLY (#5112): the chain a navigation started NOW joins. A `push()`
   * or `replace()` started while the current navigation's STEPS run (its
   * route `redirect` function, then middleware, guards, loaders and the
   * commit with its `afterEach` hooks: `_stepGen`) inherits that
   * navigation's depth + 1, so guards that keep pushing each other during a
   * request meet the same cap as returned redirects and the request ends in
   * an error instead of hanging. Only the CURRENT navigation counts
   * (`_stepGen === _navGen`); it closes its steps when it settles.
   *
   * The client does not inherit depth this way: there app code legitimately
   * starts navigations from navigations (an `afterEach` that normalises the
   * URL, a run of `replace()` calls), and no rule based on timing tells those
   * from a loop. The client stops loops by its own rule instead (`_chain`,
   * #5146).
   */
  let _stepGen = -1
  let _chainDepth = 0
  /** The last navigation `push`/`replace` started (the server awaits a guard's chain). */
  let _lastNav: Promise<NavigationResult> | null = null
  /** Server: the redirect-loop error of a guard's chain; `_approveInitial` fails the request with it. */
  let _loopError: Error | null = null

  /**
   * CLIENT (#5146): the chain of navigations that start one another. A
   * navigation joins the current chain when a step call starts it (a `push()`
   * inside a route `redirect`, middleware, guard, loader or `afterEach`:
   * `_stepChain`) or when it is a returned redirect; otherwise it starts a new
   * one. A navigation started more than 10 step calls deep (guards or
   * `afterEach` hooks that push each other synchronously, which freezes the
   * tab) stops the chain: that push rejects with a `[Pyreon]` error (in
   * development naming the routes and the steps that ran), and the router
   * stays on its last committed route.
   *
   * A loop through an `await` is never stopped: from outside it looks the
   * same as a person typing faster than the loader. Development warns once
   * when 500 navigations start with none committing; production carries
   * none of that.
   */
  let _chain: NavChain | null = null
  /**
   * The chain of the navigation whose step (route `redirect`, middleware,
   * guard, loader, `afterEach`) is being CALLED right now: set only for the
   * synchronous call, so a `push()` made inside it joins that chain and app
   * code's own navigations never do.
   */
  let _stepChain: NavChain | null = null

  /** Call one of a navigation's steps with the step token set (see `_stepChain`); `step` (development only) names it in a loop report. */
  function callStep<T>(fn: () => T, step: string | false): T {
    const chain = _chain
    if (chain === null) return fn()
    // Development names the step a push inside it came from (`joinChain`).
    // try/finally nests strictly, so the pop below always removes this push.
    if (process.env.NODE_ENV !== 'production') (chain.calling ??= []).push(step)
    const prev = _stepChain
    _stepChain = chain
    try {
      return fn()
    } finally {
      _stepChain = prev
      if (process.env.NODE_ENV !== 'production') chain.calling?.pop()
    }
  }

  /** CLIENT: the chain a navigation to `path` starting now belongs to; throws when it has to stop (see `_chain`). */
  function joinChain(path: string, hops: number): void {
    let chain = hops > 0 ? _chain : _stepChain
    if (process.env.NODE_ENV !== 'production') {
      // Development also follows starts no step traces (a push after an
      // `await`, the app's own) while the chain is in flight and nothing of it
      // committed, to warn about an async loop. It never stops one: from
      // outside, a loop and a person faster than the loader look the same.
      if (chain === null && loadingSignal.peek() > 0 && _chain?.commits === _commitCount) chain = _chain
      chain ??= { depth: 0, starts: 0, commits: _commitCount }
      trackStart(chain, path, hops === 0 ? _stepChain?.calling?.at(-1) : undefined)
    }
    chain ??= { depth: 0 }
    if (hops === 0) chain.depth = _stepChain === null ? 0 : chain.depth + 1
    if (chain.depth > 10) {
      _chain = null
      if (process.env.NODE_ENV !== 'production') {
        const cycle = `${[...new Set(chain.cycle)].join(' → ')} → ${path}`
        const steps = [...(chain.ran ?? [])].join(', ') || 'none'
        throw new Error(
          `[Pyreon] Navigation to "${path}" stopped: guards or afterEach hooks kept starting navigations from one another (${cycle}). Steps that started them: ${steps}. A guard, middleware, loader or afterEach that calls push() or replace() should return the path instead, and the navigations must reach a route that stays. See https://pyreon.dev/docs/router#redirect-loops`,
        )
      }
      throw new Error('[Pyreon] navigation loop stopped: https://pyreon.dev/docs/router#redirect-loops')
    }
    _chain = chain
  }

  async function navigate(
    rawPath: string,
    replace: boolean,
    hops = 0,
    call: NavigateCall = {},
  ): Promise<NavigationResult> {
    if (isClient) joinChain(rawPath, hops)
    const fromBrowser = call.fromBrowser === true
    const tabPlanIn = call.tabPlan
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('router.navigate')
    router._navigationStartTime = Date.now()
    // `hops` counts this chain's returned redirects; on the server
    // `redirectDepth` also counts the navigations that started it (`_stepGen`).
    const redirectDepth = !isClient && _stepGen === _navGen ? Math.max(hops, _chainDepth + 1) : hops
    if (redirectDepth > 10) {
      // Cancelled. On the server the request that started the chain fails
      // with this error (`_approveInitial`: the host answers 500, no-store)
      // and nothing keeps running; on the client it is reported (`onError`,
      // the dev console).
      const err = new Error(
        process.env.NODE_ENV !== 'production'
          ? `[Pyreon Router] Navigation to "${rawPath}" stopped: more than 10 redirects in one chain. A redirect loop, or guards (middleware, loaders) that navigate to each other: return a path from the guard instead of calling push(), and make sure the chain ends.`
          : '[Pyreon Router] redirect loop',
      )
      if (!isClient) {
        _loopError = err
      } else {
        if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn(err)
        }
        if (onError) onError(err, resolveRoute(rawPath, routes))
      }

      return 'cancelled'
    }

    const path = normalizeTrailingSlash(rawPath, trailingSlash)
    _lastNavPath = path
    const tabPlan = tabCtl !== null ? (tabPlanIn ?? tabCtl.plan(path, replace)) : null
    if (_initialNav === null) void startInitialNavigation('navigate')
    const gen = ++_navGen
    _chainDepth = redirectDepth
    // ONE increment, released by the ONE `finally` below on every exit: a
    // commit, a cancel, a supersede, a redirect (the redirect's own
    // navigation has counted itself by then), and a throw from any step.
    loadingSignal.update((n) => n + 1)
    try {
      const to = resolveRoute(path, routes)
      // The path as asked for (query spelled as written): what the data
      // request and a document load send.
      to._href = hrefOf(path)
      // A fresh document's first navigation (zero's cold-start replay of the
      // URL on screen), and the redirects that follow it. Not a redirect hop
      // (`hops`), even when it started while the initial pipeline ran.
      const coldStart = call.coldStart === true || (_navigationsStarted++ === 0 && hops === 0 && path === initialPath)
      if (coldStart) to._coldStart = true
      // A cold-start replay of the URL on screen after the initial navigation
      // already failed (reported, or a stale-chunk reload under way): one
      // attempt chain and one report, never a second retry series.
      if (coldStart && isClient && (staleReloadStarted || initialError.peek() !== null)) return 'cancelled'
      // The route at the path even while nothing is approved (its `beforeLeave`
      // and the in-place check see the records the URL resolves to).
      const from = routeAtPath()

      _stepGen = gen
      const redirectTarget = callStep(() => resolveRedirect(to), process.env.NODE_ENV !== 'production' && `redirect (${to.path})`)
      _stepGen = -1
      if (redirectTarget !== null) return navigate(redirectTarget, replace, redirectDepth + 1)

      const blockerResult = await checkBlockers(to, from, gen)
      if (blockerResult !== 'continue') {
        return gen === _navGen ? 'cancelled' : 'superseded'
      }

      // The ONE preparation step (lazy validators, `to.search`), after the
      // blockers and before middleware and guards. A failure NEVER commits:
      // nothing of the route renders without its guards having run.
      const prepared = prepareRoute(to, path)
      if (prepared !== null) {
        const result = await prepared
        if (gen !== _navGen) return 'superseded'
        if (result !== true) return preparationFailed(result.error, path, coldStart, replace, redirectDepth)
      }

      // Run per-route middleware chain (before guards)
      // From here every await is a step that can navigate (see `_stepGen`).
      _stepGen = gen
      const mwResult = await runMiddleware(to, from, gen).catch((error: unknown): GuardOutcome => {
        if (isClient) return { action: 'threw', error }
        throw error
      })
      if (mwResult.action !== 'continue') {
        if (mwResult.action === 'threw' && gen === _navGen) return stepThrew(mwResult.error, path, coldStart, replace, redirectDepth)
        if (mwResult.action === 'redirect') {
          return applyRedirect(mwResult.target, replace, redirectDepth + 1, coldStart)
        }

        return gen === _navGen ? 'cancelled' : 'superseded'
      }

      const guardOutcome = await runAllGuards(to, from, gen).catch((error: unknown): GuardOutcome => ({ action: 'threw', error }))
      if (guardOutcome.action !== 'continue') {
        if (guardOutcome.action === 'threw' && gen === _navGen) return stepThrew(guardOutcome.error, path, coldStart, replace, redirectDepth)
        if (guardOutcome.action === 'redirect') {
          return applyRedirect(guardOutcome.target, replace, redirectDepth + 1, coldStart)
        }

        return gen === _navGen ? 'cancelled' : 'superseded'
      }

      router._abortController?.abort()
      const ac = new AbortController()
      router._abortController = ac

      const loaderOutcome = await runLoaders(to, gen, ac, from, false)
      if (loaderOutcome.action !== 'continue') {
        if (loaderOutcome.action === 'redirect') {
          return applyRedirect(loaderOutcome.target, replace, redirectDepth + 1, coldStart)
        }
        if (loaderOutcome.action === 'threw' && gen === _navGen) return preparationFailed(loaderOutcome.error, path, coldStart, replace, redirectDepth)

        return gen === _navGen ? 'cancelled' : 'superseded'
      }

      await commitNavigation(path, replace, to, from, fromBrowser, tabPlan, call.options)

      return 'committed'
    } finally {
      loadingSignal.update((n) => n - 1)
      if (_stepGen === gen) _stepGen = -1
    }
  }

  // ── Initial navigation ──────────────────────────────────────────────────
  //
  // The first URL is resolved SYNCHRONOUSLY into `currentPath` (SSR and a
  // hydrating client need a route to render on the first pass), but it must
  // still go through the navigation PIPELINE — otherwise a deep link to a
  // guarded route renders without its guard, which is the bypass a
  // `beforeEnter` / `beforeEach` exists to prevent. This runs the pipeline's
  // gating half (route `redirect`, middleware, `beforeEnter`, global guards)
  // for the initial route, with `from` = a START route whose `matched` is
  // empty (Vue Router's START_LOCATION), so no `beforeLeave` runs.
  //
  // While it is pending — and after it cancels — `RouterView` renders nothing
  // (`initialGate`), so guarded content never reaches the DOM first. It is
  // only armed when there is something to evaluate, so an app with no guards
  // renders on the first pass exactly as before.
  //
  // Environment contract: guards run on the SERVER too, so a guard that
  // returns `false` / a path there gates the SSR output (a redirect becomes an
  // HTTP redirect via `preloadComponents`). A guard or route middleware that
  // THROWS on the server fails CLOSED: the outcome is `error`, the gate stays
  // set, and `preloadComponents` rejects with the error, so every host answers
  // its error path and neither the route nor its loader data is sent. A throw
  // proves nothing about the visitor (an auth service that is down, a bug), so
  // it can never mean "render". A guard that can only decide in the browser
  // returns a value on the server itself (`isServer`). On the client a throw
  // cancels, exactly as on any other navigation.
  const initialPath = currentPath.peek()
  // The route the initial navigation comes FROM: START, or (server, the data
  // endpoint) the client's current route it sent with the request. Advisory:
  // it is client-supplied, so it may only shape navigation UX (a wizard step
  // guard), never an access decision. Set by `_approveInitial` before the
  // pipeline starts; ignored once it has.
  let initialFrom: ResolvedRoute | null = null
  // Server: the target of the last navigation started (a guard that calls
  // `push()` supersedes the initial navigation; the request then redirects
  // there instead of rendering the abandoned target).
  let _lastNavPath: string | null = null
  // The route the navigation that committed the current route came from
  // (null: START). Client-side only in practice; see `dataRequestFrom`.
  let committedFrom: ResolvedRoute | null = null
  let _initialNav: Promise<InitialNavigationOutcome> | null = null
  let _commitCount = 0
  /** Navigations started (the first one may be the cold-start replay). */
  let _navigationsStarted = 0

  /** The initial route has steps to run before it may show. */
  function hasInitialWork(to: ResolvedRoute): boolean {
    return (
      guards.length > 0 ||
      !!to.matched.at(-1)?.redirect ||
      to.matched.some((r) => r.beforeEnter || r.middleware) ||
      // A route with a lazy `validateSearch` still to load takes the same
      // one path (retry, failure reporting, gate) as a guarded route.
      _pendingSearchValidators(to.matched).length > 0
    )
  }
  // Nothing of a route with steps to run is exposed before they approve it:
  // the gate is set from the router's creation, not from the first render or
  // the first microtask (#5108). Guards added with `router.beforeEach()` after
  // `createRouter` arm it when the initial navigation starts.
  if (hasInitialWork(resolveRoute(initialPath, routes))) initialGate.set(true)

  const START_ROUTE: ResolvedRoute = {
    path: '/',
    params: {},
    query: {},
    hash: '',
    matched: [],
    meta: Object.freeze({}),
  }

  /** Client: a throw cancels. Server: a throw fails the request (never renders the route). */
  function initialThrow(what: string, err: unknown): InitialNavigationOutcome {
    // On the client (#5103): a stale chunk (a lazy guard after a deploy)
    // reloads the document once; any other failure is reported ONCE and the
    // route shows its error state (the gate stays shut: never the route).
    if (isClient && isStaleChunk(err) && reloadForStaleChunk(initialPath)) return { kind: 'superseded' }
    if (isClient && !isNotFoundError(err) && getRedirectInfo(err) === null) {
      firstNavigationFailed(err, initialPath, true, 'guard')
      return { kind: 'cancel' }
    }
    // A guard's `notFound()` on the server is a bare 404 (see `_approveInitial`);
    // on the client it cancels, like any throw.
    if (process.env.NODE_ENV !== 'production' && !(isNotFoundError(err) && !isClient)) {
      // oxlint-disable-next-line no-console
      console.warn(
        isClient
          ? `[Pyreon Router] ${what} threw on the initial navigation — navigation cancelled:`
          : `[Pyreon Router] ${what} threw during SSR on the initial navigation — the route is not rendered and the request fails with this error. A guard that can only decide in the browser must return a value on the server itself (\`isServer\` from @pyreon/reactivity):`,
        err,
      )
    }

    return isClient ? { kind: 'cancel' } : { kind: 'error', error: err }
  }

  /**
   * `prepareRoute` for the initial navigation: `null` to go on, or
   * `superseded`. A failure throws: the initial gate stays shut, so nothing
   * of the route renders unguarded.
   */
  async function prepareInitial(to: ResolvedRoute, gen: number): Promise<InitialNavigationOutcome | null> {
    const prepared = prepareRoute(to, initialPath)
    if (prepared === null) return null
    const result = await prepared
    if (gen !== _navGen) return { kind: 'superseded' }
    if (result === true) return null
    // The gate stays shut: SSR answers with an error, never the unguarded
    // page. On a client, a stale chunk reloads once (this tab, this URL).
    if (isClient && isStaleChunk(result.error) && reloadForStaleChunk(initialPath)) return { kind: 'superseded' }
    throw result.error
  }

  async function runInitialPipeline(to: ResolvedRoute): Promise<InitialNavigationOutcome> {
    const gen = ++_navGen
    // The initial navigation is depth 0 of its chain: a guard that `push()`es
    // starts depth 1 (#5112).
    _chainDepth = 0
    try {
      return await initialSteps(to, gen)
    } finally {
      if (_stepGen === gen) _stepGen = -1
    }
  }

  async function initialSteps(to: ResolvedRoute, gen: number): Promise<InitialNavigationOutcome> {
    const from = initialFrom ?? START_ROUTE

    // The same preparation a navigation does, before any middleware or guard
    // (a deep link must not see a different `to.search` than a click).
    const prep = await prepareInitial(to, gen)
    if (prep !== null) return prep

    // Its steps from here on can navigate (see `_stepGen`).
    _stepGen = gen
    const redirectTarget = resolveRedirect(to)
    if (redirectTarget !== null) return { kind: 'redirect', target: redirectTarget }

    try {
      const mw = await runMiddleware(to, from, gen)
      if (gen !== _navGen) return { kind: 'superseded' }
      if (mw.action === 'cancel') return { kind: 'cancel', by: 'Route middleware' }
      if (mw.action === 'redirect') return { kind: 'redirect', target: mw.target }
    } catch (err) {
      return initialThrow('Route middleware', err)
    }

    const enter = to.matched.flatMap((record) => record.beforeEnter || [])
    function* all(): Generator<NavigationGuard, void> {
      yield* enter
      yield* eachOnce(guards)
    }
    try {
      for (const guard of all()) {
        const result: NavigationGuardResult = await guard(to, from)
        if (gen !== _navGen) return { kind: 'superseded' }
        const answer = judge(result, guard, to)
        if (answer.action === 'cancel') return { kind: 'cancel', by: guard.name ? `Navigation guard "${guard.name}"` : 'A navigation guard' }
        if (answer.action === 'redirect') return { kind: 'redirect', target: answer.target }
      }
    } catch (err) {
      return initialThrow('Navigation guard', err)
    }
    router._committedMiddlewareData = to._middlewareData ?? {}

    return { kind: 'continue' }
  }

  function startInitialNavigation(supersededBy?: 'navigate'): Promise<InitialNavigationOutcome> {
    if (_initialNav) return _initialNav
    const to = resolveRoute(initialPath, routes)
    const hasWork = hasInitialWork(to)
    if (supersededBy) {
      // An explicit navigation started before the initial pipeline did (a
      // `push()` straight after `createRouter`). That navigation runs the full
      // pipeline for ITS target; the initial route was never approved, so keep
      // it hidden until something commits.
      if (hasWork) initialGate.set(true)
      _initialNav = Promise.resolve({ kind: 'superseded' })
      return _initialNav
    }
    if (!hasWork) {
      _initialNav = Promise.resolve({ kind: 'continue' })
      return _initialNav
    }
    const commitsBefore = _commitCount
    initialGate.set(true)
    loadingSignal.update((n) => n + 1)
    _initialNav = runInitialPipeline(to).then(async (outcome) => {
      loadingSignal.update((n) => n - 1)
      if (outcome.kind === 'continue') {
        initialGate.set(false)
      } else if (outcome.kind === 'redirect' && isClient) {
        // The browser is AT the guarded URL — replace it, never push.
        await applyRedirect(outcome.target, true, 1, true)
        // A redirect that itself got cancelled leaves nothing approved.
        if (_commitCount === commitsBefore) initialGate.set(true)
      } else if (outcome.kind === 'superseded') {
        // A newer navigation took over; it clears the gate when it commits.
        // If it has already committed, the gate is already clear.
      }
      // 'cancel' (both envs), a server 'redirect' and a server 'error' keep
      // the gate set: there is no approved route to show. `preloadComponents` turns a server redirect into
      // the HTTP redirect.
      return outcome
    }, (err: unknown) => {
      // The initial pipeline threw: the gate stays SHUT (nothing of the route
      // renders unguarded). The ONE exit for every such throw — on the client
      // the app hears of it (`onError`, the console), never a silent blank
      // route; on the server it propagates (`preloadRoute` → an error
      // response).
      loadingSignal.update((n) => n - 1)
      if (isClient) firstNavigationFailed(err, initialPath, true, 'preparation')
      throw err
    })

    return _initialNav
  }

  // ── isReady promise ─────────────────────────────────────────────────────
  // Resolves after the first navigation (including guards + loaders) completes.

  let _readyResolve: (() => void) | null = null
  const _readyPromise = new Promise<void>((resolve) => {
    _readyResolve = resolve
  })

  // ── Public router object ──────────────────────────────────────────────────

  const router: RouterInstance = {
    routes,
    mode,
    _base: base,
    currentRoute,
    _currentPath: currentPath,
    _routeAtPath: () => routeAtPath(),
    _currentRoute: currentRoute,
    _componentCache: componentCache,
    _loadingSignal: loadingSignal,
    _viewTick: viewTick,
    _scrollPositions: new Map(),
    _scrollBehavior: scrollBehavior,
    _viewDepth: 0,
    _erroredChunks: new Set(),
    _loaderData: new Map(),
    _loaderDataKeys: new Map(),
    _abortController: null,
    _blockers: new Set(),
    _readyResolve,
    _readyPromise,
    _onError: onError,
    _reportFailure: reportNavigationFailure,
    _linkConfig: opts.links,
    _maxCacheSize: maxCacheSize,
    _navigationStartTime: Date.now(),
    _committedMiddlewareData: {},
    _loaderNotFound: loaderNotFound,
    _loaderCache: new SizedMap({ maxEntries: maxCacheSize }),
    _loaderInflight: new Map(),
    _executeLoader: (record, ctx, route) => executeLoader(record, ctx, route),
    _loaderKeyOf: (record, route) => exactKeyOf(record, route),
    _loaderMountKeyOf: (record, route) => getMountKey(record, route),
    _resolveValidators: (matched) => resolveValidators(matched),
    _reloadForStaleChunk: (path) => reloadForStaleChunk(path),
    _initialError: initialError,
    _startInitialNavigation: startInitialNavigation,
    _initialGate: initialGate,
    // A guard redirect on the server becomes the same thrown `redirect()` a
    // loader produces, so every host's redirect handling (HTTP 30x, SSG
    // `_redirects`, the data endpoint's envelope) applies unchanged. A server
    // `error` (a guard or middleware threw) rejects with that error: the
    // host's error path answers, and the route is never rendered.
    _isOwnUrl: isOwnUrl,
    _loadersApproved: loadersApproved,
    async _approveInitial(path: string, fromPath?: string) {
      if (!isUrl(path, initialPath)) return true
      if (fromPath !== undefined) {
        if (_initialNav === null) {
          const f = resolveRoute(normalizeTrailingSlash(fromPath, trailingSlash), routes)
          // An unresolvable `from` (no match, a not-found chain) stays START.
          if (f.matched.length > 0 && f.isNotFound !== true) initialFrom = f
        } else if (process.env.NODE_ENV !== 'production') {
          // oxlint-disable-next-line no-console
          console.warn(
            '[Pyreon Router] A `from` was passed after the initial navigation had started, so the guards saw the START route instead. Call runServerLoaders synchronously right after createRouter (the initial navigation starts on the next microtask).',
          )
        }
      }
      const outcome = await startInitialNavigation()
      if (outcome.kind === 'error') throw outcome.error
      if (!isClient) {
        if (outcome.kind === 'redirect') throwRedirect(outcome.target)
        // A guard navigated (`push()`) instead of returning a path: the
        // abandoned target is NOT approved. The navigations it started run
        // INSIDE this request, never detached (#5112): wait until the chain
        // settles (past the redirect cap it rejects, and the request fails),
        // then answer what a returned path answers, a redirect to where the
        // chain went.
        if (outcome.kind === 'superseded') {
          for (let p: Promise<NavigationResult> | null = null; p !== _lastNav; ) await (p = _lastNav)
          if (_loopError !== null) throw _loopError
          if (_lastNavPath !== null && _lastNavPath !== initialPath) throwRedirect(_lastNavPath)

          return false
        }
      }

      // A stale-chunk reload is under way (client): do not fetch the chunk again.
      return outcome.kind !== 'cancel' && outcome.kind !== 'redirect' && !staleReloadStarted
    },

    async push(
      location:
        | string
        | { name: string; params?: Record<string, string>; query?: Record<string, string> },
      navOptions?: NavigateOptions,
    ) {
      return (_lastNav = navigate(locationToPath(location), false, 0, navOptions ? { options: navOptions } : {}))
    },

    async replace(
      location:
        | string
        | { name: string; params?: Record<string, string>; query?: Record<string, string> },
      navOptions?: NavigateOptions,
    ) {
      return (_lastNav = navigate(locationToPath(location), true, 0, navOptions ? { options: navOptions } : {}))
    },

    back() {
      if (memory) memoryGo(-1)
      else if (isClient) window.history.back()
    },

    forward() {
      if (memory) memoryGo(1)
      else if (isClient) window.history.forward()
    },

    go(delta: number) {
      if (memory) memoryGo(delta)
      else if (isClient) window.history.go(delta)
    },

    beforeEach(guard: NavigationGuard) {
      return register(guards, guard)
    },

    afterEach(hook: AfterEachHook) {
      return register(afterHooks, hook)
    },

    loading: () => loadingSignal() > 0,

    isReady() {
      return router._readyPromise
    },

    async preloadComponents(path: string) {
      if (process.env.NODE_ENV !== 'production' && arguments.length > 1) {
        // oxlint-disable-next-line no-console
        console.warn(
          '[Pyreon Router] router.preloadComponents(path) takes one argument and never runs loaders. To resolve a route for SSR (components AND loaders, with the request), call `preloadRoute(router, path, request)` from @pyreon/router.',
        )
      }
      // Preloading the INITIAL route — what every SSR/SSG host and zero's
      // hydrating client do before their first render — runs the initial
      // navigation's guards first (`_approveInitial`). A route the guards did
      // not approve is never preloaded: its chunk is not fetched, and the
      // result is `false` so `preloadRoute` skips its loaders.
      if (!(await router._approveInitial(path))) return false
      const resolved = resolveRoute(path, routes)
      // The route's lazy `validateSearch` too: SSR renders, and the client
      // hydrates, with the validated search (#5085). For the initial path the
      // guards' pipeline already resolved it, before any guard ran.
      await resolveValidators(resolved.matched)
      // Load lazy components in parallel and populate the component cache so
      // the synchronous render pass finds ready components instead of kicking
      // off async imports (which would fall back to loadingComponent).
      await Promise.all(
        resolved.matched.map(async (record) => {
          if (componentCache.has(record)) return
          const raw = record.component
          if (!isLazy(raw)) {
            componentCache.set(record, raw)
            return
          }
          // Outside the request on a server (`__PYREON_LOAD_OUTSIDE_REQUEST__`):
          // a route module's top-level code belongs to the process.
          const out: unknown = (globalThis as { __PYREON_LOAD_OUTSIDE_REQUEST__?: unknown }).__PYREON_LOAD_OUTSIDE_REQUEST__
          const mod = await (typeof out === 'function' ? (out as LoadOutside)(() => raw.loader()) : raw.loader())
          const comp = typeof mod === 'function' ? mod : mod.default
          componentCache.set(record, comp)
        }),
      )

      return true
    },

    async revalidate() {
      // Re-run the CURRENT chain's loaders in place (see Router.revalidate).
      // Asked before the initial navigation started (the same tick as
      // `createRouter`), start it: that arms the gate for guards added with
      // `router.beforeEach()`, so no loader runs ahead of them. Not awaited: a
      // guard may itself wait for this call.
      void startInitialNavigation()
      // The route at the path, not `currentRoute()`: after a refusal the
      // initial gate hides the chain (#5108), and a revalidate is what asks
      // the server again (its guards decide; data clears the refusal).
      const to = routeAtPath()
      if (to.matched.length === 0) return
      // Drop the chain's cached entries so executeLoader re-runs instead of
      // serving the cache we're trying to refresh.
      for (const r of to.matched) {
        if (r.loader) {
          const key = cacheKeyOf(r, to)
          if (key !== null) router._loaderCache.delete(key)
          router._loaderInflight.delete(flightKeyOf(r, to))
        }
      }
      const ac = new AbortController()
      // Current generation: a REAL navigation starting mid-revalidate bumps
      // `_navGen` and runLoaders returns `cancel` — the navigation's own
      // loader batch wins, nothing tears.
      // A failure (the loader failed, the network is down) keeps the data on
      // screen: the app hears of it and the caller's promise rejects. A
      // refusal is handled by the server-data client (`refuseShownData`).
      const outcome = await runLoaders(to, _navGen, ac, undefined, true).catch((err: unknown) => {
        reportNavigationFailure(err, currentPath.peek())
        throw err
      })
      if (outcome.action === 'redirect') {
        await applyRedirect(outcome.target, true, 0)
        return
      }
      // A stale loader chunk: reported, the data stays (a reload is the next navigation's job).
      if (outcome.action === 'threw') return reportNavigationFailure(outcome.error, currentPath.peek())
      if (outcome.action !== 'continue') return
      // The resource disappeared since the page loaded → not-found state.
      if (to._loaderNotFound === true) loaderNotFound.set(to.path)
      // Wake loader-bearing depthEntries so route components re-render with
      // the fresh data (same tick mechanism the SWR background path uses).
      loadingSignal.update((n) => n + 1)
      loadingSignal.update((n) => n - 1)
    },

    activeTab: () => tabCtl?.active(),

    async selectTab(name: string) {
      if (tabCtl === null) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon Router] selectTab(${JSON.stringify(name)}): this router has no \`tabs\` — pass \`createRouter({ tabs: routerTabs([...]) })\`.`,
          )
        }

        return 'cancelled'
      }
      const next = tabCtl.select(name)
      if (next === null) return 'cancelled'
      if (next === 'committed') return 'committed'

      return navigate(next[0], false, 0, { tabPlan: next[1] })
    },

    tabStack: (name: string) => tabCtl?.stack(name) ?? [],

    withTab: (name: string, render: () => VNodeChild) =>
      tabCtl !== null ? tabCtl.withTab(name, render, router) : render(),

    _tabRoute: (name: string) => tabCtl?.route(name) ?? currentRoute(),

    invalidateLoader(keyOrPredicate?: string | ((key: string) => boolean)) {
      if (!keyOrPredicate) {
        // Invalidate all
        router._loaderCache.clear()
        router._loaderInflight.clear()
        return
      }
      const matches =
        typeof keyOrPredicate === 'string' ? (key: string) => key === keyOrPredicate : keyOrPredicate
      for (const store of [router._loaderCache, router._loaderInflight]) {
        for (const key of [...store.keys()]) {
          // The caller's key: without the loader id `storeKeyOf` put in front.
          if (matches(key.slice(key.indexOf(':') + 1))) store.delete(key)
        }
      }
    },

    destroy() {
      if (_suppressTimer !== undefined) clearTimeout(_suppressTimer)
      if (_popstateHandler) window.removeEventListener('popstate', _popstateHandler)
      if (_hashchangeHandler) window.removeEventListener('hashchange', _hashchangeHandler)
      if (isClient && _prevScrollRestoration !== null) {
        window.history.scrollRestoration = _prevScrollRestoration
      }
      if (_devAnchorWarn) document.removeEventListener('click', _devAnchorWarn)
      // A navigation still in its guards ends here: with the list empty the rest would count as passed.
      _navGen++
      memEntries.length = 0
      guards.length = 0
      afterHooks.length = 0
      // Release beforeunload for any remaining blockers
      removeRouterUnloadBlockers(router)
      router._blockers.clear()
      componentCache.clear()
      router._loaderData.clear()
      router._loaderDataKeys.clear()
      router._loaderCache.clear()
      router._loaderInflight.clear()
      router._abortController?.abort()
      router._abortController = null
      // Clear global ref so stale router doesn't survive in SSR or re-creation
      if (_activeRouter === router) _activeRouter = null
      if (_navOwner === router) _navOwner = null
      if (process.env.NODE_ENV !== 'production' && isClient) {
        const g = globalThis as Record<string, unknown>
        if (g.__pyreon_hmr_swap__ === router._hmrSwap) {
          delete g.__pyreon_hmr_swap__
        }
      }
    },

    _resolve: (rawPath: string) => resolveRoute(rawPath, routes),

    // Dev-only HMR coordinator — see RouterInstance._hmrSwap JSDoc.
    // Gated to dev+browser so it's tree-shaken from production bundles.
    ...(process.env.NODE_ENV !== 'production' && isClient
      ? {
          _hmrSwap(id: string, mod: unknown): boolean {
            const m = mod as { default?: ComponentFn; validateSearch?: unknown } | ComponentFn | null
            // A lazy `validateSearch` from the edited module replaces the
            // cached one, and the route on screen re-validates (#5085).
            const nextValidator = typeof m === 'object' && m !== null ? m.validateSearch : undefined
            if (typeof nextValidator === 'function') {
              let refreshed = false
              for (const record of routeAtPath().matched) {
                const raw = record.component
                const state = _lazySearchState(record)
                if (state === undefined || !isLazy(raw) || !raw._hmrId || !_hmrIdMatches(raw._hmrId, id)) continue
                state.set(nextValidator as SearchValidator)
                refreshed = true
              }
              if (refreshed) validatorsVersion.update((n) => n + 1)
            }
            const next: ComponentFn | undefined =
              typeof m === 'function' ? m : (m?.default ?? undefined)
            // No default export in the fresh namespace (named-only edit, or
            // the module no longer exports a component) — let the plugin
            // fall back to an automatic reload rather than blank the route.
            if (typeof next !== 'function') return false

            const matched = routeAtPath().matched
            let changed = false
            for (const record of matched) {
              const raw = record.component
              if (!isLazy(raw) || !raw._hmrId) continue
              if (!_hmrIdMatches(raw._hmrId, id)) continue
              componentCache.set(record, next)
              router._erroredChunks.delete(record)
              changed = true
            }
            // Bump `viewTick` (never the loading counter) so `RouterView`'s
            // `depthEntry` computed re-emits. `depthEntry`'s `equals` compares `comp` identity, so only the
            // depth whose component actually changed re-renders — every
            // other depth (layout, siblings) stays mounted, signals intact.
            if (changed) viewTick.update((n) => n + 1)

            return changed
          },
        }
      : {}),
  }

  // This (newest) client router owns browser-history restoration for
  // cancelled traversals — see `_navOwner`.
  if (_popstateHandler || _hashchangeHandler) _navOwner = router

  // Initial route is resolved synchronously; its guard pipeline starts on the
  // next microtask at the latest (so guards registered with `router.beforeEach()`
  // right after `createRouter` are included), and `isReady()` resolves once it
  // has settled — including a redirect it triggered.
  queueMicrotask(() => {
    const ready = () => {
      if (router._readyResolve) {
        router._readyResolve()
        router._readyResolve = null
      }
    }
    startInitialNavigation().then(ready, ready)
  })

  // Expose the HMR coordinator on globalThis so `@pyreon/vite-plugin`'s
  // injected `import.meta.hot.accept` handler can reach it WITHOUT importing
  // `@pyreon/router` (zero import coupling — same pattern as the perf-harness
  // counter sink). Last router wins; single-router apps (the norm, every
  // `@pyreon/zero` app) are unaffected. Dev+browser only.
  //
  // Never a MEMORY router: its routes are not the page's (a component
  // workbench's preview, an embedded widget, a test), and claiming the hook
  // took route-component HMR away from the page's own router — every edit then
  // fell back to a full reload.
  if (process.env.NODE_ENV !== 'production' && isClient && router._hmrSwap && !memory) {
    // `_hmrSwap` closes over `currentRoute`/`componentCache`/`loadingSignal`
    // (not `this`), so the raw reference is safe to expose and to compare by
    // identity on `destroy()`.
    ;(globalThis as Record<string, unknown>).__pyreon_hmr_swap__ = router._hmrSwap
  }

  return router as unknown as Router<TNames>
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Match a lazy route's `_hmrId` (emitted by `@pyreon/zero`'s fs-router as the
 * absolute route-file path) against the module id `@pyreon/vite-plugin`'s
 * accept handler reports. Both are absolute paths to the same file but may
 * differ in query suffix (`?t=…`, `?v=…`) or, in some Vite setups, a `/@fs`
 * prefix. Strip queries, then accept exact equality OR a suffix match on the
 * longer path — route-file paths are unique within an app so suffix matching
 * can't cross-fire. A miss makes `_hmrSwap` return false → the plugin falls
 * back to an automatic reload (correct, just not in-place), so a too-strict
 * match degrades safely rather than swapping the wrong component.
 */
function _hmrIdMatches(recordId: string, incomingId: string): boolean {
  const a = recordId.split('?')[0] ?? recordId
  const b = incomingId.split('?')[0] ?? incomingId
  if (a === b) return true

  return a.length >= b.length ? a.endsWith(b) : b.endsWith(a)
}

function resolveNamedPath(
  name: string,
  params: Record<string, string>,
  query: Record<string, string>,
  index: Map<string, RouteRecord>,
): string {
  const record = index.get(name)
  if (!record) {
    if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon Router] Unknown route name "${name}". ` +
          `Available names: ${[...index.keys()].join(', ') || '(none)'}. Falling back to "/".`,
      )
    }

    return '/'
  }
  let path = buildPath(record.path, params)
  const qs = Object.entries(query)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  if (qs) path += `?${qs}`

  return path
}

/** Normalize a base path: ensure leading `/`, strip trailing `/`. */
function normalizeBase(raw: string): string {
  if (!raw) return ''
  let b = raw
  if (!b.startsWith('/')) b = `/${b}`
  if (b.endsWith('/')) b = b.slice(0, -1)

  return b
}

/** Strip the base prefix from a full URL path. Returns the app-relative path. */
function stripBase(path: string, base: string): string {
  if (!base) return path
  if (path === base || path === `${base}/`) return '/'
  if (path.startsWith(`${base}/`)) return path.slice(base.length)

  return path
}

/** Normalize trailing slash on a path according to the configured strategy. */
function normalizeTrailingSlash(path: string, strategy: 'strip' | 'add' | 'ignore'): string {
  if (strategy === 'ignore' || path === '/') return path
  // Split off query string + hash so we only touch the path portion
  const qIdx = path.indexOf('?')
  const hIdx = path.indexOf('#')
  const endIdx = qIdx >= 0 ? qIdx : hIdx >= 0 ? hIdx : path.length
  const pathPart = path.slice(0, endIdx)
  const suffix = path.slice(endIdx)
  if (strategy === 'strip') {
    return pathPart.length > 1 && pathPart.endsWith('/') ? pathPart.slice(0, -1) + suffix : path
  }
  // strategy === "add"
  return !pathPart.endsWith('/') ? `${pathPart}/${suffix}` : path
}

/**
 * Resolve a relative path (starting with `.` or `..`) against the current path.
 * Non-relative paths are returned as-is.
 */
function resolveRelativePath(to: string, from: string): string {
  if (!to.startsWith('./') && !to.startsWith('../') && to !== '.' && to !== '..') return to

  // Split current path into segments, drop the last segment (file-like resolution)
  const fromSegments = from.split('/').filter(Boolean)
  fromSegments.pop()

  const toSegments = to.split('/').filter(Boolean)
  for (const seg of toSegments) {
    if (seg === '..') {
      fromSegments.pop()
    } else if (seg !== '.') {
      fromSegments.push(seg)
    }
  }

  return `/${fromSegments.join('/')}`
}

/**
 * Internal-nav-only sanitizer: returns a same-origin path, or `/` for anything
 * else (a cross-origin URL, an authority-delimiter prefix that introduces a host
 * — `//host` and equally `\\host` / `/\host` / `\/host`, since the URL parser
 * reads `\` as `/` there — or a non-http(s) scheme).
 * Used by the same-origin call sites (route-config redirects, `push`/`replace`
 * of a string path) that navigate WITHIN the router. Redirect-TARGET application
 * (which may legitimately be cross-origin) goes through `applyRedirect` instead.
 * Shares its classification with the SSR handler via `classifyRedirectTarget` —
 * it DELEGATES rather than re-deriving a policy, which is what keeps the two in
 * step. A second hand-rolled prefix test here is how the client and the server
 * would come to disagree about what counts as off-origin.
 */
function sanitizePath(path: string): string {
  const c = classifyRedirectTarget(path)
  return c.kind === 'internal' ? c.url : '/'
}

export { isLazy }

import { createContext, onUnmount, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { batch, computed, isClient, signal, untrack } from '@pyreon/reactivity'
import {
  _address,
  _holdsInstance,
  _lasting,
  _lastingWith,
  _onPopstate,
  _writeHistory,
  type Holder,
  type WithUsers,
} from '@pyreon/reactivity/internal'
import { SizedMap } from '@pyreon/sized-map'
import {
  buildNameIndex,
  buildPath,
  notFoundAt,
  resolveLoaderNotFound,
  resolvePage,
  isInPlaceReplace,
  leftRecords,
  _readAddress,
  staysMounted,
} from './match'
import { addressOf, loaderContext, type LoaderSource } from './loader-context'
import { callLoader } from './run-loader'
import { hasLoader, lacksData, setLoaderData, storeAnswer } from './loader-data-store'
import { _lifeOf } from './life'
import { isStaleChunk, loadWithRetry } from './stale-chunk'
import { encodeQueryKeys } from './query-keys'
import type { LoaderKeying } from './query-read-keys'
import type { ServerData, ServerDataHost } from './server-data'
import { isNotFoundError } from './not-found'
import { classifyRedirectTarget, getRedirectInfo, redirect as throwRedirect } from './redirect'
import { ScrollManager } from './scroll'
import { viewScopeOf } from './tab-context'
import type { TabController, TabPlan } from './tabs'
import { classifyHref } from './typed-routes'
import {
  type AfterEachHook,
  type Blocker,
  type BlockerFn,
  type HeldBlocker,
  type BlockerOptions,
  type ComponentFn,
  type GuardNotFoundHost,
  type GuardNotFoundState,
  type GuardStepOutcome,
  type InitialNavigationOutcome,
  isLazy,
  type LazyComponent,
  _pendingSearches,
  type InferSearch,
  type AnyLoaderContext,
  type NavigationGuard,
  type NavigationGuardResult,
  type NavigateOptions,
  type NavigationResult,
  type Refusal,
  type ResolvedRoute,
  type RouteMiddlewareContext,
  type RouteMeta,
  type RouteRecord,
  type Router,
  type RouterInstance,
  type RouterOptions,
  type RouteSearch,
} from './types'

type LoadOutside = <T>(load: () => Promise<T>) => Promise<T>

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

type StepAnswer = Exclude<GuardStepOutcome, { action: 'threw' }>

/** A step of a navigation: a guard, or route middleware. Where it stands: see `GuardStepOutcome`. */
interface Step {
  fn: { name: string }
  call: () => unknown
  pos?: number
  nth?: number
  isMiddleware?: boolean
}

/** What the steps of one navigation share. */
interface Walk {
  /** Its turn (`_navGen`). */
  gen: number
  from: ResolvedRoute
  /** It loads the first page. */
  isFirst: boolean
  /** Who has been asked: a global guard, or a record for all its `beforeLeave`. */
  asked: Set<GlobalGuard | RouteRecord>
  /** How many global guards have been. */
  nth: number
}

/** A field that holds a function, a list of them, or none. A copy: an entry may leave the list while it runs. */
const listOf = <T>(field: T | T[] | undefined): T[] => (Array.isArray(field) ? [...field] : field ? [field] : [])

/** Whether a step says to go elsewhere. */
const isRedirect = (answer: ResolvedRoute | GuardStepOutcome | null): boolean => answer !== null && 'action' in answer && answer.action === 'redirect'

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

/**
 * `onBeforeRouteLeave` registered it, for a function with the text `_text`.
 * `_isLeft`: does a navigation ask it that these records go for, and that has asked `asked`? It takes out of `asked` what must
 * not count there.
 */
type GlobalGuard = NavigationGuard & {
  _text?: string
  _isLeft?: (left: RouteRecord[], asked: Set<unknown>, guards: GlobalGuard[]) => boolean
}

/** Development: `wrapper` appears under the name of the guard it wraps, or of the hook that wrapped it. */
function nameAfter(wrapper: NavigationGuard, guard: NavigationGuard, hook: string): void {
  Object.defineProperty(wrapper, 'name', { value: guard.name || hook })
}

/** A router path without its fragment: what a data request and a document load send. */
function hrefOf(path: string): string {
  return path.split('#', 1)[0]!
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
    if (href.includes('#') && href !== loc.href) _writeHistory('replaceState', w.history.state, href)
    loc.reload()
  } else if (replace) loc.replace(href)
  else loc.assign(href)
}

/**
 * Reload the page once for `path` (a stale chunk after a deploy, or a
 * revalidate the server refused, `server-data.ts`); `false` when this tab
 * already did within a minute (reloading again would come back to the same
 * answer: show the error instead of reloading forever). `href`: this address,
 * with the fragment that is wanted.
 */
export function reloadOnce(path: string, href?: string): boolean {
  const w = isClient ? window : undefined
  if (w === undefined) return false
  try {
    const key = 'pyreon:router:stale-reload'
    const page = hrefOf(path)
    const prev = JSON.parse(w.sessionStorage.getItem(key) ?? 'null') as { path?: string; at?: number } | null
    if (prev?.path === page && typeof prev.at === 'number' && Date.now() - prev.at < 60_000) return false
    w.sessionStorage.setItem(key, JSON.stringify({ path: page, at: Date.now() }))
  } catch {
    return false
  }
  loadDocument(href ?? w.location.href, true)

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

/** A load of the page on the screen, beside the navigations. */
interface Refresh {
  /** The page it is for. */
  to: ResolvedRoute
  /** Ends the request for the data on the server. */
  ac: AbortController
  /** The records whose loaders it runs, each with what ends that one. */
  loads: Map<RouteRecord, AbortController>
  /** The server has answered, and had data. When it had none, that is for the whole page, and says nothing of another one with the same layout. */
  hasData?: boolean
  /** The one that took its place at another address, and what failed there. */
  again?: Promise<false | unknown[]>
}

/** A record whose data only the server has: this router has to ask for it. */
const isRemote = (record: RouteRecord): boolean => !!record.hasServerLoader && typeof record.serverLoader !== 'function'

/** The trailing, rarely-set arguments of one `navigate()` call. */
interface NavigateCall {
  fromBrowser?: boolean
  tabPlan?: TabPlan
  options?: NavigateOptions & { _isAgain?: boolean }
  /**
   * A redirect of the first page led here, so it loads the first page, too.
   * Only the document loads on that way are counted, so that they come to an
   * end (`server-data.ts`).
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

/** The tab a hook call sits inside, when its router has tabs. */
const tabScopeOf = (router: Router): string | null => viewScopeOf(router).tab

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
  if (router?._destroyed) router._enter()
  // A server never reads the slot, so it never holds a request's router either.
  if (isClient) {
    _activeRouter = router
    _address.trigger()
  }
}

// How a URL cell (`@pyreon/url-state`) finds its router, the way every hook
// does. A way to look, never a router, so on a server nothing of one request is
// reachable from another.
_address.set(resolveRouter)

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
 * The walk over guards and blockers (`list`), which can wait between two of them,
 * in rounds. No entry is asked twice, nor one that is in `asked` already.
 *
 * - Round 1 asks everyone registered at the start, except an entry that is
 *   removed before its turn.
 * - A further round asks everyone registered when it begins, also one that is
 *   removed meanwhile: a component that registers its guards again whenever one
 *   of them runs would otherwise replace the later ones before every turn.
 * - The walk ends when nobody is left to ask, or, from round 2 on, when no more
 *   are left than were asked in this round and are gone: those stand in for
 *   entries that have answered (a guard that installs its own successor). An
 *   entry that somebody has taken out of `asked` meanwhile is no such one.
 *
 * Entries that keep adding more are an error after ten rounds, which refuses
 * the navigation.
 */
function* eachOnce<T>(list: () => Iterable<T>, asked: Set<unknown> = new Set()): Generator<T, void> {
  const toAsk = (): T[] => [...new Set(list())].filter((entry) => !asked.has(entry))
  const isGone = (entry: T): boolean => ![...list()].includes(entry)
  for (let round = 1; round <= 10; round++) {
    const turn = toAsk()
    for (const entry of turn) {
      if (round === 1 && isGone(entry)) continue
      asked.add(entry)
      yield entry
    }
    const open = toAsk().length
    if (open === 0 || (round > 1 && open <= turn.filter((entry) => asked.has(entry) && isGone(entry)).length)) return
  }
  throw new Error(
    '[Pyreon] The navigation was cancelled: its guards or blockers keep adding more of them. Register each one once, not inside another one.',
  )
}

/**
 * In-component guard: called before the route that the component belongs to is
 * left, by the rule of `beforeLeave`: in a layout not for another page inside
 * it, unless its loader's key changes with that page. A layout is asked for
 * another value of its own param even when its key stays. Who is on the screen
 * and goes away is asked once in a navigation, also when a not-found page or
 * an error page comes instead of the page that was asked for.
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
  // The record in whose component this is.
  const scope = viewScopeOf(router)
  const own = (scope.tab === null ? router.currentRoute() : router._tabRoute(scope.tab)).matched[scope.depth - 1]

  // One registration for all the runs of a body that runs again (the compat layers), so a navigation asks it once. A function that
  // the body writes is a new one in every run: it is known by its text, and two of one text by their order.
  const text = String(guard)

  return _lasting(text, guard, (now) => {
    const wrappedGuard: GlobalGuard = async (to, from) => leaveAnswer(await now()(to, from), guard, 'onBeforeRouteLeave', from)
    /** What the last navigation has asked, and at that time: the function, and how many there were of its text. */
    let walk: Set<unknown> | undefined
    let last: NavigationGuard
    let count: number
    wrappedGuard._text = text
    wrappedGuard._isLeft = (left, asked, guards) => {
      if (own ? !left.includes(own) : left.length === 0) return false
      walk = asked
      const beside = guards.filter((one) => one._text === text).length
      // The last run brought another one of this text, and may have put it before this one: nobody knows which has been asked.
      if (last !== now() && beside > count) asked.delete(wrappedGuard)
      if (!asked.has(wrappedGuard)) {
        last = now()
        count = beside
        // It is a question of its own, and stands in for no guard that has answered and is gone (`eachOnce`).
        for (const one of asked) if (typeof one === 'function' && !guards.includes(one as GlobalGuard)) asked.delete(one)
      }

      return true
    }
    if (process.env.NODE_ENV !== 'production') nameAfter(wrappedGuard, guard, 'onBeforeRouteLeave')
    const unregister = router.beforeEach(wrappedGuard)
    const remove = (): void => {
      // Nor does another one stand in for it.
      walk?.delete(wrappedGuard)
      unregister()
    }
    onUnmount(remove)

    return remove
  })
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
 * // later: blocker.dispose()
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
// `dispose()` (idempotent: a Set delete, so a double remove cannot evict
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

export function useBlocker(fn: BlockerFn, options?: BlockerOptions): Blocker {
  return _lastingWith(useBlocker, { fn, options }, makeBlocker)
}

function makeBlocker(given: { fn: BlockerFn; options: BlockerOptions | undefined }): Blocker {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )
  // Its own function: two that got the same one are two blockers, and the end of one leaves the other.
  const own: HeldBlocker = (to, from) => given.fn(to, from)
  // The router only knows this name, so an app without a blocker does not carry what listens to the end of the page.
  own._end = () => removeUnloadBlocker(entry)
  router._blockers.add(own)
  const entry: UnloadBlocker = {
    fn: own,
    router,
    get beforeUnload() {
      return given.options?.beforeUnload
    },
  }
  addUnloadBlocker(entry)

  const remove = () => {
    router._blockers.delete(own)
    removeUnloadBlocker(entry)
  }

  // Auto-remove when the component that called useBlocker unmounts
  onUnmount(() => remove())

  return { dispose: remove }
}

/**
 * Options of {@link useIsActive}.
 */
export interface UseIsActiveOptions {
  /** `/admin` matches `/admin` alone, not `/admin/users` (default `false`). */
  exact?: boolean
}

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
 * const isExact = useIsActive("/admin", { exact: true }) // only /admin
 *
 * <div class={isAdmin() ? "active" : ""}>Admin</div>
 * <Show when={isAdmin()}><Badge>Active</Badge></Show>
 * ```
 */
export function useIsActive(path: string, { exact = false }: UseIsActiveOptions = {}): () => boolean {
  const router = resolveRouter()
  if (!router)
    throw new Error(
      '[Pyreon] No router installed. Wrap your app in <RouterProvider router={router}>.',
    )

  // The names to compare, read once. A `:param` takes every name.
  const names = segmentsOf(path).map((name) => (name.startsWith(':') ? null : _readAddress(name, true)))

  return () => {
    const current = segmentsOf(router.currentRoute().path)
    if (exact || names.length === 0 ? current.length !== names.length : current.length < names.length) return false

    // By segment: /admin is active on /admin/users, and not on /admin-panel.
    return names.every((name, i) => name === null || name === current[i])
  }
}

const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean)

/**
 * The search of the current page as its route's `search` reads it: typed and
 * checked. Reactive: it follows every change of the address, and the page
 * stays mounted while only its search changes.
 *
 * It only reads. To write one key, use a URL cell (`useUrlState` of
 * `@pyreon/url-state`); to go to another search, a `<Link>` or `router.push`.
 *
 * @example
 * ```tsx
 * export const search = defineSearch(s.object({ page: s.coerce.number().int().min(1).default(1), q: s.string().default('') }))
 *
 * export default function Orders() {
 *   const current = useSearch<typeof search>()
 *   return <p>Page {current().page}</p>
 * }
 * ```
 */
export function useSearch<S = Record<string, unknown>>(): () => InferSearch<S> {
  return _lasting(useSearch, null, makeSearch) as () => InferSearch<S>
}

function makeSearch(): () => Record<string, unknown> {
  const router = _getRouter()
  // Structural sharing: a change of a parameter outside the route's `search`
  // gives the same object again, so its readers do not run.
  let prev: Record<string, unknown> | null = null

  return () => {
    const next = router.currentRoute().search ?? {}
    if (!prev || !shallowEqual(prev, next)) prev = next

    return prev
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
 * Read data accumulated by route middleware. It stays where it was made: after
 * the first page of a server-rendered app it holds what the browser's own run
 * wrote. What the page shows comes from a `loader`.
 *
 * @example
 * ```ts
 * // In middleware:
 * const region: RouteMiddleware = (ctx) => {
 *   ctx.data.region = regionOf(ctx.to.path)
 * }
 *
 * // In component:
 * const data = useMiddlewareData()
 * const region = () => data().region as string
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

/** `resetScope()`: at module level, because a function made in `createRouter` would keep the router. */
const resetRouter: Holder<RouterInstance> = (kit, router) => kit.router(router)

// Compile-time feature flag `globalThis.__PYREON_ROUTER_LOADERS__`: defining
// it `false` compiles the loader engine (cache, in-flight dedup, SWR, the
// server-loader single-fetch) OUT of the bundle, and components.tsx drops the loader
// render path (PendingLoader, the data provider, link prefetch) — about 3.2 KB gz. Unset means ON,
// so an app that never defines it behaves exactly as before. @pyreon/zero
// defines it in production builds from its route scan (true or false — either
// value folds the guards away).
//
// The check is written out at each use site instead of being read into a
// local: esbuild and Bun do not fold a define through a local alias, so an
// aliased flag would silently keep the engine in their bundles.
//
// `globalThis.__PYREON_ROUTER_TITLES__` is the same for the titles of routes (titles.ts, about 0.45 KB gz).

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
  const guards: GlobalGuard[] = [...(opts.beforeEach ?? [])]
  const afterHooks: AfterEachHook[] = [...(opts.afterEach ?? [])]
  const scrollManager = new ScrollManager(scrollBehavior)

  // Navigation generation counter — cancels in-flight navigations when a newer
  // one starts. Prevents out-of-order completion from stale async guards.
  let _navGen = 0
  /** `_cancel` ran, or `_visit` loads the `first` page: while the initial gate is shut, no page is on screen. */
  let _isEmptied: boolean | 'first' = false
  /** The turn of the last navigation that ended with none after it: none runs while it is `_navGen`. */
  let _idleGen = 0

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

  /** The path of a document's address: without the base, and without a fragment. */
  const pathOf = ({ pathname, search }: Location | URL): string => stripBase(pathname, base) + search

  const getInitialLocation = (): string => {
    if (memory) return memEntries[memIdx]!.path
    // SSR: use explicitly provided url (strip base if present)
    if (opts.url) return stripBase(opts.url, base)
    if (!isClient) return '/'
    if (mode === 'history') return pathOf(window.location)
    const hash = window.location.hash

    return hash.startsWith('#') ? hash.slice(1) || '/' : '/'
  }

  const getCurrentLocation = (): string => {
    if (!isClient) return currentPath()
    if (mode === 'history') return pathOf(window.location)
    const hash = window.location.hash

    return hash.startsWith('#') ? hash.slice(1) || '/' : '/'
  }

  // ── Signals ───────────────────────────────────────────────────────────────

  const currentPath = signal(normalizeTrailingSlash(getInitialLocation(), trailingSlash))
  /** Bumped when a lazy `search` resolves: `currentRoute` reads its search again. */
  const searchVersion = signal(0)
  /** The document is on its way out: reloaded for a stale chunk, or sent to another site (per instance, never module state). */
  let isLeaving = false
  /** Why the initial navigation failed (RouterView renders a visible error state). */
  const initialError: RouterInstance['_initialError'] = signal(null)
  /**
   * Set while nothing the initial navigation's pipeline approved is on screen
   * (it is pending, or it refused): RouterView renders nothing of the route and
   * `currentRoute()` exposes only the URL. See "Initial navigation" below.
   */
  const initialGate = signal(false)

  /** Is `path` the URL `at` (a normalised one): path and query, the hash aside? */
  function isUrl(path: string, at: string): boolean {
    return hrefOf(normalizeTrailingSlash(path, trailingSlash)) === hrefOf(at)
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
  const reloadForStaleChunk = (path: string, href?: string): boolean => {
    const started = reloadOnce(path, href)
    if (started) isLeaving = true
    return started
  }

  /**
   * Load the matched chain's lazy `search` schemas (#5085); `null` when there
   * is none to load (the synchronous common case). A chunk that fails rejects
   * the promise (the lazy search drops the failed load, so a later attempt
   * retries). The route on screen reads its search again only when one of ITS
   * schemas loaded (a prefetch of another route does not re-run
   * `currentRoute()` readers).
   */
  function loadSearches(matched: readonly RouteRecord[]): Promise<void> | null {
    const pending = _pendingSearches(matched)
    if (pending.length === 0) return null

    // The same retry policy as RouterView's lazy component load.
    return Promise.all(pending.map((record) => loadWithRetry(record.search!._defineSearch.load!))).then(() => {
      const shown = untrack(() => routeAtPath()).matched
      if (pending.some((record) => shown.includes(record))) searchVersion.update((n) => n + 1)
    })
  }

  /**
   * The ONE preparation every pipeline runs on its target before middleware,
   * guards or loaders (`navigate` and the initial navigation): load its lazy
   * schemas and resolve it again with them, in place: a schema that refuses
   * the address makes it the not-found page. `null` when there is nothing to
   * load; otherwise the error when a schema's chunk failed.
   */
  function prepareRoute(to: ResolvedRoute, path: string): Promise<true | { error: unknown }> | null {
    const loading = loadSearches(to.matched)
    if (loading === null) return null

    return loading.then(
      () => {
        Object.assign(to, resolvePage(path, routes))

        // A refused search shows another route, whose own may be lazy too.
        return prepareRoute(to, path) ?? (true as const)
      },
      (error: unknown) => ({ error }),
    )
  }

  /**
   * A preparation step failed (a schema's chunk did not load): the
   * navigation fails and NOTHING commits — the route on screen stays. A stale
   * chunk after a deploy (outside a cold start) loads the target as a
   * document instead, so the server serves the new build and gates it; the
   * lazy search dropped its failed load, so the next attempt runs the whole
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
      if (url.origin === window.location.origin) {
        // The router's one way out of the SPA (`applyRedirect` → `loadDocument`),
        // `replace` honoured. The navigation counts as committed, so a traversal
        // does not undo the URL the load is going to.
        const own = (at: Location | URL): string => normalizeTrailingSlash(pathOf(at), 'strip')
        if (own(url) !== own(window.location)) return applyRedirect(url.href, replace, depth + 1)
        // The document has this address already (its own, or Back/Forward moved
        // it), written with or without the slash at its end: once a minute, or a
        // page that comes here on every start would reload for ever.
        if (reloadForStaleChunk(path, url.href)) {
          // This document is leaving: no page is loaded into it any more.
          router._onIdle = undefined

          return 'committed'
        }
      }
    }

    return navigationFailed(error, path, coldStart, 'preparation')
  }

  /**
   * A navigation failed and is cancelled: reported once. Nothing approved is
   * on screen yet (the initial gate is shut, nothing committed): when it is
   * the first one (a navigation to the URL on screen loads the first page, too),
   * or the first one has failed as well, the error state shows too. Not while the first page is still undecided:
   * that page is asked for again (`endNavigation`).
   */
  function navigationFailed(error: unknown, path: string, coldStart: boolean, kind: FailureKind): 'cancelled' {
    if (isClient && _commitCount === 0 && initialGate.peek() && (coldStart || initialError.peek())) firstNavigationFailed(error, path, coldStart, kind)
    else reportNavigationFailure(error, path, kind)

    return 'cancelled'
  }

  /**
   * A guard or route middleware threw on a navigation (#5103). On the client
   * a stale chunk (zero emits a lazy page's `guard` as a thunk over the
   * page's dynamic import) leaves through the same document load as a stale
   * `search` chunk; any other throw is reported (`onError`, the dev
   * console; on the first navigation with the error state) and the
   * navigation is cancelled. A guard's `notFound()` throw is control flow, not
   * a failure: it cancels quietly (`redirect()` never gets here in the browser,
   * see `runSteps`). On the server a guard's throw cancels and a middleware's
   * rejects, as before (the initial navigation fails closed, see `initialThrow`).
   */
  function stepThrew(
    error: unknown,
    path: string,
    coldStart: boolean,
    replace: boolean,
    depth: number,
  ): NavigationResult | Promise<NavigationResult> {
    if (isClient && isStaleChunk(error)) return preparationFailed(error, path, coldStart, replace, depth)
    if (isClient && !isNotFoundError(error)) {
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
   * (the router's initial pipeline, `_visit`, or a navigation that superseded
   * them). A stale chunk on the way to the first page (`coldStart`: the URL on
   * screen, or the final target of its redirects) reloads the document once
   * per path per minute; otherwise the app hears of it (`onError`, the dev
   * console) and RouterView renders the error state for the LATEST failure.
   */
  function firstNavigationFailed(error: unknown, path: string, coldStart: boolean, kind?: FailureKind): void {
    if (isLeaving) return
    if (coldStart && isStaleChunk(error) && reloadForStaleChunk(path)) return
    reportNavigationFailure(error, path, kind)
    initialError.set({ error, path })
  }

  /**
   * The ONE reporter of a failed navigation: one the router gives up on (its
   * code did not load, a guard threw, a Back/Forward step threw), a failed
   * `revalidate()`, and one the framework starts and nobody awaits
   * (`_reportFailure`: a Link click, a locale switch, a
   * Form redirect). `onError` hears of it, else the console (in production
   * too: an error nobody reports is a click that silently did nothing,
   * #5130).
   */
  function reportNavigationFailure(error: unknown, path: string, kind: FailureKind = 'unawaited'): unknown {
    if (process.env.NODE_ENV !== 'production') {
      // Constant format strings only: the path and error are arguments, never
      // part of the format (a path containing `%s` would otherwise reformat).
      // oxlint-disable-next-line no-console
      if (kind !== 'unawaited' || !onError) console.error(FAILURE_MESSAGES[kind], path, error)
    } else if (!onError) {
      // oxlint-disable-next-line no-console
      console.error(error)
    }

    return onError?.(error, resolvePage(path, routes))
  }

  // Loader-not-found state: the pathname whose loaders threw `notFound()`
  // ("matched route, missing resource"). While it equals the current path the
  // route resolves to the not-found fallback chain, so SSR (status 404), the
  // hydrating client (seeded from the loader-data blob) and client navigation
  // all render the SAME chain. Written only by commitNavigation, preloadRoute,
  // prefetch, revalidate and hydrateLoaderData; the next commit overwrites it.
  const loaderNotFound = signal<string | null>(null)
  /** `_guardNotFound`: a signal too, because the same path can be refused by another guard, or approved. */
  const guardPage = signal<GuardNotFoundState | undefined>(undefined)
  /**
   * `path` resolved; while a guard's `notFound()` denied it (#5114,
   * `_guardNotFound`), its not-found page, so the render, the loaders and a
   * hydrating browser all see that page. The slash at the end is as in
   * `currentRoute().path`: what a loader or a guard answered is kept for that.
   */
  function resolveAt(path: string, g = guardPage.peek()): ResolvedRoute {
    const r = resolvePage(normalizeTrailingSlash(path, trailingSlash), routes)

    return g?.path === r.path ? resolveLoaderNotFound(r, routes, g) : r
  }
  /** `r`, or its not-found page when a loader has said that there is nothing (`isMissing`). One that is a not-found page already stays. */
  const pageOf = (r: ResolvedRoute, isMissing: boolean | undefined): ResolvedRoute => (isMissing && !r.isNotFound ? resolveLoaderNotFound(r, routes) : r)
  /** The route at the current path, approved or not (the router's own reads). */
  const routeAtPath = computed<ResolvedRoute>(() => {
    // A lazy `search` that loaded: the route on screen reads its search again.
    searchVersion()
    const r = resolveAt(currentPath(), guardPage())

    return pageOf(r, loaderNotFound() === r.path)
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
  /** The index of the entry the app shows, while a traversal away from it is in flight. */
  let _shownIdx = 0
  /** The address on screen after the router's last write, accepted or refused. Empty after a step of the browser. */
  let _ownHref = ''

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
      // The router's write for this entry may have been refused: again. Another
      // address stays, somebody has written more into it (`useUrlState`).
      if (window.location.href === _ownHref) syncBrowserUrl(currentPath.peek(), true)

      return
    }
    const target = normalizeTrailingSlash(getCurrentLocation(), trailingSlash)
    // A second step while the first is in flight: the app is still where it was before both.
    if (_pendingBrowserTarget === null) _shownIdx = _histIdx
    const samePlace = poppedIdx === _histIdx
    if (poppedIdx !== null) _histIdx = poppedIdx
    traverse(target, tabCtl?.parseStamp(window.history.state) ?? null, () => {
      // Guard / blocker / middleware refused the traversal — the app state
      // never changed, so put the BROWSER back where the app is. Only the
      // OWNING router writes the shared URL back (a stale instance that
      // missed its destroy() must not fight the live one over the stack).
      _histIdx = _shownIdx
      if (_navOwner !== router) return
      // Where the browser is now: a step to the same address was not told here.
      const at = readHistoryIdx()
      if (at !== null && at !== _shownIdx) {
        expectRestorePop()
        window.history.go(_shownIdx - at)
      } else if (at === null || samePlace || window.location.href === _ownHref) {
        // An entry of somebody else, or another address in the entry of the
        // app. After Back and Forward the entry is as it was.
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
  // Hash mode listens to both: `hashchange` alone says nothing of a step to an
  // entry with the hash that is on screen (after a write the browser refused),
  // and a tool that sets `location.hash` without a browser may tell only of
  // that one. A browser tells of a step with both, `popstate` first: the
  // `hashchange` for an address that is handled is no other step.
  let _told = ''
  const _popstateHandler: (() => void) | null =
    isClient && !memory
      ? () => {
          _told = window.location.href
          handleBrowserNav()
        }
      : null
  let _stopPopstate: (() => void) | null = null
  const _hashchangeHandler: (() => void) | null =
    isClient && mode === 'hash'
      ? () => {
          if (_told !== window.location.href) handleBrowserNav()
          _told = ''
        }
      : null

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
      _writeHistory('replaceState', { ...base0, __pyreonIdx: existing ?? 0, ...tabCtl?.stamp() }, window.location.href)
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
  // document bubble phase — `<Link>` calls `preventDefault()` on the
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
            `[Pyreon] internal <a href="${hrefAttr}"> triggers a full page reload — use <Link to="${hrefAttr}"> for client-side navigation. (Deliberate full-load link? add target/download, or data-allow-reload.)`,
          )
        }
      : null

  // FIFO-bounded — eviction handled by SizedMap.set on overflow. Cap mirrors
  // _loaderCache (via `maxCacheSize`); both caches grow under the same shape
  // of pathological input (unbounded distinct route records / loader keys).
  const componentCache = new SizedMap<RouteRecord, ComponentFn>({ maxEntries: maxCacheSize })
  /**
   * Navigations in flight: `pending()` / `useTransition()`. A COUNTER, and
   * nothing else: every increment has exactly one decrement (`navigate`'s
   * `finally`, the initial navigation's settle handlers).
   */
  const loadingSignal = signal(0)
  /**
   * The component cache changed (a lazy route component resolved or failed
   * for good, an HMR swap): RouterView's `depthEntry` re-emits. Separate from
   * `loadingSignal` because a re-render trigger bumped without a matching
   * decrement left `pending()` true for the page's life (#5109, and HMR
   * before it).
   */
  const viewTick = signal(0)

  // ── Navigation ────────────────────────────────────────────────────────────

  // `threw`: a guard or route middleware threw on a navigation (#5103).
  type GuardOutcome = GuardStepOutcome

  /**
   * The loads beside the navigations: a `revalidate()`, and the refresh of one `staleWhileRevalidate` record. The turn of each
   * is its number as a load (`router._loads`), below zero. It is for what was on the screen when it started, so a navigation
   * that is refused does not touch it. One that commits ends the loads of what it takes away (`endRefreshes`).
   */
  const refreshes = new Map<number, Refresh>()
  /** The last refresh that each record was in. */
  const lastRefresh = new WeakMap<RouteRecord, Refresh>()
  /** The last one that asked the server, until a page shows that was asked for later. */
  let lastAsked: Refresh | undefined
  /** What a refresh said to do with the page, and which one, until no navigation runs: the later one counts. */
  let whenIdle: { gen: number; act: () => unknown } | undefined
  /** The last navigation that started is one that a refresh asked for, or a redirect of it. */
  let isActing = false
  /** A refresh has said that there is nothing, while this navigation ran. */
  let gone: { gen: number; to: ResolvedRoute } | undefined

  /** A refresh of `records`. */
  function startRefresh(to: ResolvedRoute, records: RouteRecord[], since = ++router._loads): number {
    const refresh: Refresh = { to, ac: new AbortController(), loads: new Map(records.map((record) => [record, new AbortController()])) }
    refreshes.set(-since, refresh)
    for (const record of records) lastRefresh.set(record, refresh)

    return -since
  }

  /** `next` shows now: what stays of the page keeps its load. Without it every refresh ends. */
  function endRefreshes(next?: ResolvedRoute): void {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return
    if (!next) whenIdle = undefined
    if (lastAsked && next?._isAsked && next._since! > lastAsked.to._since!) lastAsked = undefined
    for (const [turn, refresh] of refreshes) {
      const { to, ac, loads } = refresh
      for (const [record, own] of loads) {
        if (next && isShown(record, to, next)) continue
        loads.delete(record)
        own.abort()
      }
      if (loads.size || (next && refresh === lastAsked && hasSome(to, next))) continue
      refreshes.delete(turn)
      ac.abort()
    }
    if (!next) return
    refreshAgain(next)
    askAgain(next)
  }

  /** The loaders of `records` run again, instead of serving the answer that is there or on its way. */
  function forgetAnswers(records: RouteRecord[], to: ResolvedRoute): void {
    for (const record of records) {
      if (!record.loader) continue
      const key = cacheKeyOf(record, to)
      if (key !== null) router._loaderCache.delete(key)
      router._loaderInflight.delete(flightKeyOf(record, to))
    }
  }

  /**
   * What stays (a layout, or the page with another query) shows what the navigation has loaded for it. When a refresh of it
   * started later than that load, and brought nothing for it, it loads again, for the address of now.
   */
  function refreshAgain(next: ResolvedRoute): void {
    const old = next.matched.filter((record, depth) => {
      const { to } = lastRefresh.get(record) ?? {}

      return to && !(router._loaderDataSince.get(record)! > to._since!) && !isShown(record, to, next) && staysMounted(to, next, depth)
    })
    if (!old.length) return
    const before = old.map((record) => lastRefresh.get(record)!)
    forgetAnswers(old, next)
    const again = loadInPlace({ _failures: [] }, old)
    for (const refresh of before) refresh.again = again
  }

  /** The server had no data for a page that has left, and a part of that one stays: it is asked once for the page that shows now. */
  function askAgain(next: ResolvedRoute): void {
    const refresh = lastAsked
    if (refresh?.hasData !== false || isPage(refresh.to, next)) return
    lastAsked = undefined
    if (hasSome(refresh.to, next)) refresh.again = loadInPlace({ _failures: [] }, [])
  }

  /**
   * What a refresh says to do with the page: to leave it (`redirect()`), or to load it as a document. It waits for the
   * navigation that runs, and nobody waits for it: a step of that navigation can be what waits for the refresh. When a
   * refresh has started that navigation, a refresh in one of its steps says the same again, and would for ever.
   */
  function afterRefresh(gen: number, to: ResolvedRoute, act: () => unknown, record?: RouteRecord): void {
    if (!(whenIdle && whenIdle.gen < gen) && (!isActing || router._busy() === 0)) whenIdle = { gen, act: () => isLast(gen, to, record) && act() }
    actNow()
  }

  /** The server has answered the refresh `gen`. */
  function answered(gen: number, to: ResolvedRoute, { action }: GuardOutcome): void {
    const refresh = refreshes.get(gen)
    if (!refresh || (refresh.hasData = action === 'continue' && !to._loaderNotFound)) return
    // A navigation that runs can bring a newer answer. So the server is asked at its end, and once, however many clicks come.
    if (!isPage(to)) whenIdle ??= { gen, act: () => askAgain(untrack(routeAtPath)) }
    actNow()
  }

  /** Once no navigation runs. Not in a document that is about to go. */
  function actNow(): void {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false || !whenIdle || isLeaving || router._busy() > 0) return
    const { act } = whenIdle
    whenIdle = undefined
    isActing = true
    act()
  }

  /** What `record` loads for `to` is what it shows at `now`, the page on the screen. */
  const isShown = (record: RouteRecord, to: ResolvedRoute, now?: ResolvedRoute): boolean => {
    if (hrefOf(now?._href ?? currentPath.peek()) === to._href) return true
    const at = now ?? untrack(routeAtPath)

    return at.matched.includes(record) && dataKeyOf(record, to) === dataKeyOf(record, at)
  }

  /** A record of one page is in the other, too. */
  const hasSome = (one: ResolvedRoute, other: ResolvedRoute): boolean => one.matched.some((record) => other.matched.includes(record))

  /** For the server the page of `to` is the one on the screen: at the same path, and each of its loaders there with the same data. */
  const isPage = (to: ResolvedRoute, now?: ResolvedRoute): boolean =>
    (now ?? untrack(routeAtPath)).path === to.path && to.matched.every((record) => !isRemote(record) || isShown(record, to, now))

  /** Nothing has ended the navigation, or the refresh, with this number. */
  const isTurn = (gen: number): boolean =>
    gen === _navGen || ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false && refreshes.has(gen))

  /**
   * What the refresh `gen` of `to` says is about the screen, and no load that started later has answered: what the loader of
   * `record` says is about that record, and without one it is the server's, about the whole page.
   */
  const isLast = (gen: number, to: ResolvedRoute, record?: RouteRecord, now?: ResolvedRoute): boolean => {
    if (!(record ? isShown(record, to, now) : isPage(to, now))) return false
    // An earlier answer does not take a later one away.
    if (!record && lastAsked?.hasData === false && lastAsked.to._since! > -gen) return false
    const asked = record ? [record] : to.matched.filter(isRemote)
    if (asked.length) return asked.some((one) => !(router._loaderDataSince.get(one)! > -gen))

    return !!lastAsked && !lastAsked.hasData
  }

  /** Whether an answer that is more than data (where to go, a failure, nothing found) counts. */
  const counts = (gen: number, to: ResolvedRoute, record?: RouteRecord): boolean =>
    gen === _navGen || (refreshes.has(gen) && isLast(gen, to, record))

  /**
   * Whether the turn of `gen`, a navigation or a refresh, is over for this answer. One thing
   * counts even then. A reset ends the turn also when the step itself resets
   * (a guard that finds the session gone, signs out and returns '/login'):
   * where to go counts, until the next navigation starts.
   *
   * Asked when a step has answered (`inTurn`), and again where the answer is
   * used: another navigation may have started in between.
   */
  const isOver = (gen: number, answer: ResolvedRoute | GuardOutcome | null): boolean =>
    !isTurn(gen) && ((globalThis as WithUsers).__PYREON_USERS__ === false || router._navigationStartTime !== 0 || !isRedirect(answer))

  /** A step's answer, or `cancel` when the turn of its navigation is over. */
  const inTurn = <T extends StepAnswer | null>(gen: number, answer: T): T | StepAnswer => (isOver(gen, answer) ? { action: 'cancel' } : answer)

  /** The answer of a step or a loader that threw `redirect()`: where to go, as if it had returned the path. */
  const thrownRedirect = (gen: number, error: unknown): StepAnswer | null => {
    const info = getRedirectInfo(error)

    return info && inTurn(gen, { action: 'redirect', target: info.url })
  }

  /**
   * What the value a guard or route middleware returned means, on every
   * pipeline (a navigation, the initial navigation, a data request). A value
   * that is not an answer cancels: a guard opens a route only by saying so.
   * It is reported like a guard that threw, in production too, or the page
   * would stay away without a trace. A leave guard is the exception (see
   * `leaveAnswer`).
   */
  function judge(gen: number, value: unknown, fn: { name: string }, to: ResolvedRoute, isMiddleware?: boolean): StepAnswer {
    const answer = inTurn(gen, readAnswer(value))
    if (answer !== null) return answer
    let message = '[Pyreon Router] a guard or middleware returned an unknown value: https://pyreon.dev/docs/router#what-a-guard-returns'
    if (process.env.NODE_ENV !== 'production') {
      const kind = isMiddleware ? 'middleware' : 'guard'
      message = warnAnswer(value, fn, kind, to, 'so the navigation was cancelled. Return true (or nothing) to continue, false to cancel, or a path to redirect. For a session check: `(await session()) ? true : "/login"`.')
    } else if (!onError) {
      // oxlint-disable-next-line no-console
      console.error(message)
    }
    if (onError) onError(new Error(message), to)

    return { action: 'cancel' }
  }

  /**
   * The records on the screen that go when `to` comes. A loader that failed takes its page down as well: the `errorComponent`
   * is another view (`sameDepth`).
   */
  const leftBy = (to: ResolvedRoute, { isFirst }: Walk): RouteRecord[] =>
    leftRecords(recordsOnScreen(isFirst), untrack(routeAtPath), to, (record, route) =>
      route === to && record.errorComponent && to._loaded?.get(record)?.hasFailed ? undefined : getMountKey(record, route),
    )

  /**
   * THE order of a navigation, on every path: a `push`, Back, the first page, the server's render and its data endpoint
   * (#5372). `beforeLeave` of each record being left, the global guards, then each matched record, parent first: its
   * `middleware`, then its `beforeEnter`. So nothing of a record runs until everything outside it has approved.
   *
   * Who is on the screen and goes away is asked, once in a navigation. The loaders can bring another page than the one that
   * was asked for, so the question comes a second time behind them (`hasLoaded`): `to` is the page that shows in the end,
   * and only who has not been asked yet is.
   *
   * A guard that is registered while the records' steps run is asked last: no page shows that a registered one has not
   * seen.
   */
  function* stepsOf(to: ResolvedRoute, walk: Walk, hasLoaded?: boolean): Generator<Step, void> {
    for (const record of leftBy(to, walk)) {
      if (walk.asked.has(record)) continue
      walk.asked.add(record)
      for (const fn of listOf(record.beforeLeave)) yield { fn, call: () => fn(to, walk.from) }
    }
    yield* globalSteps(to, walk, hasLoaded ? undefined : 0)
    if (hasLoaded) return
    walk.asked.delete(router._askAgain!)
    yield* recordSteps(to, walk.from)
    yield* globalSteps(to, walk, to.matched.length)
  }

  /**
   * The global guards this navigation has not asked yet, with `onBeforeRouteLeave` only of the records that go (`left`). What
   * stood in for guards that had answered (see `eachOnce`) is not asked later either.
   * `pos`: how many records have run their steps. Without it, nobody but `onBeforeRouteLeave`, which is about the page that
   * goes: it has no place among the steps of `to`.
   */
  function* globalSteps(to: ResolvedRoute, walk: Walk, pos?: number, hasLeft = true): Generator<Step, void> {
    const { from, asked } = walk
    // Everybody has answered: the usual case behind the first round.
    if (guards.every((fn) => !fn._isLeft && asked.has(fn))) return
    const left = hasLeft ? leftBy(to, walk) : []
    const list = (): GlobalGuard[] => guards.filter((fn) => (fn._isLeft ? fn._isLeft(left, asked, guards) : pos !== undefined))
    for (const fn of eachOnce(list, asked)) {
      yield { fn, call: () => fn(to, from), ...(!fn._isLeft && { pos: pos!, nth: walk.nth++ }) }
    }
    for (const fn of list()) asked.add(fn)
  }

  /** The steps of the matched records, parent first. `hydrates`: the page came from the server, whose guards approved it. */
  function* recordSteps(to: ResolvedRoute, from: ResolvedRoute, hydrates = false): Generator<Step, void> {
    // One for the whole navigation. The route holds its data, for a not-found page (#5114) that takes its place.
    const ctx: RouteMiddlewareContext = { to, from, data: (to._middlewareData = {}) }
    for (const [pos, record] of to.matched.entries()) {
      let nth = 0
      for (const fn of listOf(record.middleware)) yield { fn, call: () => fn(ctx), pos, nth: nth++, isMiddleware: true }
      if (!hydrates) for (const fn of listOf(record.beforeEnter)) yield { fn, call: () => fn(to, from), pos, nth: nth++ }
    }
  }

  /** Runs `steps` one after the other. The first that refuses ends it, and no later one runs. */
  async function runSteps(steps: Iterable<Step>, to: ResolvedRoute, { gen, from }: Walk): Promise<GuardOutcome> {
    try {
      for (const { fn, call, pos, nth, isMiddleware } of steps) {
        if (gen !== _navGen) return { action: 'cancel' }
        let value: unknown
        try {
          value = await callStep(call, process.env.NODE_ENV !== 'production' && stepName(fn, isMiddleware ? 'middleware' : 'guard', to.path))
        } catch (error) {
          // On a server the redirect keeps its status, and the request ends with it (`initialThrow`).
          const redirected = isClient ? thrownRedirect(gen, error) : null
          if (redirected) return redirected
          // The navigation decides what any other throw means (`stepThrew`, `initialThrow`).
          return gen === _navGen ? { action: 'threw', error, pos, nth, isMiddleware } : { action: 'cancel' }
        }
        const answer = judge(gen, pos === undefined ? leaveAnswer(value, fn, 'beforeLeave', from) : value, fn, to, isMiddleware)
        if (answer.action === 'cancel') {
          answer.pos = pos
          if (process.env.NODE_ENV !== 'production') answer.by = isMiddleware ? 'Route middleware' : `Navigation guard${fn.name && ` "${fn.name}"`}`
        }
        if (answer.action !== 'continue') return answer
      }
    } catch (error) {
      // The walk's own: guards that keep adding more (`eachOnce`).
      return { action: 'threw', error }
    }

    return { action: 'continue' }
  }

  function processLoaderResult(
    result: PromiseSettledResult<unknown>,
    record: RouteRecord,
    gen: number,
    to: ResolvedRoute,
  ): GuardOutcome {
    if (result.status === 'fulfilled') {
      if (gen === _navGen || refreshes.get(gen)?.loads.has(record)) setLoaderData(router, record, to, result.value)

      return { action: 'continue' }
    }
    const isWanted = counts(gen, to, record)
    // `redirect()` from a loader: propagate as a router-level redirect so the
    // navigate flow re-runs against the target path BEFORE the matched route's
    // layout / page mounts. Bypasses the user-supplied `_onError` hook — a
    // redirect is intentional flow control, not an error.
    const redirected = (isWanted || gen >= 0) && thrownRedirect(gen, result.reason)
    if (redirected) return redirected.action === 'redirect' ? { ...redirected, record } : redirected
    // Nothing is written, and nothing is a failure: `runBlockingLoaders` cancels.
    if (!isWanted) return { action: 'continue' }
    // `notFound()` from a loader is flow control too: the navigation commits
    // into the not-found state (the fallback chain renders), not an error.
    if (isNotFoundError(result.reason)) {
      setLoaderData(router, record, to, undefined)
      to._loaderNotFound = true
      to._notFoundBy = record
      return { action: 'continue' }
    }
    if (to._failures) {
      // Also a stale chunk: a reload is the next navigation's job.
      to._failures.push({ error: result.reason, record })
      if (router._loaderData.has(record)) return { action: 'continue' }
    } else if (isClient && isStaleChunk(result.reason)) {
      // A lazy loader whose chunk is stale after a deploy (zero's loader thunk
      // over the page's dynamic import): the navigation leaves through the same
      // document load as a stale guard or `search` chunk.
      return { action: 'threw', error: result.reason }
    } else if (router._onError?.(result.reason, to) === false && (!to._coldStart || router._loaderDataKeys.has(record))) {
      // Not on the first page while nothing is on screen: there is no page to stay on.
      return { action: 'cancel' }
    }
    // It answered for this address, and there is no data (`loader-data-store.ts`).
    setLoaderData(router, record, to, undefined, true)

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
      _writeHistory('replaceState', merged, url)
    } else {
      _writeHistory('pushState', { __pyreonIdx: _histIdx + 1, ...tabCtl?.stamp() }, url)
      // A refused push has no entry, so it does not count. Read it back:
      // Chrome drops a push over its limit without an error.
      _histIdx = readHistoryIdx() ?? _histIdx
    }
    _ownHref = window.location.href
  }

  /** Where the `redirect` of the page leads. One that throws `redirect()` says so, too; on a server that keeps its status. */
  function resolveRedirect(to: ResolvedRoute): string | null {
    const leaf = to.matched[to.matched.length - 1]
    if (!leaf?.redirect) return null
    try {
      return sanitizePath(typeof leaf.redirect === 'function' ? leaf.redirect(to) : leaf.redirect)
    } catch (error) {
      const info = isClient && getRedirectInfo(error)
      if (!info) throw error

      return info.url
    }
  }

  /**
   * Loaders that have read `ctx.path`. A layout's record and params are the
   * same on every page below it, so the path is part of what such a loader
   * loaded: its key carries the path from then on. A loader that never reads it
   * keeps the shorter key, and navigating below it does not run it again. The
   * function and not the record, because the data is shared by function, too
   * (`storeKeyOf`): two records with one loader have to agree on its keys.
   */
  const pathReaders = new WeakSet<NonNullable<RouteRecord['loader']>>()
  /** What every key starts with: path + params, and the page's path for a loader that reads it. */
  const recordKey = (record: RouteRecord, route: LoaderSource): string =>
    `${record.path}:${JSON.stringify(route.params)}${pathReaders.has(record.loader!) ? `@${route.path}` : ''}`
  /**
   * `ctx` for one record's loader, noting a read of `path`. The first read
   * changes the loader's keys, so all its runs under way get the keys of
   * their own pages: a prefetch and the click after it share a run. Copies
   * descriptors: a spread would read `request`.
   */
  function trackPath(record: RouteRecord, ctx: AnyLoaderContext): AnyLoaderContext {
    const { path } = ctx
    const loader = record.loader!

    return Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(ctx),
      path: {
        configurable: true,
        enumerable: true,
        get: () => {
          if (!pathReaders.has(loader)) {
            pathReaders.add(loader)
            // Nobody asks for the old keys any more; they go when the runs end.
            // The map of now: `_cancel` may have replaced the one this run began in.
            const flights = router._loaderInflight
            for (const run of flights.values()) if (run.record.loader === loader) flights.set(flightKeyOf(run.record, run.route), run)
          }

          return path
        },
      },
    }) as AnyLoaderContext
  }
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
   * The key `record` itself decides: its `loaderKey`, else its checked search
   * when it declares a `search` (`utm_source` then refetches nothing). `null`
   * when it decides none, or when the search has no exact text.
   */
  function ownKeyOf(record: RouteRecord, route: LoaderSource): string | null {
    if (record.loaderKey) return record.loaderKey(addressOf(record, route))

    return record.search ? `${recordKey(record, route)}?=${record.search._defineSearch.text(record, route)}` : null
  }

  /**
   * The loader CACHE key of `record` for `route`: its own key, else the
   * router's loader keying — `queryReadKeys()` keys on the query parameters
   * the loader READ (#5089); without it, the whole query (path + params +
   * every parameter): sound, and a loader re-runs on any query change.
   * `null` misses (the read set is not known before the first run).
   */
  function cacheKeyOf(record: RouteRecord, route: LoaderSource): string | null {
    const key = ownKeyOf(record, route) ?? keying.keyOf(record, route)

    return key === null ? null : storeKeyOf(record, key)
  }

  /**
   * The exact data identity of `record` for `route`: path + params + the whole
   * sorted query.
   */
  function exactKeyOf(record: RouteRecord, route: LoaderSource): string {
    return withSearch(recordKey(record, route), encodeQueryKeys(Object.keys(route.query), route.query))
  }

  /**
   * How loader results are keyed when a route has no `loaderKey`:
   * `createRouter({ loaderKeys: queryReadKeys() })` keys on the parameters
   * each loader read; without it, on the whole query.
   */
  const keying: LoaderKeying = ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false && opts.loaderKeys?._create({
    base: recordKey,
    drop: (record, key) => router._loaderCache.delete(storeKeyOf(record, key)),
  })) || {
    keyOf: exactKeyOf,
    run: async (record, ctx, route) => ({ data: await callLoader(record, ctx), key: exactKeyOf(record, route) }),
  }

  /**
   * What the data of `record` for `route` is known by: the key the record
   * itself decides, else the exact address. RouterView shows stored data only
   * while it is that of the route on screen (`_loaderKeyOf`).
   */
  const dataKeyOf = (record: RouteRecord, route: LoaderSource): string => ownKeyOf(record, route) ?? exactKeyOf(record, route)

  /** The in-flight dedup key: two requests for the same data share one run. */
  const flightKeyOf = (record: RouteRecord, route: LoaderSource): string => storeKeyOf(record, dataKeyOf(record, route))

  /** A loader run, keyed by the record's own key, else by the router's loader keying. */
  async function runLoaderTracked(
    record: RouteRecord,
    loaderCtx: AnyLoaderContext,
    route: LoaderSource,
  ): Promise<{ data: unknown; key: string }> {
    // A `loaderKey` decides alone, so nobody asks whether its loader reads the path.
    const ctx = record.loaderKey ? loaderCtx : trackPath(record, loaderCtx)
    const { data, key } =
      record.loaderKey || record.search ? { data: await callLoader(record, ctx), key: '' } : await keying.run(record, ctx, route)

    // Asked after the run: it may be the first one that read the path.
    return { data, key: storeKeyOf(record, ownKeyOf(record, route) ?? key) }
  }

  /**
   * The key that decides whether `RouterView` keeps a page mounted (#4814): its
   * `loaderKey`, else path + params. Deliberately WITHOUT the search: a
   * query-only navigation (a search box, a filter) keeps the page and its
   * focus, and the new data arrives in place through `useLoaderData()`.
   * `undefined` for a record without a loader.
   */
  function getMountKey(record: RouteRecord, route: LoaderSource): string | undefined {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false || !hasLoader(record)) return undefined
    if (record.loaderKey) return record.loaderKey(addressOf(record, route))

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
  function executeLoader(record: RouteRecord, loaderCtx: AnyLoaderContext, route: LoaderSource): Promise<unknown> {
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
    if (inflight && !inflight.signal.aborted) {
      // pyreon-lint-disable-next-line pyreon/prefer-use-is-active -- two runs of one loader are compared, not the link to the page on screen
      if (inflight.route.path === route.path) return inflight.promise
      // A run for another page below the same layout, or below another one with
      // this loader. It answers for this page too, unless the loader turns out
      // to read `ctx.path`, at whatever point of its run: then run again.
      const shared = inflight.promise
      const alive = _lifeOf(router)
      const settle = (): Promise<unknown> => {
        // Nothing starts for whoever waited here before `_cancel`: they drop this answer.
        if (!alive() || !pathReaders.has(record.loader!) || record.loaderKey) return shared
        // The navigation that waited here may be over by now.
        loaderCtx.signal.throwIfAborted()

        return executeLoader(record, loaderCtx, route)
      }

      return shared.then(settle, settle)
    }

    // 3. Execute. Wrap with `Promise.resolve().then(...)` so a SYNCHRONOUS
    // throw from the loader (`redirect('/login')` / `notFound()` / a plain
    // `throw new Error(...)`) becomes a rejected promise the `.catch` can
    // handle — instead of escaping past the promise chain and surfacing as
    // an unhandled exception in `runBlockingLoaders`'s `Promise.allSettled`.
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('router.loaderRun')
    // Found by its promise: a run has two keys after a first read of `ctx.path` (`trackPath`).
    const settled = (): void => {
      for (const [at, run] of router._loaderInflight) if (run.promise === promise) router._loaderInflight.delete(at)
    }
    const promise: Promise<unknown> = Promise.resolve()
      .then(() => runLoaderTracked(record, loaderCtx, route))
      .then(({ data, key: storeKey }) => {
        // Only while WE'RE the registered in-flight: a later nav may have
        // replaced the entry with a fresh promise, and an invalidation or a
        // sign-out dropped it because this answer is not wanted any more.
        // Under the key of now: the run may have changed it (`trackPath`).
        if (router._loaderInflight.get(flightKeyOf(record, route))?.promise === promise) loaderCacheSet(storeKey, data)
        settled()

        return data
      })
      .catch((err) => {
        settled()
        throw err
      })

    router._loaderInflight.set(flightKey, { promise, signal: loaderCtx.signal, record, route })

    return promise
  }

  async function runBlockingLoaders(
    records: RouteRecord[],
    to: ResolvedRoute,
    gen: number,
    ac: AbortController,
  ): Promise<GuardOutcome> {
    const results = await Promise.allSettled(
      records.map((r) => callStep(() => executeLoader(r, loaderContext(r, to, (refreshes.get(gen)?.loads.get(r) ?? ac).signal), to), process.env.NODE_ENV !== 'production' && `loader (${r.path})`)),
    )
    for (let i = 0; i < records.length; i++) {
      const result = results[i]
      const record = records[i]
      if (!result || !record) continue
      const outcome = processLoaderResult(result, record, gen, to)
      // Short-circuit on first redirect or cancel — later loaders' results
      // are irrelevant once we know the navigation isn't committing here.
      if (outcome.action !== 'continue') return outcome
    }

    return inTurn(gen, { action: 'continue' })
  }

  /** Fire-and-forget background revalidation for stale-while-revalidate routes. */
  function revalidateSwrLoaders(records: RouteRecord[], to: ResolvedRoute): void {
    for (const r of records) {
      const turn = startRefresh(to, [r])
      // Bypass cache for revalidation — always fetch fresh
      runLoaderTracked(r, loaderContext(r, to, refreshes.get(turn)!.loads.get(r)!.signal), to)
        .then(({ data, key }) => {
          if (refreshes.delete(turn)) {
            setLoaderData(router, r, { ...to, _since: -turn }, data)
            // Update cache with fresh data
            loaderCacheSet(key, data)
            // Bump loadingSignal to trigger reactive re-render with fresh data
            loadingSignal.update((n) => n + 1)
            loadingSignal.update((n) => n - 1)
          }
        })
        .catch((err: unknown) => {
          // Not the page's refresh any more, or a later load has answered.
          const isWanted = counts(turn, to, r)
          refreshes.delete(turn)
          if (!isWanted) return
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

  /** Load the pages of `to`: their data and, beside it, the code of the `lazy()` ones (`lazy.ts`). */
  async function loadPages(to: ResolvedRoute, gen: number, ac: AbortController, from: ResolvedRoute): Promise<GuardOutcome> {
    const codes = to.matched.map((record) => (record.component as LazyComponent | undefined)?._start?.(router, record, to, ac.signal))
    let outcome = await runLoaders(to, gen, ac, from)
    for (const code of codes) {
      // A redirect or a not-found page does not wait for them.
      if (code && outcome.action === 'continue' && !to._loaderNotFound) outcome = await code
    }

    return outcome
  }

  /**
   * Run the loaders of `to`. In a `revalidate()` (`_failures`) one that fails
   * stops nothing.
   */
  async function runLoaders(to: ResolvedRoute, gen: number, ac: AbortController, navFrom?: ResolvedRoute): Promise<GuardOutcome> {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return { action: 'continue' }
    // Phase 5 — server loaders. On the SERVER the function import exists
    // (`serverLoader` is a fn) and runs like a normal loader. On the
    // CLIENT only the `hasServerLoader` marker exists — those records'
    // data comes from the data endpoint in ONE request for the whole
    // chain (single-fetch). `staleWhileRevalidate` does not apply to
    // server-loader records (documented).
    const remote = to.matched.filter(isRemote)
    const local = to.matched.filter((r) => hasLoader(r) && !remote.includes(r))
    const asking = remote[0] ?? recordToAskFor(to, navFrom)
    if (asking !== undefined) {
      to._isAsked = true
      lastAsked = refreshes.get(gen) ?? lastAsked
      let outcome: GuardOutcome = { action: 'cancel' }
      try {
        outcome = await serverDataOf(to, asking)._fetch(hostForServerData(), {
          records: remote,
          to,
          gen,
          ac,
          href: hrefOfRoute(to),
          from: dataRequestFromPath(to, navFrom),
          revalidate: to._failures !== undefined,
        })
        answered(gen, to, outcome)
      } catch (error) {
        // Else its turn is over, or the page of a refresh has left: as for a local loader, nothing of this answer counts.
        if (counts(gen, to)) {
          if (!to._failures) throw error
          to._failures.push({ error })
          outcome = { action: 'continue' }
        } else answered(gen, to, outcome)
      }
      // When the page of a refresh has left, the loader of a layout that stays goes on.
      if (outcome.action !== 'continue' && (gen >= 0 || isPage(to))) return outcome
    }
    const loads = refreshes.get(gen)?.loads
    const wanted = gen < 0 ? local.filter((record) => loads?.has(record)) : local
    // Not for a `revalidate()` of a URL the guards have not approved: it runs
    // no guard, so only the server may be asked (it runs its own, and its data
    // lifts a refusal it caused).
    if (wanted.length === 0 || (gen < 0 && !loadersApproved(currentPath.peek()))) return { action: 'continue' }
    const swr = wanted.filter((r) => r.staleWhileRevalidate && !to._failures && router._loaderData.has(r))
    const outcome = await runBlockingLoaders(wanted.filter((r) => !swr.includes(r)), to, gen, ac)
    if (outcome.action === 'continue') revalidateSwrLoaders(swr, to)

    return outcome
  }

  /**
   * The record of `to` whose middleware the server has to run first. The page
   * on screen does not ask again (its first load in the browser, a new query or
   * fragment): the server answered for it. By record, not by path alone: a
   * not-found page is at the same path. Behind the initial gate nothing is on
   * screen: a guard has not approved the page, the server refused it, a reset.
   */
  function recordToAskFor(to: ResolvedRoute, navFrom: ResolvedRoute | undefined): RouteRecord | undefined {
    const onScreen = navFrom?.path === to.path && !initialGate.peek() ? navFrom.matched : []

    return to.matched.find((r) => r.hasServerMiddleware && !onScreen.includes(r))
  }

  /** The client that asks the server about `to`, because of `record`. */
  function serverDataOf(to: ResolvedRoute, record: RouteRecord): ServerData {
    const client = opts.serverData ?? to.matched.find((r) => r.serverData !== undefined)?.serverData
    if (client !== undefined) return client
    throw new Error(
      process.env.NODE_ENV !== 'production'
        ? `[Pyreon Router] Route "${record.path}" has ${record.hasServerLoader ? 'a server loader (hasServerLoader)' : 'middleware on the server (hasServerMiddleware)'}, but this router has no ` +
            'server-data client to fetch it. Pass createRouter({ serverData: serverData() }) (from @pyreon/router); ' +
            "zero's generated routes do this for you."
        : '[Pyreon Router] serverData() missing',
    )
  }

  /**
   * Run the loaders of the page on screen, outside a navigation: the first page
   * (`_coldStart`) or a `revalidate()` (`_failures`, each reported once here).
   * Resolves with what failed, also in the one that took its place, or with
   * `false` when it says where to go, or a navigation has started before the
   * first page was there. A refresh never waits for a navigation (`afterRefresh`).
   */
  async function loadInPlace(mark: Pick<ResolvedRoute, '_failures' | '_coldStart'>, only?: RouteRecord[]): Promise<false | unknown[]> {
    if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return false
    const at = currentPath.peek()
    // A copy: what the loaders say of it belongs to this load.
    const to: ResolvedRoute = { ...untrack(routeAtPath), ...mark, _href: hrefOf(at), _since: ++router._loads }
    const gen = mark._failures ? startRefresh(to, only ?? to.matched.filter(hasLoader), to._since) : _navGen
    const refresh = refreshes.get(gen)
    const outcome = await runLoaders(to, gen, refresh?.ac ?? (router._abortController ??= new AbortController()))
    const isStaying = isTurn(gen)
    const isGone = to._loaderNotFound && counts(gen, to, to._notFoundBy)
    const failures = (to._failures ?? []).filter(({ record }) => counts(gen, to, record)).map(({ error }) => error)
    refreshes.delete(gen)
    for (const error of failures) reportNavigationFailure(error, at)
    if (outcome.action === 'redirect') {
      if (to._coldStart) {
        // As when a guard redirects: nothing of the first page shows, also when the target is refused.
        initialGate.set(true)
        await applyRedirect(outcome.target, true, 1, true)
      } else afterRefresh(gen, to, () => applyRedirect(outcome.target, true, 1).catch((error: unknown) => reportNavigationFailure(error, outcome.target)), outcome.record)

      return false
    }
    if (outcome.action === 'threw') throw outcome.error
    if (isStaying) {
      // The resource disappeared since the page loaded → not-found state.
      if (isGone) {
        if (router._busy() > 0) gone = { gen, to }
        loaderNotFound.set(untrack(routeAtPath).path)
      }
      // Wake loader-bearing depthEntries so route components re-render with
      // the fresh data (same tick mechanism the SWR background path uses).
      loadingSignal.update((n) => n + 1)
      loadingSignal.update((n) => n - 1)
    }
    failures.push(...((await refresh?.again) || []))

    return (gen < 0 || isStaying) && failures
  }

  // ── The data of the first page ────────────────────────────────────────────

  let firstLoad: Promise<void> | undefined
  /** A page has come: the load of the first one is over, also when its loader goes on. */
  let endFirstLoad: (() => void) | undefined
  /** The turn (`_navGen`) the loaders of the first page last started in. */
  let firstGen: number | undefined
  /** How often they have started, or the page was asked for again, since a navigation committed. */
  let firstRuns = 0
  /** A view, or `isReady()`, has asked for the first page. */
  let isWanted = false
  /** `isReady()`: one promise, however often it is asked. */
  let ready: Promise<void> | undefined

  /**
   * The first page is loaded like every other one (#5466): guards, then its
   * loaders, then the page. In a browser only, when it came without its data.
   * A navigation goes first, because it may leave the page; when it does not,
   * the view that waits asks again.
   */
  const loadFirst = (): Promise<void> =>
    (firstLoad ??= (async () => {
      isWanted = true
      // A failure is reported there, and leaves the gate shut.
      await startInitialNavigation().catch(() => {})
      while (
        (globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false &&
        isClient &&
        !router._destroyed &&
        !initialGate.peek() &&
        _navGen === _idleGen &&
        _navGen !== firstGen &&
        lacksData(router)
      ) {
        firstGen = _navGen
        loadingSignal.update((n) => n + 1)
        try {
          // A loader that navigates to a page that never comes would start for ever.
          if (firstRuns++ > 9) throw loopError()
          // Over as well once another page is there: a loader that does not listen to its signal must not hold it back.
          await Promise.race([loadInPlace({ _coldStart: true }), new Promise<void>((end) => (endFirstLoad = end))])
        } catch (error) {
          initialGate.set(true)
          firstNavigationFailed(error, currentPath.peek(), true)
        }
        loadingSignal.update((n) => n - 1)
      }
      firstLoad = undefined
    })())

  /** The `from` a later data request for `to` sends (see `dataRequestFrom`); a commit of the location on screen keeps it. */
  function rememberCommittedFrom(to: ResolvedRoute, from: ResolvedRoute): void {
    if (withQuery(from) === withQuery(to)) return
    committedFrom = from.matched.length > 0 ? from : null
    // Its URL as written: the location on screen until this commit moves it.
    if (committedFrom !== null) from._href = hrefOf(currentPath.peek())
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

  /** The page was taken away (its last provider left, or a reset), and none is shown since. */
  const pageGone = (): boolean => _isEmptied !== false && initialGate.peek()

  /**
   * WHO is on the screen, and can be left: the records of the page at the path. Not one that shows an error, because its code or
   * its data did not come, and nothing inside it. Behind the initial gate it is only the page that the server drew, until a step
   * of the first page goes elsewhere (`isFirst`). Ask anew for each question: a page can come, or fail, during a navigation.
   */
  function recordsOnScreen(isFirst: boolean): RouteRecord[] {
    const { matched } = untrack(routeAtPath)
    const shown = router._shows
    const isThere = initialGate.peek() ? !isFirst && shown === 'drawn' : shown

    // `>>> 0`: all of them when none shows an error (-1).
    return isThere ? matched.slice(0, matched.indexOf(shown as RouteRecord) >>> 0) : []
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
      pageGone,
      isTurn,
      counts,
      afterRefresh,
    })

  /** The `afterEach` hooks have heard of a page: of the one at the path. On a server no page is shown. */
  let isTold = !isClient

  /**
   * Whether the hooks hear of the page at the path as left. Not when a view is there and they have not heard of that page: a
   * first one that never got on the screen (a guard sent elsewhere), or whose data is still on its way (`_isStored`).
   */
  const isLeft = (): boolean => isTold || router._shows === undefined

  function runAfterHooks(to: ResolvedRoute, from: ResolvedRoute, navOptions?: NavigateCall['options']): void {
    if (!isTold || navOptions?._isAgain) return
    for (const hook of stillIn(afterHooks)) {
      try {
        callStep(() => hook(to, from), process.env.NODE_ENV !== 'production' && stepName(hook, 'afterEach', to.path))
      } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(`[Pyreon Router] afterEach hook threw an error:`, err)
        }
      }
    }
  }

  /** The title belongs to the page, not to a memory router in it. Where a head writes it, the view of the route says it there (`sayTitle`). */
  function titleDocument({ meta }: ResolvedRoute): void {
    if (ownsPage && meta.title && !router._titles?.isWritten()) document.title = meta.title
  }

  async function commitNavigation(
    alive: () => boolean,
    path: string,
    replace: boolean,
    to: ResolvedRoute,
    from: ResolvedRoute,
    fromBrowser = false,
    tabPlan: TabPlan | null = null,
    navOptions?: NavigateCall['options'],
  ): Promise<NavigationResult> {
    // After a reset there was no page to come back to.
    if (from !== START_ROUTE) scrollManager.save(from.path)
    // Scroll and view transition: an in-place replace (same page, only the
    // query moved — a search box, a filter) does neither by default (#4814);
    // `options` decides explicitly. See `navigationEffects`.
    // From nothing (after a reset) a replace is in place too.
    const effects = navigationEffects(replace, fromBrowser, to, from === START_ROUTE ? to : from, navOptions)
    const left = isLeft() ? from : START_ROUTE

    const doCommit = () => {
      // Asked here: a browser calls a view transition back a frame later.
      if (!alive()) return
      // Any committed navigation supersedes the initial one: the route on
      // screen is now one the pipeline approved.
      _commitCount++
      firstRuns = 0
      endFirstLoad?.()
      // Before the app is mounted, the view that shows this page tells of it.
      isTold = !router._isHeld
      // Unless a view says more: a layout that stays can show an error.
      router._shows ||= 'page'
      router._isAfterError = initialError.peek() !== null
      // The `from` a later data request for this route sends (see
      // `dataRequestFrom`). A commit of the location already on screen keeps
      // the one that brought it there.
      rememberCommittedFrom(to, from)
      // Publish the middleware chain's accumulated data BEFORE flipping the
      // path so any reactive reader waking up on the route change sees the
      // new navigation's data (empty when the chain had no middleware —
      // middleware data is per-navigation). See useMiddlewareData.
      router._committedMiddlewareData = to._middlewareData ?? {}
      // And what the loaders came to.
      if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ !== false) {
        for (const [record, answer] of to._loaded ?? []) storeAnswer(router, record, answer)
        // A refresh beside it that started later has said that there is nothing.
        if (gone && isLast(gone.gen, gone.to, gone.to._notFoundBy, to)) to._loaderNotFound = true
      }
      to._loaded = undefined
      // A loader of THIS navigation threw `notFound()` → the not-found state
      // for its path; otherwise clear any previous one. Written in the same
      // batch as the path so no reader sees the new path with a stale state.
      const nf = to._loaderNotFound === true || to._guard ? to.path : null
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
        // A guard's not-found page (#5114), or none.
        router._guardNotFound = to._guard
        currentPath.set(path)
      })
      endRefreshes(to)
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
      if (fromBrowser) _ownHref = ''
      else syncBrowserUrl(path, replace)
      memShown = memIdx

      titleDocument(to._loaderNotFound ? pageOf(to, true) : to)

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
    if (!alive()) return 'superseded'

    runAfterHooks(to, left, navOptions)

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

    return 'committed'
  }

  async function checkBlockers(
    to: ResolvedRoute,
    from: ResolvedRoute,
    gen: number,
  ): Promise<'continue' | 'cancel'> {
    for (const blocker of eachOnce(() => router._blockers)) {
      const blocked = await blocker(to, from)
      if (gen !== _navGen || blocked) return 'cancel'
    }

    return 'continue'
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
      isLeaving = true
      // This document is leaving: no page is loaded into it any more.
      router._onIdle = undefined

      return 'committed'
    }

    return navigate(c.url, replace, depth, { coldStart })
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

  const loopError = (): Error => new Error('[Pyreon] navigation loop stopped: https://pyreon.dev/docs/router#redirect-loops')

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
      throw loopError()
    }
    _chain = chain
  }

  /**
   * Somebody waits for the first page: a view, `isReady()`, a provider (an app can read the route without a view), or the page
   * of the server. So does an app whose page was taken away.
   */
  const isAwaited = (): boolean => isWanted || router._providers > 0 || !!router._shows || !!_isEmptied

  /** Nobody left the first page, before its steps had answered. */
  function askForFirst(): void {
    // After a provider had left, it is the page that was there then.
    if (_isEmptied) void router._visit(_isEmptied === 'first')
    else {
      // Whoever waits for the first time does not wait for a redirect of it that is still on its way.
      _answerInitial?.({ kind: 'superseded' })
      _initialNav = router._lastNavPath = null
      // Else the first view or provider asks for it: no guard runs for a page that nobody waits for.
      if (isAwaited()) startInitialNavigation().catch(() => {})
    }
  }

  /**
   * The ONE end of a navigation (`gen`), however it ended; `failed`: what it threw.
   * When nothing was ever shown there is no page to stay on (#5495): the first page is asked for again, and one that
   * was asked for (`isFirst`) shows the error state, for what it threw or because its steps refused it. Not in a
   * document that is about to go, and not while nothing shows the router: the first view loads the page (`loadFirst`),
   * or the next provider (`_enter`).
   */
  function endNavigation(gen: number, isFirst: boolean, failed?: { error: unknown }): void {
    if (_stepGen === gen) _stepGen = -1
    if (gen === _navGen) {
      // Before the count: who follows that one asks `_busy()`.
      _idleGen = gen
      // A reset that waits for the end loads a page itself, a moment later.
      const next = router._onIdle
      next?.()
      if (isClient && (isFirst || !next) && initialGate.peek() && !initialError.peek() && !isLeaving && !router._destroyed) {
        if (!isFirst && (!isAwaited() || firstRuns++ < 10)) askForFirst()
        else {
          const path = router._lastNavPath ?? initialPath
          if (process.env.NODE_ENV !== 'production' && !failed) {
            // oxlint-disable-next-line no-console
            console.warn(
              `[Pyreon Router] The first page "${path}" was refused, and there is no page to stay on. Return where to go instead, from the guard or route middleware: return '/login'. Without the server's HTML on the page, <RouterView> shows the route's errorComponent, or a short message. See https://pyreon.dev/docs/router#a-first-page-that-is-refused`,
            )
          }
          // Also not the one that the server drew.
          router._shows &&= ''
          initialError.set(failed ?? { error: new Error('[Pyreon] The page was refused'), path, isRefused: true })
        }
      }
      if (!next) actNow()
    }
    // Last: whoever hears of it finds everything as it stays.
    loadingSignal.update((n) => n - 1)
  }

  async function navigate(
    rawPath: string,
    replace: boolean,
    hops = 0,
    call: NavigateCall = {},
  ): Promise<NavigationResult> {
    if (isClient) joinChain(rawPath, hops)
    if (!hops) {
      isActing = false
      gone = undefined
    }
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
        if (onError) onError(err, resolvePage(rawPath, routes))
      }

      return 'cancelled'
    }

    const path = normalizeTrailingSlash(rawPath, trailingSlash)
    router._lastNavPath = path
    const tabPlan = tabCtl !== null ? (tabPlanIn ?? tabCtl.plan(path, replace)) : null
    if (_initialNav === null) void startInitialNavigation('navigate')
    const gen = ++_navGen
    const alive = _lifeOf(router)
    _chainDepth = redirectDepth
    // ONE increment, released by the ONE `finally` below on every exit: a
    // commit, a cancel, a supersede, a redirect (the redirect's own
    // navigation has counted itself by then), and a throw from any step.
    loadingSignal.update((n) => n + 1)
    // Nothing is on the screen, and it goes to the page at the address: it loads the first page, whoever starts it.
    const coldStart = call.coldStart === true || (!router._shows && isOwnUrl(path))
    let failed: { error: unknown } | undefined
    try {
      const to = resolvePage(path, routes)
      // The path as asked for (query spelled as written): what the data
      // request and a document load send.
      to._href = hrefOf(path)
      // The route at the path even while nothing is approved (the guards and
      // the in-place check see the records the URL resolves to).
      const from = pageGone() ? START_ROUTE : routeAtPath()
      if (coldStart) {
        to._coldStart = true
        firstGen = gen
      }
      const walk: Walk = { gen, from, isFirst: coldStart, asked: new Set(), nth: 0 }

      _stepGen = gen
      const redirectTarget = callStep(() => resolveRedirect(to), process.env.NODE_ENV !== 'production' && `redirect (${to.path})`)
      _stepGen = -1
      if (redirectTarget !== null) return applyRedirect(redirectTarget, replace, redirectDepth + 1, coldStart)

      const blockerResult = await checkBlockers(to, from, gen)
      if (blockerResult !== 'continue') {
        return gen === _navGen ? 'cancelled' : 'superseded'
      }

      // The ONE preparation step (lazy schemas, `to.search`), after the
      // blockers and before middleware and guards. A failure NEVER commits:
      // nothing of the route renders without its guards having run.
      const prepared = prepareRoute(to, path)
      if (prepared !== null) {
        const result = await prepared
        if (gen !== _navGen) return 'superseded'
        if (result !== true) return preparationFailed(result.error, path, coldStart, replace, redirectDepth)
      }

      // From here every await is a step that can navigate (see `_stepGen`).
      _stepGen = gen
      /** How the navigation ends when `outcome` does not let it go on. */
      const ended = (outcome: ResolvedRoute | GuardOutcome, onThrow = stepThrew): NavigationResult | Promise<NavigationResult> | undefined => {
        // A navigation that started meanwhile wins, also over a page (or its chunk) that loaded.
        if (isOver(gen, outcome)) return 'superseded'
        if (!('action' in outcome) || outcome.action === 'continue') return
        if (outcome.action === 'threw') return onThrow(outcome.error, path, coldStart, replace, redirectDepth)

        return outcome.action === 'redirect' ? applyRedirect(outcome.target, replace, redirectDepth + 1, coldStart) : 'cancelled'
      }
      let gate: ResolvedRoute | GuardOutcome = await runSteps(stepsOf(to, walk), to, walk)
      // On the server a middleware's throw rejects the navigation.
      if (!isClient && gate.action === 'threw' && gate.isMiddleware) throw gate.error
      // A guard's `notFound()`: the not-found page above the record that
      // denied, rendered in place once its guards approve (#5114).
      if (opts.guardNotFound && gen === _navGen && isRefusal(gate, to, coldStart)) {
        gate = refusal(gate, await opts.guardNotFound(pageHost(path, walk), to, from, gate), { gen, href: path, isFirst: coldStart })
      }
      let end = ended(gate)
      if (end) return end
      // The route that commits: `to`, or its guard's not-found page.
      const target = 'action' in gate ? to : gate

      // Without guards nothing has asked yet: no loader starts for a user who left.
      if (!alive()) return 'superseded'
      router._abortController?.abort()
      const ac = new AbortController()
      router._abortController = ac

      target._loaded = new Map()
      target._since = ++router._loads
      end = ended(await loadPages(target, gen, ac, from), preparationFailed)
      if (end) return end
      // Now it is known which page shows, and who goes for it.
      const page = pageOf(target, target._loaderNotFound)
      end = ended(await runSteps(stepsOf(page, walk, true), page, walk))
      if (end) return end

      return await commitNavigation(alive, path, replace, target, from, fromBrowser, tabPlan, call.options)
    } catch (error) {
      failed = { error }
      throw error
    } finally {
      endNavigation(gen, coldStart, failed)
    }
  }

  // ── Initial navigation ──────────────────────────────────────────────────
  //
  // The first URL is resolved SYNCHRONOUSLY into `currentPath` (SSR and a
  // hydrating client need a route to render on the first pass), but it must
  // still go through the navigation PIPELINE — otherwise a deep link to a
  // guarded route renders without its guard, which is the bypass a
  // `beforeEnter` / `beforeEach` exists to prevent. This runs the pipeline's
  // gating half (route `redirect`, then the steps of `stepsOf`)
  // for the initial route, with `from` = a START route whose `matched` is
  // empty (Vue Router's START_LOCATION), so no `beforeLeave` runs.
  //
  // While it is pending — and after it cancels — `RouterView` renders nothing of it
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
  // The route the navigation that committed the current route came from
  // (null: START). Client-side only in practice; see `dataRequestFrom`.
  let committedFrom: ResolvedRoute | null = null
  let _initialNav: Promise<InitialNavigationOutcome> | null = null
  /** Answers `_initialNav` before its pipeline has ended (`_initialEnd`). */
  let _answerInitial: ((outcome: InitialNavigationOutcome) => void) | null = null
  let _initialEnd: Promise<InitialNavigationOutcome> | null = null
  let _commitCount = 0

  /** The initial route has steps to run before it may show. */
  function hasInitialWork(to: ResolvedRoute): boolean {
    return (
      guards.length > 0 ||
      !!to.matched.at(-1)?.redirect ||
      to.matched.some((r) => r.beforeEnter || r.middleware) ||
      // A route with a lazy `search` still to load takes the same
      // one path (retry, failure reporting, gate) as a guarded route.
      _pendingSearches(to.matched).length > 0
    )
  }
  // Nothing of a route with steps to run is exposed before they approve it:
  // the gate is set from the router's creation, not from the first render or
  // the first microtask (#5108). Guards added with `router.beforeEach()` after
  // `createRouter` arm it when the initial navigation starts.
  if (hasInitialWork(resolvePage(initialPath, routes))) initialGate.set(true)

  const START_ROUTE: ResolvedRoute = {
    path: '/',
    params: {},
    query: {},
    hash: '',
    matched: [],
    meta: Object.freeze({}),
  }

  /** Client: a throw cancels. Server: a throw fails the request (never renders the route). */
  function initialThrow({ error: err, isMiddleware }: Extract<GuardOutcome, { action: 'threw' }>, alive: () => boolean): InitialNavigationOutcome {
    // What a reset has ended rejects: that is no failure.
    if (!alive()) return { kind: 'superseded' }
    // On the client (#5103): a stale chunk (a lazy guard after a deploy)
    // reloads the document once; any other failure is reported ONCE and the
    // route shows its error state (the gate stays shut: never the route).
    if (isClient && isStaleChunk(err) && reloadForStaleChunk(initialPath)) return { kind: 'superseded' }
    if (isClient && !isNotFoundError(err)) {
      firstNavigationFailed(err, initialPath, true, 'guard')
      return { kind: 'cancel' }
    }
    // A guard's `notFound()` on the server is a bare 404 (see `_approveInitial`), and
    // its `redirect()` a redirect; on the client a `notFound()` cancels, like any throw.
    if (process.env.NODE_ENV !== 'production' && (isClient || !(isNotFoundError(err) || getRedirectInfo(err)))) {
      const what = isMiddleware ? 'Route middleware' : 'Navigation guard'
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

  /** How the initial navigation ends when a step did not approve it; `null` to go on. */
  function initialRefusal(gate: GuardOutcome, gen: number, alive: () => boolean): InitialNavigationOutcome | null {
    if (gate.action === 'threw') return initialThrow(gate, alive)
    // Before the turn is asked for: a step that resets says where to go (`isOver`, which is asked again where it is followed).
    if (gate.action === 'redirect') return { kind: 'redirect', target: gate.target }
    if (gen !== _navGen) return { kind: 'superseded' }

    return gate.action === 'cancel' ? { kind: 'cancel', by: gate.by } : null
  }

  /** What the `guardNotFound` option (#5114) needs of the navigation to `href`, that a step refused. */
  function pageHost(href: string, walk: Walk): GuardNotFoundHost {
    return {
      href,
      // Who goes for the not-found page is asked behind the loaders, as for every page that another one brings.
      runGlobals: (to) => runSteps(globalSteps(to, walk, 0, false), to, walk),
      page: (to, above) => {
        const at = notFoundAt(above, routes)

        return at === null ? null : resolveLoaderNotFound(to, routes, { path: to.path, at })
      },
    }
  }

  /**
   * In the browser a `notFound()` is the answer to the first load already: a
   * host that waits for it takes the page the server sent off the screen now,
   * not when the not-found page (or its chunk) is there. The gate stays shut
   * until then. After a `false` that page stays until there is another one.
   */
  function answerRefused(gate: Refusal): void {
    if (!isClient || gate.action === 'cancel' || !isNotFoundError(gate.error)) return
    initialError.set(undefined)
    _answerInitial?.({ kind: 'cancel' })
  }

  /**
   * Whether the `guardNotFound` option looks for a not-found page above who
   * refused `to`: when a step threw, and in the browser also when the first
   * address has no page and a layout around its not-found page says `false`.
   * There is no page to stay on then. The server says 403, as for any page.
   */
  function isRefusal(gate: GuardOutcome, to: ResolvedRoute, isFirst: boolean): gate is Refusal {
    return gate.action === 'threw' || (gate.action === 'cancel' && isClient && isFirst && to.isNotFound === true)
  }

  /**
   * What a refusal (`threw`) comes to, once the way to its not-found page has
   * ended with `found`. An error on that way (the chunk of the page selection,
   * a guard of the page's own) is reported on the browser's first load, and
   * the refusal stays the answer: a refused address is not loaded again.
   */
  function refusal(
    threw: GuardOutcome,
    found: ResolvedRoute | GuardOutcome,
    { gen, href, isFirst }: { gen: number; href: string; isFirst: boolean },
  ): ResolvedRoute | GuardOutcome {
    if (!isClient || !isFirst || gen !== _navGen) return found
    if (found === threw || !('action' in found) || found.action !== 'threw') return found
    // Control flow, not a failure: nothing to report.
    if (isNotFoundError(found.error)) return found
    reportNavigationFailure(found.error, href, 'guard')

    return threw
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

  async function initialSteps(to: ResolvedRoute, gen: number): Promise<InitialNavigationOutcome> {
    // The initial navigation is depth 0 of its chain: a guard that `push()`es
    // starts depth 1 (#5112).
    _chainDepth = 0
    const alive = _lifeOf(router)
    const from = initialFrom ?? START_ROUTE

    // The same preparation a navigation does, before any middleware or guard
    // (a deep link must not see a different `to.search` than a click).
    const prep = await prepareInitial(to, gen)
    if (prep !== null) return prep

    // Its steps from here on can navigate (see `_stepGen`).
    _stepGen = gen
    const redirectTarget = resolveRedirect(to)
    if (redirectTarget !== null) return { kind: 'redirect', target: redirectTarget }

    // A hydrating browser on a guard's not-found page (#5114): the server
    // ran the denied navigation once, so the browser runs none of its steps
    // and no guard. Middleware data is never sent (it may hold server-only
    // values); as on every hydrated page, the browser's comes from running
    // the route middleware, here only the page's own layouts' (#5350).
    const served = router._guardNotFound
    const route = served?.path === to.path ? resolveLoaderNotFound(to, routes, served) : to

    // The navigation's own steps. Nobody is left: `from` is what the client of a data request says.
    const walk: Walk = { gen, from, isFirst: true, asked: new Set(), nth: 0 }
    let gate: ResolvedRoute | GuardOutcome = await runSteps(route === to ? stepsOf(to, walk) : recordSteps(route, from, !served!.isNew), route, walk)
    // With the `guardNotFound` option, a `notFound()` approves the not-found
    // page above the record that denied (#5114). A navigation that started
    // while the page (or its chunk) loaded wins.
    if (route === to && opts.guardNotFound && gen === _navGen && isRefusal(gate, to, true)) {
      answerRefused(gate)
      gate = refusal(gate, await opts.guardNotFound(pageHost(initialPath, walk), to, from, gate), { gen, href: initialPath, isFirst: true })
      if (isOver(gen, gate)) return { kind: 'superseded' }
    }
    if ('action' in gate) {
      const refused = initialRefusal(gate, gen, alive)
      if (refused) return refused
    } else {
      router._guardNotFound = gate._guard
      loaderNotFound.set(to.path)
    }
    // Here, where it is still its turn, and not when somebody hears of the answer.
    router._committedMiddlewareData = ('action' in gate ? route : gate)._middlewareData ?? {}
    initialGate.set(false)

    return { kind: 'continue' }
  }

  function startInitialNavigation(supersededBy?: 'navigate'): Promise<InitialNavigationOutcome> {
    if (_initialNav) return _initialNav
    const to = resolvePage(initialPath, routes)
    const hasWork = hasInitialWork(to) || !!router._guardNotFound?.isNew
    if (hasWork) initialGate.set(true)
    if (supersededBy) {
      // An explicit navigation started before the initial pipeline did (a
      // `push()` straight after `createRouter`). That navigation runs the full
      // pipeline for ITS target; the initial route was never approved, so keep
      // it hidden until something commits.
      _initialNav = Promise.resolve({ kind: 'superseded' })
      return _initialNav
    }
    if (!hasWork) {
      // Shut for a lazy `search` that is there by now.
      initialGate.set(false)
      _initialNav = Promise.resolve({ kind: 'continue' })
      return _initialNav
    }
    loadingSignal.update((n) => n + 1)
    const gen = ++_navGen
    const ended = (async (): Promise<InitialNavigationOutcome> => {
      try {
        const outcome = await initialSteps(to, gen)
        // 'cancel' (both envs), a server 'redirect' and a server 'error' keep
        // the gate set: there is no approved route to show. `preloadComponents`
        // turns a server redirect into the HTTP redirect. After 'superseded' a
        // newer navigation clears it when it commits.
        if (outcome.kind !== 'redirect') return outcome
        if (isOver(gen, { action: 'redirect', target: outcome.target })) return { kind: 'superseded' }
        // The browser is AT the guarded URL: replace it, never push.
        if (isClient) await applyRedirect(outcome.target, true, 1, true)

        return outcome
      } catch (err) {
        // The initial pipeline threw: the gate stays SHUT (nothing of the route
        // renders unguarded). The ONE exit for every such throw: on the client
        // the app hears of it (`onError`, the console), never a silent blank
        // route; on the server it propagates (`preloadRoute` → an error
        // response).
        if (isClient) navigationFailed(err, initialPath, true, 'preparation')
        throw err
      } finally {
        endNavigation(gen, true)
      }
    })()
    _initialEnd = ended
    _initialNav = new Promise((resolve, reject) => {
      _answerInitial = resolve
      ended.then(resolve, reject)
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
    _cancel() {
      _idleGen = ++_navGen
      _isEmptied = true
      // Nothing is shown, and nothing was before. A first load that has not started yet is over too.
      void startInitialNavigation('navigate')
      _commitCount = 0
      router._shows = undefined
      committedFrom = null
      router._abortController?.abort()
      router._abortController = null
      endRefreshes()
      // Replaced, not emptied: that ends the life of the router (`_lifeOf`), and what is in flight sees it.
      router._loaderInflight = new Map()
    },
    _visit(isFirst) {
      const path = currentPath.peek()
      if (isFirst) {
        _isEmptied = 'first'
        // The page shows when this has an answer.
        initialGate.set(true)
      }
      // Another attempt.
      initialError.set(null)
      isLeaving = false

      // It is the page that the address names already: that keeps its fragment (after a click on a link, `path` has it), and
      // nothing scrolls there.
      return navigate(path + (mode === 'history' && isClient && !path.includes('#') ? window.location.hash : ''), true, 0, { options: { scroll: false, _isAgain: isTold } }).catch(
        (err: unknown) => navigationFailed(err, path, true, 'unawaited'),
      )
    },
    _show(what) {
      // The first page, before it is built: a title that it sets by itself comes after this one.
      if (!router._shows) titleDocument(untrack(routeAtPath))
      router._shows = what
      if (isTold) return
      // Once it is mounted. Whoever registers a hook meanwhile hears of it too.
      queueMicrotask(() => {
        const to = currentRoute()
        // A navigation has told of its page or will, or this one was taken away.
        if (isTold || router._isStored || !to.matched[0]) return
        isTold = true
        runAfterHooks(to, START_ROUTE)
      })
    },
    _enter() {
      router._destroyed = false
      // A navigation since has shown a page already.
      if (!initialGate.peek()) return
      // How the page ended when the last provider left is not how it starts now.
      initialError.set(null)
      isLeaving = false
      // A reset that waits loads the page itself, and counts how often. One of the app that is on its way (`push()`, then
      // the provider) goes first, too: when nothing is shown at its end, `endNavigation` does this.
      if (!router._onIdle && _navGen === _idleGen) void router._visit()
    },
    _moved: () => endRefreshes(untrack(routeAtPath)),
    _providers: 0,
    _currentRoute: currentRoute,
    _componentCache: componentCache,
    _loadingSignal: loadingSignal,
    // Not `_loadingSignal`: that counts a superseded navigation too, for as
    // long as its loader runs.
    _busy: () => (_idleGen === _navGen ? 0 : _navGen),
    _lastNavPath: null,
    _viewTick: viewTick,
    _scrollPositions: scrollManager.positions,
    _scrollBehavior: scrollBehavior,
    _erroredChunks: new Map(),
    _loaderData: new Map(),
    _loaderDataKeys: new Map(),
    _loaderDataSince: new Map(),
    _loads: 0,
    _abortController: null,
    _blockers: new Set(),
    _readyResolve,
    _onError: onError,
    _reportFailure: reportNavigationFailure,
    _linkConfig: opts.links,
    _maxCacheSize: maxCacheSize,
    _navigationStartTime: Date.now(),
    _committedMiddlewareData: {},
    _loaderNotFound: loaderNotFound,
    get _guardNotFound() {
      return guardPage.peek()
    },
    set _guardNotFound(page) {
      guardPage.set(page)
    },
    _loaderCache: new SizedMap({ maxEntries: maxCacheSize }),
    _loaderInflight: new Map(),
    _executeLoader: (record, ctx, route) => executeLoader(record, ctx, route),
    _loaderKeyOf: (record, route) => ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false ? '' : dataKeyOf(record, route)),
    _loaderMountKeyOf: getMountKey,
    _loadSearches: (matched) => loadSearches(matched),
    _reloadForStaleChunk: (path) => reloadForStaleChunk(path),
    _initialError: initialError,
    _startInitialNavigation: startInitialNavigation,
    _loadFirst: loadFirst,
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
          const f = resolvePage(normalizeTrailingSlash(fromPath, trailingSlash), routes)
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
          if (router._lastNavPath !== null && router._lastNavPath !== initialPath) throwRedirect(router._lastNavPath)

          return false
        }
      }

      // A stale-chunk reload is under way (client): do not fetch the chunk again.
      return outcome.kind !== 'cancel' && outcome.kind !== 'redirect' && !isLeaving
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

    pending: () => loadingSignal() > 0,

    isReady() {
      return (ready ??= _readyPromise.then(loadFirst))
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
      // A guard's not-found page (#5114): that page's chain, never the denied route's.
      const resolved = resolveAt(path)
      // The route's lazy `search` too: SSR renders, and the client
      // hydrates, with the validated search (#5085). For the initial path the
      // guards' pipeline already resolved it, before any guard ran.
      await loadSearches(resolved.matched)
      // Load lazy components in parallel and populate the component cache so
      // the synchronous render pass finds ready components instead of kicking
      // off async imports (which would fall back to loadingComponent).
      await Promise.all(
        resolved.matched.map(async (record) => {
          if (componentCache.has(record)) return
          const raw = record.component
          if (!isLazy(raw)) {
            if (raw) componentCache.set(record, raw)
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
      if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return
      // The route at the path, not `currentRoute()`: after a refusal the
      // initial gate hides the chain (#5108), and a revalidate is what asks
      // the server again (its guards decide; data clears the refusal).
      const to = routeAtPath()
      forgetAnswers(to.matched, to)
      const failures = await loadInPlace({ _failures: [] })
      if (failures && failures.length > 0) throw failures[0]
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
      if ((globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }).__PYREON_ROUTER_LOADERS__ === false) return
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
      router._destroyed = true
      router._cancel()
      // The data of its page goes, so the page does: the next provider loads it as on a first visit, guards included.
      if (router._providers === 0) initialGate.set(true)
      if (_suppressTimer !== undefined) clearTimeout(_suppressTimer)
      _stopPopstate?.()
      if (_hashchangeHandler) window.removeEventListener('hashchange', _hashchangeHandler)
      if (isClient && _prevScrollRestoration !== null) {
        window.history.scrollRestoration = _prevScrollRestoration
      }
      if (_devAnchorWarn) document.removeEventListener('click', _devAnchorWarn)
      memEntries.length = 0
      // The guards and hooks of the app stay: the next provider that shows this router must not show a page unguarded.
      // Release beforeunload for any remaining blockers
      for (const blocker of router._blockers) blocker._end?.()
      router._blockers.clear()
      componentCache.clear()
      router._loaderData.clear()
      router._loaderDataKeys.clear()
      router._loaderCache.clear()
      // Clear global ref so stale router doesn't survive in SSR or re-creation
      if (_activeRouter === router) _activeRouter = null
      if (_navOwner === router) _navOwner = null
      if (process.env.NODE_ENV !== 'production' && isClient) {
        const g = globalThis as Record<string, unknown>
        if (g.__pyreon_hmr_swap__ === router._hmrSwap) {
          delete g.__pyreon_hmr_swap__
        }
      }
      const started = router._navigationStartTime
      router._onIdle?.()
      // While a reset runs, one that waits for its end goes on.
      if ((globalThis as WithUsers).__PYREON_USERS__ !== false && _navGen !== _idleGen) router._navigationStartTime = started
    },

    _resolve: resolveAt,

    // Dev-only HMR coordinator — see RouterInstance._hmrSwap JSDoc.
    // Gated to dev+browser so it's tree-shaken from production bundles.
    ...(process.env.NODE_ENV !== 'production' && isClient
      ? {
          _hmrSwap(id: string, mod: unknown): boolean {
            const m = mod as { default?: ComponentFn; search?: unknown } | ComponentFn | null
            const edited = routeAtPath().matched.filter(({ component: raw }) => isLazy(raw) && raw._hmrId && _hmrIdMatches(raw._hmrId, id))
            // A lazy `search` from the edited module replaces the cached one,
            // and the route on screen reads its search again (#5085).
            if (typeof m === 'object' && m?.search !== undefined) {
              swapSearch(
                edited,
                m.search,
                () => searchVersion.update((n) => n + 1),
                (error) => reportNavigationFailure(error, currentPath.peek()),
              )
            }
            const next: ComponentFn | undefined =
              typeof m === 'function' ? m : (m?.default ?? undefined)
            // No default export in the fresh namespace (named-only edit, or
            // the module no longer exports a component) — let the plugin
            // fall back to an automatic reload rather than blank the route.
            if (typeof next !== 'function') return false

            for (const record of edited) {
              componentCache.set(record, next)
              router._erroredChunks.delete(record)
            }
            // Bump `viewTick` (never the loading counter) so `RouterView`'s
            // `depthEntry` computed re-emits. `depthEntry`'s `equals` compares `comp` identity, so only the
            // depth whose component actually changed re-renders — every
            // other depth (layout, siblings) stays mounted, signals intact.
            if (edited.length > 0) viewTick.update((n) => n + 1)

            return edited.length > 0
          },
        }
      : {}),
  }

  // `resetScope('user')`: the page leaves, its data goes, the URL is visited afresh.
  _holdsInstance(router, resetRouter, 'page')

  // The last step, so a `createRouter` that throws leaves no listener behind.
  _stopPopstate = _popstateHandler && _onPopstate(_popstateHandler)
  if (_hashchangeHandler) window.addEventListener('hashchange', _hashchangeHandler)
  if (_devAnchorWarn) document.addEventListener('click', _devAnchorWarn)

  // This (newest) client router owns browser-history restoration for
  // cancelled traversals — see `_navOwner`.
  if (_popstateHandler || _hashchangeHandler) _navOwner = router

  // Initial route is resolved synchronously; its guard pipeline starts on the
  // next microtask at the latest (so guards registered with `router.beforeEach()`
  // right after `createRouter` are included). `isReady()` waits until it has
  // settled, including a redirect it triggered, and for the first page's loaders.
  queueMicrotask(() => {
    const settled = () => {
      if (router._readyResolve) {
        router._readyResolve()
        router._readyResolve = null
      }
    }
    startInitialNavigation().then(() => _initialEnd).then(settled, settled)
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

/** HMR: the newest `search` of a record. Weak: it goes with the record. */
const _edited = new WeakMap<RouteRecord, unknown>()

/**
 * HMR: `search` is what the module of `records` exports now. It takes the
 * place of their lazy one, when it is loaded and no newer edit has come.
 */
function swapSearch(records: RouteRecord[], search: unknown, swapped: () => void, failed: (error: unknown) => void): void {
  const own = records.filter((record) => record.search?._defineSearch.set)
  if (own.length === 0) return
  for (const record of own) _edited.set(record, search)
  const swap = (): void => {
    for (const record of own) if (_edited.get(record) === search) record.search!._defineSearch.set!(search)
    swapped()
  }
  const load = (search as Partial<RouteSearch> | null)?._defineSearch?.load
  if (load) load().then(swap).catch(failed)
  else swap()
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
  const segments = path.split('/')
  const { length } = base.split('/')

  return _readAddress(segments.slice(0, length).join('/')) === _readAddress(base, true) ? `/${segments.slice(length).join('/')}` : path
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
    let end = pathPart.length
    while (end > 1 && pathPart[end - 1] === '/') end--

    return end === pathPart.length ? path : pathPart.slice(0, end) + suffix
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

import type { ComponentFn, VNodeChild } from '@pyreon/core'
import type { LoaderKeys } from './query-read-keys'
import type { ServerData } from './server-data'
import type { RouterTabs } from './tabs'
import type { LinkConfig } from './typed-routes'

export type { ComponentFn }

// ─── Path param extraction ────────────────────────────────────────────────────

/**
 * Extracts typed params from a path string at compile time.
 * Supports optional params via `:param?` — their type is `string | undefined`.
 *
 * @example
 * ExtractParams<'/user/:id/posts/:postId'>
 * // → { id: string; postId: string }
 *
 * ExtractParams<'/user/:id?'>
 * // → { id?: string | undefined }
 */
export type ExtractParams<T extends string> = T extends `${string}:${infer Param}*/${infer Rest}`
  ? { [K in Param]: string } & ExtractParams<`/${Rest}`>
  : T extends `${string}:${infer Param}*`
    ? { [K in Param]: string }
    : T extends `${string}:${infer Param}?/${infer Rest}`
      ? { [K in Param]?: string | undefined } & ExtractParams<`/${Rest}`>
      : T extends `${string}:${infer Param}?`
        ? { [K in Param]?: string | undefined }
        : T extends `${string}:${infer Param}/${infer Rest}`
          ? { [K in Param]: string } & ExtractParams<`/${Rest}`>
          : T extends `${string}:${infer Param}`
            ? { [K in Param]: string }
            : Record<never, never>

// ─── Route meta ───────────────────────────────────────────────────────────────

/**
 * Route metadata interface. Extend it via module augmentation to add custom fields:
 *
 * @example
 * // globals.d.ts
 * declare module "@pyreon/router" {
 *   interface RouteMeta {
 *     requiresRole?: "admin" | "user"
 *     pageTitle?: string
 *   }
 * }
 */
export interface RouteMeta {
  /** Sets document.title on navigation */
  title?: string
  /** Page description (for meta tags) */
  description?: string
  /** If true, guards can redirect to login */
  requiresAuth?: boolean
  /** Scroll behavior for this route */
  scrollBehavior?: 'top' | 'restore' | 'none'
  /**
   * Run navigations TO this route inside `document.startViewTransition()`
   * (`true`) or never (`false`). Default: the router's `viewTransition`
   * option, which is `false`. Merged down the matched chain like any meta, so
   * a layout route's `viewTransition: true` covers its children.
   */
  viewTransition?: boolean
}

// ─── Resolved route ───────────────────────────────────────────────────────────

export interface ResolvedRoute<
  P extends Record<string, string | undefined> = Record<string, string>,
  Q extends Record<string, string> = Record<string, string>,
> {
  path: string
  params: P
  query: Q
  hash: string
  /** All matched records from root to leaf (one per nesting level) */
  matched: RouteRecord[]
  /**
   * Pre-merged route metadata for the resolved chain.
   *
   * **Frozen — do not mutate.** This object is shared across every
   * navigation that resolves through the same FlattenedRoute (in
   * particular, dynamic routes like `/posts/[id]` see the SAME meta
   * object identity for /posts/42 and /posts/99 — that's the cache that
   * keeps `resolveRoute` O(1)). Mutation would silently pollute the
   * cache for every future navigation; `Object.freeze` makes such
   * mutation throw in strict mode (every module file is strict by
   * default). To carry per-navigation state, attach it to your own
   * store / context — never write through `route.meta`.
   */
  meta: Readonly<RouteMeta>
  /**
   * Validated search params — populated when the matched route has `validateSearch`.
   * Contains the typed result of `validateSearch(query)`. Use `useValidatedSearch()`
   * to access this in components with full type inference.
   * Empty object `{}` when no `validateSearch` is configured.
   */
  search?: Record<string, unknown> | undefined
  /** Middleware data attached during navigation (populated by middleware chain) */
  _middlewareData?: Record<string, unknown> | undefined
  /**
   * `true` when the URL didn't match any route AND a parent record's
   * `notFoundComponent` was used as a synthetic fallback leaf. The
   * `matched` chain ends with a synthetic `RouteRecord` rendering the
   * not-found component INSIDE all its ancestor layouts — so 404 pages
   * carry the same chrome (headers, footers, navigation) as regular
   * pages. SSR handlers read this to set HTTP status 404.
   */
  isNotFound?: boolean
  /**
   * Internal: set on an in-flight navigation's `to` when one of its loaders
   * (or the data endpoint) reported `notFound()`. `commitNavigation` turns it
   * into the router's loader-not-found state for that path.
   */
  _loaderNotFound?: boolean | undefined
  /**
   * @internal The path a navigation was asked for (query as written), so a
   * document load of it keeps repeated keys and spelling the parsed `query`
   * cannot.
   */
  _href?: string | undefined
  /** @internal Part of a fresh document's cold-start chain (the reload belt applies). */
  _coldStart?: boolean | undefined
  /**
   * @internal A guard's `notFound()` page (#5114): its state (the router's
   * `_guardNotFound` once it commits). The data request compares its `at`
   * with the server's.
   */
  _guard?: GuardNotFoundState | undefined
}

/**
 * @internal How one guard step of a navigation ended. `threw.pos`: the step
 * that threw (a guard's `notFound()` page is looked up above it, #5114): `~i`
 * for record i's middleware, `i` for its `beforeEnter`, `matched.length + k`
 * for global guard k; none for a `beforeLeave`.
 */
export type GuardStepOutcome =
  | { action: 'continue' }
  /** `by`: the guard that returned `false`, for messages. */
  | { action: 'cancel'; by?: string | undefined }
  | { action: 'redirect'; target: string }
  | { action: 'threw'; error: unknown; pos?: number | undefined }

/**
 * @internal What `guardNotFoundPages()` needs of the navigation it serves.
 * The router's own functions, so the page selection imports nothing at
 * runtime (its browser chunk moves no shared module out of the entry).
 */
export interface GuardNotFoundHost {
  /** The global guards, in order. */
  readonly guards: readonly NavigationGuard[]
  /** The not-found page for `to`, looked up for `guard.at` (`resolveLoaderNotFound`). */
  page(to: ResolvedRoute, guard: GuardNotFoundState): ResolvedRoute
  /**
   * Run `page`'s route middleware (setting its `_middlewareData` when they
   * continue). `threw.pos` is in `page`'s numbering.
   */
  middleware(page: ResolvedRoute, from: ResolvedRoute): Promise<GuardStepOutcome>
  /** Run one guard for this navigation (a superseded navigation answers `cancel`). */
  run(guard: NavigationGuard, to: ResolvedRoute, from: ResolvedRoute): Promise<GuardStepOutcome>
}

/**
 * The router's `guardNotFound` option, from `guardNotFoundPages()` (#5114):
 * the not-found page for a navigation whose guard or route middleware threw
 * `notFound()` (its guards approved), or how its guards ended instead.
 */
export type GuardNotFoundPages = (
  host: GuardNotFoundHost,
  to: ResolvedRoute,
  from: ResolvedRoute,
  error: unknown,
  pos: number | undefined,
) => Promise<ResolvedRoute | Exclude<GuardStepOutcome, { action: 'continue' }>>

/** `guardNotFoundPages(options)`. */
export interface GuardNotFoundPagesOptions {
  /**
   * Runs at a guard's `notFound()` that has a not-found page, before that
   * page's chain (its middleware, guards and loaders, run again from the
   * start) and its render. Default: start the active server request's store
   * registries over (`@pyreon/runtime-server`; nothing in a browser or
   * outside a request), so the page and the state it sends to the browser
   * hold only what the page's own chain wrote, never what the denied route's
   * steps did. Pass your own to reset other per-request state as well.
   */
  readonly onDenial?: (() => void) | undefined
}

/** See `RouterInstance._guardNotFound`. */
export interface GuardNotFoundState {
  readonly path: string
  /** The path the not-found page is looked up for (`resolveLoaderNotFound`'s `at`). */
  readonly at: string
}

/** Internal: how the initial navigation's guard pipeline ended. */
export type InitialNavigationOutcome =
  | { kind: 'continue' }
  | { kind: 'redirect'; target: string }
  /** `by` names what cancelled (a guard's function name, or route middleware) for dev warnings. */
  | { kind: 'cancel'; by?: string }
  | { kind: 'superseded' }
  /** Server only: a guard or route middleware threw. The route is never rendered. */
  | { kind: 'error'; error: unknown }

// ─── Lazy component ───────────────────────────────────────────────────────────

export const LAZY_SYMBOL = Symbol('pyreon.lazy')

export interface LazyComponent {
  readonly [LAZY_SYMBOL]: true
  readonly loader: () => Promise<ComponentFn | { default: ComponentFn }>
  /** Optional component shown while the lazy chunk is loading */
  readonly loadingComponent?: ComponentFn
  /** Optional component shown after all retries have failed */
  readonly errorComponent?: ComponentFn
  /**
   * Dev-only module id, emitted by `@pyreon/zero`'s fs-router codegen as
   * `lazy(() => import("/abs/X"), { hmrId: "/abs/X" })`. The HMR coordinator
   * keys the active route's matched records by this id so a hot-updated
   * module can be swapped IN PLACE (no page reload) using the fresh module
   * Vite hands the `import.meta.hot.accept` callback — sidestepping the
   * stale-`?t=` problem where re-running the dynamic-import thunk inside a
   * non-invalidated virtual routes module would return the OLD module.
   * Inert in production (no coordinator is registered when not in dev).
   */
  readonly _hmrId?: string
}

export function lazy(
  loader: () => Promise<ComponentFn | { default: ComponentFn }>,
  options?: { loading?: ComponentFn; error?: ComponentFn; hmrId?: string },
): LazyComponent {
  return {
    [LAZY_SYMBOL]: true,
    loader,
    ...(options?.loading ? { loadingComponent: options.loading } : {}),
    ...(options?.error ? { errorComponent: options.error } : {}),
    ...(options?.hmrId ? { _hmrId: options.hmrId } : {}),
  }
}

export function isLazy(c: RouteComponent): c is LazyComponent {
  return typeof c === 'object' && c !== null && (c as LazyComponent)[LAZY_SYMBOL] === true
}

export type RouteComponent = ComponentFn | LazyComponent

// ─── Lazy search validator ────────────────────────────────────────────────────

/** A route's `validateSearch`: raw query in, typed search out. */
export type SearchValidator = (raw: Record<string, string>) => Record<string, unknown>

const LAZY_SEARCH: unique symbol = Symbol.for('pyreon.lazySearch') as never

/** @internal The loading state of a {@link lazyValidateSearch} validator. */
export interface LazySearchState {
  /** Load the real validator (deduped); resolves once it is in place. */
  load: () => Promise<void>
  /** Whether the real validator is in place. */
  ready: () => boolean
  /** Put a validator in place directly (HMR: the edited module's export). */
  set: (fn: SearchValidator) => void
}

/**
 * A `validateSearch` that lives in a module loaded on demand — the route's own
 * lazy chunk (#5085). The router resolves it in the ASYNC part of a navigation
 * (before middleware, guards and loaders run, before commit), in
 * `preloadComponents` (SSR, SSG, the hydrating client), when `RouterView`
 * loads the route's lazy component, and in `prefetchLoaderData`; from then on
 * it validates synchronously. Matching itself is synchronous, so a route
 * resolved BEFORE that (`router.resolve(path)`, a `<Link>` active check, a
 * `useRoute()` read in a component of ANOTHER, already-loaded route) carries
 * the RAW query as its `search`. A component of the route itself only renders
 * after its module is loaded, so it never observes the raw search. A plain
 * function `validateSearch` (any route record written by hand) is used as
 * is, fully synchronous. zero's file-system router emits this for a lazy page
 * that exports `validateSearch`.
 *
 * @example
 * { path: '/search', component: lazy(() => import('./search')),
 *   validateSearch: lazyValidateSearch(() => import('./search').then((m) => m.validateSearch)) }
 */
export function lazyValidateSearch(load: () => Promise<SearchValidator>): SearchValidator {
  let real: SearchValidator | null = null
  let pending: Promise<void> | null = null
  // Bumped by `set` (HMR): a load that started before it must not overwrite it.
  let version = 0
  const validator = ((raw: Record<string, string>) => (real ? real(raw) : { ...raw })) as SearchValidator & {
    [LAZY_SEARCH]: LazySearchState
  }
  validator[LAZY_SEARCH] = {
    load: () => {
      const started = version

      return (pending ??= load().then(
        (fn) => {
          if (version === started) real = fn
        },
        (err: unknown) => {
          // A failed chunk can be retried by the next navigation.
          pending = null
          throw err
        },
      ))
    },
    ready: () => real !== null,
    set: (fn) => {
      version++
      real = fn
    },
  }

  return validator
}

/** @internal The lazy-validator state of a record's `validateSearch`, if it is one. */
export function _lazySearchState(record: RouteRecord): LazySearchState | undefined {
  return (record.validateSearch as { [LAZY_SEARCH]?: LazySearchState } | undefined)?.[LAZY_SEARCH]
}

/** @internal The not-yet-loaded lazy validators of a matched chain, with their records. */
export function _pendingSearchValidators(
  matched: readonly RouteRecord[],
): Array<{ record: RouteRecord; state: LazySearchState }> {
  const out: Array<{ record: RouteRecord; state: LazySearchState }> = []
  for (const record of matched) {
    const state = _lazySearchState(record)
    if (state !== undefined && !state.ready()) out.push({ record, state })
  }

  return out
}

// ─── Navigation guard ─────────────────────────────────────────────────────────

export type NavigationGuardResult = boolean | string | undefined

/**
 * A route guard (`beforeEnter`, `beforeEach`). Returns `true` / `undefined`
 * to allow, `false` to cancel, or a path to redirect.
 *
 * It runs on the SERVER too: for a deep link's render and for the data
 * request of every client navigation to a route with a `serverLoader`. Its
 * server answer gates both, so a guard that can only decide in the browser
 * returns `true` there (`isServer || …`) and the data is protected by the
 * loader or route middleware; a throw on the server answers 500.
 *
 * On a data request `from` is the route the client says it navigates from
 * (START when absent or unresolvable). It is client-supplied: use it for
 * navigation UX only, never for an access decision.
 */
export type NavigationGuard = (
  to: ResolvedRoute,
  from: ResolvedRoute,
) => NavigationGuardResult | Promise<NavigationGuardResult>

/**
 * What a navigation ultimately did — the resolved value of
 * `router.push()` / `router.replace()`:
 *   - `'committed'`  — the target route (or a redirect it chained into) is
 *     now the current route;
 *   - `'cancelled'`  — a blocker / guard / middleware / the redirect-depth
 *     cap refused it; the current route is unchanged;
 *   - `'superseded'` — a newer navigation started while this one was in
 *     flight and won; this one never committed.
 *
 * Mirrors Vue Router's navigation-failure detection in a value-first shape:
 * `if (await router.push('/checkout') !== 'committed') { … }`. Callers that
 * ignore the value keep working (`await router.push(...)` — the promise
 * still settles exactly when the navigation settles).
 */
export type NavigationResult = 'committed' | 'cancelled' | 'superseded'

/**
 * Per-navigation options for `router.push` / `router.replace`.
 *
 * Both default to `true`, EXCEPT for an in-place `replace()` (same matched
 * route, same params, same hash; only the query changes), where both default to
 * `false`: that is an edit of the current page (a search box, a filter), not a
 * new page. Pass them explicitly to decide either way — e.g. a query-only
 * `push()` that should keep the scroll position.
 */
export interface NavigateOptions {
  /**
   * Apply the router's scroll handling after the commit (`scrollBehavior`,
   * default `'top'`). `false` leaves the scroll position alone and does not
   * consult `scrollBehavior` at all.
   */
  scroll?: boolean
  /**
   * `true` runs this commit inside a View Transition (when the browser
   * supports it and the route's `meta.viewTransition` is not `false`), even
   * if the router's transitions are off (they are opt-in). `false` commits
   * without one. Unset: the route's meta, then the router's `viewTransition`.
   */
  viewTransition?: boolean
}

export type AfterEachHook = (to: ResolvedRoute, from: ResolvedRoute) => void

// ─── Route middleware ────────────────────────────────────────────────────────

/**
 * Context object passed through the middleware chain.
 * Middleware can read/write arbitrary data on `ctx.data`.
 */
export interface RouteMiddlewareContext {
  /** The route being navigated to. */
  to: ResolvedRoute
  /** The route being navigated from. */
  from: ResolvedRoute
  /** Shared data — middleware can accumulate state here for downstream middleware/components. */
  data: Record<string, unknown>
}

/**
 * Route middleware function. Called before guards.
 * - Return nothing/undefined to continue
 * - Return `false` to cancel navigation
 * - Return a string to redirect
 */
export type RouteMiddleware = (
  ctx: RouteMiddlewareContext,
) => void | false | string | Promise<void | false | string>

// ─── Navigation blockers ──────────────────────────────────────────────────────

/**
 * Called before each navigation. Return `true` to block, `false` to allow.
 * Async blockers are supported (e.g. to show a confirmation dialog).
 */
export type BlockerFn = (to: ResolvedRoute, from: ResolvedRoute) => boolean | Promise<boolean>

export interface Blocker {
  /** Unregister this blocker so future navigations proceed freely. Idempotent. */
  remove(): void
}

export interface BlockerOptions {
  /**
   * Whether closing or reloading the tab shows the browser's "Leave site?"
   * prompt. The browser asks synchronously and cannot wait for a Promise.
   *
   * - omitted (default): the blocker itself is asked, called synchronously
   *   with the current route as both `to` and `from`; the prompt shows only
   *   when it returns `true`. A blocker that returns a Promise counts as
   *   blocking (the answer cannot be awaited) — pass this option for one.
   * - `true` / `false`: always / never prompt while the blocker is active.
   * - a function: prompt when it returns `true` (e.g. `() => form.isDirty()`).
   */
  beforeUnload?: boolean | (() => boolean) | undefined
}

// ─── Route loaders ────────────────────────────────────────────────────────────

export interface LoaderContext {
  params: Record<string, string>
  query: Record<string, string>
  /** Aborted when a newer navigation supersedes this one */
  signal: AbortSignal
  /**
   * The incoming HTTP `Request` — populated only when the loader runs on the
   * server with one (`preloadRoute`, the data endpoint's `runServerLoaders`,
   * `prefetchLoaderData` given a request); `undefined` on every CSR
   * navigation and in a build with no request (zero's SSG).
   * A `serverLoader` on zero's data endpoint gets a `Request` for the PAGE's
   * URL (query as written) with the visitor's headers: what a full page load
   * of the same URL gives it (also as `currentRequest()`). The headers the
   * browser sets for a `fetch` differ: `Accept`, `Sec-Fetch-Mode` /
   * `Sec-Fetch-Dest`, and `Referer` (the page on screen).
   * Lets server-side loaders read cookies / auth headers and decide whether
   * to `throw redirect('/login')` BEFORE the layout renders.
   *
   * An accessor: reading it (destructuring `{ request }` or spreading the
   * context included) counts as reading `currentRequest()`. During a page
   * render that marks the request per-visitor: its response grants no
   * shared-cache permission and ISR neither stores nor serves the page,
   * because the loader's result can depend on what this visitor sent (even a
   * read of `request.url` counts). A loader that never reads it leaves the
   * page cacheable: read `params` / `query` for the URL, and decide
   * visitor-dependent redirects in route middleware (in `@pyreon/zero` it
   * runs in front of the ISR cache, for every request).
   *
   * The mark goes to the request the loader ran for, wherever the read
   * happens (shared code that reads the context later, in another request
   * or in none), and to the request reading it. Assigning `ctx.request`
   * replaces it; reading it back still marks.
   *
   * @example
   * loader: ({ request }) => {
   *   const cookie = request?.headers.get('cookie') ?? ''
   *   const sid = cookie.match(/sid=([^;]+)/)?.[1]
   *   if (!sid) redirect('/login')
   *   return { sid }
   * }
   */
  request?: Request
}

export type RouteLoaderFn = (ctx: LoaderContext) => Promise<unknown>

/**
 * Derive a loader's RESOLVED data type from the loader function itself —
 * "derive, don't annotate twice". Works for async loaders (unwraps the
 * Promise via `Awaited`) and sync-returning ones alike.
 *
 * Type-only, zero runtime bytes. Pair it with `useLoaderData`:
 *
 * @example
 * ```ts
 * // routes/posts.tsx
 * export const loader = async () => ({ posts: await fetchPosts() })
 *
 * function PostsPage() {
 *   const data = useLoaderData<LoaderData<typeof loader>>()
 *   // data: { posts: Post[] } — follows the loader, no second annotation
 * }
 * ```
 */
export type LoaderData<L> = L extends (...args: never[]) => infer R ? Awaited<R> : never

// ─── Route record ─────────────────────────────────────────────────────────────

export interface RouteRecord<TPath extends string = string> {
  /** Path pattern — supports `:param` segments and `(.*)` wildcard */
  path: TPath
  component: RouteComponent
  /** Optional route name for named navigation */
  name?: string
  /** Metadata attached to this route */
  meta?: RouteMeta
  /**
   * Redirect target. Evaluated before guards.
   * String: redirect to that path.
   * Function: called with the resolved route, return path string.
   */
  redirect?: string | ((to: ResolvedRoute) => string)
  /** Guard(s) run only for this route, before global beforeEach guards */
  beforeEnter?: NavigationGuard | NavigationGuard[]
  /** Guard(s) run before leaving this route. Return false to cancel. */
  beforeLeave?: NavigationGuard | NavigationGuard[]
  /**
   * Alternative path(s) for this route. Alias paths render the same component
   * and share guards, loaders, and metadata with the primary path.
   *
   * @example
   * { path: "/user/:id", alias: ["/profile/:id"], component: UserPage }
   */
  alias?: string | string[]
  /** Child routes rendered inside this route's component via <RouterView /> */
  children?: RouteRecord[]
  /**
   * Data loader — runs before navigation commits, in parallel with sibling loaders.
   * The result is accessible via `useLoaderData()` inside the route component.
   * Receives an AbortSignal that fires if a newer navigation supersedes this one.
   */
  loader?: RouteLoaderFn
  /**
   * Phase 5 — SERVER loader. Present as a real function ONLY in the
   * server module graph (zero's fs-router emits the `.server.ts` sibling
   * import for SSR builds exclusively); the client graph carries just
   * `hasServerLoader`. On the server it runs exactly like `loader` (full
   * `LoaderContext`, incl. `request` during SSR). A record must not have
   * BOTH — zero's scanner fails the build with the fix spelled out.
   */
  serverLoader?: RouteLoaderFn
  /**
   * Phase 5 — serializable marker that this record has a server loader.
   * On client-side navigations the router fetches the whole matched
   * chain's server-loader data in ONE request from the data endpoint
   * (default `/_pyreon/data`) instead of running anything locally.
   */
  hasServerLoader?: boolean
  /**
   * When true, the router shows cached loader data immediately (stale) and
   * revalidates in the background. The component re-renders once fresh data arrives.
   * Only applies when navigating to a route that already has cached loader data.
   */
  staleWhileRevalidate?: boolean
  /**
   * Cache key function for loader data. Returns a string key derived from
   * route params/query. When the key matches cached data, the loader is
   * skipped (cache hit). Default: path + params + the values of the query
   * parameters the loader READ on its last run (`ctx.query` records them;
   * enumerating it counts as reading all of them), so a loader that reads no
   * parameter is not re-run by a query-only navigation and unrelated
   * parameters (`utm_source`) do not refetch. Read the query through
   * `ctx.query` (not `location`), or set a `loaderKey`. It also decides when `RouterView` remounts the page: a
   * different `loaderKey` remounts it, while under the default key a
   * query-only navigation keeps the page mounted and the new data arrives
   * through `useLoaderData()`.
   *
   * @example
   * ```ts
   * loaderKey: ({ params }) => `user-${params.id}`
   * ```
   */
  loaderKey?: (ctx: Pick<LoaderContext, 'params' | 'query'>) => string
  /**
   * Time in ms to keep cached loader data before garbage collection.
   * Default: 300000 (5 minutes). Set to 0 to disable caching.
   * Stale data is still served immediately if `staleWhileRevalidate` is true.
   */
  gcTime?: number
  /**
   * Component rendered when this route's loader throws an error, or its
   * component throws while it renders (a server render then answers 500).
   */
  errorComponent?: ComponentFn
  /**
   * Component rendered when a URL doesn't match any descendant route under
   * this record's path. Acts as a "404 within layout" — the matched chain
   * is `[...ancestors, this, syntheticLeaf]` so the not-found component
   * renders INSIDE this layout's chrome. fs-router attaches this when it
   * detects a `_404.tsx` / `_not-found.tsx` file under this layout.
   */
  notFoundComponent?: ComponentFn
  /**
   * Component rendered while this route's loader is running.
   * Only shown after `pendingMs` (default: 0) to avoid flash on fast loads.
   * Once shown, displayed for at least `pendingMinMs` (default: 200) to avoid flicker.
   */
  pendingComponent?: ComponentFn
  /** Delay in ms before showing pendingComponent (default: 0). Prevents flash on fast loaders. */
  pendingMs?: number
  /** Minimum display time in ms for pendingComponent once shown (default: 200). Prevents flicker. */
  pendingMinMs?: number
  /**
   * Validate and transform raw query string parameters into typed values.
   * Receives the raw `Record<string, string>` from the URL and returns
   * a typed object. The validated result is available via `useValidatedSearch()`.
   *
   * Accepts any function — use Zod `.parse`, Valibot, or a plain function:
   *
   * @example
   * ```ts
   * // Plain function:
   * validateSearch: (raw) => ({
   *   page: Number(raw.page) || 1,
   *   q: raw.q ?? '',
   * })
   *
   * // With Zod:
   * validateSearch: z.object({
   *   page: z.coerce.number().default(1),
   *   q: z.string().default(''),
   * }).parse
   * ```
   *
   * A validator in a lazily loaded module: `lazyValidateSearch(() => import(…))`
   * (resolved during the navigation; see {@link lazyValidateSearch}).
   */
  validateSearch?: SearchValidator
  /**
   * The server-data client for a record with `hasServerLoader` (see
   * `serverData()`); zero's generated routes set it. A router option of the
   * same name covers every record.
   */
  serverData?: ServerData
  /** Per-route middleware — runs before guards, can accumulate context data. */
  middleware?: RouteMiddleware | RouteMiddleware[]
}

// ─── Router options ───────────────────────────────────────────────────────────

export type ScrollBehaviorFn = (
  to: ResolvedRoute,
  from: ResolvedRoute,
  savedPosition: number | null,
) => 'top' | 'restore' | 'none' | number

export interface RouterOptions {
  routes: RouteRecord[]
  /**
   * Global guards, run in order before every navigation, after any per-route `beforeEnter`. Same contract as
   * `router.beforeEach(guard)`, which appends to this list. Declaring them here is the form that also crosses to
   * iOS and Android, where there is no imperative registration.
   *
   * @example
   * createRouter({ routes, beforeEach: [(to) => to.path !== '/admin' || isAdmin()] })
   */
  beforeEach?: NavigationGuard[]
  /** Hooks run after every committed navigation. Same contract as `router.afterEach(hook)`, which appends. */
  afterEach?: AfterEachHook[]
  /**
   * Where the location lives:
   *   - `'hash'` (default) — in `location.hash`;
   *   - `'history'` — in the path, written with `pushState`;
   *   - `'memory'` — in an entry stack inside the router. Nothing is read
   *     from or written to `window.history` / `location`, no window listener
   *     is attached, and `document.title` is left alone, so the router can be
   *     embedded in a page that already has one (a live demo, a widget, a test
   *     harness) and works with no `window` at all. `push` / `replace` /
   *     `back` / `forward` / `go` run the full navigation pipeline against the
   *     stack. `<RouterLink>` renders the plain route path as its `href`
   *     (there is no real URL to open in a new tab). Scroll is managed only
   *     when `scrollBehavior` is set, View Transitions are not used, and an
   *     external `redirect('https://…')` resolves `'cancelled'` instead of
   *     leaving the page. Start position: `initialEntries` / `initialIndex`.
   */
  mode?: 'hash' | 'history' | 'memory'
  /**
   * `mode: 'memory'` only — the entry stack the router starts with, oldest
   * first. Default: `[url ?? '/']`. Ignored by the other modes, which read the
   * page URL.
   *
   * @example
   * createRouter({ routes, mode: 'memory', initialEntries: ['/', '/users/1'] })
   */
  initialEntries?: string[]
  /**
   * `mode: 'memory'` only — the index in `initialEntries` the router starts
   * at. Default: the last entry. An index outside the stack is clamped (with a
   * dev warning).
   */
  initialIndex?: number
  /**
   * Phase 5 — endpoint the client-side router fetches server-loader data
   * from on navigations (one request per navigation for the whole matched
   * chain). Default `"/_pyreon/data"` — zero's `createServer` auto-mounts
   * it; prefix with your `base` for sub-path deploys.
   */
  dataEndpoint?: string
  /**
   * The client for routes with server loaders (`hasServerLoader`):
   * `serverData()` from `@pyreon/router`. A separate value, so a router
   * without server loaders does not bundle it; a record may carry its own
   * (zero's generated routes do).
   */
  serverData?: ServerData
  /**
   * How loader results are keyed when a route has no `loaderKey`.
   * `queryReadKeys()` keys on the query parameters each loader reads (#5089),
   * so a layout loader that reads none is not re-run by a child's search.
   * Without it, on the WHOLE query (a loader re-runs on any query change).
   * A separate value so an app without loaders does not bundle it; zero
   * passes it for apps whose routes declare loaders.
   */
  loaderKeys?: LoaderKeys
  /**
   * `guardNotFoundPages()`: a guard's or route middleware's `notFound()`
   * renders the app's not-found page above the record that denied (#5114),
   * once that page's own guards approve it. Without it the navigation keeps
   * the bare outcome (the server's bare 404, a cancelled client navigation),
   * and the bundle does not carry the selection. Before the page's chain
   * (its middleware and guards, run again from the start) the server
   * request's stores start over, so the state sent with the page is what
   * that chain wrote; a server host answers the page `private, no-store`.
   * The step that denied is not run again and its writes are discarded on
   * the server, so a guard that loads a session and denies leaves the page
   * without it (load it in an earlier step). A browser's stores do not start
   * over: the denier's writes stay there.
   * `@pyreon/server` and zero pass it to their server and browser routers;
   * a hand-built setup passes it on both sides. A browser router without it
   * still hydrates a page the server sent. SSG does not pass it (a
   * guard-denied path is not prerendered).
   */
  guardNotFound?: GuardNotFoundPages | undefined
  /**
   * Base path for the application. Used when deploying to a sub-path
   * (e.g. `"/app"` for `https://example.com/app/`).
   * Only applies in history mode. Must start with `/`.
   * Default: `""` (no base path).
   */
  base?: string
  /**
   * Global scroll behavior. Per-route meta.scrollBehavior takes precedence.
   * Default: "top"
   */
  scrollBehavior?: ScrollBehaviorFn | 'top' | 'restore' | 'none'
  /**
   * Run route changes inside `document.startViewTransition()` where the
   * browser has it. Default: `false`. Per-route `meta.viewTransition` takes
   * precedence (`true` opts one route in, `false` opts it out).
   *
   * Off by default because a transition has a cost on every navigation, in
   * every browser that supports it: the DOM swap waits for the browser to
   * capture the old page (the next frame, ~16 ms instead of well under 1 ms),
   * and while the cross-fade runs (250 ms by default) the page is not
   * hit-testable, so clicks land on the transition overlay instead of the new
   * page. Turn it on when the animation is worth that.
   *
   * Skipped regardless under `prefers-reduced-motion: reduce` and in
   * `mode: 'memory'`.
   */
  viewTransition?: boolean
  /**
   * Initial URL for SSR. On the server, window.location is unavailable;
   * pass the request URL here so the router resolves the correct route.
   *
   * @example
   * // In your SSR handler:
   * const router = createRouter({ routes, url: req.url })
   */
  url?: string
  /**
   * Called when a route loader throws. If not provided, errors are logged
   * and the navigation continues with `undefined` data for the failed loader.
   * Return `false` to cancel the navigation.
   */
  onError?: (err: unknown, route: ResolvedRoute) => undefined | false
  /**
   * Maximum number of resolved lazy components to cache.
   * When exceeded, the oldest entry is evicted.
   * Default: 100.
   */
  maxCacheSize?: number
  /**
   * Trailing slash handling:
   *   - `"strip"` — removes trailing slashes before matching (default)
   *   - `"add"` — ensures paths always end with `/`
   *   - `"ignore"` — no normalization
   */
  trailingSlash?: 'strip' | 'add' | 'ignore'
  /**
   * `<RouterLink>` external-link behaviour (same-origin-absolute policy,
   * new-tab, and `rel`). See {@link LinkConfig}.
   */
  links?: LinkConfig
  /**
   * Per-tab back stacks for a tab-bar app, built with `routerTabs([...])`.
   * Each tab owns its own stack of entries, rooted at `root`; the router keeps
   * one ACTIVE tab, and `push` / `replace` / `useNavigate()` act on the active
   * tab's stack. Bind a `<Tabs router={router}>` (from `@pyreon/primitives`)
   * to it and put a `<RouterView />` in each `<Tab>`:
   *
   * - a path under ANOTHER tab's root selects that tab and pushes onto it
   *   (the longest matching root wins, so a `'/'` root is the fallback);
   * - a path that is exactly a tab's root selects it and pops it to the root;
   * - a path under no root pushes onto the active tab;
   * - `selectTab(name)` switches tabs and keeps every stack; selecting the
   *   tab that is already active pops it to its root (iOS / Android convention).
   *
   * On the web the URL is the active tab's top entry. Every router-written
   * history entry is stamped with its tab and that tab's stack, so
   * Back/Forward restore the tab and its stack through the full navigation
   * pipeline. On iOS each tab is a `NavigationStack` inside the `TabView`; on
   * Android each tab keeps its own stack and the system Back pops the active
   * tab first.
   *
   * `routerTabs()` rather than a plain array, so the tab engine is in a bundle
   * only when the app uses tabs. A plain array throws.
   *
   * @example
   * createRouter({
   *   routes,
   *   tabs: routerTabs([
   *     { name: 'feed', root: '/feed' },
   *     { name: 'me', root: '/me' },
   *   ]),
   * })
   */
  tabs?: RouterTabs
}

/** One tab of a tab-bar router — see {@link RouterOptions.tabs}. */
export interface RouterTab {
  /** Identifies the tab: the `value` of its `<Tab>`, and `selectTab(name)`'s argument. */
  name: string
  /** The path the tab's stack is rooted at (a literal path, e.g. `'/feed'`). */
  root: string
}

// ─── Router interface ─────────────────────────────────────────────────────────

/**
 * Router interface. Parameterized by route name union for type-safe named navigation.
 *
 * @example
 * ```ts
 * type MyRoutes = 'home' | 'user' | 'settings'
 * const router: Router<MyRoutes> = createRouter({ routes })
 * router.push({ name: 'user', params: { id: '42' } }) // ✓
 * router.push({ name: 'typo' })                        // TS error
 * ```
 */
export interface Router<TNames extends string = string> {
  /**
   * Which part of the URL this router treats as the route — `'hash'` (the
   * DEFAULT: the whole route, query included, lives in the fragment, and
   * `location.search` is empty) or `'history'`.
   *
   * Public because a consumer that writes URLs alongside the router has to ask:
   * `@pyreon/url-state` built `/{pathname}?{search}` for every router and so
   * navigated a hash-mode app off its own route on the first param write. The
   * field was on the router object from the start — only the public TYPE
   * omitted it, which is what let the wrong assumption look correct.
   *
   * `'memory'` — the location lives inside the router, not in the page URL.
   */
  readonly mode: 'hash' | 'history' | 'memory'
  /** Navigate to a path. Resolves with what the navigation did — see {@link NavigationResult}. */
  push(path: string, options?: NavigateOptions): Promise<NavigationResult>
  /** Navigate to a named route */
  push(
    location: {
      name: TNames
      params?: Record<string, string>
      query?: Record<string, string>
    },
    options?: NavigateOptions,
  ): Promise<NavigationResult>
  /** Replace current history entry. Resolves with what the navigation did — see {@link NavigationResult}. */
  replace(path: string, options?: NavigateOptions): Promise<NavigationResult>
  /** Replace current history entry using a named route */
  replace(
    location: {
      name: TNames
      params?: Record<string, string>
      query?: Record<string, string>
    },
    options?: NavigateOptions,
  ): Promise<NavigationResult>
  /**
   * Go back one step in history. In `mode: 'memory'` this moves through the
   * router's own entry stack, through the full navigation pipeline (a guard
   * that cancels leaves the position unchanged); at the first entry it does
   * nothing.
   */
  back(): void
  /** Go forward one step in history (see {@link back} for `mode: 'memory'`). */
  forward(): void
  /**
   * Navigate forward or backward by `delta` steps in the history stack. In
   * `mode: 'memory'` a step past either end, or `go(0)`, does nothing.
   */
  go(delta: number): void
  /** Register a global before-navigation guard. Returns an unregister function. */
  beforeEach(guard: NavigationGuard): () => void
  /** Register a global after-navigation hook. Returns an unregister function. */
  afterEach(hook: AfterEachHook): () => void
  /** Current resolved route (reactive signal) */
  readonly currentRoute: () => ResolvedRoute
  /** True while a navigation (guards + loaders) is in flight */
  readonly loading: () => boolean
  /**
   * Promise that resolves once the initial navigation is complete.
   * Useful for SSR and for delaying rendering until the first route is resolved.
   * It never rejects: a FAILED initial navigation (a lazy `validateSearch`
   * that cannot load) resolves it too, reports through `onError`, and
   * `RouterView` renders the route's `errorComponent` (else a default alert).
   */
  isReady(): Promise<void>
  /**
   * Load the lazy route components `path` matches into the router's cache, so
   * a `RouterView` rendered for `path` shows the real page on its first pass
   * instead of a `lazy()` fallback. When `path` is the router's INITIAL path,
   * the initial navigation's guards run first: a route they cancel or
   * redirect is not loaded and the result is `false` (on the server a guard
   * redirect rejects with that `redirect()`, which hosts turn into HTTP 30x).
   * On the server, a guard or route middleware that THROWS rejects with that
   * error: hosts answer their error path (500) and never render the route.
   *
   * Never runs loaders. A server render that also needs loader data calls
   * `preloadRoute(router, path, request)`; the single-fetch data endpoint
   * calls `runServerLoaders(router, path, request)`. Both are free functions
   * exported from `@pyreon/router`, so client bundles do not carry them.
   *
   * Zero's hydrating client calls this before `hydrateRoot` (loader data comes
   * from the serialized blob), and `<Link>` calls it to warm a route's chunk.
   */
  preloadComponents(path: string): Promise<boolean>
  /**
   * Invalidate cached loader data. Forces loaders to re-run on next navigation.
   * - No args: invalidate ALL cached loader data
   * - String: invalidate by cache key (as returned by `loaderKey`)
   * - Function: invalidate entries where the predicate returns true
   *
   * To refresh the CURRENT route's data in place (mutation-then-refresh
   * flows), use {@link revalidate} instead — `invalidateLoader` only takes
   * effect on the next navigation.
   */
  invalidateLoader(keyOrPredicate?: string | ((key: string) => boolean)): void
  /**
   * Re-run the CURRENT route's loaders in place and re-render the affected
   * route components with fresh data — no navigation required. The
   * mutation-then-refresh primitive (`useRevalidator` in React Router,
   * `router.invalidate()` in TanStack):
   *
   * - drops the current chain's cached loader entries, then re-runs its
   *   loaders through the normal pipeline (server-loader records re-fetch
   *   from the data endpoint; `staleWhileRevalidate` records refresh in the
   *   background per their contract);
   * - a loader that throws `redirect()` navigates (replace semantics);
   * - a real navigation starting mid-revalidate supersedes it (the fresh
   *   navigation's loaders win — no torn state).
   *
   * @example
   * await api.deletePost(id)
   * await router.revalidate() // list loader re-runs, view updates in place
   */
  revalidate(): Promise<void>
  /**
   * The active tab's name (reactive), or `undefined` when the router has no
   * `tabs`. See {@link RouterOptions.tabs}.
   */
  readonly activeTab: () => string | undefined
  /**
   * Select a tab. Switching keeps every tab's stack and shows the selected
   * tab's top entry; selecting the tab that is ALREADY active pops it to its
   * root. Runs the full navigation pipeline (guards, loaders, history). Resolves
   * `'cancelled'` for an unknown tab name or a router without `tabs`.
   */
  selectTab(name: string): Promise<NavigationResult>
  /**
   * A tab's stack, root first (reactive). Empty for an unknown tab name.
   */
  tabStack(name: string): readonly string[]
  /**
   * Render `render()` as tab `name`'s content: a `<RouterView />` inside it
   * shows THAT tab's top entry, and `useRoute()` / `useParams()` read that
   * tab's route — so a hidden tab keeps its own page. `<Tabs router>` from
   * `@pyreon/primitives` calls this for each panel; app code rarely needs it.
   */
  withTab(name: string, render: () => VNodeChild): VNodeChild
  /** Remove all event listeners, clear caches, and abort in-flight navigations. */
  destroy(): void
}

// ─── Internal router instance ─────────────────────────────────────────────────

import type { Computed, Signal } from '@pyreon/reactivity'
import type { SizedMap } from '@pyreon/sized-map'

export interface RouterInstance extends Router {
  routes: RouteRecord[]
  /** Normalized base path (e.g. "/app"), empty string if none */
  _base: string
  _currentPath: Signal<string>
  /**
   * The route at the current path, ignoring the initial gate (`currentRoute()`
   * hides a refused initial chain). For hosts that ask "does this URL match a
   * route", not "may it be shown" (dev SSR's unmatched check, error overlays).
   */
  _routeAtPath: () => ResolvedRoute
  _currentRoute: Computed<ResolvedRoute>
  _componentCache: SizedMap<RouteRecord, ComponentFn>
  /** Navigations in flight (`loading()`): a balanced counter, never a re-render trigger. */
  _loadingSignal: Signal<number>
  /**
   * Bumped when the component cache changes outside a navigation: a lazy
   * route component resolved (or failed for good) in RouterView, or an HMR
   * swap. `RouterView`'s `depthEntry` subscribes to it, so the view re-renders
   * without touching the navigation counter (#5109).
   */
  _viewTick: Signal<number>
  _resolve(rawPath: string): ResolvedRoute
  _scrollPositions: Map<string, number>
  _scrollBehavior: RouterOptions['scrollBehavior']
  _onError: RouterOptions['onError']
  /**
   * Report a navigation the framework started and nobody awaits (a link
   * click, a locale switch, a form's revalidate): `onError`, else the
   * console; once per error. A rejected `push()` from such a caller goes
   * here, never to an unhandled rejection.
   */
  _reportFailure: (error: unknown, path: string) => void
  _linkConfig: LinkConfig | undefined
  _maxCacheSize: number
  /**
   * Current RouterView nesting depth. Incremented by each RouterView as it
   * mounts (in tree order = depth-first), so each view knows which level of
   * `matched[]` to render. Reset to 0 by RouterProvider.
   */
  _viewDepth: number
  /** Route records whose lazy chunk permanently failed (all retries exhausted) */
  _erroredChunks: Set<RouteRecord>
  /** Loader data keyed by route record — populated before each navigation commits */
  _loaderData: Map<RouteRecord, unknown>
  /**
   * The loader key each `_loaderData` entry was loaded for (`setLoaderData`).
   * RouterView shows a stored value only while its key matches the route on
   * screen, so the next page's data, written before the route switches, never
   * reaches the page that is leaving.
   */
  _loaderDataKeys: Map<RouteRecord, string>
  /**
   * The exact data identity of `record` for `route`: path + params + the whole
   * sorted query (not the cache key, which covers only the parameters the
   * loader read; #5089). RouterView shows stored data only while it was loaded
   * for the route on screen.
   */
  _loaderKeyOf: (record: RouteRecord, route: Pick<ResolvedRoute, 'params' | 'query'>) => string
  /**
   * The key RouterView remounts a page on: its `loaderKey`, else path + params
   * — never the search, so a query-only navigation keeps the page mounted and
   * its new data arrives in place (#4814). A different key is a different
   * resource.
   */
  _loaderMountKeyOf: (record: RouteRecord, route: Pick<ResolvedRoute, 'params' | 'query'>) => string
  /** Load the matched chain's lazy `validateSearch` resolvers; `null` when none is pending. */
  _resolveValidators: (matched: readonly RouteRecord[]) => Promise<void> | null
  /** Reload the document once for a stale chunk (per-tab belt); `false` when it already did. */
  _reloadForStaleChunk: (path: string) => boolean
  /** Why the initial navigation failed, if it did (RouterView shows an error state). */
  _initialError: Signal<{ error: unknown } | null>
  /** AbortController for the in-flight loader batch — aborted when a newer navigation starts */
  _abortController: AbortController | null
  /** Registered navigation blockers */
  _blockers: Set<BlockerFn>
  /**
   * Run the INITIAL navigation's pipeline (route `redirect`, middleware,
   * `beforeEnter`, global guards) once. Idempotent — every call returns the
   * same promise. Started by the first `RouterView`, by `preload()` of the
   * initial path, or on the microtask after `createRouter`, whichever is first.
   */
  _startInitialNavigation: () => Promise<InitialNavigationOutcome>
  /**
   * Whether the initial navigation approved `path`. `true` when `path` is not
   * the router's initial path (nothing to gate). On the server a guard
   * redirect rejects with that `redirect()` and a throwing guard or route
   * middleware rejects with its error. The gating half of `preloadComponents`,
   * shared with `runServerLoaders`. `fromPath` (the data endpoint: the route
   * the client navigates from) becomes the guards' `from` when it resolves to
   * a route and the pipeline has not started; it is client-supplied and only
   * advisory. On the server a guard's `notFound()` rejects with it (hosts
   * answer a bare 404); a guard that navigated (`push()`) rejects with a
   * redirect to that navigation's target.
   */
  _approveInitial: (path: string, fromPath?: string) => Promise<boolean>
  /** Whether `path` is the router's initial path (the `url` it was created at), compared canonically. */
  _isInitialPath: (path: string) => boolean
  /**
   * `true` while the initial navigation's guards are pending, or after they
   * cancelled / redirected it on the server. `RouterView` renders nothing
   * while it is set, so a guarded deep link never shows its content first.
   */
  _initialGate: Signal<boolean>
  /** Resolves the isReady() promise after initial navigation completes */
  _readyResolve: (() => void) | null
  /** The isReady() promise instance */
  _readyPromise: Promise<void>
  /** Timestamp when the current navigation started — used for pendingMs timing */
  _navigationStartTime: number
  /**
   * Middleware data of the last COMMITTED navigation. `runMiddleware`
   * accumulates onto the in-flight `to` object, but `currentRoute()` is a
   * computed that re-resolves a FRESH ResolvedRoute from the path — the
   * in-flight object (and anything attached to it) never becomes the
   * current route. `commitNavigation` copies the accumulated data here
   * (before flipping `currentPath`), and `useMiddlewareData()` reads it
   * alongside a reactive `currentRoute()` subscription. Reset to `{}` on
   * navigations whose chain has no middleware (data is per-navigation).
   */
  _committedMiddlewareData: Record<string, unknown>
  /**
   * The path (pathname, no query) whose loaders threw `notFound()` on the
   * last committed navigation, SSR preload or hydration — `null` otherwise.
   * While it equals the current path, `currentRoute()` resolves to the
   * not-found fallback chain (`isNotFound: true`). The next committed
   * navigation overwrites it.
   */
  _loaderNotFound: Signal<string | null>
  /**
   * Guard-not-found state (#5114): the path whose guard or route middleware
   * threw `notFound()`, and the path its not-found page is looked up for (on
   * a server render it reaches the browser in the loader-data blob). Set
   * together with `_loaderNotFound` (which readers track); the next committed
   * navigation replaces it.
   */
  _guardNotFound?: GuardNotFoundState | undefined
  /** Key-based loader cache: cacheKey → { data, timestamp } */
  _loaderCache: SizedMap<string, { data: unknown; timestamp: number }>
  /**
   * Run a record's loader through the router's cache + in-flight dedup
   * (cache hit → cached data; same-key in-flight with a live signal →
   * the existing promise; else run + cache). The SAME path navigations
   * take — `prefetchLoaderData` routes through this so a hover/viewport
   * prefetch and the click that follows it share ONE loader run instead
   * of double-fetching (pre-fix prefetch called `record.loader()` raw,
   * bypassing `_loaderCache` and `_loaderInflight` entirely).
   */
  _executeLoader(record: RouteRecord, ctx: LoaderContext, route: Pick<ResolvedRoute, 'params' | 'query'>): Promise<unknown>
  /**
   * In-flight loader dedup: cacheKey → { promise, signal }.
   * Tracking the signal lets dedup skip an in-flight entry whose signal is
   * already aborted — otherwise nav-2 would inherit nav-1's aborted promise
   * (`router.push` aborts the previous nav's controller before starting the
   * next, so back-to-back nav to the same path could resolve nav-2 against
   * nav-1's aborted fetch).
   */
  _loaderInflight: Map<string, { promise: Promise<unknown>; signal: AbortSignal }>
  /**
   * Dev-only HMR coordinator. Given a hot-updated module's id and the FRESH
   * module namespace Vite handed `import.meta.hot.accept`, swaps the new
   * component into every matched record whose lazy `_hmrId` equals `id`,
   * then bumps `_viewTick` so `RouterView` re-renders ONLY that
   * subtree in place — no page reload, so `__pyreon_hmr_registry__`
   * (module-scope signal values) survives and `__hmr_signal` restores them.
   *
   * Using the namespace Vite passed (not a re-run of the lazy thunk)
   * sidesteps the stale-`?t=` trap: the dynamic-import thunk lives in the
   * virtual routes module, which is NOT invalidated when a leaf route
   * self-accepts, so re-importing it would return the OLD module.
   *
   * Returns `true` when at least one matched component was swapped. `false`
   * tells `@pyreon/vite-plugin`'s accept handler the edit was outside the
   * active route tree (a nested non-route component, an unrelated route, a
   * signal-only module) so it falls back to `import.meta.hot.invalidate()`
   * → an automatic full reload (no manual refresh either way).
   *
   * Present only when the router is created in a dev browser context.
   */
  _hmrSwap?: (id: string, mod: unknown) => boolean
  /**
   * The resolved top entry of tab `name` (reactive). Only meaningful when the
   * router has `tabs`; read by a tab-scoped `RouterView` / `useRoute()`.
   */
  _tabRoute(name: string): ResolvedRoute
}

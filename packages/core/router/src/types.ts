import type { ComponentFn, VNodeChild } from '@pyreon/core'
import type { _TitleHead } from '@pyreon/core/internal'
import type { AddressCode, DefinedSearch, InferSearch, SearchReader } from '@pyreon/reactivity/internal'
import type { LoaderKeys } from './query-read-keys'
import type { ServerData } from './server-data'
import type { RouterTabs } from './tabs'
import type { LinkConfig } from './typed-routes'

export type { ComponentFn, InferSearch, SearchReader }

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
  /**
   * The title of the document while the page shows, since 0.64 also for the first page. With `@pyreon/head` it counts as
   * if the component of the route said `useHead({ title })` first: a `titleTemplate` applies to it, and a title that the
   * page says itself counts more.
   */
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
  /**
   * The address without base, query and hash, as you read it: `/café`, in one
   * form for every way to write it. A space and signs such as `/`, `?`, `%`,
   * `<` and `"` in a name stay escapes: `/a%20b`, `%2F` for a slash.
   */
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
   * The search of the address as the route's `search` reads it: typed and
   * checked. A layout's and a page's `search` are merged, the page's keys over
   * the layout's. Read it with `useSearch()` in a component. Empty when no
   * route of the chain declares a `search`.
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
  /** @internal The record whose loader has said `_loaderNotFound`; none when the server has. */
  _notFoundBy?: RouteRecord | undefined
  /**
   * @internal Set in a `revalidate()`: what failed, and whose loader (no record: the request to the server). One that fails
   * stops nothing there, and the page keeps its data.
   */
  _failures?: { error: unknown; record?: RouteRecord }[] | undefined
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
  /** @internal What the loaders of a navigation came to, until it commits (`setLoaderData`). */
  _loaded?: Map<RouteRecord, LoaderAnswer> | undefined
  /** @internal The number of the load that its loaders run in: of two answers for one address the later load counts (`storeAnswer`). */
  _since?: number | undefined
  /** @internal The server has been asked in that load. */
  _isAsked?: boolean | undefined
}

/** @internal What a loader came to, and the loader key it ran for. */
export interface LoaderAnswer {
  key: string
  value: unknown
  hasFailed: boolean
  since: number | undefined
}

/**
 * @internal How one step of a navigation ended, or all of them. `threw.pos`: how
 * many records had run all their steps before the one that threw, so a guard's
 * `notFound()` page is looked up above that one (#5114): `i` for a step of record
 * i, 0 for a global guard; none for a `beforeLeave`. `threw.nth`: its place among
 * the steps of its record, or among the global guards, so above 0 an earlier one
 * of them ran. `cancel.pos` is the same place, of the step that said `false`.
 */
export type GuardStepOutcome =
  | { action: 'continue' }
  /** `by`: the guard that returned `false`, for messages. */
  | { action: 'cancel'; by?: string | undefined; pos?: number | undefined }
  /** `record`: whose loader has said so. */
  | { action: 'redirect'; target: string; record?: RouteRecord | undefined }
  | { action: 'threw'; error: unknown; pos?: number | undefined; nth?: number | undefined; isMiddleware?: boolean | undefined }

/**
 * @internal What `guardNotFoundPages()` needs of the navigation it serves.
 * The router's own functions, so the page selection imports nothing at
 * runtime (its browser chunk moves no shared module out of the entry).
 */
export interface GuardNotFoundHost {
  /** The path the navigation was asked for, query included. */
  readonly href: string
  /** Run the global guards this navigation has not asked yet, for the page as `to`. */
  runGlobals(to: ResolvedRoute, from: ResolvedRoute): Promise<GuardStepOutcome>
  /** The closest not-found page for `to` that belongs only to layouts among `above`, `null` when there is none (`notFoundAt`). */
  page(to: ResolvedRoute, above: readonly RouteRecord[]): ResolvedRoute | null
}

/**
 * @internal A step that threw, or one of a layout around the not-found page of
 * an address without a page that said `false` (the browser's first page only).
 */
export type Refusal = Extract<GuardStepOutcome, { action: 'threw' | 'cancel' }>

/**
 * The router's `guardNotFound` option, from `guardNotFoundPages()` (#5114):
 * the not-found page for a navigation whose guard or route middleware threw
 * `notFound()` (its guards approved), or how its guards ended instead.
 */
export type GuardNotFoundPages = (
  host: GuardNotFoundHost,
  to: ResolvedRoute,
  from: ResolvedRoute,
  refusal: Refusal,
) => Promise<ResolvedRoute | Exclude<GuardStepOutcome, { action: 'continue' }>>

/** See `RouterInstance._guardNotFound`. */
export interface GuardNotFoundState {
  readonly path: string
  /** The path the not-found page is looked up for (`resolveLoaderNotFound`'s `at`). `/#1` is the second closest above `/`. */
  readonly at: string
  /** A static build makes this page: nobody has asked the guards of its layouts yet. */
  readonly isNew?: boolean | undefined
}

/** Internal: how the initial navigation's guard pipeline ended. */
export type InitialNavigationOutcome =
  | { kind: 'continue' }
  | { kind: 'redirect'; target: string }
  /** `by` names what cancelled (a guard's function name, or route middleware) for dev warnings. */
  | { kind: 'cancel'; by?: string | undefined }
  | { kind: 'superseded' }
  /** Server only: a guard or route middleware threw. The route is never rendered. */
  | { kind: 'error'; error: unknown }

// ─── Lazy component ───────────────────────────────────────────────────────────

export const LAZY_SYMBOL = Symbol('pyreon.lazy')

export interface LazyComponent {
  readonly [LAZY_SYMBOL]: true
  readonly loader: () => Promise<ComponentFn | { default: ComponentFn }>
  /** Optional component shown while the lazy chunk is loading */
  readonly loadingComponent?: ComponentFn | undefined
  /** Optional component shown after all retries have failed */
  readonly errorComponent?: ComponentFn | undefined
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
  readonly _hmrId?: string | undefined
  /**
   * @internal The navigation to `to` starts the code of `record`. It gives what
   * the navigation waits for, with an answer like the one of a loader: nothing when
   * the code is there, or when the route shows a `loading` component meanwhile.
   */
  _start: (router: RouterInstance, record: RouteRecord, to: ResolvedRoute, signal: AbortSignal) => Promise<GuardStepOutcome> | undefined
  /** @internal A view shows `record` of `to` and its code is not there: load it. */
  _show: (router: RouterInstance, record: RouteRecord, to: ResolvedRoute) => void
}

export function isLazy(c: RouteComponent | undefined): c is LazyComponent {
  return typeof c === 'object' && c !== null && (c as LazyComponent)[LAZY_SYMBOL] === true
}

export type RouteComponent = ComponentFn | LazyComponent

// ─── Search ───────────────────────────────────────────────────────────────────

/**
 * @internal What the router asks a route's `search`. The value brings the code
 * ({@link defineSearch}), so the router does not import it. The answers are
 * plain data: a build tool's own copy of the router reads them as well.
 */
export interface SearchCode extends AddressCode {
  /**
   * `query` through the `search` of every one of `records`: a page's keys over
   * its layout's. `{}` while one is not loaded, `null` when one refuses it.
   */
  read(records: readonly RouteRecord[], query: Record<string, string>): Record<string, unknown> | null
  /**
   * What `record`'s functions get of the page: its path, its params, and its
   * checked `search`, no `query`. A route with a `search` has one door for what a visitor wrote, and
   * its key covers all its loader reads.
   */
  address(
    record: RouteRecord,
    route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'>,
  ): Pick<AnyLoaderContext, 'path' | 'params' | 'query' | 'search'>
  /** What `record` read, as the text of a cache key: equal searches give equal text. */
  text(record: RouteRecord, route: Pick<ResolvedRoute, 'query' | 'search'>): string
  /** The page shown in place of `route`, whose address a `search` of its chain refuses. */
  page(route: ResolvedRoute, routes: RouteRecord[]): ResolvedRoute
  /** Why `record` has no page at an address without parameters, `null` when it has one. */
  problem(record: RouteRecord): string | null
  /** Load the schema of a lazy one (deduped). `null` once it is in place. */
  load: (() => Promise<void>) | null
  /** Put the loaded value in place directly (HMR: the edited module's export). Lazy ones only. */
  set?(loaded: unknown): void
}

/**
 * A route's `search`, as `defineSearch(schema)` and `lazySearch(load)` make it.
 * It is a Standard Schema of the typed search `T`.
 */
export interface RouteSearch<T = unknown> extends DefinedSearch<T> {
  /** @internal */
  readonly _defineSearch: SearchCode
}

/** Whether `value` is the `search` of a route. The one of `@pyreon/url-state` brings less, and is none. */
export const isRouteSearch = (value: unknown): value is RouteSearch =>
  !!(value as Partial<RouteSearch> | null | undefined)?._defineSearch?.address

/** @internal The records of a matched chain whose lazy `search` is not loaded. */
export const _pendingSearches = (matched: readonly RouteRecord[]): RouteRecord[] =>
  matched.filter((record) => record.search?._defineSearch.load)

// ─── Navigation guard ─────────────────────────────────────────────────────────

export type NavigationGuardResult = boolean | string | undefined | void

/**
 * A route guard (`beforeEnter`, `beforeEach`). Returns `true` or nothing
 * to allow, `false` to cancel, or a path to redirect. Any other value (`null`,
 * an object) cancels and is reported through `onError`, with a warning in
 * development. A leave guard (`beforeLeave`, `onBeforeRouteLeave`) decides
 * nothing about access: there any other value allows, with the warning.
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
 *     flight and won, or the router was destroyed; this one never committed.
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
  /** Values for the next middleware and for `useMiddlewareData()`. The router never sends them to the browser. */
  data: Record<string, unknown>
}

/**
 * Route middleware function. Called before the `beforeEnter` of its route,
 * after the global guards and the steps of the parent routes. For the first page
 * of a server-rendered app it runs on the server and again in the browser, so a
 * second run must change nothing.
 * - Return nothing/undefined to continue
 * - Return `false` to cancel navigation
 * - Return a string to redirect
 * - Any other value cancels and is reported through `onError` (`true` continues)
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

/** A blocker as the router holds it. @internal */
export interface HeldBlocker extends BlockerFn {
  /** Called by `destroy()`: the browser does not ask it any more when the page is left. */
  _end?: () => void
}

export interface Blocker {
  /** Unregister this blocker so future navigations proceed freely. Idempotent. */
  dispose(): void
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

/** What every loader gets, whatever the route declares. */
export interface LoaderContextBase {
  /**
   * The path of the page this loader runs for: the navigation's target, without
   * the `base`, the query string or the hash. The same value a guard sees as
   * `to.path`.
   *
   * Take everything that depends on the URL from the context, never from a
   * hook or `location`: in the browser the previous page is still on screen
   * while a loader runs, and no context survives an `await`.
   *
   * Reading it makes the page's path part of the loader's cache key, so a
   * LAYOUT loader that reads it runs again on every page below the layout.
   * Give that route a `loaderKey` when it needs only a part of the path.
   *
   * @example
   * // with zero({ i18n }): the locale of the page being loaded
   * loader: async ({ path }) => {
   *   await i18n.loadNamespace('shop', extractLocaleFromPath(path).locale)
   *
   *   return null
   * }
   */
  path: string
  params: Record<string, string>
  /** Aborted when the load is not needed any more: another navigation took over, or the page of a refresh has left. */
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
   * page cacheable: read `params` and `query` (or `search`) for the URL, and decide
   * visitor-dependent redirects in route middleware (in `@pyreon/zero` it
   * runs in front of the ISR cache, for every request).
   *
   * The mark goes to the request the loader ran for, wherever the read
   * happens (shared code that reads the context later, in another request
   * or in none), and to the request reading it. Assigning `ctx.request`
   * replaces it; reading it back still marks.
   *
   * @example
   * // src/routes/account.server.ts, with zero. A `loader` also runs in the browser, where `request` is undefined.
   * export const serverLoader = ({ request }: LoaderContext) => {
   *   const cookie = request?.headers.get('cookie') ?? ''
   *   const sid = cookie.match(/(?:^|; ?)sid=([^;]+)/)?.[1]
   *   if (!sid) redirect('/login')
   *   return { sid }
   * }
   */
  request?: Request
}

/**
 * A loader's context. A route that declares a `search` gives its loader
 * `search`, the checked and typed one, and no `query`: `LoaderContext<typeof
 * search>`. Any other route gives `query`, the text of the address.
 *
 * @example
 * export const search = defineSearch(s.object({ page: s.coerce.number().int().min(1).default(1) }))
 * // `ctx`, not `{ search }`: TypeScript reads `typeof search` as the parameter of that name.
 * export const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search.page)
 */
export type LoaderContext<S = undefined> = LoaderContextBase &
  ([S] extends [undefined]
    ? { query: Record<string, string> }
    : { search: InferSearch<S> })

/**
 * The context a route record's functions are checked against: `search` is
 * `never` because its type is the route's own, so annotate the parameter with
 * `LoaderContext<typeof search>` to read it.
 */
export type AnyLoaderContext = LoaderContext & { search: never }

export type RouteLoaderFn = (ctx: AnyLoaderContext) => Promise<unknown>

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

interface RouteFields<TPath extends string> {
  /** Path pattern — supports `:param` segments and `(.*)` wildcard */
  path: TPath
  /**
   * The page, or the layout around the `children`. A route with `children` and no
   * component is a group: the child stands in its place, and its guards, loader,
   * `meta` and error page count for every child. A group's own address is no page.
   */
  component?: RouteComponent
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
  /** Guard(s) of this route: they run after the global `beforeEach`, the parents' steps and the route's own `middleware`. */
  beforeEnter?: NavigationGuard | NavigationGuard[]
  /**
   * Guard(s) run before this record is left: the new page does not match it,
   * matches it with another value of a path param of its own, or builds its
   * view anew. A layout stays as long as its key stays: with a loader that is
   * every param of the address, or what `loaderKey` returns. So a new query or
   * hash asks only a record whose `loaderKey` reads it. A record is asked for
   * another value of its own param even when its key stays.
   *
   * Who is on the screen and goes away is asked, once in a navigation: also when
   * a not-found page or an error page comes instead of the new page. As long as
   * no page has been shown, nobody is asked. Return false to cancel, a path to
   * redirect.
   */
  beforeLeave?: NavigationGuard | NavigationGuard[]
  /**
   * Alternative path(s) for this route. Alias paths render the same component
   * and share guards, loaders, and metadata with the primary path.
   *
   * @example
   * { path: "/user/:id", alias: ["/profile/:id"], component: UserPage }
   */
  alias?: string | string[]
  /** Child routes, rendered inside this route's component via `<RouterView />`, or in its place when it has none. */
  children?: RouteRecord[]
  /**
   * The component is only the frame of the `children`, as a `_layout.tsx` of
   * `@pyreon/zero` is: this record's own address is a page only when a child has
   * it, and else not found. Without it a record with a component is a page at its
   * own address as well.
   */
  layout?: boolean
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
   *
   * On a record you write yourself, use `loader`: the browser does not run a
   * `serverLoader`, and says so in development (since 0.64).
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
   * Marker that a server runs middleware for this record (zero's
   * `export const middleware` in a route file). A navigation in the browser
   * then asks the data endpoint before it shows the page, in the one request
   * it also uses for server loaders, so a refusal or a redirect of the
   * middleware counts there as on a page load. Needs `serverData`.
   */
  hasServerMiddleware?: boolean
  /**
   * Let a link prefetch (`<Link prefetch>`, `prefetchLoaderData`) run
   * this record's `loader` ahead of a navigation. Default: off: a prefetch
   * warms the route's code and never runs a loader on its own authority.
   *
   * Setting it is your statement that the loader is safe to run for a visitor
   * who may never navigate here, including one this route's guards or
   * middleware would refuse: a prefetch runs no guard (guards have side
   * effects and redirect, so they cannot run on a hover). The loader must be
   * idempotent, change nothing, and get its data from a source that checks
   * access itself. Only `loader` is prefetched; a server loader
   * (`hasServerLoader`) never is.
   */
  prefetchLoader?: boolean
  /**
   * When true, the router shows cached loader data immediately (stale) and
   * revalidates in the background. The component re-renders once fresh data arrives.
   * Only applies when navigating to a route that already has cached loader data.
   */
  staleWhileRevalidate?: boolean
  /**
   * Cache key function for loader data. Returns a string key derived from
   * route params/query. A key belongs to its loader function: two different
   * loaders with the same key each keep their own data. When the key matches cached data, the loader is
   * skipped (cache hit). Default: path + params + the values of the query
   * parameters the loader READ on its last run (`ctx.query` records them;
   * enumerating it counts as reading all of them), so a loader that reads no
   * parameter is not re-run by a query-only navigation and unrelated
   * parameters (`utm_source`) do not refetch. Read the query through
   * `ctx.query` (not `location`), or set a `loaderKey`. A route that declares
   * a `search` is keyed on path + params + its checked search. Either key has
   * the page's path in it when the loader reads `ctx.path`. A `loaderKey` of
   * its own gets what the loader gets of the page: `path`, `params`, and
   * `search`, or `query` without one. The key also decides when `RouterView` remounts the page: a
   * different `loaderKey` remounts it, while under the default key a
   * query-only navigation keeps the page mounted and the new data arrives
   * through `useLoaderData()`.
   *
   * @example
   * ```ts
   * loaderKey: ({ params }) => `user-${params.id}`
   * ```
   */
  loaderKey?: (ctx: Pick<AnyLoaderContext, 'path' | 'params' | 'query' | 'search'>) => string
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
   * Route meta of the page that `notFoundComponent` shows, over the meta of its
   * layouts, as `meta` of a page is.
   */
  notFoundMeta?: RouteMeta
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
   * The typed search of this route: `defineSearch` of a synchronous Standard
   * Schema or of a function. It is read before middleware, guards, the loader
   * and the component; they never see the text of the address.
   *
   * A value it refuses counts as absent: that key is left out and the search
   * is read once more, so `?page=abc` is the page of the default. When it
   * refuses the search even then, a required key is missing: the address names
   * no page, and the not-found page renders (status 404 on a server).
   *
   * @example
   * ```ts
   * search: defineSearch(z.object({ page: z.coerce.number().int().min(1).default(1), q: z.string().default('') }))
   *
   * // or a function
   * search: defineSearch((raw) => ({ page: Number(raw.page) || 1, q: raw.q ?? '' }))
   * ```
   */
  search?: RouteSearch
  /**
   * The server-data client for a record with `hasServerLoader` (see
   * `serverData()`); zero's generated routes set it. A router option of the
   * same name covers every record.
   */
  serverData?: ServerData
  /** Per-route middleware: runs before this route's `beforeEnter`, can accumulate context data. */
  middleware?: RouteMiddleware | RouteMiddleware[]
}

/** One route: a page or a layout (`component`), a group of routes (`children` alone), or a `redirect`. */
export type RouteRecord<TPath extends string = string> = RouteFields<TPath> &
  (
    | { component: RouteComponent }
    | { children: RouteRecord[] }
    | { redirect: NonNullable<RouteFields<TPath>['redirect']> }
  )

// ─── Router options ───────────────────────────────────────────────────────────

export type ScrollBehaviorFn = (
  to: ResolvedRoute,
  from: ResolvedRoute,
  savedPosition: number | null,
) => 'top' | 'restore' | 'none' | number

export interface RouterOptions {
  routes: RouteRecord[]
  /**
   * Global guards, run in order on every navigation, before the `middleware` and `beforeEnter` of any route: they do
   * not see what those write. Same contract as
   * `router.beforeEach(guard)`, which appends to this list. Declaring them here is the form that also crosses to
   * iOS and Android, where there is no imperative registration.
   *
   * @example
   * createRouter({ routes, beforeEach: [(to) => to.path !== '/admin' || isAdmin()] })
   */
  beforeEach?: NavigationGuard[]
  /** Hooks run after every page that is shown in the browser, since 0.64 after the first one too. Same contract as `router.afterEach(hook)`, which appends. */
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
   *     stack. `<Link>` renders the plain route path as its `href`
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
   * renders the app's not-found page above the record that denied (#5114).
   * Without it the navigation keeps the bare outcome (the server's bare 404,
   * a cancelled client navigation), and the bundle does not carry the
   * selection. A denied navigation is one run: no guard or middleware runs
   * twice, and the page keeps the layouts of the records that let it through.
   * What another step of the route, or a global guard before one that denies,
   * loaded could be in the page, so that denial stays bare. What the denying
   * step itself wrote is part of the page (decide before you write protected
   * data). A server host answers the page `private, no-store`.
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
   *
   * Also called when a guard or route middleware throws or returns a value
   * that is not an answer; that navigation is cancelled either way.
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
   * `<Link>` external-link behaviour (same-origin-absolute policy,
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
  /**
   * Register a hook that runs after every page that is shown in the browser: since 0.64 after the first one too, once,
   * when it is mounted. `from` has no records then (`from.matched` is empty). Returns an unregister function.
   */
  afterEach(hook: AfterEachHook): () => void
  /** Current resolved route (reactive signal) */
  readonly currentRoute: () => ResolvedRoute
  /** True while a navigation (guards + loaders) is in flight */
  readonly pending: () => boolean
  /**
   * Promise that resolves once the first page is ready: its guards have
   * settled and, in a browser, its loaders have answered (one whose data came
   * with the page does not run again; on a server none runs, see
   * `preloadRoute`). Useful for delaying rendering until then, and in tests.
   * Do not await it in a guard or a loader: on the first page it waits for them.
   * It never rejects: a FAILED initial navigation (a lazy `search`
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
   * - String: invalidate by cache key (as returned by `loaderKey`), for every loader that uses it
   * - Function: invalidate entries where the predicate returns true. It also
   *   sees the keys of loaders that are running, and may see a key twice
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
   *   from the data endpoint) and waits for all of them;
   * - a loader that fails keeps its data on the page, and the others bring
   *   theirs. `onError` hears of each failure once (its `false` cancels
   *   nothing here), then the call REJECTS with the first one: add a
   *   `.catch()` where you do not await it;
   * - a loader that throws `redirect()` navigates (replace semantics). This
   *   call does not wait for that: it ends when the loaders have ended. While
   *   another navigation runs, the redirect waits for its end, and is followed
   *   when the page is still there;
   * - a navigation that is refused does not touch it. When one brings another
   *   page first, a sign-out or `destroy()`, it resolves and nothing of it is
   *   used, except the data of a layout that stays;
   * - before the first navigation's guards have passed it runs no `loader`:
   *   `await router.isReady()` first.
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
  /** Remove all event listeners, clear caches, and abort in-flight navigations. Guards and hooks stay. */
  destroy(): void
}

// ─── Internal router instance ─────────────────────────────────────────────────

import type { Computed, Signal } from '@pyreon/reactivity'
import type { SizedMap } from '@pyreon/sized-map'

/** The view of a route, and the title that it says (`titles.ts`). */
export interface ViewTitle {
  /** The head that stands around it. */
  own: _TitleHead | null
  /** There is a head: it hears the title now, and from `say` the one of every page that comes. */
  start(head: _TitleHead): void
  /** Another page shows. Only there when there is a head. */
  say?: (route: RouteRecord | null) => void
}

/** What the views in the page say about its title (`titles.ts`). */
export interface ViewTitles {
  /** The inner view last. */
  views: Set<ViewTitle>
  /** The head of the document, for the views without one of their own. */
  head?: _TitleHead | undefined
  /** Whether a head writes the title of the page now. If not, the router does. */
  isWritten: () => boolean
}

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
  /** Navigations in flight (`pending()`): a balanced counter, never a re-render trigger. */
  _loadingSignal: Signal<number>
  /** The number of the newest navigation while it is under way, else 0 (a URL cell waits for it). */
  _busy: () => number
  /**
   * The target of the last navigation that started, `null` before one did. On a
   * server the request redirects there when a guard called `push()`; after a
   * reset that failed that address is loaded as a document.
   */
  _lastNavPath: string | null
  /**
   * Bumped when the component cache changes outside a navigation: a lazy
   * route component resolved (or failed for good) in RouterView, or an HMR
   * swap. `RouterView`'s `depthEntry` subscribes to it, so the view re-renders
   * without touching the navigation counter (#5109).
   */
  _viewTick: Signal<number>
  _resolve(rawPath: string): ResolvedRoute
  /** Where each path was scrolled to (`ScrollManager`). */
  _scrollPositions: SizedMap<string, number>
  _scrollBehavior: RouterOptions['scrollBehavior']
  _onError: RouterOptions['onError']
  /**
   * Report a navigation the framework started and nobody awaits (a link
   * click, a locale switch, a form's revalidate): `onError`, else the
   * console; once per error. A rejected `push()` from such a caller goes
   * here, never to an unhandled rejection. Gives what `onError` returned.
   */
  _reportFailure: (error: unknown, path: string) => unknown
  _linkConfig: LinkConfig | undefined
  _maxCacheSize: number
  /**
   * What each RouterView shows, by its route: set by a server that asks for it
   * before it renders (`_shownRoutes`), absent in a browser.
   */
  _views?: Map<RouteRecord, { readonly boundaryErrored: boolean }> | undefined
  /** Why the code of a lazy route did not load (all retries failed). The next visit tries again. */
  _erroredChunks: Map<RouteRecord, unknown>
  /** Loader data keyed by route record — populated before each navigation commits */
  _loaderData: Map<RouteRecord, unknown>
  /**
   * The loader key each `_loaderData` entry was loaded for (`setLoaderData`).
   * RouterView shows a stored value only while its key matches the route on
   * screen, so what was loaded for another address never reaches it.
   */
  _loaderDataKeys: Map<RouteRecord, string>
  /** How many loads have started: navigations, refreshes, prefetches. */
  _loads: number
  /** The number of the load that each entry came from. */
  _loaderDataSince: Map<RouteRecord, number | undefined>
  /**
   * What the data of `record` for `route` is known by: its `loaderKey`, or its checked `search`, else path + params + the whole
   * sorted query (not the cache key, which covers only the parameters the loader read; #5089), and the path when the loader
   * reads it. RouterView shows stored data only while it is that of the route on screen.
   */
  _loaderKeyOf: (record: RouteRecord, route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'>) => string
  /**
   * The key RouterView remounts a page on: its `loaderKey`, else path + params
   * — never the search, so a query-only navigation keeps the page mounted and
   * its new data arrives in place (#4814). A different key is a different
   * resource. `undefined` for a record without a loader.
   */
  _loaderMountKeyOf: (record: RouteRecord, route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'>) => string | undefined
  /** Load the matched chain's lazy `search` schemas; `null` when none is pending. */
  _loadSearches: (matched: readonly RouteRecord[]) => Promise<void> | null
  /** Reload the document once for a stale chunk (per-tab belt); `false` when it already did. */
  _reloadForStaleChunk: (path: string) => boolean
  /**
   * Why the first navigation failed, if it did: RouterView shows the error state of the route at `path`, else at the current one.
   * `isRefused`: its steps answered so, and none threw. HTML of the server stays on the page then (`_beforeHydration`).
   * `undefined`: a step said `notFound()`, and the page for that is on its way.
   */
  _initialError: Signal<{ error: unknown; path?: string; isRefused?: boolean } | null | undefined>
  /** AbortController for the loaders of the page, also of its refreshes — aborted when a newer navigation reaches its own */
  _abortController: AbortController | null
  /** Registered navigation blockers */
  _blockers: Set<HeldBlocker>
  /** The global guard that is asked behind the steps of the records, too (`_askAgain`). */
  _askAgain?: NavigationGuard
  /**
   * Run the INITIAL navigation's pipeline (route `redirect`, middleware,
   * `beforeEnter`, global guards) once. Idempotent — every call returns the
   * same promise. Started by the first `RouterView`, by `preload()` of the
   * initial path, or on the microtask after `createRouter`, whichever is first.
   */
  _startInitialNavigation: () => Promise<InitialNavigationOutcome>
  /** Run the initial navigation, then load what the page on screen came without (a browser only). Never rejects. */
  _loadFirst: () => Promise<void>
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
  /** Whether `path` is the URL the router is at: path and query, compared canonically; the hash aside. */
  _isOwnUrl: (path: string) => boolean
  /**
   * Did the guards approve exactly this URL (path and query)? The one rule for
   * running a loader outside a navigation; `prefetchLoader` is the only other
   * way. Ask at the moment the loader starts: a navigation may have moved on.
   */
  _loadersApproved: (path: string) => boolean
  /**
   * `true` while the initial navigation's guards are pending, or after they
   * cancelled / redirected it on the server. `RouterView` renders nothing of
   * the route while it is set (`_initialError` once it is refused), so a
   * guarded deep link never shows its content first.
   */
  _initialGate: Signal<boolean>
  /**
   * What is on the screen. `page`: a view has shown a page, or a navigation has committed. A record: a view shows the error of
   * that one, in the place of its page. `drawn`: the page that the server drew, until the views take it over
   * (`_beforeHydration`). Empty, or not set: no page has been shown, by a view that is there, or because there is none.
   */
  _shows?: 'page' | 'drawn' | '' | RouteRecord | undefined
  /** `null`: no route has a title. Not set: nobody has asked yet. */
  _titles?: ViewTitles | null
  /** The page that a navigation has brought last stands where an error was (`_initialError`). */
  _isAfterError?: boolean
  /** The app is not mounted yet (`_beforeHydration`): a page that comes meanwhile is told to `afterEach` when a view shows it. */
  _isHeld?: boolean
  /** The page on the screen was stored for another query, and the one of the address is on its way (`_hydrateStored`). */
  _isStored?: boolean
  /** A view shows a page, or its error. The first of them in a browser is told to `afterEach`, when no navigation has brought it. */
  _show(what: 'page' | 'drawn' | RouteRecord): void
  /** The address has changed in place (`_hydrateStored`): a refresh that runs is for the one of now. */
  _moved(): void
  /** End the turn of everything in flight (`destroy()`, `resetScope()`): from here on it writes, commits and reports nothing. */
  _cancel(): void
  /**
   * Load the page at the current path in the state of the first load, its error
   * page included: for `resetScope()`, which took it away, for `_enter()`, and
   * when a navigation has ended since with nothing shown.
   * Never rejects. `isFirst`: nothing was shown before. `afterEach` runs unless
   * its hooks have heard of this page before it was taken away.
   */
  _visit(isFirst?: boolean): Promise<NavigationResult>
  /**
   * A provider shows the router again after `destroy()`: load its page, unless
   * a navigation has or does. While a reset runs, that waits for its end like
   * every navigation.
   */
  _enter(): void
  /** Set by `resetScope()` while nothing is shown: called when a navigation has ended and none runs. */
  _onIdle?: (() => void) | undefined
  /** How many `<RouterProvider>` show this router: the last one that leaves destroys it. */
  _providers: number
  /** `destroy()` ran, and no provider shows this router since. */
  _destroyed?: boolean
  /** Resolves the isReady() promise after initial navigation completes */
  _readyResolve: (() => void) | null
  /**
   * When the last navigation started. `resetScope()` sets it to `0` until the
   * next one does: meanwhile, where a step of an ended navigation says to go is
   * followed (`1`: not, since no provider shows the router).
   */
  _navigationStartTime: number
  /**
   * Middleware data of the last COMMITTED navigation. The middleware steps
   * accumulate it onto the in-flight `to` object, but `currentRoute()` is a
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
  /** Loader cache: `<loader id>:<cache key>` → { data, timestamp }. Each loader function has its own entries. */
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
  _executeLoader(record: RouteRecord, ctx: AnyLoaderContext, route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'>): Promise<unknown>
  /**
   * In-flight loader dedup: `<loader id>:<key>` → the run, with the record and
   * the page it is for (its key changes when the loader first reads `path`).
   * Tracking the signal lets dedup skip an in-flight entry whose signal is
   * already aborted — otherwise nav-2 would inherit nav-1's aborted promise
   * (`router.push` aborts the previous nav's controller before starting the
   * next, so back-to-back nav to the same path could resolve nav-2 against
   * nav-1's aborted fetch).
   */
  _loaderInflight: Map<
    string,
    { promise: Promise<unknown>; signal: AbortSignal; record: RouteRecord; route: Pick<ResolvedRoute, 'path' | 'params' | 'query' | 'search'> }
  >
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

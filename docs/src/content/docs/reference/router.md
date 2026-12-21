---
title: "@pyreon/router — API Reference"
description: "hash+history+memory+SSR, context-based, prefetching, guards, loaders, useIsActive, View Transitions, middleware, typed search params"
---

> **Generated** from `router`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [router](/docs/router).

Type-safe client-side router for Pyreon with nested routes, per-route and global navigation guards, data loaders, middleware chain, View Transitions API integration, and typed search params. Context-based (`RouterContext`) with hash, history and in-memory mode support. Route params are inferred from path strings (`"/user/:id"` yields `{ id: string }`). Named routes enable typed programmatic navigation. SSR-compatible with server-side route resolution. Hash mode uses `history.pushState` (not `window.location.hash`) to avoid double-update. `await router.push()` resolves after the View Transition `updateCallbackDone` (DOM commit), not after animation completion.

## Multiplatform

**Tier:** Service backend — the API is shared; the native runtimes host it

web history/hash router + @pyreon/native-router-&#123;swift,kotlin&#125; ports; nav/params/guards/loaders device-proven

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Native compiler tooling: routerPlugin from @pyreon/router/native-plugin owns hook recognition and Swift/Kotlin lowering; the native CLI discovers it through pyreon.native.plugin, and direct compiler callers install it explicitly
- Server loaders (zero integration): records carry `serverLoader` (SSR module graph only) / `hasServerLoader` (client marker) — client navigations fetch the whole chain via ONE request to the `dataEndpoint` (default `<base>/_pyreon/data`); redirect() from a server loader arrives as a JSON envelope the client turns into a navigation; a `{ document: true }` envelope (zero: a refusing gate, 401/403), a non-JSON answer or a fetch that followed a redirect loads the page as a DOCUMENT instead of parsing it (history mode; a hash/memory router fails the navigation with the reason); a 403/404 JSON answer without `document` (the server's router guards refused) CANCELS the navigation, and a 5xx or network failure rejects it without committing
- Loader cache: the default key is path + params + the WHOLE query; with `queryReadKeys()` (zero passes it for apps with client loaders) it is path + params + the raw values of the query parameters the loader READ (`ctx.query` records them; enumerating it reads all), so a layout loader that never reads the query is not re-run by it and `utm_*` refetches nothing; `loaderKey` overrides either. A query-only navigation re-runs only the loaders that read a changed parameter, while the page stays mounted. A data-endpoint page answer loads as a document, never the URL already on screen (one canonical form) and never another origin. The data-endpoint client is a separate value, `serverData()` (router option or per record), so apps without server loaders do not bundle it
- createRouter() — factory with routes, guards, middleware, loaders, hash/history/memory mode
- RouterProvider / RouterView / RouterLink — context-based rendering components
- useRouter / useRoute — programmatic navigation and typed route access
- useIsActive — reactive boolean for path matching (segment-aware prefix)
- useTypedSearchParams — typed search params with auto-coercion
- useTransition — reactive signal for route transition state
- useMiddlewareData — read data set by route middleware chain
- useLoaderData — access route loader results
- View Transitions API — opt-in (`viewTransition: true` on the router or a route), never for a query/hash-only navigation, awaits updateCallbackDone
- Named routes — typed navigation via &#123; name, params &#125;
- Nested routes — recursive matching with child RouterView
- Navigation guards — per-route and global beforeEnter/afterEach hooks

## Complete example

A full, end-to-end usage of the package:

```tsx
import { createRouter, RouterProvider, RouterView, RouterLink, useRouter, useRoute, useIsActive, useTypedSearchParams, useTransition, useLoaderData, useMiddlewareData } from "@pyreon/router"
import { mount } from "@pyreon/runtime-dom"

// Define routes with typed params, guards, loaders, and middleware
const router = createRouter({
  routes: [
    { path: "/", component: Home, name: "home" },
    { path: "/user/:id", component: User, name: "user",
      loader: ({ params }) => fetchUser(params.id),
      meta: { title: "User Profile" } },
    { path: "/admin", component: AdminLayout,
      beforeEnter: (to, from) => isAdmin() || "/login",
      middleware: [authMiddleware, loggerMiddleware], // per-route middleware — runs before guards
      children: [
        { path: "users", component: AdminUsers },
        { path: "settings", component: AdminSettings },
      ] },
    { path: "/settings", redirect: "/admin/settings", component: AdminSettings },
    { path: "(.*)", component: NotFound },
  ],
})

// Mount with RouterProvider
mount(
  <RouterProvider router={router}>
    <nav>
      <RouterLink to="/" activeClass="nav-active">Home</RouterLink>
      <RouterLink to="/user/42">Profile</RouterLink>
    </nav>
    <RouterView />
  </RouterProvider>,
  document.getElementById("app")!
)

// Inside a component — hooks
const User = () => {
  const route = useRoute<"/user/:id">()
  const data = useLoaderData<UserData>()
  const router = useRouter()
  const isAdmin = useIsActive("/admin")
  const isTransitioning = useTransition()
  const [search, setSearch] = useTypedSearchParams({ tab: "string", page: "number" })

  return (
    <div>
      <h1>{data().name} (ID: {route().params.id})</h1>
      <Show when={isTransitioning()}>
        <ProgressBar />
      </Show>
      <button onClick={() => router.push("/")}>Go Home</button>
    </div>
  )
}
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`preloadRoute`](#preloadroute-function) | function | Resolve `path` for a server render: the initial navigation's guards, the matched lazy route components… |
| [`runServerLoaders`](#runserverloaders-function) | function | The single-fetch data endpoint's worker (server-only — `serverLoader` functions exist only in the SSR module graph). |
| [`routerTabs`](#routertabs-function) | function | The `tabs` option of `createRouter`: one back stack per tab for a tab-bar app… |
| [`createRouter`](#createrouter-function) | function | Create a router instance with route records, guards, middleware, and mode configuration. |
| [`RouterProvider`](#routerprovider-component) | component | Provide the router instance to the component tree via `RouterContext`. |
| [`RouterView`](#routerview-component) | component | Render the matched route's component. |
| [`RouterLink`](#routerlink-component) | component | Declarative navigation link that renders an `<a>` element. |
| [`useRouter`](#userouter-hook) | hook | Access the router instance for programmatic navigation. |
| [`useRoute`](#useroute-hook) | hook | Access the current resolved route as a reactive accessor. |
| [`useIsActive`](#useisactive-hook) | hook | Returns a reactive boolean for whether a path matches the current route. |
| [`useTypedSearchParams`](#usetypedsearchparams-hook) | hook | Type-safe search params with auto-coercion from URL strings. |
| [`useTransition`](#usetransition-hook) | hook | Returns a reactive accessor for route transition state: `router.loading()`, the number of navigations in flight above… |
| [`useMiddlewareData`](#usemiddlewaredata-hook) | hook | Returns a reactive accessor for data set by `RouteMiddleware` in the middleware chain. |
| [`useLoaderData`](#useloaderdata-hook) | hook | The current route's loader data as a reactive accessor (like `useRoute()`). |
| [`redirect`](#redirect-function) | function | Throw inside a route loader to redirect the navigation BEFORE the layout renders. |
| [`isRedirectError`](#isredirecterror-function) | function | Type guard for errors thrown by `redirect()`. |
| [`getRedirectInfo`](#getredirectinfo-function) | function | Extract the redirect URL and status from a thrown RedirectError. |
| [`useSearchParams`](#usesearchparams-hook) | hook | Access and update URL search params as a reactive tuple. |
| [`useBlocker`](#useblocker-hook) | hook | Block navigations while a condition holds. |
| [`onBeforeRouteLeave`](#onbeforerouteleave-function) | function | Register a per-component navigation guard that fires when leaving the current route. |
| [`onBeforeRouteUpdate`](#onbeforerouteupdate-function) | function | Register a per-component navigation guard that fires when the route updates but the same component stays mounted (e.g.,… |
| [`useNavigate`](#usenavigate-function) | function | Returns an imperative navigate function. |
| [`useParams`](#useparams-function) | function | Returns a SNAPSHOT map of the current route's path params (`{ id: '42' }` for `/user/:id`). |
| [`useValidatedSearch`](#usevalidatedsearch-function) | function | Returns a REACTIVE ACCESSOR `() => T` for the current route's VALIDATED search params. |
| [`notFound / NotFoundBoundary`](#notfound-notfoundboundary-function) | function | The Next.js-style 404 pair. |
| [`lazy`](#lazy-function) | function | Code-split a route component. |
| [`serverData`](#serverdata-function) | function | The client side of server loaders (`hasServerLoader` records): on a client navigation it fetches the whole chain's data… |
| [`guardNotFoundPages`](#guardnotfoundpages-function) | function | From `@pyreon/router/guard-not-found`. |
| [`lazyGuardNotFoundPages`](#lazyguardnotfoundpages-function) | function | The `guardNotFound` option for a BROWSER router (#5114): the page selection of `guardNotFoundPages` loaded on the first… |
| [`queryReadKeys`](#queryreadkeys-function) | function | Keys loader cache entries on the query parameters each loader READS (#5089): each loader's `ctx.query` records the… |
| [`lazyValidateSearch`](#lazyvalidatesearch-function) | function | A route `validateSearch` that lives in a lazily loaded module (the route's own chunk). |
| [`LoaderData`](#loaderdata-type) | type | Derive a route loader's RESOLVED data type from the loader function itself — pair with… |
| [`getActiveRouter / setActiveRouter`](#getactiverouter-setactiverouter-function) | function | The module-level FALLBACK a hook resolves against when no `<RouterProvider>` context is above it. |
| [`classifyHref / toRouterPath`](#classifyhref-torouterpath-function) | function | The classification `<RouterLink>` uses internally to decide client-side-navigate vs plain-anchor-behavior, exported for… |
| [`classifyRedirectTarget / safeRedirectLocation`](#classifyredirecttarget-saferedirectlocation-function) | function | The open-redirect guard `redirect()` runs its target through. |
| [`serializeLoaderData / stringifyLoaderDataForScript / stringifyLoaderData / hydrateLoaderData`](#serializeloaderdata-stringifyloaderdataforscript-stringifyloaderdata-hydrateloaderdata-function) | function | The SSR ⇄ client loader-data transit pipeline `@pyreon/server`/`@pyreon/zero` build on. |
| [`resolveRoute / buildPath / findRouteByName / parseQuery / parseQueryMulti / stringifyQuery`](#resolveroute-buildpath-findroutebyname-parsequery-parsequerymulti-stringifyquery-function) | function | Match utilities re-exported for SSR route pre-fetching and custom tooling that needs to match a path against a route… |

## API

### `preloadRoute` `function`

```ts
preloadRoute(router: Router, path: string, request?: Request): Promise<void>
```

Resolve `path` for a server render: the initial navigation's guards, the matched lazy route components (`router.preloadComponents`), then the matched loaders (`serverLoader` when the record has one, else `loader`) with `request`. Afterwards a `RouterView` for `path` renders final HTML synchronously. A loader's `redirect()` rejects (hosts turn it into HTTP 30x); a loader's `notFound()` puts the router in the not-found state (status 404); a route the initial guards cancel runs no loaders; preloading another path changes nothing the router shows: the not-found state is written only for the router's own URL, and a record on screen keeps the data it shows when the other path's loader key differs; a guard or route middleware that THROWS rejects with its error and runs no loaders (hosts answer 500, never the route). A free function, so client bundles that never call it do not carry it. `@pyreon/server`'s handler and `renderPage`, zero's SSG and OG images all call it. Each loader's `ctx.request` is an accessor: reading it (destructuring `{ request }` included) counts as reading `currentRequest()`, so during a page render it marks the request per-visitor (no shared-cache permission; ISR neither stores nor serves the page). A loader that never reads it leaves the page cacheable.

**Example**

```tsx
const router = createRouter({ routes, url: path })
await preloadRoute(router, path, request)
const html = await renderToString(h(RouterProvider, { router }, h(App, null)))
```

**Common mistakes**

- Calling `router.preloadComponents(path)` in an SSR host and expecting loader data — it loads code only; `preloadRoute` runs the loaders
- Only running `prefetchLoaderData` before `renderToString` — that runs loaders but does not resolve `lazy()` components, so the page renders blank
- Reading `ctx.request` (or destructuring `{ request }`) in the loader of a page that should stay ISR-cached — the read makes the page per-visitor, so it is never stored. Decide visitor-dependent things (auth redirects) in route middleware (zero runs it in front of the ISR cache, for every request) and keep the loader to `params` / `query`

---

### `runServerLoaders` `function`

```ts
runServerLoaders(router: Router, path: string, request?: Request, options?: { from?: string }): Promise<{ kind: 'data'; data: Record<number, unknown>; at?: string } | { kind: 'redirect'; to: string; status: number } | { kind: 'notFound' } | { kind: 'denied'; status: 403 | 404 } | { kind: 'guardError'; error: unknown } | { kind: 'prepareError'; error: unknown }>
```

The single-fetch data endpoint's worker (server-only — `serverLoader` functions exist only in the SSR module graph). Runs ONLY the matched chain's `serverLoader` records (NOT isomorphic `loader`s — those run client-side; running them here would double-fire side effects) and keys results by MATCHED-CHAIN INDEX (a layout and its index page share a `path`, so path-keying collided). The target's initial navigation (its preparation — the route's lazy `validateSearch` — then route `redirect`, route `middleware`, `beforeEnter`, global guards) runs FIRST, as for a server render (create the router with `url: path`), so the guards see the validated search (the server loaders read the raw `query`: `LoaderContext` has no `search`): a preparation that fails (the validator's chunk did not load) returns `{ kind: 'prepareError', error }`, a cancel returns `{ kind: 'denied', status: 403 }`, a guard redirect returns the redirect descriptor, a guard's `notFound()` returns `{ kind: 'denied', status: 404 }` (zero answers a bare 404), and a guard or middleware that throws anything else returns `{ kind: 'guardError', error }` — in all five no server loader runs, because the endpoint is reachable directly. With the router option `guardNotFound: guardNotFoundPages()` (zero's endpoint passes it) a guard's `notFound()` that has a not-found page above the denier, whose own guards approve it (#5114), returns that page chain's server-loader data with `at`, the path the page is looked up for: zero answers it with status 404 and the client applies it only when its own guards chose the same page (it cancels otherwise, as for the bare 404). A `redirect()` thrown by any server loader returns the redirect descriptor instead of data; a `notFound()` returns `{ kind: 'notFound' }`. A free function, so client bundles do not carry it.

**Example**

```tsx
// zero's /_pyreon/data endpoint does exactly this:
const result = await runServerLoaders(router, '/dash', ctx.req)
if (result.kind === 'redirect') return jsonRedirect(result)
if (result.kind === 'denied') return json({ error: result.status === 404 ? 'not found' : 'navigation denied' }, result.status)
return json({ data: result.data }) // keyed by matched-chain index
```

**Common mistakes**

- Calling it client-side — `serverLoader` is undefined in the client graph; the client router does the single FETCH instead
- Expecting isomorphic `loader`s to run here — deliberately excluded (double-fire prevention); they run on the client during navigation
- Handling only `data` / `redirect` / `notFound` — `{ kind: 'denied', status }` (the guards cancelled: 403, or a guard threw `notFound()`: 404) and `{ kind: 'guardError' }` / `{ kind: 'prepareError' }` must answer without data

---

### `routerTabs` `function`

```ts
routerTabs(tabs: RouterTab[]): RouterTabs
```

The `tabs` option of `createRouter`: one back stack per tab for a tab-bar app (`createRouter({ routes, tabs: routerTabs([{ name: 'feed', root: '/feed' }, …]) })`). `push` acts on the ACTIVE tab (a path under another tab's root selects that tab and pushes there; a tab's exact root pops it to the root), `router.selectTab(name)` switches tabs keeping every stack, and `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar. A function rather than a plain array so the tab engine is in a bundle only when an app uses tabs; `createRouter` throws on a plain array. Native (PMTC) lowers the same call: iOS `NavigationStack` per tab inside the `TabView`, Android per-tab stacks.

**Example**

```tsx
import { createRouter, routerTabs } from '@pyreon/router'

const router = createRouter({
  routes,
  tabs: routerTabs([
    { name: 'feed', root: '/feed' },
    { name: 'me', root: '/me' },
  ]),
})
```

**Common mistakes**

- Passing a plain array (`tabs: [{ name, root }]`, the pre-0.54 shape) — `createRouter` throws; wrap it in `routerTabs(...)` (`pyreon upgrade` rewrites it)
- A `<Tab value>` that names no configured tab — it has no stack; `selectTab` cancels and native drops the tab with a warning

---

### `createRouter` `function`

```ts
createRouter(options: RouterOptions | RouteRecord[]): Router
```

Create a router instance with route records, guards, middleware, and mode configuration. Accepts either an array of route records (shorthand) or a full `RouterOptions` object with `routes`, `mode` (`"hash"` default | `"history"` | `"memory"`), `scrollBehavior`, and global `beforeEach` / `afterEach` guard arrays (which run before any added later with `router.beforeEach()` / `router.afterEach()`, and are the form the native targets lower). Middleware is per-route (`RouteRecord.middleware`), not a router option. The returned `Router` is generic over route names for typed programmatic navigation. `tabs: routerTabs([{ name, root }])` gives a tab-bar app one back stack per tab: `push` acts on the ACTIVE tab (a path under another tab's root selects that tab and pushes there; a tab root pops it to the root), `selectTab(name)` switches and keeps every stack (re-selecting the active tab pops to root), and `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar. Web: the URL is the active tab's top entry and every history entry is stamped with its tab + stack, so Back/Forward restore both through the full pipeline. iOS: a `NavigationStack` per tab inside the `TabView`; Android: per-tab stacks with the system Back popping the active tab first. `mode: "memory"` keeps the location in an entry stack inside the router (start it with `initialEntries` / `initialIndex`; default `[url ?? "/"]`, last entry): `push` / `replace` / `back` / `forward` / `go` run the full pipeline against the stack (a cancelled traversal keeps the position; a step past either end is a no-op), nothing touches `window.history` / `location` / `document.title`, no window listener is attached, and it never takes over the page router's cancelled-traversal restores, so it embeds in a page that already has a router and runs with no `window`. `<RouterLink>` renders the plain route path as `href`. The native routers are in-memory stacks already, so `mode` needs no lowering there; `initialEntries` / `initialIndex` are ignored on iOS/Android with a named compiler warning.

**Example**

```tsx
const router = createRouter([
  { path: "/", component: Home },
  { path: "/user/:id", component: User, loader: ({ params }) => fetchUser(params.id) },
  { path: "/admin", component: Admin, beforeEnter: requireAuth, children: [
    { path: "settings", component: Settings },
  ]},
])
```

**Common mistakes**

- Leaving a client guard to throw on a transient failure — the navigation is cancelled and the error reaches `onError`; return `false` or a path ("/login") from the guard for an expected outcome
- Expecting `router.revalidate()` to keep the old data when the server refuses it (403/404 after a logout, a guard or middleware failure, a 401/403 envelope, a sign-in page) — the page reloads so the server answers it as on a full page load; a hash or memory router shows the route's error state instead. Only a server failure (the loader failed, a proxy 5xx page, the network) keeps the data, and `revalidate()` rejects. Make the server guard return "/login" to land on the sign-in page
- `createRouter({ routes: [...], mode: "hash" })` and using `window.location.hash` elsewhere — hash mode uses `history.pushState`, not `location.hash`. Reading `location.hash` directly will not reflect router state
- Using `mode: "memory"` for an app that owns the page — the URL never changes, so reload, deep links, sharing and "open in new tab" do not work. It is for routers EMBEDDED in a page that has its own (a demo, a widget), tests and native previews. It also does not write `document.title`, does not use View Transitions, scrolls only with an explicit `scrollBehavior`, and resolves an external `redirect("https://…")` as `"cancelled"`
- Defining route paths without leading `/` in root routes — all root-level paths must start with `/`
- Using `redirect: "/target"` with a guard on the same route — redirects bypass guards. Use `beforeEnter` to conditionally redirect instead
- Forgetting the catch-all route — `{ path: "(.*)", component: NotFound }` should be the last route to handle 404s
- Registering a guard with `router.beforeEach()` AFTER the first `<RouterView>` mounts — the initial navigation (a deep link, a reload, the SSR request URL) runs the guards too, but only the ones registered by then. Pass guards as the `beforeEach` option or register them before mounting. On the server a guard or route middleware that THROWS fails closed: the request answers 500 and neither the route nor its loader data is sent
- A guard that reads `window` / `localStorage` / a client-side auth store without deciding for the server — it throws during SSR (the deep link answers 500) or returns `false` there. The guard's SERVER answer gates both the page and its `/_pyreon/data` request, so a guard that cannot decide on the server must PASS there (`isServer || isLoggedInLocally()`) and the data must be protected where the credentials are (the `serverLoader` / `loader`, which receive the request, or route middleware). `!isServer && …` (deny on the server) makes the route's server loader unreachable by client navigation: 403 every time
- Calling `router.push()` from a guard (or middleware, loader, `afterEach`) instead of RETURNING the path — it works once, but guards that push each other loop until a cap stops them: in the browser a push 11 step calls deep (guards or `afterEach` hooks pushing each other synchronously) rejects that push, while a loop through an `await` is not stopped (development warns after 500 starts with no commit) with a `[Pyreon]` error (naming the routes and steps in development), while RETURNED redirects are cancelled at 10 with `onError` getting "more than 10 redirects in one chain"; on the server the pushed navigation joins the request's redirect chain, so the request fails with 500 no-store after 10
- Reading `useRoute().meta` (a title, a breadcrumb) outside `<RouterView>` and expecting it before the initial navigation approved the route — while the initial gate is set, `currentRoute()` carries the URL but no `matched` records and no `meta`
- Basing an access decision on `from` — on a data request `from` is the route the CLIENT says it navigates from; anyone can send any route. Use it for navigation UX only (a wizard step)
- With `tabs`, putting a plain `<RouterView />` OUTSIDE the `<Tabs router>` and expecting it to keep a hidden tab's page — only a `<RouterView />` inside a `<Tab>` reads that tab's stack; one outside follows the URL (the active tab) and remounts on every tab switch
- With `tabs`, omitting a top-level literal route at a tab's `root` — the root is the screen that tab's stack opens on, so native renders a "no route" placeholder (with a compiler warning)

**See also:** `RouterProvider` · `useRouter` · `useRoute`

---

### `RouterProvider` `component`

```ts
<RouterProvider router={router}>{children}</RouterProvider>
```

Provide the router instance to the component tree via `RouterContext`. Must wrap the entire app (or the routed section). Sets up the context stack so `useRouter()`, `useRoute()`, and other hooks can access the router.

**Example**

```tsx
const App = () => (
  <RouterProvider router={router}>
    <nav><RouterLink to="/">Home</RouterLink></nav>
    <RouterView />
  </RouterProvider>
)
```

**See also:** `createRouter` · `RouterView` · `RouterLink`

---

### `RouterView` `component`

```ts
<RouterView />
```

Render the matched route's component. For nested routes, the parent route component includes a `<RouterView />` that renders the matched child. Each `<RouterView>` renders one level of the route tree. The page component receives `params`, `query` and `meta` as live props (the page being replaced keeps its own params until it unmounts). It is remounted when its matched record, its params or its explicit `loaderKey` (else path + params — the search part of the default CACHE key does not remount) change, and kept mounted through a navigation that changes only the query or the hash, so a search box or a filter written to the URL with `router.replace`, `useSearchParams().set` or `@pyreon/url-state` keeps its focus and local state. Loader data that changes while it stays mounted (a query-only navigation under the default key, `revalidate()`, `staleWhileRevalidate`, `gcTime: 0`, a server loader) is delivered in place through the `useLoaderData()` accessor, never by a remount; the page being replaced never sees the next page's data. A route error boundary's `errorComponent` receives `error` and `reset`. A route error boundary showing its `errorComponent` is remounted on any navigation, so it recovers. A `replace()` that changes only the query neither scrolls nor starts a view transition; pass `{ scroll, viewTransition }` to `push`/`replace` to decide explicitly.

**Example**

```tsx
// Renders the matched route's component
<RouterView />

// Nested routes: parent component includes <RouterView /> for children
const Admin = () => (
  <div>
    <h1>Admin</h1>
    <RouterView />  {/* renders Settings, Users, etc. */}
  </div>
)
```

**Common mistakes**

- SSR renders a BLANK page for a lazy route when the handler only ran `prefetchLoaderData` — that runs LOADERS ONLY, it does NOT resolve `lazy()` route components. `renderToString` is synchronous, so an unresolved lazy component falls back to its empty loading state. The SSR handler must call `preloadRoute(router, path, req)` (resolves lazy components into `_componentCache` AND runs the loaders) before rendering.
- Forgetting the inner `<RouterView />` inside a LAYOUT component — nested child routes render by placing a SECOND `<RouterView />` in the layout body, one per depth level. Without it the layout renders but its children never appear (they have no mount point).
- Expecting a param-only navigation (`/user/1 → /user/2`) to re-run the layout body — it does NOT. Each depth is a single atomic `computed` keyed on (matched record, component, its own loader key); the leaf is ALSO keyed on the route params. It re-emits only when the matched RECORD or that depth's loader key changes, plus a param change at the leaf. A loader-LESS layout mounts ONCE and persists; only the page leaf re-renders. A query- or hash-only navigation (same records, same params) does not remount the page unless its explicit `loaderKey` changes (one that reads the query) or its route error boundary is showing the error page; new loader data (a loader that read a changed parameter re-runs) arrives in place through the `useLoaderData()` accessor. The page reads the new query through its live `props.query` (in an accessor or effect — a value read once in the body is NOT refreshed), `useRoute()` or `useSearchParams()` (#4814). Do not put per-navigation side effects in a layout body expecting them to re-fire.
- Passing the route component as a prop or child to `<RouterView>` — it takes none except `router?` (explicit router override; defaults to the context/active router) and `announceRouteChanges` (a11y live-region opt-out). It reads the matched chain from `RouterContext`; configure routes in `createRouter`, never on RouterView.
- In a `*-compat` app, wrapping `<RouterView>` in your OWN layout helper that uses `provide()`/`onMount()`/`effect()` at body scope without marking it `nativeCompat()` — the compat jsx runtime relocates its setup into a wrapper accessor. RouterView itself ships `nativeCompat`-marked; your helpers around it must be too.
- Passing `layout` to `@pyreon/zero`'s `createApp`/`startClient` when fs-router already emits `_layout.tsx` — the layout is a parent route in the matched chain that RouterView renders, so the explicit `layout` mounts it a SECOND time (two navbars / two providers). Let `_layout.tsx` be the canonical registration; do not also pass `layout`.

**See also:** `RouterProvider` · `createRouter`

---

### `RouterLink` `component`

```ts
<RouterLink to={path} activeClass={cls} exactActiveClass={cls}>{children}</RouterLink>
```

Declarative navigation link that renders an `<a>` element. Applies `activeClass` when the current route matches the link path (prefix), and `exactActiveClass` for exact matches. Only INTERNAL navigations are intercepted (`router.push()` + `preventDefault`); external URLs, `mailto:`/`tel:`, and `#hash` are detected from `to` at runtime and left to the browser — external links auto-get `target="_blank" rel="noopener noreferrer"`. Resolves its router like every hook does (context ?? active router), so links outside the provider subtree still client-navigate; with NO router resolvable it degrades to a plain anchor (plain-path `href`, no click interception → full-load navigation) and warns once per `to` in dev. `to` is generic (`CheckHref<T>`): with routes registered via the `RegisteredRoutes` augmentation, a mistyped internal path is a compile error, while dynamic `string`s and external URLs are always accepted.

**Example**

```tsx
<RouterLink to="/" activeClass="nav-active">Home</RouterLink>
<RouterLink to="https://github.com/pyreon">GitHub</RouterLink>{/* auto target=_blank + secure rel */}
```

**Common mistakes**

- `<a href="/about" onClick={() => router.push("/about")}>` — use `<RouterLink to="/about">` instead; it handles the anchor element, active class, and click interception
- Plain internal `<a href="/about">` in a router app — triggers a FULL page reload (dev warns at the document level with the RouterLink replacement). Deliberate full-load links opt out via `target`, `download`, or `data-allow-reload` (on the anchor, or on an ancestor to opt out a whole region — embedded content, a component preview).
- Rendering `<RouterLink>` with no `<RouterProvider>` ancestor (and no `setActiveRouter`) — the link degrades to a plain anchor: plain-path `href`, full page load on click (dev warns once per `to`). Wrap the tree in `<RouterProvider router={…}>` for client-side navigation.
- Wrapping an external URL in a plain `<a>` to avoid router interception — unnecessary: `<RouterLink to="https://x.com">` already detects it as external, renders `target="_blank" rel="noopener noreferrer"`, and does NOT client-navigate. Override with `external` / `target` / `rel` props or the `createRouter({ links })` config.
- `<RouterLink to={dynamicPath}>` without calling the signal — must call: `<RouterLink to={dynamicPath()}>` (or let the compiler handle it via `_rp()`)

**See also:** `useRouter` · `useIsActive` · `createRouter`

---

### `useRouter` `hook`

```ts
useRouter(): Router
```

Access the router instance for programmatic navigation. Returns the `Router` object with `push()`, `replace()`, `back()`, `forward()`, `go()`. `await router.push()` resolves after the View Transition `updateCallbackDone` (DOM commit is complete, new route state is live), NOT after the animation finishes — and resolves WITH a `NavigationResult`: `'committed'` (route changed), `'cancelled'` (a blocker/guard/middleware refused), or `'superseded'` (a newer navigation won). Browser Back/Forward routes through the same pipeline (guards, blockers, loaders, afterEach, scroll, `meta.title`). On iOS and Android `useRouter()` lowers to a handle with `push(path)`, `replace(path)`, `back()` and `forward()` (string paths, no awaited result); the other members have no native counterpart and fail the native build.

**Example**

```tsx
const router = useRouter()

router.push("/settings")
router.push({ name: "user", params: { id: "42" } })
router.replace("/login")
router.push("/list?page=2", { scroll: false, viewTransition: false }) // edit in place
router.back()
router.forward()
router.go(-2)
```

**Common mistakes**

- Expecting a query-only `push()` to keep the scroll position — a push is a new entry and scrolls to the top (`scrollBehavior`). Pass `router.push(path, { scroll: false })`; add `viewTransition: false` to skip the view transition. A `replace()` that changes only the query (same route, params and hash) defaults to both off; `{ scroll: true }` turns scrolling back on. With `scroll: false` the `scrollBehavior` option is not consulted.
- `router.push("/path")` at the top level of a component body — this is synchronous imperative navigation during render, causing an infinite loop. Wrap in `onMount`, event handler, or `effect`
- `await router.push("/path")` expecting animation completion — `push` resolves after DOM commit (`updateCallbackDone`), not after View Transition animation finishes. Use the returned transition object's `.finished` if you need to wait for animation
- Calling `useRouter()` outside a `<RouterProvider>` — throws because no router context exists

**See also:** `useRoute` · `RouterLink` · `createRouter`

---

### `useRoute` `hook`

```ts
useRoute<TPath extends string>(): () => ResolvedRoute<ExtractParams<TPath>>
```

Access the current resolved route as a reactive accessor. Generic over the path string for typed params — `useRoute<"/user/:id">()` yields `route().params.id: string`. Returns a function (accessor) that must be called to read the current route — reads inside reactive scopes track route changes.

**Example**

```tsx
// Type-safe params:
const route = useRoute<"/user/:id">()
const userId = route().params.id  // string

// Access query, meta, etc:
route().query
route().meta
```

**Common mistakes**

- `const { params } = useRoute()` — `useRoute()` returns an ACCESSOR (it IS `router.currentRoute`), so this destructures the FUNCTION object (which has no `params`) → `undefined`. Read it: `const route = useRoute(); route().params.id`.
- Reading `route().params.id` OUTSIDE a reactive scope (in the raw component body) captures the value ONCE — it will NOT update on a same-component param change (`/user/1 → /user/2` re-renders the User leaf but the top-level `const` was already evaluated). Read inside JSX / `effect` / `computed` to track.
- Treating the `<TPath>` type param as validated — `useRoute<"/user/:id">()` is your ASSERTION about the mounted path (the impl casts `as never`). A wrong literal gives wrong param types with no runtime error.
- Calling `useRoute()` with no `<RouterProvider>` ancestor and no active router — throws `[Pyreon] No router installed`.

**See also:** `useRouter` · `useSearchParams` · `useLoaderData`

---

### `useIsActive` `hook`

```ts
useIsActive(path: string, exact?: boolean): () => boolean
```

Returns a reactive boolean for whether a path matches the current route. Segment-aware prefix matching: `/admin` matches `/admin/users` but NOT `/admin-panel`. Pass `exact=true` for exact-only matching. Updates reactively when the route changes.

**Example**

```tsx
const isHome = useIsActive("/")
const isAdmin = useIsActive("/admin")          // prefix match
const isExactAdmin = useIsActive("/admin", true)  // exact only

// Reactive — updates when route changes:
<a class={{ active: isAdmin() }} href="/admin">Admin</a>
```

**Common mistakes**

- `useIsActive("/admin")` matching `/admin-panel` — this does NOT happen. Matching is segment-aware: `/admin` only matches paths starting with `/admin/` or exactly `/admin`
- `if (useIsActive("/settings")())` at component top level — the outer call returns an accessor; make sure to read it inside a reactive scope for updates
- Using `useIsActive` for complex route matching — it only does path prefix/exact matching. For query-param-aware or meta-aware checks, use `useRoute()` directly

**See also:** `useRoute` · `RouterLink`

---

### `useTypedSearchParams` `hook`

```ts
useTypedSearchParams<T extends SearchParamSchema>(schema: T): [get: () => InferSearchParams<T>, set: (updates: Partial<InferSearchParams<T>>) => Promise<NavigationResult>]
```

Type-safe search params with auto-coercion from URL strings. Schema keys define parameter names, values define types (`"string"`, `"number"`, `"boolean"`). Returns a `[get, set]` TUPLE (like `useSearchParams`): `get()` reads the coerced values reactively; `set()` changes only the params it is given (every other query param and the hash are kept; an `undefined` value removes the key) and navigates via `router.replace` (resolving with the navigation's `NavigationResult`). An absent or non-numeric number reads `undefined` (default it with `?? 1`), an absent string `""`, an absent boolean `false`; booleans accept `"true"`/`"1"`.

**Example**

```tsx
const [params, setParams] = useTypedSearchParams({ page: "number", q: "string", active: "boolean" })
params().page ?? 1  // number | undefined (auto-coerced; undefined when absent)
params().q          // string
setParams({ page: 2 })  // ?page=2 — other params kept, via router.replace
```

**Common mistakes**

- Destructuring an object (`params.page()`) — the hook returns a TUPLE: `const [params, setParams] = useTypedSearchParams(...)`, read via `params().page`
- Expecting `set()` to bypass navigation — it navigates via `router.replace`, so guards/blockers apply (check the resolved `NavigationResult` if you need to know it committed)
- Reading a `number` param without a default — it is `undefined` when absent from the URL, not `0`: `params().page ?? 1`

**See also:** `useSearchParams` · `useRoute`

---

### `useTransition` `hook`

```ts
useTransition(): () => boolean
```

Returns a reactive accessor for route transition state: `router.loading()`, the number of navigations in flight above zero. True while a navigation runs (guards, loaders), false once every navigation settled, whatever the outcome: committed, cancelled, superseded, redirected, or a step that threw. A lazy route component loading in RouterView does not count. Call it inside a reactive scope. Useful for progress bars and global loading indicators.

**Example**

```tsx
const isTransitioning = useTransition()

<Show when={isTransitioning()}>
  <ProgressBar />
</Show>
```

**See also:** `useRouter` · `useRoute`

---

### `useMiddlewareData` `hook`

```ts
useMiddlewareData(): () => Record<string, unknown>
```

Returns a reactive accessor for data set by `RouteMiddleware` in the middleware chain. Middleware functions receive `ctx` with a mutable `ctx.data` object — properties set there are read by calling the returned accessor inside a reactive scope. The data is per-navigation: it resets to `{}` when a navigation whose chain has no middleware commits. (Stored on the router at commit time — the in-flight route object never becomes `currentRoute()`, which is why the pre-fix accessor always returned `{}`.)

**Example**

```tsx
// Middleware:
const authMiddleware: RouteMiddleware = async (ctx) => {
  ctx.data.user = await getUser(ctx.to)
}

// Component:
const data = useMiddlewareData()
// data().user is available
```

**See also:** `createRouter` · `useLoaderData`

---

### `useLoaderData` `hook`

```ts
useLoaderData<T>(): () => T
```

The current route's loader data as a reactive accessor (like `useRoute()`). The loader runs before the route component mounts, so `data()` is available on the first render. Read it inside JSX, an `effect` or a `computed`: the page is not remounted when its data changes while it stays mounted (a query-only navigation that changes a parameter the loader reads; `router.revalidate()`; a `staleWhileRevalidate` refresh; a `gcTime: 0` loader; a server loader), so inputs keep their focus and local state survives while the data updates in place. A different explicit `loaderKey` (else path + params) is a different resource and remounts the page. Generic over the loader return type.

**Example**

```tsx
// Route: { path: "/user/:id", component: User, loader: ({ params }) => fetchUser(params.id) }
const User = () => {
  const data = useLoaderData<UserData>()
  return <h1>{data().name}</h1>
}

// A search page whose server loader re-runs on every keystroke keeps its input
const Search = () => {
  const data = useLoaderData<{ hits: Hit[] }>()
  const q = useUrlState('q', '')
  return (
    <>
      <input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      <For each={() => data().hits} by={(h) => h.id}>{(h) => <li>{h.title}</li>}</For>
    </>
  )
}
```

**Common mistakes**

- Reading `data()` ONCE in the component body (`const user = useLoaderData<User>()()`, or `const { name } = data()`) — that is a snapshot, and the page is not remounted when the data changes under the same key, so it goes stale. Read `data()` inside JSX, `<For each={() => data().list}>`, `<Show when={() => data().x}>`, an `effect` or a `computed`.
- Destructuring the result (`const { title } = useLoaderData()`) — it is an accessor (#4814); bind it and read `data().title`.
- Getting `undefined` when the route has NO `loader` — the accessor reads `LoaderDataContext` (default `undefined`). The `<T>` generic is an unchecked CAST, not validation; `data().name` then throws on the undefined.
- SSR returning `undefined` at render time — loaders are async but `renderToString` is synchronous, so the handler must run loaders (`preloadRoute` or `prefetchLoaderData`) BEFORE rendering. An un-prefetched loader has not resolved when the component reads the hook.
- Calling it in a component NOT rendered by `<RouterView>` (a sibling inside `<RouterProvider>`, a portal outside the route tree) — no `LoaderDataProvider` wraps it, so the context is the default `undefined`.
- Expecting a nested LAYOUT's `useLoaderData()` to return the child PAGE's data — each depth is wrapped with its OWN `LoaderDataProvider`, so a layout reads its own loader's data and the page reads the page's. The hook reads the nearest provider, not the leaf.

**See also:** `useMiddlewareData` · `useRoute` · `RouterView`

---

### `redirect` `function`

```ts
redirect(url: string, status?: 301 | 302 | 303 | 307 | 308): never
```

Throw inside a route loader to redirect the navigation BEFORE the layout renders. On SSR (initial nav), the thrown error is converted by `@pyreon/server`'s handler into a real HTTP `302`/`307` `Location:` response — no layout HTML leaves the server. On CSR (subsequent nav), the redirect propagates through the navigate flow and triggers `router.replace()` before any matched route's component mounts. Replaces the fragile `onMount + router.push()` workaround for auth-gates under nested-layout dev SSR + hydration. Default status is `307` (Temporary Redirect, method-preserving).

**Example**

```tsx
// src/routes/app/_layout.tsx
import { redirect, type LoaderContext } from "@pyreon/router"

export async function loader(ctx: LoaderContext) {
  // SSR: read from request headers; CSR: read from document.cookie
  const cookie = ctx.request?.headers.get("cookie")
    ?? (typeof document !== "undefined" ? document.cookie : "")
  const sid = /(?:^|;\s*)sid=([^;]+)/.exec(cookie)?.[1]
  if (!sid) redirect("/login")
  const session = await getSession(sid)
  if (!session) redirect("/login")
  return { session }
}
```

**Common mistakes**

- Calling `redirect()` outside a loader (in a component body, an event handler, etc.) — the helper expects to be caught by the loader-runner. For imperative redirects from event handlers, use `router.replace(target)` instead. (A string-mode server render does answer one thrown from a component as a redirect, and no `ErrorBoundary` swallows it, but a stream has already sent its status and the browser does not navigate.)
- Forgetting to make `LoaderContext.request` access optional. It's populated only on SSR; CSR loaders see `request: undefined`. Read both: `ctx.request?.headers.get('cookie') ?? document.cookie`. Reading it on the server makes the page per-visitor (never ISR-cached).
- Using `redirect()` for control-flow that should be a `<Match>` / `<Show>` conditional — the helper is for redirecting the URL, not for branching the rendered output.
- Returning `redirect()` instead of throwing it. The helper has return type `never` and throws — `return redirect(...)` is misleading and may suppress the throw under TS strict-null checks.
- Picking the wrong status. Default `307` preserves the request method (POST stays POST after redirect). Use `302`/`303` to force GET on the target. Use `301`/`308` for PERMANENT moves (browsers cache them aggressively).
- Assuming `redirect()` cancels every loader in a sibling chain. The first loader to throw wins; later loaders in the same `Promise.allSettled` batch may have already started executing before the redirect short-circuits. Treat them as best-effort.

**See also:** `notFound` · `useLoaderData` · `isRedirectError`

---

### `isRedirectError` `function`

```ts
isRedirectError(err: unknown): boolean
```

Type guard for errors thrown by `redirect()`. Used internally by the router (CSR) and `@pyreon/server` (SSR) to distinguish redirect-control-flow errors from real failures. Useful in custom error boundaries that should let redirects pass through to the framework instead of catching them.

**Example**

```tsx
import { ErrorBoundary } from "@pyreon/core"
import { isRedirectError } from "@pyreon/router"

<ErrorBoundary fallback={(err, reset) => {
  if (isRedirectError(err)) throw err  // let the framework handle it
  return <ErrorPage error={err} onReset={reset} />
}}>
  <App />
</ErrorBoundary>
```

**See also:** `redirect` · `isNotFoundError` · `getRedirectInfo`

---

### `getRedirectInfo` `function`

```ts
getRedirectInfo(err: unknown): { url: string; status: 301 | 302 | 303 | 307 | 308 } | null
```

Extract the redirect URL and status from a thrown RedirectError. Returns `null` for non-redirect errors. Used by `@pyreon/server`'s SSR handler to convert the thrown error into a 302/307 `Response`.

**Example**

```tsx
import { getRedirectInfo } from "@pyreon/router"

try {
  await preloadRoute(router, path, request)
} catch (err) {
  const info = getRedirectInfo(err)
  if (info) return new Response(null, { status: info.status, headers: { Location: info.url } })
  throw err
}
```

**See also:** `redirect` · `isRedirectError`

---

### `useSearchParams` `hook`

```ts
useSearchParams<T>(defaults?: T): [get: () => T, set: (updates: Partial<T>) => Promise<NavigationResult>]
```

Access and update URL search params as a reactive tuple. Returns `[get, set]` where `get()` reads the current params and `set()` updates them via `replaceState`. For typed params with auto-coercion, prefer `useTypedSearchParams`.

**Example**

```tsx
const [search, setSearch] = useSearchParams({ page: "1", sort: "name" })

// Read:
search().page  // "1"

// Write:
setSearch({ page: "2" })
```

**Common mistakes**

- Object-destructuring the return (`params.page()`) — it is a `[get, set]` TUPLE like `useTypedSearchParams`: `const [search, setSearch] = useSearchParams(...)`, read via `search().page`.
- Expecting auto-coerced types — `useSearchParams` values are RAW strings (`search().page` is `"1"`, not `1`). For typed, auto-coerced params (`"number"`/`"boolean"`), use `useTypedSearchParams`.

**See also:** `useTypedSearchParams` · `useRoute`

---

### `useBlocker` `hook`

```ts
useBlocker(fn: BlockerFn, options?: BlockerOptions): Blocker
```

Block navigations while a condition holds. `fn(to, from)` is called before EVERY navigation — including browser Back/Forward, which route through the full pipeline — and returning `true` (or resolving to `true`; async blockers are supported, e.g. `confirm()` dialogs) cancels it. A cancelled browser traversal restores the URL/history position. Returns `{ remove() }` to unregister (auto-removed on component unmount). Closing or reloading the tab shows the browser's "Leave site?" prompt only when a blocker says to block: the shared `beforeunload` handler calls each blocker synchronously with the current route as `to` and `from` (a blocker returning a Promise counts as blocking, since the browser cannot wait). `options.beforeUnload` overrides that: `true` / `false` always / never prompt, or a function such as `() => form.isDirty()` (use it for an async blocker).

**Example**

```tsx
const blocker = useBlocker((to, from) => {
  return form.isDirty() && !confirm('Discard unsaved changes?')
})
// later, e.g. after save:
blocker.remove()
```

**Common mistakes**

- Expecting `proceed()` / `reset()` methods (React Router shape) — Pyreon's blocker is a predicate: return `true` to block, `false` to allow; `remove()` unregisters it
- Returning `false` to block — inverted: `true` means BLOCK (it answers "should this navigation be blocked?")
- Assuming the Back button bypasses blockers — browser traversals run the same pipeline; a blocked Back restores the URL
- An async blocker without `beforeUnload` — the tab-close prompt cannot await it, so it always prompts; pass `{ beforeUnload: () => isDirty() }`

**See also:** `useRouter` · `onBeforeRouteLeave`

---

### `onBeforeRouteLeave` `function`

```ts
onBeforeRouteLeave(guard: NavigationGuard): () => void
```

Register a per-component navigation guard that fires when leaving the current route. Return `false` to cancel, a string path to redirect, or `undefined` to allow. Must be called during component setup.

**Example**

```tsx
onBeforeRouteLeave((to, from) => {
  if (hasUnsavedChanges()) return false  // cancel navigation
})
```

**Common mistakes**

- Return-value inversion vs `useBlocker` — a GUARD returns `false` to CANCEL (and `undefined` to allow), while a BLOCKER returns `true` to BLOCK. They are opposite; mixing them up either lets navigations through or blocks them all.
- Calling it in an event handler or `effect` — the guard DOES register (it goes through `router.beforeEach` unconditionally), but only the `onUnmount` auto-removal is setup-bound: outside component setup the cleanup never attaches, so the guard LEAKS (keeps firing after the component unmounts). Call it during setup, or hold the returned remover and call it yourself.
- Returning a truthy non-string (e.g. an object) expecting a redirect — only a STRING return redirects (to that path); `false` cancels, `undefined` allows.

**See also:** `onBeforeRouteUpdate` · `useBlocker`

---

### `onBeforeRouteUpdate` `function`

```ts
onBeforeRouteUpdate(guard: NavigationGuard): () => void
```

Register a per-component navigation guard that fires when the route updates but the same component stays mounted (e.g., param change `/user/1` to `/user/2`). Same return semantics as `onBeforeRouteLeave` — return `false` to cancel, a string path to redirect, or `undefined` to allow.

**Example**

```tsx
onBeforeRouteUpdate((to, from) => {
  if (to.params.id === from.params.id) return  // no change — allow
  if (hasUnsavedChanges()) return false        // cancel: the param change would lose unsaved edits
  // otherwise allow — reload data for the new ID
})
```

**See also:** `onBeforeRouteLeave` · `useRoute`

---

### `useNavigate` `function`

```ts
useNavigate() => (path: string) => void
```

Returns an imperative navigate function. Resolves the active router (context first, module singleton fallback) and returns `(path) => router.push(path)`. The returned function ALWAYS pushes (never replaces) and is typed `void` — the underlying `push()` Promise&lt;NavigationResult&gt; is dropped. Mirrors the `useNavigate()` shape on the native (Swift/Kotlin) targets for cross-target source parity.

**Example**

```tsx
const navigate = useNavigate()
// call it from an event handler / onMount / effect — never the render body:
const goHome = () => navigate('/')
```

**Common mistakes**

- Awaiting the result — the returned function is typed `void` (it drops `push()`'s Promise). To observe the NavigationResult ('committed' | 'cancelled' | 'superseded'), or to `replace()` instead of push, call `useRouter().push()` / `.replace()` directly.
- Calling `navigate()` synchronously in the component body — that fires during render and infinite-loops. Defer it (event handler, `onMount`, `effect`); the `pyreon/no-imperative-navigate-in-render` lint rule catches this.
- Calling `useNavigate()` before a router exists (outside a `<RouterProvider>` with no module router set) — it throws `[Pyreon] No router installed`.

**See also:** `useRouter` · `RouterLink`

---

### `useParams` `function`

```ts
useParams<T extends Record<string, string> = Record<string, string>>() => T
```

Returns a SNAPSHOT map of the current route's path params (`{ id: '42' }` for `/user/:id`). Values are always STRINGS at runtime — the generic `T` is caller-supplied typing only, it does NOT coerce. It reads `router.currentRoute().params` once at call time, so the snapshot is captured when the hook runs; to track param changes across navigation, read `useRoute()().params` in a reactive scope instead.

**Example**

```tsx
const params = useParams<{ id: string }>()   // snapshot at setup

// for params that update on navigation, use the reactive route accessor:
const route = useRoute<'/user/:id'>()
// route().params.id re-reads on every navigation
```

**Common mistakes**

- Treating the returned object as LIVE — it is a one-time snapshot from the component body. On a `/user/1` -&gt; `/user/2` navigation (same component stays mounted), the captured object does NOT update. Read `useRoute()().params` in a reactive scope to track changes.
- Assuming param values are typed — at runtime they are always strings; `useParams<{ id: number }>()` types but does NOT coerce. Parse yourself (`Number(params.id)`).

**See also:** `useRoute` · `useNavigate`

---

### `useValidatedSearch` `function`

```ts
useValidatedSearch<T extends Record<string, unknown> = Record<string, unknown>>() => () => T
```

Returns a REACTIVE ACCESSOR `() => T` for the current route's VALIDATED search params. It takes NO argument — validation is configured on the ROUTE record via `validateSearch(raw)` (run during navigation; supports arbitrary validators like Zod / Valibot), and this hook surfaces its result off `currentRoute().search` (an empty `{}` when no `validateSearch` is set). Structural sharing (shallow-equal caching) means unrelated query-param changes do not re-trigger downstream reads.

**Example**

```tsx
// route config: { path: '/search', validateSearch: (raw) => schema.parse(raw) }
const search = useValidatedSearch<{ q: string; page: number }>()
// read the accessor inside a reactive scope:
const page = () => search().page
```

**Common mistakes**

- Passing a schema to the hook — it takes NO argument. The schema goes on the route record's `validateSearch` config; `useValidatedSearch()` only READS the already-validated result.
- Confusing it with the other two search hooks: `useTypedSearchParams(schema)` takes a `{ key: 'string' | 'number' | 'boolean' }` shape, coerces primitives itself, and returns a `[get, set]` tuple; `useSearchParams(defaults?)` returns raw strings with no coercion. `useValidatedSearch` is READ-ONLY (no setter), argument-less, and defers to the route validator (arbitrary shapes).
- Reading the accessor once and caching the value — call `search()` inside a reactive scope so it re-reads on navigation.

**See also:** `useTypedSearchParams` · `useSearchParams`

---

### `notFound / NotFoundBoundary` `function`

```ts
notFound(message?: string) => never · NotFoundBoundary(props: { fallback: ComponentFn | VNodeChild; children?: VNodeChild }) => VNodeChild
```

The Next.js-style 404 pair. `notFound()` THROWS a branded Error (message defaults to 'Not Found'); `isNotFoundError` detects the brand (`Symbol.for('pyreon.notFound')`, realm-shared). Thrown from a LOADER (`loader` / `serverLoader`) it is flow control, like `redirect()`: the route enters the router's not-found state — `currentRoute()` resolves to the same `notFoundComponent` / `_404.tsx` chain an unmatched URL gets (inside its layouts, `isNotFound: true`, URL/params/query kept), SSR answers HTTP 404 in string and stream mode (404 with an empty chain when no `notFoundComponent` exists), the loader-data blob carries a marker so the hydrating client resolves the same chain, the data endpoint answers `{ notFound: true }`, a client navigation lands on the same page, `onError` is not called, and the next navigation leaves the state. Thrown from a GUARD or route middleware (#5114) it renders the app's not-found page inside the layouts ABOVE the record that denied: the page a loader's `notFound()` renders (the deepest `notFoundComponent`, inside its layouts; a catch-all route is never chosen), looked up for the deepest layout above the denier whose not-found chain runs only through layouts above it, else for `/`. Before it shows, the page's own chain runs from the start, with the not-found route as `to` (`to.isNotFound`): the route middleware of its layouts, the `beforeEnter` of each, and every global guard but one whose `notFound()` the page answers (so a layout's middleware and guards run again for the page). The guard that denied contributes nothing to the page: it is not run again for it, and on the server what it wrote before throwing is discarded (the request's stores start over at the denial, then every other step of the page's chain runs again), alike for a route `beforeEnter`, a route middleware and a global guard. So a guard that both loads shared state (a session) and denies leaves the not-found page without that state: load it in an earlier guard or middleware and deny in a later one. In the browser stores are not request-scoped and do not start over: what the denier wrote stays in them, and the steps of the page's chain run a second time, so keep guard and middleware writes idempotent (set a value, do not append). A redirect wins, another `notFound()` moves the denier up, a cancel refuses the page so the denial stays bare (the server's bare 404, a cancelled client navigation), and a thrown error is the navigation's error as on any route (the server answers 500, the browser reports it to `onError`). Nothing of the denying route or below renders and none of its meta or loaders apply; the loaders of the layouts above run. It takes the router option `guardNotFound`: on a server `guardNotFoundPages()` from `@pyreon/router/guard-not-found`, in a browser `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`, which loads the page selection on the first denial in the browser (hydrating a page the server rendered does not need it). `@pyreon/server` (`createHandler`; `startClient`, lazily) and zero (server render, dev server, data endpoint; browser client, lazily) pass them; a hand-built SPA or SSR setup passes them itself, on both sides; without it a guard's `notFound()` gives a bare 404 on the server and a cancelled navigation in the browser, never a blank page. In the browser a client navigation renders the page in place (the URL moves, no document load) in every router mode, and so does a client-rendered app's first navigation. On the server: status 404, `Cache-Control: private, no-store`; the request's stores start over at the denial (`guardNotFoundPages()`'s default `onDenial`), before the page's chain, loaders and render, so the page and the state it sends hold what its own chain wrote, never what the denied route's steps did, and the browser, running the same chain, agrees; and the loader-data blob carries the path the page was looked up for, which a hydrating browser resolves with the same resolver (a hand-edited blob can only make that browser render another not-found chain of the app, without data). SSG does not pass it: the path is not prerendered, as before. The bare 404 (and, in the browser, a cancelled navigation) remains when no not-found page sits above the denier, when a pathless group that denies has its own `notFoundComponent` (it shadows the root page), and when a global `beforeEach` denies while the not-found page sits on the root layout: put the `notFoundComponent` on a layout above the guarded one. A `lazy()` value is not a `notFoundComponent` (the lookup skips it everywhere), so it gives the bare 404 too. Thrown from a COMPONENT it is caught by the nearest `NotFoundBoundary` (in the browser and during a server render, where the page then answers HTTP 404 in string mode and in stream mode before the headers go out, and `onError` is not called; hydration adopts the fallback the server rendered without running the children again), an error boundary that takes `notFound()` only: it renders `children` normally, and when a `notFound()` is thrown in its subtree it renders `fallback` (invoked as a component with `{ error, reset }` when its arity is &lt;= 1, else returned as a plain VNodeChild). Any other error goes on to the error boundary outside it, and a plain `ErrorBoundary` between the two passes the `notFound()` on.

**Example**

```tsx
// Loader: renders the route tree's notFoundComponent / _404.tsx (SSR: HTTP 404)
const routes = [{
  path: '/', component: Layout, notFoundComponent: NotFoundPage,
  children: [{
    path: 'user/:id', component: UserPage,
    loader: async ({ params }) => {
      const user = await fetchUser(params.id)
      if (!user) notFound()          // throws — code below is unreachable
      return user
    },
  }],
}]

// Component: caught by the nearest NotFoundBoundary
const app = (
  <NotFoundBoundary fallback={() => <h1>404 — not found</h1>}>
    <Widget />
  </NotFoundBoundary>
)
```

**Common mistakes**

- Expecting code after `notFound()` to run — it THROWS (`=> never`) and never returns, so a guard-then-continue pattern does not work (everything after it is unreachable).
- Using `NotFoundBoundary` as a general error boundary — it ONLY handles `notFound()` throws; every other error is RE-THROWN to the nearest outer `ErrorBoundary`.
- Wrapping `RouterView` in a `NotFoundBoundary` to catch a LOADER's `notFound()` — a loader's `notFound()` never reaches a boundary; it renders the route tree's `notFoundComponent` / `_404.tsx` chain (HTTP 404 under SSR). `NotFoundBoundary` is for `notFound()` thrown while a component renders.

**See also:** `redirect` · `RouterView`

---

### `lazy` `function`

```ts
lazy(loader: () => Promise<ComponentFn | { default: ComponentFn }>, options?: { loading?: ComponentFn; error?: ComponentFn; hmrId?: string }) => LazyComponent
```

Code-split a route component. Returns a LazyComponent DESCRIPTOR (a branded object, NOT a rendered component) to assign as a route `component`. The loader may resolve a bare component OR an ES-module `{ default }` namespace (so `() => import('./Page')` works). `options.loading` / `options.error` supply Suspense fallbacks; `options.hmrId` is the dev-only module id fs-router emits for hot-swap. The ROUTER caches resolved chunks in a bounded LRU (`maxCacheSize`, default 100); `lazy()` itself does not dedupe.

**Example**

```tsx
const routes = [
  { path: '/reports', component: lazy(() => import('./Reports')) },
]
```

**Common mistakes**

- Calling the result like a component (`lazy(...)()`) — it is an inert DESCRIPTOR; assign it to a route `component` and the router resolves it (into `_componentCache`) on navigation.
- Assuming `lazy()` dedupes concurrent imports — it does not; the router owns caching (bounded LRU, default 100; `preloadRoute()` / `router.preloadComponents()` warm it before SSR renderToString, which is required so a lazy route is not blank on the server).

**See also:** `createRouter` · `RouterView`

---

### `serverData` `function`

```ts
serverData() => ServerData
```

The client side of server loaders (`hasServerLoader` records): on a client navigation it fetches the whole chain's data from the data endpoint in ONE request and applies `{ data }`, `{ redirect }`, `{ notFound }` or `{ document: true }`; a 403/404 JSON answer WITHOUT `document` (the server's router guards refused: `navigation denied`, or a guard's `notFound()`) cancels the navigation, and any other failed answer (5xx, network) rejects it without committing; an answer that is a page (followed redirect, not JSON, `{ document: true }`) loads the page as a document through one funnel that refuses the page already on screen, other origins, and (on a fresh document's cold-start chain) a URL this tab just loaded that way. A separate VALUE like `routerTabs()`: pass it as `createRouter({ serverData: serverData() })` or put it on the `hasServerLoader` records (zero's generated routes do), and an app without server loaders does not bundle it.

**Example**

```tsx
const router = createRouter({ routes, mode: 'history', serverData: serverData() })
```

**Common mistakes**

- A hand-written `hasServerLoader` route with no `serverData` client: the navigation fails with a message naming `serverData()`.

**See also:** `createRouter` · `runServerLoaders`

---

### `guardNotFoundPages` `function`

```ts
guardNotFoundPages(options?: { onDenial?: () => void }) => GuardNotFoundPages
```

From `@pyreon/router/guard-not-found`. The `guardNotFound` option of `createRouter` (#5114) for a SERVER router (and an app that wants it bundled): a guard's or route middleware's `notFound()` renders the app's not-found page inside the layouts above the record that denied, once that page's own chain approves it (its middleware, guards and the global guards, run again from the start; see `notFound`). `onDenial` runs at each denial that has a page, before that chain, its loaders and its render; by default it starts the active server request's stores over (`@pyreon/runtime-server`; nothing in a browser or outside a request), so the page holds what its own chain wrote, never what the denied route's steps did. Pass your own to reset other per-request state too. `@pyreon/server` (`createHandler`) and zero (server render, dev server, data endpoint) pass it for you; a browser router takes `lazyGuardNotFoundPages`. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page. A separate VALUE on a subpath, like `serverData()` and `routerTabs()`, so an app that does not pass it does not bundle the page selection. SSG does not pass it: a guard-denied path is not prerendered.

**Example**

```tsx
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'

const router = createRouter({ routes, url, mode: 'history', guardNotFound: guardNotFoundPages() })
```

**Common mistakes**

- Passing it on the server only in a hand-built SSR setup: a client navigation into a denied route is then cancelled instead of rendering the page (hydrating the server page still works). Pass `lazyGuardNotFoundPages` to the browser router.
- Passing `guardNotFound: true` (the option takes the value, not a flag) — a type error.
- Importing it into a browser bundle statically: the page selection then ships on every page. Use `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`.

**See also:** `lazyGuardNotFoundPages` · `notFound` · `createRouter` · `runServerLoaders`

---

### `lazyGuardNotFoundPages` `function`

```ts
lazyGuardNotFoundPages(load: () => Promise<{ guardNotFoundPages: () => GuardNotFoundPages }>) => GuardNotFoundPages
```

The `guardNotFound` option for a BROWSER router (#5114): the page selection of `guardNotFoundPages` loaded on the first guard denial that happens in the browser, so a guard-less app's first-load JS carries only this wrapper. Hydrating a guard page the server rendered never loads it (the loader-data blob names the page). The chunk loads with a route chunk's retries; one that still cannot load fails the navigation as a route chunk does: a stale deploy loads the target as a document (once per path), any other failure is reported to `onError` and cancels, with no unhandled rejection, and the next denial tries again; a navigation that starts while the chunk loads wins. `@pyreon/server`'s `startClient` and zero's browser client pass it for you.

**Example**

```tsx
const router = createRouter({
  routes,
  mode: 'history',
  guardNotFound: lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found')),
})
```

**Common mistakes**

- Passing a `load` that imports a different copy of the router than the app's: the page is resolved against another module instance. Import `@pyreon/router/guard-not-found` from the same install.

**See also:** `guardNotFoundPages` · `notFound` · `createRouter`

---

### `queryReadKeys` `function`

```ts
queryReadKeys() => LoaderKeys
```

Keys loader cache entries on the query parameters each loader READS (#5089): each loader's `ctx.query` records the parameters it reads, and the entry is keyed on path + params + those parameters' raw values. A layout loader that reads none is never re-run by a child page's search, and a parameter no loader reads (`utm_source`) refetches nothing. Enumerating `ctx.query`, or returning data that could read it later (a function, a getter, the view itself, a Promise, Map, Set or class instance; found by one complete scan when the loader settles, skipped on the server), keys that run on the whole query. A separate VALUE like `serverData()`: pass it as `createRouter({ loaderKeys: queryReadKeys() })`. Without it, a loader without `loaderKey` is keyed on the WHOLE query (sound; it re-runs on any query change). zero passes it for apps whose routes have client loaders.

**Example**

```tsx
const router = createRouter({ routes, mode: 'history', loaderKeys: queryReadKeys() })
```

**Common mistakes**

- Expecting a layout loader not to re-run on a child page's search without `queryReadKeys()`: the default key is the whole query.
- Reading the query through `location.search` instead of `ctx.query`: it is not tracked; read `ctx.query`, or give the route a `loaderKey`.
- Returning a Proxy in loader data: it cannot be detected by the scan; return plain data or set a `loaderKey`.

**See also:** `createRouter` · `serverData`

---

### `lazyValidateSearch` `function`

```ts
lazyValidateSearch(load: () => Promise<SearchValidator>) => SearchValidator
```

A route `validateSearch` that lives in a lazily loaded module (the route's own chunk). The router loads it in the ASYNC part of a navigation (before middleware, guards and loaders read `to.search`, before commit), in `preloadComponents` / `preloadRoute` (SSR, SSG and the hydrating client render with the validated search), when RouterView loads the route's lazy component, and in `prefetchLoaderData`; from then on it validates synchronously. Matching is synchronous, so a route resolved before that (`router._resolve`, an active-link check, another loaded route reading `useRoute()`) carries the RAW query as `search`; a component of the route itself never observes it. Every pipeline (a navigation, a deep link's initial navigation on the server and the hydrating client) resolves it in ONE preparation step before route middleware and guards, so `to.search` is the same either way. A chunk that fails to load fails the navigation and commits NOTHING (the route on screen stays, `onError` hears of it, the next attempt runs the whole pipeline again); a stale chunk after a deploy loads the target as a document so the server gates it; on a deep link the initial gate stays shut and SSR answers with an error. A failure of this preparation step never commits and never opens the initial gate. Blockers run before it and see the raw search. zero's file-system router emits it for a lazy page that exports `validateSearch`.

**Example**

```tsx
const routes = [
  {
    path: '/search',
    component: lazy(() => import('./search')),
    validateSearch: lazyValidateSearch(() => import('./search').then((m) => m.validateSearch)),
  },
]
```

**Common mistakes**

- Reading `route.search` of a route that has not been navigated to or preloaded and expecting validated values — before its module loads, `search` is the raw query.

**See also:** `useValidatedSearch` · `lazy` · `createRouter`

---

### `LoaderData` `type`

```ts
type LoaderData<L> = L extends (...args: never[]) => infer R ? Awaited<R> : never
```

Derive a route loader's RESOLVED data type from the loader function itself — pair with `useLoaderData<LoaderData<typeof loader>>()` so the component's data type follows the loader with no second annotation (and no drift when the loader changes). Unwraps async returns via `Awaited`; sync-returning loaders pass through. Type-only, zero runtime bytes.

**Example**

```tsx
export const loader = async () => ({ posts: await fetchPosts() })

function PostsPage() {
  const data = useLoaderData<LoaderData<typeof loader>>()
  return <ul>{/* data.posts is fully typed */}</ul>
}
```

**Common mistakes**

- Annotating `useLoaderData<{ posts: Post[] }>()` by hand next to the loader — the drift this type removes; derive it from `typeof loader`
- `LoaderData<ReturnType<typeof loader>>` — pass the FUNCTION type (`typeof loader`), not its return type
- It types, it does not validate — the loader data crosses an SSR JSON boundary; Date/Map/class instances arrive as plain JSON on the client

**See also:** `useLoaderData` · `RouteLoaderFn` · `ExtractParams`

---

### `getActiveRouter / setActiveRouter` `function`

```ts
getActiveRouter(): RouterInstance | null · setActiveRouter(router: RouterInstance | null): void
```

The module-level FALLBACK a hook resolves against when no `<RouterProvider>` context is above it. Every router hook (`useRouter`, `useRoute`, `RouterLink`'s internal resolution, …) reads `useContext(RouterContext) ?? _activeRouter` — the context wins when present, and `setActiveRouter(router)` (called once by app setup code — `createApp`/`startClient` in `@pyreon/zero`, or by hand in a non-JSX-provider app) supplies the fallback for code that runs OUTSIDE any component tree (a route loader, a plain utility module). `getActiveRouter()` reads the SAME resolution a hook would, without throwing when nothing is installed — useful for "is a router active at all?" checks in framework-adjacent code. The fallback is CLIENT-ONLY: on a server one process serves every request, so `setActiveRouter` stores nothing there and the hooks resolve through `<RouterProvider>` context alone (a render with no provider above it gets the "no router installed" error, never another request's router).

**Example**

```tsx
// App setup (once):
setActiveRouter(router)

// Later, from a plain (non-component) module:
const router = getActiveRouter()
if (router) router.push('/dashboard')
```

**Common mistakes**

- Calling `setActiveRouter` more than once per app expecting multiple active routers to coexist — it is a single module-level fallback slot; the LAST call wins. Multiple simultaneous routers need `<RouterProvider>` context scoping, not this
- Relying on the fallback during SSR (`setActiveRouter` in server code, or a router hook in a render with no `<RouterProvider>` above it, such as a server-island fragment) — on a server it is never written or read, because a module slot there is shared by every request; pass the router through `<RouterProvider>`
- Reaching for `getActiveRouter()` inside an ordinary component instead of `useRouter()` — `useRouter()` throws a clear error with no router installed; `getActiveRouter()` silently returns `null`, which is right for library/framework code but usually wrong for app components (a silent `null` there reads as "nothing happened")

**See also:** `useRouter` · `RouterProvider` · `createRouter`

---

### `classifyHref / toRouterPath` `function`

```ts
classifyHref(to: string, config?: LinkConfig) => 'internal' | 'external' | 'hash' | 'protocol' · toRouterPath(to: string) => string
```

The classification `<RouterLink>` uses internally to decide client-side-navigate vs plain-anchor-behavior, exported for building CUSTOM link components without re-deriving the logic. `classifyHref` returns `'internal'` (client-side router navigation), `'external'` (full browser navigation — a different origin, OR a protocol-relative/authority-delimiter-prefixed value like `//host`, `\\host` — all resolve to a HOST per the URL parser and are treated as external for safety), `'hash'` (`#section` same-page anchor), or `'protocol'` (`mailto:`/`tel:`/`sms:`/other scheme — plain `<a>`). Pure and SSR-safe (falls back to treating an origin-undecidable absolute URL as external when there's no `location`). `toRouterPath` strips an absolute same-origin URL down to a router-relative path (`https://example.com/about?x#y` → `/about?x#y`); a relative value passes through unchanged.

**Example**

```tsx
classifyHref('/about')                    // 'internal'
classifyHref('https://other.com/x')       // 'external'
classifyHref('#section')                  // 'hash'
classifyHref('mailto:hi@example.com')     // 'protocol'
toRouterPath('https://example.com/about?tab=1')  // '/about?tab=1'
```

**Common mistakes**

- Building a custom link component that only checks `to.startsWith('http')` — misses protocol-relative (`//host`) and other-scheme (`mailto:`) values, which need different handling (external navigation / plain anchor) than a router push
- Assuming `classifyHref` decides based on a CLICK — it is a pure string classifier; the actual navigation choice (`preventDefault` + `router.push` vs letting the browser handle it) is the caller's job, exactly what `RouterLink` does with the result

**See also:** `RouterLink` · `LinkKind`

---

### `classifyRedirectTarget / safeRedirectLocation` `function`

```ts
classifyRedirectTarget(target: string, outcome?: string) => RedirectClass · safeRedirectLocation(target: string) => string
```

The open-redirect guard `redirect()` runs its target through. `classifyRedirectTarget` returns a `{ kind: 'internal' | 'external' | 'block', url }` verdict: a root-relative path or a genuine `http(s)://` URL passes as `'internal'`/`'external'`; anything that could trick the URL parser into resolving to an attacker-controlled host — a protocol-relative/authority-delimiter prefix (`//host`, `\\host`, `/\host`, `\/host`, all of which the parser reads as introducing a HOST exactly like `//host` does), or an explicit non-http(s) scheme (`javascript:`, `data:`, …) — is `'block'`ed to `/` (with a dev warning naming why; `outcome` replaces its closing sentence (the router redirects to `/`) when the caller does something else with a blocked target). `safeRedirectLocation` is the convenience wrapper: `'block'` collapses to `/`, everything else passes through as a plain string. Exported for anyone building their OWN redirect helper outside `redirect()`/loaders (a webhook handler validating a `returnTo` query param, for instance).

**Example**

```tsx
safeRedirectLocation('/dashboard')           // '/dashboard'
safeRedirectLocation('https://good.com/x')   // 'https://good.com/x' (external)
safeRedirectLocation('//evil.com')           // '/' — blocked, dev-warns why
safeRedirectLocation('javascript:alert(1)')  // '/' — blocked
```

**Common mistakes**

- Validating a redirect target with `target.startsWith('http')` or `!target.startsWith('//')` by hand instead of this — the authority-delimiter class (`\\host`, `/\host`, `\/host`) resolves to a host exactly like `//host` and is easy to miss when hand-rolling the check
- Using `classifyRedirectTarget` result's `.url` directly for a `'block'` verdict — it is undefined for that kind; use `safeRedirectLocation` (which always returns a safe string) unless you specifically need to branch on WHY something was blocked

**See also:** `redirect` · `isRedirectError` · `getRedirectInfo`

---

### `serializeLoaderData / stringifyLoaderDataForScript / stringifyLoaderData / hydrateLoaderData` `function`

```ts
serializeLoaderData(router: RouterInstance) => Record<string, unknown> · stringifyLoaderDataForScript(data: object) => string · stringifyLoaderData(loaderData: Record<string, unknown>) => string · hydrateLoaderData(router: RouterInstance, serialized: unknown) => boolean
```

The SSR ⇄ client loader-data transit pipeline `@pyreon/server`/`@pyreon/zero` build on. Server side: `serializeLoaderData(router)` collects the RENDERED chain's loader results (nothing while the initial navigation's guards are pending or after they cancelled it; never a record outside the chain) into a plain object keyed by route path (a layout and its index page can share a path — the SECOND record at the same path gets a `path#1` suffix so neither clobbers the other); `stringifyLoaderDataForScript(data)` then turns that into a JavaScript EXPRESSION ready for an inline `<script>window.X=…</script>` assignment, and `stringifyLoaderData(data)` into script-safe JSON TEXT (a JSON response body or a `<script type="application/json">` block). Both strip functions/symbols, throws a clear `[Pyreon] Loader returned circular reference at "<path>"` naming the offending key on a real cycle (a DAG with a SHARED reference, like two fields pointing at the same ORM instance, is NOT a cycle and serializes fine), and neutralizes the whole `<` character class plus U+2028/U+2029 so an adversarial loader value can never break out of the `<script>` boundary. The `ForScript` form additionally rewrites every `"__proto__"` KEY to the computed `["__proto__"]`, because a JS object literal treats a `"__proto__":` key as a PROTOTYPE SETTER: a user-keyed map holding that key would lose it on the client and every missing-key lookup would inherit the smuggled fields; without such a key its output is byte-identical to `stringifyLoaderData`. Client side: `hydrateLoaderData(router, serialized)` — called once, BEFORE `mount()`, right after `createRouter()` — populates the router's internal loader-data map from the deserialized blob so the initial render uses the server-fetched data instead of re-running loaders. It applies only an object literal (prototype exactly `Object.prototype`; a null-prototype object is refused, because a cross-origin frame's WindowProxy reports prototype `null` and throws on key reads) and returns whether it did, so a client entry runs the loaders on `false`. Pass the global as it is: on a page whose inline script was not written, markup with `id="__PYREON_LOADER_DATA__"` makes `window.__PYREON_LOADER_DATA__` that element (named access on Window), and `?? {}` does not catch an element.

**Example**

```tsx
// Server (SSR handler):
await preloadRoute(router, path, request)
const expr = stringifyLoaderDataForScript(serializeLoaderData(router))
const html = `...<script>window.__PYREON_LOADER_DATA__=${expr}</script>...`

// Client entry (before mount):
const router = createRouter({ routes })
hydrateLoaderData(router, window.__PYREON_LOADER_DATA__)
mount(h(App, null), document.getElementById('app')!)
```

**Common mistakes**

- Calling `JSON.stringify(serializeLoaderData(router))` directly instead of `stringifyLoaderData` — loses the circular-reference diagnostic (a bare `JSON.stringify` throws an opaque "Converting circular structure to JSON" naming no route) AND the `<script>`-context escaping (a loader value containing `</script>` or `<!--<script>` can corrupt the page)
- Interpolating `stringifyLoaderData` (JSON text) into an EXECUTABLE `window.X=…` assignment — the script is a JS object literal, where a `"__proto__":` key sets the prototype instead of creating the key. Use `stringifyLoaderDataForScript` for executable embeds; keep `stringifyLoaderData` for JSON responses and `type="application/json"` blocks
- Calling `hydrateLoaderData` AFTER `mount()` — it populates the loader-data map the FIRST render reads; called too late, the initial render re-fetches instead of using the server data
- Returning a Mongo/Prisma model with back-references intact from a loader — that IS a genuine cycle, and `stringifyLoaderData` throws naming the exact key; strip back-references or return a plain serialized shape

**See also:** `useLoaderData` · `prefetchLoaderData`

---

### `resolveRoute / buildPath / findRouteByName / parseQuery / parseQueryMulti / stringifyQuery` `function`

```ts
resolveRoute(rawPath, routes) => ResolvedRoute · buildPath(pattern, params) => string · findRouteByName(name, routes) => RouteRecord | null · parseQuery(qs) => Record<string, string> · parseQueryMulti(qs) => Record<string, string | string[]> · stringifyQuery(query) => string
```

Match utilities re-exported for SSR route pre-fetching and custom tooling that needs to match a path against a route TREE outside a live router instance (a build-time route inspector, a link-checker script, a test harness). `resolveRoute(rawPath, routes)` runs the SAME matcher `createRouter` uses internally (WHATWG-ordered: fragment split first, then query) and returns the full `ResolvedRoute` (matched chain, params, query, hash). `buildPath(pattern, params)` is the inverse — fills a route pattern's `:param`/`:param?`/`:splat*` placeholders from a params object (optional params omit their whole segment when absent; splat params are joined unencoded, since they legitimately contain `/`). `findRouteByName` does an O(n) recursive name search (prefer building a `Map` yourself for repeated lookups in a hot path — the router does this internally via `buildNameIndex`). `parseQuery`/`parseQueryMulti`/`stringifyQuery` are the query-string codec: `parseQuery` keeps the FIRST value for a repeated key (as `URLSearchParams.get()` does, so a guard reading `to.query` and a loader reading `request.url` agree), `parseQueryMulti` collects repeats into an array, both drop a small denylist of dangerous keys (`__proto__` etc.) to keep the result prototype-pollution-safe.

**Example**

```tsx
import { resolveRoute, buildPath, parseQueryMulti } from '@pyreon/router'

const resolved = resolveRoute('/user/42?tab=posts', routes)
resolved.params.id      // '42'

buildPath('/user/:id', { id: '42' })            // '/user/42'
parseQueryMulti('color=red&color=blue')          // { color: ['red', 'blue'] }
```

**Common mistakes**

- Calling `resolveRoute` per-navigation in app code instead of using the router's own `push`/`useRoute()` — this is the low-level matcher for OFFLINE/tooling use; a live app already has a resolved route via the router instance
- Using `parseQuery` when duplicate keys matter (`?tag=a&tag=b`) — it keeps only the FIRST value per key; use `parseQueryMulti` to get an array
- Calling `findRouteByName` in a hot path (per-render, per-navigation) — it is an O(n) recursive walk; the router itself uses a pre-built `Map` (`buildNameIndex`) for repeated lookups

**See also:** `createRouter` · `useRoute`

---

## Package-level notes

> **View Transitions — opt-in, and what push() awaits:** Off by default: a transition defers the DOM swap to the next frame and leaves the page un-hit-testable while it animates. Turn on with `createRouter({ viewTransition: true })` or per route with `meta.viewTransition: true` (`false` opts a route out). With it on, `await router.push()` resolves after `updateCallbackDone` (DOM commit), NOT after animation finishes. It does NOT wait for `.finished` (~200-300ms). `.ready` and `.finished` get empty `.catch()` handlers so `AbortError: Transition was skipped` rejections (from interrupted transitions) do not leak as unhandled promise rejections.

> **Hash mode uses pushState:** Hash mode uses `history.pushState` — NOT `window.location.hash` assignment — to avoid double-update from the hashchange event. Reading `location.hash` directly will not reflect router state; use `useRoute()` instead.

> **Imperative navigation in render body:** `router.push()` or `navigate()` called synchronously in the component function body causes an infinite render loop. Wrap in `onMount`, event handlers, `effect`, or any deferred execution context. The `pyreon/no-imperative-navigate-in-render` lint rule catches this.

> **Hook ordering with View Transitions:** `afterEach` hooks and scroll restoration fire AFTER the View Transition callback completes — not before. This means hooks see the NEW route state, which is the correct per-spec behavior but a subtle change from pre-VT versions.

> **For uses by, not key:** `<For>` in route lists uses `by` not `key`. `<For each={routes()} key={r => r.path}>` silently passes the key to VNode reconciliation instead of the list reconciler. Use `by={r => r.path}`.

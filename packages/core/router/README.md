# @pyreon/router

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Type-safe client-side router with nested routes, loaders, View Transitions, middleware, and SSR.

`@pyreon/router` provides `createRouter`, `<RouterProvider>`, `<RouterView>`, `<Link>`, and a suite of hooks (`useRoute`, `useRouter`, `useLoaderData`, `useTransition`, `useIsActive`, `useSearch`, `useMiddlewareData`, `useBlocker`). Path params are TypeScript-inferred from path strings (`'/user/:id'` → `{ id: string }`); named routes enable typed programmatic navigation. Supports hash, history, and SSR modes; per-route data loaders with TTL cache + in-flight dedup + SWR; navigation guards + middleware; View Transitions integration; `notFound()` / `redirect()` thrown from loaders with discriminated-union helpers; validated typed search params; `lazy(loader)` for code-split route components.

## Install

```bash
bun add @pyreon/router @pyreon/core @pyreon/reactivity
```

## Quick start

```tsx
import {
  createRouter, RouterProvider, RouterView, Link,
  useRoute, useRouter, useLoaderData, useSearch, useTransition,
  defineSearch, notFound, NotFoundBoundary, redirect, lazy,
} from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

const router = createRouter<'home' | 'user'>({
  routes: [
    { path: '/', component: Home, name: 'home' },
    { path: '/user/:id', component: User, name: 'user',
      search: defineSearch((raw) => ({ page: Number(raw.page) || 1 })), // or a schema
      loader: ({ params }) => fetchUser(params.id) },
    { path: '/admin', component: AdminLayout,
      children: [{ path: 'users', component: AdminUsers }] },
    { path: '/account', beforeEnter: () => isSignedIn() || '/login', // no component: a group
      children: [{ path: 'orders', component: Orders }] },
    { path: '/old-path', redirect: '/new-path' },
    { path: '/dashboard', component: lazy(() => import('./Dashboard')) },
    { path: '(.*)', component: NotFoundPage },
  ],
})

function App() {
  return (
    <RouterProvider router={router}>
      <nav>
        <Link to="/" prefetch="intent">Home</Link>
        <Link to="/user/42">Profile</Link>
      </nav>
      <NotFoundBoundary fallback={<p>404</p>}>
        <RouterView />
      </NotFoundBoundary>
    </RouterProvider>
  )
}

function User() {
  const route = useRoute<'/user/:id'>()
  const data = useLoaderData<{ name: string }>()
  const search = useSearch<{ page: number }>()
  return <h1>{data().name} (id={route().params.id}, page={search().page})</h1>
}

mount(<App />, document.getElementById('app')!)
```

## Modes

```ts
createRouter({ routes, mode: 'hash' })    // default; for static hosting; pushState w/ #
createRouter({ routes, mode: 'history' }) // uses pushState (set `base` for sub-path deploys)
createRouter({ routes, url: '/some/path' }) // SSR — pin to a URL for one render
createRouter({ routes, mode: 'memory' })  // location inside the router; the page URL is never touched
```

Hash mode uses `history.pushState` under the hood (not `window.location.hash`) to avoid the double-update jank.

### Memory mode

`mode: 'memory'` keeps the location in an entry stack inside the router, for a
router embedded in a page that already has one (a live demo, a widget), for
tests, and for hosts with no `window`:

```ts
const demo = createRouter({
  routes,
  mode: 'memory',
  initialEntries: ['/', '/users/1'], // default [url ?? '/']
  initialIndex: 1,                   // default: the last entry
})
await demo.push('/users/2') // 'committed' — the page URL and history.length do not change
demo.back()                 // guards, blockers, loaders and afterEach run, as on a real Back
```

- `push` / `replace` / `back` / `forward` / `go` run the full navigation
  pipeline against the stack. A traversal that a guard or blocker cancels
  leaves the position where it was; a step past either end, or `go(0)`, does
  nothing.
- Nothing is read from or written to `window.history` / `location`, no window
  listener is attached, and the router never takes over the page router's
  cancelled-Back restores — two routers (one memory, one browser) share a page
  without disturbing each other. It also works with no `window` at all.
- `<Link>` renders the plain route path as its `href` (`/users/2`), so
  the link stays an accessible anchor; a click navigates the memory router.
  There is no real URL, so "open in new tab" opens that path on the host
  origin.
- Left to the page: `document.title` (`meta.title` is not written), View
  Transitions (not used), and scroll (only with an explicit `scrollBehavior`).
  An external `redirect('https://…')` resolves `'cancelled'` with a dev
  warning instead of navigating the page.
- Native (iOS/Android) routers are in-memory stacks already; `initialEntries`
  / `initialIndex` are ignored there with a compiler warning.

### Navigation results + browser Back/Forward

`router.push()` / `replace()` resolve with a `NavigationResult`:

```ts
const result = await router.push('/checkout')
// 'committed'  — the route (or a redirect it chained into) is now current
// 'cancelled'  — a blocker / guard / middleware refused it
// 'superseded' — a newer navigation started meanwhile and won
```

Browser **Back/Forward (popstate/hashchange) runs the full navigation
pipeline** — loaders re-run (so `useLoaderData()` is populated after Back),
guards + blockers apply, `afterEach` fires (the route announcer announces),
and `meta.title` updates. A traversal cancelled by a guard/blocker restores
the URL and history position (`history.go` when the entry carries the
router's position stamp, `replaceState` otherwise).

Scroll on Back/Forward: with no `scrollBehavior` configured, the browser's
NATIVE scroll restoration owns it (untouched). Configuring `scrollBehavior`
switches `history.scrollRestoration` to `'manual'` and the router's
ScrollManager takes over for traversals too.

## Typed params + named navigation

```tsx
// Params inferred from the path string
const route = useRoute<'/user/:id'>()
route().params.id // string

// Typed names — compile-time-checked
const router = createRouter<'home' | 'user' | 'admin'>({ routes })
router.push({ name: 'user', params: { id: '42' } })
router.push({ name: 'typo' }) // ❌ TypeScript error
```

## Link

```tsx
<Link to="/user/42">Profile</Link>
<Link to="/about" prefetch="none">About</Link>
<Link to="/feed" prefetch="viewport">Feed</Link>
<Link to="/dashboard" activeClass="is-active">Dashboard</Link>
```

**Prefetch strategies** (default: `"intent"`):

- `"intent"` — on hover, focus (keyboard) and touch start
- `"viewport"` — also when the link scrolls near the viewport (`IntersectionObserver`, scheduled via `requestIdleCallback`)
- `"none"` — never

A prefetch loads the route's code (lazy components, a lazy `search`). It never runs a guard, and it never runs a loader on its own authority: only a record with `prefetchLoader: true` has its `loader` warmed. Set it only when the loader is safe to run for a visitor who may never open the page or whom its guards refuse (idempotent, no side effects, access checked at the data source). Server loaders are never prefetched.

`activeClass` applies when the current page is the link's page or one below it, compared by whole path segments: a link to `/users` is active on `/users/1`, not on `/users-admin`. A link to `/` is active only on `/`. `exact` limits it to the page itself. The classes are **merged** with your `class` via `cx` (not overridden). `aria-current="page"` is set when the current page is exactly the link's page.

A `to` with a script scheme (`javascript:`, `data:`, `vbscript:`) renders an `<a>` without an `href` and never navigates; `external` does not change that.

**Your own link component:** `useLink(props)` returns everything `<Link>` puts on its `<a>`.

```tsx
const CardLink = (props: LinkProps) => {
  const link = useLink(props)

  return (
    <a ref={link.ref} href={link.href()} class={link.classes()} onClick={link.navigate} onMouseEnter={link.prefetch}>
      <Card active={link.isActive()}>{props.children}</Card>
    </a>
  )
}
```

`Link` resolves its router the same way the hooks do — the nearest `<RouterProvider>` context, falling back to the active router (`setActiveRouter`). Without ANY router it degrades to a **plain anchor** (plain-path `href`, no click interception → full-load navigation) and warns once per `to` in dev.

**Dev-only full-reload warning:** a plain internal `<a href="/x">` in a router app warns on click (`use <Link to="/x">…`) — `Link` clicks never warn (it `preventDefault()`s the internal clicks it handles). Deliberate full-load links opt out via `target`, `download`, or `data-allow-reload`; the listener is removed by `router.destroy()`.

## Data loaders

```ts
{
  path: '/user/:id',
  component: User,
  loader: async ({ params }) => {
    const r = await fetch(`/api/users/${params.id}`)
    if (!r.ok) notFound()
    return r.json()
  },
  loaderKey: ({ params }) => `user-${params.id}`,
  gcTime: 5 * 60_000,            // default; cache expiry
  staleWhileRevalidate: true,    // serve cached, refetch in background
}
```

Loaders run before the route renders, on the first page of an app too: it shows its `pendingComponent` until then. A loader that fails shows the `errorComponent`; one that returns nothing has loaded. `router.revalidate()` runs the loaders of the page again: a failure keeps the data on screen, and the call rejects. Each loader function keeps its own data, also when two of them have the same key (a layout and its index page); routes that use one loader function with one `loaderKey` share it. In-flight calls for the same loader and key dedupe; cached results are served until `gcTime` expires. Without a `loaderKey`, the key is path + params + the whole query. With `createRouter({ loaderKeys: queryReadKeys() })` (zero passes it) it is path + params + the raw values of the query parameters the loader read (`ctx.query` records them), so a layout loader that never reads the query is not re-run by it and `utm_*` refetches nothing. A query-only navigation keeps the page mounted and delivers the new data through `useLoaderData()`. `router.invalidateLoader(key?)` clears entries. `<Link prefetch>` (hover/viewport) on a route with `prefetchLoader: true` routes through the SAME cache + in-flight dedup, so a prefetch and the click that follows share ONE loader run.

Read loader data in the component. `useLoaderData()` returns an accessor: read `data()` in JSX, an `effect` or a `computed`. The page stays mounted when the data changes under the same loader key (a `revalidate()`, an SWR refresh, a server loader re-run on a query-only navigation), and the accessor follows it; a value read once in the body does not.

```ts
const data = useLoaderData<{ name: string }>()
// <h1>{data().name}</h1>
```

`LoaderContext.path` is the routed path of the page the loader runs for (no base, no query; the `to.path` guards see). In the browser the previous page is still on screen while a loader runs, so take anything that depends on the target URL, such as the locale prefix, from it. A loader that reads it is cached per path.

A loader runs again when its cache key changes, also when it never reads the part that changed: the checked `search` of a route that declares one, else the whole query (with `queryReadKeys()` only the parameters it reads). A `loaderKey` decides alone.

`LoaderContext.request?: Request` is populated on SSR (via `prefetchLoaderData(router, path, request)`) and for serverLoaders run by the data endpoint; `undefined` for isomorphic loaders running in the browser.

**Reading `request` makes the page per-visitor.** `ctx.request` is an accessor: reading it (destructuring `{ request }` and spreading the context included) counts as reading `currentRequest()`. During a page render that marks the request per-visitor, so the response grants no shared-cache permission and ISR neither stores nor serves the page, whatever its cache key: the loader's data can depend on what this visitor sent (even `request.url` counts). The mark goes to the request the loader ran for, even when shared code reads the context later (a batcher, a worker), and to the request reading it. Assigning `ctx.request` replaces it; reading it back still marks. A loader that never reads it keeps the page cacheable. To keep a page cached, read `path` / `params` / `query` for the URL and decide visitor-dependent redirects in route middleware (in `@pyreon/zero` it runs in front of the ISR cache, for every request).

### Server loaders + single-fetch

- **`serverLoader`** on a `RouteRecord` is a server-only data loader — present as a real function ONLY in the SSR module graph (zero's `.server.ts` sibling convention); it never ships to the client. A record must not have both `loader` and `serverLoader`.
- **`hasServerLoader`** is the serializable marker client builds carry instead — it triggers ONE fetch to the data endpoint for the whole matched chain on client navigations (single-fetch). The endpoint answers JSON: `{ data }`, `{ redirect: { to, status } }` (a client navigation; an absolute URL on another origin loads as a document), `{ notFound: true }`, or `{ document: true }` (zero: a gate refused the request, 401/403). A `{ document: true }` envelope, a non-JSON answer or a fetch that followed a redirect is never parsed as data: a history-mode router loads the page as a document, so the visitor sees what a full page load shows.
- **`hasServerMiddleware`** marks a record whose middleware runs on a server (zero sets it for a route file with `middleware`). A client navigation then makes the same ONE request before it shows the page, also when the chain has no server loader.
- **`runServerLoaders(router, path, request?)`** runs only the matched chain's serverLoaders, keyed by matched-chain index; returns `{ kind: 'data', data }`, `{ kind: 'redirect', to, status }` or `{ kind: 'notFound' }`. Server-side use — it's what the data endpoint's worker calls.

### Preloading for SSR

- **`preloadRoute(router, path, request?)`** prepares a server render: the initial route's guards, the matched lazy components, then the matched loaders. Every SSR/SSG host calls it before rendering. `path` must be the URL the router was created at (or has navigated to), query included: any other one throws before anything loads, because its guards would not run.
- **`router.preloadComponents(path)`** loads the matched lazy components only (never loaders) and resolves `false` when the initial guards refuse the route. Zero's hydrating client calls it before `hydrateRoot`, and `<Link>` calls it to warm a chunk.

`preloadRoute` and `runServerLoaders` are free functions rather than router methods so client bundles, which never call them, do not carry them.
- **`dataEndpoint`** (createRouter option, default `` `${base}/_pyreon/data` ``) is the URL the client router fetches server-loader data from; zero's `createServer` auto-mounts it.

### Compiling loaders out

Define `globalThis.__PYREON_ROUTER_LOADERS__` as `false` at build time to drop the loader engine and loader rendering from the bundle (about 3.2 KB gz) in an app with no loaders. Undefined means on. `@pyreon/zero` sets it for you in production builds, based on its route scan.

## Guards + middleware

```ts
const routes: RouteRecord[] = [
  {
    path: '/admin',
    component: AdminLayout,
    beforeEnter: () => isAdmin() || '/login',
    children: [{ path: 'users', component: AdminUsers }],
  },
  // Middleware is PER-ROUTE. It receives ONE ctx argument: { to, from, data }.
  // Order: beforeLeave, the global guards (`beforeEach`), then each matched
  // record, root → leaf: its middleware, then its beforeEnter. The first step
  // that refuses ends the navigation.
  {
    path: '/archive/:year',
    component: YearLayout, // reads the year with useLoaderData()
    middleware: ({ to }) => {
      if (Number(to.params.year) < 2019) return '/archive' // string = redirect, false = cancel
    },
    loader: ({ params, signal }) => fetchYear(params.year, signal),
    children: [{ path: 'photos', component: Photos }],
  },
]
```

Middleware and guards decide; what the page shows comes from a loader. For the first page of a server-rendered app they run twice, on the server and in the browser before the page becomes interactive: write them so that a second run changes nothing. On the server they do not see the request, so a check of the session belongs in a loader or in zero's `middleware` export: [who is signed in](https://pyreon.dev/docs/router#who-is-signed-in). `ctx.data` hands values from one middleware to the next, and `useMiddlewareData()` reads it in a component. The router never sends it to the browser: after the first page it holds what the browser's own run wrote.

## notFound() / redirect()

```ts
import { notFound, redirect } from '@pyreon/router'

// In a loader
loader: async ({ params }) => {
  const user = await fetchUser(params.id)
  if (!user) notFound()                     // → the nearest notFoundComponent of the page's own layouts, HTTP 404 on SSR
  if (!user.isVerified) redirect('/verify') // → router.replace, or HTTP 302/307 on SSR
  return user
}
```

`notFound()` and `redirect()` throw discriminated-union errors. Throw them in a loader, a guard or route middleware, and `redirect()` in a route's own `redirect` function, too. The router catches them; `@pyreon/server`'s SSR handler returns real HTTP `404` / `302` / `307` responses (no layout HTML leaks server-side). An `<ErrorBoundary>` lets both pass. In your own `try`/`catch`, check with `isNotFoundError(err)` / `isRedirectError(err)` and throw the error on; `getRedirectInfo(err)` gives the target and the status.

For a `notFound()` that a component throws while it renders, put `<NotFoundBoundary fallback={<NotFoundPage />}>...</NotFoundBoundary>` at your layout root.

A guard or route middleware that throws `notFound()` renders the app's not-found page inside the layouts above the record that denied (#5114). A denied navigation is one run: no guard or middleware runs twice, the denier never again. The page keeps the layouts of the records that let it through, and nothing else of the route: when an earlier step of the denying record ran, a step of an approved record that is not one of the page's layouts, or another global guard before one that denies, the answer is the bare 404, because what that step loaded could be in the page. So load protected data in the route's loader and refuse in its first step (its `middleware` runs before its `beforeEnter`); an approved layout with steps of its own, between the page and the refusing route, needs its own `notFoundComponent`. What the global guards, the page's layouts' steps and the denying step itself wrote stays: decide before you write protected data. When a global guard denied, the ones after it run once with the page as `to`; of those, a redirect is followed (one to the URL being asked for gives the bare denial), and a cancel or a second `notFound()` leaves the bare denial. A thrown error is the navigation's error, as on any route (the server answers 500). This takes a value: `guardNotFoundPages()` on a server, `lazyGuardNotFoundPages()` in a browser, which loads the page selection on the first denial in the browser:

```ts
// server
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
const router = createRouter({ routes, url, mode: 'history', guardNotFound: guardNotFoundPages() })

// browser
const router = createRouter({
  routes,
  mode: 'history',
  guardNotFound: lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found')),
})
```

`@pyreon/server` (`createHandler`, `startClient`) and zero pass them for you. A denied navigation is one run: no guard or middleware runs twice, and it gets the page only if nothing else of the route had run (see above). A hand-built SPA or SSR setup passes them itself. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page. An app that does not pass them does not bundle the page selection, and a browser bundle carries only the small lazy wrapper. The server HTML and the client JS must come from the same router version: HTML from this version hydrated by an older router's client renders blank.

### Redirect-target security

`redirect(url)` trusts `url`: a same-origin path is an SPA navigation, an explicit `https://…` URL is a real cross-origin navigation on both server and client. If `url` ever comes from untrusted input (a `?next=` query param, anything a user can influence), validate it first — otherwise `redirect()` is an open redirect. `classifyRedirectTarget(target)` is the classifier the router and the SSR handler both use internally, exported so app code can reuse the same judgment: it returns `{ kind: 'internal' | 'external' | 'block', url }`, blocking protocol-relative targets (`//evil.com`, and the `\\`/`/\`/`\/` variants the URL parser treats identically) and non-`http(s)` schemes (`javascript:`, `data:`, …). `safeRedirectLocation(target)` turns a target into a valid `Location` header (block verdicts collapse to `/`). It lets `https://…` through, because your own code may redirect there, so for an untrusted value check for `'internal'`:

```ts
import { classifyRedirectTarget } from '@pyreon/router'

// `next` is attacker-controlled (a query param): only a path of this site, never `https://…`.
// Read it from `query`, not `request.url`: reading the request makes the page per-visitor.
loader: async ({ query }) => {
  const next = classifyRedirectTarget(query.next ?? '/')
  redirect(next.kind === 'internal' ? next.url : '/')
}
```

Under a `base`, do this in an action or a server loader. `next` is then often the whole path (`/app/dashboard`), which the server takes as it is; a loader that runs in the browser puts the base in front once more.

## Tab stacks

A tab-bar app gives every tab its own back stack with `routerTabs()` and binds `<Tabs router>` from `@pyreon/primitives`, with a `<RouterView />` in each `<Tab>`:

```ts
import { createRouter, routerTabs } from '@pyreon/router'

const router = createRouter({
  routes,
  tabs: routerTabs([
    { name: 'feed', root: '/feed' },
    { name: 'me', root: '/me' },
  ]),
})
router.selectTab('me') // keeps every stack; re-selecting the active tab pops it to its root
```

`push` acts on the active tab; a path under another tab's root selects that tab. On the web every history entry records its tab and stack, so Back/Forward restore both. `tabs` takes the `routerTabs()` value rather than a plain array so the tab engine is bundled only by apps that use tabs (a plain array throws).

## Pending components

```ts
const dashboard: RouteRecord = {
  path: '/dashboard',
  component: Dashboard,
  loader: fetchDashboard,
  pendingComponent: DashboardSkeleton,
  pendingMs: 200, // delay before showing skeleton (avoid flash)
  pendingMinMs: 500, // minimum display time (avoid flicker)
}
```

Hidden → pending → ready state machine, signal-driven.

## Search

A route's `search` reads the address once, before middleware, guards, the loader and the component. `defineSearch` makes it of any synchronous [Standard Schema](https://standardschema.dev) (Pyreon's `s`, Zod, Valibot, ArkType) or of a function:

```tsx
import { defineSearch, type LoaderContext, useLoaderData, useSearch } from '@pyreon/router'
import { s } from '@pyreon/validate'

const search = defineSearch(
  s.object({
    q: s.string().default(''),
    page: s.coerce.number().int().min(1).default(1),
  }),
)

const routes = [
  {
    path: '/orders',
    component: Orders,
    search,
    loader: (ctx: LoaderContext<typeof search>) => listOrders(ctx.search),
  },
  { path: '/plain', component: Plain, search: defineSearch((raw) => ({ page: Number(raw.page) || 1 })) },
]

function Orders() {
  const current = useSearch<typeof search>()
  return <p>Page {current().page}</p> // number
}
```

- **The value brings the code that reads an address**, so an app without a `search` does not bundle it. A schema without `defineSearch` is a type error, and its route is never served. In zero a route file exports it: `export const search = defineSearch(…)`.
- **A value it refuses counts as absent.** The key is left out and the search is read once more: `?page=abc&q=x` is page 1 with `q` kept. A refusal that names no key (a rule over several, a `transform` that throws) leaves out all of them; a strict schema loses only the keys it does not know. When the search is refused even then, a required key is missing and the address is answered like a path without a route: by the nearest catch-all route (`/files/:rest*`, then `*`; not by a `/:slug` beside it), else by the nearest `notFoundComponent` with status 404. No loader and no component of the route runs. In development the console names the route, the key and the fix.
- **The loader gets `search`, not `query`,** and its data is keyed on the checked search: `?utm_source=…` never refetches. Routes without a `search` keep `query`.
- **Nested routes** each read their own keys. A loader gets the search of its own record, `useSearch()` gives all of them, the page over its layout.
- **The page stays mounted** while only its search changes; new loader data arrives through `useLoaderData()`. Give the route a `loaderKey` to mount it again.
- `useSearch()` only reads. To write one key use a URL cell, [`useUrlState(search)`](https://pyreon.dev/docs/url-state) of `@pyreon/url-state`; to go to another search use a `<Link>` or `router.push`.
- `lazySearch(() => import('./orders').then((m) => m.search))` takes the `search` from the chunk of a lazy page. zero writes it for you.
- `resolveRoute(path, routes)` answers which records serve a PATH, whatever its query says; only the router turns a refused search into the not-found page.

## View Transitions

Opt-in: `createRouter({ routes, viewTransition: true })` wraps route changes in `document.startViewTransition()` where supported; per route, `meta: { viewTransition: true | false }` overrides the router's setting (meta merges down the matched chain). Off by default because a transition defers the DOM swap to the next frame (~16 ms after the click instead of under 1 ms) and leaves the page un-hit-testable while the cross-fade runs (250 ms by default). Skipped under `prefers-reduced-motion: reduce`, in `mode: 'memory'`, and for a navigation that moves only the query or hash (state bookkeeping, often per keystroke) unless that navigation passes `{ viewTransition: true }` itself.

**With transitions on, `await router.push()` / `.replace()` resolves on `updateCallbackDone`** — the DOM commit, NOT the full animation:

| Promise | Resolves when | Router awaits? |
|---|---|---|
| `updateCallbackDone` | Callback done; DOM swapped; new state live | ✅ yes |
| `ready` | Snapshot captured, pseudo-elements ready | no — `.catch()` only |
| `finished` | Full animation completed (200-300ms) | no — `.catch()` only |

Blocking every navigation on a 200-300ms animation is unacceptable; `.ready` and `.finished` get `.catch()` handlers so their `AbortError` (when a newer navigation interrupts) doesn't leak as unhandled.

`afterEach` hooks + scroll restoration fire AFTER the VT callback completes — they observe the new route state.

## Component-level hooks

```ts
onBeforeRouteLeave((to, from) => confirm('Leave?') || false) // this route is left; in a layout not for a page inside it that keeps the layout
onBeforeRouteUpdate((to, from) => { /* same-route params changed */ })

// Browser navigation guard for unsaved changes
useBlocker(() => isDirty)
```

## SSR helpers

```ts
import {
  createRouter, preloadRoute, hydrateLoaderData,
  serializeLoaderData, stringifyLoaderDataForScript,
} from '@pyreon/router'

// Server: one router per request, created at the URL it renders (query included).
// preloadRoute runs that URL's guards, loads its lazy components, then runs its loaders.
const path = url.pathname + url.search
const router = createRouter({ routes, url: path })
await preloadRoute(router, path, request)
const blob = serializeLoaderData(router)
const expr = stringifyLoaderDataForScript(blob)   // for <script>window.__PYREON_LOADER_DATA__=${expr}</script>

// Client: hydrate
hydrateLoaderData(router, window.__PYREON_LOADER_DATA__)
```

`stringifyLoaderData` is the safe serializer: drops `function` / `symbol` values, throws `[Pyreon] Loader returned circular reference at "<path>"` on cycles, and escapes the `<` class plus U+2028/U+2029 so the text is safe inside a `<script>`. It returns JSON text — use it for a JSON response or a `<script type="application/json">` block. For an executable `window.X=…` assignment use `stringifyLoaderDataForScript`: a JavaScript object literal treats a `"__proto__":` key as a prototype setter, so it emits that key in the computed form `["__proto__"]` (output is otherwise byte-identical).

## Match utilities

```ts
import {
  resolveRoute, buildPath, findRouteByName,
  parseQuery, parseQueryMulti, stringifyQuery,
} from '@pyreon/router'

const resolved = resolveRoute('/user/42?tab=settings', routes)
const url = buildPath('/user/:id', { id: '42' })       // '/user/42'
const url2 = buildPath('/blog/:rest*', { rest: 'a/b' }) // '/blog/a/b' — catch-all
```

## Type helpers ("derive, don't annotate twice")

`LoaderData<L>` derives a loader's RESOLVED data type from the loader function itself (type-only, zero runtime bytes):

```ts
import { useLoaderData, type LoaderData } from '@pyreon/router'

export const loader = async () => ({ posts: await fetchPosts() })

function PostsPage() {
  const data = useLoaderData<LoaderData<typeof loader>>()
  // data(): { posts: Post[] } — follows the loader; no second annotation, no drift
}
```

`ExtractParams<Path>` (params from a path pattern, incl. `:id?` optional and `:slug*` splat) and the `RegisteredRoutes` typed-routes augmentation are the pre-existing members of the same family.

## Documentation

Full docs: [pyreon.dev/docs/router](https://pyreon.dev/docs/router) (or `docs/src/content/docs/router.md` in this repo).

## License

MIT

### Native compiler plugin

The native CLI discovers the package's tooling entry from `pyreon.native.plugin`. Direct compiler callers install it explicitly:

```ts
import { createCompiler } from '@pyreon/native-compiler'
import routerPlugin from '@pyreon/router/native-plugin'

const compiler = createCompiler({ plugins: [routerPlugin] })
```

The compiler peer is optional. The runtime entry does not load compiler tooling.

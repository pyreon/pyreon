---
title: '@pyreon/router'
description: Type-safe client-side router with nested routes, navigation guards, data loaders, and scroll restoration.
---

<ProductPitch id="router" />

<LiveDemo id="router" />

`@pyreon/router` is Pyreon's type-safe client-side router. It supports nested routes, TypeScript param inference from path strings, navigation guards, data loaders, lazy loading with retries, scroll restoration, and hash, history and in-memory mode.

<PackageBadge name="@pyreon/router" href="/docs/router" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/router
```

```bash [bun]
bun add @pyreon/router
```

```bash [pnpm]
pnpm add @pyreon/router
```

```bash [yarn]
yarn add @pyreon/router
```

:::

## Quick Start

```tsx
import { createRouter, RouterProvider, RouterView, Link } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

const router = createRouter({
  routes: [
    { path: '/', component: Home },
    { path: '/about', component: About },
    { path: '/user/:id', component: UserPage, name: 'user' },
    { path: '(.*)', component: NotFound },
  ],
})

function App() {
  return (
    <RouterProvider router={router}>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/about">About</Link>
      </nav>
      <RouterView />
    </RouterProvider>
  )
}

mount(<App />, document.getElementById('app')!)
```

<Example file="./examples/router/router-signal-backed-path-matching" title="Router — signal-backed path matching" />

## createRouter

Create a router instance. Accepts a `RouterOptions` object or a shorthand array of `RouteRecord[]`.

```ts
const router = createRouter({
  routes: [
    { path: '/', component: Home },
    { path: '/about', component: About },
  ],
  mode: 'history', // "hash" (default), "history" or "memory"
  scrollBehavior: 'restore', // "top" | "restore" | "none" | ScrollBehaviorFn
})

// Shorthand -- just pass the routes array:
const router = createRouter([
  { path: '/', component: Home },
  { path: '/about', component: About },
])
```

### RouterOptions

```ts
interface RouterOptions {
  routes: RouteRecord[]
  mode?: 'hash' | 'history' | 'memory'
  initialEntries?: string[]
  initialIndex?: number
  base?: string
  dataEndpoint?: string
  scrollBehavior?: ScrollBehaviorFn | 'top' | 'restore' | 'none'
  trailingSlash?: 'strip' | 'add' | 'ignore'
  url?: string
  onError?: (err: unknown, route: ResolvedRoute) => undefined | false
  maxCacheSize?: number
  links?: LinkConfig
  tabs?: RouterTabs // routerTabs([{ name, root }, …])
}
```

| Option           | Type                                               | Default   | Description                                                                                                                                        |
| ---------------- | -------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes`         | `RouteRecord[]`                                    | required  | Route definitions                                                                                                                                  |
| `mode`           | `"hash" \| "history" \| "memory"`                  | `"hash"`  | Where the location lives. See [Memory mode](#memory-mode).                                                                                        |
| `initialEntries` | `string[]`                                         | `[url ?? "/"]` | Memory mode only: the entry stack the router starts with, oldest first.                                                                     |
| `initialIndex`   | `number`                                           | last entry | Memory mode only: the entry to start at (clamped into range, with a dev warning).                                                          |
| `base`           | `string`                                           | `""`      | Base path for sub-path deployments (e.g. `"/app"`). Must start with `/`. Only applies in history mode.                                             |
| `dataEndpoint`   | `string`                                           | `` `${base}/_pyreon/data` `` | URL the client router fetches server-loader data from (one single-fetch request per navigation). Zero's `createServer` auto-mounts it.  |
| `serverData`     | `ServerData`                                       | —                            | The client for `hasServerLoader` routes: `serverData()` from `@pyreon/router`. A separate value, so an app without server loaders does not bundle it; a route record may carry its own (zero's generated routes do). A `hasServerLoader` navigation without one fails naming it. |
| `scrollBehavior` | `ScrollBehaviorFn \| "top" \| "restore" \| "none"` | `"top"`   | Scroll behavior on navigation                                                                                                                      |
| `trailingSlash`  | `"strip" \| "add" \| "ignore"`                     | `"strip"` | Trailing slash handling: `"strip"` removes trailing slashes before matching, `"add"` ensures paths end with `/`, `"ignore"` does no normalization. |
| `url`            | `string`                                           | -         | Initial URL for SSR (when `window.location` is unavailable)                                                                                        |
| `onError`        | `(err, route) => undefined \| false`               | -         | Called when a loader, the code of a `lazy()` page or a navigation fails. Return `false` to cancel the navigation when a loader or the code failed. |
| `maxCacheSize`   | `number`                                           | `100`     | Max number of resolved lazy components to cache (LRU eviction)                                                                                     |
| `links`          | `LinkConfig`                                       | -         | `<Link>` external-link behaviour — `sameOriginAbsolute` (`'internal'` \| `'external'`), `externalNewTab`, `externalRel`. See [External links](#external-links). |
| `tabs`           | `RouterTabs` (from `routerTabs([{ name, root }])`) | -         | One back stack per tab for a tab-bar app. See [Tab stacks](#tab-stacks). |

**Hash mode vs history mode:**

```ts
// Hash mode (default): URLs like /#/about
const router = createRouter({ routes, mode: 'hash' })

// History mode: clean URLs like /about (requires server-side fallback)
const router = createRouter({ routes, mode: 'history' })
```

Hash mode uses `window.location.hash` and listens to `hashchange` events. History mode uses `pushState`/`replaceState` and listens to `popstate` events. History mode requires your server to serve the app for all routes (SPA fallback).

**Browser Back/Forward runs the full navigation pipeline.** A `popstate`/`hashchange` traversal goes through the same flow as `router.push()`: blockers, middleware, guards, and loaders all run (so `useLoaderData()` is populated after pressing Back), `afterEach` fires (the route announcer announces the change), and `meta.title` updates. If a guard or blocker cancels the traversal, or a step throws (route middleware, a blocker), the router restores the URL and history position — `history.go()` when the target entry carries the router's position stamp (`history.state.__pyreonIdx`), `replaceState` otherwise. A step that throws is also reported through `onError`. Traversal-driven route updates are asynchronous (they await the pipeline).

### Memory mode

`mode: 'memory'` keeps the location in an entry stack inside the router instead of the page URL. Use it for a router embedded in a page that already has one (a live demo, a widget, an in-page preview), for tests, and for hosts with no `window`:

```ts
const demo = createRouter({
  routes,
  mode: 'memory',
  initialEntries: ['/', '/users/1'], // default: [url ?? '/']
  initialIndex: 1, // default: the last entry
})

await demo.push('/users/2') // 'committed' — location.href and history.length are unchanged
demo.back() // blockers, middleware, guards, loaders and afterEach run, as on a real Back
```

- `push`, `replace`, `back`, `forward` and `go` run the full navigation pipeline against the stack. A guard or blocker that cancels a traversal leaves the position where it was. A step past either end, or `go(0)`, does nothing.
- Nothing is read from or written to `window.history` or `location`, no window listener is attached, and a memory router never takes over the page router's restore of a cancelled Back. A memory router and a hash- or history-mode router on the same page do not disturb each other.
- It works with no `window` at all (a server render, a test runner). `url` seeds the single starting entry when there are no `initialEntries`, as it does for the other modes on the server.
- `<Link>` renders the plain route path as its `href` (`href="/users/2"`), so the link stays an accessible anchor and a click navigates the memory router. There is no real URL behind it: "open in new tab" opens that path on the host page's origin.
- What belongs to the page is left to the page: `meta.title` is not written to `document.title`, View Transitions are not used (they snapshot the whole document), and the window is scrolled only when you set `scrollBehavior`. An external `redirect('https://…')` resolves `'cancelled'` with a dev warning instead of navigating the page away.
- With `tabs`, each entry remembers its tab and that tab's stack, so `back()` restores both.
- A URL cell of `@pyreon/url-state` below a memory router reads and writes that router's own query.
- iOS and Android routers are in-memory stacks already, so `mode: 'memory'` needs nothing there; `initialEntries` / `initialIndex` are ignored on native with a named compiler warning (the native router opens on its root route).

**Base path (sub-directory deployment):**

When deploying to a sub-path like `https://example.com/app/`, set the `base` option. The router strips the base before matching and prepends it when building URLs.

```ts
const router = createRouter({
  routes,
  mode: 'history',
  base: '/app',
})

// router.push("/about") navigates to /app/about
// URL /app/user/42 matches route /user/:id with params.id = "42"
```

Write every path of the app without the base, in `redirect()` too: `redirect('/login')` leads to `/app/login`, in the browser, in a server's `Location` header and in the redirects a static build records.

**Trailing slash normalization:**

```ts
// Strip trailing slashes (default) — /about/ becomes /about
createRouter({ routes, trailingSlash: 'strip' })

// Always add trailing slash — /about becomes /about/
createRouter({ routes, trailingSlash: 'add' })

// No normalization — match paths exactly as-is
createRouter({ routes, trailingSlash: 'ignore' })
```

**Error handling:**

```ts
const router = createRouter({
  routes,
  onError: (err, route) => {
    console.error(`Loader failed for ${route.path}:`, err)
    // Return false to cancel the navigation
    // Return undefined to go on: the route shows its errorComponent, or the page with undefined data
    return false
  },
})
```

### Tab stacks

A tab-bar app wants every tab to keep its own stack of screens: push a post in the Feed tab, switch to Me, come back, and Feed is still on the post. Configure the tabs on the router with `routerTabs()` and bind a `<Tabs>` from `@pyreon/primitives` to it:

```tsx
import { Tab, Tabs } from '@pyreon/primitives'
import { createRouter, RouterProvider, RouterView, routerTabs } from '@pyreon/router'

const router = createRouter({
  mode: 'history',
  routes: [
    { path: '/feed', component: FeedHome },
    { path: '/feed/post/:id', component: Post },
    { path: '/me', component: MeHome },
    { path: '/me/settings', component: Settings },
  ],
  tabs: routerTabs([
    { name: 'feed', root: '/feed' },
    { name: 'me', root: '/me' },
  ]),
})

export function App() {
  return (
    <RouterProvider router={router}>
      <Tabs router={router}>
        <Tab value="feed" label="Feed" icon="home">
          <RouterView />
        </Tab>
        <Tab value="me" label="Me" icon="person">
          <RouterView />
        </Tab>
      </Tabs>
    </RouterProvider>
  )
}
```

How navigation maps onto the stacks:

| Navigation                                   | Effect                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `push(path)` under no tab root, or under the active tab's root | Pushes onto the ACTIVE tab's stack (a shared `/users/:id` page opens in whichever tab you are in). |
| `push(path)` under another tab's root        | Selects that tab and pushes onto its stack. The longest matching root wins, so a `'/'` root is the fallback. |
| `push(root)` — exactly a tab's root          | Selects that tab and pops it to its root.                                               |
| `replace(path)`                              | Replaces the active tab's top entry. The root entry is never replaced; on a root-only stack it pushes. |
| `selectTab(name)` / tapping a tab            | Switches tabs. Every stack is kept; the URL becomes the selected tab's top entry.       |
| Re-selecting the active tab                  | Pops it to its root (the iOS and Android tab-bar convention).                           |
| A deep link / initial URL                    | Selects the tab whose root prefixes it and pushes it onto that root, so Back returns to the tab's root page. A URL under no root opens in the first tab. |

`<RouterView />` inside a `<Tab>` shows **that tab's** top entry, not the URL's, and `useRoute()` / `useParams()` inside it read that tab's route. A hidden tab's page stays mounted with its own params and loader data while another tab navigates.

**Web.** The URL is always the active tab's top entry. Every history entry the router writes carries `history.state.__pyreonTab` and `__pyreonTabStack`, so browser Back and Forward restore the tab and the stack that entry recorded. Traversals run the full navigation pipeline (guards, blockers, loaders), exactly like any other Back. A tab switch and a pop-to-root are navigations, so each adds a history entry, and Back undoes them. A reload restores the stack stamped on the current entry. `selectTab` and `tabStack(name)` are on the router; `activeTab()` is reactive.

**iOS.** `RouterProvider` adds no stack of its own. Each tab is a `NavigationStack` inside the `TabView`, so a push from inside a tab stays inside it and the tab bar stays visible. The back button and swipe-back pop the active tab's stack.

**Android.** Each tab keeps its own back stack. The system Back pops the active tab's stack first; at another tab's root it returns to the first tab; at the first tab's root it leaves the app.

`tabs` takes the value `routerTabs()` returns rather than a plain array so that the tab engine is in a bundle only when an app uses tabs; a plain array throws with that fix.

**Native requirements.** `tabs` must be `routerTabs([...])` with an array literal of `{ name, root }` and string-literal values. Each `<Tab value>` must name a configured tab, and each tab needs a top-level literal route at its `root` (the stack's root screen). Shapes outside that are named in a compiler warning.

## Route Records

```ts
// Every route has a `component`, `children` or a `redirect`.
type RouteRecord<TPath extends string = string> = {
  path: TPath
  component?: RouteComponent
  name?: string
  meta?: RouteMeta
  redirect?: string | ((to: ResolvedRoute) => string)
  beforeEnter?: NavigationGuard | NavigationGuard[]
  beforeLeave?: NavigationGuard | NavigationGuard[]
  alias?: string | string[]
  children?: RouteRecord[]
  loader?: RouteLoaderFn
  serverLoader?: RouteLoaderFn
  hasServerLoader?: boolean
  hasServerMiddleware?: boolean
  staleWhileRevalidate?: boolean
  loaderKey?: (ctx: Pick<LoaderContext, 'path' | 'params' | 'query'>) => string
  gcTime?: number
  errorComponent?: ComponentFn
  notFoundComponent?: ComponentFn
  notFoundMeta?: RouteMeta
  pendingComponent?: ComponentFn
  pendingMs?: number
  pendingMinMs?: number
  search?: RouteSearch
  middleware?: RouteMiddleware | RouteMiddleware[]
}
```

| Field | Type | Description |
| --- | --- | --- |
| `path` | `string` | Path pattern with `:param` segments |
| `component` | `ComponentFn \| LazyComponent` | Component to render, or a `lazy()` wrapper. Leave it out for a [group of routes](#a-group-of-routes) or a `redirect` |
| `name` | `string` | Optional name for named navigation |
| `meta` | `RouteMeta` | Route metadata (title, auth, scroll, custom fields) |
| `redirect` | `string \| (to) => string` | Redirect target, evaluated before guards |
| `beforeEnter` | `NavigationGuard \| NavigationGuard[]` | Guard(s) run before entering this route |
| `beforeLeave` | `NavigationGuard \| NavigationGuard[]` | Guard(s) run before this record is left ([when](#guard-execution-order)). Web only |
| `alias` | `string \| string[]` | Alternative path(s) that render the same component and share guards, loaders, and metadata |
| `children` | `RouteRecord[]` | Nested child routes, shown in the component's `<RouterView />`, or in its place when the route has no component |
| `loader` | `RouteLoaderFn` | Data loader function |
| `serverLoader` | `RouteLoaderFn` | Server-only data loader — present as a real function ONLY in the SSR module graph (zero's `.server.ts` sibling convention); never ships to the client. A record must not have both `loader` and `serverLoader` |
| `hasServerLoader` | `boolean` | Serializable marker on client builds that this record has a server loader — triggers the single-fetch to the data endpoint on client navigations |
| `hasServerMiddleware` | `boolean` | Marker on client builds that a server runs middleware for this record: a client navigation asks the data endpoint before it shows the page, in the same one request (zero sets it for a route file with `middleware`) |
| `staleWhileRevalidate` | `boolean` | When true, show cached loader data immediately and revalidate in the background |
| `loaderKey` | `(ctx) => string` | Cache-identity function for loader data. Default: path + params + the checked `search`; on a route without one, path + params + the whole query; with `createRouter({ loaderKeys: queryReadKeys() })`, path + params + the raw values of the query parameters the loader READ on its last run |
| `gcTime` | `number` | Time in ms to keep cached loader data before GC. Default `300000` (5 min); `0` disables caching |
| `errorComponent` | `ComponentFn` | Component shown when the loader fails (also catches errors of the page, while it renders and, since 0.62, in later updates; a server render that shows it answers HTTP 500) |
| `notFoundComponent` | `ComponentFn` | Component rendered for unmatched URLs under this layout (the `_404.tsx` "404 within layout" pattern) |
| `notFoundMeta` | `RouteMeta` | Route metadata of the page that `notFoundComponent` shows, over that of its layouts |
| `layout` | `boolean` | Since 0.63: the component is only the frame of the `children`. The route's own address is a page only when a child has it, and else not found. `@pyreon/zero` sets it for a `_layout.tsx`. Without it a route with a component is a page at its own address as well, for example a list with an empty place beside it |
| `pendingComponent` | `ComponentFn` | Component shown on the first page of an app while its loader is running. See [Pending Components](#pending-components) |
| `pendingMs` | `number` | Delay in ms before showing `pendingComponent` (default `0`) — prevents flash on fast loaders |
| `pendingMinMs` | `number` | Minimum display time in ms for `pendingComponent` once shown (default `200`) — prevents flicker |
| `search` | Standard Schema or `(raw) => object` | What the query may hold, read once for guards, loader and component. See [Search](#search) |
| `middleware` | `RouteMiddleware \| RouteMiddleware[]` | Per-route middleware: runs before the route's `beforeEnter`, can accumulate context data |

### Path Patterns

The router supports several path pattern types:

**Static paths:**

```ts
{ path: "/about", component: About }
{ path: "/contact", component: Contact }
```

Write a name as text. Since 0.63 the router compares names decoded, so each of these pages answers every way to write its address:

```ts
{ path: "/café", component: Cafe }
// /café, /caf%C3%A9

{ path: "/docs/@acme", component: AcmeDocs }
// /docs/@acme, /docs/%40acme
```

A slash or a percent sign that belongs to a name is written `%2F` or `%25`: `/a%2Fb` is one segment. Upper and lower case are different names.

**Dynamic param segments:**

Segments prefixed with `:` capture the corresponding path segment as a named parameter.

```ts
{ path: "/user/:id", component: UserPage }
// /user/42 => params.id = "42"

{ path: "/user/:id/posts/:postId", component: PostPage }
// /user/42/posts/7 => params.id = "42", params.postId = "7"
```

**Splat (catch-rest) params:**

Params ending with `*` capture the rest of the path, including slashes.

```ts
{ path: "/files/:path*", component: FileBrowser }
// /files/docs/readme.md => params.path = "docs/readme.md"
// /files/images/logo.png => params.path = "images/logo.png"
```

**Optional params:**

Params suffixed with `?` match zero or one segments. The param type becomes `string | undefined`.

```ts
{ path: "/user/:id?", component: UserPage }
// /user => params.id = undefined
// /user/42 => params.id = "42"

{ path: "/page/:page?/settings/:setting?", component: SettingsPage }
// /page/settings => params.page = undefined, params.setting = undefined
// /page/1/settings/theme => params.page = "1", params.setting = "theme"
```

Optional params work with `ExtractParams` type inference:

```ts
type Params = ExtractParams<'/user/:id?'>
// { id?: string | undefined }
```

When building paths with `buildPath()`, optional segments are omitted when no value is provided:

```ts
buildPath('/user/:id?', {}) // "/user"
buildPath('/user/:id?', { id: '42' }) // "/user/42"
```

**Wildcard (catch-all):**

The pattern `(.*)` matches any path. Use it as the last route for 404 pages.

```ts
{ path: "(.*)", component: NotFound }
// or equivalently:
{ path: "*", component: NotFound }
```

**Route matching order:**

Routes are matched in definition order. The first match wins. Place more specific routes before less specific ones:

```ts
const routes = [
  { path: '/', component: Home },
  { path: '/user/me', component: MyProfile }, // specific
  { path: '/user/:id', component: UserProfile }, // dynamic
  { path: '/user/:id/posts', component: UserPosts },
  { path: '(.*)', component: NotFound }, // catch-all last
]
```

### TypeScript Param Inference

Route params are automatically inferred from the path string using the `ExtractParams` type:

```ts
import { useRoute } from '@pyreon/router'

// Inside a route with path "/user/:id/posts/:postId":
const route = useRoute<'/user/:id/posts/:postId'>()

route().params.id // string (typed!)
route().params.postId // string (typed!)
route().params.foo // also compiles: see below
```

`useRoute()` types `params` as `ExtractParams<TPath> & Record<string, string>`: the names in the path are known (autocomplete, and a rename in the path breaks the reads that used the old name), but an unknown name is **not** a type error, because one component can render under several routes. Check a name you are unsure of against the route's path.

The `ExtractParams` utility type works at compile time:

```ts
import type { ExtractParams } from '@pyreon/router'

type UserParams = ExtractParams<'/user/:id'>
// { id: string }

type PostParams = ExtractParams<'/user/:id/posts/:postId'>
// { id: string; postId: string }

type FileParams = ExtractParams<'/files/:path*'>
// { path: string }

type HomeParams = ExtractParams<'/'>
// Record<never, never> (empty object)
```

### Nested Routes

Child routes are rendered inside the parent's component via a nested `RouterView`. The parent route's path acts as a prefix for all children, so write a child's path without a slash at the start. With a slash it is a full path of its own: below `/admin`, `users` is `/admin/users`, but `/users` is `/users`.

```tsx
const routes = [
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAuth: true },
    children: [
      { path: 'users', component: AdminUsers }, // matches /admin/users
      { path: 'settings', component: AdminSettings }, // matches /admin/settings
      { path: 'users/:id', component: AdminUserDetail }, // matches /admin/users/42
    ],
  },
]

function AdminLayout() {
  return (
    <div class="admin">
      <Sidebar />
      <main>
        <RouterView /> {/* renders AdminUsers, AdminSettings, or AdminUserDetail */}
      </main>
    </div>
  )
}
```

#### A group of routes

Since 0.62, a route with `children` and no `component` is a group: it adds no element, and the child stands in its place. Use one to give several pages the same guard, loader, `meta` or error page without a layout.

```tsx
{
  path: '/admin',
  beforeEnter: () => isAdmin() || '/login',
  errorComponent: AdminError,
  children: [
    { path: 'users', component: AdminUsers }, // /admin/users
    { path: 'settings', component: AdminSettings }, // /admin/settings
  ],
}
```

- What the group declares counts for every child: its guards run first, `useLoaderData()` in a child without a loader gives the group's data, and its `errorComponent` shows what goes wrong in a child.
- The group's own address (`/admin` above) is no page: it answers "not found", and none of the group's guards and loaders run. Give it one with a child whose path is empty (`{ path: '', component: AdminStart }`), or with a `redirect`.
- It works the same on iOS and Android.

**Multi-level nesting:**

Routes can be nested to any depth. Each level needs its own `RouterView`.

```tsx
const routes = [
  {
    path: '/dashboard',
    component: DashboardLayout,
    children: [
      {
        path: 'analytics',
        component: AnalyticsLayout,
        children: [
          { path: 'overview', component: AnalyticsOverview }, // /dashboard/analytics/overview
          { path: 'reports', component: AnalyticsReports }, // /dashboard/analytics/reports
        ],
      },
      { path: 'settings', component: DashboardSettings }, // /dashboard/settings
    ],
  },
]

function DashboardLayout() {
  return (
    <div class="dashboard">
      <DashboardNav />
      <RouterView /> {/* level 1: AnalyticsLayout or DashboardSettings */}
    </div>
  )
}

function AnalyticsLayout() {
  return (
    <div class="analytics">
      <AnalyticsTabs />
      <RouterView /> {/* level 2: AnalyticsOverview or AnalyticsReports */}
    </div>
  )
}
```

**Which route a `RouterView` shows:**

A `RouterView` shows the child of the route in whose component it is, and outside every other `RouterView` the first route of the chain. This is the same on the web, iOS and Android. It does not matter when it mounts or where in that component it is, and two of them in one component show the same page (since 0.62).

So a list with the page of one entry beside it is a parent and its child, and the view is in the component of the list:

```tsx
const routes = [{ path: '/mail', component: MailList, children: [{ path: ':id', component: Message }] }]

function MailList() {
  return (
    <div class="columns">
      <Messages />
      <RouterView /> {/* Message on /mail/42, nothing on /mail */}
    </div>
  )
}
```

### Route Metadata

Attach metadata to routes via the `meta` property. Metadata is merged from root to leaf -- deeper routes override parent values.

```ts
interface RouteMeta {
  title?: string // Sets document.title, since 0.64 on the first page too
  description?: string // Page description (for meta tags)
  requiresAuth?: boolean // Guards can check this
  scrollBehavior?: 'top' | 'restore' | 'none'
}
```

```ts
const routes = [
  {
    path: '/admin',
    component: AdminLayout,
    meta: { requiresAuth: true, title: 'Admin' },
    children: [
      { path: 'users', component: AdminUsers, meta: { title: 'Admin - Users' } },
      { path: 'settings', component: AdminSettings, meta: { title: 'Admin - Settings' } },
    ],
  },
]

// Navigating to /admin/users:
// route.meta = { requiresAuth: true, title: "Admin - Users" }
// (title from child overrides parent, requiresAuth is inherited)
```

The router sets `document.title` to the `meta.title` of every page that a `<RouterView>` shows. Since 0.64 that includes the first page, and the server writes the title into the HTML.

In an app that uses [`@pyreon/head`](/docs/head), `meta.title` counts as if the component of the route said `useHead({ title })` first. So the order is the same on the server, on the first page and after a click, and the last one counts:

1. What the layouts say: the `meta.title` of their own route, then their `useHead()`.
2. The `meta.title` of the page's own route.
3. What the page itself says with `useHead()`.

A `titleTemplate` applies to `meta.title` too. With `titleTemplate: '%s | Acme'` in the layout, write only `meta: { title: 'Pricing' }`. A page whose title stands alone says `useHead({ titleTemplate: '%s' })`. The template has to come from below the `<RouterProvider>` or from a `<HeadProvider>` around it.

With [tabs](#tab-stacks), only the tab that shows gives the title.

**Extending `RouteMeta` via module augmentation:**

Add custom fields to `RouteMeta` for your app:

```ts
// globals.d.ts
declare module '@pyreon/router' {
  interface RouteMeta {
    requiresRole?: 'admin' | 'user' | 'guest'
    breadcrumb?: string
    transition?: 'fade' | 'slide'
    cacheable?: boolean
  }
}
```

Then use the custom fields in your route definitions:

```ts
const routes = [
  {
    path: '/admin',
    component: AdminLayout,
    meta: {
      requiresAuth: true,
      requiresRole: 'admin',
      breadcrumb: 'Admin',
    },
    children: [
      {
        path: 'users',
        component: AdminUsers,
        meta: { breadcrumb: 'Users', transition: 'slide' },
      },
    ],
  },
]
```

### Redirects

```ts
// Static redirect
{ path: "/old-page", redirect: "/new-page" }

// Dynamic redirect with access to the resolved route
{ path: "/legacy/:id", redirect: (to) => `/v2/${to.params.id}` }
```

TypeScript asks for a `component` in these routes too ([#5550](https://github.com/pyreon/pyreon/issues/5550)). Add any component: it is never shown.

Redirects are evaluated before guards. A chain of more than 10 redirects (a redirect loop) is stopped: see [Redirect loops](#redirect-loops).

```ts
const routes = [
  // Redirect /home to /
  { path: '/home', redirect: '/' },

  // Redirect with param forwarding
  { path: '/profile/:id', redirect: (to) => `/user/${to.params.id}` },

  // Redirect preserving query params
  { path: '/search-old', redirect: (to) => `/search?q=${to.query.q ?? ''}` },

  // Actual routes
  { path: '/', component: Home },
  { path: '/user/:id', component: UserPage },
  { path: '/search', component: SearchPage },
]
```

### Route Aliases

Aliases let a route be reachable from multiple paths. The alias renders the same component and shares guards, loaders, and metadata with the original route.

```ts
const routes = [
  {
    path: '/user/:id',
    component: UserProfile,
    alias: '/profile/:id', // single alias
  },
  {
    path: '/settings',
    component: Settings,
    alias: ['/preferences', '/config'], // multiple aliases
  },
]
```

Aliases are useful for backwards compatibility (keeping old URLs working) and providing multiple entry points to the same view.

### Stale While Revalidate

When `staleWhileRevalidate: true` is set on a route with a loader, the router shows cached data immediately on navigation and revalidates in the background. Once fresh data arrives, the component re-renders. On a layout, the data shown first is that of the previous page: if it depends on the page (its path, or the locale in it), leave the option off there.

```ts
const routes = [
  {
    path: '/feed',
    component: Feed,
    loader: async ({ signal }) => {
      const res = await fetch('/api/feed', { signal })
      return res.json()
    },
    staleWhileRevalidate: true,
  },
]
```

This only applies when navigating to a route that already has cached loader data (e.g., the user previously visited it). On the first visit, the loader runs normally and navigation waits for it to complete.

### Loader Cache

Loader results are cached by key with in-flight deduplication and TTL-based garbage collection. This avoids re-fetching data the user just navigated away from and back to.

```ts
const routes = [
  {
    path: '/user/:id',
    component: UserProfile,
    loader: async ({ params, signal }) => {
      const res = await fetch(`/api/users/${params.id}`, { signal })
      return res.json()
    },
    // Cache identity — same key = served from cache, loader skipped
    loaderKey: ({ params }) => `user-${params.id}`,
    // Keep cached data 10 minutes before garbage collection (default: 5 min)
    gcTime: 10 * 60 * 1000,
  },
]
```

- **`loaderKey`** — derives the cache key from `path` / `params` / `query` (`search` in place of `query` on a route that declares one). Two navigations producing the same key resolve from cache without re-running the loader. A key belongs to its loader function: a layout and its index page, or two routes with the same `loaderKey`, each keep the data of their own loader. Routes that use the same loader function and the same `loaderKey` share one entry. **The default key is path + params + the WHOLE query** (sound: a loader never answers another query's data; it re-runs on any query change). **With `createRouter({ loaderKeys: queryReadKeys() })` the key is the query parameters the loader reads** (zero passes it for apps whose routes have client loaders; a separate value, so an app without loaders does not bundle it): path + params + the raw values of the parameters its `ctx.query` was read for on its last run, so a layout loader that never reads the query is not re-run by a child page's search, and `utm_source` refetches nothing. Read the query through `ctx.query` (a loader that reads `location.search` is not tracked), or write a `loaderKey`. The run is keyed on the **whole query** (any parameter change misses) when either:
  - the loader enumerates `ctx.query` (spread, `Object.keys` / `entries`, `for…in`, `JSON.stringify`); or
  - its returned data could read the query LATER, whether or not the loader read `ctx.query` during the run. When the loader settles, its data is scanned completely (every own key, symbols and non-enumerable ones included, at any depth), and the run is keyed on the whole query if the scan finds a function, an accessor property (getter), the query view itself (replaced by a plain copy), or any object other than a plain object, a plain array, a `Date`, a `RegExp` or binary data (`ArrayBuffer`, typed arrays, `DataView`) — so a `Promise`, `Map`, `Set` or class instance (a subclass of `Date` or `Array` too) counts — or if the data has more than 1,000,000 own keys.

  Otherwise the key is path + params + the parameters it read. The remedy for a whole-query key you did not want: return plain data (copy what you need from the query during the run), or give the route a `loaderKey`. A `Proxy` in the data cannot be detected (it answers the scan through its own traps), so a loader returning one should set a `loaderKey`. The view is not structured-cloneable: copy it with `{ ...ctx.query }`. A loader whose set of read parameters depends on outside state (auth, a fetched flag) should set a `loaderKey`.
- **Cache keys for `invalidateLoader`**: a key drops the entry of every loader that uses it. A predicate also sees the keys of loaders that are running, and may see a key twice. The default key is `<record path>:<JSON params>`, plus `?<the whole query>` (with `queryReadKeys()`: `?<read parameters>`) when there is any (`/search:{}?q=a`; one the URL lacks is the bare name). A loader that reads `ctx.path` has `@<path>` after the params. Prefer your own `loaderKey` (or a predicate) when you invalidate by key.
- **`gcTime`** — milliseconds to keep a cached entry before it is garbage-collected. Default `300000` (5 minutes). Set to `0` to disable caching for the route.
- **In-flight dedup** — two concurrent navigations to the same key share a single loader promise. Aborted in-flight entries are skipped so a fresh navigation never inherits a cancelled fetch.
- **SWR bypass** — `staleWhileRevalidate: true` routes always re-run the loader for revalidation; the cache only seeds the immediate stale render.

Invalidate cached loader data imperatively via the router:

```ts
const router = useRouter()

// Invalidate ALL cached loader data
router.invalidateLoader()

// Invalidate by exact cache key (as returned by loaderKey)
router.invalidateLoader('user-42')

// Invalidate entries where a predicate matches the key
router.invalidateLoader((key) => key.startsWith('user-'))
```

`invalidateLoader` only takes effect on the **next navigation**. To refresh the **current** route's data in place — the mutation-then-refresh flow — use `revalidate()`:

```ts
// After a mutation, re-run the current route's loaders and re-render
// the affected components with fresh data. No navigation required.
await api.deletePost(id)
await router.revalidate()
```

`revalidate()` drops the current chain's cached loader entries and re-runs its loaders through the normal pipeline: server-loader records re-fetch from the data endpoint, and a loader that throws `redirect()` navigates (replace semantics). It waits for all of them, also for a `staleWhileRevalidate` one. On a guarded route, a call made before the first navigation's guards have passed (right after `createRouter`, say) starts those guards and runs no `loader`: `await router.isReady()` first.

Since 0.64 a refresh belongs to the page on the screen, not to the navigation beside it. The same holds for the refresh of a `staleWhileRevalidate` page:

- A navigation that is refused does not touch it.
- When a navigation brings another page first, or after a sign-out or `destroy()`, the call resolves and nothing of it is used. Only a layout that stays gets its data. The `signal` of every loader whose data is not needed any more is aborted.
- When a click that started before `revalidate()` changes the query, or the key of a layout's data, the loaders of what stays run again for the new address.
- When the page has left, a part of it stays, and the server brought no data, the server is asked once more, for the page that shows now.
- `await router.revalidate()` ends when its loaders have ended, and never waits for a navigation. So a guard or a `beforeLeave` can await it. When one of them throws `redirect()`, the router goes there next: at once, or when the navigation that runs has ended and the page, or the layout whose loader it is, is still there.
- Of two answers for one address the one of the later load counts, whichever ends first. That is so for refreshes, navigations and prefetches.

When the server REFUSES a revalidate, the router does not keep the old data on screen. A refusal is any answer without the route's data that is not a server failure: a guard denial (403 or 404, after a logout say), a guard or route middleware that threw (the endpoint fails closed), a server middleware's `{ document: true }` envelope (its 401 or 403), or an HTML page instead of data (a sign-in page, a `fetch` redirected to one, an SPA fallback). The router reloads the page, so the server answers the URL exactly as on a full page load (the login redirect, its 403 or error page). A reload is the one outcome that cannot show the old data; re-running the navigation would not be (a client guard that passes would leave the route on screen when the server refuses again). The reload happens at most once per URL per minute. While a navigation is in flight, the route shows its error state at once, and the page reloads when that navigation has ended without leaving it. When it cannot reload (a hash or memory router, or the reloaded app was refused again straight away), the route is replaced by its error state, reported through `onError`, until data comes back (a later successful `revalidate()`) or the next navigation commits.

A FAILURE keeps the data on screen. The route's `loader` failed, or for a server loader: it failed after the guards approved (zero's endpoint answers `500` with `failed: "loader"`; a guard or middleware failure says `failed: "guard"`, a refusal), a `5xx` that names no failed step (a proxy's HTML error page, a gateway's JSON error such as `502 { "message": … }`), or the network failed. The loaders that worked bring their new data, `onError` hears of each failure once (and once more for a click that waits for the same run of a loader), and `revalidate()` rejects with the first one. Returning `false` from `onError` changes nothing here: there is no navigation to cancel. So handle the rejection, above all where you do not await the call:

```ts
router.revalidate().catch(() => toast('The list could not be refreshed'))
```

A guard redirect on the server is followed as before.

After invalidation the next navigation to the affected route re-runs the loader instead of serving the stale entry.

### Pending Components

While the next page loads its data, the page you are on stays on the screen. `useTransition()` tells you that a navigation is on its way, so a layout can show it:

```tsx
import { RouterView, useTransition } from '@pyreon/router'

export function Layout() {
  const loading = useTransition()

  return (
    <>
      <progress hidden={!loading()} aria-label="Loading the page" />
      <RouterView />
    </>
  )
}
```

`pendingComponent` is for the moment when there is no page to stay on: the app opens on a route, and its loader runs. Without one, the place of the route stays empty until then; a layout around it shows at once. The page itself is built when its data is there.

```ts
const routes = [
  {
    path: '/dashboard',
    component: Dashboard,
    loader: loadDashboard,
    pendingComponent: DashboardSkeleton,
    pendingMs: 150,
    pendingMinMs: 400,
  },
]
```

- **`pendingMs`**: how long to wait before the skeleton appears (default `0`). A loader that is faster never shows it.
- **`pendingMinMs`**: how long the skeleton stays at least once it is visible (default `200`), so that it does not flicker.

Set [`onError`](#routeroptions) on the router as well. It is called when a loader fails, and the router logs nothing by itself.

### Search

A route's `search` says what the query of its address may hold. `defineSearch` makes it of any synchronous [Standard Schema](https://standardschema.dev) (Pyreon's [`s`](/docs/validate), Zod, Valibot, ArkType), or of a function `(raw) => object`. The router reads the address with it **once per navigation**, before middleware, guards, the loader and the component. None of them sees the text of the address.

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
  {
    path: '/plain',
    component: Plain,
    // The same with a function
    search: defineSearch((raw) => ({ page: Number(raw.page) || 1 })),
  },
]

function Orders() {
  const current = useSearch<typeof search>()
  return <p>Page {current().page}</p> // a number
}
```

In an app with file-based routes, export it from the page: `export const search = defineSearch(…)` ([zero](/docs/zero#file-system-routing)).

The value brings the code that reads an address, so an app without a `search` does not bundle that code. A schema without `defineSearch` is a type error in a table (it says that `_defineSearch` is missing) and a console error in development, and its route is never served: a rule that is written down and does not run would be worse than none.

**An invalid value counts as absent.** The refused key is left out and the search is read once more, so `?page=abc&q=tea` is page 1 with `q` kept. A refusal that names no key (a rule over several keys at once, a function or a `transform` that throws) leaves out all of them. A strict schema (`z.strictObject`) loses only the keys it does not know, so the `utm_source` of a newsletter link does no harm. A value over 8192 characters is refused before it is read.

**The check is synchronous.** `defineSearch(async …)` is a type error, and a schema that answers with a promise refuses every address; the console says so in development. Ask a server in the loader.

**A required key without a value names no page.** When the search is refused even then, the address is answered like a path without a route: by the nearest catch-all route (`/files/:rest*`, then `/:rest*`, then `*`), else by the nearest `notFoundComponent` with status 404. No loader and no component of the route runs. One difference stays: a page with a parameter beside the route, `/:slug` next to `/orders`, answers for unknown paths, but not here, because `orders` is the name of a page and no slug. That is what `/reset?token=…` needs. On a list every key should have a default or be optional; in development the console, and the not-found page of the dev server, name the route and the key.

**The loader gets `search`, not `query`,** and its data is cached under path, params and the checked search. `?utm_source=…`, a default written out and another spelling of the same value never fetch again.

**The page stays mounted** while only its search changes: focus, scroll and typed text stay, and new loader data arrives through `useLoaderData()`. To mount the page again per value, give the route a `loaderKey`.

**Nested routes** each read their own keys. A loader gets the search of its own record; `useSearch()` gives all of them together, the page over its layout.

**To write**, use a URL cell: `useUrlState(search)` of [`@pyreon/url-state`](/docs/url-state) gives a writable signal per key, and all writes of one tick are one navigation. A `<Link>` or `router.push('/orders?page=2')` goes to another search, too. Its text is checked when the page is reached, not by the type checker.

:::note[Name the result something else]
Next to `export const search`, TypeScript reads `typeof search` inside `const search = useSearch<typeof search>()` and `({ search }: LoaderContext<typeof search>)` as the inner name. Write `const current = useSearch<typeof search>()` and `(ctx: LoaderContext<typeof search>) => … ctx.search`.
:::

## Components

### RouterProvider

Wraps your app and provides the router instance to all descendant components via Pyreon's context system.

```tsx
interface RouterProviderProps {
  router: Router
  children?: VNode | VNodeChild | null
}
```

```tsx
<RouterProvider router={router}>
  <App />
</RouterProvider>
```

`RouterProvider` does several things:

1. Pushes the router into Pyreon's context stack so `useRouter()` and `useRoute()` work in descendants.
2. Sets a module-level fallback so `useRouter()` works from event handlers outside the component tree.
3. Cleans up on unmount: removes event listeners, clears caches, aborts in-flight navigations.

`provideRouter(router)` does the same from the body of a component, without a level in the JSX:

```tsx
function App() {
  provideRouter(router)

  return <RouterView />
}
```

In source that is also compiled for iOS and Android use the component. The same goes for the other providers: each `XProvider` component has a `provideX()` function.

### RouterView

Renders the matched route component at the current nesting level. Place one at each level of your route nesting.

```tsx
interface RouterViewProps {
  router?: Router // optional -- uses context by default
}
```

```tsx
function App() {
  return (
    <RouterProvider router={router}>
      <RouterView />
    </RouterProvider>
  )
}

// In a nested layout:
function AdminLayout() {
  return (
    <div>
      <Sidebar />
      <RouterView /> {/* renders the matched child route */}
    </div>
  )
}
```

A page made with [`lazy()`](#lazy-loading) appears here when its code and its data are there. With a `loading` component, that one appears first.

When a route has a loader, `RouterView` wraps the route component with a `LoaderDataContext` provider so `useLoaderData()` works inside.

### Link

A reactive link component that renders an `<a>` tag with automatic active class management, prefetching, **typed route paths**, and **automatic external-link handling**.

```tsx
interface LinkProps<T extends string = string> {
  to: CheckHref<T>
  replace?: boolean
  activeClass?: string
  exactActiveClass?: string
  exact?: boolean
  prefetch?: 'intent' | 'viewport' | 'none'
  scroll?: boolean
  viewTransition?: boolean
  // External-link overrides (auto-detected from `to`; set these to force a choice):
  external?: boolean
  target?: string
  rel?: string
  children?: VNodeChild | null
}
```

`to` is validated by `CheckHref<T>`: when routes are registered (see [Typed routes](#typed-routes)) a mistyped internal path is a compile error, while dynamic `string`s and external URLs are always accepted with no cast.

**Basic usage:**

```tsx
<Link to="/about">About</Link>
```

**With all props:**

```tsx
<Link
  to="/users"
  activeClass="nav-active"
  exactActiveClass="nav-exact"
  exact
  prefetch="viewport"
  replace
>
  Users
</Link>
```

| Prop               | Type                              | Default                      | Description                                                      |
| ------------------ | --------------------------------- | ---------------------------- | ---------------------------------------------------------------- |
| `to`               | `CheckHref<T>`                    | required                     | Navigation target — a route path, dynamic `string`, or external URL |
| `replace`          | `boolean`                         | `false`                      | Use `replace` instead of `push`                                  |
| `activeClass`      | `string`                          | `"router-link-active"`       | Class when link is active (current path starts with link target) |
| `exactActiveClass` | `string`                          | `"router-link-exact-active"` | Class on exact path match                                        |
| `exact`            | `boolean`                         | `false`                      | Only apply activeClass on exact match                            |
| `prefetch`         | `"intent" \| "viewport" \| "none"` | `"intent"`       | When to prefetch the route's code, and the loaders of routes that set `prefetchLoader: true` (default: on hover, keyboard focus and touch start). Never runs a guard |
| `external`         | `boolean`                         | auto                         | Force external (`true`) or internal (`false`), overriding auto-detection |
| `target`           | `string`                          | auto (`"_blank"` for external) | Override the `<a target>` (auto `"_blank"` for external links)  |
| `rel`              | `string`                          | auto (`"noopener noreferrer"`) | Override the `<a rel>` (auto secure `rel` on new-tab links)     |

**Active class behavior:**

The active class is segment-aware. `/admin` is a prefix of `/admin/users` but NOT of `/admin-panel`.

```tsx
// Current path: /admin/users

<Link to="/admin">Admin</Link>
// class="router-link-active" (prefix match)

<Link to="/admin/users">Users</Link>
// class="router-link-active router-link-exact-active" (exact match)

<Link to="/">Home</Link>
// No active class (`/` is active only on `/`)
```

A link without a page of its own to compare with (an external URL, `#section`, a relative `?page=2`) is never active.

**Navigation behavior:**

`Link` renders a standard `<a>` tag with an `onClick` handler that calls `e.preventDefault()` and uses `router.push()` (or `router.replace()` if `replace` is set). A click whose navigation fails (its server-data request answers an error status, the network is down) is reported through `onError`, or `console.error` without one; it never becomes an unhandled rejection, and the route on screen stays. Every navigation the framework starts and nobody awaits reports the same way, through one reporter on the router: `Link`, a locale switch, `<Form>`'s redirect and revalidate. The `href` attribute is set correctly for both hash and history mode:

- Hash mode: `href="#/about"`
- History mode: `href="/about"`
- Memory mode: `href="/about"` (the plain route path; a click navigates the memory router)

The router is resolved the same way every router hook resolves it — the nearest `<RouterProvider>` context first, falling back to the active router (`setActiveRouter()`), so links rendered outside the provider subtree (portals, detached trees) still client-navigate when a router is active.

**Without any router** (no `<RouterProvider>` ancestor and no active router), `Link` degrades to a **plain anchor**: the `href` is the plain path (`/about` — no hash fallback) and clicks are NOT intercepted, so the browser performs a full-load navigation instead of the link being dead. In development it also warns once per destination:

```
[Pyreon] <Link to="/about"> rendered without a RouterProvider — falling back
to a plain anchor (full page load on click). Wrap the tree in <RouterProvider router={…}>.
```

#### Full-reload warning for plain `<a href>` (dev only)

A plain internal `<a href="/about">` in a router app triggers a full page reload — almost never what you want. In development, the router registers a document-level click listener (removed by `router.destroy()`) that warns when a plain internal anchor is about to full-reload:

```
[Pyreon] internal <a href="/about"> triggers a full page reload — use
<Link to="/about"> for client-side navigation. (Deliberate full-load
link? add target/download, or data-allow-reload.)
```

`<Link>` clicks never warn (the link `preventDefault()`s the internal clicks it handles, which is the discriminator). External URLs, `mailto:`/`tel:`, `#hash` anchors, and modifier/middle clicks are skipped. The warning applies in **both** history and hash mode — a path-style href full-reloads a hash-mode app too, while valid `#/x` hrefs are skipped.

For a **deliberate** full-load link, opt out with any of:

```html
<a href="/legacy-page" data-allow-reload>Old server-rendered page</a>
<a href="/report.pdf" download>Download</a>
<a href="/print-view" target="_blank">Print view</a>
```

`data-allow-reload` also works on an **ancestor**: every anchor inside the marked element is skipped. Use it for a region whose links are not your router's, such as embedded CMS HTML or a component preview:

```html
<div data-allow-reload>…third-party markup with its own links…</div>
```

#### External links

`Link` inspects `to` at runtime and only intercepts **internal** navigations. Anything else is left to the browser, with the right `<a>` attributes applied automatically:

| `to` shape | Kind | Rendered `<a>` | Click |
| ---------- | ---- | -------------- | ----- |
| `/about`, `about` | internal | `href="#/about"` (hash) / `href="/about"` (history) | `router.push()` |
| `https://x.com/…`, `//cdn.x.com/…` | external | `target="_blank" rel="noopener noreferrer"` | full browser navigation (new tab) |
| `mailto:`, `tel:`, `sms:`, other schemes | protocol | plain `<a href>` | browser handles it |
| `#section` | hash | plain `<a href="#section">` | browser scroll |
| `javascript:…`, `data:…`, `vbscript:…` | unsafe | `<a>` without an `href` | nothing |
| `https://this-site.com/about` (same origin) | internal by default | stripped to `href="#/about"` | `router.push()` |

```tsx
<Link to="/docs">Docs</Link>                {/* client nav */}
<Link to="https://github.com/pyreon">GitHub</Link> {/* new tab, secure rel */}
<Link to="mailto:hi@pyreon.dev">Email</Link>  {/* browser mailto */}
```

`<Link>` reads the address as the browser does. `external` cannot turn a script URL into a link; in development it warns once.

Modifier / middle-clicks (⌘/Ctrl/Shift/Alt, non-primary button) always fall through to the browser's native open-in-new-tab behaviour, even on internal links.

**Configure globally** via `createRouter({ links })` ([RouterOptions](#routeroptions)):

```tsx
createRouter({
  routes,
  links: {
    sameOriginAbsolute: 'internal', // or 'external' — how to treat same-origin absolute URLs (default 'internal')
    externalNewTab: true,           // external links open in a new tab (default true)
    externalRel: 'noopener noreferrer', // rel applied to new-tab links (default)
  },
})
```

**Override per link** — explicit props win over config and auto-detection:

```tsx
<Link to="https://x.com" target="_self">stay here</Link>
<Link to="/report.pdf" external>open PDF in new tab</Link>
<Link to="https://this-site.com/a" external={false}>client-nav a same-origin absolute</Link>
```

#### Your own link component

`<Link>` is built on `useLink(props)`, which returns everything it puts on its `<a>`. Use it to give another element or component the same behaviour:

```tsx
import { type LinkProps, useLink } from '@pyreon/router'

const CardLink = (props: LinkProps) => {
  const link = useLink(props)

  return (
    <a ref={link.ref} href={link.href()} target={link.target()} rel={link.rel()} class={link.classes()} onClick={link.navigate} onMouseEnter={link.prefetch}>
      <Card active={link.isActive()}>{props.children}</Card>
    </a>
  )
}
```

| Member | What it is |
| ------ | ---------- |
| `href()`, `target()`, `rel()`, `classes()` | the `<a>` attributes; `href()` is `undefined` for a script URL |
| `isInternal()`, `isActive()`, `isExactActive()` | does the router handle the link, and is the current page at or below it / exactly it |
| `navigate(e)` | click handler: runs `props.onClick`, then navigates unless the browser should |
| `prefetch()` | prefetches now; does nothing with `prefetch="none"` |
| `ref` | put it on the root element: `prefetch="viewport"` watches that element, and `props.ref` gets it (since 0.62) |

Pass `props` itself, not a copy: a reactive `to` is read on every use.

#### Typed routes

By default `to` is `string` — the router is fully usable with no codegen. Register your app's routes by augmenting the `RegisteredRoutes` interface (a build step like `@pyreon/zero`'s `typedRoutes` can emit this for you) and `to` gains autocomplete + typo-rejection, while still accepting dynamic strings and external URLs:

```tsx
declare module '@pyreon/router' {
  interface RegisteredRoutes {
    '/': Record<string, never>
    '/resume': Record<string, never>
    '/user/:id': { id: string }
  }
}

<Link to="/resume" />          // ✓ autocompleted
<Link to="/user/42" />         // ✓ concrete path matches the `:id` pattern
<Link to="/rezume" />          // ✗ TS error: did you mean '/resume'?
<Link to="/users/42" />        // ✗ TS error: wrong prefix (it's /user/:id)
<Link to={someString} />       // ✓ dynamic string, no cast
<Link to="https://x.com" />    // ✓ external URL, never typo-checked
```

Concrete paths validate against `:param` patterns via `InterpolateRoute` (`/user/:id` accepts `/user/42`, `/user/anything`, but not `/users/42`).

The generic `Link<const T>` infers `T` from the `to` literal and runs it through `CheckHref<T>`: a literal that looks internal but isn't registered collapses to the route union (producing the error), while registered routes / external URLs / dynamic `string`s pass through unchanged. This is a strict superset of `to: string` — nothing that compiled before stops compiling.

#### Prefetch Strategies

Prefetching loads the target route's code in advance (its lazy components and a lazy `search`) so the page renders the moment the user navigates. **This is on by default** — every `<Link>` prefetches on hover *and* keyboard focus unless you opt out. The table below is for tuning, not enabling.

**A prefetch never runs a loader on its own authority.** It runs no guard and no middleware (they have side effects and redirect, so they cannot run on a hover), and the visitor may never open the page or may be refused by its guards. So by default a prefetch runs no loader at all. A route opts its loader in on its record:

```ts
{ path: '/posts/:id', component: Post, loader: fetchPost, prefetchLoader: true }
```

Setting `prefetchLoader: true` is your statement that the loader is safe to run for a visitor who may never navigate there, including one the route's guards would refuse: it is idempotent, changes nothing, and reads data from a source that checks access itself. Only that record's `loader` is warmed (a parent layout opts in on its own record), and a server loader (`hasServerLoader`, zero's `.server.ts`) is never prefetched: the data endpoint is asked at the navigation, after its guards. In zero, opt in with `export const prefetchLoader = true` in the route file.

Outside a navigation, a loader that did not opt in runs only for the exact URL the router is at, path and query, once that URL's guards have passed. Another query of the page on screen is a prefetch too, because a guard may read the query. `preloadRoute` and `runServerLoaders` throw for any other URL: create the router at the path you render (`createRouter({ routes, url: path })`).

On a server, `prefetchLoaderData` for another URL warns in development when it skips a loader, because the render then has no data for it.

| Strategy             | Trigger                                              | Use for                                                                 |
| -------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `"intent"` (default) | pointer hover, keyboard focus and touch start        | Everything by default. Focus coverage means keyboard + screen-reader users get the same head-start as mouse users — no extra work. |
| `"viewport"`         | link scrolls within 200px of the viewport, fetched in an idle slice | Long content lists / feeds where most links are never hovered (infinite scroll, search results). |
| `"none"`             | never                                                | Links the user is unlikely to click (legal/footer). |

```tsx
// Default — no prefetch prop needed. Hover OR keyboard-focus this link
// and its loader data is already resolving before the click lands.
<Link to="/about">About</Link>

// Explicit intent (same as the default — shown for clarity)
<nav>
  <Link to="/" prefetch="intent">Home</Link>
  <Link to="/dashboard" prefetch="intent">Dashboard</Link>
</nav>

// Content feed — prefetch as links scroll near the viewport. The
// observer uses a 200px rootMargin so the fetch starts BEFORE the link
// is fully on screen, and runs in a requestIdleCallback slice so it
// never competes with the scroll the user is performing.
<ul>
  {posts.map(post => (
    <li>
      <Link to={`/post/${post.id}`} prefetch="viewport">
        {post.title}
      </Link>
    </li>
  ))}
</ul>

// Opt out for a link the user rarely clicks
<Link to="/terms" prefetch="none">Terms of Service</Link>
```

**Why `"intent"` is the default (and why it matters for accessibility):** hover-only prefetch silently excludes keyboard and screen-reader users — they `focus` a link before activating it, never `hover` it. `"intent"` covers both, so the perceived-latency win (typically 100-300ms off the next navigation) is delivered to *all* users, not just mouse users, with zero configuration.

Loader prefetching is deduplicated per router instance and bounded: each path's opted-in loaders are prefetched at most once, and the prefetch set is capped (oldest-evicted) so a long-lived SPA navigating across many routes can't grow it unboundedly. A code prefetch of a route already loaded is a cache hit. Prefetch is best-effort — a failed prefetch is silently dropped and the real navigation loads and runs everything normally.

## Hooks

### useRouter

Access the router instance from any component inside a `RouterProvider`:

```ts
function useRouter(): Router
```

```tsx
import { useRouter } from '@pyreon/router'

function MyComponent() {
  const router = useRouter()

  const goHome = () => router.push('/')
  const goBack = () => router.back()
  const isLoading = () => router.pending()

  return (
    <div>
      <button onClick={goHome}>Home</button>
      <button onClick={goBack}>Back</button>
      {isLoading() && <span>Loading...</span>}
    </div>
  )
}
```

Throws if called outside a `RouterProvider`.

### useRoute

Access the current resolved route as a reactive signal:

```ts
function useRoute<TPath extends string = string>(): () => ResolvedRoute<ExtractParams<TPath>>
```

Web only. On iOS and Android, read the parameters of the path with `const { id } = useParams()`.

```tsx
import { useRoute } from '@pyreon/router'

function Breadcrumb() {
  const route = useRoute()

  return (
    <nav>
      <span>{route().path}</span>
      {Object.entries(route().query).map(([k, v]) => (
        <span>
          {k}={v}
        </span>
      ))}
    </nav>
  )
}
```

**With typed params:**

```tsx
function UserProfile() {
  const route = useRoute<'/user/:id'>()

  return <p>User ID: {route().params.id}</p>
  // route().params.id is typed as string
}
```

The resolved route includes:

```ts
interface ResolvedRoute<
  P extends Record<string, string> = Record<string, string>,
  Q extends Record<string, string> = Record<string, string>,
> {
  path: string // The matched path (without query or hash)
  params: P // Extracted route params
  query: Q // Parsed query string
  hash: string // Hash fragment (without #)
  matched: RouteRecord[] // All matched records from root to leaf
  meta: RouteMeta // Merged metadata from all matched records
}
```

**`path` is the address as you read it** (since 0.63), in one form for every way to write it: `/café` for `/caf%C3%A9`, `/about` for `/%61bout`. So a guard that compares `to.path` reads the names that decide which page is shown. It is still an address you can use in a link: a space and signs such as `/`, `?`, `%`, `<` and `"` in a name stay escapes (`/a%20b`, and `%2F` for a slash). A slash at the end is as `trailingSlash` says. To protect a page, put the guard on its route: it then needs no comparison at all.

### useNavigate

Returns a navigate function. It calls `router.push(path)`; use `useRouter().push` directly when you need the returned `NavigationResult`.

```tsx
import { useNavigate } from '@pyreon/router'

function CheckoutButton() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/checkout')}>Check out</button>
}
```

At a sign-out, clear before you navigate: `await resetScope('user')` drops loader data, the loader cache and prefetches with everything else of the user. See [Signing out](/docs/guides/signing-out).

### useParams

Returns the current route's params as a plain object. It is a **snapshot** read at call time (it reads `currentRoute()` once), so calling it in component setup does not track later param changes — use `useRoute()().params` inside a reactive scope for that.

```tsx
import { useParams } from '@pyreon/router'

function UserPage() {
  const { id } = useParams<{ id: string }>()
  return <h1>User {id}</h1>
}
```

### useSearch

The search of the current page as the [`search`](#search) of its route reads it: checked, typed and reactive. Web only. On iOS and Android, use [`useUrlState`](/docs/url-state).

```ts
function useSearch<S>(): () => InferSearch<S>
```

```tsx
import { useSearch } from '@pyreon/router'

function OrdersPage() {
  const current = useSearch<typeof search>()

  return (
    <div>
      <p>Query: {current().q}</p>
      <p>Page: {current().page}</p>
    </div>
  )
}
```

The type parameter is the schema or the function (`typeof search`), or the plain type of the result. The accessor gives the same object until a value changes. Without a `search` on the route it gives an empty object; the text of the address is `useRoute()().query`.

It only reads. To write, see [Search](#search).

### useIsActive

Returns a reactive boolean for whether a path matches the current route. Useful for custom active-state styling outside of `Link`.

```ts
function useIsActive(path: string, options?: { exact?: boolean }): () => boolean
```

```tsx
import { useIsActive } from '@pyreon/router'

function NavItem(props: { to: string; label: string }) {
  const isActive = useIsActive(props.to)

  return (
    <a href={props.to} class={isActive() ? 'nav-item active' : 'nav-item'}>
      {props.label}
    </a>
  )
}
```

Matching is segment-aware: `/admin` matches `/admin/users` (prefix) unless `exact` is set, but never matches `/admin-panel`. Pass `{ exact: true }` to require an exact path match.

### useBlocker

Register a navigation blocker to prevent the user from leaving a page:

```ts
function useBlocker(fn: BlockerFn, options?: BlockerOptions): { dispose(): void }

type BlockerFn = (to: ResolvedRoute, from: ResolvedRoute) => boolean | Promise<boolean>

interface BlockerOptions {
  // Tab close / reload prompt. Default: ask `fn` (see below).
  beforeUnload?: boolean | (() => boolean)
}
```

Return `true` (or resolve to `true`) to block navigation.

The blocker also covers closing or reloading the tab: the browser shows its "Leave site?" prompt only when a blocker says to block. On that event the blocker is called synchronously with the current route as both `to` and `from`. The browser cannot wait for a Promise, so a blocker that returns one counts as blocking; give such a blocker `beforeUnload: () => isDirty()`. `beforeUnload: false` never prompts and `beforeUnload: true` always prompts while the blocker is active.

```tsx
import { useBlocker } from '@pyreon/router'

function Editor() {
  const dirty = signal(false)

  useBlocker((to, from) => {
    if (!dirty()) return false
    return !window.confirm('You have unsaved changes. Leave anyway?')
  })

  return <textarea onInput={() => dirty.set(true)} />
}
```

The blocker is automatically removed when the component unmounts. To remove it earlier, call `dispose()` on the object that `useBlocker` returns.

### onBeforeRouteLeave

In-component guard called before the user leaves the route that the component belongs to. Since 0.62 it follows the [same rule as `beforeLeave`](#guard-execution-order): in a layout, or a part of one, it is called when the layout is left, not for another page inside it that keeps the layout. A new query or hash alone calls it only when the route has a `loaderKey` that reads the query. In a component outside every `<RouterView>` it is called whenever a page is left:

```ts
function onBeforeRouteLeave(guard: NavigationGuard): () => void
```

```tsx
import { onBeforeRouteLeave } from '@pyreon/router'

function EditorPage() {
  onBeforeRouteLeave((to, from) => {
    if (hasUnsavedChanges()) {
      return false // cancel navigation
    }
  })

  return <div>...</div>
}
```

Returns an unregister function. Automatically cleaned up on component unmount.

A navigation asks every call of `onBeforeRouteLeave` on the page once. Since 0.62 that also holds in a component of a compat layer (React, Preact, Vue, Solid, Svelte) whose body runs again meanwhile: the guard stays registered, and the function of the last run is asked. A call that is new in that run is asked, too.

### onBeforeRouteUpdate

In-component guard called when the route changes but the component is reused (e.g., `/user/1` to `/user/2`):

```ts
function onBeforeRouteUpdate(guard: NavigationGuard): () => void
```

```tsx
import { onBeforeRouteUpdate } from '@pyreon/router'

function UserProfile() {
  onBeforeRouteUpdate(async (to, from) => {
    // Confirm before switching to a different user
    if (to.params.id !== from.params.id) {
      const ok = window.confirm(`Switch to user ${to.params.id}?`)
      if (!ok) return false
    }
  })

  return <div>...</div>
}
```

## Navigation

### Programmatic Navigation

The router provides several navigation methods:

```ts
const router = useRouter()

// Navigate by path
await router.push('/user/42')

// Navigate by name with params
await router.push({ name: 'user', params: { id: '42' } })

// Navigate by name with query
await router.push({ name: 'search', query: { q: 'pyreon' } })

// Replace current history entry (no new entry in browser history)
await router.replace('/new-path')

// Replace with named route
await router.replace({ name: 'user', params: { id: '42' } })

// Go back / forward / arbitrary delta
router.back()
router.forward()
router.go(-2) // go back 2 steps
router.go(1) // same as forward()
```

**Named navigation:**

Named routes avoid hardcoding paths. Give routes a `name` and navigate with an object:

```ts
const routes = [
  { path: '/user/:id', component: UserPage, name: 'user' },
  { path: '/user/:id/posts/:postId', component: PostPage, name: 'post' },
]

// Navigate by name
router.push({ name: 'user', params: { id: '42' } })
// => /user/42

router.push({ name: 'post', params: { id: '42', postId: '7' } })
// => /user/42/posts/7

// With query params
router.push({ name: 'user', params: { id: '42' }, query: { tab: 'posts' } })
// => /user/42?tab=posts
```

If a named route does not exist, the router logs a warning and navigates to `/`.

**Navigation is async — and reports what it did:**

`push()` and `replace()` return promises that resolve after all guards, loaders, the code of a [`lazy()`](#lazy-loading) page, and the navigation commit have completed — with a `NavigationResult` telling you what happened:

```tsx
async function handleLogin() {
  await authenticate()
  const result = await router.push('/dashboard')
  // 'committed'  — the route (or a redirect it chained into) is now current
  // 'cancelled'  — a blocker / guard / middleware refused the navigation
  // 'superseded' — a newer navigation started while this one was in flight
  if (result !== 'committed') showToast('Navigation was blocked')
}
```

Callers that ignore the value keep working — `await router.push(...)` still settles exactly when the navigation settles.

**Security:**

The router blocks `javascript:` and `data:` URIs in navigation targets. Attempting to navigate to such a URI logs a warning and redirects to `/`.

```ts
router.push('javascript:alert(1)') // blocked, navigates to /
router.push('data:text/html,...') // blocked, navigates to /
```

#### When the browser refuses the address

Browsers limit how often a page may write its history (Safari: 100 times in 10 seconds). A navigation the browser refuses to record still commits: the page changes, `afterEach` runs and the call resolves. The address follows with the next write the browser accepts. A refused `push()` has no history entry, so Back skips that page and shows the page of the entry it goes to, in hash mode too. Development logs one warning; debounce whatever changes the URL that often.

### Navigation Guards

Guards run before navigation commits and can cancel, redirect, or allow navigation.

#### Guard Execution Order

Since 0.62, every navigation runs its steps in this order:

1. **`beforeLeave`** of each route record that is left, parent first
2. **Global guards**: the `beforeEach` option, then those added with `router.beforeEach()`. `onBeforeRouteLeave` and `onBeforeRouteUpdate` are added this way too
3. **Each matched record, parent first**: its `middleware`, then its `beforeEnter`
4. **The loaders**

The first step that refuses ends the navigation, and nothing after it runs. So no step of a route runs before the app's own guards let the visitor through, and no step of a child before its parent did. The order is the same for `push()` and `replace()`, for Back and Forward, for the first page, on the server and for a data request. On iOS and Android it is steps 2 and 3, without `middleware`.

A **record is left** when the new page does not match it, matches it with another value of a path param of its own, or builds its view anew. Everything inside a record that is left is left too:

| Navigation | Asked |
| --- | --- |
| `/teams/1/board` to `/` | the layout of the team, then the board |
| `/teams/1/board` to `/teams/1/members` | the board. The layout stays |
| `/teams/1/board` to `/teams/2/board` | the layout of the team, then the board |
| `/users/1` to `/users/2` | the page of the user |
| only a new query or hash | nobody, except a record whose `loaderKey` reads the query |

A layout stays as long as its key stays. With a `loader` the key holds all params of the address, or what `loaderKey` returns: a layout at `/teams` whose loader has no `loaderKey` is built anew, and so asked, when `/teams/1` becomes `/teams/2`. With `loaderKey: () => 'teams'` it stays. A record is asked for another value of its own param even when its key stays.

Who is on the screen and goes away is asked, once in a navigation (a redirect starts a new one):

- When a loader or a guard answers `notFound()`, or a loader fails and its route has an `errorComponent`, that page can take down what the address itself would have kept. Who goes for it is asked before it shows. After a no the address, the page and its data stay.
- As long as no page has been shown, nobody is asked. So the first page always gives way: to its not-found page, or to the page a guard sends the visitor to. A page that the server rendered is on the screen from the start. Without a `<RouterView>`, in a test for example, the page of a navigation counts as shown, and the address the router starts with does not: `await router.push('/form')` first, then the navigation that `beforeLeave` is asked about.
- A route that shows its error, because its code or its data did not come, is not there to be asked. The layouts around it are.
- `revalidate()` is no navigation, and asks nobody.
- With [tabs](#tab-stacks), the new page is compared with the page of the active tab. So a page is asked when another tab opens, although its view stays, and not again when a later navigation replaces it in its own tab.

`onBeforeRouteLeave` follows the same rule for the record in whose component it is called. A layout that wants a say about every page inside it asks in a global `beforeEach`. `beforeLeave` runs on the web only.

**A global guard does not see what a route's steps write**, because it runs before them. That holds for any shared state: a store, a signal, a module variable. Load what the guard needs in a global guard as well:

```ts
const router = createRouter({
  routes,
  beforeEach: [
    async () => void (await loadSession()), // fills the session store
    (to) => (useSession().store.isSuspended() && to.path !== '/suspended' ? '/suspended' : true),
  ],
})
```

A check of what a route's own step loads belongs behind that step, in the same record: `middleware: [loadProject, checkProject]`. So does one of a parent: its `beforeEnter` runs before the `middleware` of its child, so it does not see what the child loads.

A global guard also runs for a navigation that a step of the route refuses. What counts visits or marks a page as seen belongs in `afterEach`, which runs after every page that is shown, since 0.64 after the first one too.

`export const middleware` in a route file of Zero runs on the server, in front of the router and so before all of these steps.

#### What a guard returns

| Returned value | `beforeEnter`, `beforeEach`, `onBeforeRouteUpdate`, `middleware` | `beforeLeave`, `onBeforeRouteLeave` |
| --- | --- | --- |
| `true`, or nothing (`undefined`) | The navigation continues | The navigation continues |
| `false` | It is cancelled | It is cancelled |
| A string | It redirects to that path | It redirects to that path |
| Throws `redirect('/login')` | It redirects to that path | It redirects to that path |
| Anything else (`null`, `0`, an object) | It is cancelled, and `onError` receives an `Error` (without an `onError`, the console) | It continues |

In development the last row also prints a warning, once per guard and route. It names the route's pattern and the type of the value, never the path or the value itself.

A guard opens a route only by saying so. `beforeEnter: () => session()` therefore does not let anyone in: a session object is not an answer, and neither is `null`. Say what the check means:

```ts
beforeEnter: async () => ((await session()) ? true : '/login')
```

Leaving a page is no access decision, so there an unknown value does not hold the visitor back: `beforeLeave: () => dataLayer.push(event)` returns a number, and the navigation continues.

The table is the same for the first navigation, the server render and the data request.

`redirect('/login')` and `return '/login'` do the same, on every navigation in the browser too, also in a route's own `redirect` function (Since 0.63). It throws, so it also ends a guard from inside a function that the guard calls. On the server it keeps its status: `redirect('/login', 303)` answers 303.

```ts
async function requireUser() {
  const user = await session()
  if (!user) redirect('/login')

  return user
}

beforeEnter: async () => (await requireUser()).isAdmin || '/'
```

In a `try`/`catch` of your own, throw it on: `if (isRedirectError(error)) throw error`.

#### The initial navigation

The first URL a router resolves — a deep link, a reload, the URL an SSR request asked for — goes through the guards too, exactly as Vue Router's initial navigation does. A guarded route reached by typing its URL is gated the same as one reached with `push()`.

- `from` is a START route with no `matched` records, so no `beforeLeave` runs. Route `redirect`, the global guards, `middleware` and `beforeEnter` all run, in the [order above](#guard-execution-order).
- A redirect REPLACES the deep link (it never adds a history entry). On the server it becomes an HTTP redirect: `preloadRoute(router, url)`, which every SSR/SSG host calls before rendering, throws the same `redirect()` a loader does.
- While the guards are pending, and after they cancel, `<RouterView>` renders nothing of the route, so guarded content never reaches the DOM. `currentRoute()` (and `useRoute()`) then exposes the URL (path, params, query) but no `matched` records and no `meta`, so an app shell outside `<RouterView>` (a document title, a breadcrumb) never shows a refused route's title. A route with guards, middleware, a `redirect` or a lazy `search` is hidden this way from the moment the router is created; guards added with `router.beforeEach()` afterwards hide it once the initial navigation starts. When a navigation commits, the gate opens in the same update that moves the path, so no reader sees the gate open on a refused route. A cancelled deep link has no previous route to stay on: see [a first page that is refused](#a-first-page-that-is-refused).
- The guards run on the server **and** on the client. A guard that returns `false` or a path on the server gates the SSR HTML.
- A guard or route `middleware` that **throws** on the server **fails closed**. The request answers with the host's error response (HTTP 500 with a generic body and `Cache-Control: no-store`, reported to `onError`). No loader runs, and neither the route's markup, its head tags nor its loader data is sent. A throw says nothing about the visitor: the auth service may be down, or the guard has a bug. `redirect()` and `notFound()` throw as well, but they are answers, not failures. On the client any other throw cancels the navigation and is reported through `onError` (and the dev console), once; on the first navigation the route shows its error state (never a blank page). A stale chunk is the exception: zero emits a lazy page's `guard` export as a thunk over the page's dynamic import, and after a deploy that chunk is gone, so the target loads as a document instead (the server serves the new build and gates the URL itself); on the first navigation the page reloads once per path per minute. A lazy `loader` whose chunk is stale takes the same document load (a `revalidate()` reports it, keeps the data on screen and rejects); any other loader error is reported and the route commits without that data, as before. A route `middleware` throw is handled the same way on the client (a stale chunk loads the document, any other throw is reported and cancels).
- **The guard's SERVER answer gates both the page and its data.** The server runs a route's guards for a deep link (the SSR render) and for every client navigation to a route with a `serverLoader` (the data request to `/_pyreon/data`). What a guard returns on the server decides both:
  - `false` on the server: the answer is a 403 that no cache stores, with the app around an empty view, and the data request answers 403. The status of a stream is fixed when its first bytes leave: a boundary that fails later shows its fallback in a page that says 200. The client navigation is then cancelled **every time**, even for a visitor the client-side check would admit.
  - a path on the server: an HTTP redirect, and a redirect envelope for the data request.
  - a throw: 500 (see above).

  A guard that can only decide in the browser (it reads `window`, `localStorage` or a client-side auth store) must therefore **pass** on the server, and the data must be protected where the credentials are: in the `serverLoader` / `loader` (it receives the `request` and its cookies) or in route middleware. For the first page both run ([the first page of a server-rendered app](#the-first-page-of-a-server-rendered-app)). Two patterns, side by side:

  ```ts
  import { isServer } from '@pyreon/reactivity'
  import { redirect } from '@pyreon/router'

  // A. Decide where the request is: server route middleware (zero's
  //    `export const middleware`) reads the session cookie and gates the page,
  //    its data request and its actions alike.
  export const middleware = (ctx) => {
    // With a `base`, put it in the path: '/app/login'.
    if (!sessionOf(ctx.req)) return new Response(null, { status: 302, headers: { Location: '/login' } })
  }

  // B. The guard only knows browser state: it PASSES on the server and
  //    decides on the client. The server data is protected by the loader.
  beforeEnter: () => isServer || isLoggedInLocally() || '/login'
  export async function serverLoader({ request }) {
    const user = await sessionUser(request)
    if (!user) redirect('/login')
    return loadAdminData(user)
  }
  ```

  With pattern B the page MARKUP is server-rendered for any visitor who asks (and can be stored by ISR or a CDN), so it must not contain protected content: put what is protected in the loader's data, which the loader withholds.

  `!isServer && isAdmin()` (deny on the server) keeps the page out of the server HTML, but it also makes the route's server loader unreachable by client navigation (403 every time). Use it only for a route without a `serverLoader`.
- **`from` on a data request is advisory.** The client sends a `from` with the data request, and the server's guards receive it as `from` (an absent or unresolvable `from` is the START route). The client's OWN guards still see `from` = the current route on a replace of the current URL, so a wizard guard like the one above also bounces a replace-in-place on the client (`router.replace('/step2')` while on `/step2`); revalidate with `router.revalidate()` instead. A navigation to another location sends the route it leaves; anything that reloads the route already on screen (`router.revalidate()`, zero's `<Form revalidate>`, a replace of the current URL, the SPA cold start) sends the `from` of the navigation that committed the current route, or none; after a guard redirect A → B, B's `from` is the route on screen when the navigation to A started. The data request carries the page's path and query exactly as the address bar has them (repeated keys such as `?tag=a&tag=b`, a bare `?flag`, the spelling), and the same for `from`; zero's endpoint hands the server loader a `request` whose URL is the page's, with the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load of the same URL. A custom host passes it as `runServerLoaders(router, path, request, { from })`, called synchronously right after `createRouter` (the initial navigation starts on the next microtask; a later `from` is ignored, with a dev warning). Anyone can send any `from`, so a guard may use it for navigation UX only (a wizard step: `from.path === '/step1' || '/step1'`), never for an access decision. It never changes which loaders run.
- **A guard that navigates instead of returning a path** (`router.push('/login'); return false`) is answered on the server as a redirect to where it navigated, after the navigation it started has run (inside the request: nothing keeps running after the answer). The abandoned route renders nothing and none of its loaders run. A chain of such navigations past the redirect cap fails the request (500, `no-store`). Return the path instead.
- **A guard or route middleware that throws `notFound()` renders the app's not-found page inside the layouts above it (#5114).** The page is found as for a loader's `notFound()` (the nearest `notFoundComponent`, zero's `_404`, of the route's own layouts, shown inside them), here only among the layouts above the record that denied. Since 0.63 that is also so for a route group, which has the same path as what is around it: when a group with a `notFoundComponent` of its own denies, the one above the group renders. A catch-all route is not chosen. A denied navigation is ONE run: every guard and middleware step runs at most once, on the server, on the data endpoint and in the browser alike, and the step that denied never runs again. **A page that is not found keeps the layouts of the records that let it through**, and nothing else of the route: when an earlier step of the denying record ran, a step of an approved record that is not one of the page's layouts, or another global guard before one that denies, the answer is the bare 404 (in the browser, a cancelled navigation). To get the page, load the data in the route's loader (it never runs for a refused route) and refuse in the route's first step: its `middleware` runs before its `beforeEnter`. An approved layout between the page and the refusing route that has steps of its own needs its own `notFoundComponent`, so the page renders inside it. Development logs the reason once per route. What the page's own layouts' steps and the global guards that let the route through wrote stays, middleware data (`ctx.data`) included, and so does what the denying step itself wrote before it threw. So call `notFound()` before you write to a store or to `ctx.data`. When a global guard denied, the global guards after it run once for the page, with the not-found route as `to` (`to.isNotFound` is `true`). Of those, a redirect is followed (one to the URL being asked for would loop, so it gives the bare denial), and a cancel or a second `notFound()` refuses the page: the denial stays bare, the server's bare 404 with `private, no-store` and a cancelled navigation in the browser. A thrown error (sync or async) is the navigation's error, as on any route: the server answers 500 and the browser reports it to `onError`. Nothing of the denying route or below renders: not its layout, its not-found page, its meta or its loaders (the loaders of the layouts above it run). It is not reported to `onError` (it is not an error).
  - **Who passes it:** It takes the router option `guardNotFound`. On a server, `guardNotFoundPages()` from `@pyreon/router/guard-not-found`; in a browser, `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`, which loads the page selection on the first denial that happens in the browser (hydrating a page the server rendered does not need it, so a guard-less app's first-load JS does not carry it). `@pyreon/server` (`createHandler`, and `startClient` lazily) and zero (server render, dev server, data endpoint, and its browser client lazily) pass them for you; a hand-built SPA or SSR setup passes them to `createRouter` itself. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page (a browser router without it still hydrates a page the server sent). The chunk loads with a route chunk's retries; if it still cannot load, the navigation fails as on a route chunk: a stale deploy loads the target as a document (once per path), any other failure is reported to `onError` and cancels, and the next denial tries again; a navigation that starts while it loads wins. On the first load of a page the refusal does not wait for that code: the page the server sent leaves the screen as soon as the guard has answered, the not-found page appears when its code is there, and when it cannot load, the route's error state shows and the failure is reported (no reload).
  - **Mixed versions:** the server HTML and the client JS must come from the same router version. HTML from a server with this page and JS from an older router (a CDN serving a stale client bundle) renders blank, because the old client does not know the blob's `__pyreonNotFound` path; the same-version pair always hydrates.
  - **In the browser** a client navigation renders the page in place: the URL moves as on any navigation (`replace()` keeps the entry), with no document load, in every router mode. The first navigation of a client-rendered app does the same. A browser hydrating the page the server sent runs none of the denied route's steps: middleware runs again in the browser on hydration, as on every page (only the not-found page's own layouts' middleware, once; that is how `ctx.data`, never sent to the browser, reaches it); a guard does not. So when the denier overwrote a store value an earlier middleware wrote, the server HTML shows the denier's value and the hydrated page the middleware's, the same drift any page has from middleware that writes on every run (#5350).
  - **On the server** the page answers status 404 with `Cache-Control: private, no-store`, and the store state it sends is what the global guards, the page's layouts' steps and the denying step wrote; the denied route's loaders never run, the page's run once. SSG does not pass the value, so the path is not prerendered, as before. The loader-data blob carries the path the page was looked up for, and a hydrating browser resolves it with the same resolver. The blob is page text: a hand-edited one can only make that browser render another not-found chain of the app, without data.
  - **A client navigation whose server guard denies:** the data request answers 404 with the page the server chose and its server-loader data. The browser uses it only when its own guards chose the same page; otherwise (only the server's guard denies) the navigation is cancelled, as before.
  - **Limits** (a bare `404 Not Found` with `Cache-Control: private, no-store` on the server, a cancelled navigation in the browser): something else of the route had run before the denial (see above); an app with no not-found page above the denier; a global `beforeEach` that denies when the not-found page sits on the root layout. Put the `notFoundComponent` on a layout above the guarded one; for a global guard, deny with a `beforeEnter` on the guarded layout instead. A `notFoundComponent` must be a component function: the lookup skips a `lazy()` value everywhere, so it gives the bare 404 too.
  - A loader's `notFound()` is different: the denied route's own layouts render (see `notFound()` below).

  On a CLIENT navigation, route middleware that throws is handled like a throwing guard: the navigation is cancelled (`push()` resolves `'cancelled'`) and the error is reported (`onError`, the dev console; on the first navigation the route's error state); a middleware's `notFound()` renders the not-found page as above, and its `redirect()` is followed, as a path it returns.
- The single-fetch data endpoint (`runServerLoaders`, zero's `/_pyreon/data`) runs the target route's guards and middleware before any `serverLoader`, after loading the route's lazy `search` (so guards and loaders see the checked search): a cancel answers 403, a redirect answers the redirect, a throw answers a JSON 500, and a chunk of the `search` that fails answers a JSON 500 (`{ kind: 'prepareError' }`) with no guard and no loader run. On the client, a 403 or 404 data answer without `document` cancels the navigation (except a guard's not-found page the browser chose too, see above), a `{ document: true }` answer (a middleware's own page) loads the page as a document, and any other failure rejects `push()` without committing. The endpoint is reachable directly, so a route's server data is gated by the same guards as its page. `runServerLoaders` throws when its router was created at a different URL than the path it serves. In development, a guard that cancels a data request logs a warning once per route.
- Register guards before you mount. Options (`beforeEach: [...]`) and `router.beforeEach()` calls made right after `createRouter` are included; a guard added after the first `<RouterView>` mounts misses the initial navigation. A guard counts for navigations that start after it was registered.
- An app with no guards renders on the first pass exactly as before — nothing is deferred. With guards, hydrate after `await router.preloadComponents(location.pathname + location.search)`: it loads the route's components and waits for the initial navigation's guards, so the first client render matches the server's and hydration adopts its nodes (hydrating earlier renders an empty `RouterView`, and the page is built again). Until then the server's markup stays on screen and no component of the route runs; a guard that refuses or redirects in the browser never runs the refused page. `@pyreon/zero` and `@pyreon/server`'s `startClient` already do this.

#### A first page that is refused

`false` means "stay where you are". On the first page there is no such place, so return where to go: `'/login'`. When a guard or route middleware refuses it all the same (Since 0.63):

- **Nothing is on the page yet** (a client-only app): `<RouterView>` shows the route's `errorComponent`, or a short message, inside the rest of your app.
- **The server's HTML is on the page** (the guard refuses in the browser only): `@pyreon/zero` and `startClient` of `@pyreon/server` leave it as the server sent it. Its links and forms work as in any document. No component, effect or loader of the app runs, until a navigation has a page to show.
- **The server refused it as well** (a 403 with your app around an empty place): the app starts and shows the `errorComponent` or the message in that place.

A navigation that starts before the guards of the first page have answered, and is refused or fails, changes nothing about that page: its guards are asked again, and it shows. The server's page stays as it is meanwhile, with what the visitor typed into it, also while its data is still on the way.

It is the same when a redirect leads to a page that is refused. Development names the page in the console. `onError` is not called: a refusal is no error.

To say no on the page itself, give the route an `errorComponent`:

```tsx
{
  path: '/reports',
  component: Reports,
  beforeEnter: () => canSeeReports(),
  errorComponent: () => <p>You cannot see the reports. <a href="/">Go to the start page</a></p>,
}
```

A step that sends the browser to another site returns the address: `return 'https://login.example.com'`. The router goes there, and shows nothing on the way. A step that calls `location.assign()` and returns `false` has refused the page, so the message can show until the other page is there.

#### Global Guards

```ts
// Before each navigation
const removeGuard = router.beforeEach(async (to, from) => {
  // Check authentication
  if (to.meta.requiresAuth && !isAuthenticated()) {
    return '/login' // redirect to login
  }
  // return undefined or true to allow
  // return false to cancel
})

// Remove the guard later
removeGuard()
```

```ts
// After every page that is shown, since 0.64 after the first one too (cannot cancel or redirect)
const removeHook = router.afterEach((to, from) => {
  analytics.trackPageView(to.path)
})

removeHook()
```

Guards can also be declared with the routes. They run before any registered with `router.beforeEach()` and before every step of a route, and this is the form that also crosses to iOS and Android, where there is no imperative registration:

```ts
const router = createRouter({
  routes,
  beforeEach: [(to) => to.path !== '/admin' || isAdmin()],
  afterEach: [(to) => analytics.trackPageView(to.path)],
})
```

`afterEach` hooks run after every page that is shown in the browser. Since 0.64 that includes the first page: they run once for it, when it is mounted or taken over from the server's HTML, and never on the server. They receive the `to` and `from` resolved routes and cannot affect the navigation. The first page comes from no page, so `from.matched` is empty then, also when a guard has sent the visitor to another page. The first page counts as shown when a `<RouterView>` shows it: in an app without one, or when a layout has none for its page, the hooks run for navigations only. Errors thrown in `afterEach` hooks are caught and logged.

#### Per-Route Guards

```ts
const routes = [
  {
    path: '/admin',
    component: AdminLayout,
    beforeEnter: (to, from) => {
      if (!isAdmin()) return '/unauthorized'
    },
    beforeLeave: (to, from) => {
      if (hasUnsavedChanges()) return false // cancel navigation
    },
  },
]
```

**Multiple guards per route:**

```ts
{
  path: "/admin/settings",
  component: AdminSettings,
  beforeEnter: [
    // Guard 1: check auth
    (to, from) => {
      if (!isAuthenticated()) return "/login"
    },
    // Guard 2: check role
    (to, from) => {
      if (!isAdmin()) return "/unauthorized"
    },
  ],
}
```

#### Redirect loops

Return the path from a guard. Do not call `push()` in it: in the browser, a `push()` after an `await` is not stopped when it loops.

```ts
beforeEnter: () => (isSignedIn() ? true : '/login')
```

Then two guards that send the visitor to each other cannot loop forever: in the browser, the router stops after 10 redirects in a row. On the server, each returned path is an HTTP redirect, and the visitor's browser stops such a loop itself. The same is true for a route's `redirect`, for middleware, and for a loader that throws `redirect()`.

| Where | What is stopped | What happens |
| --- | --- | --- |
| In the browser | More than 10 returned redirects in a row | The navigation is cancelled, and `onError` receives an `Error` |
| In the browser | Steps that call `push()` or `replace()` directly, more than 10 inside one another | That `push()` rejects with an `Error`. The visitor stays on the last page, and the app keeps working |
| On the server | Steps that start navigations with `push()` or `replace()`, more than 10 in a row | The request fails: `renderPage` and `preloadRoute` reject, the page answers 500 with `Cache-Control: no-store`, and `runServerLoaders` returns `{ kind: 'guardError' }` |

A step is a guard, middleware, a loader, a `redirect` function or `afterEach`.

**In the browser, a `push()` after an `await` or from a timer is not stopped.** The router cannot tell it from a visitor who clicks fast. In development, the console warns once when 500 navigations have started and none has reached its page. An async guard can return its path too, and then the limit of 10 applies.

Normal use never reaches a limit: a navigation for every key typed in a search field, `replace()` calls from a slider, or a second click on a link while its page loads.

#### Async Guards

Guards can be async. The router awaits each guard before proceeding. If a newer navigation starts while guards are running, the current navigation is cancelled (stale generation detection).

```ts
router.beforeEach(async (to, from) => {
  // Async check
  const allowed = await checkPermission(to.path)
  if (!allowed) return '/forbidden'
})
```

#### Navigation Guard Types

```ts
type NavigationGuardResult = boolean | string | undefined | void

type NavigationGuard = (
  to: ResolvedRoute,
  from: ResolvedRoute,
) => NavigationGuardResult | Promise<NavigationGuardResult>

type AfterEachHook = (to: ResolvedRoute, from: ResolvedRoute) => void
```

## Data Loaders

Route loaders run before navigation commits, in parallel with sibling loaders. The result is accessible via `useLoaderData()` inside the route component.

A loader runs on every navigation, and for the page the app opens on: first the guards, then the loaders, then the page. When a server rendered that page, its data came with it, and the loaders do not run again in the browser.

```ts
const routes = [
  {
    path: "/users",
    component: Users,
    loader: async ({ params, query, signal }) => {
      const res = await fetch("/api/users", { signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    },
    errorComponent: UsersError, // shown if loader fails
  },
]

function Users() {
  const users = useLoaderData<User[]>()
  return (
    <ul>
      <For each={users} by={(u) => u.id}>{(u) => <li>{u.name}</li>}</For>
    </ul>
  )
}

function UsersError() {
  return <p>Failed to load users. Please try again.</p>
}
```

**`LoaderData<L>` derives the type from the loader itself**, so you don't have to write and maintain a second, hand-typed annotation that can drift from what the loader actually returns:

```ts
import type { LoaderData } from '@pyreon/router'

// routes/posts.tsx
export const loader = async () => ({ posts: await fetchPosts() })

function PostsPage() {
  const data = useLoaderData<LoaderData<typeof loader>>()
  // data(): { posts: Post[] } — inferred from the loader's return type, not
  // hand-annotated, so a change to the loader's shape is a type error at
  // every consuming `useLoaderData<LoaderData<typeof loader>>()` call site
  // instead of a silent runtime mismatch.
}
```

`LoaderData<L>` is type-only (zero runtime bytes) — it unwraps an async loader's `Promise` return type (`L extends (...args: never[]) => infer R ? Awaited<R> : never`).

### LoaderContext

```ts
interface LoaderContext {
  path: string // Path of the page being loaded, without base, query and hash
  params: Record<string, string> // Route params
  query: Record<string, string> // Query string params. A route with a `search` gets `search` instead
  signal: AbortSignal // Aborted when the load is not needed any more
  request?: Request // The incoming HTTP Request — server-side runs only, undefined for CSR loaders
}
```

`path` is the page the loader runs for, the value a guard sees as `to.path`. Take everything that depends on the URL from the context: in the browser the previous page is still on screen while a loader runs, so `useRoute()`, `location` or zero's `useLocale()` answer for that page, and no context survives an `await`. Reading `path` makes it part of the loader's cache key. A page's loader is not affected, but a **layout's** loader that reads it runs again on every page below the layout; give that route a `loaderKey` when it needs only a part of the path:

```ts
// the layout's data depends on the locale prefix only
loaderKey: ({ path }) => extractLocaleFromPath(path).locale
```

**What makes a loader run again.** A loader runs again when its cache key changes, also when it never reads the part that changed. On a route with a `search` the key holds the checked `search`. On a route without one it holds the whole query, so any change of the query counts; with `createRouter({ loaderKeys: queryReadKeys() })` only the parameters the loader reads count. A `loaderKey` decides alone: `loaderKey: ({ params }) => params.id` leaves both out.

The `signal` is crucial for cancellation: if the user navigates away before the loader finishes, the signal is aborted. For the loaders of `revalidate()` and of `staleWhileRevalidate`, that is when the other page shows; the loader of a layout that stays goes on. Always pass it to `fetch()` and other async operations.

`request` is populated when the loader runs **during SSR** (via `preloadRoute(router, path, request)` or `prefetchLoaderData(router, path, request)`) AND for **serverLoaders run by the data endpoint** on client-side navigations — it is `undefined` for an isomorphic `loader` running in the browser. This lets a server loader read cookies and headers, and decide on a `redirect('/login')` *before* the layout renders:

```ts title="src/routes/account.server.ts"
import { type LoaderContext, redirect } from '@pyreon/router'

export const serverLoader = ({ request }: LoaderContext) => {
  const cookie = request?.headers.get('cookie') ?? ''
  const sid = cookie.match(/(?:^|; ?)sid=([^;]+)/)?.[1]
  if (!sid) redirect('/login')

  return loadSession(sid)
}
```

Such a file belongs to [zero](/docs/zero), which runs it on the server for a click, too. On a route record that you write yourself, use `loader`: in the browser the router does not run a `serverLoader`. A `loader` runs there without a `request`, so this check would send every visitor to `/login` on a click. [Who is signed in](#who-is-signed-in) shows a `loader` that works on both sides.

**Reading `request` makes the page per-visitor.** `request` is an accessor: reading it (destructuring `{ request }` or spreading the context included) counts as reading `currentRequest()` from `@pyreon/server`. During a page render that marks the request per-visitor: the response gets `Cache-Control: private` and `x-pyreon-per-visitor: locals`, and ISR neither stores nor serves the page, whatever its `cacheKey`, because the loader's data can depend on what this visitor sent. Even `new URL(request.url)` counts, so read `params` and `query` for the URL. A loader that never reads `request` leaves its page cacheable. To gate an ISR page on the visitor and keep it cached, decide in route middleware (zero runs it in front of the cache, for every request). Code that copies a loader context must copy its property descriptors (`Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))`), not spread it.

### Loader Behavior

- **Parallel execution:** All loaders in the matched route stack run in parallel via `Promise.allSettled`.
- **Cancellation:** When a new navigation starts, the previous navigation's AbortController is aborted. Loaders that check `signal.aborted` or pass `signal` to `fetch()` will be cancelled.
- **A failed preparation step never commits:** a route's lazy `search` is retried like a lazy component (3 retries, 500 ms / 1 s / 2 s); when it still fails, the navigation is cancelled, the route on screen stays and `onError` is called. When the FIRST navigation of a document fails this way before anything is on screen — the router's initial navigation, or a navigation to the same address that replaces it — the initial gate stays shut and SSR answers with an error. On the client the app hears of it exactly once, `isReady()` resolves, and `RouterView` renders the route's `errorComponent` (route props, `error`, and a `reset` that reloads), else a default alert asking to reload, until a route commits: never a blank page and never the guarded content. A stale chunk after a deploy leaves the SPA instead: on a navigation the target loads as a document (a reload when the URL is already on screen, fragment kept); on the first navigation the page reloads once per path per minute, and a reloaded page that still fails reports as above. Blockers run before the preparation step, when a lazy `search` has not read the address yet.
- **What the route shows:** Its page when the loader has loaded, also when it returned nothing (`data()` is `undefined` then). Its `errorComponent` when the loader failed; without one, the page with `undefined` data. Its `pendingComponent` only while the loader of the first page runs.
- **A page from the server without its data:** When the inline script with the data was blocked or dropped on the way, the router loads the data in the browser. With `startClient` the server's markup stays on screen meanwhile and hydrates then. It does not react before that, so give a loader that can hang a time limit: `signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])`.
- **Data cleanup:** Loader data for routes no longer in the matched stack is pruned after each navigation.
- **Remounting:** the page is remounted when its matched route, its params or its explicit `loaderKey` change (without one: path + params; the default CACHE key's search part does not remount). A query- or hash-only navigation keeps it mounted and, under the default key, re-runs only the loaders that read a parameter that changed. Data that changes while the page stays mounted (a query-only navigation, `router.revalidate()`, `staleWhileRevalidate`, `gcTime: 0`, a server loader) reaches the page in place: `useLoaderData()` returns an accessor, so read `data()` inside JSX, an `effect` or a `computed`. A value read once in the component body does not update.

```tsx
// A search page that keeps its input focused while its server loader re-runs per keystroke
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

### Loaders with Route Params

```ts
const routes = [
  {
    path: "/user/:id",
    component: UserProfile,
    loader: async ({ params, signal }) => {
      const res = await fetch(`/api/users/${params.id}`, { signal })
      return res.json()
    },
  },
  {
    path: "/search",
    component: SearchResults,
    // The default loader key covers the query parameters the loader reads
    // (`q` here), so `/search?q=b` runs the loader again instead of serving the
    // cached `/search?q=a`, while `?q=a&utm_source=x` is served from the `?q=a`
    // entry. The page stays mounted; the new data arrives through `useLoaderData()`.
    loader: async ({ query, signal }) => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query.q ?? "")}`, { signal })
      return res.json()
    },
  },
]

function UserProfile() {
  const user = useLoaderData<User>()
  return <h1>{user().name}</h1>
}

function SearchResults() {
  const results = useLoaderData<SearchResult[]>()
  return (
    <ul>
      <For each={results} by={(r) => r.id}>{(r) => <li>{r.title}</li>}</For>
    </ul>
  )
}
```

### Nested Route Loaders

Each route in the matched stack can have its own loader. All loaders run in parallel.

```tsx
const routes = [
  {
    path: '/org/:orgId',
    component: OrgLayout,
    loader: async ({ params, signal }) => {
      const res = await fetch(`/api/orgs/${params.orgId}`, { signal })
      return res.json()
    },
    children: [
      {
        path: 'members',
        component: OrgMembers,
        loader: async ({ params, signal }) => {
          const res = await fetch(`/api/orgs/${params.orgId}/members`, { signal })
          return res.json()
        },
      },
    ],
  },
]

function OrgLayout() {
  const org = useLoaderData<Organization>()
  return (
    <div>
      <h1>{org().name}</h1>
      <RouterView />
    </div>
  )
}

function OrgMembers() {
  const members = useLoaderData<Member[]>()
  return (
    <ul>
      <For each={members} by={(m) => m.id}>{(m) => <li>{m.name}</li>}</For>
    </ul>
  )
}
```

### SSR Data Loaders

For SSR, preload the matched route before rendering, serialize its loader data into the HTML, and hydrate it on the client:

**Server:**

```tsx
import {
  createRouter,
  preloadRoute,
  serializeLoaderData,
  stringifyLoaderDataForScript,
} from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'

// In your SSR handler:
const { pathname, search } = new URL(req.url)
const router = createRouter({ routes, url: pathname + search })

// Resolve lazy route components AND run the matched loaders.
// `renderToString` is synchronous over the route tree, so a lazy page that
// was not preloaded renders empty.
await preloadRoute(router, pathname + search, req)

// Render the app
const html = await renderToString(<App />)

// Serialize loader data for client hydration. `stringifyLoaderDataForScript`
// escapes `<`, U+2028 and U+2029 so the data cannot break out of the <script>,
// keeps an own "__proto__" key an own key (a JS object literal would otherwise
// treat it as a prototype setter), and names the route when a loader returns a
// circular structure.
const loaderData = stringifyLoaderDataForScript(serializeLoaderData(router))

// Include in HTML response:
const page = `
<!DOCTYPE html>
<html>
  <body>
    <div id="app">${html}</div>
    <script>window.__PYREON_LOADER_DATA__=${loaderData}</script>
    <script src="/client.js"></script>
  </body>
</html>
`
```

**Client:**

```tsx
import { createRouter, hydrateLoaderData } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

const router = createRouter({ routes })

// Hydrate loader data so initial render uses server-fetched data
hydrateLoaderData(router, window.__PYREON_LOADER_DATA__)

mount(<App />, document.getElementById('app')!)
```

`serializeLoaderData` uses route path patterns as keys (stable across server and client). `hydrateLoaderData` populates the router's internal `_loaderData` map so the initial render uses server-fetched data without re-running loaders. Pass the global as it is: `hydrateLoaderData` applies only an object literal and returns `false` otherwise; the router then loads the data in the browser. On a page whose inline script was not written, markup with `id="__PYREON_LOADER_DATA__"` makes the global that element (named access on Window), which `?? {}` does not catch.

### Server loaders + single-fetch

A record can carry a `serverLoader` instead of a `loader` — a data loader that exists as a real function ONLY in the SSR module graph (zero emits it from the `.server.ts` sibling convention; client builds carry just the serializable `hasServerLoader` marker). On a client-side navigation to a chain with `hasServerLoader` records, the router's server-data client (`serverData()`, passed to `createRouter` or carried by the records; zero wires it) makes **ONE** fetch to the data endpoint (`dataEndpoint`, default `` `${base}/_pyreon/data` ``) for the whole matched chain — single-fetch, no per-record waterfall. The endpoint's worker calls `runServerLoaders(router, path, request)` server-side. A `redirect()` thrown from a server loader comes back as a JSON envelope at HTTP 200, which the client router turns into a navigation. See [Zero → Server Loaders](/docs/zero#server-loaders) for the file convention.

A chain with a `hasServerMiddleware` record and no server loader makes the same request. The answer brings no data; it says whether the server's middleware lets the visitor in, and nothing of the page is shown before it.

### Compiling loaders out

Defining `globalThis.__PYREON_ROUTER_LOADERS__` as `false` at build time removes the loader engine (cache, in-flight dedup, stale-while-revalidate, server-loader single-fetch) and the loader render path (pending components, link prefetch) from the bundle, about 3.2 KB gz. Leave it undefined and nothing changes. [@pyreon/zero](/docs/zero#router-loaders-are-compiled-out-when-unused) sets it automatically in production builds; any other Vite app can set it in `define` when none of its routes has a loader. With the flag `false`, loaders are skipped — define it only when you have none.

`globalThis.__PYREON_ROUTER_TITLES__` as `false` does the same for what hands a `meta.title` to the head (about 0.45 KB gz), for an app whose routes have no titles.

### redirect() — control-flow from inside a loader

Throw `redirect(url, status?)` inside a route loader to redirect the navigation **before** the layout renders. This is the canonical pattern for SSR-side auth gates and replaces the fragile `onMount + router.push('/login')` workaround under nested-layout dev SSR + hydration (which would briefly render the auth-gated layout before redirecting, leaking authenticated UI structure to anonymous users).

```tsx
import { redirect, type LoaderContext } from '@pyreon/router'

export const loader = async ({ request, path }: LoaderContext) => {
  const session = await readSession(request) // your own function: it reads the cookie
  if (!session) {
    throw redirect('/login?next=' + encodeURIComponent(path), 307)
  }
  return loadUser(session.userId)
}
```

Default status is `307` (Temporary Redirect, method-preserving). Use `301` for permanent redirects, `302` for legacy GET-coercing behavior.

**SSR-side**: `@pyreon/server`'s handler catches the thrown error and returns a real HTTP `302` / `307` `Location:` Response — no layout HTML leaks server-side.

**CSR-side**: the router's loader-runner catches the redirect and propagates as `router.replace(target)` with redirect-depth bookkeeping (max 10 hops, matches the route-record `redirect:` field).

**In your own `try`/`catch`**, let a redirect pass on. An `<ErrorBoundary>` needs nothing for it: redirects go through it.

```ts
import { isRedirectError, redirect, type LoaderContext } from '@pyreon/router'
import { getOrder } from './orders'

export const loader = async ({ params }: LoaderContext) => {
  try {
    const order = await getOrder(params.id ?? '')
    if (order.archived) redirect('/orders')
    return { order }
  } catch (err) {
    if (isRedirectError(err)) throw err // the router follows it
    return { order: null }
  }
}
```

`getRedirectInfo(err)` returns `{ url, status }` for further inspection. Most apps don't need to touch these — the framework handles redirects transparently — but they're available for advanced control flow.

**`LoaderContext.request`** is populated when a loader runs during SSR (via `preloadRoute(router, path, request)` or `prefetchLoaderData(router, path, request)`) AND for serverLoaders run by the data endpoint on client navigations; `undefined` for isomorphic loaders running in the browser. This lets server-side loaders read cookies / auth headers and decide whether to `redirect()` BEFORE the layout renders. Reading it makes the page per-visitor (see [LoaderContext](#loadercontext)).

### notFound() — "matched route, missing resource"

`notFound()` is the "the route matched but the resource doesn't exist" case (e.g. `/user/999` where user 999 was deleted) — distinct from "no route matched at all". Where you throw it decides what renders:

- **From a loader** (`loader` or `serverLoader`): the navigation commits into the router's **not-found state** — `currentRoute()` resolves to the nearest `notFoundComponent` / `_404.tsx` of the page's own layouts, rendered inside them, with `isNotFound: true`, keeping the URL, `params` and `query`. Since 0.63 these are always the layouts that the page itself stands in, also when a layout of another folder has the same path (a route group). SSR answers HTTP **404** (string and stream mode; still 404 with an empty chain when none of them has a `notFoundComponent`), the loader-data blob carries a marker so the hydrating client resolves the same chain, the single-fetch data endpoint answers `{ "notFound": true }`, and a client navigation lands on the same page. `onError` is not called — like `redirect()`, it is flow control. The next navigation leaves the state.
- **From a component** while it renders: the nearest `NotFoundBoundary` renders its fallback. During a server render the page then answers HTTP 404 (string mode, and stream mode while the headers are unsent), and the handler's `onError` is not called.

```tsx
import { ErrorBoundary } from '@pyreon/core'
import { notFound, NotFoundBoundary, RouterView, type LoaderContext } from '@pyreon/router'
import { NotFoundPage, UserProfile } from './pages'
import { findUser } from './users'

// For a notFound() that a component throws while it renders.
function Layout() {
  return (
    <NotFoundBoundary fallback={() => <h1>Not found</h1>}>
      <ErrorBoundary fallback={() => <h1>Something went wrong</h1>}>
        <RouterView />
      </ErrorBoundary>
    </NotFoundBoundary>
  )
}

export const routes = [
  {
    path: '/',
    component: Layout,
    notFoundComponent: NotFoundPage, // for a notFound() from a loader below
    children: [
      {
        path: 'user/:id',
        component: UserProfile,
        loader: async ({ params }: LoaderContext) => {
          const user = await findUser(params.id ?? '')
          if (!user) notFound()
          return user
        },
      },
    ],
  },
]
```

- **`notFound()`** — throws a branded error (`=> never`). From a loader → the not-found state above; from a component → the nearest `NotFoundBoundary`.
- **`NotFoundBoundary`** — renders its `fallback` when a descendant throws `notFound()`. Behaves like an error boundary scoped to not-found errors.
- **`isNotFoundError(err)`** — type guard for your own `try`/`catch`. An `<ErrorBoundary>` never receives a `notFound()`: it goes to the nearest `NotFoundBoundary`.

### The `_404.tsx` convention (no-route-matched)

When **no route matches** the URL at all, the router renders the deepest matched layout's `notFoundComponent` as a synthetic leaf — so the 404 page carries the same chrome (header, nav, footer) as a normal page. With `@pyreon/zero`'s fs-router this is wired automatically by dropping a `_404.tsx` (or `_not-found.tsx`) file next to your `_layout.tsx`; the scanner attaches its default export as the parent layout's `notFoundComponent`. Since 0.63 the file's `meta` export is the route metadata of that page (`notFoundMeta` in a route table), so `route.meta` reads it as on any other page.

**Which one is nearest** is decided as for a page: the address goes down the routes part by part, and a part that a route writes out comes before a parameter. Where it can go no further, the nearest `notFoundComponent` on the way back up is shown. Since 0.63 this goes through parameters too: with `routes/[lang]/_404.tsx`, `/de/unknown` shows the page of the `[lang]` layout, whose `useParams()` has `lang: 'de'`, and whose guards and loader run as for a page. An address below `/shop` never shows the page of `[lang]`, because `/shop` is written out. An address such as `/unknown/page` does: `unknown` is the language then. (`/unknown` alone is the address of the layout itself, as `/de` is.) If you know the languages, throw `notFound()` in the guard of the `[lang]` layout for any other, and the page above it is shown.

**A layout around it can refuse.** The not-found page stands in its layouts, so their guards and middleware run for it as for a page. When one of them throws `notFound()`, the next `notFoundComponent` above that layout is shown. Since 0.63 it is shown for a `false` as well, when the address is the first one the browser opens: there is no page to stay on. When none is left above, it is [a first page that is refused](#a-first-page-that-is-refused), so put a `_404.tsx` next to the root layout. A `beforeEach` that says `false` stands around every layout: only a not-found page without a layout can show then. A later navigation to such an address stays on the page the visitor is on, and a server answers `403`, as for any `false`.

The resolved route exposes `isNotFound: true` when this synthetic fallback fired, which SSR handlers read to emit an HTTP `404` status:

```ts
interface ResolvedRoute {
  // ...
  search?: Record<string, unknown> // what the route's `search` reads
  isNotFound?: boolean // true when a notFoundComponent fallback rendered
}
```

`notFound()` (the thrown sentinel) and `notFoundComponent` / `_404.tsx` (the no-route-matched fallback) are complementary: the first is for "matched route, missing resource", the second for "URL matched nothing". A loader's `notFound()` renders a `notFoundComponent` too, the nearest one of its page's own layouts, so one `_404.tsx` serves both.

## Lazy Loading

Use the `lazy()` helper for code-splitting route components:

```ts
import { lazy } from '@pyreon/router'

const routes = [
  {
    path: '/dashboard',
    component: lazy(() => import('./pages/Dashboard'), {
      loading: LoadingSpinner, // shown while the code loads
      error: LoadError, // shown if all retries fail
    }),
  },
  {
    path: '/settings',
    component: lazy(() => import('./pages/Settings')),
    // No loading component -- the page you are on stays until this one is there
  },
]
```

```ts
function lazy(
  loader: () => Promise<ComponentFn | { default: ComponentFn }>,
  options?: { loading?: ComponentFn; error?: ComponentFn },
): LazyComponent
```

### When the Page Appears

After the guards have answered, the router loads the code of a page beside its data, and the code of a lazy layout beside both. The page you are on stays until everything is there. Then the address, the title and the page change together, and `await router.push(…)` resolves. Until then [`useTransition()`](#route-transitions) is `true`, so a layout can show that something is on its way.

Since 0.62. In 0.61 the address changes when the data is there, and the place of the page is empty until the code has loaded, so write a `loading` component. An `error` component gets no `reset` there: load the page again with `window.location.reload()`.

With a `loading` component the navigation does not wait for the code. It ends when the data is there, and `loading` stands in the page's place until the code arrives.

A guard or a redirect that refuses never loads the code of the page. A `redirect()` or `notFound()` from a loader does not wait for it.

### Lazy Loading Features

- **Automatic retries** -- 3 attempts with exponential backoff (500ms, 1s, 2s).
- **Stale chunk detection** -- If a chunk still fails after the retries with a `TypeError` ("Failed to fetch") or `SyntaxError`, the router assumes a post-deploy stale chunk and loads the new address as a document. A page that is already open reloads, at most once per path per minute (if it still fails after that reload, it shows the error component instead of reloading again).
- **Loading component** -- Optional component shown while the code loads. Without one, the page you are on stays.
- **Error component** -- Optional component shown after all retries fail. Without one, the nearest `errorComponent` of the route and its parents is shown, else a short text. Each of them gets the same props as an `errorComponent`: `error`, `reset` and the route's. `reset()` loads the code again.
- **`onError`** -- The router's [`onError`](#routeroptions) hears of a code that did not load. Return `false` to stay on the page you are on, as for a loader. The next visit tries again.
- **LRU cache** -- Resolved components are cached in a per-router `Map`. When the cache exceeds `maxCacheSize` (default 100), the oldest entry is evicted.

```tsx
import type { ComponentFn } from '@pyreon/core'

const LoadingSpinner: ComponentFn = () => <div class="spinner">Loading...</div>

const LoadError: ComponentFn = (props) => (
  <div class="error">
    <p>Failed to load this page.</p>
    <button onClick={props.reset as () => void}>Try again</button>
  </div>
)
```

### Lazy Component Resolution

The `lazy()` loader function should return either a component function directly or a module with a `default` export:

```ts
// Default export (standard ESM module)
lazy(() => import('./pages/Dashboard'))
// The router extracts mod.default

// Direct component export
lazy(() => import('./pages/Dashboard').then((m) => m.DashboardPage))
// The router uses the function directly
```

## Scroll Behavior

A single navigation can opt out of scrolling and of the view transition: `router.push('/list?page=2', { scroll: false, viewTransition: false })`. A `replace()` that changes only the query (same route, params and hash) defaults to both off, and the URL cells of `@pyreon/url-state` pass both as `false`. With `scroll: false` the `scrollBehavior` below is not consulted.

Control scroll position on navigation:

```ts
const router = createRouter({
  routes,
  scrollBehavior: 'restore',
})
```

### Scroll Options

| Value             | Behavior                                        |
| ----------------- | ----------------------------------------------- |
| `"top"` (default) | Scroll to top on every navigation               |
| `"restore"`       | Restore saved scroll position, fall back to top |
| `"none"`          | Don't touch scroll position                     |

The scroll manager saves `window.scrollY` before each navigation and restores it after the navigation commits.

### Per-Route Scroll Override

Override the global scroll behavior for specific routes via metadata:

```ts
{ path: "/modal", component: Modal, meta: { scrollBehavior: "none" } }
{ path: "/settings", component: Settings, meta: { scrollBehavior: "restore" } }
```

Per-route `meta.scrollBehavior` takes precedence over the global setting.

### Custom Scroll Function

For advanced control, pass a function:

```ts
type ScrollBehaviorFn = (
  to: ResolvedRoute,
  from: ResolvedRoute,
  savedPosition: number | null,
) => 'top' | 'restore' | 'none' | number

const router = createRouter({
  routes,
  scrollBehavior: (to, from, savedPosition) => {
    // Restore position for back/forward navigation
    if (savedPosition !== null) return 'restore'

    // Don't scroll for hash navigation
    if (to.hash) return 'none'

    // Scroll to a specific position
    if (to.path === '/long-page') return 500

    // Default: scroll to top
    return 'top'
  },
})
```

The `savedPosition` parameter is `null` if the target path has no saved position (i.e., it is a new visit, not a back/forward navigation).

Returning a `number` scrolls to that exact pixel offset from the top.

## Router API

The full `Router` interface:

```ts
interface Router {
  /** Which part of the URL holds the route ('hash' is the default) */
  readonly mode: 'hash' | 'history'

  /** Navigate to a path or named route */
  push(path: string): Promise<NavigationResult>
  push(location: {
    name: string
    params?: Record<string, string>
    query?: Record<string, string>
  }): Promise<NavigationResult>

  /** Replace current history entry */
  replace(path: string): Promise<NavigationResult>
  replace(location: {
    name: string
    params?: Record<string, string>
    query?: Record<string, string>
  }): Promise<NavigationResult>

  /** Go back in history */
  back(): void

  /** Go forward in history */
  forward(): void

  /** Navigate by delta steps in history */
  go(delta: number): void

  /** The active tab (reactive), `undefined` without `tabs` */
  readonly activeTab: () => string | undefined
  /** Select a tab; re-selecting the active one pops it to its root */
  selectTab(name: string): Promise<NavigationResult>
  /** A tab's stack, root first (reactive) */
  tabStack(name: string): readonly string[]
  /** Render a tab panel so views inside read that tab's stack (used by `<Tabs router>`) */
  withTab(name: string, render: () => VNodeChild): VNodeChild

  /** Register a global before-navigation guard. Returns an unregister function. */
  beforeEach(guard: NavigationGuard): () => void

  /** Register a global after-navigation hook. Returns an unregister function. */
  afterEach(hook: AfterEachHook): () => void

  /** Current resolved route (reactive signal -- call it to read) */
  readonly currentRoute: () => ResolvedRoute

  /** True while a navigation (guards + loaders) is in flight */
  readonly pending: () => boolean

  /** Promise that resolves once the initial navigation completes */
  isReady(): Promise<void>

  /**
   * Load the lazy route components `path` matches into the cache (never
   * loaders). For the initial path, the initial guards run first and a
   * route they refuse resolves `false`. Server renders that also need
   * loader data call the free function `preloadRoute(router, path, request)`;
   * the data endpoint calls `runServerLoaders(router, path, request)`.
   */
  preloadComponents(path: string): Promise<boolean>

  /**
   * Invalidate cached loader data. Forces loaders to re-run on next nav.
   *  - no args: invalidate ALL cached loader data
   *  - string: invalidate by cache key (as returned by loaderKey)
   *  - function: invalidate entries where the predicate returns true
   */
  invalidateLoader(keyOrPredicate?: string | ((key: string) => boolean)): void

  /** Re-run the current route's loaders in place (no navigation) */
  revalidate(): Promise<void>

  /** Remove all event listeners, clear caches, abort in-flight navigations */
  destroy(): void
}
```

`Router` is generic over the route-name union for type-safe named navigation — `Router<TNames>`. See [Typed Route Names](#typed-route-names).

**The `pending` signal:**

`router.pending()` returns `true` while a navigation is in progress (guards running, loaders fetching), and `false` again once every navigation has settled, however it ended: committed, cancelled, superseded, redirected or thrown (a throwing guard, middleware, `redirect` function, blocker or loader). A lazy route component loading in `<RouterView>` does not count. Use it to show global loading indicators:

```tsx
function App() {
  const router = useRouter()

  return (
    <div>
      {router.pending() && <div class="global-loading-bar" />}
      <RouterView />
    </div>
  )
}
```

**The `isReady` method:**

`isReady()` returns a promise that resolves once the first page is ready: its guards, and any redirect they trigger, have settled, and in a browser its loaders have answered. It never rejects: when the initial navigation FAILS (a lazy `search` that cannot load), it still resolves, the failure goes to `onError`, and `RouterView` renders the error state; check `onError`, not `isReady()`, to learn of it. A loader does not run again when its data came with the page. On a server `isReady()` runs none: `preloadRoute()` does (what SSR hosts call). Use it to show the app only when the first page has its data, and in a test before you look at the page. Do not await it in a guard or a loader: on the first page it waits for them, so they would wait for themselves.

```tsx
const router = createRouter({ routes })

await router.isReady()
mount(<App />, document.getElementById('app')!)
```

**The `destroy` method:**

Call `destroy()` to clean up the router: remove `popstate`/`hashchange` listeners, clear component and loader caches, and end the navigations in flight: their loaders are aborted, they resolve to `'superseded'`, and the address stays. Guards and hooks stay. A provider that shows the router again loads its page as on a first visit, guards included; a navigation you have started by then goes first. A `<RouterView router={router}>` without a provider stays empty after `destroy()`: only a provider loads the page again. An app that calls `beforeEach()` in its setup and is mounted again adds its guard a second time, so give the function `beforeEach()` returns to `onUnmount()`. The last `RouterProvider` of a router calls `destroy()` when it unmounts, so you typically do not need to call it manually.

## Utility Functions

### Query String Utilities

```ts
import { parseQuery, parseQueryMulti, stringifyQuery } from '@pyreon/router'
```

#### `parseQuery`

Parses a query string into a `Record<string, string>`. A repeated key keeps its first value, as `URLSearchParams.get()` does (`?role=a&role=b` gives `role: 'a'`), so a guard reading `to.query` and a server loader reading `new URL(request.url).searchParams` see the same value. Use `parseQueryMulti` for every value.

```ts
parseQuery('name=Alice&age=30')
// { name: "Alice", age: "30" }

parseQuery('key=value&empty&encoded=%20hello')
// { key: "value", empty: "", encoded: " hello" }

parseQuery('')
// {}
```

#### `parseQueryMulti`

Parses a query string preserving duplicate keys as arrays. Single-value keys remain strings.

```ts
parseQueryMulti('color=red&color=blue&size=lg')
// { color: ["red", "blue"], size: "lg" }

parseQueryMulti('tag=a&tag=b&tag=c')
// { tag: ["a", "b", "c"] }

parseQueryMulti('single=value')
// { single: "value" } -- not wrapped in an array
```

#### `stringifyQuery`

Converts a query object to a query string with a leading `?`. Returns an empty string if the object is empty.

```ts
stringifyQuery({ name: 'Alice', age: '30' })
// "?name=Alice&age=30"

stringifyQuery({ q: 'hello world' })
// "?q=hello%20world"

stringifyQuery({})
// ""
```

### Route Resolution Utilities

```ts
import { resolveRoute, buildPath, findRouteByName } from '@pyreon/router'
```

#### `resolveRoute`

Resolve a raw path (including query string and hash) against the route tree. Returns a `ResolvedRoute`.

```ts
const routes = [{ path: '/user/:id', component: User, name: 'user' }]

const resolved = resolveRoute('/user/42?tab=posts#section', routes)
// {
//   path: "/user/42",
//   params: { id: "42" },
//   query: { tab: "posts" },
//   hash: "section",
//   matched: [{ path: "/user/:id", ... }],
//   meta: {}
// }
```

If no route matches, returns an empty resolved route:

```ts
const resolved = resolveRoute('/nonexistent', routes)
// { path: "/nonexistent", params: {}, query: {}, hash: "", matched: [], meta: {} }
```

#### `buildPath`

Build a path string from a route pattern and params. Encodes param values.

```ts
buildPath('/user/:id', { id: '42' })
// "/user/42"

buildPath('/user/:id/posts/:postId', { id: '42', postId: '7' })
// "/user/42/posts/7"

// Splat params preserve slashes
buildPath('/files/:path*', { path: 'docs/readme.md' })
// "/files/docs/readme.md"
```

#### `findRouteByName`

Find a route record by name (recursive search, O(n)). Returns `null` if not found.

```ts
const routes = [
  { path: '/', component: Home },
  { path: '/user/:id', component: User, name: 'user' },
  {
    path: '/admin',
    component: Admin,
    children: [{ path: 'settings', component: Settings, name: 'admin-settings' }],
  },
]

findRouteByName('user', routes)
// { path: "/user/:id", component: User, name: "user" }

findRouteByName('admin-settings', routes)
// { path: "settings", component: Settings, name: "admin-settings" }

findRouteByName('nonexistent', routes)
// null
```

For repeated lookups (e.g., inside navigation), the router internally uses `buildNameIndex()` which creates an O(1) name-to-record `Map` at startup.

## Real-World Patterns

### Authentication-Protected Routes

```tsx
// routes.ts
import type { RouteRecord } from '@pyreon/router'

export const routes: RouteRecord[] = [
  { path: '/login', component: LoginPage },
  {
    path: '/dashboard',
    component: DashboardLayout,
    meta: { requiresAuth: true },
    children: [
      { path: 'overview', component: Overview },
      { path: 'settings', component: Settings },
    ],
  },
  { path: '/', component: Overview, redirect: '/dashboard/overview' },
  { path: '(.*)', component: NotFound },
]

// auth.ts
import { createRouter } from '@pyreon/router'
import { routes } from './routes'

const router = createRouter({ routes, mode: 'history' })

// Global auth guard
router.beforeEach(async (to, from) => {
  if (to.meta.requiresAuth && !isAuthenticated()) {
    // Save the intended destination for post-login redirect
    sessionStorage.setItem('redirect', to.path)
    return '/login'
  }
})

// After login, redirect to saved destination
async function handleLogin(credentials: Credentials) {
  await authenticate(credentials)
  const redirect = sessionStorage.getItem('redirect') || '/dashboard/overview'
  sessionStorage.removeItem('redirect')
  await router.push(redirect)
}
```

### Role-Based Access Control

```tsx
// Extend RouteMeta
declare module '@pyreon/router' {
  interface RouteMeta {
    requiredRole?: 'admin' | 'editor' | 'viewer'
  }
}

const routes = [
  {
    path: '/admin',
    component: AdminPanel,
    meta: { requiresAuth: true, requiredRole: 'admin' },
    beforeEnter: (to, from) => {
      const user = getCurrentUser()
      if (user?.role !== to.meta.requiredRole) {
        return '/unauthorized'
      }
    },
  },
]
```

### Breadcrumbs

```tsx
// Extend RouteMeta with breadcrumb labels
declare module '@pyreon/router' {
  interface RouteMeta {
    breadcrumb?: string
  }
}

const routes = [
  {
    path: '/products',
    component: ProductsLayout,
    meta: { breadcrumb: 'Products' },
    children: [
      { path: '', component: ProductList },
      {
        path: ':id',
        component: ProductDetail,
        meta: { breadcrumb: 'Details' },
        children: [{ path: 'reviews', component: ProductReviews, meta: { breadcrumb: 'Reviews' } }],
      },
    ],
  },
]

function Breadcrumbs() {
  const route = useRoute()

  return (
    <nav class="breadcrumbs">
      {route()
        .matched.filter((r) => r.meta?.breadcrumb)
        .map((r, i, arr) => (
          <span>
            {i > 0 && ' / '}
            {i < arr.length - 1 ? (
              <Link to={buildPath(r.path, route().params)}>{r.meta!.breadcrumb}</Link>
            ) : (
              <span>{r.meta!.breadcrumb}</span>
            )}
          </span>
        ))}
    </nav>
  )
}
```

### 404 Handling

```tsx
const routes = [
  { path: '/', component: Home },
  { path: '/about', component: About },
  // Catch-all: must be last
  { path: '(.*)', component: NotFoundPage, meta: { title: 'Page Not Found' } },
]

function NotFoundPage() {
  const route = useRoute()
  const router = useRouter()

  return (
    <div class="not-found">
      <h1>404 - Page Not Found</h1>
      <p>
        The page <code>{route().path}</code> does not exist.
      </p>
      <button onClick={() => router.push('/')}>Go Home</button>
    </div>
  )
}
```

### Unsaved Changes Warning

```tsx
const routes = [
  {
    path: '/editor',
    component: Editor,
    beforeLeave: (to, from) => {
      // Check for unsaved changes before navigating away
      if (hasUnsavedChanges()) {
        const confirmed = window.confirm('You have unsaved changes. Leave anyway?')
        if (!confirmed) return false // cancel navigation
      }
    },
  },
]
```

### Nested Layout with Shared Sidebar

```tsx
const routes = [
  {
    path: '/app',
    component: AppLayout,
    children: [
      { path: 'inbox', component: Inbox, meta: { title: 'Inbox' } },
      { path: 'sent', component: Sent, meta: { title: 'Sent' } },
      { path: 'drafts', component: Drafts, meta: { title: 'Drafts' } },
      {
        path: 'settings',
        component: SettingsLayout,
        children: [
          { path: 'profile', component: ProfileSettings },
          { path: 'notifications', component: NotificationSettings },
        ],
      },
    ],
  },
]

function AppLayout() {
  return (
    <div class="app-layout">
      <aside class="sidebar">
        <Link to="/app/inbox">Inbox</Link>
        <Link to="/app/sent">Sent</Link>
        <Link to="/app/drafts">Drafts</Link>
        <Link to="/app/settings/profile">Settings</Link>
      </aside>
      <main>
        <RouterView />
      </main>
    </div>
  )
}

function SettingsLayout() {
  return (
    <div class="settings-layout">
      <nav class="settings-tabs">
        <Link to="/app/settings/profile">Profile</Link>
        <Link to="/app/settings/notifications">Notifications</Link>
      </nav>
      <RouterView />
    </div>
  )
}
```

### Analytics Tracking

```tsx
const router = createRouter({ routes })

// Runs after every page that is shown, since 0.64 after the first one too
router.afterEach((to, from) => {
  analytics.page({
    path: to.path,
    title: to.meta.title,
    referrer: from.matched.length > 0 ? from.path : document.referrer,
  })
})
```

### Loading Indicator

```tsx
function GlobalLoadingBar() {
  const router = useRouter()

  return (
    <div
      class="loading-bar"
      style={{
        opacity: router.pending() ? 1 : 0,
        transition: 'opacity 200ms',
      }}
    />
  )
}
```

### Conditional Redirect Based on State

```tsx
const routes = [
  {
    path: '/onboarding',
    redirect: () => {
      const step = getOnboardingStep()
      if (step === 'complete') return '/dashboard'
      return `/onboarding/step-${step}`
    },
  },
  { path: '/onboarding/step-1', component: OnboardingStep1 },
  { path: '/onboarding/step-2', component: OnboardingStep2 },
  { path: '/onboarding/step-3', component: OnboardingStep3 },
]
```

## SSR Considerations

### Server-Side Routing

On the server, pass the request URL to `createRouter` via the `url` option:

```ts
const router = createRouter({ routes, url: req.url })
```

This is necessary because `window.location` is unavailable on the server. The router uses `url` to resolve the initial route.

### Context Isolation

`RouterProvider` pushes the router into Pyreon's context stack. In SSR with `@pyreon/runtime-server`, contexts are isolated per request via AsyncLocalStorage, so concurrent requests do not share state.

The module-level `_activeRouter` fallback is set by `RouterProvider` for CSR convenience (so `useRouter()` works from event handlers outside the component tree). In concurrent SSR, always use the context-based approach (i.e., ensure `useRouter()` is called within a component tree wrapped by `RouterProvider`).

### SSR Lifecycle

A typical SSR flow:

1. Create the router at the request's path and query (`url: pathname + search`)
2. Preload the route with `preloadRoute(router, path, req)` (resolves lazy components and runs loaders)
3. Render the app to string
4. Serialize loader data with `stringifyLoaderDataForScript(serializeLoaderData(router))` and embed in HTML
5. On the client, create a new router and hydrate with `hydrateLoaderData(router, data)`
6. Mount the app

```tsx
// Server
import {
  createRouter,
  preloadRoute,
  RouterProvider,
  RouterView,
  serializeLoaderData,
  stringifyLoaderDataForScript,
} from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'

export async function handleRequest(req: Request): Promise<Response> {
  const { pathname, search } = new URL(req.url)
  const path = pathname + search
  const router = createRouter({ routes, url: path })

  await preloadRoute(router, path, req)

  const html = await renderToString(
    <RouterProvider router={router}>
      <RouterView />
    </RouterProvider>,
  )

  const loaderData = stringifyLoaderDataForScript(serializeLoaderData(router))

  return new Response(
    `
    <!DOCTYPE html>
    <html>
      <body>
        <div id="app">${html}</div>
        <script>window.__PYREON_LOADER_DATA__=${loaderData}</script>
        <script type="module" src="/client.js"></script>
      </body>
    </html>
  `,
    { headers: { 'content-type': 'text/html' } },
  )
}
```

## Route Transitions

`useTransition` returns a reactive accessor that is `true` while a route transition is in progress:

```tsx
import { useTransition } from '@pyreon/router'

function App() {
  const isTransitioning = useTransition()

  return (
    <div>
      {isTransitioning() && <ProgressBar />}
      <RouterView />
    </div>
  )
}
```

`useTransition()` returns `() => boolean` directly (not an object). The accessor is `true` from the start of navigation (guard evaluation, loader fetching, the code of a `lazy()` page) until the navigation settles, whatever its outcome (the same count as `router.pending()`).

## Accessibility — route announcements

In a single-page app, navigation swaps content without a full page load, so screen readers are never told the "page" changed — a click on a link can appear to do nothing to a screen-reader user. The router closes this gap automatically: on every navigation, the **root** `<RouterView>` writes the new page's name into a visually-hidden `aria-live="polite"` region, so assistive tech announces it (the same pattern Next.js, Remix and gov.uk ship).

- **Zero config** — it's on by default; nothing to mount or wire.
- **What's announced** — the new `document.title` (which `@pyreon/head` has updated by the time navigation commits), falling back to the pathname when there's no title.
- **When** — only on genuine **path** changes. The initial page load isn't announced (the screen reader already reads the freshly-loaded page), and same-path query/hash changes are ignored.
- **Only the root view** announces — nested `<RouterView>`s (layouts) don't double-announce.

Opt out (e.g. if you run your own announcer) on the root view:

```tsx
<RouterView announceRouteChanges={false} />
```

For focus management on route change (moving keyboard focus to the new content), place your own focus target — a framework-level default is a separate, opt-in concern so it never fights an app that manages focus itself.

## iOS and Android

These work in an app for iOS and Android: `createRouter` inside the component that renders it, `routerTabs`, `RouterProvider`, `RouterView`, `Link`, `useRouter()`, `useNavigate()`, `useParams()` and `useLoaderData()`.

| Web only | On iOS and Android |
| --- | --- |
| `useRoute` | `const { id } = useParams()` |
| `useSearch` | [`useUrlState`](/docs/url-state) |
| a guard that throws `redirect()`, or returns a path | a guard that returns `true` or `false`. The build stops and names the route: see [native routing](/docs/multiplatform#native-routing) |

Also web only: `NotFoundBoundary`, `buildPath`, `defineSearch`, `findRouteByName`, `isNotFoundError`, `isRedirectError`, `lazy`, `lazySearch`, `notFound`, `onBeforeRouteLeave`, `onBeforeRouteUpdate`, `parseQuery`, `parseQueryMulti`, `preloadRoute`, `redirect`, `resolveRoute`, `stringifyQuery`, `useBlocker`, `useIsActive`, `useLink`, `useMiddlewareData`, `useTransition`.

Not listed: functions for the server and for tools, such as `prefetchLoaderData` and `runServerLoaders`. They are not for use in an app for iOS and Android.

## View Transitions API

View Transitions are **opt-in**. Turn them on for the whole router, or for one route (and its children, since `meta` merges down the matched chain):

```ts
// for all routes
const router = createRouter({ routes, viewTransition: true })

// or for one
const gallery = { path: '/gallery', component: Gallery, meta: { viewTransition: true } }
```

With it on, a navigation runs inside `document.startViewTransition()` where the browser has the API, and CSS-driven transitions between pages work with no further code.

They are off by default because a transition costs every navigation that runs one. The DOM swap waits for the browser to capture the old page, which happens on the next frame: the new route is in the DOM about 16 ms after the click instead of well under a millisecond. While the cross-fade runs (250 ms by default) the page is not hit-testable, so a click in that window reaches the transition overlay instead of the page. Measured in Chromium on the catalogue app (`examples/real-bench/app`): with transitions on, each route change took 14–17 ms from click to the new DOM; with them off, 0.2–1.6 ms.

**Only when the page changes.** A navigation that moves only the query or the hash (`/products?page=2` → `/products?page=3`) is not animated: it is state bookkeeping — a URL cell of `@pyreon/url-state`, a filter, a form synced to the URL — that often runs per keystroke, and a transition would snapshot and cross-fade the whole document each time.

**Reduced motion is respected automatically.** When the user's OS is set to *reduce motion* (`@media (prefers-reduced-motion: reduce)`), the router skips the View Transition and swaps the DOM synchronously instead — the navigation still happens, only the fade/slide animation is suppressed. This satisfies [WCAG 2.3.3 "Animation from Interactions"](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html) with no configuration. The preference is read per-navigation, so toggling it mid-session takes effect on the next route change.

To opt one route out of a router that has them on, set `meta.viewTransition: false`:

```ts
{
  path: '/modal',
  component: ModalPage,
  meta: { viewTransition: false },
}
```

The `::view-transition-old(root)` and `::view-transition-new(root)` CSS pseudo-elements can be styled for custom transition effects:

```css
::view-transition-old(root) {
  animation: fade-out 200ms ease-in;
}
::view-transition-new(root) {
  animation: fade-in 300ms ease-out;
}
```

## Hash Scrolling

When navigating to a URL with a hash fragment (e.g., `/docs#installation`), the router automatically scrolls to the element with the matching `id`. This works for both initial page load and client-side navigation.

## Route Error Boundaries

The `errorComponent` on a route record catches errors of the page (not just loader errors). When a route component throws, or (since 0.62) something on the page fails in a later update, the error component is shown instead:

```tsx
{
  path: '/dashboard',
  component: Dashboard,
  errorComponent: (props) => (
    <div>
      <h2>Dashboard Error</h2>
      <p>{props.error.message}</p>
      <button onClick={props.reset}>Retry</button>
    </div>
  ),
}
```

## Middleware Chain

A route can define `middleware`, one function or a list. It runs after the global guards and after the middleware and guards of the parent routes, before the route's own `beforeEnter`, and before the loaders. Each function gets `ctx`: `to`, `from` and `data`, an object for [values that the next one needs](#ctxdata). Return nothing to go on, a path to redirect, `false` to refuse.

**Middleware and guards decide. What the page shows comes from a loader:**

```tsx
import { type RouteMiddleware, type RouteRecord, RouterView, useLoaderData } from '@pyreon/router'

// Decides: the archive starts in 2019.
const inArchive: RouteMiddleware = ({ to }) => {
  if (Number(to.params.year) < 2019) return '/archive'
}

// Shows what the loader of its route returned.
function YearLayout() {
  const year = useLoaderData<Year>()

  return (
    <main>
      <h1>{year().title}</h1>
      <RouterView />
    </main>
  )
}

const routes: RouteRecord[] = [
  { path: '/archive', component: Archive },
  {
    path: '/archive/:year',
    component: YearLayout,
    middleware: [inArchive],
    loader: ({ params, signal }) => fetchYear(params.year, signal), // your own function
    children: [{ path: 'photos', component: Photos }],
  },
]
```

### Who is signed in

`ctx` has no request, so on the server this middleware does not see who asks. Check the visitor where the request is.

**With zero,** in the `middleware` export of a route file. It runs on the server only, for the first page and for a click:

```tsx title="src/routes/members/_layout.tsx"
import { RouterView } from '@pyreon/router'
import { requireUser } from '@pyreon/zero/session'

export const middleware = requireUser({ redirectTo: '/login' })

export function layout() {
  return <RouterView />
}
```

It needs a server, as a prerendered page is the same for everybody, and `sessionMiddleware` in the server entry: see [signed cookie sessions](/docs/zero#signed-cookie-sessions-pyreonzerosession).

**With the router alone,** in a loader, which also returns what the page shows:

```ts
import { isServer } from '@pyreon/reactivity'
import { redirect, type RouteRecord } from '@pyreon/router'

const api = isServer ? 'http://localhost:4000' : '' // where your API is

async function getUser(request?: Request): Promise<User | null> {
  const cookie = request?.headers.get('cookie')
  const answer = await fetch(`${api}/api/me`, cookie ? { headers: { cookie } } : {})
  if (answer.status === 401) return null
  if (!answer.ok) throw new Error(`/api/me answered ${answer.status}`)

  return answer.json()
}

const routes: RouteRecord[] = [
  { path: '/login', component: Login },
  {
    path: '/members',
    component: MembersLayout, // reads the user with useLoaderData()
    gcTime: 0, // ask at every navigation
    loader: async ({ request }) => {
      const user = await getUser(request)
      if (!user) redirect('/login')

      return user
    },
    children: [{ path: 'orders', component: Orders }],
  },
]
```

On the server, `getUser` sends the visitor's cookie from `request` to the API; in the browser `request` is `undefined`, and the browser adds the cookie to the `fetch` itself.

- **The API checks every request itself.** This loader decides which page shows. It does not protect the data: anybody can call the API without the page.
- **Every loader checks for itself.** The loaders of a page run at the same time. One that returns private data does not wait for the check of the layout.
- **Without `gcTime: 0`** the router keeps the answer for five minutes and does not ask again.
- **A loader that reads the `request`** [makes the page per visitor](#loadercontext): neither the ISR cache nor a shared one keeps it.

### The first page of a server-rendered app

For the first page, middleware and guards run twice: on the server, and in the browser before the page becomes interactive. Write them so that a second run changes nothing: set a value, do not add to one.

- **A check that needs the browser** passes on the server and decides in the browser's run: `() => isServer || isLoggedInLocally() || '/login'`. See [the initial navigation](#the-initial-navigation).
- **A loader does not run again.** Its data came with the page.
- **What may happen only once,** such as a counter or a mail, belongs in an action or an API route. `isServer` is not enough: the server runs middleware and guards again when a click asks for data, and not at all for a page from a cache.
- **A page that a guard answered with `notFound()`** is the exception: in the browser only the middleware of the layouts around the not-found page runs, and no guard.
- **zero's `middleware` export of a route file** runs on the server only. See [what the browser gets of a route file](/docs/zero#what-the-browser-gets-of-a-route-file).

### `ctx.data`

`ctx.data` hands values from one middleware to the next. Components read it with `useMiddlewareData()`:

```tsx
import { type RouteMiddleware, useMiddlewareData } from '@pyreon/router'

const region: RouteMiddleware = (ctx) => {
  ctx.data.region = regionOf(ctx.to.path)
}

function Banner() {
  const data = useMiddlewareData() // () => Record<string, unknown>

  return <p>Region: {data().region as string}</p>
}
```

- **It stays where it was made.** The router never sends it to the browser. After the first page it holds what the browser's own run wrote, so a value that only the server can read is missing there. Return such a value from a loader.
- **It belongs to one navigation:** it is `{}` again when a page without middleware is shown.
- `useMiddlewareData()` returns an accessor, so call it where you read. It is not generic: cast a single value.

## Typed Route Names

`Router<TNames>` accepts a generic for typed named navigation:

```ts
type RouteNames = 'home' | 'user' | 'settings'

const router = createRouter<RouteNames>({
  routes: [
    { path: '/', component: Home, name: 'home' },
    { path: '/user/:id', component: User, name: 'user' },
    { path: '/settings', component: Settings, name: 'settings' },
  ],
})

// Typed — only 'home' | 'user' | 'settings' allowed:
router.push({ name: 'user', params: { id: '42' } })
// router.push({ name: 'invalid' })  // TypeScript error
```

## Exports Summary

### Functions

<APICard name="createRouter" type="function" signature="createRouter(options: RouterOptions | RouteRecord[]): Router" description="Create a router instance with the given options or shorthand route array." />

<APICard name="lazy" type="function" signature={"lazy(loader: () => Promise<ComponentFn | { default: ComponentFn }>, options?: { loading?: ComponentFn; error?: ComponentFn }): LazyComponent"} description="Lazy-load a route component with automatic retries and stale chunk detection." />

<APICard name="resolveRoute" type="function" signature="resolveRoute(path: string, routes: RouteRecord[]): ResolvedRoute" description="Resolve a raw path (including query string and hash) against the route tree." />

<APICard name="buildPath" type="function" signature={"buildPath(pattern: string, params: Record<string, string>): string"} description="Build a path string from a route pattern and params. Handles optional params and splat params." />

<APICard name="buildNameIndex" type="function" signature={"buildNameIndex(routes: RouteRecord[]): Map<string, RouteRecord>"} description="Pre-build a name→RouteRecord Map for O(1) named navigation lookups." />

<APICard name="findRouteByName" type="function" signature="findRouteByName(name: string, routes: RouteRecord[]): RouteRecord | null" description="Find a route record by name with recursive search." />

<APICard name="parseQuery" type="function" signature={"parseQuery(query: string): Record<string, string>"} description="Parse a query string into a record of single string values. A repeated key keeps its first value, as URLSearchParams.get() does." />

<APICard name="parseQueryMulti" type="function" signature={"parseQueryMulti(query: string): Record<string, string | string[]>"} description="Parse a query string preserving duplicate keys as arrays." />

<APICard name="stringifyQuery" type="function" signature={"stringifyQuery(params: Record<string, string>): string"} description="Convert a query object to a query string with a leading '?'. Returns empty string if the object is empty." />

<APICard name="prefetchLoaderData" type="function" signature={"prefetchLoaderData(router: Router, url: string, request?: Request): Promise<void>"} description="Run a path's loaders ahead of time (loaders only — it does not resolve lazy route components; use preloadRoute for SSR rendering). On a server, for the router's own URL, the guards run first and then every loader of the chain. For any other URL than the one the router is at (another query of the same path included) it is a prefetch: no guard runs, and only the loaders whose route set prefetchLoader: true run. The optional request is forwarded to loaders as LoaderContext.request. A prefetch of another path than the one on screen does not change what the router shows: a loader's notFound() for it does not turn the page into the not-found page, and a record on screen (a sibling /items/2 shares the record of /items/1) keeps its data. Navigating there uses the cached result." />

<APICard name="serializeLoaderData" type="function" signature={"serializeLoaderData(router: Router): Record<string, unknown>"} description="SSR: serialize the router's loader data for embedding in HTML." />

<APICard name="hydrateLoaderData" type="function" signature={"hydrateLoaderData(router: Router, data: unknown): boolean"} description="Client: hydrate serialized loader data into the router so the initial render uses server-fetched data. Applies only a plain record and returns whether it did." />

<APICard name="redirect" type="function" signature="redirect(url: string, status?: RedirectStatus): never" description="Throw inside a loader to redirect the navigation before the layout renders. Default status 307." />

<APICard name="isRedirectError" type="function" signature="isRedirectError(err: unknown): boolean" description="Type guard — true when err is a redirect() sentinel. Re-throw it from your own try/catch." />

<APICard name="getRedirectInfo" type="function" signature="getRedirectInfo(err: unknown): { url: string; status: RedirectStatus } | null" description="Extract the target URL and status from a redirect() error, or null if not a redirect." />

<APICard name="notFound" type="function" signature="notFound(message?: string): never" description="Throw in a loader, a guard or route middleware to render the app's not-found page, or in a component to render the nearest NotFoundBoundary." />

<APICard name="isNotFoundError" type="function" signature="isNotFoundError(err: unknown): boolean" description="Type guard — true when err is a notFound() sentinel." />

<APICard name="stringifyLoaderDataForScript" type="function" signature={"stringifyLoaderDataForScript(data: object): string"} description="SSR: serialize loader data as a JavaScript expression for an executable inline <script>window.X=…</script> — the stringifyLoaderData escaping, plus every __proto__ object key emitted as a computed key so it stays an own property." />
<APICard name="stringifyLoaderData" type="function" signature={"stringifyLoaderData(data: Record<string, unknown>): string"} description="SSR: JSON-serialize loader data as script-safe JSON text (a JSON response or an application/json script block; use stringifyLoaderDataForScript for an executable window.X= assignment) — escapes <, U+2028 and U+2029, and throws a [Pyreon] error naming the key on a circular reference." />

<APICard name="getActiveRouter / setActiveRouter" type="function" signature={"getActiveRouter(): Router | null / setActiveRouter(router: Router | null): void"} description="Read the router from context (falling back to the module-level active router), or install a router without a RouterProvider." />

<APICard name="safeRedirectLocation / classifyRedirectTarget" type="function" signature={"safeRedirectLocation(target: string, base?: string): string / classifyRedirectTarget(target: string): { kind: 'internal' | 'external' | 'block'; url: string }"} description="Classify a redirect target; safeRedirectLocation passes internal paths and http(s) URLs through and maps blocked targets (e.g. protocol-relative or javascript:) to '/'. With base, a path of the app gets the base in front." />

<APICard name="classifyHref / toRouterPath" type="function" signature={"classifyHref(to: string, config?: LinkConfig): LinkKind / toRouterPath(to: string): string"} description="How Link classifies a target ('internal' | 'external' | 'hash' | 'protocol' | 'unsafe'), and the stripping of a same-origin absolute URL to a router path." />

### Components

<APICard name="RouterProvider" type="component" signature={"<RouterProvider router={router}>...</RouterProvider>"} description="Provide the router instance to the component tree via context." />

<APICard name="RouterView" type="component" signature={"<RouterView />"} description="Render the matched route component for the current route. Nest inside layouts for nested routing." />

<APICard name="Link" type="component" signature={"<Link to=\"/path\" activeClass=\"active\" exactActiveClass=\"exact-active\">...</Link>"} description="Navigation link that applies active classes and prefetches the route's code on hover, focus and touch start." />

<APICard name="useLink" type="hook" signature="useLink(props: LinkProps): UseLinkReturn" description="Everything Link puts on its anchor, for your own link component." />

<APICard name="NotFoundBoundary" type="component" signature={"<NotFoundBoundary fallback={() => <NotFound />}>...</NotFoundBoundary>"} description="Renders its fallback when a descendant throws notFound()." />

### Hooks

<APICard name="useRouter" type="hook" signature="useRouter(): Router" description="Access the router instance from within the component tree." />

<APICard name="useRoute" type="hook" signature={"useRoute(): () => ResolvedRoute"} description="Access the current resolved route as a reactive signal." />

<APICard name="useNavigate" type="hook" signature={"useNavigate(): (path: string) => void"} description="Returns a function that navigates to a path via router.push." />

<APICard name="useParams" type="hook" signature={"useParams<T extends Record<string, string>>(): T"} description="Snapshot of the current route's params (not reactive)." />

<APICard name="useLoaderData" type="hook" signature={"useLoaderData<T>(): () => T"} description="The current route's loader data as a reactive accessor; it updates in place when the data changes under the same loader key." />

<APICard name="useSearch" type="hook" signature={"useSearch<S>(): () => InferSearch<S>"} description="The search of the current page as its route's `search` reads it: checked, typed, reactive." />

<APICard name="useIsActive" type="hook" signature={"useIsActive(path: string, options?: { exact?: boolean }): () => boolean"} description="Reactive boolean for whether a path matches the current route (segment-aware prefix match)." />

<APICard name="useTransition" type="hook" signature={"useTransition(): () => boolean"} description="Reactive accessor — true while a route transition is in progress." />

<APICard name="useMiddlewareData" type="hook" signature={"useMiddlewareData(): () => Record<string, unknown>"} description="Reactive accessor for data set by the route's middleware chain." />

<APICard name="useBlocker" type="hook" signature="useBlocker(fn: BlockerFn, options?: BlockerOptions): { dispose(): void }" description="Register a navigation blocker. Returns true to block, false to allow. Tab close / reload prompts only when a blocker blocks (options.beforeUnload overrides)." />

<APICard name="onBeforeRouteLeave" type="hook" signature={"onBeforeRouteLeave(guard: NavigationGuard): () => void"} description="In-component guard called before navigating away from the current route." />

<APICard name="onBeforeRouteUpdate" type="hook" signature={"onBeforeRouteUpdate(guard: NavigationGuard): () => void"} description="In-component guard called when the route changes but the component is reused." />

### Context

<APICard name="RouterContext" type="constant" signature={"RouterContext: Context<Router>"} description="The router context object for advanced use cases." />

### Types

<APICard name="Router" type="type" signature="interface Router" description="The router instance interface with push, replace, back, guards, and signals." />

<APICard name="RouterOptions" type="type" signature="interface RouterOptions" description="Options for createRouter: routes, mode, base, dataEndpoint (single-fetch data endpoint URL, default `${base}/_pyreon/data`), scrollBehavior, and url (SSR)." />

<APICard name="RouteRecord" type="type" signature="type RouteRecord" description="Route record with path, component, name, meta, guards, loader, children, and redirect." />

<APICard name="RouteComponent" type="type" signature="type RouteComponent = ComponentFn | LazyComponent" description="A route component: either a regular component function or a lazy-loaded component." />

<APICard name="LazyComponent" type="type" signature="type LazyComponent" description="Lazy component wrapper returned by the lazy() helper." />

<APICard name="ResolvedRoute" type="type" signature="interface ResolvedRoute" description="A resolved route with path, params, query, hash, matched records, and merged meta." />

<APICard name="RouteMeta" type="type" signature="interface RouteMeta" description="Route metadata interface. Extendable via TypeScript module augmentation." />

<APICard name="NavigationGuard" type="type" signature={"type NavigationGuard = (to: ResolvedRoute, from: ResolvedRoute) => NavigationGuardResult | Promise<NavigationGuardResult>"} description="Guard function called before navigation commits." />

<APICard name="NavigationGuardResult" type="type" signature="type NavigationGuardResult = boolean | string | undefined | void" description="Guard return type: true or nothing to allow, false to cancel, string to redirect." />

<APICard name="RoutePath / ExternalHref / LinkKind" type="type" signature={"type RoutePath; type ExternalHref; type LinkKind = 'internal' | 'external' | 'hash' | 'protocol' | 'unsafe'"} description="RoutePath is the union of registered route paths (string when RegisteredRoutes is not augmented); ExternalHref is the template-literal type of hrefs Link treats as external (scheme://…, mailto:, tel:, …); LinkKind is the result of classifyHref." />

<APICard name="AfterEachHook" type="type" signature={"type AfterEachHook = (to: ResolvedRoute, from: ResolvedRoute) => void"} description="Hook function called after navigation commits. Cannot affect navigation." />

<APICard name="LoaderContext" type="type" signature={"interface LoaderContext { path: string; params: Record<string, string>; query: Record<string, string>; signal: AbortSignal; request?: Request }"} description="Context passed to route loader functions. path is the page the loader runs for (without base, query and hash). request is populated during SSR AND for serverLoaders run by the data endpoint on client navigations." />

<APICard name="RouteLoaderFn" type="type" signature={"type RouteLoaderFn = (ctx: LoaderContext) => Promise<unknown>"} description="Async loader function for fetching route data before navigation commits." />

<APICard name="RouteMiddleware" type="type" signature={"type RouteMiddleware = (ctx: RouteMiddlewareContext) => void | false | string | Promise<void | false | string>"} description="Per-route middleware, run before the route's beforeEnter. Return false to cancel, string to redirect." />

<APICard name="RouteMiddlewareContext" type="type" signature={"interface RouteMiddlewareContext { to: ResolvedRoute; from: ResolvedRoute; data: Record<string, unknown> }"} description="Context passed through the middleware chain. Accumulate state on ctx.data." />

<APICard name="RedirectStatus" type="type" signature="type RedirectStatus = 301 | 302 | 303 | 307 | 308" description="HTTP status for redirect(). Default 307 (method-preserving)." />

<APICard name="ScrollBehaviorFn" type="type" signature={"type ScrollBehaviorFn = (to: ResolvedRoute, from: ResolvedRoute, savedPosition: number | null) => \"top\" | \"restore\" | \"none\" | number"} description="Custom scroll behavior function for advanced scroll control." />

<APICard name="BlockerFn" type="type" signature={"type BlockerFn = (to: ResolvedRoute, from: ResolvedRoute) => boolean | Promise<boolean>"} description="Blocker function for useBlocker. Return true to block navigation." />

<APICard name="ExtractParams" type="type" signature={"type ExtractParams<T extends string>"} description="Utility type that extracts typed param keys from a path pattern string." />

<APICard name="RouterProviderProps" type="type" signature="interface RouterProviderProps" description="Props for the RouterProvider component." />

<APICard name="RouterViewProps" type="type" signature="interface RouterViewProps" description="Props for the RouterView component." />

<APICard name="LinkProps / UseLinkReturn" type="type" signature="interface LinkProps; interface UseLinkReturn" description="Props of Link and useLink, and what useLink returns." />

<BenchCallout id="router" />

<ComingFrom id="router" />

<InlineSell id="zero" />

<CrossSell id="router" />

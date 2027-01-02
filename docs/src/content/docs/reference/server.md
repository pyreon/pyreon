---
title: "@pyreon/server — API Reference"
description: "SSR + SSG + island architecture — createHandler(), prerender(), island(), serverIsland(), middleware chain"
---

> **Generated** from `server`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [server](/docs/server).

`@pyreon/server` is the production HTTP entry point and SSG generator. `createHandler()` produces a `(req: Request) => Promise<Response>` that handles SSR for every request, with a precompiled template (one parse at handler-creation, not per request) and middleware-chain support that short-circuits on the first `Response`. `prerender()` turns the same handler into a static-site generator. `island()` wraps a lazy-loaded component in a `<pyreon-island>` boundary with a hydration strategy (`load` / `idle` / `visible` / `interaction` / `media` / `never`) — the rest of the page stays HTML-only. `serverIsland()` is the INVERSE: a cacheable page with per-request SERVER-rendered holes — the marker self-activates on the client and fetches its fragment from the auto-mounted name-allowlisted endpoint.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

SSR handler + islands for web deployments; native apps have no server-rendered HTML

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- createHandler(&#123; App, routes, template?, clientEntry?, middleware?, mode?, collectStyles? &#125;)
- mode: "string" (renderToString) or "stream" (renderToStream with Suspense out-of-order)
- Middleware chain — `(ctx) => Response | void | Promise<…>`, short-circuit on first Response
- prerender(&#123; handler, paths, outDir, origin?, onPage? &#125;) — SSG with onPage callback
- island(loader, &#123; name?, hydrate, prefetch? &#125;) — lazy island with hydration strategy + optional prefetch hint; name is auto-derived from the const binding by @pyreon/vite-plugin (islands: true), explicit name wins
- Hydration strategies: "load" | "idle" | "visible" | "interaction" | "media(...)" | "never"
- serverIsland(loader, &#123; name, fallback?, cache? &#125;) — per-request server-rendered holes in cacheable pages (GET /_pyreon/fragment/&lt;name&gt;)
- renderPage(router, options) — the ONE string-mode render pipeline shared by handler + SSG + dev SSR
- Prefetch hints: "idle" | "visible" — pre-warm the chunk before the hydration trigger fires
- useRequestLocals() bridges middleware `ctx.locals` into the component tree
- Loader-data inline-script escaping — `</script>` becomes `<\/script>`

## Complete example

A full, end-to-end usage of the package:

```tsx
import { createHandler, prerender } from '@pyreon/server'
import { island, useRequestLocals } from '@pyreon/server/client' // for components: the browser loads them too
import { App } from './App'
import routes from './routes'

// SSR handler — one precompiled template, middleware chain, stream mode
const handler = createHandler({
  App,
  routes,
  clientEntry: '/src/entry-client.ts',
  mode: 'stream',
  middleware: [
    async (ctx) => {
      // Unset for anonymous visitors: a key with a value makes the page per-visitor.
      const user = await getUser(ctx.req.headers.get('cookie'))
      if (user) ctx.locals.user = user
    },
    async (ctx) => {
      if (ctx.path.startsWith('/admin') && !ctx.locals.user?.admin) {
        return new Response('Forbidden', { status: 403 })
      }
    },
  ],
})

export default { fetch: handler }

// SSG — generate a static site from the same handler
await prerender({
  handler,
  paths: ['/', '/about', '/blog/1', '/blog/2'],
  outDir: './dist',
  onPage: (path, html) => console.log(`generated ${path} (${html.length} bytes)`),
})

// Islands — hydrate selectively
const SearchBar = island(
  () => import('./SearchBar'),
  { name: 'SearchBar', hydrate: 'visible' },
)

// Inside a component:
function useUser() {
  return useRequestLocals().user as User | null
}
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`createHandler`](#createhandler-function) | function | Build a production SSR handler from your `App`, `routes`, and optional template / client entry / middleware. |
| [`renderPage`](#renderpage-function) | function | The ONE string-mode page-render pipeline — preload (lazy components + loaders, with `redirect()` catching) → render with… |
| [`island`](#island-function) | function | Wrap a lazily-loaded component in a `<pyreon-island>` boundary with a hydration strategy. |
| [`serverIsland`](#serverisland-function) | function | A marker fetches its fragment under the route base (`/sub/_pyreon/fragment/…` on a sub-path deploy): its own router's… |
| [`activateServerIslands`](#activateserverislands-function) | function | The MANUAL document-scan activator for `<pyreon-server-island>` markers, for static / no-full-hydrate hosts that are NOT… |
| [`useRequestLocals`](#userequestlocals-function) | function | Read middleware `ctx.locals` inside components during SSR (and inside server-island fragments / loaders): a frozen… |
| [`useIslandLocals`](#useislandlocals-function) | function | Read middleware `ctx.islandLocals` inside a server island while its fragment renders: data for islands ONLY, so a cached… |
| [`oncePerRequest`](#onceperrequest-function) | function | Run `middleware` once for a request that has more than one URL. |
| [`wrapServer`](#wrapserver-function) | function | A server that answers with `answer`, a function of yours that calls `server`: for something that has to sit OUTSIDE the… |
| [`holdUntilBodyEnds`](#holduntilbodyends-function) | function | Keep the request's handler scope (its stores, query cache, effects) alive until `response`'s body has been sent, failed… |
| [`currentRequest`](#currentrequest-function) | function | The incoming `Request` of the server request the calling code runs in, or `undefined` outside one (the browser, a… |
| [`remoteAddress`](#remoteaddress-function) | function | The client's socket address a runtime adapter published on the Request under `REMOTE_ADDRESS` (zero's node and bun… |
| [`hydrateIslands`](#hydrateislands-function) | function | Client-side counterpart to `island()`. |
| [`hydrateIslandsAuto`](#hydrateislandsauto-function) | function | Auto-discovered counterpart to `hydrateIslands()`. |
| [`islandsOnlyPages`](#islandsonlypages-function) | function | Islands-only page support for `@pyreon/server`'s own `startClient` (apps without `@pyreon/zero`). |
| [`storedPages`](#storedpages-constant) | constant | Hydration of stored pages for `@pyreon/server`'s own `startClient` (`@pyreon/zero` finds out by itself). |
| [`prerender`](#prerender-function) | function | Static-site generator built on `createHandler`. |

## API

### `createHandler` `function`

```ts
createHandler(options: HandlerOptions): (req: Request) => Promise<Response>
```

Build a production SSR handler from your `App`, `routes`, and optional template / client entry / middleware. The template is precompiled once at handler-creation (split into 4 parts to skip three string scans per request); a missing placeholder gets its place (the page inside the element with `id="app"`, the head tags before `</head>`, the scripts before `</body>`), and a template with no place for the page or the head tags throws at creation time, not per request. Middleware, API routes and response hooks run in the request's HANDLER scope (#5012): request-scoped state they use (`defineStore` stores, a module-level `QueryClient`, `useCookie`, state-tree hooks, `provide()`, effects) is per request and never reaches the page, which renders in its own fresh scope. `ctx.locals` is the one channel from middleware to the page: the page receives a frozen snapshot, and a key set to a value (not `undefined` / `null`; framework keys like `cspNonce` excepted) makes the request per-visitor, so EVERY response it sends leaves through one exit that sets `Cache-Control: private` and removes every shared-cache header (`CDN-Cache-Control`, any `*-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`), plus `x-pyreon-per-visitor: locals`. Return a `Response` to short-circuit the chain; a `text/event-stream` answer keeps the handler scope open until its body ends (`holdUntilBodyEnds` for any other streamed body). `mode: "stream"` uses `renderToStream` so Suspense boundaries flush out-of-order, and writes the `useHead()` registered before the first flush point into `<head>` (anything later arrives as a delta by inline script); `mode: "string"` uses `renderToString` (default). `onError(error, { request, phase })` receives every unexpected server error (`phase`: `middleware` — including API routes —, `render`, `stream`, `action` from zero server actions, `reported` via `ctx.reportError`, or since 0.64 `unhandled` — a promise that nothing waited for, reported by the servers that `@pyreon/zero` writes, with no `request`) to forward to Sentry / OpenTelemetry; it runs after the console line, never changes the 500 response, and a throwing hook is caught. `clientPreload: { app?, islands? }` (base-prefixed hrefs) emits `<link rel=modulepreload>` for what the client entry loads with a dynamic import, per page kind: `app` on a page that starts the app, `islands` on an islands-only page with an island to hydrate (string mode in the head; streaming puts the app set in the head and the islands set before the scripts). `@pyreon/zero` fills it from the client manifest for `startClientLazy`. `clientStyles: { shared?, routes?, islands?, lazy?, nonce? }` links the stylesheets of the built client at the end of the `<head>`: `shared` on every page, `routes[hmrId]` for each layout and page that is shown (an error page or a not-found page has its own, not those of the page that was asked for), `islands[name]` for each island that the page shows (streaming: those of an island that renders after the head went out stand in front of it, and an inline script moves them into the head once they have loaded), `lazy` (`shared` and `routes` again) for what `lazy()` loads there, on an islands-only page only, whose scripts never load it. `@pyreon/zero` fills it as well.

**Example**

```tsx
import { createHandler } from "@pyreon/server"

export default createHandler({
  App,
  routes,
  clientEntry: "/src/entry-client.ts",
  mode: "stream",  // or "string"
  onError: (error, { phase, request }) => Sentry.captureException(error, { tags: { phase } }),
})
```

**Common mistakes**

- A custom template with neither `<!--pyreon-app-->` nor an element with `id="app"` — throws at handler-creation, not per request
- Returning a `Response` from middleware and expecting downstream middleware to still run — the chain short-circuits on the first `Response`
- Reading `ctx.locals` from inside the component without `useRequestLocals()` — the component tree only sees locals when bridged through that hook
- Filling a store or a module-level `QueryClient` in middleware and expecting the page to read it — middleware runs in its own request scope; pass the data through `ctx.locals` and seed the page's store from `useRequestLocals()`
- Setting `ctx.locals.user = null` / a value for anonymous visitors when their pages should stay cacheable — leave the key unset (null also counts as absent); any key with a value makes the response per-visitor
- Keeping a rate limiter or counter in a `defineStore` store in middleware — stores are per request there; use a module-level `Map` or an external store
- Expecting `onError` to replace the response or to be awaited — it is a reporter: the client always gets the generic 500, and a returned promise is not awaited
- Forgetting to escape user data inserted into a custom template — `createHandler` only escapes its own loader-data injection (`</script>` → `<\/script>`); your template content is your responsibility

**See also:** `prerender` · `island` · `useRequestLocals`

---

### `renderPage` `function`

```ts
renderPage(App: ComponentFn, router: RenderablePageRouter | (() => RenderablePageRouter), path: string, options?: RenderPageOptions): Promise<RenderPageResult>
```

The ONE string-mode page-render pipeline — preload (lazy components + loaders, with `redirect()` catching) → render with head collection → CSS-in-JS style collect → loader-data inline script → HTTP status (403 when a guard or route middleware refused the page, 404 when no route has the address or a loader, guard or route middleware answers `notFound()`, the status of an error page, else 200; `denied` when a guard or middleware decided it: send that page `no-store`). Shared by `createHandler`, zero's SSG prerender entry, and zero's dev SSR middleware so per-page concerns can never drift between them again. **Islands-only pages:** when the matched chain's merged meta declares `hydrate: 'islands'` (zero's `export const hydrate = 'islands'`), the head gets `ISLANDS_ONLY_MARKER` (`<meta name="pyreon-hydrate" content="islands">`), the loader-data script is left out (the loader output is in the HTML; store state is still shipped for islands that share a store), `routeModules` is empty, and `result.hydrate` is `'islands'` (`'app'` otherwise). `createHandler`'s streaming path honours the same meta. Returns discriminated parts (`kind: "html" | "redirect" | "unmatched"`) for the caller to compose into its own template; template injection and streaming stay caller-specific by design. The router MUST be a per-request instance created AT `path` — `preloadRoute` warms caches but does not navigate; pass a function that creates it to create it inside the render's own request scope (its computeds then belong to the render). Always renders in a FRESH request scope: called from middleware or an API route it sees none of the caller's stores, query cache or context. **`collectStyles` is OPTIONAL and defaults to the CSS-in-JS collector registered on `globalThis.__PYREON_STYLER_COLLECT__`** (set by `@pyreon/styler`'s singleton on SSR init), so a page never ships class names whose CSS was left behind — pass one explicitly only to override the engine or add reset semantics. With `clientStyles` (as for `createHandler`), `result.stylesheets` names the stylesheets of the shown layouts, page and islands: link them at the end of the `<head>` (`TemplateData.styles`).

**Example**

```tsx
import { safeRedirectLocation } from "@pyreon/router"
import { renderPage } from "@pyreon/server"

const result = await renderPage(App, router, "/posts/42", {
  request: req,                  // loaders read cookies; redirect() works
  collectStyles: () => sheet.getStyleTag(),
})
// result.to is a path of the app: put the base in front (leave it out for an app at "/")
if (result.kind === "redirect") {
  return new Response(null, { status: result.status, headers: { Location: safeRedirectLocation(result.to, "/app") } })
}
if (result.kind === "html") compose(template, result)
```

**Common mistakes**

- Creating the router at a DIFFERENT url than `path` — `preloadRoute` does not navigate; the render shows the router's creation url, not `path`
- Expecting `kind: "unmatched"` without setting `bailOnUnmatched: true` — by default an empty match renders through (the notFoundComponent chain is the framework's 404 story)
- Wrapping the call in your own `runWithRequestContext` AND providing locals separately — pass `locals` in options; renderPage opens the request context itself
- Answering a redirect with `Response.redirect(result.to)` — `to` is a path (`/login`), and Node throws `Failed to parse URL` for it. Set the `Location` header
- Composing `loaderScript` into the template twice (it is already a complete `<script>` tag, not bare JSON)
- Passing a `collectStyles` that RESETS the sheet on a long-lived SSR server — @pyreon/styler inserts most rules once at module-eval, so a reset leaves every later page style-less; the default collector deliberately does not reset

**See also:** `createHandler` · `useRequestLocals`

---

### `island` `function`

```ts
island(loader: () => Promise<ComponentFn>, options: { name: string; hydrate?: HydrationStrategy; prefetch?: PrefetchStrategy }): ComponentFn
```

Wrap a lazily-loaded component in a `<pyreon-island>` boundary with a hydration strategy. The rest of the page stays HTML-only; only the island fetches its JS bundle and hydrates. Strategies: `"load"` (immediate), `"idle"` (`requestIdleCallback`), `"visible"` (IntersectionObserver), `"interaction"` (first focus/click/pointerenter/touchstart — also `"interaction(<events>)"` for custom event lists; clicks are REPLAYED on the equivalent live element after hydration so the first click both wakes the island AND fires the action), `"media(query)"` (matchMedia), `"never"` (HTML-only, no JS, its props are not written to the page). Props passed to an island that hydrates are JSON-serialized — non-JSON values (functions, symbols, undefined, children) are stripped, and the server renders that island from the same props the browser gets. Pair with `prefetch: "idle"` or `"visible"` to pre-warm the chunk BEFORE the hydration trigger fires — eliminates the blank-while-fetching flash on deferred-strategy islands. Prefetch is a no-op for `hydrate: "load"` (loader runs synchronously already) and `hydrate: "never"` (defeats the zero-JS strategy). **Lifetime:** an island ends when its marker unmounts — a router navigation, the router HMR swap, `<Show>` / `<For>`, a parent re-render, a Suspense swap: a hydrated island is unmounted (`onUnmount`, effects and `onMount` cleanups run), a trigger that has not fired is cancelled, a chunk still loading never mounts. Navigating back mounts one fresh instance.

**Example**

```tsx
// Visible-hydration paired with idle-prefetch — chunk arrives during
// browser idle so by scroll-in, hydration is instant.
const Comments = island(
  () => import("./Comments"),
  { name: "Comments", hydrate: "visible", prefetch: "idle" }
)

// Interaction-hydration — perfect for modals / dropdowns / command palettes.
const CommandPalette = island(
  () => import("./CommandPalette"),
  { name: "CommandPalette", hydrate: "interaction" }, // first focus/click/pointerenter/touchstart
)

// Hydration strategies: "load" | "idle" | "visible" | "interaction" | "media" | "never"
// Prefetch strategies:  "none" (default) | "idle" | "visible"
```

**Common mistakes**

- Passing function props (event handlers, callbacks) to an island that hydrates — they cannot be sent to the browser, so the server renders the island without them too (dev warns with their names), and calling one while the island renders throws. Create the function inside the island. A `hydrate: "never"` island keeps them: only the server renders it
- Passing children to an island that hydrates — dropped, on the server too, and dev warns; it cannot render arbitrary descendant trees from props. JSX in another prop arrives without its functions, and a component in it (`icon={<Icon />}`) becomes `null` with a dev error. A `hydrate: "never"` island keeps them all
- Forgetting to wire client-side hydration — under `@pyreon/vite-plugin` use `hydrateIslandsAuto(registry)` (the registry is auto-generated from `island()` calls); without a plugin use the manual `hydrateIslands({ Name: () => import("./Path") })`
- Using a duplicate `name` across two islands — the client-side registry collapses them, only one loader will fire
- Setting `prefetch: "idle"` on a `hydrate: "load"` island — load runs the loader synchronously, prefetch is redundant (silently suppressed; no `data-prefetch` attribute is emitted)
- Setting any `prefetch` on a `hydrate: "never"` island — defeats the whole zero-JS point of `never` (silently suppressed)
- Registering a `hydrate: "never"` island in `hydrateIslands({ ... })` — defeats the strategy by pulling the component module into the client bundle. The whole point of `never` is zero client JS. The runtime short-circuits never-strategy before the registry lookup so missing entries are silent (no `data-island-error="no-loader"`); the auto-registry omits never-strategy islands by design.
- A `hydrate: "visible"` island styled `display: contents` that holds only text — nothing in it has a box to observe, so it falls back to its nearest boxed ancestor and dev warns once. Wrap the text in an element. (Content under any number of `display: contents` wrappers, e.g. a nested `<PyreonUI mode>`, is fine: the trigger walks through them.)
- Using `"interaction"` for visible-on-load components — defeats the strategy. Use `"load"` for above-the-fold interactive content; reserve `"interaction"` for modals / dropdowns / command palettes that are interactive but only shown on user demand
- Relying on focus/pointerenter to trigger the SAME action as click for `"interaction"` — only clicks are replayed post-hydration. Non-click events trigger hydration but no replay (focus can\'t be reliably re-dispatched once the user has tabbed past; pointerenter is passive)

**See also:** `createHandler` · `hydrateIslands` · `hydrateIslandsAuto`

---

### `serverIsland` `function`

```ts
serverIsland(loader: () => Promise<{ default: ComponentFn } | ComponentFn>, options: { name: string; fallback?: VNodeChild; cache?: string }): ComponentFn
```

A marker fetches its fragment under the route base (`/sub/_pyreon/fragment/…` on a sub-path deploy): its own router's base, read in the component body, or — where no router runs (an islands-only page) — the base set with `setServerIslandBase` (zero sets its build base). The base never comes from the DOM: the fragment is inserted as HTML, so its origin and path must not be attacker-controllable — a non-path base, a name `isIslandName` refuses (no `/`, `\`, `%`, control characters or all-dots name — the ONE rule registration, the browser and zero's endpoint share, because a decoding proxy can un-escape a percent-encoded segment), or a URL that leaves the page's origin is refused. The INVERSE of `island()`: a static (CDN/ISR/prerender-cacheable) page with per-request SERVER-rendered holes. Every render emits only a `<pyreon-server-island>` marker carrying the name + codec-encoded props — the page contains nothing request-specific, so it stays cacheable. On the client each marker SELF-ACTIVATES on mount and fetches `GET /_pyreon/fragment/<name>?props=…` (auto-mounted by zero's createServer); the fragment renders per-request on the server with full request context (middleware locals, cookies — `useRequestLocals()` works inside). The endpoint is name-ALLOWLISTED — only registered islands render. Under zero every server-rendered marker is SIGNED (`data-page` + `data-sig`: HMAC over name, page pathname, encoded props and expiry, minted via `ctx.locals[SERVER_ISLAND_MINT]`); zero's endpoint verifies before decoding props (missing/tampered/expired → 403) and runs the declaring page's route middleware. A client-rendered marker retries a 403 with the signed marker from the current page's server HTML. `fallback` is the structural placeholder for no-JS clients and until the fragment arrives. `cache` sets the fragment response Cache-Control (default `no-store`) — only for fragments that do NOT vary on cookies/auth.

**Example**

```tsx
import { serverIsland } from '@pyreon/zero' // without zero: '@pyreon/server/client'

const CartBadge = serverIsland(() => import('../islands/CartBadge'), {
  name: 'CartBadge',
  fallback: <span class="badge">Cart</span>,
})

// page stays SSG/ISR/CDN-cacheable; the badge renders per request
;<CartBadge label="Cart" />
```

**Common mistakes**

- Authorizing from a prop inside the fragment — a signature proves the server rendered those props on that page, not for THIS visitor (a signed URL from one user's page replays for anyone the page's middleware admits until it expires), and a custom endpoint built on `renderServerIslandFragment` gets caller-chosen props. Authorize from the REQUEST (`useRequestLocals()`, the session cookie) — an island that reads a `userId` prop and returns that user's data is an IDOR by construction
- Running more than one server instance (or prerendering pages with server islands) without `PYREON_ISLAND_SECRET` — each process then signs with its own random secret, so a fragment only verifies on the process that rendered its page, and prerendered markers stay unsigned (403)
- Passing children — island props cross the fragment boundary as codec-encoded data; children are dropped (same contract as client islands)
- Setting `cache` on a cookie-varying fragment — the same auth poisoning class as ISR cacheKey; the no-store default exists for a reason
- Expecting the fragment to hydrate interactivity — fragments are server-rendered HTML; composing a client island() INSIDE a server island is a documented follow-up, not v1
- Rendering personalized data in the PAGE around the island — the page is the cacheable part; everything request-specific belongs inside the island, and data only the island needs goes in `ctx.islandLocals` (read with `useIslandLocals()`), never `ctx.locals` (which makes the page per-visitor)
- Two serverIsland() declarations with the same name — the endpoint serves the FIRST registration (dev-mode warns)

**See also:** `activateServerIslands`

---

### `activateServerIslands` `function`

```ts
(base?: string) => () => void
```

The MANUAL document-scan activator for `<pyreon-server-island>` markers, for static / no-full-hydrate hosts that are NOT a `@pyreon/zero` app. Each marker normally SELF-ACTIVATES on mount (a `ref` fires `activateServerIslandElement`) — that is what wins the lazy-route timing race in a zero app, and `zero`'s `startClient` does NOT call this function. Call `activateServerIslands()` yourself only when server islands are embedded in a page with no client-side mount/hydrate cycle to trigger the per-marker self-activation (a plain static HTML page, a non-Pyreon host rendering Pyreon-produced markup). `base` prefixes the fragment-fetch URL when the app is deployed under a subpath. Returns a disposer that stops the scan's observer.

**Example**

```tsx
// A static HTML page embedding server-island markup with no
// Pyreon client mount cycle of its own:
import { activateServerIslands } from '@pyreon/server/client'

const stop = activateServerIslands('/my-app') // subpath deploy
// stop() to tear down if the page unmounts / navigates away in an SPA shell
```

**Common mistakes**

- Calling this in a `@pyreon/zero` app — `startClient` never calls it because each marker already self-activates on mount; calling it there is redundant (though harmless) work
- Importing from `@pyreon/server` instead of `@pyreon/server/client` — like `island`, this is client-code and lives on the client-safe subpath

**See also:** `serverIsland` · `island`

---

### `useRequestLocals` `function`

```ts
useRequestLocals(): Readonly<RequestLocals>
```

Read middleware `ctx.locals` inside components during SSR (and inside server-island fragments / loaders): a frozen snapshot taken when the render started (each own enumerable key read once then; keys added later are not seen; a write throws `[Pyreon] useRequestLocals() is read-only`). Type keys by augmenting `interface RequestLocals` from `@pyreon/server`. A request whose locals hold a key set to a value (not `undefined` / `null`; framework keys excepted) is per-visitor: no shared caching of any response, never stored or served by ISR. Returns an empty record outside a request context (client render). A component imports it from `@pyreon/server/client`, which runs in the browser; `@pyreon/server` exports it for code only the server loads.

**Example**

```tsx
import { useRequestLocals } from '@pyreon/server/client'

declare module '@pyreon/server' {
  interface RequestLocals { user?: { name: string } }
}

function Header() {
  return <span>{useRequestLocals().user?.name ?? 'Guest'}</span>
}
```

**Common mistakes**

- Importing it from `@pyreon/zero` — it lives in `@pyreon/server` (zero does not re-export it)
- Importing it from `@pyreon/server` in a component — that entry reaches `node:` modules, so the page does not start in the dev server; import it from `@pyreon/server/client`
- Calling it with a type argument `useRequestLocals<{ user }>()` — the API is non-generic; augment `RequestLocals` instead
- Writing to it from a component — it is read-only; middleware owns `ctx.locals`

**See also:** `createHandler` · `holdUntilBodyEnds` · `remoteAddress` · `useIslandLocals`

---

### `useIslandLocals` `function`

```ts
useIslandLocals(): Readonly<IslandLocals>
```

Read middleware `ctx.islandLocals` inside a server island while its fragment renders: data for islands ONLY, so a cached page shell stays shared while its islands are personalised. The page render never receives it (no API reads it there; `useIslandLocals()` returns `{}` and warns in dev), so it does not make the page per-visitor, unlike `ctx.locals`. A frozen snapshot taken when the fragment render starts; a fragment that receives a key set to a value (not `undefined` / `null`), or whose island calls `useIslandLocals()` at all (even with none), answers `Cache-Control: private, no-store` whatever the island's `cache` says. Type keys by augmenting `interface IslandLocals`. `renderServerIslandFragment(name, props, locals, islandLocals)` provides it for a custom endpoint.

**Example**

```tsx
import type { Middleware } from '@pyreon/server'
import { useIslandLocals } from '@pyreon/server'

declare module '@pyreon/server' {
  interface IslandLocals { cartCount?: number }
}

// Only for a visitor with a cart; the page shell stays cacheable.
export const cart: Middleware = async (ctx) => {
  const id = cartIdFrom(ctx.req)
  if (id) ctx.islandLocals.cartCount = await countCart(id)
}

// islands/CartBadge.tsx, rendered only in its fragment
export default () => <span>Cart ({useIslandLocals().cartCount ?? 0})</span>
```

**Common mistakes**

- Reading it in the page around the island — the page never receives island locals; it gets `{}`. Data the page renders goes in `ctx.locals` (which makes the page per-visitor)
- Putting per-visitor data an island alone needs in `ctx.locals` — that marks the page per-visitor, so the shell is never cached or shared; use `ctx.islandLocals`
- Expecting zero's session to keep the shell shared — a session with data is page data (the page can read it), so it marks the page; run `sessionMiddleware` only for the fragment endpoint and API routes to keep signed-in shells shared

**See also:** `serverIsland` · `useRequestLocals`

---

### `oncePerRequest` `function`

```ts
oncePerRequest(middleware: Middleware): Middleware
```

Run `middleware` once for a request that has more than one URL. Middleware that reads `ctx.url` or `ctx.path` runs for each URL a request stands for: a page whose param has an escape (`/verify/YWJj%3D%3D`, then `/verify/YWJj==`), a request outside `base`, and in zero a server action, an OG image or a server-island fragment and then the page it acts for. Wrap middleware that uses something up (a one-time token, a refresh token). It runs for the first URL; what it puts in `ctx.locals` is there for the others. Also exported from `@pyreon/zero/middleware`.

**Example**

```tsx
import { createHandler, oncePerRequest } from '@pyreon/server'

const redeemLink = oncePerRequest(async (ctx) => {
  const token = /^\/verify\/([^/]+)/.exec(ctx.url.pathname)?.[1]
  if (token === undefined) return
  if (!(await redeem(decodeURIComponent(token)))) return new Response('This link was already used', { status: 410 })
})

const handler = createHandler({ App, routes, middleware: [redeemLink] })
```

**Common mistakes**

- Wrapping a rule that admits or refuses by path — it has to see every URL the request stands for; wrapped, it sees only the first. The same goes for middleware that copies such a decision to another key of `ctx.locals`
- Leaving a middleware that redeems a token from the path unwrapped — a token with an escape (`%3D`) is redeemed twice, and the second time is refused

**See also:** `createHandler` · `useRequestLocals`

---

### `wrapServer` `function`

```ts
wrapServer<S extends (req: Request) => Promise<Response>>(server: S, answer: (req: Request) => Promise<Response>): S
```

A server that answers with `answer`, a function of yours that calls `server`: for something that has to sit OUTSIDE the whole server, like an error tracker that wraps the handler. Works for the result of `createHandler`, zero `createServer` and `createISRHandler`. The result carries everything the server does: its middleware runs in front of a cache around it, `zero dev` finds its `middleware`, `actions` and `serverIslands`, and the purges (`revalidateNow`, …) are on it. A plain function around a server hides all of that; dev warns once with a `[Pyreon]` message. `zero dev` renders pages itself and does not call `answer`. For a request logger, or anything else a middleware can do, use `middleware`.

**Example**

```tsx
import { wrapServer } from '@pyreon/server'
import { createServer } from '@pyreon/zero/server'

const server = createServer({ routes, routeMiddleware, apiRoutes })
export default wrapServer(server, (req) => tracker.wrapRequest(req, () => server(req)))
```

**Common mistakes**

- Exporting `(req) => server(req)` instead — `zero dev` then runs without the middleware of the server, and a `createISRHandler` around it looks up before any middleware ran
- Calling `server` with a NEW `Request` (a clone, a rewritten URL) — it lacks what the runtime attached to the first one (`remoteAddress`), and behind a `createISRHandler` the middleware runs again
- Passing the function first — the first argument is the server; anything else throws when the server starts

**See also:** `createHandler`

---

### `holdUntilBodyEnds` `function`

```ts
holdUntilBodyEnds(response: Response, request?: Request): Response
```

Keep the request's handler scope (its stores, query cache, effects) alive until `response`'s body has been sent, failed or been cancelled (or `request.signal` aborts), and return the response to send. For a streamed body an API route or middleware returns (NDJSON, a chunked download) that creates effects or reads request state while it is sent: without it the scope ends when the handler returns and an effect created later is disposed at once (dev warns). A `text/event-stream` answer is held automatically. Outside a server request, or for a HEAD request or a bodiless response, the response is returned as is.

**Example**

```tsx
import { holdUntilBodyEnds } from '@pyreon/server'

export const GET = ({ request }: { request: Request }) =>
  holdUntilBodyEnds(new Response(ndjsonStream(), { headers: { 'content-type': 'application/x-ndjson' } }), request)
```

**Common mistakes**

- Creating an effect in a streamed body after the handler returned without it — the request scope has ended, the effect runs once and never again

**See also:** `createHandler`

---

### `currentRequest` `function`

```ts
currentRequest(): Request | undefined
```

The incoming `Request` of the server request the calling code runs in, or `undefined` outside one (the browser, a script, an SSG build, a bare `renderToString`). Request-scoped: read from the request's async context, never a module slot, so concurrent requests each see their own. Defined in middleware, API routes, server actions, loaders and the page render under `createHandler` and `@pyreon/zero`; a custom server passes the request to `runWithRequestContext(fn, { request })` or `renderPage`. Read during a page render it makes the response per-visitor (no shared-cache permission; ISR neither stores nor serves it), because a page built from what the visitor sent is that visitor's. `useCookie` (`@pyreon/storage`) reads cookies through it on the server. Server-only.

**Example**

```tsx
// src/language.ts: for middleware, API routes and actions
import { currentRequest } from '@pyreon/server'

export const language = () => currentRequest()?.headers.get('accept-language') ?? 'en'
```

**Common mistakes**

- Copying the request (or a header) into a module variable to read later — that slot is shared by every request in flight; call `currentRequest()` where you need it
- Reading it in a page that should be ISR-cached — the page becomes per-visitor and is rendered for every request; keep a cached page independent of the visitor and render visitor data on the client
- Importing it into a component — a component runs in the browser too, and `@pyreon/server` is server-only. Read a cookie with `useCookie` (`@pyreon/storage`), and what middleware put into `ctx.locals` with `useRequestLocals()` from `@pyreon/server/client`

**See also:** `createHandler` · `renderPage`

---

### `remoteAddress` `function`

```ts
remoteAddress(request: Request): string | undefined
```

The client's socket address a runtime adapter published on the Request under `REMOTE_ADDRESS` (zero's node and bun adapters, `zero dev`), or `undefined`. Nothing in the request can forge it. Not in `ctx.locals`: every locals key reaches the page and makes it per-visitor.

**Example**

```tsx
import { remoteAddress } from '@pyreon/server'

const logIp: Middleware = (ctx) => console.log(remoteAddress(ctx.req) ?? 'unknown')
```

**Common mistakes**

- Reading `ctx.locals.remoteAddress` — no longer set; use `remoteAddress(ctx.req)`

**See also:** `createHandler`

---

### `hydrateIslands` `function`

```ts
hydrateIslands(registry: Record<string, () => Promise<ComponentFn | { default: ComponentFn }>>, options?: { root?: () => Promise<ComponentFn | { default: ComponentFn }> }): () => void
```

Client-side counterpart to `island()`. Walks every `<pyreon-island>` element on the page and schedules hydration per its `data-hydrate` strategy. Manual form: the user maintains the `Name → loader` mapping by hand (must match every `island()` `name` field). Returns a cleanup that ENDS every island it scheduled: pending triggers are cancelled, in-flight chunks never mount, hydrated islands are unmounted (`onUnmount` / effects / `onMount` cleanups run, their DOM is removed). A static page has no component tree to notice island DOM leaving, so a host that removes or replaces island DOM itself (an `innerHTML` swap, its own navigation) calls this cleanup; HMR passes it to `import.meta.hot.dispose`. An island already live from an earlier call is never hydrated twice. `options.root` wraps every island the call hydrates in a component of yours (the providers a standalone island needs: a theme, a UI system's root scope); it is loaded once, with the first island that hydrates, and must render only its children so the island still adopts its server HTML. Use `hydrateIslandsAuto()` under `@pyreon/vite-plugin` to skip the manual sync. Imported from `@pyreon/server/client`, NOT from `@pyreon/server` (server-only entry).

**Example**

```tsx
import { hydrateIslands } from "@pyreon/server/client"

hydrateIslands({
  Counter:  () => import("./Counter"),
  SearchBar: () => import("./SearchBar"),
  // hydrate: "never" islands are intentionally omitted —
  // registering them defeats the zero-JS contract.
})
```

**Common mistakes**

- Registry key must match the `island()` `name` field exactly — typo / drift causes runtime `data-island-error="no-loader"`. Use `hydrateIslandsAuto()` to eliminate this manual sync.
- Including a `hydrate: "never"` island in the registry — defeats the strategy by pulling its module into the client bundle. Skip never-islands; the runtime short-circuits silently for them.
- Importing from `@pyreon/server` instead of `@pyreon/server/client` — the main entry is server-only and stubs/throws on client-side use.
- Replacing island DOM (an `innerHTML` swap, a hand-rolled page transition) without calling the returned cleanup — the island's effects, timers and listeners keep running against detached DOM. Removal the framework did not perform is not observed; call the cleanup.
- A `root` that renders an element around its children (`<div class="theme">{props.children}</div>`) — the server rendered the island without it, so the island no longer matches its HTML. Render only providers: `provide(...)` and `return props.children`.

**See also:** `island` · `hydrateIslandsAuto`

---

### `hydrateIslandsAuto` `function`

```ts
hydrateIslandsAuto(registry: AutoIslandRegistry, options?: HydrateIslandsOptions): () => void
```

Auto-discovered counterpart to `hydrateIslands()`. Under `@pyreon/vite-plugin` (`pyreon({ islands: true })` is the default), the plugin pre-scans your source for `island()` declarations and emits a `virtual:pyreon/islands-registry` virtual module. The user imports it into `entry-client.ts` and passes it here. Eliminates the manual `Name → loader` sync that drives the #1 author foot-gun for islands. Never-strategy islands are omitted from the auto-registry by design — their components stay out of the client bundle. `options` is forwarded to `hydrateIslands` (`root`).

**Example**

```tsx
// src/entry-client.ts
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto } from "@pyreon/server/client"
import * as registry from "virtual:pyreon/islands-registry"

hydrateIslandsAuto(registry)
```

**Common mistakes**

- Calling without the registry argument — the function takes the imported virtual module explicitly. The user-side `import` is what lets the plugin\'s `resolveId` hook run; importing from inside `@pyreon/server/client` would fail at build time because Rolldown\'s static-import analysis runs before plugin resolveId hooks for workspace sources.
- Using under a non-Vite bundler — the virtual module only exists under `@pyreon/vite-plugin`. Fall back to manual `hydrateIslands({ ... })` for non-Vite consumers.
- Setting `pyreon({ islands: false })` and still calling `hydrateIslandsAuto()` — the plugin emits a stub registry that throws at runtime with a clear error message. Either re-enable islands (the default) or use `hydrateIslands({ ... })` instead.

**See also:** `hydrateIslands` · `island`

---

### `islandsOnlyPages` `function`

```ts
islandsOnlyPages(start: () => () => void): IslandsOnlyPages
```

Islands-only page support for `@pyreon/server`'s own `startClient` (apps without `@pyreon/zero`). Pass the result as `startClient({ App, routes, islandsOnly })`: on a page the server marked islands-only (route `meta: { hydrate: 'islands' }`, so `createHandler` wrote `<meta name="pyreon-hydrate" content="islands">` and no loader data), `start` runs INSTEAD of the app (no router, no tree hydration) and its return is the cleanup; on an app page a client-side navigation to an islands-only route becomes a full page load (never for the current path). A separate function so the marker check, the guard and the islands runtime enter a bundle only when the app imports it: an app that never uses the mode pays 47 B gzip in `startClient` (measured, Vite production build). Without it, a marked page starts the whole app and warns in dev. `ISLANDS_ONLY_SELECTOR` is the matching CSS selector.

**Example**

```tsx
// src/entry-client.ts
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto, islandsOnlyPages, startClient } from "@pyreon/server/client"
import * as registry from "virtual:pyreon/islands-registry"

startClient({ App, routes, islandsOnly: islandsOnlyPages(() => hydrateIslandsAuto(registry, { root: () => import("./IslandRoot") })) })
```

**Common mistakes**

- Calling `startClient({ App, routes })` alone on an app with islands-only routes: a marked page has no loader data, so the app re-runs the loaders in the browser and hydrates a page that was meant to stay static. Pass `islandsOnly`.
- `<Link>` inside an island on an islands-only page: there is no router there. Use `<a href>`.

**See also:** `hydrateIslandsAuto` · `renderPage` · `createHandler`

---

### `storedPages` `constant`

```ts
const storedPages: StoredPages
```

Hydration of stored pages for `@pyreon/server`'s own `startClient` (`@pyreon/zero` finds out by itself). A page written by `prerender()`, or kept by a page cache, is answered for more addresses than the one it was rendered for: a static host sends `/orders` for `/orders?page=3` too. Pass it as `startClient({ App, routes, storedPages })`: such a page keeps its markup, hydrates as it was rendered and then goes to its address. Without it the page is rendered afresh in the browser once its route has loaded, with the data of its address, and warns in dev. A value on purpose: an app that stores no page does not import it.

**Example**

```tsx
// src/entry-client.ts
import { startClient, storedPages } from "@pyreon/server/client"

startClient({ App, routes, storedPages })
```

**Common mistakes**

- Leaving it out in an app that writes its pages with `prerender()`: a page opened with a query (`?utm_source=mail`) shows the right content, but its markup is built again in the browser, and focus, scroll and typed text in it are lost.

**See also:** `prerender`

---

### `prerender` `function`

```ts
prerender(options: PrerenderOptions): Promise<PrerenderResult>
```

Static-site generator built on `createHandler`. Walks the `paths` array (or async generator), invokes the handler for each path, and writes the rendered HTML to `outDir/<path>.html`. The `onPage(path, html)` callback fires per page so callers can post-process or stream output. Validates `outDir` against path traversal (`../` segments are rejected). Errors per-page are collected in the result, not thrown.

**Example**

```tsx
await prerender({
  handler,
  paths: ["/", "/about", "/blog/1", "/blog/2"],
  outDir: "./dist",
})
```

**Common mistakes**

- Passing a relative `outDir` and being surprised when it resolves against `process.cwd()` — pass an absolute path for predictability
- Expecting per-page errors to throw — they\'re collected in `result.errors`; check the array after `await`
- Generating thousands of paths without batching — the function processes the array sequentially; if you need parallelism, batch the `paths` array yourself

**See also:** `createHandler` · `storedPages`

---

## Package-level notes

> **Stream mode:** `mode: "stream"` uses `renderToStream`. The document head goes out at the render's FIRST flush point: the shell's first real wait (an awaited async component, a `lazy()` whose chunk is still loading, a Promise child or an async template hole, outside Suspense), its first 4 KB, or the end of the shell, whichever comes first (#5011). Every `useHead()` registered by then (title, meta, link, JSON-LD) is in `<head>` of the first chunk, so a synchronous shell has its whole head there, as in string mode; the first byte waits only for the synchronous render up to that point. Anything registered later (after an await in the shell, or in a Suspense boundary that resolves later) cannot change the sent `<head>`: an inline script (CSP nonce honoured) carries only what changed, after the shell, after each swap and at the end, keyed so hydration adopts it. A key two components share goes to the later one in the tree (render position, as in string mode), however late boundaries resolve; a fallback's entries are retracted at its swap and never override a key set outside the fallback, and a timed-out or failed boundary's content entries are retracted. Crawlers that do not run scripts see only the first chunk's head, so register a page's title and SEO meta before its first await and outside Suspense. `htmlAttrs` / `bodyAttrs` registered by then are written into the shell's `<html>` / `<body>` tags (the string-mode rule, with the ownership markers); a later change goes through the same script. A component that throws `redirect()` (#5209) is answered with the redirect's 3xx while the headers have not gone out (the render stops), as in string mode. After that it is a client-side redirect: a `location.replace` script (CSP nonce honoured) and a meta refresh, the target checked as for a 3xx (`safeRedirectLocation`), and the document closes without the client entry. To always answer an HTTP redirect, throw it from the route's loader or a guard, which run before the response starts.

> **Loader-data escaping:** Inline script JSON is rewritten — `</script>` becomes `<\/script>` to prevent breaking out of the wrapping `<script>` tag. User data in a custom template is your responsibility; only the loader-data injection point is escaped.

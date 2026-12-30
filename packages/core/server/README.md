# @pyreon/server

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

SSR handler + SSG prerenderer + island architecture for Pyreon.

`createHandler({ App, routes, … })` produces a Web-standard `(req: Request) => Promise<Response>` for SSR — the HTML template is precompiled ONCE at handler creation (not per request), and a middleware chain short-circuits on the first returned `Response`. `prerender({ handler, paths, outDir, onPage? })` turns the same handler into a static-site generator. `island(loader, { name, hydrate, prefetch? })` wraps a lazy-loaded component in a `<pyreon-island>` boundary with a hydration strategy (`load` / `idle` / `visible` / `media(...)` / `interaction(...)` / `never`) and an optional prefetch hint. Client hydration helpers (`startClient`, `hydrateIslands`, `hydrateIslandsAuto`) live at the tree-shakeable `/client` subpath.

Also exported from this package:

- **`renderPage(App, router, path, options?)`** — the ONE string-mode render pipeline shared by `createHandler`, SSG prerendering, and zero's dev SSR: preload (lazy components + loaders), render, head collection, optional `collectStyles`, loader-data serialization — all inside `runWithRequestContext`. Returns composable parts (`{ kind: 'html', appHtml, head, loaderScript, status }`) or a `{ kind: 'redirect' }` descriptor.
- **`serverIsland(loader, { name, fallback?, cache? })`** — the inverse of a client island: a cacheable page with per-request SERVER-rendered holes, fetched from the name-allowlisted fragment endpoint (`GET /_pyreon/fragment/<name>`) with no-JS fallback content and opt-in fragment caching. Under zero, markers are signed per page and the endpoint refuses (403) anything it did not sign and runs the page's route middleware. See [Zero → Server Islands](https://pyreon.dev/docs/zero#server-islands).

For most apps, the higher-level `@pyreon/zero` meta-framework wraps this package and adds routing conventions / SSG roadmap / adapters. Reach for `@pyreon/server` directly when you want the building blocks without the meta-framework opinions.

## Install

```bash
bun add @pyreon/server @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/runtime-server @pyreon/router @pyreon/head
```

## Quick start — SSR

```ts
// server.ts
import { createHandler } from '@pyreon/server'
import { App } from './App'
import { routes } from './routes'

declare module '@pyreon/server' {
  interface RequestLocals { user?: { name: string; admin: boolean } }
}

const handler = createHandler({
  App,
  routes,
  clientEntry: '/src/entry-client.ts',
  mode: 'stream',                   // 'string' (renderToString, default) or 'stream' (renderToStream)
  collectStyles: () => sheet.getStyleTag(), // inline @pyreon/styler CSS into <head>
  middleware: [
    // Unset for anonymous visitors: a key with a value makes the page per-visitor (no shared caching).
    async (ctx) => { const user = await getUser(ctx.req.headers.get('cookie')); if (user) ctx.locals.user = user },
    async (ctx) => {
      if (ctx.url.pathname.startsWith('/admin') && !ctx.locals.user?.admin) {
        return new Response('Forbidden', { status: 403 })
      }
    },
  ],
})

Bun.serve({ fetch: handler, port: 3000 })
```

```tsx
// In a component, read middleware-supplied locals:
import { useRequestLocals } from '@pyreon/server/client'
function Layout() {
  return <span>Hi {useRequestLocals().user?.name ?? 'guest'}</span>
}
```

## SSG

```ts
import { createHandler, prerender } from '@pyreon/server'

const handler = createHandler({ App, routes })
const result = await prerender({
  handler,
  paths: ['/', '/about', '/blog'],
  outDir: 'dist',
  onPage: (path, html) => console.log(`✓ ${path} (${html.length}b)`),
})
console.log(`Generated ${result.pages} pages in ${result.elapsed}ms`)
```

A static host sends the same file for every query, `/about?utm_source=mail` too. Tell the client that pages are stored, and such a page keeps its markup and then goes to its address; without the option it is rendered again in the browser:

```ts
import { startClient, storedPages } from '@pyreon/server/client'

startClient({ App, routes, storedPages })
```

For a richer SSG pipeline (dynamic `getStaticPaths`, per-locale 404s, sitemap, redirects manifest, ISR), use `@pyreon/zero` — it wraps `prerender` and adds the conventions.

## Islands

```ts
// SearchBar.island.ts
import { island } from '@pyreon/server/client'

export const SearchBar = island(() => import('./SearchBar'), {
  name: 'SearchBar',
  hydrate: 'visible',
  prefetch: 'idle',
})
```

```tsx
// In your SSR template — the island renders a <pyreon-island> custom element
<SearchBar placeholder="Search…" />
```

```ts
// entry-client.ts
import { hydrateIslands } from '@pyreon/server/client'

hydrateIslands({
  SearchBar: () => import('./SearchBar'),
})
```

### Hydration strategies

| Strategy | When |
|----------|------|
| `'load'` | Synchronously on page load (above-the-fold interactive content) |
| `'idle'` | During browser idle (`requestIdleCallback`) — non-critical UI |
| `'visible'` | When the island enters the viewport (`IntersectionObserver`) |
| `'media(<query>)'` | When a media query matches (`'media(min-width: 768px)'`) |
| `'interaction(<events>)'` | On first user interaction (default `focus` / `click` / `pointerenter` / `touchstart`); first click is **replayed** post-hydration |
| `'never'` | Never hydrate — SSR-only zero-JS surface |

An island's `<pyreon-island>` marker carries `data-island-state` (`awaiting-interaction` / `hydrating`) while it waits or hydrates, then `data-island-hydrated` once hydration has finished. A failed island carries `data-island-error` instead. Tests and devtools can wait for `[data-island-hydrated]`.

### Prefetch hints

```ts
island(loader, { hydrate: 'visible', prefetch: 'idle' })   // chunk warms during idle
island(loader, { hydrate: 'idle',    prefetch: 'visible' }) // chunk warms on viewport entry
```

The prefetch hint independently schedules the loader so the underlying module is already cached when the hydration trigger fires. **Suppressed** (`data-prefetch` not emitted) when `hydrate: 'load'` (already eager) or `hydrate: 'never'` (defeats the zero-JS strategy).

### `hydrate: 'never'` rule

A `never`-strategy island MUST NOT have a registry entry. The whole point is shipping zero client JS; registering a loader pulls the component module into the client bundle graph even though the loader never fires. The auto-registry (via `@pyreon/vite-plugin`'s `islands: true`) omits never-islands by design.

### Auto-registry (recommended)

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
export default { plugins: [pyreon({ islands: true })] }
```

```ts
// entry-client.ts
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto } from '@pyreon/server/client'
import * as registry from 'virtual:pyreon/islands-registry'
hydrateIslandsAuto(registry)
```

An island hydrated this way is its own root. When islands read context (a theme), pass a root that provides it; it loads with the first island that hydrates and must render only its children (providers, no element), so each island still adopts its server HTML:

```ts
hydrateIslandsAuto(registry, { root: () => import('./IslandRoot') })
```

A route whose matched chain declares `meta: { hydrate: 'islands' }` renders as an islands-only page (`renderPage` and both `createHandler` modes): the head carries `<meta name="pyreon-hydrate" content="islands">` (`ISLANDS_ONLY_MARKER`), and the loader-data script and the route's modulepreloads are left out. `@pyreon/zero` declares it with `export const hydrate = 'islands'`; its client hydrates only the islands on such a page.

Without `@pyreon/zero`, tell `startClient` what to run on such a page instead of the app. `islandsOnlyPages(start)` builds the option: on a marked page `start` runs (no router, no tree hydration), and on an app page a client-side navigation to an islands-only route becomes a full page load:

```ts
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto, islandsOnlyPages, startClient } from '@pyreon/server/client'
import * as registry from 'virtual:pyreon/islands-registry'

startClient({ App, routes, islandsOnly: islandsOnlyPages(() => hydrateIslandsAuto(registry)) })
```

It is a separate import so that an app that never uses islands-only pages ships none of it: `startClient` costs 47 B gzip more than without the option (Vite production build), while the islands runtime the option pulls in is about 2.3 KB gzip.

`createHandler({ clientPreload: { app, islands } })` adds `<link rel="modulepreload">` for what the client entry loads with a dynamic import, per page kind: `app` on a page that starts the app, `islands` on an islands-only page that has an island to hydrate. `@pyreon/zero` fills it from the client build manifest.

`createHandler({ clientStyles: { shared, routes, islands, nonce } })` links the stylesheets of the built client: `shared` on every page, in `routes`, by the `hmrId` of a route's `lazy()`, those of the layouts and the page that are shown, and in `islands`, by name, those of the islands that the page shows. They stand at the end of the `<head>`. `renderPage` takes the same option and names them in `result.stylesheets`. `@pyreon/zero` fills it from the client build manifest.

The Vite plugin scans every `island(() => import('PATH'), { name })` call at `buildStart` and emits the registry as a virtual module — no manual sync needed. Drop-in replacement for `hydrateIslands({ ... })`.

For project-wide foot-gun detection (duplicate names, nested islands, dead islands, registry mismatch, never-with-registry-entry), run `pyreon doctor --only islands-audit`.

## startClient — full hydration

```ts
// entry-client.ts
import { startClient } from '@pyreon/server/client'
import { App } from './App'
import { routes } from './routes'

startClient({ App, routes, container: '#app' })
```

Pairs with `createHandler` for the full SSR → hydration flow. Hydrates the router state from `window.__PYREON_LOADER_DATA__` and calls `router.replace(...)` on SPA cold-start so direct URL navigation works.

On a server-rendered page, `startClient` hydrates once the route's components have loaded and the initial navigation's guards have decided (`router.preloadComponents`), as `@pyreon/zero`'s client does. Until then the server's markup stays on screen, untouched, and no component of the route runs. When the guards approve, hydration adopts the server's nodes (node identity, typed values and focus survive). When they refuse or redirect, nothing of the refused route ever runs. Calling the returned cleanup before hydration removes the server's markup, as it does after hydration.

`startClient` hard-throws if called server-side.

## Templates

```ts
import { processTemplate, DEFAULT_TEMPLATE } from '@pyreon/server'

const html = processTemplate(DEFAULT_TEMPLATE, {
  head: '<title>Page</title>',
  app: '<div id="app"></div>',
  scripts: '<script src="/entry-client.js" type="module"></script>',
})
```

`compileTemplate(template)` precompiles a template once (faster for high-traffic SSR); `processCompiledTemplate(compiled, data)` runs the compiled form per request. `createHandler` does this for you automatically.

`buildScripts(data)` generates the `<script>` tags for hydration (loader-data + client-entry). Inline-script bodies have `</script>` escaped to prevent breakout.

## Middleware

```ts
createHandler({
  App,
  routes,
  middleware: [
    // Set request-scoped data
    // Unset for anonymous visitors: a key with a value makes the page per-visitor (no shared caching).
    async (ctx) => { const user = await getUser(ctx.req.headers.get('cookie')); if (user) ctx.locals.user = user },
    // Short-circuit with a Response
    async (ctx) => {
      if (ctx.url.pathname === '/api/health') return new Response('OK')
    },
    // Headers / logging
    (ctx) => { console.log(ctx.req.method, ctx.path) },
  ],
})
```

Each middleware receives `ctx: MiddlewareContext` (`{ req, url, path, headers, locals, … }`) and may return a `Response` (short-circuit), `void` (continue), or `Promise` of either. The first `Response` wins; otherwise the SSR render runs.

`ctx.url` and `ctx.path` are the path the router routes: runs of `/` and encoded letters or digits are reduced before the first middleware runs (a `GET` or `HEAD` is redirected to that path with a `308`). A trailing slash and letter case stay as sent. Middleware that reads them runs again for a page with a second URL (a param with an escape, a request without `base`); `oncePerRequest(middleware)` runs one that uses something up once.

## The current request

`currentRequest()` returns the incoming `Request` of the server request the calling code runs in (middleware, API routes, actions, loaders, the page render), or `undefined` outside one. It reads the request's async context, never a module slot, so concurrent requests each see their own. Reading it during a page render makes the response per-visitor (no shared-cache permission, never ISR-stored), and `@pyreon/storage`'s `useCookie` reads cookies through it on the server.

```ts
// Only for the server: a middleware, an API route or an action calls it.
import { currentRequest } from '@pyreon/server'

export const language = () => currentRequest()?.headers.get('accept-language') ?? 'en'
```

A component runs in the browser too, so it does not import `@pyreon/server`: it reads a cookie with `useCookie` (`@pyreon/storage`), and what your middleware put into `ctx.locals` with `useRequestLocals()` from `@pyreon/server/client`.

A custom server that renders without `createHandler` passes the request to `runWithRequestContext(fn, { request })` (`@pyreon/runtime-server`) or `renderPage(..., { request })`.

## Error reporting

```ts
createHandler({
  App,
  routes,
  onError: (error, { phase, request }) => Sentry.captureException(error, { tags: { phase } }),
})
```

`onError` receives every unexpected server error with its `phase` (`'middleware'` for a throwing middleware or API route, `'render'`, `'stream'`, `'action'` for a `@pyreon/zero` server action, `'reported'` for `ctx.reportError(...)`). It runs after the console line, never changes the response, and a failing hook is caught.

## Documentation

Full docs: [pyreon.dev/docs/server](https://pyreon.dev/docs/server) (or `docs/src/content/docs/server.md` in this repo).

## License

MIT

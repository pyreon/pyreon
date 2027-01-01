---
title: '@pyreon/server'
description: SSR handler, static site generation, island architecture, and middleware for Pyreon applications.
---

`@pyreon/server` is the full-stack application layer for Pyreon. It provides a Web-standard SSR request handler, a static site generator, an island architecture for partial hydration, and a middleware pipeline — all built on top of `@pyreon/runtime-server`, `@pyreon/router`, and `@pyreon/head`.

## Overview

The package has two entry points:

| Entry  | Import                  | Environment                         |
| ------ | ----------------------- | ----------------------------------- |
| Server | `@pyreon/server`        | Node, Bun, Deno, Cloudflare Workers |
| Client | `@pyreon/server/client` | Browser                             |

**Server exports:** `createHandler`, `REMOTE_ADDRESS`, `prerender`, `renderPage`, `island`, `serverIsland`, `renderServerIslandFragment`, `getRegisteredServerIslands`, `provideRequestLocals`, `useRequestLocals`, `processTemplate`, `compileTemplate`, `processCompiledTemplate`, `buildScripts`, `DEFAULT_TEMPLATE`

**Client exports:** `startClient`, `hydrateIslands`, `hydrateIslandsAuto`, `island`, `serverIsland`, `activateServerIslands`, `activateServerIslandElement`, `schedulePrefetch`, `scheduleHydration`

<PackageBadge name="@pyreon/server" href="/docs/server" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/server
```

```bash [bun]
bun add @pyreon/server
```

```bash [pnpm]
pnpm add @pyreon/server
```

```bash [yarn]
yarn add @pyreon/server
```

:::

`@pyreon/server` depends on `@pyreon/core`, `@pyreon/reactivity`, `@pyreon/runtime-dom`, `@pyreon/runtime-server`, `@pyreon/router`, and `@pyreon/head` — all pulled automatically from the workspace.

---

## SSR Handler — `createHandler`

`createHandler` produces a Web-standard `(Request) => Promise<Response>` function. It works with any server that speaks the Web Fetch API: **Bun.serve**, **Deno.serve**, **Cloudflare Workers**, and Express/Fastify via adapters.

### HandlerOptions

```ts
interface HandlerOptions {
  /** Root application component */
  App: ComponentFn
  /** Route definitions */
  routes: RouteRecord[]
  /**
   * HTML template with comment placeholders:
   *   <!--pyreon-head-->     — head tags (title, meta, link, etc.)
   *   <!--pyreon-app-->      — rendered app HTML
   *   <!--pyreon-scripts-->  — client entry script + inline loader data
   * One that is missing gets its place, see "Custom template".
   *
   * Defaults to DEFAULT_TEMPLATE (a minimal HTML5 shell).
   */
  template?: string
  /**
   * Path to the client entry module (default: "/src/entry-client.ts").
   * Pass `false` to suppress the client-entry <script> injection entirely —
   * use this when `template` is a BUILT index.html that already carries the
   * production hashed <script type="module"> tag. Loader-data injection
   * still happens.
   */
  clientEntry?: string | false
  /** Middleware chain — runs before rendering */
  middleware?: Middleware[]
  /**
   * Rendering mode:
   *   "string" — full renderToString, complete HTML in one response (default)
   *   "stream" — progressive streaming via renderToStream (Suspense out-of-order)
   */
  mode?: 'string' | 'stream'
  /**
   * Collect CSS styles after rendering — return a <style> tag string to
   * inject into <head>. Receives the per-request CSP nonce (undefined when
   * there is none) — forward it to `sheet.getStyleTag(nonce)` so a strict
   * `style-src 'nonce-…'` policy admits the emitted tag.
   *
   *   collectStyles: (nonce) => sheet.getStyleTag(nonce)
   *
   * Never call `sheet.reset()` here: it drops the module-level keyframes and
   * static global styles from every later response, and request isolation is
   * already automatic (each request renders in its own styler scope).
   *
   * **You usually don't need to pass this at all when using `@pyreon/styler`.**
   * `createHandler` only forwards `collectStyles` to the shared render
   * pipeline when you explicitly set it — when omitted, the pipeline falls
   * back to `globalThis.__PYREON_STYLER_COLLECT__`, which styler's own
   * singleton registers on SSR module init. So a plain `createHandler({ App, routes })`
   * already ships the correct CSS with no FOUC, and `collectStyles` is only
   * needed to override the default (post-processing the tag, a
   * different CSS-in-JS library).
   */
  collectStyles?: (nonce?: string) => string
  /**
   * Per-boundary Suspense timeout in ms for `mode: "stream"` (default
   * `30_000`). Ignored in `mode: "string"`. Set lower for tight-SLA pages
   * where the fallback is preferable to a delayed render; set to `Infinity`
   * to disable the timeout for renders that legitimately need long async
   * work. Values ≤0 or `NaN` fall back to the default.
   */
  suspenseTimeoutMs?: number
  /**
   * The app's base path for subpath deploys. Requests under it are routed
   * with the prefix removed, and Link hrefs render with the prefix.
   *   createHandler({ App, routes, base: '/app/' })
   */
  base?: string
  /** The stylesheets of the built client, by route — see "Stylesheets of the built client" */
  clientStyles?: ClientStyles
  /** Forward unexpected server errors to a reporter (Sentry, OpenTelemetry, a log shipper) — see "Error handling" */
  onError?: (error: unknown, info: ServerErrorInfo) => void | Promise<void>
}
```

### Request lifecycle

Every incoming request goes through these steps:

1. **Middleware pipeline** — each middleware runs in order, in the request's **handler scope** (see [Middleware scope vs page scope](#middleware-scope-vs-page-scope)). Any middleware can short-circuit by returning a `Response` (for redirects, auth checks, etc.).
2. **Router creation** — a per-request `createRouter` instance is created with the matched URL, inside the page render's own scope.
3. **Preload** — `preloadRoute(router, path, request)` resolves the matched route's lazy components and runs its loaders, so the synchronous render produces the final page.
4. **Render** — the app component tree is rendered to HTML (string or stream mode).
5. **Head collection** — `@pyreon/head` collects title, meta, and link tags emitted during render.
6. **Template injection** — head tags, app HTML, and scripts are injected into the HTML template.
7. **Response** — a `Response` with `text/html` content type is returned.

### Basic example — Bun

```ts title="server.ts"
import { createHandler } from '@pyreon/server'
import { App } from './src/App'
import { routes } from './src/routes'

const handler = createHandler({
  App,
  routes,
  template: await Bun.file('index.html').text(),
})

Bun.serve({ fetch: handler, port: 3000 })
console.log('Listening on http://localhost:3000')
```

### Custom template

The default template is a minimal HTML5 document. For production, provide your own:

```html title="index.html"
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="/assets/style.css" />
    <!--pyreon-head-->
  </head>
  <body>
    <div id="app"><!--pyreon-app--></div>
    <!--pyreon-scripts-->
  </body>
</html>
```

The three comments say where the parts of the page go:

| Placeholder             | Replaced with                                                    | Its place when the comment is missing                 |
| ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| `<!--pyreon-head-->`    | Collected `<title>`, `<meta>`, `<link>` tags from `@pyreon/head` | Before `</head>`                                      |
| `<!--pyreon-app-->`     | Rendered application HTML                                        | Inside the element with `id="app"`, in place of what it holds |
| `<!--pyreon-scripts-->` | Client entry `<script>` tag + inline loader data                 | Before `</body>`                                      |

Since 0.62 a template may leave them out, in string and in streaming mode. `createHandler` throws when it is called, and names the comment to add, when a part has no place: no `<!--pyreon-app-->` and no element with `id="app"`, or no `<!--pyreon-head-->` and no `</head>` or `<body>` tag in front of the app. The same goes for a comment inside the `<html>` or `<body>` tag; attributes of these tags come from `useHead({ htmlAttrs, bodyAttrs })`.

### Custom client entry

By default the handler injects `<script type="module" src="/src/entry-client.ts">`. Override it:

```ts
const handler = createHandler({
  App,
  routes,
  clientEntry: '/dist/client.js',
})
```

### Stylesheets of the built client

Since 0.62. A built `index.html` links the stylesheet of the client entry. `clientStyles` names the ones that the routes and the islands bring, and each page links those of its own layouts, its page and the islands that it shows, at the end of its `<head>`:

```ts
createHandler({
  App,
  routes, // component: lazy(() => import('./routes/about'), { hmrId: '/src/routes/about.tsx' })
  template,
  clientEntry: false,
  clientStyles: {
    shared: ['/assets/layouts-x1.css'], // on every page
    routes: { '/src/routes/about.tsx': ['/assets/about-x1.css'] }, // by the route's `hmrId`
    islands: { Counter: ['/assets/counter-x1.css'] }, // by the island's `name`
    // what `lazy()` loads there: linked on a page with `meta: { hydrate: 'islands' }`
    lazy: { shared: ['/assets/menu-x1.css'], routes: { '/src/routes/about.tsx': ['/assets/map-x1.css'] } },
  },
})
```

The addresses are ready for a link, base and host included. An error page or a not-found page links the stylesheets of what is shown, not of the page that was asked for. In streaming mode, the link of an island that renders after the first part went out stands in front of the island, or in front of the content of its `<Suspense>`. The browser waits for the stylesheet there, as it does for one in the `<head>`, and an inline script then leaves the link in the `<head>` only. A not-found page is islands-only with `notFoundMeta: { hydrate: 'islands' }`. `nonce` is for a client build with Vite's `html.cspNonce`. `@pyreon/zero` fills all of it from the manifest of the client build.

### Streaming mode

Enable progressive streaming for large pages with Suspense boundaries:

```ts
const handler = createHandler({
  App,
  routes,
  mode: 'stream',
})
```

In streaming mode:

- **The first part** goes out at the first wait outside `<Suspense>` (an async component, a `lazy()` component whose code is still loading, or a promise as a child), after the first 4 KB, or at the end of the shell, whichever comes first. It holds the head of the template, the `useHead()` tags registered by then, and the HTML so far.
- **The content of each `<Suspense>`** follows when it is ready, in any order. An inline script puts it in its place.
- **The end of the template** (everything after `<!--pyreon-app-->`) is sent last.

So the first byte never waits for an `await` in a component or for a `<Suspense>`. It does wait for middleware, guards and the loaders of the route, which run before the page renders. Load slow data in a component inside `<Suspense>`.

**A component's `redirect()` in streaming mode.** A loader's or a guard's `redirect()` runs before the response starts, so it is always answered with its 3xx. A component that throws `redirect()` while it renders is answered as follows:

- **Before the first part went out** (also inside an `<ErrorBoundary>`, which passes the redirect on): the redirect's 3xx with `Location`, exactly as in string mode. The rest of the page does not render.
- **After that** (behind an await of the shell, or in a Suspense boundary that resolves later): the status line has gone out, so the document carries a client-side redirect:
  - a `location.replace(…)` script, with the CSP nonce if one is set, and a `<meta http-equiv="refresh">` for browsers without scripts;
  - the target is checked as for a 3xx (`safeRedirectLocation`: a refused target goes to the home page);
  - nothing more of the page is written, and the document closes without the client entry, so nothing hydrates.

  In development a warning names the component's redirect. To answer an HTTP redirect, throw it from the route's loader or a guard. Put a check (a guard, a loader or a component that redirects) in front of the content it protects, not behind it.

**`useHead()` in streaming mode.** Register the title and the SEO tags before the first `await` and outside `<Suspense>`: they are then in `<head>`, and crawlers that run no scripts see them. What registers later arrives in a small inline script. Do not set the title in a fallback, and give every inline script a `key`. All rules: [Head → Streaming SSR](/docs/head#streaming-ssr).

Two special cases:

- If the `<body>` tag of your template comes after `<!--pyreon-app-->`, its `bodyAttrs` are set by script.
- If the head cannot be written, for example because a `titleTemplate` throws, the error goes to the log and to `onError`. The page is sent with the head of the template only.

### Error handling

If rendering throws, the handler catches the error, logs it to `console.error`, and returns a `500 Internal Server Error` plain-text response. In streaming mode, since the status code is already sent (200), an inline error script is emitted instead.

```ts
// The handler never throws — it always returns a Response
const res = await handler(new Request('http://localhost/broken'))
// res.status === 500
// await res.text() === "Internal Server Error"
```

#### Reporting errors — `onError`

Pass `onError` to forward every unexpected server error to an error tracker. It receives the error and `{ request, phase }`:

| `phase` | When |
| --- | --- |
| `'middleware'` | a middleware or API route threw |
| `'render'` | an SSR render failed (string mode, or a stream render before the shell was sent) |
| `'stream'` | a streamed render failed after the response started |
| `'action'` | a `@pyreon/zero` server action handler threw |
| `'reported'` | a middleware called `ctx.reportError(error, 'reported')` for an error it handled itself |
| `'unhandled'` | a promise that nothing waited for failed (since 0.63, in the servers that `@pyreon/zero` writes). Nothing says which request it belonged to, so `request` is `undefined` |

```ts
createHandler({
  App,
  routes,
  onError: (error, { phase, request }) => {
    Sentry.captureException(error, { tags: { phase }, extra: { url: request?.url } })
  },
})
```

The hook runs after the `[Pyreon] …` console line and never changes the response: the client still gets the generic 500. Redirects are not errors and never reach it. A hook that throws or rejects is caught and logged, and a returned promise is not awaited, so a slow reporter does not delay the response.

When several parts of a page fail, the hook can hear more than one error, each of them once. It can also hear an error that a component caught itself, if the promise was passed to that component as a child.

A middleware that catches an error itself (an API route turning a database failure into a 503) can still report it with `ctx.reportError?.(error, 'reported')`.

---

## Middleware

Middleware functions run before rendering and can inspect/modify the request context or short-circuit with a `Response`.

### Types

```ts
interface MiddlewareContext {
  /** The incoming request */
  req: Request
  /** Parsed URL */
  url: URL
  /**
   * Pathname PLUS search (`/admin?x=1`) — the router's input. Do NOT match
   * routes against it directly: an EXACT comparison (`ctx.path === '/admin'`)
   * is bypassed by any query string. Use `ctx.url.pathname` for exact/segment
   * matching; `ctx.path.startsWith(...)` is safe for prefix checks either way.
   * Already canonical: see "The path middleware sees" below.
   */
  path: string
  /** Response headers — middleware can set custom headers */
  headers: Headers
  /** Arbitrary per-request data shared between middleware and components */
  locals: Record<string, unknown>
}

type Middleware = (ctx: MiddlewareContext) => Response | void | Promise<Response | void>
```

### The path middleware sees

Middleware and the router read the same path. Before the first middleware runs, `createHandler` makes the path canonical: runs of `/` become one, and encoded letters, digits, `-`, `.`, `_` and `~` are decoded (`//about` and `/%61bout` are `/about`). A `GET` or `HEAD` for another spelling is answered with a `308` to the canonical path on the same origin; for any other method `ctx.url` and `ctx.path` are rewritten and the request goes on. `ctx.req.url` stays what was sent.

Three differences remain, so write a path rule with them in mind:

- a trailing slash is kept (`/about/` is served as `/about`): compare a prefix, or both forms;
- letter case is kept, and the router is case-sensitive: `/About` is not `/about`;
- your middleware runs again when the page has a second URL: with `base: '/app'`, a request for `/about` runs it for `/about` and then for `/app/about`; `/users/%40me` under `/users/:id` runs it for that path and then for `/users/@me`, and `/docs/a%2Fb` under a catch-all `/docs/:slug*` for that path and then for `/docs/a/b`: that is how the router reads the param. Write a path rule with the character itself, not its encoded form. A letter outside ASCII is the exception: a URL always writes it as an escape, so it is `/caf%C3%A9` here, while the `path` of a route is the address as you read it (`/café`, since 0.63). Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run again, each time with the `ctx.locals` the ones before it left. An object an earlier one put there is the same object in every run, and `ctx.headers.append` adds its value once per URL (`ctx.headers.set` does not). Wrap one that uses something up in `oncePerRequest`:

```ts
import { oncePerRequest } from '@pyreon/server'

// `/verify/YWJj%3D%3D` runs middleware for that path and for `/verify/YWJj==`.
const redeemLink = oncePerRequest(async (ctx) => {
  const token = /^\/verify\/([^/]+)/.exec(ctx.url.pathname)?.[1]
  if (token === undefined) return
  if (!(await redeem(decodeURIComponent(token)))) return new Response('This link was already used', { status: 410 })
})
```

It runs for the first URL, and what it puts in `ctx.locals` is there for the others. Do not wrap a rule that admits or refuses by path: it has to see every URL. The same goes for middleware that copies such a decision to another key of `ctx.locals`.

### Short-circuiting

Return a `Response` to stop the middleware chain and skip rendering entirely:

```ts
const authMiddleware: Middleware = async (ctx) => {
  const token = ctx.req.headers.get('Authorization')
  if (!token) {
    return new Response('Unauthorized', { status: 401 })
  }
  // Set only when there IS a user: a key with a value makes the page per-visitor.
  const user = await verifyToken(token)
  if (user) ctx.locals.user = user
}
```

### What a middleware returns

| Returned | What happens |
| --- | --- |
| a `Response` | it answers the request |
| nothing (`undefined` or `null`) | the next middleware runs, then the page |
| any other value: `false`, a string, an object, a `Response` from a package such as undici | the request is refused with a 500, and a `[Pyreon]` line in the server log names the middleware |

The visitor sees only `Internal Server Error`; in `zero dev` the error page shows the message. The log has one line per middleware and type of value, in production too, and at most 20 per process. [`onError`](#reporting-errors-onerror) hears of every refused request.

`false` and a path are answers in the **router's** middleware and guards, not here. A server middleware always answers with a `Response`:

```ts
const requireUser: Middleware = (ctx) => {
  if (!ctx.locals.user) return new Response(null, { status: 302, headers: { Location: '/login' } })
}

const requireAdmin: Middleware = (ctx) => {
  if (!isAdmin(ctx.locals.user)) return new Response('Forbidden', { status: 403 })
}
```

An arrow function without braces returns its expression, also when it is no answer:

```ts
// Refused with a 500: `false` for every other path, and the language, a string.
const gate = (ctx) => isAdminPath(ctx) && new Response('Sign in', { status: 401 })
const language = (ctx) => (ctx.locals.lang = ctx.req.headers.get('accept-language') ?? 'en')
```

Return nothing instead:

```ts
const gate: Middleware = (ctx) => {
  if (isAdminPath(ctx)) return new Response('Sign in', { status: 401 })
}
const language: Middleware = (ctx) => {
  ctx.locals.lang = ctx.req.headers.get('accept-language') ?? 'en'
}
```

With a `base`, a redirect that middleware answers names it: `Location: '/app/login'`. `redirect()` in a loader, a guard or a component does not: `redirect('/login')` leads to `/app/login`.

`prerender()` stops with the message of a refused request when its `handler` gets the `Request` that `prerender()` made. A handler that builds a new `Request` first gets the refusal as one error per path.

### Setting headers

Middleware can set response headers via `ctx.headers`. A page the server renders carries all of them. Any other answer carries only their `Set-Cookie` values. That covers a Response a middleware or an API route returns, a gate's redirect or 401, a loader's redirect, a failed render, and the 405. The other headers of a returned Response are its own. Each cookie goes out once, and a cookie the Response sets itself wins over one with the same name, domain and path. Name, domain, path and `Partitioned` together identify a cookie. A Response that gains a cookie this way becomes private (no shared-cache permission) and is never stored by ISR. A Response that grants shared caching itself (`public`, `s-maxage`, or a CDN header such as `CDN-Cache-Control`; an OG image or a public API feed) never carries the request's cookies and stays exactly as it is, so a locale or A/B cookie cannot turn the CDN off. `no-store` wins: `public, no-store`, or a CDN header of `no-store`, grants nothing, so such an answer carries the cookie and goes out private. A protocol switch (`101`, a WebSocket upgrade) is never touched either. The answer is copied rather than edited, so a module-level Response you return to every visitor is safe. With `@pyreon/zero`, the JSON answers the framework builds for its own client also carry the other middleware headers, such as CORS and `Server-Timing`: the data endpoint's answer and the action answer, with their gate envelopes.

```ts
const cacheMiddleware: Middleware = (ctx) => {
  if (ctx.path.startsWith('/static/')) {
    ctx.headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  } else {
    ctx.headers.set('Cache-Control', 'no-cache')
  }
}
```

### Redirects

```ts
const trailingSlashMiddleware: Middleware = (ctx) => {
  const { pathname, search } = ctx.url
  if (pathname !== '/' && pathname.endsWith('/')) {
    const target = '/' + pathname.replace(/^\/+|\/+$/g, '') + search
    return new Response(null, { status: 301, headers: { Location: target } })
  }
}
```

### Sharing data via locals

`ctx.locals` passes data from middleware to later middleware and to the page. It is the ONLY way middleware data reaches the page (see the next section):

```ts
const geoMiddleware: Middleware = (ctx) => {
  const country = ctx.req.headers.get('CF-IPCountry')
  if (country) ctx.locals.country = country
}
```

On the component (or loader) side, `useRequestLocals()` reads it during SSR. Type your keys by augmenting `RequestLocals`:

```tsx
import { useRequestLocals } from '@pyreon/server/client'

declare module '@pyreon/server' {
  interface RequestLocals { country?: string; user?: { email: string } }
}

function Footer() {
  return <p>Served to {useRequestLocals().country ?? 'everyone'}</p>
}
```

A component's module runs in the browser too, so it imports the hook from `@pyreon/server/client`. `@pyreon/server` exports it as well, for code that only the server loads: that entry holds the request handler and imports `node:` modules, which stop a page in the dev server.

The page receives a **frozen snapshot** of `ctx.locals`, taken when its render starts:

- each own enumerable key is read once, then (a getter runs then; a non-enumerable property is not copied);
- a key middleware adds later (an un-awaited continuation) never reaches the page;
- writing to it throws (`[Pyreon] useRequestLocals() is read-only`).

**Locals make the page per-visitor.** When the snapshot has any key whose value is not `undefined` or `null`, the request is per-visitor: every response it sends gets `Cache-Control: private` (`private, no-cache` when it had none; `public`, `s-maxage` and `proxy-revalidate` removed), loses every shared-cache header (`CDN-Cache-Control`, any `*-Cache-Control` such as `Vercel-CDN-Cache-Control` or `Akamai-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`) and carries `x-pyreon-per-visitor: locals`; zero's ISR never serves it from the cache, never stores it and never shares its render. Framework keys with no visitor data (`cspNonce`, the island signing helper, zero's routing flags, an empty zero session) do not count. A page behind a route guard (`beforeEnter` or `middleware` on its route or a parent) is per-visitor in the same way, with the same headers. A page the guard lets through is `private, no-cache`, also when that guard only ever refuses in the browser. A refused page and the not-found page of a guard are `private, no-store`.

So **leave a key unset for anonymous visitors**. `ctx.locals.user = null` would also do (null counts as absent), but an anonymous visitor's page stays shared-cacheable only if every key is absent.

Keep data only middleware needs out of `ctx.locals`: a timing start, a request id. A module-level `WeakMap` keyed by `ctx.req`, or zero's `getContext(ctx)`, holds it without reaching the page.

### Middleware scope vs page scope

Every request has two scopes:

- **The handler scope.** `createHandler` (and zero's `createServer`) opens it before the first middleware. Middleware, API routes, server actions and response hooks run in it. Request-scoped state they use is per request: a `defineStore` store, a module-level `QueryClient`, `useCookie`, a state-tree hook, `provide()`, an `effect()` (disposed when the response is produced).
- **The page scope.** The page render (its loaders, components, `Suspense` boundaries) runs in its own, fresh scope: its own stores, query cache, context, ids and styles, exactly as before. **Nothing middleware put in its scope reaches the page.** A store middleware filled is a different store from the one the page reads.

Data goes from middleware to the page only through `ctx.locals` (which makes the response per-visitor, above). A `renderToString` / `renderToStream` / `renderPage` called from middleware or an API route (an email, a preview) also starts from a fresh scope and sees none of the caller's state; pass what it needs as props.

**The navbar recipe.** Middleware authenticates and puts the user in locals; the page's store seeds itself from locals, so it is created in the page scope and serialized to the browser as usual:

```ts
// middleware
const auth: Middleware = async (ctx) => {
  const user = await getUser(ctx.req.headers.get('cookie'))
  if (user) ctx.locals.user = user // unset for anonymous visitors
}

// stores/session.ts
export const useSession = defineStore('session', () => ({
  user: signal(useRequestLocals().user ?? null),
}))
```

**Process-wide counters do not belong in stores.** A rate limiter or a counter kept in a `defineStore` store in middleware now resets on every request. Keep process-wide state in a module-level `Map` (or an external store such as Redis), and public cached data in a `QueryClient` created with `shareAcrossRequests: true`.

**Streamed bodies.** The handler scope ends when the handler returns its response. A `text/event-stream` answer keeps it open until the body ends. For any other streamed body that creates effects or reads request state while it is sent (NDJSON, a chunked download), return `holdUntilBodyEnds(response, ctx.req)`:

```ts
import { holdUntilBodyEnds } from '@pyreon/server'

export const GET = ({ request }: { request: Request }) =>
  holdUntilBodyEnds(new Response(ndjson(), { headers: { 'content-type': 'application/x-ndjson' } }), request)
```

### The client's real socket address — `remoteAddress(req)`

A runtime adapter (zero's node and bun adapters, `zero dev`) publishes the client's socket address on the `Request` under `REMOTE_ADDRESS`, a `Symbol.for('pyreon.remoteAddress')` key. Read it with `remoteAddress(req)`. It is not in `ctx.locals`: every locals key reaches the page and would make every page per-visitor.

```ts
import { REMOTE_ADDRESS, remoteAddress } from '@pyreon/server'

// In a runtime adapter's request-handling code, BEFORE calling the handler:
;(req as unknown as Record<symbol, unknown>)[REMOTE_ADDRESS] = socket.remoteAddress

// In middleware:
const ip = remoteAddress(ctx.req)
```

It's a `Symbol.for` (global symbol registry) key rather than a plain field so an adapter's generated runner can set it without depending on / bundling `@pyreon/server` at all. Deliberately NOT read from a header (`X-Forwarded-For` etc.) — a header is spoofable by the client; this can only be set by code that holds the raw `Request` before the handler ever sees it (the actual TCP/TLS layer).

### Composing middleware

Middleware runs in array order. The first to return a `Response` wins:

```ts
const handler = createHandler({
  App,
  routes,
  middleware: [
    corsMiddleware, // 1. CORS headers
    rateLimitMiddleware, // 2. Rate limiting
    authMiddleware, // 3. Authentication
    cacheMiddleware, // 4. Cache headers
  ],
})
```

### Static file middleware example

Serve files from a folder before the page renders. The file handling comes from [Hono](https://hono.dev), so there is no path code to write yourself (`npm install hono @hono/node-server`):

```ts
import { serveStatic } from '@hono/node-server/serve-static'
import { createHandler, type Middleware } from '@pyreon/server'
import { Hono } from 'hono'

const files = new Hono().get('*', serveStatic({ root: './public' }))

const staticMiddleware: Middleware = async (ctx) => {
  const response = await files.fetch(ctx.req)

  // Not a file: continue with the next middleware, then the page.
  return response.status === 404 ? undefined : response
}

const handler = createHandler({ App, routes, middleware: [staticMiddleware] })
```

Point `root` at a folder that holds nothing but public files.

---

## Static Site Generation — `prerender`

`prerender` takes an SSR handler and a list of paths, renders each one, and writes the HTML to disk.

### PrerenderOptions

```ts
interface PrerenderOptions {
  /** SSR handler created by createHandler() */
  handler: (req: Request) => Promise<Response>
  /** Routes to pre-render — array of URL paths or async function that returns them */
  paths: string[] | (() => string[] | Promise<string[]>)
  /** Output directory for the generated HTML files */
  outDir: string
  /** Origin for constructing full URLs (default: "http://localhost") */
  origin?: string
  /**
   * Called after each page is rendered.
   * Return false to skip writing this page.
   */
  onPage?: (path: string, html: string) => void | boolean | Promise<void | boolean>
}
```

### PrerenderResult

```ts
interface PrerenderResult {
  /** Number of pages generated */
  pages: number
  /** Paths that failed to render */
  errors: Array<{ path: string; error: unknown }>
  /** Total elapsed time in milliseconds */
  elapsed: number
}
```

### File output mapping

| Path          | Output file                    |
| ------------- | ------------------------------- |
| `/`           | `outDir/index.html`              |
| `/about`      | `outDir/about/index.html`        |
| `/blog/hello` | `outDir/blog/hello/index.html`   |
| `/feed.xml`   | `outDir/feed.xml/index.html`     |

:::warning{title="Only `.html`-suffixed paths write a flat file"}
`resolveOutputPath` special-cases exactly one extension: a path ending in `.html` writes directly to `outDir/<path>` (e.g. `/404.html` → `outDir/404.html`). Every other path — **including `/feed.xml`, `/sitemap.xml`, `/robots.txt`** — falls back to the directory form and writes `outDir/<path>/index.html`, NOT `outDir/<path>`. For a route that must produce a literal `outDir/feed.xml` file (an RSS feed, `robots.txt`), either end the path in `.html` (not applicable to a real feed URL) or write the file yourself in `onPage` (return `false` to skip prerender's own write, then `fs.writeFile` the path you actually want). `@pyreon/zero`'s SSG plugin has its own, separate output pipeline (`ssg.format`) that doesn't share this limitation — see [SSG](/docs/ssg).
:::

### Basic SSG build script

```js
const result = await prerender({
  handler,
  paths: ['/', '/about', '/blog', '/contact'],
  outDir: 'dist/site',
})

console.log(`Generated ${result.pages} pages in ${result.elapsed} ms`)
```

[The full example](#full-example-static-site-generation) has every file, from the build to the folder you upload.

### The client of prerendered pages

A static host sends the same file for every query: `/about` answers `/about?utm_source=mail` too. Pass `storedPages` to the client, and such a page keeps its markup, hydrates as it was rendered and then goes to its address:

```ts title="entry-client.ts"
import { startClient, storedPages } from '@pyreon/server/client'
import { App } from './src/App'
import { routes } from './src/routes'

startClient({ App, routes, storedPages })
```

A `#fragment` in the address stays. An island that hydrates after that step reads the visitor's address, so where its markup shows a parameter, development reports one text mismatch; the island is right.

Without it, the page is rendered again in the browser for its address, with the data of that address. It is a value and not a setting, so an app that stores no page does not ship the code. `@pyreon/zero` finds out by itself.

### Dynamic paths from a CMS

The `paths` option accepts an async function for dynamic route discovery:

```js
const result = await prerender({
  handler,
  paths: async () => {
    const res = await fetch('https://cms.example.com/api/posts')
    const posts = await res.json()

    return ['/', '/about', ...posts.map((post) => `/blog/${post.slug}`)]
  },
  outDir: 'dist/site',
})
```

### Progress tracking with onPage

Use the `onPage` callback for progress logging, HTML post-processing, or conditional skipping:

```ts
const result = await prerender({
  handler,
  paths: allPaths,
  outDir: 'dist/site',
  onPage: (path, html) => {
    console.log(`  ✓ ${path} (${html.length} bytes)`)
    // Return false to skip writing
    if (html.includes('<!-- draft -->')) return false
  },
})
```

### Concurrency

`prerender` processes paths in batches of 10 concurrently. This balances throughput with memory usage — each path creates a full SSR render context.

---

## Island Architecture — `island`

Pyreon's island architecture (partial hydration) has its own dedicated page covering the six hydration strategies, the prefetch hint, the auto-registry, and the static + runtime audits.

→ **[Read the Island Architecture guide](/docs/island-architecture)**

The short version: `island(loader, { name, hydrate })` wraps an async component import and returns a `ComponentFn` that renders inside a `<pyreon-island>` custom element with serialized props + the hydration strategy as data attributes. Six strategies (`load` / `idle` / `visible` / `interaction` / `media(...)` / `never`), plus a `prefetch` hint that pre-warms the chunk before deferred-hydration triggers fire. Auto-discovered registry under `@pyreon/vite-plugin` (`hydrateIslandsAuto()`) eliminates the manual sync between `island()` declarations and the client registry. Project-wide audit at `pyreon doctor --only islands-audit` + MCP `audit_islands` tool catches duplicate names, dead islands, registry drift, nested islands, and never-with-registry foot-guns at build time.

---

## Server Islands — `serverIsland`

The inverse of a client island: a **cacheable page with per-request server-rendered holes**. `serverIsland(loader, { name, fallback?, cache? })` registers the component and renders a `<pyreon-server-island>` marker with the fallback content inline (what no-JS visitors keep). On the client the marker self-activates and fetches its real content from the fragment endpoint — `GET /_pyreon/fragment/<name>?props=…` — which renders ONLY that component server-side per request. Names are allowlisted: the endpoint serves only registered islands. Under zero, every server-rendered marker is also signed (`data-page` + `data-sig`, minted through `ctx.locals[SERVER_ISLAND_MINT]`), and zero's endpoint renders only what it signed, gated by the page's route middleware; a custom handler without a mint emits unsigned markers, and a custom endpoint calling `renderServerIslandFragment` must authorize on its own. Fragment responses default to `no-store`; the opt-in `cache` option sets a `Cache-Control` value for slow-but-public widgets (never cache a fragment that varies on cookies).

```tsx
import { serverIsland } from '@pyreon/zero' // without zero: '@pyreon/server/client'

const CartBadge = serverIsland(() => import('./CartBadge'), {
  name: 'cart-badge',
  fallback: <span class="badge">Cart</span>,
})
// The page around <CartBadge /> stays SSG/ISR/CDN-cacheable; the hole is per-request.
```

→ See **[Zero → Server Islands](/docs/zero#server-islands)** for the full surface (zero auto-mounts the fragment endpoint and activation).

---

## One render pipeline — `renderPage`

`renderPage(App, router, path, options?)` is the single string-mode render pipeline shared by `createHandler`, SSG prerendering, and zero's dev SSR — preload (lazy components + loaders), render, head collection, optional `collectStyles`, loader-data serialization, all inside `runWithRequestContext`. It returns composable parts instead of a full document, so each caller injects them into its own template:

```ts
import { safeRedirectLocation } from '@pyreon/router'
import { renderPage } from '@pyreon/server'

const result = await renderPage(App, router, '/dashboard', { request, locals })
if (result.kind === 'redirect') {
  // result.to is a path of the app; '/app' is its base (leave it out for an app at '/')
  const Location = safeRedirectLocation(result.to, '/app')
  return new Response(null, { status: result.status, headers: { Location } })
}
if (result.kind === 'unmatched') { /* only when bailOnUnmatched: true */ }
if (result.kind === 'html') {
  // result.appHtml, result.head, result.loaderScript, result.routeModules,
  // result.stylesheets (addresses for the template's `styles`; needs `clientStyles`),
  // result.status (200, 403, 404, or the status of an error page),
  // result.denied (true: a guard decided the answer, so send `Cache-Control: no-store`),
  // result.showedFallback (true: an error fallback is on the page, do not cache it),
  // result.htmlAttrs / result.bodyAttrs (useHead's, for the template's <html> / <body>)
}
```

`options` carries `request` (forwarded to loaders — `preloadRoute` runs entirely inside `runWithRequestContext`, so loaders observe the same per-request context/store isolation the production handler gives them), `skipLoaders`, `collectStyles`, `clientStyles` ([as for the handler](#stylesheets-of-the-built-client)), `locals` (bridged to `useRequestLocals()`), `bailOnUnmatched` (returns `{ kind: 'unmatched' }` instead of rendering — used by the dev middleware's static-404 fall-through), and `onPreloaded` (called once the preload has settled, before the render — zero's dev SSR uses it to tell a loader failure from a render failure).

`result.head` already carries the styler `<style>` tag prepended (via `collectStyles`, including the `globalThis.__PYREON_STYLER_COLLECT__` default described under `HandlerOptions.collectStyles` above) when it's non-empty; `result.routeModules` is the matched chain's lazy-component source ids, used by the SSG plugin to emit per-route `<link rel=modulepreload>` — empty for a non-lazy chain.

`renderPage` is the ONE string-mode render pipeline shared by `createHandler` (`mode: 'string'`), zero's SSG prerender, and zero's dev-server SSR middleware — a per-page concern added here (the styler `<style>` tag, `noindex` injection, loader-data serialization) reaches all three consumers at once instead of drifting across copies.

---

## Client-Side Hydration

The `@pyreon/server/client` entry provides two functions for client-side hydration.

### `startClient` — Full app hydration

For traditional SSR where the entire app is interactive:

```ts title="src/entry-client.ts"
import { startClient } from '@pyreon/server/client'
import { App } from './App'
import { routes } from './routes'

const cleanup = startClient({ App, routes })
```

#### StartClientOptions

```ts
interface StartClientOptions {
  /** Root application component */
  App: ComponentFn
  /** Route definitions (same as server) */
  routes: RouteRecord[]
  /** CSS selector or element for the app container (default: "#app") */
  container?: string | Element
}
```

`startClient` handles:

1. **Router creation** — creates a history-mode router for client-side navigation.
2. **Loader data hydration** — reads `window.__PYREON_LOADER_DATA__` injected by SSR to avoid re-fetching data on initial render.
3. **Hydration or mount** — if the container has SSR content, it hydrates once the route's components have loaded and the initial navigation's guards have decided (`router.preloadComponents`); otherwise it performs a fresh mount. Until hydration the server's markup stays on screen untouched and no component of the route runs: when the guards approve, hydration adopts the server's nodes (node identity, typed values and focus survive); when they refuse or redirect, nothing of the refused route runs. A page that came without its loader data loads it first and hydrates then; [give a loader that can hang a time limit](/docs/router#loader-behavior).
4. **Cleanup** — returns a function that unmounts the app. Called before hydration, it removes the server's markup.

#### Custom container

```ts
startClient({
  App,
  routes,
  container: '#root', // CSS selector
})

// Or pass an element directly
startClient({
  App,
  routes,
  container: document.getElementById('root')!,
})
```

#### Page titles

[`useHead`](/docs/head) works in every component of the app, on the server and in the browser. The server writes the first title, and the title follows when a visitor moves to another page:

```tsx title="src/pages/About.tsx"
import { useHead } from '@pyreon/head'

export default function About() {
  useHead({ title: 'About' })

  return <h1>About</h1>
}
```

#### Loader data hydration

When the server renders a page with route loaders, the loader results are serialized into `window.__PYREON_LOADER_DATA__`. The client reads this data and hydrates the router's loader cache, so the initial render uses server data without an extra fetch:

```ts
// Server: route with loader
const routes = [
  {
    path: '/users/:id',
    component: UserPage,
    loader: async ({ params }) => {
      const user = await db.users.findById(params.id)
      return { user }
    },
  },
]

// SSR injects into HTML:
// <script>window.__PYREON_LOADER_DATA__={"users/42":{"user":{...}}}</script>

// Client: startClient reads __PYREON_LOADER_DATA__ automatically
startClient({ App, routes })
```

### `hydrateIslands` — Partial hydration (manual registry)

For island architecture where only specific components are interactive:

```ts title="src/entry-client.ts"
import { hydrateIslands } from '@pyreon/server/client'

const cleanup = hydrateIslands({
  Counter: () => import('./components/Counter'),
  SearchBar: () => import('./components/SearchBar'),
  Comments: () => import('./components/Comments'),
})
```

The registry keys must match the `name` in the server-side `island()` calls.

`hydrateIslands`:

1. Queries all `<pyreon-island>` elements in the DOM.
2. For each element, looks up the component loader in the registry by `data-component`.
3. Respects the `data-hydrate` strategy (load, idle, visible, **interaction**, media, never).
4. Deserializes `data-props` and hydrates the component in place.
5. Returns a cleanup function that disconnects any pending observers/listeners.

Only components actually present in the HTML are loaded — if a page doesn't use `SearchBar`, its JavaScript is never fetched.

### `hydrateIslandsAuto` — Auto-discovered registry (preferred)

When using `@pyreon/vite-plugin` (`pyreon({ islands: true })` is the default), the plugin auto-scans the source tree for every `island()` declaration and emits a virtual module containing the registry. Use `hydrateIslandsAuto(registry)` to consume it without writing the registry by hand:

```ts title="src/entry-client.ts"
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto } from '@pyreon/server/client'
import * as islandsRegistry from 'virtual:pyreon/islands-registry'

hydrateIslandsAuto(islandsRegistry)
```

This eliminates the manual sync between every `island()` declaration and the client registry — typo / forgotten entry / registry drift was the #1 author foot-gun before auto-registry shipped. Reference: `examples/islands-showcase`.

`hydrate: 'never'` islands are deliberately omitted from the auto-registry so their components stay out of the client bundle. Don't pair `hydrate: 'never'` with a manual `hydrateIslands({ X })` entry — the lint rule `pyreon/island-never-with-registry-entry` flags this in the same file; the project-wide `pyreon doctor --only islands-audit` audit catches the cross-file shape.

### `interaction` strategy + click/submit replay

`hydrate: 'interaction'` defers hydration until first user interaction (`focus` / `click` / `pointerenter` / `touchstart` / `submit` by default — the first matching event triggers hydration and removes every listener, one-shot). Customize via `'interaction(<events>)'`, e.g. `'interaction(click,touchstart)'`. Only `click` and form `submit` are **replayed** on the equivalent live element post-hydration (as a real `MouseEvent`/`SubmitEvent`) so the user's first click/submit both wakes the island AND fires the action — closes the "user clicks but nothing happens until they click again" UX trap. `focus`/`pointerenter`/`touchstart` wake the island but are NOT replayed (focus in particular can't be reliably re-fired once the user has tabbed past it). The replay path uses `data-testid` when present, falling back to a tag + child-index walk relative to the island root.

Pair with `prefetch: 'idle' | 'visible'` to pre-warm the chunk before the trigger fires:

```ts
// Server side:
island(() => import('./components/MobileMenu'), {
  name: 'MobileMenu',
  hydrate: 'interaction',
  prefetch: 'idle',          // chunk fetched during browser idle
})
```

Suppressed (no `data-prefetch` attribute) when `hydrate: 'load'` (loader runs synchronously) or `hydrate: 'never'` (defeats zero-JS).

### Island perf counters

When `@pyreon/perf-harness` is installed, the client-side island hydration machinery (`@pyreon/server/client`) emits 7 counters under the `island.*` namespace:

| Counter                  | Meaning                                                     |
| ------------------------ | ----------------------------------------------------------- |
| `island.scheduled`       | Per-island hydration scheduled (idle / visible / etc.)      |
| `island.hydrated`        | Completed hydrations                                        |
| `island.skipped.never`   | Skipped — `hydrate: 'never'` (zero-JS)                      |
| `island.skipped.nested`  | Skipped — nested island (outer hydrates first, swaps DOM)   |
| `island.skipped.no-loader` | Skipped — registry mismatch (loader not found)            |
| `island.error`           | Hydration error (also surfaces via `data-island-error`)     |
| `island.prefetch`        | Prefetch hint fired (idle / visible)                        |

`scheduled - hydrated` at steady state = islands still waiting on a deferred trigger; `skipped.no-loader` should be zero (registry drift); `error` should be zero (pair with `data-island-error="invalid-props"|"hydration-failed"` on the failing element to diagnose).

---

## HTML Template Utilities

These lower-level utilities are exported for advanced use cases (custom renderers, build tools, etc.).

### `DEFAULT_TEMPLATE`

A minimal HTML5 template with all three placeholders:

```ts
import { DEFAULT_TEMPLATE } from '@pyreon/server'

console.log(DEFAULT_TEMPLATE)
// <!DOCTYPE html>
// <html lang="en">
// <head>
//   <meta charset="UTF-8">
//   <meta name="viewport" content="width=device-width, initial-scale=1.0">
//   <!--pyreon-head-->
// </head>
// <body>
//   <div id="app"><!--pyreon-app--></div>
//   <!--pyreon-scripts-->
// </body>
// </html>
```

### `processTemplate`

Replaces the three comment placeholders in an HTML template. One that is missing gets [its place](#custom-template):

```ts
import { processTemplate } from '@pyreon/server'

const html = processTemplate(template, {
  head: '<title>My Page</title><meta name="description" content="...">',
  app: '<div><h1>Hello</h1></div>',
  scripts: '<script type="module" src="/client.js"></script>',
})
```

#### TemplateData

```ts
interface TemplateData {
  head: string
  app: string
  scripts: string
  styles?: string // <link> tags of the page's stylesheets, for the end of the <head>
  htmlAttrs?: Record<string, string> // renderWithHead().htmlAttrs / renderPage().htmlAttrs
  bodyAttrs?: Record<string, string>
}
```

`htmlAttrs` / `bodyAttrs` are written into the template's own `<html>` / `<body>` start tags before anything is inserted (`applyDocumentAttrs` from `@pyreon/head/ssr`): the page's value wins per attribute, and `class` is merged with the template's. `processCompiledTemplate` follows the same rule; `compileTemplate` locates the two tags once (`prepareDocumentAttrs`), so a request only renders the two start tags, whatever the template's size. With neither set, the output is unchanged. `createHandler` passes them for every string-mode page, so ISR caches them with the page. Streaming mode writes the attributes registered by the shell's first flush point into the shell's tags the same way; later changes go out by inline script.

### `buildScripts`

Builds the script tags for client hydration:

```ts
import { buildScripts } from '@pyreon/server'

const scripts = buildScripts('/client.js', { users: [{ id: 1 }] })
// <script>window.__PYREON_LOADER_DATA__={"users":[{"id":1}]}</script>
// <script type="module" src="/client.js"></script>
```

If no loader data is present (empty object), only the module script is emitted. The data is serialized via `@pyreon/router`'s `stringifyLoaderDataForScript` — it emits every `"__proto__"` key as the computed `["__proto__"]` (in a JavaScript object literal a plain `"__proto__":` key SETS THE PROTOTYPE instead of creating the key, so a user-keyed map would lose it and inherit its fields), neutralizes the whole `<` class (not just `</script>` — a bare `</`-only escape is bypassable via `<!--<script>`, which the HTML tokenizer treats as a script-data-double-escape opener with no slash involved) plus the U+2028/U+2029 line terminators JSON permits but a `<script>` body doesn't, and throws a `[Pyreon]`-prefixed error naming the offending key on a circular reference instead of a bare `Converting circular structure to JSON`.

### `compileTemplate`

Pre-split a template into parts at initialization time for faster per-request processing. This avoids repeated string scanning on every request — **up to 17x faster** than `processTemplate` on realistic templates (1KB+).

```ts
import { compileTemplate, processCompiledTemplate } from '@pyreon/server'

// Once at startup:
const compiled = compileTemplate(template)

// Per request (fast concatenation, no scanning):
const html = processCompiledTemplate(compiled, {
  head: headTags,
  app: appHtml,
  scripts: scriptTags,
})
```

#### CompiledTemplate

```ts
interface CompiledTemplate {
  parts: [string, string, string, string]
}
```

The four parts correspond to: before `<!--pyreon-head-->`, between head and app, between app and scripts, and after `<!--pyreon-scripts-->`.

A missing placeholder gets [its place](#custom-template). `compileTemplate` throws if there is none for the page or for the head tags.

> **Note:** `createHandler` uses `compileTemplate` internally (plus an internal pre-built-entry-tag variant of `buildScripts`). You only need these APIs when building custom rendering pipelines.

---

## Full Example — SSR Application

The complete app, file by file, is on the Vite plugin page: [Full SSR Example](/docs/vite-plugin#full-ssr-example). It has two pages and a not-found page, a build command, and production servers for Hono, Node and Express.

On Bun, use this server with the same app (`bun add hono @hono/bun`):

```js title="server.js"
import { Hono } from 'hono'
import { serveStatic } from '@hono/bun'

const { handler } = await import('./dist/server/entry-server.js')

const app = new Hono()

app.use('/assets/*', serveStatic({ root: './dist/client' }))
app.all('*', (c) => handler(c.req.raw))

export default { fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }
```

```bash
NODE_ENV=production bun server.js
```

A file from your `public/` folder needs its own line above `app.all`: `app.get('/favicon.svg', serveStatic({ path: './dist/client/favicon.svg' }))`.

---

## Full Example — Islands Mode

With islands, the browser runs only the parts of a page that need JavaScript. Take the [same app](/docs/vite-plugin#full-ssr-example) and change one page and the client entry.

The page marks its interactive parts with `island()`. Everything else stays plain HTML:

```tsx title="src/pages/Home.tsx"
import { useHead } from '@pyreon/head'
import { island } from '@pyreon/server/client'

const Counter = island(() => import('../components/Counter'), { name: 'Counter' })
const Newsletter = island(() => import('../components/Newsletter'), {
  name: 'Newsletter',
  hydrate: 'visible',
})

export default function Home() {
  useHead({ title: 'Welcome' })

  return (
    <main>
      <h1>Welcome</h1>
      <p>This paragraph is plain HTML.</p>
      <Counter initial={3} />
      <Newsletter />
    </main>
  )
}
```

The components are ordinary Pyreon components:

```tsx title="src/components/Counter.tsx"
import { signal } from '@pyreon/reactivity'

export default function Counter(props: { initial: number }) {
  const count = signal(props.initial)

  return <button onClick={() => count.update((n) => n + 1)}>Clicked {count()} times</button>
}
```

```tsx title="src/components/Newsletter.tsx"
import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export default function Newsletter() {
  const email = signal('')
  const sent = signal(false)

  return (
    <Show when={() => !sent()} fallback={<p>Thank you, {email()}!</p>}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          sent.set(true)
        }}
      >
        <input
          type="email"
          aria-label="Email"
          value={email()}
          onInput={(event) => email.set(event.currentTarget.value)}
        />
        <button type="submit">Subscribe</button>
      </form>
    </Show>
  )
}
```

The client entry starts the islands instead of the whole app. The Vite plugin finds every `island()` in your source and lists them in the registry:

```ts title="src/entry-client.ts"
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto } from '@pyreon/server/client'
import * as registry from 'virtual:pyreon/islands-registry'

hydrateIslandsAuto(registry)
```

The counter works as soon as its script has loaded. The newsletter form loads its script when it scrolls into view. The [islands guide](/docs/island-architecture) has all six strategies.

---

## Full Example — Static Site Generation

The [same app](/docs/vite-plugin#full-ssr-example) again, this time as a folder of finished HTML files that any static host can serve.

Let the server entry export `prerender` too, so that both come from one build:

```ts title="src/entry-server.ts (add this line)"
export { prerender } from '@pyreon/server'
```

This script copies the client build and writes one HTML file per page into it:

```js title="ssg.js"
import { cp } from 'node:fs/promises'

const { handler, prerender } = await import('./dist/server/entry-server.js')

// Scripts, styles and the files from public/
await cp('dist/client', 'dist/site', { recursive: true })

const result = await prerender({
  handler,
  paths: ['/', '/about'],
  outDir: 'dist/site',
  onPage: (path, html) => console.log(`${path} ${(html.length / 1024).toFixed(1)} KB`),
})

console.log(`${result.pages} pages in ${result.elapsed} ms`)

for (const { path, error } of result.errors) console.error(path, error)
if (result.errors.length > 0) process.exit(1)
```

```bash
npm run build
NODE_ENV=production node ssg.js
```

Upload `dist/site`. The script ends with an error when a page fails to render, so a broken page stops your deployment instead of going live.

With `@pyreon/zero` you get all of this from one setting: see [Static sites](/docs/ssg).

---

## Platform Compatibility

`createHandler` returns a standard `(Request) => Promise<Response>` function. Here's how to use it with different runtimes:

### Bun

```ts
Bun.serve({ fetch: handler, port: 3000 })
```

### Deno

```ts
Deno.serve({ port: 3000 }, handler)
```

### Cloudflare Workers

```ts
export default { fetch: handler }
```

### Node.js

`getRequestListener` turns Node's request into the standard `Request`, body included (`npm install @hono/node-server`):

```ts
import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'

createServer(getRequestListener(handler)).listen(3000)
```

This server renders pages and nothing else. To serve your client build as well, copy [the complete Node server](/docs/vite-plugin#production-with-node).

### Express

The same function works as Express middleware (`npm install express @hono/node-server`):

```ts
import { getRequestListener } from '@hono/node-server'
import express from 'express'

const app = express()

app.use(getRequestListener(handler))

app.listen(3000)
```

Your own routes go above that line. Give a body parser such as `express.json()` only to the routes that need it: `app.post('/api/orders', express.json(), …)`. Used for the whole app, it reads the body before your handler can.

The version with your client build is [the complete Express server](/docs/vite-plugin#production-with-express).

### Behind a proxy

Behind a proxy that handles HTTPS, `ctx.url` starts with `http://`. Redirect with a path instead: `new Response(null, { status: 302, headers: { Location: '/login' } })`.

---

## API Reference

### Server exports (`@pyreon/server`)

| Export                                         | Description                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| `createHandler(options)`                       | Create an SSR request handler that returns a Web-standard fetch function              |
| `REMOTE_ADDRESS`                               | Symbol key an adapter sets on `Request` carrying the client's socket address, copied into `ctx.locals.remoteAddress` |
| `prerender(options)`                           | Pre-render routes to static HTML files                                                |
| `renderPage(App, router, path, options?)`      | The one string-mode render pipeline shared by the handler, SSG, and dev SSR           |
| `island(loader, options)`                      | Create an island component for partial hydration                                      |
| `serverIsland(loader, options)`                | Register a per-request server-rendered hole inside a cacheable page                   |
| `getRegisteredServerIslands()`                 | List the registered server islands (the fragment endpoint's name allowlist)           |
| `renderServerIslandFragment(name, rawProps, locals?)` | Render one server-island fragment (what `GET /_pyreon/fragment/<name>` calls)  |
| `useRequestLocals()`                           | Read middleware `ctx.locals` inside components during SSR                             |
| `provideRequestLocals(locals)`                 | Establish the request-locals context for the current render                           |
| `processTemplate(template, data)`              | Replace placeholders in an HTML template                                              |
| `compileTemplate(template)`                    | Pre-split template into parts for fast per-request processing                         |
| `processCompiledTemplate(compiled, data)`      | Assemble HTML from a pre-compiled template (17x faster on realistic templates)        |
| `buildScripts(clientEntry, loaderData)`        | Build script tags for client hydration                                                |
| `DEFAULT_TEMPLATE`                             | Minimal HTML5 template string with all placeholders                                   |

### Client exports (`@pyreon/server/client`)

| Export                            | Description                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `startClient(options)`            | Hydrate a full SSR app on the client, returns cleanup function                  |
| `hydrateIslands(registry)`        | Hydrate island components on the page, returns cleanup function                 |
| `hydrateIslandsAuto(registry)`    | Hydrate islands from the vite-plugin's auto-generated registry                  |
| `island(loader, options)`         | Client-safe re-export — use this import path in code that ships to the client   |
| `serverIsland(loader, options)`   | Client-safe re-export of the server-island declaration                          |
| `useRequestLocals()`              | Client-safe re-export for components; returns an empty object in the browser    |
| `activateServerIslands(base?)`    | Scan the DOM for `<pyreon-server-island>` markers and activate them             |
| `activateServerIslandElement(el, base?)` | Activate a single server-island marker element                           |
| `schedulePrefetch(el, loader, strategy)` | Schedule an island chunk prefetch (`'idle'` / `'visible'`); used by `island()`'s self-hydration |
| `scheduleHydration(el, loader, propsJson, strategy, …)` | Schedule an island hydration per its strategy; used by `island()`'s self-hydration |

### Type exports

| Type                  | From                    |
| --------------------- | ----------------------- |
| `HandlerOptions`      | `@pyreon/server`        |
| `TemplateData`        | `@pyreon/server`        |
| `IslandOptions`       | `@pyreon/server`        |
| `IslandMeta`          | `@pyreon/server`        |
| `HydrationStrategy`   | `@pyreon/server`        |
| `PrerenderOptions`    | `@pyreon/server`        |
| `PrerenderResult`     | `@pyreon/server`        |
| `Middleware`          | `@pyreon/server`        |
| `MiddlewareContext`   | `@pyreon/server`        |
| `CompiledTemplate`    | `@pyreon/server`        |
| `RenderPageOptions`   | `@pyreon/server`        |
| `RenderPageResult`    | `@pyreon/server`        |
| `ServerIslandOptions` | `@pyreon/server`        |
| `FragmentResult`      | `@pyreon/server`        |
| `StartClientOptions`  | `@pyreon/server/client` |

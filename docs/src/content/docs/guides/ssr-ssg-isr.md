---
title: "SSR, SSG & ISR"
description: "How to choose and configure rendering modes in a @pyreon/zero app — static (SSG), server-rendered (SSR), incremental (ISR), or SPA — including per-route hybrid rendering."
---

`@pyreon/zero` renders your app four ways, app-wide or **per route**:

- **SSG** (`'ssg'`) — prerender to static HTML at build time. Fastest, cheapest, CDN-friendly.
- **SSR** (`'ssr'`) — render on each request. For per-request/auth-gated/personalized pages.
- **ISR** (`'isr'`) — render on first request, cache with TTL, revalidate in the background.
- **SPA** (`'spa'`) — ship a client shell, render entirely in the browser.

## Choosing a mode

- Content that's the same for everyone and changes at build time → **SSG**.
- Content that depends on the request (cookies, auth, query) → **SSR**.
- Mostly-static content that updates periodically → **ISR**.
- A dashboard behind a login with no SEO needs → **SPA**.

## App-wide mode

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [pyreon(), zero({ mode: 'ssg' })],
}
```

`zero` is the **default** export of `@pyreon/zero/server` — not a named export, and not importable from the client-safe main `@pyreon/zero` entry (which has no `node:fs` access and can't build routes). `mode` defaults to `'ssr'` when omitted.

## Per-route / hybrid rendering

Export `renderMode` from any route or layout to override the app default (it cascades to descendants that don't declare their own):

```ts
// src/routes/dashboard.tsx — server-render just this route inside an SSG site
export const renderMode = 'ssr'
```

One resolver (`resolveRenderModeForPath`/`collectRouteModes`) drives both the SSG build filter and the runtime dispatch, so they never disagree — leaf wins over layout, and a route-file export always wins over the two mechanisms below. Inside an SSG app, an `'ssr'`/`'isr'` route declaration is a build error (a static deploy has no server) — the error names the route and the fix.

### `routeRules` — central overrides without touching route files

`zero({ routeRules })` applies a render mode to every route matching a glob that has **no** `renderMode` export of its own — handy for retrofitting a policy across many routes at once:

```ts
zero({
  mode: 'ssg',
  routeRules: {
    '/blog/**': { renderMode: 'isr' }, // every depth under /blog
    '/admin/*': { renderMode: 'spa' }, // exactly one segment under /admin
  },
})
```

`*` matches one path segment, `**` matches any depth (including zero). Matching is most-specific-first: an exact key wins over a pattern, and between patterns, the one with more segments that are a name or `*` wins. With the same number, the one with more names wins, and then the one with fewer `**`. So with `'/'` and `'/**'` the home page has the rule of `'/'`. To be sure about a page, write its exact address: it always wins. A key has no route parameters: write `'/shop/*'` for the pages of `/shop/[id]`. Precedence: **route-file `export const renderMode` > `routeRules` > app `mode`.** An impossible combo (e.g. a rule declaring `'ssr'` inside a `mode: 'ssg'` app) fails the build exactly like a route-file declaration would, naming the offending rule.

### `mode: 'auto'` (EXPERIMENTAL) — infer per route from exports

Pass `mode: 'auto'` to `zero()` and every route's mode is **inferred** from what the page and the `_layout`s above it export, instead of defaulting to the app mode. The first match wins:

- `export const revalidate` on the page → `'isr'`
- `guard` / `middleware` on the page or a layout → `'ssr'` (they run per request)
- `export const getStaticPaths` → `'ssg'` (an enumerator is a static-intent signal, even alongside a `loader` — SSG runs loaders at build)
- `loader` on the page or a layout, or a `serverLoader` → `'ssr'`
- otherwise → `'ssg'`

An explicit `renderMode` export (on the page or a parent `_layout`) or a `routeRules` match still wins. Every route that resolves to `'ssg'` (shown as `○ ssg` in the build's mode table) is prerendered, whether its mode was declared, rule-matched or inferred. Middleware does not run when a prerendered page is served as a file, and its `guard` runs during the build, without a visitor. A page the guard lets through is written for everybody. A page it refuses or sends elsewhere is not in the output: the server, or in a static app the browser, asks the guard again. Since 0.63 the build stops at a prerendered page that has middleware, until the page says `renderMode = 'ssr'` or `ssg.withoutMiddleware` names it. For a page with a guard it prints a warning. Both [name the pages and the files](/docs/zero#per-route-render-modes-hybrid-rendering). `mode: 'auto'` widens only `zero()`'s own parameter — `ZeroConfig.mode` (what `resolveConfig`/`defineConfig` accept) never carries `'auto'`; it's resolved to a concrete app-level mode once, before Vite runs any plugin: `'ssr'` if a page needs server rendering or, since 0.62, if the app has an API route, a server action or a server island, else `'ssg'`. The build's per-route mode table shows `'auto'` as the app mode plus each route's inferred value, so the inference is always visible, never silent.

## SSG: static paths

Dynamic routes need to enumerate their concrete URLs at build time:

```ts
// src/routes/posts/[id].tsx
export const getStaticPaths = () => [
  { params: { id: 'hello' } },
  { params: { id: 'world' } },
]
```

Catch-all routes use `{ params: { slug: 'a/b' } }` → `/blog/a/b`. A `_404.tsx` co-located with `_layout.tsx` is emitted as `dist/404.html` with layout chrome.

## ISR caching

ISR renders a page on the first request, keeps it, and renders it again in the background when it is too old. It needs a server.

- A route sets its own time with `export const revalidate = 3600` (seconds). It must be a plain literal, see the pitfalls below.
- `zero({ isr: { revalidate } })` is the time for every other route.

The pages are kept in memory, or in a store of yours:

```ts
zero({
  mode: 'isr',
  isr: { revalidate: 60, maxEntries: 1000 },
})
```

ISR keys the cache by `pathname + search` by default. Cookies/Authorization are **not** part of the key — a request that arrives WITH credentials is fail-safe by default (not cached, re-rendered every time) unless the response marks itself `Cache-Control: public`.

**A page that reads the visitor is never cached, under any key.** A render that reads the request (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session) or receives visitor data through `ctx.locals` is per-visitor: ISR neither stores nor serves it, and a `cacheKey` does not change that (the framework cannot know the key covers everything the render read). Gate on the visitor in route middleware, which runs in front of the cache for every request, and keep the page's loaders to `params` / `query`; serve pages that render per-user data with `mode: 'ssr'`.

A `cacheKey` decides which entry a request uses — for example, stripping analytics parameters:

```ts title="src/entry-server.ts"
export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    isr: {
      revalidate: 60,
      cacheKey: (req) => new URL(req.url).pathname,
    },
  },
})
```

A `cacheKey` function goes in the server entry, because `vite.config.ts` is not part of the server: the build stops when it finds one in `zero({ ... })` that the entry does not have. The shorthand for this key, `isr: { cacheKey: 'path-only' }`, is data and works in `zero({ ... })` too.

To purge a page before its window ends, call `revalidateNow`, `revalidateTag` or `revalidateAll` on the server that `createServer` returns, see [Imperative invalidation](/docs/ssr#imperative-invalidation).

`createISRHandler` (`@pyreon/zero/server`) is the same cache around a handler of your own that is not `createServer`'s:

```ts
import { createHandler } from '@pyreon/server'
import { createISRHandler } from '@pyreon/zero/server'

const handler = createISRHandler(createHandler({ App, routes, template }), {
  revalidate: 60,
  cacheKey: (req) => new URL(req.url).pathname,
})
```

## Common pitfalls

- **`mode: 'ssr'`/`'isr'` route in an SSG app.** Build error by design — a static deploy has no server.
- **Dynamic route without `getStaticPaths` under SSG.** No page is emitted for it — the build prints a `` [Pyreon] SSG: dynamic route "…" has no `getStaticPaths` `` warning naming the fix (enumerate it, hand-list it in `ssg.paths`, or declare `renderMode = 'spa'` if the client shell is intended). Also caught earlier, at edit time, by `pyreon doctor --only ssg-audit` and the `pyreon/missing-get-static-paths` lint rule.
- **`revalidate` as a non-literal.** `export const revalidate = TTL` is a `[Pyreon]` build error naming the route (zero reads the value without running the module) — inline the number: `export const revalidate = 3600` (`3_600`, `3_600 as const` work too). The `pyreon/revalidate-not-pure-literal` lint rule reports it at edit time with the same wording.
- **Confusing the two `revalidate` knobs.** `zero({ isr: { revalidate } })` is the app's window at runtime. A route file's `export const revalidate` overrides it for that route.
- **A `revalidate` time on a prerendered page.** It has no effect, because the page is a file, and the build says so. Use `renderMode = 'isr'`, or start a new deployment when the content changes. See [Keeping prerendered pages fresh](/docs/ssg#keeping-prerendered-pages-fresh).
- **ISR on an auth-reading page.** It does not leak (a render that reads the request is per-visitor and never stored, and a credentialed request is not cached under the default key), but it silently degrades to uncached SSR, and the build warns when it finds a cookie/Authorization read on an ISR route. A `cacheKey` does not make it cacheable: move the visitor check to route middleware, or declare the route `renderMode = 'ssr'`.

## Related

- [Zero guide](/docs/zero) · [SSG reference](/docs/ssg) · [SSR & ISR](/docs/ssr)
- [Islands & Partial Hydration](/docs/guides/islands)
- [Deploying a Pyreon App](/docs/guides/deployment)

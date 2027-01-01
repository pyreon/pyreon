---
title: "@pyreon/zero — API Reference"
description: "Full-stack meta-framework: fs-routing, SSR/SSG/ISR/SPA, API routes, server actions, adapters, i18n"
---

> **Generated** from `zero`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [zero](/docs/zero).

Pyreon's full-stack meta-framework. Single `zero({ mode, base, ssg, i18n })` plugin chooses rendering mode (`ssg` / `ssr` / `isr` / `spa`), wires file-system routing under `src/routes/`, and composes with seo / favicon / og-image / ai / i18n-routing / csp plugins. Per-route exports for `meta`, `getStaticPaths`, `revalidate`, `search` (the schema that validates the page's address for the loader, `useSearch()` and `useUrlState(search)`; a lazy page's is emitted as `lazySearch(() => import(page))`, resolved by the router during the navigation and before SSR/hydration render, so it stays in the page chunk and the entry gains only the resolver), `loader`, `renderMode` (per-route 'ssr' | 'ssg' | 'spa' | 'isr' hybrid rendering), `middleware` (the browser's copy of a route file has no `middleware`, `getStaticPaths` and `og`, nor what only they used), plus `.server.{ts,tsx,js,jsx}` SIBLINGS exporting `serverLoader(ctx)` — server-only data loaders structurally excluded from the client bundle (client navigations fetch the whole chain's data in ONE request from `GET /_pyreon/data`, on which app and route middleware see the PAGE url (`dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server` tell it apart), and whose middleware answers become a client redirect or a document load, never raw HTML to the router; layouts cannot carry server loaders). A `zero()` build renders `mode: 'ssr'` buffered by default (`resolveConfig` sets `ssr.mode: 'string'`); `ssr: { mode: 'stream' }` opts into streaming. (A hand-written `createServer({ config: { mode: 'ssr' } })` with no `ssr.mode` streams.) Re-exports `island` + `serverIsland` (per-request server-rendered holes in cacheable pages). SSG delivery polish: `ssg.speculationRules`, `ssg.viewTransitions`, `ssg.cssMode: 'asset'`, `ssg.earlyHints`. ISR: tag-based invalidation (`isr.tagsForRequest` + `revalidateTag(tag)`) and a restart-surviving `createFsStore(dir)`. Deployment via per-platform adapters (Vercel / Cloudflare Pages / Netlify / Node / Bun / static). Built-in image / font / resource-hint primitives: bi-modal `<Image>` (a `?optimize` descriptor OR a runtime URL with required `width`+`height`) plus `<OptimizedImage>`, the `<NoOptimize>` subtree opt-out boundary, and `createImageRegistry()`; font preload via `usePreloadFont()` + the `?font` import (auto `@font-face` + hashed-URL descriptor); and `usePreconnect` / `useDnsPrefetch` / `usePreload` typed resource hints — all auto-wired through `zero({ image, font })`.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

the web meta-framework (SSR/SSG/ISR, Vite, fs-router); native apps are built by PMTC + create-multiplatform, not zero

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- mode: ssg / ssr / isr / spa — single config field
- Dev error overlay — SSR, loader and middleware errors (server 500 page) and hydration mismatches (over the page): route + phase, source-mapped file link + Open in editor, code frame, diagnose-catalog fix when one matches, dimmed library frames, plain-text copy for an AI assistant; dev server only
- i18n route duplication (prefix / prefix-except-default strategies)
- getStaticPaths per route — dynamic-route × locale compounds at SSG
- `export const revalidate` per route: for how long the ISR cache keeps the page fresh. It wins over `isr.revalidate`
- Security headers on every answer and static file by default — zero(&#123; security &#125;), framing per path through routeRules[glob].frame, false opts out
- br / zstd / gzip compression by default, streamed pages flushed chunk by chunk — zero(&#123; compression &#125;), false opts out
- Concurrent SSG render loop with onProgress callback
- Adapter.build() auto-invoked in SSG closeBundle — emits platform routing config
- Per-locale 404 + hreflang sitemap (auto-detects i18n config)
- Loader-thrown redirect → _redirects manifest (Netlify/Cloudflare/Vercel)
- Subpath / base-path single source of truth — zero(&#123; base &#125;) propagates to Vite + router
- &lt;Image src=&#123;descriptor | URL&#125;&gt; — bi-modal optimized image (dims inferred from ?optimize, or w+h required for a runtime URL)
- &lt;OptimizedImage source=&#123;descriptor&#125;&gt; one-prop form; &lt;NoOptimize&gt; / useNoOptimize() subtree opt-out boundary; optimize prop per-image
- createImageRegistry(map) — typed name → ?optimize descriptor registry (autocomplete over imported assets)
- usePreconnect / useDnsPrefetch / usePreload — typed resource-hint primitives (each emits the right &lt;link rel&gt;)
- usePreloadFont(href) + ?font import — font preload + auto @font-face / hashed-URL FontDescriptor
- zero(&#123; image, font, seo, favicon, og, ai &#125;) — ONE config surface auto-wires image/font (default-on, `false` opts out) + seo/favicon/og-image/ai plugins (config-present opt-in) — no manual plugin imports
- SSG injects per-route &lt;link rel=modulepreload&gt; — islands-safe (follows static imports, never dynamicImports)
- Islands-only pages — `export const hydrate = 'islands'` on a route or `_layout`: static HTML plus its islands, no router, no route code, no loader-data blob; `startClientLazy` keeps the app off such a page
- Signing out clears the browser too: `session.destroy()` makes the page run resetScope('user') before it follows the redirect, with and without JavaScript, in every open tab

## Complete example

A full, end-to-end usage of the package:

```tsx
import { defineConfig } from 'vite'
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { vercelAdapter, seoPlugin, aiPlugin } from '@pyreon/zero/server'

// SSG + i18n + dynamic-route × locale cross-product + hreflang sitemap.
// Single zero() call wires routing, mode, base, locales, adapter; the
// composed plugins (seoPlugin/aiPlugin) auto-detect i18n config from the
// SSG manifest, so consumers configure locales once.
export default defineConfig({
  plugins: [
    pyreon(),
    zero({
      mode: 'ssg',
      i18n: {
        locales: ['en', 'de', 'cs'],
        defaultLocale: 'en',
        strategy: 'prefix-except-default',  // default-locale unprefixed for SEO
      },
      ssg: {
        concurrency: 8,                     // pages rendered at the same time
        onProgress: ({ completed, total }) => console.log(`${completed}/${total}`),
      },
      adapter: vercelAdapter(),             // writes .vercel/output/config.json
    }),
    seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true, hreflang: true } }),
    aiPlugin({ name: 'My App', description: 'My Pyreon app', origin: 'https://example.com' }),
  ],
})

// src/routes/posts/[id].tsx — dynamic route with getStaticPaths
// produces 3 IDs × 3 locales = 9 prerendered HTML files under SSG+i18n.
import type { GetStaticPaths } from '@pyreon/zero/server'

export const getStaticPaths: GetStaticPaths<{ id: string }> = () =>
  POSTS.map((p) => ({ params: { id: String(p.id) } }))

export default function PostPage() { /* component body */ }
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`zero`](#zero-function) | function | Top-level Vite plugin chain for @pyreon/zero. |
| [`I18nRoutingConfig`](#i18nroutingconfig-type) | type | Configuration shape for `zero({ i18n })`. |
| [`expandRoutesForLocales`](#expandroutesforlocales-function) | function | Fans a flat route list into per-locale variants based on `I18nRoutingConfig`. |
| [`hydrate`](#hydrate-constant) | constant | Per-route (cascading from `_layout`, leaf wins, like `renderMode`) choice of how the browser takes over the page. |
| [`startClientLazy`](#startclientlazy-function) | function | The client entry for an app with islands-only routes (`export const hydrate = 'islands'`). |
| [`startClient`](#startclient-function) | function | The client entry of a zero app: builds the router and app (`createApp`), hydrates the server's loader data and markup… |
| [`GetStaticPaths`](#getstaticpaths-type) | type | Per-route export type for dynamic-route enumeration at SSG build time. |
| [`Adapter`](#adapter-type) | type | Deployment adapter contract. |
| [`createServer`](#createserver-function) | function | The app's request handler, `(req: Request) => Promise<Response>`, for `src/entry-server.ts`. |
| [`createISRHandler`](#createisrhandler-function) | function | The page cache of `createServer` for a handler that is NOT `createServer`'s: a `createHandler` of `@pyreon/server`, or a… |
| [`revalidateHandler`](#revalidatehandler-function) | function | API route for a webhook that says "this page has changed". |
| [`sessionMiddleware`](#sessionmiddleware-function) | function | Signed cookie sessions from `@pyreon/zero/session` (also re-exported by `@pyreon/zero/server`). |
| [`createPreviewHandler`](#createpreviewhandler-function) | function | Preview / draft mode from the client-safe `@pyreon/zero/preview`. |
| [`reportWebVitals`](#reportwebvitals-function) | function | Core Web Vitals from `@pyreon/zero/web-vitals` (standalone ~1.5 KB gz, import-budget-locked): LCP, CLS, INP, FCP, TTFB… |
| [`ISRStore`](#isrstore-type) | type | The pluggable ISR cache backing. |
| [`createMemoryStore`](#creatememorystore-function) | function | The default in-memory ISR store: insertion-order LRU capped at `maxEntries` (default 1000), with `get` bumping recency… |
| [`createFsStore`](#createfsstore-function) | function | Filesystem-backed ISR store for self-hosted node/bun: cache entries (and their tags) persist as JSON files under `dir`,… |
| [`vercelAdapter`](#verceladapter-function) | function | Vercel deployment adapter. |
| [`cloudflareAdapter`](#cloudflareadapter-function) | function | Cloudflare Pages adapter. |
| [`netlifyAdapter`](#netlifyadapter-function) | function | Netlify adapter. |
| [`seoPlugin`](#seoplugin-function) | function | SEO plugin — emits `sitemap.xml`, `robots.txt`, JSON-LD, and hreflang cross-references. |
| [`aiPlugin`](#aiplugin-function) | function | AI integration plugin — generates `llms.txt`, `llms-full.txt`, and JSON-LD inference metadata at build time. |
| [`OgImage`](#ogimage-type) | type | Per-route Open Graph image from JSX. |
| [`registerServiceWorker`](#registerserviceworker-function) | function | Registers the worker generated by `zero({ pwa })` (`<base>sw.js`, `updateViaCache: 'none'`). |
| [`useServiceWorkerUpdate`](#useserviceworkerupdate-hook) | hook | Reactive "a new version is waiting" state over `registerServiceWorker()`: `updateReady()` flips once a new worker… |
| [`useInstallPrompt`](#useinstallprompt-hook) | hook | Install-prompt state for an installable PWA (Chromium: Chrome, Edge, Samsung Internet). |
| [`unregisterServiceWorkers`](#unregisterserviceworkers-function) | function | Unregisters every service worker of the origin and deletes this app's caches (names starting with `cacheName`, default… |
| [`useLocale / switchLocale / routeLocale`](#uselocale-switchlocale-routelocale-function) | function | The routed locale. |
| [`buildLocalePath / extractLocaleFromPath`](#buildlocalepath-extractlocalefrompath-function) | function | The pure URL-shape helpers behind `expandRoutesForLocales`/`switchLocale`/`useLocale` — exported standalone for building… |
| [`createLocaleContext`](#createlocalecontext-function) | function | Builds a richer `LocaleContext` object (`{ locale, locales, defaultLocale, localePath(path, locale?) }`) for a locale… |
| [`https`](#https-function) | function | Serves the dev server over TLS. |
| [`validateEnv`](#validateenv-function) | function | Env-variable validation with type coercion. |
| [`cspMiddleware`](#cspmiddleware-function) | function | CSP (Content Security Policy) middleware — emits `Content-Security-Policy` header per request with configurable… |
| [`useRequestLocals`](#userequestlocals-hook) | hook | Bridge middleware-attached request locals into the component tree: the ONE channel from middleware to the page… |
| [`defineAction`](#defineaction-function) | function | Define a server action (import from `@pyreon/zero/actions`). |
| [`Form`](#form-component) | component | A `<form method="post">` bound to a server action (`@pyreon/zero/actions`). |
| [`useSubmission`](#usesubmission-hook) | hook | Reactive state of an action's submissions (`@pyreon/zero/actions`): `pending()`, `input()` (the FormData in flight —… |
| [`Link`](#link-component) | component | The router's `<Link>`, re-exported: there is one navigation link, and `@pyreon/zero` adds nothing to it (`useLink` too,… |
| [`Icon`](#icon-component) | component | Renders a FULL loaded SVG — it does NOT synthesize its own `<svg>` around hand-authored `<path>` children. |
| [`createIcon`](#createicon-function) | function | Builds a reusable icon component from a LOADED svg — a raw `<svg>…</svg>` markup string (`?raw`) OR an imported SVG… |
| [`iconsPlugin`](#iconsplugin-function) | function | Vite plugin (from `@pyreon/zero/server`): point it at a folder of `*.svg` files and it writes a strictly-typed generated… |
| [`createNamedIcon`](#createnamedicon-function) | function | Runtime half of `iconsPlugin` — builds a strictly-typed `<Icon name="…" />` from a name→source registry. |
| [`Image`](#image-component) | component | Default optimized image. |
| [`OptimizedImage`](#optimizedimage-component) | component | One-prop form of `<Image>` for `?optimize` imports. |
| [`useImage`](#useimage-hook) | hook | Composable that returns resolved image attributes + signals —… |
| [`createImage`](#createimage-function) | function | HOC that wraps any component with image optimization. |
| [`Script`](#script-component) | component | Default optimized third-party script loader. |
| [`useScript`](#usescript-hook) | hook | Composable returning script load-state signals + sentinel ref —… |
| [`createScript`](#createscript-function) | function | HOC that wraps any component with script load behavior. |
| [`createImageRegistry`](#createimageregistry-function) | function | Collapses N hand-written image imports into one typed accessor. |
| [`NoOptimize`](#nooptimize-component) | component | Subtree boundary that disables `<Image>` optimization for every descendant — drops them all to bare `<img>` elements (no… |
| [`imagePlugin`](#imageplugin-function) | function | Vite plugin that transforms image imports with `?optimize` / `?component` / `?raw` query params into optimized… |
| [`usePreloadFont`](#usepreloadfont-function) | function | Runtime hook to emit `<link rel="preload" as="font">` tags for fonts not declared in the global config (per-route hero… |
| [`inferFontMimeType`](#inferfontmimetype-function) | function | Pure function that maps file extensions to IANA-registry MIME types for use in font preload `<link type=...>` tags. |
| [`PreloadFontOptions`](#preloadfontoptions-type) | type | Options for `usePreloadFont`. |
| [`fontPlugin`](#fontplugin-function) | function | Vite plugin that auto-optimizes Google Fonts and local fonts declared in `zero({ font: { google, local } })`. |
| [`fontImportPlugin`](#fontimportplugin-function) | function | Vite plugin that transforms `import x from './path.woff2?font'` into typed `FontDescriptor` modules with auto-generated… |
| [`FontDescriptor`](#fontdescriptor-type) | type | Descriptor object returned by `import x from './path.woff2?font'`. |
| [`usePreconnect`](#usepreconnect-hook) | hook | Emit a `<link rel="preconnect" href="..." crossorigin>` into the head. |
| [`useDnsPrefetch`](#usednsprefetch-hook) | hook | Emit a `<link rel="dns-prefetch" href="...">` into the head. |
| [`usePreload`](#usepreload-hook) | hook | Emit a `<link rel="preload" as="..." href="..." crossorigin>` for a specific resource that the page will hit in the… |
| [`PreloadOptions`](#preloadoptions-type) | type | Configuration shape for `usePreload(href, opts)`. |
| [`useNoOptimize`](#usenooptimize-hook) | hook | Reads the current `<NoOptimize>` boundary state. |
| [`colorMode / resolvedColorMode / setColorMode / toggleColorMode / initColorMode / ColorModeToggle / colorModeScript / colorModeScriptCspHash / setSSRColorModeDefault`](#colormode-resolvedcolormode-setcolormode-togglecolormode-initcolormode-colormodetoggle-colormodescript-colormodescriptcsphash-setssrcolormodedefault-component) | component | The light/dark/system colour mode of a zero app, with no flash of the wrong mode (FOWT), also from the subpath… |
| [`Meta / buildMetaTags`](#meta-buildmetatags-component) | component | `<Meta>` is the single-component SEO/social-meta surface — title, description, canonical, Open Graph image + dimensions,… |
| [`generateRouteTypes / extractRouteParams`](#generateroutetypes-extractrouteparams-function) | function | Build-time typed-routes codegen — the mechanism behind `RegisteredRoutes` augmentation (what makes… |
| [`generateRssFeed`](#generaterssfeed-function) | function | Generate an RSS 2.0 feed string for blog / changelog / podcast content — CLIENT-SAFE, re-exported from the main… |

## API

### `zero` `function`

```ts
function zero(config?: ZeroConfig): Plugin[] // default export of @pyreon/zero/server
```

Top-level Vite plugin chain for @pyreon/zero. Single config object selects rendering mode (`'ssr' | 'ssg' | 'isr' | 'spa'`), subpath base (`base: '/blog/'`), SSG settings (paths, concurrency, workers — opt-in worker-thread prerender, onProgress, emit404, emitRedirects), i18n config (locales / defaultLocale / strategy), and deployment adapter. Security headers (`security`) and compression (`compression`) are on by default; `false` turns one off. Returns `Plugin[]` because the SSG mode adds a companion `ssgPlugin()` automatically — Vite's plugins array natively flattens nested arrays so `plugins: [pyreon(), zero()]` works without spread.

**Example**

```tsx
import zero from '@pyreon/zero/server'

// SPA (default) — no special config needed
plugins: [pyreon(), zero()]

// SSG with auto-detected paths + i18n + adapter
plugins: [pyreon(), zero({
  mode: 'ssg',
  i18n: { locales: ['en','de','cs'], defaultLocale: 'en' },
  adapter: vercelAdapter(),
})]

// Subpath deploy (e.g. served at /blog/)
plugins: [pyreon(), zero({ base: '/blog/', mode: 'ssg' })]

// Security headers are on; change them in one place
plugins: [pyreon(), zero({
  security: { frame: 'same-origin', csp: { directives: { formAction: ["'self'", 'https://pay.example'] } } },
  routeRules: { '/embed/**': { frame: ['https://partner.example'] } },
})]
```

**Common mistakes**

- Listing `securityHeaders()` or `compressionMiddleware()` in `createServer({ middleware })` — `security` and `compression` in the zero config already do both for every answer, so it throws in development. Remove them (`pyreon upgrade` does) and set the config keys; keep the middleware for a plain `createHandler`
- Allowing framing with `security: { headers: { 'X-Frame-Options': … } }` or a CSP `frameAncestors` — both throw, because `frame` (app-wide, or `routeRules[glob].frame` for some paths) writes the two headers together
- Putting functions in `zero({ … })` (`middleware`, `isr.cacheKey`, `isr.responseFilter`, `isr.store`, `isr.tagsForRequest`, `isr.revalidateRequest`) — vite.config.ts is not part of the server, so they do not run, in `zero dev` or in production. Pass them to `createServer({ config: { middleware, isr } })` in `src/entry-server.ts`. The build stops when the entry does not have them, and warns about middleware the app is no less protected without (`loggerMiddleware()`, `corsMiddleware()`)
- Setting `base` in BOTH `vite.config.base` (or `vite build --base`) AND `zero({ base })` and expecting them to merge — an explicit `zero({ base })` wins; without it Vite's base (CLI flag, inline `build({ base })`, `vite.config.base`) is the ASSET base, and the ROUTE base (router links, `__ZERO_BASE__`, server routing) only when it is a path — a CDN URL or `./` leaves routes at `/`. `./` is rejected for every mode but `spa`, and `zero({ base })` itself must be a root-relative path (a CDN URL or `./` belongs in `vite.config.base`). Set base ONCE, in either place
- Passing `layout` to `createApp` / `startClient` when fs-router already emits `_layout.tsx` as a parent route — double-mounts the layout. Drop the explicit option; `_layout.tsx` is the canonical layout registration
- Mixing `mode: 'ssg'` with a runtime adapter that has no SSG branch (e.g. expecting `nodeAdapter` to write platform routing config under SSG) — node/bun/deno/static adapters write only `_headers` for SSG; use vercel/cloudflare/netlify if you need platform routing emission
- Configuring `ssg.paths` AND per-route `getStaticPaths` together for the same dynamic route — both produce the same path list and the SSG plugin renders each path TWICE (the second pass overwrites). Pick one: `ssg.paths` for top-down explicit lists, `getStaticPaths` for per-route enumerators
- Forgetting that `mode: 'ssg'` returns `Plugin[]` (not a single Plugin) — any downstream test code that does `plugins: [zeroPlugin().name]` instead of `plugins: zeroPlugin()` breaks
- Setting `ssg.concurrency` higher than the data layer's connection ceiling — loaders running concurrently overwhelm the upstream (db pool, external API rate limit). Default `4` is safe; raise after profiling, lower to `1` for serial-required loaders

**See also:** `I18nRoutingConfig` · `GetStaticPaths` · `Adapter` · `createISRHandler`

---

### `I18nRoutingConfig` `type`

```ts
interface I18nRoutingConfig { locales: string[]; defaultLocale: string; strategy?: 'prefix' | 'prefix-except-default' }
```

Configuration shape for `zero({ i18n })`. `locales` is the supported BCP-47 list (validated against path-traversal — `..`, `/`, backslash, `.`, leading-dot, NUL chars rejected). `defaultLocale` is the canonical / SEO-primary locale. `strategy` selects URL shape — `'prefix-except-default'` (default) keeps `/about` unprefixed for the default locale + emits `/de/about` etc. for non-defaults (best for SEO-on-default-locale apps); `'prefix'` prefixes every locale including default (`/en/about`, `/de/about`) for apps with no primary locale.

**Example**

```tsx
// Prefix-except-default (canonical SEO shape — default unprefixed)
zero({ i18n: { locales: ['en','de','cs'], defaultLocale: 'en' } })
// Emits: /about, /de/about, /cs/about
// Default locale's index.html: dist/about/index.html (NOT dist/en/about/...)

// Prefix (every locale prefixed)
zero({ i18n: { locales: ['en','de','cs'], defaultLocale: 'en', strategy: 'prefix' } })
// Emits: /en/about, /de/about, /cs/about
// NO unprefixed /about exists
```

**Common mistakes**

- Configuring locale strings with `.`, `..`, `/`, backslash, or NUL — rejected by `validateLocale` (PR L2 guard). Common BCP-47 shapes pass: `en`, `de-AT`, `en-US`, `zh-Hans`, `pt-BR`
- Expecting `<Link to='/posts/1'>` rendered inside `/de/posts` to emit `/de/posts/1` automatically — Links emit LITERAL hrefs; cross-locale navigation falls through to the default-locale route. Write the locale into the link: `buildLocalePath('/posts/1', locale, defaultLocale, strategy)`
- Looking for a separate plugin for request-time detection — `zero({ i18n })` alone negotiates the locale at the site root (cookie over `Accept-Language`, `detectLocale` / `cookieName` here), in `zero dev` AND the production server (the `i18nRouting()` plugin was removed in 0.60)
- Hand-writing `<html lang>` / `dir` or a `provideLocale(() => …)` bridge — with `zero({ i18n })` zero provides the routed locale at the app root (`routeLocale`, the one locale source format, time, calendar and a bound i18n read) and writes `<html lang dir>` from the URL
- Expecting a static deploy (SSG, `static` adapter) to redirect `/` by `Accept-Language` — there is no server to negotiate; `/` serves the default locale to everyone and no host redirect rules are emitted (none can express cookie-over-header)
- Using `prefix-except-default` and then duplicating the root `_layout.tsx` per locale — `expandRoutesForLocales` deliberately SKIPS root-layout duplication under this strategy because the unprefixed root layout already wraps locale-prefixed children via hierarchical match. Under `prefix` strategy the skip does NOT apply (no unprefixed default to inherit from)
- Single-locale `locales: ['en']` + `prefix-except-default` — short-circuits to a no-op (no other locales to prefix). Use `prefix` strategy if you want `/en/about` for SEO consistency with future multi-locale expansion
- Hand-writing per-locale routes (`src/routes/de/about.tsx`) instead of letting `expandRoutesForLocales` duplicate from a single source file — the framework's duplication wires hierarchical layouts + loader-data hydration + hreflang sitemap clustering correctly; hand-written variants miss the cross-cuts

**See also:** `zero` · `expandRoutesForLocales` · `useLocale / switchLocale / routeLocale`

---

### `expandRoutesForLocales` `function`

```ts
function expandRoutesForLocales(routes: FileRoute[], config: I18nRoutingConfig): FileRoute[] // server-only
```

Fans a flat route list into per-locale variants based on `I18nRoutingConfig`. Each non-default locale gets a full subtree duplicate — layouts, error boundaries, loading components, 404 pages, dynamic params (`[id]` → `:id`), catch-all routes (`[...slug]` → `:slug*`) all compose naturally with the locale prefix. Source `filePath` is preserved so the duplicated routes share the same component module; only `urlPath` / `dirPath` / `depth` change. `getStaticPaths` inherits across duplicates so dynamic-route × locale cross-products work automatically (3 IDs × 3 locales = 9 SSG outputs). Root-layout skip under `prefix-except-default` prevents double-mount.

**Example**

```tsx
import { expandRoutesForLocales } from '@pyreon/zero/i18n-routing'
import { parseFileRoutes, scanRouteFiles } from '@pyreon/zero/server'

const files = await scanRouteFiles('./src/routes')
const baseRoutes = parseFileRoutes(files)
const fileRoutes = expandRoutesForLocales(baseRoutes, {
  locales: ['en', 'de', 'cs'],
  defaultLocale: 'en',
  strategy: 'prefix-except-default',
})
// fileRoutes now contains: original routes + /de/* + /cs/* subtrees
```

**Common mistakes**

- Calling this from CLIENT code — server-only export from `@pyreon/zero/server`. Importing from `@pyreon/zero` (the client entry) gives a clear server-only error stub
- Expecting hand-written `src/routes/de/about.tsx` to compose with duplicated `/de/about` from `/about` — the helper does NOT detect collisions today; a user-defined route at `/de/profile` + locale `de` produces two records at the same urlPath (router matches first)
- Modifying the returned `FileRoute[]` and expecting `getStaticPaths` inheritance to update — the duplicates carry frozen `exports` references at duplication time; later mutations don't propagate to the SSG enumerator
- Setting `strategy: 'prefix'` and expecting `/about` (unprefixed) to ALSO render — under `prefix` every locale is prefixed; the default-locale unprefixed URL does NOT exist as a dist file. Use `prefix-except-default` if you need both
- Passing user-controlled strings as locales without validation — the helper validates against path-traversal (`..`, `/`, backslash, `.`, NUL) but does NOT validate BCP-47 shape; an invalid locale silently produces oddly-shaped URLs

**See also:** `I18nRoutingConfig` · `zero` · `parseFileRoutes`

---

### `hydrate` `constant`

```ts
export const hydrate: 'islands' | 'app' // route or _layout file export
```

Per-route (cascading from `_layout`, leaf wins, like `renderMode`) choice of how the browser takes over the page. `'app'` (the default) hydrates the whole tree under the router. `'islands'` keeps the page as static HTML plus its `island()`s: the server (SSG, SSR string and streaming, ISR, dev) marks the page with `<meta name="pyreon-hydrate" content="islands">`, leaves out the loader-data script (the loader still runs, its output is in the HTML) and the route's modulepreloads; `startClient` / `startClientLazy` then hydrate the islands from the `islands` registry and start nothing else (no router, no app tree). A client-side navigation from an app page TO an islands-only route becomes a full page load; on an islands-only page every link, `<Link>` included, is a plain link. `@pyreon/head` does not run in the browser there (head tags are server-rendered). Must be a string literal, and never on a page rendered `'spa'` (both are `[Pyreon]` errors at route-scan time). `zero({ routeRules: { '/docs/**': { hydrate: 'islands' } } })` declares it centrally, with the same validation and the precedence `renderMode` has (page export &gt; nearest `_layout` export &gt; the most specific rule &gt; `'app'`); the rule is applied to the route records at generation, so server, SSG, dev and the navigation guard read one value. In dev, an edit to a module the server rendered an islands-only page with reloads that page (there is no client module to hot-swap).

**Example**

```tsx
// src/routes/(marketing)/_layout.tsx — every page under it is static + islands
export const hydrate = 'islands'
export function layout() { return <SiteShell><RouterView /></SiteShell> }

// src/routes/(marketing)/pricing.tsx — the loader runs at build; its output is in the HTML
export async function loader() { return { plans: await readPlans() } }
const Calculator = island(() => import('../../islands/Calculator'), { name: 'Calculator', hydrate: 'visible' })
export default function Pricing() { /* static markup + <Calculator /> */ }

// src/entry-client.ts — the app is loaded only on pages that start it
/// <reference types="@pyreon/zero/islands-registry" />
import { startClientLazy } from '@pyreon/zero/client-lazy'
import * as islands from 'virtual:pyreon/islands-registry'
startClientLazy({ routes: () => import('virtual:zero/routes'), islands, islandRoot: () => import('./IslandRoot') })
```

**Common mistakes**

- A handler or signal OUTSIDE an island on an islands-only page — that markup never runs in the browser, so the handler silently does nothing. Anything interactive must be an `island()`
- Keeping `startClient({ routes })` with a static `import { routes } from 'virtual:zero/routes'` — islands-only pages still work, but the entry's static graph (the routes module, the layouts, the router) downloads on them. Use `startClientLazy` for the byte win
- Forgetting `islands` in the client entry — an islands-only page then hydrates nothing and logs a `[Pyreon]` error naming the fix
- An island that reads context (a theme) with no provider above it — on an islands-only page the island is its own root. Pass `islandRoot` (render only the providers and the children), or wrap inside the island
- `export const hydrate = 'islands'` on an `spa` page (route, layout, `routeRules` or app mode) — an SPA page has no server HTML to keep; route-scan error
- Expecting `useLoaderData()` inside an island on an islands-only page — there is no loader-data blob and no router; pass what the island needs as props

**See also:** `startClientLazy` · `zero`

---

### `startClientLazy` `function`

```ts
startClientLazy(options: { routes: () => Promise<{ routes: RouteRecord[] }>; layout?: ComponentFn; islands?: IslandsRegistry; islandRoot?: IslandRootLoader; trailingSlash?: 'strip' | 'add' | 'ignore'; onError?: (err: unknown, route: ResolvedRoute) => undefined | false }): () => void // from @pyreon/zero/client-lazy
```

The client entry for an app with islands-only routes (`export const hydrate = 'islands'`). On a page the server marked islands-only it hydrates the islands with the `islands` registry (wrapped in `islandRoot` when given; loaded with the first island) and starts nothing else; a marked page with no islands loads nothing at all. On any other page it loads the routes and the app with dynamic imports, then hydrates or mounts exactly as `startClient` does. Its own subpath so the router never enters the entry chunk. `startClient` takes the same `islands` / `islandRoot` options and honours islands-only pages too, but its static `routes` import keeps the app in the entry. SSG, SSR (string and streaming) and ISR pages all preload the app chunks on app pages and the islands runtime on islands-only pages with an island, so neither waits for the entry to discover them (the SSR post-step reads them from the client manifest and bakes them into the server bundle as `__ZERO_CLIENT_PRELOAD__`; an ISR cache entry keeps the set its page kind was rendered with). When EVERY page is islands-only, the production client build carries no app: the client routes module is empty and the app path compiles out (`__ZERO_APP_PAGES__`). With any islands-only page, `@pyreon/server/client` and the islands runtime are grouped into one `islands-runtime` chunk (what the entry itself needs stays in the entry); `island()` and the island prop encoder are an `island` chunk of their own, loaded only with an island that renders another `island()` in the browser, so hydration ships the decoder alone.

**Example**

```tsx
// src/entry-client.ts
/// <reference types="@pyreon/zero/islands-registry" />
import { startClientLazy } from '@pyreon/zero/client-lazy'
import * as islands from 'virtual:pyreon/islands-registry'

startClientLazy({
  routes: () => import('virtual:zero/routes'),
  islands,
  islandRoot: () => import('./IslandRoot'), // providers for standalone islands
})
```

**Common mistakes**

- Importing it from `@pyreon/zero/client` — it is not exported there on purpose: that module's static imports (the router, the app) would join the entry chunk
- Passing `routes` as the array instead of a loader — the point is that the routes module loads only on pages that start the app
- An `islandRoot` that renders an element around its children — the island no longer matches its server HTML. Render only providers

**See also:** `hydrate` · `zero` · `startClient`

---

### `startClient` `function`

```ts
startClient(options: { routes: RouteRecord[]; layout?: ComponentFn; islands?: IslandsRegistry; islandRoot?: IslandRootLoader; trailingSlash?: 'strip' | 'add' | 'ignore'; onError?: (err: unknown, route: ResolvedRoute) => undefined | false }): () => void // from @pyreon/zero/client
```

The client entry of a zero app: builds the router and app (`createApp`), hydrates the server's loader data and markup (or mounts on an SPA cold start, replaying the URL on screen to run its loaders), and honours islands-only pages. Markup that came without its loader data stays on screen until the browser has loaded the data, and hydrates then. `trailingSlash` is forwarded to the client router. `onError` is forwarded to `createRouter({ onError })` and hears of a loader that throws, route code that did not load, and a Back/Forward step that threw; without it zero logs each one as `[Pyreon] Navigation to "<path>" failed:` through `console.error`, in development and production alike. A deep link whose route code fails to load shows the route's `errorComponent` (else a default alert) and is reported once; a stale chunk after a deploy reloads the page once. `createApp` takes the same `onError`.

**Example**

```tsx
// src/entry-client.ts
import { startClient } from '@pyreon/zero/client'
import { routes } from 'virtual:zero/routes'

startClient({
  routes,
  onError: (err, route) => errorTracker.capture(err, { path: route.path }),
})
```

**Common mistakes**

- Passing `layout` when fs-router already emits `_layout.tsx` as a parent route — the layout mounts twice (`createApp` ignores it with a dev warning)
- Expecting `onError` to be silent by default — zero's default logs every navigation failure; pass your own to route them to a tracker instead

**See also:** `startClientLazy` · `zero`

---

### `GetStaticPaths` `type`

```ts
type GetStaticPaths<TParams> = () => Array<{ params: TParams }> | Promise<Array<{ params: TParams }>>
```

Per-route export type for dynamic-route enumeration at SSG build time. Route files at `src/routes/posts/[id].tsx` export `getStaticPaths` returning the concrete param values; the SSG plugin expands the URL pattern (`/posts/:id` × `[1, 2, 3]` → `/posts/1`, `/posts/2`, `/posts/3`). Sync or async return; errors during enumeration land in `PrerenderResult.errors` without aborting other routes. Catch-all routes (`[...slug].tsx`) work via `{ params: { slug: "a/b" } }` → `/blog/a/b`.

**Example**

```tsx
import type { GetStaticPaths } from '@pyreon/zero/server'

// src/routes/posts/[id].tsx
export const getStaticPaths: GetStaticPaths<{ id: string }> = () =>
  POSTS.map((p) => ({ params: { id: String(p.id) } }))

// Async loader-driven enumeration
export const getStaticPaths: GetStaticPaths<{ slug: string }> = async () => {
  const posts = await db.query('SELECT slug FROM posts WHERE published = true')
  return posts.map((p) => ({ params: { slug: p.slug } }))
}
```

**Common mistakes**

- Returning param values as numbers instead of strings (`{ id: 1 }` instead of `{ id: '1' }`) — URL segments are always strings; the type enforces this but a runtime cast (`as any`) silently produces wrong paths
- Forgetting to handle the no-i18n vs i18n cardinality — with `zero({ i18n })` the cross-product is `paths × locales`; a 100-path enumerator with 3 locales produces 300 dist files. Pair with `ssg.concurrency` to avoid serial-render blowup
- Throwing in `getStaticPaths` and expecting the build to stop there — the other routes are still rendered, every error is printed, and a build without a server then ends with a non-zero exit code. `ssg.onPathError` is not called for it: catch the error inside `getStaticPaths` to build the pages you can list
- Mixing `getStaticPaths` and `ssg.paths` for the same dynamic route — both produce paths and the SSG plugin renders each twice
- Reading external state in `getStaticPaths` without await — the function is async-aware; missing await produces "[object Promise]" segments in the URL

**See also:** `zero` · `I18nRoutingConfig`

---

### `Adapter` `type`

```ts
interface Adapter { name: string; build(options: AdapterBuildOptions): Promise<void>; capabilities?: AdapterCapabilities; filesOnly?: boolean; revalidate?(path: string): Promise<AdapterRevalidateResult> }
```

Deployment adapter contract. `build()` is auto-invoked by SSG's `closeBundle` AFTER the path render loop and writes platform-specific routing config: Vercel emits `.vercel/output/config.json`; Cloudflare emits `_routes.json` with zero-function `exclude: ['/*']`; Netlify emits `netlify.toml` with `publish = '.'` + asset cache headers. `revalidate(path)` asks the host to serve a page fresh and answers `{ accepted }`: Vercel POSTs to the app's own `revalidateHandler`, Cloudflare purges the edge cache, Netlify triggers a Build Hook. Every adapter writes the security headers of static files for its host (`_headers`, or the Vercel output). Static / node / bun / deno have nothing to ask (`accepted: false`). `capabilities` declares what the target can deploy beyond one Node function: per-route `export const runtime = 'edge'` (vercel `ssr-edge.func`, netlify edge function, cloudflare natively), whole-app edge (`vercelAdapter({ runtime: 'edge' })`, `netlifyAdapter({ edge: true })`, `denoAdapter()`), and API-route `export const schedule` crons (vercel `crons`, netlify scheduled functions, `Deno.cron`, node/bun `{ scheduler: true }`). `selfContained: true` bundles the server's npm packages, for a host that gets only the build output (vercel). `conditions: ['…']` names the export conditions of the server's runtime, so an npm package in the bundle gives its build for that runtime. A declaration the adapter cannot honour FAILS the build naming the file; the edge bundle is asserted free of `node:*` imports.

**Example**

```tsx
import { vercelAdapter, cloudflareAdapter, netlifyAdapter, staticAdapter, denoAdapter } from '@pyreon/zero/server'

// Vercel — emits .vercel/output/config.json v3 STATIC variant
plugins: [pyreon(), zero({ mode: 'ssg', adapter: vercelAdapter() })]

// Cloudflare — emits _routes.json (zero-function deploy)
plugins: [pyreon(), zero({ mode: 'ssg', adapter: cloudflareAdapter() })]

// Netlify — emits netlify.toml with publish="." + cache headers
plugins: [pyreon(), zero({ mode: 'ssg', adapter: netlifyAdapter() })]

// ISR revalidation webhook handler (Vercel-side)
await vercelAdapter().revalidate?.('/posts/123')
// → { accepted: true } when the host took the request. It does not say that the page is new

// Edge + cron: route files declare, the adapter maps per platform
// src/routes/geo.tsx       → export const runtime = 'edge'
// src/routes/api/cleanup.ts → export const schedule = '0 3 * * *'
plugins: [pyreon(), zero({ mode: 'ssr', adapter: vercelAdapter() })] // ssr-edge.func + config.json crons
plugins: [pyreon(), zero({ mode: 'ssr', adapter: denoAdapter() })]   // Deno.serve runner, Deno.cron
```

**Common mistakes**

- Calling `adapter.revalidate(path)` without the platform's env vars set (e.g. `VERCEL_DEPLOYMENT_URL` + `PYREON_REVALIDATE_SECRET`) — returns `{ accepted: false }` and warns once, in production too. The webhook is a no-op without credentials
- Expecting `nodeAdapter` / `bunAdapter` to emit platform routing config under SSG — they write only `_headers` (no platform routing to configure). Use vercel/cloudflare/netlify if you need a routing config emitted
- Setting `mode: 'ssg'` + `adapter: vercelAdapter()` and ALSO writing `.vercel/output/config.json` manually — the adapter overwrites it. Pick one source of truth
- Calling adapter methods from CLIENT code — server-only. Import from `@pyreon/zero/server`
- Declaring `export const runtime = 'edge'` (or `schedule`) while deploying with an adapter that cannot run it — the build fails with the file named; switch adapter or opt in (`nodeAdapter({ scheduler: true })`)
- Writing `runtime` / `schedule` as a computed value — the build reads them without executing the file, so only a plain string literal is accepted
- Forgetting that Netlify's revalidate triggers a FULL-SITE rebuild (Build Hook semantics) — Netlify doesn't expose per-page ISR. The `path` arg flows into `trigger_title` for audit logs but doesn't scope the rebuild

**See also:** `zero` · `createServer` · `vercelAdapter`

---

### `createServer` `function`

```ts
function createServer(options: CreateServerOptions): ZeroServer
```

The app's request handler, `(req: Request) => Promise<Response>`, for `src/entry-server.ts`. zero generates an entry that calls it; write your own to pass what is code: `middleware`, `onError`, `actions`, `serverIslands`, and the functions of `config.isr`. `config` wins over `zero({ … })` key by key. **A server has one page cache**, for `mode: 'isr'` and for every page with `export const renderMode = 'isr'`, set with `config.isr` (`ISRConfig`: `revalidate`, default 60 s, `maxEntries`, `cacheKey`, `store`, `tagsForRequest`, `sharedCache`, …). How long a page is fresh: never kept behind a route guard, else the `revalidate` the page or the nearest layout exports, else `config.isr.revalidate`. Its purges are methods of the server: `server.revalidateNow(page)` drops one page (`{ dropped: boolean }`): give its address as a visitor opens it, with `base` and query, or a key of your `cacheKey` function, which drops every page under it, `server.revalidateTag(tag)` every page `tagsForRequest` gave the tag (`{ dropped: number }`), `server.revalidateAll()` everything. A purge covers renders in progress and this process only. A server that keeps no page has the methods too, and they find nothing. The app's and the routes' middleware runs in front of the cache, once per request, a HIT included. To put a function of your own around the whole server, use `wrapServer` from `@pyreon/server`.

**Example**

```tsx
// src/entry-server.ts
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
import { createServer } from '@pyreon/zero/server'

export const server = createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    isr: {
      revalidate: 60,
      tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/posts/') ? ['posts'] : []),
    },
  },
})
export default server

// src/routes/api/posts-changed.ts: a webhook of the CMS
import { server } from '../../entry-server'
export const POST = async ({ request }: { request: Request }) => {
  const secret = process.env.CMS_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response(null, { status: 401 })
  return Response.json(await server.revalidateTag('posts'))
}
```

**Common mistakes**

- Wrapping it in `createISRHandler` — a second cache whose purges do not reach the pages the server keeps. The build stops and the server does not start: pass the options as `config.isr`, and turn the cache on with `mode: 'isr'` or a page's `renderMode`
- Exporting `(req) => server(req)` — `zero dev` cannot see the middleware behind it and warns. Use `wrapServer(server, fn)` from `@pyreon/server`
- Purging `/about` in an app with `base: '/app/'` — an address has the base: `revalidateNow('/app/about')`
- Purging `/orders` and expecting `/orders?page=2` to go too — it is a page of its own. Use `revalidateTag` for a group of pages
- Purging one instance of several — each keeps its own pages unless they share a `store`, and one that shares it can still finish a render it started earlier: notify every instance

**See also:** `zero` · `createISRHandler` · `ISRStore`

---

### `createISRHandler` `function`

```ts
function createISRHandler(handler: (req: Request) => Promise<Response>, config: ISRConfig): ISRHandler
```

The page cache of `createServer` for a handler that is NOT `createServer`'s: a `createHandler` of `@pyreon/server`, or a function of your own (a widget, a feed). Stale-while-revalidate: the first request renders, later ones get the stored page, and a page older than `revalidate` is served while a new one renders in the background. The key of a page is its path and query; on a route with a `search`, the path and what the `search` reads, so unknown parameters, defaults and other spellings share one page; or what `cacheKey` returns. A page is rendered from exactly what its key says. Pages of addresses with a query take at most a fifth of `maxEntries` (counted per process), and a query over 512 characters is not stored. A function around a handler gets a request whose URL has the query of the stored page. The result is a callable `(req) => Promise<Response>` with the purges of its cache: `revalidateNow(page)`, `revalidateTag(tag)`, `revalidateAll()`. Around `createServer`, or another `createISRHandler`, it throws at start: a server has one page cache, set with `createServer({ config: { isr } })`. Around `createHandler` it runs the handler's middleware IN FRONT of the cache: once per request (a HIT too), a request whose `ctx.locals` carry visitor data is never served the shared entry, and a HIT carries only its own request's middleware headers. A render that read the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, `ctx.locals`) is never stored under any key, and neither is the answer to a request with Cookie/Authorization under the default key. `config.store` swaps the backing (`createMemoryStore` default; `createFsStore(dir)` survives restarts on a single box; Redis/KV for several instances).

**Example**

```tsx
import { createHandler } from '@pyreon/server'
import { createISRHandler } from '@pyreon/zero/server'

export const pages = createISRHandler(createHandler({ App, routes }), {
  revalidate: 60,
  tagsForRequest: (req) => {
    const p = new URL(req.url).pathname
    return p.startsWith('/posts/') ? ['posts', `post:${p.split('/')[2]}`] : []
  },
})
Bun.serve({ fetch: pages })

// When a post changed:
await pages.revalidateNow('/posts/42') // { dropped: true | false }
await pages.revalidateTag('posts') // { dropped: 3 }
```

**Common mistakes**

- Putting it around `createServer` — an error at build and at start. The server keeps pages itself: `createServer({ config: { isr } })`
- Putting it around a function that calls such a server — zero sees it at the first page, logs an error once, and every purge rejects with what to write
- Setting `Cache-Control: no-cache` / `private` / `no-store` on every page from middleware — the cache refuses such a response, so every request is `x-isr-cache: BYPASS`
- Calling `.revalidateAll()` or `.revalidateTag()` against a store that lacks `clear()` or `setTags`/`keysByTag` — it throws and names the missing method; both shipped stores have them
- Compressing inside a function that `createISRHandler` goes around — the page goes to its visitor and is not stored (an error in the log says so). Pass the `createHandler` itself: its middleware runs in front of the cache
- Going around the built server from a file outside `src/` — the build does not see the cache, so the client renders a page that was stored for another query again instead of hydrating it. Correct, but slower
- Giving `revalidateNow` the address of a page when `cacheKey` is a function — it takes a key that function returns, and answers with a `problem` when the page of the address is stored under one
- Expecting `revalidateNow(page)` to drop a page from a store without `delete` — it returns `{ dropped: false, problem }`
- Running several instances with the in-memory store — each keeps its own pages; use a shared `config.store`
- A throwing `tagsForRequest` never breaks caching — the entry is cached UNTAGGED (dev-mode warns)

**See also:** `createServer` · `ISRStore` · `createMemoryStore`

---

### `revalidateHandler` `function`

```ts
function revalidateHandler(options: { onRevalidate: (path: string, page: { prerendered: boolean }) => RevalidateOutcome | Promise<RevalidateOutcome>; secretEnvVar?: string }): (ctx: ApiContext) => Promise<Response>
```

API route for a webhook that says "this page has changed". Export it as `POST` from `src/routes/api/_pyreon-revalidate.ts`. It checks the secret (`Authorization: Bearer` only, compared in constant time, from `PYREON_REVALIDATE_SECRET` or `secretEnvVar`) and the `?path=`, calls `onRevalidate`, and answers `{ accepted: true }` only when the next visitor gets a fresh page or the host took the request. A path passes when its page exports `revalidate` and not `0`, by the same function the page cache asks; a catch-all or a redirect needs the export in its own file; everything else answers one 404 (the development log says why). `onRevalidate` is required and returns what happened: the result of `server.revalidateNow(path)` or `server.revalidateTag(tag)`, a `Response`, or `true` / `false`. A page the store could not drop answers 502 `{ accepted: false }`, and the server log says why. A prerendered page is a file: a purge result for it answers 409 `{ accepted: false }`, so start a deployment for it (`page.prerendered`). An error in `onRevalidate` answers 500 without its text.

**Example**

```tsx
// src/routes/api/_pyreon-revalidate.ts
import { revalidateHandler } from '@pyreon/zero/server'
import { server } from '../../entry-server'

export const POST = revalidateHandler({
  onRevalidate: (path) => server.revalidateNow(path),
})
```

**Common mistakes**

- Expecting a call for `/posts/1` to drop `/posts/1?page=2` as well: an address with a query is a page of its own. Tag the pages with their path (`isr.tagsForRequest`) and return `server.revalidateTag(path)`
- Exporting `revalidate = 60` on a prerendered page: a file has no time, and the build says so. Use `renderMode = 'isr'`, or `revalidate = false` and a new deployment
- Sending the secret as `?secret=`: refused with 400, because URLs end up in logs

**See also:** `createServer` · `Adapter`

---

### `sessionMiddleware` `function`

```ts
function sessionMiddleware(options: SessionOptions): Middleware  // + getSession(ctx | request | { request }), useSession(), requireUser(options)
```

Signed cookie sessions from `@pyreon/zero/session` (also re-exported by `@pyreon/zero/server`). The whole session lives in one HMAC-SHA256-signed cookie via Web Crypto, so it runs on Node, Bun, Deno and Cloudflare workerd. `secret` takes a string or an array (index 0 signs, all verify — key rotation). Defaults: HttpOnly, SameSite=Lax, Path=/, Secure except on http://localhost, 7-day maxAge enforced as a SIGNED expiry too, 4096-byte limit (throws). Tampered/expired cookies read as an empty session. Every answer whose handling read or wrote the session gets `Cache-Control: private, no-store` + `Vary: Cookie` (a page, its data, an API route, a middleware that answers itself, a redirect, an error) unless it sets its own `Cache-Control` or a CDN header, and createISRHandler never stores it, whatever its cacheKey. `getSession({ request })` finds the session for every request a loader gets: a page load, a client navigation's data request (`/_pyreon/data`, whose answer also carries the session's Set-Cookie) and a form action's re-render. `requireUser({ redirectTo? })` is route middleware answering 302 (with `?next=` the page path) or 401. Under a `base` write `redirectTo` without it (`/login` leads to `/app/login`; a full address is taken as written), while `next=` holds the whole path, and a `redirect(next)` in an action or a server loader leads there. On a client navigation the same gate answers the request the router makes before it shows the page (for every route with `middleware`, with or without a server loader), which `createServer` turns into a client redirect to the same target (`next=` is the PAGE path: middleware sees the page URL on a data request, never `/_pyreon/data`) or, for the 401, a document load of the page.

**Example**

```tsx
import { getSession, requireUser, sessionMiddleware } from '@pyreon/zero/session'

// src/entry-server.ts
createServer({ routes, middleware: [sessionMiddleware({ secret: process.env.SESSION_SECRET! })] })

// src/routes/members/_layout.tsx
export const middleware = requireUser({ redirectTo: '/login' })

// src/routes/members/index.server.ts
export const serverLoader = ({ request }) => ({ userId: getSession({ request }).get('userId') ?? null })
```

**Common mistakes**

- Calling `getSession` without registering `sessionMiddleware` first — throws a [Pyreon] error naming the fix
- Forgetting `await` on `set`/`update`/`unset`/`destroy` — writes re-sign asynchronously and the Set-Cookie lands only when the promise resolves
- Redirecting to `next` after the sign-in without a check — a visitor can write any address there. `const to = classifyRedirectTarget(next)` from `@pyreon/router`, then `redirect(to.kind === 'internal' ? to.url : '/')`
- Storing large objects in the session — the signed cookie is capped at 4096 bytes; store an id and keep the data server-side
- Rendering session values in a component — `useSession()` is `null` on the client (HttpOnly cookie), so hydration disagrees; pass the data through a server loader
- Touching the session inside a late Suspense boundary under `mode: 'stream'` — headers already left with the shell, so the response is not marked private and no cookie is set
- Overriding `Cache-Control` to `public` after reading the session — the private marking is what keeps per-user HTML out of shared caches

**See also:** `createISRHandler` · `createPreviewHandler`

---

### `createPreviewHandler` `function`

```ts
function createPreviewHandler(options: { secret; token; path?; maxAge? }): Middleware  // + previewMiddleware({ secret }), isPreview(loaderCtx | request | middlewareCtx | { request })
```

Preview / draft mode from the client-safe `@pyreon/zero/preview`. `GET /api/preview?token=…&redirect=/path` (constant-time token check, same-origin redirect only; under a `base` the target gets it in front, and `path` names the whole path of the endpoint, `/app/api/preview`) sets a signed HttpOnly preview cookie; `/api/preview/exit` clears it. `previewMiddleware` verifies the cookie, marks the response private, and makes `isPreview()` true. createISRHandler bypasses its cache for any request carrying the preview cookie — no HIT, never stored. `@pyreon/zero-content` `getCollection(name, ctx)` includes `draft: true` entries for a verified preview request. Pass a loader its own context (`isPreview(ctx)`, `getCollection('blog', ctx)`): preview is then checked WITHOUT reading `ctx.request`, so the page stays ISR-cached for public visitors (safe because ISR never caches a request that carries the preview cookie). SSG static files are unaffected (no server code runs for them).

**Example**

```tsx
import { createPreviewHandler, isPreview, previewMiddleware } from '@pyreon/zero/preview'

const secret = process.env.PREVIEW_SECRET!
createServer({ routes, middleware: [createPreviewHandler({ secret, token: process.env.PREVIEW_TOKEN! }), previewMiddleware({ secret })] })

export const loader = (ctx) => getCollection('blog', ctx) // the context itself: the page stays cached
```

**Common mistakes**

- Registering `createPreviewHandler` without `previewMiddleware` — the cookie is set but nothing verifies it, so `isPreview()` stays false
- Expecting preview to affect SSG pages — a prerendered file is served by the host without running server code
- Reusing the signing secret as the URL token — keep them separate so the token (visible in CMS config) can rotate independently
- Destructuring the request for the preview check (`({ request }) => getCollection('blog', { request })`) — it works, but reading `request` makes the page per-visitor, so ISR stops caching it for every visitor. Pass the context itself: `(ctx) => getCollection('blog', ctx)`

**See also:** `sessionMiddleware` · `createISRHandler`

---

### `reportWebVitals` `function`

```ts
function reportWebVitals(handler: (m: WebVitalMetric) => void, options?: { router?: RouterLike | false }): () => void  // + sendToBeacon(url), webVitalsEndpoint(path, onMetric)
```

Core Web Vitals from `@pyreon/zero/web-vitals` (standalone ~1.5 KB gz, import-budget-locked): LCP, CLS, INP, FCP, TTFB via PerformanceObserver, following the web-vitals library (activation-relative timings, session-window CLS, p98 INP with durationThreshold 40, LCP finalized on first input or hide). Deviation: on a client route change (active router's afterEach) CLS and INP are reported and reset per route with `navigationType: 'soft-navigation'`; LCP/FCP/TTFB are hard-load only. `sendToBeacon(url)` posts via navigator.sendBeacon; `webVitalsEndpoint(path, fn)` is the validating server middleware. No-op on the server.

**Example**

```tsx
import { reportWebVitals, sendToBeacon } from '@pyreon/zero/web-vitals'

reportWebVitals(sendToBeacon('/api/vitals'))
```

**Common mistakes**

- Calling it before `startClient` — the default router is resolved at call time; call after, or pass `{ router }`
- Expecting LCP per client route — browsers expose no stable soft-navigation LCP; only CLS/INP are per route
- Expecting a metric immediately — LCP/CLS/INP report on first input / page hide / route change, like web-vitals

**See also:** `zero`

---

### `ISRStore` `type`

```ts
interface ISRStore<E = ISRCacheEntry> { get(key): E | Promise<E | undefined> | undefined; set(key, entry): void | Promise<void>; delete?(key): void | Promise<void>; clear?(): void | Promise<void>; setTags?(key, tags: readonly string[]): void | Promise<void>; keysByTag?(tag): string[] | Promise<string[]> }
```

The pluggable ISR cache backing. All methods may return sync OR async — the handler awaits every call (a same-tick microtask for the in-memory default; real network promises for Redis / Vercel KV / Cloudflare KV adapters). `delete`/`clear` are optional (stores without them degrade `revalidateNow`/`revalidateAll` honestly); `setTags`/`keysByTag` are the tag-invalidation surface consumed by `revalidateTag`. When a custom store is supplied, `config.maxEntries` is ignored — the store owns its eviction/TTL policy.

**Example**

```tsx
import type { ISRStore } from '@pyreon/zero/server'

const redisStore: ISRStore = {
  get: (key) => redis.get(key).then((s) => (s ? JSON.parse(s) : undefined)),
  set: (key, entry) => redis.set(key, JSON.stringify(entry), { EX: 3600 }),
  delete: (key) => redis.del(key),
}
createServer({ routes, config: { isr: { store: redisStore } } })
```

**See also:** `createServer` · `createMemoryStore` · `createFsStore`

---

### `createMemoryStore` `function`

```ts
function createMemoryStore<E = ISRCacheEntry>(opts?: { maxEntries?: number }): ISRStore<E>
```

The default in-memory ISR store: insertion-order LRU capped at `maxEntries` (default 1000), with `get` bumping recency so hot paths survive eviction. Implements the full optional surface (`delete`/`clear`/`setTags`/`keysByTag` — the tag index drops a key the moment it is deleted, evicted or cleared). Per-process — fine for single-instance deploys; multi-instance wants a shared external store.

**Example**

```tsx
createServer({ routes, config: { isr: { store: createMemoryStore({ maxEntries: 5000 }) } } })
```

**See also:** `createServer` · `ISRStore` · `createFsStore`

---

### `createFsStore` `function`

```ts
function createFsStore<E = ISRCacheEntry>(dir: string, opts?: { maxEntries?: number }): ISRStore<E>
```

Filesystem-backed ISR store for self-hosted node/bun: cache entries (and their tags) persist as JSON files under `dir`, so a server restart does NOT cold-start the cache (no thundering herd on the origin). Bounded like `createMemoryStore`: at most `maxEntries` entries (default 1000) on disk, least recently written or read evicted first (its file AND its tags); the cap holds across restarts because a new store counts what is already in `dir` and trims it. One file per entry (fs-safe encoded; a long key or one with upper-case letters gets a SHA-256 name, so a long query string cannot ENAMETOOLONG-drop and `/About` never shares a file with `/about` on a case-insensitive file system) plus a small per-entry tags sidecar, so a tagged miss writes O(1) bytes. Writes go through tmp+rename (a crash never leaves a torn entry; leftover temp files are removed at start), run in call order per key, and an older `_tags.json` index is migrated. EVERY fs error degrades to cache-miss behavior — never a request-path throw. Per-BOX — multi-instance deploys still want Redis/KV.

**Example**

```tsx
import { createFsStore } from '@pyreon/zero/server'

createServer({
  routes,
  config: {
    isr: {
      store: createFsStore('./.isr-cache', { maxEntries: 5000 }),
      tagsForRequest: (req) => (new URL(req.url).pathname.startsWith('/posts/') ? ['posts'] : []),
    },
  },
})
```

**Common mistakes**

- Using it across multiple instances — each box has its own directory; tag invalidation on one box does not reach the others
- Pointing `dir` at a tmpfs that clears on reboot — defeats the restart-survival purpose
- Leaving a page without a `search` that ignores its query string: every distinct query string is its own entry (up to a fifth of `maxEntries`). Give the route an `export const search`, or an app that ignores queries `cacheKey: "path-only"`
- Sharing one `dir` between processes and expecting one cap — the index and `maxEntries` are per process (each adopts entries it reads), and a tag recorded by another process is only seen after a restart

**See also:** `createServer` · `ISRStore` · `createMemoryStore`

---

### `vercelAdapter` `function`

```ts
function vercelAdapter(): Adapter
```

Vercel deployment adapter. Writes `.vercel/output` (Build Output API v3) at the project root: the client files in `static/`, the server in `functions/` (none for SSG) and `config.json` with the routes and headers. `static/` and `functions/` hold what the last build wrote and nothing else; the rest of `.vercel/output` stays. ISR `revalidate(path)` POSTs to `<VERCEL_DEPLOYMENT_URL>/api/_pyreon-revalidate?path=…` with `Authorization: Bearer <token>`; the app answers it with `revalidateHandler`.

**Example**

```tsx
plugins: [pyreon(), zero({ mode: 'ssg', adapter: vercelAdapter() })]
```

**See also:** `Adapter` · `zero`

---

### `cloudflareAdapter` `function`

```ts
function cloudflareAdapter(): Adapter
```

Cloudflare Pages adapter. SSG branch emits `_routes.json` with `{ version: 1, include: [], exclude: ['/*'] }` — i.e. "every URL is static, never invoke a Pages Function" (zero-function deploy). Without this file Pages defaults to running the worker on every request, wasting paid-plan compute. ISR `revalidate(path)` POSTs to Cloudflare's zone purge_cache API.

**Example**

```tsx
plugins: [pyreon(), zero({ mode: 'ssg', adapter: cloudflareAdapter() })]
```

**See also:** `Adapter` · `zero`

---

### `netlifyAdapter` `function`

```ts
function netlifyAdapter(): Adapter
```

Netlify adapter. SSG branch emits `netlify.toml` with `publish = "."` + `Cache-Control` headers for `/assets/*`. `dist/_redirects` covers loader-thrown redirects (Netlify reads the file natively). ISR `revalidate(path)` POSTs to a Build Hook URL with `trigger_title=revalidate:<path>` for audit-log traceability (Netlify queues a full-site partial rebuild — no per-page ISR API).

**Example**

```tsx
plugins: [pyreon(), zero({ mode: 'ssg', adapter: netlifyAdapter() })]
```

**See also:** `Adapter` · `zero`

---

### `seoPlugin` `function`

```ts
function seoPlugin(config: SeoPluginConfig): Plugin // server-only
```

SEO plugin — emits `sitemap.xml`, `robots.txt`, JSON-LD, and hreflang cross-references. `sitemap.useSsgPaths: true` auto-detects from SSG output manifest (paths from `getStaticPaths` × locale variants flow in automatically). `sitemap.hreflang: true` takes the languages from `zero({ i18n })` → clusters per-locale URLs into ONE `<url>` with `<xhtml:link rel='alternate' hreflang>` siblings + `x-default` entry. `sitemap.trailingSlash: 'always' | 'never' | 'preserve'` (default `'preserve'`) controls non-root `<loc>` slashes — set `'always'` for hosts that 301 `/path` → `/path/` (GitHub Pages, directory-style Netlify/Cloudflare Pages) so the sitemap doesn't emit redirect-triggering URLs. The app's `base` is added to `origin`, unless `origin` ends with it already. Falls back to fs-router walk, in every language of `zero({ i18n })`, when SSG manifest is absent. `sitemap.exclude: ['/admin']` leaves the page out in every language.

**Example**

```tsx
seoPlugin({
  sitemap: {
    origin: 'https://example.com',
    useSsgPaths: true,      // the pages that the build wrote
    hreflang: true,         // each page names its other languages
  },
  robots: { sitemap: 'https://example.com/sitemap.xml' },
})
```

**Common mistakes**

- Setting `useSsgPaths: true` in non-SSG mode — silently falls back to fs-router walk (no SSG manifest to read). Same effect as omitting the flag
- Setting `hreflang: true` without `zero({ i18n })` — emits a plain single-URL sitemap (no clustering). Configure i18n on zero() to activate hreflang
- Passing `hreflang: I18nRoutingConfig` (explicit form) for the languages that `zero({ i18n })` has already — explicit wins, but typically `true` is the right shape. Use explicit only if you want a different locale set in the sitemap than in routing

**See also:** `aiPlugin` · `zero`

---

### `aiPlugin` `function`

```ts
function aiPlugin(config?: AiPluginConfig): Plugin // server-only
```

AI integration plugin — generates `llms.txt`, `llms-full.txt`, and JSON-LD inference metadata at build time. Designed for sites that want to be AI-readable (search engines, model trainers, agentic crawlers). The generated files are themselves Pyreon's on-publish artifacts; the plugin runs `inferJsonLd` per route to extract structured data from `meta` exports. `llms.txt` follows the llmstxt.org shape for every app (H1, `>` summary, dynamic routes and API endpoints as plain lists before the `##` link lists) and always ends with an `## Optional` link to `llms-full.txt`, so it passes Lighthouse's Agentic Browsing `llms-txt` audit (an H1 and at least one Markdown link) even for an app with no static page.

**Example**

```tsx
plugins: [pyreon(), zero(), seoPlugin({ ... }), aiPlugin()]
```

**See also:** `seoPlugin` · `zero`

---

### `OgImage` `type`

```ts
type OgImage<TData = unknown, TParams = Record<string, string>> = (ctx: { path: string; params: TParams; data: TData | undefined }) => VNodeChild // route file `export const og`
```

Per-route Open Graph image from JSX. A page route exports `og` — a component rendering the card as SVG JSX from its params + loader data. SSG paths rasterize at BUILD time to a content-hashed PNG under `assets/og/` and get `og:image` (+ width/height, `twitter:card`) injected; SSR/ISR routes are served at request time from `/_zero/og/<path>.png` (CDN `s-maxage` + `stale-while-revalidate`) with an absolute `og:image` injected into the page (origin from `routeOg.siteUrl`, else the request; injected outside the ISR cache). Referenced only from the server graph — never the client bundle. Rasterizer: the optional peer `sharp`. Size + absolute origin via `zero({ routeOg: { width, height, siteUrl } })`.

**Example**

```tsx
import type { OgImage } from '@pyreon/zero/server'

export const og: OgImage<{ title: string }> = ({ data }) => (
  <svg width="1200" height="630">
    <rect width="1200" height="630" fill="#0b1020" />
    <text x="80" y="330" font-size="72" fill="#fff">{data?.title}</text>
  </svg>
)
```

**Common mistakes**

- Rendering HTML (`<div>`) instead of an `<svg>` root — sharp rasterizes SVG via librsvg, which does not lay out HTML or `<foreignObject>`; the build fails with a `[Pyreon]` error naming the fix
- Omitting `routeOg.siteUrl` for SSG — most crawlers (Facebook, LinkedIn, Slack) need an ABSOLUTE og&#58;image URL; without it the build-time tag is root-relative
- Expecting `vite dev` to serve `/_zero/og/…` — the image is produced by the build / production server; preview with a build
- Setting og&#58;image via `useHead` AND exporting `og` — the explicit tag wins and nothing is injected
- Installing `sharp` as a dev dependency for an SSR or ISR route: the running server draws its image, and an install for production leaves dev dependencies out. Install it as a normal dependency

**See also:** `zero` · `seoPlugin`

---

### `registerServiceWorker` `function`

```ts
function registerServiceWorker(options?: { url?: string; scope?: string; onUpdate?: (activate: () => void) => void }): Promise<ServiceWorkerRegistration | null>
```

Registers the worker generated by `zero({ pwa })` (`<base>sw.js`, `updateViaCache: 'none'`). The worker precaches exactly the emitted hashed assets (+ prerendered pages under `mode: 'ssg'`), serves navigations network-first and hashed assets cache-first. Runtime navigation caching requires explicit `Cache-Control: public` HTML without private/no-store/no-cache directives, state-dependent Vary, or CSP nonces; activation removes the legacy runtime cache. SPA output also precaches the app shell and answers every failed navigation with it; `pwa.offlineFallback` (SSG) names a prerendered page used as the shell for routes never prerendered or visited. New versions WAIT by default; `onUpdate(activate)` fires when one is installed so the app can ask, and `activate()` switches + reloads. Resolves `null` during SSR, outside production builds, and without service-worker support.

**Example**

```tsx
import { registerServiceWorker } from '@pyreon/zero'

registerServiceWorker({
  onUpdate: (activate) => {
    if (confirm('A new version is available. Reload?')) activate()
  },
})
```

**Common mistakes**

- Expecting it to register in `vite dev` — it no-ops outside production builds on purpose (a caching worker fights HMR)
- Setting `pwa.skipWaiting: true` without understanding it swaps the asset cache under running tabs — prefer `onUpdate` + `activate()`
- Serving `sw.js` with a long or immutable Cache-Control from a custom host — the worker script is the update channel; zero's adapters serve it must-revalidate

**See also:** `zero`

---

### `useServiceWorkerUpdate` `hook`

```ts
function useServiceWorkerUpdate(): { updateReady: () => boolean; apply: () => void }
```

Reactive "a new version is waiting" state over `registerServiceWorker()`: `updateReady()` flips once a new worker finished installing (only when `pwa.skipWaiting` is off); `apply()` activates it and reloads into the new version. Always `false` on the server and in development. Needs `registerServiceWorker()` called once in the client entry; works with or without its `onUpdate` option. Exported from `@pyreon/zero` and `@pyreon/zero/client`.

**Example**

```tsx
import { useServiceWorkerUpdate } from '@pyreon/zero/client'

const update = useServiceWorkerUpdate()
<Show when={() => update.updateReady()}>
  <button onClick={() => update.apply()}>New version available. Reload</button>
</Show>
```

**Common mistakes**

- Using it without calling `registerServiceWorker()` — nothing ever sets `updateReady`
- Reading `update.updateReady` without calling it in JSX — it is an accessor; use `() => update.updateReady()`
- Expecting other open tabs to reload on `apply()` — only the calling tab reloads; the others keep running the old page until closed or reloaded

**See also:** `registerServiceWorker` · `useInstallPrompt`

---

### `useInstallPrompt` `hook`

```ts
function useInstallPrompt(): { canInstall: () => boolean; prompt: () => Promise<'accepted' | 'dismissed' | 'unavailable'>; isInstalled: () => boolean }
```

Install-prompt state for an installable PWA (Chromium: Chrome, Edge, Samsung Internet). ONE shared, refcounted set of `beforeinstallprompt` / `appinstalled` / `display-mode: standalone` listeners regardless of how many callers; the event is held (and the browser's own infobar suppressed) until the app calls `prompt()` from its own button. `prompt()` resolves `'unavailable'` when the browser offered nothing (iOS Safari and Firefox never do), and the event is single-use. `isInstalled()` is true in standalone display mode, iOS `navigator.standalone`, or after `appinstalled`. Inert on the server. Call it early (root layout): the browser fires `beforeinstallprompt` once per page load and an event fired while no caller is mounted is missed. Lives in `@pyreon/zero` (not `@pyreon/hooks`) because it is the install half of the same PWA client surface as `registerServiceWorker`.

**Example**

```tsx
import { useInstallPrompt } from '@pyreon/zero/client'

const install = useInstallPrompt()
<Show when={() => install.canInstall() && !install.isInstalled()}>
  <button onClick={() => install.prompt()}>Install app</button>
</Show>
```

**Common mistakes**

- Mounting it only on a settings page — `beforeinstallprompt` fires early, once per page load; call it in the root layout
- Expecting `canInstall()` on iOS Safari — it never fires there; document "Share, Add to Home Screen" instead
- Calling `prompt()` outside a user gesture — the browser rejects it; call it from a click handler

**See also:** `registerServiceWorker` · `useServiceWorkerUpdate`

---

### `unregisterServiceWorkers` `function`

```ts
function unregisterServiceWorkers(cacheName?: string): Promise<number>
```

Unregisters every service worker of the origin and deletes this app's caches (names starting with `cacheName`, default `'pyreon'`); resolves the number of workers removed. The escape hatch for the stale-worker trap: a production build previewed on the same origin (`localhost:PORT`) as a later dev server leaves the old worker serving cached modules over HMR. Dev never registers a worker but cannot remove one it did not install.

**Example**

```tsx
import { unregisterServiceWorkers } from '@pyreon/zero/client'

if (import.meta.env.DEV) void unregisterServiceWorkers()
```

**Common mistakes**

- Calling it in production code paths — it removes the offline cache; use it from a dev entry or a "reset app" action

**See also:** `registerServiceWorker`

---

### `useLocale / switchLocale / routeLocale` `function`

```ts
useLocale(): string · switchLocale(tag: string): Promise<void> · routeLocale: Signal<string>
```

The routed locale. `useLocale()` returns the current locale STRING — with `zero({ i18n })` configured it reads the locale prefix of the CURRENT URL (the router's current route), so dev and production SSR, SSG and the hydrating client agree and concurrent server requests never cross locales; without it, the `localeSignal` fallback (per request on the server). Reactive on the client. `switchLocale(tag)` takes one of the configured locales (case-insensitive; for any other tag its promise rejects with a `[Pyreon]` error, it never throws from the call, so a form or URL value can never reach the cookie or the navigation), navigates to the same page under the new locale (no full reload) and, once there, stores it in the locale cookie (`cookieName`, default `'locale'`, `SameSite=Lax`, `Secure` on https; the root negotiation reads it before `Accept-Language`); a navigation that is refused or fails resolves and changes nothing, and when a newer one replaces it, the page that arrives decides (one in the new locale stores the choice); it reads the registered config, so no config is passed. On the server it does nothing (dev warning): the URL is the locale there. `routeLocale` is the routed locale as a `Signal<string>`: reading it is `useLocale()`, writing it (`set`/`update`) is `switchLocale`. With `zero({ i18n })` zero provides it at the app root as the app's locale source and writes `<html lang dir>` from it (a server entry that skips zero's `createApp` must do that itself: see the docs), so `@pyreon/format`, `@pyreon/time`, `@pyreon/calendar` and an i18n instance bound with `createI18n({ locale: routeLocale })` follow the URL. A module-level bound instance is safe on the server: every read while a page renders is that request's URL. In a route LOADER none of this answers for the page: use `extractLocaleFromPath(ctx.path)`. zero provides no time zone.

**Example**

```tsx
// src/lib/i18n.ts
export const i18n = createI18n({ locale: routeLocale, messages: { en, de }, fallbackLocale: 'en' })

// a switcher
const locale = useLocale() // "en", "de", …
<select onChange={(e) => switchLocale(e.currentTarget.value)}>
  <option value="en">English</option>
  <option value="de">Deutsch</option>
</select>
```

**Common mistakes**

- Calling `setLocale(tag, config)` from `@pyreon/zero` — renamed to `switchLocale(tag)` in 0.60 (it collided with `@pyreon/ambient`'s `setLocale(tag)` and made you pass the config again); `pyreon upgrade` rewrites it (codemod `zero-switch-locale`)
- Copying the routed locale into an i18n instance with an effect (`effect(() => i18n.locale.set(useLocale()))`) — bind it: `createI18n({ locale: routeLocale, … })`
- Expecting `useLocale()` to be reactive to a raw `document.cookie` edit — it reads the URL (or a signal without i18n config), not the cookie; go through `switchLocale()`
- Reading `useLocale()`, `routeLocale` or a bound `t()` in a route `loader` — a loader runs before its page and outside every component, so they answer for the page being left (browser) or the default locale (server). Take the locale from the path: `const { locale } = extractLocaleFromPath(ctx.path); await i18n.loadNamespace('shop', locale)`
- Expecting zero to provide a time zone with the locale — it does not; without `provideTimeZone` (`@pyreon/ambient`) the server and the browser format a date in different zones
- Calling `switchLocale` on the SERVER to change the locale of a page — the request URL decides it; redirect to the prefixed URL (`buildLocalePath`) instead
- Calling `useLocale()` expecting the richer `LocaleContext` shape (`{ locale, locales, defaultLocale, localePath }`) — it returns a bare STRING; build the richer shape yourself from `useLocale()` + your own `I18nRoutingConfig`, or via `createLocaleContext` server-side

**See also:** `I18nRoutingConfig` · `buildLocalePath` · `extractLocaleFromPath`

---

### `buildLocalePath / extractLocaleFromPath` `function`

```ts
buildLocalePath(path: string, locale: string, defaultLocale: string, strategy: 'prefix' | 'prefix-except-default') => string · extractLocaleFromPath(path: string, locales?: string[], defaultLocale?: string) => { locale: string; pathWithoutLocale: string }
```

The pure URL-shape helpers behind `expandRoutesForLocales`/`switchLocale`/`useLocale` — exported standalone for building custom locale-switcher UI or middleware. `buildLocalePath` produces the localized URL for a path under a given strategy (mirrors `I18nRoutingConfig.strategy`: `'prefix-except-default'` leaves the default locale's path unprefixed, `'prefix'` prefixes every locale). `extractLocaleFromPath` is the inverse — the configured locale a path names (`defaultLocale` when its first segment is not one) plus the path without that segment. With only a path it uses the `zero({ i18n })` config: this is how a route loader gets its locale, `extractLocaleFromPath(ctx.path).locale`. Pass both `locales` and `defaultLocale` where no config is registered.

**Example**

```tsx
buildLocalePath('/about', 'de', 'en', 'prefix-except-default')  // '/de/about'
buildLocalePath('/about', 'en', 'en', 'prefix-except-default')  // '/about' (default, unprefixed)
extractLocaleFromPath('/de/about', ['en', 'de', 'cs'], 'en')
// -> { locale: 'de', pathWithoutLocale: '/about' }

// a route loader: the zero({ i18n }) config
export const loader = async ({ path }: LoaderContext) => {
  const { locale } = extractLocaleFromPath(path)
  await i18n.loadNamespace('shop', locale)

  return null
}
```

**Common mistakes**

- Passing a `strategy` that disagrees with the one `zero({ i18n })`/`expandRoutesForLocales` was configured with — the produced URL then does not match an actual duplicated route
- Assuming `extractLocaleFromPath` validates the locale against BCP-47 shape — it only checks membership in the supplied `locales` list; an unrecognized first segment falls back to `defaultLocale` silently (by design — a non-locale path segment like `/about` should not be misread as a locale)

**See also:** `useLocale / switchLocale / routeLocale` · `expandRoutesForLocales` · `I18nRoutingConfig`

---

### `createLocaleContext` `function`

```ts
(locale: string, path: string, config: I18nRoutingConfig) => LocaleContext
```

Builds a richer `LocaleContext` object (`{ locale, locales, defaultLocale, localePath(path, locale?) }`) for a locale and path. Nothing in the framework creates one per request: the app-facing locale API is `useLocale()`/`switchLocale()`/`routeLocale` (read from the URL). Reach for `createLocaleContext` directly only if you are writing custom server middleware that wants the `localePath()` convenience alongside the raw locale.

**Example**

```tsx
import { createLocaleContext } from '@pyreon/zero/server'

const ctx = createLocaleContext('de', '/de/about', { locales: ['en', 'de'], defaultLocale: 'en' })
ctx.localePath('/contact', 'en')  // '/contact' (default locale, unprefixed)
```

**Common mistakes**

- Expecting a built-in hook to expose this per-request object to components — none exists yet; use `useLocale()` for the string, and build `localePath`-style helpers yourself from `buildLocalePath` if needed

**See also:** `useLocale / switchLocale / routeLocale` · `buildLocalePath / extractLocaleFromPath`

---

### `https` `function`

```ts
function https(options?: HttpsOptions): Plugin // server-only; dev + preview
```

Serves the dev server over TLS. NOT for localhost — `http://localhost` is already a secure context, so the gated browser APIs work there without it. It exists for REAL DEVICES: a phone reaches the dev server at `http://192.168.1.24:3000`, which is NOT a secure context, so the EIGHT secure-context-gated hooks (`useGeolocation`, `useDeviceMotion`, `useAudioRecorder`, `useBluetooth`, `useClipboard`, `useNotifications`, `useShare`, `useWakeLock`) and service workers are all unavailable — silently, because the browser just doesn't define the API. `lan: true` certifies this machine's network address AND binds the server to it. Certificates come from three tiers in order: `{ cert, key }` if given; a local `mkcert` CA if one is installed (warning-free); otherwise a self-signed certificate generated with zero dependencies, which works immediately behind a one-time browser interstitial. Pyreon never installs a certificate authority itself — a local CA key can mint a certificate for ANY domain, so trusting one is the user's decision, not a plugin's.

**Example**

```tsx
import { https } from '@pyreon/zero/server'

plugins: [
  zero(),
  https({ lan: true }),                 // test sensor hooks on a real phone
  // https({ hosts: ['app.localhost'] }),  // custom domain, no hosts-file entry needed
  // https({ cert: './dev.pem', key: './dev-key.pem' }),  // bring your own
]
```

**Common mistakes**

- Reaching for it to fix localhost — `http://localhost` is ALREADY a secure context. If an API is missing there, the browser genuinely does not implement it and TLS will not help
- Using `hosts: ['app.test']` and expecting it to resolve. Only `*.localhost` resolves to loopback natively; anything else needs an `/etc/hosts` line, which the plugin PRINTS and deliberately never writes
- Expecting a warning-free certificate out of the box. Without `mkcert -install`, the certificate is self-signed and the browser shows a one-time interstitial — that is the honest default, because the alternative is installing a root CA on your machine
- Certifying a LAN address without `lan: true` (e.g. via `hosts`) — the certificate then covers an address the server never binds to, so nothing can reach it. `lan: true` does both halves
- Forgetting that `lan: true` EXPOSES the dev server to everyone on the network (same as Vite `--host`) — including source and any client-exposed env values. That is the point of the option, but be deliberate about it on a network you do not control
- Expecting HTTP/2. Vite dev has not served h2 since v3; this gives TLS over HTTP/1.1

**See also:** `zero` · `HttpsOptions` · `lanAddresses`

---

### `validateEnv` `function`

```ts
function validateEnv<T>(schema: T, env?: ProcessEnv): ValidatedEnv<T> // server-only
```

Env-variable validation with type coercion. Schema accepts primitives (`String`, `Number`, `Boolean`) for default coercion + `schema()` for custom parsers. `publicEnv()` returns a client-safe subset (no secrets). Catches missing-required-env errors at startup instead of mid-request runtime crashes. On your machine `process.env` has the app's `.env` files too (`zero dev`, `zero build`, `zero preview`; a variable of the shell wins); a deployed server has what its host sets.

**Example**

```tsx
import { validateEnv, publicEnv, schema } from '@pyreon/zero/env'

const env = validateEnv({
  PORT: 3000,
  DEBUG: false,
  API_KEY: String,        // required string
  API_URL: schema((v) => new URL(v)),
})
// env.PORT → number; env.API_KEY → string; env.API_URL → URL

const pub = publicEnv()  // client-safe ZERO_PUBLIC_* subset (secrets excluded by prefix)
```

**See also:** `zero`

---

### `cspMiddleware` `function`

```ts
function cspMiddleware(config: { directives: CspDirectives }): Middleware // server-only
```

CSP (Content Security Policy) middleware — emits `Content-Security-Policy` header per request with configurable directives. Pair with `useNonce()` for inline scripts (nonce is generated per-request and embedded in CSP `script-src 'nonce-XXX'`). Server-only; SPA mode without a request handler can't emit per-request nonces. Without it every answer already carries the nonce-free baseline of `zero({ security })`, which this policy replaces on pages.

**Example**

```tsx
// src/entry-server.ts
import { cspMiddleware } from '@pyreon/zero/csp'

export default createServer({
  routes,
  middleware: [cspMiddleware({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'nonce'"], // replaced with this request's nonce
    },
  })],
})
```

**Common mistakes**

- Naming a directive as in the header (`'script-src'`): the keys are camelCase (`scriptSrc`), and an unknown one throws when the middleware is created

**See also:** `useRequestLocals`

---

### `useRequestLocals` `hook`

```ts
function useRequestLocals(): Readonly<RequestLocals>
```

Bridge middleware-attached request locals into the component tree: the ONE channel from middleware to the page (middleware, API routes and actions run in their own request scope, so a store or query client they fill never reaches the page). Middleware sets `ctx.locals.user = currentUser` (leave it UNSET for anonymous visitors); components call `useRequestLocals()` to read a frozen snapshot during SSR (also inside server-island fragments and server loaders). A key set to a value makes the response per-visitor: `Cache-Control: private`, no shared-cache header, never stored or served by ISR. IMPORT IT FROM `@pyreon/server` — zero does not re-export it from any entry. Type keys by augmenting `RequestLocals`. Returns an empty record outside a request context.

**Example**

```tsx
// middleware
async function authMiddleware(ctx) {
  const user = await verifyToken(ctx.req.headers.get('authorization'))
  if (user) ctx.locals.user = user // unset for anonymous visitors: their pages stay cacheable
}

// component
import { useRequestLocals } from '@pyreon/server/client'
const user = useRequestLocals().user as User | null
```

**Common mistakes**

- Importing from `@pyreon/zero` or `@pyreon/zero/server` — it is in `@pyreon/server`, and for components in `@pyreon/server/client`
- Calling with a type argument — the API is non-generic; augment `RequestLocals` instead
- Setting the key for anonymous visitors too — their pages then lose ISR and CDN caching; leave it unset

**See also:** `cspMiddleware`

---

### `defineAction` `function`

```ts
function defineAction<T>(handler: (ctx: ActionContext) => T | Promise<T>, options?: { secrets?: readonly string[] }): Action<T>
function defineAction<S extends StandardSchemaV1, T>(input: S, handler: (input: InferOutput<S>, ctx: ActionContext) => T | Promise<T>, options?: { secrets?: readonly string[] }): Action<T | ActionFailure<ActionInputError>, InferInput<S>>
```

Define a server action (import from `@pyreon/zero/actions`). Export it from a route as `action` and submit it with `<Form action={action}>` — it then works as a plain HTML form post WITHOUT JavaScript (the server runs it, then answers 303 for a `redirect()` or re-renders the page with the result) and is enhanced to `fetch` when JavaScript runs. The result is also a callable that POSTs JSON to `/_zero/actions/<id>` (on the server it runs the handler directly); in both places it resolves with the handler's value or a `fail()` it returned (an `ActionFailure` with status and data intact, the schema's 422 included: check `isActionFailure(result)`), rejects on a thrown error or an answer the action did not produce (a middleware refusal, a network failure), and a thrown `redirect()` propagates on the server; in the browser an in-app one starts the router navigation and rejects with the redirect error (`isRedirectError`), an `http(s)` one loads the page, and a non-navigable target (`javascript:`, `//host`) is refused. A sign-in gate in front of the action (same origin or another, such as Auth0) loads its sign-in page, with `next=` naming the page the visitor was on. The direct call posts to `<base>/_zero/actions/<id>` and refuses File/Blob/FormData arguments (use `<Form>`). zero's Vite plugin derives a stable id and strips the handler (and imports only it used) from the client bundle. Same-origin check + 1 MiB body limit (`createServer({ actions: { corsOrigins, bodyLimit } })`); runs after app and route middleware. **Typed input:** `defineAction(schema, handler)` validates the input with any Standard Schema (zod, valibot, arktype, `@pyreon/validate`) before the handler runs; the handler receives the parsed OUTPUT, and an invalid input never reaches it — the action returns `fail(422, { error: 'Invalid input', issues })`, where `issues` are `@pyreon/validation` `FieldIssue`s (dotted `path`, `message`, the schema's `code` / `key`, and only the `params` the schema declared itself — `min`, `max`, `length`, `expected`, … — never the submitted value or anything computed from it; a custom check's params only when marked `publicParams: true`; everything in an issue is visible to the client): `setIssues(form, issues)` (`@pyreon/form/issues`) puts them on `@pyreon/form` fields (for a form post: `effect(() => { const r = sub.result(); if (r && "issues" in r) setIssues(form, r.issues) })` in the component, with and without JavaScript), and an `ActionFailure` is a failed answer with field issues (`fieldIssuesOf(result)` returns its `data.issues`, on the server and for the browser's direct-call result), so a form created with `issues: fieldIssues()` whose `onSubmit` returns the direct call routes them itself. (`fields` was removed in 0.60.) The input is the JSON body, or the form fields as an object (a repeated name becomes an array; values stay strings / `File`s — use coercing schemas). **Refreshing queries:** `ctx.invalidate(['posts'], ['stats', id])` names the `@pyreon/query` keys the action made stale, one array per key (prefix match); every caller in the browser refetches those on screen and marks the rest stale, before a redirect is followed or loaders re-run, however the action ends. The keys travel to the browser, so nothing private in them; JSON values only, and a key JSON would change is skipped and logged on the server.

**Example**

```tsx
import { redirect } from '@pyreon/router'
import { defineAction, fail, Form } from '@pyreon/zero/actions'

export const action = defineAction(async ({ formData }) => {
  const title = String(formData?.get('title') ?? '')
  if (!title) return fail(422, { error: 'Title is required' })
  throw redirect('/posts')
})

export default function NewPost() {
  return (
    <Form action={action}>
      <input name="title" />
      <button>Create</button>
    </Form>
  )
}
```

**Common mistakes**

- `ctx.invalidate('posts')` or `ctx.invalidate({ queryKey: ['posts'] })` — it takes one ARRAY per key: `ctx.invalidate(['posts'])`; anything else is skipped and logged, so nothing is fetched again
- Leaving a secret nobody can guess out of `secrets` (an IBAN, a social security number, a security answer in a text field) — after a failed no-JS post it is written back into the page. An `<input type="password">` and a name that reads like a secret (`password`, `pin`, `token`, `cardNumber`, `heslo`) never come back without a declaration. `defineAction(handler, { secrets: ["iban"] })` drops the value before the page renders and from `fail()` data, under whatever key (a name covers everything nested under it, in every row of a list: `members.iban` covers `members[0][iban]`)
- Writing the typed value into a schema message for a secret field — a message that contains the secret, or four or more characters of it in a row, is sent as `Invalid value`, but that is only a safety net; a fixed sentence (`At least 12 characters`) reaches the visitor
- Exporting a plain `async function action()` from a route — it is not a defineAction() result, so it is refused with a 500 AND its body would ship to the client; wrap it: `export const action = defineAction(async (ctx) => …)`
- Returning an error object with status 200 for a validation failure — return `fail(422, data)` so the response carries the status and `useSubmission().result()` gets the data
- Throwing an Error for a user-facing message — its message is replaced by "Internal server error" in production; use `fail()`
- Catching a direct call to read its validation errors — a returned `fail()` (the schema's 422 too) RESOLVES the call; read `isActionFailure(result) ? result.data.issues : …` (or let `@pyreon/form` route a returned failure). Only a thrown error or a refusal rejects
- Returning or throwing a `Response` from an action handler — it is an error on every path (500); answer with data, `fail(status, data)` or `redirect()`, and use an API route for a hand-built Response
- With `defineAction(schema, handler)`, a non-coercing number/boolean schema on a FORM post — form values arrive as strings; use `z.coerce.number()` / `s.coerce.number()` (JSON calls keep their types)
- Using `redirect()` with a 307 expecting a re-POST — page form posts always answer 303 so the browser follows with a GET
- Posting a FORM to an action from a client that is not a browser (a script, a webhook) without an `Origin` header — it answers 403, because nothing shows where the post came from. Send `Origin` with the app's own origin, or JSON; `createServer({ actions: { allowMissingOrigin: true } })` turns the check off for every action

**See also:** `useSubmission` · `Form`

---

### `Form` `component`

```ts
function Form<T, TInput = unknown>(props: { action: Action<T, TInput>; revalidate?: boolean | readonly string[]; resetOnSuccess?: boolean; onSuccess?: (data: ActionData<T>) => void; children?: VNodeChild; [attr: string]: unknown }): VNodeChild
```

A `<form method="post">` bound to a server action (`@pyreon/zero/actions`). Renders `action="?<page query>&_action=<id>"` — a query-only URL, so the POST targets the current page with base path, locale prefix and query intact, identically on server and client. With JavaScript it intercepts submit, sends the same request via `fetch`, updates `useSubmission(action)`, then on success re-runs the current route's loaders (`revalidate`, default `true`; `false` opts out; an array of loaderKey values invalidates only those) and resets its fields (`resetOnSuccess`). A `redirect()` navigates client-side.

**Example**

```tsx
<Form action={action} revalidate={false} class="new-post">
  <input name="title" required />
  <button type="submit">Create</button>
</Form>
```

**Common mistakes**

- Forgetting `enctype="multipart/form-data"` for file inputs — attributes pass through to the &lt;form&gt;

**See also:** `defineAction` · `useSubmission`

---

### `useSubmission` `hook`

```ts
function useSubmission<T, TInput = unknown>(action: Action<T, TInput>): Submission<T>
```

Reactive state of an action's submissions (`@pyreon/zero/actions`): `pending()`, `input()` (the FormData in flight — render it optimistically), `result()` (return value or `fail()` data), `status()`, `error()`, plus `submit(data, { revalidate })`, `reset()` and `echo(name)` — the value posted for `name` in a FAILED no-JS submission, while the page re-renders (posted values stay on the server for that request; only the names read reach the page; files are never kept, 64 KiB cap). Pass the submission to `formEcho(form, sub)` from `@pyreon/form/echo` and bind every field through the binder it returns (a password stays empty); a secret, declared in the action's `secrets` or named like one, reads as `undefined`. The browser gets a value only for an input, textarea or select with that name. Every call for the same action shares one state on the client. After a no-JS form post the server-rendered result is hydrated, so the page shows it with and without JavaScript. On the server the state is per request.

**Example**

```tsx
const sub = useSubmission(action)
<button disabled={sub.pending()}>Save</button>
<p>{() => sub.pending() ? `Saving ${sub.input()?.get('title')}` : ''}</p>
<p>{() => sub.result()?.error ?? ''}</p>
```

**Common mistakes**

- Reading `sub.result()` outside a reactive scope and expecting updates — read it in JSX `{() => …}` or an effect
- Calling `submit()` during render — it throws on the server; call it from an event handler
- Showing `sub.echo(name)` as text — it is for form fields: without an input, textarea or select of that name the browser does not get the value and hydrates without it

**See also:** `Form` · `defineAction`

---

### `Link` `component`

```ts
<Link to={path} prefetch="intent" activeClass={cls}>{children}</Link>
```

The router's `<Link>`, re-exported: there is one navigation link, and `@pyreon/zero` adds nothing to it (`useLink` too, for your own link component). An internal root-relative `to` renders with the router base (`/about` → `/blog/about` under `base: '/blog/'`); external URLs, `mailto:`/`tel:` and `#hash` are left to the browser, with `target="_blank" rel="noopener noreferrer"` on external ones. `to` is typo-checked once typed-routes codegen has run. `prefetch` loads the route's code and runs only loaders whose route exports `prefetchLoader = true`. Full reference: `Link` and `useLink` in `@pyreon/router`.

**Example**

```tsx
import { Link } from '@pyreon/zero/link'

<Link to="/about" prefetch="viewport" activeClass="nav-active">About</Link>
<Link to="https://example.com">External</Link>  // auto target="_blank" rel="noopener noreferrer"
<Link to="/report.pdf" external>PDF</Link>       // force external for a same-origin asset
```

**Common mistakes**

- `<Link href={...}>` — the prop is `to` (up to 0.59 zero had its own link with `href`; `pyreon upgrade` rewrites it with the `link-unify` codemod)
- Wrapping an external URL in a plain `<a>` to avoid `router.push` — unnecessary: `<Link to="https://x.com">` detects it as external and does NOT client-navigate. Override with `external` / `target` / `rel` or `createApp({ links })`
- Using `<a href={path} onClick={() => router.push(path)}>` instead of `<Link>` — it skips prefetch, the active classes and the modifier guard (Cmd+click should open a new tab)
- Passing `class` AND `activeClass` — both are MERGED via `cx`; `class` always applies, `activeClass` is added while the link is active
- Expecting the hover to request the page or its data — a prefetch loads code only; opt a safe loader in with `export const prefetchLoader = true`
- Building a link component from an `<a>` and `useRouter()` — call `useLink(props)`, which returns the `href`, classes and handlers `<Link>` itself uses

**See also:** `zero` · `Image` · `Script`

---

### `Icon` `component`

```ts
<Icon as={ImportedSvgComponent} | svg={rawSvgMarkupString} {...hostProps} />
```

Renders a FULL loaded SVG — it does NOT synthesize its own `<svg>` around hand-authored `<path>` children. You load an svg (it already contains the `<svg>` root) and Icon makes it container-sizable + theme-aware. Two source props: `as` — an imported SVG *component* (`import X from './x.svg?component'`), rendered DIRECTLY with no host wrapper (recommended; it's a real `<svg>` so container-fill is reliable); `svg` — the raw `<svg>…</svg>` *markup string* (`import x from './x.svg?raw'`), inlined via a single `<span>` host (a markup string needs a parent to mount — this one host is unavoidable for the string form). Defaults (`fill="currentColor"`, `display:block;width:100%;height:100%`) are overridable — consumer props spread through and win. No fixed size → fills its container; `fill="currentColor"` themes via CSS `color`. Intentionally no `useIcon` hook (an icon has no composable behaviour); two layers: `createIcon` (one component per loaded glyph) + `Icon` (one-off). **`svg` renders RAW and is never sanitized** — the sanitized `innerHTML` prop needs a `DOMParser` and so cannot run during SSR, which an icon must. The contract is that `svg` takes markup YOU control (a build-time `?raw` import); a string from an API, CMS or URL is an XSS hole. Prefer `as` where possible — an imported SVG component is compiled markup and carries none of this.

**Example**

```tsx
import { Icon } from '@pyreon/zero'
import Check from './check.svg?component'
import checkRaw from './check.svg?raw'

// Component form — rendered directly, no wrapper, reliable fill:
<span style="width:2rem"><Icon as={Check} /></span>

// Raw-markup form — inlined inside one <span> host:
<span style="width:2rem"><Icon svg={checkRaw} /></span>
```

**Common mistakes**

- Expecting `<Icon>` to synthesize an `<svg>` from `<path>` children — it does NOT. Pass a loaded svg via `as` (imported `?component`) or `svg` (imported `?raw` string). Children are not the API
- Expecting `<Icon>` to size itself — it has NO intrinsic size; it fills its container. Wrap + size it (`<span style="width:1.5rem">`) or use a sized flex/grid cell
- Hardcoding `fill="#000"` — breaks theming. Leave the `currentColor` default; drive colour with CSS `color` so dark mode + hover work for free. Only the `as` form forwards `fill` to the real svg — the `svg`-string form's markup is opaque, so colour it via `currentColor` inside the asset
- Expecting svg-only props (`viewBox`, `fill`) to apply in the `svg`-string form — they can't reach the opaque inlined markup; only host attrs (`class`, `style`, `aria-*`, events) forward. Use the `as` form when you need to drive svg attributes
- Reaching for a `useIcon` hook — there isn't one, by design. Use `createIcon` or inline `<Icon>`; an icon has no behaviour worth a hook layer
- Preferring `svg` (raw string) for the wrapper-free guarantee — it's the opposite: `svg` ALWAYS adds a `<span>` host (unavoidable for string inlining); `as` is the zero-wrapper form

**See also:** `createIcon` · `IconProps` · `Image`

---

### `createIcon` `function`

```ts
function createIcon(source: string | SvgComponent): (props: Omit<IconProps, 'as' | 'svg'>) => VNodeChild
```

Builds a reusable icon component from a LOADED svg — a raw `<svg>…</svg>` markup string (`?raw`) OR an imported SVG component (`?component`). The result is still just `<Icon>` (string → `svg` prop, component → `as` prop), so it's container-sizable + theme-aware with every prop passed through. A generated icon set is `createIcon`-per-glyph with zero per-icon boilerplate. Mirrors the `createLink`/`createImage` factory layer, minus a hook (icons have no composable behaviour).

**Example**

```tsx
import { createIcon } from '@pyreon/zero'
import StarSvg from './star.svg?component'
import checkRaw from './check.svg?raw'

export const Star = createIcon(StarSvg)     // component → rendered directly
export const Check = createIcon(checkRaw)   // raw string → inlined via <span>

// Sized + themed entirely by the consumer:
<span style="width:48px"><Check class="text-green-600" aria-label="done" /></span>
```

**Common mistakes**

- Calling `createIcon` inside a component body — define icon components at module scope (like `createImage`). Re-creating the component every render defeats identity-based reconciliation
- Passing hand-built `<path>` JSX as `source` — `source` is a full loaded svg: a `?raw` markup string OR a `?component` import. It does NOT take individual shapes; the loaded asset already contains its own `<svg>` root
- Assuming the `?raw` form has no wrapper — the string form ALWAYS adds one `<span>` host (unavoidable for inlining markup). Use the `?component` form for the zero-wrapper, attribute-forwarding path

**See also:** `Icon` · `IconProps` · `createNamedIcon` · `iconsPlugin`

---

### `iconsPlugin` `function`

```ts
iconsPlugin({ dir | sets, out?, mode?: 'inline' | 'image' }): Plugin
```

Vite plugin (from `@pyreon/zero/server`): point it at a folder of `*.svg` files and it writes a strictly-typed generated `icons.gen.tsx` exporting `<Icon name="…" />`. Add an svg → the `name` union widens; remove one → an invalid `name` fails typecheck. The generated file calls `createNamedIcon(REGISTRY)`, so `keyof typeof REGISTRY` IS the type surface (autocomplete + real go-to-definition, zero per-app wiring — same one-touch shape as fs-router / islands auto-registry). Regenerates on add/unlink in dev (idempotent write — never rewrites identical content). **Named multi-set form** (`sets: { ui: { dir }, brand: { dir, mode } }`, mutually exclusive with `dir`): one generated file exports a strictly-typed component PER set with NAMESPACED types so they never clash — `ui` → `<UiIcon name="…" />` + `type UiIconName`, `brand` → `<BrandIcon name="…" />` + `type BrandIconName`; per-set binding prefixes mean two sets sharing a glyph filename don't collide. Two render modes per the colorful-vs-system split (settable per-set): `mode: 'inline'` (default — system icons; each svg inlined as raw `?raw` markup, `currentColor`-themeable, recolor via CSS `color`) and `mode: 'image'` (colorful / brand icons; each svg emitted as a static asset, rendered `<img>`, NO mutation, original colors preserved). Default `out` is `icons.gen.tsx` next to `dir` for the single-set form (`src/icons` → `src/icons.gen.tsx`) or `src/icons.gen.tsx` for the multi-set form — recommend gitignoring it (build artifact). It writes a real file (NOT a virtual module) deliberately: the published `@pyreon/zero` package can't `import` a plugin virtual module — Rolldown resolves static imports before plugin `resolveId` (the same constraint that makes islands need `hydrateIslandsAuto(registry)` with an explicit import). **In inline mode the generated file exports TWO shapes: (1) per-icon PascalCase components (`export const CheckCircle = /*#__PURE__*/ createIcon(...)`) — the PREFERRED surface, tree-shakeable by standard ESM dead-code elimination, so `import { CheckCircle } from './icons.gen'` drops every unused icon AND the runtime registry from the bundle; (2) `<Icon name="…" />` — the runtime `registry[name]` lookup, kept as the escape hatch for DYNAMIC / data-driven names (`<Icon name={cmsKey} />`), which necessarily retains the whole set. Bounded, statically-named sets should import the per-icon bindings; image-mode sets stay registry-only (`createIcon` renders raw `?raw` markup, not an `<img>`).**

**Example**

```tsx
// vite.config.ts — single set:
import { iconsPlugin } from '@pyreon/zero/server'
iconsPlugin({ dir: './src/icons' })
// app (PREFERRED — tree-shakeable, unused icons dropped):
import { CheckCircle } from './icons.gen'
<span style="width:2rem"><CheckCircle /></span>
// dynamic / data-driven name (escape hatch — retains the whole set):
import { Icon } from './icons.gen'; <Icon name={iconKey()} />

// Named multi-set — per-set typed components, no IconName clash:
iconsPlugin({ sets: {
  ui:    { dir: './src/icons/ui' },
  brand: { dir: './src/icons/brand', mode: 'image' },
}})
// app: per-icon bindings are namespaced by set (UiArrowLeft / BrandLogoMark):
import { UiArrowLeft, BrandIcon } from './icons.gen'
```

**Common mistakes**

- Reaching for `<Icon name="close" />` for a bounded, statically-known set — that's the dynamic escape hatch and a `registry[name]` lookup retains EVERY icon. Import the per-icon binding (`import { Close } from './icons.gen'; <Close />`) so unused icons tree-shake out
- Passing BOTH `dir` and `sets` (or neither) — exactly one is required; the plugin throws `[Pyreon] iconsPlugin: provide EXACTLY ONE of dir or sets` at config time
- Using `mode: 'inline'` (default) for multicolor / brand SVGs — inline mode is for monochrome system icons you recolor via `currentColor`. A multicolor logo's hardcoded fills survive but you lose nothing by using `mode: 'image'`, which is the correct choice for no-mutation colorful assets
- Using `mode: 'image'` for icons you need to recolor — `<img>` can't be themed via CSS `color`; the svg is opaque. Recolorable system icons need `mode: 'inline'`
- Editing the generated `icons.gen.tsx` by hand — it's regenerated on every add/unlink. Add/remove `.svg` files in the set folder(s) instead; commit the gitignore entry, not the file
- Expecting a virtual `import 'virtual:zero/icons'` — there isn't one (Rolldown import-ordering constraint). The plugin writes a REAL file you import by path; that's what gives go-to-definition + zero wiring
- Pointing a set `dir` at a folder that doesn't exist yet — `scanIconDir` returns empty and the generated `*IconName` is `never` (every `name` fails typecheck). Create the folder + drop at least one `.svg` first
- Forgetting `vite/client` types — the generated file's `?raw` imports rely on Vite's ambient `*.svg?raw` module declaration; the generated file emits `/// <reference types="vite/client" />` but the consuming tsconfig must still resolve `vite/client`

**See also:** `createNamedIcon` · `Icon` · `IconProps`

---

### `createNamedIcon` `function`

```ts
function createNamedIcon<R extends Record<string, string>>(registry: R, options?: { mode?: 'inline' | 'image' }): (props: { name: keyof R & string } & …) => VNodeChild
```

Runtime half of `iconsPlugin` — builds a strictly-typed `<Icon name="…" />` from a name→source registry. `keyof R` makes `name` a precise string union (the generated file passes a literal registry so the union infers there → autocomplete + go-to-definition). `mode: 'inline'` (default) treats each `source` as raw `<svg>` markup rendered via `Icon` (`currentColor`-themeable system icons); `mode: 'image'` treats each `source` as an asset URL rendered `<img>` with NO mutation (colorful / brand icons). Either way it stays container-filling + props-transparent. **This is the DYNAMIC-name surface — a `registry[name]` lookup necessarily retains the WHOLE icon set in the bundle (it can't tree-shake an unknown runtime key). Use it for data-driven names (`<Icon name={cmsKey} />`); for a bounded, statically-named set prefer the per-icon `createIcon`-backed bindings the generated file also exports (`import { CheckCircle } from './icons.gen'`), which tree-shake.** Not normally hand-called — `iconsPlugin` emits the generated file that calls it; call it directly only for a hand-maintained set.

**Example**

```tsx
// icons.gen.tsx (auto-generated by iconsPlugin):
import { createNamedIcon } from '@pyreon/zero'
export const Icon = createNamedIcon({ 'check-circle': '<svg…>…</svg>' })

// image mode (hand-maintained colorful set):
import logo from './logo.svg' // Vite → URL
export const Brand = createNamedIcon({ logo }, { mode: 'image' })
<Brand name="logo" alt="Company" />
```

**Common mistakes**

- Passing a `Record<string, string>` typed loosely (e.g. `: Record<string, string>`) — that widens `keyof R` to `string` and you lose the typed `name`. Pass the object literal directly (or `as const`) so the keys infer
- Using `mode: 'image'` then expecting `fill` / svg props to apply — the `<img>` is opaque; only host attrs (`class`, `style`, `alt`, events) forward. Use `mode: 'inline'` for svg-attribute control
- Omitting `alt` in `mode: 'image'` — it defaults to `""` (decorative). Pass a real `alt` for meaningful icons; screen readers skip empty-alt images
- Calling `createNamedIcon` inside a component body — define the set once at module scope (the generated file does). Re-creating it per render defeats identity-based reconciliation

**See also:** `iconsPlugin` · `Icon` · `IconProps`

---

### `Image` `component`

```ts
<Image src={descriptor | url} alt={alt} width? height? optimize? priority loading="lazy" crossorigin? placeholder={blurUrl} /> — bi-modal `src`: a `?optimize` ProcessedImage descriptor (Shape A, dims inferred) OR a runtime string URL (Shape B, width+height then REQUIRED)
```

Default optimized image. **Bi-modal `src` (post-0.28)**: pass a `?optimize` descriptor as `src` (Shape A — width / height / srcset / formats / placeholder all carried by the descriptor, you supply only display props) OR a runtime string URL (Shape B — `width` + `height` are REQUIRED at the type level so a remote / signal-driven URL can't silently cause CLS). Optimization = lazy loading via IntersectionObserver, automatic aspect-ratio for CLS prevention, responsive srcset, multi-format `<picture>`, blur-up placeholder, `fetchPriority="high"` for LCP images. The `optimize` prop opts out / back in: `false` bypasses the pipeline and renders a bare `<img>`; `true` forces optimization ON even inside an outer `<NoOptimize>` boundary (caller intent wins); omitted respects the surrounding `<NoOptimize>` if present, else full optimization. Built on `createImage` so consumers layer rocketstyle / custom wrappers via `createImage(MyStyledImage)` without losing the pipeline. `raw: true` is the hard escape hatch — a bare `<img>` with no container, no lazy load, no aspect-ratio enforcement. Every prop follows a value that changes, except `raw` and `optimize`: they choose the elements and are read once, when the image is mounted. An image that was shown stays shown when `priority` turns false or `loading` turns `'lazy'`.

**Example**

```tsx
import { Image } from '@pyreon/zero/image'
import hero from './hero.jpg?optimize'

// Shape A — descriptor as src (dims + srcset + formats inferred)
<Image src={hero} alt="Hero" priority />
// (legacy spread form still works: <Image {...hero} alt="Hero" />)

// Shape B — runtime string URL: width + height REQUIRED
<Image src="/hero.jpg" alt="Hero" width={1200} height={630} />

// Opt out of optimization for one image (bare <img>)
<Image src={logo} alt="Logo" optimize={false} />

// Force optimization back ON inside a <NoOptimize> boundary
<NoOptimize>
  <Image src={hero} alt="Hero" optimize />
</NoOptimize>

// Raw mode — skip ALL wrappers (custom layout)
<Image src="/bg.jpg" alt="" width={400} height={300} raw />
```

**Common mistakes**

- Passing a runtime string URL (Shape B) without `width` + `height` — both are REQUIRED at the type level for that shape (CLS prevention). Only the `?optimize` descriptor form (Shape A) infers them
- Setting `priority` on below-the-fold images — `priority` disables lazy loading AND adds `fetchPriority="high"`. Reserve it for the LCP image only (typically the hero)
- Setting `loading="eager"` AND `priority` — they're redundant; `priority` already implies eager. Pick one (`priority` is the LCP-marker; `loading="eager"` is the no-priority eager hint)
- Using `placeholder` as a full-resolution image — it should be a tiny base64 data URI or a /placeholder.jpg (~1-2 KB). Large placeholders defeat the purpose by blocking initial paint
- Expecting `optimize={false}` to still emit a srcset — `false` bypasses the WHOLE pipeline (bare `<img>`). It's for opting a single image OUT; use `<NoOptimize>` for a subtree and `optimize` (true) to opt one image back in
- Reaching for the legacy spread (`<Image {...hero} />`) when the descriptor-as-`src` form (`<Image src={hero} />`) is now canonical and keeps `alt` a required, separate prop the type system enforces
- Wrapping `<Image>` in a `<picture>` manually for WebP/AVIF — `formats` already does this via `imagePlugin`. Manual `<picture>` defeats the optimization

**See also:** `useImage` · `createImage` · `OptimizedImage` · `NoOptimize` · `ImageProps` · `ImageRenderProps`

---

### `OptimizedImage` `component`

```ts
<OptimizedImage source={img} alt={alt} priority={false} />
```

One-prop form of `<Image>` for `?optimize` imports. `<Image {...hero} alt="…" />` already works, but spreading by hand makes it easy to drop a field — the #1 real-world CLS cause is pulling just `hero.src` onto a raw `<img>` and losing width / height / srcset / placeholder. `<OptimizedImage source={hero} alt="…" />` takes the whole descriptor as a single prop, so every optimization field reaches `<Image>` by construction. Display props (`alt`, `sizes`, `priority`, `loading`, `class`, `style`, `fit`, `decoding`, `raw`) pass through alongside `source`. The companion opt-in lint rule `pyreon/no-discarded-optimize-fields` flags the discard shape (`<img src={hero.src}>`) and points here.

**Example**

```tsx
import { OptimizedImage } from '@pyreon/zero/image'
import hero from './hero.jpg?optimize'

<OptimizedImage source={hero} alt="Hero" priority />
```

**Common mistakes**

- Pulling just `hero.src` onto a raw `<img src={hero.src}>` — that discards width / height / srcset / placeholder / formats (CLS + no responsive images). Pass the whole descriptor: `<OptimizedImage source={hero} />`
- Forgetting `alt` — it is required for accessibility and is NOT part of the `?optimize` descriptor, so `source` alone never supplies it

**See also:** `Image` · `ProcessedImage` · `useImage`

---

### `useImage` `hook`

```ts
function useImage(props: ImageProps): UseImageReturn
```

Composable that returns resolved image attributes + signals — `{ containerRef, inView, loaded, src, srcSet, sizes, aspectRatio, containerStyle, imageStyle, placeholderStyle, loading, fetchPriority, handleLoad, formats, hasFormats }`. Use for full control when `createImage`'s default `<div><img/></div>` structure is wrong (e.g. `<figure>` + `<figcaption>`, custom container layouts, overlay elements). Reactive accessors (`src`, `srcSet`, `imageStyle`, `placeholderStyle`) re-evaluate on `inView()` flip — wire them as JSX expressions for fine-grained updates. The other fields (`sizes`, `containerStyle`, `loading`, …) are read from the props at the moment you read them: write `style={() => img.containerStyle}` where a prop can change later.

**Example**

```tsx
import { useImage } from '@pyreon/zero/image'

function FigureImage(props: ImageProps) {
  const img = useImage(props)
  return (
    <figure ref={img.containerRef} style={() => img.containerStyle}>
      <img
        src={img.src}
        srcSet={img.srcSet}
        sizes={() => img.sizes}
        alt={props.alt}
        width={props.width}
        height={props.height}
        loading={() => img.loading}
        onLoad={img.handleLoad}
        style={img.imageStyle}
      />
      <figcaption>{props.alt}</figcaption>
    </figure>
  )
}
```

**Common mistakes**

- Reading `img.src` as a plain string — it's a `() => string` accessor that returns empty string until `inView()` triggers. Pass it as a JSX attribute (`src={img.src}`) so the renderer wraps it in a reactive binding
- Forgetting to wire `img.containerRef` — without the ref, IntersectionObserver has nothing to observe; lazy images never enter view, never load
- Calling `img.handleLoad()` from your own code — `handleLoad` is the `<img>`'s `onLoad` handler. Wire it as `onLoad={img.handleLoad}`; calling it manually marks the image as loaded prematurely (placeholder fades out before the image arrives)
- Spreading `useImage` return on the `<img>` directly (`<img {...img}/>`) — most fields aren't `<img>` attributes (`containerRef`, `aspectRatio`, `imageStyle`, `placeholderStyle`, `hasFormats`). Pick the fields you need
- Ignoring `img.hasFormats` — if `formats` is set, you should render a `<picture>` with per-format `<source>` elements; `img.srcSet()` returns empty string under formats mode (the format-specific srcsets live on `<source>`)
- Treating `useImage` as setup-only — like all Pyreon hooks, call it at the top of the component body. The container ref + signals are stable across re-renders

**See also:** `Image` · `createImage` · `UseImageReturn`

---

### `createImage` `function`

```ts
function createImage(Component: (p: ImageRenderProps) => any): (props: ImageProps) => any
```

HOC that wraps any component with image optimization. The wrapped component receives `ImageRenderProps` with pre-rendered `placeholder` JSX (null when no placeholder set) + pre-rendered `image` JSX (bare `<img>` OR `<picture>` tree depending on formats), the container ref, container styles, and class. Consumer composes those pieces with whatever wrapper element / extra layout (overlay, badge, caption).

**Example**

```tsx
import { createImage } from '@pyreon/zero/image'

const FigureImage = createImage((props) => (
  <figure ref={props.containerRef} class={props.class} style={props.containerStyle}>
    {props.placeholder}
    {props.image}
    <figcaption>Caption</figcaption>
  </figure>
))

<FigureImage src="/hero.jpg" alt="Hero" width={1200} height={630} placeholder="/blur.jpg" />
```

**Common mistakes**

- Forgetting to render `props.image` — without it, the actual `<img>` never appears in the DOM. The HOC pre-renders the bare `<img>` or `<picture>` tree; the consumer just needs to place it
- Conditionally rendering `props.placeholder` — it's already conditional (null when no `placeholder` prop set). Always render it; React/Pyreon ignore null children
- Forwarding `props.containerStyle` to a child instead of the container — the styles (aspect-ratio, position: relative, overflow: hidden) MUST apply to the element holding `props.containerRef`. Otherwise CLS prevention breaks AND IntersectionObserver observes the wrong element
- Building `placeholder` JSX from scratch — `createImage` already constructs the blur-up `<img>` with the right styles. Just render `{props.placeholder}`; don't reach into `useImage().placeholderStyle()` manually
- Passing `raw: true` to a `createImage`-wrapped component — `raw` short-circuits BEFORE `createImage`'s wrapped component runs (returns bare `<img>`). The wrapped component never receives `ImageRenderProps` in raw mode. Documented as the no-optimization escape hatch
- Re-implementing the `<picture>` switch — `props.image` already handles the formats branch. Wrapping `props.image` in another `<picture>` produces nested `<picture>` which browsers ignore (the outer wins)

**See also:** `Image` · `useImage` · `ImageRenderProps`

---

### `Script` `component`

```ts
<Script src={url} strategy="afterHydration" id={uniqueId} async={true} onLoad={cb} onError={cb} />
```

Default optimized third-party script loader. Strategies: `beforeHydration` (in HTML already), `afterHydration` (inject on mount — default), `onIdle` (via `requestIdleCallback`), `onInteraction` (on first click/scroll/keydown/touchstart), `onViewport` (when sentinel enters viewport). Built on `createScript` — consumers can render loading indicators, retry buttons, or analytics-readiness gates via `createScript(MyCustom)` without re-implementing the strategy machine. Returns a 0×0 sentinel `<div>` for `onViewport` strategy, `null` otherwise. A script that has run cannot be taken back, so `src`, `children`, `id` and `async` are read once, when the script is loaded, and `strategy` when the component is mounted.

**Example**

```tsx
import { Script } from '@pyreon/zero/script'

// Load analytics after page is interactive
<Script src="https://analytics.example.com/script.js" strategy="onIdle" id="analytics" />

// Load chat widget when scrolled into view
<Script src="/chat-widget.js" strategy="onViewport" />

// Inline script with deferred execution
<Script strategy="afterHydration">{`console.log("App hydrated!")`}</Script>
```

**Common mistakes**

- Setting `strategy="onInteraction"` for analytics that needs first-paint metrics — by definition, onInteraction loads AFTER the first user interaction; first-paint metrics from such a script are useless. Use `onIdle` for analytics that needs LCP / FCP capture
- Forgetting `id` for scripts that might mount in multiple places — without `id`, dedup doesn't fire and the script loads twice. Always provide `id` for analytics / tracking / third-party widgets
- Mixing `src` + `children` — `children` is the inline script body; `src` is the URL. If BOTH are set, `src` wins and `children` is ignored (the dom script.src takes precedence). Use one or the other
- `strategy="beforeHydration"` without actually putting the `<script>` in the HTML — beforeHydration is a NO-OP marker; the script must already exist in the SSR-emitted HTML. Use SSR `<script>` tag injection in your entry-server, not `<Script>`
- Setting `async={false}` for non-critical scripts — `async={false}` blocks parser; reserve for scripts that MUST execute in order (rare for third-party). Default is true
- Expecting `onError` to fire for inline scripts — only `src`-based scripts trigger onerror via the browser. Inline scripts (`children`) execute synchronously; runtime exceptions don't propagate to `onError`

**See also:** `useScript` · `createScript` · `ScriptProps` · `ScriptStrategy`

---

### `useScript` `hook`

```ts
function useScript(props: ScriptProps): UseScriptReturn
```

Composable returning script load-state signals + sentinel ref — `{ sentinelRef, loaded, errored, pending, needsSentinel, load }`. Reactive signals (`loaded`, `errored`, `pending`) let consumers render loading indicators, retry buttons, or analytics-readiness gates without re-implementing the strategy machine. `needsSentinel` is true ONLY for `onViewport` strategy. `load()` is the imperative escape hatch (strategy normally triggers it; rarely needed).

**Example**

```tsx
import { useScript } from '@pyreon/zero/script'

function TrackedScript(props: ScriptProps) {
  const s = useScript(props)
  return (
    <>
      {() => s.pending() && <Spinner />}
      {() => s.errored() && <button onClick={() => location.reload()}>Retry</button>}
      {s.needsSentinel && <div ref={s.sentinelRef} style="width:0;height:0" />}
    </>
  )
}
```

**Common mistakes**

- Reading `s.loaded` / `s.errored` / `s.pending` as booleans — they're `() => boolean` accessors. Call them inside reactive scopes (JSX thunks, `effect()`) so the UI updates when state changes
- Forgetting `s.needsSentinel` and always rendering a sentinel — non-onViewport strategies don't need one; rendering a div anyway is harmless but reads as wrong
- Calling `s.load()` in the component body — the strategy already calls it (afterHydration runs it on mount, onInteraction on first interaction, etc.). Manual `load()` typically duplicates the request (unless `id` is set for dedup)
- Wiring `s.sentinelRef` to a non-DOM element — IntersectionObserver needs a real Element. A `null` or detached ref means viewport-based load never fires
- Expecting `s.pending()` to start true for `afterHydration` — it doesn't. `afterHydration` is the synchronous-load strategy; pending only starts true for `onIdle` / `onInteraction` / `onViewport` (where the load is deferred)
- Using `s.errored()` to suppress retry-on-mount — `errored` is set when the script's onerror fires, NOT when a previous mount errored. Multi-mount apps need their own retry budget tracking

**See also:** `Script` · `createScript` · `UseScriptReturn`

---

### `createScript` `function`

```ts
function createScript(Component: (p: ScriptRenderProps) => any): (props: ScriptProps) => any
```

HOC that wraps any component with script load behavior. The wrapped component receives `ScriptRenderProps` with the sentinel ref, load-state signals (`loaded`, `errored`, `pending`), and `needsSentinel` flag. Use this to render loading indicators, retry UI, or analytics-readiness gates around the script load lifecycle.

**Example**

```tsx
import { createScript } from '@pyreon/zero/script'

const StatusScript = createScript((props) => (
  <div>
    {() => props.pending() && <span>Loading analytics...</span>}
    {() => props.errored() && <span>Analytics failed to load</span>}
    {props.needsSentinel && <div ref={props.sentinelRef} style="width:0;height:0" />}
  </div>
))

<StatusScript src="/analytics.js" strategy="onIdle" id="analytics" />
```

**Common mistakes**

- Always rendering `<div ref={props.sentinelRef} .../>` regardless of `needsSentinel` — for non-onViewport strategies the ref is `undefined`. Gate the sentinel render on `props.needsSentinel`
- Calling `props.loaded()` / `props.errored()` / `props.pending()` outside reactive scopes — they're accessors; outside JSX thunks they capture the value at setup time and never update
- Forgetting that the wrapped component's render output doesn't affect script loading — the script load fires in `useScript`'s `onMount` regardless of what the wrapped component returns (null, div, fragment). The wrapper is purely a UI surface
- Building a custom strategy machine in the wrapped component — the strategy is already resolved by `useScript`. The wrapped component just observes the resulting signals
- Forwarding `props.sentinelRef` to multiple elements — `useIntersectionObserver` observes ONE element. Multi-ref forwarding produces undefined behavior (the last-attached element wins)
- Expecting the wrapped component to fire `onLoad` / `onError` — those callbacks are on the `ScriptProps` (passed to the OUTER component), not on the wrapped component. The wrapped component reads `props.loaded()` / `props.errored()` signals to react to the same events

**See also:** `Script` · `useScript` · `ScriptRenderProps`

---

### `createImageRegistry` `function`

```ts
(entries: GlobRecord | Record<K, GlobEntry>, options?: ImageRegistryOptions): ImageRegistry<K>
```

Collapses N hand-written image imports into one typed accessor. Takes Vite's `import.meta.glob` output (or a `Record<string, ProcessedImage>`) and returns a function that resolves a name to its full descriptor — width, height, srcset, placeholder, formats preserved end-to-end. Enables the icon-set / logo-list pattern: render the right image from a lookup, composing with the full optimization pipeline for free. By default aliases both `basename.ext` and `basename` (no extension) so you have multiple lookup styles; pass `keyBy: 'path'` to disable aliases when you have filename collisions across directories.

**Example**

```tsx
const logos = createImageRegistry(
  import.meta.glob('../assets/partners/*.png', { eager: true })
)

function PartnerLogos({ partners }: { partners: string[] }) {
  return partners.map((name) => (
    <Image src={logos(name)} alt={name + ' logo'} />
  ))
}
```

**Common mistakes**

- Forgetting `{ eager: true }` on the glob — lazy imports return Promises, not descriptors, and the registry can't use them synchronously
- Calling `logos(name)` without a fallback when the name might not exist throws in dev and crashes in prod — use `logos(name, defaultDesc)` instead
- Relying on basename aliases when you have collisions (e.g., `logos/strv.png` and `icons/strv.png` both named `strv.png`) — use `keyBy: 'path'` to disambiguate
- Assuming the registry preserves the full glob path — it aliases to basename by default, so `r('strv')` and `r('logos/strv.png')` both work
- Not calling `.has(name)` before `.get(name)` when the name is user-supplied, leaving yourself vulnerable to throwing errors

**See also:** `Image` · `OptimizedImage` · `ProcessedImage`

---

### `NoOptimize` `component`

```ts
(props: { disabled?: boolean, children?: VNodeChild }): VNodeChild
```

Subtree boundary that disables `<Image>` optimization for every descendant — drops them all to bare `<img>` elements (no IntersectionObserver wrapper, no aspect-ratio container, no lazy loading). Useful for icon-heavy routes, server-rendered cached HTML (emails, PDFs, OG cards), or hand-crafted `<picture>` markup. Set `disabled: true` to re-enable optimization for a specific inner subtree (nested override pattern). Per-call `optimize={true}` on an `<Image>` also overrides a parent boundary — caller intent wins. `disabled` is read once, when the boundary is mounted: it chooses the elements of the images in it.

**Example**

```tsx
// Disable optimization for an entire icon library
export default function IconLibraryRoute() {
  return (
    <NoOptimize>
      <Image src={icon1} alt="Heart" width={24} height={24} />
      <Image src={icon2} alt="Star"  width={24} height={24} />
    </NoOptimize>
  )
}

// Mixed: outer disables, inner re-enables
<NoOptimize>
  <Icons />
  <NoOptimize disabled>
    <Image src={hero} alt="Hero" /> {/* still optimized */}
  </NoOptimize>
</NoOptimize>
```

**Common mistakes**

- Wrapping `<NoOptimize>` around non-Image components expects them to respect the context — they don't, only `<Image>` reads it
- Using `disabled={false}` (or omitting it) on a nested `<NoOptimize>` is a no-op — pass `disabled={true}` to override a parent boundary
- Relying on `<NoOptimize>` when you actually need `zero({ image: false })` for a global opt-out — boundaries are subtree-scoped only
- Combining `<NoOptimize>` with `optimize={false}` on the same `<Image>` is redundant (both disable, but double-disabling is confusing to readers)
- Expecting `<NoOptimize>` to affect external third-party image components — it only works with Pyreon's `<Image>`

**See also:** `Image` · `useNoOptimize`

---

### `imagePlugin` `function`

```ts
(config?: ImagePluginConfig): Plugin
```

Vite plugin that transforms image imports with `?optimize` / `?component` / `?raw` query params into optimized responsive images at build time. Generates multiple widths, modern formats (WebP by default; AVIF too when `formats` lists it), tiny blur placeholders (base64 inline), and outputs optimized images to the build directory. Automatically wired by `zero({ image: {} })` — you typically don't need to add it manually to vite.config. In dev, uses `/@fs/` URLs; in build, emits assets and bakes the descriptor (src, srcset, width, height, placeholder, formats) into the JS module.

**Example**

```tsx
// vite.config.ts — explicit wiring (optional if using zero plugin)
import { imagePlugin } from '@pyreon/zero/image-plugin'

export default {
  plugins: [
    pyreon(),
    zero(),
    imagePlugin({ 
      widths: [480, 960, 1440], 
      quality: 85,
      placeholder: 'blur' 
    }),
  ],
}

// In a component — import with ?optimize
import hero from './images/hero.jpg?optimize'
<Image src={hero} alt="Hero" priority />
```

**Common mistakes**

- Forgetting `{ eager: true }` on glob-based image registries — async imports return Promises, not descriptors
- Misconfiguring widths (e.g., widths larger than the source) — plugin still generates them, wasting build time and space
- Not installing sharp (a dev dependency is enough) — the plugin warns and falls back to copying unoptimized images, silently losing srcset/formats
- Tuning per-format quality without understanding codec tolerances — AVIF tolerates 55 where WebP needs 75 for the same perceived quality
- Mixing CDN mode (`cdn` provider set) with local processing expectations — CDN mode ships the original image and rewrites the URLs; sizes and formats come from the CDN, which has to fetch the original from your deployed app

**See also:** `Image` · `ProcessedImage` · `ImagePluginConfig`

---

### `usePreloadFont` `function`

```ts
function usePreloadFont(font: string | { src: string; type: string }, opts?: PreloadFontOptions): void
```

Runtime hook to emit `<link rel="preload" as="font">` tags for fonts not declared in the global config (per-route hero fonts, conditional loads, or CDN-hosted faces). Takes an address, or the descriptor of a `?font` import (since 0.62), whose `src` and `type` it uses. Auto-infers MIME type from file extension and enforces the `crossorigin="anonymous"` attribute required by the CSS Fonts CORS spec — without it, browsers preload then refuse to use the file and re-fetch it, causing a double-fetch penalty.

**Example**

```tsx
export default function HeroRoute() {
  usePreloadFont('/fonts/display-bold.woff2')
  return <h1 style="font-family: 'Display Bold'">Hero</h1>
}

// With a font import (import display from './display-bold.woff2?font'):
usePreloadFont(display)

// With explicit type override (rare):
usePreloadFont('https://cdn.example.com/brand.woff2', {
  type: 'font/woff2',
  crossorigin: 'anonymous'
})
```

**Common mistakes**

- Forgetting that `usePreloadFont` must be called at component render time (during SSR), not in loaders or global code — it relies on `@pyreon/head`'s render-time collection
- Omitting the MIME type for non-standard extensions (e.g. `.custom`) — the auto-infer defaults to `font/woff2`, which silently breaks the preload if the extension is actually a different format; pass `type` explicitly
- Thinking the `crossorigin` attribute is optional for same-origin fonts — the CSS Fonts spec requires CORS for all font loads, even local files; the default `'anonymous'` is required
- Calling `usePreloadFont` multiple times with the same href expecting multiple preload tags — `@pyreon/head` deduplicates by href, so only one tag is emitted (the correct behavior)
- Using `usePreloadFont` for fonts already declared in `zero({ font: { google, local } })` — the global fontPlugin emits preload tags at build time; runtime preloads are for per-route or conditional fonts only

**See also:** `inferFontMimeType` · `PreloadFontOptions` · `fontPlugin`

---

### `inferFontMimeType` `function`

```ts
function inferFontMimeType(href: string): string
```

Pure function that maps file extensions to IANA-registry MIME types for use in font preload `<link type=...>` tags. Handles `.woff2` → `font/woff2`, `.woff` → `font/woff`, `.ttf` → `font/ttf`, `.otf` → `font/otf`, `.eot` → `application/vnd.ms-fontobject`, and defaults unknown extensions to `font/woff2` (wrong type is less harmful than missing type, which the preload-scanner silently ignores).

**Example**

```tsx
import { inferFontMimeType } from '@pyreon/zero'

const mimeType = inferFontMimeType('/fonts/inter.woff2')
console.log(mimeType) // 'font/woff2'

// Handles query strings and fragments:
inferFontMimeType('/fonts/x.woff2?v=123') // 'font/woff2'
inferFontMimeType('/fonts/x.ttf#variant=bold') // 'font/ttf'
```

**Common mistakes**

- Relying on the MIME type for formats outside the five standard types (.woff2, .woff, .ttf, .otf, .eot) — the fallback is always `font/woff2`, which may not match your format
- Assuming the function parses the full URL — it does, but only to strip query strings and fragments before extension matching; pass only the file extension if you have a non-standard URL shape
- Using the result for purposes other than preload `type` attributes — MIME type inference is specifically for the CSS preload-scanner contract, not for Content-Type headers or browser format detection
- Not stripping the extension yourself if you have a custom URL parser — the function expects a path/URL with a recognizable extension, not a bare format name

**See also:** `usePreloadFont` · `fontImportPlugin`

---

### `PreloadFontOptions` `type`

```ts
interface PreloadFontOptions { type?: string crossorigin?: 'anonymous' | 'use-credentials' }
```

Options for `usePreloadFont`. Both fields are optional — `type` is auto-inferred from the file extension, and `crossorigin` defaults to `'anonymous'` (required by the CSS Fonts CORS spec). Override `type` for unknown extensions; use `'use-credentials'` for rare credential-bearing same-origin fonts only.

**Example**

```tsx
usePreloadFont('/fonts/inter.woff2')
// Emits: <link rel="preload" as="font" href="/fonts/inter.woff2" type="font/woff2" crossorigin="anonymous">

usePreloadFont('/fonts/custom', { type: 'font/woff2' })
// Emits with explicit type override for unknown extension

usePreloadFont('/fonts/auth-required.woff2', { crossorigin: 'use-credentials' })
// For credential-bearing same-origin fonts (uncommon)
```

**Common mistakes**

- Setting `crossorigin: 'anonymous'` explicitly when it's the default — unnecessary but harmless; rely on the default unless you have a specific reason to use `'use-credentials'`
- Using `'use-credentials'` for cross-origin fonts — the CSS Fonts spec only allows this for same-origin loads; cross-origin fonts must use `'anonymous'`
- Passing a MIME type with `charset` (e.g. `'font/woff2; charset=utf-8'`) — font MIME types do not accept charset; preload-scanner will fail to match

**See also:** `usePreloadFont`

---

### `fontPlugin` `function`

```ts
function fontPlugin(config: FontConfig = {}): Plugin
```

Vite plugin that auto-optimizes Google Fonts and local fonts declared in `zero({ font: { google, local } })`. In dev mode, links the Google Fonts CDN (no download at dev startup, so the dev browser does contact Google); in build mode, downloads fonts at build time, self-hosts them from `<base>assets/fonts/` (the resolved build base) with hashed filenames, injects same-origin preload hints into the HTML (no preconnect or link to a Google host), applies `font-display: swap` to prevent FOIT (Flash of Invisible Text), and optionally generates size-adjusted fallback `@font-face` rules to reduce CLS. Self-hosting retries the download (4 attempts, waiting 1 s, 3 s and 9 s) inside one 60-second deadline shared by the CSS and all font bodies; each failed attempt aborts its requests. A 200 that is not a usable stylesheet (empty body, a proxy's HTML block page, CSS with no `@font-face` or font file) counts as a failure and is never cached. When it still fails, the build FAILS by default (`onFetchError: 'error'`) with a `[Pyreon]` error naming the fixes (retry with network access, vendor the files as `local` fonts, or opt in to the CDN), because a silent CDN fallback ships HTML that sends every visitor's IP address to Google. `onFetchError: 'fallback'` opts back in to the warn-and-link-the-CDN behaviour; `selfHost: false` always links the CDN; `PYREON_FONT_FETCH_ERROR=fallback|error` sets the same thing from the environment (an explicit option wins). Complete downloads are cached in `node_modules/.cache/zero-fonts`, or in `PYREON_FONT_CACHE_DIR` when set (point CI at a directory it caches: a fresh install does not keep `node_modules/.cache`). Auto-wired by the zero plugin unless disabled via `zero({ font: false })`.

**Example**

```tsx
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default {
  plugins: [
    pyreon(),
    zero({
      font: {
        google: ['Inter:wght@400;500;700', 'JetBrains Mono:wght@400'],
        local: [{ family: 'Display', src: '/fonts/display-bold.woff2', weight: 700 }],
        display: 'swap',
        fallbacks: {
          Inter: { fallback: 'Arial', sizeAdjust: 1.07, ascentOverride: 90 },
        },
      },
    }),
  ],
}
```

**Common mistakes**

- Declaring fonts in both `google` and `local` with the same family name — the plugin applies all CSS at once; duplicate families cause cascade conflicts
- Using `display: 'block'` for all fonts — this causes FOIT (Flash of Invisible Text); `'swap'` is the default for a reason and avoids invisible text during font load
- Forgetting to add fallback metrics when using variable-weight fonts — without CLS-reduction fallback overrides, layout shift occurs when the custom font replaces the system fallback
- Declaring heavy fonts (e.g. all weights 100-900 of a variable font) without assessing the build-time download penalty — Google Fonts self-hosting downloads at build time; monitor your build duration
- Setting `selfHost: false` in dev mode thinking it skips the download — `selfHost` controls the BUILD mode behavior; dev always uses CDN for speed
- Setting `onFetchError: 'fallback'` on a build that is measured or deployed — a network blip on the build machine then ships a site whose HTML loads the fonts from Google (visitor IPs go to a third party, the font swap shifts layout) with a passing build; keep the default `'error'` there and use `onFetchError: process.env.CI ? undefined : 'fallback'` if offline local builds must pass

**See also:** `fontImportPlugin` · `FontConfig` · `usePreloadFont`

---

### `fontImportPlugin` `function`

```ts
function fontImportPlugin(config: FontImportPluginConfig = {}): Plugin
```

Vite plugin that transforms `import x from './path.woff2?font'` into typed `FontDescriptor` modules with auto-generated `@font-face` CSS and hashed font URLs. Auto-extracts family/weight/style from the filename (e.g. `inter-700.woff2` → family='inter', weight=700), puts the `@font-face` rule into the CSS of the chunk that imports the font, and lets Vite serve the file: hashed below `base` in production, from its source path in dev. A font of the `public` folder (`import x from '/fonts/x.woff2?font'`) keeps its address. Auto-wired by the zero plugin alongside `fontPlugin` unless `zero({ font: false })` is set.

**Example**

```tsx
// In a component:
import display from './fonts/display-bold.woff2?font'
import inter700 from './fonts/inter.woff2?font&family=Inter&weight=700'

export default function Hero() {
  return (
    <>
      <h1 style={{ fontFamily: display.family }}>Display Font</h1>
      <p style={{ fontFamily: inter700.family, fontWeight: 700 }}>Body</p>
    </>
  )
}

// Or with usePreloadFont:
usePreloadFont(display)
// Emits preload + uses auto-generated @font-face
```

**Common mistakes**

- Forgetting to include font-types ambient declarations in tsconfig — without `/// <reference types="@pyreon/zero/font-types" />` or `"types": ["@pyreon/zero/font-types"]`, TypeScript cannot find the module of a `?font` import (TS2307)
- Assuming filename inference applies to all tokens — weight keywords like `bold`, `semibold`, etc. are recognized, but `inter-bold-italic.woff2` extracts `family='inter'`, `weight=700`, `style='italic'`, NOT `family='inter-bold'`
- Overriding `family` in the query without matching the CSS rule — the plugin generates `@font-face { font-family: '...' }` with the FAMILY from your override, so `?font&family=Custom` must match the CSS you reference
- Writing the address of the font by hand in custom CSS — it has a hash in the build and another path in dev; read `src` from the descriptor
- Putting an override in front of `font` (`?weight=700&font`) — the import works, but the type declarations of `@pyreon/zero/font-types` end with `?font`, so TypeScript does not find the module; write `?font` first

**See also:** `usePreloadFont` · `FontDescriptor` · `fontPlugin`

---

### `FontDescriptor` `type`

```ts
interface FontDescriptor { family: string src: string weight: number style: 'normal' | 'italic' | 'oblique' display: 'auto' | 'block' | 'swap' | 'fallback' | 'optional' type: string fontFace: string }
```

Descriptor object returned by `import x from './path.woff2?font'`. Contains the CSS family name, hashed src URL (auto-updated per build), font-weight/style/display values inferred from or overridden via query params, MIME type for preload contracts, and the auto-generated `@font-face` CSS rule string. The descriptor's `toString()` returns the family name, so it interpolates directly in template literals: `font-family: ${descriptor}`. The object is frozen to prevent accidental mutations.

**Example**

```tsx
import display from './fonts/display-bold.woff2?font'

// Display is typed as FontDescriptor:
console.log(display.family)    // 'display'
console.log(display.weight)    // 700
console.log(display.style)     // 'normal'
console.log(display.type)      // 'font/woff2'
console.log(display.src)       // '/assets/display-bold-abc123.woff2' (build) or '/src/fonts/display-bold.woff2?no-inline' (dev)

// toString() for interpolation:
const style = `font-family: ${display};` // 'font-family: display;'

// Use with usePreloadFont:
usePreloadFont(display)
// Preload href matches display.src perfectly (no drift)
```

**Common mistakes**

- Calling `JSON.stringify(descriptor)` and expecting it to be safe — the descriptor contains a `fontFace` string with user-facing CSS; for logging, use a property selector instead
- Attempting to mutate descriptor properties (e.g. `descriptor.weight = 500`) — the object is frozen; reassign to a new variable or create a new import with query overrides
- Assuming `descriptor.src` is stable across dev/build — in dev it is the path of the source file; in the build it has a hash, like `/assets/display-bold-abc123.woff2`; always reference the descriptor, never hardcode the src
- Adding `descriptor.fontFace` to the page — the `?font` import has already put the rule into the app's CSS; `fontFace` is for a document that this CSS does not reach (an iframe, a shadow root)

**See also:** `fontImportPlugin` · `usePreloadFont`

---

### `usePreconnect` `hook`

```ts
function usePreconnect(origin: string, opts?: { credentials?: boolean }): void
```

Emit a `<link rel="preconnect" href="..." crossorigin>` into the head. Opens the connection (DNS + TCP + TLS) to a remote origin before any resource is requested, saving ~100-300ms on the first fetch from that origin. Use `credentials: true` only for credentialed cross-origin fetches (rare); the default `crossorigin="anonymous"` is correct for 99% of cases. Avoid preconnecting to more than 3-4 origins — the marginal benefit drops fast past ~4.

**Example**

```tsx
usePreconnect('https://fonts.gstatic.com')
usePreconnect('https://api.example.com', { credentials: true })
```

**Common mistakes**

- Preconnecting to more than 3-4 origins — each connection costs memory + battery; the benefit plateaus quickly, and too many preconnects slow down the entire request queue
- Forgetting that `credentials: false` (default) emits `crossorigin="anonymous"` — this is the correct value for fonts, cross-origin images, and anonymous fetches; without it the credentialed fetch doesn't reuse the connection
- Expecting `usePreconnect` alone to warm up the connection under SSG — it only emits the tag; the browser must visit the page to open the connection. During SSG prerender, no connection is made
- Mixing preconnect for an origin that will never be used on this page — you're paying the connection cost for zero benefit; reserve it for the 1-3 most-critical external origins
- Using `credentials: true` for a cross-origin API that doesn't require CORS — `crossorigin="use-credentials"` is an unnecessary hint; the default `anonymous` works fine

**See also:** `useDnsPrefetch` · `usePreload` · `PreloadOptions`

---

### `useDnsPrefetch` `hook`

```ts
function useDnsPrefetch(origin: string): void
```

Emit a `<link rel="dns-prefetch" href="...">` into the head. A cheaper but weaker hint than `preconnect` — only resolves the DNS, doesn't open the TCP/TLS connection. Use for origins that are LIKELY but not certain to be hit (analytics endpoints that may not fire, third-party widgets that may not render). Does NOT take `crossorigin` (DNS resolution is scheme-agnostic). Pair with `preconnect` for browser fallback — preconnect-capable browsers ignore the dns-prefetch, while older browsers without preconnect support still get the DNS hint.

**Example**

```tsx
useDnsPrefetch('https://analytics.example.com')
// Fallback pair:
usePreconnect('https://api.example.com')
useDnsPrefetch('https://api.example.com')
```

**Common mistakes**

- Using dns-prefetch for a resource you're CERTAIN will be hit — use `preconnect` instead; the full connection pre-open is worth the extra cost
- Expecting dns-prefetch to work on very old browsers — it's only a fallback hint; modern browsers prefer preconnect. If you need deep browser coverage, pair both
- Adding `crossorigin` to a dns-prefetch tag — DNS resolution doesn't use CORS; the attribute is ignored. Only `preconnect` uses `crossorigin`
- Dns-prefetching 20+ third-party domains — DNS lookups still have latency and memory cost; reserve it for the most-likely fallback origins, not every possible dependency
- Forgetting that dns-prefetch, like all resource hints, is advisory — the browser may ignore it due to network conditions, Save-Data preference, or memory pressure; it's never a guarantee

**See also:** `usePreconnect` · `usePreload` · `PreloadOptions`

---

### `usePreload` `hook`

```ts
function usePreload(href: string, opts: PreloadOptions): void
```

Emit a `<link rel="preload" as="..." href="..." crossorigin>` for a specific resource that the page will hit in the critical path. Unlike generic preload markup, this hook enforces the `as` parameter (required — the preload scanner ignores `<link rel="preload">` without it). Use for LCP images (when not using `<Image priority>`), CSS/fonts loaded at runtime, JSON responses the critical path needs, and web worker scripts. Deduplicates via `@pyreon/head`'s href-keying — two `usePreload(h)` calls with the same href emit ONE preload tag.

**Example**

```tsx
// LCP image not using <Image priority>:
usePreload('/hero.jpg', { as: 'image' })

// Style sheet loaded at runtime:
usePreload('/extra.css', { as: 'style' })

// Responsive image with srcset:
usePreload('/hero.jpg', { as: 'image', imagesrcset: '/hero-640.jpg 640w, /hero-1920.jpg 1920w', imagesizes: '100vw' })

// Font (requires type):
usePreload('/font.woff2', { as: 'font', type: 'font/woff2', crossorigin: 'anonymous' })
```

**Common mistakes**

- Forgetting `as` — it is REQUIRED; the preload scanner ignores `<link rel="preload">` without it, defeating the entire hint
- Using `as: 'font'` without `type` — the browser's preload scanner ignores font preloads without a matching MIME type. Always pair with `type: 'font/woff2'` (or the actual format)
- Giving the preload another `crossorigin` than the request that uses it — the browser then fetches the resource twice. Fonts and `fetch()` need `'anonymous'`; an `<img>`, a script or a stylesheet needs the value of its own `crossorigin` attribute, and none when it has none, also on another host
- Preloading too many resources — each preload competes for bandwidth with the critical path. Reserve preload for the 2-5 most-critical resources (fonts, LCP images, critical JSON)
- Not using `imagesrcset` + `imagesizes` for responsive image preloads — without them the preload scanner picks a fixed size; responsive images should provide both to let the scanner choose the right variant for the viewport

**See also:** `usePreconnect` · `useDnsPrefetch` · `PreloadOptions`

---

### `PreloadOptions` `type`

```ts
interface PreloadOptions { as: 'script' | 'style' | 'image' | 'font' | 'fetch' | 'document' | 'audio' | 'video' | 'track' | 'object' | 'embed' | 'worker'; type?: string; crossorigin?: 'anonymous' | 'use-credentials'; media?: string; imagesrcset?: string; imagesizes?: string; fetchpriority?: 'high' | 'low' | 'auto'; }
```

Configuration shape for `usePreload(href, opts)`. `as` is REQUIRED and tells the browser what kind of resource is being preloaded (affects Accept header, priority bucket, download size budget). `type` is required for `as: 'font'` (preload scanner ignores font preloads without matching MIME type) and for `as: 'fetch'` with a specific response shape. `crossorigin` is required for fonts ('anonymous') and for cross-origin `fetch`/`image` preloads that will be read with CORS (prevents double-fetch). `media` enables conditional preloads (e.g. mobile-only). `imagesrcset` + `imagesizes` let the preload scanner pick the right responsive variant. `fetchpriority` hints the browser's fetch scheduler.

**Example**

```tsx
// Image with responsive variants:
{ as: 'image', imagesrcset: '/hero-sm.jpg 640w, /hero-lg.jpg 1920w', imagesizes: '100vw' }

// Font (requires type + crossorigin):
{ as: 'font', type: 'font/woff2', crossorigin: 'anonymous' }

// Fetch with type and CORS:
{ as: 'fetch', type: 'application/json', crossorigin: 'anonymous' }

// Mobile-only preload:
{ as: 'style', media: '(max-width: 600px)' }

// High-priority script:
{ as: 'script', fetchpriority: 'high' }
```

**Common mistakes**

- Omitting `type` for `as: 'font'` — the preload scanner requires a matching MIME type to recognize font preloads; without it the hint is silently ignored
- Using `type: 'application/json'` for a fetch preload that will be parsed as JSON — while not strictly required, the browser uses the type to set the Accept header correctly; always include it for specificity
- Specifying `crossorigin: 'use-credentials'` when `'anonymous'` is sufficient — use-credentials adds cookie/header overhead; only use it for credentialed cross-origin requests
- Providing `imagesrcset` without `imagesizes` — the scanner can't make a sizing decision without the media-relative size; both must be present for responsive image preloads
- Setting `fetchpriority: 'high'` for non-critical resources — the browser's fetch scheduler is already smart about prioritization; high priority is reserved for true LCP/critical-path resources

**See also:** `usePreload` · `usePreconnect` · `useDnsPrefetch`

---

### `useNoOptimize` `hook`

```ts
function useNoOptimize(): boolean
```

Reads the current `<NoOptimize>` boundary state. Returns `true` if the render scope is within a `<NoOptimize>` boundary (optimization disabled), `false` otherwise. Primarily used internally by `<Image>` to decide whether to bypass optimization; not intended for public application code.

**Example**

```tsx
// Inside Image component (internal usage pattern)
const noOptimizeBoundary = useNoOptimize()
const isBypass =
  local.optimize === false || (noOptimizeBoundary && local.optimize !== true)

if (isBypass) {
  return renderBareImg(props)
}
```

**Common mistakes**

- Calling `useNoOptimize()` outside the component tree where `<NoOptimize>` is mounted — returns `false` (falsy but valid; the contract is non-router-aware)
- Relying on `useNoOptimize()` to enforce optimization boundaries in custom code — the hook is read-only; use `<NoOptimize>` to set the boundary
- Assuming the hook's value is stable across re-renders — it responds dynamically to boundary mount/unmount, so guards/memoization may be needed

**See also:** `NoOptimize` · `NoOptimizeContext`

---

### `colorMode / resolvedColorMode / setColorMode / toggleColorMode / initColorMode / ColorModeToggle / colorModeScript / colorModeScriptCspHash / setSSRColorModeDefault` `component`

```ts
colorMode: Signal<'light'|'dark'|'system'> · resolvedColorMode(): 'light'|'dark' · setColorMode(t): void · toggleColorMode(): void · initColorMode(): void · ColorModeToggle(props: { class?; style? }): VNodeChild · colorModeScript: string · colorModeScriptCspHash: string · setSSRColorModeDefault(v: 'light'|'dark'): void
```

The light/dark/system colour mode of a zero app, with no flash of the wrong mode (FOWT), also from the subpath `@pyreon/zero/color-mode`. `colorMode` is the EXPLICIT user choice (`'light'|'dark'|'system'`, persisted to `localStorage`); `resolvedColorMode()` is what you actually render from — it resolves `'system'` against the live OS `prefers-color-scheme` (reactive: it subscribes to BOTH the explicit choice AND OS-preference changes, so a user flipping their OS theme updates the page live). `setColorMode`/`toggleColorMode` write the explicit choice. `initColorMode()` (called automatically by `<ColorModeToggle>`, or call it yourself once in a layout) reads the choice from `localStorage` and keeps `<html data-theme>` in step — it is REFCOUNTED, so multiple `<ColorModeToggle>` instances (header + footer) share ONE effect rather than piling up N. `resolvedColorMode()` follows the system without it. `colorModeScript` is a pre-paint inline `<script>` string for `<head>` (before any stylesheet) that sets `data-theme` synchronously before first paint, eliminating FOWT; `colorModeScriptCspHash` is its precomputed `sha256-…` CSP hash for a strict `script-src` policy with no `'unsafe-inline'`. `setSSRColorModeDefault('dark')` sets the server-side fallback used when `colorMode === 'system'` and there is no way to detect OS preference server-side. On the server, `colorMode`, `setColorMode` and `setSSRColorModeDefault` are per request: called outside a request (at startup) they set every request's default; called during a request (a layout reading a theme cookie) they affect that request only, and no request ever changes the default another sees. While the page hydrates, `resolvedColorMode()` gives the theme the server used, and the visitor's before the next paint; a page that is not light says so in a `<meta>` of its head. `useColorMode()` from `@pyreon/core` follows the same theme on the server.

**Example**

```tsx
// index.html <head>, BEFORE any stylesheet:
<script>{colorModeScript}</script>

// Component:
<ColorModeToggle />
// or hand-rolled:
<button onClick={toggleColorMode}>{() => resolvedColorMode() === 'dark' ? '☀️' : '🌙'}</button>

// Strict CSP:
cspMiddleware({ directives: { scriptSrc: ["'self'", colorModeScriptCspHash] } })
```

**Common mistakes**

- Reading `colorMode()` directly to decide what CSS/classes to apply — `colorMode` can be `'system'`, which is not a renderable value; use `resolvedColorMode()` for the actual `'light'|'dark'` to render
- Placing `colorModeScript` AFTER a stylesheet `<link>` in `<head>` — the whole point is running it BEFORE the browser paints anything styled, so it must be the FIRST thing in `<head>`
- Calling `initColorMode()` per component instance expecting isolated state — it is a single shared refcounted subscription (one `data-theme` sync effect) across the whole page, by design
- Setting the theme in middleware for the page — middleware runs in its own scope and the page never sees it; call `setColorMode` / `setSSRColorModeDefault` during the render (a layout), or pass the value in `ctx.locals`
- Setting the theme of the request below a component that has read it already — on the server nothing renders twice, so set it in a layout, above everything that reads it

**See also:** `ColorModeToggle` · `cspMiddleware`

---

### `Meta / buildMetaTags` `component`

```ts
Meta(props: MetaProps): VNodeChild · buildMetaTags(props): { meta: MetaTagEntry[]; link: LinkTagEntry[]; script: ScriptTagEntry[] }
```

`<Meta>` is the single-component SEO/social-meta surface — title, description, canonical, Open Graph image + dimensions, Twitter card, locale + `alternateLocales` (hreflang), published/modified time, JSON-LD, favicon links, and more, all from one props object. `title`/`description` accept either a plain string OR a reactive accessor (`() => string`) so a client-navigated SPA keeps `<head>` in sync. AUTO-CANONICAL: with an `origin` set and no explicit `canonical`, it derives the page URL from `origin`, the app's base and the route path automatically (both `<link rel="canonical">` and `og:url`); this degrades gracefully to no-canonical when rendered outside a router context (isolated component tests). A trailing slash on `origin` is ignored. HREFLANG: with `zero({ i18n })` and an `origin`, it writes the alternates of the page in every configured locale, except when the canonical is on another site, `autoCanonical={false}` leaves the URL unknown, or `alternateLocales` is passed. `buildMetaTags` is the pure function `<Meta>` renders through, exposed standalone for build-time/non-JSX head generation (e.g. a script that pre-renders `<head>` tags for a static host).

**Example**

```tsx
<Meta
  title={() => `${pageTitle()} · My Site`}
  description="A description for search engines."
  image="/og-default.png"
  origin="https://example.com"
/>
```

**Common mistakes**

- Passing `title`/`description` as PLAIN STRINGS when the page title changes client-side (e.g. after data loads) — pass an ACCESSOR (`() => title()`) so `<head>` stays reactive; a plain string is captured once
- Setting `image` without `imageWidth`/`imageHeight` — crawlers must download the image to determine layout before rendering a social-card preview without them; supplying both speeds up and improves the preview
- Expecting auto-canonical without setting `origin` — it is derived from `origin`, the base and the route path; omitting `origin` disables the whole auto-canonical feature (no canonical link is emitted unless you pass one explicitly)

**See also:** `seoPlugin` · `useHead (in @pyreon/head)`

---

### `generateRouteTypes / extractRouteParams` `function`

```ts
generateRouteTypes(routePaths: readonly string[], opts?: { module?: string }) => string · extractRouteParams(path: string) => string[]
```

Build-time typed-routes codegen — the mechanism behind `RegisteredRoutes` augmentation (what makes `<Link to="/users/:id">` typo-checkable). `generateRouteTypes` is pure: given the fs-router's list of `urlPath`s, it emits a `.d.ts` source string that augments `RegisteredRoutes` (module `@pyreon/zero` by default, overridable via `opts.module`) with a param-shape per route (`{ id: string }` for a route declaring `:id`, `Record<string, never>` for a static route). The vite plugin calls this internally and writes the result to a generated file your tsconfig includes — app code does not normally call it directly. `extractRouteParams(path)` is the pure sub-helper: pulls `:name` placeholders (and the catch-all `:slug*` form, stripped to `slug`) from a single route path string, deduped, in path order.

**Example**

```tsx
extractRouteParams('/users/:id/posts/:postId')  // ['id', 'postId']
extractRouteParams('/blog/:slug*')               // ['slug']

generateRouteTypes(['/', '/about', '/users/:id'])
// -> "declare module \"@pyreon/zero\" { interface RegisteredRoutes { \"/\": …; \"/users/:id\": { id: string } } }"
```

**Common mistakes**

- Calling `generateRouteTypes` by hand in application code — it is the codegen PRIMITIVE the Vite plugin already runs automatically on every route change; reach for it directly only when building custom tooling around the route list

**See also:** `expandRoutesForLocales`

---

### `generateRssFeed` `function`

```ts
(config: RssConfig) => string
```

Generate an RSS 2.0 feed string for blog / changelog / podcast content — CLIENT-SAFE, re-exported from the main `@pyreon/zero` entry (no `/server` subpath needed, unlike `seoPlugin`/`aiPlugin`/`generateSitemap`). Items are emitted in the supplied order — sort newest-first yourself before passing them in. Typically called from a build script or an API route handler that returns the string with `Content-Type: application/rss+xml`. An item's `content` (HTML) is emitted as CDATA-wrapped `<content:encoded>` — the full body readers and importers like dev.to take instead of `description`; `feedUrl` emits `<atom:link rel="self">`. Both namespaces are declared only when used.

**Example**

```tsx
import { generateRssFeed } from '@pyreon/zero'

const xml = generateRssFeed({
  title: 'My Blog',
  origin: 'https://example.com',
  description: 'Latest posts',
  items: posts.map((p) => ({
    title: p.data.title,
    link: `/blog/${p.slug}`,
    pubDate: p.data.publishDate,
    description: p.data.description,
    content: p.html, // optional full body (absolute URLs)
  })),
  feedUrl: '/blog/rss.xml',
})
```

**Common mistakes**

- Passing `items` in an arbitrary order and expecting the feed to sort itself — items are emitted in the SUPPLIED order; sort newest-first before passing them in
- Putting site-relative links or images in `content` — a feed reader resolves them against nothing; make every URL absolute

**See also:** `seoPlugin`

---

## Package-level notes

> **Note:** mode: 'ssg' returns Plugin[] (the SSG plugin auto-attaches a companion `ssgPlugin()`); Vite's plugins array flattens nested arrays so `plugins: [pyreon(), zero()]` works as-is.

> **i18n strategies:** `prefix-except-default` (default) keeps the default locale unprefixed (SEO-canonical for primary-locale apps). `prefix` prefixes every locale including default (best when no locale is primary). Switching strategies changes the dist filesystem layout — plan migration paths if you flip mid-product.

> **getStaticPaths × i18n cardinality:** 3 IDs × 3 locales × 2 strategies of accidents = bigger SSG output than you expected. Use `ssg.concurrency` to parallelize the render; use `ssg.onProgress` to surface heartbeat lines on long builds (CI silent-stretches look hung otherwise).

> **Adapter.build invocation:** Auto-invoked at the end of every mode-specific build companion. SSG mode (`ssgPlugin`) calls `adapter.build({ kind: 'ssg', outDir, config })` after every path renders. SSR/ISR modes (`ssrPlugin`) bundle the SSR handler to `dist/server/entry-server.js` and call `adapter.build({ kind: 'ssr', serverEntry, clientOutDir, outDir, config })`. The SSR plugin prefers a user-authored `src/entry-server.ts` when present; otherwise it synthesizes the canonical `createServer({ routes, routeMiddleware, apiRoutes })` entry. SPA mode ships only a client bundle (no adapter.build call).

> **Locale-aware Link — not yet shipped:** Links under i18n duplication emit LITERAL hrefs from their `to` prop. Cross-locale navigation falls through to the default-locale route. A locale-aware-link feature is a future PR; for now, write per-locale hrefs explicitly or use the router's programmatic navigation in handlers.

> **Sign-out:** `getSession(ctx).destroy()` ends the session, and the browser then clears everything that belonged to the user (`resetScope('user')` from `@pyreon/reactivity`) before it follows a redirect, shows the action's value or starts the next page. It works from an action, a loader, middleware, an API route the app calls itself, and a form without JavaScript: the answer sets a short-lived readable cookie, `pyreon_signed_out` (`__Host-pyreon_signed_out` where the session cookie is `Secure`), which the page takes off again. A request that leaves another `userId` in the session than it came with does the same; `sessionMiddleware({ userKey })` names another key. A build that finds no use of `@pyreon/zero/session` leaves this code out.

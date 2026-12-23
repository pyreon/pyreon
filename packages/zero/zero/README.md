# @pyreon/zero

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

Zero-config full-stack meta-framework — file-system routing, SSR/SSG/ISR/SPA, deploy adapters.

`@pyreon/zero` wraps `@pyreon/server` + `@pyreon/router` + `@pyreon/head` + `@pyreon/vite-plugin` into a single Vite plugin and a conventions-based project layout: `src/routes/` is the route tree (`[param]`, `[...catchAll]`, `_layout`, `_404`, `_loading`, `_error`, `(groups)`), per-file `export const { loader, meta, middleware, getStaticPaths, revalidate, renderMode }` opts into capabilities, and `mode: 'ssr' | 'ssg' | 'isr' | 'spa'` picks the rendering strategy. Production builds run through one of six deploy adapters (Vercel / Cloudflare Pages / Netlify / Node / Bun / static). The main entry is **client-safe**; server-only APIs live at `@pyreon/zero/server`.

Highlights:

- **Streaming** — `ssr: { mode: 'stream' }` sends the shell first and each Suspense boundary when it is ready. Without it, a page is sent when it is complete.
- **Server islands** — `serverIsland()` puts per-request server-rendered holes inside a cacheable page (fragment endpoint + no-JS fallback + opt-in fragment caching).
- **Server loaders** — a `.server.{ts,tsx,js,jsx}` sibling next to a route file is a server-only data loader (never ships to the client; single-fetch on client navigations). Layouts can't have them — put per-request layout data in a page serverLoader or middleware locals.
- **Per-route `renderMode`** — any route opts out of the global mode (`export const renderMode = 'ssg'`).
- **Islands-only pages** — `export const hydrate = 'islands'` on a route or `_layout` ships the page as static HTML plus its `island()`s: no router, no route code, no loader-data blob in the browser. Use `startClientLazy` from `@pyreon/zero/client-lazy` so the app never downloads on those pages.
- **SSG delivery polish** — `ssg: { speculationRules, viewTransitions, cssMode: 'asset', earlyHints }` tune how prerendered pages ship.
- **Dev error overlay** — in `vite dev`, an SSR, loader or middleware error, or a reported hydration mismatch, opens an overlay with the route and phase, the source file and lines around the error (with **Open in editor**), the diagnose-catalog fix when one matches, a dimmed-library stack and **Copy for your AI assistant**. Nothing of it reaches a build.
- **Runtime ISR with tags + persistence** — `isr.tagsForRequest` + `isrHandler.revalidateTag(tag)` for group invalidation; `createFsStore(dir)` persists the cache across restarts.

## Install

```bash
bun add @pyreon/zero
bun add -D vite
```

`vite` (`^8.3.8`) is a required peer dependency: Zero builds with your app's Vite, so the app declares it, and `devDependencies` is enough because nothing Zero loads at runtime imports Vite.

`sharp` is an optional peer dep — install it (`bun add -D sharp`) only if you use `imagePlugin` / `faviconPlugin` / `ogImagePlugin`.

## Quick start

```bash
npm create @pyreon/zero@latest my-app
cd my-app
npm install
npm run dev
```

The three files you will meet first:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon(),
    zero({
      mode: 'ssr', // 'ssr' | 'ssg' | 'isr' | 'spa'
      ssr: { mode: 'stream' }, // send the page in parts; the default, 'string', sends it when it is complete
      adapter: 'node', // 'vercel' | 'cloudflare' | 'netlify' | 'deno' | 'node' | 'bun' | 'static'
    }),
  ],
})
```

```ts
// src/routes/index.server.ts: runs only on the server
export async function serverLoader() {
  return { message: 'Hello from the server' }
}
```

```tsx
// src/routes/index.tsx: the home page
import { type LoaderData, useLoaderData } from '@pyreon/router'
import type { serverLoader } from './index.server'

export default function Home() {
  const data = useLoaderData<LoaderData<typeof serverLoader>>()

  return <h1>{data().message}</h1>
}
```

A `_layout.tsx` wraps every page in its folder. It exports a function named `layout` and renders the page with `<RouterView />`:

```tsx
// src/routes/_layout.tsx
import { RouterView } from '@pyreon/router'
import { Link } from '@pyreon/zero/link'

export function layout() {
  return (
    <>
      <nav>
        <Link href="/">Home</Link>
        <Link href="/posts">Posts</Link>
      </nav>
      <main>
        <RouterView />
      </main>
    </>
  )
}
```

## File-system routing

| File                       | Role                                                              |
|----------------------------|-------------------------------------------------------------------|
| `src/routes/index.tsx`     | `/` — homepage                                                    |
| `src/routes/about.tsx`     | `/about`                                                          |
| `src/routes/[id].tsx`      | `/:id` — dynamic param                                            |
| `src/routes/[...slug].tsx` | `/*` — catch-all                                                  |
| `src/routes/_layout.tsx`   | Wraps the whole subtree                                           |
| `src/routes/_404.tsx`      | Not-found page (auto-emitted as `dist/404.html` in SSG)           |
| `src/routes/_error.tsx`    | Route-level error boundary                                        |
| `src/routes/_loading.tsx`  | Loader-in-flight component                                        |
| `src/routes/(group)/x.tsx` | `/x` — group prefix is stripped from the URL                      |
| `src/routes/api/*.ts`      | API routes — `export function GET / POST / PUT / DELETE / …`      |

Each route file may also export `loader`, `meta`, `middleware`, `guard`, `getStaticPaths`, `revalidate`, `renderMode`, `hydrate` and `validateSearch` (what `useValidatedSearch()` returns; a lazy page's is loaded with the page during the navigation, so it stays in the page chunk).

## Rendering modes

```ts
zero({ mode: 'ssr' })  // server-rendered per request (default)
zero({ mode: 'ssg' })  // prerender every static path at build time → dist/<path>/index.html
zero({ mode: 'isr' })  // SSR + in-memory LRU cache, on-demand revalidation
zero({ mode: 'spa' })  // client-only — single dist/index.html shell
```

Per-route override: `export const renderMode = 'ssg'`.

Islands-only pages: `export const hydrate = 'islands'` (route or `_layout`, cascading like `renderMode`) renders the page on the server as usual, then hydrates only its islands in the browser. Links on such a page are full page loads, and a navigation from an app page to one is a full page load too. Not allowed on an `spa` page (route-scan error).

```ts
// src/entry-client.ts
import { startClientLazy } from '@pyreon/zero/client-lazy'
// @ts-expect-error virtual module, provided by @pyreon/vite-plugin
import * as islands from 'virtual:pyreon/islands-registry'

startClientLazy({ routes: () => import('virtual:zero/routes'), islands, islandRoot: () => import('./IslandRoot') })
```

## SSG

```tsx
// src/routes/posts/[slug].tsx — enumerate static paths at build time
import type { GetStaticPaths } from '@pyreon/zero/server'

export const getStaticPaths: GetStaticPaths<{ slug: string }> = async () => {
  const posts = await loadAllPosts()
  return posts.map((p) => ({ params: { slug: p.slug } }))
}

export const revalidate = 3600 // optional — build-time ISR (per platform adapter)

export const loader = ({ params }) => fetchPost(params.slug)
export default function Post() { /* ... */ }
```

SSG features (all on by default; opt out via `ssg: { ... }`):

- `_404.tsx` → `dist/404.html` (per-locale variants if i18n configured)
- Loader-thrown `redirect()` → `dist/_redirects` (Netlify/Cloudflare) + `_redirects.json` (Vercel)
- Sitemap auto-emit (via `seoPlugin({ sitemap: { useSsgPaths: true } })`)
- Concurrent rendering (`ssg.concurrency`, default 4) + per-path `onProgress` callbacks
- Render-error fallback via `ssg.onPathError`; structured `_pyreon-ssg-errors.json` artifact
- Path-collision detection (loud build failure on duplicate URLs)

## ISR

```ts
zero({ mode: 'isr', isr: { revalidate: 60, maxEntries: 1000 } })
```

In-memory LRU SSR cache with TTL revalidation. **Default keys cache by `url.pathname + url.search`** — cookies / auth headers are excluded, and a credentialed request is not cached under it. A page whose render reads the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session, `ctx.locals`) is never cached under ANY key, a `cacheKey` function included: gate on the visitor in route middleware so the page itself stays the same for everyone, or serve it with `mode: 'ssr'`.

Every page leaves as `private, no-cache` by default; the in-process cache still stores and serves ISR pages (the label is applied after the store decision). Handing pages to a CDN is opt-in: `isr: { sharedCache: { staleWhileRevalidate?: number } }`. A CDN copy is served WITHOUT running app or route middleware, so zero refuses it whenever route middleware ran, the request carried Cookie/Authorization, it is per-visitor, the response sets or varies on a cookie, the app set its own cache header, or a `cacheKey` function keys the page; it cannot see app-wide middleware gating by an IP, API key or geo header (it warns when `sharedCache` meets app-wide middleware). Granted pages get `public, max-age=0, s-maxage=<time left>`; a CDN copy is at most `revalidate + staleWhileRevalidate` s old and `revalidateTag` does not reach it. `revalidate` (app-wide or a route's `export const revalidate`, which wins) has one meaning: `N` seconds, `0` = never cached, `false` = until revalidated. `cacheMiddleware` only applies explicit per-path `rules`.

Tag-based invalidation + persistence: `isr.tagsForRequest(req) => string[]` records tags at cache-set time and `isrHandler.revalidateTag(tag)` drops every entry carrying the tag; `createFsStore(dir, { maxEntries })` (from `@pyreon/zero/server`) persists entries + their tags across restarts on single-box node/bun deploys (multi-instance still wants a Redis/KV `store`). Like the memory store it keeps at most `maxEntries` entries (default `1000`), evicting the least recently used first, and the cap holds across restarts. Every distinct query string is its own entry under the default key, so pages that ignore their query string should pass a `cacheKey` that keeps only the parameters they read.

## Built-in components

```tsx
import { Image, OptimizedImage, NoOptimize, Link, Script, Meta, Icon, createIcon, createNamedIcon, ThemeToggle } from '@pyreon/zero'
import hero from './hero.jpg?optimize'

<Image src={hero} alt="Hero" priority />                  {/* bi-modal: ?optimize descriptor… */}
<Image src="/remote.jpg" alt="" width={1200} height={600} /> {/* …or a runtime URL (w+h required) */}
<OptimizedImage source={hero} alt="Hero" />               {/* whole descriptor in one prop */}
<NoOptimize><Image src={logo} alt="Logo" /></NoOptimize>  {/* subtree opt-out → bare <img> */}
<Link href="/about" prefetch="viewport">About</Link>
<Script strategy="afterInteractive" src="https://analytics.example.com/script.js" />
<Meta title="..." description="..." />
<Icon as={MyIconSvgComponent} />          {/* loaded via `?component` */}
<ThemeToggle />                            {/* light/dark/system mode */}
```

`<Image>` is **bi-modal** — `src` takes a `?optimize` descriptor (dims/srcset/formats inferred) OR a runtime string URL (`width`+`height` then required, to prevent CLS); the `optimize` prop and `<NoOptimize>` boundary opt individual images / subtrees out. Built on `imagePlugin` (build-time WebP/AVIF + blur/color placeholders). `<Link>` (`@pyreon/zero/link`, also `useLink` / `createLink`) takes `href` (not `to`), intercepts only internal navigations, prefetches on `hover` / `viewport`, and renders an internal path with the router base (`/about` → `/blog/about` under `base: '/blog/'`). `<Meta>` writes via `@pyreon/head`.

**Base path.** Set it once: `zero({ base: '/blog/' })`, or the Vite way (`vite build --base /blog/`, `base` in `vite.config.ts`, or `build({ base })`). An explicit `zero({ base })` wins; without it Vite's base applies; with neither it is `/`. zero keeps two bases: the **route base** (router links for `<RouterLink>` and `<Link>`, `__ZERO_BASE__`, the server's routing, the PWA scope — always a path, so a CDN or `./` Vite base leaves it `/`) and the **asset base** (Vite's resolved base, which may be a CDN URL: chunks, SSG modulepreloads, CSS assets, OG images, self-hosted fonts). A relative `./` base is only supported with `mode: 'spa'`; other modes stop the build with the fix. `zero({ base })` itself must be a root-relative path — a CDN URL or `./` belongs in `vite.config.base`. With a CDN Vite base, dev serves under the URL's path while the build routes at `/` (Vite's dev behaviour). `dist/` stays unprefixed — the host mounts it at the base.

**Resource hints & fonts.** `usePreconnect` / `useDnsPrefetch` / `usePreload` emit typed `<link rel>` hints; `usePreloadFont(href)` preloads a critical font; the `?font` import (`import Inter from './Inter.woff2?font'`) auto-emits an `@font-face` + hashed-URL descriptor. See [Images and fonts](https://pyreon.dev/docs/images-and-fonts).

Self-hosted font URLs (the inlined `@font-face` CSS and the preload hints) carry the build's base, so a subpath deploy loads them from `<base>assets/fonts/`.

Google Fonts self-hosting retries the download (4 attempts, waiting 1 s, 3 s and 9 s) inside one 60-second budget for the CSS and all font response bodies; each failed attempt aborts its requests, and a 200 that is not a usable stylesheet (empty body, a proxy's HTML page) counts as a failure. When it still fails, the build fails with a `[Pyreon]` error (the default, `onFetchError: 'error'`): a build that cannot self-host never silently ships HTML that sends every visitor's IP address to Google. The error names the fixes: build again with network access, vendor the font files (`.woff2` in `public/fonts/`, declared as `font: { local: [...] }`), or opt in to the CDN with `onFetchError: 'fallback'` (warn and link the CDN, the default up to 0.55), `selfHost: false`, or `PYREON_FONT_FETCH_ERROR=fallback` in the build environment (an explicit option wins). Completed downloads are cached in `node_modules/.cache/zero-fonts`, which a fresh `bun install`, a new CI runner or a new Docker layer does not keep: set `PYREON_FONT_CACHE_DIR` to a directory your CI caches. `zero dev` never downloads: it links the Google CDN, so the dev browser does contact Google.

## Vite plugins (server-only)

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero, { aiPlugin, faviconPlugin, iconsPlugin, ogImagePlugin, seoPlugin } from '@pyreon/zero/server'

const plugins = [
  pyreon(),
  zero({ /* ... */ }),
  iconsPlugin({
    sets: {
      ui: { dir: './src/icons/ui' },
      brand: { dir: './src/icons/brand', mode: 'image' },
    },
  }),
  faviconPlugin({ source: './src/favicon.svg' }),
  ogImagePlugin({ templates: [{ name: 'default', background: './src/assets/og-background.jpg' }] }),
  seoPlugin({ sitemap: { origin: 'https://example.com', useSsgPaths: true }, robots: {} }),
  // writes llms.txt, llms-full.txt and the AI plugin manifest
  aiPlugin({ name: 'My app', description: 'What the app does', origin: 'https://example.com' }),
]

export default { plugins }
```

## Deploy adapters

```ts
import { vercelAdapter, cloudflareAdapter, netlifyAdapter, nodeAdapter, bunAdapter, staticAdapter } from '@pyreon/zero/server'

zero({ adapter: vercelAdapter() })
// or by string id:
zero({ adapter: 'cloudflare' })
```

Each adapter writes its own platform config (`.vercel/output/config.json`, `_routes.json`, `netlify.toml`, etc.) during `closeBundle`. Adapters with revalidation support (`vercel` / `cloudflare` / `netlify`) implement `Adapter.revalidate(path)` — pair with `vercelRevalidateHandler` for the canonical webhook scaffold.

## Server middleware

```ts
// src/entry-server.ts
import { routes } from 'virtual:zero/routes'
import { createServer } from '@pyreon/zero/server'
import { cspMiddleware, useNonce } from '@pyreon/zero/csp'
import { loggerMiddleware } from '@pyreon/zero/logger'
import { corsMiddleware } from '@pyreon/zero/cors'
import { rateLimitMiddleware } from '@pyreon/zero/rate-limit'
import { compressionMiddleware } from '@pyreon/zero/compression'

export default createServer({
  routes,
  middleware: [
    loggerMiddleware(),
    corsMiddleware({ origin: 'https://app.example.com' }),
    rateLimitMiddleware({ max: 100, window: 60 }), // 100 requests in 60 seconds per visitor; behind one proxy add trustProxy: true
    cspMiddleware({ directives: { scriptSrc: ["'self'", "'nonce'"] } }), // read the nonce with useNonce()
    compressionMiddleware(),
  ],
})
```

`corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` put their headers on every answer of the request, an API route's own `Response` included (its errors, redirects and the 500 of a throwing handler); a header the answer sets itself wins, and an answer with its own `Access-Control-Allow-Origin` handles CORS itself. They go on a copy, never on the `Response` object the route returned. `corsMiddleware({ credentials: true })` needs `origin` as a list or a predicate (with `'*'` it throws).

Middleware and the router see the same path: runs of `/` and encoded letters or digits are reduced before the first middleware runs (a `GET` of a page is redirected with a `308`), and for a request that acts for a page (a server action, an OG image, a server-island fragment) middleware runs for its own URL and then for that page, so a rule on either path holds; `requestUrl(ctx)` is the URL it was sent to. Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run for the second URL; `oncePerRequest(middleware)` runs one that uses something up once.

On a client navigation's data request (`/_pyreon/data?path=<page>`), middleware sees the page's URL in `ctx.url` (`dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server` tell it apart; the built-in rate limiter, logger and endpoint middleware use them), and whatever it answers reaches the router as JSON: a redirect becomes a client navigation (or a document load for another origin or a path outside `base`), anything else (`401`, `403`, `429`) a document load of the page, with its status kept. A full page load still gets the middleware's own response. The loader's `request` there counts as the visitor's own: `getSession({ request })` and `isPreview({ request })` work as on a page load, and cookies set during the data request (a session write) are sent with its answer.

`compressionMiddleware()` compresses every response `createServer` returns (SSR pages, streamed chunk by chunk, API routes, server-sent events, ISR hits) with the best of `br` / `zstd` / `gzip` the client accepts, adds `Vary: Accept-Encoding`, and skips `HEAD`, bodiless and already-encoded responses, `Cache-Control: no-transform`, 206s, non-text types and bodies under `threshold` (1 KiB). It stands down on Vercel, Netlify, Cloudflare and Deno, whose platforms compress. Use `filter` to skip responses that reflect a secret (CSRF token, session-bound value) next to attacker-controlled input (BREACH). The node and bun adapters can also precompress the client build (`nodeAdapter({ precompress: true })`, opt-in: `.br` / `.gz` siblings, larger output, longer build). Up to 0.55.0 the middleware compressed nothing.

## i18n routing

```ts
zero({
  i18n: { locales: ['en', 'de', 'cs'], defaultLocale: 'en', strategy: 'prefix-except-default' },
})
```

Routes are duplicated per locale at build time. `prefix-except-default` keeps the default locale unprefixed (`/about`) and prefixes others (`/de/about`); `prefix` prefixes every locale including the default. Loader context + sitemap hreflang siblings + per-locale `_404.tsx` all compose automatically.

The same config negotiates the locale at the site root, in `zero dev` and in the production server alike (one step of the shared request pipeline): a visitor landing on `/` is redirected (302) to `/<locale>/` when the `locale` cookie (`cookieName`; it wins) or `Accept-Language` picks a locale not served at the root. Only a GET/HEAD document request for the root is redirected (no deep links, assets or data requests; a prefetch of `/` is redirected like the navigation it stands for), the redirect is `private, no-store` with `Vary: Accept-Language, Cookie`, and the root page itself never gets shared-cache permission, so no CDN pins one visitor's locale; the in-process ISR cache sits after the negotiation. `detectLocale: false` turns it off. Static deploys have no server to negotiate: `/` serves the default locale. `i18nRouting()` is a deprecated no-op (up to 0.56 the redirect existed only in dev).

## Subpath exports (server-only)

| Subpath                       | Notes                                                                                |
|-------------------------------|--------------------------------------------------------------------------------------|
| `@pyreon/zero/server`         | `createServer`, `createApp`, `createISRHandler`, adapters, plugins, `vercelRevalidateHandler` |
| `@pyreon/zero/client`         | `startClient`, `hydrateIslands*` re-exports                                          |
| `@pyreon/zero/client-lazy`    | `startClientLazy` — the app behind a dynamic import, for apps with islands-only pages |
| `@pyreon/zero/config`         | `defineConfig`, `resolveConfig`                                                      |
| `@pyreon/zero/env`            | `validateEnv`, `publicEnv`, `schema`                                                 |
| `@pyreon/zero/middleware`     | Generic `Middleware` helpers                                                         |
| `@pyreon/zero/testing`        | `createTestContext`, `testMiddleware`, `createTestApiServer`                         |

The main entry (`@pyreon/zero`) re-exports browser-safe pieces only — components, theme, i18n helpers. Server APIs are **not exported from the main entry at all** — import each from its subpath. Importing one from `@pyreon/zero` is a structural compile error (`TS2305: '@pyreon/zero' has no exported member '<name>'`), and no server-only code reaches the client bundle.

## Gotchas

- PWA runtime navigation caching requires explicit `Cache-Control: public` HTML without private/no-store/no-cache directives, state-dependent `Vary`, or CSP nonces. Private/session/preview pages stay out of the offline runtime cache. Activation removes the legacy runtime store; prerendered public pages remain available offline.

- `@pyreon/zero` ≠ `@pyreon/zero/server` — the main entry is client-safe. Server plugins (`faviconPlugin`, `seoPlugin`, `createServer`) MUST be imported from `/server` (or `/favicon`, `/config`, …). They are not exported from the main entry, so importing one from `@pyreon/zero` is a structural compile error (`TS2305`).
- Expecting a session `cacheKey` to cache a personalized ISR page — a page whose render reads the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session) is never stored under any key. Gate in route middleware and keep the page the same for everyone, or use `mode: 'ssr'` for it.
- `_404.tsx` rendered HTML is emitted by SSG, but **static hosts must be configured to serve it** for unmatched URLs (most managed hosts do this by convention; bare S3 / nginx / Caddy need explicit per-locale `try_files` / `[[redirects]]`).
- `getStaticPaths` / `revalidate` literal-extraction skips re-exports + non-literal expressions. Inline the value (`export const revalidate = 60`), don't reference a const.
- `sharp` is optional. Without it, `imagePlugin` falls back to a soft warning in dev and a HARD `vite build` error in prod (never silently ships an image-broken site).
- Never pass `layout` to `startClient` when using fs-router's `_layout.tsx` convention — the route tree already wraps every page in the layout, and the explicit option double-mounts.

## Documentation

Full docs: [pyreon.dev/docs/zero](https://pyreon.dev/docs/zero) (or `docs/src/content/docs/zero.md` in this repo).

SSG-specific guide: [pyreon.dev/docs/ssg](https://pyreon.dev/docs/ssg).

## License

MIT

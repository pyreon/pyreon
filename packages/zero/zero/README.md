# @pyreon/zero

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction).

Zero-config full-stack meta-framework — file-system routing, SSR/SSG/ISR/SPA, deploy adapters.

`@pyreon/zero` wraps `@pyreon/server` + `@pyreon/router` + `@pyreon/head` + `@pyreon/vite-plugin` into a single Vite plugin and a conventions-based project layout: `src/routes/` is the route tree (`[param]`, `[...catchAll]`, `_layout`, `_404`, `_loading`, `_error`, `(groups)`), per-file `export const { loader, meta, middleware, getStaticPaths, revalidate, renderMode }` opts into capabilities, and `mode: 'ssr' | 'ssg' | 'isr' | 'spa'` picks the rendering strategy. Production builds run through one of seven deploy adapters (Vercel / Cloudflare Pages / Netlify / Node / Bun / Deno / static). The main entry is **client-safe**; server-only APIs live at `@pyreon/zero/server`.

Highlights:

- **Streaming** — `ssr: { mode: 'stream' }` sends the shell first and each Suspense boundary when it is ready. Without it, a page is sent when it is complete.
- **Server islands** — `serverIsland()` puts per-request server-rendered holes inside a cacheable page (fragment endpoint + no-JS fallback + opt-in fragment caching).
- **Server loaders** — a `.server.{ts,tsx,js,jsx}` sibling next to a route file is a server-only data loader (never ships to the client; single-fetch on client navigations). Layouts can't have them — put per-request layout data in a page serverLoader or middleware locals.
- **Per-route `renderMode`** — any route opts out of the global mode (`export const renderMode = 'ssg'`).
- **Islands-only pages** — `export const hydrate = 'islands'` on a route or `_layout` ships the page as static HTML plus its `island()`s: no router, no route code, no loader-data blob in the browser. Use `startClientLazy` from `@pyreon/zero/client-lazy` so the app never downloads on those pages.
- **SSG delivery polish** — `ssg: { speculationRules, viewTransitions, cssMode: 'asset', earlyHints }` tune how prerendered pages ship.
- **Dev error overlay** — in `vite dev`, an SSR, loader or middleware error, or a reported hydration mismatch, opens an overlay with the route and phase, the source file and lines around the error (with **Open in editor**), the diagnose-catalog fix when one matches, a dimmed-library stack and **Copy for your AI assistant**. Nothing of it reaches a build.
- **Runtime ISR with tags + persistence** — `isr.tagsForRequest` + `server.revalidateTag(tag)` for group invalidation; `createFsStore(dir)` persists the cache across restarts.

## Install

```bash
bun add @pyreon/zero
bun add -D vite
```

`vite` (`^8.3.8`) is a required peer dependency: Zero builds with your app's Vite, so the app declares it, and `devDependencies` is enough because nothing Zero loads at runtime imports Vite.

`sharp` is an optional peer dep — install it (`bun add -D sharp`) only if you use `imagePlugin` / `faviconPlugin` / `ogImagePlugin`. A route that exports `og` needs it on the server too, so install it there with `bun add sharp`.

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
        <Link to="/">Home</Link>
        <Link to="/posts">Posts</Link>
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
| `src/routes/_loading.tsx`  | Shown while the code of a page loads; during a `loader` the page before stays |
| `src/routes/(group)/x.tsx` | `/x` — group prefix is stripped from the URL                      |
| `src/routes/api/*.ts`      | API routes — `export function GET / POST / PUT / DELETE / …`      |

Each route file may also export `loader`, `meta`, `middleware`, `guard`, `getStaticPaths`, `revalidate`, `renderMode`, `hydrate` and `search` (a schema for the query of the address: the loader gets its result as `search`, the component reads it with `useSearch()`; a lazy page's is loaded with the page during the navigation, so it stays in the page chunk). The browser's copy of a route file has no `middleware`, `getStaticPaths` and `og`, nor the imports only they used, so a gate may import server code.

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
/// <reference types="@pyreon/zero/islands-registry" />
import { startClientLazy } from '@pyreon/zero/client-lazy'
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

export const loader = ({ params }) => fetchPost(params.slug)
export default function Post() { /* ... */ }
```

SSG features (all on by default; opt out via `ssg: { ... }`):

- `_404.tsx` → `dist/404.html` (per-locale variants if i18n configured)
- Loader-thrown `redirect()` → `dist/_redirects` (Netlify/Cloudflare) + `_redirects.json` (Vercel)
- Sitemap auto-emit (via `seoPlugin({ sitemap: { useSsgPaths: true } })`)
- Concurrent rendering (`ssg.concurrency`, default 4) + per-path `onProgress` callbacks
- A page that fails to prerender fails the build, after the other pages are written; `ssg.onPathError` can supply a page to publish instead. With a server (`mode: 'ssr'` / `'isr'`) the build goes on, and the server renders the page
- Path-collision detection (loud build failure on duplicate URLs)

## ISR

```ts
zero({ mode: 'isr', isr: { revalidate: 60, maxEntries: 1000 } })
```

In-memory LRU SSR cache with TTL revalidation. **A route that declares a `search` is keyed on its path and what that `search` reads of the query**: parameters it does not know, defaults and other spellings make no page of their own, and an address it refuses is not stored. **Any other route is keyed on `url.pathname + url.search`.** Cookies / auth headers are not in the key, and a credentialed request is not cached under it. A page whose render reads the visitor (a loader's `ctx.request`, `currentRequest()`, `useCookie`, the session, `ctx.locals`) is never cached under ANY key, a `cacheKey` function included: gate on the visitor in route middleware so the page itself stays the same for everyone, or serve it with `mode: 'ssr'`.

Every page leaves as `private, no-cache` by default; the in-process cache still stores and serves ISR pages (the label is applied after the store decision). When the request had a cookie the page also says `Vary: Cookie`, so that a browser going back asks again once the cookies changed. Handing pages to a CDN is opt-in: `isr: { sharedCache: { staleWhileRevalidate?: number } }`. A CDN copy is served WITHOUT running app or route middleware, so zero refuses it whenever route middleware ran, the request carried Cookie/Authorization, it is per-visitor, the response sets or varies on a cookie, the app set its own cache header, or a `cacheKey` function keys the page; it cannot see app-wide middleware gating by an IP, API key or geo header (it warns when `sharedCache` meets app-wide middleware). Granted pages get `public, max-age=0, s-maxage=<time left>`; a CDN copy is at most `revalidate + staleWhileRevalidate` s old and `revalidateTag` does not reach it. `revalidate` (app-wide or a route's `export const revalidate`, which wins) has one meaning: `N` seconds, `0` = never cached, `false` = until revalidated. `cacheMiddleware` only applies explicit per-path `rules`.

Tag-based invalidation + persistence: `isr.tagsForRequest(req) => string[]` records tags at cache-set time and `server.revalidateTag(tag)`, a method of what `createServer` returns, drops every entry carrying the tag (`revalidateNow(page)`, for one address, and `revalidateAll()` are there too); `createFsStore(dir, { maxEntries })` (from `@pyreon/zero/server`) persists entries + their tags across restarts on single-box node/bun deploys (multi-instance still wants a Redis/KV `store`). Like the memory store it keeps at most `maxEntries` entries (default `1000`), evicting the least recently used first, and the cap holds across restarts. On a route without a `search` every distinct query string is its own entry, so give a page that reads its query a `search`, and an app that ignores queries `cacheKey: 'path-only'`. Pages of addresses with a query take at most a fifth of `maxEntries` in any store; a query over 512 characters is rendered and not stored.

A stored page (ISR, SSG, `prerender`) is rendered from exactly what its key says: parameters the key does not tell apart are not in the address while it renders. In the browser such a page hydrates as it was rendered and then goes to the visitor's own address, so a prerendered `/orders` opened at `?page=3` ends on page 3.

## Built-in components

```tsx
import { Image, OptimizedImage, NoOptimize, Link, Script, Meta, Icon, createIcon, createNamedIcon, ColorModeToggle } from '@pyreon/zero'
import hero from './hero.jpg?optimize'

<Image src={hero} alt="Hero" priority />                  {/* bi-modal: ?optimize descriptor… */}
<Image src="/remote.jpg" alt="" width={1200} height={600} /> {/* …or a runtime URL (w+h required) */}
<OptimizedImage source={hero} alt="Hero" />               {/* whole descriptor in one prop */}
<NoOptimize><Image src={logo} alt="Logo" /></NoOptimize>  {/* subtree opt-out → bare <img> */}
<Link to="/about" prefetch="viewport">About</Link>
<Script strategy="afterInteractive" src="https://analytics.example.com/script.js" />
<Meta title="..." description="..." />
<Icon as={MyIconSvgComponent} />          {/* loaded via `?component` */}
<ColorModeToggle />                            {/* light/dark/system mode */}
```

`<Image>` is **bi-modal** — `src` takes a `?optimize` descriptor (dims/srcset/formats inferred) OR a runtime string URL (`width`+`height` then required, to prevent CLS); the `optimize` prop and `<NoOptimize>` boundary opt individual images / subtrees out. Built on `imagePlugin` (build-time WebP/AVIF + blur/color placeholders). `<Link>` (also `useLink`) is the link of `@pyreon/router`: it takes `to`, intercepts only internal navigations, prefetches on `hover` / `viewport`, and renders an internal path with the router base (`/about` → `/blog/about` under `base: '/blog/'`). `<Meta>` writes via `@pyreon/head`.

**Base path.** Set it once: `zero({ base: '/blog/' })`, or the Vite way (`vite build --base /blog/`, `base` in `vite.config.ts`, or `build({ base })`). An explicit `zero({ base })` wins; without it Vite's base applies; with neither it is `/`. zero keeps two bases: the **route base** (the `href` of every `<Link>`, `__ZERO_BASE__`, the server's routing, the PWA scope — always a path, so a CDN or `./` Vite base leaves it `/`) and the **asset base** (Vite's resolved base, which may be a CDN URL: chunks, SSG modulepreloads, CSS assets, OG images, self-hosted fonts). A relative `./` base is only supported with `mode: 'spa'`; other modes stop the build with the fix. `zero({ base })` itself must be a root-relative path — a CDN URL or `./` belongs in `vite.config.base`. With a CDN Vite base, dev serves under the URL's path while the build routes at `/` (Vite's dev behaviour). `dist/` stays unprefixed — the host mounts it at the base.

**Resource hints & fonts.** `usePreconnect` / `useDnsPrefetch` / `usePreload` emit typed `<link rel>` hints; `usePreloadFont(href)` preloads a critical font; the `?font` import (`import Inter from './Inter.woff2?font'`) auto-emits an `@font-face` + hashed-URL descriptor. See [Images and fonts](https://pyreon.dev/docs/images-and-fonts).

Self-hosted font URLs (the inlined `@font-face` CSS and the preload hints) carry the build's base, so a subpath deploy loads them from `<base>assets/fonts/`.

Google Fonts self-hosting retries the download (4 attempts, waiting 1 s, 3 s and 9 s) inside one 60-second budget for the CSS and all font response bodies; each failed attempt aborts its requests, and a 200 that is not a usable stylesheet (empty body, a proxy's HTML page) counts as a failure. When it still fails, the build fails with a `[Pyreon]` error (the default, `onFetchError: 'error'`): a build that cannot self-host never silently ships HTML that sends every visitor's IP address to Google. The error names the fixes: build again with network access, vendor the font files (`.woff2` in `public/fonts/`, declared as `font: { local: [...] }`), or opt in to the CDN with `onFetchError: 'fallback'` (warn and link the CDN), `selfHost: false`, or `PYREON_FONT_FETCH_ERROR=fallback` in the build environment (an explicit option wins). Completed downloads are cached in `node_modules/.cache/zero-fonts`, which a fresh `bun install`, a new CI runner or a new Docker layer does not keep: set `PYREON_FONT_CACHE_DIR` to a directory your CI caches. `zero dev` never downloads: it links the Google CDN, so the dev browser does contact Google.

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

Each adapter writes its own platform config (`.vercel/output/config.json`, `_routes.json`, `netlify.toml`, etc.) during `closeBundle`. Adapters with revalidation support (`vercel` / `cloudflare` / `netlify`) implement `Adapter.revalidate(path)`. `revalidateHandler` is the API route for a webhook that says "this page has changed".

## Security headers and compression

Both are on by default. Every answer (pages, API routes, redirects, errors, static files) carries `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY` and a baseline CSP that restricts no script or style; production answers to https requests add `Strict-Transport-Security`. A header the app or the host's own file sets wins.

```ts
zero({
  security: {
    frame: 'same-origin', // X-Frame-Options and CSP frame-ancestors together
    csp: { directives: { formAction: ["'self'", 'https://checkout.example'] } },
    headers: { 'Referrer-Policy': 'no-referrer' },
  },
  routeRules: { '/embed/**': { frame: ['https://partner.example'] } }, // framing for some paths
  compression: { threshold: 2048 },
})
```

`security: false` and `compression: false` turn them off. The build writes the headers of static files into `_headers` (Cloudflare, Netlify, static hosts) or the Vercel output, and prints the nginx and Caddy lines for the `static` adapter.

Compression picks the best of `br` / `zstd` / `gzip` the client accepts, for every response `createServer` returns (streamed pages chunk by chunk), adds `Vary: Accept-Encoding`, and skips `HEAD`, bodiless, already encoded and partial responses, `Cache-Control: no-transform`, non-text types and bodies under `threshold` (1 KiB). The node and bun builds also write `.br` / `.gz` siblings of static text files (`nodeAdapter({ precompress: false })` turns only that off). It stands down on Vercel, Netlify, Cloudflare and Deno, whose platforms compress. A `filter` for the answers that must not be compressed goes in the server entry: `createServer({ config: { compression: { filter } } })`.

`securityHeaders()` and `compressionMiddleware()` do the same as middleware for a plain `@pyreon/server` `createHandler`; in `createServer`'s `middleware` list they are an error in development.

## Server middleware

```ts
// src/entry-server.ts
import { routes } from 'virtual:zero/routes'
import { createServer } from '@pyreon/zero/server'
import { cspMiddleware, useNonce } from '@pyreon/zero/csp'
import { loggerMiddleware } from '@pyreon/zero/logger'
import { corsMiddleware } from '@pyreon/zero/cors'
import { rateLimitMiddleware } from '@pyreon/zero/rate-limit'

export default createServer({
  routes,
  middleware: [
    loggerMiddleware(),
    corsMiddleware({ origin: 'https://app.example.com' }),
    rateLimitMiddleware({ max: 100, windowMs: 60_000 }), // 100 requests in 60 seconds per visitor; behind one proxy add trustProxy: true
    cspMiddleware({ directives: { scriptSrc: ["'self'", "'nonce'"] } }), // read the nonce with useNonce()
  ],
})
```

`corsMiddleware`, `varyEncoding` and `rateLimitMiddleware` put their headers on every answer of the request, an API route's own `Response` included (its errors, redirects and the 500 of a throwing handler); a header the answer sets itself wins, and an answer with its own `Access-Control-Allow-Origin` handles CORS itself. They go on a copy, never on the `Response` object the route returned. `corsMiddleware({ credentials: true })` needs `origin` as a list or a predicate (with `'*'` it throws).

Middleware and the router see the same path: runs of `/` and encoded letters or digits are reduced before the first middleware runs (a `GET` of a page is redirected with a `308`), and for a request that acts for a page (a server action, an OG image, a server-island fragment) middleware runs for its own URL and then for that page, so a rule on either path holds; `requestUrl(ctx)` is the URL it was sent to. Only the first middleware that reads `ctx.url` or `ctx.path`, and those after it, run for the second URL; `oncePerRequest(middleware)` runs one that uses something up once.

A click on a page whose route file or layout has `middleware` runs it, as a page load does: the router makes one request before it shows the page (the one that also brings the data of a server loader).

On a client navigation's data request (`/_pyreon/data?path=<page>`), middleware sees the page's URL in `ctx.url` (`dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server` tell it apart; the built-in rate limiter, logger and endpoint middleware use them), and whatever it answers reaches the router as JSON: a redirect becomes a client navigation (or a document load for another origin or a path outside `base`), anything else (`401`, `403`, `429`) a document load of the page, with its status kept. A full page load still gets the middleware's own response. The loader's `request` there counts as the visitor's own: `getSession({ request })` and `isPreview({ request })` work as on a page load, and cookies set during the data request (a session write) are sent with its answer.

## Signing out

```ts
import { redirect } from '@pyreon/router'
import { defineAction } from '@pyreon/zero/actions'
import { getSession } from '@pyreon/zero/session'

export const signOut = defineAction(async ({ request }) => {
  await getSession({ request }).destroy()
  throw redirect('/login')
})
```

`destroy()` ends the session, and the browser then clears everything that belonged to the user (`resetScope('user')` from `@pyreon/reactivity`) before it follows the redirect, in every open tab. A form without JavaScript, a link to a route whose loader signs out, and an API route the app calls itself work the same way.

## i18n routing

```ts
zero({
  i18n: { locales: ['en', 'de', 'cs'], defaultLocale: 'en', strategy: 'prefix-except-default' },
})
```

Routes are duplicated per locale at build time. `prefix-except-default` keeps the default locale unprefixed (`/about`) and prefixes others (`/de/about`); `prefix` prefixes every locale including the default. Loader context + sitemap hreflang siblings + per-locale `_404.tsx` all compose automatically.

The same config negotiates the locale at the site root, in `zero dev` and in the production server alike (one step of the shared request pipeline): a visitor landing on `/` is redirected (302) to `/<locale>/` when the `locale` cookie (`cookieName`; it wins) or `Accept-Language` picks a locale not served at the root. Only a GET/HEAD document request for the root is redirected (no deep links, assets or data requests; a prefetch of `/` is redirected like the navigation it stands for), the redirect is `private, no-store` with `Vary: Accept-Language, Cookie`, and the root page itself never gets shared-cache permission, so no CDN pins one visitor's locale; the in-process ISR cache sits after the negotiation. `detectLocale: false` turns it off. Static deploys have no server to negotiate: `/` serves the default locale. (Up to 0.56 the redirect existed only in dev, in the since-removed `i18nRouting()` plugin.)

The routed locale is the app's locale: zero provides it as the one locale source (`routeLocale`, a `Signal<string>` whose `set` is `switchLocale`), so `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` follow the URL, and writes `<html lang dir>` from it. Bind i18n to it once, at module level (safe on the server: while a page renders, every read is that request's URL), and switch with `switchLocale(tag)`, which accepts only a configured locale (it rejects for any other), navigates, and stores the choice in the cookie (`SameSite=Lax`, `Secure` on https) once it has arrived:

```ts
import { createI18n } from '@pyreon/i18n'
import { routeLocale, switchLocale } from '@pyreon/zero'

export const i18n = createI18n({ locale: routeLocale, messages: { en, de }, fallbackLocale: 'en' })

switchLocale('de') // cookie + navigation to /de/<same page>
```

In a route loader, take the locale from `ctx.path`: a loader runs before its page and outside every component, so `useLocale()` and a bound `t()` do not answer for that page there.

```ts
export const loader = async ({ path }: LoaderContext) => {
  const { locale } = extractLocaleFromPath(path)
  await i18n.loadNamespace('shop', locale)

  return null
}
```

zero provides the locale, not a time zone: provide one (`provideTimeZone` from `@pyreon/ambient`), or dates can differ between the server and the browser.

## Subpath exports (server-only)

| Subpath                       | Notes                                                                                |
|-------------------------------|--------------------------------------------------------------------------------------|
| `@pyreon/zero/server`         | `createServer`, `createApp`, `createISRHandler`, adapters, plugins, `revalidateHandler` |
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
- A route's `revalidate` is a plain number or `false`, written in the route file: `export const revalidate = 60`. Zero reads it without running the file, so a constant, a calculation or a re-export stops the build with an error that names the route.
- `sharp` is optional. Without it, `imagePlugin` falls back to a soft warning in dev and a HARD `vite build` error in prod (never silently ships an image-broken site).
- Never pass `layout` to `startClient` when using fs-router's `_layout.tsx` convention — the route tree already wraps every page in the layout, and the explicit option double-mounts.

## Documentation

Full docs: [pyreon.dev/docs/zero](https://pyreon.dev/docs/zero) (or `docs/src/content/docs/zero.md` in this repo).

SSG-specific guide: [pyreon.dev/docs/ssg](https://pyreon.dev/docs/ssg).

## License

MIT

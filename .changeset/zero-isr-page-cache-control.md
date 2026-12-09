---
'@pyreon/zero': minor
'@pyreon/create-zero': patch
---

ISR pages are cached again in scaffolded apps: a page's `Cache-Control` now comes from its render mode (#5083).

Behaviour changes:

- Every page `createServer` answers now leaves as `private, no-cache` (it had no `Cache-Control`). The in-process ISR cache still stores and serves ISR pages: the label is applied on the way out, after the store decision. A `Cache-Control` the page or middleware sets wins. Non-HTML answers (feeds, streams, JSON, redirects) are left as they are.
- New opt-in `isr.sharedCache: { staleWhileRevalidate?: number }` lets a CDN keep ISR pages: `public, max-age=0, s-maxage=<time left of the window>` only for a page the cache served fresh or stored, under a URL-derived key, for a request without Cookie/Authorization, for which no route middleware ran, not per-visitor, with no Set-Cookie / Vary on Cookie|Authorization|* and no app cache header. A CDN copy is served without running middleware: zero warns at build and at server start when `sharedCache` meets app-wide middleware it cannot see into. `revalidateTag` / `revalidateNow` do not reach a CDN.
- A `Cache-Control: public` set by MIDDLEWARE no longer lets the in-process cache store a credentialed visitor's page under the default key (only a `public` the page sets does); before, it stored one visitor's page for everyone.
- A route's `export const revalidate` now sets that route's runtime window: `N` seconds, `0` = never cached (rendered every request), `false` = cached until explicitly revalidated. It is inlined into the route record as `meta.revalidate`; the build manifest leaves `0` out.

`cacheMiddleware` (`@pyreon/zero/cache`) no longer sets page or asset headers: its default stamped every page `no-cache`, which the ISR cache refuses, so every app scaffolded with `create-zero --mode isr` (and every ISR route of a scaffolded SSR app) answered `x-isr-cache: BYPASS`. Its immutable-asset branch matched `name.<hex>.js`, a file name Vite never emits, and could not run anyway because the deploy adapters serve assets before the server entry. It now applies only the explicit per-path `rules` you pass; the `pages`, `immutable`, `static` and `staleWhileRevalidate` options are removed (passing one warns and is ignored). The create-zero template and the example apps drop `cacheMiddleware(...)` from `src/entry-server.ts`.

Upgrade: manual — remove `cacheMiddleware({ staleWhileRevalidate: 120 })` (or any `pages` / `immutable` / `static` / `staleWhileRevalidate` option) from `src/entry-server.ts`; keep only `rules` overrides. Pages are now `private, no-cache` by default: to let a CDN keep ISR pages add `isr: { sharedCache: {} }` after checking your app-wide middleware (see the ISR docs). A route `export const revalidate = 0` now means "never cached".

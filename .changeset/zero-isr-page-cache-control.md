---
'@pyreon/zero': minor
'@pyreon/create-zero': patch
---

ISR pages are cached again in scaffolded apps: a page's `Cache-Control` now comes from its render mode (#5083).

Behaviour change in the default response headers of `createServer`:

- A page the ISR cache serves or stores (`mode: 'isr'`, a `routeRules` / `renderMode` ISR route) now leaves the server as `Cache-Control: public, max-age=0, s-maxage=<isr.revalidate>, stale-while-revalidate=<isr.revalidate>` on every MISS, HIT and STALE, so a CDN in front shares it for the same window. A render the cache refuses (`x-isr-cache: BYPASS`) does not get it.
- Every other server-rendered HTML page (SSR routes, the SPA shell, 404s) now leaves as `private, no-cache` instead of with no `Cache-Control`.
- A `Cache-Control` your middleware or render sets still wins, and a per-visitor request still leaves with no shared-cache permission.

`cacheMiddleware` (`@pyreon/zero/cache`) no longer sets page or asset headers: its default stamped every page `no-cache`, which the ISR cache refuses, so every app scaffolded with `create-zero --mode isr` (and every ISR route of a scaffolded SSR app) answered `x-isr-cache: BYPASS`. Its immutable-asset branch matched `name.<hex>.js`, a file name Vite never emits, and could not run anyway because the deploy adapters serve assets before the server entry. It now applies only the explicit per-path `rules` you pass; the `pages`, `immutable`, `static` and `staleWhileRevalidate` options are removed (passing one warns and is ignored). The create-zero template and the example apps drop `cacheMiddleware(...)` from `src/entry-server.ts`.

Upgrade: manual — remove `cacheMiddleware({ staleWhileRevalidate: 120 })` (or any `pages` / `immutable` / `static` / `staleWhileRevalidate` option) from `src/entry-server.ts`; keep only `rules` overrides. If you invalidate ISR on demand (`revalidateTag`), note that a CDN now keeps pages for up to `isr.revalidate` seconds; set `Cache-Control: public, max-age=0, must-revalidate` from middleware to keep it revalidating every request.

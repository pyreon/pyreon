---
'@pyreon/zero': minor
'@pyreon/create-zero': patch
---

ISR pages are cached again in scaffolded apps: a page's `Cache-Control` now comes from its render mode (#5083).

Behaviour change in the default response headers of `createServer`. A page's `Cache-Control` is now decided once, on the final response:

- `public, max-age=0, s-maxage=<time left of the window>` only when the ISR cache served the page fresh (HIT) or stored it (MISS), under a URL-derived key (the default or `'path-only'`, never a `cacheKey` function), for a request without `Cookie` / `Authorization`, not per-visitor, with no `Set-Cookie` and no `Vary` on `Cookie` / `Authorization` / `*` in the final response, and no `Cache-Control` set by the app. A STALE answer gets no shared window. This holds for `mode: 'isr'`, per-route ISR, and a `createISRHandler(createServer(...))` around it.
- Every other page response (SSR routes, BYPASS, credentialed visitors, errors, 404s, middleware redirects) is `private, no-cache` instead of having no `Cache-Control`. The SPA shell is `no-cache`.
- New `isr.sharedStaleWhileRevalidate` (seconds, default `0`) adds `stale-while-revalidate` for a CDN. A page that signs server islands is shared at most until half the signatures' lifetime is gone. A CDN copy is therefore at most `revalidate + sharedStaleWhileRevalidate` seconds old; `revalidateTag` / `revalidateNow` do not purge a CDN.
- A route's own `export const revalidate = N` (a number literal) now sets its in-process window and its shared window (it is inlined into the route record as `meta.revalidate`); before, only `isr.revalidate` applied at runtime.

`cacheMiddleware` (`@pyreon/zero/cache`) no longer sets page or asset headers: its default stamped every page `no-cache`, which the ISR cache refuses, so every app scaffolded with `create-zero --mode isr` (and every ISR route of a scaffolded SSR app) answered `x-isr-cache: BYPASS`. Its immutable-asset branch matched `name.<hex>.js`, a file name Vite never emits, and could not run anyway because the deploy adapters serve assets before the server entry. It now applies only the explicit per-path `rules` you pass; the `pages`, `immutable`, `static` and `staleWhileRevalidate` options are removed (passing one warns and is ignored). The create-zero template and the example apps drop `cacheMiddleware(...)` from `src/entry-server.ts`.

Upgrade: manual — remove `cacheMiddleware({ staleWhileRevalidate: 120 })` (or any `pages` / `immutable` / `static` / `staleWhileRevalidate` option) from `src/entry-server.ts`; keep only `rules` overrides. If you invalidate ISR on demand (`revalidateTag`), note that a CDN may now keep a page for up to `revalidate + sharedStaleWhileRevalidate` seconds; set `Cache-Control: public, max-age=0, must-revalidate` from middleware to keep it revalidating every request.

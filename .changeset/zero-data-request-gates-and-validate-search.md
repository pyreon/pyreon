---
"@pyreon/zero": minor
---

A gate on a client navigation redirects the client, and `export const validateSearch` reaches the route record (#5084, #5085).

**Fixed (#5084).** Every client navigation to a route with a server loader fetches `/_pyreon/data?path=<page>`, and the page's middleware runs on it first. A gate's `302` (`requireUser({ redirectTo })` on a `_layout`, or any app middleware redirect) was followed by `fetch` to the login page's HTML and the navigation failed with `Unexpected token '<'`; `requireUser`'s `next=` named the internal endpoint (`/login?next=/_pyreon/data?path=%2Fdash`); a `401`/`403` showed "data endpoint returned HTTP 401" in the route error boundary. Now, on a data request:

- app-wide and route middleware see the PAGE's URL in `ctx.url` / `ctx.path` (the base plus the normalised target), as on a full page load of that page. `next=`, locale and trailing-slash redirects and path-scoped rules (`if (ctx.url.pathname.startsWith('/admin'))`, which never ran for `/admin`'s data before) behave the same on client navigations. New in `@pyreon/zero/server`: `dataRequestOf(ctx)` returns `{ endpointUrl, page }` for a data request (else `null`) and `requestUrl(ctx)` is the URL the request was sent to;
- the built-in middleware that match by path use them: `rateLimitMiddleware` applies an `include` / `exclude` rule matching either the page or the endpoint path (`include: ['/_pyreon/*']` keeps limiting data requests), `loggerMiddleware` logs the endpoint URL, and the SEO, preview and web-vitals endpoints answer only their own URL;
- a middleware redirect becomes `{ redirect: { to, status } }` (HTTP 200): a client navigation for a target on this origin under `base`, a document load for any other. A target or query parameter naming the data endpoint is rewritten to the page (the rest of the query keeps its encoding); a non-`http(s)` target is not followed;
- any other middleware answer becomes `{ document: true }` with its 4xx/5xx status kept: the client loads the page as a document and shows the same answer a full page load gets (never the URL already on screen, so a cold start cannot reload in a loop);
- the envelope is `Cache-Control: private, no-store` and keeps the middleware's other headers (`Set-Cookie`);
- the data endpoint answers `HEAD` like `GET` without a body (it answered 405).

A full page load still gets the middleware's own `302` / `401`. There are no `unauthorized()` / `forbidden()` loader helpers: refusing middleware is enough to make client and full-page navigation agree.

**Fixed (#5085).** `export const validateSearch` in a page or `_layout` file was advertised but never collected, so `useValidatedSearch()` was always `{}` in a file-routed app. It now lands on the record (a layout's applies to its pages). The router calls it while matching, before a lazy page can load, so a lazy page's `validateSearch` is imported from a split module (`<route>?zero-route-export=validateSearch`) holding only it and what it depends on: the declarations and imports it references, plus every top-level statement that reads or changes one of them. The page, its other imports and a stylesheet import stay in the page chunk. A top-level statement or side-effect import the split cannot connect to the validator but cannot prove irrelevant fails the build with an error naming it; re-export the validator from its own module instead (`export { validateSearch } from './search-params'`).

**Behaviour change and what to do instead:**

- App middleware that relied on seeing `/_pyreon/data` in `ctx.url` (to skip or target data requests) now sees the page: use `dataRequestOf(ctx)` or `requestUrl(ctx)`.
- A test or client that expected a raw `302` from `/_pyreon/data` now gets the JSON envelope; a refusing gate's status is unchanged.

Upgrade: manual — app middleware that matched data requests by the `/_pyreon/data` path uses `dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server`; a route whose inline `validateSearch` sits next to unrelated top-level side effects moves it to its own module and re-exports it.

---
"@pyreon/zero": minor
---

A gate on a client navigation redirects the client, and `export const validateSearch` reaches the route record (#5084, #5085).

**Fixed (#5084).** Every client navigation to a route with a server loader fetches `/_pyreon/data?path=<page>`, and the page's middleware runs on it first. A gate's `302` (`requireUser({ redirectTo })` on a `_layout`, or any app middleware redirect) was followed by `fetch` to the login page's HTML and the navigation failed with `Unexpected token '<'`; `requireUser`'s `next=` named the internal endpoint (`/login?next=/_pyreon/data?path=%2Fdash`); a `401`/`403` showed "data endpoint returned HTTP 401" in the route error boundary. Now, on a data request:

- app-wide and route middleware see the PAGE's URL in `ctx.url` / `ctx.path` (the base plus the normalised target), as on a full page load of that page. `next=`, locale and trailing-slash redirects and path-scoped rules (`if (ctx.url.pathname.startsWith('/admin'))`, which never ran for `/admin`'s data before) behave the same on client navigations. New in `@pyreon/zero/server`: `dataRequestOf(ctx)` returns `{ endpointUrl, page }` for a data request (else `null`) and `requestUrl(ctx)` is the URL the request was sent to;
- the built-in middleware that match by path use them: `rateLimitMiddleware` applies an `include` / `exclude` rule matching either the page or the endpoint path (`include: ['/_pyreon/*']` keeps limiting data requests), `loggerMiddleware` logs the endpoint URL, and the SEO, preview and web-vitals endpoints answer only their own URL;
- a middleware redirect becomes `{ redirect: { to, status } }` (HTTP 200): a client navigation for a target on this origin under `base`, a document load for any other. A target or query parameter naming the data endpoint is rewritten to the page (the rest of the query keeps its encoding); a non-`http(s)` target is not followed;
- any other middleware answer becomes `{ document: true }` with its 4xx/5xx status kept: the client loads the page as a document and shows the same answer a full page load gets (never the page already on screen, compared in one canonical form; and a fresh document's cold-start chain never loads a URL this tab loaded that way in the last 30 seconds);
- the envelope is `Cache-Control: private, no-store` and keeps the middleware's other headers (`Set-Cookie`);
- the data endpoint answers `HEAD` like `GET` without a body (it answered 405).

A full page load still gets the middleware's own `302` / `401`. There are no `unauthorized()` / `forbidden()` loader helpers: refusing middleware is enough to make client and full-page navigation agree.

**Fixed (#5085).** `export const validateSearch` in a page or `_layout` file was advertised but never collected, so `useValidatedSearch()` was always `{}` in a file-routed app. It now lands on the record (a layout's applies to its pages). Generated client records with a server loader carry the router's `serverData()` client, so a zero app without server loaders does not bundle it. A lazy page's validator stays in the page's own chunk: the record carries `lazyValidateSearch(() => import(page).then((m) => m.validateSearch))`, which the router loads during the navigation and before an SSR, SSG or hydration render, so the app entry gains only that resolver, the page module runs once as written, and a validator that depends on its module's top-level code gives the same answer on the server and the client. `validateSearch` given only inside the default export (`export default definePage({ validateSearch })`) is reported by the route scan with the named export to write.

**Behaviour change and what to do instead:**

- App middleware that relied on seeing `/_pyreon/data` in `ctx.url` (to skip or target data requests) now sees the page: use `dataRequestOf(ctx)` or `requestUrl(ctx)`.
- A test or client that expected a raw `302` from `/_pyreon/data` now gets the JSON envelope; a refusing gate's status is unchanged.

Upgrade: manual — app middleware that matched data requests by the `/_pyreon/data` path uses `dataRequestOf(ctx)` / `requestUrl(ctx)` from `@pyreon/zero/server`; a route that gives `validateSearch` only inside its default export exports it by name.

**New.** `createApp`, `startClient` and `startClientLazy` take `onError`, forwarded to `createRouter({ onError })`: a loader that throws, a route whose code did not load, a Back/Forward step that threw. Without one, zero wires a default that logs every one of them as `[Pyreon] Navigation to "<path>" failed:` with the error, through `console.error`, in development and production alike. Pass your own to send them to an error tracker. `startClientLazy` also forwards `trailingSlash`, which it dropped. A deep link whose route code fails to load on zero's SPA cold start, or on a page with server markup but no loader data, shows the route's error state and is reported once; a stale chunk there reloads the page once.

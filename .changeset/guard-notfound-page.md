---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': minor
'@pyreon/runtime-server': minor
'@pyreon/compiler': patch
---

A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 (#5114).

The page renders inside the layouts ABOVE the record that denied. It is the page a loader's `notFound()` renders (the deepest `notFoundComponent`, zero's `_404`, inside its layouts), looked up for the deepest layout above the denier whose not-found page sits on layouts above it only, else for `/`. A catch-all route is not chosen.

Before the page shows, its own chain runs from the start, each step with the not-found route as `to` (`to.isNotFound` is `true`), on the server and in the browser alike:

- the route middleware of its layouts;
- the `beforeEnter` of each of its layouts;
- every global guard, except one whose `notFound()` the page answers.

So a layout's middleware and guards run again for the page. The guard that denied contributes nothing to the page: it is not run again for it, and on the server what it wrote before throwing is discarded (the request's stores start over at the denial, then every other step of the page's chain runs again), alike for a route `beforeEnter`, a route middleware and a global guard. So a guard that both loads shared state (a session) and denies leaves the not-found page without that state: load it in an earlier guard or middleware and deny in a later one. In the browser stores are not request-scoped and do not start over: what the denier wrote stays in them, and the steps of the page's chain run a second time, so keep guard and middleware writes idempotent (set a value, do not append). A redirect wins, and another `notFound()` moves the denier up. A cancel refuses the page: the denial stays bare, the server's 404 with `private, no-store` and a cancelled navigation in the browser. A thrown error (sync or async) is the navigation's error, as on any route: the server answers 500 and the browser reports it to `onError`. Nothing of the denied route or below renders, none of its loaders runs, and none of its meta applies. The loaders of the layouts above it do run.

- **Who passes it:** It takes the router option `guardNotFound`. On a server, `guardNotFoundPages()` from the new subpath `@pyreon/router/guard-not-found`. In a browser, `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`, which loads the page selection on the first denial that happens in the browser; hydrating a page the server rendered does not load it. `@pyreon/server` (`createHandler`, and `startClient` lazily) and zero (server render, dev server, data endpoint, and its browser client lazily) pass them for you. A hand-built SPA or SSR setup passes them to `createRouter` itself. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page (a browser router without it still hydrates a page the server sent). The chunk loads with a route chunk's retries. One that still cannot load fails the navigation as a route chunk does: a stale deploy loads the target as a document, any other failure is reported to `onError` and cancels.
- **In the browser** a client navigation renders the page in place: the URL moves as on any navigation, with no document load, in every router mode. The first navigation of a client-rendered app does the same.
- **On the server:**
  - The page answers status 404 with `Cache-Control: private, no-store`.
  - At the denial the request's stores start over, before the page's chain, loaders and render (`guardNotFoundPages()`'s default `onDenial`; pass your own to reset other per-request state; `@pyreon/runtime-server/internal` gains `_resetRequestRegistries`). What the denied route's steps wrote never reaches the page, and the page sends the store state its own chain wrote, as any page does.
  - The loader-data blob carries the path the page was looked up for, and a hydrating browser resolves it with the same resolver.
- **SSG** does not pass the value: a guard-denied path is still not prerendered.
- **The data endpoint** answers 404 with the page the server chose (`at`) and that page's server-loader data (`runServerLoaders` returns `{ kind: 'data', data, at }`). A browser uses it only when its own guards chose the same page. When only the server's guard denies, the client navigation is still cancelled.

These keep the bare 404 (`private, no-store`) on the server and the cancelled navigation in the browser:

- an app with no not-found page above the denier;
- a pathless group that denies and has its own `notFoundComponent` (its page shadows the root one);
- a global `beforeEach` that denies while the not-found page sits on the root layout;
- a `lazy()` value as `notFoundComponent` (the not-found lookup skips it everywhere).

Workaround: put the `notFoundComponent` on a layout above the guarded one. For a global guard, deny with a `beforeEnter` on the guarded layout instead.

Upgrade: manual — zero's `createApp({ guardNotFound })` takes the router value instead of `true`. An app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard. A client that read the data endpoint's 404 body directly can now get `at` and `data` in it. `runServerLoaders` can now return `at` on its `data` result. The server HTML and the client JS must come from the same router version: HTML from this version hydrated by an older router's client renders blank.

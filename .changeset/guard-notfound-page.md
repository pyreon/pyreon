---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': minor
'@pyreon/compiler': patch
---

A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 (#5114).

The page renders inside the layouts ABOVE the record that denied. It is the page a loader's `notFound()` renders (the deepest `notFoundComponent`, zero's `_404`, inside its layouts), looked up for the deepest layout above the denier whose not-found page sits on layouts above it only, else for `/`. A catch-all route is not chosen.

A denied navigation is ONE run: every guard and middleware step runs at most once, on the server, on the data endpoint and in the browser alike, and the step that denied never runs again. **The page renders only if nothing ran before the denial but the steps of the page's own layouts**: no middleware or `beforeEnter` of another matched record (the denying record's own earlier steps included), and no other global guard. If one ran, the answer is the bare 404 (in the browser, a cancelled navigation). **The middleware of the whole matched chain runs before any `beforeEnter`**, so a `beforeEnter` that refuses a route whose records below the page's layouts have middleware always gives the bare 404. To get the page, load the data in the route's loader (it never runs for a refused route) and refuse in the route's first step. An approved layout between the page and the refusing route that has steps of its own needs its own `notFoundComponent`, so the page renders inside it. Development logs the reason once per route. What the page's own layouts' steps wrote stays, their middleware data (`ctx.data`) included, and so does what the denying step itself wrote before it threw. So call `notFound()` before you write to a store or to `ctx.data`.

The steps of the page's chain that have not run yet run once, in order, each with the not-found route as `to` (`to.isNotFound` is `true`): the `beforeEnter` of its layouts when a route middleware denied, and the global guards after the one that denied. Of those, a redirect is followed (one to the URL being asked for gives the bare denial), and a second `notFound()` falls to the next not-found page further out, or to the bare denial when there is none. A cancel refuses the page: the denial stays bare, the server's 404 with `private, no-store` and a cancelled navigation in the browser. A thrown error (sync or async) is the navigation's error, as on any route: the server answers 500 and the browser reports it to `onError`. Nothing of the denied route or below renders, none of its loaders runs, and none of its meta applies. The loaders of the layouts above it do run.

- **Who passes it:** It takes the router option `guardNotFound`. On a server, `guardNotFoundPages()` from the new subpath `@pyreon/router/guard-not-found`. In a browser, `lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found'))`, which loads the page selection on the first denial that happens in the browser; hydrating a page the server rendered does not load it. `@pyreon/server` (`createHandler`, and `startClient` lazily) and zero (server render, dev server, data endpoint, and its browser client lazily) pass them for you. A hand-built SPA or SSR setup passes them to `createRouter` itself. Without the option a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page (a browser router without it still hydrates a page the server sent). The chunk loads with a route chunk's retries. One that still cannot load fails the navigation as a route chunk does: a stale deploy loads the target as a document, any other failure is reported to `onError` and cancels. On the first load of a page the refusal does not wait for that code: the page the server sent leaves the screen as soon as the guard has answered, the not-found page appears when its code is there, and when it cannot load, the place stays empty and the failure is reported (no reload).
- **In the browser** a client navigation renders the page in place: the URL moves as on any navigation, with no document load, in every router mode. The first navigation of a client-rendered app does the same. A browser hydrating the page the server sent runs no guard and none of the denied route's steps. Route middleware runs again in the browser on hydration, as on every page (only the not-found page's own layouts', once: that is how `ctx.data`, never sent to the browser, reaches it), so when the denier overwrote a store value an earlier middleware wrote, the hydrated page shows the middleware's value (#5350).
- **The same address again:** the guards are asked at every navigation. A page that is refused again at the same address shows the not-found page of the guard that refuses now, and one that is let through shows itself. `resetScope('user')` forgets the refusal, so the next user's guard decides.
- **On the server:**
  - The page answers status 404 with `Cache-Control: private, no-store`.
  - The page sends the store state as it stands at the denial (see above). The denied route's loaders never run; the page's run once.
  - The loader-data blob carries the path the page was looked up for, and a hydrating browser resolves it with the same resolver.
- **SSG** does not pass the value: a guard-denied path is still not prerendered.
- **The data endpoint** answers 404 with the page the server chose (`at`) and that page's server-loader data (`runServerLoaders` returns `{ kind: 'data', data, at }`). A browser uses it only when its own guards chose the same page. When only the server's guard denies, the client navigation is still cancelled.

These keep the bare 404 (`private, no-store`) on the server and the cancelled navigation in the browser:

- a denial after anything but the page's own layouts' steps had run (see above);
- an app with no not-found page above the denier;
- a pathless group that denies and has its own `notFoundComponent` (its page shadows the root one);
- a global `beforeEach` that denies while the not-found page sits on the root layout;
- a `lazy()` value as `notFoundComponent` (the not-found lookup skips it everywhere).

Workaround: put the `notFoundComponent` on a layout above the guarded one. For a global guard, deny with a `beforeEnter` on the guarded layout instead.

Upgrade: manual — a guard of the not-found page's chain that throws a plain `Error` now answers 500 on the server (the navigation's error, as on any route); before this change the guard's `notFound()` answered a bare 404 without running it. zero's `createApp({ guardNotFound })` takes the router value instead of `true`. An app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard. A client that read the data endpoint's 404 body directly can now get `at` and `data` in it. `runServerLoaders` can now return `at` on its `data` result. The server HTML and the client JS must come from the same router version: HTML from this version hydrated by an older router's client renders blank.

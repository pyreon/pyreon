---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': minor
---

A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 (#5114).

The page renders inside the layouts ABOVE the record that denied. It is the page a loader's `notFound()` renders (the deepest `notFoundComponent`, zero's `_404`, inside its layouts), looked up for the deepest layout above the denier whose not-found page sits on layouts above it only, else for `/`. A catch-all route is not chosen.

Before the page shows, its own guards run, each with the not-found route as `to` (`to.isNotFound` is `true`):

- the `beforeEnter` of its layouts that had not run yet (route middleware denies before any `beforeEnter` runs);
- the global guards still to run.

A cancel or a redirect wins, and another `notFound()` moves the denier up. Nothing of the denied route or below renders, none of its loaders runs, and none of its meta applies. The loaders of the layouts above it do run.

- **Who passes it:** It takes the router option `guardNotFound: guardNotFoundPages()`. `@pyreon/server` (`createHandler`, `startClient`) and zero (server render, dev server, data endpoint, browser client) pass it for you; a hand-built SPA or SSR setup passes it to `createRouter` itself, on the server and in the browser. Without it a guard's `notFound()` keeps the earlier behaviour: a bare 404 on the server and a cancelled navigation in the browser, never a blank page (a browser router without it still hydrates a page the server sent). The selection is a separate value, so an app that does not pass it does not bundle it.
- **In the browser** a client navigation renders the page in place: the URL moves as on any navigation, with no document load, in every router mode. The first navigation of a client-rendered app does the same.
- **On the server:**
  - The page answers status 404 with `Cache-Control: private, no-store`.
  - It sends no store state, because what the denying guard wrote to a store cannot be told apart from what the layouts above wrote.
  - The loader-data blob carries the path the page was looked up for, and a hydrating browser resolves it with the same resolver.
- **SSG** does not pass the value: a guard-denied path is still not prerendered.
- **The data endpoint** answers 404 with the page the server chose (`at`) and that page's server-loader data (`runServerLoaders` returns `{ kind: 'data', data, at }`). A browser uses it only when its own guards chose the same page. When only the server's guard denies, the client navigation is still cancelled.

These keep the bare 404 (`private, no-store`) on the server and the cancelled navigation in the browser:

- an app with no not-found page above the denier;
- a pathless group that denies and has its own `notFoundComponent` (its page shadows the root one);
- a global `beforeEach` that denies while the not-found page sits on the root layout;
- a `lazy()` value as `notFoundComponent` (the not-found lookup skips it everywhere).

Workaround: put the `notFoundComponent` on a layout above the guarded one. For a global guard, deny with a `beforeEnter` on the guarded layout instead.

Upgrade: manual — an app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard. A client that read the data endpoint's 404 body directly can now get `at` and `data` in it. `runServerLoaders` can now return `at` on its `data` result.

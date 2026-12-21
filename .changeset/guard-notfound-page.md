---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': minor
'@pyreon/compiler': patch
---

A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 (#5114). The page renders inside the layouts ABOVE the guard that denied: a catch-all route above it, or the deepest `notFoundComponent` (zero's `_404`) among those layouts, else the app's top-level not-found page on its own. The status is 404. Nothing of the denied route or below renders, none of its loaders runs, and none of its meta applies. The loaders of the layouts above it do run.

The server chooses the page. The server (string and stream), zero's ISR, SSG, dev server and data endpoint pass the new `guardNotFound: guardNotFoundPages()` router option (from the new `@pyreon/router/server` subpath). A custom server host that creates its own router passes it too; without it the bare 404 stays. The choice reaches the browser in the loader-data blob as a position in route-tree order, which the browser only decodes, so the selection code is not in client bundles. A position that does not decode (a stale page after a deploy) falls back to the top-level not-found page.

In a server-rendered app, a client navigation into a denied route loads the URL as a document, and the server renders the page. This covers a client guard's `notFound()` and a data request that answers 404 `{ "error": "not found", "document": true }` (`runServerLoaders` returns `{ kind: 'denied', status: 404, page: true }`). The load is same-origin only, keeps the URL as asked, and adds one history entry. The page that loads does not navigate again. When only the browser's guard denies, the server's real page stays.

A pure SPA, a memory router and a hash router still cancel the navigation. To show a not-found page there, return the path of a not-found route from the guard.

An app with no not-found page keeps the bare 404 (`private, no-store`), the data endpoint's 404 `{ "error": "not found" }`, and the cancelled client navigation. `pyreon doctor diagnose` explains the SSG message for that case.

Upgrade: manual — an app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard, and a client that reads the data endpoint's 404 body directly can now get `"document": true`.

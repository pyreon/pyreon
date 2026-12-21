---
'@pyreon/router': minor
'@pyreon/zero': minor
'@pyreon/server': patch
'@pyreon/compiler': patch
---

A guard or route middleware that throws `notFound()` now renders the app's not-found page instead of a bare 404 (#5114). The page renders inside the layouts ABOVE the guard that denied: the deepest `notFoundComponent` (zero's `_404`) among them, or a catch-all route above it, else the app's top-level not-found page on its own. The status is 404. Nothing of the denied route or below renders, and none of its loaders runs. The loaders of the layouts above it do run.

The server (string and stream), zero's ISR, SSG and dev server, a client navigation and hydration all show the same page. The single-fetch data endpoint answers 404 `{ "error": "not found", "guardNotFound": <index of the denying route>, "data": {…} }` with the not-found page's server-loader data. `runServerLoaders` returns `{ kind: 'guardNotFound', depth, data }` for it.

An app with no not-found page keeps the bare 404 (`private, no-store`), the data endpoint's 404 `{ "error": "not found" }`, and the cancelled client navigation. `pyreon doctor diagnose` explains the SSG message for that case.

Upgrade: manual — an app that relied on a guard's `notFound()` showing nothing of the app now shows its `_404` page inside the layouts above the guard; a client that reads the data endpoint's 404 body directly gets two new fields.

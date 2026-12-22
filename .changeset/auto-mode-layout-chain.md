---
'@pyreon/zero': patch
---

`mode: 'auto'` infers a page's render mode from the page and every `_layout` above it. A `middleware`, `guard` or `loader` on a layout now makes the undeclared pages under it `'ssr'`, as the same export on the page does. `middleware` and `guard` also come before `getStaticPaths`: such a page renders per request. A page with only a `.server.ts` loader selects the server pipeline for the app.

Declarations (`renderMode`, `routeRules`) still win. When a declared `'ssg'` page has route middleware, on itself or on a layout, the build prints one warning that names the page and the files: middleware runs per request, so it does not run for a prerendered page.

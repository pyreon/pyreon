---
'@pyreon/router': patch
'@pyreon/zero': patch
'@pyreon/testing': patch
'@pyreon/compiler': patch
---

Prefetching a link no longer runs the route's loaders by default. It loads the route's code; the loaders run at the navigation, after the route's guards.

The rule: outside a navigation, a loader runs only for the exact URL the router is at (path and query) once its guards have passed, or when its route opted in.

**To keep a route's data prefetched, opt in**: add `prefetchLoader: true` to its record, or in zero `export const prefetchLoader = true` in the route file (a `true`/`false` literal; anything else fails the build). It states that the loader is safe to run for a visitor who may never open the page or whom its guards refuse: no side effects, and access checked at the data source.

What changes:

- `<RouterLink prefetch>` loads the route's code (lazy components, lazy `validateSearch`) and runs only opted-in loaders. It never runs a guard, and never prefetches a server loader.
- `prefetchLoaderData(router, path)` follows the same rule. A server warming its router's own URL works as before: the guards, then every loader of the chain.
- `preloadRoute(router, path, request)` throws when `path` is not the URL the router is at, as `runServerLoaders` already did. Create the router at the path you render: `createRouter({ routes, url: path })`. To warm another route's code, call `router.preloadComponents(path)`.
- `revalidate()` on a page the guards refused runs no local loader.
- zero: `<Link>` and `prefetchRoute()` warm code only and inject nothing into `<head>`. `ssg.speculationRules` lists only a page's links to other prerendered pages, and its link scan reads single-quoted and unquoted `href`s.

Also fixed: under a `base`, the dev server and SSG hand the router the URL with its base, so a route whose own path starts with the base (`/docs/x` under `/docs`) and the base root with a query resolve to the page that renders. `renderWithRouter({ router })` without a `route` settles the router at its own URL.

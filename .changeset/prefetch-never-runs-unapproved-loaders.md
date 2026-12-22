---
'@pyreon/router': patch
'@pyreon/zero': patch
---

A link prefetch no longer runs loaders that nobody approved.

What was wrong, in every release up to 0.59.0 (link prefetch has worked this way since it shipped; the 0.12.15 changelog already describes it): hovering, focusing or scrolling to a `<RouterLink>` ran every loader of the target route with no guard and no middleware. A hover over a link to a page whose `beforeEnter` refuses the visitor ran that page's loaders anyway, and a loader with a side effect (sign out, mark as read, start a job) ran on a hover. `prefetchLoaderData(router, path)` did the same for any path other than the router's initial one. In @pyreon/zero, `<Link>` and `prefetchRoute()` injected `<link rel="prefetch" as="document">`: a credentialed GET of the page that made the server run the route's middleware, guards and loaders for a page the visitor might never open. `ssg.speculationRules` emitted a blanket `/*` rule that matched server-rendered routes in the same way.

Now a prefetch never runs a loader on its own authority:

- `<RouterLink prefetch>` loads the route's code (lazy components, lazy `validateSearch`) and runs only the loaders whose record sets the new `prefetchLoader: true`. That flag is the route author's statement that the loader is safe to run for a visitor who may never open the page, or whom its guards refuse: idempotent, no side effects, and access checked at the data source. A prefetch never runs a guard, and never prefetches a server loader (the data endpoint is asked at the navigation, after the guards).
- `prefetchLoaderData` follows the same rule, except for the page on screen, which its guards already approved: a server rendering its own URL runs the guards first and then the whole chain, as before.
- zero: a route opts in with `export const prefetchLoader = true` (a `true`/`false` literal; anything else fails the build). `<Link>` and `prefetchRoute()` warm code only and inject nothing into `<head>`. `ssg.speculationRules` lists only a page's links to other prerendered pages, which are static files.

To keep data prefetching for a route whose loader is safe to run speculatively, add `prefetchLoader: true` to its record (zero: `export const prefetchLoader = true`).

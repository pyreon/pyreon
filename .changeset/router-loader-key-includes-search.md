---
"@pyreon/router": minor
---

The default loader cache key covers the query parameters the loader reads, so a query-only navigation no longer serves the previous query's data (#5089).

**Fixed.** The default key was `path + params`. A loader that read `query` (`?page=1` → `?page=2`) was served the cached result of `?page=1` for its `gcTime` (5 minutes by default): the URL said page 2 and the page showed page 1. Now each loader's `ctx.query` records the parameters it reads, and its cache entry is keyed on path + params + those parameters' raw values. A loader that reads no parameter (a layout's session loader) is never re-run by a query-only navigation, a parameter no loader reads (`utm_source`) refetches nothing, and only raw strings are compared, so validated values such as a `Set` cannot collide. Enumerating the query (spread, `Object.keys`, `JSON.stringify`) counts as reading all of it. An explicit `loaderKey` still decides alone. The page stays mounted through a query-only navigation, as before (#4814): the new data arrives through `useLoaderData()`.

**Fixed.** A client navigation's data request (`hasServerLoader` routes) never parses a page as data any more (#5084). An answer `fetch` reached by following a redirect, an answer that is not JSON (a proxy's login page, an SPA fallback in front of the endpoint), and a `{ document: true }` envelope (zero: a gate refused the request) load the page as a DOCUMENT, so the visitor sees what a full page load shows. Before, the first two threw `SyntaxError: Unexpected token '<'` into the route error boundary and a refusing gate surfaced as "data endpoint returned HTTP 401". The document load never targets the URL already on screen: the cold start and a revalidate of the current page fail into the route error boundary with the reason instead, so nothing can reload in a loop. It never leaves the origin either: a path such as `//host` is refused, not followed. A hash- or memory-mode router, which cannot load a route as a document, fails the navigation with that reason.

**Behaviour change and what to do instead:**

- A loader whose route has no `loaderKey` now runs again on a query-only navigation that changes a parameter it reads. A loader that reads the query some other way (`location.search`, a global) is not tracked: read it from `ctx.query`, or set a `loaderKey`.
- `router.invalidateLoader('<key>')` with a hand-built DEFAULT key: the key now ends in `?<read parameters>` (`/search:{}?q=a`; a parameter the URL lacks is the bare name). Give the route a `loaderKey` and invalidate by that, or pass a predicate.

Upgrade: manual — a loader that reads the query other than through `ctx.query` sets a `loaderKey`; code that invalidates a hand-built default key uses a `loaderKey` or a predicate.

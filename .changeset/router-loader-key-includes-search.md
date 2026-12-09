---
"@pyreon/router": minor
---

The default loader cache key includes the search, so a query-only navigation no longer serves the previous query's data (#5089).

**Fixed.** The default key was `path + params`. A loader that read `query` (`?page=1` → `?page=2`) was served the cached result of `?page=1` for its `gcTime` (5 minutes by default): the URL said page 2 and the page showed page 1. The key is now path + params + the search: the query with its parameters sorted (`?a=1&b=2` and `?b=2&a=1` share an entry), or the VALIDATED search when the route or a parent declares `validateSearch`, so a parameter the validator drops (`utm_source`) does not refetch. An explicit `loaderKey` still decides alone. The page stays mounted through a query-only navigation, as before (#4814): the new data arrives through `useLoaderData()`; only a different explicit `loaderKey` (or path / params) remounts it.

**Fixed.** A client navigation's data request (`hasServerLoader` routes) never parses a page as data any more (#5084). An answer `fetch` reached by following a redirect, an answer that is not JSON (a proxy's login page, an SPA fallback in front of the endpoint) and a `{ document: true }` envelope (zero: a gate refused the request) load the page as a DOCUMENT, so the visitor sees what a full page load shows. Before, the first two threw `SyntaxError: Unexpected token '<'` into the route error boundary and a refusing gate surfaced as "data endpoint returned HTTP 401". A hash- or memory-mode router, which cannot load a route as a document, fails the navigation with that reason.

**Behaviour change and what to do instead:**

- A loader whose route has no `loaderKey` now runs again on a navigation that changes only the query. When the loader does not depend on part of the query, declare `validateSearch` returning what it uses, or a `loaderKey`.
- `router.invalidateLoader('<key>')` with a hand-built DEFAULT key: the key now ends in `?<sorted search>` when the search is not empty (`/search:{}?q=a`). Give the route a `loaderKey` and invalidate by that, or pass a predicate.

Upgrade: manual — a route whose loader ignores part of the query and should keep serving its cache declares `validateSearch` (or a `loaderKey`); code that invalidates a hand-built default key appends `?<sorted search>` or uses a predicate.

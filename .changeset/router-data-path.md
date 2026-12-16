---
'@pyreon/router': minor
'@pyreon/zero': patch
'@pyreon/compiler': patch
---

Router data path fixes.

- A client navigation's data request sends the page's query as written (`?tag=a&tag=b`, `?flag`), and the same for `from`; zero's data endpoint gives the server loader a `request` with the page's URL and the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load (#5095).
- A guard or route middleware whose lazy chunk is stale after a deploy loads the target as a document (the first navigation reloads once), like a stale `validateSearch` chunk, and so does a lazy loader whose chunk is stale (a `revalidate()` reports it and keeps the data); any other client guard throw is reported through `onError` and still cancels the navigation. Server behaviour is unchanged (#5103).
- zero's data endpoint parses the target once, as the page URL, and every reader gets that URL: the route-middleware gate, the router's guards, `useRoute`, the loader context, the server loader's `request` and `currentRequest()` (the endpoint runs the loaders in the page request's scope). Only the `fetch` headers differ from a full page load: `Accept`, `Sec-Fetch-*`, `Referer`. A target (or `from`) holding a raw control character or a trailing space, which URL parsing drops, is refused with a 400: the guard could otherwise approve `role=adm\nin` while the loader read `role=admin`.
- A navigation the framework starts and nobody awaits (`RouterLink`, zero's `<Link>`, a locale switch, `<Form>`'s redirect and revalidate) that fails is reported once through `onError` (or the console), never an unhandled rejection.
- A `revalidate()` the server refuses no longer keeps the old data on screen: a guard denial (403/404), a guard or middleware failure, a middleware's `{ document: true }` envelope (401/403), or an HTML page instead of data (a sign-in page, a redirected fetch) reloads the page once per URL per minute, never over a navigation in flight; otherwise the route shows its error state until data comes back or a navigation commits. A server failure (the loader failed, which the endpoint now marks with `failed: "loader"`; any other 5xx that names no failed step, such as a proxy's 5xx page or a gateway's JSON error; the network) keeps the data, reports through `onError` and rejects `revalidate()` (#5130).
- A guard or route middleware that throws on the first client navigation is reported once and shows the route's error state instead of a blank page; on later navigations a route middleware throw is reported and cancels, like a guard's.
- `pyreon doctor diagnose` explains the new messages.

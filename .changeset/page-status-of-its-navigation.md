---
'@pyreon/server': minor
'@pyreon/zero': minor
---

**A page answers with the status its navigation came to.** `createHandler`, `createServer`, `zero dev` and the static build use one rule, in string and stream mode and for `HEAD`:

- `403` when a guard or route middleware refuses the page (`false`). The answer has the app around an empty view and nothing of the page.
- `404` when no route has the address, also in an app without a not-found page, when a loader answers `notFound()`, and when a guard or route middleware does.
- `200` for a page, and for every address of an app without routes.

What a guard decides is for one visitor and one moment: a refused page and the not-found page of a guard leave as `Cache-Control: private, no-store`, without a CDN header. `renderPage` says so in `denied`. The status of a stream is fixed when its first bytes leave.

**A stored page that is gone leaves the cache.** When a background render answers 404 or 410, or a redirect, because the loader says `notFound()` or `redirect()` or the route was removed, the stored page is deleted. The next visitor gets that answer, and the page is stored again once it is back. A server error keeps the stored page, and so does an answer that your own function in `createISRHandler` gives in place of the handler it calls, which may be for that visitor only. A store without `delete` cannot drop the page.

**A static build writes the answer of a guard for nobody.** The guard runs during the build without a visitor. When it does not let the page through:

- With a server there is no file: the server asks the guard for each request.
- In a static app the file holds the app without the page, and the guard runs in the browser. The file is marked `noindex`, is not in the sitemap, and is named in the build output.
- An islands-only page starts no app in the browser, so it gets no file.
- A path whose guard answers `notFound()` gets no file.

Upgrade: manual — a refused page answers 403 and an address without a route 404 instead of 200: adjust monitors and tests that expect 200. A page whose loader says `notFound()` or `redirect()` leaves the page cache at the next background render. A guard that sends every visitor of a static page to the same place belongs in the loader (`redirect()`).

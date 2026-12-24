---
'@pyreon/compiler': patch
'@pyreon/router': minor
'@pyreon/zero': minor
---

**A click on a page with route middleware runs it, as a page load does.** When a route file or a `_layout` above it has `middleware`, the router asks the server before it shows the page, also when the page has no server loader. A redirect becomes a navigation, a 401, 403 or 404 page is loaded as a document, and a `loader` of the browser runs after the answer. Such a click costs one request, the same one that brings the data of a server loader. `revalidate()` asks too; a new query or fragment on the page that is on screen does not. Apps without a server (`ssg`, `spa`, an adapter of files only) make no request.

An app with route middleware and no loader loads about 3.6 KB more JavaScript (gzip); with a loader in the browser it is about 1.5 KB. Other apps don't change.

In `@pyreon/router` a route record has a new field for this, `hasServerMiddleware`. zero sets it. `diagnose` in `@pyreon/compiler` explains the error of a router that has such a record and no `serverData()`.

Upgrade: none

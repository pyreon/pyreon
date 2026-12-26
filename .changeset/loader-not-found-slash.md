---
'@pyreon/router': patch
---

A loader's `notFound()` answers 404 with the not-found page also when the URL ends with a slash: `/old/` as `/old`. With `trailingSlash: 'add'` it is the same the other way round. The answer was kept for the one form of the URL and looked up for the other (#5470).

The same for a guard's `notFound()` with the option `guardNotFound`, and for `prefetchLoaderData()` of the page on screen.

Upgrade: none

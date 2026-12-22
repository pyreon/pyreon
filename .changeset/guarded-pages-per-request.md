---
'@pyreon/zero': patch
'@pyreon/server': patch
---

A page behind a route guard is rendered for every request. ISR does not store it, does not serve a stored copy for it, and its response gives no shared cache permission to keep it.

- It applies to a `guard` export on the page or on a layout above it, and to `beforeEnter` or `middleware` on a route record, in string and stream mode, with `mode: 'isr'`, a route's `renderMode` and `createISRHandler`.
- To keep such a page cached, check access in the `middleware` export of the page or layout: it runs in front of the cache.
- The dev server and the build name each guarded route that declares `revalidate`.

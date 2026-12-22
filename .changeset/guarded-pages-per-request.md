---
'@pyreon/zero': patch
'@pyreon/server': patch
'@pyreon/runtime-server': patch
---

A server-rendered page behind a route guard is rendered for every request. ISR does not store it, and no shared cache may keep its response.

- It applies to a `guard` export on the page or on a layout above it, and to `beforeEnter` or `middleware` on a route record, in string and stream mode, with `mode: 'isr'`, a route's `renderMode` and `createISRHandler`.
- A `Cache-Control: public`, `s-maxage` or CDN cache header that your middleware sets on such a page is replaced with `private`. Its generated Open Graph image is `private, no-store`.
- For a guard that only picks a locale or redirects, move the check to the page's or layout's `middleware` export: it runs in front of the cache, and the page stays cached.
- The dev server and the build name the `isr` routes that have a guard.
- If you wrap `createHandler` in `createISRHandler` with a store that survives a deploy (Redis, files), clear the store once after upgrading. A guarded page saved earlier is otherwise served until its `revalidate` time is over, and with `revalidate: false` until you clear it. With `createServer` there is nothing to clear.
- If a CDN holds copies of guarded pages, purge them once.
- A per-visitor response that had no `Cache-Control` gets `private, no-cache`, like every other page.

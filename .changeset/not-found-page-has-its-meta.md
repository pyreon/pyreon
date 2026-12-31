---
"@pyreon/router": minor
"@pyreon/server": minor
"@pyreon/zero": minor
---

The `hydrate` and `meta` exports of a `_404.tsx` count as those of a page: `export const hydrate = 'islands'` keeps the not-found page as static HTML with its islands, and `route.meta` has its `meta`. A `hydrate` of a layout above it counts too. In a route table that is `notFoundMeta`, beside `notFoundComponent`.

- A link in the app to such a page loads its document.
- `dist/404.html` of such a page starts no app, except in an app with a dynamic `'spa'` route, whose addresses the host answers with the same file.
- In an app with `mode: 'spa'` the build refuses `hydrate = 'islands'` on it, as on every page there.

For your own server, `lazy.always` of `clientStyles` is gone: `notFoundMeta: { hydrate: 'islands' }` says it for the not-found page.

Upgrade: manual — remove `export const hydrate = 'islands'` from a `_404.tsx` that needs the app: one with a handler outside an island, or one that shows pages of a dynamic route that were not prerendered.

---
"@pyreon/router": minor
---

A `notFound()` from a loader shows the not-found page of the layouts that the page itself stands in: the nearest `notFoundComponent` (in zero the `_404.tsx`) around it, inside those layouts. It is the same page on the server, in the browser that takes over the server's page and after a click.

This matters where layouts of two folders have the same path, as with a route group: `(open)/admin/export.tsx` stands in the root layout and not in `(app)/admin/_layout.tsx`, so its `notFound()` shows the root `_404.tsx`. A guard's `notFound()` is looked up by the same rule, among the layouts above the guard.

For an address that no route has nothing changes: it still shows the nearest not-found page on its path.

Upgrade: manual — when the page of a loader has no `_404.tsx` in its own folders and showed the one of another folder with the same path, put one beside its `_layout.tsx` or beside the root layout.

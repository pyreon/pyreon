---
'@pyreon/url-state': minor
'@pyreon/reactivity': patch
'@pyreon/router': patch
'@pyreon/meta': minor
'@pyreon/cli': minor
---

URL cells: `useUrlState` gives writable signals that read and write the address of the router above the component, on the server too.

- A cell is a `Signal<T>`, so it fits wherever a signal fits: a form field, a query key, a table.
- `useUrlState(search, options)` gives one cell per key of a route's `search`. The other two forms, a key with a default and an object of defaults, stay.
- The cell finds `@pyreon/router` by itself. On the server it shows what the address of the request says: `?page=3` renders page 3. Make it in the component that needs it, or in a store: a cell made in a module belongs to no request, so on the server it shows its default and a write to it is ignored.
- All writes of one tick are one navigation and one history entry, and Back and Forward bring all of them back. `resets: 'page'` takes the page number out in the same entry.
- A value longer than 8192 characters, or JSON deeper than 32 levels, gives the default.
- `setUrlRouter`, `batchUrlUpdates`, `UrlRouter` and `UrlNavigateOptions` are gone. New types: `UrlCells`, `UrlWriteOptions`.

Upgrade: codemod url-state-own-router

What changes for a router object of your own is in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#url-cells-find-the-router

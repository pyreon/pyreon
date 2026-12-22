---
'@pyreon/sync': minor
---

`persistViaIndexedDB` is now the package's own implementation, and the `y-indexeddb` dependency is gone. The database layout is the same, so state stored by earlier versions loads with no migration, and `y-indexeddb` can still read what this version stores.

Behaviour that changed: `whenSynced` now rejects with a `[Pyreon]` error when IndexedDB cannot be opened (missing, blocked by private browsing, quota) or when `destroy()` runs before the load finished; before, it stayed pending forever. Code that awaits `whenSynced` should handle the rejection; the doc keeps working in memory. The connection now also closes when another tab deletes or upgrades the database, so it no longer blocks that tab, and the next edit stores the doc again.

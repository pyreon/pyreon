---
'@pyreon/sync': minor
---

`persistViaIndexedDB` is now the package's own implementation, and the `y-indexeddb` dependency is gone. The database layout is the same: state that earlier versions stored loads with no migration, and `y-indexeddb` can read what this version stores.

- `whenSynced` rejects with a `[Pyreon]` error when IndexedDB cannot be opened (missing, blocked by private browsing, quota), or when `dispose()` or a sign-out comes before the load finished. Before, it stayed pending. The doc keeps working in memory.
- After another tab deleted or upgraded the database, the next edit stores the whole doc again. Before, every later edit threw an `InvalidStateError`. A database that a sign-out deleted stays deleted.

Upgrade: manual — code that awaits `whenSynced` should handle its rejection, for example `await persist.whenSynced.catch(() => {})` in an app that also starts without stored data.

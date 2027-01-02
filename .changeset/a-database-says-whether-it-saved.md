---
"@pyreon/hooks": minor
"@pyreon/native-compiler": patch
---

`useDatabase()` says whether a change is saved, on the web, iOS and Android. `insert()` answers `true` when the record is saved and `false` when the storage is full or blocked; before, it returned nothing. `delete()` answers `true` when the record was there and is gone for good. A change that is not saved can still be read until the page is reloaded or the app is closed, and the next change of the same collection that leaves room for it saves it too, unless another tab has saved a newer record with that id. If the storage could not be read when the record was inserted, and it has a record with that id, the saved one counts.

On the web, a stored record without `fields` is read as one that has none, as on iOS and Android.

On iOS and Android, all screens of an app work with the same records, so two screens that write to one collection keep each other's records. A collection whose file the app has deleted is empty.

Upgrade: manual, for two kinds of code. In TypeScript, `onMount(() => db.insert(…))` and `effect(() => db.insert(…))` no longer compile, because both take a function that returns a cleanup function or nothing: write `onMount(() => { db.insert(…) })`. In an app with its own native database backend, `insert` of `PyreonDatabaseBackend` returns `Bool` (Swift) or `Boolean` (Kotlin): `true` when the record is saved. Its `delete` answers `false` also when the change is not saved.

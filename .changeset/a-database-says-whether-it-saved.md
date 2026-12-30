---
"@pyreon/hooks": minor
"@pyreon/native-compiler": patch
---

`useDatabase()` says whether a change is saved, on the web, iOS and Android. `insert()` answers `true` when the record is saved and `false` when the storage is full or blocked; before, it returned nothing. `delete()` answers `true` when the record was there and is gone for good. A change that is not saved can still be read until the page is reloaded or the app is closed, and the next change of the same collection that can be saved saves it too.

On the web, a stored record without `fields` is read as one that has none, as on iOS and Android.

On iOS and Android, all screens of an app work with the same records, so two screens that write to one collection keep each other's records.

Upgrade: manual, only for apps with their own native database backend. `insert` of `PyreonDatabaseBackend` returns `Bool` (Swift) or `Boolean` (Kotlin) now: `true` when the record is saved. In TypeScript, `onMount(() => db.insert(…))` needs braces, because `onMount` takes a cleanup function or nothing: `onMount(() => { db.insert(…) })`.

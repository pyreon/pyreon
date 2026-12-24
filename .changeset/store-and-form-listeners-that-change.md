---
'@pyreon/store': patch
'@pyreon/form': patch
---

A validator that calls `unregisterField` for its own field no longer makes the form skip the next field. Before, that field was not validated and the form could submit with an invalid value. `clearErrors()` had the same gap. `trigger()` does not count a field that its validator removed as invalid.

A listener of `subscribe`, `onAction`, `onStoreChange` or `onFormChange` can unsubscribe and subscribe again while it runs: it is called once for each change. A listener that is added while others run starts with the next change. A store plugin that removes itself while it runs does not make the next one be skipped; one that a plugin installs runs for the current store too. A plugin that installs itself again runs once for each store.

The events of a store `patch(fn)` are only its own changes, also when a subscriber patches again or throws.

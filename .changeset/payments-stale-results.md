---
'@pyreon/hooks': patch
'@pyreon/native-compiler': patch
---

`usePayments` / `PyreonPayments` (web, iOS, Android): a late store result no longer overwrites a newer one (#5080). On iOS the connect-time entitlement read cleared `error`, so a purchase that failed while it was still running (an unknown product, a cancelled sheet) ended with `purchasing == nil` and no error. Each result now writes only the state that is still its own: `error` is cleared only by a result whose operation began after the last failure (`purchaseStarted`, or `restored(ids)` completing a `restore()` that began before the failure); `productsLoaded`, `purchaseSucceeded` and a `restored(ids)` no `restore()` started leave it alone. `purchaseSucceeded(id)` clears `purchasing` only when it names that product, so a transaction completed elsewhere does not end the purchase in progress. On iOS an older purchase's result no longer ends a newer one, and a catalog failure no longer clears `purchasing`.

`@pyreon/native-compiler`: the generated Swift reserved-name list includes the new internal payments store types.

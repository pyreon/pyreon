---
'@pyreon/hooks': minor
'@pyreon/native-compiler': patch
'@pyreon/mcp': patch
---

`usePayments` / `PyreonPayments` (web, iOS, Android): every store result names the operation it reports on, so a late result never overwrites a newer one (#5080). On iOS the connect-time entitlement read cleared `error`, so a purchase that failed while it was still running (an unknown product, a cancelled sheet) ended with `purchasing == nil` and no error; an older purchase's late failure also ended a newer purchase, and a restore failure reported through `purchaseFailed` ended a purchase in flight.

`purchaseStarted(id)` now returns a `PyreonPurchase` and the new `restoreStarted()` a `PyreonRestore`; the app's actions receive them and report with them. `purchasing` belongs to the latest purchase (an older purchase's result never ends it, including an earlier attempt at the same product); a stale purchase failure is dropped and a stale success still grants ownership; `error` is cleared by a new purchase, by a restore that began after the last failure, by a catalog after a catalog failure, and by the success of the purchase that reported it (Ask to Buy: an approval now clears its `pending` error). New: `productsFailed(failure)`, `restoreFailed(restore, failure)` (neither touches a purchase in flight) and `entitled(ids)` (ownership no user asked for; changes nothing else). Kotlin's transitions are now safe to call from any thread.

Upgrade: an app that wires its own store through `connect` reports results with the operation its action receives:

```ts
pay.connect(() => ({
  purchase: (p) => store.buy(p.productId).then(() => pay.purchaseSucceeded(p), (e) => pay.purchaseFailed(p, String(e))),
  restore: (r) => store.restorePurchases().then((ids) => pay.restored(r, ids), (e) => pay.restoreFailed(r, String(e))),
}))
```

`purchaseSucceeded(id)` → `purchaseSucceeded(p)`; `purchaseFailed(failure)` → `purchaseFailed(p, failure)` (a restore failure → `restoreFailed(r, failure)`, a catalog failure → `productsFailed(failure)`); `restored(ids)` → `restored(r, ids)` for a restore the user started, `entitled(ids)` for ownership nobody asked for. `productsLoaded` no longer clears a non-catalog error. Swift and Kotlin take the same shapes (`PyreonPaymentActions(purchase: (PyreonPurchase) -> Void, restore: (PyreonRestore) -> Void)`).

`@pyreon/native-compiler`: the Swift and Kotlin stubs declare the payments transitions (the narrow-stub list shrinks by five members per target), and the generated Swift reserved-name list includes the new payments types. `@pyreon/mcp`: the generated API reference carries the new contract.

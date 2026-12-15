---
'@pyreon/hooks': minor
'@pyreon/native-compiler': patch
'@pyreon/mcp': patch
---

`usePayments` / `PyreonPayments` (web, iOS, Android): every store result names the operation it reports on, so a late result never overwrites a newer one (#5080). On iOS the connect-time entitlement read cleared `error`, so a purchase that failed while it was still running (an unknown product, a cancelled sheet) ended with `purchasing == nil` and no error; an older purchase's late failure also ended a newer purchase, and a restore failure reported through `purchaseFailed` ended a purchase in flight.

A purchase, a restore and a catalog load each start with a token (`purchaseStarted(id)` → `PyreonPurchase`, `restoreStarted()` → `PyreonRestore`, `productsStarted()` → `PyreonProductsLoad`), and their results are reported with it. One rule for the three kinds: a result of an operation that a newer operation of the same kind superseded is dropped, except the ownership a success grants. `error` is cleared by a new purchase, by the latest restore when no failure was recorded after it began, by the latest catalog when the error is a catalog failure, and by a purchase success for the same product as the failed purchase (an Ask to Buy approval now clears its `pending` error). A token another container issued (on the web also a hand-built object: the token types are nominal) is ignored with a `[Pyreon] usePayments.<method>` warning: in development on the web, in debug builds on iOS, on stderr on Android. New: `productsStarted()`, `restoreStarted()`, `restoreFailed(restore, failure)` and `entitled(ids)` (ownership no user asked for). The native runtimes also take a failure as a message, as shared source reports it. Kotlin's transitions are synchronized, so a Billing callback thread may call them.

Upgrade: an app that wires its own store through `connect` reports results with the operation its action receives:

```ts
pay.connect(() => ({
  purchase: (p) => store.buy(p.productId).then(() => pay.purchaseSucceeded(p), (e) => pay.purchaseFailed(p, String(e))),
  restore: (r) => store.restorePurchases().then((ids) => pay.restored(r, ids), (e) => pay.restoreFailed(r, String(e))),
}))
const load = pay.productsStarted()
fetchProducts().then((ps) => pay.productsLoaded(load, ps), (e) => pay.productsFailed(load, String(e)))
```

`purchaseSucceeded(id)` → `purchaseSucceeded(p)`; `purchaseFailed(failure)` → `purchaseFailed(p, failure)` (a restore failure → `restoreFailed(r, failure)`); `restored(ids)` → `restored(r, ids)` for a restore the user started, `entitled(ids)` for ownership nobody asked for; `productsLoaded(products)` → `productsLoaded(load, products)`. Swift and Kotlin take the same shapes (`PyreonPaymentActions(purchase: (PyreonPurchase) -> Void, restore: (PyreonRestore) -> Void)`). On iOS and Android, lowering an object literal passed to `connect` is not supported yet (#5105).

`@pyreon/native-compiler`: the Swift and Kotlin stubs declare `connect`, `PyreonPaymentActions` and the payments transitions (the narrow-stub list loses six members per target), and the generated Swift reserved-name list includes the new payments types. `@pyreon/mcp`: the generated API reference carries the new contract.

---
'@pyreon/hooks': minor
---

`usePayments()` gains `connectStore(productIds)`, which connects the platform store with no app code. On iOS it is StoreKit 2: products load in the order given (`displayPrice` as the price), `purchase(id)` runs `Product.purchase()` and finishes the verified transaction, ownership is read from the store's current entitlements at connect and on `restore()`, and transaction updates are listened to while the container lives. Failures land in `error` as a `PyreonPaymentsError` (unknown product, cancelled, pending, unverified, store). Android has no Google Play Billing edge yet, because testing Billing needs a Play Console account: `connectStore` sets `error` to `PyreonPaymentsStoreUnavailable` and the compiler warns when the call is lowered for Android. The web has no platform store: `connectStore` sets `error` and warns once in development. `connect(actions)` is unchanged and remains the way to wire any other provider.

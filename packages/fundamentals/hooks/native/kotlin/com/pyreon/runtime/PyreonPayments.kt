// PyreonPayments — the Compose side of Pyreon's cross-platform in-app
// purchase story (Tier 3). Mirrors a `usePayments` reactive surface and the
// Swift `PyreonPayments` one-for-one.
//
// ## What this delivers
//
// A reactive purchase-state container (Compose `MutableState`, read `.value`)
// a paywall UI binds to:
//
//     pay.products.value        // the available products (id / name / price)
//     pay.ownedProductIds.value // product ids the user has purchased
//     pay.purchasing.value      // the product id being purchased, null if idle
//     pay.error.value           // most recent failure, null on success
//     pay.owns(id)              // convenience: is this product owned?
//
// ## Pure state + INJECTED store actions
//
// The purchase MECHANISM (Google Play Billing `BillingClient` /
// `launchBillingFlow` / `PurchasesUpdatedListener`) is async + app-
// orchestrated. So `PyreonPayments` is the reactive STATE + pure transitions
// + an INJECTED action seam: `connect(register)` takes the app's
// Billing-backed [PyreonPaymentActions] (`purchase` / `restore`), and
// `purchase(_)` / `restore()` route through it. The container stays
// Billing-free + fully unit-testable; the real Billing wiring is the app's /
// an Android-CI follow-up. (Same injected shape as Swift — symmetric.)
//
// ## Relationship to the PMTC compiler emit
//
// A later emit pass detects `const pay = usePayments(productIds)` and emits a
// `PyreonPayments`; reads become container reads and the paywall buttons call
// `purchase(_)` / `restore()`.

package com.pyreon.runtime

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.mutableStateOf

/** An in-app purchase product — id + display name + formatted price.
 * Mirrors the Swift `PyreonProduct`. */
public data class PyreonProduct(
    val id: String,
    val displayName: String,
    /** Localized formatted price (e.g. "$4.99") — the store already formats
     * it per the user's storefront, so it is carried as a string. */
    val price: String,
)

/** One purchase attempt, handed out by [PyreonPayments.purchaseStarted]. Report its
 * result with it: [PyreonPayments.purchaseSucceeded] / [PyreonPayments.purchaseFailed]. */
public class PyreonPurchase internal constructor(public val productId: String)

/** One restore, handed out by [PyreonPayments.restoreStarted]. Report its result with
 * it: [PyreonPayments.restored] / [PyreonPayments.restoreFailed]. */
public class PyreonRestore internal constructor(internal val began: Int)

/** The store actions the app wires (Billing-backed). Returned by the app's
 * `register` so the container can drive `purchase` / `restore` without
 * importing the Billing SDK. Each receives the operation it must report on. */
public class PyreonPaymentActions(
    public val purchase: (PyreonPurchase) -> Unit,
    public val restore: (PyreonRestore) -> Unit,
)

/** What [PyreonPayments.connectStore] reports on Android: there is no Google Play Billing edge yet. */
public class PyreonPaymentsStoreUnavailable(productIds: List<String>) :
    IllegalStateException(
        "connectStore(${productIds.joinToString()}) has no Google Play Billing edge on Android yet " +
            "(testing Billing needs a Play Console account). Wire Billing through connect(register).",
    )

/**
 * Reactive purchase-state container — the Compose half of `usePayments`.
 * Exposes [products] / [ownedProductIds] / [purchasing] / [error] as Compose
 * `MutableState` (read `.value`).
 *
 * Every result names its operation (#5080): store work is asynchronous, so a
 * result can arrive after the user has moved on. [purchaseStarted] /
 * [restoreStarted] hand out a token the result must present, and each result
 * writes only the state that is still its own — the same on web, iOS and Android:
 *  - [purchasing] belongs to the latest purchase; a result of an older one, or
 *    ownership from elsewhere ([entitled]), leaves it alone.
 *  - [error] holds the latest failure. A new purchase clears it. Otherwise only
 *    a result of the operation that owns it does: a restore that began after the
 *    last failure, a catalog after a catalog failure, the purchase that reported
 *    it (a pending purchase, then its approval).
 *  - A stale purchase failure is dropped: the newer purchase owns the spinner and
 *    the error slot. A stale success still grants ownership.
 *  - [ownedProductIds] only grows: a refund or an expired subscription stays
 *    owned until the container is recreated (a known limit).
 *
 * Threading: the transitions may be called from any thread (a Billing callback
 * thread included). Each one runs under the container's lock, so the operation
 * bookkeeping stays consistent, and the state writes are Compose snapshot writes.
 */
public class PyreonPayments {
    /** The available products (loaded from the store). */
    public val products: MutableState<List<PyreonProduct>> = mutableStateOf(emptyList())

    /** Product ids the user owns (purchased or restored). Only grows. */
    public val ownedProductIds: MutableState<Set<String>> = mutableStateOf(emptySet())

    /** The product id of the latest purchase while it runs, or null when idle. */
    public val purchasing: MutableState<String?> = mutableStateOf(null)

    /** The latest failure, or null (see the rule above for what clears it). */
    public val error: MutableState<Throwable?> = mutableStateOf(null)

    /** The latest purchase while it runs: only its result may end [purchasing]. */
    private var current: PyreonPurchase? = null

    /** Who reported the current [error]: a [PyreonPurchase], [CATALOG], or [OTHER]. */
    private var errorOwner: Any? = null

    /** Bumped by every recorded failure; a restore remembers the value it began with. */
    private var failures = 0

    /** Convenience: does the user own [productId]? */
    public fun owns(productId: String): Boolean = ownedProductIds.value.contains(productId)

    // MARK: - Pure state-machine transitions

    /** Record the loaded catalog. Clears [error] only when it is a catalog failure. */
    @Synchronized
    public fun productsLoaded(products: List<PyreonProduct>) {
        this.products.value = products
        if (errorOwner === CATALOG) clearError()
    }

    /** Record that the catalog could not be loaded. */
    @Synchronized
    public fun productsFailed(failure: Throwable) {
        record(failure, CATALOG)
    }

    /** Begin a purchase of [productId]: it becomes [purchasing], [error] clears. */
    @Synchronized
    public fun purchaseStarted(productId: String): PyreonPurchase {
        val p = PyreonPurchase(productId)
        current = p
        purchasing.value = productId
        clearError()
        return p
    }

    /** The purchase completed: its product is owned. Clears [purchasing] when it is
     * still the latest purchase, and [error] when this purchase reported it. */
    @Synchronized
    public fun purchaseSucceeded(purchase: PyreonPurchase) {
        ownedProductIds.value = ownedProductIds.value + purchase.productId
        if (current === purchase) {
            current = null
            purchasing.value = null
        }
        if (errorOwner === purchase) clearError()
    }

    /** The purchase failed: records [failure] and clears [purchasing], only when it is
     * still the latest purchase (an older purchase's failure is dropped). */
    @Synchronized
    public fun purchaseFailed(purchase: PyreonPurchase, failure: Throwable) {
        if (current !== purchase) return
        current = null
        record(failure, purchase)
        purchasing.value = null
    }

    /** Begin a restore. */
    @Synchronized
    public fun restoreStarted(): PyreonRestore = PyreonRestore(failures)

    /** The restore completed: its ids are owned. Clears [error] when no failure was
     * recorded after this restore began. */
    @Synchronized
    public fun restored(restore: PyreonRestore, productIds: List<String>) {
        ownedProductIds.value = ownedProductIds.value + productIds
        if (restore.began == failures) clearError()
    }

    /** The restore failed: records [failure]. */
    @Suppress("UNUSED_PARAMETER")
    @Synchronized
    public fun restoreFailed(restore: PyreonRestore, failure: Throwable) {
        record(failure, OTHER)
    }

    /** Ownership no user action asked for (a purchase completed elsewhere,
     * launch-time entitlements). Touches nothing else. */
    @Synchronized
    public fun entitled(productIds: List<String>) {
        ownedProductIds.value = ownedProductIds.value + productIds
    }

    private fun record(failure: Throwable, owner: Any) {
        failures++
        errorOwner = owner
        error.value = failure
    }

    private fun clearError() {
        errorOwner = null
        error.value = null
    }

    // MARK: - Injected store-action edge

    /** Wire the app's Billing-backed actions. Idempotent — a second call
     * while connected is a no-op. */
    @Synchronized
    public fun connect(register: () -> PyreonPaymentActions) {
        if (actions != null) return
        actions = register()
    }

    /** Start a purchase and hand it to the injected actions. No-op if not connected. */
    public fun purchase(productId: String) {
        val a = actions ?: return
        a.purchase(purchaseStarted(productId))
    }

    /** Start a restore and hand it to the injected actions. No-op if not connected. */
    public fun restore() {
        val a = actions ?: return
        a.restore(restoreStarted())
    }

    /**
     * The platform-store edge, named rather than faked. iOS wires StoreKit 2
     * here; Android has no Google Play Billing edge yet, because Billing only
     * answers an app that has a Play Console record, in-app products and a
     * license tester, none of which a credential-free test can have. So this
     * sets [error] to [PyreonPaymentsStoreUnavailable] and leaves [products]
     * empty, and the compiler warns when `usePayments()` is lowered for
     * Android. Wire Billing yourself through [connect].
     */
    @Synchronized
    public fun connectStore(productIds: List<String>) {
        if (actions != null) return
        record(PyreonPaymentsStoreUnavailable(productIds), OTHER)
    }

    @Volatile
    private var actions: PyreonPaymentActions? = null

    private companion object {
        /** [errorOwner] for a catalog failure. */
        val CATALOG = Any()

        /** [errorOwner] for a failure no later result owns (a restore, the missing store). */
        val OTHER = Any()
    }
}

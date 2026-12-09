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

/** The store actions the app wires (Billing-backed). Returned by the app's
 * `register` so the container can drive `purchase` / `restore` without
 * importing the Billing SDK. */
public class PyreonPaymentActions(
    public val purchase: (String) -> Unit,
    public val restore: () -> Unit,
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
 * Who may write [error] and [purchasing] (the stale-completion rule, the same
 * on web, iOS and Android): store work is asynchronous, so a result can arrive
 * after the user has moved on, and each result writes only the state that is
 * still its own.
 *  - [error] holds the latest failure. A result clears it only when no failure
 *    was recorded after its operation began. A purchase begins at [purchase] /
 *    [purchaseStarted] (which clear [error] then); a restore begins at
 *    [restore]. Results no user action started (the catalog, [restored] with
 *    no [restore] waiting) never clear [error].
 *  - [purchasing] belongs to the latest purchase: [purchaseSucceeded] for
 *    another product (a transaction completed elsewhere) leaves it alone.
 *  - [ownedProductIds] only grows, so ownership applies whenever it arrives.
 */
public class PyreonPayments {
    /** The available products (loaded from the store). */
    public val products: MutableState<List<PyreonProduct>> = mutableStateOf(emptyList())

    /** Product ids the user owns (purchased or restored). */
    public val ownedProductIds: MutableState<Set<String>> = mutableStateOf(emptySet())

    /** The product id currently being purchased, or null when idle. */
    public val purchasing: MutableState<String?> = mutableStateOf(null)

    /** Most recent failure, or null before the first one and after a later
     * operation succeeded (see the stale-completion rule above). */
    public val error: MutableState<Throwable?> = mutableStateOf(null)

    /** Bumped by every recorded failure: a result compares it with the value when its operation began. */
    private var failures = 0

    /** [failures] when the latest [restore] began; null when no restore is waiting. */
    private var restoreBegan: Int? = null

    /** Convenience: does the user own [productId]? */
    public fun owns(productId: String): Boolean = ownedProductIds.value.contains(productId)

    // MARK: - Pure state-machine transitions

    /** Record the loaded product catalog. Leaves [error] alone: no user action
     * started the load, so a failure next to it is not its to clear. */
    public fun productsLoaded(products: List<PyreonProduct>) {
        this.products.value = products
    }

    /** Enter the purchasing state for [productId] (clear prior error). */
    public fun purchaseStarted(productId: String) {
        purchasing.value = productId
        error.value = null
    }

    /** Complete a purchase: add to owned; clear [purchasing] when it names this product. */
    public fun purchaseSucceeded(productId: String) {
        ownedProductIds.value = ownedProductIds.value + productId
        if (purchasing.value == productId) purchasing.value = null
    }

    /** Fail a purchase: set [error], clear [purchasing]. Ownership unchanged. */
    public fun purchaseFailed(failure: Throwable) {
        record(failure)
        purchasing.value = null
    }

    /** Apply a restore: union the restored ids into owned. Clears [error] only
     * when it completes a [restore] and no failure was recorded since that
     * restore began. */
    public fun restored(productIds: List<String>) {
        ownedProductIds.value = ownedProductIds.value + productIds
        if (restoreBegan != null && restoreBegan == failures) error.value = null
        restoreBegan = null
    }

    private fun record(failure: Throwable) {
        failures++
        error.value = failure
    }

    // MARK: - Injected store-action edge

    /** Wire the app's Billing-backed actions. Idempotent — a second call
     * while connected is a no-op. */
    public fun connect(register: () -> PyreonPaymentActions) {
        if (actions != null) return
        actions = register()
    }

    /** Trigger a purchase via the injected actions + enter the purchasing
     * state. No-op if not connected. */
    public fun purchase(productId: String) {
        val a = actions ?: return
        purchaseStarted(productId)
        a.purchase(productId)
    }

    /** Trigger a restore via the injected actions. No-op if not connected. */
    public fun restore() {
        val a = actions ?: return
        restoreBegan = failures
        a.restore()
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
    public fun connectStore(productIds: List<String>) {
        if (actions != null) return
        record(PyreonPaymentsStoreUnavailable(productIds))
    }

    private var actions: PyreonPaymentActions? = null
}

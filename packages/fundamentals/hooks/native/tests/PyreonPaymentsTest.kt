// Smoke tests for PyreonPayments — the reactive purchase-state container.
// Dependency-free `check(...)` harness; runs via
// `verify-kotlin.ts --service=PyreonPayments`.
//
// Scope: the PURE state machine + the injected-actions seam. The real Google
// Play Billing wiring is the app's / Android-CI's responsibility. The
// late-result sequences (#5080 and its class) run against the Swift container
// (PyreonPaymentsTests.swift) and the web hook (usePayments.test.ts) too.

package com.pyreon.runtime

/** A connected container whose app-provided store holds every operation until the test finishes it. */
class PayHeld {
    val pay = PyreonPayments()
    val purchases = mutableListOf<PyreonPurchase>()
    val restores = mutableListOf<PyreonRestore>()

    init {
        pay.connect { PyreonPaymentActions(purchase = { purchases.add(it) }, restore = { restores.add(it) }) }
    }
}

fun payState(pay: PyreonPayments): String =
    "owned=${pay.ownedProductIds.value.sorted()} purchasing=${pay.purchasing.value} error=${pay.error.value?.message}"

fun testPayInitialState() {
    val pay = PyreonPayments()
    check(pay.products.value.isEmpty()) { "products start empty" }
    check(pay.ownedProductIds.value.isEmpty()) { "owned starts empty" }
    check(pay.purchasing.value == null) { "purchasing starts null" }
    check(pay.error.value == null) { "error starts null" }
    check(!pay.owns("pro")) { "owns(pro) false initially" }
}

fun testPayProductsLoaded() {
    val pay = PyreonPayments()
    val products = listOf(
        PyreonProduct("pro", "Pro", "$4.99"),
        PyreonProduct("max", "Max", "$9.99"),
    )
    pay.productsFailed(RuntimeException("offline"))
    pay.productsLoaded(products)
    check(pay.products.value == products) { "products loaded" }
    check(pay.products.value[0].price == "$4.99") { "price carried" }
    check(pay.error.value == null) { "a catalog clears the catalog failure" }
    pay.purchaseFailed(pay.purchaseStarted("pro"), RuntimeException("declined"))
    pay.productsLoaded(products)
    check(pay.error.value?.message == "declined") { "a catalog cleared a purchase failure" }
}

fun testPayPurchaseFlow() {
    val pay = PyreonPayments()
    val p = pay.purchaseStarted("pro")
    check(p.productId == "pro") { "the token names the product" }
    check(pay.purchasing.value == "pro") { "purchaseStarted → purchasing=pro" }
    check(!pay.owns("pro")) { "not owned mid-purchase" }
    pay.purchaseSucceeded(p)
    check(pay.purchasing.value == null) { "success clears purchasing" }
    check(pay.owns("pro")) { "success → owned" }
}

fun testPayPurchaseFailure() {
    val pay = PyreonPayments()
    pay.purchaseFailed(pay.purchaseStarted("pro"), RuntimeException("declined"))
    check(pay.error.value != null) { "failure sets error" }
    check(pay.purchasing.value == null) { "failure clears purchasing" }
    check(!pay.owns("pro")) { "failure leaves ownership unchanged" }
}

fun testPayRestore() {
    val pay = PyreonPayments()
    pay.entitled(listOf("pro"))
    pay.purchaseFailed(pay.purchaseStarted("max"), RuntimeException("stale"))
    pay.restored(pay.restoreStarted(), listOf("max", "pro")) // pro already owned; max new
    check(pay.owns("pro")) { "pro still owned after restore" }
    check(pay.owns("max")) { "max owned after restore" }
    check(pay.ownedProductIds.value.size == 2) { "no duplicate from restore union" }
    check(pay.error.value == null) { "a restore clears a failure from before it began" }
}

fun testPayConnectAndPurchaseRoutes() {
    val pay = PyreonPayments()
    var purchased: String? = null
    var restored = false
    pay.connect {
        PyreonPaymentActions(
            purchase = { purchased = "${it.productId}:${pay.purchasing.value}" },
            restore = { restored = true },
        )
    }
    pay.purchase("pro")
    check(purchased == "pro:pro") { "purchase routes its operation through the action, after entering purchasing" }
    pay.restore()
    check(restored) { "restore routes through injected action" }
}

fun testPayConnectIsIdempotent() {
    val pay = PyreonPayments()
    var registrations = 0
    val register: () -> PyreonPaymentActions = {
        registrations++
        PyreonPaymentActions(purchase = {}, restore = {})
    }
    pay.connect(register)
    pay.connect(register)
    check(registrations == 1) { "connect() is idempotent" }
}

fun testPayPurchaseBeforeConnectIsNoop() {
    val pay = PyreonPayments()
    pay.purchase("pro") // no actions wired → no-op (must not crash)
    check(pay.purchasing.value == null) { "purchase before connect doesn't enter purchasing" }
    pay.restore() // also a safe no-op
}

fun testPayReactiveFieldShapes() {
    val pay = PyreonPayments()
    for (name in listOf("products", "ownedProductIds", "purchasing", "error")) {
        val t = pay::class.members.first { it.name == name }.returnType.toString()
        check(t.contains("MutableState")) { "$name MUST be a Compose MutableState. Actual: $t" }
    }
}

fun testPayConnectStoreIsANamedLimitationOnAndroid() {
    val pay = PyreonPayments()
    pay.connectStore(listOf("pro"))
    check(pay.error.value is PyreonPaymentsStoreUnavailable) { "connectStore names the missing Billing edge: ${pay.error.value}" }
    check(pay.error.value?.message?.contains("Google Play Billing") == true) { "the message says what is missing" }
    check(pay.products.value.isEmpty()) { "no products are invented" }
    pay.purchase("pro")
    check(pay.purchasing.value == null) { "purchase stays a no-op: nothing is connected" }
    pay.entitled(listOf("pro"))
    check(pay.error.value is PyreonPaymentsStoreUnavailable) { "background ownership wiped the connectStore error" }
}

// The late-result class (#5080): each result names its operation and writes only what is still that operation's.

fun testPayRestoreKeepsAFailureRecordedAfterItBegan() {
    val h = PayHeld()
    h.pay.restore()
    h.pay.purchase("pro")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("declined"))
    h.pay.restored(h.restores[0], listOf("coins"))
    check(h.pay.owns("coins")) { "the restore's ownership applies" }
    check(h.pay.error.value?.message == "declined") { "a restore that began before the failure cleared it: ${payState(h.pay)}" }
}

fun testPayEachRestoreIsJudgedByWhenItBegan() {
    val h = PayHeld()
    h.pay.restore() // r1
    h.pay.purchase("pro")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("declined"))
    h.pay.restore() // r2, after the failure
    h.pay.restored(h.restores[0], emptyList())
    check(h.pay.error.value?.message == "declined") { "r1 began before the failure but cleared it: ${payState(h.pay)}" }
    h.pay.restored(h.restores[1], emptyList())
    check(h.pay.error.value == null) { "r2 began after the failure and clears it" }
}

fun testPayAnOlderPurchaseFailureIsDropped() {
    val h = PayHeld()
    h.pay.purchase("pro")
    h.pay.purchase("coins")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("pro cancelled"))
    check(h.pay.purchasing.value == "coins" && h.pay.error.value == null) { "an older failure touched the newer purchase: ${payState(h.pay)}" }
    h.pay.purchaseSucceeded(h.purchases[1])
    check(h.pay.purchasing.value == null && h.pay.error.value == null && h.pay.ownedProductIds.value == setOf("coins")) {
        "after the newer one: ${payState(h.pay)}"
    }
}

fun testPayAnOlderPurchaseLateSuccess() {
    val h = PayHeld()
    h.pay.purchase("pro")
    h.pay.purchase("coins")
    h.pay.purchaseSucceeded(h.purchases[0])
    check(h.pay.owns("pro")) { "a late success still grants ownership" }
    check(h.pay.purchasing.value == "coins") { "a late success ended the newer purchase: ${payState(h.pay)}" }
}

fun testPayTheSameProductTwice() {
    val h = PayHeld()
    h.pay.purchase("pro")
    h.pay.purchase("pro")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("first cancelled"))
    check(h.pay.purchasing.value == "pro" && h.pay.error.value == null) { "the first attempt ended the second: ${payState(h.pay)}" }
    h.pay.purchaseSucceeded(h.purchases[1])
    check(h.pay.purchasing.value == null && h.pay.owns("pro")) { "the second completes" }
}

fun testPayRestoreOrCatalogFailureDoesNotEndAPurchase() {
    val h = PayHeld()
    h.pay.purchase("pro")
    h.pay.restore()
    h.pay.restoreFailed(h.restores[0], RuntimeException("restore offline"))
    check(h.pay.purchasing.value == "pro" && h.pay.error.value?.message == "restore offline") { "a restore failure ended the purchase: ${payState(h.pay)}" }
    h.pay.productsFailed(RuntimeException("catalog offline"))
    check(h.pay.purchasing.value == "pro") { "a catalog failure ended the purchase" }
    h.pay.entitled(listOf("coins"))
    check(h.pay.purchasing.value == "pro" && h.pay.error.value?.message == "catalog offline") { "entitled touched more than ownership" }
}

fun testPayBackgroundResultsNeverClearAPurchaseFailure() {
    val h = PayHeld()
    h.pay.purchase("ghost")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("unknown product"))
    h.pay.productsLoaded(listOf(PyreonProduct("pro", "Pro", "$4.99")))
    h.pay.entitled(listOf("pro"))
    check(h.pay.error.value?.message == "unknown product" && h.pay.owns("pro")) { "a background result cleared the failure: ${payState(h.pay)}" }
}

fun testPayPendingApprovalClearsOnlyItsOwnError() {
    val h = PayHeld()
    h.pay.purchase("pro")
    h.pay.purchaseFailed(h.purchases[0], RuntimeException("pending"))
    h.pay.purchaseSucceeded(h.purchases[0]) // the approval
    check(h.pay.owns("pro") && h.pay.error.value == null) { "the approval completes the purchase that reported pending: ${payState(h.pay)}" }

    val k = PayHeld()
    k.pay.purchase("pro")
    k.pay.purchaseFailed(k.purchases[0], RuntimeException("pending"))
    k.pay.purchase("coins")
    k.pay.purchaseFailed(k.purchases[1], RuntimeException("declined"))
    k.pay.purchaseSucceeded(k.purchases[0])
    check(k.pay.error.value?.message == "declined") { "a late approval cleared a newer failure: ${payState(k.pay)}" }
}

fun main() {
    testPayConnectStoreIsANamedLimitationOnAndroid()
    testPayInitialState()
    testPayProductsLoaded()
    testPayPurchaseFlow()
    testPayPurchaseFailure()
    testPayRestore()
    testPayConnectAndPurchaseRoutes()
    testPayConnectIsIdempotent()
    testPayPurchaseBeforeConnectIsNoop()
    testPayReactiveFieldShapes()
    testPayRestoreKeepsAFailureRecordedAfterItBegan()
    testPayEachRestoreIsJudgedByWhenItBegan()
    testPayAnOlderPurchaseFailureIsDropped()
    testPayAnOlderPurchaseLateSuccess()
    testPayTheSameProductTwice()
    testPayRestoreOrCatalogFailureDoesNotEndAPurchase()
    testPayBackgroundResultsNeverClearAPurchaseFailure()
    testPayPendingApprovalClearsOnlyItsOwnError()
    println("[PyreonPaymentsTest] all smoke tests passed")
}

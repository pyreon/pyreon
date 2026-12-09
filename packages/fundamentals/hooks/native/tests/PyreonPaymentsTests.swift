// Executable checks for PyreonPayments: every result names its operation and writes only the state that is still
// that operation's (issue #5080 and its class). A fake store holds each operation open, so the tests finish them in
// the order a slow App Store can: a connect-time read after a purchase failed, a catalog after a purchase, an older
// purchase after a newer one, a restore after another restore. The same sequences run against the Kotlin container
// (PyreonPaymentsTest.kt) and the web hook (usePayments.test.ts).
//
// NOT @main: this directory's single @main (PyreonBluetoothTests) calls `runAll()`.

import Foundation

/// A store whose every operation waits until the test finishes it.
final class FakePaymentStore: PyreonPaymentStore {
    var loads: [(Result<[PyreonProduct], PyreonPaymentsError>) -> Void] = []
    var purchases: [(id: String, done: (Result<Void, PyreonPaymentsError>) -> Void)] = []
    var entitlementReads: [([String]) -> Void] = []
    var transactionListener: ((String) -> Void)?
    var stopped = 0

    func loadProducts(_ ids: [String], _ done: @escaping (Result<[PyreonProduct], PyreonPaymentsError>) -> Void) {
        loads.append(done)
    }
    func purchase(_ id: String, _ done: @escaping (Result<Void, PyreonPaymentsError>) -> Void) {
        purchases.append((id, done))
    }
    func currentEntitlements(_ done: @escaping ([String]) -> Void) { entitlementReads.append(done) }
    func listenForTransactions(_ owned: @escaping (String) -> Void) { transactionListener = owned }
    func stop() { stopped += 1 }

    func finishLoad(_ products: [PyreonProduct]) { loads.removeFirst()(.success(products)) }
    func failLoad(_ failure: PyreonPaymentsError) { loads.removeFirst()(.failure(failure)) }
    func finishEntitlements(_ owned: [String]) { entitlementReads.removeFirst()(owned) }
    func finishPurchase(at index: Int = 0, _ result: Result<Void, PyreonPaymentsError>) {
        purchases.remove(at: index).done(result)
    }
}

/// A connected container whose app-provided store holds every operation (the `connect(register:)` path).
@available(iOS 17.0, macOS 14.0, *)
final class HeldActions {
    let pay = PyreonPayments()
    var purchases: [PyreonPurchase] = []
    var restores: [PyreonRestore] = []
    init() {
        pay.connect {
            PyreonPaymentActions(
                purchase: { [unowned self] p in self.purchases.append(p) },
                restore: { [unowned self] r in self.restores.append(r) }
            )
        }
    }
}

struct PaymentsFakeError: Error, Equatable { let m: String }

@available(iOS 17.0, macOS 14.0, *)
enum PyreonPaymentsTests {
    /// Every failed expectation is reported, then the run fails: one run shows each sequence that broke.
    static var failed = 0
    static func expect(_ cond: Bool, _ what: String) {
        if !cond {
            failed += 1
            FileHandle.standardError.write("FAIL: PyreonPayments: \(what)\n".data(using: .utf8)!)
        }
    }

    static let pro = PyreonProduct(id: "pro", displayName: "Pro", price: "$4.99")
    static let coins = PyreonProduct(id: "coins", displayName: "Coins", price: "$0.99")

    static func err(_ pay: PyreonPayments) -> PyreonPaymentsError? { pay.error as? PyreonPaymentsError }
    static func msg(_ pay: PyreonPayments) -> String? { (pay.error as? PaymentsFakeError)?.m }
    static func state(_ pay: PyreonPayments) -> String {
        "owned=\(pay.ownedProductIds.sorted()) purchasing=\(pay.purchasing ?? "nil") error=\(pay.error.map { "\($0)" } ?? "nil")"
    }

    static func runAll() {
        // The StoreKit edge (`connectStore`)
        connectTimeReadKeepsAFailureOfALaterPurchase()
        catalogKeepsAFailureOfAPurchaseMadeWhileItLoaded()
        anOlderStorePurchaseDoesNotEndTheNewerOne()
        aTransactionUpdateDoesNotEndAnotherPurchase()
        askToBuyApprovalCompletesThePendingPurchase()
        aCatalogFailureDoesNotEndAPurchase()
        completionsAfterTheContainerIsGoneAreDropped()
        // The shared transitions (an app's own store through `connect(register:)`)
        restoreThatBeganBeforeAFailureKeepsIt()
        eachRestoreIsJudgedByWhenItBegan()
        anOlderPurchaseFailureIsDropped()
        theSameProductTwice()
        aRestoreOrCatalogFailureDoesNotEndAPurchase()
        catalogClearsOnlyACatalogFailure()
        aSupersededOperationOfAnyKindWritesNothingButOwnership()
        aLateSuccessClearsAFailureForTheSameProduct()
        unknownTokensAreIgnoredWithAWarning()
        if failed > 0 { exit(1) }
        print("[PyreonPaymentsTests] all assertions passed")
    }

    /// #5080: products are shown, the connect-time ownership read is still running, and a purchase fails at once.
    /// The read must not wipe that failure (the StoreKit test saw `purchasing=nil error=nil`).
    static func connectTimeReadKeepsAFailureOfALaterPurchase() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro", "coins"], store: store)
        store.finishLoad([pro, coins])
        expect(pay.products.map(\.id) == ["pro", "coins"], "the catalog is applied")
        pay.purchase("unknown")
        store.finishPurchase(.failure(.unknownProduct("unknown")))
        store.finishEntitlements(["pro"])
        expect(pay.owns("pro"), "connect-time entitlements still apply")
        expect(pay.purchasing == nil, "the failed purchase is over")
        expect(err(pay) == .unknownProduct("unknown"), "the connect-time read wiped the purchase failure: \(state(pay))")
    }

    static func catalogKeepsAFailureOfAPurchaseMadeWhileItLoaded() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro"], store: store)
        pay.purchase("pro")
        store.finishPurchase(.failure(.cancelled))
        store.finishLoad([pro])
        expect(err(pay) == .cancelled, "the catalog wiped a purchase failure recorded while it loaded")
    }

    static func anOlderStorePurchaseDoesNotEndTheNewerOne() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro", "coins"], store: store)
        store.finishLoad([pro, coins])
        store.finishEntitlements([])
        pay.purchase("pro")
        pay.purchase("coins")
        store.finishPurchase(.failure(.cancelled)) // the "pro" sheet, superseded
        expect(pay.purchasing == "coins", "an older purchase's failure ended the newer purchase")
        expect(pay.error == nil, "an older purchase's failure replaced what the newer one reports")
        store.finishPurchase(.success(()))
        expect(pay.purchasing == nil && pay.owns("coins") && !pay.owns("pro"), "the newer purchase completes: \(state(pay))")

        pay.purchase("pro")
        pay.purchase("coins")
        store.finishPurchase(.success(())) // the older one succeeds late: ownership is a fact
        expect(pay.owns("pro"), "a late success still grants ownership")
        expect(pay.purchasing == "coins", "a late success ended the newer purchase")
    }

    static func aTransactionUpdateDoesNotEndAnotherPurchase() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro", "coins"], store: store)
        store.finishLoad([pro, coins])
        pay.purchase("coins")
        store.transactionListener?("pro") // bought on another device, arriving mid-purchase
        expect(pay.owns("pro"), "the other product is owned")
        expect(pay.purchasing == "coins", "a transaction update for another product ended the purchase")
    }

    static func askToBuyApprovalCompletesThePendingPurchase() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro"], store: store)
        store.finishLoad([pro])
        pay.purchase("pro")
        store.finishPurchase(.failure(.pending))
        expect(err(pay) == .pending && pay.purchasing == nil, "pending is reported: \(state(pay))")
        store.transactionListener?("pro") // the approval
        expect(pay.owns("pro"), "the approval grants ownership")
        expect(pay.error == nil, "the approval completes the purchase that reported pending: \(state(pay))")
    }

    static func aCatalogFailureDoesNotEndAPurchase() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro"], store: store)
        pay.purchase("pro")
        store.failLoad(.store("offline"))
        expect(err(pay) == .store("offline"), "a catalog failure is reported")
        expect(pay.purchasing == "pro", "a catalog failure ended a purchase it did not start")
        store.finishPurchase(.failure(.unknownProduct("pro")))
        expect(pay.purchasing == nil && err(pay) == .unknownProduct("pro"), "the purchase reports its own end")
    }

    static func completionsAfterTheContainerIsGoneAreDropped() {
        let store = FakePaymentStore()
        weak var gone: PyreonPayments?
        do {
            let pay = PyreonPayments()
            gone = pay
            pay.connectStore(["pro"], store: store)
            pay.purchase("pro")
        }
        expect(gone == nil, "the store's pending work does not keep the container alive")
        expect(store.stopped == 1, "a released container stops the store's transaction listener")
        store.finishLoad([pro])
        store.finishPurchase(.success(()))
        store.transactionListener?("pro")
        expect(store.entitlementReads.isEmpty, "a released container starts no connect-time read")
    }

    static func restoreThatBeganBeforeAFailureKeepsIt() {
        let h = HeldActions()
        h.pay.restore()
        h.pay.purchase("pro")
        h.pay.purchaseFailed(h.purchases[0], PaymentsFakeError(m: "declined"))
        h.pay.restored(h.restores[0], ["coins"])
        expect(h.pay.owns("coins"), "the restore's ownership applies")
        expect(msg(h.pay) == "declined", "a restore that began before the failure cleared it: \(state(h.pay))")
    }

    static func eachRestoreIsJudgedByWhenItBegan() {
        let h = HeldActions()
        h.pay.restore() // r1
        h.pay.purchase("pro")
        h.pay.purchaseFailed(h.purchases[0], PaymentsFakeError(m: "declined"))
        h.pay.restore() // r2, after the failure
        h.pay.restored(h.restores[0], [])
        expect(msg(h.pay) == "declined", "r1 began before the failure but cleared it: \(state(h.pay))")
        h.pay.restored(h.restores[1], [])
        expect(h.pay.error == nil, "r2 began after the failure and clears it")
    }

    static func anOlderPurchaseFailureIsDropped() {
        let h = HeldActions()
        h.pay.purchase("pro")
        h.pay.purchase("coins")
        h.pay.purchaseFailed(h.purchases[0], PaymentsFakeError(m: "pro cancelled"))
        expect(h.pay.purchasing == "coins" && h.pay.error == nil, "an older failure touched the newer purchase: \(state(h.pay))")
        h.pay.purchaseSucceeded(h.purchases[1])
        expect(h.pay.purchasing == nil && h.pay.error == nil && h.pay.ownedProductIds == ["coins"], "after the newer one: \(state(h.pay))")
    }

    static func theSameProductTwice() {
        let h = HeldActions()
        h.pay.purchase("pro")
        h.pay.purchase("pro")
        h.pay.purchaseFailed(h.purchases[0], PaymentsFakeError(m: "first cancelled"))
        expect(h.pay.purchasing == "pro" && h.pay.error == nil, "the first attempt ended the second: \(state(h.pay))")
        h.pay.purchaseSucceeded(h.purchases[1])
        expect(h.pay.purchasing == nil && h.pay.owns("pro"), "the second completes")
    }

    static func aRestoreOrCatalogFailureDoesNotEndAPurchase() {
        let h = HeldActions()
        h.pay.purchase("pro")
        h.pay.restore()
        h.pay.restoreFailed(h.restores[0], PaymentsFakeError(m: "restore offline"))
        expect(h.pay.purchasing == "pro" && msg(h.pay) == "restore offline", "a restore failure ended the purchase: \(state(h.pay))")
        h.pay.productsFailed(h.pay.productsStarted(), PaymentsFakeError(m: "catalog offline"))
        expect(h.pay.purchasing == "pro", "a catalog failure ended the purchase")
        h.pay.entitled(["coins"])
        expect(h.pay.purchasing == "pro" && msg(h.pay) == "catalog offline", "entitled touched more than ownership")
    }

    static func catalogClearsOnlyACatalogFailure() {
        let pay = PyreonPayments()
        pay.productsFailed(pay.productsStarted(), PaymentsFakeError(m: "offline"))
        pay.productsLoaded(pay.productsStarted(), [pro])
        expect(pay.error == nil, "a catalog clears the catalog failure")
        pay.purchaseFailed(pay.purchaseStarted("pro"), PaymentsFakeError(m: "declined"))
        pay.productsLoaded(pay.productsStarted(), [pro])
        expect(msg(pay) == "declined", "a catalog cleared a purchase failure")
    }

    /// One rule, three operation kinds: op1 started, op2 started and finished, op1's result arrives late. A late
    /// failure is dropped; a late success adds only ownership (a catalog has none, so it is dropped whole).
    static func aSupersededOperationOfAnyKindWritesNothingButOwnership() {
        typealias Ops = (failOld: () -> Void, succeedOld: () -> Void, finishNew: () -> Void)
        let kinds: [(kind: String, run: (PyreonPayments) -> Ops, owned: [String], products: [String])] = [
            ("purchase", { pay in
                let a = pay.purchaseStarted("pro"); let b = pay.purchaseStarted("coins")
                return ({ pay.purchaseFailed(a, "old failed") }, { pay.purchaseSucceeded(a) }, { pay.purchaseSucceeded(b) })
            }, ["coins", "pro"], []),
            ("restore", { pay in
                let r1 = pay.restoreStarted(); let r2 = pay.restoreStarted()
                return ({ pay.restoreFailed(r1, "old failed") }, { pay.restored(r1, ["pro"]) }, { pay.restored(r2, ["coins"]) })
            }, ["coins", "pro"], []),
            ("catalog", { pay in
                let l1 = pay.productsStarted(); let l2 = pay.productsStarted()
                return ({ pay.productsFailed(l1, "old failed") }, { pay.productsLoaded(l1, [pro]) }, { pay.productsLoaded(l2, [coins]) })
            }, [], ["coins"]),
        ]
        for k in kinds {
            let failing = PyreonPayments()
            let f = k.run(failing)
            f.finishNew(); f.failOld()
            expect(failing.error == nil && failing.purchasing == nil, "\(k.kind): a late failure was recorded: \(state(failing))")
            let succeeding = PyreonPayments()
            let s = k.run(succeeding)
            s.finishNew(); s.succeedOld()
            expect(succeeding.ownedProductIds.sorted() == k.owned, "\(k.kind): late success ownership: \(state(succeeding))")
            expect(succeeding.products.map(\.id) == k.products, "\(k.kind): a late catalog replaced the newer one")
        }
    }

    static func aLateSuccessClearsAFailureForTheSameProduct() {
        let pay = PyreonPayments()
        let first = pay.purchaseStarted("pro")
        let second = pay.purchaseStarted("pro")
        pay.purchaseFailed(second, "second attempt declined")
        pay.purchaseSucceeded(first)
        expect(pay.owns("pro") && pay.error == nil, "the user owns the product but its failure is still shown: \(state(pay))")
    }

    static func unknownTokensAreIgnoredWithAWarning() {
        var warnings: [String] = []
        let pay = PyreonPayments()
        pay.warn = { warnings.append($0) }
        let other = PyreonPayments()
        other.warn = { _ in }
        pay.purchaseFailed(pay.purchaseStarted("pro"), "declined")
        pay.restored(other.restoreStarted(), ["coins"])
        expect(msg(pay) == nil && err(pay) == .store("declined"), "another container's restore cleared this one's failure: \(state(pay))")
        expect(!pay.owns("coins"), "another container's restore granted ownership")
        expect(warnings.count == 1 && warnings[0].contains("[Pyreon] usePayments.restored: this PyreonRestore was not issued by this container"),
               "no warning for an unknown token: \(warnings)")
        let b = pay.purchaseStarted("coins")
        let stale = pay.purchaseStarted("pro")
        _ = b
        pay.purchaseFailed(pay.purchaseStarted("coins"), "x")
        pay.purchaseFailed(stale, "late")
        expect(warnings.count == 1, "a stale token this container issued warned: \(warnings)")
    }
}

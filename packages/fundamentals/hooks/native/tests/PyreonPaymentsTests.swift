// Executable checks for PyreonPayments: every store completion writes only the state that is still its own
// (issue #5080). A fake store holds each operation open, so the tests finish them in the order a slow App Store
// can: a connect-time restore after a purchase failed, a catalog after a purchase, an older purchase after a
// newer one. The same sequences run against the Kotlin container (PyreonPaymentsTest.kt) and the web hook
// (usePayments.test.ts).
//
// NOT @main: this directory's single @main (PyreonBluetoothTests) calls `runAll()`.

import Foundation

/// A store whose every operation waits until the test finishes it.
final class FakePaymentStore: PyreonPaymentStore {
    var loads: [(Result<[PyreonProduct], PyreonPaymentsError>) -> Void] = []
    var purchases: [(id: String, done: (Result<String, PyreonPaymentsError>) -> Void)] = []
    var entitlementReads: [([String]) -> Void] = []
    var transactionListener: ((String) -> Void)?
    var stopped = 0

    func loadProducts(_ ids: [String], _ done: @escaping (Result<[PyreonProduct], PyreonPaymentsError>) -> Void) {
        loads.append(done)
    }
    func purchase(_ id: String, _ done: @escaping (Result<String, PyreonPaymentsError>) -> Void) {
        purchases.append((id, done))
    }
    func currentEntitlements(_ done: @escaping ([String]) -> Void) { entitlementReads.append(done) }
    func listenForTransactions(_ owned: @escaping (String) -> Void) { transactionListener = owned }
    func stop() { stopped += 1 }

    func finishLoad(_ products: [PyreonProduct]) { loads.removeFirst()(.success(products)) }
    func failLoad(_ failure: PyreonPaymentsError) { loads.removeFirst()(.failure(failure)) }
    func finishEntitlements(_ owned: [String]) { entitlementReads.removeFirst()(owned) }
    func finishPurchase(_ result: Result<String, PyreonPaymentsError>) { purchases.removeFirst().done(result) }
}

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

    static func runAll() {
        connectTimeRestoreKeepsAFailureOfALaterPurchase()
        catalogKeepsAFailureOfAPurchaseMadeWhileItLoaded()
        userRestoreKeepsAFailureRecordedAfterItBegan()
        userRestoreClearsAFailureFromBeforeItBegan()
        anOlderPurchaseDoesNotEndTheNewerOne()
        aTransactionUpdateDoesNotEndAnotherPurchase()
        aCatalogFailureDoesNotEndAPurchase()
        completionsAfterTheContainerIsGoneAreDropped()
        pureTransitionsFollowTheSameRule()
        if failed > 0 { exit(1) }
        print("[PyreonPaymentsTests] all assertions passed")
    }

    /// #5080: products are shown, the connect-time restore is still reading entitlements, and a purchase fails
    /// at once. The restore must not wipe that failure (the StoreKit test saw `purchasing=nil error=nil`).
    static func connectTimeRestoreKeepsAFailureOfALaterPurchase() {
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
        expect(err(pay) == .unknownProduct("unknown"), "the connect-time restore wiped the purchase failure: \(String(describing: pay.error))")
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

    static func userRestoreKeepsAFailureRecordedAfterItBegan() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro"], store: store)
        store.finishLoad([pro])
        store.finishEntitlements([])
        pay.restore()
        pay.purchase("pro")
        store.finishPurchase(.failure(.store("declined")))
        store.finishEntitlements(["coins"])
        expect(pay.owns("coins"), "the restore's ownership applies")
        expect(err(pay) == .store("declined"), "a restore that began before the failure cleared it")
    }

    static func userRestoreClearsAFailureFromBeforeItBegan() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro"], store: store)
        store.finishLoad([pro])
        store.finishEntitlements([])
        pay.purchase("pro")
        store.finishPurchase(.failure(.cancelled))
        pay.restore()
        store.finishEntitlements(["pro"])
        expect(pay.error == nil, "a restore the user started after a failure clears it")
        expect(pay.owns("pro"), "and applies ownership")
    }

    static func anOlderPurchaseDoesNotEndTheNewerOne() {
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
        store.finishPurchase(.success("coins"))
        expect(pay.purchasing == nil && pay.owns("coins"), "the newer purchase completes")

        pay.purchase("pro")
        pay.purchase("coins")
        store.finishPurchase(.success("pro")) // the older one succeeds late: ownership is a fact
        expect(pay.owns("pro"), "a late success still grants ownership")
        expect(pay.purchasing == "coins", "a late success ended the newer purchase")
    }

    static func aTransactionUpdateDoesNotEndAnotherPurchase() {
        let store = FakePaymentStore()
        let pay = PyreonPayments()
        pay.connectStore(["pro", "coins"], store: store)
        store.finishLoad([pro, coins])
        pay.purchase("coins")
        store.transactionListener?("pro") // an Ask to Buy approval arriving mid-purchase
        expect(pay.owns("pro"), "the approved product is owned")
        expect(pay.purchasing == "coins", "a transaction update for another product ended the purchase")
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
        store.finishPurchase(.success("pro"))
        store.transactionListener?("pro")
        expect(store.entitlementReads.isEmpty, "a released container starts no connect-time read")
    }

    /// The rule holds for an app's own store wired through `connect(register:)` too.
    static func pureTransitionsFollowTheSameRule() {
        let pay = PyreonPayments()
        var restores = 0
        pay.connect { PyreonPaymentActions(purchase: { _ in }, restore: { restores += 1 }) }
        pay.purchaseFailed(PyreonPaymentsError.cancelled)
        pay.productsLoaded([pro])
        expect(err(pay) == .cancelled, "productsLoaded cleared a failure no load caused")
        pay.restored(["pro"])
        expect(err(pay) == .cancelled, "restored(ids) with no restore() waiting cleared a failure")
        expect(pay.owns("pro"), "and still applied ownership")
        pay.restore()
        expect(restores == 1, "restore() routes through the actions")
        pay.restored([])
        expect(pay.error == nil, "restored(ids) completing a restore() clears a failure from before it")
        pay.purchaseStarted("coins")
        pay.purchaseSucceeded("pro")
        expect(pay.purchasing == "coins", "purchaseSucceeded of another product ended the purchase")
        pay.purchaseSucceeded("coins")
        expect(pay.purchasing == nil, "purchaseSucceeded of the purchasing product ends it")
    }
}

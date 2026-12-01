// StoreKitPaymentsTests — PAY-1: the StoreKit 2 edge of `PyreonPayments`
// (`connectStore`) against a local StoreKit configuration on the iOS Simulator.
// No App Store Connect account is involved: StoreKit Testing serves the
// products in PyreonPayments.storekit (this target's resource) and completes
// purchases locally, through the real StoreKit 2 API the shipping app calls.
//
// A hosted unit test rather than a UI test, deliberately: `SKTestSession` must
// run in the process that calls StoreKit, which is the app, and a UI test runs
// in its own process. The container is the one the shared source lowers
// `usePayments()` to (src/PaymentsPage.tsx); its emit is covered by the
// compile gates and the Android twin, PaymentsInstrumentedTest.kt.
//
// Fresh state: every test starts from the configuration's default state with
// no transactions (`resetToDefaultState` + `clearTransactions`), however the
// test or attempt before it ended.

import StoreKitTest
import XCTest
@testable import PyreonRouterDemo

/// A wait that ran out; its description carries the container's state (the only artifact of a CI-only failure).
struct WaitTimeout: Error, CustomStringConvertible {
    let description: String
}

@MainActor
final class StoreKitPaymentsTests: XCTestCase {
    private let pro = "com.pyreon.demo.pro"
    private let coins = "com.pyreon.demo.coins"
    private var session: SKTestSession!

    override func setUp() async throws {
        let url = try XCTUnwrap(
            Bundle(for: StoreKitPaymentsTests.self).url(forResource: "PyreonPayments", withExtension: "storekit"),
            "PyreonPayments.storekit is not in the test bundle's resources"
        )
        session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.disableDialogs = true
        session.clearTransactions()
    }

    override func tearDown() async throws {
        session?.clearTransactions()
    }

    private func describe(_ pay: PyreonPayments) -> String {
        "products=\(pay.products.map(\.id)) owned=\(pay.ownedProductIds.sorted()) purchasing=\(pay.purchasing ?? "nil") error=\(pay.error.map { String(describing: $0) } ?? "nil")"
    }

    /// Polls `condition` on the main actor; on timeout fails with the container's whole state.
    private func waitFor(_ what: String, _ pay: PyreonPayments, timeout: TimeInterval = 20, _ condition: () -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        throw WaitTimeout(description: "timed out waiting for \(what) — \(describe(pay))")
    }

    private func connected() async throws -> PyreonPayments {
        let pay = PyreonPayments()
        pay.connectStore([pro, coins])
        try await waitFor("the store's products", pay) { pay.products.count == 2 }
        return pay
    }

    func test_connectStoreLoadsTheConfiguredProductsInOrder() async throws {
        let pay = try await connected()
        XCTAssertEqual(pay.products.map(\.id), [pro, coins], "products are not in the order connectStore was given")
        XCTAssertEqual(pay.products.map(\.displayName), ["Pyreon Pro", "100 Coins"])
        XCTAssertTrue(pay.products[0].price.contains("4.99"), "the price is the store's formatted price: \(pay.products[0].price)")
        XCTAssertNil(pay.error, describe(pay))
        XCTAssertFalse(pay.owns(pro), "nothing is owned before a purchase: \(describe(pay))")
    }

    func test_purchaseCompletesThroughStoreKitAndOwnsTheProduct() async throws {
        let pay = try await connected()
        pay.purchase(pro)
        XCTAssertEqual(pay.purchasing, pro, "purchase(id) did not enter the purchasing state")
        try await waitFor("the purchase to complete", pay) { pay.owns(pro) && pay.purchasing == nil }
        XCTAssertNil(pay.error, describe(pay))
        // StoreKit itself records the entitlement: the transaction was verified and finished.
        var entitled: [String] = []
        for await result in Transaction.currentEntitlements {
            if case .verified(let transaction) = result { entitled.append(transaction.productID) }
        }
        XCTAssertEqual(entitled, [pro], "StoreKit holds no entitlement for the purchase")
    }

    func test_aFreshContainerRestoresWhatWasBought() async throws {
        let buyer = try await connected()
        buyer.purchase(pro)
        try await waitFor("the purchase to complete", buyer) { buyer.owns(pro) }

        // A reinstall or a second device: a new container, nothing in memory.
        let fresh = PyreonPayments()
        fresh.restore()
        XCTAssertFalse(fresh.owns(pro), "restore() before connectStore must be a no-op")
        fresh.connectStore([pro, coins])
        try await waitFor("ownership restored from the store at connect", fresh) { fresh.owns(pro) }
        fresh.restore()
        try await Task.sleep(nanoseconds: 500_000_000)
        XCTAssertTrue(fresh.owns(pro), "restore() dropped the owned product: \(describe(fresh))")
        XCTAssertNil(fresh.error, describe(fresh))
    }

    func test_aPurchaseOfAnUnloadedProductFailsByName() async throws {
        let pay = try await connected()
        pay.purchase("com.pyreon.demo.unknown")
        try await waitFor("the failure", pay) { pay.purchasing == nil && pay.error != nil }
        XCTAssertEqual(pay.error as? PyreonPaymentsError, .unknownProduct("com.pyreon.demo.unknown"), describe(pay))
        XCTAssertFalse(pay.owns("com.pyreon.demo.unknown"))
    }
}

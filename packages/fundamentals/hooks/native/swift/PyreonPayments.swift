// PyreonPayments — the SwiftUI side of Pyreon's cross-platform in-app
// purchase story (Tier 3). Mirrors a `usePayments` reactive surface and the
// Kotlin `PyreonPayments` one-for-one.
//
// ## What this delivers
//
// An `@Observable` reactive purchase-state container a paywall UI binds to:
//
//     pay.products        // the available products (id / name / price)
//     pay.ownedProductIds // product ids the user has purchased
//     pay.purchasing      // the product id currently being purchased, nil if idle
//     pay.error           // most recent failure, nil on success
//     pay.owns(id)        // convenience: is this product owned?
//
// A SwiftUI paywall reads `pay.products` to render the offer list, gates the
// premium feature on `pay.owns("pro")`, and shows a spinner on the row whose
// id equals `pay.purchasing`.
//
// ## Pure state + INJECTED store actions
//
// The purchase MECHANISM (StoreKit `Product.products(for:)` / `.purchase()` /
// `Transaction.updates`) is async + app-orchestrated — you trigger a purchase
// from a button and the SDK resolves later. So `PyreonPayments` is the
// reactive STATE + pure transitions (`productsLoaded` / `purchaseStarted` /
// `purchaseSucceeded` / `purchaseFailed` / `restored`), plus an INJECTED
// action seam: `connect(register:)` takes the app's StoreKit-backed
// `PyreonPaymentActions` (`purchase` / `restore`), and `purchase(_:)` /
// `restore()` route through it. The container stays StoreKit-free + fully
// unit-testable; the real StoreKit wiring is the app's / a device follow-up.
//
// ## The StoreKit 2 edge (`connectStore`)
//
// `connectStore(_ productIds:)` wires the container to the App Store itself,
// so a paywall written once in the shared source works with no app code:
//
//   - products: `Product.products(for:)`, kept in the order the ids were
//     given, `displayPrice` as the formatted price;
//   - purchase: `Product.purchase()`; a VERIFIED transaction is finished and
//     the id becomes owned; cancel / pending / unverified / unknown id each
//     land in `error` (a `PyreonPaymentsError`) with `purchasing` cleared;
//   - ownership: `Transaction.currentEntitlements` (verified, not revoked) is
//     read at connect and by `restore()`, so a reinstall or a second device
//     owns what was bought; `Transaction.updates` (Ask to Buy approvals,
//     purchases made elsewhere) is listened to for the container's lifetime.
//
// Proven on an iOS Simulator against a local `.storekit` configuration
// (StoreKit Testing, no App Store Connect account): examples/native-router-demo
// `StoreKitTests/StoreKitPaymentsTests.swift`. A shipping app needs the same
// product ids configured in App Store Connect; nothing in this file changes.
//
// ## Relationship to the PMTC compiler emit
//
// `const pay = usePayments()` lowers to `@State private var pay = PyreonPayments()`;
// reads become container reads, and `pay.connectStore([...])` / `pay.purchase(id)`
// / `pay.restore()` flow through unchanged.

import Foundation
import Observation
#if canImport(StoreKit)
import StoreKit
#endif

/// Why a StoreKit purchase or restore did not complete. `errorDescription`
/// is what the shared source reads as `pay.error.message`.
public enum PyreonPaymentsError: LocalizedError, Equatable {
    /// `purchase(id)` named an id the store did not return from `connectStore`.
    case unknownProduct(String)
    /// The user dismissed the purchase sheet.
    case cancelled
    /// The purchase waits for approval (Ask to Buy, SCA); `Transaction.updates` completes it.
    case pending
    /// StoreKit returned a transaction whose signature did not verify.
    case unverified(String)
    /// The store could not be reached or refused the request.
    case store(String)

    public var errorDescription: String? {
        switch self {
        case .unknownProduct(let id): return "No store product \"\(id)\" was loaded. Pass it to connectStore first."
        case .cancelled: return "The purchase was cancelled."
        case .pending: return "The purchase is waiting for approval."
        case .unverified(let id): return "The transaction for \"\(id)\" did not verify."
        case .store(let message): return message
        }
    }
}

/// An in-app purchase product — id + display name + formatted price.
/// Mirrors the Kotlin `PyreonProduct`.
public struct PyreonProduct: Sendable, Equatable {
    public let id: String
    public let displayName: String
    /// Localized formatted price (e.g. "$4.99") — the store already formats
    /// it per the user's storefront, so it is carried as a string.
    public let price: String

    public init(id: String, displayName: String, price: String) {
        self.id = id
        self.displayName = displayName
        self.price = price
    }
}

/// The store actions the app wires (StoreKit-backed). Returned by the app's
/// `register` so the container can drive `purchase` / `restore` without
/// importing StoreKit.
public struct PyreonPaymentActions {
    public let purchase: (String) -> Void
    public let restore: () -> Void

    public init(purchase: @escaping (String) -> Void, restore: @escaping () -> Void) {
        self.purchase = purchase
        self.restore = restore
    }
}

/// Observable purchase-state container — the SwiftUI half of `usePayments`.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonPayments {
    /// The available products (loaded from the store).
    public private(set) var products: [PyreonProduct] = []
    /// Product ids the user owns (purchased or restored).
    public private(set) var ownedProductIds: Set<String> = []
    /// The product id currently being purchased, or `nil` when idle.
    public private(set) var purchasing: String?
    /// Most recent failure, or `nil` on success / before first action.
    public private(set) var error: Error?

    @ObservationIgnored private var actions: PyreonPaymentActions?

    public init() {}

    /// Convenience: does the user own `productId`?
    public func owns(_ productId: String) -> Bool { ownedProductIds.contains(productId) }

    // MARK: - Pure state-machine transitions

    /// Record the loaded product catalog.
    public func productsLoaded(_ products: [PyreonProduct]) {
        self.products = products
        self.error = nil
    }

    /// Enter the purchasing state for `productId` (clear prior error).
    public func purchaseStarted(_ productId: String) {
        purchasing = productId
        error = nil
    }

    /// Complete a purchase: add to owned, clear `purchasing`.
    public func purchaseSucceeded(_ productId: String) {
        ownedProductIds.insert(productId)
        purchasing = nil
    }

    /// Fail a purchase: set `error`, clear `purchasing`. Ownership unchanged.
    public func purchaseFailed(_ failure: Error) {
        error = failure
        purchasing = nil
    }

    /// Apply a restore: union the restored ids into owned, clear `error`.
    public func restored(_ productIds: [String]) {
        ownedProductIds.formUnion(productIds)
        error = nil
    }

    // MARK: - Injected store-action edge

    /// Wire the app's StoreKit-backed actions. Idempotent — a second call
    /// while connected is a no-op.
    public func connect(register: () -> PyreonPaymentActions) {
        guard actions == nil else { return }
        actions = register()
    }

    /// Trigger a purchase via the injected actions + enter the purchasing
    /// state. No-op (records nothing) if not connected.
    public func purchase(_ productId: String) {
        guard let actions else { return }
        purchaseStarted(productId)
        actions.purchase(productId)
    }

    /// Trigger a restore via the injected actions. No-op if not connected.
    public func restore() {
        actions?.restore()
    }

    // MARK: - StoreKit 2 edge

    #if canImport(StoreKit)
    @ObservationIgnored private var storeProducts: [String: Product] = [:]
    @ObservationIgnored private var updates: Task<Void, Never>?

    deinit { updates?.cancel() }
    #endif

    /// Wire the container to the App Store (StoreKit 2): load `productIds`,
    /// read what the user already owns, and listen for transactions for the
    /// container's lifetime. Idempotent, like `connect(register:)`.
    public func connectStore(_ productIds: [String]) {
        #if canImport(StoreKit)
        guard actions == nil else { return }
        connect {
            PyreonPaymentActions(
                purchase: { [weak self] id in Task { @MainActor in await self?.storePurchase(id) } },
                restore: { [weak self] in Task { @MainActor in await self?.storeRestore() } }
            )
        }
        updates = Task { @MainActor [weak self] in
            for await result in Transaction.updates {
                await self?.storeTransaction(result)
            }
        }
        Task { @MainActor [weak self] in
            await self?.storeLoad(productIds)
            await self?.storeRestore()
        }
        #else
        purchaseFailed(PyreonPaymentsError.store("StoreKit is not available on this platform."))
        #endif
    }

    #if canImport(StoreKit)
    @MainActor
    private func storeLoad(_ productIds: [String]) async {
        do {
            let found = try await Product.products(for: productIds)
            var byId: [String: Product] = [:]
            for product in found { byId[product.id] = product }
            storeProducts = byId
            productsLoaded(productIds.compactMap { id in
                byId[id].map { PyreonProduct(id: $0.id, displayName: $0.displayName, price: $0.displayPrice) }
            })
        } catch {
            purchaseFailed(PyreonPaymentsError.store(error.localizedDescription))
        }
    }

    @MainActor
    private func storePurchase(_ productId: String) async {
        guard let product = storeProducts[productId] else {
            purchaseFailed(PyreonPaymentsError.unknownProduct(productId))
            return
        }
        do {
            switch try await product.purchase() {
            case .success(let verification):
                guard case .verified(let transaction) = verification else {
                    purchaseFailed(PyreonPaymentsError.unverified(productId))
                    return
                }
                await transaction.finish()
                purchaseSucceeded(transaction.productID)
            case .userCancelled:
                purchaseFailed(PyreonPaymentsError.cancelled)
            case .pending:
                purchaseFailed(PyreonPaymentsError.pending)
            @unknown default:
                purchaseFailed(PyreonPaymentsError.store("The store returned an unknown purchase result."))
            }
        } catch {
            purchaseFailed(PyreonPaymentsError.store(error.localizedDescription))
        }
    }

    /// Ownership from the store's current entitlements (verified, not revoked).
    @MainActor
    private func storeRestore() async {
        var owned: [String] = []
        for await result in Transaction.currentEntitlements {
            if case .verified(let transaction) = result, transaction.revocationDate == nil {
                owned.append(transaction.productID)
            }
        }
        restored(owned)
    }

    @MainActor
    private func storeTransaction(_ result: VerificationResult<Transaction>) async {
        guard case .verified(let transaction) = result else { return }
        await transaction.finish()
        if transaction.revocationDate == nil { purchaseSucceeded(transaction.productID) }
    }
    #endif
}

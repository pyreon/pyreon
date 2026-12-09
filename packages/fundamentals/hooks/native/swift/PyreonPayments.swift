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

/// The store edge `connectStore` drives: StoreKit 2 in an app
/// (`PyreonStoreKitPaymentStore`), a fake in the unit tests, which complete
/// each operation in whatever order the test needs. Every completion runs on
/// the main thread. Internal: the public seam for an app's own store is
/// `connect(register:)`.
protocol PyreonPaymentStore: AnyObject {
    /// The products for `ids`, in the order given; an id the store does not know is left out.
    func loadProducts(_ ids: [String], _ done: @escaping (Result<[PyreonProduct], PyreonPaymentsError>) -> Void)
    /// Buy `id`; succeeds with the product id the store now entitles.
    func purchase(_ id: String, _ done: @escaping (Result<String, PyreonPaymentsError>) -> Void)
    /// The product ids the user is currently entitled to.
    func currentEntitlements(_ done: @escaping ([String]) -> Void)
    /// Purchases completed outside `purchase` (Ask to Buy approvals, other devices), for the container's lifetime.
    func listenForTransactions(_ owned: @escaping (String) -> Void)
    /// Stop listening. Called when the container goes away.
    func stop()
}

/// Observable purchase-state container — the SwiftUI half of `usePayments`.
///
/// ## Who may write `error` and `purchasing` (the stale-completion rule)
///
/// Store work is asynchronous, so a completion can arrive after the user has
/// moved on. Each completion therefore writes only the state that is still
/// its own, the same on every target (web `usePayments`, Kotlin, Swift):
///
///   - `error` holds the latest failure. A completion clears it only when no
///     failure was recorded after its operation began. A purchase begins at
///     `purchase(id)` / `purchaseStarted(id)` (which clear `error` then); a
///     restore begins at `restore()`. Results that no user action started (the
///     catalog, `restored(ids)` with no `restore()` waiting, connect-time
///     entitlements) never clear `error`.
///   - `purchasing` belongs to the latest purchase: a success or failure of
///     anything else (an older purchase, a transaction update, a catalog load)
///     leaves it alone.
///   - `ownedProductIds` only grows, so an ownership fact applies whenever it arrives.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonPayments {
    /// The available products (loaded from the store).
    public private(set) var products: [PyreonProduct] = []
    /// Product ids the user owns (purchased or restored).
    public private(set) var ownedProductIds: Set<String> = []
    /// The product id currently being purchased, or `nil` when idle.
    public private(set) var purchasing: String?
    /// Most recent failure, or `nil` before the first one and after a later
    /// operation succeeded (see the stale-completion rule above).
    public private(set) var error: Error?

    @ObservationIgnored private var actions: PyreonPaymentActions?
    /// Bumped by every recorded failure: a completion compares it with the value when its operation began.
    @ObservationIgnored private var failures = 0
    /// `failures` when the latest `restore()` began; nil when no restore is waiting.
    @ObservationIgnored private var restoreBegan: Int?
    /// Bumped by every purchase start: a store purchase completion owns `purchasing` only while it matches.
    @ObservationIgnored private var purchaseToken = 0
    @ObservationIgnored private var store: PyreonPaymentStore?

    public init() {}

    deinit { store?.stop() }

    /// Convenience: does the user own `productId`?
    public func owns(_ productId: String) -> Bool { ownedProductIds.contains(productId) }

    // MARK: - Pure state-machine transitions

    /// Record the loaded product catalog. Leaves `error` alone: no user action
    /// started the load, so a failure next to it is not its to clear.
    public func productsLoaded(_ products: [PyreonProduct]) {
        self.products = products
    }

    /// Enter the purchasing state for `productId` (clear prior error).
    public func purchaseStarted(_ productId: String) {
        purchaseToken += 1
        purchasing = productId
        error = nil
    }

    /// Complete a purchase: add to owned; clear `purchasing` when it names this product.
    public func purchaseSucceeded(_ productId: String) {
        ownedProductIds.insert(productId)
        if purchasing == productId { purchasing = nil }
    }

    /// Fail a purchase: set `error`, clear `purchasing`. Ownership unchanged.
    public func purchaseFailed(_ failure: Error) {
        record(failure)
        purchasing = nil
    }

    /// Apply a restore: union the restored ids into owned. Clears `error` only
    /// when it completes a `restore()` and no failure was recorded since that
    /// restore began.
    public func restored(_ productIds: [String]) {
        ownedProductIds.formUnion(productIds)
        if let began = restoreBegan, began == failures { error = nil }
        restoreBegan = nil
    }

    private func record(_ failure: Error) {
        failures += 1
        error = failure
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
        guard let actions else { return }
        restoreBegan = failures
        actions.restore()
    }

    // MARK: - The platform store edge

    /// Wire the container to the App Store (StoreKit 2): load `productIds`,
    /// read what the user already owns, and listen for transactions for the
    /// container's lifetime. Idempotent, like `connect(register:)`.
    public func connectStore(_ productIds: [String]) {
        #if canImport(StoreKit)
        connectStore(productIds, store: PyreonStoreKitPaymentStore())
        #else
        purchaseFailed(PyreonPaymentsError.store("StoreKit is not available on this platform."))
        #endif
    }

    /// `connectStore` against any `PyreonPaymentStore` (the unit tests pass a fake).
    func connectStore(_ productIds: [String], store: PyreonPaymentStore) {
        guard actions == nil else { return }
        self.store = store
        connect {
            PyreonPaymentActions(
                purchase: { [weak self] id in self?.storePurchase(id) },
                restore: { [weak self] in
                    self?.store?.currentEntitlements { [weak self] owned in self?.restored(owned) }
                }
            )
        }
        store.listenForTransactions { [weak self] id in self?.purchaseSucceeded(id) }
        store.loadProducts(productIds) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let products): self.productsLoaded(products)
            // A catalog failure is reported, but `purchasing` is not the load's to clear.
            case .failure(let failure): self.record(failure)
            }
            // Connect-time ownership: what a reinstall or a second device already owns. It is not a
            // `restore()`, so it only adds ownership and never clears an error a purchase recorded meanwhile.
            self.store?.currentEntitlements { [weak self] owned in self?.ownedProductIds.formUnion(owned) }
        }
    }

    private func storePurchase(_ productId: String) {
        let token = purchaseToken
        store?.purchase(productId) { [weak self] result in
            guard let self else { return }
            let current = token == self.purchaseToken
            switch result {
            case .success(let owned):
                self.ownedProductIds.insert(owned)
                if current { self.purchasing = nil }
            case .failure(let failure):
                // A newer purchase owns `purchasing` (and cleared `error` when it began): an older
                // purchase's failure does not end its spinner or replace what it reports.
                guard current else { return }
                self.record(failure)
                self.purchasing = nil
            }
        }
    }
}

#if canImport(StoreKit)
/// The StoreKit 2 store: `Product.products(for:)` in the order given (`displayPrice` as the price),
/// `Product.purchase()` finishing verified transactions, `Transaction.currentEntitlements` (verified, not
/// revoked) for ownership and `Transaction.updates` for purchases completed elsewhere.
@available(iOS 17.0, macOS 14.0, *)
final class PyreonStoreKitPaymentStore: PyreonPaymentStore {
    private var products: [String: Product] = [:]
    private var updates: _Concurrency.Task<Void, Never>?

    deinit { updates?.cancel() }

    func loadProducts(_ ids: [String], _ done: @escaping (Result<[PyreonProduct], PyreonPaymentsError>) -> Void) {
        _Concurrency.Task { @MainActor [weak self] in
            do {
                let found = try await Product.products(for: ids)
                var byId: [String: Product] = [:]
                for product in found { byId[product.id] = product }
                self?.products = byId
                done(.success(ids.compactMap { id in
                    byId[id].map { PyreonProduct(id: $0.id, displayName: $0.displayName, price: $0.displayPrice) }
                }))
            } catch {
                done(.failure(.store(error.localizedDescription)))
            }
        }
    }

    func purchase(_ id: String, _ done: @escaping (Result<String, PyreonPaymentsError>) -> Void) {
        _Concurrency.Task { @MainActor [weak self] in
            guard let product = self?.products[id] else {
                done(.failure(.unknownProduct(id)))
                return
            }
            do {
                switch try await product.purchase() {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        done(.failure(.unverified(id)))
                        return
                    }
                    await transaction.finish()
                    done(.success(transaction.productID))
                case .userCancelled:
                    done(.failure(.cancelled))
                case .pending:
                    done(.failure(.pending))
                @unknown default:
                    done(.failure(.store("The store returned an unknown purchase result.")))
                }
            } catch {
                done(.failure(.store(error.localizedDescription)))
            }
        }
    }

    func currentEntitlements(_ done: @escaping ([String]) -> Void) {
        _Concurrency.Task { @MainActor in
            var owned: [String] = []
            for await result in Transaction.currentEntitlements {
                if case .verified(let transaction) = result, transaction.revocationDate == nil {
                    owned.append(transaction.productID)
                }
            }
            done(owned)
        }
    }

    func listenForTransactions(_ owned: @escaping (String) -> Void) {
        updates?.cancel()
        updates = _Concurrency.Task { @MainActor in
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                await transaction.finish()
                if transaction.revocationDate == nil { owned(transaction.productID) }
            }
        }
    }

    func stop() {
        updates?.cancel()
        updates = nil
    }
}
#endif

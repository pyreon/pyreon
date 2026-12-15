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
// reactive STATE + pure transitions (`productsStarted` / `productsLoaded` /
// `productsFailed` / `purchaseStarted` / `purchaseSucceeded` / `purchaseFailed`
// / `restoreStarted` / `restored` / `restoreFailed` / `entitled`), plus an INJECTED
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

/// One purchase attempt, handed out by `purchaseStarted(_:)`. Report its
/// result with it: `purchaseSucceeded(_:)` / `purchaseFailed(_:_:)`.
public final class PyreonPurchase {
    public let productId: String
    /// The container that issued it: a token from another container is unknown there.
    weak var owner: AnyObject?
    init(productId: String, owner: AnyObject) {
        self.productId = productId
        self.owner = owner
    }
}

/// One restore, handed out by `restoreStarted()`. Report its result with it:
/// `restored(_:_:)` / `restoreFailed(_:_:)`.
public final class PyreonRestore {
    /// The issuing container's failure count when this restore began.
    let began: Int
    weak var owner: AnyObject?
    init(began: Int, owner: AnyObject) {
        self.began = began
        self.owner = owner
    }
}

/// One catalog load, handed out by `productsStarted()`. Report its result with
/// it: `productsLoaded(_:_:)` / `productsFailed(_:_:)`.
public final class PyreonProductsLoad {
    weak var owner: AnyObject?
    init(owner: AnyObject) { self.owner = owner }
}

/// The store actions the app wires (StoreKit-backed). Returned by the app's
/// `register` so the container can drive `purchase` / `restore` without
/// importing StoreKit. Each receives the operation it must report on.
public struct PyreonPaymentActions {
    public let purchase: (PyreonPurchase) -> Void
    public let restore: (PyreonRestore) -> Void

    public init(purchase: @escaping (PyreonPurchase) -> Void, restore: @escaping (PyreonRestore) -> Void) {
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
    /// Buy `id`.
    func purchase(_ id: String, _ done: @escaping (Result<Void, PyreonPaymentsError>) -> Void)
    /// The product ids the user is currently entitled to.
    func currentEntitlements(_ done: @escaping ([String]) -> Void)
    /// Purchases completed outside `purchase` (Ask to Buy approvals, other devices), for the container's lifetime.
    func listenForTransactions(_ owned: @escaping (String) -> Void)
    /// Stop listening. Called when the container goes away.
    func stop()
}

/// Observable purchase-state container — the SwiftUI half of `usePayments`.
/// Call its members on the main thread (the StoreKit edge delivers there).
///
/// ## Every result names its operation (#5080)
///
/// Store work is asynchronous, so a result can arrive after the user has moved
/// on. `purchaseStarted` / `restoreStarted` hand out a token the result must
/// present, and each result writes only the state that is still its own — the
/// same on every target (web `usePayments`, Kotlin, Swift):
///
///   - one rule for purchases, restores and catalog loads: a result of an
///     operation that a newer operation of the same kind superseded is dropped,
///     except the ownership a success grants;
///   - `error` is cleared by a new purchase, or by a result of the latest
///     operation whose kind owns it (a restore that began after the last
///     failure, a catalog after a catalog failure, a success for the product
///     whose purchase failed — Ask to Buy's approval included);
///   - a token another container issued is ignored with a warning;
///   - `ownedProductIds` only grows: a refund or an expired subscription stays
///     owned until the container is recreated (a known limit).
/// The authoritative statement is the `usePayments` manifest entry.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonPayments {
    /// Who reported the current `error`.
    private enum ErrorOwner {
        case purchase(PyreonPurchase)
        case catalog
        case other
    }

    /// The available products (loaded from the store).
    public private(set) var products: [PyreonProduct] = []
    /// Product ids the user owns (purchased or restored). Only grows.
    public private(set) var ownedProductIds: Set<String> = []
    /// The product id of the latest purchase while it runs, or `nil` when idle.
    public private(set) var purchasing: String?
    /// The latest failure, or `nil` (see the rule above for what clears it).
    public private(set) var error: Error?

    @ObservationIgnored private var actions: PyreonPaymentActions?
    /// The latest operation of each kind while it runs: only its result may write the state that kind owns.
    @ObservationIgnored private var current: PyreonPurchase?
    @ObservationIgnored private var latestRestore: PyreonRestore?
    @ObservationIgnored private var latestLoad: PyreonProductsLoad?
    /// Where an unknown token is reported: a log line in debug builds, nothing in release (the tests capture it).
    @ObservationIgnored var warn: (String) -> Void = { message in
        #if DEBUG
        print(message)
        #endif
    }
    @ObservationIgnored private var errorOwner: ErrorOwner?
    /// Bumped by every recorded failure; a restore remembers the value it began with.
    @ObservationIgnored private var failures = 0
    @ObservationIgnored private var store: PyreonPaymentStore?
    /// Purchases StoreKit left pending (Ask to Buy), completed by their approval.
    @ObservationIgnored private var pending: [String: PyreonPurchase] = [:]

    public init() {}

    deinit { store?.stop() }

    /// Convenience: does the user own `productId`?
    public func owns(_ productId: String) -> Bool { ownedProductIds.contains(productId) }

    // MARK: - Pure state-machine transitions
    //
    // One rule for the three operation kinds (purchase, restore, catalog): a result of an
    // operation that a newer operation of the same kind superseded is dropped, except the
    // ownership a success grants. A token another container issued is ignored with a warning.

    /// Whether this container issued `owner`'s token; warns about one it did not.
    private func known(_ owner: AnyObject?, _ token: String, _ method: String) -> Bool {
        if owner === self { return true }
        warn("[Pyreon] usePayments.\(method): this \(token) was not issued by this container (it came from another PyreonPayments), so the result was ignored. Report a result with the token your action was handed.")
        return false
    }

    /// Begin a catalog load.
    public func productsStarted() -> PyreonProductsLoad {
        let load = PyreonProductsLoad(owner: self)
        latestLoad = load
        return load
    }

    /// The catalog loaded. Applied only for the latest load; clears `error` when it is a catalog failure.
    public func productsLoaded(_ load: PyreonProductsLoad, _ products: [PyreonProduct]) {
        guard known(load.owner, "PyreonProductsLoad", "productsLoaded"), load === latestLoad else { return }
        latestLoad = nil
        self.products = products
        if case .catalog = errorOwner { clearError() }
    }

    /// The catalog could not be loaded. Recorded only for the latest load.
    public func productsFailed(_ load: PyreonProductsLoad, _ failure: Error) {
        guard known(load.owner, "PyreonProductsLoad", "productsFailed"), load === latestLoad else { return }
        latestLoad = nil
        record(failure, .catalog)
    }

    /// `productsFailed` with a message, as shared source reports it.
    public func productsFailed(_ load: PyreonProductsLoad, _ message: String) {
        productsFailed(load, PyreonPaymentsError.store(message))
    }

    /// Begin a purchase of `productId`: it becomes `purchasing`, `error` clears.
    @discardableResult
    public func purchaseStarted(_ productId: String) -> PyreonPurchase {
        let p = PyreonPurchase(productId: productId, owner: self)
        current = p
        purchasing = productId
        clearError()
        return p
    }

    /// The purchase completed: its product is owned. Clears `purchasing` when it
    /// is still the latest purchase, and `error` when it is a purchase failure for
    /// the same product (an Ask to Buy approval after `.pending`).
    public func purchaseSucceeded(_ purchase: PyreonPurchase) {
        guard known(purchase.owner, "PyreonPurchase", "purchaseSucceeded") else { return }
        ownedProductIds.insert(purchase.productId)
        if current === purchase {
            current = nil
            purchasing = nil
        }
        if case .purchase(let owner) = errorOwner, owner.productId == purchase.productId { clearError() }
    }

    /// The purchase failed: records `failure` and clears `purchasing`, only when
    /// it is still the latest purchase (an older purchase's failure is dropped).
    public func purchaseFailed(_ purchase: PyreonPurchase, _ failure: Error) {
        guard known(purchase.owner, "PyreonPurchase", "purchaseFailed"), current === purchase else { return }
        current = nil
        record(failure, .purchase(purchase))
        purchasing = nil
    }

    /// `purchaseFailed` with a message, as shared source reports it.
    public func purchaseFailed(_ purchase: PyreonPurchase, _ message: String) {
        purchaseFailed(purchase, PyreonPaymentsError.store(message))
    }

    /// Begin a restore.
    public func restoreStarted() -> PyreonRestore {
        let r = PyreonRestore(began: failures, owner: self)
        latestRestore = r
        return r
    }

    /// The restore completed: its ids are owned. When it is still the latest
    /// restore, clears `error` if no failure was recorded after it began.
    public func restored(_ restore: PyreonRestore, _ productIds: [String]) {
        guard known(restore.owner, "PyreonRestore", "restored") else { return }
        let latest = restore === latestRestore
        if latest { latestRestore = nil }
        ownedProductIds.formUnion(productIds)
        if latest && restore.began == failures { clearError() }
    }

    /// The restore failed: records `failure`, only when it is still the latest restore.
    public func restoreFailed(_ restore: PyreonRestore, _ failure: Error) {
        guard known(restore.owner, "PyreonRestore", "restoreFailed"), restore === latestRestore else { return }
        latestRestore = nil
        record(failure, .other)
    }

    /// `restoreFailed` with a message, as shared source reports it.
    public func restoreFailed(_ restore: PyreonRestore, _ message: String) {
        restoreFailed(restore, PyreonPaymentsError.store(message))
    }

    /// Ownership no user action asked for (a purchase completed elsewhere,
    /// launch-time entitlements). Touches nothing else.
    public func entitled(_ productIds: [String]) {
        ownedProductIds.formUnion(productIds)
    }

    private func record(_ failure: Error, _ owner: ErrorOwner) {
        failures += 1
        errorOwner = owner
        error = failure
    }

    private func clearError() {
        errorOwner = nil
        error = nil
    }

    // MARK: - Injected store-action edge

    /// Wire the app's StoreKit-backed actions. Idempotent — a second call
    /// while connected is a no-op.
    public func connect(register: () -> PyreonPaymentActions) {
        guard actions == nil else { return }
        actions = register()
    }

    /// Start a purchase and hand it to the injected actions. No-op (records
    /// nothing) if not connected.
    public func purchase(_ productId: String) {
        guard let actions else { return }
        actions.purchase(purchaseStarted(productId))
    }

    /// Start a restore and hand it to the injected actions. No-op if not connected.
    public func restore() {
        guard let actions else { return }
        actions.restore(restoreStarted())
    }

    // MARK: - The platform store edge

    /// Wire the container to the App Store (StoreKit 2): load `productIds`,
    /// read what the user already owns, and listen for transactions for the
    /// container's lifetime. Idempotent, like `connect(register:)`.
    public func connectStore(_ productIds: [String]) {
        #if canImport(StoreKit)
        connectStore(productIds, store: PyreonStoreKitPaymentStore())
        #else
        record(PyreonPaymentsError.store("StoreKit is not available on this platform."), .other)
        #endif
    }

    /// `connectStore` against any `PyreonPaymentStore` (the unit tests pass a fake).
    /// It reports every result through the transitions above, like an app's own store.
    func connectStore(_ productIds: [String], store: PyreonPaymentStore) {
        guard actions == nil else { return }
        self.store = store
        connect {
            PyreonPaymentActions(
                purchase: { [weak self] purchase in self?.storePurchase(purchase) },
                restore: { [weak self] restore in
                    self?.store?.currentEntitlements { [weak self] owned in self?.restored(restore, owned) }
                }
            )
        }
        store.listenForTransactions { [weak self] id in
            guard let self else { return }
            // An approval completes the purchase that StoreKit left pending; anything else is ownership from elsewhere.
            if let purchase = self.pending.removeValue(forKey: id) {
                self.purchaseSucceeded(purchase)
            } else {
                self.entitled([id])
            }
        }
        let load = productsStarted()
        store.loadProducts(productIds) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let products): self.productsLoaded(load, products)
            case .failure(let failure): self.productsFailed(load, failure)
            }
            // Launch-time ownership (a reinstall, a second device). No user asked for it, so it is `entitled`,
            // never a restore: it cannot clear a failure a purchase recorded meanwhile.
            self.store?.currentEntitlements { [weak self] owned in self?.entitled(owned) }
        }
    }

    private func storePurchase(_ purchase: PyreonPurchase) {
        store?.purchase(purchase.productId) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success:
                self.purchaseSucceeded(purchase)
            case .failure(let failure):
                if failure == .pending { self.pending[purchase.productId] = purchase }
                self.purchaseFailed(purchase, failure)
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

    func purchase(_ id: String, _ done: @escaping (Result<Void, PyreonPaymentsError>) -> Void) {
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
                    done(.success(()))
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

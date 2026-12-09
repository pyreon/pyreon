// usePayments — the in-app-purchase state container, shared across
// web / iOS / Android.
//
// The native half exists on both targets: PMTC lowers `usePayments()` to
// `PyreonPayments` (`@Observable` Swift / Compose-state Kotlin). The WEB half
// did not exist — the sixth and LAST hook with the resolvability gap
// `useGeolocation` / `useDatabase` / `useWebSocket` / `useAuth` / `usePush`
// had: PMTC matches hook NAMES and never resolves imports, so the shared
// import resolved on native and nowhere else. With this file, every hook in
// the compiler's `NATIVE_LOWERED_HOOKS` registry has a web implementation.
//
// MEMBER NAMES AND TRANSITION SEMANTICS MIRROR `PyreonPayments` EXACTLY:
//
//   products          [PyreonProduct]  -> PyreonProduct[]
//   ownedProductIds   Set<String>      -> ReadonlySet<string>
//   purchasing        String?          -> string | null   (the compiler's
//                       SERVICE_OPTIONAL_FIELDS types it `string`)
//   error             Error?           -> string | null
//   owns(id)          convenience membership read
//   the transitions   productsLoaded / productsFailed / purchaseStarted /
//                     purchaseSucceeded / purchaseFailed / restoreStarted /
//                     restored / restoreFailed / entitled
//   connect(register) / purchase(id) / restore() — the injected action seam
//
// PURE STATE + INJECTED STORE ACTIONS — the same design on all three targets:
// the purchase MECHANISM (StoreKit / Play Billing natively; Stripe, Paddle,
// or the Payment Request API on web) is async and app-orchestrated, so the
// container owns only the reactive STATE those flows drive. `connect`
// receives the app's actions (`purchase` / `restore`); `purchase(id)` routes
// through them after entering the purchasing state. The container stays
// SDK-free and synchronously unit-testable on every target.
//
// EVERY RESULT NAMES ITS OPERATION (#5080). Store work is asynchronous, so a
// result can arrive after the user has moved on. `purchaseStarted(id)` and
// `restoreStarted()` hand out a token (`PyreonPurchase` / `PyreonRestore`);
// the app's action receives it and reports the result WITH it. The container
// then lets each result write only the state that is still its own:
//   - `purchasing` belongs to the latest purchase. A result of an older one
//     (or of a purchase completed elsewhere, `entitled`) leaves it alone.
//   - `error` holds the latest failure. `purchaseStarted` clears it (a new
//     attempt). A result clears it only when it is the result of the operation
//     that owns it: a restore clears it when no failure was recorded after that
//     restore began; a catalog clears a catalog failure; a purchase's success
//     clears the failure that same purchase reported (Ask to Buy: `.pending`,
//     then the approval). Nothing else clears it.
//   - A stale purchase FAILURE is dropped: a newer purchase started after it,
//     cleared `error` and owns the spinner, so A's failure shown next to B's
//     spinner (and still shown after B succeeded) would be misattributed.
//     A stale purchase SUCCESS still grants ownership.
//   - `ownedProductIds` only grows. A refund or an expired subscription stays
//     owned until the container is recreated — a known limit.
//
// OTHER DETAILS THAT ARE EASY TO GET WRONG (each mirrors the Swift/Kotlin
// containers, and each has a test):
//   - `purchase(id)` is a TOTAL no-op when not connected — it does not even
//     enter the purchasing state.
//   - `connect` is idempotent — a second call while connected is a no-op.
//   - `price` is a pre-formatted STRING (the store formats per storefront);
//     carrying a number here would diverge from what native can render.

import { batch, signal, type Signal } from '@pyreon/reactivity'

/** An in-app product — id + display name + pre-formatted localized price. */
export interface PyreonProduct {
  readonly id: string
  readonly displayName: string
  /** Localized formatted price (e.g. `"$4.99"`) — a string on every target. */
  readonly price: string
}

/** One purchase attempt. Report its result with it: `purchaseSucceeded(p)` / `purchaseFailed(p, …)`. */
export interface PyreonPurchase {
  readonly kind: 'purchase'
  readonly productId: string
}

/** One restore. Report its result with it: `restored(r, ids)` / `restoreFailed(r, …)`. */
export interface PyreonRestore {
  readonly kind: 'restore'
}

/** The store actions the app wires (its payment-SDK edge). Each receives the operation it must report on. */
export interface PyreonPaymentActions {
  purchase(purchase: PyreonPurchase): void
  restore(restore: PyreonRestore): void
}

/** Purchase-state handle. Mirrors the native `PyreonPayments`. */
export interface UsePaymentsResult {
  /** The available products (loaded from the store). */
  readonly products: PyreonProduct[]
  /** Product ids the user owns (purchased or restored). Only grows. */
  readonly ownedProductIds: ReadonlySet<string>
  /** The product id of the latest purchase while it runs, or `null` when idle. */
  readonly purchasing: string | null
  /**
   * The latest failure, or `null`. Cleared by a new purchase starting, or by a result of the operation that
   * owns it (see `restored`, `productsLoaded`, `purchaseSucceeded`) — never by an unrelated late result.
   */
  readonly error: string | null
  /** Convenience: does the user own `productId`? */
  owns(productId: string): boolean
  /** Record the loaded catalog. Clears `error` only when it is a catalog failure. */
  productsLoaded(products: readonly PyreonProduct[]): void
  /** Record that the catalog could not be loaded. */
  productsFailed(failure: string): void
  /** Begin a purchase of `productId`: it becomes `purchasing`, `error` clears. Report its result with the token. */
  purchaseStarted(productId: string): PyreonPurchase
  /**
   * The purchase completed: its product is owned. Clears `purchasing` when it is still the latest purchase,
   * and `error` when this purchase reported it (an Ask to Buy approval after `pending`).
   */
  purchaseSucceeded(purchase: PyreonPurchase): void
  /** The purchase failed: records `failure` and clears `purchasing` — only when it is still the latest purchase. */
  purchaseFailed(purchase: PyreonPurchase, failure: string): void
  /** Begin a restore. Report its result with the token. */
  restoreStarted(): PyreonRestore
  /** The restore completed: its ids are owned. Clears `error` when no failure was recorded after it began. */
  restored(restore: PyreonRestore, productIds: readonly string[]): void
  /** The restore failed: records `failure`. */
  restoreFailed(restore: PyreonRestore, failure: string): void
  /** Ownership no user action asked for (a purchase completed elsewhere, launch-time entitlements). */
  entitled(productIds: readonly string[]): void
  /** Wire the app's store actions. Idempotent while connected. */
  connect(register: () => PyreonPaymentActions): void
  /**
   * Start a purchase (`purchaseStarted`) and hand it to the injected actions. A TOTAL no-op (no state
   * change) when not connected.
   */
  purchase(productId: string): void
  /** Start a restore (`restoreStarted`) and hand it to the injected actions. No-op when not connected. */
  restore(): void
  /**
   * Connect the platform's own store for `productIds`: StoreKit 2 on iOS (products, purchase, restore, and
   * transaction updates). The web has no platform store, so here it sets `error` to a message saying so and
   * warns once in development; use `connect(register)` with your payment provider. On Android it reports
   * that the Play Billing edge is not wired yet (the compiler warns too).
   */
  connectStore(productIds: readonly string[]): void
}

/** What `connectStore` reports on the web, where no platform store exists. */
export const WEB_STORE_UNAVAILABLE =
  'connectStore: the web has no platform store. Wire your payment provider (Stripe, Paddle, the Payment Request API) through connect(register).'

let warnedNoWebStore = false

/** Who reported the current `error`: a purchase, the catalog, or anything else. */
type ErrorOwner = PyreonPurchase | 'catalog' | 'other' | null

type Transitions = Pick<
  UsePaymentsResult,
  | 'productsLoaded'
  | 'productsFailed'
  | 'purchaseStarted'
  | 'purchaseSucceeded'
  | 'purchaseFailed'
  | 'restoreStarted'
  | 'restored'
  | 'restoreFailed'
  | 'entitled'
>

interface PaymentSignals {
  products: Signal<PyreonProduct[]>
  owned: Signal<ReadonlySet<string>>
  purchasing: Signal<string | null>
  error: Signal<string | null>
}

/**
 * The transitions and the operation bookkeeping behind the stale-result rule (see the header): which
 * purchase is current, who reported `error`, and how many failures each restore saw before it began.
 */
function createTransitions({ products, owned, purchasing, error }: PaymentSignals) {
  // The latest purchase while it runs: only its result may end `purchasing`.
  let current: PyreonPurchase | null = null
  let errorOwner: ErrorOwner = null
  // Bumped by every recorded failure; a restore remembers the value it began with.
  let failures = 0
  const restoreBegan = new WeakMap<PyreonRestore, number>()

  const record = (failure: string, owner: ErrorOwner): void => {
    failures += 1
    errorOwner = owner
    error.set(failure)
  }
  const clearError = (): void => {
    errorOwner = null
    error.set(null)
  }
  const own = (ids: readonly string[]): void => {
    owned.set(new Set([...owned.peek(), ...ids]))
  }

  const transitions: Transitions = {
    productsLoaded(next) {
      batch(() => {
        products.set([...next])
        if (errorOwner === 'catalog') clearError()
      })
    },
    productsFailed(failure) {
      record(failure, 'catalog')
    },
    purchaseStarted(productId) {
      const p: PyreonPurchase = Object.freeze({ kind: 'purchase', productId })
      current = p
      batch(() => {
        purchasing.set(productId)
        clearError()
      })

      return p
    },
    purchaseSucceeded(p) {
      batch(() => {
        own([p.productId])
        if (current === p) {
          current = null
          purchasing.set(null)
        }
        if (errorOwner === p) clearError()
      })
    },
    purchaseFailed(p, failure) {
      if (current !== p) return
      current = null
      batch(() => {
        record(failure, p)
        purchasing.set(null)
      })
    },
    restoreStarted() {
      const r: PyreonRestore = Object.freeze({ kind: 'restore' })
      restoreBegan.set(r, failures)

      return r
    },
    restored(r, productIds) {
      batch(() => {
        own(productIds)
        if (restoreBegan.get(r) === failures) clearError()
      })
    },
    restoreFailed(_r, failure) {
      record(failure, 'other')
    },
    entitled(productIds) {
      own(productIds)
    },
  }

  return { transitions, reportMissingStore: (failure: string) => record(failure, 'other') }
}

/**
 * Reactive purchase-state container — the web half of the cross-platform
 * `usePayments` story. See the header for the exact native mirror contract.
 */
export function usePayments(): UsePaymentsResult {
  const signals: PaymentSignals = {
    products: signal<PyreonProduct[]>([]),
    owned: signal<ReadonlySet<string>>(new Set()),
    purchasing: signal<string | null>(null),
    error: signal<string | null>(null),
  }
  const { transitions, reportMissingStore } = createTransitions(signals)
  let actions: PyreonPaymentActions | null = null

  return {
    get products() {
      return signals.products()
    },
    get ownedProductIds() {
      return signals.owned()
    },
    get purchasing() {
      return signals.purchasing()
    },
    get error() {
      return signals.error()
    },
    owns(productId) {
      return signals.owned().has(productId)
    },
    ...transitions,
    connect(register) {
      if (actions !== null) return
      actions = register()
    },
    purchase(productId) {
      if (actions === null) return
      actions.purchase(transitions.purchaseStarted(productId))
    },
    restore() {
      if (actions === null) return
      actions.restore(transitions.restoreStarted())
    },
    connectStore(_productIds) {
      if (actions !== null) return
      if (process.env.NODE_ENV !== 'production' && !warnedNoWebStore) {
        warnedNoWebStore = true
        console.warn(`[Pyreon] usePayments.${WEB_STORE_UNAVAILABLE}`)
      }
      reportMissingStore(WEB_STORE_UNAVAILABLE)
    },
  }
}

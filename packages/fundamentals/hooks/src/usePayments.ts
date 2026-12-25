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
//   products          [PyreonProduct]  -> () => PyreonProduct[]
//   ownedProductIds   Set<String>      -> () => ReadonlySet<string>
//   purchasing        String?          -> () => string | null   (the compiler's
//                       SERVICE_OPTIONAL_FIELDS types it `string`)
//   error             Error?           -> () => string | undefined
//   owns(id)          convenience membership read
//   the transitions   productsStarted / productsLoaded / productsFailed /
//                     purchaseStarted / purchaseSucceeded / purchaseFailed /
//                     restoreStarted / restored / restoreFailed / entitled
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
// result can arrive after the user has moved on. Each operation kind (a
// purchase, a restore, a catalog load) starts with a token
// (`purchaseStarted(id)` → `PyreonPurchase`, `restoreStarted()` →
// `PyreonRestore`, `productsStarted()` → `PyreonProductsLoad`) and reports its
// result with it. One rule for all three kinds: a result of an operation that a
// newer operation of the SAME kind superseded is dropped, except the ownership
// a success grants, which is a fact. So:
//   - `purchasing` belongs to the latest purchase; `error` is cleared by a new
//     purchase starting, or by a result of the latest operation whose kind
//     owns it (a restore that began after the last failure, a catalog after a
//     catalog failure, a success for the product whose purchase failed —
//     Ask to Buy's approval included). Nothing else clears it.
//   - A token this container did not issue (another container's, or one built
//     by hand) is ignored with a dev warning; a stale token it did issue is
//     ignored silently.
//   - `ownedProductIds` only grows. A refund or an expired subscription stays
//     owned until the container is recreated — a known limit.
// The authoritative statement is the `usePayments` manifest entry (docs and
// the MCP reference are generated from it).
//
// OTHER DETAILS THAT ARE EASY TO GET WRONG (each mirrors the Swift/Kotlin
// containers, and each has a test):
//   - `purchase(id)` is a TOTAL no-op when not connected — it does not even
//     enter the purchasing state.
//   - `connect` is idempotent — a second call while connected is a no-op.
//   - `price` is a pre-formatted STRING (the store formats per storefront);
//     carrying a number here would diverge from what native can render.

import { batch, signal, type Signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

/** An in-app product — id + display name + pre-formatted localized price. */
export interface PyreonProduct {
  readonly id: string
  readonly displayName: string
  /** Localized formatted price (e.g. `"$4.99"`) — a string on every target. */
  readonly price: string
}

// The tokens are classes exported as TYPES only, and their private issuer makes them nominal: an app cannot
// build one, it can only report with the one its action was handed. The issuer is the container that handed it
// out, so a token from another container is unknown there.

class PaymentToken {
  readonly #issuer: object

  constructor(issuer: object) {
    this.#issuer = issuer
  }

  /** @internal Whether `owner` issued this token. */
  issuedBy(owner: object): boolean {
    return this.#issuer === owner
  }
}

/** One purchase attempt. Report its result with it: `purchaseSucceeded(p)` / `purchaseFailed(p, …)`. */
class PyreonPurchase extends PaymentToken {
  readonly kind = 'purchase' as const

  constructor(
    issuer: object,
    readonly productId: string,
  ) {
    super(issuer)
  }
}

/** One restore. Report its result with it: `restored(r, ids)` / `restoreFailed(r, …)`. */
class PyreonRestore extends PaymentToken {
  readonly kind = 'restore' as const
}

/** One catalog load. Report its result with it: `productsLoaded(l, products)` / `productsFailed(l, …)`. */
class PyreonProductsLoad extends PaymentToken {
  readonly kind = 'products' as const
}

export type { PyreonProductsLoad, PyreonPurchase, PyreonRestore }

/** The store actions the app wires (its payment-SDK edge). Each receives the operation it must report on. */
export interface PyreonPaymentActions {
  purchase(purchase: PyreonPurchase): void
  restore(restore: PyreonRestore): void
}

/** Purchase-state handle. Mirrors the native `PyreonPayments`. */
export interface UsePaymentsResult {
  /** The available products (loaded from the store). */
  products: () => PyreonProduct[]
  /** Product ids the user owns (purchased or restored). Only grows. */
  ownedProductIds: () => ReadonlySet<string>
  /** The product id of the latest purchase while it runs, or `null` when idle. */
  purchasing: () => string | null
  /** The latest failure, or `undefined`. Cleared only as the `usePayments` contract states — never by a stale result. */
  error: () => string | undefined
  /** Convenience: does the user own `productId`? */
  owns(productId: string): boolean
  /** Begin a catalog load. Report its result with the token. */
  productsStarted(): PyreonProductsLoad
  /** The catalog loaded. Applied only for the latest load; clears `error` when it is a catalog failure. */
  productsLoaded(load: PyreonProductsLoad, products: readonly PyreonProduct[]): void
  /** The catalog could not be loaded. Recorded only for the latest load. */
  productsFailed(load: PyreonProductsLoad, failure: string): void
  /** Begin a purchase of `productId`: it becomes `purchasing`, `error` clears. Report its result with the token. */
  purchaseStarted(productId: string): PyreonPurchase
  /**
   * The purchase completed: its product is owned. Clears `purchasing` when it is still the latest purchase, and
   * `error` when it is a purchase failure for the same product (an Ask to Buy approval after `pending`).
   */
  purchaseSucceeded(purchase: PyreonPurchase): void
  /** The purchase failed: records `failure` and clears `purchasing` — only when it is still the latest purchase. */
  purchaseFailed(purchase: PyreonPurchase, failure: string): void
  /** Begin a restore. Report its result with the token. */
  restoreStarted(): PyreonRestore
  /**
   * The restore completed: its ids are owned. When it is still the latest restore, clears `error` if no failure
   * was recorded after it began.
   */
  restored(restore: PyreonRestore, productIds: readonly string[]): void
  /** The restore failed: records `failure` — only when it is still the latest restore. */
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

type Token = PyreonPurchase | PyreonRestore | PyreonProductsLoad

type Transitions = Pick<
  UsePaymentsResult,
  | 'productsStarted'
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
  error: Signal<string | undefined>
}

/** The token each result method takes: the warning names what the METHOD expected, whatever was passed. */
const TOKEN_OF = {
  purchaseSucceeded: 'PyreonPurchase',
  purchaseFailed: 'PyreonPurchase',
  restored: 'PyreonRestore',
  restoreFailed: 'PyreonRestore',
  productsLoaded: 'PyreonProductsLoad',
  productsFailed: 'PyreonProductsLoad',
} as const

/**
 * Whether `owner` issued `token`; warns (in development) about one it did not. Anything else (another
 * container's token, a forged object, `null`) is unknown, and is never read.
 */
function issuedBy(owner: object, token: Token, method: keyof typeof TOKEN_OF): boolean {
  if (token instanceof PaymentToken && token.issuedBy(owner)) return true
  if (process.env.NODE_ENV !== 'production') {
    const name = TOKEN_OF[method]
    console.warn(
      `[Pyreon] usePayments.${method}: this ${name} was not issued by this container (it came from another usePayments() or was built by hand), so the result was ignored. Report a result with the token your action was handed.`,
    )
  }

  return false
}

/**
 * The transitions and the operation bookkeeping behind the stale-result rule (see the header): the tokens this
 * container issued, the latest operation of each kind, who reported `error`, and the failure count each restore
 * began with.
 */
function createTransitions({ products, owned, purchasing, error }: PaymentSignals) {
  const self = {}
  // The latest operation of each kind while it runs: only its result may write the state that kind owns.
  let current: PyreonPurchase | null = null
  let latestRestore: PyreonRestore | null = null
  let latestLoad: PyreonProductsLoad | null = null
  let errorOwner: ErrorOwner = null
  // Bumped by every recorded failure; a restore remembers the value it began with.
  let failures = 0
  const restoreBegan = new WeakMap<PyreonRestore, number>()

  const known = (token: Token, method: keyof typeof TOKEN_OF): boolean => issuedBy(self, token, method)
  const record = (failure: string, owner: ErrorOwner): void => {
    failures += 1
    errorOwner = owner
    error.set(failure)
  }
  const clearError = (): void => {
    errorOwner = null
    error.set(undefined)
  }
  const own = (ids: readonly string[]): void => {
    owned.set(new Set([...owned.peek(), ...ids]))
  }

  const transitions: Transitions = {
    productsStarted() {
      latestLoad = new PyreonProductsLoad(self)

      return latestLoad
    },
    productsLoaded(load, next) {
      if (!known(load, 'productsLoaded') || load !== latestLoad) return
      latestLoad = null
      batch(() => {
        products.set([...next])
        if (errorOwner === 'catalog') clearError()
      })
    },
    productsFailed(load, failure) {
      if (!known(load, 'productsFailed') || load !== latestLoad) return
      latestLoad = null
      record(failure, 'catalog')
    },
    purchaseStarted(productId) {
      const p = new PyreonPurchase(self, productId)
      current = p
      batch(() => {
        purchasing.set(productId)
        clearError()
      })

      return p
    },
    purchaseSucceeded(p) {
      if (!known(p, 'purchaseSucceeded')) return
      batch(() => {
        own([p.productId])
        if (current === p) {
          current = null
          purchasing.set(null)
        }
        // The user owns the product now, so a failure reported for buying it is moot (Ask to Buy's approval too).
        if (errorOwner instanceof PyreonPurchase && errorOwner.productId === p.productId) clearError()
      })
    },
    purchaseFailed(p, failure) {
      if (!known(p, 'purchaseFailed') || current !== p) return
      current = null
      batch(() => {
        record(failure, p)
        purchasing.set(null)
      })
    },
    restoreStarted() {
      const r = new PyreonRestore(self)
      restoreBegan.set(r, failures)
      latestRestore = r

      return r
    },
    restored(r, productIds) {
      if (!known(r, 'restored')) return
      const latest = r === latestRestore
      if (latest) latestRestore = null
      batch(() => {
        own(productIds)
        if (latest && restoreBegan.get(r) === failures) clearError()
      })
    },
    restoreFailed(r, failure) {
      if (!known(r, 'restoreFailed') || r !== latestRestore) return
      latestRestore = null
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
  return _lasting(usePayments, null, makePayments)
}

function makePayments(): UsePaymentsResult {
  const signals: PaymentSignals = {
    products: signal<PyreonProduct[]>([]),
    owned: signal<ReadonlySet<string>>(new Set()),
    purchasing: signal<string | null>(null),
    error: signal<string | undefined>(undefined),
  }
  const { transitions, reportMissingStore } = createTransitions(signals)
  let actions: PyreonPaymentActions | null = null

  return {
    products: signals.products,
    ownedProductIds: signals.owned,
    purchasing: signals.purchasing,
    error: signals.error,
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

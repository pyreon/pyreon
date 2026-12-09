// usePayments had no web half — the sixth and LAST hook with the
// resolvability gap. With this file every hook in the compiler's
// `NATIVE_LOWERED_HOOKS` registry has a web implementation.
//
// These tests assert the SHARED-CODE CONTRACT against `PyreonPayments`
// (Swift + Kotlin). The subtle ones — `purchase()` being a TOTAL no-op when
// not connected, every result naming the operation it reports on — are
// deliberate cross-target semantics; matching them exactly is the whole
// point of the mirror. The late-result sequences run against the Swift
// container (PyreonPaymentsTests.swift) and the Kotlin one
// (PyreonPaymentsTest.kt) too.

import { effect } from '@pyreon/reactivity'
import { describe, expect, it, vi } from 'vitest'
import {
  usePayments,
  WEB_STORE_UNAVAILABLE,
  type PyreonProduct,
  type PyreonPurchase,
  type PyreonRestore,
} from '../usePayments'

const pro: PyreonProduct = { id: 'pro', displayName: 'Pro', price: '$4.99' }
const team: PyreonProduct = { id: 'team', displayName: 'Team', price: '$9.99' }

/** A connected container whose store holds every operation until the test finishes it. */
function held() {
  const pay = usePayments()
  const purchases: PyreonPurchase[] = []
  const restores: PyreonRestore[] = []
  pay.connect(() => ({
    purchase(p) {
      purchases.push(p)
    },
    restore(r) {
      restores.push(r)
    },
  }))

  return { pay, purchases, restores }
}

const state = (pay: ReturnType<typeof usePayments>) => ({
  owned: [...pay.ownedProductIds].sort(),
  purchasing: pay.purchasing,
  error: pay.error,
})

describe('usePayments — the web half of PyreonPayments', () => {
  it('starts empty: no products, nothing owned, idle, no error', () => {
    const pay = usePayments()
    expect(pay.products).toEqual([])
    expect(pay.ownedProductIds.size).toBe(0)
    expect(pay.purchasing).toBeNull()
    expect(pay.error).toBeNull()
    expect(pay.owns('pro')).toBe(false)
  })

  it('productsLoaded records the catalog, clears a catalog failure and keeps any other', () => {
    const pay = usePayments()
    pay.productsFailed('offline')
    pay.productsLoaded([pro, team])
    expect(pay.products.map((p) => p.id)).toEqual(['pro', 'team'])
    expect(pay.error).toBeNull()
    pay.purchaseFailed(pay.purchaseStarted('pro'), 'declined')
    pay.productsLoaded([pro])
    expect(pay.error).toBe('declined')
  })

  it('the purchase lifecycle: started → succeeded adds ownership, clears purchasing', () => {
    const pay = usePayments()
    const p = pay.purchaseStarted('pro')
    expect(p.productId).toBe('pro')
    expect(pay.purchasing).toBe('pro')
    pay.purchaseSucceeded(p)
    expect(pay.purchasing).toBeNull()
    expect(pay.owns('pro')).toBe(true)
  })

  it('purchaseFailed sets error, clears purchasing, leaves ownership unchanged', () => {
    const pay = usePayments()
    pay.entitled(['pro'])
    pay.purchaseFailed(pay.purchaseStarted('team'), 'card declined')
    expect(state(pay)).toEqual({ owned: ['pro'], purchasing: null, error: 'card declined' })
  })

  it('a restore clears a failure recorded before it began, and unions ids into owned', () => {
    const pay = usePayments()
    pay.purchaseFailed(pay.purchaseStarted('team'), 'stale')
    const r = pay.restoreStarted()
    pay.restored(r, ['team', 'pro'])
    expect(state(pay)).toEqual({ owned: ['pro', 'team'], purchasing: null, error: null })
  })

  it('purchase() is a TOTAL no-op when not connected — not even purchasing flips', () => {
    // Native: `guard let actions else { return }` runs BEFORE
    // `purchaseStarted`, so an unconnected purchase records NOTHING. A web
    // half that entered the purchasing state here would show a spinner that
    // can never resolve — a target-divergence bug, not a nicety.
    const pay = usePayments()
    pay.purchase('pro')
    pay.restore()
    expect(pay.purchasing).toBeNull()
    expect(pay.error).toBeNull()
  })

  it('connect wires the actions; each receives its operation AFTER the state is entered; connect is idempotent', () => {
    const pay = usePayments()
    const calls: string[] = []
    let registered = 0
    pay.connect(() => {
      registered += 1
      return {
        purchase(p) {
          // The container must already be in the purchasing state when the
          // app's SDK edge runs — the paywall spinner keys off it.
          calls.push(`${p.productId}:${pay.purchasing}`)
        },
        restore(r) {
          calls.push(r.kind)
        },
      }
    })
    pay.connect(() => {
      registered += 1
      return { purchase() {}, restore() {} }
    })
    expect(registered).toBe(1)
    pay.purchase('pro')
    pay.restore()
    expect(calls).toEqual(['pro:pro', 'restore'])
  })

  it('connectStore on the web names the missing platform store and connects nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const pay = usePayments()
      pay.connectStore(['pro'])
      expect(pay.error).toBe(WEB_STORE_UNAVAILABLE)
      expect(pay.products).toEqual([])
      pay.purchase('pro')
      expect(pay.purchasing, 'nothing is connected, so purchase stays a no-op').toBeNull()
      pay.entitled(['pro'])
      expect(pay.error, 'background ownership does not clear it').toBe(WEB_STORE_UNAVAILABLE)
      // An app that wired its own provider keeps it: connectStore is a connect, and connects are idempotent.
      const wired = usePayments()
      wired.connect(() => ({ purchase() {}, restore() {} }))
      wired.connectStore(['pro'])
      expect(wired.error).toBeNull()
    } finally {
      warn.mockRestore()
    }
  })

  it('the members are LIVE reactive reads — the load-bearing liveness spec', () => {
    const pay = usePayments()
    const seen: string[] = []
    const fx = effect(() => {
      seen.push(`${pay.purchasing ?? '-'}:${pay.owns('pro')}`)
    })
    pay.purchaseSucceeded(pay.purchaseStarted('pro'))
    fx.dispose()
    expect(seen).toEqual(['-:false', 'pro:false', '-:true'])
  })

  // #5080 and its class: store work is asynchronous, so a result can arrive after the user moved on. Each
  // result names its operation, and writes only the state that is still that operation's.
  describe('a late result never overwrites a newer one', () => {
    it('a restore that began before a purchase failed does not clear that failure', () => {
      const { pay, purchases, restores } = held()
      pay.restore()
      pay.purchase('pro')
      pay.purchaseFailed(purchases[0]!, 'declined')
      pay.restored(restores[0]!, ['team'])
      expect(state(pay)).toEqual({ owned: ['team'], purchasing: null, error: 'declined' })
    })

    it('each restore is judged by when IT began, not by the latest restore', () => {
      const { pay, purchases, restores } = held()
      pay.restore() // r1
      pay.purchase('pro')
      pay.purchaseFailed(purchases[0]!, 'declined')
      pay.restore() // r2, after the failure
      pay.restored(restores[0]!, [])
      expect(pay.error, 'r1 began before the failure').toBe('declined')
      pay.restored(restores[1]!, [])
      expect(pay.error, 'r2 began after it').toBeNull()
    })

    it("an older purchase's failure neither ends the newer purchase nor shows next to it", () => {
      const { pay, purchases } = held()
      pay.purchase('pro')
      pay.purchase('team')
      pay.purchaseFailed(purchases[0]!, 'pro cancelled')
      expect(state(pay)).toEqual({ owned: [], purchasing: 'team', error: null })
      pay.purchaseSucceeded(purchases[1]!)
      expect(state(pay)).toEqual({ owned: ['team'], purchasing: null, error: null })
    })

    it('the same product bought twice: the first attempt cannot end the second', () => {
      const { pay, purchases } = held()
      pay.purchase('pro')
      pay.purchase('pro')
      pay.purchaseFailed(purchases[0]!, 'first cancelled')
      expect(state(pay)).toEqual({ owned: [], purchasing: 'pro', error: null })
      pay.purchaseSucceeded(purchases[1]!)
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: null, error: null })
    })

    it("an older purchase's late success grants ownership and leaves the newer spinner", () => {
      const { pay, purchases } = held()
      pay.purchase('pro')
      pay.purchase('team')
      pay.purchaseSucceeded(purchases[0]!)
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: 'team', error: null })
    })

    it('a restore or catalog failure does not end a purchase in flight', () => {
      const { pay, restores } = held()
      pay.purchase('pro')
      pay.restore()
      pay.restoreFailed(restores[0]!, 'restore offline')
      expect(state(pay)).toEqual({ owned: [], purchasing: 'pro', error: 'restore offline' })
      pay.productsFailed('catalog offline')
      expect(state(pay)).toEqual({ owned: [], purchasing: 'pro', error: 'catalog offline' })
    })

    it('results no user action started (catalog, entitlements) never clear a purchase failure', () => {
      const { pay, purchases } = held()
      pay.purchase('ghost')
      pay.purchaseFailed(purchases[0]!, 'unknown product')
      pay.productsLoaded([pro])
      pay.entitled(['pro'])
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: null, error: 'unknown product' })
    })

    it('a purchase completed elsewhere does not end the purchase in progress', () => {
      const { pay } = held()
      pay.purchase('team')
      pay.entitled(['pro'])
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: 'team', error: null })
    })

    it('Ask to Buy: the approval completes the purchase that reported pending and clears its error', () => {
      const { pay, purchases } = held()
      pay.purchase('pro')
      pay.purchaseFailed(purchases[0]!, 'pending')
      expect(state(pay)).toEqual({ owned: [], purchasing: null, error: 'pending' })
      pay.purchaseSucceeded(purchases[0]!)
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: null, error: null })
    })

    it("a late approval does not clear a newer operation's failure", () => {
      const { pay, purchases } = held()
      pay.purchase('pro')
      pay.purchaseFailed(purchases[0]!, 'pending')
      pay.purchase('team')
      pay.purchaseFailed(purchases[1]!, 'declined')
      pay.purchaseSucceeded(purchases[0]!)
      expect(state(pay)).toEqual({ owned: ['pro'], purchasing: null, error: 'declined' })
    })
  })
})

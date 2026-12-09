// usePayments had no web half — the sixth and LAST hook with the
// resolvability gap. With this file every hook in the compiler's
// `NATIVE_LOWERED_HOOKS` registry has a web implementation.
//
// These tests assert the SHARED-CODE CONTRACT against `PyreonPayments`
// (Swift + Kotlin, verified line-for-line). The subtle ones — `purchase()`
// being a TOTAL no-op when not connected, `purchaseSucceeded` NOT clearing
// `error` — are deliberate native semantics; matching them exactly is the
// whole point of the mirror.

import { effect } from '@pyreon/reactivity'
import { describe, expect, it, vi } from 'vitest'
import { usePayments, WEB_STORE_UNAVAILABLE, type PyreonProduct } from '../usePayments'

const pro: PyreonProduct = { id: 'pro', displayName: 'Pro', price: '$4.99' }
const team: PyreonProduct = { id: 'team', displayName: 'Team', price: '$9.99' }

describe('usePayments — the web half of PyreonPayments', () => {
  it('starts empty: no products, nothing owned, idle, no error', () => {
    const pay = usePayments()
    expect(pay.products).toEqual([])
    expect(pay.ownedProductIds.size).toBe(0)
    expect(pay.purchasing).toBeNull()
    expect(pay.error).toBeNull()
    expect(pay.owns('pro')).toBe(false)
  })

  it('productsLoaded records the catalog and leaves error alone (no user action started the load)', () => {
    const pay = usePayments()
    pay.purchaseFailed('purchase failure')
    pay.productsLoaded([pro, team])
    expect(pay.products.map((p) => p.id)).toEqual(['pro', 'team'])
    expect(pay.error).toBe('purchase failure')
  })

  it('the purchase lifecycle: started → succeeded adds ownership, clears purchasing', () => {
    const pay = usePayments()
    pay.purchaseStarted('pro')
    expect(pay.purchasing).toBe('pro')
    pay.purchaseSucceeded('pro')
    expect(pay.purchasing).toBeNull()
    expect(pay.owns('pro')).toBe(true)
  })

  it('purchaseSucceeded does NOT clear error — only purchaseStarted and a completed restore() do', () => {
    // Mirrors the Swift container exactly: `purchaseSucceeded` touches only
    // ownership + purchasing. A prior unrelated failure stays visible until
    // a transition that is DOCUMENTED to clear it.
    const pay = usePayments()
    pay.connect(() => ({ purchase() {}, restore() {} }))
    pay.purchaseFailed('unrelated earlier failure')
    pay.purchaseSucceeded('pro')
    expect(pay.error).toBe('unrelated earlier failure')
    pay.restore()
    pay.restored([])
    expect(pay.error).toBeNull()
  })

  it('purchaseFailed sets error, clears purchasing, leaves ownership unchanged', () => {
    const pay = usePayments()
    pay.purchaseSucceeded('pro')
    pay.purchaseStarted('team')
    pay.purchaseFailed('card declined')
    expect(pay.error).toBe('card declined')
    expect(pay.purchasing).toBeNull()
    expect(pay.owns('pro')).toBe(true)
    expect(pay.owns('team')).toBe(false)
  })

  it('restored unions ids into owned and, completing a restore(), clears an earlier error', () => {
    const pay = usePayments()
    pay.connect(() => ({ purchase() {}, restore() {} }))
    pay.purchaseSucceeded('pro')
    pay.purchaseFailed('stale')
    pay.restore()
    pay.restored(['team', 'pro'])
    expect(pay.owns('pro')).toBe(true)
    expect(pay.owns('team')).toBe(true)
    expect(pay.ownedProductIds.size).toBe(2)
    expect(pay.error).toBeNull()
  })

  // The stale-completion rule (#5080): store work is asynchronous, so each result writes only the state that
  // is still its own. An app's store wired through connect() holds each operation open here, and the test
  // finishes them in the order a slow store can. The same sequences run against the Swift container
  // (PyreonPaymentsTests.swift) and the Kotlin one (PyreonPaymentsTest.kt).
  describe('a late result never overwrites a newer one', () => {
    const held = () => {
      const pay = usePayments()
      const restores: Array<() => void> = []
      pay.connect(() => ({
        purchase() {},
        restore() {
          restores.push(() => pay.restored(['team']))
        },
      }))

      return { pay, restores }
    }

    it('a restore that began before a purchase failed does not clear that failure', () => {
      const { pay, restores } = held()
      pay.restore()
      pay.purchase('pro')
      pay.purchaseFailed('declined')
      restores.shift()?.()
      expect(pay.owns('team'), "the restore's ownership applies").toBe(true)
      expect(pay.purchasing).toBeNull()
      expect(pay.error).toBe('declined')
    })

    it('a restore the user started after a failure clears it', () => {
      const { pay, restores } = held()
      pay.purchase('pro')
      pay.purchaseFailed('cancelled')
      pay.restore()
      restores.shift()?.()
      expect(pay.error).toBeNull()
    })

    it('results no user action started (catalog, background restored) never clear a failure', () => {
      const pay = usePayments()
      pay.purchaseStarted('pro')
      pay.purchaseFailed('unknown product')
      pay.productsLoaded([pro])
      expect(pay.error).toBe('unknown product')
      pay.restored(['pro'])
      expect(pay.error).toBe('unknown product')
      expect(pay.owns('pro')).toBe(true)
    })

    it('purchaseSucceeded for another product does not end the purchase in progress', () => {
      const pay = usePayments()
      pay.purchaseStarted('team')
      pay.purchaseSucceeded('pro') // a purchase completed elsewhere, mid-purchase
      expect(pay.owns('pro')).toBe(true)
      expect(pay.purchasing).toBe('team')
      pay.purchaseSucceeded('team')
      expect(pay.purchasing).toBeNull()
    })

    it('the connectStore error survives a background restore', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const pay = usePayments()
        pay.connectStore(['pro'])
        pay.restored([])
        expect(pay.error).toBe(WEB_STORE_UNAVAILABLE)
      } finally {
        warn.mockRestore()
      }
    })
  })

  it('purchase() is a TOTAL no-op when not connected — not even purchasing flips', () => {
    // Native: `guard let actions else { return }` runs BEFORE
    // `purchaseStarted`, so an unconnected purchase records NOTHING. A web
    // half that entered the purchasing state here would show a spinner that
    // can never resolve — a target-divergence bug, not a nicety.
    const pay = usePayments()
    pay.purchase('pro')
    expect(pay.purchasing).toBeNull()
    expect(pay.error).toBeNull()
  })

  it('connect wires the actions; purchase routes through them AFTER entering purchasing; connect is idempotent', () => {
    const pay = usePayments()
    const calls: string[] = []
    let registered = 0
    pay.connect(() => {
      registered += 1
      return {
        purchase(id) {
          // The container must already be in the purchasing state when the
          // app's SDK edge runs — the paywall spinner keys off it.
          calls.push(`${id}:${pay.purchasing}`)
        },
        restore() {
          calls.push('restore')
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
    pay.purchaseStarted('pro')
    pay.purchaseSucceeded('pro')
    fx.dispose()
    expect(seen).toEqual(['-:false', 'pro:false', '-:true'])
  })
})

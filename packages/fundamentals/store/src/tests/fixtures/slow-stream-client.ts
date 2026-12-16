/**
 * Browser entry of the slow-stream case: hydrates the shell's cart, records
 * what the stores held at that point, then changes `count` as a visitor would.
 */
import { h } from '@pyreon/core'
import { _bridgeTransfer } from '@pyreon/reactivity/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { CartView, useCart, useLate } from './slow-stream-app'

interface Probe {
  atEntry: { queued: number; lateArrived: boolean }
  hydrated: unknown
  snapshot: () => unknown
}

const queued = (globalThis as { __PYREON_TRANSFER__?: unknown[] }).__PYREON_TRANSFER__?.length ?? 0

const probe: Probe = {
  atEntry: { queued, lateArrived: document.getElementById('late') !== null },
  hydrated: null,
  snapshot: () => ({ cart: useCart().state, late: useLate().state, text: document.getElementById('cart')?.textContent }),
}

// What a client entry that hydrates (`startClient`) does: the scripts the
// stream writes from now on reach the stores.
_bridgeTransfer('store', '__PYREON_HYDRATE_STORES__')
hydrateRoot(document.getElementById('cart-host')!, h(CartView, null))
probe.hydrated = { cart: useCart().state, text: document.getElementById('cart')?.textContent }

useCart().store.count.set(99)
;(globalThis as { __probe?: Probe }).__probe = probe

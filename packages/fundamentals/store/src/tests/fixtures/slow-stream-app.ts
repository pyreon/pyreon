/**
 * The app of the slow-stream case in `stream-hydration.browser.test.ts`
 * (#5137 review), shared by the server (`slow-stream-server.ts`) and the
 * bundled client (`slow-stream-client.ts`). The late boundary resolves well
 * after the client entry ran, and changes ONE field of a store the shell
 * already sent: the visitor's own change to another field must survive it.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { defineStore } from '../../index'

export const useCart = defineStore('cart', () => ({ count: signal(0), note: signal('init') }))
export const useLate = defineStore('late', () => ({ ready: signal(false) }))

export const CartView: ComponentFn = () => {
  const cart = useCart().store
  return h('p', { id: 'cart' }, () => `${cart.count()}:${cart.note()}`)
}

/** How long the late boundary takes on the server (the client is long done by then). */
export const LATE_MS = 600

async function LateBoundary(): Promise<VNodeChild> {
  await new Promise<void>((r) => setTimeout(r, LATE_MS))
  useLate().store.ready.set(true)
  useCart().store.note.set('server-late')

  return h('p', { id: 'late' }, 'late ready')
}

export const ServerPage: ComponentFn = () => {
  const cart = useCart().store
  cart.count.set(3)
  cart.note.set('server-shell')

  return h(
    'main',
    null,
    h('section', { id: 'cart-host' }, h(CartView, null)),
    h(Suspense, { fallback: h('p', null, 'loading') }, h(LateBoundary as unknown as ComponentFn, null)),
  )
}

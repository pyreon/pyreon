/**
 * The app of `stream-hydration.browser.test.ts`, shared by the server render
 * (`stream-store-server.ts`, run with bun) and the browser hydration, so both
 * sides render the same components over the same stores.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { defineStore } from '../../index'

export const useCart = defineStore('cart', () => ({ count: signal(0), owner: signal('nobody') }))
export const useLate = defineStore('late', () => ({ ready: signal(false) }))
export const useSecret = defineStore('secret', () => ({ token: signal('') }), { ssr: false })

/** Shell markup over the cart store. */
export const CartView: ComponentFn = () => {
  const cart = useCart().store
  return h('p', { id: 'cart' }, () => `${cart.owner()} has ${cart.count()}`)
}

/** Markup over a store first used inside the late boundary. */
export const LateView: ComponentFn = () => {
  const late = useLate().store
  return h('p', { id: 'late' }, () => (late.ready() ? 'late ready' : 'late pending'))
}

/** Server only: resolves after the shell went out, writing a store no one used before. */
async function LateBoundary(): Promise<VNodeChild> {
  await new Promise<void>((r) => setTimeout(r, 20))
  useLate().store.ready.set(true)
  return h('div', { id: 'late-host' }, h(LateView, null))
}

/** Server page: fills the stores while the shell renders and inside a late Suspense boundary. */
export const ServerPage: ComponentFn = () => {
  const cart = useCart().store
  cart.owner.set('alice')
  cart.count.set(3)
  useSecret().store.token.set('server-only-token')
  return h(
    'main',
    null,
    h('section', { id: 'cart-host' }, h(CartView, null)),
    h(Suspense, { fallback: h('p', null, 'loading') }, h(LateBoundary as unknown as ComponentFn, null)),
  )
}

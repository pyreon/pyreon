/**
 * The browser half of the transfer channel, through the store (#5137).
 *
 * `@pyreon/store` reads its server state from the page's transfer queue
 * (`self.__PYREON_TRANSFER__`), filled by the inline scripts the server wrote:
 * in string mode once, in stream mode after the shell and after each Suspense
 * swap. The store module applies what is queued when it loads, and each entry
 * pushed after that.
 *
 * - Entries queued before the module loads seed each store when it is created
 *   (the normal page load: every script runs before the deferred entry).
 * - An entry pushed later patches the stores that exist, and stashes the rest.
 * - Several entries apply in order: the last write wins.
 *
 * Each case loads a FRESH copy of the store module (`vi.resetModules`), the way
 * a page load does.
 */
import { _consumeTransfer } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'

type StoreModule = typeof import('../index')
const g = globalThis as Record<string, unknown>

async function freshStore(): Promise<StoreModule> {
  vi.resetModules()
  return import('../index')
}

afterEach(() => {
  delete g.__PYREON_TRANSFER__
})

describe('store state from the transfer queue', () => {
  it('seeds stores from entries queued before the store module loaded; later entries win', async () => {
    g.__PYREON_TRANSFER__ = [
      { k: 'store', v: { cart: { count: 1, owner: 'alice' } } },
      { k: 'other', v: { ignored: true } },
      // Each entry carries a changed store's whole state.
      { k: 'store', v: { cart: { count: 4, owner: 'bob' } } },
    ]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useCart = defineStore('cart', () => ({ count: signal(0), owner: signal('nobody') }))
    expect(useCart().state).toEqual({ count: 4, owner: 'bob' })
  })

  it('an entry pushed after the module loaded patches an existing store and seeds a later one', async () => {
    g.__PYREON_TRANSFER__ = []
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useCart = defineStore('cart', () => ({ count: signal(0) }))
    const cart = useCart()
    const seen: number[] = []
    const { effect } = await import('@pyreon/reactivity')
    effect(() => void seen.push(cart.store.count()))
    ;(g.__PYREON_TRANSFER__ as unknown[]).push({ k: 'store', v: { cart: { count: 5 }, later: { on: true } } })
    expect(cart.store.count()).toBe(5)
    expect(seen).toEqual([0, 5])
    const useLater = defineStore('later', () => ({ on: signal(false) }))
    expect(useLater().store.on()).toBe(true)
  })

  it('no queue at all (no script was written): stores start from their setup', async () => {
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    expect(defineStore('cart', () => ({ count: signal(3) }))().store.count()).toBe(3)
    // The queue now exists, so a later script still reaches the store.
    expect(Array.isArray(g.__PYREON_TRANSFER__)).toBe(true)
  })

  it('markup that made the global an element is replaced, never called', async () => {
    const el = document.createElement('div')
    el.id = '__PYREON_TRANSFER__'
    g.__PYREON_TRANSFER__ = el
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    expect(defineStore('cart', () => ({ count: signal(2) }))().store.count()).toBe(2)
    expect(Array.isArray(g.__PYREON_TRANSFER__)).toBe(true)
  })

  it('an `ssr: false` store ignores server state', async () => {
    g.__PYREON_TRANSFER__ = [{ k: 'store', v: { session: { token: 'from-server' } } }]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useSession = defineStore('session', () => ({ token: signal('') }), { ssr: false })
    expect(useSession().store.token()).toBe('')
  })
})

describe('_consumeTransfer', () => {
  it('delivers queued and later entries for its key only, and stops after unsubscribe', () => {
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }, { k: 'b', v: 2 }, 'not an entry']
    const seen: unknown[] = []
    const stop = _consumeTransfer('a', (v) => seen.push(v))
    const queue = g.__PYREON_TRANSFER__ as unknown[]
    queue.push({ k: 'a', v: 3 }, { k: 'b', v: 4 })
    stop()
    queue.push({ k: 'a', v: 5 })
    expect(seen).toEqual([1, 3])
    // Entries stay queued for consumers that start later.
    const late: unknown[] = []
    _consumeTransfer('a', (v) => late.push(v))
    expect(late).toEqual([1, 3, 5])
  })
})

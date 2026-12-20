/**
 * The browser half of the transfer channel, through the store (#5137).
 *
 * The server writes the request's store state into the page's transfer queue
 * (`self.__PYREON_TRANSFER__`): in string mode once, in stream mode after the
 * shell and after each Suspense swap. The store module consumes it itself when
 * it loads (`_consumeTransfer`): what is queued (entries written before a
 * lazily loaded store module existed included), then each entry pushed later.
 * The client entries call nothing. Each entry is applied once; several apply
 * in order, the last write winning per field. Each case loads a FRESH copy of
 * the store module (`vi.resetModules`), as a page load does.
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
      // A later entry carries only the fields that changed.
      { k: 'store', v: { cart: { owner: 'bob' } } },
    ]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useCart = defineStore('cart', () => ({ count: signal(0), owner: signal('nobody') }))
    // The later, partial entry never drops a field the earlier one seeded.
    expect(useCart().state).toEqual({ count: 1, owner: 'bob' })
  })

  it('a late entry patches only its fields: a field the visitor changed is kept', async () => {
    g.__PYREON_TRANSFER__ = [{ k: 'store', v: { cart: { count: 3, note: 'server-shell' } } }]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useCart = defineStore('cart', () => ({ count: signal(0), note: signal('init') }))
    const cart = useCart()
    expect(cart.state).toEqual({ count: 3, note: 'server-shell' })
    cart.store.count.set(99)
    // A late boundary changed `note` on the server.
    ;(g.__PYREON_TRANSFER__ as unknown[]).push({ k: 'store', v: { cart: { note: 'server-late' } } })
    expect(cart.state).toEqual({ count: 99, note: 'server-late' })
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
    // The store created the queue, so a later script still reaches it.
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

  it('an entry whose store state is not an object is skipped; the others still seed', async () => {
    g.__PYREON_TRANSFER__ = [{ k: 'store', v: { broken: 5, list: ['x'], cart: { count: 4 } } }]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useBroken = defineStore('broken', () => ({ count: signal(0) }))
    const useList = defineStore('list', () => ({ count: signal(0) }))
    const useCart = defineStore('cart', () => ({ count: signal(0) }))
    expect(useBroken().state).toEqual({ count: 0 })
    expect(useList().state).toEqual({ count: 0 })
    expect(useCart().state).toEqual({ count: 4 })
  })

  it('an `ssr: false` store ignores server state', async () => {
    g.__PYREON_TRANSFER__ = [{ k: 'store', v: { session: { token: 'from-server' } } }]
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const useSession = defineStore('session', () => ({ token: signal('') }), { ssr: false })
    expect(useSession().store.token()).toBe('')
  })
})

describe('a store module in a lazy chunk, loaded between two late scripts', () => {
  it('gets what was queued before it loaded, then each later entry, each applied once', async () => {
    g.__PYREON_TRANSFER__ = [{ k: 'store', v: { cart: { count: 1 } } }]
    ;(g.__PYREON_TRANSFER__ as unknown[]).push({ k: 'store', v: { cart: { note: 'late' } } })
    const { defineStore } = await freshStore()
    const { signal } = await import('@pyreon/reactivity')
    const cart = defineStore('cart', () => ({ count: signal(0), note: signal('') }))()
    expect(cart.state).toEqual({ count: 1, note: 'late' })
    // The visitor changes a field; nothing replays the applied entries over it.
    cart.store.count.set(99)
    ;(g.__PYREON_TRANSFER__ as unknown[]).push({ k: 'store', v: { cart: { note: 'later' } } })
    expect(cart.state).toEqual({ count: 99, note: 'later' })
  })
})

describe('_consumeTransfer', () => {
  it('delivers queued and later entries for its key only, once each', () => {
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }, { k: 'b', v: 2 }, 'not an entry']
    const seen: unknown[] = []
    _consumeTransfer('a', (v) => void seen.push(v))
    const queue = g.__PYREON_TRANSFER__ as unknown[]
    queue.push({ k: 'a', v: 3 }, { k: 'b', v: 4 })
    expect(seen).toEqual([1, 3])
    // A later consumer of the key (another copy of the package) gets nothing
    // already applied, and takes over the entries pushed from then on.
    const again: unknown[] = []
    _consumeTransfer('a', (v) => void again.push(v))
    expect(again).toEqual([])
    queue.push({ k: 'a', v: 5 })
    expect(again).toEqual([5])
  })

  it('a consumer that throws is reported and never stops the page script', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }]
      _consumeTransfer('a', () => {
        throw new Error('broken consumer')
      })
      const queue = g.__PYREON_TRANSFER__ as unknown[]
      expect(() => queue.push({ k: 'a', v: 2 })).not.toThrow()
      // Applied (even a failed apply) entries leave the queue.
      expect(queue.length).toBe(0)
      // Once on the replay, once on the push; neither is retried.
      expect(error).toHaveBeenCalledTimes(2)
      expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] Applying the server\'s "a" state in the browser failed')
    } finally {
      error.mockRestore()
    }
  })
})

/**
 * The browser side of the transfer channel, as far as it runs here (node, so
 * `isServer`): `_consumeTransfer` does nothing on the server. Its browser
 * behaviour (queued and live entries, each applied once, isolation) runs
 * under happy-dom in `@pyreon/store`'s `transfer-consume.test.ts`, and in real
 * Chromium in its `stream-hydration.browser.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _consumeTransfer, _provideTransfer, _transferProducers } from '../internal'

const g = globalThis as Record<PropertyKey, unknown>

afterEach(() => {
  delete g.__PYREON_TRANSFER__
  _transferProducers().clear()
})

describe('_provideTransfer', () => {
  it('keeps one producer per name: registering it again replaces it', () => {
    const first = () => []
    const second = () => []
    _provideTransfer('a', first)
    _provideTransfer('b', first)
    _provideTransfer('a', second)
    expect([..._transferProducers()]).toEqual([
      ['a', second],
      ['b', first],
    ])
  })

  it('a second copy of this module registers in the same list', async () => {
    const produce = () => []
    _provideTransfer('a', produce)
    vi.resetModules()
    const copy = await import('../internal')
    expect(copy._provideTransfer).not.toBe(_provideTransfer)
    copy._provideTransfer('b', produce)
    expect([..._transferProducers().keys()]).toEqual(['a', 'b'])
    expect(copy._transferProducers()).toBe(_transferProducers())
  })
})

describe('_consumeTransfer on the server', () => {
  it('applies nothing and leaves the queue alone', () => {
    const apply = vi.fn()
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }]
    _consumeTransfer('a', apply)
    expect(apply).not.toHaveBeenCalled()
    expect((g.__PYREON_TRANSFER__ as unknown[]).push).toBe(Array.prototype.push)
  })

  it('creates no queue', () => {
    _consumeTransfer('a', vi.fn())
    expect(g.__PYREON_TRANSFER__).toBeUndefined()
  })
})

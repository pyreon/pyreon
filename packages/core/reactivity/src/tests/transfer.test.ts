/**
 * The browser side of the transfer channel, as far as it runs here (node, so
 * `isServer`): `_consumeTransfer` does nothing on the server. Its browser
 * behaviour (queued and live entries, each applied once, isolation) runs
 * under happy-dom in `@pyreon/store`'s `transfer-consume.test.ts`, and in real
 * Chromium in its `stream-hydration.browser.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _consumeTransfer } from '../internal'

const g = globalThis as Record<string, unknown>

afterEach(() => {
  delete g.__PYREON_TRANSFER__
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

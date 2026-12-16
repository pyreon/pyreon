/**
 * The browser side of the transfer channel, as far as it runs here (node, so
 * `isServer`): `_drainTransfer` applies each queued entry for its key once and
 * in page order; `_bridgeTransfer` does nothing on the server. The live
 * forwarding and the store's use of both run under happy-dom in
 * `@pyreon/store`'s `transfer-consume.test.ts`, and in real Chromium in its
 * `stream-hydration.browser.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _bridgeTransfer, _drainTransfer } from '../internal'

const g = globalThis as Record<string, unknown>

afterEach(() => {
  delete g.__PYREON_TRANSFER__
  delete g.__TEST_BRIDGE__
  vi.restoreAllMocks()
})

describe('_drainTransfer', () => {
  it('applies the queued entries for its key once, in page order', () => {
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }, { k: 'b', v: 2 }, 'not an entry', null, { k: 'a', v: 3 }]
    const seen: unknown[] = []
    _drainTransfer('a', (v) => void seen.push(v))
    _drainTransfer('a', (v) => void seen.push(v))
    expect(seen).toEqual([1, 3])
  })

  it('an apply that returns false leaves the entry for a later consumer', () => {
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }]
    _drainTransfer('a', () => false)
    const seen: unknown[] = []
    _drainTransfer('a', (v) => void seen.push(v))
    expect(seen).toEqual([1])
  })

  it('an apply that throws is reported, marks the entry, and never stops the next entry', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }, { k: 'a', v: 2 }]
    const seen: unknown[] = []
    _drainTransfer('a', (v) => {
      if (v === 1) throw new Error('boom')
      seen.push(v)
    })
    expect(seen).toEqual([2])
    expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] Applying the server\'s "a" state in the browser failed')
    _drainTransfer('a', (v) => void seen.push(v))
    expect(seen).toEqual([2])
  })

  it('no queue, or markup that made the global an element: nothing to apply', () => {
    const apply = vi.fn()
    _drainTransfer('a', apply)
    g.__PYREON_TRANSFER__ = { k: 'a', v: 1 }
    _drainTransfer('a', apply)
    expect(apply).not.toHaveBeenCalled()
  })
})

describe('_bridgeTransfer', () => {
  it('does nothing on the server', () => {
    const bridge = vi.fn()
    g.__TEST_BRIDGE__ = bridge
    g.__PYREON_TRANSFER__ = [{ k: 'a', v: 1 }]
    _bridgeTransfer('a', '__TEST_BRIDGE__')
    expect(bridge).not.toHaveBeenCalled()
    const queue = g.__PYREON_TRANSFER__ as unknown[]
    expect(queue.push).toBe(Array.prototype.push)
  })
})

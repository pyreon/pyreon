/**
 * `_consumeTransfer` in the browser, with `isServer` false (this package runs
 * its tests in node, so the environment module is replaced). The store-level
 * behaviour runs under happy-dom in `@pyreon/store`'s `transfer-consume.test.ts`
 * and in real Chromium in its `stream-hydration.browser.test.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../environment', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../environment')>()),
  isServer: false,
  isClient: true,
}))

const { _consumeTransfer, _deliverTransfer, TRANSFER_GLOBAL } = await import('../internal')

const g = globalThis as Record<string, unknown>
const queue = () => g[TRANSFER_GLOBAL] as unknown[]

afterEach(() => {
  delete g[TRANSFER_GLOBAL]
  vi.restoreAllMocks()
})

describe('_consumeTransfer in the browser', () => {
  it('an applied entry keeps no payload: the queue lives as long as the page', () => {
    const queued = { k: 'a', v: { big: 'x' } }
    g[TRANSFER_GLOBAL] = [queued]
    const apply = vi.fn()
    _consumeTransfer('a', apply)
    const pushed = { k: 'a', v: { big: 'y' } }
    const other = { k: 'b', v: 'waiting' }
    queue().push(pushed, other)
    expect(apply.mock.calls).toEqual([[{ big: 'x' }], [{ big: 'y' }]])
    expect([queued.v, pushed.v, other.v]).toEqual([undefined, undefined, 'waiting'])
  })

  it('creates the queue when no script wrote one, and applies later pushes', () => {
    const apply = vi.fn()
    _consumeTransfer('a', apply)
    expect(Array.isArray(queue())).toBe(true)
    queue().push({ k: 'a', v: 1 })
    expect(apply).toHaveBeenCalledWith(1)
  })

  it('replaces a global that is not an array (an element reached by named access)', () => {
    g[TRANSFER_GLOBAL] = { id: TRANSFER_GLOBAL }
    const apply = vi.fn()
    _consumeTransfer('a', apply)
    expect(Array.isArray(queue())).toBe(true)
    expect(apply).not.toHaveBeenCalled()
  })

  it('applies queued entries for its key in page order, once each, and skips malformed ones', () => {
    const seen: unknown[] = []
    g[TRANSFER_GLOBAL] = [null, 'x', { v: 0 }, { k: 1, v: 0 }, { k: 'a', v: 1 }, { k: 'b', v: 9 }, { k: 'a', v: 2 }]
    _consumeTransfer('a', (v) => seen.push(v))
    expect(seen).toEqual([1, 2])
    _consumeTransfer('a', (v) => seen.push(v))
    expect(seen).toEqual([1, 2])
  })

  it('routes later pushes by key, once each; unknown keys and malformed entries are kept but not applied', () => {
    g[TRANSFER_GLOBAL] = []
    const a = vi.fn()
    const b = vi.fn()
    _consumeTransfer('a', a)
    _consumeTransfer('b', b)
    const length = queue().push({ k: 'a', v: 1 }, { k: 'b', v: 2 }, { k: 'c', v: 3 }, 42)
    expect(length).toBe(4)
    expect(a.mock.calls).toEqual([[1]])
    expect(b.mock.calls).toEqual([[2]])
    // The wrapper is installed once: a second consumer joins the same map.
    const wrapped = queue().push
    _consumeTransfer('c', vi.fn())
    expect(queue().push).toBe(wrapped)
  })

  it('a later consumer of the same key takes over the live entries', () => {
    g[TRANSFER_GLOBAL] = []
    const first = vi.fn()
    const second = vi.fn()
    _consumeTransfer('a', first)
    _consumeTransfer('a', second)
    queue().push({ k: 'a', v: 1 })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith(1)
  })

  it('reports a consumer that throws and keeps delivering the rest', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    g[TRANSFER_GLOBAL] = [
      { k: 'a', v: 1 },
      { k: 'a', v: 2 },
    ]
    const seen: unknown[] = []
    _consumeTransfer('a', (v) => {
      seen.push(v)
      if (v === 1) throw new Error('bad state')
    })
    expect(() => queue().push({ k: 'a', v: 3 })).not.toThrow()
    expect(seen).toEqual([1, 2, 3])
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]?.[0])).toContain(`[Pyreon] Applying the server's "a" state in the browser failed:`)
  })
})

describe('_deliverTransfer: a value that arrives outside the page', () => {
  it('goes to its key\'s consumer alone, and is not kept', () => {
    const a = vi.fn()
    const b = vi.fn()
    _consumeTransfer('a', a)
    _consumeTransfer('b', b)
    _deliverTransfer('a', 1)
    _deliverTransfer('nobody', 2)
    expect([a.mock.calls, b.mock.calls]).toEqual([[[1]], []])
    expect(queue().length).toBe(0)
  })

  it('with no consumer loaded, or an element under the queue\'s name, it does nothing', () => {
    _deliverTransfer('a', 1)
    expect(queue()).toBeUndefined()
    g[TRANSFER_GLOBAL] = { id: TRANSFER_GLOBAL }
    _deliverTransfer('a', 1)
    g[TRANSFER_GLOBAL] = []
    const a = vi.fn()
    _consumeTransfer('a', a)
    expect(a).not.toHaveBeenCalled()
  })

  it('a consumer that throws is reported, and the caller goes on', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _consumeTransfer('a', () => {
      throw new Error('broken consumer')
    })
    expect(() => _deliverTransfer('a', 1)).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
  })
})

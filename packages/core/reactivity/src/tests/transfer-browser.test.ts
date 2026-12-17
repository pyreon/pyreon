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

describe('_deliverTransfer (a client navigation\'s entries, #5164)', () => {
  it('applies them through the live queue and drops what was applied, so the queue does not grow', () => {
    const apply = vi.fn()
    _consumeTransfer('nav', apply)
    for (let i = 0; i < 5; i++) _deliverTransfer([{ k: 'nav', v: i }])
    expect(apply.mock.calls.map((c) => c[0])).toEqual([0, 1, 2, 3, 4])
    // The live queue (its own `push` applies), emptied of what was applied.
    expect(queue()).toHaveLength(0)
  })

  it('keeps entries no consumer took yet; the consumer applies them, in order, when it loads', () => {
    _deliverTransfer([{ k: 'later', v: 1 }])
    _deliverTransfer([{ k: 'later', v: 2 }])
    expect(queue()).toHaveLength(2)
    const apply = vi.fn()
    _consumeTransfer('later', apply)
    expect(apply.mock.calls.map((c) => c[0])).toEqual([1, 2])
  })

  it('replaces a global that is not an array, and does nothing for no entries', () => {
    g[TRANSFER_GLOBAL] = { id: TRANSFER_GLOBAL }
    _deliverTransfer([])
    expect(Array.isArray(g[TRANSFER_GLOBAL])).toBe(false)
    _deliverTransfer([{ k: 'x', v: 1 }])
    expect(queue()).toEqual([{ k: 'x', v: 1 }])
  })
})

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

const { _consumeTransfer, TRANSFER_GLOBAL } = await import('../internal')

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
    // Applied entries are not kept: only what no consumer took waits.
    expect(length).toBe(2)
    expect([...queue()]).toEqual([{ k: 'c', v: 3 }, 42])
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

describe('the queue does not grow (#5164 review)', () => {
  it('a consumer takes its queued entries out of the queue; the rest stay, in order', () => {
    g[TRANSFER_GLOBAL] = [{ k: 'a', v: 1 }, { k: 'b', v: 2 }, { k: 'a', v: 3 }]
    const seen: unknown[] = []
    _consumeTransfer('a', (v) => seen.push(v))
    expect(seen).toEqual([1, 3])
    expect([...queue()]).toEqual([{ k: 'b', v: 2 }])
  })

  it('a thousand navigations each pushing a consumed entry leave the queue empty', () => {
    const apply = vi.fn()
    _consumeTransfer('store', apply)
    for (let i = 0; i < 1000; i++) queue().push({ k: 'store', v: i })
    expect(apply).toHaveBeenCalledTimes(1000)
    expect(queue()).toHaveLength(0)
  })

  it('entries waiting for a consumer are applied in order when it arrives, then leave', () => {
    g[TRANSFER_GLOBAL] = []
    _consumeTransfer('other', vi.fn())
    queue().push({ k: 'later', v: 1 }, { k: 'later', v: 2 })
    expect(queue()).toHaveLength(2)
    const seen: unknown[] = []
    _consumeTransfer('later', (v) => seen.push(v))
    expect(seen).toEqual([1, 2])
    expect(queue()).toHaveLength(0)
  })

  it('writes undefined at each path in u before applying, through own members only', () => {
    const seen: unknown[] = []
    _consumeTransfer('s', (v) => seen.push(v))
    const v = JSON.parse('{"a":{"keep":1,"user":"x"},"b":{}}') as Record<string, Record<string, unknown>>
    queue().push({
      k: 's',
      v,
      u: [['a', 'user'], ['b', 'gone'], ['missing', 'x'], ['__proto__', 'polluted'], ['a', '__proto__'], [], 'bad'],
    })
    expect(seen).toEqual([v])
    expect(v.a).toEqual({ keep: 1, user: undefined })
    expect(Object.hasOwn(v.a!, 'user')).toBe(true)
    expect(Object.hasOwn(v.b!, 'gone')).toBe(true)
    expect(Object.hasOwn(v, 'missing')).toBe(false)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(v.a)).toBe(Object.prototype)
  })

  it('ignores a path into an array, through an accessor, or past a missing field, and still applies the rest', () => {
    const seen: unknown[] = []
    _consumeTransfer('s', (v) => seen.push(v))
    const v = JSON.parse('{"a":{"arr":[1,2],"keep":1},"b":{"user":"x"}}') as Record<string, Record<string, unknown>>
    Object.defineProperty(v.a, 'computed', { get: () => 1, enumerable: true, configurable: true })
    const entry = { k: 's', v, u: [['a', 'arr', 'length'], ['a', 'arr', '0'], ['a', 'computed'], ['a', 'missing', 'x'], ['b', 'user']] }
    expect(() => queue().push(entry)).not.toThrow()
    expect(seen).toEqual([v])
    expect(v.a!.arr).toEqual([1, 2])
    expect(v.a!.computed).toBe(1)
    expect(Object.hasOwn(v.a!, 'missing')).toBe(false)
    expect(Object.hasOwn(v.b!, 'user')).toBe(true)
    expect(v.b!.user).toBeUndefined()
  })
})

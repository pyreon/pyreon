/**
 * The server half of the transfer channel: producers live in the ACTIVE
 * request's registry (`__PYREON_REQUEST_REGISTRY__`, published by
 * `@pyreon/runtime-server`), so a page writer only ever collects its own
 * request's state. A fake resolver stands in for runtime-server here; the
 * real one is exercised by `@pyreon/server`'s and `@pyreon/store`'s suites.
 * The browser half (`_consumeTransfer`) is tested in `@pyreon/store`, which
 * runs under happy-dom.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CollectedTransfer, TransferProducer } from '../internal'
import { _collectTransfer, _consumeTransfer, _hasTransfer, _provideTransfer } from '../internal'

type Resolver = (name: string) => Map<string, unknown> | undefined
const g = globalThis as { __PYREON_REQUEST_REGISTRY__?: Resolver | unknown }

/** Act as runtime-server with one request open whose registries are `registries`. */
function inRequest(registries: Map<string, Map<string, unknown>>): void {
  g.__PYREON_REQUEST_REGISTRY__ = (name: string) => {
    let map = registries.get(name)
    if (!map) {
      map = new Map()
      registries.set(name, map)
    }

    return map
  }
}

afterEach(() => {
  delete g.__PYREON_REQUEST_REGISTRY__
  vi.restoreAllMocks()
})

describe('transfer — server', () => {
  /** A producer that only collects `value`. */
  const always = (value: unknown) => (): TransferProducer => ({ collect: () => value })
  const kv = (entries: CollectedTransfer[]) => entries.map(({ k, v }) => ({ k, v }))

  it('collects what each producer of the active request reports, in registration order', () => {
    inRequest(new Map())
    expect(_provideTransfer('store', always({ cart: { n: 1 } }))).toBe(true)
    expect(_provideTransfer('query:default', always([1, 2]))).toBe(true)
    expect(_hasTransfer('store')).toBe(true)
    expect(_hasTransfer('other')).toBe(false)
    expect(kv(_collectTransfer())).toEqual([
      { k: 'store', v: { cart: { n: 1 } } },
      { k: 'query:default', v: [1, 2] },
    ])
  })

  it('keeps the first producer for a key, so what it already sent survives', () => {
    inRequest(new Map())
    let n = 0
    const create = vi.fn((): TransferProducer => ({ collect: () => ++n }))
    expect(_provideTransfer('store', create)).toBe(true)
    expect(_provideTransfer('store', create)).toBe(false)
    expect(create).toHaveBeenCalledTimes(1)
    expect(kv(_collectTransfer())).toEqual([{ k: 'store', v: 1 }])
    expect(kv(_collectTransfer())).toEqual([{ k: 'store', v: 2 }])
  })

  it('reports a second package claiming a key, and keeps the first', () => {
    inRequest(new Map())
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _provideTransfer('store', always('first'))
    expect(_provideTransfer('store', always('second'))).toBe(false)
    expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] Two producers claim the "store" transfer key')
    expect(kv(_collectTransfer())).toEqual([{ k: 'store', v: 'first' }])
  })

  it('tells the producer an entry was sent only through the entry', () => {
    inRequest(new Map())
    const sent = vi.fn()
    _provideTransfer('store', () => ({ collect: () => 1, sent }))
    const [entry] = _collectTransfer()
    expect(sent).not.toHaveBeenCalled()
    entry!.sent()
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it('skips a producer with nothing to send', () => {
    inRequest(new Map())
    _provideTransfer('quiet', always(undefined))
    expect(_collectTransfer()).toEqual([])
  })

  it('reports and skips a producer that throws', () => {
    inRequest(new Map())
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _provideTransfer('broken', () => ({
      collect: () => {
        throw new Error('boom')
      },
    }))
    _provideTransfer('ok', always(1))
    expect(kv(_collectTransfer())).toEqual([{ k: 'ok', v: 1 }])
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] The "broken" state')
  })

  it('two requests never see each other’s producers', () => {
    const a = new Map<string, Map<string, unknown>>()
    const b = new Map<string, Map<string, unknown>>()
    inRequest(a)
    _provideTransfer('store', always('A'))
    inRequest(b)
    _provideTransfer('store', always('B'))
    expect(kv(_collectTransfer())).toEqual([{ k: 'store', v: 'B' }])
    inRequest(a)
    expect(kv(_collectTransfer())).toEqual([{ k: 'store', v: 'A' }])
  })

  it('outside a request, providing does nothing and there is nothing to collect', () => {
    const create = vi.fn(always(1))
    expect(_provideTransfer('store', create)).toBe(false)
    expect(create).not.toHaveBeenCalled()
    expect(_collectTransfer()).toEqual([])
    expect(_hasTransfer('store')).toBe(false)
    // A non-function under the name (named access on Window) is no resolver.
    g.__PYREON_REQUEST_REGISTRY__ = {}
    expect(_provideTransfer('store', create)).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it('consuming on the server is a no-op', () => {
    const apply = vi.fn()
    ;(globalThis as Record<string, unknown>).__PYREON_TRANSFER__ = [{ k: 'store', v: 1 }]
    try {
      _consumeTransfer('store', apply)()
      expect(apply).not.toHaveBeenCalled()
    } finally {
      delete (globalThis as Record<string, unknown>).__PYREON_TRANSFER__
    }
  })
})

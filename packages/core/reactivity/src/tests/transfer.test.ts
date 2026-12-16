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
import { _collectTransfer, _consumeTransfer, _provideTransfer } from '../internal'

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
  it('collects what each producer of the active request reports, in registration order', () => {
    inRequest(new Map())
    _provideTransfer('store', () => () => ({ cart: { n: 1 } }))
    _provideTransfer('query:default', () => () => [1, 2])
    expect(_collectTransfer()).toEqual([
      { k: 'store', v: { cart: { n: 1 } } },
      { k: 'query:default', v: [1, 2] },
    ])
  })

  it('keeps the first producer for a key, so what it already sent survives', () => {
    inRequest(new Map())
    let n = 0
    const first = vi.fn(() => () => ++n)
    _provideTransfer('store', first)
    _provideTransfer('store', () => () => 'second')
    expect(first).toHaveBeenCalledTimes(1)
    expect(_collectTransfer()).toEqual([{ k: 'store', v: 1 }])
    expect(_collectTransfer()).toEqual([{ k: 'store', v: 2 }])
  })

  it('skips a producer with nothing to send', () => {
    inRequest(new Map())
    _provideTransfer('quiet', () => () => undefined)
    expect(_collectTransfer()).toEqual([])
  })

  it('reports and skips a producer that throws', () => {
    inRequest(new Map())
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    _provideTransfer('broken', () => () => {
      throw new Error('boom')
    })
    _provideTransfer('ok', () => () => 1)
    expect(_collectTransfer()).toEqual([{ k: 'ok', v: 1 }])
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0]![0])).toContain('[Pyreon] The "broken" state')
  })

  it('two requests never see each other’s producers', () => {
    const a = new Map<string, Map<string, unknown>>()
    const b = new Map<string, Map<string, unknown>>()
    inRequest(a)
    _provideTransfer('store', () => () => 'A')
    inRequest(b)
    _provideTransfer('store', () => () => 'B')
    expect(_collectTransfer()).toEqual([{ k: 'store', v: 'B' }])
    inRequest(a)
    expect(_collectTransfer()).toEqual([{ k: 'store', v: 'A' }])
  })

  it('outside a request, providing does nothing and there is nothing to collect', () => {
    const create = vi.fn(() => () => 1)
    _provideTransfer('store', create)
    expect(create).not.toHaveBeenCalled()
    expect(_collectTransfer()).toEqual([])
    // A non-function under the name (named access on Window) is no resolver.
    g.__PYREON_REQUEST_REGISTRY__ = {}
    _provideTransfer('store', create)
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

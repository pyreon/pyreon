import {
  computed,
  effect,
  effectScope,
  getCurrentScope,
  renderEffect,
  signal,
} from '../index'
import {
  _hasRequestOwnerReader,
  _onRequestOwnerReader,
  _requestOwner,
  _setRequestOwnerReader,
} from '../internal'

/**
 * `_setRequestOwnerReader` is how a server renderer owns the nodes a component
 * creates during SSR (no component scope exists there). It is consulted only
 * when a node registers with no current scope, and never changes what
 * `getCurrentScope()` reports.
 */
describe('request owner reader', () => {
  afterEach(() => _setRequestOwnerReader(null))

  test('ownerless effect / computed / renderEffect register with the request scope', () => {
    const request = effectScope()
    _setRequestOwnerReader(() => request)
    const g = signal(0)
    effect(() => {
      g()
    })
    const c = computed(() => g() + 1)
    c()
    renderEffect(() => {
      g()
    })
    expect(g.debug().subscriberCount).toBe(3)
    expect(getCurrentScope()).toBeNull()
    request.dispose()
    expect(g.debug().subscriberCount).toBe(0)
  })

  test('a current scope wins over the request owner', () => {
    const request = effectScope()
    const own = effectScope()
    let reads = 0
    _setRequestOwnerReader(() => {
      reads++
      return request
    })
    const g = signal(0)
    own.runInScope(() => {
      effect(() => {
        g()
      })
    })
    expect(reads).toBe(0)
    request.dispose()
    expect(g.debug().subscriberCount).toBe(1)
    own.dispose()
    expect(g.debug().subscriberCount).toBe(0)
  })

  test('no request in the current context leaves the node ownerless', () => {
    _setRequestOwnerReader(() => undefined)
    const g = signal(0)
    const e = effect(() => {
      g()
    })
    expect(g.debug().subscriberCount).toBe(1)
    e.dispose()
  })

  test('_hasRequestOwnerReader reports an installed reader, whether or not a request is active', () => {
    expect(_hasRequestOwnerReader()).toBe(false)
    _setRequestOwnerReader(() => undefined)
    expect(_hasRequestOwnerReader()).toBe(true)
    _setRequestOwnerReader(null)
    expect(_hasRequestOwnerReader()).toBe(false)
  })

  test('_requestOwner is the active request scope, ignoring the current scope', () => {
    expect(_requestOwner(), 'no reader installed (a client)').toBeNull()
    _setRequestOwnerReader(() => undefined)
    expect(_requestOwner(), 'reader installed, no request in this context').toBeNull()
    const request = effectScope()
    _setRequestOwnerReader(() => request)
    const own = effectScope()
    own.runInScope(() => {
      expect(_requestOwner()).toBe(request)
    })
    request.dispose()
    own.dispose()
  })
})

describe('_onRequestOwnerReader', () => {
  afterEach(() => _setRequestOwnerReader(null))

  test('runs a waiter once, when a reader is installed, and drops it', () => {
    const calls: string[] = []
    _onRequestOwnerReader(() => calls.push('a'))
    _onRequestOwnerReader(() => calls.push('b'))
    expect(calls).toEqual([])
    _setRequestOwnerReader(null)
    expect(calls, 'clearing the reader is not installing one').toEqual([])
    const request = effectScope()
    _setRequestOwnerReader(() => request)
    expect(calls).toEqual(['a', 'b'])
    _setRequestOwnerReader(null)
    _setRequestOwnerReader(() => request)
    expect(calls, 'one-shot: not run again').toEqual(['a', 'b'])
  })

  test('runs at once when a reader is already installed (never queued)', () => {
    const request = effectScope()
    _setRequestOwnerReader(() => request)
    let ran = 0
    _onRequestOwnerReader(() => ran++)
    expect(ran).toBe(1)
    _setRequestOwnerReader(null)
    _setRequestOwnerReader(() => request)
    expect(ran).toBe(1)
  })

  test('a throwing waiter does not skip the others; the first error is rethrown', () => {
    const calls: string[] = []
    _onRequestOwnerReader(() => {
      calls.push('a')
      throw new Error('first')
    })
    _onRequestOwnerReader(() => {
      calls.push('b')
      throw new Error('second')
    })
    _onRequestOwnerReader(() => calls.push('c'))
    const request = effectScope()
    expect(() => _setRequestOwnerReader(() => request)).toThrow('first')
    expect(calls).toEqual(['a', 'b', 'c'])
    expect(_hasRequestOwnerReader(), 'the reader is installed regardless').toBe(true)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { _b, _contentOwner, _ownContent, type QueuedEffect } from '../batch'
import { batch, computed, effect, setErrorHandler, signal } from '../index'
import { _endRest, _rest, _wake } from '../rest'

/** Content of its own: what `build` creates belongs to the owner that is returned. */
function contentOf(build: () => void): QueuedEffect {
  const owner: QueuedEffect = () => {}
  _ownContent(owner, build)

  return owner
}

afterEach(() => {
  setErrorHandler(undefined as never)
})

describe('content that rests', () => {
  it('runs nothing until it is woken, and then what has changed, once', () => {
    const n = signal(1)
    const other = signal(1)
    const seen: unknown[] = []
    const owner = contentOf(() => {
      effect(() => void seen.push(n()))
      effect(() => void seen.push(`other ${other()}`))
    })
    _rest(owner)
    n.set(2)
    n.set(3)
    expect(seen).toEqual([1, 'other 1'])
    batch(() => _wake(owner))
    expect(seen).toEqual([1, 'other 1', 3])
    n.set(4)
    expect(seen).toEqual([1, 'other 1', 3, 4])
  })

  it('leaves no question behind for the other updates of the page', () => {
    const [a, b] = [contentOf(() => {}), contentOf(() => {})]
    expect(_b.l).toBeNull()
    _rest(a)
    _rest(b)
    _endRest(a)
    expect(_b.l).not.toBeNull()
    _wake(b)
    expect(_b.l).toBeNull()
  })

  it('goes on resting for an owner around it', () => {
    const n = signal(1)
    const seen: number[] = []
    let inner: QueuedEffect | undefined
    const outer = contentOf(() => {
      inner = contentOf(() => void effect(() => void seen.push(n())))
    })
    expect(_contentOwner()).toBeNull()
    _rest(outer)
    _rest(inner!)
    n.set(2)
    batch(() => _wake(inner!))
    expect(seen).toEqual([1])
    batch(() => _wake(outer))
    expect(seen).toEqual([1, 2])
  })

  it('rests until it is removed, also when that throws', () => {
    const owner = contentOf(() => {})
    let isResting = false
    _rest(owner)
    _endRest(owner, () => {
      isResting = _b.l !== null
    })
    expect(isResting).toBe(true)
    expect(_b.l).toBeNull()

    _rest(owner)
    expect(() =>
      _endRest(owner, () => {
        throw new Error('remove')
      }),
    ).toThrow('remove')
    expect(_b.l).toBeNull()
  })

  it('a computed that nobody reads is told where it fails, also while something else rests', () => {
    const told = vi.fn()
    setErrorHandler(told)
    const bad = computed(() => {
      throw new Error('bad')
    })
    const owner = contentOf(() => {})
    _rest(owner)
    bad()
    _endRest(owner)
    expect(told).toHaveBeenCalledOnce()
  })

  it.each([false, true])('a computed that fails is told when the app listens to it, and only then: %s', (listens) => {
    const told = vi.fn()
    const heard = vi.fn()
    setErrorHandler(told)
    const n = signal(1)
    const bad = computed(() => {
      if (n() === 2) throw new Error('bad')

      return n()
    })
    const owner = contentOf(() => void effect(() => void bad()))
    const stop = listens ? bad.direct(heard) : () => {}
    _rest(owner)
    n.set(2)
    expect(told).toHaveBeenCalledTimes(listens ? 1 : 0)
    // It is not called to find out where it belongs.
    expect(heard).not.toHaveBeenCalled()
    stop()
    _endRest(owner)
  })
})

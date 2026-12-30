import { afterEach, describe, expect, it, vi } from 'vitest'
import { _b, _contentOwner, _ownContent, type QueuedEffect } from '../batch'
import { batch, computed, createSelector, effect, setErrorHandler, signal } from '../index'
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

  it('nor is one that is read only by a computed that nobody reads', () => {
    const told = vi.fn()
    setErrorHandler(told)
    const bad = computed(() => {
      throw new Error('bad')
    })
    const label = computed(() => bad())
    const owner = contentOf(() => {})
    _rest(owner)
    label()
    _endRest(owner)
    expect(told).toHaveBeenCalledOnce()
  })

  it('a computed that ends itself and then fails is not evaluated again', () => {
    const n = signal(1)
    const run = vi.fn((): number => {
      if (n() === 1) return 1
      bad.dispose()
      throw new Error('bad')
    })
    const bad = computed(run, { equals: Object.is })
    const owner = contentOf(() => void effect(() => void bad()))
    _rest(owner)
    n.set(2)
    expect(run).toHaveBeenCalledTimes(2)
    expect(bad()).toBe(1)
    expect(run).toHaveBeenCalledTimes(2)
    _endRest(owner)
  })

  describe('an updater of createSelector()', () => {
    function rows(...keys: number[]) {
      const chosen = signal(0)
      const isChosen = createSelector(chosen)
      const calls: string[] = []
      const ends: (() => void)[] = []
      const owner = contentOf(() => {
        keys.forEach((key, i) => ends.push(isChosen.subscribe(key, (matches) => void calls.push(`${i} ${matches}`))))
      })
      calls.length = 0

      return { calls, chosen, ends, isChosen, owner }
    }

    it.each([[[1]], [[1, 1]]])('runs once after a cancel, with what is selected then: %j', (keys) => {
      const { calls, chosen, owner } = rows(...keys)
      _rest(owner)
      chosen.set(1)
      chosen.set(0)
      chosen.set(1)
      expect(calls).toEqual([])
      batch(() => _wake(owner))
      expect(calls).toEqual(keys.map((_, i) => `${i} true`))
      calls.length = 0
      chosen.set(0)
      expect(calls).toEqual(keys.map((_, i) => `${i} false`))
    })

    it('does not run after a cancel when it has ended in the meantime', () => {
      const { calls, chosen, ends, owner } = rows(1, 1)
      _rest(owner)
      chosen.set(1)
      ends[0]!()
      batch(() => _wake(owner))
      expect(calls).toEqual(['1 true'])
    })

    it('one that fails after a cancel is told, and stops no other', () => {
      const told = vi.fn()
      setErrorHandler(told)
      const chosen = signal(0)
      const isChosen = createSelector(chosen)
      const calls: boolean[] = []
      const owner = contentOf(() => {
        isChosen.subscribe(1, (matches) => {
          if (matches) throw new Error('bad')
        })
        isChosen.subscribe(1, (matches) => void calls.push(matches))
      })
      _rest(owner)
      chosen.set(1)
      batch(() => _wake(owner))
      expect(told).toHaveBeenCalledOnce()
      expect(calls).toEqual([false, true])
    })

    it('the same function, given to two places: each rests with its own', () => {
      const chosen = signal(0)
      const isChosen = createSelector(chosen)
      const calls: boolean[] = []
      const tell = (matches: boolean): void => void calls.push(matches)
      const [one, two] = [1, 2].map((key) => contentOf(() => void isChosen.subscribe(key, tell))) as [QueuedEffect, QueuedEffect]
      calls.length = 0
      _rest(one)
      _rest(two)
      chosen.set(1)
      chosen.set(2)
      expect(calls).toEqual([])
      batch(() => _wake(two))
      expect(calls).toEqual([true])
      batch(() => _wake(one))
      expect(calls).toEqual([true, false])
    })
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

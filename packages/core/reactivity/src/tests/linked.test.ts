import { batch } from '../batch'
import { computed } from '../computed'
import { effect, setErrorHandler } from '../effect'
import { linked, type LinkedPrevious } from '../linked'
import { effectScope } from '../scope'
import { signal } from '../signal'

describe('linked()', () => {
  it('follows its source, accepts local writes, and resets when the source changes', () => {
    const options = signal(['a', 'b'])
    const selected = linked(() => options()[0]!)
    expect(selected()).toBe('a')
    selected.set('b')
    expect(selected()).toBe('b')
    options.set(['c', 'd'])
    expect(selected()).toBe('c')
    selected.update((v) => `${v}!`)
    expect(selected()).toBe('c!')
  })

  it('passes the new source and the previous { source, value } to compute', () => {
    const options = signal(['a', 'b', 'c'])
    const calls: unknown[] = []
    const selected = linked(options, (opts, prev): string => {
      calls.push(prev)
      return prev && opts.includes(prev.value) ? prev.value : opts[0]!
    })
    expect(selected()).toBe('a')
    selected.set('c')
    options.set(['b', 'c'])
    // 'c' is still in the list → kept.
    expect(selected()).toBe('c')
    options.set(['x'])
    expect(selected()).toBe('x')
    expect(calls).toEqual([undefined, { source: ['a', 'b', 'c'], value: 'c' }, { source: ['b', 'c'], value: 'c' }])
  })

  it('runs compute untracked: signals read inside it do not reset the value', () => {
    const src = signal(1)
    const factor = signal(10)
    const v = linked(src, (s) => s * factor())
    expect(v()).toBe(10)
    v.set(5)
    factor.set(100)
    expect(v()).toBe(5)
    src.set(2)
    expect(v()).toBe(200)
  })

  it('keeps an override when the source recomputes to the same value', () => {
    const a = signal(1)
    const b = signal(1)
    const v = linked(() => a() + b())
    v.set(99)
    batch(() => {
      a.set(2)
      b.set(0)
    })
    expect(v()).toBe(99)
  })

  it('does not resurrect a superseded override when an unrelated source dependency re-runs', () => {
    const a = signal(1)
    const b = signal(1)
    const v = linked(() => a() + b())
    v.set(99)
    a.set(5) // source 2 → 6: resets
    expect(v()).toBe(6)
    batch(() => {
      a.set(4)
      b.set(2)
    }) // re-evaluates, source still 6
    expect(v()).toBe(6)
  })

  it('a write made after a pending source change wins', () => {
    const src = signal('a')
    const v = linked(() => src())
    expect(v()).toBe('a')
    batch(() => {
      src.set('b')
      v.set('mine')
    })
    expect(v()).toBe('mine')
  })

  it('a write before the first read is kept', () => {
    const src = signal('a')
    const v = linked(() => src())
    v.set('early')
    expect(v()).toBe('early')
    expect(v.peek()).toBe('early')
  })

  it('notifies effects on source changes and on local writes', () => {
    const src = signal(1)
    const v = linked(() => src() * 2)
    const seen: number[] = []
    const fx = effect(() => {
      seen.push(v())
    })
    v.set(7)
    src.set(3)
    v.set(6) // same as current value → no notification
    expect(seen).toEqual([2, 7, 6])
    fx.dispose()
  })

  it('peek() does not subscribe', () => {
    const src = signal(1)
    const v = linked(() => src())
    let runs = 0
    const fx = effect(() => {
      runs++
      v.peek()
    })
    src.set(2)
    v.set(3)
    expect(runs).toBe(1)
    fx.dispose()
  })

  it('composes with computed', () => {
    const src = signal(2)
    const v = linked(() => src())
    const doubled = computed(() => v() * 2)
    expect(doubled()).toBe(4)
    v.set(10)
    expect(doubled()).toBe(20)
    src.set(3)
    expect(doubled()).toBe(6)
  })

  it('honours a custom equals for downstream notifications', () => {
    const src = signal({ id: 1, n: 0 })
    const v = linked(() => src(), { equals: (x, y) => x.id === y.id })
    const v2 = linked(src, (s) => ({ ...s }), { equals: (x, y) => x.id === y.id })
    let runs = 0
    const fx = effect(() => {
      runs++
      v()
      v2()
    })
    src.set({ id: 1, n: 1 })
    expect(runs).toBe(1)
    src.set({ id: 2, n: 0 })
    expect(runs).toBe(2)
    fx.dispose()
  })

  it('dispose() stops following the source; a scope disposes it too', () => {
    const src = signal(1)
    const v = linked(() => src())
    expect(v()).toBe(1)
    v.dispose()
    src.set(2)
    expect(v()).toBe(1)

    const scope = effectScope()
    let inScope!: ReturnType<typeof linked<number>>
    scope.runInScope(() => {
      inScope = linked(() => src())
    })
    expect(inScope()).toBe(2)
    scope.dispose()
    src.set(3)
    expect(inScope()).toBe(2)
  })

  describe('with a source that builds a new array or object each time', () => {
    it('keeps a write until something the source reads changes', () => {
      const items = signal([1, 2, 3])
      const unrelated = signal(0)
      const first = linked(
        () => items().filter((n) => n > 1),
        (list) => list[0]! + unrelated(),
      )
      first.set(4)
      expect(first()).toBe(4)
      first.update((n) => n + 1)
      expect(first()).toBe(5)
      unrelated.set(100)
      expect(first()).toBe(5)
      items.set([5, 6])
      expect(first()).toBe(105)
      first.set(7)
      expect(first.peek()).toBe(7)
    })

    it('does not run the source again for a write', () => {
      const user = signal({ name: 'Ann' })
      let runs = 0
      const draft = linked(() => {
        runs++
        return { ...user() }
      })
      expect(draft()).toEqual({ name: 'Ann' })
      draft.set({ name: 'Bob' })
      draft.update((d) => ({ name: `${d.name}!` }))
      expect(draft()).toEqual({ name: 'Bob!' })
      expect(runs).toBe(1)
      user.set({ name: 'Eve' })
      expect(draft()).toEqual({ name: 'Eve' })
      expect(runs).toBe(2)
    })

    it('gives the write to compute as the previous value', () => {
      const items = signal(['a', 'b', 'c'])
      const picked = linked(
        () => items().map((name) => ({ name })),
        (list, prev): string => (prev && list.some((i) => i.name === prev.value) ? prev.value : list[0]!.name),
      )
      picked.set('c')
      items.set(['b', 'c'])
      expect(picked()).toBe('c')
      items.set(['b'])
      expect(picked()).toBe('b')
    })

    it('a write made after a pending source change wins', () => {
      const items = signal([1])
      const v = linked(() => [...items()])
      expect(v()).toEqual([1])
      batch(() => {
        items.set([2])
        v.set([9])
      })
      expect(v()).toEqual([9])
      items.set([3])
      expect(v()).toEqual([3])
    })

    it('runs an effect once for a write and once for a source change', () => {
      const items = signal([1, 2])
      const v = linked(
        () => items().map((n) => n * 2),
        (list) => list[0]!,
      )
      const seen: number[] = []
      const fx = effect(() => {
        seen.push(v())
      })
      v.set(7)
      items.set([3])
      items.set([3, 4]) // the first item is the same
      expect(seen).toEqual([2, 7, 6])
      fx.dispose()
    })
  })

  it('dispose() stops the source too', () => {
    const src = signal(1)
    let runs = 0
    const v = linked(() => {
      runs++
      return src()
    })
    const fx = effect(() => {
      v()
    })
    v.dispose()
    src.set(2)
    expect(v()).toBe(1)
    expect(runs).toBe(1)
    fx.dispose()
  })

  it('compute does not run for a source that throws', () => {
    const fails = signal(true)
    const sources: unknown[] = []
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const v = linked(
      () => {
        if (fails()) throw new Error('not yet')
        return [1]
      },
      (list) => {
        sources.push(list)
        return list[0]!
      },
    )
    expect(v()).toBeUndefined()
    expect(sources).toEqual([])
    fails.set(false)
    expect(v()).toBe(1)
    expect(sources).toEqual([[1]])
    expect(reported).toHaveBeenCalledOnce()
    reported.mockRestore()
  })

  describe('with a compute that throws', () => {
    type Items = { id: number }[]
    let told: string[] = []
    beforeEach(() => {
      told = []
      setErrorHandler((err) => told.push((err as Error).message))
    })
    afterEach(() => {
      setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
    })

    /** The id of the first item, and what `compute` got as the previous value. */
    function firstOf(items: () => Items) {
      const previous: (LinkedPrevious<Items, number> | undefined)[] = []
      const first = linked(items, (list, prev): number => {
        previous.push(prev)
        if (list.length === 0) throw new Error('empty')
        return list[0]!.id
      })

      return { first, previous }
    }

    it.each([[[]], [[{ id: 1 }]]])('a write counts until the source changes, first source %j', (start) => {
      const items = signal<Items>(start)
      const { first, previous } = firstOf(items)
      first()
      const empty: Items = []
      items.set(empty)
      first()
      first.set(5)
      expect(first()).toBe(5)
      first.update((n) => n + 1)
      expect(first()).toBe(6)
      items.set([{ id: 9 }])
      expect(first()).toBe(9)
      expect(previous.at(-1)).toEqual({ source: empty, value: 6 })
    })

    it('without a write, the previous value is the last one there was', () => {
      const one: Items = [{ id: 1 }]
      const items = signal(one)
      const { first, previous } = firstOf(items)
      first()
      items.set([])
      first()
      items.set([{ id: 2 }])
      expect(first()).toBe(2)
      expect(previous.at(-1)).toEqual({ source: one, value: 1 })
    })

    it('runs again, and tells, when nobody needed the value the first time', () => {
      const items = signal<Items>([{ id: 1 }])
      const { first } = firstOf(items)
      const open = signal(true)
      const fx = effect(() => {
        if (open()) first()
      })
      batch(() => {
        items.set([])
        open.set(false)
      })
      expect(told).toEqual([])
      first()
      expect(told).toEqual(['empty'])
      fx.dispose()
    })
  })

  it('equals is asked about values only', () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = signal<{ item: { id: number; n: number } } | null>(null)
    const item = linked(() => user()!.item, { equals: (a, b) => a.id === b.id })
    expect(item()).toBeUndefined()
    const one = { id: 1, n: 1 }
    user.set({ item: one })
    expect(item()).toBe(one)
    user.set({ item: { id: 1, n: 2 } })
    expect(item()).toBe(one)
    user.set({ item: { id: 2, n: 3 } })
    expect(item()).toEqual({ id: 2, n: 3 })
    reported.mockRestore()
  })

  it('a source value of undefined is a value', () => {
    const src = signal<number | undefined>(undefined)
    const seen: unknown[] = []
    const v = linked(
      () => src(),
      (s) => {
        seen.push(s)
        return s ?? 0
      },
    )
    expect(v()).toBe(0)
    v.set(3)
    expect(v()).toBe(3)
    expect(seen).toEqual([undefined])
  })
})

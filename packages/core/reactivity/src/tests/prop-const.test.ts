import { _propConst } from '../computed'
import { effect } from '../effect'
import { signal } from '../signal'

/** The compiler writes `_propConst(() => …)` for a `const` made from props that rows read. */
describe('_propConst', () => {
  it('evaluates where it stands, and once per change after that', () => {
    const items = signal([3, 1, 2])
    let runs = 0
    const sorted = _propConst(() => {
      runs++

      return items().toSorted((a, b) => a - b)
    })
    expect(runs).toBe(1)

    expect(sorted()).toEqual([1, 2, 3])
    expect(sorted()).toEqual([1, 2, 3])
    expect(runs).toBe(1)

    items.set([5, 4])
    expect(sorted()).toEqual([4, 5])
    expect(sorted()).toEqual([4, 5])
    expect(runs).toBe(2)
  })

  it('throws where it stands', () => {
    const item = signal<{ name: string } | undefined>(undefined)
    expect(() => _propConst(() => item()!.name)).toThrow(TypeError)
  })

  it('reports what a later evaluation throws, keeps the value, and goes on', () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const item = signal<{ name: string } | undefined>({ name: 'a' })
    const name = _propConst(() => item()!.name)
    item.set(undefined)
    expect(name()).toBe('a')
    expect(reported).toHaveBeenCalledTimes(1)

    item.set({ name: 'b' })
    expect(name()).toBe('b')
    reported.mockRestore()
  })

  it('tells its readers of an object that came back, not of an equal primitive', () => {
    const count = signal(1)
    const list: number[] = []
    const same = _propConst(() => {
      list.push(count())

      return list
    })
    const positive = _propConst(() => count() > 0)
    const lengths: number[] = []
    let positives = 0
    const stop = [
      effect(() => {
        lengths.push(same().length)
      }),
      effect(() => {
        positive()
        positives++
      }),
    ]
    count.set(2)
    expect(lengths).toEqual([1, 2])
    expect(positives).toBe(1)
    for (const s of stop) s.dispose()
  })
})

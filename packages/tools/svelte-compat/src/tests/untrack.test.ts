/**
 * `untrack`, with the results of `svelte` 5.60.2 for the same effect.
 */
import { effect, signal } from '@pyreon/reactivity'
import { untrack } from '../index'

describe('svelte-compat untrack', () => {
  it('a value read in it does not run the effect again', () => {
    const a = signal(0)
    const b = signal(0)
    const runs: string[] = []
    const stop = effect(() => {
      const first = a()
      const second = untrack(() => b())
      runs.push(`${first} ${second}`)
    })
    b.set(1)
    a.set(1)
    stop.dispose()

    expect(runs).toEqual(['0 0', '1 1'])
  })

  it('returns the value, passes an error on, and tracking goes on after it', () => {
    const a = signal(0)
    let runs = 0
    const stop = effect(() => {
      runs++
      expect(() =>
        untrack(() => {
          throw new Error('inside')
        }),
      ).toThrow('inside')
      a()
    })
    a.set(1)
    stop.dispose()

    expect(untrack(() => 7)).toBe(7)
    expect(runs).toBe(2)
  })
})

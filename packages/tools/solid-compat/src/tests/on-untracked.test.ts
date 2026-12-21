// Solid parity (#5214): `on(deps, fn)` tracks only `deps`; `fn` runs untracked
// on every call. The first call used to be tracked, so a signal `fn` read on
// it re-ran the effect until a later run dropped the subscription.
import { createEffect, createRoot, createSignal, on } from '../index'

describe('on() runs fn untracked on its first call', () => {
  test('a signal fn reads on the first call does not re-run the effect', () => {
    const runs: number[] = []
    let setA!: (v: number) => void
    let setB!: (v: number) => void
    const dispose = createRoot((d) => {
      const [a, sa] = createSignal(0)
      const [b, sb] = createSignal(0)
      setA = sa
      setB = sb
      createEffect(
        on(a, (v) => {
          runs.push(v)
          b()
        }),
      )

      return d
    })
    setB(1)
    setB(2)
    setA(1)
    setB(3)
    expect(runs).toEqual([0, 1])
    dispose()
  })
})

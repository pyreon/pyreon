/**
 * A scope's teardown is not the code of the run that stops it. Before, every
 * user cleanup `scope.dispose()` ran (a `scope.add` disposer, an
 * `onScopeDispose` callback, an `onCleanup` collected by `runInScope`, an
 * owned effect's cleanup) ran with the frame of the effect that called
 * `dispose()`, so its reads subscribed that effect: an unrelated write re-ran it.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { effect, onCleanup, setErrorHandler } from '../effect'
import { effectScope, onScopeDispose } from '../scope'
import { signal } from '../signal'

afterEach(() => setErrorHandler(() => {}))

const reads = {
  'a scope.add disposer': (sc: ReturnType<typeof effectScope>, read: () => void) => sc.add(read),
  'an onScopeDispose callback': (sc: ReturnType<typeof effectScope>, read: () => void) =>
    sc.runInScope(() => onScopeDispose(read)),
  'an onCleanup collected by runInScope': (sc: ReturnType<typeof effectScope>, read: () => void) =>
    sc.runInScope(() => onCleanup(read)),
  "an owned effect's onCleanup": (sc: ReturnType<typeof effectScope>, read: () => void) =>
    sc.runInScope(() =>
      effect(() => {
        onCleanup(read)
      }),
    ),
}

describe('a scope stopped inside an effect tears down untracked', () => {
  for (const [name, register] of Object.entries(reads)) {
    it(`${name} that reads a signal does not subscribe the effect that stopped the scope`, () => {
      const r = signal(0)
      const go = signal(0)
      const sc = effectScope()
      register(sc, () => {
        r()
      })
      let runs = 0
      effect(() => {
        runs++
        if (go() === 1) sc.dispose()
      })
      go.set(1)
      expect(runs).toBe(2)
      r.set(1)
      expect(runs).toBe(2)
    })
  }
})

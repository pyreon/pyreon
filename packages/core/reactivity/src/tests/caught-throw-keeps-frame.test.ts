/**
 * A throw that user code CATCHES inside a run must not leave the run's tracking
 * frame cleared. The error handler runs with no frame; when it throws, the
 * frame must come back before the error reaches the run's own code, or the
 * rest of that run tracks nothing and silently misses its dependencies.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { computed } from '../computed'
import { effect, setErrorHandler } from '../effect'
import { effectScope } from '../scope'
import { signal } from '../signal'

afterEach(() => setErrorHandler(() => {}))

const failingStop = () => {
  // A scope stop whose disposer throws, with a throwing error handler.
  setErrorHandler(() => {
    throw new Error('handler')
  })
  const sc = effectScope()
  sc.add(() => {
    throw new Error('disposer')
  })
  try {
    sc.dispose()
  } finally {
    setErrorHandler(() => {})
  }
}

const failingEffect = () => {
  // An effect created in the run whose first run throws, with a throwing
  // error handler: the handler's error leaves effect() into the run's code.
  setErrorHandler(() => {
    throw new Error('handler')
  })
  try {
    effect(() => {
      throw new Error('effect')
    })
  } finally {
    setErrorHandler(() => {})
  }
}

describe('a caught throw inside a run keeps the run tracking', () => {
  for (const [name, fail] of [
    ['a caught failing scope.dispose() with a throwing handler', failingStop],
    ['a caught effect() whose first run throws, with a throwing handler', failingEffect],
  ] as const) {
    it(`effect: ${name}, then a read of b; a later write to b re-runs it`, () => {
      const a = signal(0)
      const b = signal(0)
      let runs = 0
      effect(() => {
        runs++
        a()
        if (runs === 1) {
          try {
            fail()
          } catch {
            // caught by user code
          }
        }
        b()
      })
      b.set(1)
      expect(runs).toBe(2)
    })

    it(`computed: ${name}, then a read of b; a later write to b re-evaluates it`, () => {
      const a = signal(0)
      const b = signal(0)
      let evals = 0
      const c = computed(() => {
        evals++
        a()
        if (evals === 1) {
          try {
            fail()
          } catch {
            // caught by user code
          }
        }

        return b()
      })
      c()
      b.set(5)
      expect(c()).toBe(5)
    })
  }
})

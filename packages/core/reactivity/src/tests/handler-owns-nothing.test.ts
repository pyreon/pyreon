/**
 * The error handler runs outside the run that failed. An effect it creates is
 * not that run's inner effect, and an `onCleanup` it calls does not register
 * on that run. Before, an effect created in the handler (a logger's, an
 * error-state watcher) was disposed on the failing effect's next run, and an
 * `onCleanup` there ran when that effect re-ran.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { computed } from '../computed'
import { effect, onCleanup, setErrorHandler } from '../effect'
import { effectScope } from '../scope'
import { signal } from '../signal'

afterEach(() => setErrorHandler(() => {}))

describe('the error handler owns nothing of the failing run', () => {
  it('an effect created in the handler for a failing effect outlives that effect re-running', () => {
    const trig = signal(0)
    const x = signal(0)
    let childRuns = 0
    let made = false
    setErrorHandler(() => {
      if (made) return
      made = true
      effect(() => {
        childRuns++
        x()
      })
    })
    effect(() => {
      trig()
      throw new Error('F')
    })
    x.set(1)
    expect(childRuns).toBe(2)
    trig.set(1) // the failing effect re-runs
    x.set(2)
    expect(childRuns).toBe(3)
  })

  it("an effect created in the handler for a failing computed outlives its reader's re-run", () => {
    const trig = signal(0)
    const x = signal(0)
    let childRuns = 0
    let made = false
    setErrorHandler(() => {
      if (made) return
      made = true
      effect(() => {
        childRuns++
        x()
      })
    })
    const c = computed((): number => {
      throw new Error('C')
    })
    effect(() => {
      trig()
      c()
    })
    x.set(1)
    expect(childRuns).toBe(2)
    trig.set(1)
    x.set(2)
    expect(childRuns).toBe(3)
  })

  it('an onCleanup called in the handler does not register on the failing effect', () => {
    const trig = signal(0)
    let cleaned = 0
    let made = false
    setErrorHandler(() => {
      if (made) return
      made = true
      onCleanup(() => {
        cleaned++
      })
    })
    effect(() => {
      if (trig() === 0) throw new Error('F')
    })
    trig.set(1)
    expect(cleaned).toBe(0)
  })

  it('a handler that opens a cleanup frame leaves the failing effect its own cleanups', () => {
    const s = signal(0)
    let cleaned = 0
    setErrorHandler(() => {
      effectScope().runInScope(() => {})
    })
    effect(() => {
      s()
      onCleanup(() => {
        cleaned++
      })
      if (s() === 0) throw new Error('first')
    })
    s.set(1)
    expect(cleaned).toBe(1)
  })

  it("a handler that opens a cleanup frame for a failing computed leaves the reader's cleanups", () => {
    const s = signal(0)
    let cleaned = 0
    setErrorHandler(() => {
      effectScope().runInScope(() => {})
    })
    const c = computed(() => {
      if (s() === 0) throw new Error('c')

      return 1
    })
    effect(() => {
      s()
      onCleanup(() => {
        cleaned++
      })
      c()
    })
    s.set(1)
    expect(cleaned).toBe(1)
  })
})

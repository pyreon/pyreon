import { describe, expect, it } from 'vitest'
import { effect, effectScope, setErrorHandler, signal } from '../index'
import { _setStoppedScopeAddHook } from '../internal'

/**
 * `EffectScope.dispose()` runs user code (a registered cleanup: an `onCleanup` in
 * a component's `onMount`, a `runInScope` callback's). One that throws is
 * reported through the effect error handler and never stops the rest of the
 * scope's teardown: the later cleanups run and the effects are disposed.
 */
describe('EffectScope.dispose with a cleanup that throws', () => {
  it('reports it and still runs the rest', () => {
    const errors: unknown[] = []
    setErrorHandler((err) => errors.push(err))
    try {
      const scope = effectScope()
      const s = signal(0)
      const seen: number[] = []
      const ran: string[] = []
      scope.runInScope(() => {
        scope.add(() => {
          throw new Error('first')
        })
        effect(() => {
          seen.push(s())
        })
        scope.add(() => ran.push('second'))
      })
      expect(() => scope.dispose()).not.toThrow()
      expect(ran).toEqual(['second'])
      expect(errors.map(String)).toEqual(['Error: first'])
      // The effect was disposed despite the throw before it.
      s.set(1)
      expect(seen).toEqual([0])
    } finally {
      // Back to the default handler.
      setErrorHandler(undefined as never)
    }
  })
})

/**
 * What is handed to a scope that has already stopped is released at once. A
 * cleanup has then done its work, so nobody is warned; an effect made too late
 * never runs again, and that is worth a word.
 */
describe('EffectScope.add after stop()', () => {
  function stoppedScope() {
    const told: string[] = []
    _setStoppedScopeAddHook(() => told.push('made too late'))
    const scope = effectScope()
    scope.dispose()

    return { scope, told }
  }

  it('runs a cleanup at once, without a word', () => {
    const { scope, told } = stoppedScope()
    try {
      const ran: string[] = []
      scope.add(() => ran.push('cleanup'))
      expect(ran).toEqual(['cleanup'])
      expect(told).toEqual([])
      scope.runInScope(() => effect(() => {}))
      expect(told).toEqual(['made too late'])
    } finally {
      _setStoppedScopeAddHook(null)
    }
  })

  it('reports a cleanup that throws', () => {
    const errors: unknown[] = []
    setErrorHandler((err) => errors.push(err))
    const { scope } = stoppedScope()
    try {
      expect(() =>
        scope.add(() => {
          throw new Error('late')
        }),
      ).not.toThrow()
      expect(errors.map(String)).toEqual(['Error: late'])
    } finally {
      _setStoppedScopeAddHook(null)
      // Back to the default handler.
      setErrorHandler(undefined as never)
    }
  })
})
